// Accounts (#12): signup with its organisation, 6-digit email code, login confirmed by
// "C'est moi" on the phone, logout. Out of the demo: Google/Microsoft, backup codes, password reset.
import { randomBytes, randomInt, scrypt, timingSafeEqual, type BinaryLike, type ScryptOptions } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { PERSONNE_COLS, sha256 } from './auth.ts';
import { db } from './db.ts';
import { depasse, QUINZE_MIN, TROP_D_ESSAIS } from './limite.ts';
import { notifications, PHONE_URL } from './services.ts';
import { codeVerification, envoyerEmail } from './emails.ts';

const METIERS = ['cabinet_comptable', 'agence_immobiliere', 'cabinet_sante', 'artisan_btp', 'autre'];
const MAUVAIS_IDENTIFIANTS = { erreur: 'Email ou mot de passe incorrect' };

const scryptAsync = (mdp: BinaryLike, sel: BinaryLike, n: number, o: ScryptOptions) =>
  new Promise<Buffer>((ok, ko) => scrypt(mdp, sel, n, o, (e, k) => (e ? ko(e) : ok(k))));

// Stored as scrypt$N$r$p$salt$hash so the cost can be raised later without breaking old hashes.
export async function hacherMotDePasse(mdp: string) {
  const sel = randomBytes(16);
  const cle = await scryptAsync(mdp, sel, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${sel.toString('base64')}$${cle.toString('base64')}`;
}

export async function verifierMotDePasse(mdp: string, stocke: string) {
  const [algo, n, r, p, sel, cle] = stocke.split('$');
  if (algo !== 'scrypt') return false;
  const attendu = Buffer.from(cle, 'base64');
  const calcule = await scryptAsync(mdp, Buffer.from(sel, 'base64'), attendu.length, { N: Number(n), r: Number(r), p: Number(p) });
  return timingSafeEqual(calcule, attendu);
}

// Unknown email: hash anyway so the response time does not reveal which accounts exist.
const HACHE_LEURRE = await hacherMotDePasse('leurre-pour-le-temps-de-reponse');

async function ouvrirSession(personneId: string) {
  const jeton = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions (jeton_hash, personne_id) VALUES ($1, $2)', [sha256(jeton), personneId]);
  const { rows } = await db.query(`SELECT ${PERSONNE_COLS} FROM personnes p WHERE p.id = $1`, [personneId]);
  return { etat: 'ouverte' as const, jeton, personne: rows[0] };
}

async function envoyerCode(personneId: string, email: string) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.query(
    `INSERT INTO codes_verification (personne_id, code_hash) VALUES ($1, $2)
     ON CONFLICT (personne_id) DO UPDATE SET code_hash = excluded.code_hash, essais = 0, expire_le = now() + interval '15 minutes'`,
    [personneId, sha256(code)],
  );
  await envoyerEmail(codeVerification(email, code));
}

// "Mac · à l'instant" from the browser that asked; no IP geolocation in the demo.
function lieu(userAgent = '') {
  const appareil = /iPhone/.test(userAgent) ? 'iPhone' : /Android/.test(userAgent) ? 'Android' : /Mac OS X|Macintosh/.test(userAgent) ? 'Mac' : /Windows/.test(userAgent) ? 'PC Windows' : 'Navigateur';
  return `${appareil} · à l'instant`;
}

// « C'est moi » on the phone. Urgent: a login must not wait behind the one-per-minute limit.
// The place stays out of the text (notifications leave through Apple, Google, Mozilla).
async function notifierConnexion(personneId: string, organisationId: string, demandeId: string) {
  await notifications.notify(personneId, {
    organisation_id: organisationId, type: 'connexion', objet_id: demandeId,
    titre: 'Aether : quelqu’un se connecte à votre compte',
    texte: 'Une connexion attend votre accord. Touchez pour confirmer que c’est vous.',
    url: `${PHONE_URL}/connexion/${demandeId}`,
    urgente: true,
  });
}

const demandeParams = { type: 'object', properties: { demande_id: { type: 'string', format: 'uuid' } } } as const;

export function comptesRoutes(app: FastifyInstance) {
  app.post<{ Body: { nom: string; email: string; mot_de_passe: string; organisation: { nom: string; metier: string; postes_prevus?: number } } }>(
    '/v1/auth/inscription',
    {
      config: { auth: 'public' },
      schema: {
        body: {
          type: 'object',
          required: ['nom', 'email', 'mot_de_passe', 'organisation'],
          properties: {
            nom: { type: 'string', minLength: 1, maxLength: 200 },
            email: { type: 'string', format: 'email', maxLength: 320 },
            mot_de_passe: { type: 'string', minLength: 12, maxLength: 200 },
            organisation: {
              type: 'object',
              required: ['nom', 'metier'],
              properties: {
                nom: { type: 'string', minLength: 1, maxLength: 200 },
                metier: { enum: METIERS },
                postes_prevus: { type: 'integer', minimum: 0, maximum: 10000 },
              },
            },
            // shortcut: scan_id is accepted and ignored until the free scan (#28) stores scans.
            scan_id: { type: ['string', 'null'] },
          },
        },
      },
    },
    async (req, reply) => {
      const b = req.body;
      const hache = await hacherMotDePasse(b.mot_de_passe);
      const c = await db.connect();
      let personneId: string;
      try {
        await c.query('BEGIN');
        const org = await c.query('INSERT INTO organisations (nom, metier, postes_prevus) VALUES ($1, $2, $3) RETURNING id', [b.organisation.nom, b.organisation.metier, b.organisation.postes_prevus ?? 0]);
        const p = await c.query(
          "INSERT INTO personnes (organisation_id, nom, email, role, mot_de_passe_hash) VALUES ($1, $2, $3, 'dirigeant', $4) RETURNING id",
          [org.rows[0].id, b.nom, b.email, hache],
        );
        personneId = p.rows[0].id;
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        if ((e as { code?: string }).code === '23505') return reply.code(409).send({ erreur: 'Email déjà utilisé' });
        throw e;
      } finally {
        c.release();
      }
      await envoyerCode(personneId, b.email);
      return reply.code(201).send({ personne_id: personneId });
    },
  );

  app.post<{ Body: { email: string; code: string } }>(
    '/v1/auth/verification',
    {
      config: { auth: 'public' },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'code'],
          properties: { email: { type: 'string', maxLength: 320 }, code: { type: 'string', pattern: '^[0-9]{6}$' } },
        },
      },
    },
    async (req, reply) => {
      const faux = { erreur: 'Code faux ou expiré' };
      // 5 tries per code: a 6-digit code cannot be guessed in time.
      const { rows } = await db.query(
        `UPDATE codes_verification cv SET essais = essais + 1 FROM personnes p
         WHERE p.id = cv.personne_id AND lower(p.email) = lower($1) AND cv.expire_le > now() AND cv.essais < 5
         RETURNING cv.personne_id, cv.code_hash`,
        [req.body.email],
      );
      const ligne = rows[0];
      if (!ligne || !timingSafeEqual(Buffer.from(ligne.code_hash), Buffer.from(sha256(req.body.code)))) return reply.code(400).send(faux);
      await db.query('DELETE FROM codes_verification WHERE personne_id = $1', [ligne.personne_id]);
      await db.query('UPDATE personnes SET email_verifie_le = coalesce(email_verifie_le, now()) WHERE id = $1', [ligne.personne_id]);
      return ouvrirSession(ligne.personne_id);
    },
  );

  app.post<{ Body: { email: string; mot_de_passe: string } }>(
    '/v1/auth/connexion',
    {
      config: { auth: 'public' },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'mot_de_passe'],
          properties: { email: { type: 'string', maxLength: 320 }, mot_de_passe: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (req, reply: FastifyReply) => {
      // 10 tries per email and 100 per address every 15 minutes: enough for typos, too few to guess.
      const parEmail = depasse(`connexion:${req.body.email.toLowerCase()}`, 10, QUINZE_MIN);
      const parAdresse = depasse(`connexion-ip:${req.ip}`, 100, QUINZE_MIN);
      if (parEmail || parAdresse) return reply.code(429).send(TROP_D_ESSAIS);
      const { rows } = await db.query(
        'SELECT id, organisation_id, email, mot_de_passe_hash, email_verifie_le, appareils_notification FROM personnes WHERE lower(email) = lower($1) AND mot_de_passe_hash IS NOT NULL AND partie_le IS NULL',
        [req.body.email],
      );
      const p = rows[0];
      const ok = await verifierMotDePasse(req.body.mot_de_passe, p?.mot_de_passe_hash ?? HACHE_LEURRE);
      if (!p || !ok) return reply.code(401).send(MAUVAIS_IDENTIFIANTS);
      if (!p.email_verifie_le) {
        await envoyerCode(p.id, p.email);
        return reply.code(403).send({ erreur: 'Email pas encore vérifié : un nouveau code vient de vous être envoyé' });
      }
      // First login, or no phone subscribed yet: nothing to confirm on.
      // shortcut: « C'est moi » stays off until the phone page can confirm (/connexion/{id}, Henri #11);
      // without it a subscribed person could never log in again. Set CONFIRMATION_TELEPHONE=1 once it ships.
      if (!p.appareils_notification.length || process.env.CONFIRMATION_TELEPHONE !== '1') return ouvrirSession(p.id);
      const d = await db.query('INSERT INTO demandes_connexion (personne_id, lieu) VALUES ($1, $2) RETURNING id, lieu', [p.id, lieu(req.headers['user-agent'])]);
      await notifierConnexion(p.id, p.organisation_id, d.rows[0].id);
      return { etat: 'en_attente', demande_id: d.rows[0].id, lieu: d.rows[0].lieu };
    },
  );

  // Polled every 2 seconds by the login page. The session is handed out once.
  app.get<{ Params: { demande_id: string } }>('/v1/auth/connexion/:demande_id', { config: { auth: 'public' }, schema: { params: demandeParams } }, async (req, reply) => {
    // Row lock: two polls racing on an accepted request cannot both get a session.
    const { rows } = await db.query(
      `WITH avant AS (SELECT id, etat, expire_le > now() AS valide, personne_id FROM demandes_connexion WHERE id = $1 FOR UPDATE)
       UPDATE demandes_connexion d SET etat = CASE WHEN a.etat = 'acceptee' AND a.valide THEN 'ouverte' ELSE d.etat END
       FROM avant a WHERE d.id = a.id RETURNING a.etat AS avant, a.valide, a.personne_id`,
      [req.params.demande_id],
    );
    const d = rows[0];
    if (!d || d.avant === 'ouverte') return reply.code(404).send({ erreur: 'Demande inconnue' });
    if (d.avant === 'refusee') return { etat: 'refusee' };
    if (!d.valide) return { etat: 'expiree' };
    if (d.avant === 'acceptee') return ouvrirSession(d.personne_id);
    return { etat: 'en_attente' };
  });

  // "C'est moi" touched on the phone, which holds a session of the same person.
  app.post<{ Params: { demande_id: string }; Body: { accepter?: boolean } }>(
    '/v1/auth/connexion/:demande_id/confirmer',
    { schema: { params: demandeParams, body: { type: ['object', 'null'], properties: { accepter: { type: 'boolean' } } } } },
    async (req, reply) => {
      const { rowCount } = await db.query(
        "UPDATE demandes_connexion SET etat = $3 WHERE id = $1 AND personne_id = $2 AND etat = 'en_attente' AND expire_le > now()",
        [req.params.demande_id, req.personne!.id, req.body?.accepter === false ? 'refusee' : 'acceptee'],
      );
      if (!rowCount) return reply.code(404).send({ erreur: 'Demande inconnue ou expirée' });
      return reply.code(204).send();
    },
  );

  app.post('/v1/auth/deconnexion', async (req, reply) => {
    const jeton = (req.headers.authorization ?? '').slice(7);
    await db.query('DELETE FROM sessions WHERE jeton_hash = $1', [sha256(jeton)]);
    return reply.code(204).send();
  });
}
