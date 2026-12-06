import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp, db, org, personne, sha256 } from './helpers.ts';
import { envoyes } from '../src/emails.ts';
import { hacherMotDePasse } from '../src/comptes.ts';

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

test('a provider already registered is invited, not duplicated, and sees nothing before accepting', async () => {
  const bertinOrg = await org('Infogérance Bertin');
  const bertin = (await db.query("INSERT INTO personnes (organisation_id, nom, email, role) VALUES ($1, 'Bertin', 'support@bertin.example', 'prestataire') RETURNING id", [bertinOrg])).rows[0].id;
  const r = await app.inject({ method: 'POST', url: `/v1/personnes?${q}`, headers: claire.headers, payload: { nom: 'Bertin', email: 'SUPPORT@bertin.example', role: 'prestataire' } });
  assert.equal(r.statusCode, 201);
  assert.equal(r.json().id, bertin);
  assert.equal(r.json().organisation_id, undefined, 'nothing about their own organisation');
  assert.equal(envoyes.at(-1)!.a, 'support@bertin.example');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM personnes WHERE lower(email) = $1', ['support@bertin.example'])).rows[0].n, 1);

  // Pending: no access, not asked to decide, until Bertin accepts from their own session.
  const jeton = 'session-bertin-test';
  await db.query('INSERT INTO sessions (jeton_hash, personne_id) VALUES ($1, $2)', [sha256(jeton), bertin]);
  const h = { authorization: `Bearer ${jeton}` };
  assert.equal((await app.inject({ url: `/v1/postes?${q}`, headers: h })).statusCode, 403);
  const moi = (await app.inject({ url: '/v1/moi', headers: h })).json();
  assert.deepEqual(moi.invitations.map((i: { id: string }) => i.id), [morel]);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/moi/invitations/${morel}/accepter`, headers: h })).statusCode, 204);
  assert.equal((await app.inject({ url: `/v1/postes?${q}`, headers: h })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/moi/invitations/${morel}/accepter`, headers: h })).statusCode, 404, 'already accepted');
});

test('demo organisations only email .example addresses; leader-only home details; unknown cursor', async () => {
  const demo = await org('Démo');
  await db.query('UPDATE organisations SET demo = true WHERE id = $1', [demo]);
  const chef = await personne(demo, 'dirigeant');
  const ajouter = (email: string) => app.inject({ method: 'POST', url: `/v1/personnes?organisation_id=${demo}`, headers: chef.headers, payload: { nom: 'X Y', email, role: 'salarie' } });
  assert.equal((await ajouter('victime@gmail.com')).json().invitation_envoyee, false);
  assert.equal((await ajouter('lea@demo.example')).json().invitation_envoyee, true);
  assert.equal((await app.inject({ url: `/v1/actions?${q}&apres=${randomUUID()}`, headers: claire.headers })).statusCode, 400);
});

test('« C\'est moi » stays off until the phone page ships: a subscribed person still logs in', async () => {
  const o = await org('Connexion');
  const email = `${randomUUID()}@test.example`;
  await db.query(
    `INSERT INTO personnes (organisation_id, nom, email, role, mot_de_passe_hash, email_verifie_le, appareils_notification)
     VALUES ($1, 'Chef', $2, 'dirigeant', $3, now(), '[{"endpoint":"https://push.example/1","keys":{"p256dh":"p","auth":"a"}}]')`,
    [o, email, await hacherMotDePasse('mot-de-passe-long')],
  );
  const r = await app.inject({ method: 'POST', url: '/v1/auth/connexion', payload: { email, mot_de_passe: 'mot-de-passe-long' } });
  assert.equal(r.json().etat, 'ouverte');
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

test('departure: no more login, sessions or Mac; history kept; last leader stays; provider loses access only', async () => {
  const o = await org('Départs');
  const chef = await personne(o, 'dirigeant');
  const karim = await personne(o, 'salarie');
  const qo = `organisation_id=${o}`;
  const lien = (await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?${qo}`, headers: chef.headers })).json();
  const mac = (await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: lien.code_installation, nom: 'Mac de Karim', systeme: 'macOS' } })).json();
  await app.inject({ method: 'PATCH', url: `/v1/postes/${mac.poste_id}`, headers: chef.headers, payload: { personne_id: karim.id } });
  await app.inject({ method: 'POST', url: '/v1/actions', headers: { authorization: `Bearer ${mac.jeton}` }, payload: { agent: 'claude-code', dossier: '/x', outil: 'Bash', type: 'commande', commande: 'ls', envoye_le: new Date().toISOString() } });

  const depart = (pid: string, h = chef.headers, orgId = o) => app.inject({ method: 'POST', url: `/v1/personnes/${pid}/depart?organisation_id=${orgId}`, headers: h });
  assert.equal((await depart(chef.id)).statusCode, 409, 'not yourself');
  assert.equal((await depart(karim.id, karim.headers)).statusCode, 403);
  assert.equal((await depart(karim.id)).statusCode, 204);
  assert.equal((await app.inject({ url: '/v1/moi', headers: karim.headers })).statusCode, 401, 'sessions revoked');
  assert.ok(!(await app.inject({ url: `/v1/personnes?${qo}`, headers: chef.headers })).json().some((p: { id: string }) => p.id === karim.id));
  const poste = (await app.inject({ url: `/v1/postes?${qo}`, headers: chef.headers })).json()[0];
  assert.equal(poste.personne, null);
  assert.equal(poste.etat, 'retire', 'their Mac is released');
  const apres = await app.inject({ method: 'POST', url: '/v1/actions', headers: { authorization: `Bearer ${mac.jeton}` }, payload: { agent: 'claude-code', dossier: '/x', outil: 'Bash', type: 'commande', commande: 'ls', envoye_le: new Date().toISOString() } });
  assert.deepEqual([apres.statusCode, apres.json().code], [410, 'poste_retire'], 'Aether no longer controls their AI');
  assert.equal((await app.inject({ url: `/v1/actions?${qo}&archives=true`, headers: chef.headers })).json().actions[0].archivee, true);
  assert.equal((await depart(karim.id)).statusCode, 404, 'already gone');

  // Last leader stays; a second one may leave.
  const chef2 = await personne(o, 'dirigeant');
  assert.equal((await depart(chef2.id)).statusCode, 204);
  const seul = await personne(o, 'associe');
  assert.equal((await depart(chef.id, seul.headers)).statusCode, 409, 'last leader');

  // A provider of this company leaving stops deciding for its clients.
  const presta = await personne(o, 'prestataire');
  const client = await org('Client');
  await db.query('INSERT INTO acces (personne_id, organisation_id) VALUES ($1, $2)', [presta.id, client]);
  assert.equal((await depart(presta.id)).statusCode, 204);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM acces WHERE personne_id = $1', [presta.id])).rows[0].n, 0);

  // A provider from another organisation only loses this access.
  const prest = await personne(await org('Presta'), 'prestataire');
  await db.query('INSERT INTO acces (personne_id, organisation_id) VALUES ($1, $2)', [prest.id, o]);
  assert.equal((await depart(prest.id)).statusCode, 204);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM acces WHERE personne_id = $1', [prest.id])).rows[0].n, 0);
  assert.equal((await app.inject({ url: '/v1/moi', headers: prest.headers })).statusCode, 200, 'still a provider elsewhere');

  // Detach a Mac without assigning anyone.
  const julie = await personne(o, 'salarie');
  await app.inject({ method: 'PATCH', url: `/v1/postes/${mac.poste_id}`, headers: chef.headers, payload: { personne_id: julie.id } });
  const r = await app.inject({ method: 'PATCH', url: `/v1/postes/${mac.poste_id}`, headers: chef.headers, payload: { personne_id: null } });
  assert.equal(r.json().personne, null);
});
