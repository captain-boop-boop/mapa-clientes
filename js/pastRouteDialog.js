// «¿A quién visitaste ayer?»: si una ruta de otro día se quedó sin apuntar,
// al abrir la app se pregunta a cuáles fue. Lo marcado se guarda como visita de
// ese día; lo demás puede quedarse en la ruta de hoy.
import { h, openModal, toast, afterModalClosed } from './ui.js';
import * as store from './store.js';
import { state } from './store.js';
import { avatarEl } from './avatar.js';
import { pendingPastRoute, dayLabel, visitDateFor, dayKey } from './pastRoute.js';

let askedDay = null; // una vez al día como mucho, aunque la app siga abierta de un día para otro

function listNames(cs) {
  const names = cs.map((c) => c.nombre);
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' y ' + names[names.length - 1] : names[0];
}

function askKeep(rest) {
  return new Promise((resolve) => {
    let answered = false;
    openModal((close) => {
      const finish = (v) => { answered = true; close(); resolve(v); };
      const n = rest.length;
      return h('div.past-route',
        h('h2', n === 1 ? 'Te faltó 1 cliente' : `Te faltaron ${n} clientes`),
        h('p', listNames(rest) + '.'),
        h('p', n === 1 ? '¿Lo dejo en la ruta para hoy?' : '¿Los dejo en la ruta para hoy?'),
        h('div.stack',
          h('button.btn.btn-primary.btn-block', { onclick: () => finish(true) }, n === 1 ? 'Sí, déjalo en la ruta' : 'Sí, déjalos en la ruta'),
          h('button.btn.btn-block', { onclick: () => finish(false) }, 'No, vacía la ruta')));
    });
    // Cerrar sin contestar: se quedan en la ruta (no se pierde nada)
    const obs = new MutationObserver(() => {
      if (!document.querySelector('#modal-root .modal-back')) { obs.disconnect(); if (!answered) resolve(true); }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

export function askPastRoute() {
  if (askedDay === dayKey(new Date())) return;
  const p = pendingPastRoute(state.route, state.clients);
  if (!p) return;
  if (document.querySelector('#modal-root .modal-back')) return; // ya hay otra pregunta abierta
  askedDay = dayKey(new Date());
  document.querySelector('.greeting')?.remove();
  const clients = p.pending.map((id) => state.clients[id]);
  const when = dayLabel(p.usada);
  const marked = new Set();

  openModal((close) => {
    const save = h('button.btn.btn-primary.btn-block', { type: 'button' });
    const refresh = () => {
      const n = marked.size;
      save.textContent = n === 0 ? 'No fui a ninguno' : n === 1 ? 'Apuntar 1 visita' : `Apuntar ${n} visitas`;
    };
    const rows = clients.map((c) => {
      const box = h('input', { type: 'checkbox', 'aria-label': c.nombre });
      box.addEventListener('change', () => { if (box.checked) marked.add(c.id); else marked.delete(c.id); row.classList.toggle('on', box.checked); refresh(); });
      const row = h('label.past-row', box, avatarEl(c, 40), h('span.past-name', h('b', c.nombre), c.poblacion ? h('span', c.poblacion) : null));
      return row;
    });
    refresh();
    save.addEventListener('click', async () => {
      const ids = clients.filter((c) => marked.has(c.id)).map((c) => c.id);
      close();
      const restIds = clients.filter((c) => !marked.has(c.id)).map((c) => c.id);
      let keep = false;
      if (restIds.length) { await afterModalClosed(); keep = await askKeep(restIds.map((id) => state.clients[id])); }
      store.resolvePastRoute(ids, visitDateFor(p.usada), { keepRest: keep });
      const n = ids.length;
      const bits = [];
      if (n) bits.push(n === 1 ? 'Apuntada 1 visita' : `Apuntadas ${n} visitas`);
      if (restIds.length) bits.push(keep ? 'los que faltan siguen en la ruta' : 'ruta vacía');
      toast(bits.length ? bits.join(', ').replace(/^./, (x) => x.toUpperCase()) + '.' : 'Ruta vacía.');
    });
    return h('div.past-route',
      h('h2', `¿A quién visitaste ${when}?`),
      h('p.hint', 'Marca los que sí. Así queda apuntado cuándo fuiste.'),
      h('div.past-list', rows),
      h('div.stack',
        save,
        h('button.btn.btn-block.btn-ghost', { type: 'button', onclick: () => { store.postponePastRoute(); close(); toast('Vale, te pregunto mañana.'); } }, 'Todavía no he hecho esa ruta')));
  });
}
