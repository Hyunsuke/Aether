// Notifications web (Web Push), sans dépendance : chiffrement RFC 8291 (aes128gcm, RFC 8188)
// et signature VAPID RFC 8292, avec node:crypto.
//
// Les clés VAPID se génèrent une fois : `node backend/src/notifications/essai.ts cles`.

import crypto from 'node:crypto';
import type { AbonnementPush } from './types.ts';

export interface ClesVapid {
  /** Clé publique, point P-256 non compressé (65 octets), en base64url : à donner au navigateur. */
  publique: string;
  /** Clé privée (32 octets), en base64url. Secrète. */
  privee: string;
  /** Contact exigé par les services de notification, ex. mailto:contact@aether.example */
  sujet: string;
}

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
const deb64u = (s: string) => Buffer.from(s, 'base64url');

export function genererClesVapid(sujet = 'mailto:contact@aether.example'): ClesVapid {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { publique: b64u(ecdh.getPublicKey()), privee: b64u(ecdh.getPrivateKey()), sujet };
}

function clePriveeVapid(cles: ClesVapid): crypto.KeyObject {
  const pub = deb64u(cles.publique);
  return crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: cles.privee, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
}

/** En-tête Authorization VAPID pour un service de notification donné. */
export function enteteVapid(endpoint: string, cles: ClesVapid, maintenant = Date.now()): string {
  const aud = new URL(endpoint).origin;
  const entete = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const charge = b64u(Buffer.from(JSON.stringify({ aud, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: cles.sujet })));
  const signature = crypto.sign('sha256', Buffer.from(`${entete}.${charge}`), { key: clePriveeVapid(cles), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${entete}.${charge}.${b64u(signature)}, k=${cles.publique}`;
}

/** Chiffre un message pour un abonnement (RFC 8291). Renvoie le corps à envoyer. */
export function chiffrer(message: string, abo: AbonnementPush): Buffer {
  const uaPublic = deb64u(abo.keys.p256dh);
  const authSecret = deb64u(abo.keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  const asPublic = ecdh.generateKeys();
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const sel = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: nonce\0'), 12));
  const chiffreur = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // 0x02 : délimiteur du dernier (et seul) enregistrement.
  const chiffre = Buffer.concat([chiffreur.update(Buffer.concat([Buffer.from(message, 'utf8'), Buffer.from([2])])), chiffreur.final(), chiffreur.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([sel, rs, Buffer.from([asPublic.length]), asPublic, chiffre]);
}

export type ResultatPush = 'envoyee' | 'abonnement_perime' | 'echec';

/** L'hôte du service de notification, jamais l'adresse complète (secrète). Ne lève jamais : on est dans un catch. */
function hote(endpoint: string): string {
  try { return new URL(endpoint).host; } catch { return 'adresse invalide'; }
}

/** Envoie une notification. `abonnement_perime` : le téléphone s'est désabonné, il faut l'oublier. */
export async function envoyerPush(abo: AbonnementPush, donnees: unknown, cles: ClesVapid, fetchFn: typeof fetch = fetch, journal: (message: string) => void = console.warn): Promise<ResultatPush> {
  try {
    const res = await fetchFn(abo.endpoint, {
      method: 'POST',
      headers: {
        authorization: enteteVapid(abo.endpoint, cles),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(24 * 3600),
        urgency: 'high',
      },
      body: new Uint8Array(chiffrer(JSON.stringify(donnees), abo)),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return 'abonnement_perime';
    if (!res.ok) {
      // Sans ça, un refus d'Apple ou de Google reste invisible : le service bascule sur l'email et personne ne sait pourquoi.
      // On garde l'hôte, le code et le début de la réponse ; jamais l'adresse complète de l'abonnement (c'est un secret).
      const corps = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
      journal(`[push] refusé par ${hote(abo.endpoint)} : HTTP ${res.status}${corps ? ` ${corps}` : ''} (sujet VAPID : ${cles.sujet})`);
    }
    return res.ok ? 'envoyee' : 'echec';
  } catch (erreur) {
    journal(`[push] envoi impossible vers ${hote(abo.endpoint)} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    return 'echec';
  }
}
