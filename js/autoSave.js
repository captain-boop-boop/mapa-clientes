// El mapa sin internet se guarda solo, en segundo plano. Sin botones ni avisos:
// Ajustes tiene una línea que dice cómo va.
import { saveMap, savedInfo } from './offlineMap.js';
import { planVersion, autoSaveDecision } from './tilePlan.js';

let busy = null; // AbortController mientras se descarga (solo una descarga a la vez)
let pct = 0;
let reason = null; // 'offline' | 'cellular' | 'saved' | null (si aún no se sabe)
let listeners = [];

const conn = () => (typeof navigator !== 'undefined' && navigator.connection) || null;
const emit = () => listeners.forEach((f) => { try { f(); } catch (e) { /* una pantalla cerrada */ } });
export function onMapStatus(fn) { listeners.push(fn); return () => { listeners = listeners.filter((f) => f !== fn); }; }

export function mapStatusText() {
  if (busy) return `Mapa sin internet: guardándose, ${pct} %`;
  if (reason === 'saved') return 'Mapa sin internet: guardado';
  if (reason === 'cellular') return 'Mapa sin internet: se guardará con wifi';
  if (reason === 'offline') return 'Mapa sin internet: se guardará cuando haya conexión';
  return ''; // aún no se sabe, o quedó a medias: la línea no sale
}

export async function maybeAutoSave() {
  if (busy) return;
  let saved = await savedInfo();
  if (busy) return;
  reason = autoSaveDecision({ online: navigator.onLine, connection: conn(), saved, planVersion: planVersion() });
  if (reason !== 'ok') { emit(); return; }
  reason = null;
  const ctl = new AbortController();
  busy = ctl;
  pct = 0;
  emit();
  try {
    const info = await saveMap([], {
      signal: ctl.signal,
      onProgress: ({ done, total }) => {
        const n = total ? Math.min(99, Math.floor((done / total) * 100)) : 0;
        if (n !== pct) { pct = n; emit(); }
      },
    });
    saved = info;
  } catch (e) { saved = await savedInfo(); }
  busy = null;
  reason = autoSaveDecision({ online: navigator.onLine, connection: conn(), saved, planVersion: planVersion() });
  if (reason === 'ok') reason = null; // quedó a medias: la próxima vez sigue
  emit();
}

export function startAutoSave() {
  // Un poco después de abrir, para no competir con lo primero que se pinta
  const later = () => setTimeout(maybeAutoSave, 3000);
  if ('requestIdleCallback' in window) requestIdleCallback(later, { timeout: 8000 }); else later();
  window.addEventListener('online', () => setTimeout(maybeAutoSave, 1500));
  window.addEventListener('offline', () => { if (busy) busy.abort(); });
  const c = conn();
  if (c && c.addEventListener) c.addEventListener('change', () => {
    const d = autoSaveDecision({ online: navigator.onLine, connection: conn(), saved: null, planVersion: planVersion() });
    if (d === 'cellular' && busy) busy.abort(); else if (d === 'ok') maybeAutoSave();
  });
  // Para que Ajustes sepa el estado aunque se abra antes de que empiece
  savedInfo().then((s) => {
    if (busy) return;
    const d = autoSaveDecision({ online: navigator.onLine, connection: conn(), saved: s, planVersion: planVersion() });
    reason = d === 'ok' ? null : d; emit();
  });
}
