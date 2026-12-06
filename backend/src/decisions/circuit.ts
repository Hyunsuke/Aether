// Circuit de décision (issue #20) : une action sensible attend l'accord du dirigeant ou du
// prestataire, jamais du salarié. Sans réponse, elle est bloquée.
//
// Modèle retenu avec Léo (docs/decisions/hook-delai.md) :
//  - le hook attend 45 s au plus (`attendre`, par tranches de 25 s) ;
//  - sans décision, il refuse avec « Accord demandé à Claire. Relancez… » : la décision reste
//    ouverte jusqu'au délai des réglages (5, 15 ou 30 min) ;
//  - accord donné : le salarié relance, le service reconnaît la même action et la laisse passer,
//    une seule fois, dans l'heure ;
//  - rappel à mi-délai ; blocage (ou passage, selon les réglages) à la fin ;
//  - revenir sur une décision pendant 24 h, sans rejouer l'action.
//
// Sans état propre : tout passe par le magasin (tables de Patrick). Le minuteur `tick()` envoie
// les rappels et clôt les décisions expirées ; l'expiration est aussi constatée à la lecture.

import crypto from 'node:crypto';
import { evaluer } from '../rules/moteur.ts';
import type { ActionAgent, Agent, CleRegle, Resultat } from '../rules/types.ts';
import type { NouvelleAlerte } from '../notifications/types.ts';
import type { MagasinDecisions } from './magasin.ts';
import { dansHeuresCalmes, finDesHeuresCalmes, quandLeMatin } from './calme.ts';
import type { Action, Decision, Demande, Personne, Poste, Reglages, ReponseAction, ResultatDecision, Via } from './types.ts';

/** Les quatre agents qu'Aether connaît ; les autres passent en mode prudent (#34). */
export const AGENTS_CONNUS: readonly Agent[] = ['claude-code', 'cursor', 'gemini-cli', 'codex'];

export const ATTENTE_COURTE_S = 45;
export const RELANCE_MS = 3600_000;
export const REVISABLE_MS = 24 * 3600_000;
/** #33 : une seule alerte par IA et par poste sur cette fenêtre. */
export const REGROUPEMENT_MS = 10 * 60_000;
/** #33 : plus de RAFALE_SEUIL demandes sensibles sur RAFALE_FENETRE_MS, on bloque tout. */
export const RAFALE_SEUIL = 5;
export const RAFALE_FENETRE_MS = 10 * 60_000;

export class ErreurDecision extends Error {
  statut: 403 | 404 | 409 | 400;
  constructor(statut: 403 | 404 | 409 | 400, message: string) {
    super(message);
    this.statut = statut;
  }
}

export interface DepsCircuit {
  magasin: MagasinDecisions;
  /** notify() du service de notifications (#11). */
  notify: (personne_id: string, alerte: NouvelleAlerte) => Promise<unknown>;
  /** Adresse de la page téléphone, pour le lien de la notification. */
  urlTelephone: string;
  maintenant?: () => Date;
}

// ---------------------------------------------------------------- phrases

/** « Mac de Julie » → « Julie ». */
export function prenomDu(poste: Poste): string {
  return poste.prenom || poste.nom.replace(/^(Mac|PC|Ordinateur|Portable)\s+(de\s+|d’|d')?/i, '').trim() || 'un salarié';
}

const prenom = (p: Personne | undefined) => (p ? (p.role === 'prestataire' ? p.nom : p.nom.split(' ')[0]) : 'votre responsable');

const POURQUOI: Record<string, string> = {
  envoi_externe: 'Une fois envoyés, les documents ne peuvent plus être récupérés, et ce site n’est pas connu de l’entreprise.',
  suppression_massive: 'Une suppression en masse ne passe pas par la Corbeille : les fichiers seraient perdus.',
  commande_destructrice: 'Cette commande peut effacer du travail ou modifier tout l’ordinateur.',
  outil_mcp_sensible: 'L’action partirait au nom de l’entreprise et ne pourrait pas être annulée.',
  mode_prudent: 'Cette IA n’est pas encore connue d’Aether : par prudence, ses envois et ses suppressions passent par vous.',
};

/** Texte de notification : jamais de contenu (pas de fichier, pas de destination). */
const NOTIF: Record<string, string> = {
  envoi_externe: 'envoyer des documents à l’extérieur',
  suppression_massive: 'supprimer de nombreux fichiers',
  commande_destructrice: 'lancer une commande risquée',
  outil_mcp_sensible: 'agir au nom de l’entreprise',
  mode_prudent: 'faire une action inhabituelle',
};

export const MESSAGES = {
  attente: (qui: string) => `Accord demandé à ${qui}. Relancez la même demande quand ${qui === 'votre responsable' ? 'il ou elle' : qui} aura répondu.`,
  refus: (nom: string) => `Refusé par ${nom}. Si l’action est nécessaire, faites-la vous-même, sans l’assistant.`,
  expiree: 'Personne n’a répondu à temps : action refusée par prudence.',
  disjoncteur: 'Tous les assistants d’IA sont coupés par votre responsable.',
  relance_utilisee: 'L’accord ne valait que pour une seule fois. Une nouvelle demande a été envoyée.',
  matin: (qui: string, quand: string) => `Accord demandé à ${qui}, qui répondra à partir de ${quand}. Relancez la même demande à ce moment-là.`,
  rafale: 'Trop de demandes sensibles en quelques minutes : Aether bloque tout par prudence. Votre responsable est prévenu.',
};

// ---------------------------------------------------------------- empreinte

/** Action normalisée (hook-delai.md) : agent + type + commande | chemin | url | outil. */
export function empreinte(a: ActionAgent): string {
  const objet = a.type === 'commande' ? String(a.commande ?? '').replace(/\s+/g, ' ').trim()
    : a.type === 'outil_mcp' ? `${a.outil_mcp?.serveur ?? ''}/${a.outil_mcp?.outil ?? ''}`
    : String(a.chemin ?? a.url ?? '');
  return crypto.createHash('sha256').update(`${a.agent}\n${a.type}\n${objet}`).digest('hex');
}

// ---------------------------------------------------------------- circuit

export function creerCircuit(deps: DepsCircuit) {
  const m = deps.magasin;
  const maintenant = deps.maintenant ?? (() => new Date());
  const iso = () => maintenant().toISOString();
  const attentes = new Map<string, Set<() => void>>();
  /** Fuseau de chaque organisation, retenu à la lecture des réglages (pour les phrases). */
  const fuseauDe = new Map<string, string>();

  function reveiller(action_id: string) {
    for (const f of attentes.get(action_id) ?? []) f();
    attentes.delete(action_id);
  }

  /** Qui peut décider, selon les réglages. Jamais un salarié. */
  function decideurs(personnes: Personne[], r: Reglages): Personne[] {
    const dirigeants = personnes.filter((p) => p.role === 'dirigeant' || p.role === 'associe');
    const prestataires = personnes.filter((p) => p.role === 'prestataire' && p.peut_decider);
    if (r.qui_decide === 'prestataire') return prestataires.length ? prestataires : dirigeants;
    if (r.qui_decide === 'premier') return [...dirigeants, ...prestataires];
    return dirigeants;
  }

  async function prevenir(ids: string[], d: Decision, poste: Poste, regle: string, rappel = false) {
    const alerte: NouvelleAlerte = {
      organisation_id: d.organisation_id,
      type: 'decision',
      objet_id: d.id,
      titre: rappel ? 'Aether : rappel, une action attend toujours' : 'Aether : une action attend votre accord',
      texte: `L’assistant de ${prenomDu(poste)} veut ${NOTIF[regle] ?? 'faire une action sensible'}.`,
      conseil: d.conseil === 'bloquer' ? 'Nous vous conseillons de bloquer.' : 'Nous vous conseillons d’autoriser.',
      url: `${deps.urlTelephone.replace(/\/$/, '')}/decisions/${d.id}`,
      aussi_par_email: rappel,
    };
    for (const id of ids) await deps.notify(id, alerte);
  }

  function reponse(a: Action, d: Decision | null, personnes: Personne[]): ReponseAction {
    let raison = a.raison;
    if (a.etat === 'en_attente' && d) {
      const qui = d.demandee_a.map((id) => personnes.find((p) => p.id === id)).filter(Boolean) as Personne[];
      const nom = qui.length === 1 ? prenom(qui[0]) : qui.length ? `${prenom(qui[0])} ou ${prenom(qui[1])}` : 'votre responsable';
      const matin = d.notification_reportee_a && !d.notifiee_le ? new Date(d.notification_reportee_a) : null;
      raison = `${a.raison ?? ''} ${matin ? MESSAGES.matin(nom, quandLeMatin(matin, maintenant(), fuseauDe.get(d.organisation_id))) : MESSAGES.attente(nom)}`.trim();
    }
    return {
      action_id: a.id,
      etat: a.etat === 'expiree' ? 'refusee' : a.etat,
      verdict: a.verdict,
      raison,
      decision_id: d?.id ?? null,
      relancer_apres_accord: !!d && a.etat === 'en_attente',
    };
  }

  /** Clôt une décision : résultat, action, réveil des hooks en attente. Renvoie false si déjà close. */
  async function clore(d: Decision, resultat: ResultatDecision, par: string | null, via: Via, raisonAction?: string): Promise<boolean> {
    const t = iso();
    const ok = await m.majDecision(
      d.id,
      { resultat, par, via, decidee_le: t, revisable_jusquau: resultat === 'expiree' ? null : new Date(Date.parse(t) + REVISABLE_MS).toISOString() },
      { resultat: null },
    );
    if (!ok) return false;
    const etat = resultat === 'autorisee' ? 'autorisee' : resultat === 'expiree' ? 'expiree' : 'refusee';
    await m.majAction(d.action_id, { etat, ...(raisonAction !== undefined ? { raison: raisonAction } : {}) });
    reveiller(d.action_id);
    return true;
  }

  /** Constate l'expiration d'une décision à la lecture (pas de minuterie indispensable). */
  async function aJour(d: Decision): Promise<Decision> {
    if (d.resultat || Date.parse(d.expire_le) > maintenant().getTime()) return d;
    const r = await m.reglages(d.organisation_id);
    if (r.sans_reponse === 'laisser_passer') await clore(d, 'autorisee', null, 'delai');
    else await clore(d, 'expiree', null, 'delai', MESSAGES.expiree);
    return (await m.decision(d.id))!;
  }

  /**
   * Compte les demandes sensibles (tout ce qui n'est pas « ok ») de l'organisation sur 10 minutes,
   * sans compter l'action en cours. Au-delà de 5, c'est une rafale : à la première demande de trop,
   * une seule alerte urgente part, même en heures calmes, et propose Tout couper.
   */
  async function surveillerRafale(poste: Poste, personnes: Personne[], reglages: Reglages, t: string, action_id: string): Promise<boolean> {
    const depuis = new Date(Date.parse(t) - RAFALE_FENETRE_MS).toISOString();
    const avant = (await m.actionsRecentes(poste.organisation_id, depuis)).filter((x) => x.verdict !== 'ok' && x.id !== action_id);
    const n = avant.length;
    if (n < RAFALE_SEUIL) return false;
    if (n === RAFALE_SEUIL) {
      const alerte: NouvelleAlerte = {
        organisation_id: poste.organisation_id,
        type: 'rafale',
        objet_id: poste.organisation_id,
        titre: 'Aether : beaucoup de demandes sensibles',
        texte: 'Les assistants d’IA font beaucoup de demandes sensibles en peu de temps. Aether bloque tout par prudence.',
        conseil: 'Si vous ne l’expliquez pas, coupez tous les assistants.',
        url: `${deps.urlTelephone.replace(/\/$/, '')}/?tout-couper`,
        aussi_par_email: true,
        urgente: true,
      };
      for (const p of decideurs(personnes, reglages)) await deps.notify(p.id, alerte);
    }
    return true;
  }

  // ------------------------------------------------------------ côté poste

  /**
   * POST /v1/actions : juge l'action d'un hook. `options.mode_prudent` : IA inconnue (#34) ;
   * par défaut, tout agent hors des quatre connus (voir aussi `modePrudent` dans cas-limites.ts).
   */
  async function verifierAction(poste_id: string, a: ActionAgent, options: { mode_prudent?: boolean } = {}): Promise<ReponseAction> {
    const poste = await m.poste(poste_id);
    if (!poste) throw new ErreurDecision(404, 'Poste inconnu.');
    const [org, reglages, personnes] = await Promise.all([m.organisation(poste.organisation_id), m.reglages(poste.organisation_id), m.personnes(poste.organisation_id)]);
    const t = iso();
    if (reglages.fuseau) fuseauDe.set(poste.organisation_id, reglages.fuseau);

    let r: Omit<Resultat, 'regle_cle'> & { regle_cle: CleRegle | 'disjoncteur' | 'rafale' | null };
    if (org?.disjoncteur_ouvert) {
      const base = evaluer(a);
      r = { ...base, verdict: 'bloque', regle_cle: 'disjoncteur', raison: MESSAGES.disjoncteur };
    } else {
      r = evaluer(a, { toujours_bloque: reglages.toujours_bloque, mode_prudent: options.mode_prudent ?? !(AGENTS_CONNUS as readonly string[]).includes(String(a.agent)) });
    }

    const action: Action = {
      id: crypto.randomUUID(), poste_id, agent: String(a.agent), session_id: a.session_id ?? null, dossier: a.dossier, outil: a.outil,
      type: r.type, resume: r.resume, cible: r.cible, destination: r.destination, regle_cle: r.regle_cle, verdict: r.verdict,
      raison: r.raison, etat: r.verdict === 'ok' ? 'autorisee' : r.verdict === 'bloque' ? 'refusee' : 'en_attente', cree_le: t,
    };

    if (r.verdict !== 'a_regarder') {
      await m.ajouterAction(action);
      if (r.verdict === 'bloque' && r.regle_cle !== 'disjoncteur') await surveillerRafale(poste, personnes, reglages, t, action.id);
      return reponse(action, null, personnes);
    }

    // Une relance : la même action, sur le même poste.
    const emp = empreinte(a);
    for (const precedente of await m.decisionsDuPoste(poste_id)) {
      if (precedente.empreinte !== emp) continue;
      const d = await aJour(precedente);
      if (!d.resultat) {
        // Déjà demandée et toujours ouverte : on ne redemande pas, le hook attend la même décision.
        const a0 = (await m.action(d.action_id))!;
        return reponse(a0, d, personnes);
      }
      const recente = d.decidee_le && maintenant().getTime() - Date.parse(d.decidee_le) < RELANCE_MS;
      if (d.resultat === 'autorisee' && recente && !d.relance_utilisee_le) {
        if (await m.majDecision(d.id, { relance_utilisee_le: t }, { relance_utilisee_le: null })) {
          action.etat = 'autorisee';
          action.raison = null;
          await m.ajouterAction(action);
          return reponse(action, null, personnes);
        }
      }
      break; // refusée, expirée, trop ancienne ou relance déjà utilisée : nouvelle demande
    }

    // Rafale (#33) : plus de 5 demandes sensibles en 10 minutes dans l'entreprise, on bloque tout.
    if (await surveillerRafale(poste, personnes, reglages, t, action.id)) {
      Object.assign(action, { verdict: 'bloque', etat: 'refusee', regle_cle: 'rafale', raison: MESSAGES.rafale });
      await m.ajouterAction(action);
      return reponse(action, null, personnes);
    }

    const qui = decideurs(personnes, reglages);
    const decision: Decision = {
      id: crypto.randomUUID(), action_id: action.id, poste_id, organisation_id: poste.organisation_id, agent: String(a.agent),
      demandee_a: qui.map((p) => p.id),
      question: (r.raison ?? 'L’assistant veut faire une action sensible.').replace(/^L’assistant /, `L’assistant de ${prenomDu(poste)} `).replace(/^Une IA inconnue /, `Une IA inconnue sur l’ordinateur de ${prenomDu(poste)} `),
      pourquoi: POURQUOI[r.regle_cle ?? ''] ?? 'Cette action sort de l’ordinaire.',
      conseil: 'bloquer', empreinte: emp, cree_le: t,
      expire_le: new Date(Date.parse(t) + reglages.delai_minutes * 60_000).toISOString(),
      rappel_envoye_le: null, mot_du_salarie: null, resultat: null, par: null, via: null, decidee_le: null, revisable_jusquau: null,
      relance_utilisee_le: null, notification_reportee_a: null, notifiee_le: null,
    };

    const fuseau = reglages.fuseau ?? 'Europe/Paris';
    let notifier = true;
    if (dansHeuresCalmes(maintenant(), reglages.heures_calmes, fuseau)) {
      // Heures calmes : personne n'est dérangé. L'action reste bloquée et le délai part du matin.
      const matin = finDesHeuresCalmes(maintenant(), reglages.heures_calmes, fuseau);
      decision.notification_reportee_a = matin.toISOString();
      decision.expire_le = new Date(matin.getTime() + reglages.delai_minutes * 60_000).toISOString();
      notifier = false;
    } else {
      // Même IA, même poste, alerte envoyée il y a moins de 10 minutes : elle couvre cette demande.
      const depuis = maintenant().getTime() - REGROUPEMENT_MS;
      // L'heure de l'alerte qui la couvre, pas la sienne : sinon un flot continu repousserait la fenêtre.
      const couverte = (await m.decisionsDuPoste(poste_id)).find((x) => x.agent === decision.agent && x.notifiee_le && Date.parse(x.notifiee_le) > depuis);
      decision.notifiee_le = couverte?.notifiee_le ?? t;
      if (couverte) notifier = false;
    }

    await m.ajouterAction(action);
    await m.ajouterDecision(decision);
    if (notifier) await prevenir(decision.demandee_a, decision, poste, r.regle_cle ?? '');
    return reponse(action, decision, personnes);
  }

  /**
   * GET /v1/actions/{id}/attente : rend la main dès que la décision tombe, ou après `timeout_s`
   * (25 s au plus, openapi). Le hook boucle jusqu'à 45 s puis refuse avec `raison`.
   */
  async function attendre(action_id: string, poste_id: string, timeout_s = 20): Promise<ReponseAction> {
    const limite = Date.now() + Math.min(Math.max(timeout_s, 0), 25) * 1000;
    for (;;) {
      const a = await m.action(action_id);
      if (!a || a.poste_id !== poste_id) throw new ErreurDecision(404, 'Action inconnue.');
      const poste = (await m.poste(poste_id))!;
      const personnes = await m.personnes(poste.organisation_id);
      const d = (await m.decisionsDuPoste(poste_id)).find((x) => x.action_id === action_id) ?? null;
      if (d) await aJour(d);
      const a2 = (await m.action(action_id))!;
      const reste = limite - Date.now();
      if (a2.etat !== 'en_attente' || reste <= 0) return reponse(a2, d ? await m.decision(d.id) : null, personnes);
      // Réveil par la décision, ou relecture toutes les secondes (plusieurs instances du service).
      await new Promise<void>((resolve) => {
        const fin = () => { clearTimeout(minuteur); attentes.get(action_id)?.delete(fin); resolve(); };
        const minuteur = setTimeout(fin, Math.min(reste, 1000));
        attentes.set(action_id, (attentes.get(action_id) ?? new Set()).add(fin));
      });
    }
  }

  /** GET /v1/postes/moi/demandes : panneau salarié (en attente, ou décidées dans l'heure). */
  async function demandesDuPoste(poste_id: string): Promise<Demande[]> {
    const poste = await m.poste(poste_id);
    if (!poste) return [];
    const personnes = await m.personnes(poste.organisation_id);
    const out: Demande[] = [];
    for (const d0 of await m.decisionsDuPoste(poste_id)) {
      const d = await aJour(d0);
      if (d.resultat && maintenant().getTime() - Date.parse(d.decidee_le!) > RELANCE_MS) continue;
      if (d.resultat === 'annulee') continue;
      out.push({
        decision_id: d.id,
        ce_que_l_ia_voulait_faire: d.question,
        a_qui: prenom(personnes.find((p) => p.id === d.demandee_a[0])),
        expire_le: d.expire_le,
        resultat: (d.resultat ?? 'en_attente') as Demande['resultat'],
        mot_du_salarie: d.mot_du_salarie,
      });
    }
    return out;
  }

  /** POST /v1/decisions/{id}/mot : « C'est le client qui l'a demandé ». */
  async function motDuSalarie(decision_id: string, poste_id: string, mot: string): Promise<void> {
    const d = await m.decision(decision_id);
    if (!d || d.poste_id !== poste_id) throw new ErreurDecision(404, 'Demande inconnue.');
    const propre = mot.replace(/\s+/g, ' ').trim().slice(0, 280);
    if (!propre) throw new ErreurDecision(400, 'Le mot est vide.');
    await m.majDecision(decision_id, { mot_du_salarie: propre });
  }

  // ------------------------------------------------------------ côté dirigeant

  async function verifierDecideur(d: Decision, personne_id: string): Promise<Personne> {
    const p = (await m.personnes(d.organisation_id)).find((x) => x.id === personne_id);
    if (!p || p.role === 'salarie') throw new ErreurDecision(403, 'Seuls le dirigeant ou le prestataire peuvent décider.');
    if (!d.demandee_a.includes(personne_id) && !(p.role === 'dirigeant' || p.role === 'associe')) {
      throw new ErreurDecision(403, 'Cette demande ne vous a pas été adressée.');
    }
    return p;
  }

  /** POST /v1/decisions/{id} : Bloquer ou Autoriser quand même. */
  async function decider(decision_id: string, personne_id: string, resultat: 'autorisee' | 'refusee', via: 'telephone' | 'console'): Promise<Decision> {
    const d0 = await m.decision(decision_id);
    if (!d0) throw new ErreurDecision(404, 'Décision inconnue.');
    const p = await verifierDecideur(d0, personne_id);
    const d = await aJour(d0);
    if (d.resultat) throw new ErreurDecision(409, d.resultat === 'expiree' ? 'Trop tard : la demande a expiré.' : 'Cette demande a déjà été décidée.');
    const ok = await clore(d, resultat, personne_id, via, resultat === 'refusee' ? MESSAGES.refus(p.nom) : undefined);
    if (!ok) throw new ErreurDecision(409, 'Cette demande vient d’être décidée par quelqu’un d’autre.');
    return (await m.decision(decision_id))!;
  }

  /** POST /v1/decisions/{id}/revenir : pendant 24 h. Ne rejoue jamais l'action. */
  async function revenir(decision_id: string, personne_id: string, resultat: 'autorisee' | 'refusee'): Promise<Decision> {
    const d = await m.decision(decision_id);
    if (!d) throw new ErreurDecision(404, 'Décision inconnue.');
    await verifierDecideur(d, personne_id);
    if (!d.revisable_jusquau || maintenant().getTime() > Date.parse(d.revisable_jusquau)) {
      throw new ErreurDecision(409, 'Plus de 24 heures après la décision : elle ne peut plus être changée.');
    }
    // Un nouvel accord ouvre une relance d'une heure ; un refus ferme celle qui restait.
    await m.majDecision(decision_id, { resultat, par: personne_id, decidee_le: iso(), relance_utilisee_le: resultat === 'refusee' ? iso() : null });
    return (await m.decision(decision_id))!;
  }

  /** GET /v1/decisions : en attente (pour cette personne) ou récentes. */
  async function decisionsPour(organisation_id: string, personne_id: string, etat: 'en_attente' | 'recentes' = 'en_attente'): Promise<Decision[]> {
    const toutes = await Promise.all((await m.decisionsDeLOrganisation(organisation_id)).map(aJour));
    const p = (await m.personnes(organisation_id)).find((x) => x.id === personne_id);
    const dirigeant = p?.role === 'dirigeant' || p?.role === 'associe';
    // Seen by the leaders, or by whoever was asked: never by the other employees.
    const visible = (d: Decision) => dirigeant || d.demandee_a.includes(personne_id);
    if (etat === 'recentes') return toutes.filter((d) => d.resultat && visible(d)).slice(0, 20);
    return toutes.filter((d) => !d.resultat && visible(d));
  }

  /** Le disjoncteur s'ouvre : toutes les demandes en cours sont refusées. */
  async function couperTout(organisation_id: string, par: string): Promise<number> {
    let n = 0;
    for (const d of await m.decisionsOuvertes()) {
      if (d.organisation_id === organisation_id && (await clore(d, 'refusee', par, 'disjoncteur', MESSAGES.disjoncteur))) n++;
    }
    return n;
  }

  // ------------------------------------------------------------ minuteur

  /** À appeler toutes les 15 s environ : rappels à mi-délai, décisions expirées, demandes de la nuit au matin. */
  async function tick(): Promise<{ rappels: number; expirees: number; matin: number }> {
    let rappels = 0, expirees = 0, matin = 0;
    const t = maintenant().getTime();
    const auMatin = new Map<string, Decision[]>();
    for (const d of await m.decisionsOuvertes()) {
      if (Date.parse(d.expire_le) <= t) {
        await aJour(d);
        expirees++;
        continue;
      }
      if (!d.notifiee_le) {
        // Fin des heures calmes : la demande de la nuit part maintenant.
        if (d.notification_reportee_a && t >= Date.parse(d.notification_reportee_a)
          && (await m.majDecision(d.id, { notifiee_le: iso() }, { notifiee_le: null }))) {
          auMatin.set(d.organisation_id, [...(auMatin.get(d.organisation_id) ?? []), d]);
        }
        continue;
      }
      const debut = Date.parse(d.notifiee_le);
      const milieu = debut + (Date.parse(d.expire_le) - debut) / 2;
      if (!d.rappel_envoye_le && t >= milieu) {
        if (!(await m.majDecision(d.id, { rappel_envoye_le: iso() }, { rappel_envoye_le: null }))) continue;
        // Regroupement (#33) : un rappel récent pour la même IA sur ce poste couvre celui-ci.
        const voisines = await m.decisionsDuPoste(d.poste_id);
        if (voisines.some((x) => x.id !== d.id && x.agent === d.agent && x.rappel_envoye_le && t - Date.parse(x.rappel_envoye_le) < REGROUPEMENT_MS)) continue;
        // Au prestataire aussi s'il peut décider.
        const personnes = await m.personnes(d.organisation_id);
        const prestataires = personnes.filter((p) => p.role === 'prestataire' && p.peut_decider && !d.demandee_a.includes(p.id)).map((p) => p.id);
        if (prestataires.length) await m.majDecision(d.id, { demandee_a: [...d.demandee_a, ...prestataires] });
        const poste = (await m.poste(d.poste_id))!;
        const action = await m.action(d.action_id);
        await prevenir([...d.demandee_a, ...prestataires], d, poste, action?.regle_cle ?? '', true);
        rappels++;
      }
    }
    // Au matin, une seule alerte par organisation, même s'il y a plusieurs demandes de la nuit.
    for (const [org, ds] of auMatin) {
      const ids = [...new Set(ds.flatMap((d) => d.demandee_a))];
      if (ds.length === 1) {
        const action = await m.action(ds[0].action_id);
        await prevenir(ids, ds[0], (await m.poste(ds[0].poste_id))!, action?.regle_cle ?? '');
      } else {
        const alerte: NouvelleAlerte = {
          organisation_id: org,
          type: 'decision',
          objet_id: ds[0].id,
          titre: 'Aether : des actions attendent votre accord',
          texte: `${ds.length} actions attendent votre accord depuis hier soir ou le week-end.`,
          conseil: 'Nous vous conseillons de bloquer.',
          url: `${deps.urlTelephone.replace(/\/$/, '')}/`,
        };
        for (const id of ids) await deps.notify(id, alerte);
      }
      matin += ds.length;
    }
    return { rappels, expirees, matin };
  }

  return { verifierAction, attendre, demandesDuPoste, motDuSalarie, decider, revenir, decisionsPour, couperTout, tick, decideurs, prevenir, aJour, clore };
}

export type Circuit = ReturnType<typeof creerCircuit>;
