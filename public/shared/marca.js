// Nome e cor da barbearia. Vêm do servidor (painel > Minha barbearia) e valem para todas as telas.
import { esc } from './api.js';
import { icon } from './icons.js';

let B = { name: 'Sua Barbearia', color: '#12805C' };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);

const hex = c => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (h, base, p) => { const a = rgb(h), b = rgb(base); return hex(a.map((v, i) => v * p + b[i] * (1 - p))); };
const onWhite = h => 1.05 / (lum(h) + .05);

export function setBrand(b) {
  if (b) B = b;
  const st = document.documentElement.style, set = (k, v) => st.setProperty(k, v);
  // Botões e cartões: escurece a cor só até a letra branca ficar legível.
  // Cor muito clara (amarelo) perderia a cara, então fica como está, com letra escura.
  let acao = B.color, k = 0;
  while (onWhite(acao) < 4.5 && k < .3) { k += .02; acao = mix(B.color, '#000000', 1 - k); }
  const white = onWhite(acao) >= 4.5;
  if (!white) acao = B.color;
  set('--marca', B.color); set('--acao', acao); set('--sobre', white ? '#FFFFFF' : '#1B1412');
  set('--premio', white ? '#FFDC8F' : '#1B1412'); // contorno dos carimbos que valem prêmio
  // Fundos e títulos escuros puxados para a cor da barbearia.
  set('--escuro', mix(B.color, '#16100E', .16)); set('--escuro-2', mix(B.color, '#120D0B', .07)); set('--escuro-3', mix(B.color, '#16100E', .36));
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', mix(B.color, '#120D0B', .07));
  set('--viva', mix(B.color, '#FFFFFF', lum(B.color) > .3 ? 1 : lum(B.color) > .2 ? .82 : .62));
}
export const brandName = () => B.name;
export const mark = () => `<div class="mark" aria-hidden="true">${icon('scissors')}</div>`;
export const brandHtml = () => `${mark()}<div class="brand"><b>${esc(B.name)}</b><small>CARTÃO FIDELIDADE</small></div>`;
