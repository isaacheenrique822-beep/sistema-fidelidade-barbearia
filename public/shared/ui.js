// Peças de tela usadas pelas três telas: folha que sobe de baixo, pergunta de sim/não e botão ocupado.
import { esc } from './api.js';

let open = null;        // folha aberta agora
let skipPop = false;    // o próximo "voltar" fomos nós que pedimos
let useHistory = false; // no app do cliente, o voltar do celular fecha a folha

export const sheetsUseHistory = () => { useHistory = true; };

function remove() {
  if (!open) return;
  const { el, onClose, focus } = open;
  open = null;
  document.removeEventListener('keydown', onKey);
  el.remove();
  document.body.classList.remove('has-sheet');
  onClose?.();
  focus?.focus?.({ preventScroll: true });
}
function onKey(e) {
  if (e.key === 'Escape') return closeSheet();
  if (e.key !== 'Tab' || !open) return;
  const f = [...open.el.querySelectorAll('a[href],button:not(:disabled),input,select,textarea')];
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// Abre a folha (ou troca o conteúdo, se já houver uma aberta). Devolve o elemento da folha.
export function openSheet(html, { title = '', center = false, onClose } = {}) {
  const inner = `${title ? `<h3>${esc(title)}</h3>` : ''}${html}`;
  if (open) {
    const s = open.el.firstElementChild;
    const prev = open.onClose; open.onClose = onClose; prev?.();
    s.className = `sheet${center ? ' center' : ''}`; s.innerHTML = inner; s.scrollTop = 0;
    s.setAttribute('aria-label', title || 'Aviso');
    return s;
  }
  const el = document.createElement('div');
  el.className = 'modal';
  el.innerHTML = `<div class="sheet${center ? ' center' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title || 'Aviso')}" tabindex="-1">${inner}</div>`;
  open = { el, onClose, focus: document.activeElement };
  document.body.appendChild(el);
  document.body.classList.add('has-sheet');
  document.addEventListener('keydown', onKey);
  el.onclick = e => { if (e.target === el || e.target.closest('[data-close]')) closeSheet(); };
  el.firstElementChild.focus({ preventScroll: true });
  if (useHistory) history.pushState({ ...history.state, sheet: 1 }, '');
  return el.firstElementChild;
}
export function closeSheet() {
  if (!open) return;
  remove();
  if (useHistory && history.state?.sheet) { skipPop = true; history.back(); }
}
// Fecha sem mexer no histórico (quando a tela já está mudando).
export const dropSheet = remove;
export const sheetIsOpen = () => !!open;

// Chamado no popstate. Devolve true quando o "voltar" só fechou a folha.
export function handledPop() {
  if (skipPop) { skipPop = false; return true; }
  if (open) { remove(); return true; }
  return false;
}

// Espera o "voltar" que nós pedimos terminar, para a próxima tela ou folha não se atropelar com ele.
const settled = () => new Promise(done => {
  if (!skipPop) return done();
  window.addEventListener('popstate', () => done(), { once: true });
  setTimeout(() => { skipPop = false; done(); }, 400);
});

// Pergunta de sim ou não. Devolve uma promessa com true/false.
export function ask({ title, text = '', yes = 'Confirmar', no = 'Agora não', danger = false }) {
  return new Promise(resolve => {
    let answer = false;
    const s = openSheet(`${text ? `<p class="muted sheet-p">${text}</p>` : ''}
      <button class="btn ${danger ? 'btn-danger' : 'btn-red'}" data-yes>${esc(yes)}</button><button class="btn btn-quiet" data-no>${esc(no)}</button>`,
    { title, onClose: () => setTimeout(() => settled().then(() => resolve(answer)), 0) });
    s.querySelector('[data-yes]').onclick = () => { answer = true; closeSheet(); };
    s.querySelector('[data-no]').onclick = () => closeSheet();
  });
}

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spin"></span>${label ? ' ' + label : ''}`; }
  else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = document.createElement('textarea');
  t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  t.remove(); return ok;
}
