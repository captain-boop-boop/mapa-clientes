# La tabla del ordenador como su Excel — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la tabla de clientes del ordenador funcione como el Excel de Fernando (mismas columnas, se escribe en las celdas, filtros, columnas nuevas) y que su Excel entre y salga igual, también si sube uno viejo.

**Architecture:** Una «definición de la hoja» (`hoja`: columnas con id estable, título y a qué dato apuntan) se guarda en el estado y viaja cifrada con los clientes. Tabla, exportación e importación se construyen a partir de ella. Las notas del móvil siguen siendo notas sueltas (se unen sin perder ninguna) y se muestran pegadas a su columna de notas con su estilo. El Excel descargado lleva una hoja escondida con cómo estaba cada fila, para comparar a tres bandas al subirlo.

**Tech Stack:** JavaScript en módulos sin compilar, SheetJS (`vendor/xlsx.full.min.js`), IndexedDB, tests con `node --test` y Playwright (Python) en `tests/e2e.py`.

**Spec:** `docs/superpowers/specs/2026-12-12-tabla-excel-design.md`

## Global Constraints

- La app se adapta al Excel: nunca se cambia un dato suyo al importarlo (`keepCell`), ni títulos, ni orden.
- Notas del móvil en su columna de notas: texto seguido, frases separadas por punto, **sin fecha**.
- Las visitas **no** salen en el Excel ni en la tabla.
- La tabla se edita solo en el ordenador (`isDesktop()`); en el móvil no hay tabla editable.
- No perder datos: dos aparatos que cambian cosas distintas a la vez no se pisan.
- Antes de quitar una columna o algo que no se pueda deshacer: `confirmDialog` («¿Seguro…?»).
- Textos de la interfaz en español llano, sin tecnicismos, como el resto de la app.
- Cada commit termina con las líneas de atribución de la sesión.

## Review Focus

1. **Excel antiguo sin hoja escondida** (su `Fichero_Territorio.xlsx`) subido después de cambiar celdas en la tabla: lo cambiado en la app se queda; solo entra lo que su Excel cambió respecto a la última carga. Test en la Tarea 4.
2. **Excel descargado antes de renombrar una columna** y subido después: las columnas se reconocen por el id guardado en la hoja escondida, no por el título. Test en la Tarea 4.
3. **Celda de notas editada a mano** cambiando el texto de una nota del móvil: no se duplica; lo que se ve en la celda es lo que queda. Test en la Tarea 2.
4. **Vaciar la celda del nombre**: no se guarda (el nombre es obligatorio) y se avisa; vaciar otra celda la deja vacía. Test en la Tarea 5 (e2e).
5. **PC cambia una celda y el móvil escribe una nota a la vez**: al sincronizar están las dos cosas. Test en la Tarea 1.

---

### Task 1: Definición de la hoja y su sincronización

**Files:**
- Create: `js/sheet.js`
- Modify: `js/syncCore.js` (`payloadOf`, `mergeSync`), `js/sync.js` (los tres sitios que montan `{ clients, purgados }`), `js/store.js` (`state.hoja`, `load`, `applySynced`, `setSheet`), `js/history.js` y `tools/datos.mjs` (llevar `hoja` al restaurar)
- Test: `tests/unit.test.mjs`, `tests/sync.test.mjs`

**Interfaces:**
- Produces (`js/sheet.js`):
  - Columna: `{ id: string, title: string, key: string }` con `key` = campo (`'nombre'`, `'observaciones'`…) o `'extra:<id>'`.
  - Hoja: `{ cols: Columna[], topRows: number, widths: number[], mod: string }`.
  - `sheetFromImport(headers: string[], mapping: object, topRows: number, widths: number[], now: string) => Hoja` — una columna por cabecera, en su orden; título = cabecera tal cual (`''` para «Columna A»); `id` = la cabecera original (estable, igual que la clave de `extra` ya guardada); columnas mapeadas a `numero`, `lat`, `lng`, `appId` no se incluyen.
  - `addColumn(hoja, title, afterId|null, now) => { hoja, col }` — id nuevo `'c' + uid()`, key `'extra:' + id`.
  - `renameColumn(hoja, id, title, now) => hoja` · `removeColumn(hoja, id, now) => hoja`.
  - `notesColumn(hoja) => Columna|null` — la de `key === 'observaciones'`.
  - `mergeSheet(a, b) => Hoja|null` — gana la de `mod` mayor; empate: la de JSON mayor.
  - `cellValue(c, col) => string` y `cellPatch(c, col, value) => patch` para `store.updateClient`.
- Produces (`js/store.js`): `state.hoja`, `setSheet(hoja)`, `applySynced(clients, purgados, hoja)`.
- Payload: `payloadOf({ clients, purgados, hoja })` añade `hoja` solo si existe.

- [ ] **Step 1: tests que fallan** — `sheetFromImport` con las cabeceras del Excel del territorio (`['Columna A','Account Name',…,'Nada: pero…']`) da 9 columnas en ese orden, la primera con `title: ''`; `renameColumn` cambia solo `title` y sube `mod`; `removeColumn` la quita; `mergeSheet` se queda la más nueva; `mergeSync` con `hoja` en un lado y no en el otro conserva la que hay; y (Review Focus 5) un cliente con una celda `extra` cambiada en «pc» y una nota añadida en «móvil» une las dos cosas.
- [ ] **Step 2:** `node --test tests/unit.test.mjs tests/sync.test.mjs` → fallan por `sheet.js` inexistente.
- [ ] **Step 3:** implementar `js/sheet.js` y llevar `hoja` por `payloadOf`, `mergeSync` (con `mergeSheet`), `store` (guardar/cargar en IndexedDB con los clientes), `sync.js`, `history.js` (restaurar una versión restaura también su `hoja` si la trae) y `tools/datos.mjs`.
- [ ] **Step 4:** tests en verde (los 54 anteriores siguen pasando).
- [ ] **Step 5:** commit «Definición de la hoja (columnas) que viaja con los clientes».

### Task 2: Notas del móvil en su columna, con su estilo

**Files:**
- Create: `js/notesColumn.js`
- Test: `tests/unit.test.mjs`

**Interfaces:**
- Produces:
  - `joinNotes(base: string, notes: {id, texto, fecha}[]) => string` — notas activas de la más antigua a la más nueva, detrás de `base`; separador `'. '` si lo anterior no acaba en `.`, `!`, `?` o `…`, si no `' '`; sin fechas; texto de cada nota sin espacios en los extremos.
  - `splitNotes(text: string, notes) => { base: string, borrar: string[] }` — quita del final, de la última a la primera, las notas que siguen tal cual (con su separador); las que no estén al final van en `borrar` (su texto, si sigue en la celda, ya es parte de `base`). `base` sin espacios finales.

- [ ] **Step 1: tests** — `joinNotes('Tienen 2 Kyocera', [n('Llamar en enero')])` → `'Tienen 2 Kyocera. Llamar en enero'`; base que acaba en `.` → separador `' '`; base vacía → solo las notas unidas; `splitNotes(joinNotes(b, ns), ns)` devuelve `b` y `borrar: []`; (Review Focus 3) si en la celda se cambia el texto de la nota del medio, esa va a `borrar` y el texto cambiado queda en `base`, sin duplicar; si se borra la última nota de la celda, va a `borrar`.
- [ ] **Step 2:** fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** en verde.
- [ ] **Step 5:** commit «Notas del móvil unidas a su columna de notas, sin fecha».

### Task 3: Descargar el Excel con su forma

**Files:**
- Modify: `js/excel.js` (`exportWorkbook`, `sheetColumns`, `buildSheetRows`, `APP_COLUMNS`), `js/views/moreView.js` (`exportExcel`)
- Test: `tests/unit.test.mjs`

**Interfaces:**
- Consumes: `cellValue`, `notesColumn` (Task 1), `joinNotes` (Task 2).
- Produces: `exportWorkbook(clients, XLSX, hoja, now) => ArrayBuffer` con:
  - hoja visible con el nombre de su hoja (`state.meta.importSheet` o `'Hoja1'`), `hoja.topRows` filas vacías arriba, títulos de `hoja.cols`, una fila por cliente activo en el orden de su número/creación, la columna de notas con `joinNotes(observaciones, notas)`; detrás, columnas **escondidas** `ID de la app`, `Latitud`, `Longitud` (`!cols[i].hidden = true`); `!autofilter` sobre la fila de títulos; anchos de `hoja.widths` si los hay.
  - hoja `_base` muy escondida (`Workbook.Sheets[i].Hidden = 2`): fila 1 `['mis-clientes-base', now]`, fila 2 `['id', ...ids de columna]`, y una fila por cliente con `[c.id, ...valores tal como se exportan]`.
  - Sin «Mis notas» ni «Última visita».
- Sin hoja (nunca se cargó un Excel): columnas por defecto de `EXPORT_HEADERS` (como hasta ahora) más `Notas`.

- [ ] **Step 1: tests** — con el Excel del territorio importado (como `/tmp/rt/roundtrip.mjs`, usando `tests/fixtures` con datos inventados de la misma forma): las 9 columnas visibles y sus celdas salen idénticas a las de entrada; las columnas 10–12 están escondidas; `_base` existe, está muy escondida y tiene una fila por cliente; un cliente con una nota del móvil la lleva al final de su columna de notas, sin fecha; ninguna cabecera se llama «Mis notas» ni «Última visita».
- [ ] **Step 2:** fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** en verde, y la comparación celda a celda con el Excel real (`node /tmp/rt/roundtrip.mjs` + script de comparación) da 0 diferencias.
- [ ] **Step 5:** commit «Descargar el Excel con su forma: columnas, filtro y lo escondido que necesita la app».

### Task 4: Subir un Excel, aunque sea viejo

**Files:**
- Modify: `js/excel.js` (`readWorkbook` lee `_base`; `analyzeSheet` usa la hoja para reconocer columnas por título o por id de `_base`), `js/importer.js` (`diffImport` usa la base del archivo si la trae; separa las notas del móvil de la columna de notas), `js/views/importView.js` (crear o actualizar `state.hoja` al aplicar)
- Test: `tests/unit.test.mjs`

**Interfaces:**
- Consumes: `sheetFromImport`, `setSheet` (Task 1), `splitNotes` (Task 2), `exportWorkbook` (Task 3).
- Produces:
  - `readWorkbook(data, XLSX)` devuelve además `base: { colIds: string[], rows: Map<clientId, string[]> } | null`.
  - Cada registro de `buildRecords` lleva `base: { fields, extra } | null` (los valores de esa fila en `_base`).
  - En `diffImport`, para cada dato: valor de base = `r.base` si existe, si no `c.excel` (como ahora). Si el valor que llega es igual a la base → no ha cambiado en el Excel → se deja lo de la app. Si cambió en el Excel y en la app → conflicto («Por revisar»).
  - La columna de notas se compara después de `splitNotes` con las notas activas del cliente; las de `borrar` se borran al aplicar (`deleteNote`).

**Añadido (16/12, ver «Añadido» en la spec) — también es parte de esta tarea:**
- `importView` ya no muestra nunca la pantalla de columnas: usa la detección (o la hoja conocida). Si falta la columna del nombre o no se puede leer → no se aplica nada, mensaje a su padre «No se ha podido subir el Excel. Lo dejo en pausa: avisa a Samuel.» y `store.addAviso({...})` (Task 7b).
- Filas con datos pero sin nombre, o el mismo cliente (mismo ID de la app, o mismo nombre y dirección) dos veces → esas filas no se aplican; el resto sí; mensaje «N filas se han quedado en pausa: avisa a Samuel.» y aviso.
- Choque (cambiado en el Excel y en la app desde la base) → se aplica lo del Excel y se guarda en el cliente qué había antes (`c.revisar` con `{campo, nuevo, antiguo}`); al terminar, pantalla de revisión con «Nuevo:» y «Antiguo:» y botones «Con el nuevo», «Con el antiguo», «Decidir más tarde» (lo deja en «Por revisar», la lista que ya existe: `store.reviewClients` / `resolveReview`).
- Nunca se borra un cliente al subir; los que faltan se apuntan en el aviso (no es un error).
- **(20:14)** Filas en pausa: el mismo aviso a su padre para que avise a Samuel; los valores de esas filas quedan enteros en el informe. La revisión de choques muestra nombre y dirección del cliente, el título de la columna, «Antiguo:» con el valor y la fecha en que se cambió en la app (`c.mod`), y «Nuevo:» con el del Excel.

- [ ] **Step 1: tests** — (a) descargar, cambiar una celda en la app, subir el archivo descargado sin tocar → 0 cambios y la celda de la app sigue; (b) descargar, cambiar la celda A en el Excel y la B en la app, subir → entra A y B se queda; (c) misma celda cambiada en los dos → conflicto; (d, Review Focus 1) su Excel original sin `_base` tras cambiar una celda en la app → la celda de la app se queda; (e, Review Focus 2) renombrar una columna en la app después de descargar, subir el archivo con el título viejo → la columna se reconoce y no aparece una columna nueva; (f) subir el descargado con una nota del móvil en la celda → no se duplica la nota ni cambia `observaciones`.
- [ ] **Step 2:** fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** en verde.
- [ ] **Step 5:** commit «Subir un Excel viejo sin deshacer lo nuevo: comparación a tres bandas con la hoja escondida».

### Task 5: La tabla editable

**Files:**
- Modify: `js/views/tableView.js` (reescribir), `js/store.js` (`setCell`, `addSheetColumn`, `renameSheetColumn`, `removeSheetColumn`, `addEmptyClient`), `css/app.css` (estilos de la tabla, sus celdas en edición y el filtro)
- Test: `tests/e2e.py` (escenario `tabla`)

**Interfaces:**
- Consumes: Tareas 1–3.
- Produces (store):
  - `setCell(clientId, col, value) => { ok: boolean, motivo?: 'nombre' }` — usa `cellPatch`; columna de notas → `splitNotes` + `updateClient({ observaciones })` + `deleteNote` de las de `borrar`; nombre vacío → `{ ok: false, motivo: 'nombre' }` sin guardar.
  - `addSheetColumn(title, afterId)`, `renameSheetColumn(id, title)`, `removeSheetColumn(id)` (borra también los valores `extra` de esa columna en todos los clientes con `updateClient`, para que se sincronice), `addEmptyClient()` → id del cliente nuevo (nombre `'Cliente nuevo'`).
- Comportamiento de la tabla (solo ordenador):
  - Celda: clic → se escribe ahí mismo (`textarea` para notas, `input` para el resto); Intro o salir de la celda guarda; Esc deja como estaba; Tab pasa a la celda de la derecha.
  - Título de columna: clic ordena (▲/▼); botón de embudo abre un filtro con la lista de valores distintos con casillas, «(Vacías)» y «Seleccionar todo»; el embudo se marca cuando hay filtro; menú «⋯» con «Cambiar el nombre», «Añadir columna a la derecha», «Quitar la columna» (con `confirmDialog`, no se ofrece para las columnas de nombre y dirección).
  - Barra: buscar, «Añadir cliente» (fila nueva arriba con el nombre en edición), «Descargar Excel», «Cargar un Excel».
  - Abrir la ficha: botón pequeño al principio de cada fila (ya no al hacer clic en la fila).
  - **Selección de varias filas (20:14):** casilla al principio de cada fila y en la fila de títulos (todas las que se ven con el filtro actual). Con alguna seleccionada, barra con «Borrar N» (`confirmDialog`; `store.deleteClient` de cada una, a la papelera) y «Ver en el mapa»: navega a `#/mapa?sel=<ids>` (o estado en memoria) y el mapa muestra solo esos, con una barra fija arriba «Viendo N clientes de la tabla» y botón «Volver a la tabla» que vuelve a `#/tabla` con la selección intacta. e2e: seleccionar 2, ver en el mapa, contar pines, volver; borrar 2 con confirmación.
  - **Añadido (16/12):** desde la fila de títulos hacia abajo, tema claro con la paleta (títulos más oscuros que las filas, filas alternas muy suaves, líneas verticales y horizontales visibles); fila de títulos fija arriba al desplazarse; barra fija abajo como la de Excel con desplazamiento horizontal siempre visible y zoom (de 50 % a 150 %, botones − y + y deslizador; se recuerda en ese aparato con `setSetting('tablaZoom')`).

- [ ] **Step 1: e2e que falla** — escenario `tabla` en `tests/e2e.py`: carga el Excel de ejemplo con la forma del territorio; comprueba los títulos; escribe en la celda de notas de un cliente y en otra columna; filtra por población con el embudo y cuenta filas; añade una columna «Zona», escribe un valor, la renombra a «Área» y la quita (acepta el aviso); vacía el nombre y comprueba el aviso y que el nombre sigue (Review Focus 4); comprueba en la ficha que la nota y el valor salen; capturas en escritorio sin textos `null/undefined/NaN`.
- [ ] **Step 2:** `python3 tests/e2e.py tabla` → falla.
- [ ] **Step 3:** implementar store y vista.
- [ ] **Step 4:** `python3 tests/e2e.py tabla` en verde y mirar las capturas.
- [ ] **Step 5:** commit «La tabla del ordenador como su Excel: se escribe en las celdas, filtros y columnas».

### Task 6: La ficha y el móvil con sus columnas

**Files:**
- Modify: `js/views/clientView.js` (sección Datos), `js/views/listView.js` si muestra columnas propias
- Test: `tests/e2e.py` (ampliar `tabla`)

**Interfaces:**
- Consumes: `state.hoja`, `cellValue`.
- En la ficha, las columnas propias salen con el título de la hoja y en su orden (no con la clave interna); las que no tienen título salen como «Nº» si son números y si no con la letra de la columna; no se muestra «Última visita».

- [ ] **Step 1:** ampliar el e2e: tras renombrar «Zona» a «Área», la ficha en el móvil muestra «Área».
- [ ] **Step 2:** falla.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** en verde.
- [ ] **Step 5:** commit «La ficha muestra sus columnas con sus títulos».

### Task 7b: Informes de errores para Samuel (avisos)

**Files:** Create `js/avisos.js`; Modify `js/syncCore.js` (`payloadOf`/`mergeSync` llevan `avisos`), `js/store.js` (`state.avisos`, `addAviso`), `js/sync.js`, `tools/datos.mjs` (comando `avisos`); Test: `tests/unit.test.mjs`, `tests/sync.test.mjs`
**Interfaces (Produces):** `makeAviso({ tipo, mensaje, detalles }, now) => { id, fecha, tipo, mensaje, detalles, aparato }` (detalles: objeto JSON con lo necesario para entender el fallo: títulos leídos, columnas reconocidas, filas afectadas con sus valores, versión de la app; máx. 50 KB, se recorta); `mergeAvisos(a, b) => Aviso[]` (unión por id, ordenados por fecha, como mucho los 50 últimos); `store.addAviso(...)`. Viajan cifrados en el mismo archivo que los clientes. `node tools/datos.mjs avisos [n]` los imprime legibles. En la app no hay ninguna pantalla para verlos (su padre no los ve).
- [ ] Tests: `makeAviso` recorta detalles grandes; `mergeAvisos` une sin duplicar y se queda con 50; `mergeSync` conserva los avisos de los dos lados; `payloadOf` sin avisos no cambia el payload actual.
- [ ] Implementar; tests en verde; commit «Informes de errores para Samuel, cifrados con los datos».

### Task 8: Mapa — «Por revisar» en naranja y botón para ocultar visitados

**Files:** Modify `js/map.js` (color del pin), `js/views/mapView.js` (botón), `css/app.css`; Test: `tests/e2e.py` (escenario `mapa-filtro`)
- Pin de cliente con `needsReview(c)`: naranja **con un «!» blanco en el pin** (como el «?» de los aproximados) (elegir un naranja que se distinga de las autovías `#ffcf70` del mapa y del rojo coral; borde oscuro como los demás). Prioridad de color: aproximado gris < por revisar naranja < visitado verde.
- Botón redondo arriba a la derecha del mapa, igual que los demás controles de cristal, solo icono (ojo / ojo tachado), `aria-label` «Ocultar visitados» / «Mostrar visitados»; oculta los clientes en verde; se recuerda con `setSetting('ocultarVisitados')`.
- [ ] e2e: con un cliente visitado y uno por revisar, captura con los colores; pulsar el botón oculta el verde, volver a pulsar lo muestra.
- [ ] Implementar; e2e en verde; mirar capturas; commit.

### Task 9: Lista — cabeceras por letra y abecedario tipo Apple; pestañas

**Files:** Create `js/views/alphaIndex.js` (abecedario); Modify `js/views/listView.js`, `js/views/common.js` o donde estén las pestañas, `css/app.css`; Test: `tests/unit.test.mjs` (agrupado), `tests/e2e.py` (escenario `lista-letras`)
**Interfaces:** `letterOf(nombre) => 'Otros' | 'A'…'Z' | 'Ñ'` (sin tildes: Á→A; número o símbolo → Otros) y `groupByLetter(clients) => [{ letra, clientes }]` con «Otros» primero.
- **(20:20)** Se quita el botón de orden «De la A a la Z» (no hace nada a la vista): la lista va siempre de la A a la Z. «Más cerca» se queda como botón que se enciende y se apaga, solo cuando hay ubicación (encendido: por distancia y sin letras). Cabecera fina (≈ un tercio de la altura de una fila) por letra.
- Abecedario a la izquierda, aparece al desplazar la lista y se esconde al rato; al pasar el dedo o el ratón por encima salta a la letra y la letra bajo el dedo crece (efecto lupa) con una burbuja grande; respeta `prefers-reduced-motion`.
- **(20:23)** En las pantallas con flecha de volver (p. ej. «Clientes sin ubicar», ajustes, ficha en el panel del ordenador) se ocultan las pestañas de arriba (Clientes / Ruta / ⋯) y el título de la pantalla sube a su sitio.
- Pestañas: «Más» solo icono (⋯) con `aria-label="Más"`; la pestaña elegida con sombra (levantada). En el ordenador se quita el título «Clientes» de debajo de las pestañas.
- [ ] Tests de `letterOf`/`groupByLetter` (Ácaro→A, 3GH→Otros, Ñu→Ñ, orden con Otros primero); e2e con capturas en móvil y ordenador.
- [ ] Implementar; tests en verde; mirar capturas; commit.

### Task 7: Todo junto y publicado

- [ ] **Step 1:** `node --test tests/unit.test.mjs tests/sync.test.mjs` y `python3 tests/e2e.py` completo → todo OK.
- [ ] **Step 2:** `node tools/build-sw.mjs`, commit y `git push origin main`.
- [ ] **Step 3:** en el navegador real del ordenador de Samuel (pestaña ya abierta), recargar y cargar el Excel de ejemplo; comprobar la tabla con el mapa real.
- [ ] **Step 4:** actualizar `docs/puesta-en-marcha.md` (la tabla sustituye a su Excel; cómo descargar y subir).
