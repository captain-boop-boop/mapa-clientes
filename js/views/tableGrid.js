// Dibuja la tabla: fila de títulos (ordenar, embudo del filtro y menú «⋯») y una fila por cliente
// con su casilla, el botón de la ficha y sus celdas. Las medidas van en «em» para que el zoom
// agrande todo a la vez.
import { h, icon } from '../ui.js';
import { NOTES_APP, columnLetter } from '../excel.js';

const SEL_W = 2.5;
const OPEN_W = 2.5;
// Pantalla estrecha (el móvil): el nombre, más estrecho, es lo único fijo a la izquierda (si no,
// lo fijo ocuparía casi toda la pantalla y no se vería nada al desplazar a los lados)
const NAME_NARROW = 10;
const DEFAULT_W = { nombre: 15, direccion: 15, poblacion: 10, cp: 6.5, telefono: 10.5, telefono2: 10.5, email: 14, observaciones: 30, contacto: 11, codigo: 7 };

// Ancho de cada columna: el de su Excel si lo tiene (en caracteres) o uno en el que quepa su
// título con los botones del filtro y del menú
export function columnWidths(cols, hoja) {
  return cols.map((col, i) => {
    const w = (hoja.widths || [])[i];
    const wch = w && typeof w === 'object' ? w.wch : typeof w === 'number' ? w : 0;
    const fit = Math.min(18, (col.title || '').length * 0.64 + 4.6);
    const em = wch ? wch * 0.62 + 1.3 : Math.max(fit, col.key === NOTES_APP ? 24 : DEFAULT_W[col.key] || (col.title ? 10 : 6.5));
    return Math.round(Math.min(36, Math.max(6.5, em)) * 10) / 10;
  });
}

// El nombre de la columna en los menús: su título o, si no tiene, su letra (como en Excel).
// En la cabecera de la tabla se ve su título tal cual, también vacío, como en su Excel.
export const shownTitle = (col, i) => col.title || columnLetter(i);

/**
 * m: { cols, rows, texts (Map id → textos por columna), widths, sort, filters, head ('all'|'some'|'none'),
 *      isOn(id), readOnly (sin menú «⋯» de columna), narrow (pantalla estrecha) }
 * on: { sort(col), filter(col, btn), menu(col, btn), toggleRow(id, on), toggleAll(on), open(id) }
 */
export function buildTable(m, on) {
  const nameAt = m.cols.findIndex((c) => c.key === 'nombre');
  const widths = m.narrow ? m.widths.map((w, i) => (i === nameAt ? Math.min(w, NAME_NARROW) : w)) : m.widths;
  const fixed = frozenLefts(widths, nameAt, !!m.narrow);
  const total = SEL_W + OPEN_W + widths.reduce((a, b) => a + b, 0);
  const colgroup = h('colgroup',
    h('col', { style: { width: SEL_W + 'em' } }),
    h('col', { style: { width: OPEN_W + 'em' } }),
    widths.map((w) => h('col', { style: { width: w + 'em' } })));

  const all = h('input', { type: 'checkbox', 'aria-label': 'Elegir todas las filas que se ven', checked: m.head === 'all' });
  all.indeterminate = m.head === 'some';
  all.addEventListener('change', () => on.toggleAll(all.checked));

  const heads = m.cols.map((col, i) => {
    const left = fixed.get(i);
    const title = shownTitle(col, i);
    const sorted = m.sort && m.sort.colId === col.id ? m.sort.dir : 0;
    const filtered = !!(m.filters[col.id] && m.filters[col.id].size);
    const filterBtn = h('button.th-filter' + (filtered ? '.on' : ''), {
      type: 'button', 'aria-label': `Filtrar «${title}»`, title: filtered ? 'Filtro puesto' : 'Filtrar', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    }, icon('funnel'));
    filterBtn.addEventListener('click', () => on.filter(col, filterBtn));
    const moreBtn = m.readOnly || col.key === NOTES_APP ? null : h('button.th-more', {
      type: 'button', 'aria-label': `Opciones de la columna «${title}»`, title: 'Opciones de la columna', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    }, icon('ellipsis'));
    if (moreBtn) moreBtn.addEventListener('click', () => on.menu(col, moreBtn, title));
    return h('th', {
      scope: 'col',
      'data-col': col.id,
      'data-title': col.title,
      class: [i === nameAt ? 'name' : '', left !== undefined ? 'frozen' : '', i === nameAt ? 'edge' : '', sorted ? 'sorted' : ''].filter(Boolean).join(' ') || null,
      style: left !== undefined ? { left: left + 'em' } : null,
      'aria-sort': sorted ? (sorted > 0 ? 'ascending' : 'descending') : 'none',
    }, h('div.th-in',
      h('button.th-title' + (col.title ? '' : '.letter'), { type: 'button', title: col.title ? `${col.title}. Pulsa para ordenar` : 'Pulsa para ordenar', onclick: () => on.sort(col) },
        h('span.t', col.title), sorted ? h('span.arrow', { 'aria-hidden': 'true' }, sorted > 0 ? '▲' : '▼') : null),
      filterBtn, moreBtn));
  });

  const thead = h('thead', h('tr',
    h('th.sel', { scope: 'col' }, all),
    h('th.open', { scope: 'col' }, h('span.sr-only', 'Ficha')),
    heads));
  const tbody = h('tbody');
  const frag = document.createDocumentFragment();
  for (const c of m.rows) frag.appendChild(rowEl(c, m, on, nameAt, fixed));
  tbody.appendChild(frag);
  return h('table.grid-table', { style: { width: total + 'em' } }, colgroup, thead, tbody);
}

// Como «Inmovilizar paneles» de Excel: el nombre y las columnas a su izquierda (su numeración)
// se quedan fijos al desplazar a los lados, si no ocupan demasiado. Map índice → left en em.
// onlyName: solo el nombre (pantalla estrecha).
function frozenLefts(widths, nameAt, onlyName = false) {
  const out = new Map();
  if (nameAt < 0) return out;
  const before = widths.slice(0, nameAt).reduce((a, b) => a + b, 0);
  const from = !onlyName && before <= 20 ? 0 : nameAt; // si las de antes no caben, solo el nombre
  let left = SEL_W + OPEN_W;
  for (let i = from; i <= nameAt; i++) { out.set(i, Math.round(left * 100) / 100); left += widths[i]; }
  return out;
}

function rowEl(c, m, on, nameAt, fixed) {
  const texts = m.texts.get(c.id);
  const name = c.nombre || 'Sin nombre';
  const box = h('input', { type: 'checkbox', 'aria-label': `Elegir «${name}»`, checked: m.isOn(c.id) });
  box.addEventListener('change', () => on.toggleRow(c.id, box.checked));
  const tr = h('tr', { 'data-id': c.id, class: m.isOn(c.id) ? 'on' : null },
    h('td.sel', box),
    h('td.open', h('button.row-open', { type: 'button', 'aria-label': `Abrir la ficha de ${name}`, title: 'Abrir la ficha', onclick: () => on.open(c.id) }, icon('user'))));
  m.cols.forEach((col, i) => {
    const left = fixed.get(i);
    const cls = [i === nameAt ? 'name edge' : '', left !== undefined ? 'frozen' : '', col.key === 'observaciones' ? 'col-notes' : '', col.key === NOTES_APP ? 'ro' : ''].filter(Boolean).join(' ');
    const td = h('td', { 'data-col': col.id, class: cls || null, style: left !== undefined ? { left: left + 'em' } : null });
    fillCell(td, texts[i]);
    tr.appendChild(td);
  });
  return tr;
}

// Lo que enseña una celda (una línea; el texto entero al pasar el ratón si es largo)
export function fillCell(td, text) {
  const t = String(text ?? '');
  td.dataset.text = t;
  let cv = td.querySelector('.cv');
  if (!cv) { cv = h('div.cv'); td.prepend(cv); }
  cv.textContent = t;
  if (t.length > 28 || t.includes('\n')) td.title = t;
  else td.removeAttribute('title');
}
