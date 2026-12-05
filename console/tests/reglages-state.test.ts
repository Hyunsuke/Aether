import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingsEqual, validateReglages } from '../src/reglages-state.ts';
import type { Personne, Regle, Reglages } from '../src/types.ts';

const people = [
  { id: 'direction', role: 'dirigeant' },
  { id: 'provider', role: 'prestataire' },
  { id: 'employee', role: 'salarie' },
] as Personne[];
const rules = [
  { cle: 'envoi_externe', reglable: true },
  { cle: 'secrets', reglable: false },
] as Regle[];
const valid: Reglages = {
  qui_decide: 'premier', delai_minutes: 15, sans_reponse: 'bloquer',
  heures_calmes: { debut: '19:00', fin: '08:00', week_end: true },
  toujours_bloque: ['envoi_externe'], destinataires_rapport: ['direction', 'provider'],
};

test('les choix de réglages valides restent modifiables sans affecter l’original', () => {
  assert.equal(validateReglages(valid, rules, people), null);
  const changed: Reglages = { ...valid, delai_minutes: 30 };
  assert.equal(settingsEqual(valid, changed), false);
  assert.equal(settingsEqual(valid, { ...valid }), true);
});

test('les réglages refusent règles fixes, destinataires salariés et valeurs incohérentes', () => {
  assert.match(validateReglages({ ...valid, toujours_bloque: ['secrets'] }, rules, people) ?? '', /actions/);
  assert.match(validateReglages({ ...valid, toujours_bloque: ['envoi_externe', 'envoi_externe'] }, rules, people) ?? '', /actions/);
  assert.match(validateReglages({ ...valid, destinataires_rapport: ['employee'] }, rules, people) ?? '', /destinataire/);
  assert.match(validateReglages({ ...valid, destinataires_rapport: [] }, rules, people) ?? '', /destinataire/);
  assert.match(validateReglages({ ...valid, qui_decide: 'prestataire' }, rules, people.filter((person) => person.role !== 'prestataire')) ?? '', /prestataire/);
  assert.match(validateReglages({ ...valid, heures_calmes: { debut: '19:00', fin: '19:00', week_end: true } }, rules, people) ?? '', /heures/);
  assert.match(validateReglages({ ...valid, delai_minutes: 10 as 15 }, rules, people) ?? '', /délai/);
});
