// Types du circuit de décision. Référence : docs/data-model.md (Action, Décision, Réglages)
// et docs/decisions/hook-delai.md.

import type { ActionAgent, CleRegle, Statut, TypeDeduit } from '../rules/types.ts';

export type Role = 'dirigeant' | 'associe' | 'prestataire' | 'salarie';
export type ResultatDecision = 'autorisee' | 'refusee' | 'expiree' | 'annulee';
export type Via = 'telephone' | 'console' | 'delai' | 'disjoncteur';
export type EtatAction = 'autorisee' | 'refusee' | 'en_attente' | 'expiree';

export interface Personne {
  id: string;
  nom: string;
  role: Role;
  /** Prestataire : Acces.peut_decider pour cette organisation. */
  peut_decider?: boolean;
}

export interface HeuresCalmes {
  debut: string; // « 19:00 »
  fin: string; // « 08:00 »
  week_end: boolean;
}

export interface Reglages {
  qui_decide: 'dirigeant' | 'prestataire' | 'premier';
  delai_minutes: 5 | 15 | 30 | number;
  sans_reponse: 'bloquer' | 'laisser_passer';
  heures_calmes: HeuresCalmes | null;
  toujours_bloque: string[];
  /** Fuseau de l'organisation pour les heures calmes (défaut Europe/Paris). */
  fuseau?: string;
}

export const REGLAGES_PAR_DEFAUT: Reglages = {
  qui_decide: 'dirigeant',
  delai_minutes: 15,
  sans_reponse: 'bloquer',
  heures_calmes: { debut: '19:00', fin: '08:00', week_end: true },
  toujours_bloque: [],
};

export interface Poste {
  id: string;
  organisation_id: string;
  nom: string; // « Mac de Julie »
  /** Prénom de l'utilisateur principal, pour « L'assistant de Julie… ». */
  prenom?: string | null;
}

export interface Organisation {
  id: string;
  disjoncteur_ouvert: boolean;
}

export interface Action {
  id: string;
  poste_id: string;
  agent: string;
  session_id: string | null;
  dossier: string;
  outil: string;
  type: TypeDeduit;
  resume: string;
  cible: string | null;
  destination: string | null;
  regle_cle: CleRegle | 'disjoncteur' | 'rafale' | null;
  verdict: Statut;
  raison: string | null;
  etat: EtatAction;
  cree_le: string;
}

export interface Decision {
  id: string;
  action_id: string;
  poste_id: string;
  organisation_id: string;
  agent: string;
  demandee_a: string[];
  /** Phrase de dirigeant : « L'assistant de Julie veut envoyer « Clients.zip » vers … » */
  question: string;
  /** Pourquoi c'est suspect, en une phrase. */
  pourquoi: string;
  conseil: 'bloquer' | 'autoriser';
  /** Empreinte SHA-256 de l'action normalisée, pour reconnaître une relance. */
  empreinte: string;
  cree_le: string;
  expire_le: string;
  rappel_envoye_le: string | null;
  mot_du_salarie: string | null;
  resultat: ResultatDecision | null;
  par: string | null;
  via: Via | null;
  decidee_le: string | null;
  revisable_jusquau: string | null;
  /** La relance autorisée après accord a été utilisée (une seule fois). */
  relance_utilisee_le: string | null;
  /** Heures calmes (#33) : notification reportée au matin. */
  notification_reportee_a?: string | null;
  /** Première notification envoyée (ou couverte par une alerte regroupée). Base du rappel à mi-délai. */
  notifiee_le?: string | null;
}

/** Réponse au hook (openapi : ReponseAction). */
export interface ReponseAction {
  action_id: string;
  etat: 'autorisee' | 'refusee' | 'en_attente';
  verdict: Statut;
  raison: string | null;
  decision_id: string | null;
  relancer_apres_accord: boolean;
}

/** Ce que voit le salarié dans son panneau (openapi : Demande). */
export interface Demande {
  decision_id: string;
  ce_que_l_ia_voulait_faire: string;
  a_qui: string;
  expire_le: string;
  resultat: 'en_attente' | 'autorisee' | 'refusee' | 'expiree';
  mot_du_salarie: string | null;
}

export type { ActionAgent };
