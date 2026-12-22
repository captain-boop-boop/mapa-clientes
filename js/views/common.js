// Piezas que se repiten entre pantallas.
import { avatarEl } from '../avatar.js';
import { h, icon, clear, toast, confirmDialog, textDialog } from '../ui.js';
import { goBack, navigate, isDesktop } from '../app.js';
import { me } from '../map.js';
import { haversine, hasLocation, formatDistance, formatDriveTime, formatRelative, formatDateLong, lastVisit, daysAgo, activeNotes, primaryPhone, telHref, isMobileES, whatsappHref } from '../model.js';
import * as store from '../store.js';
import { inRoute, getClient } from '../store.js';

// Cabecera de una pantalla, con la flecha de volver (backTo: adónde, si no hay
// pantalla anterior). Sin título (title null) quedan solo los botones.
export function header(title, { back = true, backTo = '#/mapa', actions = [] } = {}) {
  return h('header.view-header' + (back ? '.has-back' : '') + (title == null ? '.no-title' : ''),
    back ? h('button.btn.btn-icon.btn-ghost', { onclick: () => goBack(backTo), 'aria-label': 'Volver' }, icon('arrow-left')) : null,
    title == null ? null : h('h1', title),
    ...actions);
}

// Ajustes: los tres puntos, siempre al final de la fila del buscador y fuera de la barra
// (en el mapa del móvil y en Clientes, en los dos formatos)
export function settingsButton() {
  return h('button.menu-btn', { type: 'button', 'aria-label': 'Ajustes', title: 'Ajustes', onclick: () => navigate('#/mas') }, icon('ellipsis'));
}

// «Añadir cliente»: el mismo botón en los dos formatos, abajo a la derecha (móvil: en
// el mapa y en Clientes; ordenador: sobre el mapa, ver mapControls.js). En el móvil
// estrecho con la letra más grande solo se lee «Añadir» (app.css), para que no tape media
// pantalla; quien no ve oye siempre «Añadir cliente».
export function addButton() {
  return h('button.fab-add', { type: 'button', 'aria-label': 'Añadir cliente', onclick: () => navigate('#/nuevo') },
    icon('plus'), h('span', 'Añadir', h('span.fab-more', ' cliente')));
}

// Al borrar un cliente, siempre la misma frase para recuperarlo
export const RECOVER_TEXT = 'Lo tienes en Ajustes, Papelera.';

// «¿Borrar a X?» de la ficha y de «Editar contacto»
export function askDeleteClient(c) {
  return confirmDialog({ title: `¿Borrar a ${c.nombre}?`, text: `Irá a la papelera. ${RECOVER_TEXT}`, ok: 'Borrar cliente', danger: true });
}

// «Llamar» y «WhatsApp» (este solo si el teléfono es un móvil español) de la ficha y de la
// tarjeta del mapa. En el ordenador no se llama ni se manda nada: ninguno.
export function phoneActions(c) {
  const tel = primaryPhone(c);
  if (!tel || isDesktop()) return [];
  return [
    h('a.action', { href: telHref(tel), ...phoneAttrs(c, tel) }, icon('phone'), 'Llamar'),
    isMobileES(tel) ? h('a.action', { href: whatsappHref(tel), target: '_blank', rel: 'noopener', ...phoneAttrs(c, tel) }, icon('message-circle'), 'WhatsApp') : null,
  ].filter(Boolean);
}

// Botones sobre el mapa que comparten los dos formatos (móvil: mapView; ordenador:
// mapControls). subscribe: cómo enterarse de los cambios (en una pantalla,
// ctx.subscribe, que se quita sola al salir; fuera de las pantallas, on del store).

// «Ruta»: abre la ruta y lleva el número de paradas
export function routeChip(subscribe) {
  const badge = h('span.badge', { hidden: true });
  const btn = h('button.map-chip.route-chip', {
    type: 'button',
    // Si la ruta ya está abierta no se apila otra vez (si no, «Volver» tendría que pulsarse dos veces)
    onclick: () => { if (location.hash !== '#/ruta') navigate('#/ruta'); },
  }, icon('route'), 'Ruta', badge);
  const render = () => {
    const n = store.state.route.stops.length;
    badge.textContent = n ? String(n) : '';
    badge.hidden = !n;
  };
  render();
  subscribe((reason) => { if (reason === 'route' || reason === 'clients') render(); });
  return btn;
}

// El ojo: esconde o enseña los clientes visitados hoy (se recuerda en este aparato)
export function eyeButton(subscribe) {
  const btn = h('button.map-eye', { type: 'button', onclick: () => store.setSetting('ocultarVisitados', !store.state.settings.ocultarVisitados) });
  const render = () => {
    const off = !!store.state.settings.ocultarVisitados;
    const label = off ? 'Mostrar visitados' : 'Ocultar visitados';
    btn.classList.toggle('off', off);
    btn.replaceChildren(icon(off ? 'eye-off' : 'eye'));
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  };
  render();
  subscribe((reason) => { if (reason === 'settings') render(); });
  return btn;
}

export function distanceTo(c) {
  if (!me.pos || !hasLocation(c)) return Infinity;
  return haversine(me.pos, [c.lat, c.lng]);
}

export function isApprox(c) {
  return c.geo === 'pueblo' || c.geo === 'fallo' || c.geo === 'pendiente';
}

export function dotClass(c) {
  if (inRoute(c.id)) return 'route';
  if (daysAgo(lastVisit(c)) === 0) return 'today';
  if (isApprox(c)) return 'approx';
  return '';
}

export function visitText(c) {
  const lv = lastVisit(c);
  return lv ? 'Visitado ' + formatRelative(lv) : 'Sin visitas';
}

export function clientRow(c, { onClick, extraSide = null, checkbox = null } = {}) {
  const d = distanceTo(c);
  const sub = [c.poblacion || c.direccion || ''];
  // La distancia va entera en una línea: nunca «a 20 km (35» arriba y «min)» abajo
  if (Number.isFinite(d)) sub.push(h('span.nw', `a ${formatDistance(d)} (${formatDriveTime(d)})`));
  if (c.geo === 'fallo') sub.push('sin ubicar');
  else if (c.geo === 'pendiente') sub.push('buscando en el mapa');
  return h('li', h('button.client-row', { onclick: onClick, type: 'button' },
    checkbox,
    checkbox ? null : avatarEl(c, 46, dotClass(c) || ''),
    h('span.main',
      h('div.name', c.nombre || 'Sin nombre'),
      h('div.sub', ...sub.filter(Boolean).flatMap((x, i) => (i ? [', ', x] : [x]))),
      extraSide !== null ? h('div.sub.visit', extraSide) : (store.anyVisits() ? h('div.sub.visit', visitText(c)) : null)),
    checkbox ? null : icon('chevron-right', 'chev')));
}

export function logo(size = 64) {
  return h('img.logo', { src: 'icons/icon-192.png', width: size, height: size, alt: '' });
}

// En el mapa del móvil, «Todavía no hay clientes» es solo un aviso: se cierra con «Entendido» y
// no vuelve a salir en este aparato (onDismiss). En la lista se queda como siempre.
export function emptyClients({ onDismiss = null } = {}) {
  if (!isDesktop() && onDismiss) {
    return h('div.empty.notice', { role: 'status' },
      logo(48),
      h('div.notice-text',
        h('h2', 'Todavía no hay clientes'),
        h('p', 'Cuando este móvil esté enlazado con el ordenador, aquí saldrán los clientes del Excel. Mientras, puedes añadir uno con «Añadir cliente».')),
      h('button.btn.btn-block.notice-ok', { type: 'button', onclick: onDismiss }, 'Entendido'));
  }
  if (!isDesktop()) {
    return h('div.empty',
      logo(72),
      h('h2', 'Todavía no hay clientes'),
      h('p', { style: { marginBottom: 0 } }, 'Cuando este móvil esté enlazado con el ordenador, aquí saldrán los clientes del Excel. Mientras, puedes añadir uno con el botón «Añadir cliente» de abajo.'));
  }
  return h('div.empty',
    logo(72),
    h('h2', 'Todavía no hay clientes'),
    h('p', 'Carga el Excel con los clientes y aparecerán en el mapa. También puedes añadirlos uno a uno.'),
    h('div.stack',
      h('button.btn.btn-primary.btn-block', { onclick: () => navigate('#/importar') }, icon('file-up'), 'Cargar Excel'),
      h('button.btn.btn-block', { onclick: () => navigate('#/nuevo') }, icon('plus'), 'Añadir cliente'),
      h('button.btn.btn-ghost.btn-block', { onclick: () => navigate('#/sincronizar') }, icon('link'), 'Enlazar con el móvil')));
}

// Enlace para llamar (solo en el móvil). Antes de llamar se pide confirmación.
export function phoneAttrs(c, phone, label = '') {
  return { 'data-nombre': c.nombre || '', 'data-numero': phone ? (label ? `${phone} (${label})` : phone) : '' };
}

// Notas y visitas de un cliente. Con editable, deja escribir, apuntar y borrar.
const noteDrafts = new Map();

export const noteDraft = {
  get: (id) => noteDrafts.get(id) || '',
  set: (id, v) => { if (v) noteDrafts.set(id, v); else noteDrafts.delete(id); },
};

// inForm: dentro de «Editar contacto», donde la nota nueva es un campo más del
// formulario y se guarda con «Guardar cambios»; aquí solo se apuntan visitas y se borran.
export function notesSection(id, { editable = false, hintEmpty = '', inForm = false } = {}) {
  const sec = h('section');
  function timeline(c) {
    const items = [
      ...activeNotes(c).map((n) => ({ kind: 'note', fecha: n.fecha, texto: n.texto, id: n.id })),
      ...(c.visitas || []).filter((v) => !v.borrada).map((v) => ({ kind: 'visit', fecha: v.fecha, texto: v.texto || '', id: v.id })),
    ];
    return items.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  }
  function visitButton() {
    return h('button.btn', {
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
        const v = store.addVisit(id, texto);
        toast('Visita apuntada', { action: 'Deshacer', onAction: () => { store.deleteVisit(id, v.id); render(); } });
        render();
      },
    }, icon('flag'), 'Apuntar visita de hoy');
  }
  function render() {
    const c = getClient(id);
    const hadFocus = !!(document.activeElement && sec.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA');
    clear(sec);
    if (!c) return;
    sec.append(h('h2.section-title', store.anyVisits() || editable ? 'Notas y visitas' : 'Notas'));
    if (editable && inForm) {
      sec.append(visitButton());
    } else if (editable) {
      // Lo que se está escribiendo se guarda aparte por si la pantalla se redibuja (p. ej. al sincronizar)
      const ta = h('textarea.input', { placeholder: 'Escribe aquí una nota', rows: 3, 'aria-label': 'Nueva nota', oninput: () => noteDrafts.set(id, ta.value) });
      ta.value = noteDrafts.get(id) || '';
      if (hadFocus) setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 0);
      sec.append(ta, h('div.row-2', { style: { marginTop: '0.6rem' } },
        h('button.btn.btn-primary', {
          type: 'button',
          onclick: () => {
            const t = ta.value.trim();
            if (!t) { ta.focus(); return; }
            store.addNote(id, t);
            noteDrafts.delete(id);
            toast('Nota guardada');
            render();
          },
        }, icon('sticky-note'), 'Guardar nota'),
        visitButton()));
    }
    const items = timeline(c);
    if (!items.length) {
      sec.append(h('p.hint', { style: { marginTop: '0.75rem' } }, hintEmpty || 'Todavía no hay notas.'));
      return;
    }
    sec.append(h('ul.notes', items.map((it) => h('li.note' + (it.kind === 'visit' ? '.visit' : ''),
      h('div.when',
        h('span', (it.kind === 'visit' ? 'Visita, ' : '') + formatDateLong(it.fecha) + ' (' + formatRelative(it.fecha) + ')'),
        editable ? h('button.del', {
          type: 'button',
          onclick: async () => {
            const ok = await confirmDialog({ title: it.kind === 'visit' ? '¿Borrar esta visita?' : '¿Borrar esta nota?', ok: 'Borrar', danger: true });
            if (!ok) return;
            if (it.kind === 'visit') store.deleteVisit(id, it.id);
            else { store.deleteNote(id, it.id); toast('Nota borrada', { action: 'Deshacer', onAction: () => { store.undeleteNote(id, it.id); render(); } }); }
            render();
          },
        }, 'Borrar') : null),
      it.texto ? h('div.txt', it.texto) : null))));
  }
  render();
  return sec;
}
