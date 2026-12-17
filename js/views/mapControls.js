// Botones que se quedan sobre el mapa del ordenador aunque el panel de la
// izquierda cambie de pantalla (lista, ficha, ruta, ajustes…). El mapa del
// móvil lleva los suyos dentro de mapView; los dos usan los mismos botones
// (common.js), así se ven y funcionan igual.
//
// Solo se ven en pantalla ancha (lo decide app.css, así sirve también al
// estirar o estrechar la ventana) y cuando se ve el mapa: van dentro de
// #map-wrap, que se esconde con la tabla.
//
// Huecos para poner botones: 'top-left' («Ruta»), 'top-right' (el ojo) y
// 'bottom-right' (en columna, de arriba abajo; «Añadir» va el último, abajo del
// todo). Sin «Distancias» ni «Dónde estoy»: en el ordenador no se usa la ubicación.
//
// Al crear o editar un cliente y mientras se coloca un punto a mano en el mapa
// («Mover en el mapa», «Mi casa») no sale ninguno. El contenedor lo dice con
// data-editing y data-picking ('si' / 'no'). «Ruta» y el ojo tampoco salen sin
// clientes (como en el móvil) ni en «Ver en el mapa» desde la tabla (app.css).
import { h } from '../ui.js';
import { on, activeClients } from '../store.js';
import { onPickChange, isPicking } from '../map.js';
import { addButton, routeChip, eyeButton } from './common.js';

let box = null;
let add = null;
let route = null;
let eye = null;
let editing = false;
let picking = false;
const slots = {};

function refresh() {
  if (!box) return;
  box.dataset.editing = editing ? 'si' : 'no';
  box.dataset.picking = picking ? 'si' : 'no';
  const away = editing || picking;
  add.hidden = away;
  const none = !activeClients().length;
  route.hidden = away || none;
  eye.hidden = away || none;
}

export function initMapControls(mapWrap) {
  if (box) return box;
  add = addButton();
  route = routeChip(on);
  eye = eyeButton(on);
  slots['top-left'] = h('div.mc-slot.mc-top-left', route);
  slots['top-right'] = h('div.mc-slot.mc-top-right', eye);
  slots['bottom-right'] = h('div.mc-slot.mc-bottom-right', add);
  box = h('div#map-controls', slots['top-left'], slots['top-right'], slots['bottom-right']);
  mapWrap.appendChild(box);
  picking = isPicking();
  onPickChange((v) => { picking = v; refresh(); });
  on((reason) => { if (reason === 'clients') refresh(); });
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

// Al crear o editar un cliente no salen los botones
export function setMapControlsEditing(v) {
  editing = !!v;
  refresh();
}
