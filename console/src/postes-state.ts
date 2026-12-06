import type { Poste } from './types.ts';

export type SignalsAwaited = Record<string, string>;
const key = (organisationId: string) => `aether_console_signaux_attendus_${organisationId}`;

export function readSignalsAwaited(storage: Storage, organisationId: string): SignalsAwaited {
  try {
    const raw: unknown = JSON.parse(storage.getItem(key(organisationId)) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, value]) => id && typeof value === 'string' && !Number.isNaN(Date.parse(value))));
  } catch { return {}; }
}

export function saveSignalsAwaited(storage: Storage, organisationId: string, signals: SignalsAwaited): void {
  storage.setItem(key(organisationId), JSON.stringify(signals));
}

export function withoutAwaitedSignal(signals: SignalsAwaited, posteId: string): SignalsAwaited {
  if (!(posteId in signals)) return signals;
  const updated = { ...signals };
  delete updated[posteId];
  return updated;
}

export function reconcileSignalsAwaited(signals: SignalsAwaited, postes: readonly Poste[]): SignalsAwaited {
  const byId = new Map(postes.map((poste) => [poste.id, poste]));
  return Object.fromEntries(Object.entries(signals).filter(([id, since]) => {
    const poste = byId.get(id);
    return poste && poste.etat !== 'retire' && poste.etat !== 'en_conge' && (!poste.dernier_signal_le || Date.parse(poste.dernier_signal_le) <= Date.parse(since));
  }));
}

export function posteStatus(poste: Poste, awaitingSince?: string): { label: 'OK' | 'À regarder' | 'Aether arrêté'; detail: string; className: string } {
  if (poste.etat === 'retire') return { label: 'À regarder', detail: 'Ordinateur retiré du suivi', className: 'ae-statut--a-regarder' };
  if (poste.etat === 'aether_arrete') return { label: 'Aether arrêté', detail: 'Aether est arrêté sur cet ordinateur', className: 'ae-statut--bloque' };
  if (poste.etat === 'en_conge') return { label: 'À regarder', detail: 'Alertes en pause pendant le congé', className: 'ae-statut--a-regarder' };
  if (poste.protection_suspendue) return { label: 'À regarder', detail: 'Aether suspendu par le dirigeant : les actions des IA ne sont pas vérifiées', className: 'ae-statut--a-regarder' };
  if (awaitingSince && (!poste.dernier_signal_le || Date.parse(poste.dernier_signal_le) <= Date.parse(awaitingSince))) return { label: 'À regarder', detail: 'Fin de congé enregistrée ; en attente d’un nouveau signal', className: 'ae-statut--a-regarder' };
  if (poste.etat === 'actif' && poste.dernier_signal_le) return { label: 'OK', detail: 'Aether est indiqué actif par le service', className: 'ae-statut--ok' };
  return { label: 'À regarder', detail: 'État de cet ordinateur à vérifier', className: 'ae-statut--a-regarder' };
}

export function validVacationDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < today) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
