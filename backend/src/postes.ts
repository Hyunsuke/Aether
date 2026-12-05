import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { canAccess, orgQuery, sha256, type Personne } from './auth.ts';
import { db } from './db.ts';

// Where employees open their install link (console page, #23).
export const CONSOLE_URL = process.env.CONSOLE_URL ?? 'http://localhost:5173';
const AGENTS = ['claude-code', 'cursor', 'gemini-cli', 'codex'];
const COMMANDES = ['arreter_programme', 'corriger', 'retirer_ia', 'couper_tout', 'retablir'];
// No 0/O or 1/I/L: the code is read aloud and typed by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// "Cabinet Morel Expertise" -> "MOREL-7K2QX9": a readable prefix plus 6 random characters.
export function codeInstallation(nomOrganisation: string) {
  const mots = nomOrganisation.normalize('NFD').replace(/[^A-Za-z ]/g, '').toUpperCase().split(' ').filter((m) => m.length > 2);
  const prefixe = (mots.find((m) => !['CABINET', 'AGENCE', 'SOCIETE'].includes(m)) ?? mots[0] ?? 'AETHER').slice(0, 8);
  return `${prefixe}-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;
}

// etat as the console shows it: eteint and silencieux are computed from the last signal.
// shortcut: 3 calendar days for silencieux, the data model says 3 working days; refine with #34.
const POSTE_SELECT = `
  SELECT po.id, po.nom, po.systeme, po.version_agent, po.dernier_signal_le, po.agents_branches,
         to_char(po.en_conge_jusquau, 'YYYY-MM-DD') AS en_conge_jusquau,
         CASE
           WHEN po.etat IN ('retire', 'aether_arrete') THEN po.etat
           WHEN po.etat = 'en_conge' AND (po.en_conge_jusquau IS NULL OR po.en_conge_jusquau >= current_date) THEN 'en_conge'
           WHEN po.dernier_signal_le < now() - interval '3 days' THEN 'silencieux'
           WHEN po.dernier_signal_le < now() - interval '45 minutes' THEN 'eteint'
           ELSE 'actif'
         END AS etat,
         CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object(
           'id', p.id, 'organisation_id', p.organisation_id, 'nom', p.nom, 'email', p.email, 'role', p.role, 'note_lue_le', p.note_lue_le
         ) END AS personne
  FROM postes po LEFT JOIN personnes p ON p.id = po.personne_id`;

const COMMANDE_COLS = 'id, type, parametres, etat, creee_le';

type Evenement = { id: string; type: string; emis_le: string; donnees: Record<string, unknown> };
type IaInventaire = {
  cle: string; nom: string; editeur?: string; categorie: string; indices?: number[]; statut_propose?: string;
  pourquoi?: string; correction?: string | null; controle: string; details_techniques?: string[]; fournisseurs?: string[];
};

// Applies one event to the workstation; throws on bad data (the caller rolls that event back).
async function appliquer(c: pg.PoolClient, posteId: string, e: Evenement) {
  const d = e.donnees;
  switch (e.type) {
    case 'poste.signal':
      await c.query(
        `UPDATE postes SET version_agent = coalesce($2, version_agent), systeme = coalesce($3, systeme),
           agents_branches = coalesce($4, agents_branches), etat = CASE WHEN etat = 'aether_arrete' THEN 'actif' ELSE etat END
         WHERE id = $1`,
        [posteId, d.version_agent ?? null, d.systeme ?? null, Array.isArray(d.agents_branches) ? d.agents_branches.filter((a) => AGENTS.includes(a)) : null],
      );
      break;
    case 'poste.inventaire': {
      const ias = (d.ias ?? []) as IaInventaire[];
      if (!Array.isArray(ias)) throw new Error('ias must be a list');
      // The inventory replaces the previous one; the leader's choices win over the agent's proposal.
      await c.query('DELETE FROM ias WHERE poste_id = $1 AND NOT (cle = ANY($2))', [posteId, ias.map((i) => i.cle)]);
      for (const i of ias) {
        await c.query(
          `INSERT INTO ias (poste_id, cle, nom, editeur, categorie, indices, statut, pourquoi, correction, controle, details_techniques, fournisseurs)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (poste_id, cle) DO UPDATE SET
             nom = excluded.nom, editeur = excluded.editeur, categorie = excluded.categorie, indices = excluded.indices,
             pourquoi = excluded.pourquoi, correction = excluded.correction, controle = excluded.controle,
             details_techniques = excluded.details_techniques, fournisseurs = excluded.fournisseurs, derniere_vue_le = now(),
             statut = CASE WHEN ias.statut = 'bloque' THEN 'bloque' WHEN ias.validee_le IS NOT NULL THEN 'ok' ELSE excluded.statut END`,
          [posteId, i.cle, i.nom, i.editeur ?? '', i.categorie, i.indices ?? [], i.statut_propose ?? 'a_regarder', i.pourquoi ?? '',
            i.correction ?? null, i.controle, i.details_techniques ?? [], i.fournisseurs ?? []],
        );
      }
      break;
    }
    case 'ia.inconnue':
      // shortcut: the leader's alert for an unknown AI is sent by Henri's notifications (#34).
      await c.query(
        `INSERT INTO ias (poste_id, cle, nom, editeur, categorie, indices, statut, pourquoi, controle, details_techniques)
         VALUES ($1, $2, $3, 'Inconnu', 'programme_inconnu', $4, 'a_regarder', 'Un programme inconnu parle à une IA', 'detection_seule', $5)
         ON CONFLICT (poste_id, cle) DO UPDATE SET derniere_vue_le = now(), details_techniques = excluded.details_techniques`,
        [posteId, d.cle, d.nom, d.indices ?? [], d.details_techniques ?? []],
      );
      break;
    case 'agent.arret':
      // Updates and shutdowns are expected; any other stop means Aether no longer protects this Mac.
      if (d.raison === 'arret_utilisateur' || d.raison === 'erreur') {
        await c.query("UPDATE postes SET etat = 'aether_arrete' WHERE id = $1 AND etat <> 'retire'", [posteId]);
      }
      break;
    case 'commande.resultat':
      await c.query(
        `UPDATE commandes SET etat = $3, resultat = $4, appliquee_le = now() WHERE id::text = $2 AND poste_id = $1 AND etat = 'en_attente'`,
        [posteId, d.commande_id, d.etat === 'appliquee' ? 'appliquee' : 'echec', typeof d.resultat === 'string' ? d.resultat.slice(0, 500) : null],
      );
      break;
  }
}

// A 7-day install code for the organisation and the link employees open.
export async function creerLienInstallation(organisationId: string, parId: string) {
  const { nom } = (await db.query('SELECT nom FROM organisations WHERE id = $1', [organisationId])).rows[0];
  const { rows } = await db.query(
    'INSERT INTO liens_installation (code, organisation_id, cree_par) VALUES ($1, $2, $3) RETURNING code, expire_le',
    [codeInstallation(nom), organisationId, parId],
  );
  return { code_installation: rows[0].code as string, url: `${CONSOLE_URL}/installer?code=${encodeURIComponent(rows[0].code)}`, expire_le: rows[0].expire_le };
}

export function postesRoutes(app: FastifyInstance) {
  // ---------------------------------------------------------------- console side

  app.post<{ Querystring: { organisation_id: string } }>('/v1/postes/liens-installation', { schema: { querystring: orgQuery } }, async (req, reply) => {
    const orgId = req.query.organisation_id;
    if (!(await canAccess(req.personne!, orgId))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
    return reply.code(201).send(await creerLienInstallation(orgId, req.personne!.id));
  });

  app.get<{ Querystring: { organisation_id: string } }>('/v1/postes', { schema: { querystring: orgQuery } }, async (req, reply) => {
    if (!(await canAccess(req.personne!, req.query.organisation_id))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
    return (await db.query(`${POSTE_SELECT} WHERE po.organisation_id = $1 ORDER BY po.nom`, [req.query.organisation_id])).rows;
  });

  const posteParams = { type: 'object', properties: { poste_id: { type: 'string', format: 'uuid' } } } as const;

  // Organisation of a workstation the session may act on, or null.
  async function posteAccessible(personne: Personne, posteId: string) {
    const { rows } = await db.query('SELECT organisation_id FROM postes WHERE id = $1', [posteId]);
    return rows[0] && (await canAccess(personne, rows[0].organisation_id)) ? (rows[0].organisation_id as string) : null;
  }

  app.patch<{ Params: { poste_id: string }; Body: { en_conge_jusquau?: string | null; personne_id?: string; retirer?: boolean } }>(
    '/v1/postes/:poste_id',
    {
      schema: {
        params: posteParams,
        body: {
          type: 'object',
          properties: {
            en_conge_jusquau: { type: ['string', 'null'], format: 'date' },
            personne_id: { type: 'string', format: 'uuid' },
            retirer: { type: 'boolean' },
          },
        },
      },
    },
    async (req, reply) => {
      const id = req.params.poste_id;
      const orgId = await posteAccessible(req.personne!, id);
      if (!orgId) return reply.code(404).send({ erreur: 'Poste inconnu' });
      const b = req.body;
      if (b.personne_id) {
        const ok = await db.query('SELECT 1 FROM personnes WHERE id = $1 AND organisation_id = $2', [b.personne_id, orgId]);
        if (!ok.rowCount) return reply.code(400).send({ erreur: 'Cette personne ne fait pas partie de l’organisation' });
        await db.query('UPDATE postes SET personne_id = $2 WHERE id = $1', [id, b.personne_id]);
      }
      if ('en_conge_jusquau' in b) {
        await db.query(
          `UPDATE postes SET en_conge_jusquau = $2, etat = CASE WHEN $2::date IS NULL THEN 'actif' ELSE 'en_conge' END WHERE id = $1 AND etat <> 'retire'`,
          [id, b.en_conge_jusquau],
        );
      }
      // Retiring revokes the workstation token (see authenticate).
      if (b.retirer) await db.query("UPDATE postes SET etat = 'retire' WHERE id = $1", [id]);
      return (await db.query(`${POSTE_SELECT} WHERE po.id = $1`, [id])).rows[0];
    },
  );

  app.post<{ Params: { poste_id: string }; Body: { type: string; parametres?: object } }>(
    '/v1/postes/:poste_id/commandes',
    {
      schema: {
        params: posteParams,
        body: {
          type: 'object',
          required: ['type'],
          properties: { type: { enum: COMMANDES }, parametres: { type: 'object', additionalProperties: true } },
        },
      },
    },
    async (req, reply) => {
      if (!(await posteAccessible(req.personne!, req.params.poste_id))) return reply.code(404).send({ erreur: 'Poste inconnu' });
      const { rows } = await db.query(
        `INSERT INTO commandes (poste_id, type, parametres, creee_par) VALUES ($1, $2, $3, $4) RETURNING ${COMMANDE_COLS}`,
        [req.params.poste_id, req.body.type, req.body.parametres ?? {}, req.personne!.id],
      );
      return reply.code(201).send(rows[0]);
    },
  );

  // ---------------------------------------------------------------- workstation side

  app.post<{ Body: { code_installation: string; nom: string; systeme: string; version_agent?: string } }>(
    '/v1/postes/enrolement',
    {
      config: { auth: 'public' },
      schema: {
        body: {
          type: 'object',
          required: ['code_installation', 'nom', 'systeme'],
          properties: {
            code_installation: { type: 'string', maxLength: 40 },
            nom: { type: 'string', minLength: 1, maxLength: 200 },
            systeme: { type: 'string', maxLength: 100 },
            version_agent: { type: 'string', maxLength: 50 },
          },
        },
      },
    },
    async (req, reply) => {
      const b = req.body;
      const lien = await db.query('SELECT organisation_id FROM liens_installation WHERE code = $1 AND expire_le > now()', [b.code_installation.trim().toUpperCase()]);
      if (!lien.rowCount) return reply.code(404).send({ erreur: 'Code inconnu ou expiré' });
      // The token is shown once; only its hash is stored.
      const jeton = `poste_${randomBytes(32).toString('base64url')}`;
      const { rows } = await db.query(
        'INSERT INTO postes (organisation_id, nom, systeme, version_agent, jeton_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [lien.rows[0].organisation_id, b.nom, b.systeme, b.version_agent ?? '', sha256(jeton)],
      );
      return reply.code(201).send({ poste_id: rows[0].id, jeton });
    },
  );

  app.post<{ Body: { evenements: Evenement[] } }>(
    '/v1/evenements',
    {
      config: { auth: 'poste' },
      schema: {
        body: {
          type: 'object',
          required: ['evenements'],
          properties: {
            evenements: {
              type: 'array',
              maxItems: 100,
              items: {
                type: 'object',
                required: ['id', 'type', 'version', 'emis_le', 'donnees'],
                properties: {
                  id: { type: 'string', minLength: 1, maxLength: 100 },
                  type: { enum: ['poste.signal', 'poste.inventaire', 'ia.inconnue', 'agent.arret', 'commande.resultat'] },
                  version: { const: 1 },
                  emis_le: { type: 'string', format: 'date-time' },
                  donnees: { type: 'object' },
                },
              },
            },
          },
        },
      },
    },
    async (req) => {
      const posteId = req.poste!.id;
      let recus = 0, ignores = 0;
      const c = await db.connect();
      try {
        await c.query('BEGIN');
        for (const e of req.body.evenements) {
          await c.query('SAVEPOINT evenement');
          try {
            const neuf = await c.query(
              'INSERT INTO evenements (poste_id, id, type, emis_le, donnees) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
              [posteId, e.id, e.type, e.emis_le, e.donnees],
            );
            if (!neuf.rowCount) { ignores++; continue; }
            await appliquer(c, posteId, e);
            recus++;
          } catch (err) {
            // A malformed event is dropped so the rest of the batch still lands; replaying it would fail the same way.
            await c.query('ROLLBACK TO SAVEPOINT evenement');
            req.log.warn({ err, type: e.type }, 'event rejected');
            ignores++;
          }
        }
        // Any event proves the workstation is alive: it doubles as the heartbeat.
        await c.query('UPDATE postes SET dernier_signal_le = now() WHERE id = $1', [posteId]);
        await c.query('COMMIT');
      } catch (err) {
        await c.query('ROLLBACK');
        throw err;
      } finally {
        c.release();
      }
      return { recus, ignores };
    },
  );

  app.get('/v1/postes/moi/commandes', { config: { auth: 'poste' } }, async (req) => {
    const p = req.poste!;
    const [org, commandes] = await Promise.all([
      db.query('SELECT disjoncteur_ouvert FROM organisations WHERE id = $1', [p.organisation_id]),
      db.query(`SELECT ${COMMANDE_COLS} FROM commandes WHERE poste_id = $1 AND etat = 'en_attente' ORDER BY creee_le`, [p.id]),
    ]);
    return { disjoncteur_ouvert: org.rows[0].disjoncteur_ouvert, commandes: commandes.rows };
  });
}
