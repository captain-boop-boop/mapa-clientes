// «Descargar Excel»: baja la tabla tal como está, con las columnas de su Excel.
import { toast, shareOrDownload, loadXLSX, todayStamp } from './ui.js';
import { state, activeClients } from './store.js';
import { exportWorkbook } from './excel.js';
import { byName } from './model.js';

export async function exportExcel() {
  try {
    const XLSX = await loadXLSX();
    const list = activeClients().sort(byName);
    const m = state.meta;
    const buf = exportWorkbook(list, XLSX, state.hoja, new Date().toISOString(), m.importSheet || null);
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const res = await shareOrDownload(blob, `clientes-${todayStamp()}.xlsx`, 'Clientes');
    if (res === 'downloaded') toast('Excel guardado en Descargas');
  } catch (e) {
    toast('No se ha podido crear el Excel.');
  }
}
