// Abecedario a la izquierda de la lista, como el de los contactos del iPhone.
// Va en su propia franja (la lista le deja sitio), así no tapa a ningún cliente.
// Se ve tenue mientras no se usa; al desplazar la lista o al tocarlo se ve del todo.
// Al tocar una letra, o al arrastrar el dedo (o el ratón pulsado) por las letras,
// la lista salta a esa letra.
// Solo salen las letras que tienen clientes; «Otros» (números y símbolos) es «#».
import { h, clear } from '../ui.js';

const DIM_AFTER = 1500; // ms sin tocarlo ni desplazar la lista
const labelOf = (letra) => (letra === 'Otros' ? '#' : letra);

// scroller: lo que se desplaza (el panel). topOf(): dónde empieza la lista en la
// pantalla (debajo del buscador). onPick(letra): saltar a esa letra.
// onReady(sí/no): si el abecedario está puesto, para que la lista le deje sitio.
export function alphaIndex({ scroller, topOf, onPick, onReady = () => {} }) {
  const rail = h('div.alpha-rail');
  const el = h('div.alpha-index', { 'aria-hidden': 'true' }, rail);
  let letters = [];
  let items = [];
  let dimTimer = null;
  let frame = 0;
  let dragging = false;
  let current = null;
  let ready = false;

  function setLetters(list) {
    if (list.join() === letters.join()) return;
    letters = list.slice();
    clear(rail);
    items = letters.map((letra) => {
      const it = h('span.alpha-item', { dataset: { letra } }, labelOf(letra));
      rail.appendChild(it);
      return it;
    });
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

  // Puesto solo si hay al menos dos letras y la lista no cabe entera
  function update() {
    frame = 0;
    const now = letters.length >= 2 && scroller.scrollHeight > scroller.clientHeight + 8;
    if (now !== ready) {
      ready = now;
      el.classList.toggle('ready', ready);
      if (!ready) { el.classList.remove('on'); release(); }
      onReady(ready);
    }
    if (ready) place();
  }
  const refresh = () => { if (!frame) frame = requestAnimationFrame(update); };

  function brighten() {
    if (!ready) return;
    place();
    el.classList.add('on');
    clearTimeout(dimTimer);
    dimTimer = setTimeout(function dim() {
      if (dragging) { dimTimer = setTimeout(dim, DIM_AFTER); return; }
      el.classList.remove('on');
      release();
    }, DIM_AFTER);
  }

  function release() {
    for (const it of items) it.classList.remove('on');
    current = null;
  }

  function point(e) {
    if (!items.length) return;
    const top = rail.getBoundingClientRect().top;
    let best = 0;
    let dist = Infinity;
    items.forEach((it, k) => {
      const d = Math.abs(top + it.offsetTop + it.offsetHeight / 2 - e.clientY);
      if (d < dist) { dist = d; best = k; }
    });
    items.forEach((it, k) => it.classList.toggle('on', k === best));
    if (letters[best] !== current) {
      current = letters[best];
      if (e.pointerType === 'touch' && navigator.vibrate) { try { navigator.vibrate(5); } catch (err) { /* nada */ } }
      onPick(current);
    }
  }

  rail.addEventListener('pointerdown', (e) => {
    if (!ready) return;
    e.preventDefault();
    dragging = true;
    try { rail.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
    brighten();
    point(e);
  });
  rail.addEventListener('pointermove', (e) => { if (dragging) point(e); });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    brighten();
  };
  rail.addEventListener('pointerup', end);
  rail.addEventListener('pointercancel', end);

  const onScroll = () => { if (!dragging) brighten(); };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', refresh);

  return {
    el,
    setLetters,
    refresh,
    show: brighten,
    destroy() {
      clearTimeout(dimTimer);
      if (frame) cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', refresh);
    },
  };
}
