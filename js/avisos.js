// Informes de errores para Samuel (y Claude): cuando algo falla al subir un Excel, su padre
// solo ve una frase llana y aquí queda el informe técnico. Viajan cifrados con los clientes
// (como la hoja) y no hay ninguna pantalla para verlos: se leen con `node tools/datos.mjs avisos`.
// Sin DOM: se puede probar en Node.
import { uid } from './model.js';

export const MAX_AVISOS = 50;
export const MAX_DETALLES = 50 * 1024; // bytes
// Informes de rutina (una subida que salió bien pero con algo que contar): más pequeños y como
// mucho 20, para que no echen de la lista a los de errores ni engorden lo que baja el móvil
// Los fallos inesperados de la app (fallos.js) cuentan igual: no echan a los informes de subidas
export const RUTINA = ['subida-informe', 'fallo'];
export const MAX_RUTINA = 20;
export const MAX_DETALLES_RUTINA = 12 * 1024; // bytes

const bytes = (s) => new TextEncoder().encode(s).length;

const isRutina = (x) => RUTINA.includes(x && x.tipo);

// Si los detalles no caben, se guarda el principio y se dice cuánto había
function trimDetalles(detalles, max = MAX_DETALLES) {
  if (detalles === undefined || detalles === null) return {};
  let text;
  try { text = JSON.stringify(detalles); } catch { return { recortado: true, motivo: 'no se pudo leer' }; }
  if (text === undefined || bytes(text) <= max) return JSON.parse(text === undefined ? '{}' : text);
  const total = bytes(text);
  let n = max - 512;
  let out;
  do {
    out = { recortado: true, bytesOriginales: total, inicio: text.slice(0, n) };
    n = Math.floor(n / 2);
  } while (bytes(JSON.stringify(out)) > max && n > 0);
  return out;
}

export function makeAviso({ tipo, mensaje, detalles }, now, aparato = 'aparato') {
  const t = tipo || 'error';
  return { id: uid(), fecha: now, tipo: t, mensaje: mensaje || '', detalles: trimDetalles(detalles, isRutina({ tipo: t }) ? MAX_DETALLES_RUTINA : MAX_DETALLES), aparato };
}

// Unión por id, de más antiguo a más nuevo, como mucho los 50 últimos y de ellos como mucho 20
// de rutina (se van antes los más antiguos)
export function mergeAvisos(a, b) {
  const byId = new Map();
  for (const x of [...(a || []), ...(b || [])]) if (x && x.id && !byId.has(x.id)) byId.set(x.id, x);
  const list = [...byId.values()].sort((x, y) => (x.fecha || '').localeCompare(y.fecha || '') || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  let rutina = list.filter(isRutina).length;
  return list.filter((x) => !(isRutina(x) && rutina-- > MAX_RUTINA)).slice(-MAX_AVISOS);
}

// Un aviso como texto legible (para la herramienta de Samuel)
export function avisoText(a, fechaFn = (f) => f) {
  return [
    `${fechaFn(a.fecha)}  ${a.aparato || ''}  ${a.tipo}`,
    `   ${a.mensaje}`,
    '   detalles: ' + JSON.stringify(a.detalles || {}, null, 2).replace(/\n/g, '\n   '),
  ].join('\n');
}
