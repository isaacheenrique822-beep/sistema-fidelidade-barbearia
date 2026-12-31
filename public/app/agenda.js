// Agenda do cliente: marcar, desmarcar e usar o passe livre.
import { api, $, $$, esc, toast, fmtBRL } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { openSheet, ask, busy } from '/shared/ui.js';
import { app, S, showTabs, needMe, loadMe, hero, errBox, serviceNames, longDay, plural, setLook, game } from './core.js';
import { appointmentCard } from './cartao.js';

const P = { main: 'corte', extra: [], barber: 0, day: '', picked: false, days: [], turn: 0 };
const cap = t => t[0].toUpperCase() + t.slice(1);
const chosen = () => [P.main, ...P.extra].filter(Boolean);
const total = () => chosen().reduce((a, i) => a + S.cfg.services.find(s => s.id === i).preco, 0);
const DOW = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const hasPass = () => S.summary.rewards.find(r => r.game === 't15' && r.status === 'resgatado');

export async function agenda() {
  showTabs('agenda');
  await needMe();
  P.days = await api('/agenda/days');
  if (S.route !== 'agenda') return;
  P.barber = S.cfg.barbers.some(b => b.id === P.barber) ? P.barber : S.cfg.barbers.find(b => b.id === S.summary.lastVisit?.barberId)?.id || S.cfg.barbers[0]?.id;
  if (!P.days.some(d => d.day === P.day && !d.locked)) P.day = P.days.find(d => !d.locked)?.day;
  draw();
}
function draw() {
  const mine = S.summary.appointments, main = S.cfg.services.filter(s => s.principal), extra = S.cfg.services.filter(s => !s.principal), pass = hasPass(), look = S.cfg.looks.find(l => l.id === S.look);
  const opt = (s, on, sq) => `<button class="opt${on ? ' on' : ''}" data-${sq ? 'x' : 'm'}="${s.id}" aria-pressed="${on}"><span class="bx${sq ? ' sq' : ''}" style="flex:none">${icon('check')}</span><span>${esc(s.nome)}</span><small>${sq ? '+' : ''}${fmtBRL(s.preco).replace(',00', '')}</small></button>`;
  app.innerHTML = `${hero('Marcar horário', pass ? 'Você tem o passe livre: os horários com a coroa também são seus.' : 'Escolha o serviço, o barbeiro e a hora.')}
    <main class="section">
      ${mine.length ? `<h2>${plural(mine.length, 'Seu horário', 'Seus horários')}</h2><div class="opts" style="margin-bottom:24px">${mine.map(a => appointmentCard(a, a.status === 'marcado' ? `<button class="btn btn-sm btn-soft" data-del="${a.id}">Desmarcar</button>` : '<span class="tag">Na barbearia</span>')).join('')}</div>` : ''}
      <section class="step"><h2 ${mine.length ? 'class="mt"' : ''}>Serviço</h2><div class="opts">${main.map(s => opt(s, P.main === s.id)).join('')}</div>
        <p class="turn">Para completar</p><div class="opts two">${extra.map(s => opt(s, P.extra.includes(s.id), true)).join('')}</div></section>
      ${look ? `<button class="lookrow" id="nolook"><span class="ic">${icon('face')}</span><span><b>${esc(look.nome)}</b><small>O barbeiro vai ver que você quer este corte. Toque para tirar.</small></span>${icon('close', 'go')}</button>` : `<a class="lookrow" href="#/provador"><span class="ic">${icon('face')}</span><span><b>Em dúvida no corte?</b><small>Veja 5 opções na sua foto antes de marcar</small></span>${icon('next', 'go')}</a>`}
      <section class="step" style="margin-top:22px"><h2>Barbeiro</h2><div class="pills">${S.cfg.barbers.map(b => `<button class="pill${b.id === P.barber ? ' on' : ''}" data-b="${b.id}" aria-pressed="${b.id === P.barber}">${esc(b.name)}</button>`).join('')}</div></section>
      <section class="step"><h2>Dia</h2><div class="pills" id="days">${P.days.map(d => { const x = new Date(`${d.day}T12:00:00`); return `<button class="dayp${d.day === P.day ? ' on' : ''}${d.locked ? ' locked' : ''}" data-d="${d.day}" aria-label="${longDay(x)}${d.locked ? ', ainda não abriu' : ''}" aria-pressed="${d.day === P.day}"><small>${DOW[x.getDay()]}</small><b>${d.day.slice(8)}</b>${d.locked ? icon('lock') : ''}</button>`; }).join('')}</div></section>
      <section class="step"><h2>Hora</h2><div id="times"><div class="loading"><span class="spin dark"></span></div></div></section></main>`;
  const keep = fn => { const y = scrollY, x = $('#days').scrollLeft; fn(); draw(); scrollTo(0, y); $('#days').scrollLeft = x; };
  $$('[data-m]').forEach(b => b.onclick = () => keep(() => { P.main = P.main === b.dataset.m ? '' : b.dataset.m; }));
  $$('[data-x]').forEach(b => b.onclick = () => keep(() => { const k = b.dataset.x; P.extra = P.extra.includes(k) ? P.extra.filter(i => i !== k) : [...P.extra, k]; }));
  $$('[data-b]').forEach(b => b.onclick = () => keep(() => { P.barber = +b.dataset.b; }));
  $$('[data-d]').forEach(b => b.onclick = () => (b.classList.contains('locked') ? lockedDay() : keep(() => { P.day = b.dataset.d; P.picked = true; })));
  $$('[data-del]').forEach(b => b.onclick = () => cancel(mine.find(a => a.id === +b.dataset.del)));
  if ($('#nolook')) $('#nolook').onclick = () => keep(() => setLook(''));
  times();
}
function lockedDay() {
  const g = S.cfg.games.find(x => x.id === 'pontual'), m = S.summary.missions.pontual;
  openSheet(`<p class="muted sheet-p">A agenda abre ${S.cfg.rules.bookDays} dias à frente. ${g ? `Quem completa a missão <b>${esc(g.nome)}</b> marca até ${S.cfg.rules.bookDaysPerk} dias antes. Você está em ${m.n} de ${m.meta}.` : ''}</p><button class="btn btn-dark" data-close>Entendi</button>`, { title: 'Esse dia ainda não abriu' });
}

async function times() {
  const box = $('#times'), turn = ++P.turn;
  if (!chosen().length) { box.innerHTML = '<p class="muted">Escolha um serviço para ver os horários.</p>'; return; }
  let r;
  try { r = await api(`/agenda/slots?barber=${P.barber}&day=${P.day}&services=${chosen().join(',')}`); } catch (e) { box.innerHTML = errBox(e.message); return; }
  if (turn !== P.turn || !$('#times')) return;
  const free = r.slots.filter(s => s.state !== 'ocupado');
  // Hoje já acabou? Pula sozinho para o próximo dia com horário, a não ser que a pessoa tenha escolhido o dia.
  if (!free.length && !P.picked) { const next = P.days.filter(d => !d.locked && d.day > P.day)[0]; if (next) { P.day = next.day; $$('.dayp').forEach(b => { const on = b.dataset.d === P.day; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); return times(); } }
  if (!r.slots.length || !free.length) { box.innerHTML = `<p class="muted">Não há mais horários ${r.slots.length ? 'livres ' : ''}neste dia. Tente outro dia ou outro barbeiro.</p>`; return; }
  const part = (t, a, b) => { const l = r.slots.filter(s => s.time >= a && s.time < b); return l.length ? `<p class="turn">${t}</p><div class="times">${l.map(s => `<button class="tm ${s.state}" data-t="${s.time}" aria-label="${s.time}, ${{ livre: 'livre', passe: 'ocupado, dá para pegar com o passe', ocupado: 'ocupado' }[s.state]}">${s.state === 'passe' ? icon('crown') : ''}${s.time}</button>`).join('')}</div>` : ''; };
  box.innerHTML = `${part('Manhã', '00:00', '12:00')}${part('Tarde', '12:00', '18:00')}${part('Noite', '18:00', '24:00')}
    ${r.slots.some(s => s.state === 'passe') ? `<p class="legend">${icon('crown')}<span>Já tem dono, mas o passe livre pega.</span></p>` : ''}`;
  $$('[data-t]', box).forEach(b => b.onclick = () => {
    const s = r.slots.find(x => x.time === b.dataset.t);
    if (s.state === 'ocupado') return toast(hasPass() && s.why ? s.why : 'Esse horário já está ocupado.', 3200);
    if (s.state === 'passe' && !hasPass()) return needPass();
    confirm(s);
  });
}
function needPass() {
  const g = S.cfg.games.find(x => x.id === 't15'); if (!g) return toast('Esse horário já está ocupado.');
  const open = S.summary.rewards.find(r => r.game === 't15'), pos = S.summary.trail.pos, left = pos < g.casa ? g.casa - pos : S.summary.trail.size - pos + g.casa;
  openSheet(`<div class="pz"><span class="ic">${icon('crown')}</span><p>Esse horário já tem dono. Com o <b>passe livre</b>, ele é seu mesmo assim.</p></div>
    <p class="sheet-p muted">${open ? 'Você já liberou o seu. Falta só resgatar.' : `O passe sai no ${g.casa}º carimbo. ${plural(left, 'Falta', 'Faltam')} <b>${left}</b> para você.`}</p>
    ${open ? '<a class="btn btn-red" href="#/desafios">Resgatar meu passe</a>' : ''}<button class="btn ${open ? 'btn-quiet' : 'btn-dark'}" data-close>Entendi</button>`, { title: 'Só com o passe' });
}

function confirm(slot) {
  const pass = slot.state === 'passe', b = S.cfg.barbers.find(x => x.id === P.barber), look = S.cfg.looks.find(l => l.id === S.look), swap = sessionStorage.getItem('bb_swap');
  const old = swap && S.summary.appointments.find(a => a.id === +swap);
  const s = openSheet(`<div class="sum"><div><span>Quando</span><b>${esc(cap(longDay(`${P.day}T12:00:00-03:00`)))}, ${slot.time}</b></div><div><span>Com</span><b>${esc(b.name)}</b></div>
      <div><span>Serviço</span><b>${esc(serviceNames(chosen()))}</b></div>${look ? `<div><span>Corte</span><b>${esc(look.nome)}</b></div>` : ''}<div><span>Valor</span><b>${fmtBRL(total())}</b></div></div>
    ${pass ? `<div class="note" style="text-align:left;margin:0 0 14px;display:flex;gap:10px;background:#FFF3CF;border-radius:14px;padding:12px;font-size:14px;color:#4A3600">${icon('crown')}<span>Você vai usar seu <b>passe livre</b>. Quem está nesse horário vai para outro perto, no mesmo dia, e ganha 1 carimbo. Se você desmarcar depois, o passe não volta.</span></div>` : ''}
    ${old ? '<p class="small muted sheet-p">Seu horário antigo é desmarcado quando este for confirmado.</p>' : ''}
    <div class="e"></div><button class="btn btn-red" data-yes>${pass ? 'Usar o passe e marcar' : 'Confirmar horário'}</button><button class="btn btn-quiet" data-close>Voltar</button>`, { title: pass ? 'Passe livre' : 'Confirmar' });
  $('[data-yes]', s).onclick = async () => {
    const btn = $('[data-yes]', s); busy(btn, true, 'Marcando…');
    try {
      const r = await api('/agenda', { method: 'POST', body: { barber: P.barber, day: P.day, time: slot.time, services: chosen(), usePass: pass, look: S.look } });
      if (old) await api(`/agenda/${old.id}/cancel`, { method: 'POST' }).catch(() => {});
      sessionStorage.removeItem('bb_swap'); setLook(''); await loadMe();
      openSheet(`<div class="okbig">${icon('check')}</div><p class="sheet-p">${esc(cap(longDay(r.startsAt)))}, às <b>${slot.time}</b>, com <b>${esc(r.barber)}</b>.</p>
        ${r.rebooked && S.cfg.games.some(g => g.id === 'marcado') ? `<p class="small muted sheet-p">Marcou logo depois do corte: apareça e conta para a missão ${esc(game('marcado').nome)}.</p>` : ''}<button class="btn btn-dark" data-close>Fechar</button>`, { title: r.passUsed ? 'A cadeira é sua' : 'Marcado', center: true });
      if (S.route === 'agenda') { draw(); scrollTo(0, 0); }
    } catch (e) { busy(btn, false); $('.e', s).innerHTML = errBox(e.message); times(); }
  };
}
async function cancel(a) {
  if (!await ask({ title: 'Desmarcar?', text: a.via === 'passe' ? 'Você marcou com o passe livre e alguém já mudou de horário por isso. <b>O passe não volta.</b>' : 'O horário fica livre para outra pessoa.', yes: 'Desmarcar', no: 'Manter', danger: true })) return;
  try { await api(`/agenda/${a.id}/cancel`, { method: 'POST' }); await loadMe(); toast('Horário desmarcado'); draw(); } catch (e) { toast(e.message, 3500); }
}
