import pg from 'pg';

// Neon requires TLS; the local docker Postgres does not offer it.
export function pool(url = process.env.DATABASE_URL ?? 'postgres://aether:aether@localhost:5480/aether') {
  // pg already treats Neon's sslmode=require as verify-full; saying so silences its deprecation warning.
  return new pg.Pool({ connectionString: url.replace('sslmode=require', 'sslmode=verify-full'), ssl: url.includes('localhost') ? false : { rejectUnauthorized: true } });
}

// Pooled connection (Neon's -pooler host) for request traffic.
export const db = pool();
