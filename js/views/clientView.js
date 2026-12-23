// Ficha de un cliente: acciones, notas, visitas, datos y posición en el mapa.
import { avatarEl } from '../avatar.js';
import { h, icon, clear, toast, textDialog } from '../ui.js';
import * as store from '../store.js';
import { getClient, inRoute, addToRoute, removeFromRoute } from '../store.js';
import { navigate, goBack, isDesktop } from '../app.js';
import * as mapMod from '../map.js';
import {
  addressLine, hasLocation, phoneOptions, lastVisit, daysAgo, formatDistance, formatDriveTime,
} from '../model.js';
import { googleNavigateUrl } from '../routing.js';
import { fichaExtras } from '../sheet.js';
import { header, distanceTo, phoneAttrs, notesSection, dotClass, phoneActions, askDeleteClient } from './common.js';
import { runGeocoding } from '../geoqueue.js';

const GEO_TEXT = {
  exacta: null,
  manual: null,
  calle: { cls: 'meh', text: 'Ubicado en su calle, pero no en el número exacto. Si sabes dónde está, muévelo.' },
  pueblo: { cls: 'bad', text: 'No se ha encontrado la dirección: está en el centro del pueblo. Ubícalo en su sitio.' },
  fallo: { cls: 'bad', text: 'No se ha podido encontrar en el mapa. Ubícalo tú en su sitio.' },
  pendiente: { cls: 'meh', text: 'Buscando su dirección en el mapa…' },
};

export default function clientView(ctx) {
  const id = ctx.match[1];
  const el = h('div.view');
  let picking = false;
  let pickPos = null;

  function infoRow(ic, k, v, href, extra = {}) {
    if (!v) return null;
    return h('div.info-row', icon(ic),
      h('div', h('div.k', k), href ? h('a.v', { href, target: href.startsWith('http') ? '_blank' : null, rel: 'noopener', ...extra }, v) : h('div.v', v)));
  }

  // Lo que pone en la celda del teléfono: cada número se puede llamar; si no hay
  // ninguno (p. ej. «NO MADRID»), se ve el texto tal cual.
  function phoneRow(c, k, text, pc) {
    const opts = text && !pc ? phoneOptions(text) : [];
    if (!opts.length) return infoRow('phone', k, text);
    return h('div.info-row', icon('phone'), h('div', h('div.k', k),
      opts.map((o) => h('a.v', { href: 'tel:' + o.number, style: { display: 'block' }, ...phoneAttrs(c, o.number, o.label) }, o.label ? `${o.number}, ${o.label}` : o.number))));
  }

  function render() {
    const c = getClient(id);
    clear(el);
    if (!c) {
      el.append(header('Cliente'), h('div.view-body', h('p', 'Este cliente ya no existe.')));
      return;
    }
    const routed = inRoute(c.id);
    const visitedToday = daysAgo(lastVisit(c)) === 0;
    const d = distanceTo(c);
    const geoInfo = GEO_TEXT[c.geo] || null;

    const pc = isDesktop();
    el.append(header(c.nombre, { backTo: '#/clientes' }));

    const body = h('div.view-body');
    el.append(body);

    if (picking) {
      body.append(h('section',
        h('div.loc-status.meh', icon('move'), h('div', 'Arrastra el punto amarillo hasta el sitio del cliente, o toca en el mapa donde está.')),
        h('div.stack', { style: { marginTop: '1rem' } },
          h('button.btn.btn-primary.btn-block', {
            onclick: () => {
              if (pickPos) {
                store.setLocation(c.id, pickPos.lat, pickPos.lng, 'manual');
                toast('Ubicación guardada');
              }
              picking = false;
              mapMod.stopPick();
              render();
              focus();
            },
          }, icon('check'), 'Guardar ubicación'),
          h('button.btn.btn-ghost.btn-block', { onclick: () => { picking = false; mapMod.stopPick(); render(); focus(); } }, 'Cancelar'))));
      return;
    }

    // Cara y persona de contacto
    body.append(h('section.who-line', avatarEl(c, 64, dotClass(c) || ''),
      h('div', c.contacto ? h('div.who-name', c.contacto) : null, h('div.who-sub', [c.poblacion, c.direccion && !c.poblacion ? c.direccion : null].filter(Boolean).join(', ')))));

    // Acciones en rejilla «bento»: «Llévame», lo más usado, a todo lo ancho y con lo que se tarda;
    // debajo, el resto a partes iguales (en el ordenador no se llama ni se manda WhatsApp)
    const go = hasLocation(c) ? h((pc ? 'a.action' : 'a.action.primary') + '.wide', { href: googleNavigateUrl([c.lat, c.lng]), target: '_blank', rel: 'noopener' },
      icon('navigation'),
      h('span.wide-text', h('span', 'Llévame'),
        Number.isFinite(d) ? h('span.wide-sub', `A ${formatDistance(d)}, unos ${formatDriveTime(d)} en coche`) : null)) : null;
    const rest = [
      ...phoneActions(c),
      h('button.action' + (routed ? '.on' : ''), {
        type: 'button',
        onclick: () => {
          if (routed) { removeFromRoute(c.id); toast('Quitado de la ruta'); }
          else { addToRoute(c.id); toast('Añadido a la ruta', { action: 'Ver ruta', onAction: () => navigate('#/ruta') }); }
        },
      }, icon(routed ? 'check' : 'route'), routed ? 'En la ruta' : 'A la ruta'),
      !pc ? null : h('button.action' + (visitedToday ? '.done' : ''), {
        type: 'button',
        onclick: async () => {
          const texto = await textDialog({
            title: 'Apuntar visita de hoy',
            text: '¿Quieres escribir algo de la visita? Es opcional.',
            placeholder: 'Por ejemplo: pedido para el jueves',
            ok: 'Guardar visita',
            skip: 'Guardar sin nota',
          });
          if (texto === null) return;
          const v = store.addVisit(c.id, texto);
          toast('Visita apuntada', { action: 'Deshacer', onAction: () => store.deleteVisit(c.id, v.id) });
        },
      }, icon(visitedToday ? 'circle-check' : 'flag'), visitedToday ? 'Visitado hoy' : 'Apuntar visita'),
    ].filter(Boolean);
    // Cada fila suma 6 columnas: 1, 2 o 3 botones se reparten el ancho
    rest.forEach((b) => { b.style.gridColumn = `span ${6 / Math.min(rest.length, 3)}`; });
    body.append(h('section', h('div.actions.bento', go, ...rest)));

    // Un solo botón para cambiar los datos, igual en los dos formatos
    body.append(h('section', h('button.btn.btn-block.btn-edit', { style: { minHeight: '3.8rem' }, onclick: () => navigate(`#/cliente/${c.id}/editar`) }, icon('pencil'), 'Editar contacto')));

    // Posición
    const locSec = h('section');
    if (geoInfo || !hasLocation(c)) {
      const info = geoInfo || GEO_TEXT.fallo;
      locSec.append(h('div.loc-status.' + info.cls, icon(info.cls === 'bad' ? 'triangle-alert' : 'map-pin'), h('div', info.text)));
    }
    if (!pc && (geoInfo || !hasLocation(c)) && c.geo !== 'pendiente') {
      locSec.append(h('p.hint', { style: { marginTop: '0.5rem' } }, 'Para ubicarlo bien, entra en «Editar contacto».'));
    }
    // En el ordenador se mueve a mano en el mapa (sin «Estoy aquí»: no se usa la ubicación)
    if (pc && c.geo !== 'pendiente') {
      locSec.append(h('div', { style: { marginTop: geoInfo ? '0.75rem' : 0 } },
        h('button.btn.btn-block', { onclick: startPicking }, icon('move'), hasLocation(c) ? 'Mover en el mapa' : 'Ubicar en el mapa')));
    }
    // La distancia va en «Llévame»; aquí solo si no hay botón (cliente sin ubicar bien)
    if (Number.isFinite(d) && !go) locSec.append(h('p.hint', { style: { marginTop: '0.6rem' } }, `A ${formatDistance(d)} de ti, unos ${formatDriveTime(d)} en coche.`));
    body.append(locSec);

    // Notas (en el móvil solo se ven; se escriben en Editar contacto)
    body.append(notesSection(c.id, { editable: pc, hintEmpty: pc ? '' : 'Sin notas. Para escribir una, pulsa «Editar contacto».' }));

    // Datos (las columnas propias, con su título de la tabla)
    const extra = fichaExtras(c, store.state.hoja)
      || Object.entries(c.extra || {}).filter(([, v]) => String(v ?? '').trim());
    body.append(h('section',
      h('h2.section-title', 'Datos'),
      h('div.info',
        infoRow('user', 'Persona de contacto', c.contacto),
        phoneRow(c, 'Teléfono', c.telefono, pc),
        phoneRow(c, 'Otro teléfono', c.telefono2, pc),
        infoRow('mail', 'Correo', c.email, c.email ? 'mailto:' + c.email : null),
        infoRow('map-pin', 'Dirección', addressLine(c)),
        infoRow('sticky-note', 'Observaciones', c.observaciones),
        infoRow('list', 'Código de cliente', c.codigo),
        ...extra.map(([k, v]) => infoRow('list', k, v)))));

    if (pc) body.append(h('section',
      h('button.btn.btn-danger.btn-block', {
        onclick: async () => {
          if (!(await askDeleteClient(c))) return;
          store.deleteClient(c.id);
          toast('Cliente borrado', { action: 'Deshacer', onAction: () => store.restoreClient(c.id) });
          goBack('#/clientes');
        },
      }, icon('trash-2'), 'Borrar cliente')));
  }

  function startPicking() {
    const c = getClient(id);
    let start = hasLocation(c) ? { lat: c.lat, lng: c.lng } : null;
    if (!start && mapMod.me.pos) start = { lat: mapMod.me.pos[0], lng: mapMod.me.pos[1] };
    picking = true;
    pickPos = start;
    const m = mapMod.startPick(start, (ll) => { pickPos = { lat: ll.lat, lng: ll.lng }; });
    if (!pickPos) { const ll = m.getLatLng(); pickPos = { lat: ll.lat, lng: ll.lng }; }
    mapMod.focusPoint(pickPos.lat, pickPos.lng, 17);
    mapMod.setHighlight(null);
    render();
  }

  function focus() {
    const c = getClient(id);
    if (c && hasLocation(c)) {
      mapMod.setHighlight(c);
      mapMod.focusPoint(c.lat, c.lng, 16);
    }
  }

  ctx.subscribe((reason) => {
    if (['clients', 'route', 'geo'].includes(reason) && !picking) {
      const scroll = document.getElementById('panel').scrollTop;
      const typing = document.activeElement && document.activeElement.getAttribute('aria-label') === 'Nueva nota';
      render();
      document.getElementById('panel').scrollTop = scroll;
      if (typing) {
        const ta = document.querySelector('#panel textarea[aria-label="Nueva nota"]');
        if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      }
      if (reason === 'geo') focus();
    }
  });
  render();

  const c = getClient(id);
  if (c && c.geo === 'pendiente') runGeocoding();

  return {
    el,
    layout: 'split',
    afterMount: focus,
    onMarker: (other) => { if (!picking && other !== id) navigate('#/cliente/' + other, { replace: true }); },
    onMapClick: () => {},
    cleanup: () => mapMod.stopPick(),
  };
}
