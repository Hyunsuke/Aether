import type { IA } from './types.ts';

const pendingKey = (organisationId: string) => `aether_console_corrections_${organisationId}`;

export function readPendingCorrections(storage: Storage, organisationId: string): Set<string> {
  try {
    const saved: unknown = JSON.parse(storage.getItem(pendingKey(organisationId)) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []);
  } catch { return new Set(); }
}

export function savePendingCorrections(storage: Storage, organisationId: string, pending: ReadonlySet<string>): void {
  storage.setItem(pendingKey(organisationId), JSON.stringify([...pending]));
}

// Le contrat ne permet pas de lire l'état d'une commande de correction.
// Une demande locale reste à confirmer tant que l'IA est encore à regarder.
export function reconcileCorrections(pending: ReadonlySet<string>, ias: readonly IA[]): Set<string> {
  const stillToReview = new Set(ias.filter((ia) => ia.statut === 'a_regarder').map((ia) => ia.id));
  return new Set([...pending].filter((id) => stillToReview.has(id)));
}
