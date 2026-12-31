// Ajustes que o dono muda pelo painel. Ficam no banco e valem para todas as telas.
import { db } from './db.js';
import { SERVICES, GAMES } from './ramo.js';
import { WEEK } from './relogio.js';

export const DEFAULTS = {
  brand: { name: 'Sua Barbearia', color: '#12805C' },
  hours: { Mon: null, Tue: ['09:00', '20:00'], Wed: ['09:00', '20:00'], Thu: ['09:00', '20:00'], Fri: ['09:00', '20:00'], Sat: ['08:00', '19:00'], Sun: null },
  quiet: { days: ['Tue', 'Wed', 'Thu'], until: '15:00' }, // horários vazios da missão "Hora tranquila"
  // Regras do fura-fila: existem para quem perde o horário não ficar bravo.
  passe: {
    avisoHoras: 4,    // só mexe em horário que ainda está a mais de 4 h
    maxMinutos: 120,  // quem sai é encaixado no mesmo dia, a no máximo 2 h do horário dele
    protegeDias: 60,  // a mesma pessoa não é trocada de novo em 60 dias
    porDia: 1,        // passes por dia, por barbeiro
  },
  prices: {},   // preço que o dono mudou: { corte: 50 }
  off: [],      // gamificações desligadas
  since: {},    // quando cada uma foi religada: só conta o que veio depois
};

export async function getSettings(x = db) {
  const row = await x.get("SELECT value FROM settings WHERE key='app'");
  const v = row ? JSON.parse(row.value) : {};
  return { ...DEFAULTS, ...v, brand: { ...DEFAULTS.brand, ...v.brand }, hours: { ...DEFAULTS.hours, ...v.hours },
    quiet: { ...DEFAULTS.quiet, ...v.quiet }, passe: { ...DEFAULTS.passe, ...v.passe } };
}
export async function saveSettings(patch) {
  const next = { ...await getSettings(), ...patch };
  await db.run("INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next));
  return next;
}
export const servicesWith = s => SERVICES.map(x => ({ ...x, preco: s.prices[x.id] ?? x.preco }));
export const gamesOn = s => GAMES.filter(g => !s.off.includes(g.id));

const DIA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
export function quietText({ days, until }) {
  const ix = WEEK.map((d, i) => (days.includes(d) ? i : -1)).filter(i => i >= 0);
  if (!ix.length) return '';
  const n = ix.map(i => DIA[i]);
  const d = ix.length > 2 && ix.at(-1) - ix[0] === ix.length - 1 ? `${n[0]} a ${n.at(-1)}` : n.length > 1 ? `${n.slice(0, -1).join(', ')} e ${n.at(-1)}` : n[0];
  return `${d}, até as ${+until.slice(0, 2)}h${until.slice(3) === '00' ? '' : until.slice(3)}`;
}
