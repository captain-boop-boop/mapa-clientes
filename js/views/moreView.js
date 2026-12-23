// Ajustes (los tres puntos del buscador): cómo va la sincronización, el mapa sin internet, historial,
// papelera, letra, tema (claro u oscuro) y ayuda.
import { h, icon, clear } from '../ui.js';
import * as store from '../store.js';
import { state, activeClients, deletedClients } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { header, logo } from './common.js';
import * as sync from '../sync.js';
import { VERSION } from '../version.js';
import { updateReady, onUpdate } from '../update.js';
import { loadMapStatus, mapStatusKnown, mapStatusLine, mapRowLine, isSavingMap, saveMapTap, onMapStatus } from '../mapSave.js';

function item(ic, title, sub, onclick, tag = null) {
  return h('li', h('button.menu-item', { type: 'button', onclick },
    icon(ic),
    h('span.main', h('div.t', title), sub ? h('div.s', sub) : null),
    tag ? h('span.tag', tag) : null,
    icon('chevron-right', 'chev')));
}

export default function moreView(ctx) {
  const el = h('div.view');

  function render() {
    clear(el);
    const s = state.settings;
    const m = state.meta;
    const nDeleted = deletedClients().length;
    const linked = sync.isLinked();
    const other = isDesktop() ? 'el móvil' : 'el ordenador';

    const seg = (key, options) => h('div.segmented', options.map(([v, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(s[key] === v), onclick: () => { store.setSetting(key, v); render(); } }, label)));

    // Enlazado: una línea de estado. Sin enlazar: el botón para enlazar (lo usa Samuel al instalar).
    const syncRow = linked
      ? h('div.sync-line',
        icon(sync.status.state === 'error' ? 'triangle-alert' : 'refresh-cw'),
        h('span.main', h('div.t', `Sincronizado con ${other}`), h('div.s', sync.describeStatus().text)),
        h('button.btn.small.sync-details', { type: 'button', onclick: () => navigate('#/sincronizar') }, sync.status.state === 'error' ? 'Revisar' : 'Detalles'))
      : h('ul.menu', item('link', isDesktop() ? 'Sincronizar con el móvil' : 'Sincronizar con el ordenador', sync.describeStatus().text, () => navigate('#/sincronizar')));

    el.append(
      header('Ajustes', { backTo: isDesktop() ? '#/clientes' : '#/mapa' }),
      h('div.view-body',
        h('section.brand',
          logo(52),
          h('div',
            h('div.brand-name', 'Mis Clientes'),
            h('div.hint', `${activeClients().length} clientes, ${linked ? 'sincronizados y cifrados' : 'guardados solo en este aparato'}`))),
        updateReady() ? h('section', h('ul.menu', item('refresh-cw', 'Hay una versión nueva', 'Toca para ponerla ahora. Si no, se pone sola la próxima vez que abras la app.', () => store.flush().finally(() => location.reload())))) : null,
        h('section',
          h('h2.section-title', isDesktop() ? 'Móvil' : 'Ordenador'),
          syncRow,
          isDesktop() && linked && !m.codigoGuardado ? h('ul.menu', item('key-round', 'Guardar el código de recuperación', 'Para Samuel: sin él no se pueden recuperar los datos si se pierden los dos aparatos.', () => navigate('#/sincronizar'), 'Pendiente')) : null),
        // El mapa sin internet: se guarda solo al pulsar (normas de OpenFreeMap, ver tilePlan.js)
        mapStatusKnown() ? h('section.map-save',
          h('ul.menu', h('li', h('button.menu-item', { type: 'button', disabled: isSavingMap(), onclick: () => saveMapTap() },
            icon('download'),
            h('span.main', h('div.t', mapRowLine()), h('div.s', mapStatusLine())))))) : null,
        h('section',
          h('h2.section-title', 'Ajustes'),
          h('ul.menu',
            linked ? item('history', 'Historial de cambios', isDesktop() ? 'Cada cambio queda guardado: mira qué cambió y vuelve atrás si hace falta.' : 'Cada cambio queda guardado: mira qué cambió.', () => navigate('#/historial')) : null,
            item('trash-2', 'Papelera', nDeleted ? `${nDeleted} ${nDeleted === 1 ? 'cliente borrado' : 'clientes borrados'}` : 'Vacía', () => navigate('#/papelera'))),
          h('div.field', { style: { marginTop: '1rem' } },
            h('label', 'Tamaño de la letra'),
            seg('font', [['normal', 'Normal'], ['grande', 'Grande'], ['muy-grande', 'Muy grande']])),
          // Claro u oscuro: solo en este aparato y al momento (main.js lo pone en <html>)
          h('div.field',
            h('label', 'Tema'),
            seg('tema', [['oscuro', 'Oscuro'], ['claro', 'Claro']]))),
        h('section',
          h('ul.menu',
            item('circle-help', 'Cómo se usa', 'Explicación rápida de cada pantalla.', () => navigate('#/ayuda')))),
        h('section',
          h('details',
            h('summary', { style: { cursor: 'pointer', fontWeight: 700, minHeight: '3rem', display: 'flex', alignItems: 'center' } }, 'Acerca de'),
            h('div.stack', { style: { marginTop: '0.5rem' } },
              h('p.hint', 'Mis Clientes. Mapa: OpenFreeMap, OpenMapTiles y OpenStreetMap. Direcciones: CartoCiudad (IGN) y OpenStreetMap. Rutas: OSRM.'),
              h('p.hint', `Versión ${VERSION}`))))));
  }

  ctx.subscribe((reason) => { if (['clients', 'meta', 'settings'].includes(reason)) render(); });
  const offSync = sync.onStatus(() => render());
  const offMap = onMapStatus(() => render());
  const offUpdate = onUpdate(() => render());
  loadMapStatus();
  render();
  return { el, layout: 'panel', cleanup: () => { offSync(); offMap(); offUpdate(); } };
}
