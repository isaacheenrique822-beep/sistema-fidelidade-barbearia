// Conta: perfil, indicar, regulamento e privacidade.
import { api, $, esc, toast, fmtPhone } from '/shared/api.js';
import { icon } from '/shared/icons.js';
import { brandName } from '/shared/marca.js';
import { openSheet, closeSheet, busy, ask, copyText } from '/shared/ui.js';
import { app, S, restart, showTabs, needMe, hero, pageHead, plural } from './core.js';
import { dobFields, readDob, formError } from './entrada.js';

export async function perfil() {
  showTabs('perfil');
  await needMe();
  const me = S.me, s = S.summary, lv = s.level, from = S.cfg.levels.find(l => l.key === lv.key).min;
  const pct = lv.next ? Math.round((s.visits - from) / (lv.next.min - from) * 100) : 100;
  const item = (label, val) => `<div><dt>${label}</dt><dd>${val || '<span class="muted">não informado</span>'}</dd></div>`;
  const menu = (attrs, ic, label, tag = 'a') => `<${tag} ${attrs}><span class="ic">${icon(ic)}</span>${label}${tag === 'a' ? icon('next', 'go') : ''}</${tag}>`;
  app.innerHTML = `${hero(esc(me.firstName), `Cartão ${esc(me.code)}`)}
    <main class="section">
      <div class="card level"><div class="lh"><span class="lvl ${lv.key}"><i></i>${esc(lv.label)}</span><b>${s.visits} ${plural(s.visits, 'visita', 'visitas')}</b></div>
        <div class="prog"><i style="width:${pct}%"></i></div><small>${lv.next ? `Mais ${lv.toNext} ${plural(lv.toNext, 'visita', 'visitas')} para o nível ${esc(lv.next.label)}. O nível não zera.` : 'Você está no nível máximo. Obrigado!'}</small></div>
      <div class="card data"><div class="dh"><h2>Meus dados</h2><button class="btn btn-sm btn-soft" id="edit">Editar</button></div>
        <dl>${item('Nome', esc(me.name))}${item('WhatsApp', esc(fmtPhone(me.phone)))}${item('Aniversário', me.birthdate ? me.birthdate.split('-').reverse().join('/') : '')}</dl>
        <label class="switch"><span>Receber novidades por WhatsApp</span><input type="checkbox" role="switch" id="mk" ${me.consentMarketing ? 'checked' : ''}><i></i></label></div>
      <div class="menu">${menu('id="share"', 'share', 'Indicar um amigo', 'button')}${menu('href="#/provador"', 'face', 'Provador de cortes')}${menu('href="#/historico"', 'receipt', 'Meu extrato')}${menu('href="#/regulamento"', 'doc', 'Regulamento')}${menu('href="#/privacidade"', 'lock', 'Privacidade')}${menu('id="out"', 'exit', 'Sair', 'button')}</div>
      <button class="danger" id="del">Apagar minha conta</button></main>`;
  $('#share').onclick = share;
  $('#edit').onclick = editSheet;
  $('#mk').onchange = async e => {
    const el = e.target;
    try { S.me = (await api('/me', { method: 'PATCH', body: { consentMarketing: el.checked } })).customer; toast(el.checked ? 'Você vai receber as novidades' : 'Você não vai mais receber novidades'); }
    catch (er) { el.checked = !el.checked; toast(er.message); }
  };
  $('#out').onclick = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); signOut(); };
  $('#del').onclick = async () => {
    if (!await ask({ title: 'Apagar sua conta?', text: 'Seus dados, carimbos, prêmios e horários são apagados. Não dá para desfazer.', yes: 'Apagar minha conta', no: 'Manter minha conta', danger: true })) return;
    try { await api('/me', { method: 'DELETE' }); toast('Conta apagada'); signOut(); } catch (e) { toast(e.message); }
  };
}
function signOut() { S.me = null; S.summary = null; restart('#/'); }

function editSheet() {
  const me = S.me;
  const s = openSheet(`<form novalidate><label class="f"><span>Nome e sobrenome</span><input class="inp" name="name" autocomplete="name" autocapitalize="words" value="${esc(me.name)}"></label>
    <div class="f"><span class="lbl">Aniversário</span>${dobFields(me.birthdate)}</div><p class="small muted sheet-p">O WhatsApp é a chave do cartão e não muda por aqui.</p>
    <div class="form-err"></div><button class="btn btn-red">Salvar</button><button type="button" class="btn btn-quiet" data-close>Cancelar</button></form>`, { title: 'Meus dados' });
  const f = $('form', s);
  f.onsubmit = async e => {
    e.preventDefault();
    const name = f.name.value.trim(), dob = readDob(f);
    if (name.length < 3 || !name.includes(' ')) return formError(f, 'Digite nome e sobrenome.', 'name');
    if (dob.error) return formError(f, dob.error, dob.field);
    const btn = $('.btn-red', f); busy(btn, true, 'Salvando…');
    try { S.me = (await api('/me', { method: 'PATCH', body: { name, birthdate: dob.value } })).customer; closeSheet(); toast('Dados salvos'); S.loadedAt = 0; perfil(); }
    catch (er) { busy(btn, false); formError(f, er.message); }
  };
}

export async function share() {
  const url = `${location.origin}/?i=${S.me.code}`, text = `Corta na ${brandName()}! Fazendo o cartão por este link, seu primeiro corte sai com R$ 15 de desconto:`;
  if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: brandName(), text, url }); } catch {} return; }
  toast(await copyText(`${text} ${url}`) ? 'Link copiado. Cole na conversa.' : url);
}

// ---------------- regulamento e privacidade ----------------
export const docLink = (kind, label) => `<a href="#" data-doc="${kind}">${label}</a>`;
export async function regulamento() { showTabs(null); app.innerHTML = `${pageHead('Regulamento', S.me ? '#/perfil' : '#/')}<main class="wrap">${docRegulamento()}</main>`; }
export async function privacidade() { showTabs(null); app.innerHTML = `${pageHead('Privacidade', S.me ? '#/perfil' : '#/')}<main class="wrap">${docPrivacidade()}</main>`; }

// Abre por cima, sem sair do formulário.
export function openDoc(kind) {
  const reg = kind === 'regulamento';
  openSheet(`${reg ? docRegulamento() : docPrivacidade()}<button class="btn btn-dark mt" data-close>Entendi</button>`, { title: reg ? 'Regulamento' : 'Privacidade' });
}

function docRegulamento() {
  const c = S.cfg, r = c.rules, p = c.passe, on = id => c.games.find(g => g.id === id);
  const li = t => c.games.filter(g => g.tipo === t).map(g => `<li><b>${esc(g.nome)}:</b> ${esc(g.como)}${g.id === 'tranquila' ? ` (${esc(c.quietText)})` : ''}. Prêmio: ${esc(g.premio.titulo)}.</li>`).join('');
  return `<div class="card doc"><ol>
    <li>O programa da ${esc(brandName())} é gratuito e pessoal.</li>
    <li>Cada visita com corte, barba ou corte + barba dá <b>1 carimbo</b>, no máximo 1 por dia. Visita paga com corte grátis não dá carimbo.</li>
    <li>A trilha tem ${c.trail} carimbos. No fim, recomeça e os prêmios liberam de novo.<ul>${li('trilha')}</ul></li>
    <li>Missões:<ul>${li('missao')}</ul></li>
    <li>Todo mundo que cumpre a condição ganha o prêmio. Não há sorteio nem disputa.</li>
    <li>Um prêmio liberado pode ser resgatado em até ${r.claimDays} dias. Depois de resgatado, vale ${r.useDays} dias. É 1 prêmio por visita, sem troca por dinheiro.</li>
    ${on('t15') ? `<li><b>Passe livre:</b> pega um horário já ocupado, com pelo menos ${p.avisoHoras} horas de antecedência. Quem estava nele é encaixado no mesmo dia, com o mesmo barbeiro, a no máximo ${p.maxMinutos} minutos do horário original${on('genteboa') ? ', e ganha 1 carimbo' : ''}. A mesma pessoa não é trocada de novo em ${p.protegeDias} dias. Quem usa o passe e desmarca não recebe o passe de volta.</li>` : ''}
    <li>Depois de ${r.expireDays} dias sem visita, a trilha recomeça. O nível não zera.</li>
    <li>Contas duplicadas ou fraude cancelam os carimbos. As regras podem mudar com aviso de 30 dias no app.</li></ol></div>`;
}
function docPrivacidade() {
  return `<div class="card doc"><p><b>Quem cuida dos seus dados:</b> ${esc(brandName())}, responsável pelo programa.</p>
    <p><b>O que guardamos:</b> nome, WhatsApp, data de nascimento (se informar), horários, visitas, carimbos e prêmios.</p>
    <p><b>Provador de cortes:</b> a foto é processada no próprio celular. Ela não é enviada nem guardada por nós. O leitor de rosto é baixado do Google e do jsDelivr na primeira vez. Só o nome do corte escolhido vai junto com o agendamento.</p>
    <p><b>Para quê:</b> operar o programa e a agenda, confirmar seu número, avisar sobre horários e prêmios e, só se você autorizar, mandar novidades.</p>
    <p><b>Seus direitos (LGPD):</b> você pode ver e corrigir seus dados no Perfil, parar de receber novidades e apagar sua conta quando quiser.</p>
    <p><b>Não vendemos seus dados.</b></p></div>`;
}
