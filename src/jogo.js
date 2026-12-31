// Motor do jogo: carimbos, trilha, missões e prêmios.
//
// Ideia central: nada de "saldo" guardado que pode ficar errado. O progresso é sempre
// recalculado do histórico de visitas (função fold). Desfazer uma visita, por exemplo,
// desfaz sozinho tudo o que ela tinha liberado.
import { db, tx } from './db.js';
import { GAMES, RULES, TRAIL, gameById, levelFor } from './ramo.js';
import { getSettings, servicesWith, gamesOn } from './settings.js';
import { clock, now, localParts, addDays, toMin, DAY, HOUR, MIN } from './relogio.js';

export class RuleError extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}
const plus = (ms, from = clock()) => new Date(new Date(from).getTime() + ms).toISOString();
const firstName = n => String(n).split(' ')[0];

// ---------- missões: como cada uma conta ----------
// Recebe o contador atual e a visita; devolve o contador novo. Chegou na meta, libera e zera.
// `prev` é a visita anterior. `v.missed` é uma falta (só interessa para algumas).
const MISSIONS = {
  sequencia: (n, v, prev) => (v.missed ? n : prev && new Date(v.created_at) - new Date(prev.created_at) <= RULES.streakGapDays * DAY ? n + 1 : 1),
  tranquila: (n, v) => (v.quiet ? n + 1 : n),
  marcado: (n, v) => (v.rebooked ? n + 1 : n),
  pontual: (n, v) => (v.missed || v.on_time === 0 ? 0 : v.on_time === 1 ? n + 1 : n),
  completo: (n, v) => (v.has?.includes('corte') && v.has.includes('barba') ? n + 1 : n),
};

// Lê o histórico em ordem e devolve onde o cliente está e tudo o que já liberou.
export function fold({ stamps, visits, missed = [], friends = [] }, settings, at = now()) {
  const on = new Set(gamesOn(settings).map(g => g.id));
  const after = (id, t) => on.has(id) && (!settings.since[id] || t >= settings.since[id]);
  const reached = [];

  // Trilha: anda um carimbo por vez; no fim recomeça; muito tempo parado também recomeça.
  let lap = 1, pos = 0, last = null;
  const rest = t => { if (last && pos && new Date(t) - new Date(last) > RULES.expireDays * DAY) { lap++; pos = 0; } };
  const line = [...stamps.map(s => ({ t: s.created_at, s })), ...visits.map(v => ({ t: v.created_at }))].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  for (const { t, s } of line) {
    rest(t); last = t;
    if (!s) continue;
    if (pos === TRAIL) { lap++; pos = 0; }
    pos++;
    const g = GAMES.find(x => x.casa === pos);
    if (g && after(g.id, t)) reached.push({ game: g.id, cycle: lap, visitId: s.visit_id });
  }
  rest(at);

  // Missões
  const list = [...visits, ...missed.map(a => ({ missed: true, created_at: a.starts_at }))].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const missions = {};
  for (const [id, step] of Object.entries(MISSIONS)) {
    const g = gameById(id);
    let n = 0, prev = null, times = 0;
    for (const v of list) {
      if (!after(id, v.created_at)) continue;
      n = step(n, v, prev);
      if (!v.missed) prev = v;
      if (n >= g.meta) { reached.push({ game: id, cycle: v.id, visitId: v.id }); times++; n = 0; }
    }
    // A sequência esfria se o cliente passar do prazo sem voltar.
    if (id === 'sequencia' && prev && new Date(at) - new Date(prev.created_at) > RULES.streakGapDays * DAY) n = 0;
    missions[id] = { n, meta: g.meta, times };
  }
  // Cardápio: serviços diferentes já feitos. Uma vez só.
  const tried = new Set(); let menuDone = false;
  for (const v of visits) {
    if (!after('cardapio', v.created_at)) continue;
    v.has.forEach(x => tried.add(x));
    if (!menuDone && tried.size >= gameById('cardapio').meta) { menuDone = true; reached.push({ game: 'cardapio', cycle: 1, visitId: v.id }); }
  }
  missions.cardapio = { n: Math.min(tried.size, gameById('cardapio').meta), meta: gameById('cardapio').meta, times: menuDone ? 1 : 0, tried: [...tried] };
  // Indicação: cada amigo que cortou pela primeira vez.
  const came = friends.filter(f => f.first && after('parceiro', f.first));
  came.forEach(f => reached.push({ game: 'parceiro', cycle: f.id, visitId: null }));
  missions.parceiro = { n: 0, meta: 1, times: came.length, waiting: friends.length - friends.filter(f => f.first).length };

  return { pos, lap, total: stamps.length, last, visits: visits.length, missions, reached };
}

// O que cada visita contém, já abrindo o combo em corte + barba.
const expand = (ids, services) => [...new Set(ids.flatMap(id => services.find(s => s.id === id)?.contem || []))];

export async function loadHistory(customerId, x = db) {
  const services = servicesWith(await getSettings(x));
  const stamps = await x.all('SELECT * FROM stamps WHERE customer_id=? AND reversed_at IS NULL ORDER BY created_at, id', customerId);
  const visits = (await x.all('SELECT * FROM visits WHERE customer_id=? AND reversed_at IS NULL ORDER BY created_at, id', customerId))
    .map(v => ({ ...v, services: JSON.parse(v.services), has: expand(JSON.parse(v.services), services) }));
  const missed = await x.all("SELECT id, starts_at FROM appointments WHERE customer_id=? AND status='faltou'", customerId);
  const friends = await x.all(`SELECT c.id, (SELECT MIN(created_at) FROM visits v WHERE v.customer_id=c.id AND v.reversed_at IS NULL) first
    FROM customers c WHERE c.referred_by=? AND c.verified_at IS NOT NULL`, customerId);
  return { stamps, visits, missed, friends };
}

// Recalcula e libera o que for novo. clean: também retira o que deixou de valer (visita desfeita).
export async function refresh(t, customerId, { clean = false } = {}) {
  const settings = await getSettings(t);
  const state = fold(await loadHistory(customerId, t), settings);
  const fresh = [];
  for (const r of state.reached) {
    const ins = await t.run('INSERT OR IGNORE INTO rewards (customer_id, game_id, cycle, created_at, expires_at) VALUES (?,?,?,?,?)',
      customerId, r.game, r.cycle, now(), plus(RULES.claimDays * DAY));
    if (ins.changes) fresh.push(r.game);
  }
  if (clean) {
    const ok = new Set(state.reached.map(r => `${r.game}:${r.cycle}`));
    // cycle 0 é o presente de quem foi indicado: não depende de visita.
    for (const r of await t.all("SELECT * FROM rewards WHERE customer_id=? AND status<>'usado' AND cycle<>0", customerId)) {
      if (!ok.has(`${r.game_id}:${r.cycle}`)) await t.run('DELETE FROM rewards WHERE id=?', r.id);
    }
  }
  return { state, fresh };
}

const addStamp = (t, customerId, kind, { visitId = null, appointmentId = null } = {}) =>
  t.run('INSERT INTO stamps (customer_id, kind, visit_id, appointment_id, local_day, created_at) VALUES (?,?,?,?,?,?)',
    customerId, kind, visitId, appointmentId, localParts().day, now());

// Presente de boas-vindas de quem veio por indicação (R$ 15 na primeira visita).
export async function welcomeReferred(customer) {
  const s = await getSettings();
  if (!customer.referred_by || s.off.includes('parceiro')) return false;
  const r = await db.run("INSERT OR IGNORE INTO rewards (customer_id, game_id, cycle, status, created_at, claimed_at, expires_at) VALUES (?,'parceiro',0,'resgatado',?,?,?)",
    customer.id, now(), now(), plus(RULES.useDays * DAY));
  return !!r.changes;
}

// "Gente boa": quem foi mudado de horário ganha um carimbo na hora.
export async function rewardMoved(t, appointment) {
  const s = await getSettings(t);
  if (s.off.includes('genteboa')) return { stamp: false, fresh: [] };
  await addStamp(t, appointment.customer_id, 'genteboa', { appointmentId: appointment.id });
  return { stamp: true, ...(await refresh(t, appointment.customer_id)) };
}

// ---------- aniversário e horário vazio ----------
export function isBirthdayWeek(birthdate, day) {
  if (!birthdate) return false;
  const [, m, d] = birthdate.split('-').map(Number), y = +day.slice(0, 4);
  const today = new Date(`${day}T12:00:00Z`);
  return [y - 1, y, y + 1].some(yr => Math.abs(today - Date.UTC(yr, m - 1, d, 12)) <= 3 * DAY);
}
async function birthdayOpen(x, c, settings) {
  const { day } = localParts();
  if (settings.off.includes('aniversario') || !isBirthdayWeek(c.birthdate, day)) return false;
  // Olha 300 dias para trás, e não "este ano", por causa da semana que cruza o réveillon.
  return !(await x.get("SELECT 1 x FROM stamps WHERE customer_id=? AND kind='aniversario' AND reversed_at IS NULL AND local_day>=?", c.id, addDays(day, -300)));
}
export function isQuiet(settings, date) {
  const { weekday, time } = localParts(date);
  return settings.quiet.days.includes(weekday) && toMin(time) < toMin(settings.quiet.until);
}

// ---------- fechar a conta ----------
// Aplica o prêmio na lista de serviços. Devolve preço, desconto e se a visita vale carimbo.
export function price(ids, reward, services) {
  const byId = id => services.find(s => s.id === id);
  ids = [...new Set(ids)];
  // Corte e barba separados viram o combo, que é mais barato.
  if (ids.includes('corte') && ids.includes('barba')) ids = ['combo', ...ids.filter(i => !['corte', 'barba', 'combo'].includes(i))];
  if (ids.includes('combo')) ids = ids.filter(i => i !== 'corte' && i !== 'barba');
  const p = reward && gameById(reward.game_id)?.premio;
  let off = 0, free = false;
  if (p?.tipo === 'servico') { if (!ids.includes(p.servico)) ids.push(p.servico); off = byId(p.servico).preco; }
  if (p?.tipo === 'gratis') {
    free = true;
    if (p.servico === 'combo') { ids = ['combo', ...ids.filter(i => !['corte', 'barba', 'combo'].includes(i))]; off = byId('combo').preco; }
    else {
      if (!ids.some(i => byId(i).contem.includes(p.servico))) ids.unshift(p.servico);
      off = byId(p.servico).preco;
    }
  }
  const total = ids.reduce((a, i) => a + byId(i).preco, 0);
  if (p?.tipo === 'desconto') off = p.valor;
  off = Math.min(off, total);
  return { ids, total, off, paid: total - off, stamp: !free && ids.some(i => byId(i).carimba) };
}
const checkServices = (ids, services) => {
  const list = Array.isArray(ids) ? ids.filter(i => services.some(s => s.id === i)) : [];
  if (!list.length) throw new RuleError('Escolha pelo menos um serviço.');
  return list;
};

// Prêmios que o barbeiro pode aplicar agora (o passe e a agenda antecipada são usados no app).
const AT_COUNTER = ['item', 'servico', 'desconto', 'gratis'];
export async function usableRewards(customerId, x = db) {
  const rows = await x.all("SELECT * FROM rewards WHERE customer_id=? AND status='resgatado' AND expires_at>=? ORDER BY expires_at", customerId, now());
  return rows.filter(r => AT_COUNTER.includes(gameById(r.game_id)?.premio.tipo));
}

// O barbeiro terminou: registra a visita, aplica o prêmio, dá o carimbo e roda o jogo.
export async function conclude({ customerId, appointmentId = null, staff, services: ids, rewardId = null }) {
  return tx(async t => {
    const settings = await getSettings(t), services = servicesWith(settings);
    const ap = appointmentId ? await t.get('SELECT * FROM appointments WHERE id=?', appointmentId) : null;
    if (appointmentId && !ap) throw new RuleError('Horário não encontrado.', 404);
    if (ap && !['marcado', 'chegou'].includes(ap.status)) throw new RuleError('Esse horário já foi fechado.', 409);
    if (ap && ap.local_day > localParts().day) throw new RuleError('Esse horário é de outro dia. Feche quando ele chegar.', 409);
    const c = await t.get('SELECT * FROM customers WHERE id=?', ap ? ap.customer_id : customerId);
    if (!c?.verified_at) throw new RuleError('Cliente não encontrado.', 404);
    let reward = null;
    if (rewardId) {
      reward = (await usableRewards(c.id, t)).find(r => r.id === Number(rewardId));
      if (!reward) throw new RuleError('Esse prêmio não está disponível para usar.', 409);
    }
    const bill = price(checkServices(ids, services), reward, services);
    const { day } = localParts();
    const start = ap ? ap.starts_at : now();
    const onTime = ap?.arrived_at ? (new Date(ap.arrived_at) <= new Date(new Date(ap.starts_at).getTime() + RULES.lateMinutes * MIN) ? 1 : 0) : null;
    const stampedToday = !!(await t.get("SELECT 1 x FROM stamps WHERE customer_id=? AND kind='visita' AND local_day=? AND reversed_at IS NULL", c.id, day));
    const v = await t.run('INSERT INTO visits (customer_id, staff_id, appointment_id, services, total, paid, quiet, on_time, rebooked, local_day, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      c.id, ap ? ap.staff_id : staff.id, ap?.id, JSON.stringify(bill.ids), bill.total, bill.paid, isQuiet(settings, start), onTime, ap?.rebooked || 0, day, now());
    if (ap) await t.run("UPDATE appointments SET status='concluido' WHERE id=?", ap.id);
    if (reward) await t.run("UPDATE rewards SET status='usado', used_at=?, used_visit_id=? WHERE id=?", now(), v.id, reward.id);
    const stamp = bill.stamp && !stampedToday;
    let birthday = false;
    if (stamp) {
      await addStamp(t, c.id, 'visita', { visitId: v.id });
      birthday = await birthdayOpen(t, c, settings);
      if (birthday) await addStamp(t, c.id, 'aniversario', { visitId: v.id });
    }
    const { state, fresh } = await refresh(t, c.id);
    // Primeira visita de quem foi indicado: o padrinho ganha.
    const ref = c.referred_by && state.visits === 1 ? { id: c.referred_by, ...(await refresh(t, c.referred_by)) } : null;
    return { visitId: v.id, customer: c, bill, stamp, birthday, reason: bill.stamp ? (stampedToday ? 'hoje' : '') : reward ? 'premio' : 'servico', pos: state.pos, lap: state.lap, fresh, referrer: ref?.fresh.length ? ref.id : null };
  });
}

// Desfazer: só quem lançou (ou o dono), e só nos primeiros minutos.
export async function undoVisit(visitId, staff) {
  return tx(async t => {
    const v = await t.get('SELECT * FROM visits WHERE id=? AND reversed_at IS NULL', visitId);
    if (!v || (staff.role !== 'dono' && v.staff_id !== staff.id)) throw new RuleError('Visita não encontrada.', 404);
    if (clock() - new Date(v.created_at) > RULES.undoMinutes * MIN) throw new RuleError('Passou do tempo de desfazer.', 409);
    await t.run('UPDATE visits SET reversed_at=? WHERE id=?', now(), v.id);
    await t.run('UPDATE stamps SET reversed_at=? WHERE visit_id=?', now(), v.id);
    await t.run("UPDATE rewards SET status='resgatado', used_at=NULL, used_visit_id=NULL WHERE used_visit_id=?", v.id);
    if (v.appointment_id) await t.run("UPDATE appointments SET status=CASE WHEN arrived_at IS NULL THEN 'marcado' ELSE 'chegou' END WHERE id=?", v.appointment_id);
    await refresh(t, v.customer_id, { clean: true });
    const c = await t.get('SELECT referred_by FROM customers WHERE id=?', v.customer_id);
    if (c.referred_by) await refresh(t, c.referred_by, { clean: true });
  });
}

// ---------- resgatar ----------
export async function claim(customerId, rewardId) {
  return tx(async t => {
    const r = await t.get("SELECT * FROM rewards WHERE id=? AND customer_id=? AND status='liberado' AND expires_at>=?", rewardId, customerId, now());
    if (!r) throw new RuleError('Esse prêmio não está mais disponível.', 404);
    const p = gameById(r.game_id).premio;
    // A agenda antecipada começa a valer na hora do resgate. Os outros esperam o uso.
    if (p.tipo === 'agenda') await t.run("UPDATE rewards SET status='usado', claimed_at=?, used_at=?, expires_at=? WHERE id=?", now(), now(), plus(p.dias * DAY), r.id);
    else await t.run("UPDATE rewards SET status='resgatado', claimed_at=?, expires_at=? WHERE id=?", now(), plus(RULES.useDays * DAY), r.id);
    return t.get('SELECT * FROM rewards WHERE id=?', r.id);
  });
}
export const passeOf = (customerId, x = db) => x.get("SELECT * FROM rewards WHERE customer_id=? AND game_id='t15' AND status='resgatado' AND expires_at>=? ORDER BY expires_at LIMIT 1", customerId, now());
export const agendaPerk = (customerId, x = db) => x.get("SELECT expires_at FROM rewards WHERE customer_id=? AND game_id='pontual' AND status='usado' AND expires_at>=? ORDER BY expires_at DESC LIMIT 1", customerId, now());

// ---------- o que o cliente vê ----------
const publicReward = r => ({ id: r.id, game: r.game_id, status: r.status, expiresAt: r.expires_at, gift: r.cycle === 0 });

// Marca leve de "mudou alguma coisa": o celular consulta isto enquanto o QR está aberto.
export async function pulse(customerId) {
  const r = await db.get(`SELECT (SELECT COALESCE(MAX(id),0) FROM visits WHERE customer_id=? AND reversed_at IS NULL) v,
    (SELECT COUNT(*) FROM stamps WHERE customer_id=? AND reversed_at IS NULL) s`, customerId, customerId);
  return `${r.v}.${r.s}`;
}

export async function summary(c) {
  const settings = await getSettings();
  const state = fold(await loadHistory(c.id), settings);
  const rewards = (await db.all("SELECT * FROM rewards WHERE customer_id=? AND status IN ('liberado','resgatado') AND expires_at>=? ORDER BY status DESC, expires_at", c.id, now())).map(publicReward);
  const appointments = await db.all(`SELECT a.id, a.services, a.starts_at, a.ends_at, a.status, a.via, a.moved_from, a.moved_seen, s.name barber, s.id barberId FROM appointments a
    JOIN staff s ON s.id=a.staff_id WHERE a.customer_id=? AND a.status IN ('marcado','chegou') AND a.ends_at>=? ORDER BY a.starts_at`, c.id, plus(-2 * HOUR));
  const lastVisit = await db.get('SELECT v.id, v.created_at, v.services, s.name barber, s.id barberId FROM visits v JOIN staff s ON s.id=v.staff_id WHERE v.customer_id=? AND v.reversed_at IS NULL ORDER BY v.created_at DESC LIMIT 1', c.id);
  const perk = await agendaPerk(c.id);
  return {
    visits: state.visits, level: levelFor(state.visits),
    trail: { pos: state.pos, lap: state.lap, size: TRAIL }, missions: state.missions, rewards,
    appointments: appointments.map(a => ({ ...a, services: JSON.parse(a.services), moved_seen: !!a.moved_seen })),
    lastVisit: lastVisit ? { ...lastVisit, services: JSON.parse(lastVisit.services) } : null,
    birthday: await birthdayOpen(db, c, settings), agendaUntil: perk?.expires_at || null,
    canRebook: !!lastVisit && clock() - new Date(lastVisit.created_at) < RULES.rebookHours * HOUR,
    expiresAt: state.pos && state.last ? plus(RULES.expireDays * DAY, state.last) : null, pulse: await pulse(c.id),
  };
}

export async function history(customerId) {
  const visits = await db.all(`SELECT v.created_at at, v.services, v.paid, s.name barber,
      (SELECT COUNT(*) FROM stamps x WHERE x.visit_id=v.id AND x.reversed_at IS NULL) stamps
    FROM visits v JOIN staff s ON s.id=v.staff_id WHERE v.customer_id=? AND v.reversed_at IS NULL`, customerId);
  const moved = await db.all("SELECT created_at at FROM stamps WHERE customer_id=? AND kind='genteboa' AND reversed_at IS NULL", customerId);
  const rewards = await db.all('SELECT game_id, claimed_at, used_at FROM rewards WHERE customer_id=? AND claimed_at IS NOT NULL', customerId);
  return [
    ...visits.map(v => ({ type: 'visita', at: v.at, services: JSON.parse(v.services), barber: v.barber, stamps: v.stamps })),
    ...moved.map(m => ({ type: 'genteboa', at: m.at, stamps: 1 })),
    ...rewards.map(r => ({ type: r.used_at ? 'usado' : 'resgatado', at: r.used_at || r.claimed_at, game: r.game_id })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 80);
}
export { firstName };
