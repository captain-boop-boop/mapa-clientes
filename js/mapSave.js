// El mapa sin internet: el botón de Ajustes y la línea que dice cómo va. Se baja solo cuando él
// pulsa el botón, nunca solo (ni al abrir ni al volver la conexión): son las normas de
// OpenFreeMap (ver tilePlan.js). Una descarga a la vez. Lo que quede a medias se sigue con otra
// pulsación.
import { saveMap, savedInfo } from './offlineMap.js';
import { planVersion, mapSaveState, mapStatusText, mapRowText, isOnMobileData } from './tilePlan.js';
import { confirmDialog, toast } from './ui.js';

let busy = null; // AbortController mientras se descarga
let pct = 0;
let saved; // lo guardado con el mapa (null si nada); undefined hasta que se lee
let reading = null;
let listeners = [];

const conn = () => (typeof navigator !== 'undefined' && navigator.connection) || null;
const emit = () => listeners.forEach((f) => { try { f(); } catch (e) { /* una pantalla cerrada */ } });
export function onMapStatus(fn) { listeners.push(fn); return () => { listeners = listeners.filter((f) => f !== fn); }; }

// Lee una vez lo guardado, para que Ajustes lo diga (no descarga nada)
export function loadMapStatus() {
  if (saved !== undefined) return Promise.resolve();
  if (!reading) reading = savedInfo().then((s) => { if (saved === undefined) saved = s; reading = null; emit(); });
  return reading;
}
export const mapStatusKnown = () => saved !== undefined;
export const isSavingMap = () => !!busy;
export const mapStatusLine = () => mapStatusText({ busy: !!busy, pct, saved, plan: planVersion() });
export const mapRowLine = () => mapRowText({ saved, plan: planVersion() });

// Al pulsar «Guardar el mapa sin internet» (o «Seguir guardando…», «Actualizar…»)
export async function saveMapTap() {
  if (busy) return;
  if (navigator.onLine === false) { toast('Ahora no hay internet. Vuelve a pulsar cuando haya conexión.'); return; }
  let mobileOk = false;
  if (isOnMobileData(conn())) {
    const ok = await confirmDialog({
      title: 'Estás con datos del móvil',
      text: 'Guardar el mapa gasta unos 40 MB. ¿Guardar igualmente?',
      ok: 'Sí, guardar', cancel: 'No, cancelar',
    });
    if (!ok || busy) return;
    mobileOk = true;
  }
  const ctl = new AbortController();
  busy = ctl;
  pct = 0;
  emit();
  // Se para si se va la conexión, o si pasa a datos del móvil sin que él lo haya aceptado
  const stop = () => ctl.abort();
  const onChange = () => { if (!mobileOk && isOnMobileData(conn())) ctl.abort(); };
  const c = conn();
  window.addEventListener('offline', stop);
  if (c && c.addEventListener) c.addEventListener('change', onChange);
  try {
    const prev = await savedInfo();
    const st = mapSaveState({ saved: prev, plan: planVersion() });
    // Uno viejo se actualiza (se vuelven a bajar los trozos); una actualización a medias sigue
    const desde = st.kind === 'old' ? new Date().toISOString() : st.kind === 'partial' ? (prev.desde || null) : null;
    saved = await saveMap([], {
      signal: ctl.signal,
      desde,
      onProgress: ({ done, total }) => {
        const n = total ? Math.min(99, Math.floor((done / total) * 100)) : 0;
        if (n !== pct) { pct = n; emit(); }
      },
    });
    if (!saved.completo) toast('El mapa sin internet ha quedado a medias. Vuelve a pulsar en Ajustes para seguir.');
  } catch (e) {
    saved = await savedInfo();
    toast(ctl.signal.aborted ? 'El mapa sin internet ha quedado a medias. Vuelve a pulsar en Ajustes para seguir.' : 'No se ha podido guardar el mapa ahora. Prueba otra vez más tarde.');
  } finally {
    window.removeEventListener('offline', stop);
    if (c && c.removeEventListener) c.removeEventListener('change', onChange);
    busy = null;
    emit();
  }
}
