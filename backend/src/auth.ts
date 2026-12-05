import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db } from './db.ts';

export type Personne = { id: string; organisation_id: string; nom: string; email: string; role: string; note_lue_le: Date | null };

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const PERSONNE_COLS = 'p.id, p.organisation_id, p.nom, p.email, p.role, p.note_lue_le';

declare module 'fastify' {
  interface FastifyRequest { personne: Personne | null }
  interface FastifyContextConfig { public?: boolean }
}

function bearer(req: FastifyRequest) {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

// Every route needs a person's session unless it is declared with config.public.
export async function requireSession(req: FastifyRequest, reply: FastifyReply) {
  req.personne = null;
  if (req.routeOptions.config.public) return;
  const jeton = bearer(req);
  if (jeton) {
    const { rows } = await db.query(
      `SELECT ${PERSONNE_COLS} FROM sessions s JOIN personnes p ON p.id = s.personne_id WHERE s.jeton_hash = $1 AND s.expire_le > now()`,
      [sha256(jeton)],
    );
    req.personne = rows[0] ?? null;
  }
  if (!req.personne) return reply.code(401).send({ erreur: 'Session manquante ou expirée' });
}

// Own organisation, or a client organisation granted to a provider through acces.
export async function canAccess(personne: Personne, organisationId: string) {
  if (personne.organisation_id === organisationId) return true;
  const { rowCount } = await db.query('SELECT 1 FROM acces WHERE personne_id = $1 AND organisation_id = $2', [personne.id, organisationId]);
  return rowCount === 1;
}
