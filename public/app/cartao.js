// O cartão no dia a dia: início, QR, comemoração do carimbo e extrato.
import { api, $, esc, fmtDate, fmtDateTime } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { app, S, replace, every, listen, onLeave, showTabs, needMe, loadMe, refreshQuietly, hero, pageHead, trailCard, nextMile, plural, game, serviceNames, hour, wday, dnum, longDay } from './core.js';
import { ticket, bindTickets, challenge, progress } from './premios.js';

export const row = (href, ic, title, text, cls = '') => `<a class="banner ${cls}" href="${href}"><span class="ic">${icon(ic)}</span><span class="tx"><b>${title}</b><small>${text}</small></span>${icon('next', 'go')}</a>`;
export const appointmentCard = (a, action = '') => `<article class="appt"><div class="d"><small>${wday(a.starts_at).toUpperCase()}</small><b>${dnum(a.starts_at)}</b></div>
  <div class="tx"><b>${hour(a.starts_at)} com ${esc(a.barber)}</b><small>${esc(serviceNames(a.services))}${a.via === 'passe' ? '<br>Marcado com o passe livre' : ''}</small></div>${action}</article>`;

function headline(s) {
  const fresh = s.rewards.filter(r => r.status === 'liberado').length, next = nextMile(s.trail.pos);
  if (fresh) return [plural(fresh, 'Prêmio liberado', `${fresh} prêmios liberados`), 'Resgate e use na próxima visita.'];
  if (s.birthday) return ['É a sua semana!', 'Feliz aniversário. O próximo carimbo vale em dobro.'];
  if (next) { const n = next.casa - s.trail.pos; return [`${plural(n, 'Falta', 'Faltam')} ${n} ${plural(n, 'carimbo', 'carimbos')}`, `para ganhar: ${esc(next.premio.titulo)}.`]; }
  return ['Trilha completa!', 'O próximo carimbo começa outra volta.'];
}
// Quem usou o passe entrou no lugar dele: explica, mostra o ganho e deixa trocar.
const movedCard = a => `<section class="moved"><b>Seu horário mudou para ${hour(a.starts_at)}</b><p>Um cliente usou o passe livre no horário das ${hour(a.moved_from)}. É o mesmo dia, ${esc(longDay(a.starts_at))}, com o mesmo barbeiro. Pela troca, você ganhou <b style="display:inline">1 carimbo</b>.</p>
  <div class="acts"><button class="btn btn-sm btn-dark" data-ok="${a.id}">Tudo certo</button><button class="btn btn-sm btn-white" data-change="${a.id}">Escolher outro horário</button></div></section>`;

export async function inicio() {
  showTabs('inicio');
  await needMe();
  const s = S.summary, h = new Date().getHours(), [title, sub] = headline(s);
  const daysLeft = s.expiresAt ? Math.ceil((new Date(s.expiresAt) - Date.now()) / 86400000) : null;
  const moved = s.appointments.find(a => a.moved_from && !a.moved_seen), next = s.appointments[0];
  // Os três desafios mais perto de sair.
  const close = S.cfg.games.filter(g => g.tipo === 'missao' && g.id !== 'parceiro').map(g => [g, progress(g)]).filter(([, p]) => p && !p.done && p.n > 0).sort((a, b) => (a[1].meta - a[1].n) - (b[1].meta - b[1].n)).slice(0, 3);
  app.innerHTML = `${hero(title, sub, `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}, ${esc(S.me.firstName)}`)}
    <main class="cards">${moved ? movedCard(moved) : ''}${s.rewards.map(ticket).join('')}${trailCard(s.trail)}
      ${next ? appointmentCard(next, '<a class="btn btn-sm btn-soft" href="#/agenda">Ver</a>') : ''}</main>
    <div class="section">
      ${s.canRebook && !next ? row('#/agenda', 'calendar', 'Já deixa o próximo marcado', 'Marcando em até 24 h depois do corte, conta para uma missão.', 'hot') : !next ? row('#/agenda', 'calendar', 'Marcar horário', s.lastVisit ? `Última visita em ${fmtDate(s.lastVisit.created_at)}, com ${esc(s.lastVisit.barber)}` : 'Escolha o serviço, o barbeiro e a hora') : ''}
      ${daysLeft !== null && daysLeft <= 30 ? `<div class="banner warn"><span class="ic">${icon('clock')}</span><span class="tx"><b>Sua trilha recomeça em ${daysLeft} ${plural(daysLeft, 'dia', 'dias')}</b><small>Uma visita até ${fmtDate(s.expiresAt)} mantém seus carimbos.</small></span></div>` : ''}
      <a class="lookrow" href="#/provador"><span class="ic">${icon('face')}</span><span><b>Provador de cortes</b><small>Tire uma foto e veja 5 cortes em você</small></span>${icon('next', 'go')}</a>
      ${close.length ? `<h2 class="mt">Quase lá</h2>${close.map(([g]) => challenge(g)).join('')}` : ''}
      ${row('#/historico', 'receipt', 'Meu extrato', 'Visitas, carimbos e prêmios')}
    </div>`;
  bindTickets(inicio);
  if (moved) {
    $('[data-ok]').onclick = async () => { await api(`/agenda/${moved.id}/seen`, { method: 'POST' }).catch(() => {}); moved.moved_seen = true; inicio(); };
    $('[data-change]').onclick = async () => { await api(`/agenda/${moved.id}/seen`, { method: 'POST' }).catch(() => {}); moved.moved_seen = true; sessionStorage.setItem('bb_swap', moved.id); replace('#/agenda'); };
  }
  listen(document, 'visibilitychange', () => { if (!document.hidden) refreshQuietly(); });
}

export async function qr() {
  showTabs('qr');
  await needMe();
  app.innerHTML = `${hero('Mostre ao barbeiro', 'Ele lê o código e o carimbo cai na hora.')}
    <main class="qrbox"><div class="qr" id="qr"><div class="qrwait"><span class="spin dark"></span></div></div><div class="short" id="short" aria-label="Código para digitar">····-···</div>
      <div class="timer"><i id="bar"></i></div><p class="small muted" id="qrmsg">O código muda a cada minuto. Print não funciona.</p></main>
    <p class="under muted">A câmera não leu? O barbeiro pode digitar o código.</p>`;
  let expires = 0, loading = false, base = S.summary.pulse;
  const load = async () => {
    if (loading) return; loading = true;
    try {
      const r = await api('/qr'); if (!$('#qr')) return;
      $('#qr').innerHTML = r.svg; $('#short').textContent = r.short; expires = Date.now() + r.expiresIn * 1000;
      $('.qrbox').classList.remove('off'); $('#qrmsg').textContent = 'O código muda a cada minuto. Print não funciona.';
    } catch (e) {
      if (e.status === 401) { S.me = null; return replace('#/'); }
      if (!$('#qr')) return;
      expires = Date.now() + 4000; $('.qrbox').classList.add('off'); $('#short').textContent = '····-···';
      $('#qr').innerHTML = `<div class="qrwait">${icon('wifi')}<b>${e.offline ? 'Sem internet' : 'Não carregou'}</b></div>`; $('#qrmsg').textContent = 'Tentando de novo sozinho…';
    } finally { loading = false; }
  };
  // Caiu carimbo? Compara antes e depois para comemorar o que mudou.
  const check = async () => {
    const r = await api('/pulse').catch(() => null);
    if (!r || r.pulse === base) return;
    base = r.pulse;
    const old = S.summary; await loadMe();
    if (S.route !== 'qr' || !S.summary) return;
    const now = S.summary, gained = (now.trail.lap - old.trail.lap) * now.trail.size + now.trail.pos - old.trail.pos;
    if (now.visits <= old.visits) return;
    navigator.vibrate?.(80);
    S.stamped = { gained, won: now.rewards.filter(x => !old.rewards.some(o => o.id === x.id)) };
    replace('#/carimbo');
  };
  await load();
  let lock = null, left = false;
  const awake = () => navigator.wakeLock?.request('screen').then(l => { if (left) l.release(); else lock = l; }).catch(() => {});
  awake(); onLeave(() => { left = true; lock?.release().catch(() => {}); });
  every(500, () => { const l = expires - Date.now(), bar = $('#bar'); if (bar) bar.style.width = `${Math.max(0, Math.min(100, l / 600))}%`; if (l <= 0 && !document.hidden) load(); });
  every(2500, () => { if (!document.hidden) check(); });
  listen(document, 'visibilitychange', () => { if (!document.hidden) { if (expires - Date.now() < 15000) load(); check(); awake(); } });
}

export async function carimbo() {
  const hit = S.stamped;
  if (!hit || !S.summary) return replace('#/inicio');
  S.stamped = null; showTabs(null);
  const s = S.summary, big = hit.won.length > 0;
  const title = hit.gift ? `Bem-vindo, ${esc(S.me.firstName)}!` : big ? plural(hit.won.length, 'Prêmio liberado!', `${hit.won.length} prêmios liberados!`) : hit.gained > 1 ? 'Carimbo em dobro!' : hit.gained ? 'Carimbo garantido!' : 'Visita registrada!';
  const text = hit.gift ? 'Seu cartão está ativo e você já tem um presente.' : hit.gained > 1 ? 'Presente da sua semana de aniversário.' : hit.gained ? `Valeu pela visita, ${esc(S.me.firstName)}.` : 'Visita com serviço grátis não ganha carimbo.';
  app.innerHTML = `<main class="celebrate${big ? ' gold' : ''}"><h1 class="d">${title}</h1><p class="lead">${text}</p>${trailCard(s.trail, { fresh: Math.min(hit.gained, s.trail.pos) })}
    ${big ? `<div class="won-list">${hit.won.map(r => { const g = game(r.game); return `<div class="ticket new"><span class="ic">${icon(g.icone)}</span><span class="tx"><b>${esc(r.gift ? 'R$ 15 de boas-vindas' : g.premio.titulo)}</b><small>${esc(r.gift ? 'Descontado na primeira visita' : g.nome)}</small></span></div>`; }).join('')}</div>` : ''}
    <div class="acts">${big && !hit.gift ? `<a class="btn btn-dark" href="#/desafios">${icon('gift')}Resgatar agora</a>` : ''}${s.canRebook && !s.appointments.length ? `<a class="btn ${big ? 'btn-ghost' : 'btn-white'}" href="#/agenda">${icon('calendar')}Já deixar o próximo marcado</a>` : ''}<button class="btn btn-quiet" id="home">Ver meu cartão</button></div></main>`;
  $('#home').onclick = () => replace('#/inicio');
}

export async function historico() {
  showTabs(null);
  await needMe();
  app.innerHTML = `${pageHead('Extrato', '#/inicio')}<main class="wrap" id="h"><div class="loading"><span class="spin dark"></span></div></main>`;
  const rows = await api('/history'); if (!$('#h')) return;
  const months = new Map();
  for (const r of rows) { const k = new Date(r.at).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); (months.get(k) || months.set(k, []).get(k)).push(r); }
  const line = r => {
    const g = r.game && game(r.game);
    const [ic, t, sub] = { visita: ['scissors', serviceNames(r.services || []), `Com ${r.barber}`], genteboa: ['heart', 'Gente boa', 'Seu horário mudou'], usado: ['gift', g?.premio.titulo, 'Prêmio usado'], resgatado: ['gift', g?.premio.titulo, 'Prêmio resgatado'] }[r.type];
    return `<div class="it"><span class="dot">${icon(ic)}</span><div class="tx"><b>${esc(t)}</b><small>${esc(sub)}<br>${fmtDateTime(r.at)}</small></div>${r.stamps ? `<b class="qty plus">+${r.stamps}</b>` : ''}</div>`;
  };
  $('#h').innerHTML = rows.length ? [...months].map(([m, l]) => `<h2 class="month">${esc(m)}</h2><div class="card list">${l.map(line).join('')}</div>`).join('')
    : `<div class="empty">${icon('receipt')}<b>Nada por aqui ainda</b><p>Mostre seu QR na próxima visita e o carimbo aparece aqui.</p><a class="btn btn-red" href="#/qr">Abrir meu QR</a></div>`;
}
