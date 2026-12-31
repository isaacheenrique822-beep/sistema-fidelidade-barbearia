// Agenda: horários livres, marcação e o passe livre (fura-fila).
import { db, tx } from './db.js';
import { RULES, LOOKS } from './ramo.js';
import { getSettings, servicesWith } from './settings.js';
import { RuleError, passeOf, agendaPerk, rewardMoved, price } from './jogo.js';
import { clock, now, localParts, at, addDays, weekdayOf, toMin, toTime, MIN, HOUR, DAY } from './relogio.js';

const OPEN = "('marcado','chegou','concluido')"; // ocupam a cadeira
export const minutesOf = (ids, services) => ids.reduce((a, id) => a + (services.find(s => s.id === id)?.min || 0), 0) || RULES.slotMinutes;
const overlaps = (a, from, to) => new Date(a.starts_at) < to && new Date(a.ends_at) > from;

const dayAppointments = (x, staffId, day) => x.all(`SELECT * FROM appointments WHERE staff_id=? AND local_day=? AND status IN ${OPEN} ORDER BY starts_at`, staffId, day);

// Todos os começos possíveis do dia, dentro do expediente.
function starts(settings, day, minutes) {
  const h = settings.hours[weekdayOf(day)];
  if (!h) return [];
  const out = [];
  for (let m = toMin(h[0]); m + minutes <= toMin(h[1]); m += RULES.slotMinutes) out.push(toTime(m));
  return out;
}

// Dá para usar o passe neste horário? Só se quem está nele puder ser encaixado por perto.
// Devolve { appointment, to } com a pessoa e o horário novo dela, ou { why } com o motivo.
async function displacement(x, { settings, day, list, from, to, customerId }) {
  const rule = settings.passe;
  const hit = list.filter(a => overlaps(a, from, to));
  if (hit.length !== 1) return { why: 'Aqui o passe mexeria com mais de uma pessoa.' };
  const a = hit[0];
  if (a.customer_id === customerId) return { why: 'Esse horário já é seu.' };
  if (a.status !== 'marcado') return { why: 'Esse atendimento já começou.' };
  if (a.via === 'passe') return { why: 'Quem está aqui também usou um passe.' };
  if (new Date(a.starts_at) - clock() < rule.avisoHoras * HOUR) return { why: `O passe só vale com ${rule.avisoHoras} horas de antecedência.` };
  if (list.filter(b => b.via === 'passe').length >= rule.porDia) return { why: 'O passe desse dia já foi usado por outra pessoa.' };
  const since = new Date(clock() - rule.protegeDias * DAY).toISOString();
  if (await x.get('SELECT 1 x FROM appointments WHERE customer_id=? AND moved_at>=?', a.customer_id, since)) return { why: 'Quem está aqui já trocou de horário há pouco tempo.' };
  // Encaixe: mesmo dia, mesmo barbeiro, o mais perto possível do horário original.
  const len = (new Date(a.ends_at) - new Date(a.starts_at)) / MIN;
  const best = starts(settings, day, len).map(t => {
    const s = at(day, t), e = new Date(s.getTime() + len * MIN);
    return { t, s, e, dist: Math.abs(s - new Date(a.starts_at)) / MIN };
  }).filter(o => o.dist && o.dist <= rule.maxMinutos && o.s - clock() >= rule.avisoHoras * HOUR
    && !(o.s < to && o.e > from) && !list.some(b => b.id !== a.id && overlaps(b, o.s, o.e)))
    .sort((p, q) => p.dist - q.dist || q.s - p.s)[0];
  return best ? { appointment: a, to: best } : { why: 'Não há encaixe perto para quem está nesse horário.' };
}

const lastDay = async (customerId, x) => addDays(localParts().day, (await agendaPerk(customerId, x)) ? RULES.bookDaysPerk : RULES.bookDays);

// Horários do dia para um barbeiro. state: 'livre', 'passe' (ocupado, mas o passe pega) ou 'ocupado'.
export async function slots({ customer, staffId, day, services: ids }) {
  const settings = await getSettings(), services = servicesWith(settings);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RuleError('Dia inválido.');
  const max = await lastDay(customer.id, db), minutes = minutesOf(ids, services);
  if (day < localParts().day || day > max) return { open: false, slots: [] };
  const list = await dayAppointments(db, staffId, day), out = [];
  for (const t of starts(settings, day, minutes)) {
    const from = at(day, t), to = new Date(from.getTime() + minutes * MIN);
    if (from - clock() < RULES.leadMinutes * MIN) continue;
    if (!list.some(a => overlaps(a, from, to))) { out.push({ time: t, state: 'livre' }); continue; }
    const d = await displacement(db, { settings, day, list, from, to, customerId: customer.id });
    out.push({ time: t, state: d.appointment ? 'passe' : 'ocupado', ...(d.why ? { why: d.why } : {}) });
  }
  return { open: !!settings.hours[weekdayOf(day)], minutes, slots: out };
}

// Próximos dias que aparecem no app. locked: só abre com a "Agenda antecipada".
export async function days(customer) {
  const settings = await getSettings(), today = localParts().day, max = await lastDay(customer.id, db);
  return Array.from({ length: RULES.bookDaysPerk + 1 }, (_, i) => addDays(today, i))
    .filter(d => settings.hours[weekdayOf(d)])
    .map(d => ({ day: d, locked: d > max }));
}

export async function book({ customer, staffId, day, time, services: ids, usePass = false, look = '' }) {
  return tx(async t => {
    const settings = await getSettings(t), services = servicesWith(settings);
    const list0 = Array.isArray(ids) ? ids.filter(i => services.some(s => s.id === i)) : [];
    if (!list0.length) throw new RuleError('Escolha pelo menos um serviço.');
    const chosen = price(list0, null, services).ids, minutes = minutesOf(chosen, services);
    const barber = await t.get('SELECT * FROM staff WHERE id=? AND active=1 AND chair=1', staffId);
    if (!barber) throw new RuleError('Escolha o barbeiro.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > await lastDay(customer.id, t)) throw new RuleError('Esse dia ainda não abriu para marcar.');
    if (!starts(settings, day, minutes).includes(time)) throw new RuleError('Esse horário não cabe no expediente.');
    const from = at(day, time), to = new Date(from.getTime() + minutes * MIN);
    if (from - clock() < RULES.leadMinutes * MIN) throw new RuleError('Esse horário já passou ou está em cima da hora.');
    const mine = await t.all("SELECT * FROM appointments WHERE customer_id=? AND status IN ('marcado','chegou') AND ends_at>=?", customer.id, now());
    if (mine.some(a => overlaps(a, from, to))) throw new RuleError('Você já tem um horário marcado nessa hora.', 409);
    if (mine.length >= RULES.maxOpen) throw new RuleError(`Você já tem ${RULES.maxOpen} horários marcados. Desmarque um para marcar outro.`, 409);

    const list = await dayAppointments(t, staffId, day);
    let moved = null, pass = null;
    if (list.some(a => overlaps(a, from, to))) {
      if (!usePass) throw new RuleError('Alguém acabou de pegar esse horário. Escolha outro.', 409);
      pass = await passeOf(customer.id, t);
      if (!pass) throw new RuleError('Você precisa do passe livre para pegar esse horário.', 403);
      const d = await displacement(t, { settings, day, list, from, to, customerId: customer.id });
      if (!d.appointment) throw new RuleError(d.why, 409);
      await t.run('UPDATE appointments SET starts_at=?, ends_at=?, moved_from=?, moved_at=?, moved_seen=0 WHERE id=?',
        d.to.s.toISOString(), d.to.e.toISOString(), d.appointment.starts_at, now(), d.appointment.id);
      moved = { ...d.appointment, to: d.to.s.toISOString() };
    }
    const last = await t.get('SELECT created_at FROM visits WHERE customer_id=? AND reversed_at IS NULL ORDER BY created_at DESC LIMIT 1', customer.id);
    const rebooked = !!last && clock() - new Date(last.created_at) <= RULES.rebookHours * HOUR;
    const r = await t.run('INSERT INTO appointments (customer_id, staff_id, services, starts_at, ends_at, local_day, via, rebooked, look, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      customer.id, staffId, JSON.stringify(chosen), from.toISOString(), to.toISOString(), day, moved ? 'passe' : 'normal', rebooked, LOOKS.some(l => l.id === look) ? look : '', now());
    if (moved) {
      await t.run("UPDATE rewards SET status='usado', used_at=?, used_appointment_id=? WHERE id=?", now(), r.id, pass.id);
      moved.bonus = await rewardMoved(t, moved);
    }
    // Se o horário estava livre, o passe continua guardado.
    return { id: r.id, startsAt: from.toISOString(), barber: barber.name, passUsed: !!moved, rebooked, moved };
  });
}

export async function cancelByCustomer(customer, id) {
  const a = await db.get("SELECT * FROM appointments WHERE id=? AND customer_id=? AND status='marcado'", id, customer.id);
  if (!a) throw new RuleError('Horário não encontrado.', 404);
  await db.run("UPDATE appointments SET status='cancelado' WHERE id=?", id);
  return a;
}
export async function sawMove(customer, id) {
  await db.run('UPDATE appointments SET moved_seen=1 WHERE id=? AND customer_id=?', id, customer.id);
}

// ---------- lado do barbeiro ----------
export async function setStatus(id, status, staff) {
  return tx(async t => {
    const a = await t.get('SELECT * FROM appointments WHERE id=?', id);
    if (!a || (staff.role !== 'dono' && a.staff_id !== staff.id)) throw new RuleError('Horário não encontrado.', 404);
    const from = { chegou: ['marcado'], marcado: ['chegou', 'faltou'], faltou: ['marcado'], cancelado: ['marcado', 'chegou'] }[status];
    if (!from?.includes(a.status)) throw new RuleError('Esse horário já mudou. Atualize a tela.', 409);
    if (status === 'chegou' && a.local_day > localParts().day) throw new RuleError('Esse horário é de outro dia.');
    if (status === 'faltou' && new Date(a.starts_at) > clock()) throw new RuleError('O horário ainda não chegou.');
    await t.run('UPDATE appointments SET status=?, arrived_at=? WHERE id=?', status, status === 'chegou' ? now() : null, id);
    // A barbearia desmarcou: quem usou o passe recebe de volta.
    if (status === 'cancelado' && a.via === 'passe') {
      await t.run("UPDATE rewards SET status='resgatado', used_at=NULL, used_appointment_id=NULL, expires_at=? WHERE used_appointment_id=?",
        new Date(clock().getTime() + RULES.useDays * DAY).toISOString(), id);
    }
  });
}

export async function dayBoard(day, staff) {
  const barbers = await db.all('SELECT id, name FROM staff WHERE active=1 AND chair=1 ORDER BY id');
  const list = await db.all(`SELECT a.*, c.name customer, c.code FROM appointments a JOIN customers c ON c.id=a.customer_id
    WHERE a.local_day=? AND a.status<>'cancelado' ORDER BY a.starts_at`, day);
  return { barbers, appointments: list.filter(a => staff.role === 'dono' || a.staff_id === staff.id).map(a => ({
    id: a.id, staffId: a.staff_id, customerId: a.customer_id, customer: a.customer, services: JSON.parse(a.services), startsAt: a.starts_at, endsAt: a.ends_at,
    status: a.status, via: a.via, movedFrom: a.moved_from, look: LOOKS.find(l => l.id === a.look)?.nome || '' })) };
}
