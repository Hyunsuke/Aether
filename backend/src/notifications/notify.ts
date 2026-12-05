// Service de notifications : la seule façon de prévenir quelqu'un (issue #11).
//
//   const { notify, vider } = creerNotifications(deps);
//   await notify(personne_id, alerte);   // une action à valider, « C'est moi », un poste silencieux…
//   setInterval(vider, 15_000);          // envoie les alertes différées par la limite d'une par minute
//
// Règles :
//  - jamais plus d'une notification par minute et par personne : les suivantes sont différées,
//    puis regroupées en une seule (« 3 alertes vous attendent ») ;
//  - le titre et le texte ne contiennent jamais de contenu : ni fichier, ni commande, ni adresse
//    (ils partent chez Apple, Google, Mozilla ou ntfy.sh) ; sinon `notify` lève une erreur ;
//  - canaux, dans l'ordre (docs/decisions/alertes-telephone.md) : notification web sur les
//    téléphones abonnés, sinon ntfy, sinon email. Email en plus si `aussi_par_email`.

import crypto from 'node:crypto';
import { envoyerNtfy } from './ntfy.ts';
import { envoyerPush, type ClesVapid } from './webpush.ts';
import type { Alerte, Canal, Destinataire, NouvelleAlerte, Resultat } from './types.ts';

/** Stockage des alertes (table Alerte de Patrick). `MemoireAlertes` en donne une version en mémoire. */
export interface MagasinAlertes {
  ajouter(a: Alerte): Promise<void>;
  /** Date d'envoi de la dernière alerte envoyée à cette personne, ou null. */
  derniereEnvoyee(personne_id: string): Promise<string | null>;
  /** Alertes différées (envoyee_le null), toutes personnes confondues. */
  differees(): Promise<Alerte[]>;
  marquerEnvoyee(ids: string[], canal: Canal | null, le: string): Promise<void>;
}

export interface DepsNotifications {
  /** Personne à prévenir, avec ses téléphones abonnés. */
  destinataire(personne_id: string): Promise<Destinataire | null>;
  alertes: MagasinAlertes;
  /** Oublier un abonnement que le téléphone a résilié (réponse 404 ou 410). */
  oublierAppareil?(personne_id: string, endpoint: string): Promise<void>;
  /** Service d'emails de Patrick (#31). */
  envoyerEmail?(m: { a: string; sujet: string; texte: string; lien: string }): Promise<boolean>;
  vapid?: ClesVapid | null;
  ntfy?: { base?: string } | null;
  /** Adresse de la page téléphone, pour le lien « N alertes vous attendent ». */
  urlTelephone?: string;
  maintenant?: () => Date;
  fetchFn?: typeof fetch;
}

export const UNE_MINUTE = 60_000;

export class ErreurContenu extends Error {}

// Un nom de fichier, un chemin, une adresse, une commande : rien de tout cela ne sort.
const CONTENU = [
  { r: /[\/\\]/, quoi: 'un chemin' },
  { r: /https?:|www\./i, quoi: 'une adresse web' },
  { r: /\S@\S/, quoi: 'une adresse email' },
  { r: /\b[\w-]+\.(zip|pdf|csv|xlsx?|docx?|txt|json|env|pem|key|sql|md|ts|js|py|sh|png|jpe?g)\b/i, quoi: 'un nom de fichier' },
  { r: /\.[a-z]{2,}\b(?!\s)/i, quoi: 'un domaine' },
  { r: /\b(curl|wget|scp|rsync|sudo|rm|git|ssh|cat|python3?|node)\s/i, quoi: 'une commande' },
  { r: /[`{}<>|$]/, quoi: 'du code' },
];

/** Vérifie qu'un texte de notification ne transporte aucun contenu. Lève ErreurContenu sinon. */
export function verifierSansContenu(texte: string, max: number): void {
  if (texte.length > max) throw new ErreurContenu(`Texte de notification trop long (${texte.length} > ${max}).`);
  for (const { r, quoi } of CONTENU) {
    if (r.test(texte)) throw new ErreurContenu(`Une notification ne doit pas contenir ${quoi} : « ${texte} ».`);
  }
}

export function creerNotifications(deps: DepsNotifications) {
  const maintenant = deps.maintenant ?? (() => new Date());

  async function envoyer(dest: Destinataire, m: { titre: string; texte: string; url: string; tag: string }, email: boolean): Promise<Canal | null> {
    let canal: Canal | null = null;
    if (deps.vapid) {
      for (const abo of dest.appareils) {
        const r = await envoyerPush(abo, m, deps.vapid, deps.fetchFn);
        if (r === 'envoyee') canal = 'push';
        if (r === 'abonnement_perime') await deps.oublierAppareil?.(dest.id, abo.endpoint);
      }
    }
    if (!canal && dest.ntfy_sujet && (await envoyerNtfy(dest.ntfy_sujet, m, { base: deps.ntfy?.base, fetchFn: deps.fetchFn }))) canal = 'ntfy';
    if ((email || !canal) && dest.email && deps.envoyerEmail) {
      const ok = await deps.envoyerEmail({ a: dest.email, sujet: m.titre, texte: m.texte, lien: m.url });
      if (ok && !canal) canal = 'email';
    }
    return canal;
  }

  /** Prévient une personne. Ne renvoie jamais d'erreur d'envoi : `impossible` si aucun canal n'a marché. */
  async function notify(personne_id: string, nouvelle: NouvelleAlerte): Promise<Resultat> {
    verifierSansContenu(nouvelle.titre, 80);
    verifierSansContenu(nouvelle.texte, 200);
    const t = maintenant();
    const alerte: Alerte = { ...nouvelle, id: crypto.randomUUID(), personne_id, canal: null, cree_le: t.toISOString(), envoyee_le: null, lue_le: null };

    const derniere = await deps.alertes.derniereEnvoyee(personne_id);
    if (!nouvelle.urgente && derniere && t.getTime() - Date.parse(derniere) < UNE_MINUTE) {
      await deps.alertes.ajouter(alerte);
      return { etat: 'differee', canal: null, alerte_id: alerte.id };
    }

    const dest = await deps.destinataire(personne_id);
    const canal = dest ? await envoyer(dest, { titre: alerte.titre, texte: alerte.texte, url: alerte.url, tag: alerte.objet_id }, !!nouvelle.aussi_par_email) : null;
    alerte.canal = canal;
    // Même en échec, l'alerte compte comme envoyée : on ne réessaie pas en boucle.
    alerte.envoyee_le = t.toISOString();
    await deps.alertes.ajouter(alerte);
    return { etat: canal ? 'envoyee' : 'impossible', canal, alerte_id: alerte.id };
  }

  /** Envoie les alertes différées dont la minute est passée, regroupées par personne. */
  async function vider(): Promise<number> {
    const t = maintenant();
    const parPersonne = new Map<string, Alerte[]>();
    for (const a of await deps.alertes.differees()) parPersonne.set(a.personne_id, [...(parPersonne.get(a.personne_id) ?? []), a]);
    let envoyees = 0;
    for (const [personne_id, liste] of parPersonne) {
      const derniere = await deps.alertes.derniereEnvoyee(personne_id);
      if (derniere && t.getTime() - Date.parse(derniere) < UNE_MINUTE) continue;
      const dest = await deps.destinataire(personne_id);
      const seule = liste.length === 1 ? liste[0] : null;
      const m = seule
        ? { titre: seule.titre, texte: seule.texte, url: seule.url, tag: seule.objet_id }
        : { titre: `Aether : ${liste.length} alertes vous attendent`, texte: 'Plusieurs points attendent votre réponse. Touchez pour les voir.', url: deps.urlTelephone ?? liste[0].url, tag: 'groupe' };
      const canal = dest ? await envoyer(dest, m, liste.some((a) => a.aussi_par_email)) : null;
      await deps.alertes.marquerEnvoyee(liste.map((a) => a.id), canal, t.toISOString());
      envoyees++;
    }
    return envoyees;
  }

  return { notify, vider };
}

/** Stockage en mémoire : tests, serveur factice. Le vrai service utilise la table Alerte. */
export class MemoireAlertes implements MagasinAlertes {
  liste: Alerte[] = [];
  async ajouter(a: Alerte) { this.liste.push(a); }
  async derniereEnvoyee(personne_id: string) {
    const dates = this.liste.filter((a) => a.personne_id === personne_id && a.envoyee_le).map((a) => a.envoyee_le!);
    return dates.length ? dates.sort().at(-1)! : null;
  }
  async differees() { return this.liste.filter((a) => !a.envoyee_le); }
  async marquerEnvoyee(ids: string[], canal: Canal | null, le: string) {
    for (const a of this.liste) if (ids.includes(a.id)) Object.assign(a, { canal, envoyee_le: le });
  }
}
