import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_URL, codeValide, COMMANDE_SIMPLE, commandeInstallation, INSTALL_URL, lienRejoindre } from '../src/installation-state.ts';

test('les deux façons d’installer pointent sur la dernière release, le code compris', () => {
  assert.equal(INSTALL_URL, 'https://github.com/Hyunsuke/Aether/releases/latest/download/install.sh');
  assert.equal(APP_URL, 'https://github.com/Hyunsuke/Aether/releases/latest/download/Aether.zip');
  assert.equal(COMMANDE_SIMPLE, `curl -fsSL ${INSTALL_URL} | bash`);
  assert.equal(commandeInstallation('MOREL-7K2QX9AB'), `curl -fsSL ${INSTALL_URL} | bash -s -- --code MOREL-7K2QX9AB`);
  assert.equal(lienRejoindre('MOREL-7K2QX9AB'), 'aether://rejoindre?code=MOREL-7K2QX9AB');
});

test('seul un vrai code d’installation est accepté (rien à injecter dans la commande)', () => {
  assert.ok(codeValide('MOREL-DEMO'));
  for (const mauvais of [null, '', 'abc', 'X; rm -rf ~', 'A'.repeat(41), 'CODE avec espace']) assert.equal(codeValide(mauvais), false, String(mauvais));
});
