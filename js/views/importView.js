// Cargar el Excel: elegir archivo, comprobar columnas y revisar los cambios.
import { h, icon, clear, toast, confirmDialog, pickFile, loadXLSX } from '../ui.js';
import * as store from '../store.js';
import { state } from '../store.js';
import { navigate, isDesktop } from '../app.js';
import { readWorkbook, analyzeSheet, columnSamples, buildRecords, headersSignature, IMPORT_FIELDS } from '../excel.js';
import { diffImport, applyImport } from '../importer.js';
import { runGeocoding } from '../geoqueue.js';
import { header } from './common.js';

export default function importView(ctx) {
  const el = h('div.view');
  const body = h('div.view-body');
  el.append(header('Cargar el Excel', { backTo: '#/mas' }), body);
  if (!isDesktop()) {
    body.append(h('div.empty', icon('file-spreadsheet'), h('h2', 'El Excel se carga desde el ordenador'),
      h('p', 'En el móvil se consultan los clientes. Para cargar o actualizar el Excel, abre Mis Clientes en el ordenador.')));
    return { el, layout: 'panel' };
  }

  const st = { step: 'start', file: null, sheets: null, sheet: null, analysis: null, mapping: null, records: null, diff: null, decisions: new Map(), remove: new Set(), error: null };

  function go(step) { st.step = step; render(); document.getElementById('panel').scrollTop = 0; }

  async function choose() {
    const file = await pickFile('.xlsx,.xls,.xlsm,.ods,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv');
    if (!file) return;
    st.file = file;
    st.error = null;
    go('reading');
    try {
      const XLSX = await loadXLSX();
      const data = new Uint8Array(await file.arrayBuffer());
      st.sheets = readWorkbook(data, XLSX);
      if (!st.sheets.length) throw new Error('vacío');
      if (st.sheets.length === 1) useSheet(st.sheets[0]);
      else {
        const prev = st.sheets.find((s) => s.name === state.meta.importSheet);
        if (prev) useSheet(prev); else go('sheet');
      }
    } catch (e) {
      console.error(e);
      st.error = e.message === 'vacío' ? 'El archivo está vacío.' : 'No se ha podido leer el archivo. ¿Es un Excel?';
      go('start');
    }
  }

  function useSheet(sheet) {
    st.sheet = sheet;
    st.analysis = analyzeSheet(sheet);
    const sig = headersSignature(st.analysis.headers);
    if (sig === state.meta.importSig && state.meta.importMapping) {
      // Mismo formato que la vez anterior: no hace falta preguntar por las columnas
      st.mapping = { ...state.meta.importMapping };
      st.sameFormat = true;
      compute();
    } else {
      st.mapping = { ...st.analysis.mapping };
      st.sameFormat = false;
      go('mapping');
    }
  }

  function compute() {
    st.records = buildRecords(st.sheet, st.analysis, st.mapping);
    st.diff = diffImport(state.clients, st.records);
    // Por defecto se usa lo del Excel, salvo si ese dato también se cambió
    // en la app: entonces se deja para decidir más tarde.
    st.decisions = new Map(st.diff.cambiados.map((ch) => [ch.id, ch.conflicto ? 'luego' : 'excel']));
    st.remove = new Set();
    go('review');
  }

  async function confirmApply() {
    const d = st.diff;
    const first = !Object.keys(state.clients).length;
    const nExcel = d.cambiados.filter((ch) => st.decisions.get(ch.id) === 'excel').length;
    const nLater = d.cambiados.filter((ch) => st.decisions.get(ch.id) === 'luego').length;
    const lines = [];
    if (d.nuevos.length) lines.push(`${d.nuevos.length} ${d.nuevos.length === 1 ? 'cliente nuevo' : 'clientes nuevos'}`);
    if (nExcel) lines.push(`${nExcel} ${nExcel === 1 ? 'cliente cambia' : 'clientes cambian'} con lo del Excel`);
    if (nLater) lines.push(`${nLater} ${nLater === 1 ? 'queda' : 'quedan'} por revisar`);
    if (st.remove.size) lines.push(`${st.remove.size} a la papelera`);
    if (!first && lines.length) {
      const ok = await confirmDialog({
        title: '¿Aplicar los cambios del Excel?',
        text: lines.join('. ') + '. Las notas y visitas no se tocan.',
        ok: 'Sí, aplicar',
        cancel: 'No, volver',
      });
      if (!ok) return;
    }
    apply();
  }

  function apply() {
    const res = applyImport(state.clients, st.diff, { decisions: st.decisions, removeMissing: st.remove });
    store.replaceClients(res.clients);
    store.setMeta('lastImport', new Date().toISOString());
    store.setMeta('importSig', headersSignature(st.analysis.headers));
    store.setMeta('importMapping', st.mapping);
    store.setMeta('importHeaders', st.analysis.headers);
    store.setMeta('importSheet', st.sheet.name);
    store.askPersistence();
    runGeocoding();
    const parts = [];
    const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
    if (res.added.length) parts.push(pl(res.added.length, 'nuevo', 'nuevos'));
    if (res.updated.length) parts.push(pl(res.updated.length, 'actualizado', 'actualizados'));
    if (res.removed.length) parts.push(`${res.removed.length} a la papelera`);
    if (res.deferred.length) parts.push(`${res.deferred.length} por revisar`);
    toast(parts.length ? 'Excel cargado: ' + parts.join(', ') : 'Excel cargado: no había cambios');
    navigate(res.deferred.length ? '#/revisar' : '#/mapa', { replace: true });
  }

  // ---------- Pasos ----------

  function renderStart() {
    const first = !Object.keys(state.clients).length;
    body.append(
      h('section',
        h('p', first
          ? 'Elige el archivo Excel con tus clientes. La app busca sola qué columna es el nombre, la dirección, el teléfono… y coloca a cada cliente en el mapa.'
          : 'Elige el Excel actualizado. La app compara con lo que ya tienes y te enseña qué clientes son nuevos, cuáles han cambiado y cuáles ya no están. Tus notas y visitas no se tocan.'),
        st.error ? h('div.loc-status.bad', { style: { marginBottom: '1rem' } }, icon('triangle-alert'), h('div', st.error)) : null,
        h('button.btn.btn-primary.btn-block', { style: { minHeight: '4rem' }, onclick: choose }, icon('file-spreadsheet'), 'Elegir el archivo Excel'),
        h('p.hint', { style: { marginTop: '0.75rem' } }, 'Vale cualquier Excel (.xlsx, .xls) o .csv. Si te lo han mandado por WhatsApp o correo, búscalo en Descargas.')));
  }

  function renderSheet() {
    body.append(h('section',
      h('p', 'El archivo tiene varias hojas. ¿En cuál están los clientes?'),
      h('div.stack', st.sheets.map((s) => h('button.btn.btn-block', { onclick: () => useSheet(s) }, `${s.name} (${s.rows} filas)`)))));
  }

  function renderMapping() {
    const samples = columnSamples(st.sheet, st.analysis);
    const headers = st.analysis.headers;
    const nRows = st.analysis.dataRows.length;
    const fields = IMPORT_FIELDS.filter((f) => f.key !== 'appId' || st.mapping.appId !== undefined);
    const rows = fields.map((f) => {
      const sel = h('select', { id: 'map-' + f.key });
      sel.append(h('option', { value: '' }, 'No está en el Excel'));
      headers.forEach((hd, i) => sel.append(h('option', { value: String(i) }, hd)));
      sel.value = st.mapping[f.key] !== undefined ? String(st.mapping[f.key]) : '';
      const sample = h('div.sample');
      const upd = () => {
        const v = sel.value;
        sample.textContent = v === '' ? '' : (samples[+v] ? 'Ejemplo: ' + samples[+v] : 'Esta columna está vacía');
      };
      sel.addEventListener('change', () => {
        const v = sel.value;
        if (v === '') delete st.mapping[f.key];
        else {
          // Una columna solo puede ser una cosa
          for (const [k, col] of Object.entries(st.mapping)) if (String(col) === v && k !== f.key) delete st.mapping[k];
          st.mapping[f.key] = +v;
        }
        render();
      });
      upd();
      return h('div.field' + (f.key === 'nombre' ? '.required' : ''), h('label', { for: 'map-' + f.key }, f.label), sel, sample);
    });
    const unused = headers.filter((_, i) => !Object.values(st.mapping).includes(i) && samples[i] && !/^Columna [A-Z]+$/.test(headers[i]));
    const canGo = st.mapping.nombre !== undefined || st.mapping.direccion !== undefined;
    body.append(
      h('section',
        h('p', `Se han encontrado ${nRows} filas. Comprueba que cada dato está en su columna (mira el ejemplo debajo de cada una).`),
        ...rows,
        unused.length ? h('p.hint', 'Las demás columnas (' + unused.join(', ') + ') se guardan también y se ven en la ficha de cada cliente.') : null,
        h('button.btn.btn-primary.btn-block', { disabled: !canGo, onclick: compute }, icon('check'), 'Continuar'),
        !canGo ? h('p.hint', { style: { marginTop: '0.5rem' } }, 'Hace falta al menos la columna del nombre.') : null));
  }

  function changeLine(x) {
    return h('div.change' + (x.conflicto ? '.conflict' : ''),
      h('span.k', x.label),
      h('span.v', x.antes ? h('del', x.antes) : h('i', 'vacío'), ' ➜ ', x.despues ? h('ins', x.despues) : h('i', 'vacío')),
      x.conflicto ? h('span.why', 'También lo cambiaste en la app') : null);
  }

  const CHOICES = [['excel', 'Usar lo del Excel'], ['mio', 'Quedarme con lo mío'], ['luego', 'Decidir más tarde']];
  function choiceControl(id, onChange) {
    const wrap = h('div.segmented.choice', { role: 'group', 'aria-label': 'Qué hacer con este cliente' });
    const paint = () => wrap.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(st.decisions.get(id) === b.dataset.v)));
    for (const [v, label] of CHOICES) {
      wrap.append(h('button', { type: 'button', dataset: { v }, onclick: () => { st.decisions.set(id, v); paint(); onChange && onChange(); } }, label));
    }
    paint();
    return wrap;
  }

  function renderReview() {
    const d = st.diff;
    const first = !Object.keys(state.clients).length;
    if (first) {
      body.append(h('section',
        h('div.empty', { style: { padding: '1rem 0' } },
          icon('file-spreadsheet'),
          h('h2', `${d.nuevos.length} clientes listos`),
          h('p', 'Al añadirlos, la app buscará cada dirección y los irá colocando en el mapa. Tarda un poco si son muchos; mientras, puedes seguir usando la app.')),
        h('div.stack',
          h('button.btn.btn-primary.btn-block', { style: { minHeight: '4rem' }, disabled: !d.nuevos.length, onclick: apply }, icon('check'), 'Añadir los clientes'),
          h('button.btn.btn-ghost.btn-block', { onclick: () => go('mapping') }, 'Revisar las columnas'))));
      return;
    }
    const group = (cls, count, title, content, open = false) => h('details.diff-group.' + cls, { open },
      h('summary', h('span.count', String(count)), h('span', title)),
      content ? h('div.body', content) : null);

    body.append(h('p', st.sameFormat ? 'El Excel tiene el mismo formato que la última vez. Esto es lo que ha cambiado:' : 'Esto es lo que ha cambiado respecto a lo que tienes:'));

    if (d.nuevos.length) {
      body.append(group('g-new', d.nuevos.length, d.nuevos.length === 1 ? 'cliente nuevo: se añade' : 'clientes nuevos: se añaden',
        d.nuevos.slice(0, 200).map((r) => h('div.diff-item', h('b', r.fields.nombre), r.fields.poblacion ? ', ' + r.fields.poblacion : ''))));
    }
    if (d.cambiados.length) {
      const nConf = d.cambiados.filter((ch) => ch.conflicto).length;
      const all = (v) => { for (const ch of d.cambiados) st.decisions.set(ch.id, v); render(); };
      body.append(group('g-chg', d.cambiados.length, d.cambiados.length === 1 ? 'cliente con datos cambiados' : 'clientes con datos cambiados',
        [h('p.hint', `Elige qué hacer con cada uno. Lo que dejes para más tarde irá a «Por revisar» (en Clientes) y podrás decidirlo otro día. Las notas y visitas no se tocan nunca.${nConf ? ` Los marcados en rojo los cambiaste también en la app: se dejan para decidir más tarde.` : ''}`),
          d.cambiados.length > 1 ? h('div.bulk',
            h('span', 'A todos:'),
            h('button.btn.btn-small', { type: 'button', onclick: () => all('excel') }, 'Usar lo del Excel'),
            h('button.btn.btn-small', { type: 'button', onclick: () => all('luego') }, 'Decidir más tarde')) : null,
          ...d.cambiados.map((ch) => h('div.diff-item.chg' + (ch.conflicto ? '.has-conflict' : ''),
            h('div.who', h('b', ch.nombre), ch.poblacion ? h('span', ', ' + ch.poblacion) : null),
            ...ch.changes.map(changeLine),
            ch.coords ? h('div.change', h('span.k', 'Posición'), h('span.v', 'nueva en el mapa')) : null,
            choiceControl(ch.id)))], true));
    }
    if (d.desaparecidos.length) {
      body.append(group('g-gone', d.desaparecidos.length, d.desaparecidos.length === 1 ? 'cliente ya no está en el Excel' : 'clientes ya no están en el Excel',
        [h('p.hint', 'Se mantienen en la app salvo que marques los que quieras quitar (irán a la papelera).'),
          ...d.desaparecidos.map((m) => {
            const cb = h('input', { type: 'checkbox', checked: st.remove.has(m.id), onchange: (e) => { if (e.target.checked) st.remove.add(m.id); else st.remove.delete(m.id); } });
            return h('div.diff-item', h('label.toggle', cb, h('span', 'Quitar ', h('b', m.nombre), m.poblacion ? ', ' + m.poblacion : '')));
          })], true));
    }
    body.append(group('g-same', d.iguales.length + d.enPapelera.length, 'sin cambios', d.enPapelera.length ? h('p.hint', `${d.enPapelera.length} de ellos los borraste tú y siguen en la papelera.`) : null));

    const nothing = !d.nuevos.length && !d.cambiados.length && !d.desaparecidos.length;
    body.append(h('div.stack', { style: { marginTop: '1rem' } },
      h('button.btn.btn-primary.btn-block', { style: { minHeight: '4rem' }, onclick: confirmApply }, icon('check'), nothing ? 'Hecho' : 'Aplicar los cambios'),
      h('button.btn.btn-ghost.btn-block', { onclick: () => go('mapping') }, 'Revisar las columnas')));
  }

  function render() {
    clear(body);
    if (st.step === 'start') renderStart();
    else if (st.step === 'reading') body.append(h('p', 'Leyendo el archivo…'));
    else if (st.step === 'sheet') renderSheet();
    else if (st.step === 'mapping') renderMapping();
    else if (st.step === 'review') renderReview();
  }

  render();
  return { el, layout: 'panel' };
}
