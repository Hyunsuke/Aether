import { randomUUID } from 'node:crypto';
import { sha256 } from '../src/auth.ts';
import { db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';

// Runs inside the test database created by test/setup.ts.
if (!process.env.DATABASE_URL?.includes('aether_test_')) throw new Error('run tests with npm test (test/setup.ts)');
await migrate();

export { buildApp } from '../src/app.ts';
export { db, sha256 };

export async function org(nom: string) {
  return (await db.query("INSERT INTO organisations (nom, metier) VALUES ($1, 'cabinet_comptable') RETURNING id", [nom])).rows[0].id as string;
}

// Inserts a person with an open session; returns its id and bearer header.
export async function personne(organisationId: string, role: string) {
  const id = (await db.query('INSERT INTO personnes (organisation_id, nom, email, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [organisationId, role, `${randomUUID()}@test.example`, role])).rows[0].id as string;
  const jeton = randomUUID();
  await db.query('INSERT INTO sessions (jeton_hash, personne_id) VALUES ($1, $2)', [sha256(jeton), id]);
  return { id, headers: { authorization: `Bearer ${jeton}` } };
}
