# Los dos formatos más parecidos — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la versión de móvil y la de ordenador se parezcan mucho más y tengan menos cosas en pantalla, según el spec.

**Architecture:** PWA en módulos ES sin compilar. `js/main.js` hace las rutas y la barra de pestañas; cada pantalla es un módulo en `js/views/` que devuelve `{ el | overlay, layout, cleanup }`. `isWide()`/`isDesktop()` (900 px) separan los dos formatos. Estilos en `css/app.css` y `css/table.css`.

**Tech Stack:** JS sin dependencias nuevas, Leaflet + MapLibre, pruebas de Node (`node --test tests/unit.test.mjs tests/sync.test.mjs`) y de Playwright (`PYTHONDONTWRITEBYTECODE=1 python3 tests/e2e.py [escenario]`, puerto fijo 8765, nunca dos a la vez).

**Spec:** docs/superpowers/specs/2026-12-17-dos-formatos-design.md

## Global Constraints

- La app se adapta a su Excel: nunca se cambia un dato suyo, ni títulos, ni orden.
- Nunca se pierde información; antes de algo irreversible, `confirmDialog` («¿Seguro…?»).
- En el móvil solo se mira, salvo «Añadir» y «Editar contacto».
- En el ordenador no se usa la ubicación ni se llama.
- Textos en español llano, sin tecnicismos, como el resto de la app.
- Ningún dato real de clientes en el repositorio: los datos de prueba son inventados.
- Al acabar cada tarea: `node tools/build-sw.mjs` si hay archivos nuevos, pruebas unitarias en verde, los escenarios e2e que toca en verde, y `docs/puesta-en-marcha.md` y la ayuda (`helpView` en `js/views/extraViews.js`) sin frases que ya no sean verdad.
- Cada commit termina con las líneas de atribución de la sesión.

## Review Focus

1. Pantallas de crear y editar cliente y la ruta guiada: el botón «Añadir» no tapa nada ni sale donde no debe.
2. Ventana que pasa de estrecha a ancha y al revés con la app abierta: los botones del mapa y el panel quedan bien en los dos sentidos.
3. Ordenador con la ficha, la ruta o los ajustes abiertos en el panel: el mapa sigue con sus botones y «Volver» lleva a la lista.
4. Móvil sin conexión o con datos del móvil: no empieza a bajar el mapa.
5. Datos guardados por la versión anterior (ajustes de casa, saludo, copia): la app abre sin errores.

---

### Task 1: Navegación y «Añadir» en los dos formatos

Spec, decisiones 1 a 5.

**Files:** `js/main.js`, `js/views/listView.js`, `js/views/mapView.js` (solo la rueda → tres puntos), `js/views/moreView.js` (título), `js/views/common.js` si hace falta, `css/app.css`, `tests/e2e.py`.

- [ ] Barra de abajo del móvil con solo «Mapa» y «Clientes». En el ordenador, sin barra de pestañas: el panel empieza en la lista y lo demás se abre con flecha de volver (`#/mas` sigue siendo la ruta de Ajustes; su cabecera dice «Ajustes» y lleva flecha en los dos formatos).
- [ ] Botón «Ajustes» con tres puntos a la derecha del buscador: en la barra del mapa (móvil) y en la fila del buscador de Clientes (móvil y ordenador). Sin título «Clientes» en el móvil.
- [ ] Botón flotante «Añadir» (melocotón, «+» y la palabra) abajo a la derecha: móvil en Mapa y Clientes, ordenador sobre el mapa siempre que se vea el mapa. Lleva a `#/nuevo`. «Dónde estoy» queda encima en el mapa del móvil. Fuera en crear/editar y en la ruta guiada. Se quita «Nuevo» del panel del ordenador.
- [ ] e2e: actualizar las comprobaciones que usan las pestañas, «Más», «Nuevo» o el «+» de la barra; añadir una que compruebe en los dos formatos el «Añadir» abajo a la derecha y los tres puntos que abren Ajustes.

### Task 2: El mapa, igual en los dos formatos

Spec, decisiones 6 a 9.

**Files:** `js/views/mapView.js`, `js/main.js` (botones del mapa en el ordenador, que están aunque el panel cambie de pantalla), `js/views/routeView.js` si hace falta, `css/app.css`, `tests/e2e.py`.

- [ ] Fuera el aviso «N clientes por colocar bien» (se quedan el de progreso y el de sin conexión). «Ruta del día» → «Ruta». Barra de búsqueda del mapa algo más fina.
- [ ] Ordenador: sobre el mapa, siempre, el botón «Ruta» (con su número si hay paradas; abre `#/ruta` en el panel), el ojo de visitados y «Añadir». Sin «Distancias» ni «Dónde estoy». Sin buscador sobre el mapa.
- [ ] e2e: el mapa del ordenador tiene «Ruta», el ojo y «Añadir»; el del móvil ya no tiene el aviso de «por colocar bien» con clientes sin ubicar.

### Task 3: Clientes — botones siempre y tabla de solo mirar en el móvil

Spec, decisiones 10 y 11.

**Files:** `js/views/listView.js`, `js/views/reviewView.js` / `js/views/reviewCards.js`, `js/views/tableView.js` (+ los `table*.js` que haga falta), `css/app.css`, `css/table.css`, `tests/e2e.py`.

- [ ] «Por revisar (N)» y «Sin ubicar (N)» siempre, también con 0 y en el móvil (con 0, el aspecto tranquilo que ya tienen).
- [ ] Móvil, «Por revisar»: tarjetas sin botones de decidir y la línea «Esto se decide en el ordenador.»
- [ ] Botón «Tabla» en el móvil. En el móvil la tabla solo se mira: sin escribir en celdas, sin menús de columna que cambien algo, sin borrar, sin cargar ni descargar Excel. Buscar, filtrar, ordenar, elegir filas y «Ver en el mapa» sí.
- [ ] e2e: las dos cosas en el móvil, y que en el ordenador todo sigue igual.

### Task 4: Ajustes, solo lo que se usa

Spec, decisiones 12 y 13.

**Files:** `js/views/moreView.js`, `js/views/routeView.js` (fuera «Mi casa»), `js/main.js` (rutas que ya no se usan: dejar `#/casa`, `#/mapa-guardado` sin enlace o quitarlas si nada las usa), `js/views/extraViews.js` (ayuda), `tests/e2e.py`, `docs/puesta-en-marcha.md`.

- [ ] Quitar de Ajustes lo de la decisión 12. Dejar lo de la 13, con la sincronización enlazada como una sola línea de estado.
- [ ] Ruta sin «Mi casa»: sale de donde estás (móvil) o del primer cliente (ordenador); si un aparato tenía guardado empezar o acabar en casa, se toma como «donde estoy» sin errores.
- [ ] e2e: Ajustes no tiene esas cosas; la ruta funciona sin casa.

### Task 5: El mapa sin internet se guarda solo

Spec, decisión 14.

**Files:** `js/offlineMap.js` o un módulo nuevo pequeño, `js/main.js` (arranque y vuelta de la conexión), `js/views/moreView.js` (la línea de estado), `tests/unit.test.mjs` (la decisión de si descargar es una función pura), `tests/e2e.py`.

- [ ] `shouldAutoSave({ online, connection, saved, planVersion })` pura: no con `cellular` ni `saveData`, no sin conexión, no si ya está guardado con este plan. Pruebas unitarias de cada caso.
- [ ] Al arrancar y en `online`: si toca, guardar el mapa en segundo plano con `saveMap` (poco a poco, sin bloquear), una sola descarga a la vez, se puede reanudar.
- [ ] En Ajustes, una línea: «Mapa sin internet: guardado» / «guardándose, N %» / «se guardará con wifi».
- [ ] e2e: con la región de prueba pequeña (`window.__MAPA_REGION`), al abrir se guarda sola y Ajustes lo dice.

### Task 6: Su Excel, sus nombres (añadido el 17/12 por la noche)

Lo decide Samuel en el chat el 17/12 (20:29–20:53). No cambia el spec; lo completa.

**Files:** `js/sheet.js`, `js/uploadPlan.js` (al construir o rehacer la hoja desde su archivo), `js/excel.js` (columnas ocultas), `js/views/tableGrid.js`, `js/views/editView.js`, `js/model.js` si hace falta, `tests/unit.test.mjs`, `tests/e2e.py`.

- [ ] Columna de notas con un título que es una frase (como su columna I, «Nada: pero creo que es perro de presa…»): su título en la app y en el Excel descargado pasa a ser «Observaciones». Su `id` sigue siendo el título original, para que su Excel antiguo se siga reconociendo. Un título normal («Notas», «Observaciones», «Comentarios») no se toca. Pruebas unitarias: primera carga, subir su Excel antiguo después (sin columna repetida ni cambios falsos), y el Excel descargado.
- [ ] Columna sin título (su columna A): en la app se llama «#» (cabecera de la tabla, ficha, menús de columna). En el Excel descargado sigue sin título, como en el suyo.
- [ ] «Editar contacto» y «Añadir»: fuera las casillas «Persona de contacto», «Correo» y «Código de cliente», salvo que su Excel tenga esa columna o el cliente ya tenga algo escrito en ella (para no esconder nada). Los correos y las personas los apunta él en Observaciones.
- [ ] Excel descargado: las columnas ocultas («Latitud», «Longitud», «ID de la app») además de ocultas, sin ancho, para que no se noten.
- [ ] «Reference Field 1» y el resto de sus columnas, como están.

### Task 7: Coherencia (de la auditoría del 17/12; decisiones de Samuel a las 20:57)

Hallazgos con su número en `.superpowers/sdd/2026-12-17-dos-formatos/auditoria.md`.

**Files:** los que toque cada punto (sobre todo `js/views/editView.js`, `clientView.js`, `mapView.js`, `routeView.js`, `extraViews.js`, `tableView.js`, `syncView.js`, `common.js`, `css/app.css`), `docs/puesta-en-marcha.md`, `tests/e2e.py`.

- [ ] (1) En el ordenador no se pide la ubicación: fuera «Estoy aquí» de «Editar contacto» y su frase de ayuda (y cualquier otro botón que use `getMyPosition`) cuando `isDesktop()`.
- [ ] (3) Ningún texto dice que el Excel lleva las visitas; «Descargar Excel» describe lo que hace.
- [ ] (4) «Vaciar la ruta» al terminar la ruta guiada: con `confirmDialog` como el otro «Vaciar» y con aspecto discreto (no primario, sin icono de papelera).
- [ ] (8) Al borrar un cliente, en todos los sitios la misma frase para recuperarlo: «Lo tienes en Ajustes, Papelera.»
- [ ] (9) Editar se llama siempre «Editar contacto», con un solo botón en la ficha del ordenador.
- [ ] (11) Crear se llama siempre «Añadir cliente» (botón flotante, vacíos, tabla, título de la pantalla).
- [ ] (12) La tabla: «Tabla», «Cargar Excel», «Descargar Excel».
- [ ] (13) Clientes fuera del mapa: siempre «ubicar» («Sin ubicar», «Ubicar en el mapa», «Ubicando clientes…», «Ubicación aproximada»…), nunca «colocar».
- [ ] (17) Comillas «» en todos los textos; (21) botones de peligro con el mismo estilo.
- [ ] (24) La tarjeta del mapa tiene «WhatsApp» cuando la ficha lo tiene (mismo criterio).
- [ ] Papelera: sin «Vaciar la papelera» (ni en el móvil ni en el ordenador: «ningún borrar todo»); la lista va por fecha de borrado, la más reciente arriba, con cabeceras finas por día como las de las letras («Hoy», «Ayer», «15 de diciembre»…). «Recuperar» se queda.
- [ ] Móvil: «Desenlazar este aparato» fuera del móvil (se queda en el ordenador, en Sincronizar). «Borrar cliente», notas, visitas y «Ya lo he visitado» se quedan.
- [ ] (2) del resto, (5), (14)–(16), (18)–(20), (22), (23), (25), (26): solo si es redacción o código muerto evidente y no choca con las tareas 1–6; lo demás, al informe para Samuel.
