// Informe de fallos para Samuel: si algo se rompe sin que nadie lo esperase (un error de
// programación en el móvil de su padre), queda apuntado como aviso. Viaja cifrado con los clientes
// por la sincronización y se lee con `node tools/datos.mjs avisos`. Su padre no ve nada distinto.
// Lo hacen las apps profesionales con servicios como Sentry; aquí, sin servicios de fuera.
import { VERSION } from './version.js';

const MAX_POR_SESION = 5;  // si algo falla en bucle, no se llena la lista
// Sin conexión o cancelado: no es un fallo de la app
const RUIDO = /Failed to fetch|NetworkError|Load failed|AbortError|The user aborted|ResizeObserver loop|^Script error\.?$/i;

export function falloInfo(message, err, origen, extra = {}) {
  const stack = err && err.stack ? String(err.stack).split('\n').slice(0, 8).join('\n') : '';
  return {
    tipo: 'fallo',
    mensaje: String(message || (err && err.message) || 'Fallo sin mensaje').slice(0, 300),
    detalles: { origen, version: VERSION, stack, ...extra },
  };
}

export function installFallos(addAviso, aparato) {
  let enviados = 0;
  const vistos = new Set();
  const report = (message, err, origen) => {
    // El mensaje del propio error, sin el «Uncaught» que añade el navegador
    const msg = String((err && err.message) || message || '').replace(/^Uncaught\s+/, '');
    if (RUIDO.test(msg) || RUIDO.test(String(err && err.name))) return;
    if (vistos.has(msg) || enviados >= MAX_POR_SESION) return;  // el mismo fallo, una vez por sesión
    vistos.add(msg);
    enviados += 1;
    try {
      addAviso(falloInfo(msg, err, origen, { pantalla: location.hash || '#/', navegador: navigator.userAgent.slice(0, 160) }), aparato());
    } catch (e) { /* el informe nunca debe romper nada */ }
  };
  window.addEventListener('error', (e) => report(e.message, e.error, 'error'));
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    report(r && r.message ? r.message : String(r), r instanceof Error ? r : null, 'promesa');
  });
}
