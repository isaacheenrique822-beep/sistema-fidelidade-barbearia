// Cria demo/dados.json rodando as regras de verdade com o relógio simulado.
// Uso: npm run demo:gerar
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = '1'; process.env.QUIET = '1'; process.env.ADMIN_PASSWORD = 'so-para-gerar';
process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barbearia-')), 'demo.db');
const { db } = await import('../src/db.js');
const { ensureSeed } = await import('../src/seed.js');
const { conclude, claim, usableRewards } = await import('../src/jogo.js');
const { book } = await import('../src/agenda.js');
const { setClock, clock, localParts, addDays, weekdayOf, at, toMin, toTime, now, MIN, HOUR } = await import('../src/relogio.js');
const { DEFAULTS } = await import('../src/settings.js');
const { SERVICES, RULES } = await import('../src/ramo.js');
const { randomCode, randomSecret } = await import('../src/security.js');

let seed = 20261230;
const rand = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rnd = n => Math.floor(rand() * n), pick = a => a[rnd(a.length)];
const weighted = l => { let r = rand() * l.reduce((a, x) => a + x[1], 0); for (const [v, w] of l) if ((r -= w) < 0) return v; return l[0][0]; };

await ensureSeed();
const BASE = localParts().day, NOW = new Date();
const BARBERS = [2, 3, 4];
const FIRST = ['André', 'Caio', 'Danilo', 'Eduardo', 'Fábio', 'Gustavo', 'Henrique', 'Igor', 'João', 'Kaique', 'Leandro', 'Matheus', 'Nando', 'Otávio', 'Paulo', 'Renan', 'Samuel', 'Thiago', 'Vitor', 'Wesley', 'Yuri', 'Murilo', 'Felipe', 'Rodrigo', 'Alan'];
const LAST = ['Silva', 'Souza', 'Oliveira', 'Santos', 'Lima', 'Pereira', 'Costa', 'Almeida', 'Ribeiro', 'Carvalho', 'Gomes', 'Martins', 'Araújo', 'Barbosa', 'Rocha'];
const open = d => DEFAULTS.hours[weekdayOf(d)];
const nextOpen = d => { while (!open(d)) d = addDays(d, 1); return d; };

let phoneN = 0;
async function customer(name, createdDay, { ref = null, birthdate } = {}) {
  setClock(at(createdDay, '10:00'));
  const bd = birthdate ?? `${1975 + rnd(32)}-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`;
  // Telefones 9000-xxxx: não são de ninguém, só da demonstração.
  const phone = `552199000${String(++phoneN).padStart(4, '0')}`;
  const r = await db.run('INSERT INTO customers (code, name, phone, birthdate, consent_marketing, referred_by, secret, demo, verified_at, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)',
    `CF-${randomCode(4)}`, name, phone, bd, rand() < 0.8, ref, randomSecret(), now(), now());
  return db.get('SELECT * FROM customers WHERE id=?', r.id);
}
const minutes = ids => ids.reduce((a, i) => a + SERVICES.find(s => s.id === i).min, 0) || 30;
async function freeSlot(staff, day, ids, prefer) {
  const h = open(day); if (!h) return null;
  const list = await db.all("SELECT starts_at, ends_at FROM appointments WHERE staff_id=? AND local_day=? AND status<>'cancelado'", staff, day), len = minutes(ids), out = [];
  for (let m = toMin(h[0]); m + len <= toMin(h[1]); m += 30) {
    const s = at(day, toTime(m)), e = new Date(+s + len * MIN);
    if (!list.some(a => new Date(a.starts_at) < e && new Date(a.ends_at) > s)) out.push([m, s, e]);
  }
  if (!out.length) return null;
  const want = prefer ?? weighted([[toMin('11:00'), 2], [toMin('14:00'), 2], [toMin('17:00'), 4], [toMin('18:30'), 5]]) + rnd(5) * 30 - 60;
  return out.sort((a, b) => Math.abs(a[0] - want) - Math.abs(b[0] - want))[0];
}
async function appointment(c, staff, day, ids, { prefer, rebooked = false, look = '' } = {}) {
  const s = await freeSlot(staff, day, ids, prefer); if (!s) return null;
  const r = await db.run('INSERT INTO appointments (customer_id, staff_id, services, starts_at, ends_at, local_day, rebooked, look, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    c.id, staff, JSON.stringify(ids), s[1].toISOString(), s[2].toISOString(), day, rebooked, look, new Date(+s[1] - 3 * 24 * HOUR).toISOString());
  return { id: r.id, start: s[1], end: s[2] };
}
const services = () => { const main = weighted([['corte', 62], ['combo', 28], ['barba', 10]]); return [main, ...(rand() < 0.16 ? ['sobrancelha'] : []), ...(rand() < 0.06 ? ['hidratacao'] : []), ...(rand() < 0.05 ? ['pigmentacao'] : [])]; };

// Uma visita inteira: marca, chega, corta, e às vezes resgata e usa prêmio.
async function visit(c, staff, day, ids, { late = 0.15, prefer, rebooked, claimChance = 0.75, use = 0.7, miss = 0 } = {}) {
  const a = await appointment(c, staff, day, ids, { prefer, rebooked }); if (!a) return false;
  if (+a.end > +NOW) { await db.run('DELETE FROM appointments WHERE id=?', a.id); return false; }
  if (rand() < miss) { await db.run("UPDATE appointments SET status='faltou' WHERE id=?", a.id); return false; }
  setClock(new Date(+a.start + (rand() < late ? 12 : -4) * MIN));
  await db.run("UPDATE appointments SET status='chegou', arrived_at=? WHERE id=?", now(), a.id);
  setClock(a.end);
  const reward = rand() < use ? (await usableRewards(c.id))[0] : null;
  await conclude({ appointmentId: a.id, staff: { id: staff }, services: ids, rewardId: reward?.id });
  setClock(new Date(+a.end + 5 * MIN));
  for (const r of await db.all("SELECT id FROM rewards WHERE customer_id=? AND status='liberado' AND expires_at>=?", c.id, now())) if (rand() < claimChance) await claim(c.id, r.id);
  return true;
}
// Vem `n` vezes, de `gap` em `gap` dias, terminando perto de hoje.
async function regular(c, n, gap, lastAgo, opt = {}) {
  let done = 0;
  for (let i = n - 1; i >= 0; i--) {
    let day = nextOpen(addDays(BASE, -lastAgo - i * gap + (opt.fixed ? 0 : rnd(5) - 2)));
    if (day > BASE) day = BASE;
    if (await visit(c, opt.staff ?? pick(BARBERS), day, opt.services?.(i) ?? services(), opt)) done++;
  }
  return done;
}

// ---------- quatro clientes para mostrar ----------
const rafael = await customer('Rafael Moura', addDays(BASE, -330), { birthdate: '1994-06-11' });
await regular(rafael, 14, 21, 13, { fixed: true, staff: 2, late: 0, use: 1, claimChance: 1, prefer: toMin('18:00'), services: i => (i % 5 === 0 ? ['combo'] : ['corte']) });
const diego = await customer('Diego Santana', addDays(BASE, -400), { birthdate: '1990-09-02' });
await regular(diego, 16, 20, 9, { fixed: true, staff: 2, late: 0.1, use: 1, claimChance: 1, prefer: toMin('17:00'), services: () => ['corte'] });
const lucas = await customer('Lucas Ferreira', addDays(BASE, -120), { birthdate: '1998-03-25' });
await regular(lucas, 4, 22, 16, { fixed: true, staff: 2, use: 0, claimChance: 0, prefer: toMin('16:00'), services: () => ['corte'] });
const bruno = await customer('Bruno Teixeira', addDays(BASE, -34), { ref: rafael.id, birthdate: '2001-11-08' });
await regular(bruno, 2, 24, 6, { fixed: true, staff: 3, use: 0, claimChance: 0, services: () => ['corte'] });

// ---------- a clientela ----------
const used = new Set();
const all = [];
for (let i = 0; i < 64; i++) {
  let name; do { name = `${pick(FIRST)} ${pick(LAST)}`; } while (used.has(name)); used.add(name);
  const kind = weighted([['fiel', 34], ['normal', 34], ['sumido', 18], ['novo', 14]]);
  const [n, gap, ago] = { fiel: [6 + rnd(16), 14 + rnd(9), rnd(14)], normal: [2 + rnd(7), 24 + rnd(14), rnd(28)], sumido: [1 + rnd(5), 25 + rnd(15), 35 + rnd(60)], novo: [1, 1, rnd(12)] }[kind];
  const c = await customer(name, addDays(BASE, -ago - n * gap - 3), { ref: rand() < 0.18 && all.length ? pick(all).id : null });
  await regular(c, n, gap, ago, { staff: pick(BARBERS), miss: 0.05, rebooked: rand() < 0.3 });
  all.push(c);
}

// ---------- agenda dos próximos dias ----------
setClock(NOW);
const soon = [...all].sort(() => rand() - 0.5);
let k = 0;
for (let d = 0; d <= 20; d++) {
  const day = addDays(BASE, d); if (!open(day)) continue;
  for (const staff of BARBERS) {
    const load = d === 0 ? 9 : Math.max(1, 13 - d + rnd(3));
    for (let i = 0; i < load; i++) await appointment(soon[k++ % soon.length], staff, day, services(), { look: rand() < 0.12 ? pick(['degrade', 'social', 'topete']) : '' });
  }
}
// O Lucas marcou 18h; o Diego usou um passe e ele foi encaixado perto.
const target = nextOpen(addDays(BASE, 2));
await db.run("DELETE FROM appointments WHERE staff_id=2 AND local_day=? AND starts_at>=? AND starts_at<?", target, at(target, '17:00').toISOString(), at(target, '19:30').toISOString());
const la = await book({ customer: lucas, staffId: 2, day: target, time: '18:00', services: ['corte'] });
await db.run('UPDATE appointments SET created_at=? WHERE id=?', new Date(+NOW - 4 * 24 * HOUR).toISOString(), la.id);
const vip = await customer('Marcelo Nogueira', addDays(BASE, -390), { birthdate: '1988-02-14' });
await regular(vip, 15, 24, 20, { fixed: true, staff: 2, use: 0, claimChance: 1, services: () => ['corte'] });
setClock(new Date(+NOW - 3 * HOUR));
const r = await book({ customer: vip, staffId: 2, day: target, time: '18:00', services: ['corte'], usePass: true });
if (!r.passUsed) throw new Error('o passe da demonstração não mexeu em ninguém');
setClock(NOW);
await book({ customer: rafael, staffId: 2, day: nextOpen(addDays(BASE, 3)), time: (await free(2, nextOpen(addDays(BASE, 3)))), services: ['corte'] });
async function free(staff, day) { const s = await freeSlot(staff, day, ['corte'], toMin('18:00')); return localParts(s[1]).time; }

// ---------- salva ----------
const { summary } = await import('../src/jogo.js');
const state = async c => (await summary(await db.get('SELECT * FROM customers WHERE id=?', c.id)));
for (const c of [rafael, diego, lucas, bruno]) { const s = await state(c); console.log(c.name, `carimbo ${s.trail.pos}/20 volta ${s.trail.lap}`, s.rewards.map(x => `${x.game}:${x.status}`).join(' '), s.appointments.length, 'marcados'); }
const people = [
  { id: rafael.id, name: 'Rafael', text: 'Está a 1 carimbo do passe livre' },
  { id: diego.id, name: 'Diego', text: 'Tem o passe livre para usar na agenda' },
  { id: lucas.id, name: 'Lucas', text: 'Perdeu o horário para um passe e ganhou 1 carimbo' },
  { id: bruno.id, name: 'Bruno', text: 'Cliente novo, veio por indicação do Rafael' },
];
const tables = {};
for (const t of ['customers', 'appointments', 'visits', 'stamps', 'rewards']) { const rows = await db.all(`SELECT * FROM ${t}`); tables[t] = { cols: Object.keys(rows[0]), rows: rows.map(Object.values) }; }
fs.mkdirSync('demo', { recursive: true });
fs.writeFileSync('demo/dados.json', JSON.stringify({ base: BASE, people, tables }));
console.log(Object.entries(tables).map(([t, v]) => `${t}: ${v.rows.length}`).join(', '), `${Math.round(fs.statSync('demo/dados.json').size / 1024)} KB`);
void clock; void RULES;
