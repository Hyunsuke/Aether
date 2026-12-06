import pg from 'pg';

// Dates travel as ISO strings, the form Henri's modules and the API use; DATE stays 'YYYY-MM-DD'.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString());
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

// TLS, with a checked certificate, everywhere except this machine (the local docker Postgres does not offer
// it) or a URL that says sslmode=disable (a Postgres container next to the service, on a private network).
export function avecTls(url: string) {
  const u = new URL(url);
  if (u.searchParams.get('sslmode') === 'disable') return false;
  return !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

export function pool(url = process.env.DATABASE_URL ?? 'postgres://aether:aether@localhost:5480/aether') {
  // pg already treats Neon's sslmode=require as verify-full; saying so silences its deprecation warning.
  return new pg.Pool({ connectionString: url.replace('sslmode=require', 'sslmode=verify-full'), ssl: avecTls(url) ? { rejectUnauthorized: true } : false });
}

// Pooled connection (Neon's -pooler host) for request traffic.
export const db = pool();
