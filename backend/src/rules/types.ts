// Types du moteur de règles. Référence : docs/events.md (format d'action commun)
// et docs/data-model.md (Règle, Action, Réglages).

export type Agent = 'claude-code' | 'cursor' | 'gemini-cli' | 'codex';
export type TypeAction = 'commande' | 'lecture' | 'ecriture' | 'web' | 'outil_mcp' | 'sous_agent' | 'autre';
/** Types déduits par le moteur (data-model : Action.type). */
export type TypeDeduit = TypeAction | 'envoi' | 'suppression';
export type Statut = 'ok' | 'a_regarder' | 'bloque';

/** Format d'action commun aux quatre agents à hooks (docs/events.md §1). */
export interface ActionAgent {
  agent: Agent | string;
  session_id?: string | null;
  dossier: string;
  outil: string;
  type: TypeAction;
  commande?: string | null;
  chemin?: string | null;
  url?: string | null;
  outil_mcp?: { serveur: string; outil: string } | null;
  envoye_le: string;
}

export type CleRegle =
  | 'config_hooks'
  | 'secrets'
  | 'envoi_externe'
  | 'suppression_massive'
  | 'commande_destructrice'
  | 'outil_mcp_sensible'
  | 'mode_prudent';

/** Entrée du catalogue (data-model : Règle). */
export interface Regle {
  cle: CleRegle;
  libelle: string;
  /** Verdict par défaut. Une règle `reglable` passe à `bloque` si elle est dans Réglages.toujours_bloque. */
  verdict: Exclude<Statut, 'ok'>;
  reglable: boolean;
}

/** Ce dont le moteur a besoin des réglages de l'organisation. */
export interface OptionsMoteur {
  /** Réglages.toujours_bloque : clés de règles réglables à bloquer sans demander. */
  toujours_bloque?: string[];
  /** Domaines vers lesquels un envoi n'est pas retenu (ex. github.com). Sous-domaines compris. */
  domaines_autorises?: string[];
  /** Mode prudent (issue #34) : IA inconnue. Tout envoi et toute suppression demandent l'accord. */
  mode_prudent?: boolean;
}

/** Résultat d'une évaluation : ce que le service stocke dans Action et renvoie au hook. */
export interface Resultat {
  verdict: Statut;
  /** Clé de la règle qui a jugé l'action, null si OK. */
  regle_cle: CleRegle | null;
  /** Phrase de dirigeant, affichée à l'agent et au dirigeant. Null si OK. */
  raison: string | null;
  /** Type affiné : `envoi` et `suppression` sont déduits ici (docs/events.md). */
  type: TypeDeduit;
  /** Résumé sans contenu de fichier ni de prompt, 240 caractères au plus. */
  resume: string;
  /** Chemin ou ressource visée. */
  cible: string | null;
  /** Domaine ou machine de destination d'un envoi. */
  destination: string | null;
}
