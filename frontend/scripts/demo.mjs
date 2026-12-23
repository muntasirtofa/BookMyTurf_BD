// Runs the whole site on this computer with a temporary database. Nothing touches Supabase.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

const front = path.resolve(import.meta.dirname, '..');
const root = path.resolve(front, '..');
const python = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const procs = [];
let closing = false;
const stop = () => {
  if (closing) return;
  closing = true;
  procs.slice(1).forEach((p) => p.kill());
  db.stdin.end();   // the database shuts down cleanly and deletes itself
  setTimeout(() => process.exit(0), 6000).unref();
  db.on('exit', () => process.exit(0));
};
const run = (cmd, args, opts) => {
  const p = spawn(cmd, args, opts);
  p.on('error', (e) => { console.error(`Could not start ${cmd}: ${e.message}`); stop(); });
  p.on('exit', stop);
  procs.push(p);
  return p;
};

console.log('Starting a temporary database...');
const db = run(process.execPath, [path.join(root, 'database/tests/serve.mjs'), '54340', '--history'], { stdio: ['pipe', 'pipe', 'inherit'] });
readline.createInterface({ input: db.stdout }).once('line', (line) => {
  const env = { ...process.env, DATABASE_URL: JSON.parse(line).api, PUBLIC_URL: 'http://localhost:5173',
    SSLCOMMERZ_STORE_ID: '', SSLCOMMERZ_STORE_PASSWORD: '', SMTP_USER: '', SMTP_PASSWORD: '' };
  run(python, ['-m', 'uvicorn', 'app.main:app', '--app-dir', path.join(root, 'backend'), '--port', '8010', '--log-level', 'warning'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  run(process.execPath, [path.join(front, 'node_modules/vite/bin/vite.js')], { cwd: front, env: { ...env, API_URL: 'http://127.0.0.1:8010' }, stdio: ['ignore', 'inherit', 'inherit'] });
});
process.on('SIGINT', stop).on('SIGTERM', stop);
