import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visiblePages } from '../src/access.ts';

test('seuls dirigeants et associés voient les pages de gestion', () => {
  for (const role of ['dirigeant', 'associe'] as const) {
    assert.deepEqual(visiblePages(role), ['accueil', 'historique', 'equipe', 'ordinateurs', 'reglages']);
  }
  assert.deepEqual(visiblePages('prestataire'), ['accueil', 'historique']);
  assert.deepEqual(visiblePages('salarie'), []);
});
