// La tabla: su Excel dentro de la app. Sus columnas con sus títulos y en su orden, filtro por
// columna, ordenar, buscar y elegir varias filas para verlas en el mapa.
// En el ordenador además se escribe en las celdas, se añaden y quitan columnas, se añaden y borran
// filas y se carga y descarga el Excel. En el móvil (o con la ventana estrecha) solo se mira: no
// se abre ninguna celda para escribir, no hay menú de columna, ni borrar, ni Excel; para añadir
// está el botón «Añadir cliente» y para cambiar un dato, la ficha («Editar contacto»).
import { h, icon, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { state, activeClients, getClient } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { visibleSheet, sheetOrder, NOTES_APP } from '../excel.js';
import { notesColumn } from '../sheet.js';
import { cellText, filterOptions, passesFilters, matchesSearch, searchTerms, sortByText } from '../tableData.js';
import { selection, headState, showOnMap } from '../selection.js';
import { runGeocoding } from '../geoqueue.js';
import { header, addButton, RECOVER_TEXT } from './common.js';
import { exportExcel } from '../exportExcel.js';
import { buildTable, columnWidths, fillCell, shownTitle } from './tableGrid.js';
import { cellEditor, saveOnLeave } from './tableCells.js';
import { tableBar } from './tableBar.js';
import { openFilter } from './tableFilter.js';
import { openColumnMenu } from './tableColumns.js';
import { closePopover, popoverOpen } from './tablePopover.js';

// Se recuerda al ir a la ficha y volver: orden, filtros, búsqueda y por dónde iba
const memo = { sort: null, filters: {}, query: '', scroll: null };

// Una celda que no se abre: la tabla de solo mirar no tiene con qué escribir
const NO_EDITOR = { open() {}, close() {}, editing: () => false, editingCell: () => null };

// Al tocar una celda de la tabla de solo mirar: cómo se cambia un dato
function readOnlyHint() {
  const mouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  toast(mouse
    ? 'Para escribir en la tabla, haz la ventana más ancha.'
    : 'Aquí solo se mira. Para cambiar un dato, toca el nombre del cliente y pulsa «Editar contacto».');
}

export default function tableView(ctx) {
  // Se decide al abrirla: al pasar de estrecha a ancha (o al revés) la pantalla se vuelve a montar
  const readOnly = !isDesktop();

  const search = h('input', { type: 'search', placeholder: 'Buscar en la tabla', 'aria-label': 'Buscar en la tabla', autocomplete: 'off', value: memo.query });
  const selBox = h('div.tbl-sel');
  const scroller = h('div.tbl-scroll');
  const bar = tableBar(scroller);
  const pinned = []; // clientes añadidos ahora: arriba del todo mientras se rellenan
  let model = null;
  let quiet = false; // cambios hechos desde la propia tabla (la celda ya se ha puesto al día)
  let dirty = false;
  let later = null;

  // ----- Datos de lo que se ve -----
  function compute() {
    const clients = activeClients();
    const hoja = visibleSheet(clients, state.hoja);
    const cols = hoja.cols;
    const notesCol = notesColumn(hoja);
    const byId = Object.fromEntries(cols.map((c, i) => [c.id, i]));
    for (const id of Object.keys(memo.filters)) if (!(id in byId)) delete memo.filters[id];
    if (memo.sort && !(memo.sort.colId in byId)) memo.sort = null;
    const texts = new Map(clients.map((c) => [c.id, cols.map((col) => cellText(c, col, notesCol))]));
    const textOf = (c) => (colId) => texts.get(c.id)[byId[colId]];
    const terms = searchTerms(memo.query);
    const top = new Set(pinned);
    let rows = sheetOrder(clients, state.hoja).filter((c) => !top.has(c.id)
      && passesFilters(textOf(c), memo.filters) && matchesSearch(texts.get(c.id), terms));
    if (memo.sort) rows = sortByText(rows, (c) => textOf(c)(memo.sort.colId), memo.sort.dir);
    const fresh = pinned.map((id) => getClient(id)).filter((c) => c && !c.borrado);
    selection.keepOnly((id) => !!texts.get(id));
    return { hoja, cols, notesCol, byId, texts, clients, rows: [...fresh, ...rows], textOf };
  }

  // ----- Dibujar -----
  function render() {
    clearTimeout(later);
    dirty = false;
    closePopover();
    const keep = { top: scroller.scrollTop, left: scroller.scrollLeft };
    model = compute();
    const table = buildTable({
      cols: model.cols,
      rows: model.rows,
      texts: model.texts,
      widths: columnWidths(model.cols, model.hoja),
      sort: memo.sort,
      filters: memo.filters,
      head: headState(model.rows.map((c) => c.id)),
      isOn: (id) => selection.has(id),
      readOnly,
      narrow: readOnly,
    }, handlers);
    // Con «Añadir» encima, la última fila puede subir por encima del botón
    scroller.replaceChildren(table, ...(readOnly ? [h('div.tbl-end', { 'aria-hidden': 'true' })] : []));
    scroller.scrollTop = keep.top;
    scroller.scrollLeft = keep.left;
    bar.watch(table);
    bar.setCount(model.rows.length, model.clients.length);
    renderSelection();
  }

  // Elegidos que el filtro o la búsqueda esconden ahora (siguen elegidos)
  function hiddenChosen() {
    const shown = new Set(model.rows.map((c) => c.id));
    return selection.ids().filter((id) => !shown.has(id)).map(getClient).filter((c) => c && !c.borrado);
  }
  function hiddenWhy() {
    const f = Object.values(memo.filters).some((s) => s && s.size);
    const q = searchTerms(memo.query).length > 0;
    return f && q ? 'por el filtro y la búsqueda' : f ? 'por el filtro' : 'por la búsqueda';
  }

  function renderSelection() {
    const n = selection.size();
    const k = n ? hiddenChosen().length : 0;
    const away = k ? ` (${k} no ${k === 1 ? 'se ve' : 'se ven'} ${hiddenWhy()})` : '';
    selBox.replaceChildren(...(!n ? [] : [
      h('span.sel-count', (n === 1 ? '1 seleccionado' : `${n} seleccionados`) + away),
      h('button.btn.btn-small', { type: 'button', onclick: seeOnMap }, icon('map'), 'Ver en el mapa'),
      readOnly ? null : h('button.btn.btn-small.btn-danger', { type: 'button', onclick: removeSelected }, icon('trash-2'), `Borrar ${n}`),
      h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: () => { selection.clear(); syncChecks(); } }, icon('x'), 'Quitar la selección'),
    ].filter(Boolean)));
  }

  // Casillas al día sin volver a dibujar la tabla
  function syncChecks() {
    for (const tr of scroller.querySelectorAll('tbody tr')) {
      const on = selection.has(tr.dataset.id);
      tr.classList.toggle('on', on);
      tr.querySelector('td.sel input').checked = on;
    }
    const all = scroller.querySelector('thead th.sel input');
    const st = headState(model.rows.map((c) => c.id));
    if (all) { all.checked = st === 'all'; all.indeterminate = st === 'some'; }
    renderSelection();
  }

  // Cambios que llegan de fuera (el móvil, otra ventana, columnas): si se está escribiendo en una
  // celda o eligiendo en un filtro, se dibuja al terminar, un poco después (por si se acaba de
  // pulsar otra celda)
  function refreshSoon() {
    if (cells.editing() || popoverOpen()) { dirty = true; return; }
    render();
  }
  const whenClosed = () => { if (dirty) refreshAfterEditing(); };
  function refreshAfterEditing() {
    clearTimeout(later);
    later = setTimeout(() => { if (!cells.editing() && !popoverOpen()) render(); else dirty = true; }, 250);
  }

  // Cambia algo desde la tabla sin volver a dibujarla entera
  function quietly(fn) {
    quiet = true;
    try { return fn(); } finally { quiet = false; }
  }

  // ----- Celdas -----
  const colOf = (td) => model.cols[model.byId[td.dataset.col]];
  const cells = readOnly ? NO_EDITOR : cellEditor({
    root: scroller,
    textOf: (td) => td.dataset.text || '',
    multiline: (td) => colOf(td).key === 'observaciones' || (td.dataset.text || '').includes('\n'),
    save: (td, value) => {
      if (readOnly) return;
      const id = td.closest('tr').dataset.id;
      const col = colOf(td);
      const res = quietly(() => store.setCell(id, col, value));
      const c = getClient(id);
      if (!res.ok && res.motivo === 'nombre') toast(`El nombre no puede quedar vacío. Se queda «${c.nombre}».`);
      if (c) {
        const t = cellText(c, col, model.notesCol);
        model.texts.get(id)[model.byId[col.id]] = t;
        fillCell(td, t);
        if (col.key === 'nombre') updateRowName(td.closest('tr'), c);
        if (c.geo === 'pendiente' && ['direccion', 'cp', 'poblacion'].includes(col.key)) runGeocoding();
      }
    },
    onClose: whenClosed,
  });

  // Solo mirar: el nombre abre la ficha, la casilla entera elige la fila (con el dedo el cuadradito
  // es pequeño) y cualquier otra celda dice cómo se cambia un dato
  function readOnlyClick(e) {
    const t = e.target;
    if (!t.closest) return;
    const box = t.closest('tbody td.sel');
    if (box) { if (t.tagName !== 'INPUT') box.querySelector('input').click(); return; }
    const td = t.closest('tbody td[data-col]');
    if (!td) return;
    if (td.classList.contains('name')) { navigate('#/cliente/' + td.closest('tr').dataset.id); return; }
    readOnlyHint();
  }

  function updateRowName(tr, c) {
    const name = c.nombre || 'Sin nombre';
    tr.querySelector('td.sel input').setAttribute('aria-label', `Elegir «${name}»`);
    tr.querySelector('.row-open').setAttribute('aria-label', `Abrir la ficha de ${name}`);
  }

  scroller.addEventListener('click', (e) => {
    if (readOnly) { readOnlyClick(e); return; }
    const td = e.target.closest && e.target.closest('tbody td[data-col]');
    if (!td || td.classList.contains('editing')) return;
    if (td.classList.contains('ro')) { toast('Son notas escritas en el móvil. Para cambiarlas, abre la ficha.'); return; }
    cells.open(td);
  });

  // ----- Títulos de columna -----
  const handlers = {
    sort(col) {
      const s = memo.sort;
      memo.sort = !s || s.colId !== col.id ? { colId: col.id, dir: 1 } : s.dir > 0 ? { colId: col.id, dir: -1 } : null;
      render();
    },
    filter(col, btn) {
      const i = model.byId[col.id];
      const others = model.clients.filter((c) => passesFilters(model.textOf(c), memo.filters, col.id));
      openFilter(btn, {
        title: shownTitle(col, model.byId[col.id]),
        options: filterOptions(others.map((c) => model.texts.get(c.id)[i])),
        hidden: memo.filters[col.id] || new Set(),
        onApply: (hidden) => {
          if (hidden.size) memo.filters[col.id] = hidden;
          else delete memo.filters[col.id];
          render();
        },
        onClose: whenClosed,
      });
    },
    menu(col, btn, title) {
      if (readOnly) return;
      openColumnMenu(btn, col, title, {
        onClose: whenClosed,
        onAdded: (added) => setTimeout(() => {
          const th = scroller.querySelector(`thead th[data-col="${CSS.escape(added.id)}"]`);
          if (th) th.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        }, 50),
      });
    },
    toggleRow(id, on) { selection.set(id, on); syncChecks(); },
    toggleAll(on) { selection.setMany(model.rows.map((c) => c.id), on); syncChecks(); },
    open(id) { navigate('#/cliente/' + id); },
  };

  // ----- Varias filas -----
  function seeOnMap() {
    showOnMap(selection.ids());
    navigate('#/mapa?tabla=1');
  }

  async function removeSelected() {
    if (readOnly) return;
    const list = selection.ids().map(getClient).filter((c) => c && !c.borrado);
    if (!list.length) return;
    // Se nombran todos, también los que el filtro o la búsqueda esconden ahora
    const away = new Set(hiddenChosen().map((c) => c.id));
    const nameList = (arr) => {
      const names = arr.slice(0, 4).map((c) => c.nombre || 'Sin nombre');
      return names.join(', ') + (arr.length > 4 ? ` y ${arr.length - 4} más` : '');
    };
    const seen = list.filter((c) => !away.has(c.id));
    const unseen = list.filter((c) => away.has(c.id));
    const parts = [];
    if (list.length > 1 && seen.length) parts.push(nameList(seen) + '.');
    if (unseen.length) {
      const verb = unseen.length === 1 ? 'no se ve' : 'no se ven';
      const lead = seen.length ? `Y ${verb}` : verb.charAt(0).toUpperCase() + verb.slice(1);
      parts.push(list.length === 1 ? `No se ve ${hiddenWhy()}.` : `${lead} ${hiddenWhy()}: ${nameList(unseen)}.`);
    }
    const ok = await confirmDialog({
      title: list.length === 1 ? `¿Borrar a ${list[0].nombre || 'Sin nombre'}?` : `¿Borrar ${list.length} clientes?`,
      text: `${parts.join(' ')} ${list.length === 1 ? `Irá a la papelera. ${RECOVER_TEXT}` : 'Irán a la papelera. Los tienes en Ajustes, Papelera.'}`.trim(),
      ok: list.length === 1 ? 'Borrar cliente' : `Borrar ${list.length} clientes`,
      danger: true,
    });
    if (!ok) return;
    quietly(() => { for (const c of list) store.deleteClient(c.id); });
    selection.clear();
    render();
    toast(list.length === 1 ? 'Cliente borrado' : `${list.length} clientes borrados`, {
      action: 'Deshacer',
      onAction: () => { quietly(() => { for (const c of list) store.restoreClient(c.id); }); render(); },
    });
  }

  // ----- Barra de arriba -----
  function addRow() {
    if (readOnly) return;
    const id = quietly(() => store.addEmptyClient());
    pinned.unshift(id);
    render();
    scroller.scrollTop = 0;
    const td = scroller.querySelector(`tr[data-id="${CSS.escape(id)}"] td.name`) || scroller.querySelector(`tr[data-id="${CSS.escape(id)}"] td[data-col]`);
    cells.open(td, { selectAll: true });
  }

  let typing = null;
  search.addEventListener('input', () => {
    memo.query = search.value;
    clearTimeout(typing);
    typing = setTimeout(render, 150);
  });

  const el = h('div.view.table-view' + (readOnly ? '.read-only' : ''),
    header('Tabla', {
      backTo: '#/clientes',
      actions: readOnly ? [] : [
        h('button.btn.btn-primary', { type: 'button', onclick: addRow }, icon('plus'), 'Añadir cliente'),
        h('button.btn', { type: 'button', onclick: exportExcel }, icon('file-down'), 'Descargar Excel'),
        h('button.btn', { type: 'button', onclick: () => navigate('#/importar') }, icon('file-up'), 'Cargar Excel'),
      ],
    }),
    h('div.tbl-tools', h('div.search', icon('search'), search), selBox),
    h('div.tbl-zone',
      h('div.tbl-main', scroller, readOnly ? h('div.tbl-add', addButton()) : null),
      bar.el));

  ctx.subscribe((reason) => {
    if (quiet) return;
    if (reason === 'clients' || reason === 'hoja') refreshSoon();
  });
  // Cerrar la pestaña con una celda abierta no pierde lo escrito
  const stopSaveOnLeave = readOnly ? () => {} : saveOnLeave(cells, store.flush);
  render();

  return {
    el,
    layout: 'wide',
    afterMount: () => {
      if (memo.scroll) { scroller.scrollTop = memo.scroll.top; scroller.scrollLeft = memo.scroll.left; }
      bar.measure();
    },
    cleanup: () => {
      stopSaveOnLeave();
      cells.close(true);
      closePopover();
      clearTimeout(later);
      bar.stop();
      memo.scroll = { top: scroller.scrollTop, left: scroller.scrollLeft };
    },
  };
}
