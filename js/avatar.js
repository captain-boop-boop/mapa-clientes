// Caras de dibujo para los clientes, en el estilo plano de la caricatura de la
// entrada. Cada cliente tiene siempre la misma cara (sale de su id) y el sexo
// se deduce del nombre de la persona de contacto o del negocio.

import { inferSex } from './genero.js';

// Generador de números al azar repetible a partir de un texto
function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
function weighted(rnd, items) {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [v, w] of items) { if ((r -= w) < 0) return v; }
  return items[items.length - 1][0];
}

const INK = '#2a2421';
const SKIN = [['#f7d7bd', 3], ['#efc29d', 4], ['#dda37b', 3], ['#b97b55', 1], ['#8a5a3c', 1]];
const HAIR_H = [['#2b2220', 3], ['#4a3426', 3], ['#6b4b33', 2], ['#9a9a9a', 3], ['#d6d6d6', 2]];
const HAIR_M = [['#2b2220', 3], ['#4a3426', 3], ['#7a5236', 3], ['#b8864f', 2], ['#d9b26f', 2], ['#a3a3a3', 1]];
const BACK = ['#f8b195', '#f9c9b3', '#e7d3ea', '#cfe0ee', '#f6d0d6', '#dfe8d5'];
const SHIRT = ['#355c7d', '#6c5b7b', '#c06c84', '#f67280', '#4f7a5a', '#2f4858', '#8a6f5a'];

// Elige los rasgos de una cara
export function faceFor(c) {
  const id = String((c && c.id) || (c && c.nombre) || 'x');
  const rnd = seeded(id);
  let sex = inferSex(c);
  if (!sex) sex = rnd() < 0.5 ? 'h' : 'm';
  const f = {
    sex,
    skin: weighted(rnd, SKIN),
    back: pick(rnd, BACK),
    shirt: pick(rnd, SHIRT),
    glasses: rnd() < 0.3,
  };
  if (sex === 'h') {
    f.hair = weighted(rnd, HAIR_H);
    f.style = weighted(rnd, [['corto', 4], ['raya', 3], ['calvo', 3], ['rizado', 2], ['rapado', 2]]);
    f.beard = weighted(rnd, [['no', 5], ['barba', 3], ['bigote', 2], ['sombra', 2]]);
  } else {
    f.hair = weighted(rnd, HAIR_M);
    f.style = weighted(rnd, [['melena', 4], ['media', 3], ['moño', 2], ['rizos', 2], ['coleta', 2]]);
    f.earrings = rnd() < 0.35;
  }
  return f;
}

// Dibuja la cara en un cuadro de 40×40 (recortada en círculo). `uid` hace único el recorte.
export function faceSvg(f, uid) {
  const clip = `av${uid}`;
  const s = [];
  s.push(`<defs><clipPath id="${clip}"><circle cx="20" cy="20" r="20"/></clipPath></defs>`);
  s.push(`<g clip-path="url(#${clip})">`);
  s.push(`<rect width="40" height="40" fill="${f.back}"/>`);
  // Pelo de detrás (mujer)
  if (f.sex === 'm') {
    if (f.style === 'melena') s.push(`<path d="M9.5 18C9.5 9 14.5 6 20 6s10.5 3 10.5 12V31c-2.5 1.6-5.5 1.6-7-.5H16.5c-1.5 2.1-4.5 2.1-7 .5z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
    if (f.style === 'media') s.push(`<path d="M10 18C10 9.5 14.5 6.5 20 6.5S30 9.5 30 18v6.5c-1.8 1.2-3.8 1.2-5-.2H15c-1.2 1.4-3.2 1.4-5 .2z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
    if (f.style === 'rizos') s.push(`<g fill="${f.hair}" stroke="${INK}" stroke-width="1"><circle cx="11" cy="16" r="4"/><circle cx="29" cy="16" r="4"/><circle cx="10.5" cy="22.5" r="3.6"/><circle cx="29.5" cy="22.5" r="3.6"/><circle cx="12" cy="27.5" r="3.2"/><circle cx="28" cy="27.5" r="3.2"/></g>`);
    if (f.style === 'coleta') s.push(`<path d="M27 12c5 1 6.5 7 4.5 14-.6 2-2.2 2.5-3 1 .8-5 .5-9-1.5-11z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
  }
  // Hombros y cuello
  s.push(`<path d="M5 41c0-8 6.5-12 15-12s15 4 15 12z" fill="${f.shirt}" stroke="${INK}" stroke-width="1"/>`);
  s.push(`<path d="M16.6 24h6.8v6.2c-1 1.4-5.8 1.4-6.8 0z" fill="${f.skin}" stroke="${INK}" stroke-width="1"/>`);
  // Orejas y cabeza
  s.push(`<circle cx="11.7" cy="19" r="2" fill="${f.skin}" stroke="${INK}" stroke-width="1"/><circle cx="28.3" cy="19" r="2" fill="${f.skin}" stroke="${INK}" stroke-width="1"/>`);
  if (f.earrings) s.push(`<circle cx="11.6" cy="21.6" r="0.9" fill="#f8b195" stroke="${INK}" stroke-width="0.5"/><circle cx="28.4" cy="21.6" r="0.9" fill="#f8b195" stroke="${INK}" stroke-width="0.5"/>`);
  s.push(`<ellipse cx="20" cy="18.2" rx="8.4" ry="9.8" fill="${f.skin}" stroke="${INK}" stroke-width="1.1"/>`);
  // Barba (antes de la boca)
  if (f.beard === 'barba') s.push(`<path d="M11.8 18.5c.2 7.5 3.8 10.4 8.2 10.4s8-2.9 8.2-10.4c-1.2 4.2-3.6 5.6-8.2 5.6s-7-1.4-8.2-5.6z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
  if (f.beard === 'sombra') s.push(`<path d="M12.4 20c.8 5.6 3.6 7.6 7.6 7.6s6.8-2 7.6-7.6c-1.4 3-3.6 4-7.6 4s-6.2-1-7.6-4z" fill="${f.hair}" opacity="0.35"/>`);
  // Pelo de arriba
  if (f.sex === 'h') {
    if (f.style === 'corto') s.push(`<path d="M11.4 17.5C10.6 10 14.6 7.2 20 7.2s9.4 2.8 8.6 10.3c-1.2-3.6-3.4-5.3-8.6-5.3s-7.4 1.7-8.6 5.3z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
    if (f.style === 'raya') s.push(`<path d="M11.4 17.5C10.4 9.6 15 7 20.5 7.2c5.3.2 8.8 3 8.1 10.3-.9-3.2-2.6-4.8-5.6-5.4-2.7 1.6-6.6 1.5-9.6.6-1 1-1.6 2.6-2 4.8z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
    if (f.style === 'calvo') s.push(`<path d="M11.6 19.5c-.6-3 0-5.4 1.4-6.8.6 1.8.6 4 .2 6.2zM28.4 19.5c.6-3 0-5.4-1.4-6.8-.6 1.8-.6 4-.2 6.2z" fill="${f.hair}" stroke="${INK}" stroke-width="0.8"/>`);
    if (f.style === 'rapado') s.push(`<path d="M11.8 16.5C11.6 10.4 15 8.2 20 8.2s8.4 2.2 8.2 8.3c-1.4-2.6-3.8-3.8-8.2-3.8s-6.8 1.2-8.2 3.8z" fill="${f.hair}" opacity="0.8" stroke="${INK}" stroke-width="0.8"/>`);
    if (f.style === 'rizado') s.push(`<g fill="${f.hair}" stroke="${INK}" stroke-width="1"><circle cx="13.5" cy="12" r="3.2"/><circle cx="17.5" cy="9.4" r="3.4"/><circle cx="22.5" cy="9.4" r="3.4"/><circle cx="26.5" cy="12" r="3.2"/><circle cx="12" cy="15.6" r="2.4"/><circle cx="28" cy="15.6" r="2.4"/></g>`);
  } else {
    if (f.style === 'moño') s.push(`<circle cx="20" cy="6" r="3.8" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
    // Flequillo / parte de arriba
    s.push(`<path d="M11.4 18C10.6 10.2 14.6 7.4 20 7.4s9.4 2.8 8.6 10.6c-1.6-3.8-4.6-5.8-8.6-5.6-2.8.2-5 1.2-6.2 3-.9.6-1.7 1.4-2.4 2.6z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
  }
  // Cejas, ojos y boca
  const brow = f.sex === 'h' ? 1.4 : 1;
  s.push(`<path d="M15.2 15.6h3M21.8 15.6h3" stroke="${f.hair === '#d6d6d6' ? '#9a9a9a' : f.hair}" stroke-width="${brow}" stroke-linecap="round"/>`);
  s.push(`<circle cx="16.8" cy="18.4" r="1.15" fill="${INK}"/><circle cx="23.2" cy="18.4" r="1.15" fill="${INK}"/>`);
  if (f.glasses) s.push(`<g fill="none" stroke="${INK}" stroke-width="1.1"><circle cx="16.8" cy="18.4" r="2.8"/><circle cx="23.2" cy="18.4" r="2.8"/><path d="M19.6 18.2h0.8M14 18l-2.2-.6M26 18l2.2-.6"/></g>`);
  if (f.beard === 'bigote') s.push(`<path d="M16.8 22.4c1.2-1 2.2-1 3.2-.4 1-.6 2-.6 3.2.4-1.2.9-2.4.8-3.2.3-.8.5-2 .6-3.2-.3z" fill="${f.hair}" stroke="${INK}" stroke-width="0.6"/>`);
  const mouthColor = f.beard === 'barba' ? '#f2d4c0' : INK;
  s.push(`<path d="M17.2 23.4q2.8 2.4 5.6 0" fill="none" stroke="${mouthColor}" stroke-width="1.1" stroke-linecap="round"/>`);
  if (f.sex === 'm') s.push(`<circle cx="14.6" cy="21.4" r="1.3" fill="#f67280" opacity="0.28"/><circle cx="25.4" cy="21.4" r="1.3" fill="#f67280" opacity="0.28"/>`);
  s.push('</g>');
  return s.join('');
}

let counter = 0;
// Cara suelta (para la lista o la ficha), como <svg> listo para meter en la página
export function avatarSvgFor(c, size = 40) {
  const f = faceFor(c);
  counter += 1;
  return `<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true" focusable="false">${faceSvg(f, `x${counter}`)}<circle cx="20" cy="20" r="19.4" fill="none" stroke="#ffffff" stroke-width="1.2"/></svg>`;
}

// Pin del mapa con la cara dentro. color: el del pin; badge: 'check' | '?' | null
export function pinWithFace(c, { color = '#e2546a', badge = null } = {}) {
  const f = faceFor(c);
  counter += 1;
  const uid = `p${counter}`;
  const badges = {
    check: '<circle cx="35" cy="6.5" r="6" fill="#6c5b7b" stroke="#fff" stroke-width="1.6"/><path d="M32.2 6.6l2 2 3.6-4" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    '?': '<circle cx="35" cy="6.5" r="6" fill="#87929d" stroke="#fff" stroke-width="1.6"/><text x="35" y="10" text-anchor="middle" font-family="Atkinson, sans-serif" font-size="9" font-weight="700" fill="#fff">?</text>',
  };
  return `<svg viewBox="0 0 42 54" aria-hidden="true">`
    + `<path d="M21 2C11 2 3 10 3 20c0 12.6 18 31.6 18 31.6S39 32.6 39 20C39 10 31 2 21 2z" fill="${color}" stroke="#fff" stroke-width="2.2"/>`
    + `<g transform="translate(6.5 5.5) scale(0.725)">${faceSvg(f, uid)}</g>`
    + '<circle cx="21" cy="20" r="14.6" fill="none" stroke="#fff" stroke-width="1.4"/>'
    + (badge ? badges[badge] : '')
    + '</svg>';
}

// Elemento <span> con la cara (el SVG lo genera esta app: no lleva texto de clientes)
export function avatarEl(c, size = 44, extraClass = '') {
  const span = document.createElement('span');
  span.className = 'av' + (extraClass ? ' ' + extraClass : '');
  span.style.width = size + 'px';
  span.style.height = size + 'px';
  span.innerHTML = avatarSvgFor(c, size);
  return span;
}
