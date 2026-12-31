import test from 'node:test';
import assert from 'node:assert/strict';
import { db, jogo, T, settings, client, go, cut, won, state, give, barber, agenda } from './apoio.js';
const D = '2026-03-03'; // uma terça
const day = i => T.addDays(D, i);

test('trilha libera nos carimbos 3, 5, 8, 10, 15 e 20, e recomeça', async () => {
  const c = await client(); const at = {};
  for (let i = 1; i <= 23; i++) { go(day(i * 40), '18:00'); const r = await cut(c); r.fresh.forEach(g => { at[`${g}.${r.lap}`] = i; }); }
  assert.deepEqual(at, { 't3.1': 3, 't5.1': 5, 't8.1': 8, 't10.1': 10, 't15.1': 15, 't20.1': 20, 't3.2': 23 });
  const s = await state(c);
  assert.equal(s.trail.pos, 3); assert.equal(s.trail.lap, 2); assert.equal(s.visits, 23); assert.equal(s.level.key, 'veterano');
});

test('um carimbo por dia, e corte grátis não carimba', async () => {
  const c = await client();
  go(D); assert.equal((await cut(c)).stamp, true);
  go(D, '18:00'); const again = await cut(c, ['barba']); assert.equal(again.stamp, false); assert.equal(again.reason, 'hoje');
  go(day(1)); const id = await give(c, 't10'); const free = await cut(c, ['corte'], { rewardId: id });
  assert.equal(free.stamp, false); assert.equal(free.bill.paid, 0);
  await assert.rejects(cut(c, ['corte'], { rewardId: id }), /não está disponível/);
  go(day(2)); assert.equal((await cut(c, ['sobrancelha'])).stamp, false);
});

test('conta: combo, serviço grátis, desconto e corte grátis dentro do combo', async () => {
  const S = settings.servicesWith(await settings.getSettings()), p = (ids, g) => { const r = jogo.price(ids, g && { game_id: g }, S); return [r.total, r.paid, r.stamp]; };
  assert.deepEqual(p(['corte', 'barba']), [70, 70, true]);
  assert.deepEqual(p(['corte'], 't5'), [60, 45, true]);
  assert.deepEqual(p(['corte'], 'tranquila'), [45, 35, true]);
  assert.deepEqual(p(['sobrancelha'], 'parceiro'), [15, 0, false]);
  assert.deepEqual(p(['combo'], 't10'), [70, 25, false]);
  assert.deepEqual(p(['corte'], 't20'), [70, 0, false]);
});

test('sequência: 3 visitas com até 30 dias; passou disso, zera', async () => {
  const c = await client();
  for (const d of [0, 25, 60, 80]) { go(day(d), '18:00'); await cut(c); }
  assert.ok(!(await won(c)).includes('sequencia'));
  assert.equal((await state(c)).missions.sequencia.n, 2);
  go(day(100), '18:00'); assert.ok((await cut(c)).fresh.includes('sequencia'));
  go(day(150)); assert.equal((await state(c)).missions.sequencia.n, 0);
});

test('hora tranquila, barba cabelo e bigode, e cardápio só uma vez', async () => {
  const c = await client();
  for (let i = 0; i < 3; i++) { go(day(i * 35), '10:00'); await cut(c, ['corte', 'barba']); } // terças de manhã
  let w = await won(c); assert.ok(w.includes('tranquila') && w.includes('completo'));
  go(day(4 * 35 + 4), '10:00'); await cut(c); // sábado: não conta
  assert.equal((await state(c)).missions.tranquila.n, 0);
  go(day(180), '18:00'); await cut(c, ['corte', 'sobrancelha']); go(day(220), '18:00'); assert.ok((await cut(c, ['corte', 'pezinho'])).fresh.includes('cardapio'));
  go(day(260), '18:00'); await cut(c, ['hidratacao', 'pigmentacao']);
  assert.equal((await won(c)).filter(g => g === 'cardapio').length, 1);
});

test('pontual: atraso e falta zeram; chegou certo 5 vezes, ganha', async () => {
  const c = await client();
  const go1 = async (d, late, miss) => {
    go(day(d - 1), '10:00'); const a = await agenda.book({ customer: c, staffId: 2, day: day(d), time: '17:00', services: ['corte'] });
    if (miss) { go(day(d), '19:00'); return agenda.setStatus(a.id, 'faltou', barber); }
    T.setClock(new Date(+T.at(day(d), '17:00') + late * T.MIN)); await agenda.setStatus(a.id, 'chegou', barber);
    go(day(d), '17:30'); return jogo.conclude({ appointmentId: a.id, staff: barber, services: ['corte'] });
  };
  const N = async () => (await state(c)).missions.pontual.n;
  await go1(7, 0); await go1(14, 4); assert.equal(await N(), 2);
  await go1(21, 9); assert.equal(await N(), 0);
  await go1(28, -5); await go1(35, 0, true); assert.equal(await N(), 0);
  let r; for (const d of [42, 49, 56, 63, 70]) r = await go1(d, 0);
  assert.ok(r.fresh.includes('pontual'));
});

test('já deixa marcado: precisa marcar em 24 h e aparecer, 2 vezes', async () => {
  const c = await client(); go(D, '16:00'); await cut(c);
  for (const d of [7, 14]) {
    go(day(d - 7), '20:00'); const a = await agenda.book({ customer: c, staffId: 2, day: day(d), time: '12:00', services: ['corte'] }); assert.equal(a.rebooked, true);
    go(day(d), '12:30'); await jogo.conclude({ appointmentId: a.id, staff: barber, services: ['corte'] });
  }
  assert.ok((await won(c)).includes('marcado'));
  go(day(17)); assert.equal((await agenda.book({ customer: c, staffId: 2, day: day(21), time: '12:00', services: ['corte'] })).rebooked, false);
});

test('indicação: os dois ganham, e o padrinho só quando o amigo corta', async () => {
  go(D); const a = await client('Padrinho Um'), b = await client('Amigo Dois', { ref: a.id });
  assert.equal(await jogo.welcomeReferred(b), true); assert.equal(await jogo.welcomeReferred(b), false);
  assert.deepEqual(await won(a), []);
  const r = await cut(b, ['corte'], { rewardId: (await jogo.usableRewards(b.id))[0].id });
  assert.equal(r.bill.paid, 30); assert.equal(r.referrer, a.id); assert.deepEqual(await won(a), ['parceiro']);
  go(day(1)); assert.equal((await cut(b)).referrer, null);
  // Desfazer não pode levar embora o presente de quem foi indicado.
  assert.deepEqual((await won(b)).filter(g => g === 'parceiro').length, 1);
});

test('aniversário: dobro uma vez, mesmo na virada do ano', async () => {
  const c = await client('Nasceu Dia Primeiro', { birthdate: '1990-01-01' });
  go('2026-12-30'); assert.equal((await cut(c)).birthday, true);
  go('2027-01-02'); assert.equal((await cut(c)).birthday, false);
  assert.equal((await state(c)).trail.pos, 3);
  go('2027-12-30'); assert.equal((await cut(c)).birthday, true);
});

test('desfazer volta carimbo, missão e prêmio usado', async () => {
  const c = await client();
  for (const d of [0, 40]) { go(day(d), '18:00'); await cut(c); }
  go(day(80), '18:00'); const id = await give(c, 'sequencia', 777); const r = await cut(c, ['corte'], { rewardId: id });
  assert.ok(r.fresh.includes('t3'));
  await assert.rejects(jogo.undoVisit(r.visitId, { id: 3, role: 'barbeiro' }), /não encontrada/);
  await db.run('DELETE FROM rewards WHERE id=0'); await jogo.undoVisit(r.visitId, barber);
  assert.ok(!(await won(c)).includes('t3')); assert.equal((await state(c)).trail.pos, 2);
  assert.ok((await cut(c)).fresh.includes('t3'));
  T.setClock(new Date(+T.clock() + 11 * T.MIN));
  await assert.rejects(jogo.undoVisit((await state(c)).lastVisit.id, barber), /Passou do tempo/);
});

test('4 meses parado: a trilha recomeça, o nível fica', async () => {
  const c = await client();
  for (let i = 0; i < 6; i++) { go(day(i * 10), '18:00'); await cut(c); }
  go(day(50 + 125)); let s = await state(c); assert.equal(s.trail.pos, 0); assert.equal(s.level.key, 'casa');
  await cut(c); s = await state(c); assert.equal(s.trail.pos, 1); assert.equal(s.trail.lap, 2);
});

test('gamificação desligada não libera; religada, só conta dali para a frente', async () => {
  const c = await client();
  go(D, '10:00'); await settings.saveSettings({ off: ['tranquila'] });
  for (let i = 0; i < 3; i++) { go(day(i * 35), '10:00'); await cut(c); }
  assert.ok(!(await won(c)).includes('tranquila'));
  go(day(75)); await settings.saveSettings({ off: [], since: { tranquila: T.now() } });
  go(day(105), '10:00'); await cut(c); assert.equal((await state(c)).missions.tranquila.n, 1); assert.ok(!(await won(c)).includes('tranquila'));
});

test('resgate: só do dono, uma vez, e a agenda antecipada abre 45 dias', async () => {
  go(D); const c = await client(), x = await client();
  const r = await db.run("INSERT INTO rewards (customer_id,game_id,cycle,created_at,expires_at) VALUES (?,'pontual',5,?,'2099-01-01')", c.id, T.now());
  await assert.rejects(jogo.claim(x.id, r.id), /não está mais/);
  const open = async () => (await agenda.days(c)).filter(d => !d.locked).at(-1).day;
  assert.ok(await open() <= day(15)); await jogo.claim(c.id, r.id); assert.ok(await open() > day(40));
  await assert.rejects(jogo.claim(c.id, r.id), /não está mais/);
});
