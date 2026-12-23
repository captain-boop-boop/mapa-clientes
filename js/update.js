// Versiones nuevas de la app. Se bajan solas por detrás y valen la próxima vez que se abre (ver
// tools/sw.template.js). Si se instala una con la app abierta, Ajustes enseña «Actualizar ahora».
let ready = false;
const listeners = new Set();
export const updateReady = () => ready;
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }

const CADA = 3600000; // con la app abierta días seguidos, mira si hay versión nueva una vez por hora

export function watchUpdates() {
  const sw = navigator.serviceWorker;
  const had = !!sw.controller; // la primera instalación no es una actualización
  sw.addEventListener('controllerchange', () => {
    if (!had || ready) return;
    ready = true;
    for (const f of listeners) f();
  });
  let last = Date.now();
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < CADA) return;
      last = Date.now();
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}
