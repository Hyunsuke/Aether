// Routes over Henri's decision circuit and edge cases: actions, decisions, IA, réglages, règles,
// « Tout couper » and phone notifications. Role checks live in his modules (ErreurDecision.statut)
// or in peutDecider for what only the service does.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { canAccess, orgQuery, peutDecider, type Personne } from './auth.ts';
import { db } from './db.ts';
import type { IaTrouvee } from './decisions/cas-limites.ts';
import type { Decision } from './decisions/types.ts';
import { reinitialiserDemo } from './demo.ts';
import { REGLES } from './rules/catalogue.ts';
import { cas, circuit, clePubliqueVapid, magasin } from './services.ts';

const uuid = { type: 'string', format: 'uuid' } as const;
const PAGE = 50;

// Web Push services of Chrome/Android, Safari/iOS, Firefox and Edge. Anything else is refused, so a
// subscription cannot make the service call an internal address (SSRF).
const SERVICES_PUSH = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function serviceDePush(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && u.port === '' && SERVICES_PUSH.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

const refuse = (reply: FastifyReply) => reply.code(403).send({ erreur: 'Organisation non accessible' });
const seulDecideur = (reply: FastifyReply) => reply.code(403).send({ erreur: 'Seuls le dirigeant ou le prestataire peuvent le faire.' });

// Decision as the contract shows it: poste {id, nom} instead of internal fields.
async function versApi(decisions: Decision[]) {
  const ids = [...new Set(decisions.map((d) => d.poste_id))];
  const noms = new Map((await db.query('SELECT id, nom FROM postes WHERE id = ANY($1)', [ids])).rows.map((r) => [r.id, r.nom]));
  return decisions.map(({ empreinte, relance_utilisee_le, notification_reportee_a, notifiee_le, rappel_envoye_le, ...d }) => ({
    ...d,
    poste: { id: d.poste_id, nom: noms.get(d.poste_id) ?? '' },
  }));
}

// IA as the contract shows it; technical details are for the provider only.
function iaApi(ia: IaTrouvee, personne: Personne) {
  const { id, poste_id, cle, nom, editeur, categorie, indices, statut, pourquoi, correction, controle, details_techniques, fournisseurs } = ia;
  return {
    id, poste_id, cle, nom, editeur, categorie, indices, statut, pourquoi, correction, controle, fournisseurs,
    details_techniques: personne.role === 'prestataire' ? details_techniques : [],
  };
}

async function organisationDeLIa(iaId: string) {
  return (await magasin.ia(iaId))?.organisation_id ?? null;
}

export function actionsRoutes(app: FastifyInstance) {
  // ---------------------------------------------------------------- workstation side (hooks, panel)

  app.post<{ Body: Parameters<typeof circuit.verifierAction>[1] }>(
    '/v1/actions',
    {
      config: { auth: 'poste' },
      schema: {
        body: {
          type: 'object',
          required: ['agent', 'dossier', 'outil', 'type', 'envoye_le'],
          properties: {
            // Any key: an unknown AI with hooks goes through the cautious mode.
            agent: { type: 'string', minLength: 1, maxLength: 100 },
            session_id: { type: ['string', 'null'], maxLength: 200 },
            dossier: { type: 'string', maxLength: 1000 },
            outil: { type: 'string', maxLength: 200 },
            type: { enum: ['commande', 'lecture', 'ecriture', 'web', 'outil_mcp', 'sous_agent', 'autre'] },
            commande: { type: ['string', 'null'], maxLength: 20000 },
            chemin: { type: ['string', 'null'], maxLength: 2000 },
            url: { type: ['string', 'null'], maxLength: 2000 },
            outil_mcp: {
              type: ['object', 'null'],
              properties: { serveur: { type: 'string', maxLength: 200 }, outil: { type: 'string', maxLength: 200 } },
            },
            envoye_le: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
    async (req) => {
      const posteId = req.poste!.id;
      // Aether suspended on this Mac by the leader: the action goes through unchecked and unrecorded.
      // The circuit breaker still wins: an open breaker stops every Mac, suspended or not.
      const suspendu = (await db.query(
        'SELECT (po.protection_suspendue_le IS NOT NULL) AND NOT o.disjoncteur_ouvert AS libre FROM postes po JOIN organisations o ON o.id = po.organisation_id WHERE po.id = $1',
        [posteId],
      )).rows[0]?.libre;
      if (suspendu) {
        return { action_id: randomUUID(), etat: 'autorisee', verdict: 'ok', raison: 'Aether est suspendu sur ce poste par le dirigeant.', decision_id: null, relancer_apres_accord: false };
      }
      const mode_prudent = await cas.modePrudent(posteId, req.body.agent);
      return circuit.verifierAction(posteId, req.body, { mode_prudent });
    },
  );

  app.get<{ Params: { action_id: string }; Querystring: { timeout?: number } }>(
    '/v1/actions/:action_id/attente',
    {
      config: { auth: 'poste' },
      schema: {
        params: { type: 'object', properties: { action_id: uuid } },
        querystring: { type: 'object', properties: { timeout: { type: 'integer', minimum: 0, maximum: 25, default: 20 } } },
      },
    },
    async (req) => circuit.attendre(req.params.action_id, req.poste!.id, req.query.timeout),
  );

  app.get('/v1/postes/moi/demandes', { config: { auth: 'poste' } }, async (req) => circuit.demandesDuPoste(req.poste!.id));

  app.post<{ Params: { decision_id: string }; Body: { mot: string } }>(
    '/v1/decisions/:decision_id/mot',
    {
      config: { auth: 'poste' },
      schema: {
        params: { type: 'object', properties: { decision_id: uuid } },
        body: { type: 'object', required: ['mot'], properties: { mot: { type: 'string', maxLength: 280 } } },
      },
    },
    async (req, reply) => {
      await circuit.motDuSalarie(req.params.decision_id, req.poste!.id, req.body.mot);
      return reply.code(204).send();
    },
  );

  // ---------------------------------------------------------------- history

  app.get<{ Querystring: { organisation_id: string; filtre?: string; poste_id?: string; apres?: string; archives?: boolean } }>(
    '/v1/actions',
    {
      schema: {
        querystring: {
          type: 'object',
          required: ['organisation_id'],
          properties: {
            organisation_id: uuid,
            filtre: { enum: ['tout', 'retenues', 'bloquees', 'autorisees'] },
            poste_id: uuid,
            apres: uuid,
            // History of a workstation's previous user, archived when it changed hands.
            archives: { type: 'boolean', default: false },
          },
        },
      },
    },
    async (req, reply) => {
      const q = req.query;
      if (!(await canAccess(req.personne!, q.organisation_id))) return refuse(reply);
      // An unknown cursor (deleted by a demo reset, other organisation) is an error, not an empty page.
      if (q.apres) {
        const curseur = await db.query('SELECT 1 FROM actions a JOIN postes po ON po.id = a.poste_id WHERE a.id = $1 AND po.organisation_id = $2', [q.apres, q.organisation_id]);
        if (!curseur.rowCount) return reply.code(400).send({ erreur: 'Curseur de pagination inconnu' });
      }
      const filtres: Record<string, string> = {
        retenues: "a.verdict = 'a_regarder'",
        bloquees: "a.etat IN ('refusee', 'expiree')",
        autorisees: "a.etat = 'autorisee'",
      };
      const { rows } = await db.query(
        `SELECT a.id, json_build_object('id', po.id, 'nom', po.nom) AS poste, a.agent, a.type, a.resume, a.destination,
                a.regle_cle AS regle, a.verdict, a.etat, a.cree_le, a.archivee_le IS NOT NULL AS archivee, d.id AS decision_id
         FROM actions a JOIN postes po ON po.id = a.poste_id LEFT JOIN decisions d ON d.action_id = a.id
         WHERE po.organisation_id = $1
           AND ($2::uuid IS NULL OR a.poste_id = $2)
           AND ($4 OR a.archivee_le IS NULL)
           AND ($3::uuid IS NULL OR (a.cree_le, a.id) < (SELECT cree_le, id FROM actions WHERE id = $3))
           ${filtres[q.filtre ?? ''] ? `AND ${filtres[q.filtre!]}` : ''}
         ORDER BY a.cree_le DESC, a.id DESC LIMIT ${PAGE + 1}`,
        [q.organisation_id, q.poste_id ?? null, q.apres ?? null, q.archives ?? false],
      );
      const page = rows.slice(0, PAGE);
      const decisions = await versApi(
        (await Promise.all(page.filter((r) => r.decision_id).map((r) => magasin.decision(r.decision_id)))).filter((d): d is Decision => !!d),
      );
      const prestataire = req.personne!.role === 'prestataire';
      return {
        actions: page.map(({ decision_id, resume, ...a }) => ({
          ...a,
          // The agent's raw summary (paths, commands) is for the provider; the leader reads the decision's question.
          ...(prestataire ? { resume } : {}),
          decision: decisions.find((d) => d.id === decision_id) ?? null,
        })),
        suivant: rows.length > PAGE ? page.at(-1)!.id : null,
      };
    },
  );

  // ---------------------------------------------------------------- decisions (phone, console)

  app.get<{ Querystring: { organisation_id: string; etat?: 'en_attente' | 'recentes' } }>(
    '/v1/decisions',
    {
      schema: {
        querystring: { type: 'object', required: ['organisation_id'], properties: { organisation_id: uuid, etat: { enum: ['en_attente', 'recentes'] } } },
      },
    },
    async (req, reply) => {
      if (!(await canAccess(req.personne!, req.query.organisation_id))) return refuse(reply);
      return versApi(await circuit.decisionsPour(req.query.organisation_id, req.personne!.id, req.query.etat));
    },
  );

  const decisionParams = { type: 'object', properties: { decision_id: uuid } } as const;

  app.post<{ Params: { decision_id: string }; Body: { resultat: 'autorisee' | 'refusee'; via: 'telephone' | 'console' } }>(
    '/v1/decisions/:decision_id',
    {
      schema: {
        params: decisionParams,
        body: {
          type: 'object',
          required: ['resultat', 'via'],
          properties: { resultat: { enum: ['autorisee', 'refusee'] }, via: { enum: ['telephone', 'console'] } },
        },
      },
    },
    async (req) => (await versApi([await circuit.decider(req.params.decision_id, req.personne!.id, req.body.resultat, req.body.via)]))[0],
  );

  app.post<{ Params: { decision_id: string }; Body: { resultat: 'autorisee' | 'refusee' } }>(
    '/v1/decisions/:decision_id/revenir',
    {
      schema: {
        params: decisionParams,
        body: { type: 'object', required: ['resultat'], properties: { resultat: { enum: ['autorisee', 'refusee'] } } },
      },
    },
    async (req) => (await versApi([await circuit.revenir(req.params.decision_id, req.personne!.id, req.body.resultat)]))[0],
  );

  // ---------------------------------------------------------------- « Tout couper »

  app.post<{ Querystring: { organisation_id: string }; Body: { ouvert: boolean } }>(
    '/v1/organisation/disjoncteur',
    { schema: { querystring: orgQuery, body: { type: 'object', required: ['ouvert'], properties: { ouvert: { type: 'boolean' } } } } },
    async (req, reply) => {
      const orgId = req.query.organisation_id;
      if (!(await peutDecider(req.personne!, orgId))) return seulDecideur(reply);
      const { ouvert } = req.body;
      await db.query('UPDATE organisations SET disjoncteur_ouvert = $2 WHERE id = $1', [orgId, ouvert]);
      // Agents without hooks are stopped by the Mac agent itself.
      await db.query(
        `INSERT INTO commandes (poste_id, type, creee_par) SELECT id, $2, $3 FROM postes WHERE organisation_id = $1 AND NOT retire`,
        [orgId, ouvert ? 'couper_tout' : 'retablir', req.personne!.id],
      );
      if (ouvert) await circuit.couperTout(orgId, req.personne!.id);
      return { disjoncteur_ouvert: ouvert };
    },
  );

  // ---------------------------------------------------------------- IA

  app.get<{ Querystring: { organisation_id: string; statut?: string } }>(
    '/v1/ias',
    {
      schema: {
        querystring: { type: 'object', required: ['organisation_id'], properties: { organisation_id: uuid, statut: { enum: ['ok', 'a_regarder', 'bloque'] } } },
      },
    },
    async (req, reply) => {
      if (!(await canAccess(req.personne!, req.query.organisation_id))) return refuse(reply);
      const ias = await magasin.iasDeLOrganisation(req.query.organisation_id);
      return ias.filter((i) => !req.query.statut || i.statut === req.query.statut).map((i) => iaApi(i, req.personne!));
    },
  );

  const iaParams = { type: 'object', properties: { ia_id: uuid } } as const;
  // 404 rather than 403 for an AI of an organisation the session cannot see.
  async function iaVisible(personne: Personne, iaId: string) {
    const org = await organisationDeLIa(iaId);
    return org && (await canAccess(personne, org)) ? org : null;
  }

  app.post<{ Params: { ia_id: string } }>('/v1/ias/:ia_id/valider', { schema: { params: iaParams } }, async (req, reply) => {
    if (!(await iaVisible(req.personne!, req.params.ia_id))) return reply.code(404).send({ erreur: 'IA inconnue.' });
    return iaApi(await cas.garderIa(req.params.ia_id, req.personne!.id), req.personne!);
  });

  app.post<{ Params: { ia_id: string } }>('/v1/ias/:ia_id/retirer', { schema: { params: iaParams } }, async (req, reply) => {
    if (!(await iaVisible(req.personne!, req.params.ia_id))) return reply.code(404).send({ erreur: 'IA inconnue.' });
    const ia = (await magasin.ia(req.params.ia_id))!;
    const commandes = await cas.retirerIa(ia.id, req.personne!.id);
    // Henri sends one command per workstation running it; the contract returns the one for this AI's workstation.
    const commande = commandes.find((c) => c.poste_id === ia.poste_id) ?? commandes[0];
    if (!commande) return reply.code(409).send({ erreur: 'Cette IA est déjà retirée.' });
    const { id, type, parametres, etat, creee_le } = commande;
    return reply.code(201).send({ id, type, parametres, etat, creee_le });
  });

  app.post<{ Params: { ia_id: string } }>('/v1/ias/:ia_id/corriger', { schema: { params: iaParams } }, async (req, reply) => {
    const org = await iaVisible(req.personne!, req.params.ia_id);
    if (!org) return reply.code(404).send({ erreur: 'IA inconnue.' });
    if (!(await peutDecider(req.personne!, org))) return seulDecideur(reply);
    const ia = (await magasin.ia(req.params.ia_id))!;
    if (ia.correction === null) return reply.code(409).send({ erreur: 'Aether ne sait pas corriger celle-ci.' });
    const { rows } = await db.query(
      `INSERT INTO commandes (poste_id, type, parametres, creee_par) VALUES ($1, 'corriger', $2, $3) RETURNING id, type, parametres, etat, creee_le`,
      // The correction to apply travels with the command, as in docs/data-model.md.
      [ia.poste_id, { ia_cle: ia.cle, correction: ia.correction }, req.personne!.id],
    );
    return reply.code(201).send(rows[0]);
  });

  // ---------------------------------------------------------------- réglages and règles

  const heure = { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' } as const;
  const REGLES_REGLABLES = REGLES.filter((r) => r.reglable).map((r) => r.cle);

  async function lireReglages(orgId: string) {
    const { fuseau, ...r } = await magasin.reglages(orgId);
    const dest = (await db.query('SELECT destinataires_rapport FROM reglages WHERE organisation_id = $1', [orgId])).rows[0];
    return { ...r, destinataires_rapport: dest?.destinataires_rapport ?? [] };
  }

  app.get<{ Querystring: { organisation_id: string } }>('/v1/reglages', { schema: { querystring: orgQuery } }, async (req, reply) => {
    if (!(await canAccess(req.personne!, req.query.organisation_id))) return refuse(reply);
    return lireReglages(req.query.organisation_id);
  });

  type Reglages = Awaited<ReturnType<typeof lireReglages>>;
  app.put<{ Querystring: { organisation_id: string }; Body: Reglages }>(
    '/v1/reglages',
    {
      schema: {
        querystring: orgQuery,
        body: {
          type: 'object',
          required: ['qui_decide', 'delai_minutes', 'sans_reponse', 'heures_calmes', 'toujours_bloque'],
          properties: {
            qui_decide: { enum: ['dirigeant', 'prestataire', 'premier'] },
            delai_minutes: { enum: [5, 15, 30] },
            sans_reponse: { enum: ['bloquer', 'laisser_passer'] },
            heures_calmes: {
              type: ['object', 'null'],
              required: ['debut', 'fin', 'week_end'],
              properties: { debut: heure, fin: heure, week_end: { type: 'boolean' } },
              additionalProperties: false,
            },
            // Only rules the leader may tighten; the others are always blocked anyway.
            toujours_bloque: { type: 'array', maxItems: 20, uniqueItems: true, items: { enum: REGLES_REGLABLES } },
            destinataires_rapport: { type: 'array', maxItems: 20, uniqueItems: true, items: uuid },
          },
        },
      },
    },
    async (req, reply) => {
      const orgId = req.query.organisation_id;
      if (!(await peutDecider(req.personne!, orgId))) return seulDecideur(reply);
      const b = req.body;
      await db.query(
        `INSERT INTO reglages (organisation_id, qui_decide, delai_minutes, sans_reponse, heures_calmes, toujours_bloque, destinataires_rapport)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (organisation_id) DO UPDATE SET qui_decide = excluded.qui_decide, delai_minutes = excluded.delai_minutes,
           sans_reponse = excluded.sans_reponse, heures_calmes = excluded.heures_calmes, toujours_bloque = excluded.toujours_bloque,
           destinataires_rapport = excluded.destinataires_rapport`,
        [orgId, b.qui_decide, b.delai_minutes, b.sans_reponse, b.heures_calmes === null ? null : JSON.stringify(b.heures_calmes), b.toujours_bloque, b.destinataires_rapport ?? []],
      );
      return lireReglages(orgId);
    },
  );

  // Only a demo organisation, by someone who sees it. Erases the session's real history too.
  app.post<{ Querystring: { organisation_id: string } }>('/v1/demo/reinitialiser', { schema: { querystring: orgQuery } }, async (req, reply) => {
    if (!(await peutDecider(req.personne!, req.query.organisation_id))) return refuse(reply);
    const { rows } = await db.query('SELECT demo FROM organisations WHERE id = $1', [req.query.organisation_id]);
    if (!rows[0]?.demo) return reply.code(403).send({ erreur: 'Seule une organisation de démo peut être remise à zéro.' });
    await reinitialiserDemo();
    return reply.code(204).send();
  });

  app.get('/v1/regles', { config: { auth: 'public' } }, async () => REGLES);

  // ---------------------------------------------------------------- phone notifications

  app.get('/v1/notifications/cle-publique', { config: { auth: 'public' } }, async (_req, reply) => {
    if (!clePubliqueVapid) return reply.code(503).send({ erreur: 'Notifications web non configurées' });
    return { cle: clePubliqueVapid };
  });

  app.post<{ Body: { endpoint: string; keys: { p256dh: string; auth: string } } }>(
    '/v1/notifications/abonnements',
    {
      schema: {
        body: {
          type: 'object',
          required: ['endpoint', 'keys'],
          properties: {
            endpoint: { type: 'string', pattern: '^https://', maxLength: 1000 },
            keys: {
              type: 'object',
              required: ['p256dh', 'auth'],
              properties: { p256dh: { type: 'string', maxLength: 200 }, auth: { type: 'string', maxLength: 100 } },
            },
          },
        },
      },
    },
    async (req, reply) => {
      // The service later POSTs to this address: only the browsers' push services, never an internal one.
      if (!serviceDePush(req.body.endpoint)) return reply.code(400).send({ erreur: 'Adresse de notification inconnue' });
      const abo = { endpoint: req.body.endpoint, keys: { p256dh: req.body.keys.p256dh, auth: req.body.keys.auth } };
      // Same endpoint again (the phone re-subscribes): replace it. shortcut: no cap on phones per person, add one if abused.
      await db.query(
        `UPDATE personnes SET appareils_notification =
           coalesce((SELECT jsonb_agg(a) FROM jsonb_array_elements(appareils_notification) a WHERE a->>'endpoint' <> $2), '[]') || jsonb_build_array($3::jsonb)
         WHERE id = $1`,
        [req.personne!.id, abo.endpoint, JSON.stringify(abo)],
      );
      return reply.code(201).send();
    },
  );
}
