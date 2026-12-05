import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/api.ts';
import { closeSession, forgetSessionOnDevice, isAuthError, PENDING_SIGNUP_KEY, readPendingSignup, savePendingSignup, STORAGE_KEY } from '../src/session.ts';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => { values.clear(); },
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };
}

test('la vérification se reprend après rechargement sans conserver le mot de passe', () => {
  const storage = memoryStorage();
  const saved = savePendingSignup(storage, {
    nom: 'Claire Test', email: 'claire@example.test', mot_de_passe: 'mot-de-passe-valide',
    organisation: { nom: 'Cabinet Test', metier: 'autre', postes_prevus: 7 },
  });
  assert.equal(saved.email, 'claire@example.test');
  assert.equal(saved.organisation.postes_prevus, 7);
  assert.deepEqual(readPendingSignup(storage), saved);
  assert.equal(storage.getItem(PENDING_SIGNUP_KEY)?.includes('mot-de-passe-valide'), false);
  storage.setItem(PENDING_SIGNUP_KEY, '{cassé');
  assert.equal(readPendingSignup(storage), null);
});

test('une panne temporaire ne doit pas invalider la session', () => {
  assert.equal(isAuthError(new ApiError('Session expirée', 401)), true);
  assert.equal(isAuthError(new ApiError('Accès refusé', 403)), true);
  assert.equal(isAuthError(new ApiError('Service indisponible', 503)), false);
  assert.equal(isAuthError(new ApiError('Réseau inaccessible', 0)), false);
});

test('la déconnexion confirmée ou déjà expirée efface le jeton local', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, 'session-test');
  let revoked = '';
  await closeSession(storage, async (token) => { revoked = token; });
  assert.equal(revoked, 'session-test');
  assert.equal(storage.getItem(STORAGE_KEY), null);

  storage.setItem(STORAGE_KEY, 'session-expiree');
  await closeSession(storage, async () => { throw new ApiError('Session expirée', 401); });
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test('une panne de révocation conserve le jeton pour réessayer ou quitter cet appareil', async () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, 'session-test');
  await assert.rejects(closeSession(storage, async () => { throw new ApiError('Panne', 503); }));
  assert.equal(storage.getItem(STORAGE_KEY), 'session-test');
  forgetSessionOnDevice(storage);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});
