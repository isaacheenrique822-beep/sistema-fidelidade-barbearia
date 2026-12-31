import test from 'node:test';
import assert from 'node:assert/strict';
import { db, agenda, jogo, T, settings, client, go, give, barber, state } from './apoio.js';
const D = '2026-03-10', E = '2026-03-12'; // terça e quinta
const book = (c, time, x = {}) => agenda.book({ customer: c, staffId: 2, day: E, time, services: ['corte'], ...x });
const time = async id => T.localParts((await db.get('SELECT starts_at s FROM appointments WHERE id=?', id)).s).time;
const slot = async (c, t, x = {}) => (await agenda.slots({ customer: c, staffId: 2, day: E, services: ['corte'], ...x })).slots.find(s => s.time === t);
test.beforeEach(async () => { for (const t of ['rewards', 'stamps', 'visits', 'appointments']) await db.run(`DELETE FROM ${t}`); go(D, '10:00'); });

test('passe pega horário ocupado, encaixa a pessoa por perto e ela ganha carimbo', async () => {
  const a = await client('Ana Beto'), v = await client('Vip Silva'); const pass = await give(v, 't15');
  const x = await book(a, '18:00');
  assert.equal((await slot(v, '18:00')).state, 'passe');
  await assert.rejects(book(v, '18:00'), /acabou de pegar/);
  const r = await book(v, '18:00', { usePass: true });
  assert.equal(r.passUsed, true); assert.equal(await time(r.id), '18:00'); assert.equal(await time(x.id), '18:30');
  assert.equal((await db.get('SELECT status FROM rewards WHERE id=?', pass)).status, 'usado');
  const s = await state(a); assert.equal(s.trail.pos, 1); assert.equal(s.appointments[0].moved_seen, false); assert.ok(s.appointments[0].moved_from);
});

test('sem passe não fura; em horário livre o passe não é gasto', async () => {
  const a = await client(), v = await client(); await book(a, '18:00');
  await assert.rejects(book(v, '18:00', { usePass: true }), /precisa do passe/);
  await give(v, 't15'); assert.equal((await book(v, '15:00', { usePass: true })).passUsed, false); assert.ok(await jogo.passeOf(v.id));
});

test('proteções: 4 h, outro passe, 1 por dia, quem já foi trocado e quem já começou', async () => {
  const [a, b, v, w] = [await client(), await client(), await client(), await client()]; await give(v, 't15'); await give(w, 't15');
  const x = await book(a, '18:00'); await book(b, '11:00');
  await book(v, '18:00', { usePass: true });
  assert.match((await slot(w, '18:00')).why, /também usou um passe/);
  assert.match((await slot(w, '11:00')).why, /já foi usado/);
  // No outro barbeiro o limite do dia não vale, mas quem já foi trocado está protegido.
  await db.run('UPDATE appointments SET staff_id=3 WHERE id=?', x.id);
  assert.match((await agenda.slots({ customer: w, staffId: 3, day: E, services: ['corte'] })).slots.find(s => s.time === '18:30').why, /já trocou/);
  const c = await client(); await agenda.book({ customer: c, staffId: 3, day: E, time: '12:00', services: ['corte'] });
  go(E, '08:30'); assert.match((await agenda.slots({ customer: w, staffId: 3, day: E, services: ['corte'] })).slots.find(s => s.time === '12:00').why, /4 horas/);
});

test('não tira ninguém se não houver encaixe em até 2 h, nem mexe com duas pessoas', async () => {
  const v = await client(); await give(v, 't15');
  for (let m = T.toMin('15:00'); m <= T.toMin('19:30'); m += 30) await book(await client(), T.toTime(m));
  assert.match((await slot(v, '18:00')).why, /Não há encaixe/);
  await assert.rejects(book(v, '18:00', { usePass: true }), /Não há encaixe/); assert.ok(await jogo.passeOf(v.id));
  assert.match((await slot(v, '18:00', { services: ['combo'] })).why, /mais de uma pessoa/);
});

test('encaixe nunca cai por cima de outra pessoa nem do próprio passe', async () => {
  const v = await client(), a = await client(); await give(v, 't15');
  const x = await book(a, '17:00', { services: ['combo'] }); await book(await client(), '18:00'); await book(await client(), '16:30');
  await book(v, '17:30', { usePass: true });
  const list = await db.all('SELECT starts_at s, ends_at e FROM appointments ORDER BY starts_at');
  for (let i = 1; i < list.length; i++) assert.ok(list[i].s >= list[i - 1].e, 'horários se atropelaram');
  assert.equal(await time(x.id), '18:30');
});

test('duas pessoas no mesmo horário ao mesmo tempo: só uma leva', async () => {
  const r = await Promise.allSettled([book(await client(), '14:00'), book(await client(), '14:00'), book(await client(), '14:00')]);
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
});

test('barbearia desmarcou: o passe volta. Cliente desmarcou: não volta', async () => {
  const v = await client(), w = await client(); await give(v, 't15'); await give(w, 't15');
  await book(await client(), '18:00'); const r = await book(v, '18:00', { usePass: true });
  await agenda.setStatus(r.id, 'cancelado', barber); assert.ok(await jogo.passeOf(v.id));
  await book(await client(), '12:00'); const q = await book(w, '12:00', { usePass: true });
  await agenda.cancelByCustomer(w, q.id); assert.ok(!(await jogo.passeOf(w.id)));
});

test('agenda: domingo fechado, passado, limite de 2 horários e outro cliente não desmarca', async () => {
  const c = await client();
  assert.equal((await agenda.slots({ customer: c, staffId: 2, day: '2026-03-15', services: ['corte'] })).open, false);
  await assert.rejects(agenda.book({ customer: c, staffId: 2, day: D, time: '09:00', services: ['corte'] }), /já passou/);
  await assert.rejects(book(c, '19:45'), /não cabe/);
  const a = await book(c, '10:00'); await assert.rejects(agenda.cancelByCustomer(await client(), a.id), /não encontrado/);
  await assert.rejects(agenda.book({ customer: c, staffId: 3, day: E, time: '10:00', services: ['corte'] }), /já tem um horário/);
  await book(c, '12:00'); await assert.rejects(book(c, '14:00'), /2 horários/);
  assert.equal((await settings.getSettings()).passe.porDia, 1);
});
