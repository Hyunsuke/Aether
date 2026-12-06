export type Role = 'dirigeant' | 'associe' | 'prestataire' | 'salarie';

export interface Personne {
  id: string;
  organisation_id: string;
  nom: string;
  email: string;
  role: Role;
  note_lue_le?: string | null;
}

export interface Organisation {
  id: string;
  nom: string;
  metier: string;
  postes_prevus: number;
  disjoncteur_ouvert: boolean;
}

export interface Moi {
  personne: Personne;
  organisations: Organisation[];
}

export interface Session {
  etat: 'ouverte';
  jeton: string;
  personne: Personne;
}

export type Connexion = Session | {
  etat: 'en_attente';
  demande_id: string;
  lieu: string;
};

export type AttenteConnexion = Session | {
  etat: 'en_attente' | 'refusee' | 'expiree';
};

export type Statut = 'ok' | 'a_regarder' | 'bloque';

export interface IA {
  id: string;
  poste_id: string;
  cle: string;
  nom: string;
  editeur: string;
  categorie: string;
  statut: Statut;
  pourquoi: string;
  correction: string | null;
  controle: string;
  details_techniques: string[];
}

export interface Accueil {
  phrase: string;
  a_regarder: {
    ia: IA;
    titre: string;
    explication: string;
    detail_technique: string;
    peut_corriger: boolean;
  }[];
  semaine: { actions_verifiees: number; actions_bloquees: number; alertes_envoyees: number };
  postes: { proteges: number; prevus: number };
  prestataire: Personne | null;
  disjoncteur_ouvert: boolean;
}

export interface Commande {
  id: string;
  poste_id: string;
  type: string;
  etat: 'en_attente' | 'appliquee' | 'echec';
}

export interface Poste {
  id: string;
  nom: string;
  personne: Personne | null;
  systeme: string;
  version_agent: string;
  dernier_signal_le: string | null;
  etat: 'actif' | 'eteint' | 'silencieux' | 'aether_arrete' | 'en_conge' | 'retire';
  en_conge_jusquau: string | null;
  agents_branches: string[];
  /** Aether suspendu sur ce poste par le dirigeant : les actions des IA passent sans vérification. */
  protection_suspendue?: boolean;
}

export interface LienInstallation {
  code_installation: string;
  url: string;
  expire_le: string;
}

export type FiltreActions = 'tout' | 'retenues' | 'bloquees' | 'autorisees';
export type ResultatDecision = 'autorisee' | 'refusee' | 'expiree' | 'annulee';

export interface Decision {
  id: string;
  action_id: string;
  question: string;
  pourquoi: string;
  conseil: 'bloquer' | 'autoriser';
  mot_du_salarie: string | null;
  expire_le: string;
  resultat: ResultatDecision | null;
  par: string | null;
  via: 'telephone' | 'console' | 'delai' | 'disjoncteur' | null;
  decidee_le: string | null;
  revisable_jusquau: string | null;
}

export interface Action {
  id: string;
  poste: { id: string; nom: string };
  agent: 'claude-code' | 'cursor' | 'gemini-cli' | 'codex';
  type: 'commande' | 'lecture' | 'ecriture' | 'suppression' | 'envoi' | 'web' | 'outil_mcp' | 'sous_agent' | 'autre';
  resume: string;
  destination: string | null;
  regle: string | null;
  verdict: Statut;
  etat: 'autorisee' | 'refusee' | 'en_attente' | 'expiree';
  decision: Decision | null;
  cree_le: string;
}

export interface PageActions {
  actions: Action[];
  suivant: string | null;
}

// Forme conservée par la console après projection de la réponse du service.
// Les chaînes techniques ne sont gardées que dans `details` pour le prestataire.
export type DecisionVue = Pick<Decision, 'id' | 'action_id' | 'resultat' | 'par' | 'via' | 'decidee_le' | 'revisable_jusquau'>;

export interface ActionVue {
  id: string;
  poste: { nom: string };
  agent: Action['agent'];
  etat: Action['etat'];
  decision: DecisionVue | null;
  cree_le: string;
  libelle_action: string;
  libelle_regle: string;
  details?: { resume: string; destination: string | null; regle: string | null; poste_id: string; question: string | null; pourquoi: string | null };
}

export interface PageActionsVue {
  actions: ActionVue[];
  suivant: string | null;
}

export interface Regle {
  cle: string;
  libelle: string;
  verdict: 'a_regarder' | 'bloque';
  reglable: boolean;
}

export interface Reglages {
  qui_decide: 'dirigeant' | 'prestataire' | 'premier';
  delai_minutes: 5 | 15 | 30;
  sans_reponse: 'bloquer' | 'laisser_passer';
  heures_calmes: { debut: string; fin: string; week_end: boolean } | null;
  toujours_bloque: string[];
  destinataires_rapport: string[];
}

export interface ModificationPoste {
  en_conge_jusquau?: string | null;
  personne_id?: string;
  retirer?: boolean;
  protection_suspendue?: boolean;
}
