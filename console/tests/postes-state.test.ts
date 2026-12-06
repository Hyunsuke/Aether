import assert from 'node:assert/strict';
import { test } from 'node:test';
import { depuis, vueParc, posteStatus, readSignalsAwaited, reconcileSignalsAwaited, saveSignalsAwaited, validVacationDate, withoutAwaitedSignal } from '../src/postes-state.ts';
import type { Personne, Poste } from '../src/types.ts';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => { values.clear(); },
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };
}

const poste = (signal: string | null, etat: Poste['etat'] = 'actif'): Poste => ({
  id: 'mac-1', nom: 'Mac test', personne: null, systeme: 'macOS', version_agent: '0.2',
  dernier_signal_le: signal, etat, en_conge_jusquau: null, agents_branches: [],
});

test('un retour de congé attend un nouveau signal malgré l’état actif du serveur', () => {
  const storage = memoryStorage();
  const oldSignal = '2026-12-05T09:00:00.000Z';
  const afterVacation = '2026-12-05T12:00:00.000Z';
  saveSignalsAwaited(storage, 'org-a', { 'mac-1': afterVacation });
  assert.deepEqual(readSignalsAwaited(storage, 'org-a'), { 'mac-1': afterVacation });
  assert.deepEqual(readSignalsAwaited(storage, 'org-b'), {});

  const stillAwaiting = reconcileSignalsAwaited(readSignalsAwaited(storage, 'org-a'), [poste(oldSignal)]);
  assert.equal(posteStatus(poste(oldSignal), stillAwaiting['mac-1']).label, 'À regarder');

  const freshSignal = '2026-12-05T12:01:00.000Z';
  const resolved = reconcileSignalsAwaited(stillAwaiting, [poste(freshSignal)]);
  assert.deepEqual(resolved, {});
  assert.equal(posteStatus(poste(freshSignal), resolved['mac-1']).label, 'OK');
});

test('le statut du service prévaut, sauf après un retour de congé en attente de signal', () => {
  assert.equal(posteStatus(poste(new Date().toISOString(), 'aether_arrete')).label, 'Aether arrêté');
  assert.equal(posteStatus(poste(new Date().toISOString(), 'en_conge')).label, 'À regarder');
  assert.equal(posteStatus(poste('2026-12-01T10:00:00.000Z', 'silencieux')).label, 'À regarder');
  assert.equal(posteStatus(poste('2026-12-05T09:00:00.000Z', 'actif')).label, 'OK');
});

test('un nouveau congé ou un retrait annule le signal attendu', () => {
  const pending = { 'mac-1': '2026-12-05T12:00:00.000Z', 'mac-2': '2026-12-05T12:00:00.000Z' };
  const other = { ...poste('2026-12-05T09:00:00.000Z'), id: 'mac-2' };
  const afterPatch = withoutAwaitedSignal(pending, 'mac-1');
  assert.deepEqual(afterPatch, { 'mac-2': pending['mac-2'] });
  assert.deepEqual(pending, { 'mac-1': pending['mac-1'], 'mac-2': pending['mac-2'] });
  assert.deepEqual(reconcileSignalsAwaited(pending, [poste('2026-12-05T09:00:00.000Z', 'en_conge'), other]), { 'mac-2': pending['mac-2'] });
  assert.deepEqual(reconcileSignalsAwaited(pending, [poste('2026-12-05T09:00:00.000Z', 'retire'), other]), { 'mac-2': pending['mac-2'] });
});

test('le congé impose une vraie date future', () => {
  assert.equal(validVacationDate('2026-12-06', '2026-12-05'), true);
  assert.equal(validVacationDate('2026-12-04', '2026-12-05'), false);
  assert.equal(validVacationDate('2026-02-31', '2026-01-01'), false);
  assert.equal(validVacationDate('demain', '2026-12-05'), false);
});

test('un poste où le dirigeant a suspendu Aether est à regarder, même actif', () => {
  const actif = { ...poste(new Date().toISOString()), etat: 'actif' as const };
  assert.equal(posteStatus(actif).label, 'OK');
  const suspendu = posteStatus({ ...actif, protection_suspendue: true });
  assert.equal(suspendu.label, 'À regarder');
  assert.match(suspendu.detail, /suspendu/);
});

test('vue d’ensemble : chaque ordinateur relié, puis les personnes sans ordinateur, les problèmes d’abord', () => {
  const personne = (id: string, nom: string, role: Personne['role'] = 'salarie'): Personne => ({ id, organisation_id: 'org', nom, email: `${id}@x.example`, role, note_lue_le: null });
  const julie = personne('p-julie', 'Julie');
  const karim = personne('p-karim', 'Karim');
  const lea = personne('p-lea', 'Léa');
  const bertin = personne('p-bertin', 'Bertin', 'prestataire');
  const sur = (id: string, p: Personne, etat: Poste['etat'], extra: Partial<Poste> = {}): Poste => ({ ...poste('2026-12-05T09:00:00.000Z', etat), id, nom: `Mac de ${p.nom}`, personne: p, agents_branches: ['claude-code'], ...extra });
  const vue = vueParc([julie, karim, lea, bertin, personne('p-tom', 'Tom')], [
    sur('m1', julie, 'actif'),
    sur('m2', karim, 'aether_arrete'),
    sur('m3', lea, 'actif', { protection_suspendue: true, agents_branches: [] }),
    sur('m4', personne('p-ancien', 'Ancien'), 'retire'),
  ]);
  assert.deepEqual(vue.lignes.map((l) => [l.personne, l.etat]), [['Karim', 'aether_arrete'], ['Tom', 'pas_relie'], ['Léa', 'suspendu'], ['Julie', 'actif']]);
  assert.deepEqual([vue.relies, vue.actifs, vue.inactifs, vue.pasRelies], [3, 2, 1, 1]);
  assert.equal(vue.lignes.find((l) => l.personne === 'Léa')?.claudeCode, false);
  assert.equal(vue.lignes.find((l) => l.personne === 'Tom')?.ordinateur, null);
});

test('depuis : durée lisible depuis le dernier signal', () => {
  const t = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(depuis(null, t), 'jamais');
  assert.equal(depuis('2026-12-06T11:59:40Z', t), 'à l’instant');
  assert.equal(depuis('2026-12-06T11:48:00Z', t), 'il y a 12 min');
  assert.equal(depuis('2026-12-06T09:00:00Z', t), 'il y a 3 h');
  assert.equal(depuis('2026-12-03T12:00:00Z', t), 'il y a 3 j');
});
