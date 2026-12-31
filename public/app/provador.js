// Provador no app do cliente: o corte escolhido segue junto com o agendamento.
import { $ } from '/shared/api.js';
import { mountProvador, closeProvador } from '/shared/provador.js';
import { S, app, go, onLeave, pageHead, setLook, showTabs } from './core.js';

export async function provador() {
  showTabs(null);
  app.innerHTML = `${pageHead('Provador de cortes', '#/inicio')}<main class="wrap"><div id="prov"></div></main>`;
  mountProvador($('#prov'), { looks: S.cfg.looks, facing: 'user', title: 'Sua foto', pickLabel: 'Quero este, marcar horário', onPick: id => { setLook(id); go('#/agenda'); } });
  onLeave(closeProvador);
}
