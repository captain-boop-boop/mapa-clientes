// Barra fija de abajo de la tabla, como la de Excel: cuántos clientes se ven, desplazamiento a
// los lados siempre a mano y zoom (de 50 % a 150 %, recordado en este aparato).
// Con el dedo (el móvil) las barras de desplazamiento no se ven hasta que se mueve algo: ahí se
// dibuja una propia, que se arrastra con el dedo (o se toca donde se quiera ir).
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
  const thumb = h('div.hbar-thumb');
  const track = h('div.hbar-track', { 'aria-hidden': 'true' }, thumb);
  const own = window.matchMedia('(pointer: coarse)').matches;
  const value = h('span.zoom-val');
  const slider = h('input', { type: 'range', min: ZOOM_MIN, max: ZOOM_MAX, step: 5, 'aria-label': 'Tamaño de la tabla' });
  const minus = h('button.zoom-btn', { type: 'button', 'aria-label': 'Alejar', title: 'Más pequeño' }, icon('minus'));
  const plus = h('button.zoom-btn', { type: 'button', 'aria-label': 'Acercar', title: 'Más grande' }, icon('plus'));
  const el = h('div.tbl-bar' + (own ? '.own-hbar' : ''), count, hbar, track, h('div.zoom', minus, slider, plus, value));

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
    track.classList.toggle('none', extra < 1);
    follow(scroller, hbar);
    placeThumb();
  }

  // ----- La barra propia -----
  function placeThumb() {
    if (!own) return;
    const max = scroller.scrollWidth - scroller.clientWidth;
    const tw = track.clientWidth;
    if (max < 1 || !tw) return;
    const w = Math.min(tw, Math.max(40, (tw * scroller.clientWidth) / scroller.scrollWidth));
    thumb.style.width = w + 'px';
    thumb.style.transform = `translateX(${((tw - w) * scroller.scrollLeft) / max}px)`;
  }
  scroller.addEventListener('scroll', placeThumb);
  let drag = null;
  const dragTo = (e) => {
    if (!drag) return;
    const room = drag.r.width - drag.w;
    const x = Math.min(Math.max(e.clientX - drag.r.left - drag.grab, 0), room);
    scroller.scrollLeft = room > 0 ? (x / room) * (scroller.scrollWidth - scroller.clientWidth) : 0;
  };
  track.addEventListener('pointerdown', (e) => {
    if (scroller.scrollWidth - scroller.clientWidth < 1) return;
    const t = thumb.getBoundingClientRect();
    // Cogiendo la barrita se arrastra desde donde se cogió; tocando fuera, va a ese sitio
    const grab = e.clientX >= t.left && e.clientX <= t.right ? e.clientX - t.left : t.width / 2;
    drag = { r: track.getBoundingClientRect(), w: t.width, grab };
    if (track.setPointerCapture) track.setPointerCapture(e.pointerId);
    e.preventDefault();
    dragTo(e);
  });
  track.addEventListener('pointermove', dragTo);
  track.addEventListener('pointerup', () => { drag = null; });
  track.addEventListener('pointercancel', () => { drag = null; });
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
