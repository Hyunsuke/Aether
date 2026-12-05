// Cas limites (issue #34) : ordinateur silencieux, Aether arrêté, IA inconnue.
// Référence : docs/data-model.md (Poste.etat, IA trouvée, Commande) et docs/events.md
// (poste.signal, agent.arret, ia.inconnue).
//
//  - Ordinateur sans signal : « éteint » sans alerte tant qu'il manque moins de 3 jours ouvrés,
//    puis « silencieux » : une alerte « À regarder » (En congé, Renvoyer le lien), hors heures calmes.
//  - Aether arrêté alors que l'ordinateur tourne : alerte immédiate, même la nuit.
//  - IA inconnue avec hooks : ses actions passent en mode prudent (`modePrudent`).
//  - IA inconnue sans hooks : alerte « À regarder » : « Elle peut rester » ou « La retirer »
//    (commande `retirer_ia`, appliquée par l'agent Mac).

import crypto from 'node:crypto';
import type { NouvelleAlerte } from '../notifications/types.ts';
import type { MagasinDecisions } from './magasin.ts';
import { MemoireDecisions } from './magasin.ts';
import { AGENTS_CONNUS, ErreurDecision, prenomDu } from './circuit.ts';
import { dansHeuresCalmes } from './calme.ts';
import type { Personne, Poste, Reglages } from './types.ts';

export { AGENTS_CONNUS };
/** Sans signal depuis plus longtemps (un signal toutes les 15 minutes), l'ordinateur n'est plus « actif ». */
export const SIGNAL_PERDU_MS = 60 * 60_000;
export const JOURS_OUVRES_SILENCIEUX = 3;

export type EtatPoste = 'actif' | 'eteint' | 'silencieux' | 'aether_arrete' | 'en_conge' | 'retire';

export interface PosteSuivi extends Poste {
  dernier_signal_le: string;
  /** Date (AAAA-MM-JJ) incluse ; alertes en pause jusque-là. */
  en_conge_jusquau: string | null;
  retire: boolean;
  /** Posé par `agent.arret`, effacé au signal suivant. */
  aether_arrete_le: string | null;
  /** Alerte « silencieux » déjà envoyée pour ce silence (effacée au signal suivant). */
  alerte_silencieux_le: string | null;
}

export type CategorieIa = 'application' | 'agent_ligne_de_commande' | 'editeur_de_code' | 'modele_local' | 'extension' | 'programme_inconnu';

export interface IaTrouvee {
  id: string;
  poste_id: string;
  organisation_id: string;
  cle: string;
  nom: string;
  editeur: string;
  categorie: CategorieIa;
  indices: number[];
  statut: 'ok' | 'a_regarder' | 'bloque';
  pourquoi: string;
  correction: string | null;
  controle: 'action_par_action' | 'detection_et_coupure' | 'detection_seule';
  details_techniques: string[];
  fournisseurs: string[];
  premiere_vue_le: string;
  derniere_vue_le: string;
  validee_par: string | null;
  validee_le: string | null;
  /** Alerte envoyée au dirigeant (ou couverte par celle d'un autre poste). */
  alerte_envoyee_le: string | null;
}

export interface Commande {
  id: string;
  poste_id: string;
  type: 'couper_tout' | 'retablir' | 'arreter_programme' | 'corriger' | 'retirer_ia';
  parametres: Record<string, unknown>;
  etat: 'en_attente' | 'appliquee' | 'echec';
  creee_par: string | null;
  creee_le: string;
}

/** Événements du poste (docs/events.md §2) utiles ici. */
export type EvenementPoste =
  | { type: 'poste.signal'; donnees?: Record<string, unknown> }
  | { type: 'agent.arret'; donnees: { raison: 'arret_utilisateur' | 'mise_a_jour' | 'extinction' | 'erreur' } }
  | { type: 'ia.inconnue'; donnees: { cle: string; nom: string; indices?: number[]; a_des_hooks: boolean; details_techniques?: string[] } };

export interface MagasinCasLimites extends MagasinDecisions {
  postesSuivis(): Promise<PosteSuivi[]>;
  posteSuivi(id: string): Promise<PosteSuivi | null>;
  majPoste(id: string, champs: Partial<PosteSuivi>): Promise<void>;
  ia(id: string): Promise<IaTrouvee | null>;
  iasDeLOrganisation(organisation_id: string): Promise<IaTrouvee[]>;
  ajouterIa(ia: IaTrouvee): Promise<void>;
  /** Comme majDecision : seulement si `si` correspond encore. */
  majIa(id: string, champs: Partial<IaTrouvee>, si?: Partial<IaTrouvee>): Promise<boolean>;
  ajouterCommande(c: Commande): Promise<void>;
}

export class MemoireCasLimites extends MemoireDecisions implements MagasinCasLimites {
  postesSuivisParId = new Map<string, PosteSuivi>();
  ias = new Map<string, IaTrouvee>();
  commandes: Commande[] = [];

  /** Ajoute un poste suivi (et le poste vu par le circuit). */
  suivre(p: PosteSuivi) { this.postesSuivisParId.set(p.id, { ...p }); this.postes.set(p.id, p); }
  async postesSuivis() { return [...this.postesSuivisParId.values()].map((p) => ({ ...p })); }
  async posteSuivi(id: string) { const p = this.postesSuivisParId.get(id); return p ? { ...p } : null; }
  async majPoste(id: string, champs: Partial<PosteSuivi>) { const p = this.postesSuivisParId.get(id); if (p) Object.assign(p, champs); }
  async ia(id: string) { const i = this.ias.get(id); return i ? { ...i } : null; }
  async iasDeLOrganisation(org: string) { return [...this.ias.values()].filter((i) => i.organisation_id === org).map((i) => ({ ...i })); }
  async ajouterIa(ia: IaTrouvee) { this.ias.set(ia.id, { ...ia }); }
  async majIa(id: string, champs: Partial<IaTrouvee>, si: Partial<IaTrouvee> = {}) {
    const i = this.ias.get(id);
    if (!i) return false;
    for (const [k, v] of Object.entries(si)) if ((i as unknown as Record<string, unknown>)[k] !== v) return false;
    Object.assign(i, champs);
    return true;
  }
  async ajouterCommande(c: Commande) { this.commandes.push({ ...c }); }
}

// ---------------------------------------------------------------- jours ouvrés

function jourLocal(date: Date, fuseau: string): { cle: string; semaine: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(date);
  const p = (t: string) => parts.find((x) => x.type === t)!.value;
  return { cle: `${p('year')}-${p('month')}-${p('day')}`, semaine: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p('weekday')) };
}

/**
 * Jours ouvrés (lundi à vendredi) entièrement écoulés sans signal : ceux d'après le jour du dernier
 * signal et d'avant aujourd'hui. Signal vendredi soir → mercredi : 2 (lundi, mardi) ; jeudi : 3.
 */
export function joursOuvresSansSignal(depuis: Date, maintenant: Date, fuseau = 'Europe/Paris'): number {
  const debut = jourLocal(depuis, fuseau).cle;
  const fin = jourLocal(maintenant, fuseau).cle;
  let n = 0;
  // Pas d'un jour à midi UTC : pas de souci de changement d'heure. 60 jours au plus suffisent.
  let t = Date.parse(`${debut}T12:00:00Z`) + 86_400_000;
  for (let i = 0; i < 60; i++, t += 86_400_000) {
    const j = jourLocal(new Date(t), 'UTC');
    if (j.cle >= fin) break;
    if (j.semaine >= 1 && j.semaine <= 5) n++;
  }
  return n;
}

/** État calculé d'un poste (data-model : Poste.etat). */
export function etatDuPoste(p: PosteSuivi, maintenant: Date, fuseau = 'Europe/Paris'): EtatPoste {
  if (p.retire) return 'retire';
  const aujourdhui = jourLocal(maintenant, fuseau).cle;
  if (p.en_conge_jusquau && p.en_conge_jusquau >= aujourdhui) return 'en_conge';
  if (p.aether_arrete_le) return 'aether_arrete';
  if (maintenant.getTime() - Date.parse(p.dernier_signal_le) < SIGNAL_PERDU_MS) return 'actif';
  // Le silence compte à partir du dernier signal, ou de la fin du congé s'il est plus récent.
  let depuis = new Date(p.dernier_signal_le);
  if (p.en_conge_jusquau) {
    const finConge = new Date(`${p.en_conge_jusquau}T23:00:00Z`);
    if (finConge > depuis) depuis = finConge;
  }
  return joursOuvresSansSignal(depuis, maintenant, fuseau) >= JOURS_OUVRES_SILENCIEUX ? 'silencieux' : 'eteint';
}

// ---------------------------------------------------------------- service

export interface DepsCasLimites {
  magasin: MagasinCasLimites;
  notify: (personne_id: string, alerte: NouvelleAlerte) => Promise<unknown>;
  urlTelephone: string;
  /** Adresse de la console, pour les alertes qui se règlent sur l'écran Ordinateurs. */
  urlConsole: string;
  maintenant?: () => Date;
}

export const PHRASES = {
  silencieux: (prenom: string) => `L’ordinateur de ${prenom} ne donne plus de nouvelles depuis 3 jours ouvrés.`,
  silencieux_conseil: (prenom: string) => `${prenom} est en congé ? Indiquez-le. Sinon, renvoyez le lien d’installation.`,
  arrete: (prenom: string) => `Aether a été arrêté sur l’ordinateur de ${prenom}, qui reste allumé. Ses assistants d’IA ne sont plus vérifiés.`,
  arrete_erreur: (prenom: string) => `Aether s’est arrêté par erreur sur l’ordinateur de ${prenom}. Ses assistants d’IA ne sont plus vérifiés.`,
  arrete_conseil: (prenom: string) => `Demandez à ${prenom} de redémarrer l’ordinateur.`,
  ia_inconnue: (prenom: string) => `Une IA inconnue est apparue sur l’ordinateur de ${prenom}.`,
  ia_conseil: 'Si personne ne la connaît, retirez-la.',
  ia_pourquoi: (nom: string) => `${nom} parle à un fournisseur d’IA, mais Aether ne la connaît pas et ne peut pas vérifier ce qu’elle envoie.`,
  ia_pourquoi_hooks: (nom: string) => `${nom} n’est pas encore connue d’Aether : ses envois et ses suppressions passent par vous.`,
};

export function creerCasLimites(deps: DepsCasLimites) {
  const m = deps.magasin;
  const maintenant = deps.maintenant ?? (() => new Date());
  const iso = () => maintenant().toISOString();
  const url = (base: string, chemin: string) => `${base.replace(/\/$/, '')}${chemin}`;

  async function decideurs(organisation_id: string): Promise<Personne[]> {
    return (await m.personnes(organisation_id)).filter((p) => p.role === 'dirigeant' || p.role === 'associe' || (p.role === 'prestataire' && p.peut_decider));
  }

  async function prevenir(organisation_id: string, alerte: Omit<NouvelleAlerte, 'organisation_id'>) {
    for (const p of await decideurs(organisation_id)) await deps.notify(p.id, { organisation_id, ...alerte });
  }

  async function verifierDecideur(organisation_id: string, personne_id: string): Promise<Personne> {
    const p = (await m.personnes(organisation_id)).find((x) => x.id === personne_id);
    if (!p || p.role === 'salarie' || (p.role === 'prestataire' && !p.peut_decider)) {
      throw new ErreurDecision(403, 'Seuls le dirigeant ou le prestataire peuvent le faire.');
    }
    return p;
  }

  const calme = (r: Reglages) => dansHeuresCalmes(maintenant(), r.heures_calmes, r.fuseau);

  // ------------------------------------------------------------ IA inconnue

  /**
   * Mode prudent pour une IA à hooks qu'Aether ne connaît pas (#34), tant que personne n'a dit
   * « Elle peut rester ». À passer au circuit : `verifierAction(poste, a, { mode_prudent })`.
   */
  async function modePrudent(poste_id: string, agent: string): Promise<boolean> {
    if ((AGENTS_CONNUS as readonly string[]).includes(agent)) return false;
    const poste = await m.poste(poste_id);
    if (!poste) return true;
    const ias = await m.iasDeLOrganisation(poste.organisation_id);
    return !ias.some((i) => i.cle === agent && i.statut === 'ok');
  }

  async function surIaInconnue(poste: PosteSuivi, d: Extract<EvenementPoste, { type: 'ia.inconnue' }>['donnees']) {
    const t = iso();
    const ias = await m.iasDeLOrganisation(poste.organisation_id);
    const ici = ias.find((i) => i.poste_id === poste.id && i.cle === d.cle);
    if (ici) {
      await m.majIa(ici.id, { derniere_vue_le: t });
      return;
    }
    // Déjà jugée ailleurs dans l'entreprise : on applique le même choix, sans redemander.
    const ailleurs = ias.filter((i) => i.cle === d.cle);
    const gardee = ailleurs.find((i) => i.statut === 'ok');
    const retiree = ailleurs.find((i) => i.statut === 'bloque');
    const ia: IaTrouvee = {
      id: crypto.randomUUID(), poste_id: poste.id, organisation_id: poste.organisation_id, cle: d.cle, nom: d.nom, editeur: 'Inconnu',
      categorie: d.a_des_hooks ? 'agent_ligne_de_commande' : 'programme_inconnu', indices: d.indices ?? [],
      statut: gardee ? 'ok' : retiree ? 'bloque' : 'a_regarder',
      pourquoi: d.a_des_hooks ? PHRASES.ia_pourquoi_hooks(d.nom) : PHRASES.ia_pourquoi(d.nom),
      correction: null, controle: d.a_des_hooks ? 'action_par_action' : 'detection_et_coupure',
      details_techniques: d.details_techniques ?? [], fournisseurs: [], premiere_vue_le: t, derniere_vue_le: t,
      validee_par: gardee?.validee_par ?? null, validee_le: gardee ? t : null,
      // Avec hooks : le mode prudent suffit, chaque action sensible demandera l'accord.
      alerte_envoyee_le: d.a_des_hooks || gardee || retiree ? t : null,
    };
    // Une seule alerte par IA dans l'entreprise : celle d'un autre poste couvre celui-ci.
    const dejaSignalee = ailleurs.find((i) => i.statut === 'a_regarder' && i.alerte_envoyee_le);
    if (!ia.alerte_envoyee_le && dejaSignalee) ia.alerte_envoyee_le = dejaSignalee.alerte_envoyee_le;
    await m.ajouterIa(ia);
    if (retiree) await commander(poste.id, 'retirer_ia', { ia_cle: ia.cle }, retiree.validee_par);
    if (!ia.alerte_envoyee_le && !calme(await m.reglages(poste.organisation_id))) await alerterIa(ia, poste);
  }

  async function alerterIa(ia: IaTrouvee, poste: Poste) {
    if (!(await m.majIa(ia.id, { alerte_envoyee_le: iso() }, { alerte_envoyee_le: null }))) return;
    await prevenir(ia.organisation_id, {
      type: 'ia_inconnue', objet_id: ia.id,
      titre: 'Aether : une IA inconnue est apparue',
      texte: PHRASES.ia_inconnue(prenomDu(poste)),
      conseil: PHRASES.ia_conseil,
      url: url(deps.urlTelephone, `/ias/${ia.id}`),
    });
  }

  async function commander(poste_id: string, type: Commande['type'], parametres: Record<string, unknown>, par: string | null) {
    const c: Commande = { id: crypto.randomUUID(), poste_id, type, parametres, etat: 'en_attente', creee_par: par, creee_le: iso() };
    await m.ajouterCommande(c);
    return c;
  }

  /** POST /v1/ias/{id}/valider : « Elle peut rester ». Vaut pour les autres postes de l'entreprise. */
  async function garderIa(ia_id: string, personne_id: string): Promise<IaTrouvee> {
    const ia = await m.ia(ia_id);
    if (!ia) throw new ErreurDecision(404, 'IA inconnue.');
    await verifierDecideur(ia.organisation_id, personne_id);
    const t = iso();
    for (const i of await m.iasDeLOrganisation(ia.organisation_id)) {
      if (i.cle === ia.cle && i.statut === 'a_regarder') await m.majIa(i.id, { statut: 'ok', validee_par: personne_id, validee_le: t });
    }
    return (await m.ia(ia_id))!;
  }

  /** POST /v1/ias/{id}/retirer : « La retirer ». L'agent Mac arrête le programme sur chaque poste. */
  async function retirerIa(ia_id: string, personne_id: string): Promise<Commande[]> {
    const ia = await m.ia(ia_id);
    if (!ia) throw new ErreurDecision(404, 'IA inconnue.');
    await verifierDecideur(ia.organisation_id, personne_id);
    const out: Commande[] = [];
    for (const i of await m.iasDeLOrganisation(ia.organisation_id)) {
      if (i.cle !== ia.cle || i.statut === 'bloque') continue;
      await m.majIa(i.id, { statut: 'bloque', validee_par: personne_id, validee_le: iso() });
      out.push(await commander(i.poste_id, 'retirer_ia', { ia_cle: i.cle }, personne_id));
    }
    return out;
  }

  // ------------------------------------------------------------ événements

  /** Appelé par POST /v1/evenements pour chaque événement nouveau (les doublons sont déjà écartés). */
  async function surEvenement(poste_id: string, e: EvenementPoste): Promise<void> {
    const poste = await m.posteSuivi(poste_id);
    if (!poste) throw new ErreurDecision(404, 'Poste inconnu.');
    const t = iso();
    if (e.type === 'poste.signal') {
      await m.majPoste(poste_id, { dernier_signal_le: t, aether_arrete_le: null, alerte_silencieux_le: null });
      return;
    }
    if (e.type === 'agent.arret') {
      await m.majPoste(poste_id, { dernier_signal_le: t });
      // Mise à jour ou extinction de l'ordinateur : rien d'anormal.
      if (e.donnees.raison !== 'arret_utilisateur' && e.donnees.raison !== 'erreur') return;
      if (poste.aether_arrete_le) return; // déjà signalé
      await m.majPoste(poste_id, { aether_arrete_le: t });
      const prenom = prenomDu(poste);
      // Les hooks laissent passer quand Aether ne répond pas : alerte immédiate, même la nuit.
      await prevenir(poste.organisation_id, {
        type: 'aether_arrete', objet_id: poste.id,
        titre: 'Aether : la protection est arrêtée',
        texte: e.donnees.raison === 'erreur' ? PHRASES.arrete_erreur(prenom) : PHRASES.arrete(prenom),
        conseil: PHRASES.arrete_conseil(prenom),
        url: url(deps.urlConsole, `/ordinateurs/${poste.id}`),
        urgente: true,
        aussi_par_email: true,
      });
      return;
    }
    if (e.type === 'ia.inconnue') {
      await m.majPoste(poste_id, { dernier_signal_le: t });
      await surIaInconnue(poste, e.donnees);
    }
  }

  /** PATCH /v1/postes/{id} { en_conge_jusquau } : « En congé ». null pour annuler. */
  async function mettreEnConge(poste_id: string, personne_id: string, jusquau: string | null): Promise<PosteSuivi> {
    const poste = await m.posteSuivi(poste_id);
    if (!poste) throw new ErreurDecision(404, 'Poste inconnu.');
    await verifierDecideur(poste.organisation_id, personne_id);
    if (jusquau !== null && !/^\d{4}-\d{2}-\d{2}$/.test(jusquau)) throw new ErreurDecision(400, 'Date de retour invalide.');
    await m.majPoste(poste_id, { en_conge_jusquau: jusquau, alerte_silencieux_le: null });
    return (await m.posteSuivi(poste_id))!;
  }

  // ------------------------------------------------------------ minuteur

  /** À appeler avec le minuteur du circuit : ordinateurs silencieux, alertes d'IA reportées au matin. */
  async function tick(): Promise<{ silencieux: number; ias: number }> {
    let silencieux = 0, ias = 0;
    const reglages = new Map<string, Reglages>();
    const r = async (org: string) => reglages.get(org) ?? (reglages.set(org, await m.reglages(org)), reglages.get(org)!);
    for (const p of await m.postesSuivis()) {
      const rg = await r(p.organisation_id);
      if (p.alerte_silencieux_le || calme(rg)) continue;
      if (etatDuPoste(p, maintenant(), rg.fuseau) !== 'silencieux') continue;
      await m.majPoste(p.id, { alerte_silencieux_le: iso() });
      const prenom = prenomDu(p);
      await prevenir(p.organisation_id, {
        type: 'poste_silencieux', objet_id: p.id,
        titre: 'Aether : un ordinateur ne donne plus de nouvelles',
        texte: PHRASES.silencieux(prenom),
        conseil: PHRASES.silencieux_conseil(prenom),
        url: url(deps.urlConsole, `/ordinateurs/${p.id}`),
      });
      silencieux++;
    }
    // Alertes d'IA inconnue arrivées pendant les heures calmes.
    const postes = await m.postesSuivis();
    for (const org of new Set(postes.map((p) => p.organisation_id))) {
      if (calme(await r(org))) continue;
      const vues = new Set<string>();
      for (const ia of await m.iasDeLOrganisation(org)) {
        if (ia.statut !== 'a_regarder' || ia.alerte_envoyee_le) continue;
        if (vues.has(ia.cle)) { await m.majIa(ia.id, { alerte_envoyee_le: iso() }); continue; }
        vues.add(ia.cle);
        await alerterIa(ia, postes.find((p) => p.id === ia.poste_id)!);
        ias++;
      }
    }
    return { silencieux, ias };
  }

  return { surEvenement, modePrudent, garderIa, retirerIa, mettreEnConge, tick, etat: (p: PosteSuivi) => etatDuPoste(p, maintenant()) };
}

export type CasLimites = ReturnType<typeof creerCasLimites>;
