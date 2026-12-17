// Botones que se quedan sobre el mapa del ordenador aunque el panel de la
// izquierda cambie de pantalla (lista, ficha, ruta, ajustes…). El mapa del
// móvil lleva los suyos dentro de mapView.
//
// Solo se ven en pantalla ancha (lo decide app.css, así sirve también al
// estirar o estrechar la ventana) y cuando se ve el mapa: van dentro de
// #map-wrap, que se esconde con la tabla.
//
// Huecos para poner botones: 'top-left', 'top-right' y 'bottom-right' (en
// columna, de arriba abajo; «Añadir» va el último, abajo del todo).
//
// «Añadir» no sale al crear o editar un cliente ni mientras se coloca un punto
// a mano en el mapa («Mover en el mapa», «Mi casa»). El contenedor lo dice con
// data-editing y data-picking ('si' / 'no') por si otros botones también deben
// apartarse.
import { h } from '../ui.js';
import { onPickChange, isPicking } from '../map.js';
import { addButton } from './common.js';

let box = null;
let add = null;
let editing = false;
let picking = false;
const slots = {};

function refresh() {
  if (!box) return;
  box.dataset.editing = editing ? 'si' : 'no';
  box.dataset.picking = picking ? 'si' : 'no';
  add.hidden = editing || picking;
}

export function initMapControls(mapWrap) {
  if (box) return box;
  add = addButton();
  slots['top-left'] = h('div.mc-slot.mc-top-left');
  slots['top-right'] = h('div.mc-slot.mc-top-right');
  slots['bottom-right'] = h('div.mc-slot.mc-bottom-right', add);
  box = h('div#map-controls', slots['top-left'], slots['top-right'], slots['bottom-right']);
  mapWrap.appendChild(box);
  picking = isPicking();
  onPickChange((on) => { picking = on; refresh(); });
  refresh();
  return box;
}

// El hueco donde poner un botón. En 'bottom-right' se pone encima de «Añadir».
export function mapControlsSlot(name) {
  return slots[name] || null;
}

export function addToMapControls(name, el) {
  const slot = slots[name];
  if (!slot) return;
  if (name === 'bottom-right') slot.insertBefore(el, add);
  else slot.appendChild(el);
}

// Al crear o editar un cliente no sale «Añadir»
export function setMapControlsEditing(on) {
  editing = !!on;
  refresh();
}
