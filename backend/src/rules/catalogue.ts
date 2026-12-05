// Catalogue commun des règles (data-model : Règle). Servi par GET /v1/regles.
import type { CleRegle, Regle } from './types.ts';

export const REGLES: readonly Regle[] = [
  { cle: 'config_hooks', libelle: 'Modifier la configuration d’Aether ou des assistants', verdict: 'bloque', reglable: false },
  { cle: 'secrets', libelle: 'Lire les mots de passe et les clés (.env, clés SSH)', verdict: 'bloque', reglable: false },
  { cle: 'envoi_externe', libelle: 'Envoyer des documents vers une adresse ou un site inconnu', verdict: 'a_regarder', reglable: true },
  { cle: 'suppression_massive', libelle: 'Supprimer plus de 50 fichiers d’un coup', verdict: 'a_regarder', reglable: true },
  { cle: 'commande_destructrice', libelle: 'Commandes qui effacent ou agissent en administrateur', verdict: 'a_regarder', reglable: false },
  { cle: 'outil_mcp_sensible', libelle: 'Envoyer, publier ou supprimer au nom de l’entreprise', verdict: 'a_regarder', reglable: false },
  { cle: 'mode_prudent', libelle: 'IA inconnue : tout envoi et toute suppression demandent l’accord', verdict: 'a_regarder', reglable: false },
];

export const REGLE: Readonly<Record<CleRegle, Regle>> = Object.fromEntries(REGLES.map((r) => [r.cle, r])) as Record<CleRegle, Regle>;

/** Domaines autorisés par défaut (outils de développement courants). */
export const DOMAINES_AUTORISES_PAR_DEFAUT = ['github.com', 'githubusercontent.com', 'npmjs.org', 'pypi.org'];
