import pg from 'pg';

// Neon requires TLS; the local docker Postgres does not offer it.
const url = process.env.DATABASE_URL ?? 'postgres://aether:aether@localhost:5480/aether';
export const db = new pg.Pool({ connectionString: url, ssl: url.includes('localhost') ? false : { rejectUnauthorized: true } });
