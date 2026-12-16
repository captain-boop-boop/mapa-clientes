// Informes de errores para Samuel (y Claude): cuando algo falla al subir un Excel, su padre
// solo ve una frase llana y aquí queda el informe técnico. Viajan cifrados con los clientes
// (como la hoja) y no hay ninguna pantalla para verlos: se leen con `node tools/datos.mjs avisos`.
// Sin DOM: se puede probar en Node.
import { uid } from './model.js';

export const MAX_AVISOS = 50;
export const MAX_DETALLES = 50 * 1024; // bytes

const bytes = (s) => new TextEncoder().encode(s).length;

// Si los detalles no caben, se guarda el principio y se dice cuánto había
function trimDetalles(detalles) {
  if (detalles === undefined || detalles === null) return {};
  let text;
  try { text = JSON.stringify(detalles); } catch { return { recortado: true, motivo: 'no se pudo leer' }; }
  if (text === undefined || bytes(text) <= MAX_DETALLES) return JSON.parse(text === undefined ? '{}' : text);
  const total = bytes(text);
  let n = MAX_DETALLES - 512;
  let out;
  do {
    out = { recortado: true, bytesOriginales: total, inicio: text.slice(0, n) };
    n = Math.floor(n / 2);
  } while (bytes(JSON.stringify(out)) > MAX_DETALLES && n > 0);
  return out;
}

export function makeAviso({ tipo, mensaje, detalles }, now, aparato = 'aparato') {
  return { id: uid(), fecha: now, tipo: tipo || 'error', mensaje: mensaje || '', detalles: trimDetalles(detalles), aparato };
}

// Unión por id, de más antiguo a más nuevo, como mucho los 50 últimos
export function mergeAvisos(a, b) {
  const byId = new Map();
  for (const x of [...(a || []), ...(b || [])]) if (x && x.id && !byId.has(x.id)) byId.set(x.id, x);
  const list = [...byId.values()].sort((x, y) => (x.fecha || '').localeCompare(y.fecha || '') || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return list.slice(-MAX_AVISOS);
}

// Un aviso como texto legible (para la herramienta de Samuel)
export function avisoText(a, fechaFn = (f) => f) {
  return [
    `${fechaFn(a.fecha)}  ${a.aparato || ''}  ${a.tipo}`,
    `   ${a.mensaje}`,
    '   detalles: ' + JSON.stringify(a.detalles || {}, null, 2).replace(/\n/g, '\n   '),
  ].join('\n');
}
