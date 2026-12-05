// Ubica en el mapa, uno a uno, los clientes que aún no tienen coordenadas.
import { state, save, emit } from './store.js';
import { geocodeClient } from './geocode.js';
import { touch } from './model.js';

export const geo = { running: false, total: 0, done: 0, found: 0, approx: 0, failed: 0, offline: false };

function pending() {
  return Object.values(state.clients).filter((c) => !c.borrado && c.geo === 'pendiente');
}

export function pendingCount() { return pending().length; }

export async function runGeocoding() {
  if (geo.running) return;
  const list = pending();
  if (!list.length) return;
  Object.assign(geo, { running: true, total: list.length, done: 0, found: 0, approx: 0, failed: 0, offline: false });
  emit('geo');
  for (const c of list) {
    const cur = state.clients[c.id];
    if (!cur || cur.borrado || cur.geo !== 'pendiente') { geo.done++; continue; }
    try {
      const r = await geocodeClient(cur);
      const now = new Date().toISOString();
      if (r) {
        cur.lat = r.lat;
        cur.lng = r.lng;
        cur.geo = r.calidad;
        cur.geoLabel = r.label;
        if (r.calidad === 'exacta') geo.found++; else geo.approx++;
      } else {
        cur.geo = 'fallo';
        geo.failed++;
      }
      cur.geoFecha = now;
      touch(cur, ['loc'], now);
    } catch (e) {
      // Sin conexión: se deja pendiente y se reintenta más tarde
      geo.offline = true;
      break;
    }
    geo.done++;
    save('geo-progress');
  }
  geo.running = false;
  save('geo');
}

// Reintenta cuando vuelve la conexión
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (pendingCount()) runGeocoding(); });
}
