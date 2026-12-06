import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db } from './db.ts';

export type Personne = { id: string; organisation_id: string; nom: string; email: string; role: string; note_lue_le: Date | null };

// Query string of every route scoped to one organisation.
export const orgQuery = {
  type: 'object',
  required: ['organisation_id'],
  properties: { organisation_id: { type: 'string', format: 'uuid' } },
} as const;

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const PERSONNE_COLS = 'p.id, p.organisation_id, p.nom, p.email, p.role, p.note_lue_le';

export type Poste = { id: string; organisation_id: string; nom: string };

declare module 'fastify' {
  interface FastifyRequest { personne: Personne | null; poste: Poste | null }
  // Default: a person's session. 'poste': a workstation token. 'public': no auth.
  interface FastifyContextConfig { auth?: 'public' | 'poste' }
}

function bearer(req: FastifyRequest) {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export async function authenticate(req: FastifyRequest, reply: FastifyReply) {
  req.personne = null;
  req.poste = null;
  const auth = req.routeOptions.config.auth;
  if (auth === 'public') return;
  const jeton = bearer(req);
  if (auth === 'poste') {
    if (jeton) {
      const { rows } = await db.query('SELECT id, organisation_id, nom, retire FROM postes WHERE jeton_hash = $1', [sha256(jeton)]);
      // Retired from the console (the Mac, or its person leaving the team): Aether lets go of this Mac.
      // 410, not 401: the app unhooks Claude Code and the hook lets every action through, instead of
      // refusing everything as it does for an unknown token.
      if (rows[0]?.retire) return reply.code(410).send({ erreur: 'Ce Mac a été retiré de l’entreprise : Aether ne contrôle plus ses IA.', code: 'poste_retire' });
      if (rows[0]) req.poste = { id: rows[0].id, organisation_id: rows[0].organisation_id, nom: rows[0].nom };
    }
    if (!req.poste) return reply.code(401).send({ erreur: 'Jeton de poste manquant ou inconnu' });
    return;
  }
  if (jeton) {
    const { rows } = await db.query(
      `SELECT ${PERSONNE_COLS} FROM sessions s JOIN personnes p ON p.id = s.personne_id WHERE s.jeton_hash = $1 AND s.expire_le > now() AND p.partie_le IS NULL`,
      [sha256(jeton)],
    );
    req.personne = rows[0] ?? null;
  }
  if (!req.personne) return reply.code(401).send({ erreur: 'Session manquante ou expirée' });
}

// May decide and change settings for the organisation: its leader or partner, or a provider
// allowed to decide (own organisation, or acces.peut_decider). Never an employee.
export async function peutDecider(personne: Personne, organisationId: string) {
  if (personne.role === 'salarie') return false;
  if (personne.organisation_id === organisationId) return true;
  const { rowCount } = await db.query('SELECT 1 FROM acces WHERE personne_id = $1 AND organisation_id = $2 AND peut_decider AND acceptee_le IS NOT NULL', [personne.id, organisationId]);
  return rowCount === 1;
}

// Own organisation, or a client organisation granted to a provider through acces (once accepted).
export async function canAccess(personne: Personne, organisationId: string) {
  if (personne.organisation_id === organisationId) return true;
  const { rowCount } = await db.query('SELECT 1 FROM acces WHERE personne_id = $1 AND organisation_id = $2 AND acceptee_le IS NOT NULL', [personne.id, organisationId]);
  return rowCount === 1;
}
