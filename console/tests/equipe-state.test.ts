import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasEmail, messageAjout, withCreatedPerson } from '../src/equipe-state.ts';
import type { Personne } from '../src/types.ts';

const created: Personne = {
  id: 'p-nouvelle', organisation_id: 'org-morel', nom: 'Nouvelle Salariée',
  email: 'nouvelle@example.test', role: 'salarie', note_lue_le: null,
};

test('la réponse de création rend aussitôt la personne visible et bloque un doublon', () => {
  const updated = withCreatedPerson([], created);
  assert.deepEqual(updated, [created]);
  assert.equal(hasEmail(updated, 'NOUVELLE@example.test'), true);
  assert.equal(withCreatedPerson(updated, { ...created, id: 'autre-id', email: 'NOUVELLE@example.test' }), updated);
});

test('après un ajout, le message dit si l’invitation est partie et sinon quoi faire', () => {
  assert.match(messageAjout('Julie', 'salarie', true), /a reçu un e-mail d'invitation/);
  assert.match(messageAjout('Julie', 'salarie', false), /n'est pas parti.*Installer Aether sur un Mac/);
  assert.match(messageAjout('Paul', 'associe', false), /préparez un lien/);
  assert.match(messageAjout('Bertin', 'prestataire', false), /code d'installation/);
});
