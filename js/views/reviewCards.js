// Tarjetas «¿Con cuál me quedo?»: una por cada dato que el Excel y la app tienen distinto.
// Se usan al terminar de subir un Excel (los choques de esa subida) y en «Por revisar».
// Cada tarjeta enseña el cliente, la columna con su título del Excel, «Nuevo:» (lo del Excel) y
// «Antiguo:» (lo de la app, con cuándo se cambió) y tres botones: «Con el nuevo», «Con el
// antiguo» y «Decidir más tarde». Lo decidido se queda a la vista con «Deshacer».
// En el móvil (readOnly) las tarjetas se ven igual pero sin botones: se decide en el ordenador.
import { h, icon, clear } from '../ui.js';
import * as store from '../store.js';
import { state } from '../store.js';
import { navigate } from '../app.js';
import { reviewItems } from '../review.js';
import { formatDateLong } from '../model.js';
import { runGeocoding, pendingCount } from '../geoqueue.js';

const COORDS = 'coords'; // la posición en el mapa (lo aplazado con la pantalla de antes)

const validDate = (iso) => !!iso && !Number.isNaN(Date.parse(iso));

// Lo que queda por decidir de un cliente, una entrada por dato
export function clientEntries(c) {
  if (!c || c.borrado || !c.revisar) return [];
  const base = { id: c.id, nombre: c.nombre || 'Sin nombre', direccion: c.direccion || '', poblacion: c.poblacion || '', fechaExcel: c.revisar.fecha || null };
  const out = reviewItems(c).map((x) => ({
    ...base, key: c.id + '|' + x.field, field: x.field, columna: x.label || '',
    nuevo: x.nuevo || '', antiguo: x.antiguo || '', cambiado: x.aplicado ? x.cambiado || null : null, aplicado: !!x.aplicado,
  }));
  if (c.revisar.coords) {
    out.push({ ...base, key: c.id + '|' + COORDS, field: COORDS, columna: 'Ubicación en el mapa', nuevo: 'La que trae el Excel', antiguo: 'La de ahora', cambiado: null, aplicado: false, posicion: true });
  }
  return out;
}

function stillPending(e) {
  const c = state.clients[e.id];
  if (!c || c.borrado || !c.revisar) return false;
  if (e.field === COORDS) return !!c.revisar.coords;
  return reviewItems(c).some((x) => x.field === e.field);
}

const value = (v) => (v ? h('span.v', v) : h('i.v.empty', 'vacío'));

/**
 * Lista de tarjetas.
 * @param entries () => entradas (de clientEntries) que tocan ahora; se vuelve a llamar en render()
 * @param opts { subida: true en la pantalla de subir (frases sobre «este Excel»), link: el nombre
 *   abre la ficha, onChange: tras cada decisión, readOnly: solo se miran (sin botones ni
 *   forma de decidir) }
 * @returns {{ el, render, pending }}  pending(): cuántas quedan sin decidir a la vista
 */
export function reviewBoard(entries, opts = {}) {
  const el = h('div.conflicts');
  const known = new Map(); // key -> entrada, en el orden en que aparecieron
  const decided = new Map(); // key -> { choice, undo, entry }

  function choose(e, choice) {
    if (opts.readOnly) return;
    // Primero se apunta: resolveReview avisa a la pantalla, que vuelve a pintar al momento
    decided.set(e.key, { choice, undo: null, entry: e });
    if (choice !== 'luego') {
      const undo = store.resolveReview(e.id, choice, [e.field]);
      if (undo) decided.get(e.key).undo = undo;
      else decided.delete(e.key); // ya no estaba pendiente (lo decidió el otro aparato)
      if (pendingCount()) runGeocoding(); // una dirección que vuelve se busca en el mapa ya
    }
    render();
    if (opts.onChange) opts.onChange();
  }

  function undo(e) {
    if (opts.readOnly) return;
    const d = decided.get(e.key);
    decided.delete(e.key);
    if (d && d.undo) {
      store.undoReview(d.undo);
      if (pendingCount()) runGeocoding();
    }
    render();
    if (opts.onChange) opts.onChange();
  }

  function head(e) {
    const addr = [e.direccion, e.poblacion].filter(Boolean).join(', ');
    return h('header',
      opts.link
        ? h('button.linkish.name', { type: 'button', onclick: () => navigate('#/cliente/' + e.id) }, e.nombre)
        : h('h3.name', e.nombre),
      addr ? h('div.addr', addr) : null);
  }

  function openCard(e) {
    const deExcel = opts.subida ? 'Lo trae este Excel' : validDate(e.fechaExcel) ? `Lo trajo el Excel del ${formatDateLong(e.fechaExcel)}` : 'Lo trae el Excel';
    const enApp = validDate(e.cambiado) ? `Cambiado en la app el ${formatDateLong(e.cambiado)}` : 'Lo que hay en la app';
    // Sin botones no se pregunta «¿Con cuál me quedo?»
    const pregunta = (e.posicion
      ? 'El Excel trae otra ubicación en el mapa.'
      : e.aplicado
        ? `Ha cambiado en ${opts.subida ? 'este' : 'el'} Excel y también en la app.`
        : 'En el Excel pone otra cosa que en la app.') + (opts.readOnly ? '' : ' ¿Con cuál me quedo?');
    return h('article.conflict-card', { dataset: { key: e.key } },
      head(e),
      e.posicion ? null : h('div.col', h('span.k', 'Columna'), h('span.t', { title: e.columna }, e.columna || 'sin título')),
      h('p.q', pregunta),
      h('div.vals',
        h('div.val.nuevo', h('div.lbl', 'Nuevo:'), value(e.nuevo), h('div.when', deExcel)),
        h('div.val.antiguo', h('div.lbl', 'Antiguo:'), value(e.antiguo), h('div.when', e.posicion ? 'La que tiene ahora en el mapa' : enApp))),
      opts.readOnly ? null : h('div.choices',
        h('button.btn.btn-primary', { type: 'button', onclick: () => choose(e, 'excel') }, 'Con el nuevo'),
        h('button.btn', { type: 'button', onclick: () => choose(e, 'mio') }, 'Con el antiguo'),
        h('button.btn.btn-ghost.later', { type: 'button', onclick: () => choose(e, 'luego') }, icon('clock'), 'Decidir más tarde')));
  }

  function doneCard(e, d) {
    const later = d.choice === 'luego';
    const nuevo = d.choice === 'excel';
    const v = nuevo ? e.nuevo : e.antiguo;
    const text = later
      ? (opts.subida ? 'Lo dejo en «Por revisar» para decidirlo otro día.' : 'Lo dejo aquí para decidirlo otro día.')
      : [`Me quedo con el ${nuevo ? 'nuevo' : 'antiguo'}`, e.posicion ? '.' : [': ', v ? h('b', v) : h('i', 'vacío')]];
    return h('article.conflict-card.done' + (later ? '.later' : ''), { dataset: { key: e.key } },
      head(e),
      e.posicion ? null : h('div.col', h('span.k', 'Columna'), h('span.t', { title: e.columna }, e.columna || 'sin título')),
      h('p.result', icon(later ? 'clock' : 'circle-check'), h('span', text)),
      h('button.btn.btn-small', { type: 'button', onclick: () => undo(e) }, icon('rotate-ccw'), later ? 'Decidir ahora' : 'Deshacer'));
  }

  function render() {
    for (const e of entries()) known.set(e.key, e);
    clear(el);
    for (const [key, e] of [...known]) {
      const pending = stillPending(e);
      const d = decided.get(key);
      // Deshecho desde otro sitio: vuelve a preguntar
      if (pending && d && d.choice !== 'luego') decided.delete(key);
      // Decidido en otro sitio (el otro aparato, otra subida): ya no se enseña
      if (!pending && (!d || d.choice === 'luego')) { known.delete(key); decided.delete(key); continue; }
      const dd = opts.readOnly ? null : decided.get(key);
      el.append(dd ? doneCard(dd.entry, dd) : openCard(e));
    }
  }

  function pending() {
    return [...known.keys()].filter((k) => !decided.has(k) && stillPending(known.get(k))).length;
  }

  render();
  return { el, render, pending };
}
