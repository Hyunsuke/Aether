import Fastify from 'fastify';
import cors from '@fastify/cors';
import { authenticate, canAccess, orgQuery, PERSONNE_COLS } from './auth.ts';
import { CONSOLE_URL, creerLienInstallation, postesRoutes } from './postes.ts';
import { envoyerEmail, invitationSalarie } from './emails.ts';
import { comptesRoutes } from './comptes.ts';
import { db } from './db.ts';

const ROLES = ['dirigeant', 'associe', 'prestataire', 'salarie'];

export function buildApp() {
  const app = Fastify({ logger: process.env.NODE_ENV === 'production' });
  // Bearer tokens, no cookies: reflecting the origin is safe.
  app.register(cors, { origin: true });
  app.decorateRequest('personne', null);
  app.decorateRequest('poste', null);
  app.addHook('preHandler', authenticate);
  app.setErrorHandler((err: { statusCode?: number; message: string }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    reply.code(status).send({ erreur: status >= 500 ? 'Erreur du service' : err.message });
  });

  app.get('/health', { config: { auth: 'public' } }, async () => ({ ok: true }));

  app.get('/v1/moi', async (req) => {
    const p = req.personne!;
    const { rows } = await db.query(
      `SELECT id, nom, metier, postes_prevus, disjoncteur_ouvert, demo FROM organisations
       WHERE id = $1 OR id IN (SELECT organisation_id FROM acces WHERE personne_id = $2) ORDER BY nom`,
      [p.organisation_id, p.id],
    );
    return { personne: p, organisations: rows };
  });

  app.get<{ Querystring: { organisation_id: string } }>('/v1/organisation/accueil', { schema: { querystring: orgQuery } }, async (req, reply) => {
    const orgId = req.query.organisation_id;
    if (!(await canAccess(req.personne!, orgId))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
    const [org, ias, semaine, postes, prestataire] = await Promise.all([
      db.query('SELECT postes_prevus, disjoncteur_ouvert FROM organisations WHERE id = $1', [orgId]),
      db.query(
        `SELECT i.id, i.poste_id, i.cle, i.nom, i.editeur, i.categorie, i.indices, i.statut, i.pourquoi, i.correction, i.controle, i.details_techniques, i.fournisseurs
         FROM ias i JOIN postes po ON po.id = i.poste_id
         WHERE po.organisation_id = $1 AND po.etat <> 'retire' AND i.statut = 'a_regarder' ORDER BY i.premiere_vue_le`,
        [orgId],
      ),
      db.query(
        `SELECT
           (SELECT count(*) FROM actions a JOIN postes po ON po.id = a.poste_id WHERE po.organisation_id = $1 AND a.cree_le > now() - interval '7 days')::int AS actions_verifiees,
           (SELECT count(*) FROM actions a JOIN postes po ON po.id = a.poste_id WHERE po.organisation_id = $1 AND a.cree_le > now() - interval '7 days' AND a.etat IN ('refusee', 'expiree'))::int AS actions_bloquees,
           (SELECT count(*) FROM alertes WHERE organisation_id = $1 AND envoyee_le > now() - interval '7 days')::int AS alertes_envoyees`,
        [orgId],
      ),
      // shortcut: "silencieux" uses 3 calendar days, the data model says 3 working days; refine with #34.
      db.query(
        `SELECT count(*)::int AS proteges FROM postes
         WHERE organisation_id = $1 AND etat IN ('actif', 'en_conge') AND dernier_signal_le > now() - interval '3 days'`,
        [orgId],
      ),
      db.query(
        `SELECT ${PERSONNE_COLS} FROM personnes p
         WHERE p.role = 'prestataire' AND (p.organisation_id = $1 OR p.id IN (SELECT personne_id FROM acces WHERE organisation_id = $1))
         ORDER BY p.cree_le LIMIT 1`,
        [orgId],
      ),
    ]);
    const n = ias.rowCount ?? 0;
    return {
      phrase: n ? `${n} chose${n > 1 ? 's' : ''} à regarder` : 'Tout est en ordre',
      a_regarder: ias.rows.map((ia) => ({
        ia,
        titre: ia.pourquoi,
        explication: ia.correction ?? '',
        detail_technique: ia.details_techniques.join(' · '),
        peut_corriger: ia.correction !== null,
      })),
      semaine: semaine.rows[0],
      postes: { proteges: postes.rows[0].proteges, prevus: org.rows[0].postes_prevus },
      prestataire: prestataire.rows[0] ?? null,
      disjoncteur_ouvert: org.rows[0].disjoncteur_ouvert,
    };
  });

  app.get<{ Querystring: { organisation_id: string } }>('/v1/personnes', { schema: { querystring: orgQuery } }, async (req, reply) => {
    if (!(await canAccess(req.personne!, req.query.organisation_id))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
    const { rows } = await db.query(`SELECT ${PERSONNE_COLS} FROM personnes p WHERE p.organisation_id = $1 ORDER BY p.nom`, [req.query.organisation_id]);
    return rows;
  });

  app.post<{ Querystring: { organisation_id: string }; Body: { nom: string; email: string; role: string } }>(
    '/v1/personnes',
    {
      schema: {
        querystring: orgQuery,
        body: {
          type: 'object',
          required: ['nom', 'email', 'role'],
          properties: {
            nom: { type: 'string', minLength: 1, maxLength: 200 },
            email: { type: 'string', format: 'email', maxLength: 320 },
            role: { enum: ROLES },
          },
        },
      },
    },
    async (req, reply) => {
      if (!(await canAccess(req.personne!, req.query.organisation_id))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
      try {
        const { rows } = await db.query(
          `INSERT INTO personnes AS p (organisation_id, nom, email, role) VALUES ($1, $2, $3, $4) RETURNING ${PERSONNE_COLS}, p.note_code`,
          [req.query.organisation_id, req.body.nom, req.body.email, req.body.role],
        );
        const { note_code, ...personne } = rows[0];
        // Employees get the install link and the information note; a failed email does not undo the addition.
        if (personne.role === 'salarie') {
          const org = (await db.query('SELECT nom FROM organisations WHERE id = $1', [personne.organisation_id])).rows[0];
          await envoyerEmail(invitationSalarie({
            a: personne.email,
            prenom: personne.nom.split(' ')[0],
            dirigeant: req.personne!.nom,
            organisation: org.nom,
            lienInstallation: (await creerLienInstallation(personne.organisation_id, req.personne!.id)).url,
            lienNote: `${CONSOLE_URL}/note?personne=${personne.id}&code=${note_code}`,
          }));
        }
        return reply.code(201).send(personne);
      } catch (e) {
        if ((e as { code?: string }).code === '23505') return reply.code(409).send({ erreur: 'Email déjà utilisé' });
        throw e;
      }
    },
  );

  app.post<{ Params: { personne_id: string }; Querystring: { code: string } }>(
    '/v1/personnes/:personne_id/note-lue',
    {
      config: { auth: 'public' },
      schema: {
        params: { type: 'object', properties: { personne_id: { type: 'string', format: 'uuid' } } },
        querystring: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } },
      },
    },
    async (req, reply) => {
      const { rowCount } = await db.query(
        'UPDATE personnes SET note_lue_le = coalesce(note_lue_le, now()) WHERE id = $1 AND note_code = $2',
        [req.params.personne_id, req.query.code],
      );
      if (!rowCount) return reply.code(404).send({ erreur: 'Lien inconnu' });
      return reply.code(204).send();
    },
  );

  comptesRoutes(app);
  postesRoutes(app);
  return app;
}
