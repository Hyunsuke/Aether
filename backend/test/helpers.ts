import pg from 'pg';
import { randomUUID } from 'node:crypto';

// Each test run gets a fresh database on the local docker Postgres (docker compose up -d).
const admin = 'postgres://aether:aether@localhost:5480/aether';
// Test files run in parallel processes: one database per process.
const nom = `aether_test_${process.pid}`;
const c = new pg.Client(admin);
await c.connect();
await c.query(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
await c.query(`CREATE DATABASE ${nom}`);
await c.end();
delete process.env.DATABASE_URL_UNPOOLED;
process.env.DATABASE_URL = admin.replace(/\/aether$/, `/${nom}`);

export const { db } = await import('../src/db.ts');
export const { sha256 } = await import('../src/auth.ts');
await (await import('../src/migrate.ts')).migrate();
export const { buildApp } = await import('../src/app.ts');

// Drop this run's database when the test file finishes.
process.once('beforeExit', async () => {
  const c = new pg.Client(admin);
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
  await c.end();
});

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
