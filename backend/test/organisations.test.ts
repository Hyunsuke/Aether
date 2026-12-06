import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, db, org, personne } from './helpers.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

const morel = await org('Cabinet Morel');
const autre = await org('Autre cabinet');
const bertinOrg = await org('Infogérance Bertin');
const claire = await personne(morel, 'dirigeant');
const bertin = await personne(bertinOrg, 'prestataire');
await db.query('INSERT INTO acces (personne_id, organisation_id) VALUES ($1, $2)', [bertin.id, morel]);

test('health is public, /v1 needs a session', async () => {
  assert.equal((await app.inject('/health')).statusCode, 200);
  assert.equal((await app.inject('/v1/moi')).statusCode, 401);
  assert.equal((await app.inject({ url: '/v1/moi', headers: { authorization: 'Bearer faux' } })).statusCode, 401);
});

test('expired session is refused', async () => {
  const p = await personne(morel, 'associe');
  await db.query("UPDATE sessions SET expire_le = now() - interval '1 second' WHERE personne_id = $1", [p.id]);
  assert.equal((await app.inject({ url: '/v1/moi', headers: p.headers })).statusCode, 401);
});

test('moi lists own organisation, provider also sees clients', async () => {
  const c = (await app.inject({ url: '/v1/moi', headers: claire.headers })).json();
  assert.equal(c.personne.id, claire.id);
  assert.equal(c.personne.mot_de_passe_hash, undefined);
  assert.deepEqual(c.organisations.map((o: { id: string }) => o.id), [morel]);
  const b = (await app.inject({ url: '/v1/moi', headers: bertin.headers })).json();
  assert.deepEqual(new Set(b.organisations.map((o: { id: string }) => o.id)), new Set([morel, bertinOrg]));
});

test('personnes is scoped to accessible organisations', async () => {
  const url = (o: string) => `/v1/personnes?organisation_id=${o}`;
  assert.equal((await app.inject({ url: url(morel), headers: bertin.headers })).statusCode, 200);
  assert.equal((await app.inject({ url: url(autre), headers: claire.headers })).statusCode, 403);
  assert.equal((await app.inject({ url: url(autre), headers: bertin.headers })).statusCode, 403);
  assert.equal((await app.inject({ url: url('pas-un-uuid'), headers: claire.headers })).statusCode, 400);
});

test('add a person, duplicate email is 409, bad role is 400', async () => {
  const req = (body: object) => app.inject({ method: 'POST', url: `/v1/personnes?organisation_id=${morel}`, headers: claire.headers, payload: body });
  const r = await req({ nom: 'Julie Fabre', email: 'julie@morel.example', role: 'salarie' });
  assert.equal(r.statusCode, 201);
  assert.equal(r.json().organisation_id, morel);
  assert.equal(r.json().note_code, undefined);
  assert.equal((await req({ nom: 'Julie', email: 'JULIE@morel.example', role: 'salarie' })).statusCode, 409);
  assert.equal((await req({ nom: 'X', email: 'x@morel.example', role: 'admin' })).statusCode, 400);
  const autreReq = await app.inject({ method: 'POST', url: `/v1/personnes?organisation_id=${autre}`, headers: claire.headers, payload: { nom: 'X', email: 'y@x.example', role: 'salarie' } });
  assert.equal(autreReq.statusCode, 403);
});

test('note-lue needs the right code', async () => {
  const { id, note_code } = (await db.query("INSERT INTO personnes (organisation_id, nom, email, role) VALUES ($1, 'Léa', 'lea@morel.example', 'salarie') RETURNING id, note_code", [morel])).rows[0];
  assert.equal((await app.inject({ method: 'POST', url: `/v1/personnes/${id}/note-lue?code=faux` })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/personnes/${id}/note-lue?code=${note_code}` })).statusCode, 204);
  assert.ok((await db.query('SELECT note_lue_le FROM personnes WHERE id = $1', [id])).rows[0].note_lue_le);
});
