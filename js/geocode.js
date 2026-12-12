// Encontrar las coordenadas de una dirección.
// 1) CartoCiudad (IGN, oficial y muy bueno con direcciones españolas)
// 2) Nominatim (OpenStreetMap) como alternativa
// Calidad: 'exacta' (portal), 'calle' (solo la calle), 'pueblo' (centro del municipio)

import { inCAM, CAM_BOUNDS, geocodeTown, expandAddress, cleanCP, norm } from './model.js';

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
  return { lat, lng, calidad, fuente: 'CartoCiudad', label, muni: r.muni || r.poblacion || '', street: r.address || '' };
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
  const a = r.address || {};
  return { lat, lng, calidad, fuente: 'OpenStreetMap', label: r.display_name || '', muni: a.city || a.town || a.village || a.municipality || '', street: a.road || a.pedestrian || '' };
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
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&countrycodes=es&accept-language=es'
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
export async function geocodeText(query, deps = { cartoCiudad, nominatim }, accept = () => true) {
  let best = null;
  let errors = 0;
  try {
    const r = await deps.cartoCiudad(query);
    if (r && inCAM(r.lat, r.lng) && accept(r)) best = r;
  } catch (e) { errors++; }
  if (best && best.calidad === 'exacta') return best;
  try {
    const r = await deps.nominatim(query);
    if (r && inCAM(r.lat, r.lng) && accept(r)) best = better(best, r);
  } catch (e) { errors++; }
  if (!best && errors === 2) throw new Error('offline');
  return best;
}

// ¿Lo encontrado es lo que se buscaba? A veces el buscador devuelve otra calle con un nombre
// parecido o la misma calle en otro pueblo («CAPITAN HAYA 9» → «Capitán Blanco Argibay 9»,
// «Galileo 104, Madrid» → Arroyomolinos). Mejor una ubicación aproximada que una equivocada.
const STOP = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'calle', 'avenida', 'plaza', 'paseo',
  'carretera', 'camino', 'ronda', 'travesia', 'glorieta', 'via', 'cl', 'av', 'avda', 'pz', 'ps', 'cr', 'c']);
const words = (s) => norm(String(s || '').replace(/\d+/g, ' ')).split(' ').filter((t) => t && !STOP.has(t));
function lev1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}
const close = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (lev1(a, b) || a.startsWith(b) || b.startsWith(a)));
export function sameStreet(wanted, found) {
  const q = words(wanted);
  const f = words(found);
  if (!q.length || !f.length) return true;
  const qa = q.filter((t) => f.some((x) => close(t, x))).length / q.length;
  const fa = f.filter((t) => q.some((x) => close(t, x))).length / f.length;
  return qa >= 0.67 && fa >= 0.5; // «Capitán Haya» no es «Capitán de la Gándara»
}
const townKey = (t) => norm(String(t || '').split(',').pop());
export function sameTown(wanted, found) {
  return !wanted || !found || townKey(wanted) === townKey(found);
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
  const noNumber = street.replace(/\s+\d+[a-z]?\b.*$/i, '').trim();
  const accept = (r) => sameTown(town, r.muni) && (r.calidad === 'pueblo' || !r.street || sameStreet(noNumber, r.street));
  let best = null;
  if (street) {
    best = await geocodeText(`${street}, ${town}`, deps, accept); // si no hay conexión, lanza 'offline'
    if (best && best.calidad === 'exacta') return best;
    if (noNumber && noNumber !== street) {
      try { best = better(best, await geocodeText(`${noNumber}, ${town}`, deps, accept)); } catch (e) { /* sigue */ }
    }
    if (best && best.calidad !== 'pueblo') return best;
  }
  try {
    const r = await deps.cartoCiudad(town);
    if (r && inCAM(r.lat, r.lng)) return { ...r, calidad: 'pueblo' };
  } catch (e) { if (!street) throw new Error('offline'); }
  return best;
}
