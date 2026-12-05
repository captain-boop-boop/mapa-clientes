// Caras de dibujo para los clientes, en el estilo plano de la caricatura de la
// entrada. Cada cliente tiene siempre la misma cara (sale de su id); el sexo se
// deduce del nombre y la ropa a veces del tipo de negocio (delantal en un bar,
// bata en una farmacia o una ferretería, mono en un taller).

import { inferSex } from './genero.js';
import { norm } from './model.js';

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
// items: { valor: peso }
function wpick(rnd, items) {
  const entries = Object.entries(items).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [v, w] of entries) { if ((r -= w) < 0) return v; }
  return entries[entries.length - 1][0];
}

const INK = '#2a2421';
// Tonos de piel y de pelo habituales por aquí
const SKIN = { '#f6d6bf': 3, '#f0c8a8': 5, '#e6b892': 4, '#d9a681': 1.2 };
const HAIR = { black: '#221a17', dark: '#3b2a22', brown: '#5a3d2b', light: '#80603f', blonde: '#c9a46a', henna: '#7a3426', grey: '#9b9997', white: '#dcdad6', salt: '#6f6a66' };
const BACK = ['#f8b195', '#f9c9b3', '#e7d3ea', '#cfe0ee', '#f6d0d6', '#dfe8d5', '#f3e2c4'];
// Ropa de diario: nada de traje
const CLOTH = ['#d6a243', '#7b8450', '#5e7fa3', '#8e3d4c', '#9aa2aa', '#ef7d74', '#e9dfcc', '#3f6a50', '#2f4a66', '#3e8a8a', '#9c88b5', '#6b4e3d', '#c0575a'];
const APRON = ['#f2efe9', '#2f5a46', '#8e3d4c', '#36506e', '#262a2e'];
const SHIRT_LIGHT = ['#f2efe9', '#dfe9f2', '#efe3d0', '#e8e8e8'];

// Pistas del tipo de negocio en el nombre
function trade(c) {
  const n = norm([c && c.nombre, c && c.observaciones].filter(Boolean).join(' '));
  if (/\b(taller|talleres|mecanic|neumatic|chapa|recambio)/.test(n)) return 'taller';
  if (/\b(farmacia|optica|clinica|dental|veterinari|laboratorio|ortopedia)/.test(n)) return 'bata-blanca';
  if (/\b(ferreteria|drogueria|electrodomestic|bricolaje|suministro|cerrajer)/.test(n)) return 'bata-gris';
  if (/\b(panaderia|pasteleria|horno|carniceria|pescaderia|charcuteria|fruteria|bar|cafeteria|restaurante|asador|bodega|churreria|meson|taberna|cerveceria|heladeria|polleria)/.test(n)) return 'delantal';
  return null;
}

// Elige los rasgos de una cara
export function faceFor(c) {
  const id = String((c && c.id) || (c && c.nombre) || 'x');
  const rnd = seeded(id);
  let sex = inferSex(c);
  const coin = rnd();
  if (!sex) sex = coin < 0.5 ? 'h' : 'm';
  const age = wpick(rnd, { joven: 2, medio: 4, mayor: 2.5 });
  const f = { sex, age, skin: wpick(rnd, SKIN), back: pick(rnd, BACK) };

  // Pelo
  if (age === 'mayor') f.hair = HAIR[wpick(rnd, sex === 'h' ? { grey: 4, white: 3, salt: 2, dark: 1 } : { grey: 2, white: 2, henna: 2, blonde: 1.5, brown: 1.5, dark: 1 })];
  else if (age === 'medio') f.hair = HAIR[wpick(rnd, sex === 'h' ? { black: 2, dark: 4, brown: 3, salt: 2, light: 1 } : { black: 1.5, dark: 3, brown: 3, light: 2, blonde: 1.5, henna: 1 })];
  else f.hair = HAIR[wpick(rnd, sex === 'h' ? { black: 3, dark: 4, brown: 3, light: 1.5 } : { black: 2, dark: 3, brown: 3, light: 2, blonde: 1.5 })];

  if (sex === 'h') {
    f.style = wpick(rnd, age === 'mayor'
      ? { calvo: 4, entradas: 3, atras: 3, corto: 2, raya: 1 }
      : age === 'medio'
        ? { corto: 3, entradas: 2, raya: 2, rapado: 2, atras: 1.5, calvo: 1.5, rizado: 1, flequillo: 1 }
        : { corto: 2, tupe: 3, flequillo: 2.5, rapado: 2, rizado: 1.5, raya: 1 });
    f.beard = wpick(rnd, age === 'mayor' ? { no: 4, bigote: 3, barba: 2, perilla: 1 } : { no: 4, barba: 2.5, sombra: 2.5, bigote: 1, perilla: 1 });
    f.cap = age !== 'mayor' && rnd() < 0.09;
  } else {
    f.style = wpick(rnd, age === 'mayor'
      ? { permanente: 4, corto: 3, media: 2, recogido: 2, mono: 1 }
      : age === 'medio'
        ? { media: 3, melena: 2, flequillo: 2, corto: 2, coleta: 1.5, rizos: 1.5, recogido: 1.5, mono: 1 }
        : { melena: 3, coleta: 3, mono: 2, flequillo: 2, rizos: 1.5, media: 1 });
    f.earrings = rnd() < (age === 'mayor' ? 0.55 : 0.4);
  }
  f.glasses = rnd() < (age === 'mayor' ? 0.4 : age === 'medio' ? 0.2 : 0.1) ? wpick(rnd, { redondas: 1, cuadradas: 1 }) : null;
  f.mouth = wpick(rnd, { sonrisa: 4, abierta: 2, leve: 2 });
  f.brow = wpick(rnd, { fina: 1, normal: 2, gruesa: sex === 'h' ? 2 : 0.5 });

  // Ropa
  const t = trade(c);
  const usual = age === 'mayor'
    ? { polo: 3, cuadros: 2, pico: 2, chaleco: sex === 'h' ? 2 : 0, rebeca: sex === 'm' ? 3 : 0, cuello: 1.5, camiseta: 1 }
    : age === 'medio'
      ? { camiseta: 3, polo: 2.5, cuadros: 2, pico: 2, sudadera: 1, rayas: 1.5, cuello: 1, rebeca: sex === 'm' ? 1 : 0 }
      : { camiseta: 3, sudadera: 3, rayas: 2, cuadros: 1.5, polo: 1, pico: 1 };
  let top = wpick(rnd, usual);
  const r2 = rnd();
  if (t === 'taller' && r2 < 0.65) top = 'mono';
  else if (t === 'delantal' && r2 < 0.55) top = 'delantal';
  else if (t === 'bata-blanca' && r2 < 0.6) top = 'bata';
  else if (t === 'bata-gris' && r2 < 0.45) top = 'bata';
  f.top = top;
  f.cloth = pick(rnd, CLOTH);
  f.under = pick(rnd, CLOTH);
  f.light = pick(rnd, SHIRT_LIGHT);
  f.apron = pick(rnd, APRON);
  if (top === 'mono') f.cloth = pick(rnd, ['#4f6c8c', '#2f4a66', '#5c6670', '#3d5a4a']);
  if (top === 'bata') f.cloth = t === 'bata-gris' ? pick(rnd, ['#8f99a3', '#4f6c8c', '#6f7d6a']) : '#f4f4f2';
  if (f.under === f.cloth) f.under = '#e9dfcc';
  return f;
}

const darker = (hex, k = 0.78) => '#' + hex.slice(1).match(/../g).map((x) => Math.round(parseInt(x, 16) * k).toString(16).padStart(2, '0')).join('');
const SHOULDERS = 'M5 41c0-8 6.5-12 15-12s15 4 15 12z';
const line = (d, w = 1, extra = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;

function clothes(f, id) {
  const s = [];
  const body = (fill) => `<path d="${SHOULDERS}" fill="${fill}" stroke="${INK}" stroke-width="1"/>`;
  const neckSkin = () => `<path d="M16.6 24h6.8v6.2c-1 1.4-5.8 1.4-6.8 0z" fill="${f.skin}" stroke="${INK}" stroke-width="1"/>`;
  const collar = (fill) => `<path d="M16.3 29.3l-2.4 3 3.9 1.3 2.2-2.6zM23.7 29.3l2.4 3-3.9 1.3-2.2-2.6z" fill="${fill}" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`;
  switch (f.top) {
    case 'sudadera':
      s.push(body(f.cloth));
      s.push(`<path d="M12.6 31.8c.4-3.8 3.6-5.6 7.4-5.6s7 1.8 7.4 5.6c-2.2 1.3-4.6 1.9-7.4 1.9s-5.2-.6-7.4-1.9z" fill="${darker(f.cloth)}" stroke="${INK}" stroke-width="0.9"/>`);
      s.push(neckSkin());
      s.push(line('M18.3 32.4l-.4 4.2M21.7 32.4l.4 4.2', 0.8));
      s.push(`<circle cx="17.9" cy="36.9" r="0.6" fill="${INK}"/><circle cx="22.1" cy="36.9" r="0.6" fill="${INK}"/>`);
      break;
    case 'cuello':
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(`<path d="M16.1 26.6h7.8v4.6c-1.6 1.2-6.2 1.2-7.8 0z" fill="${f.cloth}" stroke="${INK}" stroke-width="0.9"/>`);
      s.push(line('M16.3 28.2h7.4M16.3 29.7h7.4', 0.5, 'opacity="0.5"'));
      break;
    case 'pico':
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(`<path d="M16.4 29.4L20 35.2l3.6-5.8" fill="${f.skin}" stroke="${INK}" stroke-width="0.9" stroke-linejoin="round"/>`);
      s.push(`<path d="M17.4 29.9q2.6 1.6 5.2 0L20 34.3z" fill="${f.under}" stroke="${INK}" stroke-width="0.6" stroke-linejoin="round"/>`);
      break;
    case 'polo':
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(collar(f.cloth));
      s.push(line('M20 31.4v3.8', 0.8));
      s.push(`<circle cx="20.9" cy="32.4" r="0.45" fill="${INK}"/><circle cx="20.9" cy="34.2" r="0.45" fill="${INK}"/>`);
      break;
    case 'cuadros': {
      const p = `ck${id}`;
      s.push(`<defs><pattern id="${p}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="${f.cloth}"/><rect width="1.6" height="4" fill="${darker(f.cloth, 0.72)}" opacity="0.55"/><rect width="4" height="1.6" fill="${darker(f.cloth, 0.72)}" opacity="0.55"/><rect x="2.6" width="0.4" height="4" fill="#fff" opacity="0.35"/></pattern></defs>`);
      s.push(`<path d="${SHOULDERS}" fill="url(#${p})" stroke="${INK}" stroke-width="1"/>`);
      s.push(neckSkin());
      s.push(collar(f.cloth));
      s.push(line('M20 31.2v9.8', 0.7));
      break;
    }
    case 'rayas': {
      const p = `st${id}`;
      s.push(`<defs><pattern id="${p}" width="4" height="3.2" patternUnits="userSpaceOnUse"><rect width="4" height="3.2" fill="#f2efe9"/><rect y="1.6" width="4" height="1.6" fill="${f.cloth}"/></pattern></defs>`);
      s.push(`<path d="${SHOULDERS}" fill="url(#${p})" stroke="${INK}" stroke-width="1"/>`);
      s.push(neckSkin());
      s.push(line('M15.8 29.7q4.2 2.6 8.4 0', 0.9));
      break;
    }
    case 'delantal':
      s.push(body(f.under));
      s.push(neckSkin());
      s.push(line('M15.8 29.7q4.2 2.6 8.4 0', 0.9));
      s.push(`<path d="M14.4 41V33.2c1.6-.6 9.6-.6 11.2 0V41z" fill="${f.apron}" stroke="${INK}" stroke-width="0.9"/>`);
      s.push(`<path d="M15 33.4L16.9 29.6M25 33.4l-1.9-3.8" stroke="${f.apron}" stroke-width="1.5" stroke-linecap="round"/>`);
      s.push(line('M15 33.4L16.9 29.6M25 33.4l-1.9-3.8', 0.5, 'opacity="0.6"'));
      s.push(line('M17.6 36.4h4.8', 0.6, 'opacity="0.55"'));
      break;
    case 'chaleco':
      s.push(body(f.light));
      s.push(neckSkin());
      s.push(collar(f.light));
      s.push(`<path d="M5 41c0-7.4 4.6-11 10.4-11.9L20 38v3zM35 41c0-7.4-4.6-11-10.4-11.9L20 38v3z" fill="${f.cloth}" stroke="${INK}" stroke-width="0.9" stroke-linejoin="round"/>`);
      s.push(`<circle cx="21.2" cy="38.9" r="0.5" fill="${INK}"/>`);
      break;
    case 'rebeca':
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(`<path d="M16.3 29.4L20 36.6l3.7-7.2q-3.7 1.8-7.4 0z" fill="${f.light}" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`);
      s.push(line('M20 36.6V41', 0.7));
      s.push(`<circle cx="21.1" cy="38.1" r="0.5" fill="${INK}"/><circle cx="21.1" cy="40" r="0.5" fill="${INK}"/>`);
      break;
    case 'bata':
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(`<path d="M16.6 29.4L20 35.6l3.4-6.2q-3.4 1.6-6.8 0z" fill="${f.under === '#e9dfcc' ? '#5e7fa3' : f.under}" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`);
      s.push(line('M16.6 29.4l-1.4 3.4 2.6 1.2M23.4 29.4l1.4 3.4-2.6 1.2M20 35.6V41', 0.75));
      s.push(line('M25.6 36.2h3.4', 0.7));
      if (f.cloth === '#f4f4f2') s.push('<path d="M26.6 36.1v-1.6" stroke="#2f4a66" stroke-width="0.9" stroke-linecap="round"/>');
      break;
    case 'mono':
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(collar(darker(f.cloth, 0.9)));
      s.push(line('M20 31.2v9.8', 0.8));
      s.push(`<path d="M24.4 34.6h3.6v2.6h-3.6z" fill="${darker(f.cloth, 0.88)}" stroke="${INK}" stroke-width="0.6"/>`);
      break;
    default: // camiseta
      s.push(body(f.cloth));
      s.push(neckSkin());
      s.push(line('M15.8 29.7q4.2 2.6 8.4 0', 0.9));
  }
  return s.join('');
}

// Dibuja la cara en un cuadro de 40×40 (recortada en círculo). `uid` hace únicos los recortes.
export function faceSvg(f, uid) {
  const clip = `av${uid}`;
  const s = [];
  const hairStroke = `stroke="${INK}" stroke-width="1"`;
  s.push(`<defs><clipPath id="${clip}"><circle cx="20" cy="20" r="20"/></clipPath></defs>`);
  s.push(`<g clip-path="url(#${clip})">`);
  s.push(`<rect width="40" height="40" fill="${f.back}"/>`);
  // Pelo de detrás
  if (f.sex === 'm') {
    if (f.style === 'melena') s.push(`<path d="M9.5 18C9.5 9 14.5 6 20 6s10.5 3 10.5 12V31c-2.5 1.6-5.5 1.6-7-.5H16.5c-1.5 2.1-4.5 2.1-7 .5z" fill="${f.hair}" ${hairStroke}/>`);
    if (f.style === 'media' || f.style === 'flequillo') s.push(`<path d="M10 18C10 9.5 14.5 6.5 20 6.5S30 9.5 30 18v6.5c-1.8 1.2-3.8 1.2-5-.2H15c-1.2 1.4-3.2 1.4-5 .2z" fill="${f.hair}" ${hairStroke}/>`);
    if (f.style === 'rizos') s.push(`<g fill="${f.hair}" ${hairStroke}><circle cx="11" cy="16" r="4"/><circle cx="29" cy="16" r="4"/><circle cx="10.5" cy="22.5" r="3.6"/><circle cx="29.5" cy="22.5" r="3.6"/><circle cx="12" cy="27.5" r="3.2"/><circle cx="28" cy="27.5" r="3.2"/></g>`);
    if (f.style === 'coleta') s.push(`<path d="M27 12c5 1 6.5 7 4.5 14-.6 2-2.2 2.5-3 1 .8-5 .5-9-1.5-11z" fill="${f.hair}" ${hairStroke}/>`);
    if (f.style === 'recogido') s.push(`<circle cx="29.2" cy="22.8" r="3.2" fill="${f.hair}" ${hairStroke}/>`);
    if (f.style === 'permanente') s.push(`<g fill="${f.hair}" ${hairStroke}><circle cx="11.2" cy="15.6" r="3"/><circle cx="28.8" cy="15.6" r="3"/><circle cx="10.8" cy="20.2" r="2.6"/><circle cx="29.2" cy="20.2" r="2.6"/></g>`);
  }
  s.push(clothes(f, uid));
  // Orejas y cabeza
  s.push(`<circle cx="11.7" cy="19" r="2" fill="${f.skin}" stroke="${INK}" stroke-width="1"/><circle cx="28.3" cy="19" r="2" fill="${f.skin}" stroke="${INK}" stroke-width="1"/>`);
  if (f.earrings) s.push(`<circle cx="11.6" cy="21.6" r="0.9" fill="#e8c46a" stroke="${INK}" stroke-width="0.5"/><circle cx="28.4" cy="21.6" r="0.9" fill="#e8c46a" stroke="${INK}" stroke-width="0.5"/>`);
  s.push(`<ellipse cx="20" cy="18.2" rx="8.4" ry="9.8" fill="${f.skin}" stroke="${INK}" stroke-width="1.1"/>`);
  // Arrugas de la edad
  if (f.age === 'mayor' && !f.glasses) s.push(line('M13.4 18l-.8.4M13.4 19.1l-.8.1M26.6 18l.8.4M26.6 19.1l.8.1', 0.5, 'opacity="0.35"'));
  if (f.age === 'mayor') s.push(line('M17.2 12.6q2.8-.7 5.6 0', 0.5, 'opacity="0.3"'));
  // Barba (antes de la boca)
  if (f.beard === 'barba') s.push(`<path d="M11.8 18.5c.2 7.5 3.8 10.4 8.2 10.4s8-2.9 8.2-10.4c-1.2 4.2-3.6 5.6-8.2 5.6s-7-1.4-8.2-5.6z" fill="${f.hair}" stroke="${INK}" stroke-width="1"/>`);
  if (f.beard === 'sombra') s.push(`<path d="M12.4 20c.8 5.6 3.6 7.6 7.6 7.6s6.8-2 7.6-7.6c-1.4 3-3.6 4-7.6 4s-6.2-1-7.6-4z" fill="${f.hair}" opacity="0.35"/>`);
  if (f.beard === 'perilla') s.push(`<path d="M17.8 25.2c.4 1.8 1.2 2.6 2.2 2.6s1.8-.8 2.2-2.6c-1.4.5-3 .5-4.4 0z" fill="${f.hair}" stroke="${INK}" stroke-width="0.7"/>`);
  // Pelo de arriba
  if (f.sex === 'h') {
    const top = {
      corto: 'M11.4 17.5C10.6 10 14.6 7.2 20 7.2s9.4 2.8 8.6 10.3c-1.2-3.6-3.4-5.3-8.6-5.3s-7.4 1.7-8.6 5.3z',
      raya: 'M11.4 17.5C10.4 9.6 15 7 20.5 7.2c5.3.2 8.8 3 8.1 10.3-.9-3.2-2.6-4.8-5.6-5.4-2.7 1.6-6.6 1.5-9.6.6-1 1-1.6 2.6-2 4.8z',
      atras: 'M11.6 17.2C11 10 14.8 7.4 20 7.4s9 2.6 8.4 9.8c-1.4-3.8-4-4.6-8.4-4.6s-7 .8-8.4 4.6z',
      entradas: 'M11.5 17.6c-.8-6 2.2-9.6 5.6-10.2 1.2 1.8 1.6 2.6 2.9 2.6s1.7-.8 2.9-2.6c3.4.6 6.4 4.2 5.6 10.2-1-3-2.6-4.6-4.6-5.2-1.3 1-2.6 1.4-3.9 1.4s-2.6-.4-3.9-1.4c-2 .6-3.6 2.2-4.6 5.2z',
      tupe: 'M11.4 17.5C10.2 10.8 13.2 6.6 18.2 5.6c4-.8 8.4.4 9.8 3.6 1 2.4 1 5.2.6 8.3-1.2-3.4-3.6-5-7.8-5.2-3.4-.2-6.4 1.2-9.4 5.2z',
      flequillo: 'M11.4 17C10.8 10 14.6 7.2 20 7.2s9.2 2.8 8.6 9.8c-.6-1.6-1.4-2.6-2.4-3.2l-1 1.8-1.4-2-1.4 2-1.4-2-1.4 2-1.4-2-1.4 1.8-1-1.8c-1.4.6-2.4 1.8-3.2 3.4z',
      rapado: 'M11.8 16.5C11.6 10.4 15 8.2 20 8.2s8.4 2.2 8.2 8.3c-1.4-2.6-3.8-3.8-8.2-3.8s-6.8 1.2-8.2 3.8z',
    }[f.style];
    if (f.style === 'calvo') s.push(`<path d="M11.6 19.5c-.6-3 0-5.4 1.4-6.8.6 1.8.6 4 .2 6.2zM28.4 19.5c.6-3 0-5.4-1.4-6.8-.6 1.8-.6 4-.2 6.2z" fill="${f.hair}" stroke="${INK}" stroke-width="0.8"/>`);
    else if (f.style === 'rizado') s.push(`<g fill="${f.hair}" ${hairStroke}><circle cx="13.5" cy="12" r="3.2"/><circle cx="17.5" cy="9.4" r="3.4"/><circle cx="22.5" cy="9.4" r="3.4"/><circle cx="26.5" cy="12" r="3.2"/><circle cx="12" cy="15.6" r="2.4"/><circle cx="28" cy="15.6" r="2.4"/></g>`);
    else if (top) s.push(`<path d="${top}" fill="${f.hair}" ${hairStroke}${f.style === 'rapado' ? ' opacity="0.85"' : ''}/>`);
    if (f.style === 'atras') s.push(line('M16.4 9.6q3.6-1 7.2 0M15.6 11.2q4.4-1 8.8 0', 0.5, 'opacity="0.45"'));
    if (f.cap) {
      s.push(`<path d="M11.2 15.4C11 9.4 14.8 6.8 20 6.8s9 2.6 8.8 8.6z" fill="${f.under}" stroke="${INK}" stroke-width="1"/>`);
      s.push(`<path d="M11 15.2c3.4-1.6 14.6-1.6 18 0 .4 1.4-.3 2-1.2 1.8-4.8-1-10.8-1-15.6 0-.9.2-1.6-.4-1.2-1.8z" fill="${darker(f.under, 0.8)}" stroke="${INK}" stroke-width="0.9"/>`);
    }
  } else {
    if (f.style === 'mono') s.push(`<circle cx="20" cy="6" r="3.8" fill="${f.hair}" ${hairStroke}/>`);
    if (f.style === 'flequillo') s.push(`<path d="M11.4 17.6C10.6 10 14.6 7.2 20 7.2s9.4 2.8 8.6 10.4c-.3-1.2-.7-2.2-1.2-3H12.6c-.5.8-.9 1.8-1.2 3z" fill="${f.hair}" ${hairStroke}/>`);
    else if (f.style === 'corto') s.push(`<path d="M11.2 19C10 10.4 14.4 6.8 20.2 6.9c5.6.1 9.4 3.6 8.6 11.9-.8-2.8-2-4.6-3.6-5.6-3.6 1.6-8.2 1.4-11.2-.2-1.4 1.4-2.2 3.4-2.8 6z" fill="${f.hair}" ${hairStroke}/>`);
    else if (f.style === 'permanente') s.push(`<g fill="${f.hair}" ${hairStroke}><circle cx="13.6" cy="11.4" r="3"/><circle cx="17.6" cy="8.8" r="3.2"/><circle cx="22.4" cy="8.8" r="3.2"/><circle cx="26.4" cy="11.4" r="3"/><circle cx="20" cy="11" r="2.6"/></g>`);
    else s.push(`<path d="M11.4 18C10.6 10.2 14.6 7.4 20 7.4s9.4 2.8 8.6 10.6c-1.6-3.8-4.6-5.8-8.6-5.6-2.8.2-5 1.2-6.2 3-.9.6-1.7 1.4-2.4 2.6z" fill="${f.hair}" ${hairStroke}/>`);
  }
  // Cejas, ojos, nariz y boca
  const browW = { fina: 0.8, normal: 1.15, gruesa: 1.6 }[f.brow] || 1.1;
  const browColor = f.hair === HAIR.white ? '#a8a5a0' : f.hair === HAIR.blonde ? '#9a7748' : f.hair;
  const brows = f.sex === 'm' && f.brow !== 'gruesa' ? 'M15.1 15.9q1.5-.9 3 0M21.9 15.9q1.5-.9 3 0' : 'M15.2 15.6h3M21.8 15.6h3';
  s.push(`<path d="${brows}" fill="none" stroke="${browColor}" stroke-width="${browW}" stroke-linecap="round"/>`);
  s.push(`<circle cx="16.8" cy="18.4" r="1.15" fill="${INK}"/><circle cx="23.2" cy="18.4" r="1.15" fill="${INK}"/>`);
  if (f.sex === 'm') s.push(line('M15.4 17.7l-.7-.5M24.6 17.7l.7-.5', 0.6));
  if (f.glasses === 'redondas') s.push(`<g fill="none" stroke="${INK}" stroke-width="1.1"><circle cx="16.8" cy="18.4" r="2.8"/><circle cx="23.2" cy="18.4" r="2.8"/><path d="M19.6 18.2h0.8M14 18l-2.2-.6M26 18l2.2-.6"/></g>`);
  if (f.glasses === 'cuadradas') s.push(`<g fill="none" stroke="${INK}" stroke-width="1.1"><rect x="13.9" y="16.4" width="5.6" height="4.1" rx="1.2"/><rect x="20.5" y="16.4" width="5.6" height="4.1" rx="1.2"/><path d="M19.5 18.1h1M13.9 17.8l-2.1-.5M26.1 17.8l2.1-.5"/></g>`);
  s.push(line('M20.2 19.4c-.5 1.3-.7 2.1.3 2.4', 0.75, 'opacity="0.7"'));
  if (f.beard === 'bigote') s.push(`<path d="M16.8 22.6c1.2-1 2.2-1 3.2-.4 1-.6 2-.6 3.2.4-1.2.9-2.4.8-3.2.3-.8.5-2 .6-3.2-.3z" fill="${f.hair}" stroke="${INK}" stroke-width="0.6"/>`);
  const onBeard = f.beard === 'barba';
  if (f.mouth === 'abierta' && !onBeard) {
    s.push(`<path d="M17.3 23.1c1.6 2.7 3.8 2.7 5.4 0z" fill="#7a3b35" stroke="${INK}" stroke-width="0.8" stroke-linejoin="round"/>`);
    s.push('<path d="M17.9 23.3h4.2l-.3.7c-1.2.3-2.4.3-3.6 0z" fill="#fff"/>');
  } else if (f.mouth === 'leve') {
    s.push(`<path d="M18.1 23.7q1.9 1.3 3.8 0" fill="none" stroke="${onBeard ? '#f2d4c0' : INK}" stroke-width="1" stroke-linecap="round"/>`);
  } else {
    s.push(`<path d="M17.2 23.4q2.8 2.4 5.6 0" fill="none" stroke="${onBeard ? '#f2d4c0' : INK}" stroke-width="1.1" stroke-linecap="round"/>`);
  }
  s.push(`<circle cx="14.6" cy="21.4" r="1.3" fill="#e2546a" opacity="${f.sex === 'm' ? 0.26 : 0.14}"/><circle cx="25.4" cy="21.4" r="1.3" fill="#e2546a" opacity="${f.sex === 'm' ? 0.26 : 0.14}"/>`);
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
    check: '<circle cx="35" cy="6.5" r="6" fill="#174431" stroke="#fff" stroke-width="1.6"/><path d="M32.2 6.6l2 2 3.6-4" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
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
