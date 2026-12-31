// Prepara um banco novo e vazio para cada arquivo de teste.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.QUIET = '1'; process.env.ADMIN_PASSWORD ||= 'senha-de-teste-1'; process.env.APP_SECRET ||= 'teste';
process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-teste-')), 't.db');
export const { db } = await import('../src/db.js');
export const { ensureSeed } = await import('../src/seed.js');
export const jogo = await import('../src/jogo.js');
export const agenda = await import('../src/agenda.js');
export const T = await import('../src/relogio.js');
export const settings = await import('../src/settings.js');
const { randomCode, randomSecret } = await import('../src/security.js');
await ensureSeed();
await db.run("INSERT OR IGNORE INTO staff (id,name,login,pass_hash,role,created_at) VALUES (2,'Marcão','marcao','x','barbeiro',?),(3,'Téo','teo','x','barbeiro',?)", T.now(), T.now());
export const barber = { id: 2, role: 'barbeiro' };
let n = 0;
export async function client(name = 'Fulano de Tal', { ref = null, birthdate = '' } = {}) {
  const r = await db.run('INSERT INTO customers (code,name,phone,birthdate,referred_by,secret,verified_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
    `CF-${randomCode(4)}`, name, `5521900${String(++n).padStart(6, '0')}`, birthdate, ref, randomSecret(), T.now(), T.now());
  return db.get('SELECT * FROM customers WHERE id=?', r.id);
}
export const go = (day, time = '16:00') => T.setClock(T.at(day, time));
export const cut = (c, services = ['corte'], extra = {}) => jogo.conclude({ customerId: c.id, staff: barber, services, ...extra });
export const won = async c => (await db.all('SELECT game_id FROM rewards WHERE customer_id=? ORDER BY id', c.id)).map(r => r.game_id);
export const state = c => jogo.summary(c);
// Libera e já resgata um prêmio, para testar o uso.
export async function give(c, game, cycle = 99) {
  const r = await db.run("INSERT INTO rewards (customer_id,game_id,cycle,status,created_at,claimed_at,expires_at) VALUES (?,?,?,'resgatado',?,?,'2099-01-01T00:00:00.000Z')", c.id, game, cycle, T.now(), T.now());
  return r.id;
}
