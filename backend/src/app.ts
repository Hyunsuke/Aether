import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { authenticate, canAccess, orgQuery, PERSONNE_COLS, peutDecider, sha256, type Personne } from './auth.ts';
import { actionsRoutes } from './actions.ts';
import { creerLienInstallation, postesDe, postesRoutes } from './postes.ts';
import { CONSOLE_URL } from './services.ts';
import { accesPrestataire, envoiPermis, envoyerEmail, invitationSalarie } from './emails.ts';
import { comptesRoutes } from './comptes.ts';
import { db } from './db.ts';
import { depasse, QUINZE_MIN, TROP_D_ESSAIS } from './limite.ts';

const ROLES = ['dirigeant', 'associe', 'prestataire', 'salarie'];

export function buildApp() {
  // Behind a proxy (Render, Cloudflare tunnel), TRUST_PROXY=1 makes req.ip the client's address,
  // which the rate limits count by. Without a proxy, leave it unset: the header could be forged.
  const app = Fastify({ logger: process.env.NODE_ENV === 'production', trustProxy: process.env.TRUST_PROXY === '1' });
  // Bearer tokens, no cookies: reflecting the origin is safe.
  app.register(cors, { origin: true });
  app.decorateRequest('personne', null);
  app.decorateRequest('poste', null);
  // ErreurDecision (Henri's modules) carries its HTTP code in statut.
  app.setErrorHandler((err: { statusCode?: number; statut?: number; message: string }, req, reply) => {
    const status = err.statut ?? err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    reply.code(status).send({ erreur: status >= 500 ? 'Erreur du service' : err.message });
  });

  // Every route: at most 1200 requests a minute per session or workstation token, or per address
  // without one. Well above a busy Mac (hooks, panel) and a console; it stops floods and scripts.
  // The stricter limits on login, enrolment and the note link stay in limite.ts.
  app.register(rateLimit, {
    max: process.env.NODE_ENV === 'test' ? 100_000 : 1200,
    timeWindow: '1 minute',
    keyGenerator: (req) => {
      const h = req.headers.authorization ?? '';
      return h.startsWith('Bearer ') ? `jeton:${sha256(h.slice(7))}` : `ip:${req.ip}`;
    },
    errorResponseBuilder: () => ({ statusCode: 429, message: 'Trop de requêtes : réessayez dans une minute.' }),
  });

  // The routes are registered after the rate limit (plugins load in order), in a child context.
  app.register(async (app) => {
    // Authentication runs after the rate limit (onRequest), so a flood never reaches the database.
    app.addHook('preHandler', authenticate);
    app.get('/health', { config: { auth: 'public' } }, async () => ({ ok: true }));

    app.get('/v1/moi', async (req) => {
      const p = req.personne!;
      const { rows } = await db.query(
        `SELECT id, nom, metier, postes_prevus, disjoncteur_ouvert, demo FROM organisations
         WHERE id = $1 OR id IN (SELECT organisation_id FROM acces WHERE personne_id = $2 AND acceptee_le IS NOT NULL) ORDER BY nom`,
        [p.organisation_id, p.id],
      );
      // Organisations that added this provider and wait for an answer.
      const invitations = await db.query(
        'SELECT o.id, o.nom FROM acces a JOIN organisations o ON o.id = a.organisation_id WHERE a.personne_id = $1 AND a.acceptee_le IS NULL ORDER BY o.nom',
        [p.id],
      );
      return { personne: p, organisations: rows, invitations: invitations.rows };
    });

    // A provider accepts or declines an organisation that added them by email.
    for (const choix of ['accepter', 'refuser'] as const) {
      app.post<{ Params: { organisation_id: string } }>(
        `/v1/moi/invitations/:organisation_id/${choix}`,
        { schema: { params: { type: 'object', properties: { organisation_id: { type: 'string', format: 'uuid' } } } } },
        async (req, reply) => {
          const r = choix === 'accepter'
            ? await db.query('UPDATE acces SET acceptee_le = now() WHERE personne_id = $1 AND organisation_id = $2 AND acceptee_le IS NULL', [req.personne!.id, req.params.organisation_id])
            : await db.query('DELETE FROM acces WHERE personne_id = $1 AND organisation_id = $2 AND acceptee_le IS NULL', [req.personne!.id, req.params.organisation_id]);
          return r.rowCount ? reply.code(204).send() : reply.code(404).send({ erreur: 'Invitation inconnue' });
        },
      );
    }


    app.get<{ Querystring: { organisation_id: string } }>('/v1/organisation/accueil', { schema: { querystring: orgQuery } }, async (req, reply) => {
      const orgId = req.query.organisation_id;
      if (!(await canAccess(req.personne!, orgId))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
      const [org, ias, semaine, postes, prestataire] = await Promise.all([
        db.query('SELECT postes_prevus, disjoncteur_ouvert FROM organisations WHERE id = $1', [orgId]),
        db.query(
          `SELECT i.id, i.poste_id, i.cle, i.nom, i.editeur, i.categorie, i.indices, i.statut, i.pourquoi, i.correction, i.controle, i.details_techniques, i.fournisseurs
           FROM ias i JOIN postes po ON po.id = i.poste_id
           WHERE po.organisation_id = $1 AND NOT po.retire AND i.statut = 'a_regarder' ORDER BY i.premiere_vue_le`,
          [orgId],
        ),
        db.query(
          `SELECT
             (SELECT count(*) FROM actions a JOIN postes po ON po.id = a.poste_id WHERE po.organisation_id = $1 AND a.cree_le > now() - interval '7 days')::int AS actions_verifiees,
             (SELECT count(*) FROM actions a JOIN postes po ON po.id = a.poste_id WHERE po.organisation_id = $1 AND a.cree_le > now() - interval '7 days' AND a.etat IN ('refusee', 'expiree'))::int AS actions_bloquees,
             (SELECT count(*) FROM alertes WHERE organisation_id = $1 AND envoyee_le > now() - interval '7 days')::int AS alertes_envoyees`,
          [orgId],
        ),
        postesDe(orgId),
        db.query(
          `SELECT ${PERSONNE_COLS} FROM personnes p
           WHERE p.role = 'prestataire' AND p.partie_le IS NULL AND (p.organisation_id = $1 OR p.id IN (SELECT personne_id FROM acces WHERE organisation_id = $1 AND acceptee_le IS NOT NULL))
           ORDER BY p.cree_le LIMIT 1`,
          [orgId],
        ),
      ]);
      const n = ias.rowCount ?? 0;
      // Technical details are for the provider only, as in GET /v1/ias (Romain, #22).
      const pourPrestataire = req.personne!.role === 'prestataire';
      return {
        phrase: n ? `${n} chose${n > 1 ? 's' : ''} à regarder` : 'Tout est en ordre',
        a_regarder: ias.rows.map((ia) => ({
          ia: { ...ia, details_techniques: pourPrestataire ? ia.details_techniques : [] },
          titre: ia.pourquoi,
          explication: ia.correction ?? '',
          detail_technique: pourPrestataire ? ia.details_techniques.join(' · ') : '',
          peut_corriger: ia.correction !== null,
        })),
        semaine: semaine.rows[0],
        postes: { proteges: postes.filter((p) => p.etat === 'actif' || p.etat === 'en_conge').length, prevus: org.rows[0].postes_prevus },
        prestataire: prestataire.rows[0] ?? null,
        disjoncteur_ouvert: org.rows[0].disjoncteur_ouvert,
      };
    });

    app.get<{ Querystring: { organisation_id: string } }>('/v1/personnes', { schema: { querystring: orgQuery } }, async (req, reply) => {
      if (!(await canAccess(req.personne!, req.query.organisation_id))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
      const { rows } = await db.query(`SELECT ${PERSONNE_COLS} FROM personnes p WHERE p.organisation_id = $1 AND p.partie_le IS NULL ORDER BY p.nom`, [req.query.organisation_id]);
      return rows;
    });

    // Employees get the install link and the information note. Returns whether the email left.
    async function inviterSalarie(personneId: string, par: Personne) {
      const p = (await db.query('SELECT p.id, p.organisation_id, p.nom, p.email, p.note_code, o.nom AS organisation, o.demo FROM personnes p JOIN organisations o ON o.id = p.organisation_id WHERE p.id = $1', [personneId])).rows[0];
      if (!envoiPermis(p.demo, p.email)) return false;
      return envoyerEmail(invitationSalarie({
        a: p.email,
        prenom: p.nom.split(' ')[0],
        dirigeant: par.nom,
        organisation: p.organisation,
        lienInstallation: (await creerLienInstallation(p.organisation_id, par.id)).url,
        lienNote: `${CONSOLE_URL}/note?personne=${p.id}&code=${p.note_code}`,
      }));
    }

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
        const orgId = req.query.organisation_id;
        if (!(await peutDecider(req.personne!, orgId))) return reply.code(403).send({ erreur: 'Seuls le dirigeant ou le prestataire peuvent ajouter quelqu’un.' });
        // A provider already registered elsewhere is invited, not duplicated (Romain, #23). They see and
        // decide for this organisation only after accepting; nothing about their own organisation is returned.
        if (req.body.role === 'prestataire') {
          const existant = (await db.query(`SELECT ${PERSONNE_COLS} FROM personnes p WHERE lower(p.email) = lower($1) AND p.role = 'prestataire' AND p.partie_le IS NULL`, [req.body.email])).rows[0];
          if (existant && existant.organisation_id !== orgId) {
            await db.query('INSERT INTO acces (personne_id, organisation_id, acceptee_le) VALUES ($1, $2, NULL) ON CONFLICT DO NOTHING', [existant.id, orgId]);
            const org = (await db.query('SELECT nom, demo FROM organisations WHERE id = $1', [orgId])).rows[0];
            const invitation_envoyee = envoiPermis(org.demo, existant.email) && (await envoyerEmail(accesPrestataire(existant.email, req.personne!.nom, org.nom, `${CONSOLE_URL}/invitations`)));
            return reply.code(201).send({ id: existant.id, nom: req.body.nom, email: req.body.email, role: 'prestataire', note_lue_le: null, invitation_envoyee });
          }
        }
        try {
          const { rows } = await db.query(
            `INSERT INTO personnes AS p (organisation_id, nom, email, role) VALUES ($1, $2, $3, $4) RETURNING ${PERSONNE_COLS}`,
            [orgId, req.body.nom, req.body.email, req.body.role],
          );
          const personne = rows[0];
          // A failed email does not undo the addition: the console shows invitation_envoyee and offers « Renvoyer ».
          const invitation_envoyee = personne.role === 'salarie' ? await inviterSalarie(personne.id, req.personne!) : false;
          return reply.code(201).send({ ...personne, invitation_envoyee });
        } catch (e) {
          if ((e as { code?: string }).code === '23505') return reply.code(409).send({ erreur: 'Email déjà utilisé' });
          throw e;
        }
      },
    );

    // « Renvoyer le lien » / « Renvoyer la note » for an employee already in the team: a fresh install link, same note code.
    app.post<{ Params: { personne_id: string } }>(
      '/v1/personnes/:personne_id/renvoyer',
      { schema: { params: { type: 'object', properties: { personne_id: { type: 'string', format: 'uuid' } } } } },
      async (req, reply) => {
        const p = (await db.query('SELECT organisation_id, role FROM personnes WHERE id = $1 AND partie_le IS NULL', [req.params.personne_id])).rows[0];
        if (!p || !(await canAccess(req.personne!, p.organisation_id))) return reply.code(404).send({ erreur: 'Personne inconnue' });
        if (!(await peutDecider(req.personne!, p.organisation_id))) return reply.code(403).send({ erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
        if (p.role !== 'salarie') return reply.code(409).send({ erreur: 'Seuls les salariés reçoivent la note et le lien d’installation.' });
        return { invitation_envoyee: await inviterSalarie(req.params.personne_id, req.personne!) };
      },
    );

    // Someone leaves (Romain, #35). Own people are kept for the history but lose sessions, login and
    // Macs (detached, history archived); a provider from another organisation just loses this access.
    // shortcut: open decisions already addressed to them keep their recipients; they expire as usual.
    app.post<{ Params: { personne_id: string }; Querystring: { organisation_id: string } }>(
      '/v1/personnes/:personne_id/depart',
      { schema: { querystring: orgQuery, params: { type: 'object', properties: { personne_id: { type: 'string', format: 'uuid' } } } } },
      async (req, reply) => {
        const orgId = req.query.organisation_id;
        const id = req.params.personne_id;
        if (!(await peutDecider(req.personne!, orgId))) return reply.code(403).send({ erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });
        if (id === req.personne!.id) return reply.code(409).send({ erreur: 'Vous ne pouvez pas vous retirer vous-même.' });
        const p = (await db.query('SELECT organisation_id, role FROM personnes WHERE id = $1 AND partie_le IS NULL', [id])).rows[0];
        if (!p) return reply.code(404).send({ erreur: 'Personne inconnue' });
        if (p.organisation_id !== orgId) {
          const r = await db.query('DELETE FROM acces WHERE personne_id = $1 AND organisation_id = $2', [id, orgId]);
          return r.rowCount ? reply.code(204).send() : reply.code(404).send({ erreur: 'Personne inconnue' });
        }
        const c = await db.connect();
        try {
          await c.query('BEGIN');
          // The organisation must keep a leader: lock its leaders while checking.
          const dirigeants = (await c.query("SELECT id FROM personnes WHERE organisation_id = $1 AND role = 'dirigeant' AND partie_le IS NULL FOR UPDATE", [orgId])).rows;
          if (p.role === 'dirigeant' && dirigeants.length <= 1) {
            await c.query('ROLLBACK');
            return reply.code(409).send({ erreur: 'L’organisation doit garder au moins un dirigeant.' });
          }
          await c.query('UPDATE personnes SET partie_le = now() WHERE id = $1', [id]);
          await c.query('DELETE FROM sessions WHERE personne_id = $1', [id]);
          // A provider of this company also stops being asked to decide for its clients.
          await c.query('DELETE FROM acces WHERE personne_id = $1', [id]);
          // Their Macs leave with them: retired, so Aether stops controlling their AIs there (410 to the app and hook).
          const macs = (await c.query('UPDATE postes SET personne_id = NULL, retire = true WHERE personne_id = $1 RETURNING id', [id])).rows.map((r) => r.id);
          await c.query('UPDATE actions SET archivee_le = now() WHERE poste_id = ANY($1) AND archivee_le IS NULL', [macs]);
          await c.query('COMMIT');
        } catch (err) {
          await c.query('ROLLBACK');
          throw err;
        } finally {
          c.release();
        }
        return reply.code(204).send();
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
        if (depasse(`note-lue:${req.ip}`, 60, QUINZE_MIN)) return reply.code(429).send(TROP_D_ESSAIS);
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
    actionsRoutes(app);
  });
  return app;
}
