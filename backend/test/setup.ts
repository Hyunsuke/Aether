// Preloaded with --import before each test file, so DATABASE_URL points at the
// test database before any src module creates its pool (static imports run first).
import pg from 'pg';

const admin = 'postgres://aether:aether@localhost:5480/aether';
// Test files run in parallel processes: one database per process.
const nom = `aether_test_${process.pid}`;
const c = new pg.Client(admin);
await c.connect();
await c.query(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
await c.query(`CREATE DATABASE ${nom}`);
await c.end();
delete process.env.DATABASE_URL_UNPOOLED;
// No real email from tests: emails.ts keeps them in memory.
delete process.env.BREVO_API_KEY;
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = admin.replace(/\/aether$/, `/${nom}`);

process.once('beforeExit', async () => {
  const c = new pg.Client(admin);
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
  await c.end();
});
