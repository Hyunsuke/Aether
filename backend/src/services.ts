// Henri's modules wired on the PostgreSQL stores: one notify(), one decision circuit, one edge-case service.
import { creerCasLimites } from './decisions/cas-limites.ts';
import { creerCircuit } from './decisions/circuit.ts';
import { db } from './db.ts';
import { envoyerEmail } from './emails.ts';
import { MagasinPg } from './magasin.ts';
import { creerNotifications } from './notifications/notify.ts';

// Console (console/): install links, note page, edge-case alerts. Phone page (phone/): notifications.
export const CONSOLE_URL = process.env.CONSOLE_URL ?? 'http://localhost:5173';
export const PHONE_URL = process.env.PHONE_URL ?? 'http://localhost:5174';
const { VAPID_PUBLIQUE, VAPID_PRIVEE, VAPID_SUJET, NTFY_SUJET, NTFY_BASE } = process.env;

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
  vapid: VAPID_PUBLIQUE && VAPID_PRIVEE ? { publique: VAPID_PUBLIQUE, privee: VAPID_PRIVEE, sujet: VAPID_SUJET ?? 'mailto:contact@aether.example' } : null,
  ntfy: NTFY_BASE ? { base: NTFY_BASE } : null,
  urlTelephone: PHONE_URL,
});

export const clePubliqueVapid = VAPID_PUBLIQUE ?? null;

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
