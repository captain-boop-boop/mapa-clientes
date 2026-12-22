// Sincronizar (Ajustes → Sincronizar) y Enlazar (al escanear el código QR).
import { h, icon, clear, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { activeClients, state } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { header } from './common.js';
import * as sync from '../sync.js';
import { parsePairing, parseRepo } from '../syncCore.js';
import qrcode from '../../vendor/qrcode.mjs';

const otro = () => (isDesktop() ? 'el móvil' : 'el ordenador');
const delOtro = () => (isDesktop() ? 'del móvil' : 'del ordenador');
const alOtro = () => (isDesktop() ? 'al móvil' : 'al ordenador');

// Código QR dibujado como SVG (oscuro sobre blanco, como piden las cámaras)
async function askSaved(text) {
  const ok = await confirmDialog({ title: '¿Lo has guardado?', text, ok: 'Sí, ya está guardado', cancel: 'Todavía no' });
  if (ok) { store.setMeta('codigoGuardado', new Date().toISOString()); toast('Hecho. Puedes guardarlo también en otro sitio.'); }
  return ok;
}

// Hoja para imprimir con el código de recuperación (texto y código QR)
function printRecovery(text) {
  document.getElementById('print-sheet')?.remove();
  const chunks = text.match(/.{1,48}/g) || [text];
  const sheet = h('div#print-sheet.print-code',
    h('h1', 'Código de recuperación de Mis Clientes'),
    h('p', `Impreso el ${new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}. Guárdalo en un sitio seguro y no se lo enseñes a nadie.`),
    h('p', 'Sirve para recuperar los clientes si se pierden el móvil y el ordenador a la vez, o para volver atrás con ayuda de Claude. Si alguien lo consigue, puede ver los datos: en ese caso, crea una llave nueva de GitHub y vuelve a activar la sincronización.'),
    h('div.pc-qr', qrSvg(text)),
    h('pre.pc-text', chunks.join('\n')));
  document.body.append(sheet);
  const done = () => { sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  requestAnimationFrame(() => setTimeout(() => window.print(), 30));
}

export function qrSvg(text) {
  const qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const m = 4;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  }
  const size = n + m * 2;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Código para enlazar otro aparato');
  svg.innerHTML = `<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#1f2933"/>`;
  return svg;
}

function statusCard() {
  const st = sync.describeStatus();
  const ic = { ok: 'cloud-check', busy: 'refresh-cw', error: 'triangle-alert', offline: 'cloud-off', off: 'unlink' }[st.tone];
  return h(`div.sync-status.tone-${st.tone}`, { role: 'status' },
    icon(ic),
    h('div', h('div.t', st.text), sync.linkedRepo() && isDesktop() ? h('div.s', `Repositorio privado ${sync.linkedRepo()}`) : null));
}

function errorText(e) {
  if (!e) return 'No se ha podido.';
  if (e.kind === 'offline') return 'No hay internet. Prueba cuando haya conexión.';
  return e.message || 'No se ha podido.';
}

function pasteLinkBlock(onDone) {
  const ta = h('textarea.input', { rows: 3, placeholder: 'Pega aquí el enlace', 'aria-label': 'Enlace de otro aparato', autocomplete: 'off', spellcheck: 'false' });
  const msg = h('p.form-error', { hidden: true });
  const btn = h('button.btn.btn-block', {
    type: 'button',
    onclick: async () => {
      const raw = ta.value.trim();
      const m = raw.match(/[?&]d=([A-Za-z0-9_-]+)/);
      const p = parsePairing(m ? m[1] : raw.replace(sync.QR_PREFIX, ''));
      if (!p) { msg.hidden = false; msg.textContent = 'Ese enlace no es de Mis Clientes o está cortado.'; return; }
      btn.disabled = true;
      msg.hidden = true;
      try {
        await sync.link(p);
        toast('Aparato enlazado');
        onDone();
      } catch (e) {
        msg.hidden = false;
        msg.textContent = errorText(e);
      } finally { btn.disabled = false; }
    },
  }, icon('link'), 'Enlazar con este enlace');
  return h('details.sync-paste',
    h('summary', 'Tengo un enlace de otro aparato'),
    h('div.stack', { style: { marginTop: '0.6rem' } }, ta, msg, btn));
}

export function syncView(ctx) {
  const el = h('div.view');
  let showQr = false;
  let moreOpen = false;  // «Más opciones» sigue abierto aunque la pantalla se redibuje al sincronizar

  function setupForm() {
    const repo = h('input', { id: 'sync-repo', value: 'captain-boop-boop/mapa-clientes-datos', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' });
    const token = h('input', { id: 'sync-token', type: 'password', autocomplete: 'off', placeholder: 'github_pat_…', spellcheck: 'false' });
    const msg = h('p.form-error', { hidden: true });
    const btn = h('button.btn.btn-primary.btn-block', {
      type: 'button',
      onclick: async () => {
        msg.hidden = true;
        if (!parseRepo(repo.value)) { msg.hidden = false; msg.textContent = 'Escribe el repositorio así: usuario/nombre.'; return; }
        btn.disabled = true;
        btn.lastChild.textContent = 'Comprobando…';
        try {
          try {
            await sync.setup({ repo: repo.value, token: token.value });
          } catch (e) {
            if (e.kind !== 'existe') throw e;
            const ok = await confirmDialog({
              title: '¿Empezar de nuevo en GitHub?',
              text: 'Ese repositorio ya tiene datos de Mis Clientes cifrados con otra clave. Si sigues, se guardan los de este ordenador con una clave nueva (GitHub conserva lo anterior en su historial) y el móvil tendrá que volver a enlazarse. Lo que haya en el móvil no se pierde: se unirá al enlazarlo.',
              ok: 'Sí, empezar de nuevo',
              cancel: 'No, cancelar',
              danger: true,
            });
            if (!ok) return;
            await sync.setup({ repo: repo.value, token: token.value }, { overwrite: true });
          }
          token.value = '';
          showQr = 'text';
          toast('Sincronización activada');
          render();
        } catch (e) {
          msg.hidden = false;
          msg.textContent = errorText(e);
        } finally {
          btn.disabled = false;
          if (btn.isConnected) btn.lastChild.textContent = 'Activar la sincronización';
        }
      },
    }, icon('shield-check'), h('span', 'Activar la sincronización'));
    return h('section',
      h('h2.section-title', 'Activar en este ordenador'),
      h('div.field', h('label', { for: 'sync-repo' }, 'Repositorio privado de GitHub'), repo),
      h('div.field',
        h('label', { for: 'sync-token' }, 'Llave de GitHub (token)'),
        token,
        h('div.sample', 'Llave de grano fino con permiso de Contenidos (leer y escribir) solo para ese repositorio.')),
      msg,
      btn);
  }

  function linkedBlock() {
    const url = sync.pairingUrl();
    const text = sync.pairingText();
    return [
      h('section',
        h('button.btn.btn-block', {
          type: 'button',
          onclick: async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            await sync.syncNow();
            b.disabled = false;
            render();
          },
        }, icon('refresh-cw'), 'Sincronizar ahora')),
      h('section',
        h('h2.section-title', 'Enlazar otro aparato'),
        showQr
          ? h('div.qr-box',
            showQr === 'url'
              ? h('div.qr', { dataset: { url } }, qrSvg(url))
              : h('div.qr', { dataset: { text } }, qrSvg(text)),
            showQr === 'url'
              ? h('ol.qr-steps',
                h('li', `Abre la cámara ${delOtro()}.`),
                h('li', 'Apunta a este código y toca el enlace que aparece.'),
                h('li', 'En la app que se abre, toca «Sí, enlazar».'))
              : h('ol.qr-steps',
                h('li', `En ${otro()}, abre Mis Clientes y entra en Ajustes (los tres puntos junto al buscador), ${isDesktop() ? 'Sincronizar con el ordenador' : 'Sincronizar con el móvil'}.`),
                h('li', 'Pulsa «Escanear el código» y apunta a este código.'),
                h('li', 'Toca «Sí, enlazar».')),
            h('p.hint', 'Este código da acceso a los datos: no le hagas foto ni lo mandes a nadie.'),
            showQr === 'url' ? null : h('button.btn.btn-ghost.btn-block', {
              type: 'button',
              onclick: async () => {
                const ok = await confirmDialog({
                  title: '¿Usar el código con enlace?',
                  text: 'Solo si el otro aparato no puede escanear desde la app. Ese enlace queda guardado en el historial del navegador del otro aparato, que es menos seguro.',
                  ok: 'Sí, mostrarlo',
                  cancel: 'No',
                });
                if (ok) { showQr = 'url'; render(); }
              },
            }, 'El otro aparato no puede escanearlo'),
            h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: () => { showQr = false; render(); } }, 'Ocultar el código'))
          : h('button.btn.btn-primary.btn-block', {
            type: 'button',
            onclick: () => { showQr = 'text'; render(); },
          }, icon('qr-code'), `Mostrar código para ${otro()}`)),
      !isDesktop() ? null : h('section',
        h('h2.section-title', 'Código de recuperación'),
        state.meta.codigoGuardado
          ? h('p.hint', `Guardado el ${new Date(state.meta.codigoGuardado).toLocaleDateString('es-ES')}. Si quieres, guárdalo también en otro sitio.`)
          : h('div.recovery-todo', icon('key-round'), h('div', h('b', 'Falta guardar el código'), h('div', 'Para Samuel. Es lo único que permite recuperar los datos si se pierden el móvil y el ordenador a la vez.'))),
        h('p.hint', 'Guárdalo en dos sitios: tu gestor de contraseñas y una hoja impresa en casa. No se lo des a nadie más.'),
        h('div.stack',
          h('button.btn.btn-block', {
            type: 'button',
            onclick: async () => {
              try { await navigator.clipboard.writeText(text); } catch (e) { toast('No se ha podido copiar.'); return; }
              if (await askSaved('Código copiado. Pégalo en tu gestor de contraseñas.')) render();
            },
          }, icon('copy'), 'Copiar el código'),
          h('button.btn.btn-block', {
            type: 'button',
            onclick: async () => { printRecovery(text); if (await askSaved('Guarda la hoja en un sitio seguro de casa.')) render(); },
          }, icon('printer'), 'Imprimir una hoja con el código'))),
      h('section',
        h('details', { open: moreOpen, ontoggle: (e) => { moreOpen = e.currentTarget.open; } },
          h('summary', { style: { cursor: 'pointer', fontWeight: 700, minHeight: '3rem', display: 'flex', alignItems: 'center' } }, 'Más opciones'),
          h('div.stack', { style: { marginTop: '0.5rem' } },
            h('button.btn.btn-block', {
              type: 'button',
              onclick: async () => {
                try { await navigator.clipboard.writeText(url); toast('Enlace copiado. No lo mandes a nadie.'); } catch (e) { toast('No se ha podido copiar.'); }
              },
            }, icon('copy'), 'Copiar el enlace para otro aparato'),
            // Desenlazar solo en el ordenador (lo usa Samuel); en el móvil no sale
            !isDesktop() ? null : h('button.btn.btn-danger.btn-block', {
              type: 'button',
              onclick: async () => {
                const ok = await confirmDialog({
                  title: '¿Desenlazar este aparato?',
                  text: `Los clientes se quedan aquí, pero lo que cambies dejará de llegar ${alOtro()} y al revés.`,
                  ok: 'Sí, desenlazar',
                  cancel: 'No, cancelar',
                  danger: true,
                });
                if (!ok) return;
                await sync.unlink();
                toast('Aparato desenlazado');
                render();
              },
            }, icon('unlink'), 'Desenlazar este aparato')))),
    ];
  }

  function render() {
    clear(el);
    const linked = sync.isLinked();
    el.append(
      header('Sincronizar', { back: true, backTo: '#/mas' }),
      h('div.view-body',
        h('section',
          statusCard(),
          h('p.hint', { style: { marginTop: '0.8rem' } }, linked
            ? `Lo que cambies aquí llega solo ${alOtro()} y al revés. Primero se guarda en este aparato, así que sin internet no se pierde nada: se sube en cuanto vuelve la conexión.`
            : 'Al enlazar el ordenador y el móvil, lo que cambies en uno aparece solo en el otro. Los datos se cifran antes de salir del aparato y en GitHub solo se guarda un archivo que no se puede leer sin la clave.')),
        linked ? linkedBlock() : [
          isDesktop()
            ? setupForm()
            : h('section',
              h('h2.section-title', 'Cómo enlazar este móvil'),
              h('ol.qr-steps',
                h('li', 'En el ordenador, abre Mis Clientes y ve a Ajustes (los tres puntos junto al buscador), Sincronizar con el móvil, «Mostrar código para el móvil».'),
                h('li', 'Aquí, pulsa «Escanear el código» y apunta al código del ordenador.'),
                h('li', 'Toca «Sí, enlazar».')),
              h('button.btn.btn-primary.btn-block', { type: 'button', style: { marginTop: '1rem', minHeight: '3.6rem' }, onclick: () => navigate('#/escanear') }, icon('camera'), 'Escanear el código')),
          h('section', pasteLinkBlock(render)),
        ]));
  }

  const off = sync.onStatus(() => { if (!el.querySelector('input:focus, textarea:focus')) render(); });
  render();
  return { el, layout: 'panel', cleanup: off };
}

// Se guarda aquí el código del enlace y se quita de la barra de direcciones
let pendingPairing = null;
function setPendingPairing(d) { pendingPairing = d; }

export function pairView(ctx) {
  if (ctx.params.d) {
    pendingPairing = ctx.params.d;
    history.replaceState(history.state, '', '#/enlazar');
  }
  const el = h('div.view');
  const p = pendingPairing ? parsePairing(pendingPairing) : null;
  const goMap = () => { pendingPairing = null; navigate(isDesktop() ? '#/clientes' : '#/mapa', { replace: true }); };

  function shell(...children) {
    clear(el);
    el.append(header(isDesktop() ? 'Enlazar este ordenador' : 'Enlazar este móvil'), h('div.view-body', h('div.empty.pair', ...children)));
  }

  function ask() {
    if (!p) {
      shell(icon('triangle-alert'), h('h2', 'Este código no vale'),
        h('p', 'Puede que esté incompleto. Vuelve a escanear el código desde el otro aparato.'),
        h('div.stack', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: goMap }, 'Ir al mapa')));
      return;
    }
    if (sync.isLinked() && sync.linkedRepo() !== p.repo) {
      shell(icon('triangle-alert'), h('h2', 'Ya está enlazado con otro sitio'),
        h('p', 'Este aparato ya se sincroniza con otro repositorio. Por seguridad, un enlace no puede cambiarlo. ' + (isDesktop() ? 'Si de verdad quieres cambiarlo, desenlázalo primero en Ajustes, Sincronizar.' : 'Avisa a Samuel.')),
        h('div.stack', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: goMap }, 'Entendido')));
      return;
    }
    if (sync.isLinked() && sync.linkedRepo() === p.repo && sync.linkedKey() === p.key) {
      shell(icon('cloud-check'), h('h2', 'Ya está enlazado'),
        h('p', `Este aparato ya se sincroniza con ${otro()}.`),
        h('div.stack', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: goMap }, 'Seguir')));
      return;
    }
    shell(icon('link'), h('h2', `¿Enlazar con ${otro()}?`),
      h('p', `Los clientes ${delOtro()} aparecerán aquí y lo que apuntes aquí llegará allí, sin tener que hacer nada. Lo que ya haya en este aparato no se borra.`),
      h('div.stack',
        h('button.btn.btn-primary.btn-block', { type: 'button', onclick: doLink }, icon('link'), 'Sí, enlazar'),
        h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: goMap }, 'Ahora no')));
  }

  async function doLink() {
    shell(icon('refresh-cw', 'spin'), h('h2', 'Enlazando…'), h('p', 'Un momento, se están trayendo los clientes.'));
    try {
      await sync.link(p);
      const n = activeClients().length;
      pendingPairing = null;
      shell(icon('circle-check'), h('h2', 'Listo'),
        h('p', `Este aparato ya está enlazado. Tiene ${n} ${n === 1 ? 'cliente' : 'clientes'}.`),
        h('div.stack', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: goMap }, isDesktop() ? 'Ver los clientes' : 'Ir al mapa')));
    } catch (e) {
      shell(icon('triangle-alert'), h('h2', 'No se ha podido enlazar'),
        h('p', errorText(e)),
        h('div.stack',
          h('button.btn.btn-primary.btn-block', { type: 'button', onclick: doLink }, 'Volver a intentarlo'),
          h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: goMap }, 'Ahora no')));
    }
  }

  ask();
  return { el, layout: 'panel' };
}

// Escanear el código QR desde dentro de la app (cámara + lector del propio móvil)
export function scanView(ctx) {
  const el = h('div.view');
  const body = h('div.view-body');
  const video = h('video.scan-video', { playsinline: true, muted: true, autoplay: true });
  video.setAttribute('playsinline', '');
  let stream = null;
  let timer = null;
  let stopped = false;

  function stop() {
    stopped = true;
    clearInterval(timer);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  function fail(title, text) {
    stop();
    clear(body);
    body.append(h('div.empty', icon('triangle-alert'), h('h2', title), h('p', text),
      h('div.stack',
        h('button.btn.btn-primary.btn-block', { type: 'button', onclick: () => navigate('#/sincronizar', { replace: true }) }, 'Volver'))));
  }

  async function startScan() {
    if (!('BarcodeDetector' in window)) {
      fail('Este móvil no puede leer el código desde la app', 'En el ordenador, pulsa «El otro aparato no puede escanearlo» y lee el código con la cámara normal del móvil.');
      return;
    }
    let detector;
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (!formats.includes('qr_code')) throw new Error('sin qr');
      detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch (e) {
      fail('Este móvil no puede leer el código desde la app', 'En el ordenador, pulsa «El otro aparato no puede escanearlo» y lee el código con la cámara normal del móvil.');
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) {
      fail('No se puede usar la cámara', 'Hay que darle permiso a la app para usar la cámara. Vuelve a intentarlo y pulsa «Permitir».');
      return;
    }
    if (stopped) { stop(); return; }
    video.srcObject = stream;
    try { await video.play(); } catch (e) { /* algunos móviles empiezan solos */ }
    timer = setInterval(async () => {
      if (stopped || video.readyState < 2) return;
      try {
        const found = await detector.detect(video);
        for (const f of found) {
          const raw = String(f.rawValue || '');
          const d = raw.startsWith(sync.QR_PREFIX) ? raw.slice(sync.QR_PREFIX.length) : (raw.match(/[?&]d=([A-Za-z0-9_-]+)/) || [])[1];
          if (d && parsePairing(d)) {
            stop();
            setPendingPairing(d);
            navigate('#/enlazar', { replace: true });
            return;
          }
        }
      } catch (e) { /* se sigue intentando */ }
    }, 300);
  }

  el.append(header('Escanear el código', { back: true, backTo: '#/sincronizar' }), body);
  body.append(
    h('div.scan-box', video, h('div.scan-frame', { 'aria-hidden': 'true' })),
    h('p.hint', { style: { marginTop: '1rem', textAlign: 'center' } }, `Apunta al código que sale en la pantalla ${delOtro()}.`));
  startScan();
  return { el, layout: 'panel', cleanup: stop };
}
