// Desafios e prêmios: as 15 gamificações, o resgate e o que fazer com cada prêmio.
import { api, $, $$, esc, fmtDate } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { openSheet, closeSheet, busy } from '/shared/ui.js';
import { app, S, go, showTabs, needMe, loadMe, hero, plural, errBox, game, miles } from './core.js';

export const ticket = r => {
  const g = game(r.game), isNew = r.status === 'liberado';
  return `<button class="ticket${isNew ? ' new' : ''}" data-rw="${r.id}"><span class="ic">${icon(g.icone)}</span>
    <span class="tx"><b>${esc(r.gift ? 'R$ 15 de boas-vindas' : g.premio.titulo)}</b><small>${isNew ? `Resgate até ${fmtDate(r.expiresAt)}` : `Use até ${fmtDate(r.expiresAt)}`}</small></span><span class="use">${isNew ? 'Resgatar' : 'Usar'}</span></button>`;
};
export function bindTickets(redraw) {
  $$('[data-rw]').forEach(b => b.onclick = () => { const r = S.summary.rewards.find(x => x.id === +b.dataset.rw); if (r) (r.status === 'liberado' ? claimSheet : useSheet)(r, redraw); });
}
const HOW = {
  passe: 'Abra a agenda: os horários com a coroa já têm dono, mas o passe pega.',
  agenda: 'Começa a valer assim que você resgatar.',
  default: 'Na próxima visita, avise antes de pagar. O barbeiro já vê o prêmio na tela dele.',
};
function claimSheet(r, redraw) {
  const g = game(r.game), p = g.premio;
  const s = openSheet(`<div class="pz"><span class="ic">${icon(g.icone)}</span><p><b>${esc(g.nome)}.</b> ${esc(p.texto)}.</p></div>
    <p class="muted sheet-p">${HOW[p.tipo] || HOW.default} ${p.tipo === 'agenda' ? '' : `Depois de resgatar, vale por ${S.cfg.rules.useDays} dias.`}</p>
    <div class="e"></div><button class="btn btn-red" data-yes>Resgatar</button><button class="btn btn-quiet" data-close>Deixar para depois</button>`, { title: p.titulo });
  $('[data-yes]', s).onclick = async e => {
    busy(e.currentTarget, true, 'Resgatando…');
    try {
      const x = await api(`/rewards/${r.id}/claim`, { method: 'POST' });
      await loadMe(); redraw?.();
      if (p.tipo === 'agenda') openSheet(`<div class="okbig">${icon('check')}</div><p class="muted sheet-p">Até ${fmtDate(x.expiresAt)}, sua agenda abre ${S.cfg.rules.bookDaysPerk} dias à frente. A dos outros abre ${S.cfg.rules.bookDays}.</p><button class="btn btn-dark" data-close>Entendi</button>`, { title: 'Agenda antecipada ligada', center: true });
      else useSheet({ ...r, status: 'resgatado', expiresAt: x.expiresAt }, redraw, true);
    } catch (er) { busy($('[data-yes]', s), false); $('.e', s).innerHTML = errBox(er.message); }
  };
}
function useSheet(r, redraw, isNew) {
  const g = game(r.game), p = g.premio;
  const s = openSheet(`<div class="okbig prize-ic">${icon(g.icone)}</div><p class="sheet-p">${isNew ? '<b>Pronto, é seu.</b> ' : ''}${HOW[p.tipo] || HOW.default}</p>
    <p class="small muted sheet-p">Vale até ${fmtDate(r.expiresAt)}. Um prêmio por visita.</p>
    ${p.tipo === 'passe' ? '<button class="btn btn-red" data-go>Escolher meu horário</button><button class="btn btn-quiet" data-close>Agora não</button>' : '<button class="btn btn-dark" data-close>Entendi</button>'}`, { title: r.gift ? 'R$ 15 de boas-vindas' : p.titulo, center: true });
  if ($('[data-go]', s)) $('[data-go]', s).onclick = () => { closeSheet(); setTimeout(() => go('#/agenda'), 60); };
}

// Quanto falta em cada desafio.
export function progress(g) {
  const s = S.summary;
  if (g.tipo === 'trilha') return { n: Math.min(s.trail.pos, g.casa), meta: g.casa, done: s.trail.pos >= g.casa };
  const m = s.missions[g.id];
  return m ? { n: m.n, meta: m.meta, times: m.times, done: g.umaVez && m.times > 0, waiting: m.waiting } : null;
}
const unit = (g, n) => (g.tipo === 'trilha' ? plural(n, 'carimbo', 'carimbos') : n === 1 ? { visitas: 'visita', vezes: 'vez', chegadas: 'chegada', 'serviços': 'serviço' }[g.unidade] || g.unidade : g.unidade);
export function challenge(g) {
  const p = progress(g), left = p ? p.meta - p.n : 0, open = S.summary.rewards.find(r => r.game === g.id && r.status === 'liberado' && !r.gift);
  const status = g.id === 'parceiro' ? `${p.times ? `${p.times} ${plural(p.times, 'amigo já cortou', 'amigos já cortaram')}` : 'Nenhum amigo cortou ainda'}${p.waiting ? `, ${p.waiting} ainda não ${plural(p.waiting, 'veio', 'vieram')}` : ''}`
    : p?.done ? '' : p ? `${p.n} de ${p.meta}, ${plural(left, 'falta', 'faltam')} ${left} ${unit(g, left)}` : '';
  return `<article class="rw${open ? ' ok' : ''}${p?.done && !open ? ' done' : ''}"><span class="ic">${icon(g.icone)}</span><div class="tx"><h3>${esc(g.nome)}</h3>
    <p>${esc(g.como)}${g.id === 'tranquila' && S.cfg.quietText ? ` (${esc(S.cfg.quietText)})` : ''}</p><p class="gain">${esc(g.premio.titulo)}</p>
    ${p && !p.done && g.id !== 'parceiro' ? `<div class="prog" role="img" aria-label="${p.n} de ${p.meta}"><i style="width:${p.n / p.meta * 100}%"></i></div>` : ''}
    ${p?.done ? `<span class="won">${icon('check')}${g.tipo === 'trilha' ? 'Conquistado nesta volta' : 'Conquistado'}</span>` : status ? `<small>${status}</small>` : ''}</div>
    ${open ? `<button class="btn btn-red btn-sm" data-rw="${open.id}">Resgatar</button>` : g.id === 'parceiro' ? `<button class="btn btn-soft btn-sm" data-share>Indicar</button>` : ''}</article>`;
}

export async function desafios() {
  showTabs('desafios');
  await needMe();
  const s = S.summary, by = t => S.cfg.games.filter(g => g.tipo === t);
  const wins = by('trilha').filter(g => progress(g).done).length + by('missao').filter(g => s.missions[g.id]?.times).length;
  app.innerHTML = `${hero('Desafios', wins ? `Você já conquistou ${wins} de ${S.cfg.games.length}.` : `${S.cfg.games.length} jeitos de ganhar. Comece pelo próximo corte.`)}
    <main class="section">
      ${s.rewards.length ? `<h2>Prontos para você</h2>${s.rewards.map(ticket).join('')}<h2 class="mt">Trilha</h2>` : '<h2>Trilha</h2>'}
      ${miles().map(challenge).join('')}
      <h2 class="mt">Missões</h2><p class="sec-p">Completou, liberou o prêmio. Depois a contagem recomeça.</p>${by('missao').map(challenge).join('')}
      ${by('auto').length ? `<h2 class="mt">Acontecem sozinhos</h2>${by('auto').map(challenge).join('')}` : ''}
    </main>`;
  bindTickets(desafios);
  if ($('[data-share]')) $('[data-share]').onclick = async () => (await import('./conta.js')).share();
}
