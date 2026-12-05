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

export interface AccueilSommaire {
  phrase: string;
  postes: { proteges: number; prevus: number };
}
