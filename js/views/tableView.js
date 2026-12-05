// Tabla de clientes: el "Excel definitivo" con el formato del Excel del padre.
// Solo para mirar (no se edita aquí): para cambiar algo se abre la ficha.
import { h, icon, clear } from '../ui.js';
import { state, activeClients } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { norm, byName } from '../model.js';
import { sheetColumns, APP_COLUMNS } from '../excel.js';
import { header } from './common.js';
import { exportExcel } from './moreView.js';

let lastSort = null;

export default function tableView(ctx) {
  const el = h('div.view.table-view');
  const input = h('input', { type: 'search', placeholder: 'Buscar en la tabla', 'aria-label': 'Buscar en la tabla', autocomplete: 'off' });
  const info = h('div.hint');
  const wrap = h('div.sheet-wrap');
  let sort = lastSort || { key: null, dir: 1 };
  const layout = () => (state.meta.importHeaders && state.meta.importMapping ? { headers: state.meta.importHeaders, mapping: state.meta.importMapping } : null);

  function render() {
    const clients = activeClients().sort(byName);
    const cols = [...sheetColumns(clients, layout()), ...APP_COLUMNS.filter((c) => c.key === 'notas' || c.key === 'visita')];
    const terms = norm(input.value).split(' ').filter(Boolean);
    let list = clients;
    if (terms.length) {
      list = list.filter((c) => {
        const hay = norm(cols.map((col) => String(col.get(c))).join(' '));
        return terms.every((t) => hay.includes(t));
      });
    }
    if (sort.key) {
      const col = cols.find((c) => c.key === sort.key);
      if (col) list = list.slice().sort((a, b) => String(col.get(a)).localeCompare(String(col.get(b)), 'es', { numeric: true, sensitivity: 'base' }) * sort.dir);
    }
    info.textContent = `${list.length} ${list.length === 1 ? 'cliente' : 'clientes'}${layout() ? ', con las columnas de tu Excel' : ''}. Toca una fila para abrir la ficha.`;
    clear(wrap);
    const thead = h('thead', h('tr', cols.map((col) => {
      const on = sort.key === col.key;
      return h('th', { scope: 'col', class: col.key === 'nombre' ? 'name' : null, 'aria-sort': on ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
        h('button', {
          type: 'button',
          onclick: () => { sort = on ? { key: col.key, dir: -sort.dir } : { key: col.key, dir: 1 }; lastSort = sort; render(); },
        }, col.label, on ? h('span.arrow', sort.dir > 0 ? ' ▲' : ' ▼') : null));
    })));
    const tbody = h('tbody', list.map((c) => h('tr', {
      tabindex: 0,
      onclick: () => navigate('#/cliente/' + c.id),
      onkeydown: (e) => { if (e.key === 'Enter') navigate('#/cliente/' + c.id); },
    }, cols.map((col) => h('td', { class: col.key === 'notas' ? 'wide' : col.key === 'nombre' ? 'name' : null }, String(col.get(c)))))));
    wrap.append(h('table.grid-table', thead, tbody));
  }

  input.addEventListener('input', render);
  el.append(
    header('Tabla de clientes', {
      back: true,
      backTo: isDesktop() ? '#/clientes' : '#/mas',
      actions: isDesktop() ? [h('button.btn', { type: 'button', onclick: exportExcel }, icon('file-down'), 'Descargar Excel')] : [],
    }),
    h('div.table-tools', h('div.search', icon('search'), input), info),
    wrap);
  ctx.subscribe((reason) => { if (reason === 'clients' || reason === 'meta') render(); });
  render();
  return { el, layout: 'wide' };
}
