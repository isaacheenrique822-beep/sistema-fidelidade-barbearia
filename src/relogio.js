// Relógio do sistema. Em uso normal é a hora de verdade. Os testes e os dados de
// demonstração "viajam no tempo" com setClock, para simular meses de visitas.
import { ramo } from './ramo.js';

let fixed = null;
export const setClock = d => { fixed = d ? new Date(d) : null; };
export const clock = () => (fixed ? new Date(fixed) : new Date());
export const now = () => clock().toISOString();

export const MIN = 60000, HOUR = 3600000, DAY = 86400000;
export const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ramo.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});
// Data e hora no fuso da barbearia.
export function localParts(date = clock()) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(date)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday.replace('.', '') };
}
// '2026-12-31' + '18:30' no fuso da barbearia vira uma data de verdade.
export function at(day, time) {
  const guess = new Date(`${day}T${time}:00Z`);
  const l = localParts(guess);
  return new Date(guess.getTime() - (new Date(`${l.day}T${l.time}:00Z`) - guess));
}
export const addDays = (day, n) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
export const weekdayOf = day => WEEK[(new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7];
export const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const toTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
