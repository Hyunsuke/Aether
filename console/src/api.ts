import type { Accueil, AttenteConnexion, Commande, Connexion, IA, Moi, Personne, Session } from './types.ts';

export const API_URL = import.meta.env?.VITE_API_URL ?? 'http://localhost:4800';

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
    ias: (token: string, organisationId: string) => request<IA[]>(baseUrl, `/v1/ias?organisation_id=${encodeURIComponent(organisationId)}`, {}, token),
    corrigerIa: (token: string, iaId: string) => request<Commande>(baseUrl, `/v1/ias/${encodeURIComponent(iaId)}/corriger`, { method: 'POST' }, token),
    validerIa: (token: string, iaId: string) => request<IA>(baseUrl, `/v1/ias/${encodeURIComponent(iaId)}/valider`, { method: 'POST' }, token),
    disjoncteur: (token: string, organisationId: string, ouvert: boolean) => request<{ disjoncteur_ouvert: boolean }>(baseUrl, `/v1/organisation/disjoncteur?organisation_id=${encodeURIComponent(organisationId)}`, { method: 'POST', body: JSON.stringify({ ouvert }) }, token),
    deconnecter: (token: string) => request<void>(baseUrl, '/v1/auth/deconnexion', { method: 'POST' }, token),
  };
}

export const api = createApi(API_URL);
