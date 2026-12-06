import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, db, org, personne } from './helpers.ts';
import { DEMO, reinitialiserDemo } from '../src/demo.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

const claire = { authorization: `Bearer ${DEMO.sessions.claire}` };
const q = `organisation_id=${DEMO.morel}`;

async function etat() {
  const n = async (sql: string) => (await db.query(sql, [DEMO.morel])).rows[0].n as number;
  return {
    postes: await n('SELECT count(*)::int AS n FROM postes WHERE organisation_id = $1'),
    actions: await n('SELECT count(*)::int AS n FROM actions a JOIN postes p ON p.id = a.poste_id WHERE p.organisation_id = $1'),
    decisions: await n('SELECT count(*)::int AS n FROM decisions WHERE organisation_id = $1'),
    alertes: await n('SELECT count(*)::int AS n FROM alertes WHERE organisation_id = $1'),
  };
}

test('demo: credible week, Léa’s Mac stopped, every story judged as written', async () => {
  await reinitialiserDemo();
  const postes = (await app.inject({ url: `/v1/postes?${q}`, headers: claire })).json();
  assert.deepEqual(Object.fromEntries(postes.map((p: { nom: string; etat: string }) => [p.nom, p.etat])),
    { 'Mac de Julie': 'actif', 'Mac de Karim': 'actif', 'Mac de Léa': 'aether_arrete' });

  const accueil = (await app.inject({ url: `/v1/organisation/accueil?${q}`, headers: claire })).json();
  assert.equal(accueil.phrase, '2 choses à regarder');
  assert.equal(accueil.prestataire.id, DEMO.bertin);
  assert.ok(accueil.semaine.actions_verifiees >= 35);

  const verdicts = (await db.query(
    `SELECT a.regle_cle, a.verdict, a.etat, d.resultat FROM actions a JOIN postes p ON p.id = a.poste_id LEFT JOIN decisions d ON d.action_id = a.id
     WHERE p.organisation_id = $1 AND a.verdict <> 'ok' ORDER BY a.cree_le`, [DEMO.morel])).rows;
  assert.deepEqual(verdicts.map((v) => [v.regle_cle, v.verdict, v.etat, v.resultat]), [
    ['secrets', 'bloque', 'refusee', null],
    [verdicts[1].regle_cle, 'a_regarder', 'autorisee', 'autorisee'],
    ['config_hooks', 'bloque', 'refusee', null],
    ['outil_mcp_sensible', 'a_regarder', 'expiree', 'expiree'],
    ['envoi_externe', 'a_regarder', 'refusee', 'refusee'],
  ]);

  // Claire logs in with the public demo password (no phone subscribed: session at once).
  const r = await app.inject({ method: 'POST', url: '/v1/auth/connexion', payload: { email: 'claire.morel@morel-expertise.example', mot_de_passe: DEMO.mot_de_passe } });
  assert.equal(r.statusCode, 200);
  assert.ok(r.json().jeton);
  // The demo Mac agent works with the fixed token.
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: { authorization: `Bearer ${DEMO.jetons.macJulie}` } })).statusCode, 200);
});

test('reset: same state again, the session’s real history erased, only for a demo organisation', async () => {
  await reinitialiserDemo();
  const avant = await etat();
  // A demo session: Claire cuts everything and a new Mac enrols.
  await app.inject({ method: 'POST', url: `/v1/organisation/disjoncteur?${q}`, headers: claire, payload: { ouvert: true } });
  const lien = (await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?${q}`, headers: claire })).json();
  await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: lien.code_installation, nom: 'Mac du jury', systeme: 'macOS' } });
  assert.notDeepEqual(await etat(), avant);

  assert.equal((await app.inject({ method: 'POST', url: `/v1/demo/reinitialiser?${q}`, headers: claire })).statusCode, 204);
  assert.deepEqual(await etat(), avant);
  assert.equal((await db.query('SELECT disjoncteur_ouvert FROM organisations WHERE id = $1', [DEMO.morel])).rows[0].disjoncteur_ouvert, false);

  const vraie = await org('Vrai cabinet');
  const dirigeant = await personne(vraie, 'dirigeant');
  assert.equal((await app.inject({ method: 'POST', url: `/v1/demo/reinitialiser?organisation_id=${vraie}`, headers: dirigeant.headers })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/demo/reinitialiser?${q}`, headers: dirigeant.headers })).statusCode, 403);
});
