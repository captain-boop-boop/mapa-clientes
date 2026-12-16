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

// Las notas que la celda lleva al final, unidas como joinNotes (por fecha, cada una separada por
// lo que pide la anterior). Se buscan desde el final y se saltan las que no están: una escrita
// después de sacar el Excel, o una escrita sin conexión con fecha anterior que llegó más tarde.
export function notesInCell(cell, cands, prev) {
  let rest = String(cell ?? '').trimEnd();
  let last = true;
  const found = [];
  for (let i = cands.length - 1; i >= 0 && rest; i--) {
    const t = String(cands[i].texto).trim();
    const tail = last ? t : t + sepAfter(t);
    if (!rest.endsWith(tail)) continue;
    found.unshift(cands[i]);
    rest = rest.slice(0, rest.length - tail.length);
    last = false;
  }
  // splitNotes decide los separadores exactos; si no cuadra, se quitan desde la más antigua
  while (found.length && splitNotes(cell, found, prev).borrar.length) found.shift();
  return found;
}

// La celda sin las notas del móvil que lleva al final (sin borrar ninguna)
export function stripTail(cell, cands, prev) {
  const en = notesInCell(cell, cands, prev);
  return en.length ? splitNotes(cell, en, prev).base : cell;
}

const liveIds = (c) => new Set((c.notas || []).filter((n) => !n.borrada).map((n) => n.id));

// Su columna de notas: su texto (observaciones) y, detrás, las notas del móvil.
// Devuelve { nv, bv, borrar }: su texto nuevo, el de base (o null) y las notas del móvil que su
// padre quitó de la celda o metió en su texto. Solo se borran notas que estaban en la celda del
// Excel que sacó la app (hoja escondida): sin ella no se borra ninguna.
export function notesFieldChange(c, cell, baseCell, fromFile, desde) {
  const prev = c.observaciones || '';
  if (fromFile) {
    const en = notesInCell(baseCell, noteCandidates(c, desde), prev);
    if (!en.length) return { nv: cell, bv: baseCell, borrar: [] };
    const s = splitNotes(cell, en, prev);
    const live = liveIds(c);
    return { nv: s.base, bv: splitNotes(baseCell, en, prev).base, borrar: s.borrar.filter((id) => live.has(id)) };
  }
  const cands = noteCandidates(c, null);
  return { nv: stripTail(cell, cands, prev), bv: baseCell === null ? null : stripTail(baseCell, cands, prev), borrar: [] };
}

// La columna «Notas» que añade la app: solo notas del móvil. Lo que su padre escriba ahí se
// guarda como nota nueva (nunca en observaciones). Devuelve { borrar, nueva } o null.
export function notesAppChange(c, cell, baseCell, desde) {
  if (baseCell !== null) {
    const en = notesInCell(baseCell, noteCandidates(c, desde), '');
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
