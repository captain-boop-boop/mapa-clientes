// Pestaña Más: Excel, copias de seguridad, casa, tamaño de letra, papelera, ayuda.
import { h, icon, clear, toast, textDialog, confirmDialog, pickFile, shareOrDownload, loadXLSX, todayStamp } from '../ui.js';
import * as store from '../store.js';
import { state, activeClients, deletedClients, reviewClients } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { exportWorkbook } from '../excel.js';
import { mergeClients, validateBackup } from '../merge.js';
import { formatRelative, formatDateLong, byName } from '../model.js';
import { header, logo } from './common.js';
import { runGeocoding } from '../geoqueue.js';
import * as sync from '../sync.js';

export async function sendBackup() {
  const data = store.backupData();
  // Se guarda como .txt porque Android solo deja compartir por WhatsApp
  // ciertos tipos de archivo, y el texto es uno de ellos.
  const blob = new Blob([JSON.stringify(data)], { type: 'text/plain' });
  const name = `copia-mis-clientes-${todayStamp()}.txt`;
  const res = await shareOrDownload(blob, name, 'Copia de Mis Clientes');
  if (res !== 'cancelled') {
    store.setMeta('lastBackup', new Date().toISOString());
    toast(res === 'shared' ? 'Copia enviada' : 'Copia guardada en Descargas');
  }
}

export async function restoreBackup() {
  const file = await pickFile('.txt,.json,text/plain,application/json');
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (e) {
    toast('Ese archivo no es una copia de Mis Clientes.');
    return;
  }
  const err = validateBackup(data);
  if (err) { toast(err); return; }
  const n = Object.values(data.clients).filter((c) => !c.borrado).length;
  const ok = await confirmDialog({
    title: 'Unir la copia',
    text: `La copia tiene ${n} clientes${data.exportado ? ` y es del ${formatDateLong(data.exportado)}` : ''}. Se juntará con lo que ya hay aquí sin borrar nada: se suman las notas y, si un cliente se cambió en los dos sitios, se queda el cambio más reciente.`,
    ok: 'Unir la copia',
  });
  if (!ok) return;
  const { clients, stats } = mergeClients(state.clients, data.clients);
  store.replaceClients(clients);
  if (!state.settings.casa && data.settings && data.settings.casa) store.setSetting('casa', data.settings.casa);
  store.askPersistence();
  runGeocoding();
  const parts = [];
  if (stats.nuevos) parts.push(`${stats.nuevos} nuevos`);
  if (stats.actualizados) parts.push(`${stats.actualizados} actualizados`);
  toast(parts.length ? `Copia unida: ${parts.join(', ')}` : 'Copia unida: no había nada nuevo');
}

export async function exportExcel() {
  try {
    const XLSX = await loadXLSX();
    const list = activeClients().sort(byName);
    const m = state.meta;
    const buf = exportWorkbook(list, XLSX, m.importHeaders && m.importMapping ? { headers: m.importHeaders, mapping: m.importMapping } : null);
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const res = await shareOrDownload(blob, `clientes-${todayStamp()}.xlsx`, 'Clientes');
    if (res === 'downloaded') toast('Excel guardado en Descargas');
  } catch (e) {
    toast('No se ha podido crear el Excel.');
  }
}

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
    const bad = activeClients().filter((c) => c.geo === 'fallo' || c.geo === 'pueblo').length;
    const backupAge = m.lastBackup ? formatRelative(m.lastBackup) : null;
    const backupOld = activeClients().length && (!m.lastBackup || (Date.now() - new Date(m.lastBackup)) > 30 * 86400000);

    // Con la sincronización activa, la copia en archivo deja de ser necesaria:
    // en el móvil pasa a Opciones avanzadas y ya no se recuerda cada mes.
    const linked = sync.isLinked();
    const backupInMain = !linked || isDesktop();
    const backupSection = h('section',
      h('h2.section-title', 'Copia de seguridad'),
      h('p.hint', linked
        ? 'Además de sincronizar, puedes guardar una copia en un archivo. Ojo: el archivo no va cifrado, guárdalo solo en sitios tuyos.'
        : 'Los datos se guardan solo en este aparato. Envíate una copia de vez en cuando (por correo, a ti mismo) y así no se pierde nada. El archivo no va cifrado: no se lo mandes a nadie más.'),
      h('ul.menu',
        item('share-2', 'Enviar copia de seguridad', backupAge ? `Última copia ${backupAge}` : 'Todavía no has hecho ninguna', sendBackup, backupOld && !linked ? 'Toca hacerla' : null),
        linked ? item('history', 'Historial de cambios', 'Cada cambio queda guardado: mira qué cambió y vuelve atrás si hace falta.', () => navigate('#/historial')) : null,
        item('archive-restore', 'Recuperar o unir una copia', 'Junta una copia con lo que hay aquí sin borrar nada.', restoreBackup)));

    const seg = (key, options) => h('div.segmented', options.map(([v, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(s[key] === v), onclick: () => { store.setSetting(key, v); render(); } }, label)));

    el.append(
      header(isDesktop() ? 'Más' : 'Ajustes', { back: !isDesktop(), backTo: '#/mapa' }),
      h('div.view-body',
        h('section.brand',
          logo(52),
          h('div',
            h('div.brand-name', 'Mis Clientes'),
            h('div.hint', `${activeClients().length} clientes, ${sync.isLinked() ? 'sincronizados y cifrados' : 'guardados solo en este aparato'}`))),
        !isDesktop() ? null : h('section',
          h('h2.section-title', 'Excel'),
          h('ul.menu',
            item('file-up', 'Cargar el Excel de clientes', m.lastImport ? `Última vez ${formatRelative(m.lastImport)}. Si lo vuelves a cargar, verás qué ha cambiado.` : 'Pon los clientes del Excel en el mapa.', () => navigate('#/importar')),
            item('file-spreadsheet', 'Ver la tabla de clientes', 'El Excel definitivo, con las columnas de tu Excel y lo apuntado en la app.', () => navigate('#/tabla')),
            item('file-down', 'Sacar un Excel con todo', 'Con las mismas columnas de tu Excel, más notas, visitas y posiciones.', exportExcel),
            item('list', 'Por revisar', reviewClients().length ? 'Cambios del Excel que dejaste para decidir más tarde.' : 'Nada pendiente.', () => navigate('#/revisar'), reviewClients().length ? String(reviewClients().length) : null))),
        h('section',
          h('h2.section-title', isDesktop() ? 'Móvil' : 'Ordenador'),
          h('ul.menu',
            item(sync.isLinked() ? 'refresh-cw' : 'link', isDesktop() ? 'Sincronizar con el móvil' : 'Sincronizar con el ordenador',
              sync.describeStatus().text, () => navigate('#/sincronizar'), sync.status.state === 'error' ? 'Revisar' : null),
            isDesktop() && sync.isLinked() && !m.codigoGuardado ? item('key-round', 'Guardar el código de recuperación', 'Para Samuel: sin él no se pueden recuperar los datos si se pierden los dos aparatos.', () => navigate('#/sincronizar'), 'Pendiente') : null)),
        backupInMain ? backupSection : null,
        h('section',
          h('h2.section-title', 'Ajustes'),
          h('ul.menu',
            isDesktop() ? null : item('file-spreadsheet', 'Ver la tabla de clientes', 'Todos los clientes en una tabla, como el Excel. Solo para mirar.', () => navigate('#/tabla')),
            item('smile', 'Saludo al abrir', s.saludo ? `«Buenos días, ${s.saludo}»` : 'Sin nombre', async () => {
              const v = await textDialog({ title: '¿Cómo te saludo al abrir la app?', text: 'Por ejemplo: Fernandito. Déjalo vacío para un saludo sin nombre.', value: s.saludo || '', ok: 'Guardar' });
              if (v === null) return;
              store.setSetting('saludo', v.slice(0, 30));
              toast(v ? `Te saludaré: «Buenos días, ${v.slice(0, 30)}»` : 'Saludo sin nombre');
            }),
            item('cloud-off', 'Mapa sin cobertura', 'Guardar el mapa en el aparato para verlo sin internet.', () => navigate('#/mapa-guardado')),
            item('house', 'Mi casa', s.casa ? (s.casa.label || 'Indicada en el mapa') : 'Para empezar o acabar las rutas en casa', () => navigate('#/casa')),
            bad ? item('triangle-alert', 'Clientes sin ubicar', 'Revisa los que no se han podido colocar en el mapa.', () => navigate('#/sin-ubicar'), String(bad)) : null,
            item('trash-2', 'Papelera', nDeleted ? `${nDeleted} ${nDeleted === 1 ? 'cliente borrado' : 'clientes borrados'}` : 'Vacía', () => navigate('#/papelera'))),
          h('div.field', { style: { marginTop: '1rem' } },
            h('label', 'Tamaño de la letra'),
            seg('font', [['normal', 'Normal'], ['grande', 'Grande'], ['muy-grande', 'Muy grande']])),
          ),
        h('section',
          h('ul.menu',
            item('circle-help', 'Cómo se usa', 'Explicación rápida de cada pantalla.', () => navigate('#/ayuda')))),
        h('section',
          h('details',
            h('summary', { style: { cursor: 'pointer', fontWeight: 700, minHeight: '3rem', display: 'flex', alignItems: 'center' } }, 'Opciones avanzadas'),
            h('div.stack', { style: { marginTop: '0.5rem' } },
              backupInMain ? null : backupSection,
              h('p.hint', `${activeClients().length} clientes guardados en este aparato.`),
              h('button.btn.btn-danger.btn-block', {
                onclick: async () => {
                  const ok = await confirmDialog({ title: '¿Borrar todos los datos?', text: sync.isLinked() ? `Se borran todos los clientes, notas y visitas de este aparato y se desenlaza de ${isDesktop() ? 'el móvil' : 'el ordenador'}. Lo que haya en el otro aparato no se toca.` : 'Se borran todos los clientes, notas y visitas de este aparato. No se puede deshacer. Haz antes una copia de seguridad.', ok: 'Sí, borrar todo', danger: true });
                  if (!ok) return;
                  const ok2 = await confirmDialog({ title: '¿Seguro?', text: 'Última oportunidad: se perderá todo lo que no esté en una copia.', ok: 'Borrar todo definitivamente', danger: true });
                  if (!ok2) return;
                  if (sync.isLinked()) await sync.unlink();
                  await store.wipeAll();
                  toast('Datos borrados');
                  render();
                },
              }, icon('trash-2'), 'Borrar todos los datos'),
              h('p.hint', 'Mis Clientes. Mapa: OpenFreeMap, OpenMapTiles y OpenStreetMap. Direcciones: CartoCiudad (IGN) y OpenStreetMap. Rutas: OSRM.'))))));
  }

  ctx.subscribe((reason) => { if (['clients', 'meta', 'settings'].includes(reason)) render(); });
  const off = sync.onStatus(() => render());
  render();
  return { el, layout: 'panel', cleanup: off };
}
