import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { db } from './helpers.ts';
import { avecTls } from '../src/db.ts';
import { serviceDePush } from '../src/actions.ts';
import { demoSiAbsente, DEMO } from '../src/demo.ts';
import { depasse } from '../src/limite.ts';

after(async () => { await db.end(); });

test('TLS everywhere except this machine or an explicit sslmode=disable', () => {
  assert.equal(avecTls('postgres://a:b@localhost:5480/aether'), false);
  assert.equal(avecTls('postgres://a:b@127.0.0.1/aether'), false);
  assert.equal(avecTls('postgres://a:b@db:5432/aether?sslmode=disable'), false);
  assert.equal(avecTls('postgres://a:b@db.example.com/aether?sslmode=require'), true);
  // "localhost" elsewhere in the URL no longer turns TLS off.
  assert.equal(avecTls('postgres://localhost:pw@evil.example/aether'), true);
  assert.equal(avecTls('postgres://a:b@db.example/localhost'), true);
});

test('push services only', () => {
  assert.equal(serviceDePush('https://fcm.googleapis.com/fcm/send/x'), true);
  assert.equal(serviceDePush('https://web.push.apple.com/abc'), true);
  assert.equal(serviceDePush('https://updates.push.services.mozilla.com/wpush/v2/x'), true);
  assert.equal(serviceDePush('https://wns2-par02p.notify.windows.com/w/?token=x'), true);
  assert.equal(serviceDePush('https://localhost/x'), false);
  assert.equal(serviceDePush('https://10.0.0.1/x'), false);
  assert.equal(serviceDePush('pas une adresse'), false);
});

test('rate limit window slides', () => {
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(depasse('essai', 3, 1000, t + i), false);
  assert.equal(depasse('essai', 3, 1000, t + 3), true);
  assert.equal(depasse('essai', 3, 1000, t + 5000), false);
});

test('in production the demo (public password) is created only with AETHER_DEMO=1', async () => {
  const avant = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await demoSiAbsente();
    assert.equal((await db.query('SELECT 1 FROM organisations WHERE id = $1', [DEMO.morel])).rowCount, 0);
  } finally {
    process.env.NODE_ENV = avant;
  }
});

test('VAPID keys: from the environment, else created once in AETHER_DONNEES and kept', async () => {
  const { clesVapid } = await import('../src/services.ts');
  const { mkdtempSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  assert.equal(clesVapid({}), null);
  assert.equal(clesVapid({ VAPID_PUBLIQUE: 'p', VAPID_PRIVEE: 'k' })?.publique, 'p');
  // Sujet : VAPID_SUJET, sinon l'adresse publique (https), jamais vide (Apple refuse un sujet mal formé).
  const cles = { VAPID_PUBLIQUE: 'p', VAPID_PRIVEE: 'k' };
  assert.equal(clesVapid({ ...cles, VAPID_SUJET: ' mailto:aether@hyunsuke.fr ' })?.sujet, 'mailto:aether@hyunsuke.fr');
  assert.equal(clesVapid({ ...cles, VAPID_SUJET: '', CONSOLE_URL: 'https://aether.hyunsuke.fr/' })?.sujet, 'https://aether.hyunsuke.fr');
  assert.equal(clesVapid({ ...cles, CONSOLE_URL: 'http://localhost:5173' })?.sujet, 'mailto:contact@aether.example');
  const dossier = mkdtempSync(join(tmpdir(), 'aether-vapid-'));
  const a = clesVapid({ AETHER_DONNEES: dossier })!;
  const b = clesVapid({ AETHER_DONNEES: dossier })!;
  assert.equal(a.publique.length > 80, true);
  assert.deepEqual([b.publique, b.privee], [a.publique, a.privee], 'same keys after a restart');
  assert.equal(statSync(join(dossier, 'vapid.json')).mode & 0o777, 0o600);
});
