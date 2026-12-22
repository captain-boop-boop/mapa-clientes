// Cerrar la tarjeta del cliente sobre el mapa arrastrándola hacia abajo, desde el asa o la
// cabecera (no desde los botones). Va pegada al dedo; si se suelta lejos o con un tirón rápido,
// se cierra; si no, vuelve a su sitio. Hacia arriba apenas se mueve, como una goma.

const CLOSE_PX = 90;    // soltada más abajo de esto, se cierra
const FLICK = 0.6;      // px por ms: un tirón rápido hacia abajo también la cierra
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export function dragToClose(sheet, onClose) {
  let id = null;
  let startY = 0;
  let lastY = 0;
  let lastT = 0;
  let speed = 0;
  let dy = 0;

  const down = (e) => {
    if (id !== null || (e.button !== undefined && e.button > 0)) return;
    if (e.target.closest && e.target.closest('button, a')) return;
    id = e.pointerId;
    startY = lastY = e.clientY;
    lastT = e.timeStamp;
    speed = 0;
    dy = 0;
    try { e.currentTarget.setPointerCapture(id); } catch (err) { /* sin captura: sigue funcionando dentro de la zona */ }
    sheet.style.animation = 'none';
    sheet.style.transition = 'none';
  };

  const move = (e) => {
    if (e.pointerId !== id) return;
    const dt = e.timeStamp - lastT;
    if (dt > 0) speed = (e.clientY - lastY) / dt;
    lastY = e.clientY;
    lastT = e.timeStamp;
    const raw = e.clientY - startY;
    dy = raw > 0 ? raw : raw * 0.25;
    sheet.style.transform = `translateY(${dy}px)`;
  };

  const back = () => {
    sheet.style.transition = reduced() ? 'none' : `transform 0.28s ${EASE}`;
    sheet.style.transform = '';
  };

  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (e.timeStamp - lastT > 100) speed = 0;  // se paró antes de soltar: no cuenta como tirón
    const close = dy > CLOSE_PX || (speed > FLICK && dy > 20);
    if (!close) { back(); return; }
    if (reduced()) { onClose(); return; }
    let done = false;
    // Solo si esta tarjeta sigue ahí: si mientras baja se abre otro cliente, no se cierra la suya
    const finish = () => {
      if (done) return;
      done = true;
      sheet.removeEventListener('transitionend', onEnd);
      if (sheet.isConnected) onClose();
    };
    const onEnd = (ev) => { if (ev.target === sheet) finish(); };
    sheet.style.transition = `transform 0.2s ${EASE}`;
    sheet.style.transform = `translateY(${sheet.offsetHeight + 24}px)`;
    sheet.addEventListener('transitionend', onEnd);
    setTimeout(finish, 280);
  };

  const cancel = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    back();
  };

  for (const zone of sheet.querySelectorAll('.sheet-grip, .sheet-head')) {
    zone.classList.add('drag-zone');
    zone.addEventListener('pointerdown', down);
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', cancel);
  }
}
