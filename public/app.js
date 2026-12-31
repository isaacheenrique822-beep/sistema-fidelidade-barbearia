// App do cliente: liga as telas ao endereço e ao botão voltar. As telas estão em /app/.
import { api, $, esc } from '/shared/api.js';
import { paintIcons } from '/shared/icons.js';
import { setBrand, brandName, mark } from '/shared/marca.js';
import { sheetsUseHistory, dropSheet, handledPop } from '/shared/ui.js';
import { app, S, setRouter, go, replace, loadMe, leaveScreen, errBox } from './app/core.js';
import { welcome, cadastro, entrar, codigo } from './app/entrada.js';
import { inicio, qr, carimbo, historico } from './app/cartao.js';
import { desafios } from './app/premios.js';
import { agenda } from './app/agenda.js';
import { provador } from './app/provador.js';
import { perfil, regulamento, privacidade, openDoc } from './app/conta.js';

// Veio pelo link de um amigo (?i=CF-XXXX): guarda para o cadastro.
const qs = new URLSearchParams(location.search);
if (/^CF-[A-Z0-9]{4}$/i.test(qs.get('i') || '')) localStorage.setItem('bb_ref', qs.get('i').toUpperCase());
if (qs.has('i')) history.replaceState(null, '', '/' + location.hash);

const routes = { welcome, cadastro, entrar, codigo, inicio, qr, carimbo, historico, desafios, agenda, provador, perfil, regulamento, privacidade };
const PUBLIC = ['welcome', 'cadastro', 'entrar', 'codigo', 'regulamento', 'privacidade'];

async function router() {
  leaveScreen();
  dropSheet();
  let r = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (!r) r = S.me ? 'inicio' : 'welcome';
  if (!routes[r]) r = 'welcome';
  if (!PUBLIC.includes(r) && !S.me) { await loadMe().catch(() => null); if (!S.me) r = 'welcome'; }
  if (S.me && ['welcome', 'cadastro', 'entrar', 'codigo'].includes(r)) r = 'inicio';
  // Mantém o endereço igual à tela mostrada (sem criar histórico novo).
  const want = r === 'welcome' ? '#/' : `#/${r}`;
  if (location.hash.split('?')[0] !== want && !(r === 'welcome' && !location.hash)) history.replaceState(history.state, '', location.pathname + want);
  S.route = r;
  window.scrollTo(0, 0);
  try { await routes[r](); }
  catch (e) {
    if (e.status === 401) { S.me = null; S.summary = null; return replace('#/'); }
    if (S.route !== r) return;
    app.innerHTML = `<main class="wrap retry">${errBox(e.message)}<button class="btn btn-dark" id="again">Tentar de novo</button></main>`;
    $('#again').onclick = router;
  }
}
setRouter(router);
sheetsUseHistory();

// Links internos (#/...) e o botão voltar passam pelo nosso histórico.
document.addEventListener('click', e => {
  const doc = e.target.closest('[data-doc]');
  if (doc) { e.preventDefault(); return openDoc(doc.dataset.doc); }
  const b = e.target.closest('[data-back]');
  if (b) { e.preventDefault(); return history.state?.bb ? history.back() : replace(b.dataset.back); }
  const a = e.target.closest('a[href^="#/"]');
  if (a && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    const h = a.getAttribute('href');
    if (h.split('?')[0] === location.hash.split('?')[0]) return window.scrollTo({ top: 0, behavior: 'smooth' });
    // Da comemoração em diante, o voltar vai para os cartões, não para a festa de novo.
    if (S.route === 'carimbo') replace(h); else go(h);
  }
});
// O voltar do celular fecha a folha aberta antes de trocar de tela.
window.addEventListener('popstate', () => { if (!handledPop()) router(); });

async function boot() {
  try { S.cfg = await api('/config'); setBrand(S.cfg.brand); document.title = `${brandName()}: cartão fidelidade`; }
  catch (e) {
    app.innerHTML = `<main class="welcome nonet">${mark()}<h1 class="d">${e.offline ? 'Sem conexão' : 'Não abriu'}</h1><p class="lead">${e.offline ? 'Confira a internet e tente de novo.' : esc(e.message)}</p><button class="btn btn-red" id="retry">Tentar de novo</button></main>`;
    $('#retry').onclick = boot; return;
  }
  await loadMe().catch(() => null);
  router();
}
paintIcons();
boot();
