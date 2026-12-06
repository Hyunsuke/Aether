// Henri's modules wired on the PostgreSQL stores: one notify(), one decision circuit, one edge-case service.
import { creerCasLimites } from './decisions/cas-limites.ts';
import { creerCircuit } from './decisions/circuit.ts';
import { db } from './db.ts';
import { envoyerEmail } from './emails.ts';
import { MagasinPg } from './magasin.ts';
import { creerNotifications } from './notifications/notify.ts';
import { genererClesVapid, type ClesVapid } from './notifications/webpush.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Console (console/): install links, note page, edge-case alerts. Phone page (phone/): notifications.
export const CONSOLE_URL = process.env.CONSOLE_URL ?? 'http://localhost:5173';
export const PHONE_URL = process.env.PHONE_URL ?? 'http://localhost:5174';
const { NTFY_SUJET, NTFY_BASE } = process.env;

/**
 * Qui envoie les notifications (« sub » du jeton VAPID) : VAPID_SUJET (mailto: ou https:), sinon l'adresse
 * publique du service. Apple refuse un sujet mal formé (403 BadJwtToken) ; un domaine réservé comme
 * aether.example n'est qu'un dernier recours, en développement.
 */
export function sujetVapid(env: NodeJS.ProcessEnv = process.env): string {
  if (env.VAPID_SUJET?.trim()) return env.VAPID_SUJET.trim();
  try {
    const url = new URL(env.CONSOLE_URL ?? '');
    if (url.protocol === 'https:') return url.origin;
  } catch { /* pas d'adresse publique */ }
  return 'mailto:contact@aether.example';
}

/**
 * Clés des notifications push : VAPID_PUBLIQUE et VAPID_PRIVEE, sinon celles de AETHER_DONNEES/vapid.json,
 * créées au premier démarrage (Docker : rien à générer à la main). Sans l'un ni l'autre : pas de push.
 * Elles ne doivent pas changer : les téléphones abonnés ne recevraient plus rien.
 */
export function clesVapid(env: NodeJS.ProcessEnv = process.env): ClesVapid | null {
  const sujet = sujetVapid(env);
  if (env.VAPID_PUBLIQUE && env.VAPID_PRIVEE) return { publique: env.VAPID_PUBLIQUE, privee: env.VAPID_PRIVEE, sujet };
  if (!env.AETHER_DONNEES) return null;
  const fichier = join(env.AETHER_DONNEES, 'vapid.json');
  try {
    const c = JSON.parse(readFileSync(fichier, 'utf8')) as ClesVapid;
    if (c.publique && c.privee) return { ...c, sujet };
  } catch { /* pas encore créées */ }
  const c = genererClesVapid(sujet);
  mkdirSync(env.AETHER_DONNEES, { recursive: true });
  writeFileSync(fichier, JSON.stringify({ publique: c.publique, privee: c.privee }), { mode: 0o600 });
  return c;
}
const vapid = clesVapid();

export const magasin = new MagasinPg();

export const notifications = creerNotifications({
  async destinataire(personne_id) {
    const p = (await db.query('SELECT id, nom, email, appareils_notification, ntfy_sujet FROM personnes WHERE id = $1', [personne_id])).rows[0];
    // NTFY_SUJET: one shared ntfy topic for the demo when a person has none.
    return p ? { id: p.id, nom: p.nom, email: p.email, appareils: p.appareils_notification, ntfy_sujet: p.ntfy_sujet ?? NTFY_SUJET ?? null } : null;
  },
  alertes: magasin,
  async oublierAppareil(personne_id, endpoint) {
    await db.query(
      `UPDATE personnes SET appareils_notification = coalesce((SELECT jsonb_agg(a) FROM jsonb_array_elements(appareils_notification) a WHERE a->>'endpoint' <> $2), '[]')
       WHERE id = $1`,
      [personne_id, endpoint],
    );
  },
  envoyerEmail,
  vapid,
  ntfy: NTFY_BASE ? { base: NTFY_BASE } : null,
  urlTelephone: PHONE_URL,
});

export const clePubliqueVapid = vapid?.publique ?? null;

export const circuit = creerCircuit({ magasin, notify: notifications.notify, urlTelephone: PHONE_URL });
export const cas = creerCasLimites({ magasin, notify: notifications.notify, urlTelephone: PHONE_URL, urlConsole: CONSOLE_URL });

// Every 15 s (Henri's READMEs): reminders, expiries, the 8 am batch, silent workstations, deferred alerts.
export function demarrerMinuteurs() {
  const tour = async () => {
    for (const f of [circuit.tick, cas.tick, notifications.vider]) {
      try { await f(); } catch (e) { console.error('timer failed:', e); }
    }
  };
  return setInterval(tour, 15_000);
}
