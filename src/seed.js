// Dados iniciais (dono) e demonstração.
// A demonstração é um retrato pronto (demo/dados.json), criado rodando as regras de verdade
// num relógio simulado (test/gerar-demo.js). Aqui ele só é carregado, com as datas trazidas para hoje.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, batch, ready } from './db.js';
import { VERCEL, SHOWCASE, DEMO } from './ambiente.js';
import { hashPassword, showcasePass } from './security.js';
import { RuleError } from './jogo.js';
import { now, localParts, DAY } from './relogio.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo', 'dados.json');
export const DEMO_BARBERS = ['Marcão', 'Juninho', 'Téo'];
const randomPw = () => crypto.randomBytes(7).toString('base64url');

export async function ensureSeed() {
  await ready();
  if (await db.get('SELECT 1 x FROM staff LIMIT 1')) return;
  if (VERCEL && !DEMO && !process.env.ADMIN_PASSWORD) throw new RuleError('Configure ADMIN_PASSWORD nas variáveis do Vercel e publique de novo.', 503);
  const pw = process.env.ADMIN_PASSWORD || randomPw();
  const add = (id, name, login, pass, role, chair) => ['INSERT OR IGNORE INTO staff (id, name, login, pass_hash, role, chair, created_at) VALUES (?,?,?,?,?,?,?)', id, name, login, SHOWCASE ? hashPassword(showcasePass(login).pw, showcasePass(login).salt) : hashPassword(pass), role, chair, now()];
  await batch([add(1, 'Dono', 'dono', pw, 'dono', 0),
    ...(DEMO ? DEMO_BARBERS.map((n, i) => add(i + 2, n, `barbeiro${i + 1}`, randomPw(), 'barbeiro', 1)) : [])]);
  if (process.env.ADMIN_PASSWORD || VERCEL) return;
  const f = path.resolve('data/senha-do-dono.txt');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `Painel e tela do barbeiro\nusuário: dono\nsenha: ${pw}\n`, { mode: 0o600 });
  console.log(`Senha do dono em ${f}`);
}

// ---------- demonstração ----------
const TABLES = {
  customers: ['created_at', 'verified_at'], appointments: ['starts_at', 'ends_at', 'moved_from', 'moved_at', 'arrived_at', 'created_at'],
  visits: ['created_at'], stamps: ['created_at'], rewards: ['created_at', 'expires_at', 'claimed_at', 'used_at'],
};
const daysApart = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / DAY);
const shiftIso = (v, d) => (v ? new Date(new Date(v).getTime() + d * DAY).toISOString() : v);

export async function prepareDemo() {
  const today = localParts().day;
  const mark = await db.get("SELECT value FROM settings WHERE key='demo'");
  if (!mark) {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    // Anda de 7 em 7 dias, para sábado continuar sendo sábado.
    const shift = Math.floor(daysApart(data.base, today) / 7) * 7, stmts = [];
    for (const [table, dates] of Object.entries(TABLES)) {
      const { cols, rows } = data.tables[table];
      for (const r of rows) stmts.push([`INSERT OR IGNORE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
        ...cols.map((c, i) => (dates.includes(c) ? shiftIso(r[i], shift) : c === 'local_day' ? shiftIso(`${r[i]}T12:00:00Z`, shift).slice(0, 10) : r[i]))]);
    }
    stmts.push(["INSERT OR REPLACE INTO settings (key, value) VALUES ('demo', ?)", JSON.stringify({ base: new Date(new Date(`${data.base}T12:00:00Z`).getTime() + shift * DAY).toISOString().slice(0, 10), people: data.people })]);
    await batch(stmts);
  } else {
    // Passou uma semana ou mais: traz tudo para perto de hoje.
    const m = JSON.parse(mark.value), shift = Math.floor(daysApart(m.base, today) / 7) * 7;
    if (shift > 0) {
      const mv = c => `${c}=CASE WHEN ${c} IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', ${c}, '+${shift} days') END`;
      await batch([...Object.entries(TABLES).map(([t, dates]) => [`UPDATE ${t} SET ${dates.map(mv).join(', ')}${['appointments', 'visits', 'stamps'].includes(t) ? `, local_day=date(local_day, '+${shift} days')` : ''} WHERE ${t === 'customers' ? 'demo=1' : 'customer_id IN (SELECT id FROM customers WHERE demo=1)'}`]),
        ["UPDATE settings SET value=? WHERE key='demo'", JSON.stringify({ ...m, base: new Date(new Date(`${m.base}T12:00:00Z`).getTime() + shift * DAY).toISOString().slice(0, 10) })]]);
    }
  }
  // Horário de mentira que já passou conta como atendido.
  await db.run("UPDATE appointments SET status='concluido' WHERE status IN ('marcado','chegou') AND ends_at<? AND customer_id IN (SELECT id FROM customers WHERE demo=1)", now());
}
export async function demoPeople() {
  const m = await db.get("SELECT value FROM settings WHERE key='demo'");
  return { people: m ? JSON.parse(m.value).people : [] };
}
export async function wipeDemo() {
  await batch([...['rewards', 'stamps', 'visits', 'appointments', 'events', 'messages', 'otps'].map(t => [`DELETE FROM ${t}`]), ['UPDATE customers SET referred_by=NULL'], ['DELETE FROM customers'], ["DELETE FROM settings WHERE key IN ('demo','app')"]]);
}
