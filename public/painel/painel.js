// Painel do dono: números, clientes, gamificações, ajustes e equipe.
import { api, $, $$, esc, toast, fmtDate, fmtBRL, fmtPhone } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { openSheet, closeSheet, ask, busy } from '/shared/ui.js';
import { setBrand, brandName, brandHtml, mark } from '/shared/marca.js';

const root = $('#root');
const S = { staff: null, cfg: null, days: 30, view: '', nav: 0 };
const pct = v => (v == null ? '—' : `${Math.round(v * 100)}%`);
const num = v => (v ?? 0).toLocaleString('pt-BR');
const money = v => fmtBRL(v).replace(',00', '');
const errHtml = m => `<div class="err" role="alert">${esc(m)}</div>`;
const SEG = { ativo: 'Ativo', risco: 'Em risco', sumido: 'Sumido', novo: 'Só cadastro' };
const TIPO = { trilha: 'Trilha', missao: 'Missões', auto: 'Acontecem sozinhas' };

// ---------------- estrutura ----------------
const MENU = [['', [['geral', 'Visão geral', 'chart'], ['clientes', 'Clientes', 'user'], ['jogo', 'Gamificações', 'trophy']]], ['Configurar', [['ajustes', 'Minha barbearia', 'store'], ['equipe', 'Equipe', 'team']]]];
function shell(inner) {
  const menu = `${MENU.map(([t, items]) => `${t ? `<p class="gt">${t}</p>` : ''}${items.map(([k, l, i]) => `<a href="#/${k}" ${S.view === k ? 'class="on" aria-current="page"' : ''}>${icon(i)}<span>${l}</span></a>`).join('')}`).join('')}<a href="/barbeiro">${icon('scissors')}<span>Tela do barbeiro</span></a>`;
  root.innerHTML = `<aside class="side"><div class="top">${brandHtml()}</div><div class="who"><button id="mn" aria-haspopup="dialog">${icon('menu')}Menu</button></div>
    <nav class="nav" aria-label="Painel">${menu}</nav><div class="me">${esc(S.staff.name)}<p class="mel"><a href="#/senha">Minha senha</a><button data-out>Sair</button></p></div></aside>
    <main>${S.cfg.demo ? '<div class="demo">Modo demonstração: clientes e números inventados. Desligue antes de usar com clientes de verdade.</div>' : ''}${inner}</main>`;
  const out = el => $$('[data-out]', el).forEach(b => b.onclick = async () => { await api('/staff/logout', { method: 'POST' }).catch(() => {}); location.reload(); });
  out(root);
  $('#mn').onclick = () => { const s = openSheet(`<nav class="mnav" aria-label="Painel">${menu}</nav><a class="btn btn-line mt" href="#/senha">Minha senha</a><button class="btn btn-soft mt" data-out>Sair</button>`, { title: 'Menu' }); out(s); $$('a', s).forEach(a => a.addEventListener('click', closeSheet)); };
}
const wait = () => { const m = $('main'); if (m && $('.head', m)) m.classList.add('wait'); else shell('<div class="empty-c"><span class="spin dark"></span></div>'); };
const head = (title, sub, right = '') => `<div class="head"><div><h1>${title}</h1><p>${sub}</p></div>${right}</div>`;

// ---------------- gráfico de barras ----------------
const dm = d => `${d.slice(8)}/${d.slice(5, 7)}`;
function bars(series) {
  const max = Math.max(...series.map(s => s.n));
  if (!max) return '<div class="empty-c">Nada no período.</div>';
  const raw = max / 3, p = 10 ** Math.floor(Math.log10(Math.max(raw, 1))), step = Math.max(1, [1, 2, 5, 10].map(m => m * p).find(v => v >= raw)), top = Math.ceil(max / step) * step, n = series.length;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  return `<div class="chart" data-chart><div class="grid" aria-hidden="true">${ticks.map(t => `<i style="bottom:${t / top * 100}%"></i><em style="top:${100 - t / top * 100}%">${num(t)}</em>`).join('')}</div>
    <div class="cols">${series.map((s, i) => `<button type="button" tabindex="-1" data-x="${(i + .5) / n * 100}" data-w="${dm(s.from)} a ${dm(s.to)}" data-v="${num(s.n)} ${s.n === 1 ? 'visita' : 'visitas'}" aria-label="${dm(s.from)} a ${dm(s.to)}: ${s.n} visitas"><i style="height:${s.n / top * 100}%"></i></button>`).join('')}</div>
    <div class="xs each" aria-hidden="true">${series.map((s, i) => (n <= 6 || i % 2 === (n - 1) % 2 ? `<span style="left:${(i + .5) / n * 100}%">${dm(s.to)}</span>` : '')).join('')}</div></div>`;
}
function bindCharts() {
  $$('[data-chart]').forEach(c => {
    const cols = $('.cols', c), tip = document.createElement('div'); tip.className = 'tip hidden'; cols.append(tip);
    const on = e => { const b = e.target.closest('button'); if (!b) return; tip.innerHTML = `<b>${b.dataset.v}</b>${b.dataset.w}`; tip.classList.remove('hidden'); const w = cols.clientWidth, half = tip.offsetWidth / 2; tip.style.left = `${Math.min(Math.max(b.dataset.x / 100 * w, half), w - half)}px`; };
    cols.addEventListener('pointerover', on); cols.addEventListener('click', on); cols.addEventListener('pointerleave', () => tip.classList.add('hidden'));
  });
}

// ---------------- visão geral ----------------
function delta(cur, prev) {
  if (!prev) return '';
  const d = Math.round((cur - prev) / prev * 100);
  return d ? `<span class="dlt ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</span> contra os ${S.days} dias antes` : 'igual ao período anterior';
}
async function geral() {
  wait(); const nav = ++S.nav, o = await api(`/painel/overview?days=${S.days}`);
  if (nav !== S.nav) return;
  const k = o.kpis, t = o.todo, maxT = Math.max(1, ...o.trail.map(x => x.n));
  const go = (seg, n, title, sub) => `<a href="#/clientes?s=${seg}" class="${n ? '' : 'zero'}"><b>${num(n)}</b><span>${title}</span><small>${sub}</small></a>`;
  const kpi = (l, v, ...sub) => `<div class="kpi"><span>${l}</span><b>${v}</b>${sub.filter(Boolean).map(s => `<small>${s}</small>`).join('')}</div>`;
  shell(`${head('Visão geral', `Últimos ${S.days} dias`, `<div class="f"><select id="fd" aria-label="Período">${[7, 30, 90].map(v => `<option value="${v}" ${S.days === v ? 'selected' : ''}>${v} dias</option>`).join('')}</select></div>`)}
    <h2 class="lead">Quem chamar hoje</h2>
    <div class="todo t4">${go('perto', t.perto, 'A 1 carimbo do prêmio', 'O melhor motivo para voltar')}${go('parado', t.parado, 'Com prêmio parado', 'Ganharam e ainda não usaram')}${go('risco', t.risco, 'Em risco', 'De 31 a 60 dias sem vir')}${go('sumido', t.sumido, 'Sumidos', 'Mais de 60 dias sem vir')}</div>
    <div class="kpis k8">
      <div class="kpi main"><span>Clientes que voltam em 30 dias</span><b>${pct(k.returnRate)}</b><small>É o número que este sistema existe para subir</small></div>
      ${kpi('Visitas', num(k.visits), delta(k.visits, k.visitsPrev))}${kpi('Faturamento', money(Math.round(k.revenue)), delta(k.revenue, k.revenuePrev))}
      ${kpi('Faltas', pct(k.noShow), 'dos horários marcados', 'Quem falta zera a missão "Pontual"')}
      ${kpi('Vieram em hora tranquila', pct(k.quiet), k.quietPrev != null ? `Antes: ${pct(k.quietPrev)}` : '', 'A missão puxa gente para o horário vazio')}
      ${kpi('Já saíram remarcados', pct(k.rebooked), 'Marcaram o próximo em até 24 h')}
      ${kpi('Prêmios usados', num(k.prizes), `Custo de ${money(k.prizeCost)}${k.costShare != null ? `, ${(k.costShare * 100).toFixed(1).replace('.', ',')}% do faturamento` : ''}`, k.passes ? `${num(k.passes)} ${k.passes === 1 ? 'passe livre usado' : 'passes livres usados'}` : '')}
    </div>
    <div class="g2"><div class="box"><h2>Visitas por semana</h2>${bars(o.weeks)}</div>
      <div class="box"><h2>Onde os clientes estão na trilha</h2>${o.trail.map(x => `<div class="hbar"><span>${x.from === x.to ? x.from : `${x.from} a ${x.to}`}</span><div class="t"><i style="width:${x.n / maxT * 100}%"></i></div><b>${num(x.n)}</b><small>${esc(x.title)}</small></div>`).join('')}</div></div>
    <div class="box next"><div style="flex:1 1 260px"><h2 style="margin-bottom:4px">${num(k.customers)} clientes no programa</h2><p>${o.levels.map(l => `${num(l.n)} ${esc(l.label)}`).join(', ')}.</p></div><a class="btn btn-dark btn-sm" href="#/jogo">Ver as ${o.gamesOn} gamificações ligadas</a></div>`);
  $('#fd').onchange = e => { S.days = +e.target.value; geral(); };
  bindCharts();
}

// ---------------- clientes ----------------
function waText(r) {
  const first = r.name.split(' ')[0], link = location.origin;
  const body = r.open.length ? `Você tem prêmio esperando: ${r.open[0]}. É só resgatar no cartão e usar na próxima visita.`
    : r.next?.left === 1 ? `Falta só 1 carimbo para você ganhar: ${r.next.title}.`
      : ['risco', 'sumido'].includes(r.segment) ? `Faz um tempo que você não aparece. Seu cartão está com ${r.pos} ${r.pos === 1 ? 'carimbo guardado' : 'carimbos guardados'}${r.next ? ` e faltam ${r.next.left} para: ${r.next.title}` : ''}.` : 'Obrigado por cortar com a gente.';
  return `Fala, ${first}! Aqui é da ${brandName()}. ${body}\nSeu cartão e a agenda: ${link}\n\nSe não quiser receber mensagens, é só avisar.`;
}
function call(r) {
  const s = openSheet(`<p class="muted sheet-p">Para ${esc(r.name)}, ${esc(fmtPhone(r.phone))}. Abre o WhatsApp deste aparelho com o texto pronto. Você confere e envia.</p>
    <label class="f"><span>Mensagem</span><textarea class="inp" id="msg">${esc(waText(r))}</textarea></label>
    <a class="btn btn-green" id="open" target="_blank" rel="noopener">${icon('chat')}Abrir no WhatsApp</a><button class="btn btn-quiet" data-close>Cancelar</button>`, { title: 'Chamar o cliente' });
  $('#open', s).onclick = e => {
    if (S.cfg.demo) { e.preventDefault(); return toast('Na demonstração os números são inventados, então o WhatsApp não abre.', 3600); }
    e.currentTarget.href = `https://wa.me/${r.phone}?text=${encodeURIComponent($('#msg', s).value)}`; setTimeout(closeSheet, 50);
  };
}
const FILTERS = { '': ['Todas as situações', () => true], perto: ['A 1 carimbo do prêmio', r => r.next?.left === 1 && r.segment !== 'novo'], parado: ['Com prêmio parado', r => r.open.length], ativo: ['Ativos (até 30 dias)', r => r.segment === 'ativo'], risco: ['Em risco (31 a 60 dias)', r => r.segment === 'risco'], sumido: ['Sumidos (mais de 60)', r => r.segment === 'sumido'], novo: ['Só cadastro', r => r.segment === 'novo'] };
async function clientes() {
  wait(); const nav = ++S.nav, all = await api('/painel/clientes');
  if (nav !== S.nav) return;
  let seg = new URLSearchParams(location.hash.split('?')[1] || '').get('s') || '', q = '', max = 40;
  if (!FILTERS[seg]) seg = '';
  shell(`${head('Clientes', '<span id="cnt"></span>')}<div class="box"><div class="tools"><input class="inp" id="q" type="search" placeholder="Nome, WhatsApp ou cartão" aria-label="Buscar cliente">
    <select class="inp" id="sg" aria-label="Situação">${Object.entries(FILTERS).map(([k, [l]]) => `<option value="${k}" ${k === seg ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="clist" id="cl"></div><div class="ctable tw"><table><thead><tr><th>Cliente</th><th class="n">Visitas</th><th>Última</th><th>Trilha</th><th>Próximo prêmio</th><th>Situação</th><th>WhatsApp</th></tr></thead><tbody id="tb"></tbody></table></div><button class="btn btn-soft mt" id="more">Mostrar mais</button></div>`);
  const wa = r => (r.consent ? `<button class="wa" data-wa="${r.id}">${icon('chat')}Chamar</button>` : '<small class="muted">não aceita mensagens</small>');
  const next = r => (r.open.length ? `<b>${esc(r.open[0])}</b><br><small>pronto para usar${r.open.length > 1 ? ` e mais ${r.open.length - 1}` : ''}</small>` : r.next ? `${esc(r.next.title)}<br><small>${r.next.left === 1 ? 'falta 1' : `faltam ${r.next.left}`}</small>` : '—');
  const list = () => {
    const d = q.replace(/\D/g, ''), plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const rows = all.filter(FILTERS[seg][1]).filter(r => !q || plain(r.name).includes(plain(q)) || r.code.toLowerCase().includes(q.toLowerCase()) || (d.length > 3 && r.phone.includes(d))).sort((a, b) => (b.last || '').localeCompare(a.last || ''));
    $('#cnt').textContent = `${num(rows.length)} ${rows.length === 1 ? 'cliente' : 'clientes'}`;
    const cut = rows.slice(0, max);
    $('#tb').innerHTML = cut.map(r => `<tr><td><b>${esc(r.name)}</b><br><small>${esc(r.level)}, ${esc(r.code)}</small></td><td class="n">${r.visits}</td><td class="nw">${r.last ? fmtDate(r.last) : '—'}<br><small>${r.idle == null ? '' : r.idle === 0 ? 'hoje' : `há ${r.idle} ${r.idle === 1 ? 'dia' : 'dias'}`}</small></td>
      <td><div class="mini-t"><div class="t"><i style="width:${r.pos / S.cfg.trail * 100}%"></i></div><span>${r.pos}/${S.cfg.trail}</span></div></td><td>${next(r)}</td><td><span class="pill ${{ risco: 'em_risco', novo: 'sem_visita' }[r.segment] || r.segment}">${SEG[r.segment]}</span></td><td>${wa(r)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Ninguém nesta situação.</td></tr>';
    $('#cl').innerHTML = cut.map(r => `<div class="c"><div><b>${esc(r.name)}</b><small>${r.pos} de ${S.cfg.trail} carimbos, ${r.idle == null ? 'sem visita' : r.idle === 0 ? 'veio hoje' : `há ${r.idle} ${r.idle === 1 ? 'dia' : 'dias'}`}</small><small>${r.open.length ? `Prêmio pronto: ${esc(r.open[0])}` : r.next ? `${r.next.left === 1 ? 'Falta 1' : `Faltam ${r.next.left}`} para ${esc(r.next.title)}` : ''}</small></div>${r.consent ? wa(r) : ''}</div>`).join('') || '<p class="muted">Ninguém nesta situação.</p>';
    $('#more').classList.toggle('hidden', rows.length <= max);
    $$('[data-wa]').forEach(b => b.onclick = () => call(all.find(r => r.id === +b.dataset.wa)));
  };
  $('#q').oninput = e => { q = e.target.value.trim(); max = 40; list(); };
  $('#sg').onchange = e => { seg = e.target.value; max = 40; list(); };
  $('#more').onclick = () => { max += 40; list(); };
  list();
}

// ---------------- gamificações ----------------
async function jogo() {
  wait(); const nav = ++S.nav, o = await api('/painel/jogo');
  if (nav !== S.nav) return;
  const t = o.trail, row = g => `<div class="gm${g.on ? '' : ' off'}"><span class="ic">${icon(g.icone)}</span><div class="tx"><b>${esc(g.nome)}</b><p>${esc(g.como)}</p><p class="gain">${esc(g.premio.titulo)}</p>${g.porque ? `<small>Para você: ${esc(g.porque)}</small>` : ''}
      <small>${g.tipo === 'auto' ? `Aconteceu ${num(g.won)} ${g.won === 1 ? 'vez' : 'vezes'}` : `${num(g.won)} ${g.won === 1 ? 'ganhou' : 'ganharam'}, ${num(g.claimed)} ${g.claimed === 1 ? 'resgatou' : 'resgataram'}, ${num(g.used)} ${g.used === 1 ? 'usou' : 'usaram'}`}. Custo por prêmio: ${g.custo ? money(g.custo) : 'zero'}</small></div>
      <button class="tg${g.on ? ' on' : ''}" data-g="${g.id}" role="switch" aria-checked="${g.on}" aria-label="${esc(g.nome)}"><i></i></button></div>`;
  shell(`${head('Gamificações', `${o.games.filter(g => g.on).length} de ${o.games.length} ligadas`)}
    <div class="box ten mb"><div><span class="big">A trilha custa ${(t.share * 100).toFixed(1).replace('.', ',')}% do que o cliente gasta</span><p>Uma volta de ${S.cfg.trail} carimbos rende cerca de ${money(Math.round(t.revenue))} e devolve uns ${money(t.cost)} em prêmios. O custo é uma estimativa de produto e tempo de cadeira, sem as missões.</p></div></div>
    ${Object.entries(TIPO).map(([k, l]) => `<div class="box mb"><h2>${l}</h2>${o.games.filter(g => g.tipo === k).map(row).join('')}</div>`).join('')}`);
  $$('[data-g]').forEach(b => b.onclick = async () => {
    const g = o.games.find(x => x.id === b.dataset.g), on = !g.on;
    if (!on && !await ask({ title: `Desligar "${g.nome}"?`, text: 'Ninguém mais ganha este prêmio. Quem já ganhou continua podendo usar.', yes: 'Desligar', no: 'Manter ligada' })) return;
    b.disabled = true;
    try { await api(`/painel/jogo/${g.id}`, { method: 'POST', body: { on } }); toast(on ? 'Ligada. Conta a partir de agora.' : 'Desligada'); S.cfg = await api('/config'); const y = scrollY; await jogo(); scrollTo(0, y); }
    catch (e) { b.disabled = false; toast(e.message, 3500); }
  });
}

// ---------------- minha barbearia ----------------
const COLORS = ['#12805C', '#1F4E8C', '#8A1C2B', '#B5532A', '#3C3C46', '#6B3FA0'];
const WEEK = [['Mon', 'Segunda'], ['Tue', 'Terça'], ['Wed', 'Quarta'], ['Thu', 'Quinta'], ['Fri', 'Sexta'], ['Sat', 'Sábado'], ['Sun', 'Domingo']];
async function ajustes() {
  wait(); const nav = ++S.nav, s = await api('/painel/ajustes');
  if (nav !== S.nav) return;
  let color = s.brand.color, quiet = [...s.quiet.days];
  const n = (k, label, hint) => `<label class="f"><span>${label}</span><input class="inp" type="number" inputmode="numeric" name="${k}" value="${s.passe[k]}"><small class="muted">${hint}</small></label>`;
  shell(`${head('Minha barbearia', 'Vale para o cartão, a agenda e a tela do barbeiro')}
    <form class="g2" id="f"><div>
      <div class="box mb"><h2>Marca</h2><label class="f"><span>Nome</span><input class="inp" name="name" maxlength="40" value="${esc(s.brand.name)}"></label>
        <div class="f"><span class="lbl">Cor</span><div class="colors">${COLORS.map(c => `<button type="button" data-c="${c}" style="background:${c}" aria-label="Cor ${c}"></button>`).join('')}<input type="color" id="cx" value="${color}" aria-label="Outra cor"></div></div></div>
      <div class="box mb"><h2>Serviços e preços</h2>${s.services.map(x => `<label class="pr"><span>${esc(x.nome)}<small>${x.min ? `${x.min} min` : 'junto com o corte'}</small></span><input class="inp" type="number" inputmode="decimal" step="0.01" min="1" name="p_${x.id}" value="${x.preco}"></label>`).join('')}</div>
    </div><div>
      <div class="box mb"><h2>Funcionamento</h2>${WEEK.map(([k, l]) => { const h = s.hours[k]; return `<div class="wk" data-k="${k}"><label class="chk"><input type="checkbox" ${h ? 'checked' : ''}><span>${l}</span></label><input class="inp" type="time" value="${h?.[0] || '09:00'}" aria-label="${l}, abre"><input class="inp" type="time" value="${h?.[1] || '19:00'}" aria-label="${l}, fecha"></div>`; }).join('')}</div>
      <div class="box mb"><h2>Hora tranquila <small>Os horários vazios que a missão ajuda a encher</small></h2><div class="chips">${WEEK.map(([k, l]) => `<button type="button" data-q="${k}">${l.slice(0, 3)}</button>`).join('')}</div><label class="f narrow"><span>Até que horas</span><input class="inp" type="time" name="until" value="${s.quiet.until}"></label></div>
      <div class="box mb"><h2>Passe livre <small>Os limites que protegem quem perde o horário</small></h2><div class="f2">${n('avisoHoras', 'Antecedência (horas)', 'Não mexe em horário mais perto que isso')}${n('maxMinutos', 'Encaixe em até (minutos)', 'Distância máxima do horário original')}${n('protegeDias', 'Proteção (dias)', 'A mesma pessoa não é trocada de novo')}${n('porDia', 'Passes por dia', 'Para cada barbeiro')}</div></div>
    </div><div class="save"><div id="e"></div><button class="btn btn-red" id="go">Salvar</button></div></form>`);
  const paint = () => { $$('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === color.toLowerCase())); $$('[data-q]').forEach(b => { const on = quiet.includes(b.dataset.q); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); };
  $$('[data-c]').forEach(b => b.onclick = () => { color = b.dataset.c; $('#cx').value = color; paint(); });
  $('#cx').oninput = e => { color = e.target.value; paint(); };
  $$('[data-q]').forEach(b => b.onclick = () => { const k = b.dataset.q; quiet = quiet.includes(k) ? quiet.filter(x => x !== k) : [...quiet, k]; paint(); });
  paint();
  $('#f').onsubmit = async e => {
    e.preventDefault(); const f = e.target; busy($('#go'), true, 'Salvando…'); $('#e').innerHTML = '';
    const hours = Object.fromEntries($$('.wk').map(w => { const [on, a, b] = $$('input', w); return [w.dataset.k, on.checked ? [a.value, b.value] : null]; }));
    try {
      await api('/painel/ajustes', { method: 'PUT', body: { brand: { name: f.elements.name.value, color }, hours, quiet: { days: quiet, until: f.until.value }, prices: Object.fromEntries(s.services.map(x => [x.id, +f[`p_${x.id}`].value])), passe: Object.fromEntries(['avisoHoras', 'maxMinutos', 'protegeDias', 'porDia'].map(k => [k, f[k].value])) } });
      S.cfg = await api('/config'); setBrand(S.cfg.brand); toast('Salvo'); const y = scrollY; await ajustes(); scrollTo(0, y);
    } catch (er) { busy($('#go'), false); $('#e').innerHTML = errHtml(er.message); }
  };
}

// ---------------- equipe e senha ----------------
async function equipe() {
  wait(); const nav = ++S.nav, list = await api('/painel/equipe');
  if (nav !== S.nav) return;
  shell(`${head('Equipe', 'Cada barbeiro entra com o próprio usuário e vê só a agenda dele')}
    <div class="g2"><div class="box"><h2>Quem atende</h2>${list.filter(s => s.role === 'barbeiro').map(s => `<div class="tm-r${s.active ? '' : ' off'}"><div><b>${esc(s.name)}</b><small>usuário: ${esc(s.login)}${s.active ? '' : ', desligado'}</small></div><button class="lnk" data-pw="${s.id}">Nova senha</button><button class="lnk ${s.active ? 'red' : ''}" data-ac="${s.id}">${s.active ? 'Desligar' : 'Religar'}</button></div>`).join('') || '<p class="muted">Cadastre o primeiro barbeiro para abrir a agenda.</p>'}</div>
      <form class="box" id="f"><h2>Novo barbeiro</h2><label class="f"><span>Nome</span><input class="inp" name="name" maxlength="40" required></label><label class="f"><span>Usuário</span><input class="inp" name="login" autocapitalize="none" autocomplete="off" required></label><label class="f"><span>Senha (8 ou mais)</span><input class="inp" name="password" type="password" autocomplete="new-password" minlength="8" required></label><div id="e"></div><button class="btn btn-red" id="go">Cadastrar</button></form></div>`);
  const by = id => list.find(s => s.id === +id);
  $('#f').onsubmit = async e => { e.preventDefault(); busy($('#go'), true, 'Salvando…'); try { await api('/painel/equipe', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Barbeiro cadastrado'); equipe(); } catch (er) { busy($('#go'), false); $('#e').innerHTML = errHtml(er.message); } };
  $$('[data-ac]').forEach(b => b.onclick = async () => {
    const s = by(b.dataset.ac);
    if (s.active && !await ask({ title: `Desligar ${esc(s.name)}?`, text: 'Some da agenda dos clientes e não entra mais na tela do barbeiro. O histórico fica.', yes: 'Desligar', no: 'Manter' })) return;
    try { await api(`/painel/equipe/${s.id}`, { method: 'POST', body: { active: !s.active } }); equipe(); } catch (e) { toast(e.message); }
  });
  $$('[data-pw]').forEach(b => b.onclick = () => {
    const s = by(b.dataset.pw), sh = openSheet('<form><label class="f"><span>Senha nova (8 ou mais)</span><input class="inp" name="password" type="password" autocomplete="new-password" minlength="8" required></label><div class="e"></div><button class="btn btn-red">Salvar</button><button type="button" class="btn btn-quiet" data-close>Cancelar</button></form>', { title: `Senha de ${s.name}` });
    $('form', sh).onsubmit = async e => { e.preventDefault(); try { await api(`/painel/equipe/${s.id}`, { method: 'POST', body: { password: e.target.password.value } }); closeSheet(); toast('Senha trocada'); } catch (er) { $('.e', sh).innerHTML = errHtml(er.message); } };
  });
}
function senha() {
  shell(`${head('Minha senha', 'Os outros aparelhos saem da conta')}<form class="box narrow" id="f"><label class="f"><span>Senha atual</span><input class="inp" name="current" type="password" autocomplete="current-password" required></label><label class="f"><span>Senha nova (8 ou mais)</span><input class="inp" name="password" type="password" autocomplete="new-password" minlength="8" required></label><div id="e"></div><button class="btn btn-red" id="go">Trocar senha</button></form>`);
  $('#f').onsubmit = async e => { e.preventDefault(); busy($('#go'), true); try { await api('/staff/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Senha trocada'); location.hash = '#/geral'; } catch (er) { busy($('#go'), false); $('#e').innerHTML = errHtml(er.message); } };
}

// ---------------- entrada ----------------
function login() {
  root.innerHTML = `<div class="login"><div class="lt">${mark()}<h1 class="d">Painel do dono</h1></div><form class="box" id="f"><label class="f"><span>Usuário</span><input class="inp" name="login" autocomplete="username" autocapitalize="none" required></label><label class="f"><span>Senha</span><input class="inp" name="password" type="password" autocomplete="current-password" required></label><div id="e"></div><button class="btn btn-red" id="go">Entrar</button></form>${S.cfg.demo ? '<a class="btn btn-soft mt" href="/demo">Entrar pela demonstração</a>' : ''}</div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault(); busy($('#go'), true, 'Entrando…');
    try { const { staff } = await api('/staff/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); S.staff = staff; if (staff.role !== 'dono') return location.assign('/barbeiro'); route(); }
    catch (er) { busy($('#go'), false); $('#e').innerHTML = errHtml(er.message); }
  };
}
const VIEWS = { geral, clientes, jogo, ajustes, equipe, senha };
async function route() {
  if (!S.staff) return login();
  if (S.staff.role !== 'dono') return location.assign('/barbeiro');
  const v = location.hash.replace(/^#\/?/, '').split('?')[0]; S.view = VIEWS[v] ? v : 'geral'; scrollTo(0, 0);
  try { await VIEWS[S.view](); }
  catch (e) { if (e.status === 401) { S.staff = null; return login(); } shell(`${errHtml(e.message)}<button class="btn btn-dark btn-sm" id="again">Tentar de novo</button>`); $('#again').onclick = route; }
}
window.addEventListener('hashchange', route);
(async function boot() {
  try { [S.cfg, { staff: S.staff }] = await Promise.all([api('/config'), api('/staff/me')]); setBrand(S.cfg.brand); document.title = `Painel: ${brandName()}`; route(); }
  catch (e) { root.innerHTML = `<div class="login">${errHtml(e.message)}<button class="btn btn-dark" id="again">Tentar de novo</button></div>`; $('#again').onclick = boot; }
})();
