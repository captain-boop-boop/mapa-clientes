// Barra fija de abajo de la tabla, como la de Excel: cuántos clientes se ven, desplazamiento a
// los lados siempre a mano y zoom (de 50 % a 150 %, recordado en este aparato).
import { h, icon } from '../ui.js';
import { state, setSetting } from '../store.js';

export const ZOOM_MIN = 50;
export const ZOOM_MAX = 150;
const STEP = 10;

export const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(Number(z) / 5) * 5 || 100));

export function tableBar(scroller) {
  const count = h('span.tbl-count');
  const inner = h('div.hbar-in');
  const hbar = h('div.hbar', { 'aria-hidden': 'true' }, inner);
  const value = h('span.zoom-val');
  const slider = h('input', { type: 'range', min: ZOOM_MIN, max: ZOOM_MAX, step: 5, 'aria-label': 'Tamaño de la tabla' });
  const minus = h('button.zoom-btn', { type: 'button', 'aria-label': 'Alejar', title: 'Más pequeño' }, icon('minus'));
  const plus = h('button.zoom-btn', { type: 'button', 'aria-label': 'Acercar', title: 'Más grande' }, icon('plus'));
  const el = h('div.tbl-bar', count, hbar, h('div.zoom', minus, slider, plus, value));

  let zoom = clampZoom(state.settings.tablaZoom || 100);
  function apply(z, remember) {
    zoom = clampZoom(z);
    scroller.style.setProperty('--z', String(zoom / 100));
    slider.value = String(zoom);
    value.textContent = `${zoom} %`;
    minus.disabled = zoom <= ZOOM_MIN;
    plus.disabled = zoom >= ZOOM_MAX;
    if (remember && state.settings.tablaZoom !== zoom) setSetting('tablaZoom', zoom);
    measure();
  }
  minus.addEventListener('click', () => apply(zoom - STEP, true));
  plus.addEventListener('click', () => apply(zoom + STEP, true));
  slider.addEventListener('input', () => apply(slider.value, false));
  slider.addEventListener('change', () => apply(slider.value, true));

  // La barra de abajo y la tabla se mueven a la vez (la barra tiene el mismo recorrido que la tabla)
  const follow = (from, to) => { if (Math.abs(to.scrollLeft - from.scrollLeft) >= 1) to.scrollLeft = from.scrollLeft; };
  hbar.addEventListener('scroll', () => follow(hbar, scroller));
  scroller.addEventListener('scroll', () => follow(scroller, hbar));
  function measure() {
    const extra = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    inner.style.width = hbar.clientWidth + extra + 'px';
    hbar.classList.toggle('none', extra < 1);
    follow(scroller, hbar);
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;

  apply(zoom, false);
  return {
    el,
    measure,
    watch(table) { if (ro) { ro.disconnect(); ro.observe(scroller); ro.observe(table); } measure(); },
    setCount(shown, total) {
      count.textContent = shown === total ? `${total} ${total === 1 ? 'cliente' : 'clientes'}` : `${shown} de ${total} clientes`;
    },
    stop() { if (ro) ro.disconnect(); },
  };
}
