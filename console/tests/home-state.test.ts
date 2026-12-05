import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPendingCorrections, reconcileCorrections, savePendingCorrections } from '../src/homeState.ts';
import type { IA } from '../src/types.ts';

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

test('une correction demandée reste suivie après rechargement tant que son résultat est inconnu', () => {
  const storage = memoryStorage();
  savePendingCorrections(storage, 'org-a', new Set(['ia-1']));
  assert.deepEqual([...readPendingCorrections(storage, 'org-a')], ['ia-1']);
  assert.equal(readPendingCorrections(storage, 'org-b').size, 0);

  const stillPending = reconcileCorrections(readPendingCorrections(storage, 'org-a'), [{ id: 'ia-1', statut: 'a_regarder' }] as IA[]);
  assert.deepEqual([...stillPending], ['ia-1']);

  const resolved = reconcileCorrections(stillPending, [{ id: 'ia-1', statut: 'ok' }] as IA[]);
  assert.equal(resolved.size, 0);
  savePendingCorrections(storage, 'org-a', resolved);
  assert.equal(readPendingCorrections(storage, 'org-a').size, 0);
});
