// Encontrar las coordenadas de una dirección.
// 1) CartoCiudad (IGN, oficial y muy bueno con direcciones españolas)
// 2) Nominatim (OpenStreetMap) como alternativa
// Calidad: 'exacta' (portal), 'calle' (solo la calle), 'pueblo' (centro del municipio)

import { inCAM, geocodeQuery, CAM_BOUNDS } from './model.js';

const RANK = { exacta: 3, calle: 2, pueblo: 1 };

export function parseCartoCiudad(r) {
  if (!r || typeof r !== 'object') return null;
  const lat = Number(r.lat);
  const lng = Number(r.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const type = String(r.type || '').toLowerCase();
  let calidad = 'calle';
  if (type === 'portal' || type === 'expendeduria' || type === 'punto_recarga_electrica') calidad = 'exacta';
  else if (['municipio', 'poblacion', 'codpost', 'provincia', 'comunidad autonoma'].includes(type)) calidad = 'pueblo';
  const via = [r.tip_via, r.address, r.portalNumber].filter((x) => x !== null && x !== undefined && x !== '').join(' ');
  const label = [via, r.postalCode, r.muni || r.poblacion].filter(Boolean).join(', ');
  return { lat, lng, calidad, fuente: 'CartoCiudad', label };
}

export function parseNominatim(list) {
  const r = Array.isArray(list) ? list[0] : null;
  if (!r) return null;
  const lat = Number(r.lat);
  const lng = Number(r.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const t = String(r.addresstype || r.type || '').toLowerCase();
  let calidad = 'calle';
  if (['house', 'building', 'amenity', 'shop', 'office', 'craft', 'commercial', 'industrial', 'retail'].includes(t) || r.class === 'building' || r.class === 'shop' || r.class === 'amenity') calidad = 'exacta';
  else if (['city', 'town', 'village', 'municipality', 'suburb', 'quarter', 'neighbourhood', 'hamlet', 'postcode', 'county', 'state', 'administrative'].includes(t)) calidad = 'pueblo';
  return { lat, lng, calidad, fuente: 'OpenStreetMap', label: r.display_name || '' };
}

// ---------- Llamadas (solo navegador) ----------

let jsonpBusy = Promise.resolve();

function jsonpOnce(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const name = 'cc_cb_' + Math.random().toString(36).slice(2);
    const script = document.createElement('script');
    let done = false;
    const prevCallback = window.callback;
    const cleanup = () => {
      done = true;
      // Si la respuesta llega tarde, que no dé error
      window[name] = () => {};
      window.callback = prevCallback;
      script.remove();
      clearTimeout(timer);
    };
    const handler = (data) => { if (!done) { cleanup(); resolve(data); } };
    window[name] = handler;
    // Por si el servidor ignora el parámetro y usa siempre "callback"
    window.callback = handler;
    const timer = setTimeout(() => { if (!done) { cleanup(); reject(new Error('timeout')); } }, timeoutMs);
    script.onerror = () => { if (!done) { cleanup(); reject(new Error('network')); } };
    script.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + name;
    document.head.appendChild(script);
  });
}

// Las peticiones JSONP van de una en una (comparten window.callback)
function jsonp(url, timeoutMs = 8000) {
  const p = jsonpBusy.then(() => jsonpOnce(url, timeoutMs));
  jsonpBusy = p.catch(() => {});
  return p;
}

export async function cartoCiudad(query) {
  const url = 'https://www.cartociudad.es/geocoder/api/geocoder/findJsonp?q=' + encodeURIComponent(query);
  const data = await jsonp(url);
  return parseCartoCiudad(data);
}

let lastNominatim = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function nominatim(query) {
  // Norma de uso: como mucho una petición por segundo
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastNominatim = Date.now();
  const b = CAM_BOUNDS;
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=es&accept-language=es'
    + `&viewbox=${b.west},${b.north},${b.east},${b.south}&bounded=1&q=` + encodeURIComponent(query);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parseNominatim(await res.json());
  } finally {
    clearTimeout(t);
  }
}

function better(a, b) {
  if (!a) return b;
  if (!b) return a;
  return (RANK[b.calidad] || 0) > (RANK[a.calidad] || 0) ? b : a;
}

/**
 * Busca una dirección de texto libre. Devuelve el mejor resultado dentro
 * de la Comunidad de Madrid o null. Lanza 'offline' si no hay conexión.
 */
export async function geocodeText(query, deps = { cartoCiudad, nominatim }) {
  let best = null;
  let errors = 0;
  try {
    const r = await deps.cartoCiudad(query);
    if (r && inCAM(r.lat, r.lng)) best = r;
  } catch (e) { errors++; }
  if (best && best.calidad === 'exacta') return best;
  try {
    const r = await deps.nominatim(query);
    if (r && inCAM(r.lat, r.lng)) best = better(best, r);
  } catch (e) { errors++; }
  if (!best && errors === 2) throw new Error('offline');
  return best;
}

export function geocodeClient(c, deps) {
  return geocodeText(geocodeQuery(c), deps);
}
