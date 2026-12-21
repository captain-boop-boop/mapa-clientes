// Pequeñas utilidades de interfaz: crear elementos, iconos, avisos y diálogos.
import { ICONS } from './icons-data.js';

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = 'ico' + (cls ? ' ' + cls : '');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return span;
}

// h('button.btn.btn-primary', {onclick}, icon('x'), 'Texto')
export function h(tag, attrs, ...children) {
  let [name, ...classes] = tag.split('.');
  let id = null;
  if (name.includes('#')) [name, id] = name.split('#');
  const el = document.createElement(name || 'div');
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list' && k !== 'form' && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// ---------- Avisos ----------

let toastTimer = null;
export function toast(message, opts = {}) {
  const root = document.getElementById('toast-root');
  clear(root);
  clearTimeout(toastTimer);
  const el = h('div.toast', { role: 'status' }, h('span.msg', message));
  if (opts.action) {
    el.appendChild(h('button', {
      onclick: () => { clear(root); opts.onAction && opts.onAction(); },
    }, opts.action));
  }
  root.appendChild(el);
  toastTimer = setTimeout(() => el.remove(), opts.duration || (opts.action ? 7000 : 3500));
}

// ---------- Diálogos ----------

// Al cerrar un diálogo se deshace su entrada del historial; hay que esperar
// a que termine antes de navegar a otra pantalla.
let backPending = null;
export function afterModalClosed() { return backPending || Promise.resolve(); }

export function openModal(build, { dismissable = true } = {}) {
  const root = document.getElementById('modal-root');
  clear(document.getElementById('toast-root'));
  let closed = false;
  const back = h('div.modal-back');
  const box = h('div.modal', { role: 'dialog', 'aria-modal': 'true' });
  back.appendChild(box);
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', onPop);
    if (history.state && history.state.modal) {
      backPending = new Promise((res) => {
        const f = () => { window.removeEventListener('popstate', f); backPending = null; res(); };
        window.addEventListener('popstate', f);
        setTimeout(f, 600);
      });
      history.back();
    }
  };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
  // El botón atrás de Android cierra el diálogo en vez de salir de la pantalla
  const onPop = () => { if (!closed) { closed = true; back.remove(); window.removeEventListener('keydown', onKey); window.removeEventListener('popstate', onPop); } };
  history.pushState({ modal: true, depth: (history.state && history.state.depth) || 0 }, '');
  window.addEventListener('popstate', onPop);
  window.addEventListener('keydown', onKey);
  if (dismissable) back.addEventListener('click', (e) => { if (e.target === back) close(); });
  append(box, [build(close)]);
  root.appendChild(back);
  const first = box.querySelector('textarea, input, .btn-primary, .btn');
  if (first) setTimeout(() => first.focus(), 50);
  return close;
}

// dismiss: lo que vale cerrar tocando fuera o con «atrás» (por defecto, como cancelar).
// En las preguntas de peligro (borrar, vaciar…) la salida es siempre «No, cancelar».
export function confirmDialog({ title, text, ok = 'Aceptar', cancel, danger = false, dismiss = false }) {
  if (cancel == null) cancel = danger ? 'No, cancelar' : 'Cancelar';
  return new Promise((resolve) => {
    let answered = false;
    const done = (v, close) => { answered = true; close(); resolve(v); };
    openModal((close) => {
      const frag = h('div',
        h('h2', title),
        text ? h('p', text) : null,
        h('div.stack',
          h('button.btn.btn-block' + (danger ? '.btn-danger' : '.btn-primary'), { onclick: () => done(true, close) }, ok),
          h('button.btn.btn-block.btn-ghost', { onclick: () => done(false, close) }, cancel)));
      return frag;
    });
    // Si se cierra tocando fuera, cuenta como cancelar
    const obs = new MutationObserver(() => {
      if (!document.querySelector('#modal-root .modal-back')) { obs.disconnect(); if (!answered) resolve(dismiss); }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

export function textDialog({ title, text, placeholder = '', ok = 'Guardar', cancel = 'Cancelar', skip = null, value = '' }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal((close) => {
      const ta = h('textarea.input', { placeholder, rows: 4 });
      ta.value = value;
      const finish = (v) => { answered = true; close(); resolve(v); };
      return h('div',
        h('h2', title),
        text ? h('p.hint', text) : null,
        ta,
        h('div.stack',
          h('button.btn.btn-block.btn-primary', { onclick: () => finish(ta.value.trim()) }, ok),
          skip ? h('button.btn.btn-block', { onclick: () => finish('') }, skip) : null,
          h('button.btn.btn-block.btn-ghost', { onclick: () => finish(null) }, cancel)));
    });
    const obs = new MutationObserver(() => {
      if (!document.querySelector('#modal-root .modal-back')) { obs.disconnect(); if (!answered) resolve(null); }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

// ---------- Archivos ----------

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, style: { display: 'none' } });
    input.addEventListener('change', () => { resolve(input.files[0] || null); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: { display: 'none' } });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

// En Android abre el menú de compartir (WhatsApp, correo, Drive...). Si no se puede, descarga.
export async function shareOrDownload(blob, filename, title) {
  try {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return 'shared';
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

let xlsxPromise = null;
export function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxPromise) {
    xlsxPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/xlsx.full.min.js';
      s.onload = () => resolve(window.XLSX);
      s.onerror = () => { xlsxPromise = null; reject(new Error('No se pudo cargar el lector de Excel')); };
      document.head.appendChild(s);
    });
  }
  return xlsxPromise;
}

export function todayStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
