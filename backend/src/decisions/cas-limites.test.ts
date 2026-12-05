// Issue #34 : chaque cas de l'écran « Cas limites » de la maquette.
// Lancer : node --test backend/src/decisions/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerCasLimites, joursOuvresSansSignal, MemoireCasLimites, PHRASES, type PosteSuivi } from './cas-limites.ts';
import { creerCircuit } from './circuit.ts';
import { REGLAGES_PAR_DEFAUT } from './types.ts';
import { envoi } from './banc.ts';
import type { NouvelleAlerte } from '../notifications/types.ts';
import { verifierSansContenu } from '../notifications/notify.ts';

function monde(debut = '2026-12-08T09:00:00Z') {
  let t = new Date(debut);
  const m = new MemoireCasLimites();
  m.organisations.set('org-morel', { id: 'org-morel', disjoncteur_ouvert: false });
  m.reglagesParOrg.set('org-morel', { ...REGLAGES_PAR_DEFAUT });
  m.personnesParOrg.set('org-morel', [
    { id: 'p-claire', nom: 'Claire Morel', role: 'dirigeant' },
    { id: 'p-bertin', nom: 'Infogérance Bertin', role: 'prestataire', peut_decider: true },
    { id: 'p-julie', nom: 'Julie Fabre', role: 'salarie' },
  ]);
  const poste = (id: string, nom: string): PosteSuivi => ({ id, organisation_id: 'org-morel', nom, dernier_signal_le: t.toISOString(), en_conge_jusquau: null, retire: false, aether_arrete_le: null, alerte_silencieux_le: null });
  m.suivre(poste('poste-julie', 'Mac de Julie'));
  m.suivre(poste('poste-karim', 'Mac de Karim'));
  const notifs: { a: string; alerte: NouvelleAlerte }[] = [];
  const notify = async (a: string, alerte: NouvelleAlerte) => { verifierSansContenu(alerte.titre, 80); verifierSansContenu(alerte.texte, 200); notifs.push({ a, alerte }); };
  const deps = { magasin: m, notify, urlTelephone: 'https://telephone.aether.example', urlConsole: 'https://console.aether.example', maintenant: () => t };
  return { cas: creerCasLimites(deps), circuit: creerCircuit(deps), m, notifs, regler: (iso: string) => { t = new Date(iso); } };
}
const types = (n: { alerte: NouvelleAlerte }[]) => n.map((x) => x.alerte.type);

// ---------------------------------------------------------------- ordinateur silencieux

test('jours ouvrés sans signal : le week-end ne compte pas', () => {
  const vendredi = new Date('2026-12-11T17:00:00Z');
  assert.equal(joursOuvresSansSignal(vendredi, new Date('2026-12-14T09:00:00Z')), 0, 'lundi matin');
  assert.equal(joursOuvresSansSignal(vendredi, new Date('2026-12-16T09:00:00Z')), 2, 'mercredi : lundi et mardi');
  assert.equal(joursOuvresSansSignal(vendredi, new Date('2026-12-17T09:00:00Z')), 3, 'jeudi');
  // Signal à 23 h 30 à Paris (22 h 30 UTC) : c'est bien le jour de Paris qui compte.
  assert.equal(joursOuvresSansSignal(new Date('2026-12-14T22:30:00Z'), new Date('2026-12-16T09:00:00Z')), 1, 'mardi 23 h 30 → jeudi : mercredi');
});

test('ordinateur silencieux : « éteint » sans alerte, puis une alerte après 3 jours ouvrés', async () => {
  const { cas, m, notifs, regler } = monde('2026-12-11T16:00:00Z'); // vendredi 17 h
  await cas.surEvenement('poste-julie', { type: 'poste.signal' });
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'actif');

  // Le week-end, lundi, mardi, mercredi : éteint, sans alerte.
  for (const jour of ['2026-12-12T10:00:00Z', '2026-12-14T10:00:00Z', '2026-12-15T10:00:00Z', '2026-12-16T15:00:00Z']) {
    regler(jour);
    assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'eteint', jour);
    assert.deepEqual(await cas.tick(), { silencieux: 0, ias: 0 });
  }
  assert.equal(notifs.length, 0);

  // Jeudi 10 h : silencieux, une alerte « À regarder » vers l'écran Ordinateurs.
  regler('2026-12-17T09:00:00Z');
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'silencieux');
  assert.deepEqual(await cas.tick(), { silencieux: 2, ias: 0 }, 'Julie et Karim');
  const julie = notifs.filter((x) => x.alerte.objet_id === 'poste-julie');
  assert.deepEqual(julie.map((x) => x.a), ['p-claire', 'p-bertin']);
  assert.equal(julie[0].alerte.texte, PHRASES.silencieux('Julie'));
  assert.equal(julie[0].alerte.conseil, 'Julie est en congé ? Indiquez-le. Sinon, renvoyez le lien d’installation.');
  assert.equal(julie[0].alerte.url, 'https://console.aether.example/ordinateurs/poste-julie');
  assert.equal((await cas.tick()).silencieux, 0, 'une seule alerte par silence');
});

test('silence constaté le soir : l’alerte attend la fin des heures calmes', async () => {
  const { cas, notifs, regler } = monde('2026-12-11T16:00:00Z');
  regler('2026-12-17T19:00:00Z'); // jeudi 20 h
  assert.equal((await cas.tick()).silencieux, 0);
  regler('2026-12-18T07:00:00Z'); // vendredi 8 h
  assert.equal((await cas.tick()).silencieux, 2);
  assert.equal(notifs.length, 4);
});

test('« En congé » : pas d’alerte pendant le congé, le compte repart au retour', async () => {
  const { cas, m, notifs, regler } = monde('2026-12-11T16:00:00Z');
  await assert.rejects(cas.mettreEnConge('poste-julie', 'p-julie', '2026-12-18'), { statut: 403 });
  await cas.mettreEnConge('poste-julie', 'p-claire', '2026-12-18');
  regler('2026-12-17T09:00:00Z');
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'en_conge');
  await cas.tick();
  assert.deepEqual(notifs.map((x) => x.alerte.objet_id), ['poste-karim', 'poste-karim'], 'Karim seulement');
  // Retour lundi 21 : éteint jusqu'au mercredi, silencieux le jeudi 24.
  regler('2026-12-23T09:00:00Z');
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'eteint');
  regler('2026-12-24T09:00:00Z');
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'silencieux');
  // Le signal revient : tout redevient normal.
  await cas.surEvenement('poste-julie', { type: 'poste.signal' });
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'actif');
});

// ---------------------------------------------------------------- Aether arrêté

test('Aether arrêté alors que l’ordinateur tourne : alerte immédiate, même la nuit', async () => {
  const { cas, m, notifs, regler } = monde('2026-12-08T22:00:00Z'); // mardi 23 h
  await cas.surEvenement('poste-julie', { type: 'agent.arret', donnees: { raison: 'arret_utilisateur' } });
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'aether_arrete');
  assert.deepEqual(types(notifs), ['aether_arrete', 'aether_arrete']);
  assert.equal(notifs[0].alerte.urgente, true);
  assert.equal(notifs[0].alerte.texte, 'Aether a été arrêté sur l’ordinateur de Julie, qui reste allumé. Ses assistants d’IA ne sont plus vérifiés.');
  assert.equal(notifs[0].alerte.conseil, 'Demandez à Julie de redémarrer l’ordinateur.');

  // Pas de deuxième alerte pour le même arrêt ; le signal suivant le remet en route.
  await cas.surEvenement('poste-julie', { type: 'agent.arret', donnees: { raison: 'erreur' } });
  assert.equal(notifs.length, 2);
  regler('2026-12-08T22:15:00Z');
  await cas.surEvenement('poste-julie', { type: 'poste.signal' });
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'actif');

  // Panne : autre phrase.
  await cas.surEvenement('poste-julie', { type: 'agent.arret', donnees: { raison: 'erreur' } });
  assert.equal(notifs[2].alerte.texte, PHRASES.arrete_erreur('Julie'));
});

test('mise à jour d’Aether ou extinction de l’ordinateur : aucune alerte', async () => {
  const { cas, m, notifs } = monde();
  await cas.surEvenement('poste-julie', { type: 'agent.arret', donnees: { raison: 'mise_a_jour' } });
  await cas.surEvenement('poste-karim', { type: 'agent.arret', donnees: { raison: 'extinction' } });
  assert.equal(notifs.length, 0);
  assert.equal(cas.etat((await m.posteSuivi('poste-julie'))!), 'actif');
});

// ---------------------------------------------------------------- IA inconnue avec hooks

test('IA inconnue avec hooks : mode prudent, envois et suppressions demandent l’accord', async () => {
  const { cas, circuit, notifs } = monde();
  const versGithub = { ...envoi, commande: 'curl -T notes.txt https://github.com/julie/notes' };
  const nettoyage = { ...envoi, commande: 'rm -rf build' };

  // Claude Code : envoi vers un site connu et dossier régénérable, rien à demander.
  assert.equal((await circuit.verifierAction('poste-julie', versGithub)).etat, 'autorisee');
  assert.equal((await circuit.verifierAction('poste-julie', nettoyage)).etat, 'autorisee');

  // Une IA que l'agent a trouvée avec des hooks, mais qu'Aether ne connaît pas.
  await cas.surEvenement('poste-julie', { type: 'ia.inconnue', donnees: { cle: 'windsurf', nom: 'Windsurf', a_des_hooks: true } });
  assert.equal(notifs.length, 0, 'pas d’alerte : chaque action sensible demandera l’accord');
  assert.equal(await cas.modePrudent('poste-julie', 'windsurf'), true);
  assert.equal(await cas.modePrudent('poste-julie', 'claude-code'), false);

  const r1 = await circuit.verifierAction('poste-julie', { ...versGithub, agent: 'windsurf' });
  assert.equal(r1.etat, 'en_attente');
  assert.match(r1.raison!, /^Une IA inconnue veut envoyer/);
  assert.equal((await circuit.verifierAction('poste-julie', { ...nettoyage, agent: 'windsurf' })).etat, 'en_attente');
  // Une lecture ordinaire passe.
  assert.equal((await circuit.verifierAction('poste-julie', { ...envoi, agent: 'windsurf', commande: 'ls -la' })).etat, 'autorisee');
  assert.ok(notifs.length >= 1 && notifs.every((x) => x.alerte.type === 'decision'));
});

test('IA inconnue avec hooks gardée par le dirigeant : fin du mode prudent', async () => {
  const { cas, m } = monde();
  await cas.surEvenement('poste-julie', { type: 'ia.inconnue', donnees: { cle: 'windsurf', nom: 'Windsurf', a_des_hooks: true } });
  const ia = (await m.iasDeLOrganisation('org-morel'))[0];
  assert.equal(ia.controle, 'action_par_action');
  await cas.garderIa(ia.id, 'p-claire');
  assert.equal(await cas.modePrudent('poste-julie', 'windsurf'), false);
});

// ---------------------------------------------------------------- IA inconnue sans hooks

test('IA inconnue sans hooks : alerte « À regarder », « Elle peut rester »', async () => {
  const { cas, m, notifs } = monde();
  const notegenius = { cle: 'inconnu-notegenius', nom: 'NoteGenius', indices: [2, 3], a_des_hooks: false, details_techniques: ['Commande : /Applications/NoteGenius.app/Contents/MacOS/NoteGenius'] };
  await cas.surEvenement('poste-julie', { type: 'ia.inconnue', donnees: notegenius });
  const ia = (await m.iasDeLOrganisation('org-morel'))[0];
  assert.equal(ia.statut, 'a_regarder');
  assert.equal(ia.controle, 'detection_et_coupure');
  assert.match(ia.pourquoi, /NoteGenius parle à un fournisseur d’IA/);
  assert.deepEqual(notifs.map((x) => [x.a, x.alerte.type]), [['p-claire', 'ia_inconnue'], ['p-bertin', 'ia_inconnue']]);
  assert.equal(notifs[0].alerte.texte, 'Une IA inconnue est apparue sur l’ordinateur de Julie.', 'sans le nom du programme');
  assert.equal(notifs[0].alerte.url, `https://telephone.aether.example/ias/${ia.id}`);

  // Même IA sur l'ordinateur de Karim, ou revue sur celui de Julie : pas de nouvelle alerte.
  await cas.surEvenement('poste-karim', { type: 'ia.inconnue', donnees: notegenius });
  await cas.surEvenement('poste-julie', { type: 'ia.inconnue', donnees: notegenius });
  assert.equal(notifs.length, 2);
  assert.equal((await m.iasDeLOrganisation('org-morel')).length, 2);

  // Un salarié ne décide pas ; la dirigeante garde l'IA, pour toute l'entreprise.
  await assert.rejects(cas.garderIa(ia.id, 'p-julie'), { statut: 403 });
  await cas.garderIa(ia.id, 'p-claire');
  assert.deepEqual((await m.iasDeLOrganisation('org-morel')).map((i) => [i.statut, i.validee_par]), [['ok', 'p-claire'], ['ok', 'p-claire']]);
  assert.equal(m.commandes.length, 0);
});

test('IA inconnue sans hooks : « La retirer » arrête le programme, partout et ensuite', async () => {
  const { cas, m, notifs } = monde();
  const script = { cle: 'inconnu-agent.py', nom: 'agent.py', a_des_hooks: false };
  await cas.surEvenement('poste-julie', { type: 'ia.inconnue', donnees: script });
  const ia = (await m.iasDeLOrganisation('org-morel'))[0];
  const commandes = await cas.retirerIa(ia.id, 'p-bertin');
  assert.deepEqual(commandes.map((c) => [c.poste_id, c.type, c.parametres.ia_cle]), [['poste-julie', 'retirer_ia', 'inconnu-agent.py']]);
  assert.equal((await m.ia(ia.id))!.statut, 'bloque');

  // Le même programme apparaît plus tard chez Karim : retiré d'office, sans redemander.
  await cas.surEvenement('poste-karim', { type: 'ia.inconnue', donnees: script });
  assert.deepEqual(m.commandes.map((c) => c.poste_id), ['poste-julie', 'poste-karim']);
  assert.equal(notifs.length, 2, 'seulement l’alerte du début');
});

test('IA inconnue la nuit : l’alerte part à 8 h', async () => {
  const { cas, m, notifs, regler } = monde('2026-12-08T21:00:00Z');
  await cas.surEvenement('poste-julie', { type: 'ia.inconnue', donnees: { cle: 'ext-abc', nom: 'Résumé magique', a_des_hooks: false } });
  await cas.surEvenement('poste-karim', { type: 'ia.inconnue', donnees: { cle: 'ext-abc', nom: 'Résumé magique', a_des_hooks: false } });
  assert.equal(notifs.length, 0);
  regler('2026-12-09T07:00:00Z');
  assert.deepEqual(await cas.tick(), { silencieux: 0, ias: 1 });
  assert.equal(notifs.length, 2, 'une alerte (Claire et Bertin) pour les deux ordinateurs');
  assert.ok((await m.iasDeLOrganisation('org-morel')).every((i) => i.alerte_envoyee_le));
  assert.equal((await cas.tick()).ias, 0);
});
