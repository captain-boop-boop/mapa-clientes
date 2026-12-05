// Alta de un cliente nuevo o cambio de sus datos.
import { h, icon, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { getClient } from '../store.js';
import { navigate, goBack, isDesktop } from '../app.js';
import * as mapMod from '../map.js';
import { FIELDS, ADDRESS_KEYS, hasLocation, geocodeQuery, cleanCP, cleanText } from '../model.js';
import { geocodeText } from '../geocode.js';
import { runGeocoding } from '../geoqueue.js';
import { header, notesSection } from './common.js';

export default function editView(ctx) {
  const editing = ctx.match && ctx.match[1] ? getClient(ctx.match[1]) : null;
  const isNew = !editing;

  const inputs = {};
  // Posición elegida en esta pantalla: {lat, lng, geo}
  let loc = null;
  let locTouched = false;
  const status = h('div');

  if (editing && hasLocation(editing)) loc = { lat: editing.lat, lng: editing.lng, geo: editing.geo };
  const preLat = parseFloat(ctx.params.lat);
  const preLng = parseFloat(ctx.params.lng);
  if (isNew && Number.isFinite(preLat) && Number.isFinite(preLng)) {
    loc = { lat: preLat, lng: preLng, geo: 'manual' };
    locTouched = true;
  }

  function setStatus(kind, text) {
    status.replaceChildren(text ? h('div.loc-status' + (kind ? '.' + kind : ''), icon(kind === 'bad' ? 'triangle-alert' : 'map-pin'), h('div', text)) : '');
  }

  function placePin(l, zoom = 17) {
    loc = l;
    mapMod.startPick({ lat: l.lat, lng: l.lng }, (ll) => {
      loc = { lat: ll.lat, lng: ll.lng, geo: 'manual' };
      locTouched = true;
      setStatus('', 'Posición elegida a mano. Puedes seguir moviendo el punto.');
    });
    mapMod.focusPoint(l.lat, l.lng, zoom);
  }

  const fieldEls = FIELDS.map((f) => {
    const id = 'f-' + f.key;
    const attrs = { id, name: f.key, autocomplete: 'off' };
    if (f.type === 'tel') { attrs.type = 'tel'; attrs.inputmode = 'tel'; }
    if (f.type === 'email') { attrs.type = 'email'; attrs.inputmode = 'email'; }
    if (f.type === 'cp') { attrs.inputmode = 'numeric'; attrs.maxlength = 5; }
    if (f.key === 'nombre') attrs.autocapitalize = 'words';
    const input = f.multiline ? h('textarea', attrs) : h('input', attrs);
    input.value = editing ? (editing[f.key] || '') : '';
    inputs[f.key] = input;
    return h('div.field' + (f.required ? '.required' : ''), h('label', { for: id }, f.label), input);
  });
  const byKey = Object.fromEntries(FIELDS.map((f, i) => [f.key, fieldEls[i]]));

  async function findOnMap() {
    const data = Object.fromEntries(ADDRESS_KEYS.map((k) => [k, inputs[k].value.trim()]));
    if (!data.direccion && !data.poblacion && !data.cp) {
      setStatus('bad', 'Escribe primero la dirección o al menos el pueblo.');
      inputs.direccion.focus();
      return;
    }
    setStatus('meh', 'Buscando la dirección…');
    try {
      const r = await geocodeText(geocodeQuery(data));
      if (!r) { setStatus('bad', 'No se ha encontrado. Revisa la dirección o toca en el mapa donde está.'); return; }
      locTouched = true;
      placePin({ lat: r.lat, lng: r.lng, geo: r.calidad }, r.calidad === 'pueblo' ? 14 : 17);
      if (r.calidad === 'exacta') setStatus('', 'Encontrado. Mira en el mapa que está bien; si no, mueve el punto.');
      else if (r.calidad === 'calle') setStatus('meh', 'Encontrada la calle, pero no el número. Mueve el punto a su sitio.');
      else setStatus('meh', 'Solo se ha encontrado el pueblo. Mueve el punto a su sitio.');
    } catch (e) {
      setStatus('bad', 'Sin conexión a internet. Se buscará en el mapa más tarde, o toca en el mapa donde está.');
    }
  }

  async function useMyPosition() {
    setStatus('meh', 'Buscando tu posición…');
    const p = await mapMod.getMyPosition(15000);
    if (!p) { setStatus('bad', 'No se ha podido saber dónde estás.'); return; }
    locTouched = true;
    placePin({ lat: p[0], lng: p[1], geo: 'manual' });
    setStatus('', 'Puesto donde estás ahora. Puedes mover el punto si hace falta.');
  }

  function save() {
    const fields = {};
    for (const f of FIELDS) fields[f.key] = cleanText(inputs[f.key].value);
    fields.cp = fields.cp ? cleanCP(fields.cp) : '';
    if (!fields.nombre) {
      inputs.nombre.focus();
      toast('Falta el nombre del cliente');
      return;
    }
    if (isNew) {
      const hasAddr = fields.direccion || fields.poblacion || fields.cp;
      const c = store.addClient(fields, loc && locTouched ? loc : null);
      if (!(loc && locTouched)) {
        store.updateClient(c.id, { geo: hasAddr ? 'pendiente' : 'fallo' });
        if (hasAddr) runGeocoding();
      }
      toast(loc && locTouched ? 'Cliente guardado' : hasAddr ? 'Cliente guardado. Buscándolo en el mapa…' : 'Cliente guardado sin posición en el mapa');
      navigate('#/cliente/' + c.id, { replace: true });
    } else {
      const patch = { ...fields };
      if (locTouched && loc) { patch.lat = loc.lat; patch.lng = loc.lng; patch.geo = loc.geo || 'manual'; }
      store.updateClient(editing.id, patch);
      if (getClient(editing.id).geo === 'pendiente') runGeocoding();
      toast('Cambios guardados');
      goBack('#/cliente/' + editing.id);
    }
  }

  const el = h('div.view',
    header(isNew ? 'Nuevo cliente' : 'Editar contacto', { backTo: isNew ? '#/mapa' : '#/cliente/' + editing.id }),
    h('form.view-body', { onsubmit: (e) => { e.preventDefault(); save(); }, novalidate: true },
      byKey.nombre, byKey.contacto, byKey.telefono, byKey.telefono2,
      h('h2.section-title', { style: { marginTop: '1.5rem' } }, 'Dónde está'),
      byKey.direccion,
      h('div.row-2', byKey.cp, byKey.poblacion),
      h('div.row-2', { style: { marginBottom: '0.75rem' } },
        h('button.btn', { type: 'button', onclick: findOnMap }, icon('search'), 'Buscar en el mapa'),
        h('button.btn', { type: 'button', onclick: useMyPosition }, icon('locate-fixed'), 'Estoy aquí')),
      status,
      h('p.hint', { style: { marginTop: '0.6rem' } }, 'También puedes tocar en el mapa para colocarlo a mano.'),
      h('h2.section-title', { style: { marginTop: '1.5rem' } }, 'Otros datos'),
      byKey.email, byKey.observaciones, byKey.codigo,
      h('div.stack', { style: { marginTop: '1.5rem' } },
        h('button.btn.btn-primary.btn-block', { type: 'submit' }, icon('check'), isNew ? 'Guardar cliente' : 'Guardar cambios'),
        h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: () => goBack(isNew ? '#/mapa' : '#/cliente/' + editing.id) }, 'Cancelar')),
      isNew ? null : h('div', { style: { marginTop: '2rem' } },
        notesSection(editing.id, { editable: true }),
        h('p.hint', { style: { marginTop: '0.5rem' } }, 'Las notas y visitas se guardan al momento.')),
      isNew ? null : h('section', { style: { marginTop: '2rem' } },
        h('button.btn.btn-danger.btn-block', {
          type: 'button',
          onclick: async () => {
            const ok = await confirmDialog({ title: `¿Borrar a ${editing.nombre}?`, text: 'Irá a la papelera. Desde Ajustes puedes recuperarlo.', ok: 'Borrar cliente', danger: true });
            if (!ok) return;
            store.deleteClient(editing.id);
            toast('Cliente borrado', { action: 'Deshacer', onAction: () => store.restoreClient(editing.id) });
            navigate('#/clientes', { replace: true });
          },
        }, icon('trash-2'), 'Borrar cliente'))));

  if (loc && locTouched) setStatus('', 'Posición elegida en el mapa. Puedes mover el punto.');
  else if (editing && editing.geo === 'fallo') setStatus('bad', 'Este cliente no está en el mapa. Busca la dirección o colócalo a mano.');

  return {
    el,
    layout: 'split',
    afterMount: () => {
      if (loc) placePin(loc, 16);
      else if (mapMod.me.pos) mapMod.focusPoint(mapMod.me.pos[0], mapMod.me.pos[1], 14);
      if (isNew) inputs.nombre.focus({ preventScroll: true });
    },
    onMapClick: (latlng) => {
      locTouched = true;
      placePin({ lat: latlng.lat, lng: latlng.lng, geo: 'manual' }, null);
      setStatus('', 'Posición elegida a mano. Puedes seguir moviendo el punto.');
    },
    onMarker: () => {},
    cleanup: () => mapMod.stopPick(),
  };
}
