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
}

export interface LienInstallation {
  code_installation: string;
  url: string;
  expire_le: string;
}
