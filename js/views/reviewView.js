// Por revisar: datos que el Excel y la app tienen distintos y que aún no se han decidido.
// Una tarjeta por dato, con «Nuevo:» y «Antiguo:» y los mismos botones que al subir el Excel.
// En el móvil las tarjetas se ven sin botones: «Esto se decide en el ordenador.»
import { h, icon, clear } from '../ui.js';
import { reviewClients } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { byName } from '../model.js';
import { header } from './common.js';
import { reviewBoard, clientEntries } from './reviewCards.js';

export default function reviewView(ctx) {
  const el = h('div.view');
  const body = h('div.view-body');
  const readOnly = !isDesktop();
  const board = reviewBoard(() => reviewClients().sort(byName).flatMap(clientEntries), { link: true, readOnly, onChange: () => render(false) });

  function render(again = true) {
    if (again) board.render();
    clear(body);
    if (!board.el.childElementCount) {
      body.append(h('div.empty', icon('circle-check'), h('h2', 'No hay nada por revisar'),
        h('p', readOnly
          ? 'Cuando un dato cambie en el Excel y también en la app, aparecerá aquí. Se decide en el ordenador.'
          : 'Cuando un dato cambie en el Excel y también en la app, aparecerá aquí para que elijas con cuál te quedas.'),
        h('div.stack', h('button.btn.btn-block', { type: 'button', onclick: () => navigate('#/clientes') }, 'Ver los clientes'))));
      return;
    }
    const n = board.pending();
    const distintos = `${n === 1 ? 'Este dato es distinto' : `Estos ${n} datos son distintos`} en el Excel y en la app.`;
    body.append(
      ...(readOnly
        ? [h('p.hint', distintos), h('p.decide-pc', icon('laptop'), h('span', 'Esto se decide en el ordenador.'))]
        : [h('p.hint', n
          ? `${distintos} Elige con cuál me quedo. No hay prisa: ${n === 1 ? 'puede' : 'pueden'} quedarse aquí el tiempo que quieras.`
          : 'Ya está todo decidido.')]),
      board.el);
  }

  el.append(header('Por revisar', { back: true, backTo: '#/clientes' }), body);
  ctx.subscribe((reason) => { if (reason === 'clients') render(); });
  render(false);
  return { el, layout: 'panel' };
}
