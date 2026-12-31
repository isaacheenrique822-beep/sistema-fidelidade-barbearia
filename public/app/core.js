// Estado e peças comuns às telas do cliente: sessão, navegação, topo e trilha.
import { api, $, $$, esc } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { brandHtml } from '/shared/marca.js';

export const app = $('#app');
const tabs = $('#tabs');
export const S = {
  cfg: null, me: null, summary: null, loadedAt: 0, route: '', cleanup: [], stamped: null, look: sessionStorage.getItem('bb_look') || '',
  pending: JSON.parse(sessionStorage.getItem('bb_pending') || 'null'),
};
export function setPending(p) { S.pending = p; if (p) sessionStorage.setItem('bb_pending', JSON.stringify(p)); else sessionStorage.removeItem('bb_pending'); }
export function setLook(id) { S.look = id; if (id) sessionStorage.setItem('bb_look', id); else sessionStorage.removeItem('bb_look'); }

// ---------------- navegação ----------------
let router = () => {};
export const setRouter = fn => { router = fn; };
export const go = h => { history.pushState({ bb: 1 }, '', location.pathname + h); router(); };
export const replace = h => { history.replaceState({ bb: history.state?.bb || 0 }, '', location.pathname + h); router(); };
export const restart = h => { history.replaceState({ bb: 0 }, '', location.pathname + h); router(); };
// Coisas da tela atual que precisam parar quando ela sai (relógios, avisos).
export const onLeave = fn => S.cleanup.push(fn);
export const every = (ms, fn) => { const t = setInterval(fn, ms); onLeave(() => clearInterval(t)); return t; };
export function listen(target, ev, fn) { target.addEventListener(ev, fn); onLeave(() => target.removeEventListener(ev, fn)); }
export function leaveScreen() { S.cleanup.splice(0).forEach(f => { try { f(); } catch {} }); }

// ---------------- sessão ----------------
export async function loadMe() {
  const r = await api('/me');
  S.me = r.customer; S.summary = r.summary || null; S.loadedAt = Date.now();
  return S.me;
}
// Se os dados já estão aqui, a tela abre na hora e eles são conferidos por trás.
export async function needMe() {
  if (!S.me || !S.summary) { await loadMe(); if (!S.me) { const e = new Error('Sessão encerrada'); e.status = 401; throw e; } return; }
  if (Date.now() - S.loadedAt > 1500) refreshQuietly();
}
let refreshing = null;
export function refreshQuietly() {
  const before = JSON.stringify([S.me, S.summary]), at = S.route;
  refreshing ||= loadMe().then(() => {
    if (!S.me) return restart('#/');
    if (S.route === at && ['inicio', 'desafios'].includes(at) && !$('.modal') && JSON.stringify([S.me, S.summary]) !== before) { const y = scrollY; router(); requestAnimationFrame(() => scrollTo(0, y)); }
  }).catch(() => {}).finally(() => { refreshing = null; });
  return refreshing;
}

// ---------------- peças ----------------
export const pageHead = (title, fallback) => `<div class="page-h"><button class="back" data-back="${fallback}" aria-label="Voltar">${icon('back')}</button><h1 class="d">${title}</h1></div>`;
export const plural = (n, one, many) => (n === 1 ? one : many);
export const errBox = msg => `<div class="err" role="alert">${esc(msg)}</div>`;
export const game = id => S.cfg.games.find(g => g.id === id) || { id, nome: 'Prêmio', icone: 'gift', premio: { tipo: 'item', titulo: 'Prêmio', texto: '' } };
export const serviceNames = ids => ids.map(i => S.cfg.services.find(s => s.id === i)?.nome || i).join(', ');
const F = (o, d) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...o }).format(new Date(d)).replace('.', '');
export const hour = d => F({ hour: '2-digit', minute: '2-digit' }, d);
export const wday = d => F({ weekday: 'short' }, d);
export const dnum = d => F({ day: '2-digit' }, d);
export const longDay = d => F({ weekday: 'long', day: 'numeric', month: 'long' }, d);
export const localDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(d));

export function showTabs(active) {
  tabs.classList.toggle('hidden', !active);
  app.classList.toggle('notabs', !active);
  $$('a', tabs).forEach(a => { const on = a.dataset.t === active; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}
export function hero(title, sub = '', small = '') {
  const lv = S.summary.level;
  return `<header class="hero"><div class="top">${brandHtml()}<a class="lvl ${lv.key}" href="#/perfil" aria-label="Nível ${esc(lv.label)}"><i></i>${esc(lv.label)}</a></div>
    <div class="hello">${small ? `<p class="small-top">${small}</p>` : ''}<h1 class="d">${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div></header>`;
}

// ---------------- trilha de carimbos ----------------
const TILT = [-9, 6, -4, 11, -12, 5, -7, 8, -3, 10]; // cada carimbo cai um pouco torto, como no papel
export const miles = () => S.cfg.games.filter(g => g.tipo === 'trilha').sort((a, b) => a.casa - b.casa);
export const nextMile = pos => miles().find(g => g.casa > pos);
export function trailCard(t, { fresh = 0 } = {}) {
  const full = t.pos >= t.size, next = nextMile(t.pos), left = next ? next.casa - t.pos : 0;
  let out = '';
  for (let i = 1; i <= t.size; i++) {
    const g = miles().find(x => x.casa === i), isNew = i <= t.pos && i > t.pos - fresh;
    if (i <= t.pos) out += `<div class="st on${g ? ' prize' : ''}${isNew ? ' new' : ''}" style="--r:${TILT[(i - 1) % 10]}deg;--d:${isNew ? 250 + (i - t.pos + fresh - 1) * 220 : 0}ms">${icon('scissors')}</div>`;
    else out += `<div class="st${g ? ' mile' : ''}${i === t.pos + 1 ? ' next' : ''}" ${g ? `data-n="${i}"` : ''}>${g ? icon(g.icone) : i}</div>`;
  }
  return `<section class="lcard trilha trail${full ? ' full' : ''}"><div class="h"><div><h2>Sua trilha</h2><small class="lap">${t.lap > 1 ? `${t.lap}ª volta` : `${t.size} carimbos`}</small></div><div class="cnt">${t.pos}<span>/${t.size}</span></div></div>
    <div class="stamps" role="img" aria-label="${t.pos} de ${t.size} carimbos">${out}</div>
    <div class="foot"><p>${full ? 'Trilha completa. O próximo carimbo começa outra volta.' : next ? `${plural(left, 'Falta', 'Faltam')} <b>${left}</b> para <b>${esc(next.premio.titulo)}</b>` : 'Continue juntando carimbos.'}</p></div></section>`;
}
