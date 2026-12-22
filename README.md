# Mis Clientes

App para ver los clientes de un Excel en un mapa, ver lo lejos que están, apuntar notas y visitas, preparar la ruta del día y conducir con Google Maps. Está pensada para alguien que no se maneja bien con el móvil: letra grande, botones grandes, pocas opciones por pantalla y un «¿seguro?» antes de llamar, borrar o decidir.

Es una app web instalable (PWA). Se instala en Android desde un enlace y funciona sin conexión. La misma app sirve en el ordenador, con funciones distintas:

| | Móvil | Ordenador |
|---|---|---|
| Mapa con su posición | Sí (pide ubicación) | Sí (no pide ubicación) |
| Cargar Excel | No | Sí |
| Añadir clientes | Botón «Añadir cliente», abajo a la derecha | El mismo botón «Añadir cliente», sobre el mapa |
| Cambiar datos y notas | En la ficha, «Editar contacto» | En la ficha, «Editar contacto» (las notas, en la misma ficha) |
| Llamar y WhatsApp | Sí, preguntando antes (en la ficha y en la tarjeta del mapa) | Solo enseña el número |
| Tabla tipo Excel definitivo | Solo para mirar | Sí, y se descarga |
| Por revisar (cambios del Excel aplazados) | Solo para mirar (se decide en el ordenador) | Sí |

## Qué hace

- **Mapa claro y limpio** con nombres de calles y números de carretera, sin tiendas ni puntos de interés: solo sus clientes. Los clientes juntos salen como «3 clientes».
- **Distancias**: a cuántos km está cada cliente y círculos de 2, 5, 10 y 20 km.
- **Excel**: reconoce solo qué columna es cada dato y se sube sin preguntar nada. Lo que solo cambió en el Excel entra; lo cambiado solo en la app se queda. Si un dato cambió en los dos sitios, entra lo del Excel y al terminar se pregunta «¿Con cuál me quedo?» con «Nuevo:» y «Antiguo:» («Con el nuevo», «Con el antiguo» o **decidir más tarde**, que lo deja en «Por revisar»). Nunca se borra un cliente al subir. Si falla una columna no se sube nada; si fallan algunas filas, se sube el resto. En los dos casos sale «… avisa a Samuel» y queda un informe técnico (`node tools/datos.mjs avisos`).
- **Tabla** (el Excel definitivo) con las mismas columnas y en el mismo orden que el Excel del padre. Las notas del móvil van detrás de su texto en su columna de notas (o en una columna «Notas» si su Excel no tiene). Las visitas no van al Excel; la posición y el ID de cada cliente van en columnas escondidas. Se descarga en Excel con ese formato y se puede volver a cargar sin duplicar nada.
- **Añadir clientes** que se ubican solos en el mapa (en el móvil, también con «Estoy aquí»).
- **Ruta**: elegir clientes, ordenarlos por el camino más corto, verla dibujada y cambiar el orden con flechas. Modo guiado parada a parada con «Llévame con Google Maps».
- **Sincronización automática y cifrada** entre el ordenador y el móvil (ver abajo).
- Papelera (por día de borrado, con «Recuperar»; sin «vaciar»), historial de cambios, letra ajustable y ayuda.

## Datos y seguridad

- **Todo se guarda primero en el aparato** (IndexedDB). Sin cobertura no se pierde nada: se sube solo al volver la conexión. Si el guardado falla (por ejemplo, por falta de espacio) la app avisa y reintenta.
- **Sincronización** con un repositorio **privado** de GitHub. Antes de salir del aparato, los datos se cifran con AES-GCM de 256 bits; la clave solo está en los aparatos enlazados. En GitHub solo hay un archivo que no se puede leer, y su historial sirve de copias antiguas.
- Si dos aparatos cambian lo mismo a la vez, se unen **dato a dato**: gana el cambio más reciente de cada dato y las notas y visitas se suman.
- El móvil se enlaza **escaneando un código QR desde la propia app**, así la llave no pasa por el historial del navegador. Un enlace nunca puede cambiar el sitio con el que ya se sincroniza un aparato.
- **Política de seguridad del contenido (CSP)**: la app solo ejecuta su propio código y solo habla con los servicios de la lista. El buscador de direcciones de CartoCiudad (que responde con código) va en una caja aislada que no puede leer los datos de la app.
- Los nombres de los clientes se pintan siempre como texto, nunca como HTML.

Qué sale a internet: a GitHub, el archivo cifrado; a CartoCiudad y Nominatim, direcciones (sin nombres) para ubicarlas en el mapa; a OSRM, las coordenadas de las paradas de la ruta; a OpenFreeMap (y OpenStreetMap de respaldo), la zona del mapa que se está mirando.

## Puesta en marcha

Ver [docs/puesta-en-marcha.md](docs/puesta-en-marcha.md): crear los repositorios, la llave de GitHub, publicar, instalar en el móvil y enlazar.

## Desarrollo

Sin compilación: HTML, CSS y módulos de JavaScript. Para probar en local:

```bash
python3 -m http.server 8000      # y abrir http://localhost:8000
node tools/build-sw.mjs          # tras cambiar archivos: actualiza la lista del modo sin conexión y js/version.js
node --test tests/unit.test.mjs tests/sync.test.mjs
python3 tests/e2e.py             # pruebas en Chrome con Playwright (servicios simulados)
```

Estructura:

- `js/store.js`: datos en el aparato. `js/merge.js` y `js/model.js`: unión dato a dato.
- `js/sync.js` y `js/syncCore.js`: sincronización cifrada con GitHub.
- `js/importer.js` y `js/excel.js`: leer, comparar y exportar el Excel. `js/uploadPlan.js`: la subida entera; `js/review.js`: «Por revisar».
- `js/views/importView.js` y `js/views/reviewCards.js`: pantalla de subir y las tarjetas «¿Con cuál me quedo?» (también en «Por revisar»).
- `js/map.js` y `js/mapstyle.js`: mapa (Leaflet + MapLibre con estilo propio sobre OpenFreeMap).
- `js/geocode.js` y `geo-frame.html`: buscar direcciones (CartoCiudad aislado, Nominatim de respaldo).
- `js/routing.js` y `js/tsp.js`: rutas (OSRM) y orden de visita.
- `js/views/`: pantallas.

Mapa: © OpenStreetMap, OpenMapTiles, OpenFreeMap. Direcciones: CartoCiudad (IGN) y Nominatim. Rutas: OSRM. Iconos: Lucide. Letra: Atkinson Hyperlegible.
