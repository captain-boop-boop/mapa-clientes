// Saludo al abrir la app: «Buenos días, Fernandito», «Buenas tardes…» o «Buenas noches…» según
// la hora del móvil. Se va solo a los pocos segundos; también se quita tocándolo o deslizándolo
// hacia arriba o hacia los lados (va pegado al dedo; si se suelta cerca, vuelve a su sitio).

import { h } from './ui.js';

// Como se dice en España: buenos días hasta la hora de comer, buenas tardes hasta que anochece
export function helloFor(hour) {
  if (hour >= 6 && hour < 14) return 'Buenos días';
  if (hour >= 14 && hour < 21) return 'Buenas tardes';
  return 'Buenas noches';
}

const SHOW_MS = 4600;   // lo que dura en pantalla si no se toca
const AWAY_PX = 50;     // soltado más lejos de esto (hacia arriba o a un lado), se va
const FLICK = 0.5;      // px por ms: un tirón rápido también lo quita
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export function showGreeting(name, now = new Date()) {
  const hello = helloFor(now.getHours());
  const el = h('div.greeting', { role: 'status' },
    h('img', { src: 'img/papa.webp', alt: '', width: 40, height: 47 }),
    h('span', name ? `${hello}, ${name}` : hello));
  document.body.appendChild(el);

  let timer = setTimeout(() => el.remove(), SHOW_MS);
  let id = null;
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let dy = 0;
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let vx = 0;
  let vy = 0;

  const place = () => { el.style.transform = `translate(calc(-50% + ${dx}px), ${dy}px)`; };

  // Se va hacia donde se empujó: arriba o al lado
  const away = (toSide) => {
    clearTimeout(timer);
    if (reduced()) { el.remove(); return; }
    el.style.transition = `transform 0.22s ${EASE}, opacity 0.22s linear`;
    if (toSide) dx = Math.sign(dx || vx || 1) * (window.innerWidth * 0.6 + el.offsetWidth);
    else dy = -(el.offsetHeight * 2 + 40);
    place();
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 240);
  };

  el.addEventListener('pointerdown', (e) => {
    if (id !== null || (e.button !== undefined && e.button > 0)) return;
    e.preventDefault();  // que el ratón no arrastre la foto ni seleccione el texto
    id = e.pointerId;
    x0 = lastX = e.clientX;
    y0 = lastY = e.clientY;
    lastT = e.timeStamp;
    dx = dy = vx = vy = 0;
    clearTimeout(timer);
    try { el.setPointerCapture(id); } catch (err) { /* sin captura: sigue funcionando encima del saludo */ }
    // Deja la animación de entrada donde está y lo pone quieto y visible para moverlo
    el.style.animation = 'none';
    el.style.transition = 'none';
    el.style.opacity = '1';
    place();
  });

  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dt = e.timeStamp - lastT;
    if (dt > 0) { vx = (e.clientX - lastX) / dt; vy = (e.clientY - lastY) / dt; }
    lastX = e.clientX;
    lastY = e.clientY;
    lastT = e.timeStamp;
    dx = e.clientX - x0;
    const rawY = e.clientY - y0;
    dy = rawY < 0 ? rawY : rawY * 0.25;  // hacia abajo apenas se mueve, como una goma
    place();
  });

  const release = (e, cancelled) => {
    if (e.pointerId !== id) return;
    id = null;
    if (e.timeStamp - lastT > 100) vx = vy = 0;  // se paró antes de soltar: no cuenta como tirón
    const moved = Math.hypot(dx, dy);
    if (!cancelled && moved < 6) { away(false); return; }  // un toque también lo quita
    const side = Math.abs(dx) > AWAY_PX || (Math.abs(vx) > FLICK && Math.abs(dx) > 15);
    const up = -dy > AWAY_PX * 0.6 || (vy < -FLICK && dy < -10);
    if (!cancelled && (side || up)) { away(side && Math.abs(dx) >= -dy); return; }
    // Vuelve a su sitio y se va solo un poco después
    dx = dy = 0;
    el.style.transition = reduced() ? 'none' : `transform 0.28s ${EASE}`;
    place();
    timer = setTimeout(() => away(false), 1800);
  };
  el.addEventListener('pointerup', (e) => release(e, false));
  el.addEventListener('pointercancel', (e) => release(e, true));
  return el;
}
