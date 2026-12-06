import pg from 'pg';

// Dates travel as ISO strings, the form Henri's modules and the API use; DATE stays 'YYYY-MM-DD'.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString());
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

// Neon requires TLS; the local docker Postgres does not offer it.
export function pool(url = process.env.DATABASE_URL ?? 'postgres://aether:aether@localhost:5480/aether') {
  // pg already treats Neon's sslmode=require as verify-full; saying so silences its deprecation warning.
  return new pg.Pool({ connectionString: url.replace('sslmode=require', 'sslmode=verify-full'), ssl: url.includes('localhost') ? false : { rejectUnauthorized: true } });
}

// Pooled connection (Neon's -pooler host) for request traffic.
export const db = pool();
