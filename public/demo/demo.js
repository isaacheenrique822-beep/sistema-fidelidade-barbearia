// Porta de entrada da demonstração: entra em qualquer papel com um toque.
import { api, $, $$, esc, toast } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { setBrand, brandHtml } from '/shared/marca.js';
import { ask, busy } from '/shared/ui.js';
const app = $('#app');
async function enter(b, body, to) { b.disabled = true; try { await api('/demo/entrar', { method: 'POST', body }); location.assign(to); } catch (e) { b.disabled = false; toast(e.message, 3500); } }
(async function boot() {
  try {
    const [cfg, { people }] = await Promise.all([api('/config'), api('/demo')]); setBrand(cfg.brand);
    app.innerHTML = `<div class="brand">${brandHtml()}</div><h1 class="d">Escolha por onde entrar</h1>
      <p class="lead">Tudo aqui é inventado: clientes, horários e números. Mexa à vontade e, no fim, volte tudo ao começo.</p>
      <h2>Como cliente</h2><div class="g">${people.map(p => `<button class="p" data-c="${p.id}"><span class="av">${esc(p.name[0])}</span><span><b>${esc(p.name)}</b><small>${esc(p.text || '')}</small></span>${icon('next', 'go')}</button>`).join('')}
        <a class="p" href="/" data-new><span class="av">${icon('add')}</span><span><b>Cliente novo</b><small>Faça o cadastro do zero, com dados inventados</small></span>${icon('next', 'go')}</a></div>
      <h2>Como barbearia</h2><div class="g">
        <button class="p dark" data-s="/barbeiro"><span class="av">${icon('scissors')}</span><span><b>Barbeiro</b><small>Agenda do dia, leitura do QR e carimbo</small></span>${icon('next', 'go')}</button>
        <button class="p dark" data-s="/barbeiro#provador"><span class="av">${icon('face')}</span><span><b>Provador de cortes</b><small>Tire a foto do cliente e mostre 5 cortes nele</small></span>${icon('next', 'go')}</button>
        <button class="p dark" data-s="/painel"><span class="av">${icon('chart')}</span><span><b>Dono</b><small>Números, clientes e as 15 gamificações</small></span>${icon('next', 'go')}</button></div>
      <div class="foot"><p>Esta porta só existe com a demonstração ligada. Não coloque dados de clientes de verdade aqui.</p><button class="btn btn-ghost btn-sm" id="zero">${icon('undo')}Voltar tudo ao começo</button></div>`;
    $$('[data-c]').forEach(b => b.onclick = () => enter(b, { cliente: +b.dataset.c }, '/'));
    $$('[data-s]').forEach(b => b.onclick = () => enter(b, {}, b.dataset.s));
    $('[data-new]').onclick = async e => { e.preventDefault(); await api('/logout', { method: 'POST' }).catch(() => {}); location.assign('/'); };
    $('#zero').onclick = async () => { if (!await ask({ title: 'Voltar tudo ao começo?', text: 'Apaga o que foi feito nesta demonstração, inclusive cadastros novos.', yes: 'Voltar ao começo', no: 'Deixar assim' })) return; const b = $('#zero'); busy(b, true, 'Voltando…'); try { await api('/demo/zerar', { method: 'POST' }); toast('Pronto, do começo'); boot(); } catch (e) { busy(b, false); toast(e.message, 3500); } };
  } catch (e) { app.innerHTML = `<h1 class="d">${e.status === 404 ? 'Demonstração desligada' : 'Não abriu'}</h1><p class="lead">${esc(e.message)}</p><a class="btn btn-white" href="/">Ir para o cartão</a>`; }
})();
