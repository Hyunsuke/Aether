import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO, genererRapport, situation } from './rapport.mjs';

test('le rapport d’exemple contient les chiffres et la mention légale', () => {
  const html = genererRapport(DEMO);
  assert.match(html, /12\/12/);
  assert.match(html, /Cabinet Morel Expertise/);
  assert.match(html, /ni une certification ni un avis juridique/);
  assert.match(html, /jamais le contenu des échanges/);
});

test('situation : sous contrôle, à regarder, ordinateurs manquants', () => {
  assert.equal(situation(DEMO).texte, 'Situation sous contrôle');
  assert.match(situation({ ...DEMO, a_regarder: 2 }).texte, /2 choses à regarder/);
  assert.match(situation({ ...DEMO, postes: { proteges: 9, prevus: 12 } }).texte, /pas encore protégés/);
});

test('les textes venant des données sont échappés', () => {
  const html = genererRapport({ ...DEMO, organisation: '<script>alert(1)</script>', corrige: [{ date: '1', texte: '<img src=x onerror=1>' }] });
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img src=x'));
});

test('pas de jargon dans le rapport', () => {
  const html = genererRapport(DEMO).toLowerCase();
  for (const mot of ['hook', 'mcp', 'pid', 'a_regarder', 'timeout']) assert.ok(!html.includes(mot), mot);
});
