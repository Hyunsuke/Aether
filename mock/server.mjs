// Serveur factice d'Aether : suit docs/api/openapi.yaml, en mémoire, sans dépendance.
// Lancement : node mock/server.mjs   (port 4800, ou MOCK_PORT)
// Il applique les vraies règles de server/rules.mjs pour que les hooks reçoivent de vrais verdicts.

import http from 'node:http';
import crypto from 'node:crypto';
import { evaluate, summarize } from '../server/rules.mjs';
import { fixture } from './fixture.mjs';

const PORT = Number(process.env.MOCK_PORT ?? 4800);
// En développement, attendre 15 minutes une décision est trop long : délai en secondes.
const DELAI_S = Number(process.env.MOCK_DELAI_S ?? 60);

let db = fixture();
const attentes = new Map(); // action_id -> [fonctions de réponse]
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();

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
const posteVue = (p) => {
  const { jeton, ...reste } = p;
  return { ...reste, personne: personne(p.personne_id) ?? null };
};

// ---------------------------------------------------------------- règles

// Format d'action commun (docs/events.md) → entrée des règles existantes.
function versRegles(a) {
  switch (a.type) {
    case 'commande': return { tool_name: 'Bash', tool_input: { command: a.commande ?? '' } };
    case 'lecture': return { tool_name: 'Read', tool_input: { file_path: a.chemin ?? '' } };
    case 'ecriture': return { tool_name: 'Write', tool_input: { file_path: a.chemin ?? '' } };
    case 'web': return { tool_name: 'WebFetch', tool_input: { url: a.url ?? '' } };
    case 'outil_mcp': return { tool_name: `mcp__${a.outil_mcp?.serveur ?? 'x'}__${a.outil_mcp?.outil ?? 'x'}`, tool_input: {} };
    default: return { tool_name: a.outil ?? 'autre', tool_input: {} };
  }
}

function reponseAction(action) {
  const d = db.decisions.find((x) => x.action_id === action.id);
  return {
    action_id: action.id,
    etat: action.etat === 'expiree' ? 'refusee' : action.etat,
    verdict: action.verdict,
    raison: action.raison,
    decision_id: d?.id ?? null,
    relancer_apres_accord: !!d,
  };
}

function reveiller(action) {
  for (const f of attentes.get(action.id) ?? []) f();
  attentes.delete(action.id);
}

function decider(decision, resultat, par, via) {
  if (decision.resultat) return false;
  const action = db.actions.find((a) => a.id === decision.action_id);
  Object.assign(decision, { resultat, par, via, decidee_le: now(), revisable_jusquau: new Date(Date.now() + 864e5).toISOString() });
  action.etat = resultat === 'autorisee' ? 'autorisee' : resultat === 'expiree' ? 'expiree' : 'refusee';
  if (resultat === 'expiree') action.raison = 'Personne n’a répondu à temps : action refusée par prudence.';
  if (resultat === 'refusee') action.raison = `Refusé par ${personne(par)?.nom ?? 'votre responsable'}.`;
  reveiller(action);
  return true;
}

// ---------------------------------------------------------------- accueil

function accueil() {
  const ias = db.ias.filter((i) => i.statut === 'a_regarder');
  const semaine = db.actions.filter((a) => Date.now() - Date.parse(a.cree_le) < 7 * 864e5);
  return {
    phrase: ias.length ? `${ias.length} chose${ias.length > 1 ? 's' : ''} à regarder` : 'Tout est en ordre',
    a_regarder: ias.map((ia) => ({
      ia,
      titre: ia.pourquoi,
      explication: ia.correction ?? '',
      detail_technique: ia.details_techniques.join(' · '),
      peut_corriger: !!ia.correction,
    })),
    semaine: {
      actions_verifiees: semaine.length + 51,
      actions_bloquees: semaine.filter((a) => a.etat === 'refusee' || a.etat === 'expiree').length + 1,
      alertes_envoyees: db.decisions.length + 1,
    },
    postes: { proteges: db.postes.filter((p) => p.etat === 'actif').length, prevus: db.organisation.postes_prevus },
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
route('GET', '/v1/moi', 'session', async (req, res, p, b, s) => send(res, 200, { personne: personne(s), organisations: [organisationDe(personne(s))] }));

// Organisation
route('GET', '/v1/organisation/accueil', 'session', async (req, res) => send(res, 200, accueil()));
route('POST', '/v1/organisation/disjoncteur', 'session', async (req, res, p, body) => {
  db.organisation.disjoncteur_ouvert = !!body.ouvert;
  for (const poste of db.postes) {
    db.commandes.push({ id: id(), poste_id: poste.id, type: body.ouvert ? 'couper_tout' : 'retablir', parametres: {}, etat: 'en_attente', creee_le: now() });
  }
  if (body.ouvert) for (const d of db.decisions.filter((x) => !x.resultat)) decider(d, 'refusee', null, 'disjoncteur');
  send(res, 200, { disjoncteur_ouvert: db.organisation.disjoncteur_ouvert });
});
route('GET', '/v1/personnes', 'session', async (req, res) => send(res, 200, db.personnes.map(({ mot_de_passe, ...x }) => x)));
route('POST', '/v1/personnes', 'session', async (req, res, p, body) => {
  const pers = { id: id(), organisation_id: db.organisation.id, nom: body.nom, email: body.email, role: body.role, note_lue_le: null };
  db.personnes.push(pers);
  send(res, 201, pers);
});
route('POST', '/v1/personnes/{personne_id}/note-lue', null, async (req, res, p) => {
  const pers = personne(p.personne_id);
  if (pers) pers.note_lue_le = now();
  send(res, 204);
});

// Postes
route('POST', '/v1/postes/liens-installation', 'session', async (req, res) => {
  send(res, 201, { code_installation: db.code_installation, url: `http://localhost:${PORT}/installer?code=${db.code_installation}`, expire_le: new Date(Date.now() + 7 * 864e5).toISOString() });
});
route('POST', '/v1/postes/enrolement', null, async (req, res, p, body) => {
  if (body.code_installation !== db.code_installation) return send(res, 404, { erreur: 'Code inconnu ou expiré' });
  const poste = { id: id(), organisation_id: db.organisation.id, personne_id: null, nom: body.nom, systeme: body.systeme, version_agent: body.version_agent ?? '?', jeton: 'poste-' + id(), dernier_signal_le: now(), etat: 'actif', en_conge_jusquau: null, agents_branches: [] };
  db.postes.push(poste);
  send(res, 201, { poste_id: poste.id, jeton: poste.jeton });
});
route('GET', '/v1/postes', 'session', async (req, res) => send(res, 200, db.postes.map(posteVue)));
route('PATCH', '/v1/postes/{poste_id}', 'session', async (req, res, p, body) => {
  const poste = db.postes.find((x) => x.id === p.poste_id);
  if (!poste) return send(res, 404, { erreur: 'Poste inconnu' });
  if ('en_conge_jusquau' in body) { poste.en_conge_jusquau = body.en_conge_jusquau; poste.etat = body.en_conge_jusquau ? 'en_conge' : 'actif'; }
  if (body.personne_id) poste.personne_id = body.personne_id;
  if (body.retirer) poste.etat = 'retire';
  send(res, 200, posteVue(poste));
});
route('POST', '/v1/postes/{poste_id}/commandes', 'session', async (req, res, p, body) => {
  const c = { id: id(), poste_id: p.poste_id, type: body.type, parametres: body.parametres ?? {}, etat: 'en_attente', creee_le: now() };
  db.commandes.push(c);
  send(res, 201, c);
});

// Côté poste
route('POST', '/v1/evenements', 'poste', async (req, res, p, body, poste) => {
  let recus = 0, ignores = 0;
  for (const e of body.evenements ?? []) {
    if (db.evenements_vus.has(e.id)) { ignores++; continue; }
    db.evenements_vus.add(e.id);
    recus++;
    const d = e.donnees ?? {};
    poste.dernier_signal_le = now();
    if (e.type === 'poste.signal') { poste.version_agent = d.version_agent ?? poste.version_agent; poste.agents_branches = d.agents_branches ?? []; if (poste.etat === 'aether_arrete') poste.etat = 'actif'; }
    if (e.type === 'poste.inventaire') {
      const anciennes = db.ias.filter((i) => i.poste_id === poste.id);
      db.ias = db.ias.filter((i) => i.poste_id !== poste.id);
      for (const ia of d.ias ?? []) {
        const avant = anciennes.find((a) => a.cle === ia.cle);
        const statut = avant?.statut === 'ok' || avant?.statut === 'bloque' ? avant.statut : (ia.statut_propose ?? 'a_regarder');
        db.ias.push({ id: avant?.id ?? id(), poste_id: poste.id, ...ia, statut, fournisseurs: ia.fournisseurs ?? [], details_techniques: ia.details_techniques ?? [] });
      }
    }
    if (e.type === 'agent.arret' && d.raison === 'arret_utilisateur') poste.etat = 'aether_arrete';
    if (e.type === 'commande.resultat') { const c = db.commandes.find((x) => x.id === d.commande_id); if (c) Object.assign(c, { etat: d.etat, resultat: d.resultat, appliquee_le: now() }); }
  }
  send(res, 200, { recus, ignores });
});
route('GET', '/v1/postes/moi/commandes', 'poste', async (req, res, p, b, poste) => {
  send(res, 200, { disjoncteur_ouvert: db.organisation.disjoncteur_ouvert, commandes: db.commandes.filter((c) => c.poste_id === poste.id && c.etat === 'en_attente') });
});
route('GET', '/v1/postes/moi/demandes', 'poste', async (req, res, p, b, poste) => {
  const dirigeant = db.personnes.find((x) => x.role === 'dirigeant');
  const demandes = db.decisions
    .filter((d) => db.actions.find((a) => a.id === d.action_id)?.poste_id === poste.id)
    .filter((d) => !d.resultat || Date.now() - Date.parse(d.decidee_le) < 3600e3)
    .map((d) => ({ decision_id: d.id, ce_que_l_ia_voulait_faire: d.question, a_qui: dirigeant?.nom.split(' ')[0] ?? 'votre responsable', expire_le: d.expire_le, resultat: d.resultat ?? 'en_attente', mot_du_salarie: d.mot_du_salarie }));
  send(res, 200, demandes);
});

// Actions et décisions
route('POST', '/v1/actions', 'poste', async (req, res, p, a, poste) => {
  const r = db.organisation.disjoncteur_ouvert
    ? { verdict: 'deny', ruleId: 'disjoncteur', reason: 'Tous les assistants d’IA sont coupés par votre responsable.' }
    : evaluate(versRegles(a), { allowedDomains: ['github.com', 'githubusercontent.com', 'npmjs.org', 'pypi.org'] });
  const verdict = { allow: 'ok', pause: 'a_regarder', deny: 'bloque' }[r.verdict];
  const action = {
    id: id(), poste_id: poste.id, agent: a.agent, session_id: a.session_id ?? null, dossier: a.dossier, outil: a.outil,
    type: a.type, resume: summarize(versRegles(a)), destination: null, regle: r.ruleId ?? null, verdict,
    etat: verdict === 'ok' ? 'autorisee' : verdict === 'bloque' ? 'refusee' : 'en_attente',
    raison: r.reason ?? null, cree_le: now(),
  };
  db.actions.push(action);
  if (verdict === 'a_regarder') {
    const decision = {
      id: id(), action_id: action.id,
      question: `${{ 'claude-code': 'Claude Code', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', codex: 'Codex' }[a.agent] ?? a.agent} sur ${poste.nom} : ${r.reason}`,
      pourquoi: r.ruleLabel, conseil: 'bloquer', mot_du_salarie: null,
      expire_le: new Date(Date.now() + DELAI_S * 1000).toISOString(), resultat: null, par: null, via: null, decidee_le: null, revisable_jusquau: null,
    };
    db.decisions.push(decision);
    setTimeout(() => decider(decision, 'expiree', null, 'delai'), DELAI_S * 1000);
    console.log(`  action retenue : ${action.resume}`);
  }
  send(res, 200, reponseAction(action));
});
route('GET', '/v1/actions', 'session', async (req, res, p, b, s, url) => {
  const filtre = url.searchParams.get('filtre') ?? 'tout';
  let liste = [...db.actions].reverse();
  if (filtre === 'retenues') liste = liste.filter((a) => a.verdict === 'a_regarder');
  if (filtre === 'bloquees') liste = liste.filter((a) => a.etat === 'refusee' || a.etat === 'expiree');
  if (filtre === 'autorisees') liste = liste.filter((a) => a.etat === 'autorisee');
  send(res, 200, {
    actions: liste.map((a) => ({ ...a, poste: { id: a.poste_id, nom: db.postes.find((x) => x.id === a.poste_id)?.nom }, decision: db.decisions.find((d) => d.action_id === a.id) ?? null })),
    suivant: null,
  });
});
route('GET', '/v1/actions/{action_id}/attente', 'poste', async (req, res, p, b, poste, url) => {
  const action = db.actions.find((a) => a.id === p.action_id && a.poste_id === poste.id);
  if (!action) return send(res, 404, { erreur: 'Action inconnue' });
  if (action.etat !== 'en_attente') return send(res, 200, reponseAction(action));
  const max = Math.min(Number(url.searchParams.get('timeout') ?? 20), 25) * 1000;
  let fini = false;
  const repondre = () => { if (!fini) { fini = true; clearTimeout(t); send(res, 200, reponseAction(action)); } };
  const t = setTimeout(repondre, max);
  attentes.set(action.id, [...(attentes.get(action.id) ?? []), repondre]);
  req.on('close', () => { fini = true; clearTimeout(t); });
});
route('GET', '/v1/decisions', 'session', async (req, res, p, b, s, url) => {
  const etat = url.searchParams.get('etat') ?? 'en_attente';
  const liste = db.decisions.filter((d) => (etat === 'en_attente' ? !d.resultat : !!d.resultat));
  send(res, 200, liste.map((d) => ({ ...d, poste: (() => { const a = db.actions.find((x) => x.id === d.action_id); const po = db.postes.find((x) => x.id === a?.poste_id); return { id: po?.id, nom: po?.nom }; })() })));
});
route('POST', '/v1/decisions/{decision_id}', 'session', async (req, res, p, body, s) => {
  const d = db.decisions.find((x) => x.id === p.decision_id);
  if (!d) return send(res, 404, { erreur: 'Décision inconnue' });
  if (!decider(d, body.resultat, s, body.via ?? 'console')) return send(res, 409, { erreur: 'Déjà décidée ou expirée' });
  send(res, 200, d);
});
route('POST', '/v1/decisions/{decision_id}/revenir', 'session', async (req, res, p, body, s) => {
  const d = db.decisions.find((x) => x.id === p.decision_id);
  if (!d?.revisable_jusquau || Date.now() > Date.parse(d.revisable_jusquau)) return send(res, 409, { erreur: 'Plus de 24 heures après la décision' });
  Object.assign(d, { resultat: body.resultat, par: s, decidee_le: now() });
  send(res, 200, d);
});
route('POST', '/v1/decisions/{decision_id}/mot', 'poste', async (req, res, p, body) => {
  const d = db.decisions.find((x) => x.id === p.decision_id);
  if (d) d.mot_du_salarie = String(body.mot ?? '').slice(0, 280);
  send(res, 204);
});

// IA
route('GET', '/v1/ias', 'session', async (req, res, p, b, s, url) => {
  const statut = url.searchParams.get('statut');
  send(res, 200, db.ias.filter((i) => !statut || i.statut === statut));
});
for (const [verbe, type] of [['corriger', 'corriger'], ['retirer', 'retirer_ia']]) {
  route('POST', `/v1/ias/{ia_id}/${verbe}`, 'session', async (req, res, p) => {
    const ia = db.ias.find((x) => x.id === p.ia_id);
    if (!ia) return send(res, 404, { erreur: 'IA inconnue' });
    if (type === 'retirer_ia') ia.statut = 'bloque';
    const c = { id: id(), poste_id: ia.poste_id, type, parametres: { ia_cle: ia.cle }, etat: 'en_attente', creee_le: now() };
    db.commandes.push(c);
    send(res, 201, c);
  });
}
route('POST', '/v1/ias/{ia_id}/valider', 'session', async (req, res, p) => {
  const ia = db.ias.find((x) => x.id === p.ia_id);
  if (!ia) return send(res, 404, { erreur: 'IA inconnue' });
  ia.statut = 'ok';
  send(res, 200, ia);
});

// Réglages
route('GET', '/v1/reglages', 'session', async (req, res) => send(res, 200, db.reglages));
route('PUT', '/v1/reglages', 'session', async (req, res, p, body) => { db.reglages = { ...db.reglages, ...body }; send(res, 200, db.reglages); });
route('GET', '/v1/regles', null, async (req, res) => send(res, 200, db.regles));

// Notifications
route('GET', '/v1/notifications/cle-publique', null, async (req, res) => send(res, 200, { cle: 'BFAUSSE-CLE-VAPID-DU-SERVEUR-FACTICE' }));
route('POST', '/v1/notifications/abonnements', 'session', async (req, res, p, body, s) => { db.abonnements.push({ personne_id: s, ...body }); send(res, 201); });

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
  db = fixture();
  db.sessions = { ...db.sessions, ...sessions };
  send(res, 204);
});
route('POST', '/v1/rapports/envoyer', 'session', async (req, res) => { console.log('  rapport du lundi « envoyé » (factice)'); send(res, 202); });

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
  if (r.auth === 'poste') { qui = posteDe(req); if (!qui) return send(res, 401, { erreur: 'Jeton de poste manquant' }); }
  try {
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
    await r.fn(req, res, params, body, qui, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { erreur: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  Serveur factice Aether · http://localhost:${PORT}`);
  console.log(`  Organisation : ${db.organisation.nom} (id ${db.organisation.id})`);
  console.log('  Session dirigeante prête : Authorization: Bearer session-claire');
  console.log('  Jeton du Mac de Julie   : Authorization: Bearer poste-julie');
  console.log(`  Code d'installation     : ${db.code_installation}`);
  console.log(`  Délai de décision       : ${DELAI_S} s (MOCK_DELAI_S)\n`);
});
