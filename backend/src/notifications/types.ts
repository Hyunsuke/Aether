// Types du service de notifications. Référence : docs/data-model.md (Alerte, Personne)
// et docs/decisions/alertes-telephone.md.

export type TypeAlerte = 'decision' | 'connexion' | 'poste_silencieux' | 'aether_arrete' | 'ia_inconnue' | 'rafale';
export type Canal = 'push' | 'email' | 'sms' | 'ntfy';

/** Abonnement d'un téléphone (objet PushSubscription du navigateur). */
export interface AbonnementPush {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Ce que le service sait d'une personne à prévenir. */
export interface Destinataire {
  id: string;
  nom: string;
  email: string | null;
  /** Personne.appareils_notification */
  appareils: AbonnementPush[];
  /** Sujet ntfy de secours (application ntfy sur le téléphone), si configuré. */
  ntfy_sujet?: string | null;
}

/** Ce que l'appelant demande d'envoyer. Phrases de dirigeant, jamais de contenu. */
export interface NouvelleAlerte {
  organisation_id: string;
  type: TypeAlerte;
  /** Décision, poste ou IA concernée. */
  objet_id: string;
  /** « Aether : une action attend votre accord » (80 caractères au plus). */
  titre: string;
  /** « L'assistant de Julie veut envoyer un fichier à l'extérieur. » (200 caractères au plus). */
  texte: string;
  /** « Nous vous conseillons de bloquer. » : affiché dans la page, pas dans la notification. */
  conseil?: string | null;
  /** Page ouverte au toucher, ex. https://telephone.aether.example/decisions/<id>. */
  url: string;
  /** Envoyer aussi un email (rappel, trace). */
  aussi_par_email?: boolean;
  /** Ignore la limite d'une par minute (alerte de sécurité urgente : Aether arrêté, rafale). */
  urgente?: boolean;
}

/** Trace stockée (data-model : Alerte). `envoyee_le` null = différée par la limite d'une par minute. */
export interface Alerte extends NouvelleAlerte {
  id: string;
  personne_id: string;
  canal: Canal | null;
  cree_le: string;
  envoyee_le: string | null;
  lue_le: string | null;
}

export interface Resultat {
  etat: 'envoyee' | 'differee' | 'impossible';
  canal: Canal | null;
  alerte_id: string;
}
