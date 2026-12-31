// Números do painel do dono.
import { db } from './db.js';
import { GAMES, LEVELS, TRAIL, levelFor, gameById } from './ramo.js';
import { getSettings, servicesWith, gamesOn } from './settings.js';
import { fold } from './jogo.js';
import { clock, now, DAY, localParts, addDays } from './relogio.js';

const group = (rows, key) => { const m = new Map(); for (const r of rows) { const k = r[key]; (m.get(k) || m.set(k, []).get(k)).push(r); } return id => m.get(id) || []; };
const ago = d => new Date(clock().getTime() - d * DAY).toISOString();

// Situação de todos os clientes, com poucas consultas.
export async function customersState() {
  const settings = await getSettings(), services = servicesWith(settings);
  const [customers, stamps, visits, missed, rewards] = await Promise.all([
    db.all('SELECT id, code, name, phone, birthdate, consent_marketing, referred_by, created_at FROM customers WHERE verified_at IS NOT NULL'),
    db.all('SELECT customer_id, visit_id, created_at FROM stamps WHERE reversed_at IS NULL ORDER BY created_at, id'),
    db.all('SELECT * FROM visits WHERE reversed_at IS NULL ORDER BY created_at, id'),
    db.all("SELECT id, customer_id, starts_at FROM appointments WHERE status='faltou'"),
    db.all("SELECT customer_id, game_id, status FROM rewards WHERE status IN ('liberado','resgatado') AND expires_at>=?", now()),
  ]);
  const vs = visits.map(v => { const ids = JSON.parse(v.services); return { ...v, services: ids, has: [...new Set(ids.flatMap(i => services.find(s => s.id === i)?.contem || []))] }; });
  const byS = group(stamps, 'customer_id'), byV = group(vs, 'customer_id'), byM = group(missed, 'customer_id'), byR = group(rewards, 'customer_id');
  const refs = group(customers.filter(c => c.referred_by), 'referred_by');
  return customers.map(c => {
    const v = byV(c.id), last = v.at(-1);
    const st = fold({ stamps: byS(c.id), visits: v, missed: byM(c.id), friends: refs(c.id).map(f => ({ id: f.id, first: byV(f.id)[0]?.created_at })) }, settings);
    const idle = last ? Math.floor((clock() - new Date(last.created_at)) / DAY) : null;
    const ms = GAMES.filter(g => g.casa > st.pos).sort((a, b) => a.casa - b.casa)[0];
    return { id: c.id, code: c.code, name: c.name, phone: c.phone, consent: !!c.consent_marketing, visits: v.length, level: levelFor(v.length).label,
      pos: st.pos, lap: st.lap, next: ms ? { left: ms.casa - st.pos, title: ms.premio.titulo } : null, spent: v.reduce((a, x) => a + x.paid, 0),
      last: last?.created_at || null, idle, open: byR(c.id).map(r => gameById(r.game_id).premio.titulo),
      segment: idle == null ? 'novo' : idle <= 30 ? 'ativo' : idle <= 60 ? 'risco' : 'sumido' };
  });
}

export async function overview(days) {
  const settings = await getSettings();
  const from = ago(days), prev = ago(days * 2);
  const [visits, appts, rewards, customers] = await Promise.all([
    db.all('SELECT customer_id, paid, quiet, rebooked, local_day, created_at FROM visits WHERE reversed_at IS NULL ORDER BY created_at'),
    db.all("SELECT status, via, moved_at, starts_at FROM appointments WHERE starts_at>=? AND starts_at<?", from, now()),
    db.all("SELECT game_id, status, created_at, claimed_at, used_at FROM rewards"),
    customersState(),
  ]);
  const cur = visits.filter(v => v.created_at >= from), old = visits.filter(v => v.created_at >= prev && v.created_at < from);
  const sum = a => a.reduce((x, v) => x + v.paid, 0), share = (a, f) => (a.length ? a.filter(f).length / a.length : null);
  // Voltou em 30 dias: olha as visitas que já tiveram 30 dias para gerar uma volta.
  const byC = group(visits, 'customer_id'); let could = 0, did = 0;
  for (const v of visits) {
    if (v.created_at < ago(30 + Math.max(days, 60)) || v.created_at > ago(30)) continue;
    could++;
    if (byC(v.customer_id).some(o => o.created_at > v.created_at && new Date(o.created_at) - new Date(v.created_at) <= 30 * DAY)) did++;
  }
  const done = appts.filter(a => ['concluido', 'faltou'].includes(a.status));
  const used = rewards.filter(r => r.used_at && r.used_at >= from);
  const cost = used.reduce((a, r) => a + gameById(r.game_id).custo, 0);
  // Visitas por semana, para o gráfico.
  const weeks = Array.from({ length: Math.min(12, Math.ceil(days / 7)) }, (_, i, a = Math.min(12, Math.ceil(days / 7)) - 1 - i) => {
    const to = addDays(localParts().day, -7 * a), start = addDays(to, -6);
    return { from: start, to, n: visits.filter(v => v.local_day >= start && v.local_day <= to).length };
  });
  const marks = [0, ...GAMES.filter(g => g.casa).map(g => g.casa)];
  const trail = marks.map((m, i) => ({ from: m, to: (marks[i + 1] ?? TRAIL + 1) - 1, title: gameById(`t${m}`)?.premio.titulo || 'Ainda sem prêmio',
    n: customers.filter(c => c.visits && c.pos >= m && c.pos < (marks[i + 1] ?? TRAIL + 1)).length }));
  return {
    kpis: {
      returnRate: could ? did / could : null, visits: cur.length, visitsPrev: old.length, revenue: sum(cur), revenuePrev: sum(old),
      noShow: share(done, a => a.status === 'faltou'), quiet: share(cur, v => v.quiet), quietPrev: share(old, v => v.quiet), rebooked: share(cur, v => v.rebooked),
      customers: customers.length, prizes: used.length, prizeCost: cost, costShare: sum(cur) ? cost / sum(cur) : null, passes: appts.filter(a => a.via === 'passe').length,
    },
    todo: { perto: customers.filter(c => c.next?.left === 1 && c.segment !== 'novo').length, risco: customers.filter(c => c.segment === 'risco').length, sumido: customers.filter(c => c.segment === 'sumido').length,
      parado: customers.filter(c => c.open.length).length },
    weeks, trail, levels: LEVELS.map(l => ({ label: l.label, n: customers.filter(c => c.level === l.label).length })), gamesOn: gamesOn(settings).length,
  };
}

// Resultado de cada gamificação.
export async function gamesReport() {
  const settings = await getSettings();
  const r = await db.all("SELECT game_id, COUNT(*) won, SUM(claimed_at IS NOT NULL) claimed, SUM(used_at IS NOT NULL) used FROM rewards GROUP BY game_id");
  const auto = await db.all("SELECT kind, COUNT(*) n FROM stamps WHERE reversed_at IS NULL AND kind IN ('aniversario','genteboa') GROUP BY kind");
  const ticket = (await db.get("SELECT AVG(total) t FROM visits WHERE reversed_at IS NULL")).t || servicesWith(settings)[0].preco;
  const trail = GAMES.filter(g => g.casa).reduce((a, g) => a + (settings.off.includes(g.id) ? 0 : g.custo), 0);
  return {
    // Quanto custa uma volta completa da trilha, contra o que o cliente gastou para chegar lá.
    trail: { cost: trail, revenue: ticket * TRAIL, share: trail / (ticket * TRAIL), ticket },
    games: GAMES.map(g => {
      const x = r.find(y => y.game_id === g.id), n = auto.find(y => y.kind === g.id)?.n || 0;
      return { ...g, on: !settings.off.includes(g.id), won: x?.won || n, claimed: x?.claimed || n, used: x?.used || n };
    }),
  };
}
