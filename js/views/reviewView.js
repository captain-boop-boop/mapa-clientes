// Por revisar: cambios del Excel que se dejaron para decidir más tarde.
import { h, icon, clear, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { reviewClients } from '../store.js';
import { reviewItems } from '../importer.js';
import { navigate } from '../app.js';
import { formatDateLong, byName } from '../model.js';
import { header } from './common.js';
import { runGeocoding, pendingCount } from '../geoqueue.js';

const val = (v) => (v ? h('span', v) : h('i', 'vacío'));

export default function reviewView(ctx) {
  const el = h('div.view');
  const body = h('div.view-body');

  async function decide(c, choice) {
    const items = reviewItems(c);
    const excel = choice === 'excel';
    const ok = await confirmDialog({
      title: excel ? `¿Usar lo del Excel en ${c.nombre}?` : `¿Quedarte con lo que tienes en ${c.nombre}?`,
      text: excel
        ? `Se cambiará: ${items.map((x) => x.label.toLowerCase()).join(', ') || 'la posición en el mapa'}. Las notas y visitas no se tocan.`
        : 'Se descartan los cambios del Excel para este cliente y se queda como está ahora.',
      ok: excel ? 'Sí, usar lo del Excel' : 'Sí, quedarme con lo mío',
      cancel: 'No, cancelar',
    });
    if (!ok) return;
    const before = store.resolveReview(c.id, choice);
    if (pendingCount()) runGeocoding(); // una dirección nueva se busca en el mapa ya
    toast(excel ? `${c.nombre}: cambiado` : `${c.nombre}: se queda como estaba`, {
      action: 'Deshacer',
      onAction: () => { store.undoReview(before); toast('Deshecho'); },
    });
  }

  function card(c) {
    const items = reviewItems(c);
    return h('article.review-card',
      h('header',
        h('button.linkish', { type: 'button', onclick: () => navigate('#/cliente/' + c.id) }, h('b', c.nombre)),
        h('div.hint', [c.poblacion, c.revisar.fecha ? `Excel del ${formatDateLong(c.revisar.fecha)}` : null].filter(Boolean).join('. '))),
      h('table.review-table',
        h('thead', h('tr', h('th', ''), h('th', 'Ahora'), h('th', 'En el Excel'))),
        h('tbody',
          ...items.map((x) => h('tr', h('th', x.label), h('td.now', val(x.ahora)), h('td.new', val(x.despues)))),
          c.revisar.coords ? h('tr', h('th', 'Posición'), h('td.now', 'la de ahora'), h('td.new', 'nueva')) : null)),
      h('div.row-2',
        h('button.btn.btn-primary', { type: 'button', onclick: () => decide(c, 'excel') }, icon('file-spreadsheet'), 'Usar lo del Excel'),
        h('button.btn', { type: 'button', onclick: () => decide(c, 'mio') }, icon('user'), 'Quedarme con lo mío')));
  }

  function render() {
    clear(body);
    const list = reviewClients().sort(byName);
    if (!list.length) {
      body.append(h('div.empty', icon('circle-check'), h('h2', 'No hay nada por revisar'),
        h('p', 'Cuando cargues un Excel y dejes algún cambio para más tarde, aparecerá aquí.'),
        h('div.stack', h('button.btn.btn-block', { type: 'button', onclick: () => navigate('#/clientes') }, 'Ver los clientes'))));
      return;
    }
    body.append(
      h('p.hint', `${list.length === 1 ? 'Este cliente tiene' : `Estos ${list.length} clientes tienen`} datos distintos en el Excel y en la app. Elige con qué te quedas. No hay prisa: puedes dejarlos aquí el tiempo que quieras.`),
      ...list.map(card));
  }

  el.append(header('Por revisar', { back: true, backTo: '#/clientes' }), body);
  ctx.subscribe((reason) => { if (reason === 'clients') render(); });
  render();
  return { el, layout: 'panel' };
}
