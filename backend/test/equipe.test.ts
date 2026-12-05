import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, db, org, personne } from './helpers.ts';
import { envoyes } from '../src/emails.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

const morel = await org('Cabinet Morel Expertise');
const claire = await personne(morel, 'dirigeant');
const salarie = await personne(morel, 'salarie');
const q = `organisation_id=${morel}`;

test('resend: a fresh invitation for an employee already in the team, leader or provider only', async () => {
  const julie = (await app.inject({ method: 'POST', url: `/v1/personnes?${q}`, headers: claire.headers, payload: { nom: 'Julie Fabre', email: 'julie@morel.example', role: 'salarie' } })).json();
  assert.equal(julie.invitation_envoyee, true);
  const avant = envoyes.length;
  const r = await app.inject({ method: 'POST', url: `/v1/personnes/${julie.id}/renvoyer`, headers: claire.headers });
  assert.deepEqual(r.json(), { invitation_envoyee: true });
  assert.equal(envoyes.length, avant + 1);
  assert.equal(envoyes.at(-1)!.a, 'julie@morel.example');
  assert.equal((await app.inject({ method: 'POST', url: `/v1/personnes/${julie.id}/renvoyer`, headers: salarie.headers })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/personnes/${claire.id}/renvoyer`, headers: claire.headers })).statusCode, 409);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/personnes?${q}`, headers: salarie.headers, payload: { nom: 'X', email: 'x@morel.example', role: 'salarie' } })).statusCode, 403);
});

test('a provider already registered gets access, not a duplicate', async () => {
  const bertinOrg = await org('Infogérance Bertin');
  const bertin = (await db.query("INSERT INTO personnes (organisation_id, nom, email, role) VALUES ($1, 'Bertin', 'support@bertin.example', 'prestataire') RETURNING id", [bertinOrg])).rows[0].id;
  const r = await app.inject({ method: 'POST', url: `/v1/personnes?${q}`, headers: claire.headers, payload: { nom: 'Bertin', email: 'SUPPORT@bertin.example', role: 'prestataire' } });
  assert.equal(r.statusCode, 201);
  assert.equal(r.json().id, bertin);
  assert.equal(envoyes.at(-1)!.a, 'support@bertin.example');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM personnes WHERE lower(email) = $1', ['support@bertin.example'])).rows[0].n, 1);
  assert.equal((await db.query('SELECT peut_decider FROM acces WHERE personne_id = $1 AND organisation_id = $2', [bertin, morel])).rows[0].peut_decider, true);
});

test('command state, user change archives history, only a decider changes a Mac', async () => {
  const lien = (await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?${q}`, headers: claire.headers })).json();
  const mac = (await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: lien.code_installation, nom: 'Mac de Julie', systeme: 'macOS' } })).json();
  const jeton = { authorization: `Bearer ${mac.jeton}` };

  assert.equal((await app.inject({ method: 'POST', url: `/v1/postes/${mac.poste_id}/commandes`, headers: salarie.headers, payload: { type: 'corriger' } })).statusCode, 403);
  const c = (await app.inject({ method: 'POST', url: `/v1/postes/${mac.poste_id}/commandes`, headers: claire.headers, payload: { type: 'corriger' } })).json();
  const lire = () => app.inject({ url: `/v1/postes/${mac.poste_id}/commandes/${c.id}`, headers: claire.headers });
  assert.equal((await lire()).json().etat, 'en_attente');
  await app.inject({ method: 'POST', url: '/v1/evenements', headers: jeton, payload: { evenements: [{ id: 'r1', type: 'commande.resultat', version: 1, emis_le: new Date().toISOString(), donnees: { commande_id: c.id, etat: 'appliquee', resultat: 'Ollama limité' } }] } });
  const lu = (await lire()).json();
  assert.deepEqual([lu.etat, lu.resultat], ['appliquee', 'Ollama limité']);
  assert.ok(lu.appliquee_le);

  await app.inject({ method: 'POST', url: '/v1/actions', headers: jeton, payload: { agent: 'claude-code', dossier: '/Users/julie', outil: 'Bash', type: 'commande', commande: 'ls', envoye_le: new Date().toISOString() } });
  const journal = async (archives = false) => (await app.inject({ url: `/v1/actions?${q}&poste_id=${mac.poste_id}${archives ? '&archives=true' : ''}`, headers: claire.headers })).json().actions;
  assert.equal((await journal()).length, 1);

  assert.equal((await app.inject({ method: 'PATCH', url: `/v1/postes/${mac.poste_id}`, headers: salarie.headers, payload: { personne_id: salarie.id } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'PATCH', url: `/v1/postes/${mac.poste_id}`, headers: claire.headers, payload: { personne_id: salarie.id } })).statusCode, 200);
  assert.equal((await journal()).length, 0);
  const archive = await journal(true);
  assert.deepEqual([archive.length, archive[0].archivee], [1, true]);
});
