import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp, db, org, personne } from './helpers.ts';
import { codeInstallation } from '../src/postes.ts';
import { oublierEssais } from '../src/limite.ts';

const app = buildApp();
after(async () => { await app.close(); await db.end(); });

const morel = await org('Cabinet Morel Expertise');
const claire = await personne(morel, 'dirigeant');
const autreOrg = await org('Autre');
const autre = await personne(autreOrg, 'dirigeant');

async function enroler(nom = 'Mac de Julie') {
  const lien = (await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?organisation_id=${morel}`, headers: claire.headers })).json();
  const r = await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: lien.code_installation.toLowerCase(), nom, systeme: 'macOS 15.7', version_agent: '0.2.0' } });
  assert.equal(r.statusCode, 201);
  const { poste_id, jeton } = r.json();
  return { id: poste_id as string, headers: { authorization: `Bearer ${jeton}` } };
}
const ev = (type: string, donnees: object, id = randomUUID()) => ({ id, type, version: 1, emis_le: new Date().toISOString(), donnees });
const envoyer = (p: { headers: Record<string, string> }, evenements: object[]) =>
  app.inject({ method: 'POST', url: '/v1/evenements', headers: p.headers, payload: { evenements } });
const postes = async () => (await app.inject({ url: `/v1/postes?organisation_id=${morel}`, headers: claire.headers })).json();

test('install code is readable', () => {
  assert.match(codeInstallation('Cabinet Morel Expertise'), /^MOREL-[A-HJKMNP-Z2-9]{8}$/);
  assert.match(codeInstallation('Él'), /^AETHER-/);
});

test('install link: only for an accessible organisation; enrollment needs a valid code', async () => {
  const r = await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?organisation_id=${morel}`, headers: claire.headers });
  assert.equal(r.statusCode, 201);
  assert.ok(r.json().url.endsWith(`/installer?code=${r.json().code_installation}`));
  assert.equal((await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?organisation_id=${morel}`, headers: autre.headers })).statusCode, 403);
  // An employee cannot hand out install links.
  const salarie = await personne(morel, 'salarie');
  assert.equal((await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?organisation_id=${morel}`, headers: salarie.headers })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: 'MOREL-FAUX00', nom: 'X', systeme: 'macOS' } })).statusCode, 404);
  await db.query("UPDATE liens_installation SET expire_le = now() WHERE code = $1", [r.json().code_installation]);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: r.json().code_installation, nom: 'X', systeme: 'macOS' } })).statusCode, 404);
});

test('each workstation gets its own token, stored hashed', async () => {
  const a = await enroler('Mac A');
  const b = await enroler('Mac B');
  assert.notEqual(a.headers.authorization, b.headers.authorization);
  const { jeton_hash } = (await db.query('SELECT jeton_hash FROM postes WHERE id = $1', [a.id])).rows[0];
  assert.ok(!a.headers.authorization.includes(jeton_hash));
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: { authorization: 'Bearer poste_faux' } })).statusCode, 401);
  // A session token is not a workstation token, and vice versa.
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: claire.headers })).statusCode, 401);
  assert.equal((await app.inject({ url: '/v1/moi', headers: a.headers })).statusCode, 401);
});

test('heartbeat, dedup and bad events', async () => {
  const p = await enroler();
  await db.query("UPDATE postes SET dernier_signal_le = now() - interval '2 hours' WHERE id = $1", [p.id]);
  assert.equal((await postes()).find((x: { id: string }) => x.id === p.id).etat, 'eteint');
  const signal = ev('poste.signal', { version_agent: '0.3.0', systeme: 'macOS 26.1', agents_branches: ['claude-code', 'cursor', 'inconnu'] });
  assert.deepEqual((await envoyer(p, [signal])).json(), { recus: 1, ignores: 0 });
  assert.deepEqual((await envoyer(p, [signal, ev('poste.inventaire', { ias: [{ cle: 'x' }] })])).json(), { recus: 0, ignores: 2 });
  const vu = (await postes()).find((x: { id: string }) => x.id === p.id);
  assert.equal(vu.etat, 'actif');
  assert.equal(vu.version_agent, '0.3.0');
  assert.deepEqual(vu.agents_branches, ['claude-code', 'cursor']);
  assert.equal((await envoyer(p, [{ id: 'x', type: 'poste.signal', version: 2, emis_le: 'hier', donnees: {} }])).statusCode, 400);
});

test('inventory replaces the previous one and keeps the leader choices', async () => {
  const p = await enroler();
  const ia = (cle: string, statut_propose = 'a_regarder') => ({ cle, nom: cle, categorie: 'application', controle: 'detection_et_coupure', statut_propose });
  await envoyer(p, [ev('poste.inventaire', { ias: [ia('chatgpt'), ia('ollama'), ia('ext'), ia('vieux')] })]);
  await db.query("UPDATE ias SET statut = 'ok', validee_le = now() WHERE poste_id = $1 AND cle = 'chatgpt'", [p.id]);
  await db.query("UPDATE ias SET statut = 'bloque' WHERE poste_id = $1 AND cle = 'ollama'", [p.id]);
  await envoyer(p, [ev('poste.inventaire', { ias: [ia('chatgpt'), ia('ollama', 'ok'), ia('ext', 'ok')] })]);
  const rows = (await db.query('SELECT cle, statut FROM ias WHERE poste_id = $1 ORDER BY cle', [p.id])).rows;
  assert.deepEqual(rows, [{ cle: 'chatgpt', statut: 'ok' }, { cle: 'ext', statut: 'ok' }, { cle: 'ollama', statut: 'bloque' }]);
  await envoyer(p, [ev('ia.inconnue', { cle: 'inconnu-notegenius', nom: 'NoteGenius', indices: [2, 3], details_techniques: ['Parle à OpenAI'] })]);
  const inconnue = (await db.query("SELECT statut, categorie FROM ias WHERE poste_id = $1 AND cle = 'inconnu-notegenius'", [p.id])).rows[0];
  assert.deepEqual(inconnue, { statut: 'a_regarder', categorie: 'programme_inconnu' });
});

test('agent stop marks Aether stopped, except updates; a signal clears it', async () => {
  const p = await enroler();
  const etat = async () => (await postes()).find((x: { id: string }) => x.id === p.id).etat;
  await envoyer(p, [ev('agent.arret', { raison: 'mise_a_jour' })]);
  assert.equal(await etat(), 'actif');
  await envoyer(p, [ev('agent.arret', { raison: 'arret_utilisateur' })]);
  assert.equal(await etat(), 'aether_arrete');
  await envoyer(p, [ev('poste.signal', {})]);
  assert.equal(await etat(), 'actif');
});

test('remote commands: created by the console, read and answered by the workstation', async () => {
  const p = await enroler();
  const autreMac = await enroler('Mac de Karim');
  const url = `/v1/postes/${p.id}/commandes`;
  assert.equal((await app.inject({ method: 'POST', url, headers: autre.headers, payload: { type: 'couper_tout' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url, headers: claire.headers, payload: { type: 'formater' } })).statusCode, 400);
  const c = (await app.inject({ method: 'POST', url, headers: claire.headers, payload: { type: 'arreter_programme', parametres: { ia_cle: 'ollama' } } })).json();
  assert.equal(c.etat, 'en_attente');
  const lues = (await app.inject({ url: '/v1/postes/moi/commandes', headers: p.headers })).json();
  assert.deepEqual(lues.commandes.map((x: { id: string }) => x.id), [c.id]);
  assert.equal(lues.disjoncteur_ouvert, false);
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: autreMac.headers })).json().commandes.length, 0);
  // Another workstation cannot answer for this one.
  await envoyer(autreMac, [ev('commande.resultat', { commande_id: c.id, etat: 'appliquee' })]);
  assert.equal((await db.query('SELECT etat FROM commandes WHERE id = $1', [c.id])).rows[0].etat, 'en_attente');
  await envoyer(p, [ev('commande.resultat', { commande_id: c.id, etat: 'appliquee', resultat: 'Ollama arrêté' })]);
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: p.headers })).json().commandes.length, 0);
});

test('patch: leave, user change, retire revokes the token', async () => {
  const p = await enroler();
  const url = `/v1/postes/${p.id}`;
  const julie = (await app.inject({ method: 'POST', url: `/v1/personnes?organisation_id=${morel}`, headers: claire.headers, payload: { nom: 'Julie', email: `${randomUUID()}@m.example`, role: 'salarie' } })).json();
  let r = (await app.inject({ method: 'PATCH', url, headers: claire.headers, payload: { en_conge_jusquau: '2099-01-01', personne_id: julie.id } })).json();
  assert.equal(r.etat, 'en_conge');
  assert.equal(r.en_conge_jusquau, '2099-01-01');
  assert.equal(r.personne.nom, 'Julie');
  r = (await app.inject({ method: 'PATCH', url, headers: claire.headers, payload: { en_conge_jusquau: null } })).json();
  assert.equal(r.etat, 'actif');
  const etranger = (await db.query("INSERT INTO personnes (organisation_id, nom, email, role) VALUES ($1, 'X', $2, 'salarie') RETURNING id", [autreOrg, `${randomUUID()}@x.example`])).rows[0].id;
  assert.equal((await app.inject({ method: 'PATCH', url, headers: claire.headers, payload: { personne_id: etranger } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'PATCH', url, headers: autre.headers, payload: { retirer: true } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'PATCH', url, headers: claire.headers, payload: { retirer: true } })).json().etat, 'retire');
  // Retired: 410 (not 401) on every poste route, so the Mac lets go of Claude Code instead of refusing everything.
  const retire = await envoyer(p, [ev('poste.signal', {})]);
  assert.deepEqual([retire.statusCode, retire.json().code], [410, 'poste_retire']);
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: p.headers })).statusCode, 410);
});

test('enrolment: 30 tries per address every 15 minutes, then 429', async () => {
  oublierEssais();
  const essai = () => app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: 'MOREL-DEVINE00', nom: 'X', systeme: 'macOS' } });
  for (let i = 0; i < 30; i++) assert.equal((await essai()).statusCode, 404);
  assert.equal((await essai()).statusCode, 429);
  oublierEssais();
});

test('the leader suspends Aether on one Mac: its actions pass unchecked; an employee cannot; the breaker still wins', async () => {
  const { id, headers: posteHeaders } = await enroler('Mac suspendu');
  const lireEnv = () => app.inject({ method: 'POST', url: '/v1/actions', headers: posteHeaders,
    payload: { agent: 'claude-code', dossier: '/Users/x', outil: 'Read', type: 'lecture', chemin: '/Users/x/projet/.env', envoye_le: new Date().toISOString() } });
  const patch = (headers: Record<string, string>, protection_suspendue: boolean) =>
    app.inject({ method: 'PATCH', url: `/v1/postes/${id}`, headers, payload: { protection_suspendue } });

  assert.equal((await lireEnv()).json().etat, 'refusee');
  const salarie = await personne(morel, 'salarie');
  assert.equal((await patch(salarie.headers, true)).statusCode, 403);

  const r = await patch(claire.headers, true);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().protection_suspendue, true);
  assert.deepEqual([(await lireEnv()).json().etat, (await lireEnv()).json().decision_id], ['autorisee', null]);
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: posteHeaders })).json().protection_suspendue, true);

  await db.query('UPDATE organisations SET disjoncteur_ouvert = true WHERE id = $1', [morel]);
  assert.equal((await lireEnv()).json().etat, 'refusee', 'disjoncteur ouvert : tout s’arrête, même un poste suspendu');
  await db.query('UPDATE organisations SET disjoncteur_ouvert = false WHERE id = $1', [morel]);

  assert.equal((await patch(claire.headers, false)).json().protection_suspendue, false);
  assert.equal((await lireEnv()).json().etat, 'refusee');
});

test('un Mac = une ligne : se reconnecter réutilise le poste du même Mac, avec un nouveau jeton', async () => {
  const lien = (await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?organisation_id=${morel}`, headers: claire.headers })).json();
  const enrole = (identifiant_materiel?: string, nom = 'MacBook de Henri') => app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: lien.code_installation, nom, systeme: 'macOS 15.7', ...(identifiant_materiel ? { identifiant_materiel } : {}) } });
  const empreinte = 'a'.repeat(64);
  const avant = (await postes()).length;

  const premier = (await enrole(empreinte)).json();
  const second = (await enrole(empreinte, 'MacBook Pro de Henri')).json();
  assert.equal(second.poste_id, premier.poste_id, 'même Mac, même ligne');
  assert.equal((await postes()).length, avant + 1);
  assert.equal((await postes()).find((p: { id: string }) => p.id === premier.poste_id).nom, 'MacBook Pro de Henri');
  // Seule la dernière installation parle pour ce Mac.
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: { authorization: `Bearer ${premier.jeton}` } })).statusCode, 401);
  assert.equal((await app.inject({ url: '/v1/postes/moi/commandes', headers: { authorization: `Bearer ${second.jeton}` } })).statusCode, 200);

  // Retiré puis relié : le même poste revient, avec son historique.
  await app.inject({ method: 'PATCH', url: `/v1/postes/${premier.poste_id}`, headers: claire.headers, payload: { retirer: true } });
  const retour = (await enrole(empreinte)).json();
  assert.equal(retour.poste_id, premier.poste_id);
  assert.notEqual((await postes()).find((p: { id: string }) => p.id === premier.poste_id).etat, 'retire');

  // Un autre Mac, ou une ancienne app sans empreinte : une nouvelle ligne.
  assert.notEqual((await enrole('b'.repeat(64))).json().poste_id, premier.poste_id);
  assert.notEqual((await enrole()).json().poste_id, premier.poste_id);
  // L'empreinte ne vaut que dans son entreprise.
  const lienAutre = (await app.inject({ method: 'POST', url: `/v1/postes/liens-installation?organisation_id=${autreOrg}`, headers: autre.headers })).json();
  const ailleurs = (await app.inject({ method: 'POST', url: '/v1/postes/enrolement', payload: { code_installation: lienAutre.code_installation, nom: 'MacBook de Henri', systeme: 'macOS', identifiant_materiel: empreinte } })).json();
  assert.notEqual(ailleurs.poste_id, premier.poste_id);
  // Pas n'importe quoi dans le champ.
  assert.equal((await enrole('pas-une-empreinte')).statusCode, 400);
});
