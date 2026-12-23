// Starts a throwaway PostgreSQL with the full schema and seed, for the backend tests and local work.
// Usage: node serve.mjs [port] [--history]   Prints one JSON line when ready and stops when stdin closes.
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.argv[2] ?? 54330);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmt-pg-'));
const pg = new EmbeddedPostgres({
  databaseDir: dir, user: 'postgres', password: 'postgres', port, persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {},
});
await pg.initialise();
await pg.start();
const db = pg.getPgClient();
await db.connect();
for (const f of fs.readdirSync(path.join(root, 'migrations')).sort())
  await db.query(fs.readFileSync(path.join(root, 'migrations', f), 'utf8'));
await db.query(fs.readFileSync(path.join(root, 'seed.sql'), 'utf8'));
if (process.argv.includes('--history')) await db.query(fs.readFileSync(path.join(root, 'demo-history.sql'), 'utf8'));
await db.query("alter role bmt_api login password 'local-only'");
await db.end();
console.log(JSON.stringify({ api: `postgresql://bmt_api:local-only@localhost:${port}/postgres`, admin: `postgresql://postgres:postgres@localhost:${port}/postgres` }));

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await pg.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
};
process.stdin.resume();
process.stdin.on('end', stop).on('close', stop);
process.on('SIGINT', stop);
