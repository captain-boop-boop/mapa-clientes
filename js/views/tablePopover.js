// Ventanita que se abre debajo de un botón de la tabla (filtro y menú de columna).
// Se cierra al pulsar fuera, con Esc o al desplazar la tabla.
import { h } from '../ui.js';

let current = null;

export const popoverOpen = () => !!current;

export function closePopover() {
  if (!current) return;
  const { el, off, onClose, anchor } = current;
  current = null;
  off();
  el.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (onClose) onClose();
}

// Pulsar otra vez el mismo botón la cierra (devuelve null)
export function popover(anchor, content, { cls = '', label = '', onClose = null } = {}) {
  if (current && current.anchor === anchor) { closePopover(); return null; }
  closePopover();
  const el = h('div.tbl-pop' + (cls ? '.' + cls : ''), { role: 'dialog', 'aria-label': label || null }, content);
  document.body.appendChild(el);
  // Debajo del botón; si no cabe a la derecha, se alinea por la derecha
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const top = r.bottom + 4;
    el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    el.style.top = top + 'px';
    el.style.maxHeight = Math.max(180, window.innerHeight - top - 12) + 'px';
    return r;
  };
  place();
  anchor.setAttribute('aria-expanded', 'true');

  const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePopover(); anchor.focus(); } };
  // Al desplazar la tabla va con su botón; si el botón deja de verse, se cierra
  const onScroll = (e) => {
    if (el.contains(e.target)) return;
    const r = place();
    const box = e.target.getBoundingClientRect ? e.target.getBoundingClientRect() : null;
    if (!anchor.isConnected || (box && (r.right < box.left || r.left > box.right))) closePopover();
  };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', closePopover);
  const off = () => {
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', closePopover);
  };
  current = { el, off, onClose, anchor };
  // Con el dedo no se pone el cursor en el buscador (sacaría el teclado y taparía la lista)
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const first = el.querySelector(touch ? 'button' : 'input[type="search"], button, input');
  if (first) setTimeout(() => first.focus(), 0);
  return { el, close: closePopover };
}
