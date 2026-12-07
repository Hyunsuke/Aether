// Client du service Aether pour la page téléphone (docs/api/openapi.yaml).
// Sans dépendance au navigateur : testé aussi sous Node contre le serveur factice (test/).

export type Statut = 'ok' | 'a_regarder' | 'bloque';
export type Role = 'dirigeant' | 'associe' | 'prestataire' | 'salarie';

export interface Personne { id: string; nom: string; email: string; role: Role }
export interface Organisation { id: string; nom: string; disjoncteur_ouvert: boolean }
export interface Decision {
  id: string;
  action_id: string;
  question: string;
  pourquoi: string;
  conseil: 'bloquer' | 'autoriser';
  poste: { id: string; nom: string };
  mot_du_salarie: string | null;
  cree_le?: string;
  expire_le: string;
  resultat: 'autorisee' | 'refusee' | 'expiree' | 'annulee' | null;
  par: string | null;
  via: 'telephone' | 'console' | 'delai' | 'disjoncteur' | null;
  decidee_le: string | null;
  revisable_jusquau: string | null;
}
/** IA trouvée sur un poste (openapi : IA). */
export interface IA {
  id: string;
  poste_id: string;
  cle: string;
  nom: string;
  editeur?: string;
  statut: Statut;
  pourquoi: string;
  correction?: string | null;
}
export interface PosteResume { id: string; nom: string }

export interface Reglages { delai_minutes: number; sans_reponse: 'bloquer' | 'laisser_passer' }

/** Les rôles qui peuvent utiliser la page téléphone (jamais un salarié). */
export const ROLES_DECIDEURS: Role[] = ['dirigeant', 'associe', 'prestataire'];

export class ErreurApi extends Error {
  statut: number;
  constructor(statut: number, message: string) {
    super(message);
    this.statut = statut;
  }
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function creerApi(base: string, jeton: () => string | null, fetchFn: typeof fetch = (...a) => fetch(...a)) {
  async function appel<T>(methode: string, chemin: string, corps?: unknown): Promise<T> {
    const j = jeton();
    let res: Response;
    try {
      res = await fetchFn(`${base.replace(/\/$/, '')}${chemin}`, {
        method: methode,
        headers: { ...(corps !== undefined ? { 'content-type': 'application/json' } : {}), ...(j ? { authorization: `Bearer ${j}` } : {}) },
        body: corps === undefined ? undefined : JSON.stringify(corps),
      });
    } catch {
      throw new ErreurApi(0, 'Aether ne répond pas. Vérifiez votre connexion.');
    }
    if (!res.ok) {
      const texte = await res.text();
      let message = 'Aether n’a pas pu le faire.';
      try { message = JSON.parse(texte).erreur ?? message; } catch { /* corps vide */ }
      throw new ErreurApi(res.status, message);
    }
    const texte = await res.text();
    return (texte ? JSON.parse(texte) : undefined) as T;
  }
  const org = (id: string) => `organisation_id=${encodeURIComponent(id)}`;

  return {
    /** Connexion : email et mot de passe, puis attente de « C'est moi » si le service la demande. Renvoie le jeton de session. */
    async connexion(email: string, mot_de_passe: string, opts: { pas_ms?: number; max_ms?: number } = {}): Promise<string> {
      const d = await appel<{ etat: string; demande_id?: string; jeton?: string }>('POST', '/v1/auth/connexion', { email, mot_de_passe });
      // Première connexion, ou « C'est moi » coupé côté service : la session est ouverte tout de suite.
      if (d.etat === 'ouverte' && d.jeton) return d.jeton;
      // Ni session ni demande à attendre : réponse inattendue, on n'interroge pas « /connexion/undefined ».
      if (!d.demande_id) throw new ErreurApi(502, 'Réponse inattendue du service. Réessayez dans un instant.');
      const fin = Date.now() + (opts.max_ms ?? 120_000);
      while (Date.now() < fin) {
        const r = await appel<{ etat: string; jeton?: string }>('GET', `/v1/auth/connexion/${d.demande_id}`);
        if (r.etat === 'ouverte' && r.jeton) return r.jeton;
        if (r.etat === 'refusee') throw new ErreurApi(401, 'Connexion refusée.');
        await attendre(opts.pas_ms ?? 2000);
      }
      throw new ErreurApi(408, 'La connexion n’a pas été confirmée à temps.');
    },
    deconnexion: () => appel<void>('POST', '/v1/auth/deconnexion'),
    moi: () => appel<{ personne: Personne; organisations: Organisation[] }>('GET', '/v1/moi'),
    decisions: (organisation_id: string, etat: 'en_attente' | 'recentes') => appel<Decision[]>('GET', `/v1/decisions?${org(organisation_id)}&etat=${etat}`),
    decider: (id: string, resultat: 'autorisee' | 'refusee') => appel<Decision>('POST', `/v1/decisions/${id}`, { resultat, via: 'telephone' }),
    revenir: (id: string, resultat: 'autorisee' | 'refusee') => appel<Decision>('POST', `/v1/decisions/${id}/revenir`, { resultat }),
    reglages: (organisation_id: string) => appel<Reglages>('GET', `/v1/reglages?${org(organisation_id)}`),
    accueil: (organisation_id: string) => appel<{ disjoncteur_ouvert: boolean }>('GET', `/v1/organisation/accueil?${org(organisation_id)}`),
    disjoncteur: (organisation_id: string, ouvert: boolean) => appel<{ disjoncteur_ouvert: boolean }>('POST', `/v1/organisation/disjoncteur?${org(organisation_id)}`, { ouvert }),
    ias: (organisation_id: string, statut: Statut) => appel<IA[]>('GET', `/v1/ias?${org(organisation_id)}&statut=${statut}`),
    postes: (organisation_id: string) => appel<PosteResume[]>('GET', `/v1/postes?${org(organisation_id)}`),
    /** « Elle peut rester ». */
    garderIa: (id: string) => appel<IA>('POST', `/v1/ias/${id}/valider`),
    /** « La retirer » : l'agent du poste arrête le programme. */
    retirerIa: (id: string) => appel<unknown>('POST', `/v1/ias/${id}/retirer`),
    /** « C'est moi » (ou « Ce n'est pas moi ») pour une connexion demandée ailleurs : 404 si elle a expiré. */
    confirmerConnexion: (demande_id: string, accepter: boolean) =>
      appel<void>('POST', `/v1/auth/connexion/${encodeURIComponent(demande_id)}/confirmer`, { accepter }),
    clePublique: () => appel<{ cle: string }>('GET', '/v1/notifications/cle-publique'),
    abonner: (abonnement: unknown) => appel<void>('POST', '/v1/notifications/abonnements', abonnement),
  };
}

export type Api = ReturnType<typeof creerApi>;

// ---------------------------------------------------------------- phrases

/** « Sans réponse dans 12 minutes, l'action est annulée. » */
export function phraseDelai(expire_le: string, sans_reponse: Reglages['sans_reponse'], maintenant = Date.now()): string {
  const min = Math.max(0, Math.ceil((Date.parse(expire_le) - maintenant) / 60_000));
  const quand = min <= 1 ? 'dans une minute' : `dans ${min} minutes`;
  return sans_reponse === 'laisser_passer' ? `Sans réponse ${quand}, l’action sera autorisée.` : `Sans réponse ${quand}, l’action est annulée.`;
}

/** Part du délai déjà écoulée, de 0 à 1. */
export function delaiEcoule(cree_le: string | undefined, expire_le: string, delai_minutes: number, maintenant = Date.now()): number {
  const debut = cree_le ? Date.parse(cree_le) : Date.parse(expire_le) - delai_minutes * 60_000;
  const total = Date.parse(expire_le) - debut;
  return total > 0 ? Math.min(1, Math.max(0, (maintenant - debut) / total)) : 1;
}

export const heure = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' }).replace(':', ' h ');

/** « Mac de Julie » → « Julie ». */
export const prenomDuPoste = (nom: string) => nom.replace(/^(Mac|PC|Ordinateur|Portable)\s+(de\s+|d’|d')?/i, '').trim() || 'le salarié';

export function phraseResultat(d: Decision): string {
  const qui = prenomDuPoste(d.poste?.nom ?? '');
  switch (d.resultat) {
    case 'refusee': return d.via === 'disjoncteur' ? 'Bloqué : tout a été coupé.' : `Bloqué. L’ordinateur de ${qui} en est informé.`;
    case 'autorisee': return d.via === 'delai' ? 'Autorisé faute de réponse.' : `Autorisé. ${qui} peut relancer l’action.`;
    case 'expiree': return 'Annulé : personne n’a répondu à temps.';
    case 'annulee': return 'Annulé.';
    default: return 'En attente de votre réponse.';
  }
}

export const revisable = (d: Decision, maintenant = Date.now()) =>
  !!d.revisable_jusquau && maintenant < Date.parse(d.revisable_jusquau) && (d.resultat === 'autorisee' || d.resultat === 'refusee');
