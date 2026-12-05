// Ubica en el mapa, uno a uno, los clientes que aún no tienen coordenadas.
import { state, save, emit } from './store.js';
import { geocodeClient } from './geocode.js';
import { touch, after, geocodeQuery, ADDRESS_KEYS } from './model.js';

function addressStamp(c) {
  if (!c.mod) return c.modificado || c.creado || '';
  let t = c.creado || '';
  for (const k of ADDRESS_KEYS) if ((c.mod[k] || '') > t) t = c.mod[k];
  return t;
}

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
      const query = geocodeQuery(cur);
      const r = await geocodeClient(cur);
      // Mientras se buscaba pudo cambiar la dirección, ponerse a mano o llegar del otro aparato
      const fresh = state.clients[c.id];
      if (!fresh || fresh.borrado || fresh.geo !== 'pendiente' || geocodeQuery(fresh) !== query) { geo.done++; continue; }
      if (fresh !== cur) { geo.done++; continue; }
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
      // La posición encontrada vale lo que la dirección de la que sale: un punto puesto
      // a mano después (en este u otro aparato) gana a la búsqueda automática
      touch(cur, ['loc'], after(addressStamp(cur)) || now);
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
  // Si alguno se saltó porque cambió mientras se buscaba, otra vuelta
  if (!geo.offline && pendingCount() && rounds < 3) { rounds++; setTimeout(runGeocoding, 1500); } else rounds = 0;
}
let rounds = 0;

// Reintenta cuando vuelve la conexión
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (pendingCount()) runGeocoding(); });
}
