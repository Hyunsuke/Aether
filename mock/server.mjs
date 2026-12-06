// Serveur factice d'Aether : suit docs/api/openapi.yaml, en mémoire, sans base ni dépendance npm.
// Lancement : node mock/server.mjs   (port 4800, ou MOCK_PORT ; Node 22.18 ou plus)
// Règles, circuit de décision, cas limites et notifications : les modules d'Henri du vrai service
// (backend/src/rules, decisions, notifications), sur un magasin en mémoire.

import http from 'node:http';
import crypto from 'node:crypto';
import { creerCasLimites, MemoireCasLimites } from '../backend/src/decisions/cas-limites.ts';
import { creerCircuit, empreinte } from '../backend/src/decisions/circuit.ts';
import { JOUR, MIN, moment, semaine } from '../backend/src/demo-semaine.ts';
import { creerNotifications, MemoireAlertes } from '../backend/src/notifications/notify.ts';
import { REGLES } from '../backend/src/rules/catalogue.ts';
import { evaluer } from '../backend/src/rules/moteur.ts';
import { fixture } from './fixture.mjs';

const PORT = Number(process.env.MOCK_PORT ?? 4800);
// En développement, attendre 15 minutes une décision est trop long : délai en secondes.
const DELAI_S = Number(process.env.MOCK_DELAI_S ?? 60);
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:5173';
const TELEPHONE = process.env.PHONE_URL ?? 'http://localhost:5174';

let db;
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const iso = (t) => new Date(t).toISOString();

// ---------------------------------------------------------------- outils HTTP

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); }
    });
  });
}

function bearer(req) {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

const sessionDe = (req) => db.sessions[bearer(req)] ?? null;
const posteDe = (req) => db.postes.find((p) => p.jeton === bearer(req)) ?? null;
// The password never leaves the mock, like mot_de_passe_hash in the real service.
const sansMotDePasse = (p) => { if (!p) return p; const { mot_de_passe, ...reste } = p; return reste; };
const personne = (pid) => sansMotDePasse(db.personnes.find((p) => p.id === pid));
// Organisations created by signup; every other route still works on the demo organisation.
const organisationDe = (pers) => (db.autres_organisations ?? []).find((o) => o.id === pers?.organisation_id) ?? db.organisation;
// ---------------------------------------------------------------- moteur d'Henri, en mémoire

// Règles, circuit de décision, cas limites et notifications sont ceux du vrai service
// (backend/src/rules, decisions, notifications) : mêmes verdicts, mêmes phrases, mêmes états.
let m, circuit, cas, alertes;

const notifierDans = (store) => {
  const n = creerNotifications({
    destinataire: async (pid) => ({ id: pid, nom: personne(pid)?.nom ?? '', email: null, appareils: [] }),
    alertes: store,
    urlTelephone: TELEPHONE,
  });
  return async (pid, a) => {
    console.log(`  notification à ${personne(pid)?.nom ?? pid} : ${a.titre}`);
    return n.notify(pid, a);
  };
};

function charger() {
  db = fixture();
  const org = db.organisation;
  m = new MemoireCasLimites();
  alertes = new MemoireAlertes();
  m.organisations.set(org.id, org);
  majReglages();
  majPersonnes();
  for (const p of db.postes) suivre(p);
  for (const ia of db.ias) m.ias.set(ia.id, ia);
  db.commandes = m.commandes;

  // Une semaine d'historique, la même que la démo du vrai service (backend/src/demo-semaine.ts).
  const maintenant = Date.now();
  const prenoms = { 'poste-julie-id': 'Julie', 'poste-karim-id': 'Karim' };
  for (const x of semaine({ macJulie: 'poste-julie-id', macKarim: 'poste-karim-id' })) {
    const t = moment(maintenant, x.jours, x.h, x.m);
    const a = { ...x.a, session_id: null, envoye_le: iso(t) };
    const r = evaluer(a);
    const etat = r.verdict === 'ok' ? 'autorisee' : r.verdict === 'bloque' ? 'refusee' : x.decision === 'autorisee' ? 'autorisee' : x.decision === 'expiree' ? 'expiree' : 'refusee';
    const action = { id: id(), poste_id: x.poste, agent: a.agent, session_id: null, dossier: a.dossier, outil: a.outil, type: r.type, resume: r.resume,
      cible: r.cible, destination: r.destination, regle_cle: r.regle_cle, verdict: r.verdict, raison: r.raison, etat, cree_le: iso(t) };
    m.actions.set(action.id, action);
    if (r.verdict !== 'a_regarder' || !x.decision) continue;
    const decidee = t + (x.decision === 'expiree' ? 15 : 4) * MIN;
    const did = id();
    alertes.liste.push({ id: id(), organisation_id: org.id, personne_id: 'p-claire', type: 'decision', objet_id: did, titre: 'Aether : une action attend votre accord',
      texte: `L’assistant de ${prenoms[x.poste]} veut faire une action sensible.`, url: '', canal: 'push', cree_le: iso(t), envoyee_le: iso(t), lue_le: null });
    m.decisions.set(did, {
      id: did, action_id: action.id, poste_id: x.poste, organisation_id: org.id, agent: a.agent, demandee_a: ['p-claire'],
      question: (r.raison ?? '').replace(/^L’assistant /, `L’assistant de ${prenoms[x.poste]} `), pourquoi: r.raison ?? '', conseil: 'bloquer', empreinte: empreinte(a),
      cree_le: iso(t), expire_le: iso(t + 15 * MIN), rappel_envoye_le: null, notifiee_le: iso(t),
      mot_du_salarie: x.decision === 'autorisee' ? 'Ce sont les archives 2019, déjà sauvegardées.' : null,
      resultat: x.decision, par: x.decision === 'expiree' ? null : 'p-claire', via: x.decision === 'expiree' ? 'delai' : 'telephone',
      decidee_le: iso(decidee), revisable_jusquau: iso(decidee + JOUR), relance_utilisee_le: null, notification_reportee_a: null,
    });
  }
  alertes.liste.push({ id: id(), organisation_id: org.id, personne_id: 'p-claire', type: 'aether_arrete', objet_id: 'poste-lea-id', titre: 'Aether : la protection est arrêtée',
    texte: 'Aether a été arrêté sur l’ordinateur de Léa.', url: '', canal: 'push', urgente: true, cree_le: iso(maintenant - 120 * MIN), envoyee_le: iso(maintenant - 120 * MIN), lue_le: null });

  const notify = notifierDans(alertes);
  circuit = creerCircuit({ magasin: m, notify, urlTelephone: TELEPHONE });
  cas = creerCasLimites({ magasin: m, notify, urlTelephone: TELEPHONE, urlConsole: CONSOLE });
}

// Délai court pour développer ; heures calmes coupées sauf MOCK_HEURES_CALMES=1 (sinon tout attend le matin).
function majReglages() {
  m.reglagesParOrg.set(db.organisation.id, {
    ...db.reglages,
    delai_minutes: DELAI_S / 60,
    heures_calmes: process.env.MOCK_HEURES_CALMES === '1' ? db.reglages.heures_calmes : null,
    fuseau: 'Europe/Paris',
  });
}
function majPersonnes() {
  m.personnesParOrg.set(db.organisation.id, db.personnes.map((p) => ({ id: p.id, nom: p.nom, role: p.role, peut_decider: true })));
}
function suivre(p) {
  m.suivre({ id: p.id, organisation_id: p.organisation_id, nom: p.nom, prenom: personne(p.personne_id)?.nom.split(' ')[0] ?? null,
    dernier_signal_le: p.dernier_signal_le, en_conge_jusquau: p.en_conge_jusquau, retire: p.retire, aether_arrete_le: p.aether_arrete_le, alerte_silencieux_le: null });
}

const suivi = (posteId) => m.postesSuivisParId.get(posteId);
const posteVue = (p) => {
  const { jeton, retire, aether_arrete_le, ...reste } = p;
  const s = suivi(p.id);
  return { ...reste, protection_suspendue: !!p.protection_suspendue, dernier_signal_le: s.dernier_signal_le, en_conge_jusquau: s.en_conge_jusquau, etat: cas.etat(s), personne: personne(p.personne_id) ?? null };
};
const nomDuPoste = (pid) => db.postes.find((x) => x.id === pid)?.nom ?? '';
// Décision telle que le contrat la montre : poste {id, nom}, sans les champs internes.
const decisionVue = (d) => {
  if (!d) return null;
  const { empreinte: _e, relance_utilisee_le, notification_reportee_a, notifiee_le, rappel_envoye_le, ...reste } = d;
  return { ...reste, historique: d.historique ?? [], poste: { id: d.poste_id, nom: nomDuPoste(d.poste_id) } };
};
const iaVue = (ia, qui) => {
  const { organisation_id, premiere_vue_le, derniere_vue_le, validee_par, validee_le, alerte_envoyee_le, ...reste } = ia;
  return { ...reste, details_techniques: personne(qui)?.role === 'prestataire' ? ia.details_techniques : [] };
};
const decideur = (qui) => ['dirigeant', 'associe', 'prestataire'].includes(personne(qui)?.role);

// ---------------------------------------------------------------- accueil

function accueil() {
  const actifs = new Set(db.postes.filter((p) => !suivi(p.id).retire).map((p) => p.id));
  const ias = [...m.ias.values()].filter((i) => i.statut === 'a_regarder' && actifs.has(i.poste_id)).map((i) => iaVue(i, null));
  const semaine7 = [...m.actions.values()].filter((a) => Date.now() - Date.parse(a.cree_le) < 7 * JOUR);
  return {
    phrase: ias.length ? `${ias.length} chose${ias.length > 1 ? 's' : ''} à regarder` : 'Tout est en ordre',
    a_regarder: ias.map((ia) => ({
      ia,
      titre: ia.pourquoi,
      explication: ia.correction ?? '',
      detail_technique: (m.ias.get(ia.id).details_techniques ?? []).join(' · '),
      peut_corriger: ia.correction !== null,
    })),
    semaine: {
      actions_verifiees: semaine7.length,
      actions_bloquees: semaine7.filter((a) => a.etat === 'refusee' || a.etat === 'expiree').length,
      alertes_envoyees: alertes.liste.filter((a) => a.envoyee_le && Date.now() - Date.parse(a.envoyee_le) < 7 * JOUR).length,
    },
    postes: { proteges: db.postes.filter((p) => ['actif', 'en_conge'].includes(cas.etat(suivi(p.id)))).length, prevus: db.organisation.postes_prevus },
    prestataire: sansMotDePasse(db.personnes.find((p) => p.role === 'prestataire')) ?? null,
    disjoncteur_ouvert: db.organisation.disjoncteur_ouvert,
  };
}

// ---------------------------------------------------------------- routes

const routes = [];
const route = (method, path, auth, fn) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/\{(\w+)\}/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, auth, fn });
};

// Comptes
// Comme le vrai service : install.sh vérifie que le service répond.
route('GET', '/health', null, async (req, res) => send(res, 200, { ok: true }));
route('POST', '/v1/auth/inscription', null, async (req, res, p, body) => {
  if (!body.organisation?.nom || !body.organisation?.metier) return send(res, 400, { erreur: 'Organisation manquante (nom et metier)' });
  if (db.personnes.some((x) => x.email === body.email)) return send(res, 409, { erreur: 'Email déjà utilisé' });
  const org = { id: id(), nom: body.organisation.nom, metier: body.organisation.metier, postes_prevus: body.organisation.postes_prevus ?? 0, estimation_ia: null, disjoncteur_ouvert: false, demo: false };
  (db.autres_organisations ??= []).push(org);
  const pers = { id: id(), organisation_id: org.id, nom: body.nom, email: body.email, role: 'dirigeant', mot_de_passe: body.mot_de_passe, note_lue_le: null };
  db.personnes.push(pers);
  console.log(`  code de vérification pour ${body.email} : 123456`);
  send(res, 201, { personne_id: pers.id });
});
route('POST', '/v1/auth/verification', null, async (req, res, p, body) => {
  const pers = db.personnes.find((x) => x.email === body.email);
  if (!pers || body.code !== '123456') return send(res, 400, { erreur: 'Code faux ou expiré' });
  const jeton = id();
  db.sessions[jeton] = pers.id;
  send(res, 200, { etat: 'ouverte', jeton, personne: sansMotDePasse(pers) });
});
route('POST', '/v1/auth/connexion', null, async (req, res, p, body) => {
  const pers = db.personnes.find((x) => x.email === body.email && x.mot_de_passe === body.mot_de_passe);
  if (!pers) return send(res, 401, { erreur: 'Email ou mot de passe incorrect' });
  const demande = { id: id(), personne_id: pers.id, etat: 'en_attente', cree_le: Date.now() };
  db.connexions.push(demande);
  send(res, 200, { etat: 'en_attente', demande_id: demande.id, lieu: 'Lyon · Mac · à l’instant' });
});
route('GET', '/v1/auth/connexion/{demande_id}', null, async (req, res, p) => {
  const d = db.connexions.find((x) => x.id === p.demande_id);
  if (!d) return send(res, 404, { erreur: 'Demande inconnue' });
  // Serveur factice : « C'est moi » est accepté tout seul au bout de 3 secondes.
  if (d.etat === 'en_attente' && Date.now() - d.cree_le > 3000) d.etat = 'acceptee';
  if (d.etat !== 'acceptee') return send(res, 200, { etat: d.etat });
  const jeton = id();
  db.sessions[jeton] = d.personne_id;
  send(res, 200, { etat: 'ouverte', jeton, personne: personne(d.personne_id) });
});
route('POST', '/v1/auth/connexion/{demande_id}/confirmer', 'session', async (req, res, p, body) => {
  const d = db.connexions.find((x) => x.id === p.demande_id);
  if (d) d.etat = body.accepter === false ? 'refusee' : 'acceptee';
  send(res, 204);
});
route('POST', '/v1/auth/deconnexion', 'session', async (req, res) => { delete db.sessions[bearer(req)]; send(res, 204); });
const invitationsDe = (s, acceptees) => db.invitations.filter((i) => i.personne_id === s && !!i.acceptee_le === acceptees).map((i) => i.organisation);
route('GET', '/v1/moi', 'session', async (req, res, p, b, s) => send(res, 200, {
  personne: personne(s),
  organisations: [organisationDe(personne(s)), ...invitationsDe(s, true)],
  invitations: invitationsDe(s, false).map(({ id, nom }) => ({ id, nom })),
}));
for (const choix of ['accepter', 'refuser']) {
  route('POST', `/v1/moi/invitations/{organisation_id}/${choix}`, 'session', async (req, res, p, b, s) => {
    const i = db.invitations.find((x) => x.personne_id === s && x.organisation.id === p.organisation_id && !x.acceptee_le);
    if (!i) return send(res, 404, { erreur: 'Invitation introuvable' });
    if (choix === 'accepter') i.acceptee_le = now();
    else db.invitations.splice(db.invitations.indexOf(i), 1);
    send(res, 204);
  });
}


// Organisation
route('GET', '/v1/organisation/accueil', 'session', async (req, res) => send(res, 200, accueil()));
route('POST', '/v1/organisation/disjoncteur', 'session', async (req, res, p, body, s) => {
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  db.organisation.disjoncteur_ouvert = !!body.ouvert;
  for (const poste of db.postes.filter((x) => !suivi(x.id).retire)) {
    m.commandes.push({ id: id(), poste_id: poste.id, type: body.ouvert ? 'couper_tout' : 'retablir', parametres: {}, etat: 'en_attente', creee_par: s, creee_le: now() });
  }
  if (body.ouvert) await circuit.couperTout(db.organisation.id, s);
  send(res, 200, { disjoncteur_ouvert: db.organisation.disjoncteur_ouvert });
});
route('GET', '/v1/personnes', 'session', async (req, res) => send(res, 200, db.personnes.filter((x) => !x.partie_le).map(({ mot_de_passe, partie_le, ...x }) => x)));
route('POST', '/v1/personnes', 'session', async (req, res, p, body, s) => {
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent ajouter quelqu’un.' });
  const pers = { id: id(), organisation_id: db.organisation.id, nom: body.nom, email: body.email, role: body.role, note_lue_le: null };
  db.personnes.push(pers);
  majPersonnes();
  if (pers.role === 'salarie') console.log(`  invitation (factice) envoyée à ${pers.email}`);
  send(res, 201, { ...pers, invitation_envoyee: pers.role === 'salarie' });
});
route('POST', '/v1/personnes/{personne_id}/renvoyer', 'session', async (req, res, p, b, s) => {
  const pers = personne(p.personne_id);
  if (!pers) return send(res, 404, { erreur: 'Personne inconnue' });
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  if (pers.role !== 'salarie') return send(res, 409, { erreur: 'Seuls les salariés reçoivent la note et le lien d’installation.' });
  console.log(`  invitation (factice) renvoyée à ${pers.email}`);
  send(res, 200, { invitation_envoyee: true });
});
// Départ : plus de session, ses Mac sont libérés (Aether ne contrôle plus leurs IA), historique archivé ; le dernier dirigeant reste.
route('POST', '/v1/personnes/{personne_id}/depart', 'session', async (req, res, p, b, s) => {
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  if (p.personne_id === s) return send(res, 409, { erreur: 'Vous ne pouvez pas vous retirer vous-même.' });
  const pers = db.personnes.find((x) => x.id === p.personne_id && !x.partie_le);
  if (!pers) return send(res, 404, { erreur: 'Personne inconnue' });
  if (pers.role === 'dirigeant' && db.personnes.filter((x) => x.role === 'dirigeant' && !x.partie_le).length <= 1) return send(res, 409, { erreur: 'L’organisation doit garder au moins un dirigeant.' });
  pers.partie_le = now();
  for (const [jeton, qui] of Object.entries(db.sessions)) if (qui === pers.id) delete db.sessions[jeton];
  for (const poste of db.postes.filter((x) => x.personne_id === pers.id)) {
    poste.personne_id = null;
    poste.retire = true;
    await m.majPoste(poste.id, { retire: true });
    for (const a of m.actions.values()) if (a.poste_id === poste.id) a.archivee_le ??= now();
  }
  m.personnesParOrg.set(db.organisation.id, (m.personnesParOrg.get(db.organisation.id) ?? []).filter((x) => x.id !== pers.id));
  send(res, 204);
});
route('POST', '/v1/personnes/{personne_id}/note-lue', null, async (req, res, p) => {
  const pers = db.personnes.find((x) => x.id === p.personne_id);
  if (pers) pers.note_lue_le ??= now();
  send(res, 204);
});

// Postes
route('POST', '/v1/postes/liens-installation', 'session', async (req, res) => {
  send(res, 201, { code_installation: db.code_installation, url: `${CONSOLE}/installer?code=${db.code_installation}`, expire_le: new Date(Date.now() + 7 * JOUR).toISOString() });
});
route('POST', '/v1/postes/enrolement', null, async (req, res, p, body) => {
  if (String(body.code_installation ?? '').toUpperCase() !== db.code_installation) return send(res, 404, { erreur: 'Code inconnu ou expiré' });
  // Comme le service : le même Mac (même empreinte) garde sa ligne, avec un nouveau jeton.
  const empreinte = typeof body.identifiant_materiel === 'string' && /^[0-9a-f]{64}$/.test(body.identifiant_materiel) ? body.identifiant_materiel : null;
  const connu = empreinte && db.postes.find((x) => x.identifiant_materiel === empreinte);
  if (connu) {
    Object.assign(connu, { jeton: 'poste_' + id(), nom: body.nom, systeme: body.systeme, version_agent: body.version_agent ?? '', retire: false, aether_arrete_le: null });
    return send(res, 201, { poste_id: connu.id, jeton: connu.jeton });
  }
  const poste = { id: id(), organisation_id: db.organisation.id, personne_id: null, nom: body.nom, systeme: body.systeme, version_agent: body.version_agent ?? '', jeton: 'poste_' + id(),
    dernier_signal_le: now(), en_conge_jusquau: null, retire: false, aether_arrete_le: null, agents_branches: [], identifiant_materiel: empreinte };
  db.postes.push(poste);
  suivre(poste);
  send(res, 201, { poste_id: poste.id, jeton: poste.jeton });
});
route('GET', '/v1/postes', 'session', async (req, res) => send(res, 200, db.postes.map(posteVue)));
route('PATCH', '/v1/postes/{poste_id}', 'session', async (req, res, p, body, s) => {
  const poste = db.postes.find((x) => x.id === p.poste_id);
  if (!poste) return send(res, 404, { erreur: 'Poste inconnu' });
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  // personne_id: null détache le Mac sans le réaffecter (départ).
  if ('personne_id' in body && body.personne_id !== poste.personne_id) {
    poste.personne_id = body.personne_id;
    // Nouvel utilisateur : l'historique du précédent est archivé (GET /v1/actions?archives=true).
    for (const a of m.actions.values()) if (a.poste_id === poste.id) a.archivee_le ??= now();
  }
  if ('en_conge_jusquau' in body) await cas.mettreEnConge(poste.id, s, body.en_conge_jusquau ?? null);
  if (body.retirer) { poste.retire = true; await m.majPoste(poste.id, { retire: true }); }
  // Aether suspendu sur ce poste par le dirigeant (comme backend/src/postes.ts).
  if (typeof body.protection_suspendue === 'boolean') poste.protection_suspendue = body.protection_suspendue;
  send(res, 200, posteVue(poste));
});
route('POST', '/v1/postes/{poste_id}/commandes', 'session', async (req, res, p, body, s) => {
  if (!db.postes.some((x) => x.id === p.poste_id)) return send(res, 404, { erreur: 'Poste inconnu' });
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  const c = { id: id(), poste_id: p.poste_id, type: body.type, parametres: body.parametres ?? {}, etat: 'en_attente', creee_par: s, creee_le: now() };
  m.commandes.push(c);
  send(res, 201, commandeVue(c));
});
route('GET', '/v1/postes/{poste_id}/commandes/{commande_id}', 'session', async (req, res, p) => {
  const c = m.commandes.find((x) => x.id === p.commande_id && x.poste_id === p.poste_id);
  if (!c) return send(res, 404, { erreur: 'Commande inconnue' });
  send(res, 200, { ...commandeVue(c), resultat: c.resultat ?? null, appliquee_le: c.appliquee_le ?? null });
});
const commandeVue = ({ id: cid, type, parametres, etat, creee_le }) => ({ id: cid, type, parametres, etat, creee_le });

// Côté poste
route('POST', '/v1/evenements', 'poste', async (req, res, p, body, poste) => {
  let recus = 0, ignores = 0;
  const pourHenri = [];
  for (const e of body.evenements ?? []) {
    if (db.evenements_vus.has(e.id)) { ignores++; continue; }
    db.evenements_vus.add(e.id);
    recus++;
    const d = e.donnees ?? {};
    if (e.type === 'poste.signal') { poste.version_agent = d.version_agent ?? poste.version_agent; poste.agents_branches = d.agents_branches ?? poste.agents_branches; }
    if (e.type === 'poste.inventaire') {
      // L'inventaire remplace le précédent ; les choix du dirigeant l'emportent. Comme le service, on garde
      // les IA trouvées par ia.inconnue (éditeur « Inconnu ») et celles déjà jugées, même absentes.
      const anciennes = [...m.ias.values()].filter((i) => i.poste_id === poste.id);
      for (const a of anciennes) if (a.editeur !== 'Inconnu' && !a.validee_le && a.statut !== 'bloque') m.ias.delete(a.id);
      for (const ia of d.ias ?? []) {
        const avant = anciennes.find((a) => a.cle === ia.cle);
        const iid = avant?.id ?? id();
        const statut = avant?.statut === 'bloque' ? 'bloque' : avant?.validee_le ? 'ok' : (ia.statut_propose ?? 'a_regarder');
        const { statut_propose, ...donnees } = ia;
        // Valeurs par défaut d'abord : la validation déjà donnée (avant) l'emporte.
        m.ias.set(iid, { editeur: '', indices: [], pourquoi: '', correction: null, details_techniques: [], fournisseurs: [], premiere_vue_le: now(),
          validee_par: null, validee_le: null, alerte_envoyee_le: now(), ...avant, ...donnees,
          id: iid, poste_id: poste.id, organisation_id: poste.organisation_id, statut, derniere_vue_le: now() });
      }
    }
    if (e.type === 'commande.resultat') {
      const c = m.commandes.find((x) => x.id === d.commande_id && x.poste_id === poste.id && x.etat === 'en_attente');
      if (c) Object.assign(c, { etat: d.etat === 'appliquee' ? 'appliquee' : 'echec', resultat: d.resultat ?? null, appliquee_le: now() });
    }
    if (['poste.signal', 'agent.arret', 'ia.inconnue'].includes(e.type)) pourHenri.push(e);
  }
  await m.majPoste(poste.id, { dernier_signal_le: now() });
  for (const e of pourHenri) await cas.surEvenement(poste.id, e);
  send(res, 200, { recus, ignores });
});
route('GET', '/v1/postes/moi/commandes', 'poste', async (req, res, p, b, poste) => {
  send(res, 200, { disjoncteur_ouvert: db.organisation.disjoncteur_ouvert, protection_suspendue: !!poste.protection_suspendue, commandes: m.commandes.filter((c) => c.poste_id === poste.id && c.etat === 'en_attente').map(commandeVue) });
});
route('GET', '/v1/postes/moi/demandes', 'poste', async (req, res, p, b, poste) => send(res, 200, await circuit.demandesDuPoste(poste.id)));

// Actions et décisions
route('POST', '/v1/actions', 'poste', async (req, res, p, a, poste) => {
  if (poste.protection_suspendue && !db.organisation.disjoncteur_ouvert) {
    return send(res, 200, { action_id: id(), etat: 'autorisee', verdict: 'ok', raison: 'Aether est suspendu sur ce poste par le dirigeant.', decision_id: null, relancer_apres_accord: false });
  }
  const r = await circuit.verifierAction(poste.id, a, { mode_prudent: await cas.modePrudent(poste.id, String(a.agent)) });
  if (r.etat === 'en_attente') console.log(`  action retenue sur ${poste.nom} (${r.raison})`);
  send(res, 200, r);
});
route('GET', '/v1/actions', 'session', async (req, res, p, b, s, url) => {
  const filtre = url.searchParams.get('filtre') ?? 'tout';
  const posteId = url.searchParams.get('poste_id');
  const archives = url.searchParams.get('archives') === 'true';
  const apres = url.searchParams.get('apres');
  let liste = [...m.actions.values()].sort((x, y) => y.cree_le.localeCompare(x.cree_le) || y.id.localeCompare(x.id));
  if (filtre === 'retenues') liste = liste.filter((a) => a.verdict === 'a_regarder');
  if (filtre === 'bloquees') liste = liste.filter((a) => a.etat === 'refusee' || a.etat === 'expiree');
  if (filtre === 'autorisees') liste = liste.filter((a) => a.etat === 'autorisee');
  if (posteId) liste = liste.filter((a) => a.poste_id === posteId);
  if (!archives) liste = liste.filter((a) => !a.archivee_le);
  if (apres) {
    // Comme le service : tout ce qui est plus ancien que le curseur, quel que soit le filtre.
    const cur = m.actions.get(apres);
    if (!cur) return send(res, 400, { erreur: 'Curseur de pagination inconnu' });
    liste = liste.filter((a) => a.cree_le < cur.cree_le || (a.cree_le === cur.cree_le && a.id < cur.id));
  }
  const page = liste.slice(0, 50);
  const prestataire = personne(s)?.role === 'prestataire';
  const decisions = [...m.decisions.values()];
  send(res, 200, {
    actions: page.map((a) => ({
      id: a.id, poste: { id: a.poste_id, nom: nomDuPoste(a.poste_id) }, agent: a.agent, type: a.type, ...(prestataire ? { resume: a.resume } : {}),
      destination: a.destination, regle: a.regle_cle, verdict: a.verdict, etat: a.etat, cree_le: a.cree_le, archivee: !!a.archivee_le,
      decision: decisionVue(decisions.find((d) => d.action_id === a.id)),
    })),
    suivant: liste.length > 50 ? page.at(-1).id : null,
  });
});
route('GET', '/v1/actions/{action_id}/attente', 'poste', async (req, res, p, b, poste, url) => {
  send(res, 200, await circuit.attendre(p.action_id, poste.id, Number(url.searchParams.get('timeout') ?? 20)));
});
route('GET', '/v1/decisions', 'session', async (req, res, p, b, s, url) => {
  send(res, 200, (await circuit.decisionsPour(db.organisation.id, s, url.searchParams.get('etat') ?? 'en_attente')).map((d) => decisionVue(m.decisions.get(d.id))));
});
route('POST', '/v1/decisions/{decision_id}', 'session', async (req, res, p, body, s) => {
  const d = await circuit.decider(p.decision_id, s, body.resultat, body.via ?? 'console');
  send(res, 200, decisionVue(m.decisions.get(d.id)));
});
route('POST', '/v1/decisions/{decision_id}/revenir', 'session', async (req, res, p, body, s) => {
  const avant = m.decisions.get(p.decision_id);
  const ancien = avant && { resultat: avant.resultat, par: avant.par, via: avant.via, decidee_le: avant.decidee_le };
  await circuit.revenir(p.decision_id, s, body.resultat);
  // Comme le vrai service : l'ancien résultat reste dans historique.
  const d = m.decisions.get(p.decision_id);
  if (ancien.resultat !== d.resultat) d.historique = [...(d.historique ?? []), ancien];
  send(res, 200, decisionVue(d));
});
route('POST', '/v1/decisions/{decision_id}/mot', 'poste', async (req, res, p, body, poste) => {
  await circuit.motDuSalarie(p.decision_id, poste.id, String(body.mot ?? ''));
  send(res, 204);
});

// IA
route('GET', '/v1/ias', 'session', async (req, res, p, b, s, url) => {
  const statut = url.searchParams.get('statut');
  send(res, 200, [...m.ias.values()].filter((i) => !statut || i.statut === statut).map((i) => iaVue(i, s)));
});
route('POST', '/v1/ias/{ia_id}/valider', 'session', async (req, res, p, b, s) => send(res, 200, iaVue(await cas.garderIa(p.ia_id, s), s)));
route('POST', '/v1/ias/{ia_id}/retirer', 'session', async (req, res, p, b, s) => {
  const ia = m.ias.get(p.ia_id);
  if (!ia) return send(res, 404, { erreur: 'IA inconnue.' });
  const commandes = await cas.retirerIa(ia.id, s);
  const c = commandes.find((x) => x.poste_id === ia.poste_id) ?? commandes[0];
  if (!c) return send(res, 409, { erreur: 'Cette IA est déjà retirée.' });
  send(res, 201, commandeVue(c));
});
route('POST', '/v1/ias/{ia_id}/corriger', 'session', async (req, res, p, b, s) => {
  const ia = m.ias.get(p.ia_id);
  if (!ia) return send(res, 404, { erreur: 'IA inconnue.' });
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  if (ia.correction === null) return send(res, 409, { erreur: 'Aether ne sait pas corriger celle-ci.' });
  const c = { id: id(), poste_id: ia.poste_id, type: 'corriger', parametres: { ia_cle: ia.cle, correction: ia.correction }, etat: 'en_attente', creee_par: s, creee_le: now() };
  m.commandes.push(c);
  send(res, 201, commandeVue(c));
});

// Réglages
route('GET', '/v1/reglages', 'session', async (req, res) => send(res, 200, db.reglages));
route('PUT', '/v1/reglages', 'session', async (req, res, p, body, s) => {
  if (!decideur(s)) return send(res, 403, { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
  const reglables = REGLES.filter((r) => r.reglable).map((r) => r.cle);
  if ((body.toujours_bloque ?? []).some((c) => !reglables.includes(c))) return send(res, 400, { erreur: 'Règle non réglable dans toujours_bloque' });
  db.reglages = { ...db.reglages, ...body };
  majReglages();
  send(res, 200, db.reglages);
});
route('GET', '/v1/regles', null, async (req, res) => send(res, 200, REGLES));

// Notifications
route('GET', '/v1/notifications/cle-publique', null, async (req, res) => send(res, 200, { cle: 'BFAUSSE-CLE-VAPID-DU-SERVEUR-FACTICE' }));
route('POST', '/v1/notifications/abonnements', 'session', async (req, res, p, body, s) => {
  db.abonnements = db.abonnements.filter((a) => a.endpoint !== body.endpoint);
  db.abonnements.push({ personne_id: s, ...body });
  send(res, 201);
});

// Scan et démo
route('POST', '/v1/scans', null, async (req, res, p, body) => {
  const scan = { scan_id: id(), ...body, trouvees: (body.ias ?? []).length };
  db.scans.push(scan);
  send(res, 201, { scan_id: scan.scan_id });
});
route('GET', '/v1/scans/{scan_id}', null, async (req, res, p) => {
  const s = db.scans.find((x) => x.scan_id === p.scan_id);
  if (!s) return send(res, 404, { erreur: 'Scan inconnu' });
  send(res, 200, {
    ...s,
    exposition: s.trouvees >= 6 ? 'elevee' : s.trouvees >= 3 ? 'moyenne' : 'faible',
    constats: (s.ias ?? []).filter((i) => (i.statut_propose ?? i.statut) === 'a_regarder').slice(0, 3).map((i) => ({ titre: i.nom, explication: i.pourquoi })),
  });
});
route('POST', '/v1/demo/reinitialiser', 'session', async (req, res) => {
  const sessions = db.sessions;
  charger();
  db.sessions = { ...db.sessions, ...sessions };
  send(res, 204);
});
route('POST', '/v1/rapports/envoyer', 'session', async (req, res) => { console.log('  rapport du lundi « envoyé » (factice)'); send(res, 202); });

// Rappels, expirations, demandes de la nuit, postes silencieux : les minuteurs d'Henri.
setInterval(async () => {
  for (const f of [circuit.tick, cas.tick]) { try { await f(); } catch (e) { console.error(e); } }
}, 5000).unref();


// ---------------------------------------------------------------- serveur

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') return send(res, 204);
  const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
  if (!r) return send(res, 404, { erreur: 'Route inconnue (voir docs/api/openapi.yaml)' });
  const m = url.pathname.match(r.re);
  const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
  let qui = null;
  if (r.auth === 'session') { qui = sessionDe(req); if (!qui) return send(res, 401, { erreur: 'Session manquante' }); }
  if (r.auth === 'poste') {
    qui = posteDe(req);
    if (!qui) return send(res, 401, { erreur: 'Jeton de poste manquant' });
    // Retiré depuis la console : Aether lâche ce Mac (comme le vrai serveur).
    if (qui.retire) return send(res, 410, { erreur: 'Ce Mac a été retiré de l’entreprise : Aether ne contrôle plus ses IA.', code: 'poste_retire' });
  }
  try {
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
    await r.fn(req, res, params, body, qui, url);
  } catch (e) {
    // ErreurDecision (modules d'Henri) porte son code HTTP dans statut.
    if (!e.statut) console.error(e);
    if (!res.headersSent) send(res, e.statut ?? 500, { erreur: e.message });
  }
});

charger();
server.listen(PORT, () => {
  console.log(`\n  Serveur factice Aether · http://localhost:${PORT}`);
  console.log(`  Organisation : ${db.organisation.nom} (id ${db.organisation.id})`);
  console.log('  Session dirigeante prête : Authorization: Bearer session-claire');
  console.log('  Jeton du Mac de Julie   : Authorization: Bearer poste-julie');
  console.log(`  Code d'installation     : ${db.code_installation}`);
  console.log(`  Délai de décision       : ${DELAI_S} s (MOCK_DELAI_S)\n`);
});
