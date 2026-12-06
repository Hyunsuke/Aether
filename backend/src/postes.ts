import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { canAccess, orgQuery, peutDecider, sha256, type Personne } from './auth.ts';
import { db } from './db.ts';
import { depasse, QUINZE_MIN, TROP_D_ESSAIS } from './limite.ts';
import type { EvenementPoste, PosteSuivi } from './decisions/cas-limites.ts';
import { cas, CONSOLE_URL } from './services.ts';

const AGENTS = ['claude-code', 'cursor', 'gemini-cli', 'codex'];
const COMMANDES = ['arreter_programme', 'corriger', 'retirer_ia', 'couper_tout', 'retablir'];
// No 0/O or 1/I/L: the code is read aloud and typed by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// "Cabinet Morel Expertise" -> "MOREL-7K2QX9AB": a readable prefix plus 8 random characters
// (31^8, about 850 billion codes: with the enrolment rate limit, not guessable in 7 days).
export function codeInstallation(nomOrganisation: string) {
  const mots = nomOrganisation.normalize('NFD').replace(/[^A-Za-z ]/g, '').toUpperCase().split(' ').filter((m) => m.length > 2);
  const prefixe = (mots.find((m) => !['CABINET', 'AGENCE', 'SOCIETE'].includes(m)) ?? mots[0] ?? 'AETHER').slice(0, 8);
  return `${prefixe}-${Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;
}

const POSTE_SELECT = `
  SELECT po.id, po.nom, po.systeme, po.version_agent, po.dernier_signal_le, po.agents_branches,
         to_char(po.en_conge_jusquau, 'YYYY-MM-DD') AS en_conge_jusquau, po.retire, po.aether_arrete_le,
         (po.protection_suspendue_le IS NOT NULL) AS protection_suspendue, po.protection_suspendue_le,
         CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object(
           'id', p.id, 'organisation_id', p.organisation_id, 'nom', p.nom, 'email', p.email, 'role', p.role, 'note_lue_le', p.note_lue_le
         ) END AS personne
  FROM postes po LEFT JOIN personnes p ON p.id = po.personne_id`;

// etat as the console shows it, computed by Henri's etatDuPoste (signal lost, 3 working days, congé…).
// shortcut: Europe/Paris for every organisation; pass reglages.fuseau once a client lives elsewhere.
function avecEtat(rows: Record<string, unknown>[]) {
  return rows.map(({ retire, aether_arrete_le, ...po }) => ({ ...po, etat: cas.etat({ ...po, retire, aether_arrete_le } as unknown as PosteSuivi) }));
}

export async function postesDe(organisationId: string) {
  return avecEtat((await db.query(`${POSTE_SELECT} WHERE po.organisation_id = $1 ORDER BY po.nom`, [organisationId])).rows);
}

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
           agents_branches = coalesce($4, agents_branches)
         WHERE id = $1`,
        [posteId, d.version_agent ?? null, d.systeme ?? null, Array.isArray(d.agents_branches) ? d.agents_branches.filter((a) => AGENTS.includes(a)) : null],
      );
      break;
    case 'poste.inventaire': {
      const ias = (d.ias ?? []) as IaInventaire[];
      if (!Array.isArray(ias)) throw new Error('ias must be a list');
      // The inventory replaces the previous one; the leader's choices win over the agent's proposal.
      // Kept even when missing from it: AIs found by ia.inconnue (editeur 'Inconnu', Henri) and any AI
      // the leader already judged, so a choice or an alert is never lost and never repeated.
      await c.query(
        `DELETE FROM ias WHERE poste_id = $1 AND NOT (cle = ANY($2))
           AND editeur <> 'Inconnu' AND validee_le IS NULL AND statut <> 'bloque'`,
        [posteId, ias.map((i) => i.cle)],
      );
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
      if (typeof d.cle !== 'string' || typeof d.nom !== 'string') throw new Error('cle and nom are required');
      break;
    case 'agent.arret':
      if (!['arret_utilisateur', 'mise_a_jour', 'extinction', 'erreur'].includes(d.raison as string)) throw new Error('unknown raison');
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
    // A link lets any Mac join the organisation: employees do not hand them out.
    if (!(await peutDecider(req.personne!, orgId))) return reply.code(403).send({ erreur: 'Seuls le dirigeant ou le prestataire peuvent créer un lien d’installation.' });
    return reply.code(201).send(await creerLienInstallation(orgId, req.personne!.id));
  });

  app.get<{ Querystring: { organisation_id: string } }>('/v1/postes', { schema: { querystring: orgQuery } }, async (req, reply) => {
    if (!(await canAccess(req.personne!, req.query.organisation_id))) return reply.code(403).send({ erreur: 'Organisation non accessible' });
    return postesDe(req.query.organisation_id);
  });

  const posteParams = { type: 'object', properties: { poste_id: { type: 'string', format: 'uuid' } } } as const;

  // Organisation of a workstation the session may see, or null.
  async function posteAccessible(personne: Personne, posteId: string) {
    const { rows } = await db.query('SELECT organisation_id FROM postes WHERE id = $1', [posteId]);
    return rows[0] && (await canAccess(personne, rows[0].organisation_id)) ? (rows[0].organisation_id as string) : null;
  }
  const seulDecideur = { erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' };

  app.patch<{ Params: { poste_id: string }; Body: { en_conge_jusquau?: string | null; personne_id?: string | null; retirer?: boolean; protection_suspendue?: boolean } }>(
    '/v1/postes/:poste_id',
    {
      schema: {
        params: posteParams,
        body: {
          type: 'object',
          properties: {
            en_conge_jusquau: { type: ['string', 'null'], format: 'date' },
            // null detaches the Mac from its user (departure) without assigning a new one.
            personne_id: { type: ['string', 'null'], format: 'uuid' },
            retirer: { type: 'boolean' },
            // Suspend or resume Aether on this Mac (leader or deciding provider only, like everything here).
            protection_suspendue: { type: 'boolean' },
          },
        },
      },
    },
    async (req, reply) => {
      const id = req.params.poste_id;
      const orgId = await posteAccessible(req.personne!, id);
      if (!orgId) return reply.code(404).send({ erreur: 'Poste inconnu' });
      if (!(await peutDecider(req.personne!, orgId))) return reply.code(403).send(seulDecideur);
      const b = req.body;
      if ('personne_id' in b) {
        if (b.personne_id !== null) {
          const ok = await db.query('SELECT 1 FROM personnes WHERE id = $1 AND organisation_id = $2 AND partie_le IS NULL', [b.personne_id, orgId]);
          if (!ok.rowCount) return reply.code(400).send({ erreur: 'Cette personne ne fait pas partie de l’organisation' });
        }
        // New user: the previous user's history is archived, not shown as theirs (kept with archives=true).
        const change = await db.query('UPDATE postes SET personne_id = $2 WHERE id = $1 AND personne_id IS DISTINCT FROM $2', [id, b.personne_id]);
        if (change.rowCount) await db.query('UPDATE actions SET archivee_le = now() WHERE poste_id = $1 AND archivee_le IS NULL', [id]);
      }
      // Henri's service checks the person may decide and pauses or resumes the alerts.
      if ('en_conge_jusquau' in b) await cas.mettreEnConge(id, req.personne!.id, b.en_conge_jusquau ?? null);
      if (b.protection_suspendue === true) {
        await db.query('UPDATE postes SET protection_suspendue_le = coalesce(protection_suspendue_le, now()), protection_suspendue_par = coalesce(protection_suspendue_par, $2) WHERE id = $1', [id, req.personne!.id]);
      } else if (b.protection_suspendue === false) {
        await db.query('UPDATE postes SET protection_suspendue_le = NULL, protection_suspendue_par = NULL WHERE id = $1', [id]);
      }
      // Retiring revokes the workstation token (see authenticate).
      if (b.retirer) await db.query('UPDATE postes SET retire = true WHERE id = $1', [id]);
      return avecEtat((await db.query(`${POSTE_SELECT} WHERE po.id = $1`, [id])).rows)[0];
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
      const orgId = await posteAccessible(req.personne!, req.params.poste_id);
      if (!orgId) return reply.code(404).send({ erreur: 'Poste inconnu' });
      if (!(await peutDecider(req.personne!, orgId))) return reply.code(403).send(seulDecideur);
      const { rows } = await db.query(
        `INSERT INTO commandes (poste_id, type, parametres, creee_par) VALUES ($1, $2, $3, $4) RETURNING ${COMMANDE_COLS}`,
        [req.params.poste_id, req.body.type, req.body.parametres ?? {}, req.personne!.id],
      );
      return reply.code(201).send(rows[0]);
    },
  );

  // Has the Mac applied it yet? The console polls this after « Corriger » or « La retirer ».
  app.get<{ Params: { poste_id: string; commande_id: string } }>(
    '/v1/postes/:poste_id/commandes/:commande_id',
    { schema: { params: { type: 'object', properties: { poste_id: { type: 'string', format: 'uuid' }, commande_id: { type: 'string', format: 'uuid' } } } } },
    async (req, reply) => {
      if (!(await posteAccessible(req.personne!, req.params.poste_id))) return reply.code(404).send({ erreur: 'Poste inconnu' });
      const { rows } = await db.query(
        `SELECT ${COMMANDE_COLS}, resultat, appliquee_le FROM commandes WHERE id = $1 AND poste_id = $2`,
        [req.params.commande_id, req.params.poste_id],
      );
      return rows[0] ?? reply.code(404).send({ erreur: 'Commande inconnue' });
    },
  );

  // ---------------------------------------------------------------- workstation side

  app.post<{ Body: { code_installation: string; nom: string; systeme: string; version_agent?: string; identifiant_materiel?: string } }>(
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
            // sha256 (hex) of « aether: » + the Mac's IOPlatformUUID: the same Mac always gets the same row.
            identifiant_materiel: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          },
        },
      },
    },
    async (req, reply) => {
      const b = req.body;
      // A whole team enrols from one office address: 30 tries per 15 minutes is plenty, and stops guessing codes.
      if (depasse(`enrolement:${req.ip}`, 30, QUINZE_MIN)) return reply.code(429).send(TROP_D_ESSAIS);
      const lien = await db.query('SELECT organisation_id FROM liens_installation WHERE code = $1 AND expire_le > now()', [b.code_installation.trim().toUpperCase()]);
      if (!lien.rowCount) return reply.code(404).send({ erreur: 'Code inconnu ou expiré' });
      // The token is shown once; only its hash is stored.
      const jeton = `poste_${randomBytes(32).toString('base64url')}`;
      const organisationId = lien.rows[0].organisation_id;
      // Already known in this organisation (reconnection, reinstall, retired then re-linked): same row, new token.
      // The old token stops working, so only the latest installation speaks for this Mac.
      if (b.identifiant_materiel) {
        const { rows } = await db.query(
          `UPDATE postes SET jeton_hash = $3, nom = $4, systeme = $5, version_agent = $6, retire = false, aether_arrete_le = NULL
            WHERE id = (SELECT id FROM postes WHERE organisation_id = $1 AND identifiant_materiel = $2
                         ORDER BY retire, dernier_signal_le DESC NULLS LAST LIMIT 1)
            RETURNING id`,
          [organisationId, b.identifiant_materiel, sha256(jeton), b.nom, b.systeme, b.version_agent ?? ''],
        );
        if (rows.length) return reply.code(201).send({ poste_id: rows[0].id, jeton });
      }
      const { rows } = await db.query(
        'INSERT INTO postes (organisation_id, nom, systeme, version_agent, jeton_hash, identifiant_materiel) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [organisationId, b.nom, b.systeme, b.version_agent ?? '', sha256(jeton), b.identifiant_materiel ?? null],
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
      const pourHenri: Evenement[] = [];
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
            if (e.type === 'poste.signal' || e.type === 'agent.arret' || e.type === 'ia.inconnue') pourHenri.push(e);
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
      // After COMMIT: Henri's edge cases (Aether arrêté, unknown AI) write and notify on their own connections.
      for (const e of pourHenri) {
        try {
          await cas.surEvenement(posteId, e as unknown as EvenementPoste);
        } catch (err) {
          req.log.error({ err, type: e.type }, 'edge case failed');
        }
      }
      return { recus, ignores };
    },
  );

  app.get('/v1/postes/moi/commandes', { config: { auth: 'poste' } }, async (req) => {
    const p = req.poste!;
    const [org, commandes] = await Promise.all([
      db.query('SELECT o.disjoncteur_ouvert, (po.protection_suspendue_le IS NOT NULL) AS protection_suspendue FROM organisations o JOIN postes po ON po.organisation_id = o.id WHERE po.id = $1', [p.id]),
      db.query(`SELECT ${COMMANDE_COLS} FROM commandes WHERE poste_id = $1 AND etat = 'en_attente' ORDER BY creee_le`, [p.id]),
    ]);
    return { disjoncteur_ouvert: org.rows[0].disjoncteur_ouvert, protection_suspendue: org.rows[0].protection_suspendue, commandes: commandes.rows };
  });
}
