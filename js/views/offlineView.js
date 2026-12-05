// Ajustes → Mapa sin cobertura: guardar el mapa en el aparato.
import { h, icon, clear, toast, confirmDialog } from '../ui.js';
import { state, activeClients } from '../store.js';
import { hasLocation, formatDateLong } from '../model.js';
import { header } from './common.js';
import { saveMap, savedInfo, deleteSavedMap, pendingCount } from '../offlineMap.js';

const mb = (b) => (b / (1024 * 1024)).toFixed(b < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',') + ' MB';

function points() {
  const pts = activeClients().filter(hasLocation).map((c) => ({ lat: c.lat, lng: c.lng }));
  const casa = state.settings.casa;
  if (casa && Number.isFinite(casa.lat)) pts.push({ lat: casa.lat, lng: casa.lng });
  return pts;
}

export default function offlineView() {
  const el = h('div.view');
  const body = h('div.view-body');
  let busy = null; // AbortController mientras se guarda

  async function render() {
    clear(body);
    const info = await savedInfo();
    const falta = await pendingCount(points());
    body.append(
      h('section',
        h('div.sync-status' + (info && !info.pendientes ? '.tone-ok' : '.tone-off'), { role: 'status' },
          icon(info && !info.pendientes ? 'cloud-check' : 'cloud-off'),
          h('div',
            h('div.t', info ? `Mapa guardado el ${formatDateLong(info.fecha)}` : 'El mapa todavía no está guardado'),
            info ? h('div.s', `${info.tiles.toLocaleString('es-ES')} trozos, ${mb(info.bytes)}`) : null)),
        h('p.hint', { style: { marginTop: '0.8rem' } },
          'Así el mapa se ve aunque no haya cobertura (polígonos, garajes, pueblos). Se guarda toda la Comunidad de Madrid con poco detalle y, con las calles, la zona de alrededor de cada cliente.')),
      h('section.stack',
        falta === 0
          ? h('p.hint', 'Está todo guardado. Si añades clientes nuevos en otras zonas, vuelve aquí para guardar su zona.')
          : h('button.btn.btn-primary.btn-block', { type: 'button', onclick: start }, icon('download'), info ? 'Guardar lo que falta' : 'Guardar el mapa'),
        falta ? h('p.hint', `Faltan unos ${falta.toLocaleString('es-ES')} trozos. Tarda unos minutos y gasta datos: mejor con wifi. Si queda más, se sigue con otra pulsación.`) : null,
        info ? h('button.btn.btn-ghost.btn-block', {
          type: 'button',
          onclick: async () => {
            const ok = await confirmDialog({ title: '¿Borrar el mapa guardado?', text: 'Se libera espacio en el móvil. Con internet el mapa se sigue viendo igual.', ok: 'Sí, borrar', cancel: 'No, cancelar', danger: true });
            if (!ok) return;
            await deleteSavedMap();
            toast('Mapa guardado borrado');
            render();
          },
        }, 'Borrar el mapa guardado') : null));
  }

  async function start() {
    if (busy) return;
    busy = new AbortController();
    clear(body);
    const bar = h('div', { style: { width: '0%' } });
    const label = h('p.hint', 'Empezando…');
    body.append(h('section',
      h('h2.section-title', 'Guardando el mapa'),
      h('div.progress', bar),
      label,
      h('div.stack', { style: { marginTop: '1rem' } },
        h('button.btn.btn-block', { type: 'button', onclick: () => busy && busy.abort() }, 'Parar'))));
    try {
      const info = await saveMap(points(), {
        signal: busy.signal,
        onProgress: ({ done, total, bytes }) => {
          bar.style.width = total ? `${Math.round((done / total) * 100)}%` : '100%';
          label.textContent = `${done.toLocaleString('es-ES')} de ${total.toLocaleString('es-ES')} trozos, ${mb(bytes)}`;
        },
      });
      if (info.cancelado) toast('Parado. Lo guardado hasta ahora se queda.');
      else if (info.pendientes) toast('Guardado. Queda algo más: pulsa «Guardar lo que falta» cuando quieras.');
      else toast('Mapa guardado: ya se ve sin cobertura');
    } catch (e) {
      toast(navigator.onLine === false ? 'Hace falta internet para guardar el mapa.' : 'No se ha podido guardar el mapa. Inténtalo más tarde.');
    } finally {
      busy = null;
      render();
    }
  }

  el.append(header('Mapa sin cobertura', { back: true, backTo: '#/mas' }), body);
  render();
  return { el, layout: 'panel', cleanup: () => busy && busy.abort() };
}
