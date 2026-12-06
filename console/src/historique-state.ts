import type { Action, ActionVue, DecisionVue, Personne } from './types.ts';

export function peutRevenir(decision: DecisionVue | null, maintenant: number): boolean {
  if (!decision || !['autorisee', 'refusee', 'expiree'].includes(decision.resultat ?? '') || !decision.revisable_jusquau) return false;
  const limite = Date.parse(decision.revisable_jusquau);
  return Number.isFinite(limite) && maintenant < limite;
}

export function peutModifierDecision(decision: DecisionVue | null, maintenant: number, isProvider: boolean, personneId: string): boolean {
  return peutRevenir(decision, maintenant) && (!isProvider || decision?.par === personneId);
}

export function nouveauResultat(decision: DecisionVue): 'autorisee' | 'refusee' {
  return decision.resultat === 'autorisee' ? 'refusee' : 'autorisee';
}

export function decisionTexte(action: ActionVue): string {
  switch (action.decision?.resultat) {
    case 'autorisee': return 'Accord donné';
    case 'refusee': return 'Refus confirmé';
    case 'expiree': return 'Sans réponse à temps';
    case 'annulee': return 'Demande annulée';
    default: return action.decision ? 'En attente de réponse' : action.etat === 'refusee' || action.etat === 'expiree' ? 'Refusée automatiquement par Aether' : 'Vérifiée automatiquement';
  }
}

export function auteurDecision(action: ActionVue, personnes: Map<string, Personne>): string {
  const decision = action.decision;
  if (!decision) return action.etat === 'refusee' || action.etat === 'expiree' || action.etat === 'autorisee' ? 'Aether' : '';
  if (!decision.resultat) return '';
  if (decision.par) return `Par ${personnes.get(decision.par)?.nom ?? 'une personne autorisée'}`;
  if (decision.via === 'delai') return 'Délai écoulé';
  if (decision.via === 'disjoncteur') return "Coupure d'urgence";
  return 'Auteur indisponible';
}

export function actionLisible(action: Action): string {
  if (action.regle === 'exfiltration' || action.regle === 'envoi_externe') return "Envoi de données hors de l'entreprise demandé";
  if (action.regle === 'secrets') return "Accès à un fichier sensible demandé";
  if (action.regle === 'hook-config' || action.regle === 'config_hooks') return "Modification de la protection d'Aether demandée";
  if (action.regle === 'destructive' || action.regle === 'commande_destructrice' || action.regle === 'suppression_massive') return 'Action pouvant modifier des données importantes demandée';
  if (action.regle === 'mcp-sensitive' || action.regle === 'outil_mcp_sensible') return "Action dans un service externe demandée";
  switch (action.type) {
    case 'commande': return "Commande de l'assistant vérifiée";
    case 'lecture': return "Lecture d'un fichier vérifiée";
    case 'ecriture': return "Modification d'un fichier vérifiée";
    case 'suppression': return 'Suppression de fichiers vérifiée';
    case 'envoi': return "Envoi depuis l'entreprise vérifié";
    case 'web': return "Ouverture d'une page web vérifiée";
    case 'outil_mcp': return "Accès de l'assistant à un service vérifié";
    case 'sous_agent': return "Lancement d'un autre assistant vérifié";
    default: return "Action de l'assistant vérifiée";
  }
}

const regles: Record<string, string> = {
  'config_hooks': "Modification de la protection d'Aether",
  'hook-config': "Modification de la protection d'Aether",
  secrets: 'Accès à des fichiers sensibles',
  envoi_externe: "Envoi de données hors de l'entreprise",
  exfiltration: "Envoi de données hors de l'entreprise",
  suppression_massive: 'Suppression de nombreux fichiers',
  destructive: 'Commande pouvant modifier des données importantes',
  commande_destructrice: 'Commande pouvant modifier des données importantes',
  outil_mcp_sensible: 'Action dans un service externe',
  'mcp-sensitive': 'Action dans un service externe',
  mode_prudent: 'Protection renforcée',
  disjoncteur: 'Tous les assistants ont été coupés',
};

export function regleLisible(action: Action): string {
  if (!action.regle) return 'Aucune règle particulière';
  return regles[action.regle] ?? 'Protection appliquée';
}
