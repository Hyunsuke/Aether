import { actionLisible, regleLisible } from './historique-state.ts';
import type { Accueil, Action, ActionVue, AttenteConnexion, Commande, Connexion, Decision, DecisionVue, FiltreActions, IA, LienInstallation, ModificationPoste, Moi, PageActions, PageActionsVue, Personne, Poste, Regle, Reglages, Session } from './types.ts';

// VITE_API_URL=/ : le service est à la même adresse que la console (Mac mini : aether.hyunsuke.fr).
const apiConfiguree = import.meta.env?.VITE_API_URL;
export const API_URL = apiConfiguree === '/' && typeof location !== 'undefined' ? location.origin : apiConfiguree ?? 'http://localhost:4800';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(baseUrl: string, path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('content-type', 'application/json');
  if (token) headers.set('authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(new URL(path, baseUrl), { ...init, headers });
  } catch {
    throw new ApiError('Aether ne répond pas. Réessayez dans un instant.', 0);
  }
  const body: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) {
    const erreur = body && typeof body === 'object' && 'erreur' in body ? String(body.erreur) : null;
    throw new ApiError(erreur ?? "Aether n'a pas pu le faire. Réessayez dans un instant.", response.status);
  }
  return body as T;
}

export interface Inscription {
  nom: string;
  email: string;
  mot_de_passe: string;
  organisation: { nom: string; metier: string; postes_prevus: number };
}

// Le mock renvoie encore des champs internes sur certaines routes de compte.
// Ne conserver dans l'application que les propriétés publiques du contrat.
function publicPerson(personne: Personne): Personne {
  return {
    id: personne.id,
    organisation_id: personne.organisation_id,
    nom: personne.nom,
    email: personne.email,
    role: personne.role,
    note_lue_le: personne.note_lue_le ?? null,
  };
}

function publicSession(session: Session): Session {
  return { etat: 'ouverte', jeton: session.jeton, personne: publicPerson(session.personne) };
}

function publicPoste(poste: Poste): Poste {
  return {
    id: poste.id,
    nom: poste.nom,
    personne: poste.personne ? publicPerson(poste.personne) : null,
    systeme: poste.systeme,
    version_agent: poste.version_agent,
    dernier_signal_le: poste.dernier_signal_le,
    etat: poste.etat,
    en_conge_jusquau: poste.en_conge_jusquau,
    agents_branches: poste.agents_branches ?? [],
    protection_suspendue: poste.protection_suspendue ?? false,
  };
}

function publicDecision(decision: Decision): DecisionVue {
  return {
    id: decision.id,
    action_id: decision.action_id,
    resultat: decision.resultat ?? null,
    par: decision.par ?? null,
    via: decision.via ?? null,
    decidee_le: decision.decidee_le ?? null,
    revisable_jusquau: decision.revisable_jusquau ?? null,
  };
}

function publicAction(action: Action, isProvider: boolean): ActionVue {
  return {
    id: action.id,
    poste: { nom: action.poste?.nom ?? 'Ordinateur inconnu' },
    agent: action.agent,
    etat: action.etat,
    decision: action.decision ? publicDecision(action.decision) : null,
    cree_le: action.cree_le,
    libelle_action: actionLisible(action),
    libelle_regle: regleLisible(action),
    ...(isProvider ? { details: {
      resume: action.resume,
      destination: action.destination ?? null,
      regle: action.regle ?? null,
      poste_id: action.poste?.id ?? '',
      question: action.decision?.question ?? null,
      pourquoi: action.decision?.pourquoi ?? null,
    } } : {}),
  };
}

export function createApi(baseUrl: string) {
  return {
    inscrire: (values: Inscription) => request<{ personne_id: string }>(baseUrl, '/v1/auth/inscription', { method: 'POST', body: JSON.stringify(values) }),
    verifier: async (email: string, code: string) => publicSession(await request<Session>(baseUrl, '/v1/auth/verification', { method: 'POST', body: JSON.stringify({ email, code }) })),
    connecter: async (email: string, mot_de_passe: string): Promise<Connexion> => {
      const response = await request<Connexion>(baseUrl, '/v1/auth/connexion', { method: 'POST', body: JSON.stringify({ email, mot_de_passe }) });
      return response.etat === 'ouverte' ? publicSession(response) : response;
    },
    attendreConnexion: async (demandeId: string): Promise<AttenteConnexion> => {
      const response = await request<AttenteConnexion>(baseUrl, `/v1/auth/connexion/${encodeURIComponent(demandeId)}`);
      return response.etat === 'ouverte' ? publicSession(response) : response;
    },
    moi: async (token: string): Promise<Moi> => {
      const response = await request<Moi>(baseUrl, '/v1/moi', {}, token);
      return { personne: publicPerson(response.personne), organisations: response.organisations };
    },
    accueil: async (token: string, organisationId: string): Promise<Accueil> => {
      const response = await request<Accueil>(baseUrl, `/v1/organisation/accueil?organisation_id=${encodeURIComponent(organisationId)}`, {}, token);
      return { ...response, prestataire: response.prestataire ? publicPerson(response.prestataire) : null };
    },
    personnes: async (token: string, organisationId: string): Promise<Personne[]> => {
      const response = await request<Personne[]>(baseUrl, `/v1/personnes?organisation_id=${encodeURIComponent(organisationId)}`, {}, token);
      return response.map(publicPerson);
    },
    actions: async (token: string, organisationId: string, filtre: FiltreActions, isProvider: boolean, apres?: string): Promise<PageActionsVue> => {
      const params = new URLSearchParams({ organisation_id: organisationId, filtre });
      if (apres) params.set('apres', apres);
      const response = await request<PageActions>(baseUrl, `/v1/actions?${params}`, {}, token);
      return { actions: response.actions.map((action) => publicAction(action, isProvider)), suivant: response.suivant ?? null };
    },
    revenirDecision: async (token: string, decisionId: string, resultat: 'autorisee' | 'refusee'): Promise<DecisionVue> => {
      const response = await request<Decision>(baseUrl, `/v1/decisions/${encodeURIComponent(decisionId)}/revenir`, {
        method: 'POST', body: JSON.stringify({ resultat }),
      }, token);
      return publicDecision(response);
    },
    // invitation_envoyee : le service a envoyé l'e-mail d'invitation (salarié) avec son lien d'installation.
    ajouterPersonne: async (token: string, organisationId: string, values: Pick<Personne, 'nom' | 'email' | 'role'>): Promise<Personne & { invitation_envoyee: boolean }> => {
      const response = await request<Personne & { invitation_envoyee?: boolean }>(baseUrl, `/v1/personnes?organisation_id=${encodeURIComponent(organisationId)}`, { method: 'POST', body: JSON.stringify(values) }, token);
      return { ...publicPerson(response), invitation_envoyee: response.invitation_envoyee === true };
    },
    /** Retire la personne de l'équipe : plus de connexion, et ses Mac sont libérés (Aether ne contrôle plus leurs IA). */
    retirerPersonne: (token: string, organisationId: string, personneId: string) => request<void>(baseUrl, `/v1/personnes/${encodeURIComponent(personneId)}/depart?organisation_id=${encodeURIComponent(organisationId)}`, { method: 'POST' }, token),
    postes: async (token: string, organisationId: string): Promise<Poste[]> => {
      const response = await request<Poste[]>(baseUrl, `/v1/postes?organisation_id=${encodeURIComponent(organisationId)}`, {}, token);
      return response.map(publicPoste);
    },
    modifierPoste: async (token: string, posteId: string, values: ModificationPoste): Promise<Poste> => {
      const response = await request<Poste>(baseUrl, `/v1/postes/${encodeURIComponent(posteId)}`, { method: 'PATCH', body: JSON.stringify(values) }, token);
      return publicPoste(response);
    },
    lienInstallation: (token: string, organisationId: string) => request<LienInstallation>(baseUrl, `/v1/postes/liens-installation?organisation_id=${encodeURIComponent(organisationId)}`, { method: 'POST' }, token),
    reglages: (token: string, organisationId: string) => request<Reglages>(baseUrl, `/v1/reglages?organisation_id=${encodeURIComponent(organisationId)}`, {}, token),
    sauverReglages: (token: string, organisationId: string, values: Reglages) => request<Reglages>(baseUrl, `/v1/reglages?organisation_id=${encodeURIComponent(organisationId)}`, { method: 'PUT', body: JSON.stringify(values) }, token),
    regles: () => request<Regle[]>(baseUrl, '/v1/regles'),
    ias: (token: string, organisationId: string) => request<IA[]>(baseUrl, `/v1/ias?organisation_id=${encodeURIComponent(organisationId)}`, {}, token),
    corrigerIa: (token: string, iaId: string) => request<Commande>(baseUrl, `/v1/ias/${encodeURIComponent(iaId)}/corriger`, { method: 'POST' }, token),
    validerIa: (token: string, iaId: string) => request<IA>(baseUrl, `/v1/ias/${encodeURIComponent(iaId)}/valider`, { method: 'POST' }, token),
    disjoncteur: (token: string, organisationId: string, ouvert: boolean) => request<{ disjoncteur_ouvert: boolean }>(baseUrl, `/v1/organisation/disjoncteur?organisation_id=${encodeURIComponent(organisationId)}`, { method: 'POST', body: JSON.stringify({ ouvert }) }, token),
    deconnecter: (token: string) => request<void>(baseUrl, '/v1/auth/deconnexion', { method: 'POST' }, token),
  };
}

export const api = createApi(API_URL);
