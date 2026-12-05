import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp, db, org, personne } from './helpers.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

const get = (orgId: string, headers: Record<string, string>) => app.inject({ url: `/v1/organisation/accueil?organisation_id=${orgId}`, headers });

async function poste(orgId: string, nom: string, retire = false, joursSansSignal = 0) {
  return (await db.query(
    `INSERT INTO postes (organisation_id, nom, jeton_hash, retire, dernier_signal_le) VALUES ($1, $2, gen_random_uuid()::text, $3, now() - make_interval(days => $4)) RETURNING id`,
    [orgId, nom, retire, joursSansSignal],
  )).rows[0].id as string;
}

test('empty organisation: everything in order', async () => {
  const o = await org('Vide');
  const claire = await personne(o, 'dirigeant');
  const r = await get(o, claire.headers);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), {
    phrase: 'Tout est en ordre', a_regarder: [],
    semaine: { actions_verifiees: 0, actions_bloquees: 0, alertes_envoyees: 0 },
    postes: { proteges: 0, prevus: 0 }, prestataire: null, disjoncteur_ouvert: false,
  });
});

test('home sums AIs to review, week, workstations and provider', async () => {
  const o = await org('Morel');
  const claire = await personne(o, 'dirigeant');
  const bertin = await personne(await org('Bertin'), 'prestataire');
  await db.query('INSERT INTO acces (personne_id, organisation_id) VALUES ($1, $2)', [bertin.id, o]);
  await db.query('UPDATE organisations SET postes_prevus = 12 WHERE id = $1', [o]);

  const julie = await poste(o, 'Mac de Julie');
  const karim = await poste(o, 'Mac de Karim');
  await poste(o, 'Mac de Léa', false, 5);       // silent: not protected
  const retire = await poste(o, 'Ancien Mac', true);
  const ia = `INSERT INTO ias (poste_id, cle, nom, categorie, controle, statut, pourquoi, correction, details_techniques) VALUES ($1, $2, $2, 'modele_local', 'detection_seule', $3, $4, $5, $6)`;
  await db.query(ia, [karim, 'ollama', 'a_regarder', 'Ollama ouvert au Wi-Fi', 'Limiter Ollama à cet ordinateur', ['*:11434', 'llama3']]);
  await db.query(ia, [julie, 'ext', 'a_regarder', 'Extension qui lit tout', null, []]);
  await db.query(ia, [julie, 'chatgpt', 'ok', 'Validée', null, []]);
  await db.query(ia, [retire, 'vieux', 'a_regarder', 'Poste retiré', null, []]);
  const action = `INSERT INTO actions (poste_id, agent, type, verdict, etat, cree_le) VALUES ($1, 'claude-code', 'commande', $2, $3, now() - make_interval(days => $4))`;
  await db.query(action, [julie, 'ok', 'autorisee', 0]);
  await db.query(action, [julie, 'bloque', 'refusee', 1]);
  await db.query(action, [karim, 'a_regarder', 'expiree', 2]);
  await db.query(action, [karim, 'bloque', 'refusee', 10]); // older than a week
  await db.query("INSERT INTO alertes (organisation_id, type, canal, envoyee_le) VALUES ($1, 'decision', 'push', now())", [o]);

  const r = (await get(o, claire.headers)).json();
  assert.equal(r.phrase, '2 choses à regarder');
  assert.equal(r.a_regarder[0].ia.cle, 'ollama');
  assert.deepEqual(r.a_regarder[0], { ...r.a_regarder[0], titre: 'Ollama ouvert au Wi-Fi', explication: 'Limiter Ollama à cet ordinateur', detail_technique: '', peut_corriger: true });
  assert.deepEqual(r.a_regarder[0].ia.details_techniques, [], 'technical details are for the provider');
  const vuParBertin = (await get(o, bertin.headers)).json().a_regarder[0];
  assert.equal(vuParBertin.detail_technique, '*:11434 · llama3');
  assert.equal(r.a_regarder[1].peut_corriger, false);
  assert.deepEqual(r.semaine, { actions_verifiees: 3, actions_bloquees: 2, alertes_envoyees: 1 });
  assert.deepEqual(r.postes, { proteges: 2, prevus: 12 });
  assert.equal(r.prestataire.id, bertin.id);

  // The provider sees the client's home; another organisation does not.
  assert.equal((await get(o, bertin.headers)).statusCode, 200);
  assert.equal((await get(o, (await personne(await org('Autre'), 'dirigeant')).headers)).statusCode, 403);
});
