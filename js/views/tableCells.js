// Escribir en las celdas de la tabla, ahí mismo: clic y se escribe. Intro o salir de la celda
// guarda, Esc la deja como estaba y Tab pasa a la de la derecha (Mayúsculas+Tab, a la izquierda).
// En la celda de notas, Alt+Intro o Mayúsculas+Intro hacen una línea nueva, como en Excel.
import { h } from '../ui.js';

// root: la tabla (o su contenedor). textOf(td): lo que hay en la celda. multiline(td): textarea.
// save(td, value): guarda y devuelve el texto que debe enseñar la celda (o null si no cambia).
// onClose(): al cerrar cualquier celda.
export function cellEditor({ root, textOf, multiline, save, onClose }) {
  let cur = null; // { td, input, original }

  function place(td, input) {
    // La caja de notas crece hacia abajo; si no cabe, hacia arriba
    if (input.tagName !== 'TEXTAREA') return;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight + 4, 320) + 'px'; // + los bordes
    const box = root.getBoundingClientRect();
    const r = td.getBoundingClientRect();
    td.classList.toggle('up', r.top + input.offsetHeight > box.bottom && r.bottom - input.offsetHeight > box.top);
  }

  function open(td, { selectAll = false } = {}) {
    if (!td || (cur && cur.td === td)) return;
    if (cur) finish(true);
    const original = textOf(td);
    const multi = multiline(td);
    const input = multi ? h('textarea.cell-editor', { rows: 1, spellcheck: true }) : h('input.cell-editor', { type: 'text', spellcheck: false });
    input.value = original;
    input.setAttribute('aria-label', 'Escribir en la celda');
    td.classList.add('editing');
    td.appendChild(input);
    cur = { td, input, original };
    input.addEventListener('keydown', (e) => onKey(e, input));
    input.addEventListener('blur', () => { if (cur && cur.input === input) finish(true); });
    if (multi) input.addEventListener('input', () => place(td, input));
    input.focus({ preventScroll: true });
    if (selectAll) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
    place(td, input);
    td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function onKey(e, input) {
    if (!cur || cur.input !== input) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
    if (e.key === 'Enter') {
      if (input.tagName === 'TEXTAREA' && (e.altKey || e.shiftKey)) {
        if (e.altKey) { e.preventDefault(); input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end'); place(cur.td, input); }
        return;
      }
      e.preventDefault();
      finish(true);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const td = cur.td;
      finish(true);
      open(neighbour(td, e.shiftKey ? -1 : 1));
    }
  }

  // La celda de al lado (al final de la fila, la primera de la siguiente)
  function neighbour(td, dir) {
    const cells = [...root.querySelectorAll('tbody td[data-col]')];
    const i = cells.indexOf(td);
    return i < 0 ? null : cells[i + dir] || null;
  }

  function finish(keep) {
    if (!cur) return;
    const { td, input, original } = cur;
    cur = null;
    const value = input.value;
    input.remove();
    td.classList.remove('editing', 'up');
    if (keep && value !== original) save(td, value);
    if (onClose) onClose();
  }

  return {
    open,
    close: (keep = true) => finish(keep),
    editing: () => !!cur,
    editingCell: () => (cur ? cur.td : null),
  };
}
