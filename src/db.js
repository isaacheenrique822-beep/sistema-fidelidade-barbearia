// Banco de dados. Usa o cliente libSQL: arquivo local no computador, ou Turso na nuvem
// (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN) quando for publicar.
import { createClient } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { VERCEL, SHOWCASE, TURSO_URL, TURSO_TOKEN } from './ambiente.js';

const url = TURSO_URL || `file:${SHOWCASE ? '/tmp/barbearia.db' : path.resolve(process.env.DB_FILE || 'data/barbearia.db')}`;
const isLocal = url.startsWith('file:');
export const dbMissing = isLocal && VERCEL && !SHOWCASE; // no Vercel não existe arquivo que dure: precisa do Turso
if (isLocal && !dbMissing) fs.mkdirSync(path.dirname(url.slice(5)), { recursive: true });
export const client = createClient(dbMissing ? { url: ':memory:' } : { url, authToken: TURSO_TOKEN });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  birthdate TEXT DEFAULT '',
  consent_marketing INTEGER DEFAULT 0,
  referred_by INTEGER REFERENCES customers(id),
  secret TEXT NOT NULL,
  demo INTEGER DEFAULT 0,
  verified_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  login TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('barbeiro','dono')),
  chair INTEGER DEFAULT 1,
  active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  services TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  local_day TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'marcado' CHECK (status IN ('marcado','chegou','concluido','faltou','cancelado')),
  via TEXT NOT NULL DEFAULT 'normal' CHECK (via IN ('normal','passe')),
  rebooked INTEGER DEFAULT 0,
  look TEXT DEFAULT '',
  moved_from TEXT,
  moved_at TEXT,
  moved_seen INTEGER DEFAULT 0,
  arrived_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ap_day ON appointments(local_day, staff_id);
CREATE INDEX IF NOT EXISTS ix_ap_cust ON appointments(customer_id, status);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  appointment_id INTEGER REFERENCES appointments(id),
  services TEXT NOT NULL,
  total REAL NOT NULL,
  paid REAL NOT NULL,
  quiet INTEGER DEFAULT 0,
  on_time INTEGER,
  rebooked INTEGER DEFAULT 0,
  local_day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reversed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_visits_cust ON visits(customer_id, created_at);
CREATE INDEX IF NOT EXISTS ix_visits_day ON visits(local_day);
CREATE TABLE IF NOT EXISTS stamps (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL,
  visit_id INTEGER REFERENCES visits(id),
  appointment_id INTEGER REFERENCES appointments(id),
  local_day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reversed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_stamps_cust ON stamps(customer_id, created_at);
-- cycle: em qual volta da trilha (ou em qual vez da missão) o prêmio saiu.
-- O UNIQUE garante que o mesmo prêmio nunca libera duas vezes.
CREATE TABLE IF NOT EXISTS rewards (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  game_id TEXT NOT NULL,
  cycle INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'liberado' CHECK (status IN ('liberado','resgatado','usado')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  claimed_at TEXT,
  used_at TEXT,
  used_visit_id INTEGER REFERENCES visits(id),
  used_appointment_id INTEGER REFERENCES appointments(id),
  UNIQUE (customer_id, game_id, cycle)
);
CREATE TABLE IF NOT EXISTS otps (
  phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
  attempts INTEGER DEFAULT 0, last_sent_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, customer_id INTEGER, staff_id INTEGER, meta TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (key, window_start)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, customer_id INTEGER, phone TEXT NOT NULL, category TEXT NOT NULL, template TEXT NOT NULL,
  status TEXT NOT NULL, cost_brl REAL DEFAULT 0, campaign TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

const fix = a => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const toObj = (row, cols) => Object.fromEntries(cols.map((c, i) => [c, row[i]]));
function wrap(ex) {
  return {
    async get(sql, ...a) { const r = await ex.execute({ sql, args: fix(a) }); return r.rows[0] ? toObj(r.rows[0], r.columns) : undefined; },
    async all(sql, ...a) { const r = await ex.execute({ sql, args: fix(a) }); return r.rows.map(x => toObj(x, r.columns)); },
    async run(sql, ...a) { const r = await ex.execute({ sql, args: fix(a) }); return { id: Number(r.lastInsertRowid ?? 0), changes: r.rowsAffected }; },
  };
}
// Fila de gravações: uma de cada vez neste processo. O arquivo local recusa gravar
// enquanto outra transação está aberta, e assim duas pessoas nunca pegam o mesmo horário.
// Dentro de um tx() use sempre o `t` recebido: chamar db.run ali esperaria a si mesmo.
let queue = Promise.resolve();
const inLine = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };

const raw = wrap(client);
const isWrite = sql => !/^\s*select/i.test(sql);
export const db = {
  get: (sql, ...a) => (isWrite(sql) ? inLine(() => raw.get(sql, ...a)) : raw.get(sql, ...a)),
  all: raw.all,
  run: (sql, ...a) => inLine(() => raw.run(sql, ...a)),
};

// Transação: tudo ou nada.
export const tx = fn => inLine(async () => {
  const t = await client.transaction('write');
  try { const r = await fn(wrap(t)); await t.commit(); return r; }
  catch (e) { await t.rollback().catch(() => {}); throw e; }
  finally { t.close(); }
});

// Vários comandos numa ida só ao banco.
export const batch = stmts => inLine(async () => {
  for (let i = 0; i < stmts.length; i += 200) await client.batch(stmts.slice(i, i + 200).map(([sql, ...a]) => ({ sql, args: fix(a) })), 'write');
});

let readyPromise;
export function ready() {
  readyPromise ||= (async () => {
    if (isLocal) await client.execute('PRAGMA journal_mode = WAL');
    await client.executeMultiple(SCHEMA);
  })();
  return readyPromise;
}
export { now } from './relogio.js';
