// Entrada: boas-vindas, cadastro, "já tenho cartão" e confirmação do número.
import { api, $, $$, esc, toast, maskPhone, fmtPhone } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { brandHtml, brandName } from '/shared/marca.js';
import { busy } from '/shared/ui.js';
import { app, S, setPending, go, replace, restart, every, showTabs, loadMe, pageHead, trailCard, miles, errBox } from './core.js';
import { docLink } from './conta.js';

const DRAFT = 'bb_draft';
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// Dia, mês e ano lado a lado. Usado no cadastro e no perfil.
export function dobFields(value = '') {
  const [y, m, d] = (value || '--').split('-');
  const year = new Date().getFullYear();
  const opt = (v, l, sel) => `<option value="${v}" ${String(sel) === String(v) ? 'selected' : ''}>${l}</option>`;
  const two = n => String(n).padStart(2, '0');
  return `<div class="dob">
    <select class="inp" name="bd_d" aria-label="Dia" autocomplete="bday-day">${opt('', 'Dia', d)}${Array.from({ length: 31 }, (_, i) => opt(two(i + 1), i + 1, d)).join('')}</select>
    <select class="inp" name="bd_m" aria-label="Mês" autocomplete="bday-month">${opt('', 'Mês', m)}${MONTHS.map((l, i) => opt(two(i + 1), l, m)).join('')}</select>
    <select class="inp" name="bd_y" aria-label="Ano" autocomplete="bday-year">${opt('', 'Ano', y)}${Array.from({ length: year - 12 - 1929 }, (_, i) => opt(year - 12 - i, year - 12 - i, y)).join('')}</select></div>`;
}
// Devolve { value } ou { error, field }.
export function readDob(f) {
  const [y, m, d] = [f.bd_y.value, f.bd_m.value, f.bd_d.value];
  if (!y && !m && !d) return { value: '' };
  if (!y || !m || !d) return { value: [y, m, d].join('-'), error: 'Complete o aniversário: dia, mês e ano.', field: !d ? 'bd_d' : !m ? 'bd_m' : 'bd_y' };
  if (new Date(+y, +m - 1, +d).getMonth() !== +m - 1) return { value: [y, m, d].join('-'), error: `Esse mês não tem dia ${+d}.`, field: 'bd_d' };
  return { value: [y, m, d].join('-') };
}
// Erro perto do botão e o campo destacado.
export function formError(f, msg, field, extra = '') {
  const box = $('.form-err', f);
  $$('.bad', f).forEach(i => { i.classList.remove('bad'); i.removeAttribute('aria-invalid'); });
  box.innerHTML = msg ? `<div class="err" role="alert">${esc(msg)}${extra}</div>` : '';
  if (!msg) return;
  const el = field && f[field];
  if (el) { el.classList.add('bad'); el.setAttribute('aria-invalid', 'true'); el.focus({ preventScroll: true }); }
  (el || box).scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export async function welcome() {
  showTabs(null);
  const ref = localStorage.getItem('bb_ref'), show = miles().filter(g => [3, 10, 15, 20].includes(g.casa));
  app.innerHTML = `<main class="welcome"><div class="top">${brandHtml()}${S.cfg.demo ? '<a class="demolink" href="/demo">Ver demonstração</a>' : ''}</div>
    <h1 class="d">Cada corte<br><em>vale mais.</em></h1>
    <p class="lead">${ref ? 'Um amigo te indicou: seu primeiro corte sai com <b>R$ 15 de desconto</b>.' : 'Junte carimbos, complete desafios e ganhe prêmios. Direto no celular, sem baixar nada.'}</p>
    <div class="demo-card" aria-hidden="true">${trailCard({ pos: 2, size: S.cfg.trail, lap: 1 }, { fresh: 2 })}</div>
    <ul class="prizes">${show.map(g => `<li>${icon(g.icone)}<b>${g.casa}</b><span>${esc(g.premio.titulo)}</span></li>`).join('')}</ul>
    <div class="acts"><a class="btn btn-red" href="#/cadastro">Quero meu cartão</a><a class="btn btn-quiet" href="#/entrar">Já tenho cartão</a></div></main>`;
}

export async function cadastro() {
  showTabs(null);
  const d = JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
  app.innerHTML = `${pageHead('Seu cartão', '#/')}
    <form class="wrap" id="f" autocomplete="on" novalidate>
      ${S.cfg.demo ? '<div class="devcode"><b>Demonstração:</b> outras pessoas podem ver o que você digitar. Use dados inventados.</div>' : ''}
      <label class="f"><span>Nome e sobrenome</span><input class="inp" name="name" autocomplete="name" autocapitalize="words" enterkeyhint="next" value="${esc(d.name || '')}"></label>
      <label class="f"><span>WhatsApp</span><input class="inp" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(21) 99999-9999" enterkeyhint="done" value="${esc(d.phone || '')}"></label>
      <div class="f"><span class="lbl">Aniversário <small class="muted">(opcional)</small></span>${dobFields(d.birthdate)}
        <p class="hint">${icon('cake')}Na semana do seu aniversário, o carimbo vale em dobro.</p></div>
      <label class="chk"><input type="checkbox" name="acceptTerms" ${d.acceptTerms ? 'checked' : ''}><span>Li e aceito o ${docLink('regulamento', 'regulamento')} e a ${docLink('privacidade', 'política de privacidade')}.</span></label>
      <label class="chk"><input type="checkbox" name="consentMarketing" ${d.consentMarketing ? 'checked' : ''}><span>Quero receber as novidades da ${esc(brandName())} por WhatsApp. Posso sair quando quiser.</span></label>
      <div class="form-err"></div><button class="btn btn-red" id="send">Continuar</button>
      <p class="under">Já tem cartão? <a href="#/entrar"><b>Entrar</b></a></p></form>`;
  const f = $('#f');
  maskPhone(f.phone);
  const read = () => ({ name: f.name.value.trim(), phone: f.phone.value, acceptTerms: f.acceptTerms.checked, consentMarketing: f.consentMarketing.checked, birthdate: readDob(f).value });
  const save = () => sessionStorage.setItem(DRAFT, JSON.stringify(read()));
  f.addEventListener('input', save); f.addEventListener('change', save);
  f.onsubmit = async ev => {
    ev.preventDefault();
    const v = read(), dob = readDob(f), err = (m, field, x) => formError(f, m, field, x);
    if (v.name.length < 3 || !v.name.includes(' ')) return err('Digite nome e sobrenome.', 'name');
    if (v.phone.replace(/\D/g, '').length < 10) return err('Digite o WhatsApp com DDD.', 'phone');
    if (dob.error) return err(dob.error, dob.field);
    if (!v.acceptTerms) return err('Para participar, aceite o regulamento e a política de privacidade.', 'acceptTerms');
    const btn = $('#send'); busy(btn, true, 'Enviando…'); err('');
    try { setPending({ ...(await api('/signup', { method: 'POST', body: { ...v, ref: localStorage.getItem('bb_ref') || '' } })), from: 'cadastro' }); go('#/codigo'); }
    catch (e) {
      busy(btn, false);
      if (e.status === 409) { sessionStorage.setItem('bb_prefill', v.phone); return err(e.message, null, '<a class="btn btn-dark btn-sm" href="#/entrar">Entrar com esse número</a>'); }
      err(e.message);
    }
  };
}

export async function entrar() {
  showTabs(null);
  const pre = sessionStorage.getItem('bb_prefill') || ''; sessionStorage.removeItem('bb_prefill');
  app.innerHTML = `${pageHead('Entrar', '#/')}
    <form class="wrap" id="f" novalidate><p class="muted intro">Digite o WhatsApp do seu cadastro. Vamos mandar um código de confirmação.</p>
      <label class="f"><span>WhatsApp</span><input class="inp" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(21) 99999-9999" enterkeyhint="send" value="${esc(pre)}"></label>
      <div class="form-err"></div><button class="btn btn-red" id="send">Receber código</button>
      <p class="under">Ainda não tem cartão? <a href="#/cadastro"><b>Fazer cadastro</b></a></p></form>`;
  const f = $('#f');
  maskPhone(f.phone);
  f.onsubmit = async ev => {
    ev.preventDefault();
    const phone = f.phone.value;
    if (phone.replace(/\D/g, '').length < 10) return formError(f, 'Digite o WhatsApp com DDD.', 'phone');
    const btn = $('#send'); busy(btn, true, 'Enviando…');
    try { setPending({ ...(await api('/login', { method: 'POST', body: { phone } })), from: 'entrar' }); go('#/codigo'); }
    catch (e) {
      busy(btn, false);
      formError(f, e.message, null, e.status === 404 ? '<a class="btn btn-dark btn-sm" href="#/cadastro">Fazer meu cadastro</a>' : '');
    }
  };
}

async function entered(r) {
  setPending(null); sessionStorage.removeItem(DRAFT); localStorage.removeItem('bb_ref');
  await loadMe();
  // Veio por indicação: o presente aparece logo de cara.
  if (r.gift && S.summary) S.stamped = { gained: 0, won: S.summary.rewards, gift: true };
  restart(S.stamped ? '#/carimbo' : '#/inicio');
}

export async function codigo() {
  showTabs(null);
  if (!S.pending) return replace('#/');
  const from = S.pending.from === 'entrar' ? '#/entrar' : '#/cadastro';
  app.innerHTML = `${pageHead('Confirme', from)}
    <div class="wrap"><p class="muted">Mandamos um código de 6 dígitos no WhatsApp <b>${esc(fmtPhone(S.pending.phone))}</b>. <a href="#" id="fix">Número errado?</a></p>
    ${S.pending.devCode ? `<div class="devcode"><b>Modo teste:</b> nenhuma mensagem foi enviada. Código: <b>${esc(S.pending.devCode)}</b></div>` : ''}
    <input class="otp1" id="otp" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" placeholder="••••••" aria-label="Código de 6 dígitos">
    <div id="e"></div>
    <button class="btn btn-red" id="ok">Confirmar</button>
    <button class="btn btn-quiet" id="re" disabled>Reenviar código</button></div>`;
  $('#fix').onclick = e => { e.preventDefault(); if (S.pending.from === 'entrar') sessionStorage.setItem('bb_prefill', fmtPhone(S.pending.phone)); setPending(null); replace(from); };
  if (!S.pending.sentAt) { S.pending.sentAt = Date.now(); setPending(S.pending); }
  const tick = () => {
    const re = $('#re'); if (!re || re.querySelector('.spin')) return;
    const wait = Math.ceil(45 - (Date.now() - S.pending.sentAt) / 1000);
    re.disabled = wait > 0; re.textContent = wait > 0 ? `Reenviar código em ${wait}s` : 'Reenviar código';
  };
  tick(); every(1000, tick);
  const inp = $('#otp'), ok = $('#ok');
  inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 6); if (inp.value.length === 6) ok.click(); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
  inp.focus();
  ok.onclick = async () => {
    if (inp.value.length < 6) { $('#e').innerHTML = errBox('Digite os 6 números do código.'); return inp.focus(); }
    if (ok.disabled) return;
    busy(ok, true, 'Confirmando…');
    try { const r = await api('/verify', { method: 'POST', body: { code: inp.value } }); await entered(r); }
    catch (e) { busy(ok, false); $('#e').innerHTML = errBox(e.message); inp.value = ''; inp.focus(); }
  };
  $('#re').onclick = async () => {
    const re = $('#re'); busy(re, true);
    try { const r = await api('/resend', { method: 'POST' }); setPending({ ...S.pending, devCode: r.devCode || S.pending.devCode, sentAt: Date.now() }); toast('Código reenviado'); replace('#/codigo'); }
    catch (e) { re.innerHTML = 'Reenviar código'; re.disabled = false; toast(e.message); }
  };
}

