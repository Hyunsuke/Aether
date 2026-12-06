import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.ts';

const dir = new URL('../migrations/', import.meta.url);

// Applies migrations/*.sql in name order, each once, each in its own transaction.
// Neon: migrations go through the direct connection, the pooler does not keep session state.
export async function migrate() {
  const db = pool(process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL);
  try {
    await db.query('CREATE TABLE IF NOT EXISTS migrations (nom text PRIMARY KEY, appliquee_le timestamptz NOT NULL DEFAULT now())');
    const faites = new Set((await db.query('SELECT nom FROM migrations')).rows.map((r) => r.nom));
    for (const nom of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (faites.has(nom)) continue;
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await client.query(await readFile(new URL(nom, dir), 'utf8'));
        await client.query('INSERT INTO migrations (nom) VALUES ($1)', [nom]);
        await client.query('COMMIT');
        console.log(`migration applied: ${nom}`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }
  } finally {
    await db.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await migrate();
