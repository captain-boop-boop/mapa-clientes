// Filtro de una columna, como el autofiltro de su Excel: lista de valores con casillas,
// «Seleccionar todo» y «(Vacías)». Se aplica con «Aceptar».
import { h, icon } from '../ui.js';
import { norm } from '../model.js';
import { popover, closePopover } from './tablePopover.js';

// options: [{ key, label, count }] (ver filterOptions); hidden: Set de claves desmarcadas.
// onApply(Set de claves desmarcadas): vacío = sin filtro.
export function openFilter(anchor, { title, options, hidden, onApply, onClose = null }) {
  const checked = new Set(options.map((o) => o.key).filter((k) => !hidden.has(k)));
  const search = h('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar en la lista', autocomplete: 'off' });
  const allBox = h('input', { type: 'checkbox' });
  const list = h('div.pop-list');
  const ok = h('button.pop-btn.primary', { type: 'button' }, 'Aceptar');
  const boxes = new Map();

  const matching = () => {
    const q = norm(search.value);
    return q ? options.filter((o) => norm(o.label).includes(q)) : options;
  };

  function refresh() {
    const shown = new Set(matching().map((o) => o.key));
    for (const [key, row] of boxes) row.hidden = !shown.has(key);
    const n = [...shown].filter((k) => checked.has(k)).length;
    allBox.checked = n > 0 && n === shown.size;
    allBox.indeterminate = n > 0 && n < shown.size;
    ok.disabled = n === 0;
  }

  for (const o of options) {
    const box = h('input', { type: 'checkbox', checked: checked.has(o.key) });
    box.addEventListener('change', () => { if (box.checked) checked.add(o.key); else checked.delete(o.key); refresh(); });
    const row = h('label.opt' + (o.key ? '' : '.blank'), box, h('span.lbl', o.label), h('span.n', String(o.count)));
    boxes.set(o.key, row);
    list.append(row);
  }
  allBox.addEventListener('change', () => {
    for (const o of matching()) {
      if (allBox.checked) checked.add(o.key); else checked.delete(o.key);
      boxes.get(o.key).querySelector('input').checked = allBox.checked;
    }
    refresh();
  });
  search.addEventListener('input', refresh);
  ok.addEventListener('click', () => {
    // Con algo buscado, como en Excel: solo quedan los valores que se ven marcados
    const allowed = new Set(matching().map((o) => o.key).filter((k) => checked.has(k)));
    closePopover();
    onApply(new Set(options.map((o) => o.key).filter((k) => !allowed.has(k))));
  });

  const content = h('div.pop-filter',
    h('div.pop-title', icon('funnel'), h('span', 'Filtrar ', h('b', title))),
    options.length > 7 ? h('div.pop-search', icon('search'), search) : null,
    h('label.opt.all', allBox, h('span.lbl', 'Seleccionar todo')),
    list,
    h('div.pop-foot',
      h('button.pop-btn', { type: 'button', onclick: closePopover }, 'Cancelar'),
      ok));
  refresh();
  return popover(anchor, content, { cls: 'filter', label: 'Filtrar ' + title, onClose });
}
