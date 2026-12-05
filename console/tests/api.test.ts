import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ApiError, createApi } from '../src/api.ts';

let server: ChildProcess;
let baseUrl: string;

async function freePort(): Promise<number> {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('Port introuvable');
  const port = address.port;
  listener.close();
  await once(listener, 'close');
  return port;
}

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [fileURLToPath(new URL('../../mock/server.mjs', import.meta.url))], {
    env: { ...process.env, MOCK_PORT: String(port) },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Le serveur factice s'est arrêté (${server.exitCode}).`);
    try { if ((await fetch(`${baseUrl}/v1/regles`)).ok) return; } catch { /* démarrage en cours */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Le serveur factice ne répond pas.');
});

after(() => { server?.kill(); });

test('inscription, vérification, session et déconnexion suivent le contrat du mock', async () => {
  const api = createApi(baseUrl);
  const email = `romain-${Date.now()}@example.test`;
  const created = await api.inscrire({
    nom: 'Romain Test', email, mot_de_passe: 'mot-de-passe-valide',
    organisation: { nom: 'Entreprise Test', metier: 'autre', postes_prevus: 4 },
  });
  assert.ok(created.personne_id);
  await assert.rejects(api.verifier(email, '000000'), (error: unknown) => error instanceof ApiError && error.status === 400);
  const session = await api.verifier(email, '123456');
  assert.equal(session.etat, 'ouverte');
  assert.equal('mot_de_passe' in session.personne, false);
  const me = await api.moi(session.jeton);
  assert.equal(me.personne.email, email);
  assert.equal(me.personne.role, 'dirigeant');
  assert.equal('mot_de_passe' in me.personne, false);
  assert.ok(me.organisations.length);
  const accueil = await api.accueil(session.jeton, me.organisations[0].id);
  assert.ok(accueil.postes.prevus > 0);
  await api.deconnecter(session.jeton);
  await assert.rejects(api.moi(session.jeton), (error: unknown) => error instanceof ApiError && error.status === 401);
});

test('connexion prestataire attend puis ouvre une session au rôle limité', async () => {
  const api = createApi(baseUrl);
  const response = await api.connecter('support@infogerance-bertin.example', 'demo-demo-demo');
  assert.equal(response.etat, 'en_attente');
  if (response.etat !== 'en_attente') return;
  const pending = await api.attendreConnexion(response.demande_id);
  assert.equal(pending.etat, 'en_attente');
  await new Promise((resolve) => setTimeout(resolve, 3100));
  const accepted = await api.attendreConnexion(response.demande_id);
  assert.equal(accepted.etat, 'ouverte');
  if (accepted.etat !== 'ouverte') return;
  assert.equal('mot_de_passe' in accepted.personne, false);
  const me = await api.moi(accepted.jeton);
  assert.equal(me.personne.role, 'prestataire');
});
