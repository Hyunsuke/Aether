import { ApiError, type Inscription } from './api.ts';

export const STORAGE_KEY = 'aether_console_session';
export const PENDING_SIGNUP_KEY = 'aether_console_pending_signup';

export interface PendingSignup {
  nom: string;
  email: string;
  organisation: { nom: string; postes_prevus: number };
}

export function savePendingSignup(storage: Storage, registration: Inscription): PendingSignup {
  const pending: PendingSignup = {
    nom: registration.nom,
    email: registration.email,
    organisation: { nom: registration.organisation.nom, postes_prevus: registration.organisation.postes_prevus },
  };
  storage.setItem(PENDING_SIGNUP_KEY, JSON.stringify(pending));
  return pending;
}

export function readPendingSignup(storage: Storage): PendingSignup | null {
  const raw = storage.getItem(PENDING_SIGNUP_KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const candidate = value as PendingSignup;
    if (typeof candidate.email !== 'string' || typeof candidate.nom !== 'string' ||
      !candidate.organisation || typeof candidate.organisation.nom !== 'string' ||
      !Number.isInteger(candidate.organisation.postes_prevus)) return null;
    return candidate;
  } catch { return null; }
}

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export function forgetSessionOnDevice(storage: Storage): void {
  storage.removeItem(STORAGE_KEY);
  storage.removeItem(PENDING_SIGNUP_KEY);
}

export async function closeSession(storage: Storage, revoke: (token: string) => Promise<void>): Promise<void> {
  const token = storage.getItem(STORAGE_KEY);
  if (token) {
    try { await revoke(token); }
    catch (cause) {
      // Une session déjà expirée est fermée ; une panne doit laisser le jeton
      // disponible pour réessayer la révocation.
      if (!isAuthError(cause)) throw cause;
    }
  }
  forgetSessionOnDevice(storage);
}
