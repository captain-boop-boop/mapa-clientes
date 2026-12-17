// Menú «⋯» de una columna: cambiarle el nombre, añadir otra a su derecha y quitarla.
import { h, icon, openModal, confirmDialog, toast } from '../ui.js';
import * as store from '../store.js';
import { activeClients, deletedClients } from '../store.js';
import { cellValue } from '../sheet.js';
import { popover, closePopover } from './tablePopover.js';

// Las columnas del nombre y de la dirección no se pueden quitar (sin ellas no hay mapa)
const KEEP = ['nombre', 'direccion'];

// Pide un nombre de columna. Devuelve el texto o null si se cancela.
function askName({ title, value = '', ok }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal((close) => {
      const input = h('input.input', { type: 'text', value, placeholder: 'Por ejemplo: Zona', 'aria-label': 'Nombre de la columna', maxlength: 80 });
      const hint = h('p.hint', { hidden: true }, 'Escribe un nombre para la columna.');
      const finish = (v) => { answered = true; close(); resolve(v); };
      const submit = () => {
        const v = input.value.trim();
        if (!v) { hint.hidden = false; input.focus(); return; }
        finish(v);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      setTimeout(() => input.select(), 60);
      return h('div',
        h('h2', title),
        input, hint,
        h('div.stack', { style: { marginTop: '1rem' } },
          h('button.btn.btn-block.btn-primary', { type: 'button', onclick: submit }, ok),
          h('button.btn.btn-block.btn-ghost', { type: 'button', onclick: () => finish(null) }, 'Cancelar')));
    });
    const obs = new MutationObserver(() => {
      if (!document.querySelector('#modal-root .modal-back')) { obs.disconnect(); if (!answered) resolve(null); }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

async function removeColumn(col, name) {
  const extra = col.key.startsWith('extra:');
  const has = (c) => String(cellValue(c, col)).trim();
  // También se borra en los clientes de la papelera
  const filled = extra ? activeClients().filter(has).length : 0;
  const trash = extra ? deletedClients().filter(has).length : 0;
  const clientes = (n) => (n === 1 ? '1 cliente' : `${n} clientes`);
  let text;
  if (!extra) text = 'La columna deja de salir en la tabla y en el Excel. Lo que tiene cada cliente se queda en su ficha.';
  else if (filled || trash) {
    const who = filled && trash ? `${clientes(filled)} y ${trash} en la papelera` : filled ? clientes(filled) : `${clientes(trash)} en la papelera`;
    text = `Se borrará lo escrito en esta columna (${who}). No se puede deshacer.`;
  } else text = 'La columna está vacía.';
  const ok = await confirmDialog({ title: `¿Quitar la columna «${name}»?`, text, ok: 'Quitar la columna', danger: true });
  if (!ok) return;
  store.removeSheetColumn(col.id);
  toast(`Columna «${name}» quitada`);
}

// name: el título que se ve (o la letra si la columna no tiene título)
export function openColumnMenu(anchor, col, name, { onAdded, onClose = null } = {}) {
  const item = (ic, text, fn, cls = '') => h('button.pop-item' + cls, { type: 'button', onclick: () => { closePopover(); fn(); } }, icon(ic), text);
  const content = h('div.pop-menu',
    item('pencil', 'Cambiar el nombre', async () => {
      const v = await askName({ title: 'Nombre de la columna', value: col.title, ok: 'Guardar' });
      if (v !== null && v !== col.title) store.renameSheetColumn(col.id, v);
    }),
    item('plus', 'Añadir columna a la derecha', async () => {
      const v = await askName({ title: 'Columna nueva', ok: 'Añadir columna' });
      if (v === null) return;
      const added = store.addSheetColumn(v, col.id);
      if (onAdded) onAdded(added);
    }),
    KEEP.includes(col.key) ? null : item('trash-2', 'Quitar la columna', () => removeColumn(col, name), '.danger'));
  return popover(anchor, content, { cls: 'colmenu', label: 'Columna ' + name, onClose });
}
