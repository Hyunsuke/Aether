// The « C'est moi » flow is tested as it will run once the phone page confirms.
process.env.CONFIRMATION_TELEPHONE = '1';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, db } from './helpers.ts';
import { envoyes } from '../src/emails.ts';
import { hacherMotDePasse, verifierMotDePasse } from '../src/comptes.ts';
import { oublierEssais } from '../src/limite.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

const post = (url: string, payload?: object, headers?: Record<string, string>) => app.inject({ method: 'POST', url, payload, headers });
const MDP = 'un-mot-de-passe-long';
const inscrire = (email: string, mot_de_passe = MDP) =>
  post('/v1/auth/inscription', { nom: 'Paul Martin', email, mot_de_passe, organisation: { nom: 'Agence Martin', metier: 'agence_immobiliere', postes_prevus: 4 } });
const dernierCode = (email: string) => envoyes.filter((m) => m.a === email).at(-1)!.sujet.slice(0, 6);
const bearer = (jeton: string) => ({ authorization: `Bearer ${jeton}` });

async function compteVerifie(email: string) {
  await inscrire(email);
  return (await post('/v1/auth/verification', { email, code: dernierCode(email) })).json();
}

test('password hash round trip', async () => {
  const h = await hacherMotDePasse('secret-de-douze');
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifierMotDePasse('secret-de-douze', h), true);
  assert.equal(await verifierMotDePasse('autre-secret!', h), false);
});

test('signup creates the organisation and a leader, then the code opens a session', async () => {
  const r = await inscrire('paul@martin.example');
  assert.equal(r.statusCode, 201);
  const { organisation_id, role, mot_de_passe_hash } = (await db.query('SELECT organisation_id, role, mot_de_passe_hash FROM personnes WHERE id = $1', [r.json().personne_id])).rows[0];
  assert.equal(role, 'dirigeant');
  assert.notEqual(mot_de_passe_hash, MDP);
  assert.deepEqual((await db.query('SELECT nom, metier, postes_prevus FROM organisations WHERE id = $1', [organisation_id])).rows[0], { nom: 'Agence Martin', metier: 'agence_immobiliere', postes_prevus: 4 });
  assert.match(dernierCode('paul@martin.example'), /^\d{6}$/);

  assert.equal((await inscrire('PAUL@martin.example')).statusCode, 409);
  assert.equal((await inscrire('court@martin.example', 'court')).statusCode, 400);

  const s = (await post('/v1/auth/verification', { email: 'Paul@Martin.example', code: dernierCode('paul@martin.example') })).json();
  assert.equal(s.etat, 'ouverte');
  assert.equal(s.personne.mot_de_passe_hash, undefined);
  const moi = (await app.inject({ url: '/v1/moi', headers: bearer(s.jeton) })).json();
  assert.equal(moi.organisations[0].id, organisation_id);
  // A code works once.
  assert.equal((await post('/v1/auth/verification', { email: 'paul@martin.example', code: dernierCode('paul@martin.example') })).statusCode, 400);
});

test('wrong codes: 5 tries then the code is dead', async () => {
  await inscrire('lea@martin.example');
  const bon = dernierCode('lea@martin.example');
  const faux = bon === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await post('/v1/auth/verification', { email: 'lea@martin.example', code: faux })).statusCode, 400);
  assert.equal((await post('/v1/auth/verification', { email: 'lea@martin.example', code: bon })).statusCode, 400);
});

test('login: same error for unknown email and wrong password; unverified gets a new code', async () => {
  await compteVerifie('ana@martin.example');
  const inconnu = await post('/v1/auth/connexion', { email: 'personne@nulle.example', mot_de_passe: MDP });
  const mauvais = await post('/v1/auth/connexion', { email: 'ana@martin.example', mot_de_passe: 'mauvais-mot-de-passe' });
  assert.equal(inconnu.statusCode, 401);
  assert.deepEqual(inconnu.json(), mauvais.json());

  const ok = (await post('/v1/auth/connexion', { email: 'ANA@martin.example', mot_de_passe: MDP })).json();
  assert.equal(ok.etat, 'ouverte');

  await inscrire('non@martin.example');
  const avant = envoyes.length;
  assert.equal((await post('/v1/auth/connexion', { email: 'non@martin.example', mot_de_passe: MDP })).statusCode, 403);
  assert.equal(envoyes.length, avant + 1);
});

test('with a subscribed phone: "C\'est moi" opens the session once; refusal and wrong person', async () => {
  const s = await compteVerifie('claire@morel.example');
  await db.query(`UPDATE personnes SET appareils_notification = '[{"endpoint":"https://push.example/1"}]' WHERE id = $1`, [s.personne.id]);
  const demande = async () => (await app.inject({ method: 'POST', url: '/v1/auth/connexion', payload: { email: 'claire@morel.example', mot_de_passe: MDP }, headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7)' } })).json();
  const attendre = async (id: string) => app.inject({ url: `/v1/auth/connexion/${id}` });

  const d = await demande();
  assert.deepEqual([d.etat, d.lieu], ['en_attente', "Mac · à l'instant"]);
  assert.deepEqual((await attendre(d.demande_id)).json(), { etat: 'en_attente' });

  const autre = await compteVerifie('intrus@ailleurs.example');
  assert.equal((await post(`/v1/auth/connexion/${d.demande_id}/confirmer`, {}, bearer(autre.jeton))).statusCode, 404);
  assert.equal((await post(`/v1/auth/connexion/${d.demande_id}/confirmer`, {}, bearer(s.jeton))).statusCode, 204);
  const ouverte = (await attendre(d.demande_id)).json();
  assert.equal(ouverte.etat, 'ouverte');
  assert.equal((await app.inject({ url: '/v1/moi', headers: bearer(ouverte.jeton) })).statusCode, 200);
  assert.equal((await attendre(d.demande_id)).statusCode, 404, 'the session is handed out once');

  const refus = await demande();
  await post(`/v1/auth/connexion/${refus.demande_id}/confirmer`, { accepter: false }, bearer(s.jeton));
  assert.deepEqual((await attendre(refus.demande_id)).json(), { etat: 'refusee' });

  const vieille = await demande();
  await db.query("UPDATE demandes_connexion SET expire_le = now() WHERE id = $1", [vieille.demande_id]);
  assert.deepEqual((await attendre(vieille.demande_id)).json(), { etat: 'expiree' });
  assert.equal((await post(`/v1/auth/connexion/${vieille.demande_id}/confirmer`, {}, bearer(s.jeton))).statusCode, 404);
});

test('logout closes the session', async () => {
  const s = await compteVerifie('fin@martin.example');
  assert.equal((await post('/v1/auth/deconnexion', undefined, bearer(s.jeton))).statusCode, 204);
  assert.equal((await app.inject({ url: '/v1/moi', headers: bearer(s.jeton) })).statusCode, 401);
});

test('login: 10 tries per email every 15 minutes, then 429 even with the right password', async () => {
  oublierEssais();
  await compteVerifie('lea@martin.example');
  for (let i = 0; i < 10; i++) assert.equal((await post('/v1/auth/connexion', { email: 'lea@martin.example', mot_de_passe: 'mauvais-mot-de-passe' })).statusCode, 401);
  assert.equal((await post('/v1/auth/connexion', { email: 'LEA@martin.example', mot_de_passe: MDP })).statusCode, 429);
  oublierEssais();
});
