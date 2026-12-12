// Encontrar las coordenadas de una dirección.
// 1) CartoCiudad (IGN, oficial y muy bueno con direcciones españolas)
// 2) Nominatim (OpenStreetMap) como alternativa
// Calidad: 'exacta' (portal), 'calle' (solo la calle), 'pueblo' (centro del municipio)

import { inCAM, CAM_BOUNDS, geocodeTown, expandAddress, cleanCP } from './model.js';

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
  return { lat, lng, calidad, fuente: 'CartoCiudad', label, muni: r.muni || r.poblacion || '' };
}

export function parseNominatim(list) {
  const r = Array.isArray(list) ? list[0] : null;
  if (!r) return null;
  const lat = Number(r.lat);
  const lng = Number(r.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const t = String(r.addresstype || r.type || '').toLowerCase();
  let calidad = 'calle';
  if (r.type === 'house' || ['house', 'building', 'amenity', 'shop', 'office', 'craft', 'commercial', 'industrial', 'retail'].includes(t) || r.class === 'building' || r.class === 'shop' || r.class === 'amenity') calidad = 'exacta';
  else if (['city', 'town', 'village', 'municipality', 'suburb', 'quarter', 'neighbourhood', 'hamlet', 'postcode', 'county', 'state', 'administrative'].includes(t)) calidad = 'pueblo';
  return { lat, lng, calidad, fuente: 'OpenStreetMap', label: r.display_name || '' };
}

// ---------- Llamadas (solo navegador) ----------


// CartoCiudad solo responde en JSONP (código que se ejecuta). Para que ese código
// no pueda tocar los datos de la app, se pide desde una caja aislada (iframe con
// sandbox, sin acceso al origen de la app) que devuelve solo datos.
let frame = null;
let frameReady = null;
const pending = new Map();

function geoFrame() {
  if (frameReady) return frameReady;
  frameReady = new Promise((resolve, reject) => {
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    frame.title = 'Buscador de direcciones';
    frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden';
    const t = setTimeout(() => { frameReady = null; frame.remove(); reject(new Error('network')); }, 10000);
    const onMsg = (ev) => {
      if (!frame || ev.source !== frame.contentWindow || !ev.data) return;
      if (ev.data.type === 'geo-ready') { clearTimeout(t); resolve(frame); }
      if (ev.data.type === 'geo-result' && pending.has(ev.data.id)) {
        const p = pending.get(ev.data.id);
        pending.delete(ev.data.id);
        if (ev.data.error) p.reject(new Error(ev.data.error)); else p.resolve(ev.data.data);
      }
    };
    window.addEventListener('message', onMsg);
    frame.src = 'geo-frame.html';
    document.body.appendChild(frame);
  });
  return frameReady;
}

async function cartoRequest(query) {
  const f = await geoFrame();
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout')); } }, 12000);
    f.contentWindow.postMessage({ type: 'geo', id, q: query }, '*');
  });
}

export async function cartoCiudad(query) {
  const data = await cartoRequest(query);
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

// Busca a un cliente: primero la dirección completa; si no sale el portal, la calle sin
// número; y si tampoco, el centro de su pueblo (queda como ubicación aproximada).
export async function geocodeClient(c, deps = { cartoCiudad, nominatim }) {
  let town = geocodeTown(c);
  if (!town && c.cp) {
    // Sin población y con un código postal de fuera de la capital: el pueblo de ese código
    try { const r = await deps.cartoCiudad(cleanCP(c.cp)); if (r && r.muni) town = r.muni; } catch (e) { /* sigue */ }
  }
  if (!town) town = 'Madrid';
  const street = c.direccion ? expandAddress(c.direccion) : '';
  let best = null;
  if (street) {
    best = await geocodeText(`${street}, ${town}`, deps); // si no hay conexión, lanza 'offline'
    if (best && best.calidad === 'exacta') return best;
    const noNumber = street.replace(/\s+\d+[a-z]?\b.*$/i, '').trim();
    if (noNumber && noNumber !== street) {
      try { best = better(best, await geocodeText(`${noNumber}, ${town}`, deps)); } catch (e) { /* sigue */ }
    }
    if (best) return best;
  }
  try {
    const r = await deps.cartoCiudad(town);
    if (r && inCAM(r.lat, r.lng)) return { ...r, calidad: 'pueblo' };
  } catch (e) { if (!street) throw new Error('offline'); }
  return best;
}
