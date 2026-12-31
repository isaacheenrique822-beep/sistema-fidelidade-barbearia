// Tela do barbeiro: agenda do dia, leitura do QR, fechamento com prêmio e provador de cortes.
import { api, $, $$, esc, fmtBRL, toast } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { setBrand, mark } from '/shared/marca.js';
import { openSheet, ask, busy } from '/shared/ui.js';
import { mountProvador, closeProvador } from '/shared/provador.js';

const app = $('#app');
const S = { staff: null, cfg: null, tab: 'agenda', view: '', day: '', today: '', board: null, only: 0, busy: false, back: null, serverAhead: 0 };
const time = iso => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const money = v => fmtBRL(v).replace(',00', '');
const service = id => S.cfg.services.find(s => s.id === id);
const names = ids => ids.map(i => service(i)?.nome || i).join(' + ');
const errHtml = m => `<div class="err" role="alert">${esc(m)}</div>`;
const lost = e => { if (e.status !== 401 || /Abra o cliente/.test(e.message)) return false; S.staff = null; stopCam(); render(); return true; };

// ---------------- sons: nem precisa olhar para o celular ----------------
let audio;
addEventListener('pointerdown', () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} });
function beep(kind) {
  navigator.vibrate?.(kind === 'bad' ? [60, 60, 60] : 70);
  if (audio?.state !== 'running') return;
  const notes = { read: [[1200, 0, .07]], ok: [[880, 0, .09], [1320, .1, .16]], bad: [[240, 0, .16], [190, .18, .24]] }[kind];
  for (const [f, at, len] of notes) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.frequency.value = f; o.type = kind === 'bad' ? 'square' : 'sine';
    g.gain.setValueAtTime(kind === 'bad' ? .12 : .3, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
  }
}

// ---------------- câmera do QR ----------------
const cam = { stream: null, starting: false, timer: 0, detector: null, last: '', lastAt: 0 };
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
function stopCam() { clearTimeout(cam.timer); cam.stream?.getTracks().forEach(t => t.stop()); cam.stream = null; }
const loadJsQR = () => (window.jsQR ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/shared/jsQR.js'; s.onload = ok; s.onerror = no; document.head.append(s); }));
async function pickReader() {
  // Android lê com o leitor do próprio aparelho, bem mais rápido. Nos outros, usa a biblioteca.
  if (cam.detector !== null) return;
  try { cam.detector = 'BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code') ? new BarcodeDetector({ formats: ['qr_code'] }) : false; } catch { cam.detector = false; }
  if (!cam.detector) await loadJsQR();
}
async function startCam() {
  const v = $('#v');
  if (!v || cam.starting) return;
  if (!navigator.mediaDevices?.getUserMedia) return camOff(true);
  cam.starting = true;
  try {
    await pickReader();
    cam.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    if (S.view !== 'scan') return stopCam();
    v.srcObject = cam.stream; await v.play(); camOff(false); loop();
  } catch { stopCam(); camOff(true); } finally { cam.starting = false; }
}
function camOff(off) {
  const el = $('#camoff'); if (!el) return;
  el.classList.toggle('hidden', !off);
  if (!off) return;
  el.innerHTML = `${icon('camera')}<b>Câmera desligada</b><span>Permita a câmera no navegador ou digite o código que aparece embaixo do QR.</span><button class="btn btn-white btn-sm" id="camon">Ligar câmera</button>`;
  $('#camon').onclick = startCam;
}
async function readFrame(v) {
  if (cam.detector) { try { return (await cam.detector.detect(v))[0]?.rawValue || ''; } catch { cam.detector = false; await loadJsQR(); } }
  const side = Math.min(v.videoWidth, v.videoHeight), n = 480;
  if (!side || !window.jsQR) return '';
  canvas.width = n; canvas.height = n;
  ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, n, n);
  return window.jsQR(ctx.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: 'dontInvert' })?.data || '';
}
function loop() {
  clearTimeout(cam.timer);
  cam.timer = setTimeout(async () => {
    const v = $('#v');
    if (!cam.stream || !v || S.view !== 'scan') return;
    if (!S.busy && v.readyState >= 2) {
      const text = await readFrame(v).catch(() => '');
      if (text && S.view === 'scan' && !S.busy && !(text === cam.last && Date.now() - cam.lastAt < 5000)) handle(text);
    }
    loop();
  }, 110);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return stopCam();
  if (S.view === 'scan') startCam(); else if (S.view === 'agenda') agenda(true);
});

// ---------------- estrutura ----------------
const TABS = [['agenda', 'Agenda', 'calendar'], ['qr', 'Ler QR', 'qr'], ['provador', 'Provador', 'face']];
function shell() {
  app.className = 'wrap';
  app.innerHTML = `${S.cfg.demo ? '<div class="demo">Modo demonstração</div>' : ''}
    <header class="top">${mark()}<div class="info"><b>${S.staff.role === 'dono' ? 'Barbearia' : esc(S.staff.name)}</b><small>${S.staff.role === 'dono' ? 'Todos os barbeiros' : 'Sua agenda'}</small></div>
      <div class="r">${S.staff.role === 'dono' ? '<a href="/painel">Painel</a>' : ''}<button id="out">Sair</button></div></header>
    <nav class="btabs" aria-label="Telas">${TABS.map(([k, l, i]) => `<button data-tab="${k}">${icon(i)}${l}</button>`).join('')}</nav>
    <main id="work" aria-live="polite"></main>`;
  $('#out').onclick = async () => { stopCam(); closeProvador(); await api('/staff/logout', { method: 'POST' }).catch(() => {}); S.staff = null; render(); };
  $$('[data-tab]').forEach(b => b.onclick = () => open(b.dataset.tab));
}
function open(tab) {
  clearTimeout(S.back); S.tab = tab; S.busy = false;
  $$('[data-tab]').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (tab !== 'qr') stopCam();
  closeProvador();
  ({ agenda, qr: scan, provador })[tab]();
}
function show(view, html, panel = true) { clearTimeout(S.back); S.view = view; $('#work').innerHTML = panel ? `<div class="panel">${html}</div>` : html; scrollTo(0, 0); }

// ---------------- agenda do dia ----------------
const STATUS = { marcado: '', chegou: 'Na casa', concluido: 'Concluído', faltou: 'Faltou' };
const addDay = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayLabel = d => { const n = Math.round((new Date(`${d}T12:00:00Z`) - new Date(`${S.today}T12:00:00Z`)) / 864e5), t = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${d}T12:00:00Z`)); return [{ '-1': 'Ontem', 0: 'Hoje', 1: 'Amanhã' }[n] || t.split(',')[0], n >= -1 && n <= 1 ? t : t.split(', ')[1]]; };
async function agenda(quiet) {
  if (quiet !== true) show('agenda', '<div class="wait"><span class="spin"></span></div>', false); else S.view = 'agenda';
  try { S.board = await api(`/barbeiro/day${S.day ? `?day=${S.day}` : ''}`); }
  catch (e) { if (lost(e)) return; if (S.view === 'agenda') show('agenda', `${errHtml(e.message)}<button class="btn btn-dark" id="again">Tentar de novo</button>`); if ($('#again')) $('#again').onclick = agenda; return; }
  if (S.view !== 'agenda') return;
  S.day = S.board.day; S.today = S.board.today; S.serverAhead = new Date(S.board.now) - Date.now();
  drawAgenda();
}
function drawAgenda() {
  const b = S.board, now = Date.now() + S.serverAhead, dono = S.staff.role === 'dono';
  const mine = b.appointments.filter(a => !S.only || a.staffId === S.only), recent = b.recent.filter(v => !S.only || v.staff_id === S.only);
  // Quem já foi atendido sai da lista e aparece embaixo, em Atendidos.
  const list = mine.filter(a => a.status !== 'concluido'), open = list.filter(a => ['marcado', 'chegou'].includes(a.status));
  const [d1, d2] = dayLabel(S.day), next = S.day === S.today ? open.find(a => a.status === 'chegou') || open.find(a => new Date(a.endsAt) > now) : null;
  const row = a => `<button class="ap ${a.status}${a === next ? ' now' : ''}" data-ap="${a.id}" ${['marcado', 'chegou'].includes(a.status) ? '' : 'disabled'}>
    <span class="hr">${time(a.startsAt)}<small>${time(a.endsAt)}</small></span>
    <span class="tx"><b>${esc(a.customer)}</b><small>${esc(names(a.services))}${dono && !S.only ? `, com ${esc(b.barbers.find(x => x.id === a.staffId)?.name || '')}` : ''}</small>
    ${a.look ? `<em>${icon('face')}Quer: ${esc(a.look)}</em>` : ''}${a.via === 'passe' ? `<em class="gold">${icon('crown')}Usou o passe livre</em>` : ''}${a.movedFrom ? `<em>${icon('swap')}Era ${time(a.movedFrom)}, mudou por um passe</em>` : ''}</span>
    ${STATUS[a.status] ? `<i class="stt ${a.status}">${STATUS[a.status]}</i>` : icon('next', 'go')}</button>`;
  show('agenda', `<div class="dayb"><button data-d="-1" aria-label="Dia anterior">${icon('back')}</button><div><b>${d1}</b><small>${esc(d2)}</small></div><button data-d="1" aria-label="Próximo dia">${icon('next')}</button></div>
    ${dono && b.barbers.length > 1 ? `<div class="who-f">${[{ id: 0, name: 'Todos' }, ...b.barbers].map(x => `<button data-w="${x.id}" class="${x.id === S.only ? 'on' : ''}" aria-pressed="${x.id === S.only}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <div class="aps">${list.length ? list.map(row).join('') : `<div class="none">${icon('calendar')}<b>${mine.length ? 'Todo mundo atendido' : 'Nenhum horário marcado'}</b><span>Chegou alguém sem marcar? Leia o QR do cartão.</span></div>`}</div>
    <button class="nocard" id="nocard">${icon('adduser')}Cliente sem cartão? Mostrar QR de cadastro${icon('next', 'go')}</button>
    ${recent.length ? `<aside class="today"><div class="hd"><h3>Atendidos</h3><span>${recent.length}</span></div>${recent.map(v => `<div class="it"><b>${esc(v.customer.split(' ')[0])}, ${esc(names(v.services))}</b><span>${money(v.paid)}</span>${v.canUndo ? `<button data-undo="${v.id}" data-n="${esc(v.customer.split(' ')[0])}">Desfazer</button>` : `<span>${time(v.created_at)}</span>`}</div>`).join('')}</aside>` : ''}`, false);
  $$('[data-d]').forEach(x => x.onclick = () => { S.day = addDay(S.day, +x.dataset.d); agenda(true); });
  $$('[data-w]').forEach(x => x.onclick = () => { S.only = +x.dataset.w; drawAgenda(); });
  $$('[data-ap]').forEach(x => x.onclick = async () => { x.classList.add('load'); try { customer(await api(`/barbeiro/open/${x.dataset.ap}`), 'agenda'); } catch (e) { x.classList.remove('load'); if (!lost(e)) toast(e.message, 3200); } });
  $$('[data-undo]').forEach(x => x.onclick = async () => {
    if (!await ask({ title: 'Desfazer o atendimento?', text: `O carimbo de ${esc(x.dataset.n)} sai do cartão. Se um prêmio foi usado, ele volta.`, yes: 'Desfazer', no: 'Manter' })) return;
    try { await api('/barbeiro/undo', { method: 'POST', body: { visitId: +x.dataset.undo } }); toast('Desfeito'); } catch (e) { toast(e.message, 3500); }
    agenda(true);
  });
  $('#nocard').onclick = signupQR;
}
async function signupQR() {
  try { const q = await api('/barbeiro/cadastro-qr'); openSheet(`<p class="muted">O cliente aponta a câmera do celular dele e faz o cartão na hora.</p><div class="bigqr">${q.svg}</div><button class="btn btn-dark" data-close>Fechar</button>`, { title: 'Fazer o cartão', center: true }); }
  catch (e) { toast(e.message); }
}

// ---------------- leitura do QR ----------------
function scan() {
  show('scan', `<div class="cam"><video id="v" playsinline muted></video><div class="frame"></div><div class="msg">Aponte para o QR do cliente</div><div class="off hidden" id="camoff"></div></div>
    <form class="type" id="f"><input class="inp" id="code" placeholder="Ou digite o código" aria-label="Código do cliente" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go"><button class="btn btn-dark">OK</button></form>`);
  $('#f').onsubmit = e => { e.preventDefault(); const v = $('#code').value.trim(); if (v && !S.busy) handle(v, true); };
  startCam();
}
async function handle(text, typed) {
  S.busy = true; cam.last = text; cam.lastAt = Date.now();
  $('.cam').classList.add('hit'); setTimeout(() => $('.cam')?.classList.remove('hit'), 350);
  if (!typed) beep('read');
  try { const r = await api('/barbeiro/lookup', { method: 'POST', body: { scan: text } }); stopCam(); S.busy = false; customer(r, 'qr'); }
  catch (e) {
    if (lost(e)) return;
    beep('bad'); const c = $('.cam'); if (!c) return;
    const b = document.createElement('button'); b.className = 'bad'; b.type = 'button'; b.setAttribute('role', 'alert'); b.innerHTML = `${icon('alert')}${esc(e.message)}`; c.append(b);
    const clear = () => { b.remove(); S.busy = false; }; b.onclick = clear; setTimeout(clear, 2600);
  }
}

// ---------------- cliente: serviços, prêmio e fechamento ----------------
function customer(r, from) {
  const c = r.customer, ap = r.appointment, t = r.trail;
  const pick = { services: ap ? [...ap.services] : ['corte'], reward: 0 };
  let bill = null, turn = 0;
  const future = ap && S.today && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ap.startsAt)) > S.today;
  const draw = () => {
    show('customer', `<div class="who"><div class="av">${esc(c.firstName[0])}</div><div><b>${esc(c.name)}</b><span>${esc(r.level)}, ${r.visits} ${r.visits === 1 ? 'visita' : 'visitas'}</span></div></div>
      <div class="trk"><div class="prog"><i style="width:${t.pos / t.size * 100}%"></i></div><span><b>${t.pos}</b> de ${t.size} carimbos${r.next ? `. ${r.next.left === 1 ? 'Falta 1' : `Faltam ${r.next.left}`} para: ${esc(r.next.title)}` : ''}</span></div>
      ${ap ? `<div class="apl"><span>${icon('clock')}Marcado para ${time(ap.startsAt)}</span>${ap.look ? `<span>${icon('face')}Quer: <b>${esc(ap.look)}</b></span>` : ''}</div>
        ${future ? '' : `<div class="two">${ap.status === 'marcado' ? `<button class="btn btn-soft" data-st="chegou">${icon('check')}Chegou</button><button class="btn btn-line" data-st="faltou">Faltou</button>` : `<button class="btn btn-line" data-st="marcado">${icon('undo')}Ainda não chegou</button>`}</div>`}` : ''}
      <h3>O que foi feito</h3><div class="svs">${S.cfg.services.map(s => { const on = pick.services.includes(s.id); return `<button data-s="${s.id}" class="${on ? 'on' : ''}" aria-pressed="${on}"><span>${esc(s.nome)}</span><small>${money(s.preco)}</small></button>`; }).join('')}</div>
      ${r.rewards.length ? `<h3>Prêmio para usar hoje</h3><div class="rws">${r.rewards.map(w => { const on = pick.reward === w.id; return `<button data-r="${w.id}" class="${on ? 'on' : ''}" aria-pressed="${on}"><span class="bx">${icon('check')}</span><span><b>${esc(w.titulo)}</b><small>${esc(w.texto)}</small></span></button>`; }).join('')}</div>` : ''}
      <div class="tot" id="tot"></div><div id="e"></div>
      ${future ? '<p class="fut">Este horário é de outro dia. Dá para fechar quando ele chegar.</p>' : '<button class="btn btn-red stamp" id="go">Concluir<small id="gs"></small></button>'}
      ${ap ? '<button class="btn btn-quiet red" data-st="cancelado">Desmarcar este horário</button>' : ''}<button class="btn btn-quiet" id="cancel">Voltar</button>`);
    $$('[data-s]').forEach(b => b.onclick = () => {
      const k = b.dataset.s, cover = service(k).contem || [];
      if (pick.services.includes(k)) pick.services = pick.services.filter(x => x !== k);
      // Corte + barba já inclui os dois: não deixa cobrar em dobro.
      else pick.services = [...pick.services.filter(x => !(service(x).contem || []).some(y => cover.includes(y)) || (k !== 'combo' && x !== 'combo')), k];
      keep();
    });
    $$('[data-r]').forEach(b => b.onclick = () => { const id = +b.dataset.r; pick.reward = pick.reward === id ? 0 : id; keep(); });
    $$('[data-st]').forEach(b => b.onclick = () => status(b.dataset.st));
    $('#cancel').onclick = () => open(from);
    if ($('#go')) $('#go').onclick = finish;
    total();
  };
  const keep = () => { const y = scrollY; draw(); scrollTo(0, y); };
  const total = async () => {
    const me = ++turn, go = $('#go');
    if (!pick.services.length && !pick.reward) { bill = null; $('#tot').innerHTML = '<span>Escolha o que foi feito</span>'; if (go) go.disabled = true; return; }
    try {
      const b = await api('/barbeiro/price', { method: 'POST', body: { token: r.token, services: pick.services, rewardId: pick.reward || null } });
      if (me !== turn || !$('#tot')) return;
      bill = b;
      $('#tot').innerHTML = `<span>Cobrar${b.off ? `<small>${money(b.total)} menos ${money(b.off)} do prêmio</small>` : ''}</span><b>${money(b.paid)}</b>`;
      if (go) { go.disabled = false; $('#gs').textContent = b.stamp ? 'e dar o carimbo' : 'esta visita não dá carimbo'; }
    } catch (e) { if (me === turn && !lost(e)) $('#e').innerHTML = errHtml(e.message); }
  };
  const status = async st => {
    if (st === 'cancelado' && !await ask({ title: 'Desmarcar este horário?', text: `${esc(c.firstName)} perde o horário das ${time(ap.startsAt)}.`, yes: 'Desmarcar', no: 'Manter', danger: true })) return;
    if (st === 'faltou' && !await ask({ title: 'Marcar falta?', text: `A falta de ${esc(c.firstName)} zera a missão de pontualidade.`, yes: 'Marcar falta', no: 'Voltar' })) return;
    try {
      await api('/barbeiro/status', { method: 'POST', body: { id: ap.id, status: st } });
      if (st === 'chegou') { ap.status = 'chegou'; toast(`${c.firstName} chegou`); return keep(); }
      if (st === 'marcado') { ap.status = 'marcado'; return keep(); }
      toast(st === 'faltou' ? 'Falta marcada' : 'Horário desmarcado'); open('agenda');
    } catch (e) { if (!lost(e)) toast(e.message, 3500); }
  };
  const finish = async () => {
    const go = $('#go'); busy(go, true, 'Fechando…');
    try { finished(await api('/barbeiro/conclude', { method: 'POST', body: { token: r.token, services: pick.services, rewardId: pick.reward || null } }), from); }
    catch (e) { if (lost(e)) return; beep('bad'); busy(go, false); $('#e').innerHTML = errHtml(e.message); }
  };
  draw();
}
function finished(x, from) {
  beep('ok');
  const why = { hoje: 'Já ganhou o carimbo de hoje', premio: 'Visita com corte grátis não dá carimbo', servico: 'Só corte, barba ou o combo dão carimbo' }[x.reason];
  show('done', `<div class="done"><div class="c">${icon('check')}</div><h2>${x.stamp ? 'Carimbo dado' : 'Tudo certo'}</h2>
    <p><b>${esc(x.firstName)}</b>, ${x.pos} de ${x.size}. ${x.paid ? `Cobrar <b>${money(x.paid)}</b>` : 'Nada a cobrar'}</p>
    ${x.birthday ? '<div class="ok">Semana do aniversário: valeu em dobro. Dê os parabéns!</div>' : ''}${why ? `<div class="ok">${why}</div>` : ''}
    ${x.won.length ? `<div class="wonb"><small>${x.won.length === 1 ? 'Acabou de liberar' : 'Acabou de liberar estes prêmios'}</small>${x.won.map(w => `<b>${icon('gift')}${esc(w)}</b>`).join('')}<span>Conte para o cliente: é só resgatar no cartão.</span></div>` : ''}</div>
    <button class="btn btn-dark nextbtn" id="next">Próximo cliente</button><button class="btn btn-quiet" id="undo">${icon('undo')}Desfazer</button>`);
  $('#next').onclick = () => open(from);
  $('#undo').onclick = async () => { busy($('#undo'), true, 'Desfazendo…'); try { await api('/barbeiro/undo', { method: 'POST', body: { visitId: x.visitId } }); toast('Desfeito'); } catch (e) { toast(e.message, 3500); } open(from); };
}

// ---------------- provador ----------------
function provador() {
  show('provador', '<div id="prov"></div>', false);
  mountProvador($('#prov'), { looks: S.cfg.looks, facing: 'environment' });
}

// ---------------- entrada ----------------
function login() {
  S.view = 'login'; app.className = 'wrap';
  app.innerHTML = `<div class="login">${mark()}<h1 class="d" style="font-size:38px">Barbeiro</h1><p>Agenda, carimbos e provador</p></div>
    <form class="panel" id="f"><label class="f"><span>Usuário</span><input class="inp" name="login" autocomplete="username" autocapitalize="none" autocorrect="off" required></label>
    <label class="f"><span>Senha</span><input class="inp" name="password" type="password" autocomplete="current-password" required></label>
    <div id="e"></div><button class="btn btn-red" id="go">Entrar</button></form>${S.cfg.demo ? '<a class="btn btn-ghost" style="margin-top:14px" href="/demo">Entrar pela demonstração</a>' : ''}`;
  $('#f').onsubmit = async e => {
    e.preventDefault(); const body = Object.fromEntries(new FormData(e.target));
    busy($('#go'), true, 'Entrando…');
    try { S.staff = (await api('/staff/login', { method: 'POST', body })).staff; render(); }
    catch (er) { busy($('#go'), false); $('#e').innerHTML = errHtml(er.message); }
  };
}
function render() { clearTimeout(S.back); closeProvador(); if (!S.staff) return login(); shell(); open(location.hash === '#provador' ? 'provador' : 'agenda'); }

(async function boot() {
  try { [S.cfg, { staff: S.staff }] = await Promise.all([api('/config'), api('/staff/me')]); setBrand(S.cfg.brand); render(); }
  catch (e) { app.innerHTML = `<div class="login">${mark()}<p style="margin:14px 0">${esc(e.message)}</p><button class="btn btn-white" id="again">Tentar de novo</button></div>`; $('#again').onclick = boot; }
})();
setInterval(() => { if (S.view === 'agenda' && !document.hidden && !$('.modal')) agenda(true); }, 45000);

