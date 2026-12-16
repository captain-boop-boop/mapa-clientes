// Notas del móvil dentro de su columna de notas al subir un Excel: qué notas iban en la celda,
// qué texto es suyo y qué notas quitó o metió en su texto. Funciones puras, sin DOM.
// Regla: solo se borra una nota del móvil si iba en la celda del Excel que sacó la app.
import { uid } from './model.js';
import { splitNotes, joinNotes } from './notesColumn.js';

const byFecha = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Notas del móvil que podían ir en la celda: las activas y, si se sabe cuándo se descargó el
// Excel, las que se borraron después (al descargar aún estaban)
export function noteCandidates(c, desde) {
  return (c.notas || [])
    .filter((n) => String(n.texto ?? '').trim() && (!n.borrada || (desde && n.borrada > desde)))
    .map(({ borrada, ...n }) => n)
    .sort(byFecha);
}

const TERMINAL = /[.!?…]$/;
const sepAfter = (t) => (TERMINAL.test(t) ? ' ' : '. ');

const clean = (cell, sub, prev) => !splitNotes(cell, sub, prev).borrar.length;

// Las notas que la celda lleva al final, unidas como joinNotes (por fecha, cada una separada por
// lo que pide la anterior). Se saltan las que no están: una escrita después de sacar el Excel, o
// una escrita sin conexión con fecha anterior que llegó más tarde. Se elige la combinación con
// más notas que ya existían al descargar (desde); si empatan, la que menos notas escritas después
// toma (una frase suya igual que una nota nueva es suya) y luego la de notas más antiguas. Sin
// fecha de descarga, todas cuentan como de antes. Sigue las mismas reglas de separación que
// splitNotes; si aun así no cuadra, la búsqueda de antes (las primeras por fecha que cuadren).
export function notesInCell(cell, cands, prev, desde = null) {
  const text = String(cell ?? '').trimEnd();
  const p = String(prev ?? '').trimEnd();
  // Lo que queda delante de la nota más antigua (text[0, len)) es su texto: como lo acepta
  // splitNotes (vacío, acaba en «. » o en puntuación y espacio, o es su texto de antes)
  const first = text.search(/\S/);
  const sepP = p.trim() ? p + sepAfter(p) : null;
  const baseOk = (len) => {
    if (first < 0 || len <= first || text.endsWith('. ', len)) return true;
    if (text[len - 1] === ' ') {
      let j = len;
      while (j > 0 && /\s/.test(text[j - 1])) j--;
      if (TERMINAL.test(text[j - 1] || '')) return true;
    }
    return !!sepP && len === sepP.length && text.startsWith(sepP);
  };
  const tails = cands.map((n) => String(n.texto).trim());
  const early = cands.map((n) => (!desde || n.fecha <= desde ? 1 : 0));
  // e: notas de antes de descargar; late: escritas después; age: suma de posiciones (antigüedad)
  const better = (x, y) => !y || x.e > y.e || (x.e === y.e && (x.late < y.late || (x.late === y.late && x.age < y.age)));
  const memo = new Map();
  // best(len, below, last): cómo explicar text[0, len) con notas de índice < below. Cada
  // resultado apunta al de las notas más antiguas (sub) en vez de copiar la lista
  const best = (len, below, last) => {
    const key = len + '|' + below + '|' + last;
    if (memo.has(key)) return memo.get(key);
    let res = last || baseOk(len) ? { e: 0, late: 0, age: 0, i: -1, sub: null } : null;
    for (let i = 0; i < below; i++) {
      const tail = last ? tails[i] : tails[i] + sepAfter(tails[i]);
      if (!tail || tail.length > len || !text.endsWith(tail, len)) continue;
      const sub = best(len - tail.length, i, false);
      if (!sub) continue;
      const opt = { e: sub.e + early[i], late: sub.late + 1 - early[i], age: sub.age + i, i, sub };
      if (better(opt, res)) res = opt;
    }
    memo.set(key, res);
    return res;
  };
  const found = [];
  for (let x = best(text.length, cands.length, true); x && x.i >= 0; x = x.sub) found.unshift(cands[x.i]);
  if (!found.length || clean(cell, found, prev)) return found;
  for (let k = cands.length; k > 0; k--) if (clean(cell, cands.slice(0, k), prev)) return cands.slice(0, k);
  return [];
}

// La celda sin las notas del móvil que lleva al final (sin borrar ninguna)
export function stripTail(cell, cands, prev) {
  const en = notesInCell(cell, cands, prev);
  return en.length ? splitNotes(cell, en, prev).base : cell;
}

const liveIds = (c) => new Set((c.notas || []).filter((n) => !n.borrada).map((n) => n.id));

// Sin la hoja escondida (su Excel de siempre) solo pueden ir en su celda las notas del móvil que
// ya existían cuando una subida trajo esa celda por última vez; con otra fecha, una frase suya
// igual que una nota más nueva es suya y se queda en su texto
export function looseCandidates(c, hasta) {
  return hasta ? noteCandidates(c, null).filter((n) => n.fecha <= hasta) : [];
}

// Su columna de notas: su texto (observaciones) y, detrás, las notas del móvil.
// Devuelve { nv, bv, borrar }: su texto nuevo, el de base (o null) y las notas del móvil que su
// padre quitó de la celda o metió en su texto. Solo se borran notas que estaban en la celda del
// Excel que sacó la app (hoja escondida): sin ella no se borra ninguna. desde: cuándo se descargó;
// hasta: cuándo trajo esa celda la última subida (para el Excel sin hoja escondida).
export function notesFieldChange(c, cell, baseCell, fromFile, desde, hasta = '') {
  const prev = c.observaciones || '';
  if (fromFile) {
    const en = notesInCell(baseCell, noteCandidates(c, desde), prev, desde);
    if (!en.length) return { nv: cell, bv: baseCell, borrar: [] };
    const s = splitNotes(cell, en, prev);
    const live = liveIds(c);
    return { nv: s.base, bv: splitNotes(baseCell, en, prev).base, borrar: s.borrar.filter((id) => live.has(id)) };
  }
  const cands = looseCandidates(c, hasta);
  return { nv: stripTail(cell, cands, prev), bv: baseCell === null ? null : stripTail(baseCell, cands, prev), borrar: [] };
}

// La columna «Notas» que añade la app: solo notas del móvil. Lo que su padre escriba ahí se
// guarda como nota nueva (nunca en observaciones). Devuelve { borrar, nueva } o null.
export function notesAppChange(c, cell, baseCell, desde) {
  if (baseCell !== null) {
    const en = notesInCell(baseCell, noteCandidates(c, desde), '', desde);
    const s = en.length ? splitNotes(cell, en, '') : { base: cell, borrar: [] };
    const sb = en.length ? splitNotes(baseCell, en, '') : { base: baseCell };
    const live = liveIds(c);
    const rest = String(s.base).trim();
    const borrar = s.borrar.filter((id) => live.has(id));
    const nueva = rest && rest !== String(sb.base).trim() ? rest : '';
    return borrar.length || nueva ? { borrar, nueva } : null;
  }
  // Sin saber cómo salió: no se borra nada; solo se guarda texto que no esté ya en sus notas
  const live = (c.notas || []).filter((n) => !n.borrada);
  const rest = String(stripTail(cell, noteCandidates(c, null), '')).trim();
  return rest && !joinNotes('', live).includes(rest) ? { borrar: [], nueva: rest } : null;
}

// Notas con algunas borradas ahora y, si hay, una nueva
export function notesAfter(notas, borrar = [], nueva = '', now = new Date().toISOString()) {
  let list = (notas || []).map((n) => (borrar.includes(n.id) && !n.borrada ? { ...n, borrada: now } : n));
  if (nueva) list = [...list, { id: uid(), fecha: now, texto: nueva }];
  return list;
}
