// Letra de cada cliente para las cabeceras de la lista y el abecedario.
// Sin tildes (Á cuenta como A), la Ñ aparte tras la N, y lo que empieza por
// número o símbolo va en «Otros», que sale el primero.
// También el día de borrado, para las cabeceras de la papelera.
import { dayKey, MONTHS } from './pastRoute.js';

export const LETRAS = ['Otros', ...'ABCDEFGHIJKLMN', 'Ñ', ...'OPQRSTUVWXYZ'];

export function letterOf(nombre) {
  const first = String(nombre ?? '').trim().charAt(0).toUpperCase();
  if (first === 'Ñ') return 'Ñ';
  const base = first.normalize('NFD').charAt(0);
  return base >= 'A' && base <= 'Z' ? base : 'Otros';
}

const byName = (a, b) => String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es', { sensitivity: 'base' });

// [{ letra, clientes }] en el orden de LETRAS, solo las letras que tienen clientes
export function groupByLetter(clients) {
  const groups = new Map();
  for (const c of clients) {
    const l = letterOf(c.nombre);
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l).push(c);
  }
  return LETRAS.filter((l) => groups.has(l)).map((letra) => ({ letra, clientes: groups.get(letra).sort(byName) }));
}

// Papelera: [{ dia, clientes }], el borrado más reciente arriba. «Hoy», «Ayer» y luego
// «15 de diciembre» (con el año solo si no es este). Los que no tienen fecha de borrado
// (datos muy antiguos) van al final, en «Antes», de la A a la Z.
export function groupByDay(clients, now = new Date()) {
  const when = (c) => (typeof c.borrado === 'string' ? Date.parse(c.borrado) : NaN);
  const dated = clients.filter((c) => Number.isFinite(when(c))).sort((a, b) => when(b) - when(a));
  const undated = clients.filter((c) => !Number.isFinite(when(c))).sort(byName);
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const label = (t) => {
    const d = new Date(t);
    const k = dayKey(d);
    // Un aparato con la hora adelantada puede dejar una fecha de mañana: cuenta como hoy
    if (k >= today) return 'Hoy';
    if (k === yesterday) return 'Ayer';
    const s = `${d.getDate()} de ${MONTHS[d.getMonth()]}`;
    return d.getFullYear() === now.getFullYear() ? s : `${s} de ${d.getFullYear()}`;
  };
  const groups = [];
  for (const c of dated) {
    const dia = label(when(c));
    const last = groups[groups.length - 1];
    if (last && last.dia === dia) last.clientes.push(c);
    else groups.push({ dia, clientes: [c] });
  }
  if (undated.length) groups.push({ dia: 'Antes', clientes: undated });
  return groups;
}
