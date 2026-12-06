import type { Personne, Regle, Reglages } from './types.ts';

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateReglages(values: Reglages, regles: readonly Regle[], personnes: readonly Personne[]): string | null {
  if (!['dirigeant', 'prestataire', 'premier'].includes(values.qui_decide)) return 'Choisissez qui reçoit les demandes.';
  if (![5, 15, 30].includes(values.delai_minutes)) return 'Choisissez un délai de 5, 15 ou 30 minutes.';
  if (!['bloquer', 'laisser_passer'].includes(values.sans_reponse)) return 'Choisissez ce qui se passe sans réponse.';
  if (values.qui_decide !== 'dirigeant' && !personnes.some((personne) => personne.role === 'prestataire')) return 'Ajoutez un prestataire avant de le choisir pour les décisions.';
  if (values.heures_calmes && (!timePattern.test(values.heures_calmes.debut) || !timePattern.test(values.heures_calmes.fin) || values.heures_calmes.debut === values.heures_calmes.fin)) return 'Choisissez deux heures différentes pour les heures calmes.';

  const allowedRules = new Set(regles.filter((regle) => regle.reglable).map((regle) => regle.cle));
  if (new Set(values.toujours_bloque).size !== values.toujours_bloque.length || values.toujours_bloque.some((key) => !allowedRules.has(key))) return 'Choisissez seulement les actions que vous pouvez régler.';

  const recipients = new Set(personnes.filter((personne) => personne.role !== 'salarie').map((personne) => personne.id));
  if (!values.destinataires_rapport.length || new Set(values.destinataires_rapport).size !== values.destinataires_rapport.length || values.destinataires_rapport.some((id) => !recipients.has(id))) return 'Choisissez au moins un destinataire autorisé pour le rapport.';
  return null;
}

export function settingsEqual(a: Reglages, b: Reglages): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
