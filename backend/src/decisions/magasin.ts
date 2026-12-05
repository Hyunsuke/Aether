// Ce dont le circuit a besoin de la base (tables de Patrick), et une version en mémoire
// pour les tests et le serveur factice.

import type { Action, Decision, Organisation, Personne, Poste, Reglages } from './types.ts';

export interface MagasinDecisions {
  organisation(id: string): Promise<Organisation | null>;
  reglages(organisation_id: string): Promise<Reglages>;
  /** Dirigeants, associés, prestataires (avec Acces.peut_decider) et salariés de l'organisation. */
  personnes(organisation_id: string): Promise<Personne[]>;
  poste(id: string): Promise<Poste | null>;

  ajouterAction(a: Action): Promise<void>;
  /** Actions de l'organisation créées depuis `depuis` (ISO), pour repérer une rafale (#33). */
  actionsRecentes(organisation_id: string, depuis: string): Promise<Action[]>;
  action(id: string): Promise<Action | null>;
  majAction(id: string, champs: Partial<Action>): Promise<void>;

  ajouterDecision(d: Decision): Promise<void>;
  decision(id: string): Promise<Decision | null>;
  /**
   * Met à jour une décision seulement si `si` correspond encore (concurrence : deux personnes
   * qui décident en même temps). Renvoie false si la décision a changé entre-temps.
   */
  majDecision(id: string, champs: Partial<Decision>, si?: Partial<Decision>): Promise<boolean>;
  /** Décisions sans résultat (toutes organisations), pour le minuteur. */
  decisionsOuvertes(): Promise<Decision[]>;
  /** Décisions d'un poste, les plus récentes d'abord. */
  decisionsDuPoste(poste_id: string): Promise<Decision[]>;
  /** Décisions d'une organisation, les plus récentes d'abord. */
  decisionsDeLOrganisation(organisation_id: string): Promise<Decision[]>;
}

export class MemoireDecisions implements MagasinDecisions {
  organisations = new Map<string, Organisation>();
  reglagesParOrg = new Map<string, Reglages>();
  personnesParOrg = new Map<string, Personne[]>();
  postes = new Map<string, Poste>();
  actions = new Map<string, Action>();
  decisions = new Map<string, Decision>();

  async organisation(id: string) { return this.organisations.get(id) ?? null; }
  async reglages(id: string) { return this.reglagesParOrg.get(id)!; }
  async personnes(id: string) { return this.personnesParOrg.get(id) ?? []; }
  async poste(id: string) { return this.postes.get(id) ?? null; }
  async ajouterAction(a: Action) { this.actions.set(a.id, { ...a }); }
  async actionsRecentes(organisation_id: string, depuis: string) {
    return [...this.actions.values()].filter((a) => this.postes.get(a.poste_id)?.organisation_id === organisation_id && a.cree_le >= depuis).map((a) => ({ ...a }));
  }
  async action(id: string) { const a = this.actions.get(id); return a ? { ...a } : null; }
  async majAction(id: string, champs: Partial<Action>) { const a = this.actions.get(id); if (a) Object.assign(a, champs); }
  async ajouterDecision(d: Decision) { this.decisions.set(d.id, { ...d }); }
  async decision(id: string) { const d = this.decisions.get(id); return d ? { ...d } : null; }
  async majDecision(id: string, champs: Partial<Decision>, si: Partial<Decision> = {}) {
    const d = this.decisions.get(id);
    if (!d) return false;
    for (const [k, v] of Object.entries(si)) if ((d as unknown as Record<string, unknown>)[k] !== v) return false;
    Object.assign(d, champs);
    return true;
  }
  async decisionsOuvertes() { return [...this.decisions.values()].filter((d) => !d.resultat).map((d) => ({ ...d })); }
  async decisionsDuPoste(poste_id: string) { return this.trier([...this.decisions.values()].filter((d) => d.poste_id === poste_id)); }
  async decisionsDeLOrganisation(organisation_id: string) { return this.trier([...this.decisions.values()].filter((d) => d.organisation_id === organisation_id)); }
  private trier(l: Decision[]) { return l.sort((a, b) => b.cree_le.localeCompare(a.cree_le)).map((d) => ({ ...d })); }
}
