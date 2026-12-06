// PostgreSQL stores for Henri's modules: MagasinCasLimites (which extends MagasinDecisions)
// and MagasinAlertes. Interfaces: backend/src/decisions/magasin.ts, cas-limites.ts,
// backend/src/notifications/notify.ts.
import type { MagasinCasLimites, PosteSuivi, IaTrouvee, Commande } from './decisions/cas-limites.ts';
import type { Action, Decision, Organisation, Personne, Poste, Reglages } from './decisions/types.ts';
import { REGLAGES_PAR_DEFAUT } from './decisions/types.ts';
import type { MagasinAlertes } from './notifications/notify.ts';
import type { Alerte, Canal } from './notifications/types.ts';
import { db } from './db.ts';

const ACTION_COLS = ['id', 'poste_id', 'agent', 'session_id', 'dossier', 'outil', 'type', 'resume', 'cible', 'destination', 'regle_cle', 'verdict', 'raison', 'etat', 'cree_le'];
const DECISION_COLS = ['id', 'action_id', 'poste_id', 'organisation_id', 'agent', 'demandee_a', 'question', 'pourquoi', 'conseil', 'empreinte', 'cree_le', 'expire_le',
  'rappel_envoye_le', 'mot_du_salarie', 'resultat', 'par', 'via', 'decidee_le', 'revisable_jusquau', 'relance_utilisee_le', 'notification_reportee_a', 'notifiee_le', 'historique'];
const POSTE_SUIVI_COLS = ['dernier_signal_le', 'en_conge_jusquau', 'retire', 'aether_arrete_le', 'alerte_silencieux_le'];
const IA_COLS = ['id', 'poste_id', 'cle', 'nom', 'editeur', 'categorie', 'indices', 'statut', 'pourquoi', 'correction', 'controle', 'details_techniques', 'fournisseurs',
  'premiere_vue_le', 'derniere_vue_le', 'validee_par', 'validee_le', 'alerte_envoyee_le'];
const ALERTE_COLS = ['id', 'organisation_id', 'personne_id', 'type', 'objet_id', 'titre', 'texte', 'conseil', 'url', 'aussi_par_email', 'urgente', 'canal', 'cree_le', 'envoyee_le', 'lue_le'];

const POSTE_SELECT = `SELECT po.id, po.organisation_id, po.nom, split_part(p.nom, ' ', 1) AS prenom, ${POSTE_SUIVI_COLS.map((c) => `po.${c}`).join(', ')}
  FROM postes po LEFT JOIN personnes p ON p.id = po.personne_id`;
const IA_SELECT = `SELECT ${IA_COLS.map((c) => `i.${c}`).join(', ')}, po.organisation_id FROM ias i JOIN postes po ON po.id = i.poste_id`;

const champ = (o: object, k: string) => (o as Record<string, unknown>)[k];

async function inserer(table: string, cols: string[], objet: object, suffixe = '') {
  const presentes = cols.filter((c) => champ(objet, c) !== undefined);
  await db.query(
    `INSERT INTO ${table} (${presentes.join(', ')}) VALUES (${presentes.map((_, i) => `$${i + 1}`).join(', ')}) ${suffixe}`,
    presentes.map((c) => champ(objet, c)),
  );
}

// UPDATE limited to known columns; `si` adds optimistic, null-safe conditions. Returns whether a row changed.
async function maj(table: string, cols: string[], id: string, champs: object, si: object = {}) {
  const connus = (o: object) => Object.entries(o).filter(([k, v]) => cols.includes(k) && k !== 'id' && v !== undefined);
  const set = connus(champs);
  if (!set.length) return true;
  const conds = connus(si);
  const r = await db.query(
    `UPDATE ${table} SET ${set.map(([k], i) => `${k} = $${i + 2}`).join(', ')}
     WHERE id = $1 ${conds.map(([k], i) => `AND ${k} IS NOT DISTINCT FROM $${i + 2 + set.length}`).join(' ')}`,
    [id, ...set.map(([, v]) => v), ...conds.map(([, v]) => v)],
  );
  return (r.rowCount ?? 0) > 0;
}

export class MagasinPg implements MagasinCasLimites, MagasinAlertes {
  // ------------------------------------------------------------ circuit
  async organisation(id: string): Promise<Organisation | null> {
    return (await db.query('SELECT id, disjoncteur_ouvert FROM organisations WHERE id = $1', [id])).rows[0] ?? null;
  }

  async reglages(organisation_id: string): Promise<Reglages> {
    const r = (await db.query('SELECT qui_decide, delai_minutes, sans_reponse, heures_calmes, toujours_bloque, fuseau FROM reglages WHERE organisation_id = $1', [organisation_id])).rows[0];
    return r ?? { ...REGLAGES_PAR_DEFAUT, fuseau: 'Europe/Paris' };
  }

  // Own people, plus providers of another organisation linked through acces.
  async personnes(organisation_id: string): Promise<Personne[]> {
    const { rows } = await db.query(
      `SELECT id, nom, role, true AS peut_decider FROM personnes WHERE organisation_id = $1 AND partie_le IS NULL
       UNION ALL
       SELECT p.id, p.nom, p.role, a.peut_decider FROM acces a JOIN personnes p ON p.id = a.personne_id
       WHERE a.organisation_id = $1 AND p.organisation_id <> $1 AND a.acceptee_le IS NOT NULL AND p.partie_le IS NULL`,
      [organisation_id],
    );
    return rows;
  }

  async poste(id: string): Promise<Poste | null> { return this.posteSuivi(id); }

  async ajouterAction(a: Action) { await inserer('actions', ACTION_COLS, { ...a, resume: a.resume?.slice(0, 240) }); }
  async actionsRecentes(organisation_id: string, depuis: string): Promise<Action[]> {
    const cols = ACTION_COLS.map((c) => `a.${c}`).join(', ');
    return (await db.query(`SELECT ${cols} FROM actions a JOIN postes po ON po.id = a.poste_id WHERE po.organisation_id = $1 AND a.cree_le >= $2`, [organisation_id, depuis])).rows;
  }
  async action(id: string): Promise<Action | null> {
    return (await db.query(`SELECT ${ACTION_COLS.join(', ')} FROM actions WHERE id = $1`, [id])).rows[0] ?? null;
  }
  async majAction(id: string, champs: Partial<Action>) { await maj('actions', ACTION_COLS, id, champs); }

  async ajouterDecision(d: Decision) { await inserer('decisions', DECISION_COLS, d); }
  async decision(id: string): Promise<Decision | null> {
    return (await db.query(`SELECT ${DECISION_COLS.join(', ')} FROM decisions WHERE id = $1`, [id])).rows[0] ?? null;
  }
  async majDecision(id: string, champs: Partial<Decision>, si: Partial<Decision> = {}) {
    // A revision keeps the previous result in historique (Romain, #24).
    if (champs.resultat) {
      await db.query(
        `UPDATE decisions SET historique = historique || jsonb_build_array(jsonb_build_object('resultat', resultat, 'par', par, 'via', via, 'decidee_le', decidee_le))
         WHERE id = $1 AND resultat IS NOT NULL AND resultat IS DISTINCT FROM $2`,
        [id, champs.resultat],
      );
    }
    return maj('decisions', DECISION_COLS, id, champs, si);
  }
  async decisionsOuvertes(): Promise<Decision[]> {
    return (await db.query(`SELECT ${DECISION_COLS.join(', ')} FROM decisions WHERE resultat IS NULL`)).rows;
  }
  // shortcut: the last 500 decisions are enough for the demo; paginate if an organisation outgrows it.
  async decisionsDuPoste(poste_id: string): Promise<Decision[]> {
    return (await db.query(`SELECT ${DECISION_COLS.join(', ')} FROM decisions WHERE poste_id = $1 ORDER BY cree_le DESC LIMIT 500`, [poste_id])).rows;
  }
  async decisionsDeLOrganisation(organisation_id: string): Promise<Decision[]> {
    return (await db.query(`SELECT ${DECISION_COLS.join(', ')} FROM decisions WHERE organisation_id = $1 ORDER BY cree_le DESC LIMIT 500`, [organisation_id])).rows;
  }

  // ------------------------------------------------------------ edge cases
  async postesSuivis(): Promise<PosteSuivi[]> { return (await db.query(POSTE_SELECT)).rows; }
  async posteSuivi(id: string): Promise<PosteSuivi | null> {
    return (await db.query(`${POSTE_SELECT} WHERE po.id = $1`, [id])).rows[0] ?? null;
  }
  async majPoste(id: string, champs: Partial<PosteSuivi>) { await maj('postes', POSTE_SUIVI_COLS, id, champs); }

  async ia(id: string): Promise<IaTrouvee | null> { return (await db.query(`${IA_SELECT} WHERE i.id = $1`, [id])).rows[0] ?? null; }
  async iasDeLOrganisation(organisation_id: string): Promise<IaTrouvee[]> {
    return (await db.query(`${IA_SELECT} WHERE po.organisation_id = $1`, [organisation_id])).rows;
  }
  // Same key already on this workstation (the inventory got there first): keep that row.
  async ajouterIa(ia: IaTrouvee) { await inserer('ias', IA_COLS, ia, 'ON CONFLICT (poste_id, cle) DO NOTHING'); }
  async majIa(id: string, champs: Partial<IaTrouvee>, si: Partial<IaTrouvee> = {}) { return maj('ias', IA_COLS, id, champs, si); }
  async ajouterCommande(c: Commande) {
    await inserer('commandes', ['id', 'poste_id', 'type', 'parametres', 'etat', 'creee_par', 'creee_le'], c);
  }

  // ------------------------------------------------------------ alerts
  async ajouter(a: Alerte) { await inserer('alertes', ALERTE_COLS, { ...a, conseil: a.conseil ?? '' }); }
  async derniereEnvoyee(personne_id: string): Promise<string | null> {
    return (await db.query('SELECT max(envoyee_le) AS le FROM alertes WHERE personne_id = $1', [personne_id])).rows[0].le;
  }
  async differees(): Promise<Alerte[]> {
    return (await db.query(`SELECT ${ALERTE_COLS.join(', ')} FROM alertes WHERE envoyee_le IS NULL ORDER BY cree_le`)).rows;
  }
  async marquerEnvoyee(ids: string[], canal: Canal | null, le: string) {
    await db.query('UPDATE alertes SET envoyee_le = $2, canal = $3 WHERE id = ANY($1)', [ids, le, canal]);
  }
}
