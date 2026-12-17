// Filtros, orden y búsqueda de la tabla del ordenador, como el autofiltro de su Excel.
// Sin DOM: se prueba en Node.
import { norm } from './model.js';
import { cellValue } from './sheet.js';
import { joinNotes } from './notesColumn.js';
import { NOTES_APP } from './excel.js';

export const EMPTY_LABEL = '(Vacías)';

// Á con la A, Ñ después de la N y los números por su valor (2 antes que 10)
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export const compareText = (a, b) => collator.compare(a, b);

const tidy = (text) => String(text ?? '').trim().replace(/\s+/g, ' ');

// Clave de un valor en el filtro: como en Excel, «Getafe» y «GETAFE » son el mismo valor
export function valueKey(text) {
  return tidy(text).toLocaleLowerCase('es');
}

// Valores distintos de una columna para el filtro: [{ key, label, count }], en orden y con
// «(Vacías)» al final si hay celdas vacías. De cada valor se enseña la forma más repetida.
export function filterOptions(texts) {
  const groups = new Map();
  for (const t of texts) {
    const key = valueKey(t);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, count: 0, spellings: new Map() }));
    g.count++;
    const s = tidy(t);
    g.spellings.set(s, (g.spellings.get(s) || 0) + 1);
  }
  const out = [];
  let empty = null;
  for (const g of groups.values()) {
    if (!g.key) { empty = { key: '', label: EMPTY_LABEL, count: g.count }; continue; }
    let label = '';
    let best = 0;
    for (const [s, n] of g.spellings) if (n > best) { label = s; best = n; }
    out.push({ key: g.key, label, count: g.count });
  }
  out.sort((a, b) => collator.compare(a.label, b.label) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (empty) out.push(empty);
  return out;
}

// ¿Se ve la fila con estos filtros? filters: { idDeColumna: Set(claves desmarcadas) }.
// textOf(idDeColumna) da el texto de su celda. skipCol: no contar el filtro de esa columna
// (para saber qué valores ofrecer en su propio filtro).
export function passesFilters(textOf, filters, skipCol = null) {
  for (const [colId, hidden] of Object.entries(filters || {})) {
    if (colId === skipCol || !hidden || !hidden.size) continue;
    if (hidden.has(valueKey(textOf(colId)))) return false;
  }
  return true;
}

export function searchTerms(q) {
  return norm(q).split(' ').filter(Boolean);
}

// Todas las palabras buscadas en alguna celda de la fila (sin tildes ni mayúsculas)
export function matchesSearch(texts, terms) {
  if (!terms.length) return true;
  const hay = norm(texts.join(' '));
  return terms.every((t) => hay.includes(t));
}

// Ordena por el texto de una columna (dir 1: de la A a la Z; -1: al revés). Las celdas vacías
// van siempre al final, como en Excel; las iguales se quedan en el orden en que estaban.
export function sortByText(items, textOf, dir = 1) {
  return items
    .map((it, i) => ({ it, i, t: tidy(textOf(it)) }))
    .sort((a, b) => {
      if (!a.t !== !b.t) return a.t ? -1 : 1;
      return collator.compare(a.t, b.t) * dir || a.i - b.i;
    })
    .map((x) => x.it);
}

// Lo que enseña una celda: en la columna de notas, su texto y detrás las notas del móvil (como
// en el Excel que se descarga); en la columna «Notas» que pone la app, solo las del móvil.
export function cellText(c, col, notesCol) {
  if (col.key === NOTES_APP) return joinNotes('', c.notas);
  if (notesCol && col.id === notesCol.id) return joinNotes(cellValue(c, col), c.notas);
  return String(cellValue(c, col) ?? '');
}

// ¿Lo que queda en la celda al salir es lo mismo que había? Igual del todo, o igual quitando
// los saltos de línea (una caja de una sola línea los quita sin que se haya escrito nada).
export function sameEdit(value, original) {
  const v = String(value ?? '');
  const o = String(original ?? '');
  return v === o || v === o.replace(/[\r\n]/g, '');
}
