// Serveur Aether (MVP) : reçoit les actions du hook Claude Code, applique les
// règles, demande la validation sur le téléphone, tient le journal et l'inventaire.
// Aucune dépendance : Node 20+ suffit.  Lancement : node server/index.mjs

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { evaluate, summarize, RULES } from './rules.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const AETHER_DIR = process.env.AETHER_HOME ?? path.join(os.homedir(), '.aether');
const CONFIG_PATH = path.join(AETHER_DIR, 'config.json');
const DATA_PATH = path.join(AETHER_DIR, 'data.json');

const PORT = Number(process.env.AETHER_PORT ?? 4747);
// Délai laissé au téléphone. Le hook, lui, abandonne (et refuse) à 55 s.
const DECISION_TIMEOUT_S = Number(process.env.AETHER_DECISION_TIMEOUT ?? 45);
const NTFY_TOPIC = process.env.AETHER_NTFY_TOPIC ?? '';
const ALLOWED_DOMAINS = (process.env.AETHER_ALLOWED_DOMAINS ?? 'github.com,githubusercontent.com,npmjs.org,pypi.org,anthropic.com')
  .split(',').map((s) => s.trim()).filter(Boolean);

// ---------- configuration partagée avec le hook et l'application Mac ----------

function loadOrCreateConfig() {
  fs.mkdirSync(AETHER_DIR, { recursive: true, mode: 0o700 });
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch { /* première fois */ }
  let changed = false;
  if (!cfg.token) { cfg.token = crypto.randomBytes(9).toString('base64url'); changed = true; }
  const url = `http://127.0.0.1:${PORT}`;
  if (cfg.serverURL !== url) { cfg.serverURL = url; changed = true; }
  if (changed) fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return cfg;
}

const config = loadOrCreateConfig();

// ---------- état (persisté dans ~/.aether/data.json) ----------

let state = { actions: [], events: [], inventory: {}, breaker: false };
try { state = { ...state, ...JSON.parse(fs.readFileSync(DATA_PATH, 'utf8')) }; } catch { /* vide */ }
// Une action restée « en attente » d'un lancement précédent n'a plus de hook qui l'attend.
for (const a of state.actions) if (a.status === 'pending') { a.status = 'denied'; a.decidedBy = 'Redémarrage du serveur'; }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    state.actions = state.actions.slice(-500);
    state.events = state.events.slice(-200);
    fs.writeFile(DATA_PATH, JSON.stringify(state), { mode: 0o600 }, () => {});
  }, 200);
}

function logEvent(text, kind = 'info', host = null) {
  state.events.push({ id: crypto.randomUUID(), at: new Date().toISOString(), text, kind, host });
  save();
}

const waiters = new Map(); // id d'action -> [fonctions à rappeler]
const expiryTimers = new Map();

function settle(action, status, by) {
  if (action.status !== 'pending') return false;
  action.status = status;
  action.decidedBy = by;
  action.decidedAt = new Date().toISOString();
  clearTimeout(expiryTimers.get(action.id));
  expiryTimers.delete(action.id);
  for (const fn of waiters.get(action.id) ?? []) fn(action);
  waiters.delete(action.id);
  save();
  return true;
}

// ---------- notification téléphone (optionnelle, via ntfy.sh) ----------

/** Adresse à donner au téléphone, sous forme utilisable dans une URL. */
function lanAddress() {
  const all = Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal);
  // 192.0.0.x : adresse de façade d'un partage de connexion IPv6 (le téléphone ne peut pas la joindre).
  const v4 = all.find((i) => i.family === 'IPv4' && !i.address.startsWith('192.0.0.') && !i.address.startsWith('169.254.'));
  if (v4) return v4.address;
  const v6 = all.find((i) => i.family === 'IPv6' && !i.address.startsWith('fe80') && !i.address.startsWith('fd'));
  return v6 ? `[${v6.address}]` : '127.0.0.1';
}

async function notifyPhone(action) {
  if (!NTFY_TOPIC) return;
  try {
    // Seuls l'agent et la règle partent chez ntfy.sh, jamais la commande.
    await fetch(`https://ntfy.sh/${encodeURIComponent(NTFY_TOPIC)}`, {
      method: 'POST',
      headers: {
        Title: 'Aether : action retenue',
        Priority: 'urgent',
        Tags: 'warning',
        Click: `http://${lanAddress()}:${PORT}/phone`,
      },
      body: `${action.agent} sur ${action.host} · ${action.ruleLabel}. Ouvrez Aether pour décider.`,
    });
  } catch (e) {
    console.warn('Notification ntfy impossible :', e.message);
  }
}

// ---------- HTTP ----------

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'content-type': isJson ? 'application/json; charset=utf-8' : headers['content-type'] ?? 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('trop gros')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function authorized(req, url) {
  const given = req.headers['x-aether-token'] ?? url.searchParams.get('k') ?? '';
  const a = Buffer.from(String(given));
  const b = Buffer.from(config.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const STATIC = {
  '/console': ['console.html', 'text/html; charset=utf-8'],
  '/phone': ['phone.html', 'text/html; charset=utf-8'],
  '/assets/aether.css': ['aether.css', 'text/css; charset=utf-8'],
  '/assets/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/assets/logo.svg': ['logo.svg', 'image/svg+xml'],
};

function publicAction(a) {
  const { id, createdAt, host, user, agent, tool, summary, cwd, verdict, ruleId, ruleLabel, reason, status, decidedBy, decidedAt, expiresAt } = a;
  return { id, createdAt, host, user, agent, tool, summary, cwd, verdict, ruleId, ruleLabel, reason, status, decidedBy, decidedAt, expiresAt };
}

function snapshot() {
  const today = new Date().toISOString().slice(0, 10);
  const todays = state.actions.filter((a) => a.createdAt.startsWith(today));
  return {
    now: new Date().toISOString(),
    breaker: state.breaker,
    decisionTimeout: DECISION_TIMEOUT_S,
    pending: state.actions.filter((a) => a.status === 'pending').map(publicAction),
    actions: state.actions.slice(-200).reverse().map(publicAction),
    events: state.events.slice(-100).reverse(),
    inventory: state.inventory,
    rules: RULES,
    stats: {
      controlledToday: todays.length,
      heldToday: todays.filter((a) => a.verdict === 'pause').length,
      deniedToday: todays.filter((a) => a.status === 'denied' || a.status === 'timeout').length,
    },
  };
}

async function handleHook(req, res) {
  const body = await readBody(req);
  const action = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    host: String(body.host ?? 'Poste inconnu'),
    user: String(body.user ?? ''),
    agent: 'Claude Code',
    tool: String(body.tool_name ?? ''),
    summary: summarize(body),
    cwd: String(body.cwd ?? ''),
  };

  if (state.breaker) {
    Object.assign(action, { verdict: 'deny', ruleId: 'breaker', ruleLabel: 'Disjoncteur ouvert', reason: 'Le disjoncteur Aether est ouvert : tous les agents sont coupés.', status: 'denied', decidedBy: 'Disjoncteur' });
  } else {
    const r = evaluate(body, { allowedDomains: ALLOWED_DOMAINS });
    Object.assign(action, r);
    if (r.verdict === 'allow') { action.status = 'allowed'; action.decidedBy = 'Règle'; }
    if (r.verdict === 'deny') { action.status = 'denied'; action.decidedBy = 'Règle'; }
    if (r.verdict === 'pause') {
      action.status = 'pending';
      action.expiresAt = new Date(Date.now() + DECISION_TIMEOUT_S * 1000).toISOString();
    }
  }
  state.actions.push(action);
  save();

  if (action.status === 'pending') {
    expiryTimers.set(action.id, setTimeout(() => settle(action, 'timeout', 'Délai dépassé'), DECISION_TIMEOUT_S * 1000));
    console.log(`⏸  Action retenue (${action.ruleLabel}) : ${action.summary}`);
    notifyPhone(action);
  }
  send(res, 200, { id: action.id, status: action.status, reason: action.reason, rule: action.ruleLabel });
}

function handleWait(req, res, action, url) {
  if (action.status !== 'pending') return send(res, 200, publicAction(action));
  const max = Math.min(Number(url.searchParams.get('timeout') ?? 20), 25) * 1000;
  const list = waiters.get(action.id) ?? [];
  let done = false;
  const fn = (a) => { if (!done) { done = true; clearTimeout(t); send(res, 200, publicAction(a)); } };
  const t = setTimeout(() => {
    if (done) return;
    done = true;
    waiters.set(action.id, (waiters.get(action.id) ?? []).filter((x) => x !== fn));
    send(res, 200, publicAction(action));
  }, max);
  list.push(fn);
  waiters.set(action.id, list);
  req.on('close', () => { done = true; clearTimeout(t); });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/') return send(res, 302, '', { location: '/console' + url.search });
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, file)), { 'content-type': type });
    }
    if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'introuvable' });
    if (!authorized(req, url)) return send(res, 401, { error: 'jeton Aether manquant ou invalide' });

    if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, snapshot());
    if (req.method === 'POST' && url.pathname === '/api/hook') return await handleHook(req, res);

    const m = url.pathname.match(/^\/api\/actions\/([\w-]+)\/(wait|decision)$/);
    if (m) {
      const action = state.actions.find((a) => a.id === m[1]);
      if (!action) return send(res, 404, { error: 'action inconnue' });
      if (req.method === 'GET' && m[2] === 'wait') return handleWait(req, res, action, url);
      if (req.method === 'POST' && m[2] === 'decision') {
        const body = await readBody(req);
        const decision = body.decision === 'allow' ? 'allowed' : 'denied';
        const by = String(body.by ?? 'Téléphone').slice(0, 60);
        const ok = settle(action, decision, by);
        console.log(ok ? `${decision === 'allowed' ? '✓ Autorisée' : '✕ Bloquée'} par ${by} : ${action.summary}` : 'Décision trop tardive, ignorée.');
        return send(res, ok ? 200 : 409, publicAction(action));
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/inventory') {
      const body = await readBody(req, 5_000_000);
      const host = String(body.host ?? 'Poste inconnu');
      const before = new Set((state.inventory[host]?.items ?? []).map((i) => i.id));
      state.inventory[host] = { ...body, receivedAt: new Date().toISOString() };
      const fresh = (body.items ?? []).filter((i) => !before.has(i.id));
      if (before.size === 0) logEvent(`Analyse du poste : ${(body.items ?? []).length} IA trouvées`, 'info', host);
      else for (const i of fresh) logEvent(`Nouvelle IA détectée : ${i.name}`, i.risk === 'risk' ? 'risk' : 'info', host);
      save();
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/breaker') {
      const body = await readBody(req);
      state.breaker = !!body.open;
      if (state.breaker) for (const a of state.actions) if (a.status === 'pending') settle(a, 'denied', 'Disjoncteur');
      logEvent(state.breaker ? 'Disjoncteur ouvert : tous les agents coupés' : 'Disjoncteur refermé', state.breaker ? 'risk' : 'info');
      return send(res, 200, { breaker: state.breaker });
    }

    if (req.method === 'GET' && url.pathname === '/api/commands') {
      // L'application Mac demande s'il faut couper les agents du poste.
      return send(res, 200, { breaker: state.breaker });
    }

    return send(res, 404, { error: 'introuvable' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: e.message });
  }
});

// « :: » écoute en IPv6 et en IPv4 à la fois (utile sur un partage de connexion IPv6).
server.on('error', (e) => {
  if (e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL') server.listen(PORT, '0.0.0.0');
  else { console.error(e.message); process.exit(1); }
});
server.listen(PORT, '::', () => {
  const lan = lanAddress();
  console.log('\n  Aether · serveur MVP');
  console.log(`  Console   : http://localhost:${PORT}/console?k=${config.token}`);
  console.log(`  Téléphone : http://${lan}:${PORT}/phone?k=${config.token}   (même Wi-Fi)`);
  console.log(`  Délai de validation : ${DECISION_TIMEOUT_S} s, puis refus automatique`);
  console.log(NTFY_TOPIC ? `  Notifications ntfy : sujet « ${NTFY_TOPIC} »` : '  Notifications push : désactivées (AETHER_NTFY_TOPIC pour les activer)');
  console.log(`  Configuration : ${CONFIG_PATH}\n`);
});
