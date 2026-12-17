// Abecedario a la izquierda de la lista, como el de los contactos del iPhone.
// Aparece al desplazar la lista y se esconde al rato. Al pasar el dedo (o el
// ratón) por encima salta a esa letra: la letra crece como con una lupa y las de
// al lado un poco menos, sin salirse de su franja (la lista le deja sitio, así
// no tapa a ningún cliente).
// Solo salen las letras que tienen clientes; «Otros» (números y símbolos) es «#».
import { h, clear } from '../ui.js';

const HIDE_AFTER = 1500; // ms sin tocarlo ni desplazar la lista
const LENS = 0.75;       // cuánto crece la letra de debajo del dedo (1,75 veces)
const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const labelOf = (letra) => (letra === 'Otros' ? '#' : letra);

// scroller: lo que se desplaza (el panel). topOf(): dónde empieza la lista en la
// pantalla (debajo del buscador). onPick(letra): saltar a esa letra.
// onReady(sí/no): si hay abecedario, para que la lista le deje su franja.
export function alphaIndex({ scroller, topOf, onPick, onReady = () => {} }) {
  const rail = h('div.alpha-rail');
  const el = h('div.alpha-index', { 'aria-hidden': 'true' }, rail);
  let ready = null;
  let frame = 0;
  let letters = [];
  let items = [];
  let hideTimer = null;
  let dragging = false;
  let hovering = false;
  let current = null;
  // Con el ratón: si el abecedario aparece justo debajo del puntero (estaba ahí
  // mientras giraba la rueda), no salta hasta que el ratón salga y vuelva a entrar
  let armed = true;
  let lastMouse = null;

  function setLetters(list) {
    if (list.join() === letters.join()) return;
    letters = list.slice();
    clear(rail);
    items = letters.map((letra) => {
      const it = h('span.alpha-item', { dataset: { letra } }, labelOf(letra));
      rail.appendChild(it);
      return it;
    });
    if (letters.length < 2) hide(true);
  }

  // Ocupa de debajo del buscador hasta abajo del panel, pegado a su borde izquierdo
  function place() {
    const r = scroller.getBoundingClientRect();
    const top = Math.min(Math.max(r.top, topOf()), r.bottom);
    el.style.left = r.left + 'px';
    el.style.top = top + 'px';
    el.style.height = Math.max(0, r.bottom - top) + 'px';
    const step = Math.min(26, (r.bottom - top - 16) / Math.max(1, items.length));
    el.style.setProperty('--step', Math.max(10, step) + 'px');
  }

  function canShow() {
    return letters.length >= 2 && scroller.scrollHeight > scroller.clientHeight + 8;
  }

  // Cuando la lista ya está pintada: ¿hay abecedario? (la lista le deja sitio o no)
  function refresh() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const now = canShow();
      if (now !== ready) { ready = now; onReady(now); }
      if (!now) hide(true);
    });
  }

  function show() {
    if (!canShow()) return;
    const was = el.classList.contains('on');
    place();
    if (!was) {
      const r = el.getBoundingClientRect();
      armed = !(lastMouse && lastMouse[0] >= r.left && lastMouse[0] <= r.right && lastMouse[1] >= r.top && lastMouse[1] <= r.bottom);
    }
    el.classList.add('on');
    scheduleHide();
  }

  function hide(now = false) {
    clearTimeout(hideTimer);
    if (now || (!dragging && !hovering)) {
      el.classList.remove('on');
      release();
    }
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (dragging || hovering) scheduleHide();
      else hide();
    }, HIDE_AFTER);
  }

  // Centro de cada letra en la pantalla (sin contar lo que ha crecido)
  function centers() {
    const top = rail.getBoundingClientRect().top;
    return items.map((it) => top + it.offsetTop + it.offsetHeight / 2);
  }

  function nearest(y, cs) {
    let best = 0;
    for (let i = 1; i < cs.length; i++) if (Math.abs(cs[i] - y) < Math.abs(cs[best] - y)) best = i;
    return best;
  }

  // La lupa: la letra de debajo crece en su sitio; las vecinas, menos.
  // Las grandes se separan entre sí y las lejanas se juntan un poco, así no se
  // pisan y las de los extremos no se salen de la barra.
  function lens(y, cs, i) {
    const step = cs.length > 1 ? (cs[cs.length - 1] - cs[0]) / (cs.length - 1) : 20;
    const still = reducedMotion();
    const scales = cs.map((c) => { const d = (c - y) / step; return 1 + LENS * Math.exp(-(d * d) / 2.2); });
    const dys = spread(scales, step);
    items.forEach((it, k) => {
      it.classList.toggle('on', k === i);
      const s = scales[k];
      it.style.transform = still || (s < 1.01 && Math.abs(dys[k]) < 0.5) ? ''
        : `translateY(${dys[k].toFixed(1)}px) scale(${s.toFixed(3)})`;
    });
  }

  // Cuánto se mueve cada letra hacia arriba o abajo para hacer sitio a las grandes
  function spread(scales, step) {
    const n = scales.length;
    if (n < 2) return scales.map(() => 0);
    const want = [];
    for (let k = 0; k < n - 1; k++) want.push(step * Math.max(1, 0.62 * (scales[k] + scales[k + 1]) / 2 + 0.3));
    const extra = want.reduce((a, b) => a + b, 0) - step * (n - 1);
    const flat = want.filter((w) => w <= step + 0.01).length;
    const squeeze = flat ? Math.min(extra / flat, step * 0.35) : 0;
    const pos = [0];
    for (const w of want) pos.push(pos[pos.length - 1] + (w <= step + 0.01 ? step - squeeze : w));
    const shift = (step * (n - 1) - pos[n - 1]) / 2; // lo que no cabe, repartido arriba y abajo
    return pos.map((p, k) => p + shift - k * step);
  }

  function release() {
    for (const it of items) { it.style.transform = ''; it.classList.remove('on'); }
    current = null;
  }

  function point(e) {
    if (!items.length) return;
    const cs = centers();
    const i = nearest(e.clientY, cs);
    lens(e.clientY, cs, i);
    if (letters[i] !== current) {
      current = letters[i];
      if (e.pointerType === 'touch' && navigator.vibrate) { try { navigator.vibrate(5); } catch (err) { /* nada */ } }
      onPick(current);
    }
  }

  rail.addEventListener('pointerdown', (e) => {
    if (!el.classList.contains('on')) return;
    e.preventDefault();
    dragging = true;
    try { rail.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
    clearTimeout(hideTimer);
    point(e);
  });
  rail.addEventListener('pointermove', (e) => {
    if (!el.classList.contains('on')) return;
    // Con el ratón basta con pasar por encima; con el dedo, deslizarlo
    if (dragging || (e.pointerType === 'mouse' && armed)) point(e);
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    release();
    scheduleHide();
  };
  rail.addEventListener('pointerup', end);
  rail.addEventListener('pointercancel', end);
  rail.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hovering = true; clearTimeout(hideTimer); } });
  rail.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    hovering = false;
    armed = true;
    if (!dragging) { release(); scheduleHide(); }
  });

  const onScroll = () => show();
  const onResize = () => { if (el.classList.contains('on')) place(); };
  const onMouse = (e) => { if (e.pointerType === 'mouse') lastMouse = [e.clientX, e.clientY]; };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  scroller.addEventListener('pointermove', onMouse, { passive: true });
  window.addEventListener('resize', onResize);

  return {
    el,
    setLetters,
    refresh,
    show,
    destroy() {
      clearTimeout(hideTimer);
      if (frame) cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('pointermove', onMouse);
      window.removeEventListener('resize', onResize);
    },
  };
}
