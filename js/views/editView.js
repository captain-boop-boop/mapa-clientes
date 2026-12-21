// Alta de un cliente nuevo o cambio de sus datos.
import { h, icon, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { getClient, kvGet, kvSet } from '../store.js';
import { navigate, goBack, isDesktop } from '../app.js';
import * as mapMod from '../map.js';
import { FIELDS, ADDRESS_KEYS, hasLocation, geocodeQuery, cleanCP, cleanText } from '../model.js';
import { geocodeText } from '../geocode.js';
import { runGeocoding } from '../geoqueue.js';
import { header, notesSection, noteDraft, askDeleteClient } from './common.js';
import { avatarSvgFor } from '../avatar.js';
import { visibleOptionalFields } from '../sheet.js';
import { defaultSheet } from '../excel.js';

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

  // En un cliente que ya está en el mapa, un toque sin querer no lo mueve: se pregunta antes
  const confirmTap = editing && hasLocation(editing)
    ? () => confirmDialog({ title: `¿Mover a ${editing.nombre} aquí?`, text: 'El punto del cliente pasará al sitio que has tocado. Se guarda al pulsar «Guardar cambios».', ok: 'Sí, moverlo aquí', cancel: 'No, dejarlo donde estaba' })
    : null;

  function placePin(l, zoom = 17) {
    loc = l;
    mapMod.startPick({ lat: l.lat, lng: l.lng }, (ll) => {
      loc = { lat: ll.lat, lng: ll.lng, geo: 'manual' };
      locTouched = true;
      setStatus('', 'Ubicación elegida a mano. Puedes seguir moviendo el punto.');
    }, { confirmTap });
    if (zoom) mapMod.focusPoint(l.lat, l.lng, zoom);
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
  // «Persona de contacto», «Correo» y «Código de cliente» solo si su Excel tiene esa columna o ya hay algo escrito
  const optional = visibleOptionalFields(store.state.hoja || defaultSheet(store.activeClients()), editing);
  const shown = (k) => (optional.includes(k) || !['contacto', 'email', 'codigo'].includes(k) ? byKey[k] : null);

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

  // «Estoy aquí» solo en el móvil: en el ordenador no se usa la ubicación
  async function useMyPosition() {
    setStatus('meh', 'Buscando tu posición…');
    const p = await mapMod.getMyPosition(15000);
    if (!p) { setStatus('bad', 'No se ha podido saber dónde estás.'); return; }
    locTouched = true;
    placePin({ lat: p[0], lng: p[1], geo: 'manual' });
    setStatus('', 'Puesto donde estás ahora. Puedes mover el punto si hace falta.');
  }

  // Nota nueva: en «Editar contacto» es un campo más y se guarda con «Guardar cambios»
  const noteInput = editing ? h('textarea', { id: 'f-nota', rows: 3, placeholder: 'Escribe aquí si quieres apuntar algo', oninput: () => noteDraft.set(editing.id, noteInput.value) }) : null;
  if (noteInput) noteInput.value = noteDraft.get(editing.id);

  // Cara del cliente: automática (por el nombre) o elegida a mano
  const initialCara = (editing && editing.cara) || '';
  let cara = initialCara;
  const caraPreview = h('span.av', { style: { width: '56px', height: '56px' } });
  const caraButtons = h('div.segmented', { role: 'group', 'aria-label': 'Cara' });
  function paintCara() {
    const sample = { id: editing ? editing.id : 'nuevo-cliente', nombre: cleanText(inputs.nombre.value), contacto: cleanText(inputs.contacto.value), cara };
    caraPreview.innerHTML = avatarSvgFor(sample, 56);
    caraButtons.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === cara)));
  }
  for (const [v, label] of [['', 'Automática'], ['h', 'Hombre'], ['m', 'Mujer']]) {
    caraButtons.append(h('button', { type: 'button', dataset: { v }, onclick: () => { cara = v; paintCara(); saveDraft(); } }, label));
  }
  const caraField = h('div.field',
    h('label', 'Cara en el mapa'),
    h('div', { style: { display: 'flex', gap: '0.8rem', alignItems: 'center' } }, caraPreview, h('div', { style: { flex: 1 } }, caraButtons)),
    h('div.sample', 'Automática: se elige por el nombre de la persona de contacto.'));
  inputs.nombre.addEventListener('input', paintCara);
  inputs.contacto.addEventListener('input', paintCara);
  paintCara();

  const initial = {};
  for (const f of FIELDS) initial[f.key] = inputs[f.key].value;
  let done = false;

  // Borrador guardado en el aparato mientras se escribe: si Android cierra la app
  // (una llamada, poca batería…), al volver se recupera lo escrito
  const draftKey = editing ? editing.id : 'nuevo';
  let draftTimer = null;
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      if (done) return;
      const fields = {};
      for (const f of FIELDS) fields[f.key] = inputs[f.key].value;
      kvSet('borrador', { key: draftKey, nombre: cleanText(inputs.nombre.value) || (editing && editing.nombre) || '', fields, nota: noteInput ? noteInput.value : '', loc: locTouched ? loc : null, fecha: new Date().toISOString() }).catch(() => {});
    }, 400);
  }
  function clearDraft() {
    clearTimeout(draftTimer);
    kvSet('borrador', null).catch(() => {});
  }
  kvGet('borrador').then((d) => {
    if (!d || d.key !== draftKey || done) return;
    if (Date.now() - Date.parse(d.fecha) > 14 * 86400000) { clearDraft(); return; }
    let restored = false;
    for (const f of FIELDS) {
      if (d.fields && typeof d.fields[f.key] === 'string' && d.fields[f.key] !== inputs[f.key].value) { inputs[f.key].value = d.fields[f.key]; restored = true; }
    }
    if (noteInput && d.nota && !noteInput.value) { noteInput.value = d.nota; noteDraft.set(editing.id, d.nota); restored = true; }
    if (d.loc && Number.isFinite(d.loc.lat)) { locTouched = true; placePin(d.loc, 16); restored = true; }
    if (restored) setStatus('meh', 'Se ha recuperado lo que estabas escribiendo y no llegaste a guardar. Revísalo y pulsa «' + (isNew ? 'Guardar cliente' : 'Guardar cambios') + '».');
  }).catch(() => {});
  function dirty() {
    if (done) return false;
    if (FIELDS.some((f) => cleanText(inputs[f.key].value) !== cleanText(initial[f.key]))) return true;
    if (noteInput && noteInput.value.trim()) return true;
    if (cara !== initialCara) return true;
    return locTouched && !(isNew && ctx.params.lat);
  }

  // Guarda sin moverse de pantalla. Devuelve el id o null si falta el nombre.
  function persist() {
    const fields = {};
    for (const f of FIELDS) fields[f.key] = cleanText(inputs[f.key].value);
    fields.cp = fields.cp ? cleanCP(fields.cp) : '';
    if (!fields.nombre) return null;
    if (isNew) {
      const hasAddr = fields.direccion || fields.poblacion || fields.cp;
      const c = store.addClient(fields, loc && locTouched ? loc : null);
      if (cara) store.updateClient(c.id, { cara });
      if (!(loc && locTouched)) {
        store.updateClient(c.id, { geo: hasAddr ? 'pendiente' : 'fallo' });
        if (hasAddr) runGeocoding();
      }
      done = true;
      clearDraft();
      return c.id;
    }
    // Solo lo que se ha cambiado en esta pantalla: así no se pisan datos que hayan
    // llegado del otro aparato mientras el formulario estaba abierto
    const patch = {};
    for (const f of FIELDS) {
      if (cleanText(inputs[f.key].value) !== cleanText(initial[f.key])) patch[f.key] = fields[f.key];
    }
    if (locTouched && loc) { patch.lat = loc.lat; patch.lng = loc.lng; patch.geo = loc.geo || 'manual'; }
    if (cara !== initialCara) patch.cara = cara || undefined;
    if (Object.keys(patch).length) store.updateClient(editing.id, patch);
    const nota = noteInput && noteInput.value.trim();
    if (nota) store.addNote(editing.id, nota);
    noteDraft.set(editing.id, '');
    if (getClient(editing.id).geo === 'pendiente') runGeocoding();
    done = true;
    clearDraft();
    return editing.id;
  }

  // Si sale con cambios sin guardar (flecha, «atrás» de Android…), se pregunta.
  // Cerrar el aviso sin elegir cuenta como guardar: así nunca se pierde nada.
  async function beforeLeave() {
    if (!dirty()) return;
    const hasName = !!cleanText(inputs.nombre.value);
    let sinNombre = '';
    if (!hasName) {
      if (isNew) {
        // Sin nombre: se guarda con la dirección o el teléfono como nombre (luego se cambia)
        sinNombre = cleanText(inputs.direccion.value) || cleanText(inputs.telefono.value) || cleanText(inputs.poblacion.value) || 'Cliente sin nombre';
        inputs.nombre.value = sinNombre;
      } else {
        inputs.nombre.value = initial.nombre;
      }
    }
    const ok = await confirmDialog({
      title: isNew ? '¿Guardar el cliente nuevo?' : '¿Guardar los cambios?',
      text: isNew
        ? (sinNombre ? `Has escrito un cliente nuevo sin nombre. Se guardará como «${sinNombre}» y luego puedes cambiarlo.` : 'Has escrito un cliente nuevo y no lo has guardado.')
        : `Has cambiado datos de ${editing.nombre} y no los has guardado.`,
      ok: isNew ? 'Guardar cliente' : 'Guardar cambios',
      cancel: 'Salir sin guardar',
      dismiss: true,
    });
    if (ok) {
      persist();
      toast(isNew ? 'Cliente guardado' : 'Cambios guardados');
    } else {
      if (noteInput) noteDraft.set(editing.id, '');
      done = true;
      clearDraft();
    }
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
    const hadLoc = !!(loc && locTouched);
    const hasAddr = fields.direccion || fields.poblacion || fields.cp;
    const nota = noteInput && noteInput.value.trim();
    const id = persist();
    if (isNew) {
      toast(hadLoc ? 'Cliente guardado' : hasAddr ? 'Cliente guardado. Buscándolo en el mapa…' : 'Cliente guardado sin ubicar en el mapa');
      navigate('#/cliente/' + id, { replace: true });
    } else {
      toast(nota ? 'Cambios y nota guardados' : 'Cambios guardados');
      goBack('#/cliente/' + id);
    }
  }

  const pc = isDesktop();
  const el = h('div.view',
    header(isNew ? 'Añadir cliente' : 'Editar contacto', { backTo: isNew ? '#/mapa' : '#/cliente/' + editing.id }),
    h('form.view-body', { onsubmit: (e) => { e.preventDefault(); save(); }, oninput: () => saveDraft(), novalidate: true },
      byKey.nombre, shown('contacto'), byKey.telefono, byKey.telefono2,
      h('h2.section-title', { style: { marginTop: '1.5rem' } }, 'Dónde está'),
      byKey.direccion,
      h('div.row-2', byKey.cp, byKey.poblacion),
      h(pc ? 'div' : 'div.row-2', { style: { marginBottom: '0.75rem' } },
        h('button.btn' + (pc ? '.btn-block' : ''), { type: 'button', onclick: findOnMap }, icon('search'), 'Buscar en el mapa'),
        pc ? null : h('button.btn', { type: 'button', onclick: useMyPosition }, icon('locate-fixed'), 'Estoy aquí')),
      status,
      h('p.hint', { style: { marginTop: '0.6rem' } }, isNew
        ? 'No hace falta buscarlo: al guardar se ubica solo en el mapa.' + (pc ? '' : ' Si estás en la puerta del cliente, pulsa «Estoy aquí».')
        : 'Si el punto no está bien, arrástralo en el mapa o toca donde está el cliente.'),
      h('h2.section-title', { style: { marginTop: '1.5rem' } }, 'Otros datos'),
      shown('email'), byKey.observaciones, shown('codigo'), caraField,
      noteInput ? h('div.field', { style: { marginTop: '0.5rem' } }, h('label', { for: 'f-nota' }, 'Nota nueva'), noteInput) : null,
      h('div.stack', { style: { marginTop: '1.5rem' } },
        h('button.btn.btn-primary.btn-block', { type: 'submit' }, icon('check'), isNew ? 'Guardar cliente' : 'Guardar cambios'),
        h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: () => { done = true; clearDraft(); noteDraft.set(editing ? editing.id : '', ''); goBack(isNew ? '#/mapa' : '#/cliente/' + editing.id); } }, 'Cancelar')),
      isNew ? null : h('div', { style: { marginTop: '2rem' } },
        notesSection(editing.id, { editable: true, inForm: true })),
      isNew ? null : h('section', { style: { marginTop: '2rem' } },
        h('button.btn.btn-danger.btn-block', {
          type: 'button',
          onclick: async () => {
            if (!(await askDeleteClient(editing))) return;
            done = true;
            clearDraft();
            store.deleteClient(editing.id);
            toast('Cliente borrado', { action: 'Deshacer', onAction: () => store.restoreClient(editing.id) });
            navigate('#/clientes', { replace: true });
          },
        }, icon('trash-2'), 'Borrar cliente'))));

  if (loc && locTouched) setStatus('', 'Ubicación elegida en el mapa. Puedes mover el punto.');
  else if (editing && editing.geo === 'fallo') setStatus('bad', 'Este cliente no está en el mapa. Busca la dirección o ubícalo a mano.');

  return {
    el,
    layout: 'split',
    afterMount: () => {
      if (loc) placePin(loc, 16);
      else if (mapMod.me.pos) mapMod.focusPoint(mapMod.me.pos[0], mapMod.me.pos[1], 14);
      if (isNew) inputs.nombre.focus({ preventScroll: true });
    },
    onMapClick: (latlng) => {
      // Sin punto todavía: el primer toque lo coloca (los siguientes los gestiona el mapa)
      locTouched = true;
      placePin({ lat: latlng.lat, lng: latlng.lng, geo: 'manual' }, null);
      setStatus('', 'Ubicación elegida a mano. Puedes seguir moviendo el punto.');
    },
    onMarker: () => {},
    beforeLeave,
    cleanup: () => mapMod.stopPick(),
  };
}
