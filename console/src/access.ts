import type { Role } from './types.ts';

export type Page = 'accueil' | 'historique' | 'equipe' | 'ordinateurs' | 'reglages';

const managementPages: readonly Page[] = ['accueil', 'historique', 'equipe', 'ordinateurs', 'reglages'];
const providerPages: readonly Page[] = ['accueil', 'historique'];

export function visiblePages(role: Role): readonly Page[] {
  if (role === 'dirigeant' || role === 'associe') return managementPages;
  if (role === 'prestataire') return providerPages;
  return [];
}
