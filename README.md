# Mis Clientes

App para ver los clientes de un Excel en un mapa, preparar la ruta de visitas del día, apuntar notas y conducir con Google Maps. Pensada para alguien que no se maneja bien con el móvil: letra grande, botones grandes y pocas opciones por pantalla.

Es una app web instalable (PWA). Se instala en Android desde un enlace, funciona sin conexión y la misma app sirve en el ordenador. **Los datos se guardan solo en el aparato**, no hay nube.

## Qué hace

- Carga un Excel (.xlsx, .xls, .csv) y detecta sola qué columna es cada dato. Si las columnas son las mismas que la vez anterior, no pregunta.
- Coloca cada cliente en el mapa buscando su dirección. Los que no encuentra quedan marcados para colocarlos a mano.
- Al volver a cargar un Excel actualizado enseña qué clientes son nuevos, cuáles han cambiado (campo a campo) y cuáles ya no están. No pisa lo que se haya corregido a mano en el móvil ni toca notas y visitas.
- Muestra la posición del usuario.
- Alta de clientes con búsqueda de dirección, "Estoy aquí" o tocando el mapa.
- Ficha con llamar, WhatsApp, "Llévame" (Google Maps navegando), notas con fecha y visitas.
- Ruta del día: elegir clientes, ordenar por el camino más corto, verla dibujada, cambiar el orden con flechas, salir de casa o de donde estés, volver o no. Modo guiado parada a parada.
- Copia de seguridad en un archivo que se comparte por WhatsApp o correo. La misma copia sirve para pasar los datos al ordenador o a otro móvil, uniendo sin perder notas.
- Exportar a Excel con notas, última visita y coordenadas.
- Papelera, letra ajustable y ayuda.

## Publicarla en GitHub Pages

1. Crea en GitHub un repositorio **público** llamado `mapa-clientes`.
2. Sube todo el contenido de esta carpeta a la rama `main`.
3. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
4. En un par de minutos estará en `https://captain-boop-boop.github.io/mapa-clientes/`.

El código es público, pero los datos de los clientes nunca se suben: se quedan en el navegador de cada aparato.

## Instalarla en el Android de tu padre

1. Abre el enlace en **Chrome**.
2. Menú ⋮ → **Añadir a pantalla de inicio** → Instalar.
3. Ábrela desde el icono y acepta el permiso de ubicación.
4. Más → Cargar el Excel. Mándale el Excel por WhatsApp y elígelo desde la carpeta de Descargas o Documentos.
5. Recomendado: Más → Mi casa, y Más → Tamaño de la letra.

## En el ordenador

Abre el mismo enlace en Chrome o Edge (se puede instalar también). El mapa queda a la derecha y la lista a la izquierda. Para tener los datos del móvil: en el móvil, Más → Enviar copia de seguridad → mándatela por WhatsApp o correo; en el ordenador, Más → Recuperar o unir una copia.

## Cambiar algo

No hay paso de compilación: se editan los archivos y se suben. Antes de subir, actualiza la lista del service worker (si no, los móviles pueden tardar en ver la versión nueva):

```bash
node tools/build-sw.mjs
```

Para probar en local (la ubicación funciona en `localhost`):

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

Tests:

```bash
node --test tests/unit.test.mjs      # lógica
python3 tests/e2e.py                 # navegador con Playwright y Chrome, servicios simulados
                                     # (necesita pip install mapbox-vector-tile y el paquete npm smp-noto-glyphs: GLYPHS_DIR)
```

## Servicios externos (gratis, sin claves)

| Para qué | Servicio | Notas |
|---|---|---|
| Mapa | OpenFreeMap (teselas vectoriales de OpenStreetMap) con estilo propio en `js/mapstyle.js` | Sin tiendas ni lugares: solo calles, carreteras con su número, pueblos, parques y agua. Si el móvil no puede dibujarlo, usa CARTO Voyager |
| Direcciones | CartoCiudad (IGN) | Oficial, muy bueno con direcciones españolas |
| Direcciones (alternativa) | Nominatim (OpenStreetMap) | Máximo una petición por segundo |
| Rutas | OSRM (router.project-osrm.org y routing.openstreetmap.de) | Servidores públicos de demostración; si no responden, la app estima en línea recta |
| Navegación | Google Maps | Se abre con un enlace; en la ruta completa admite 10 paradas |

Para un solo usuario el uso es mínimo. Si algún día dejara de funcionar un servidor, se cambia en `js/routing.js`, `js/geocode.js` o `js/map.js`.

## Estructura

```
index.html, manifest.webmanifest, sw.js
css/app.css
js/main.js          arranque y pantallas
js/store.js         datos en el aparato (IndexedDB)
js/excel.js         leer y exportar Excel, detectar columnas
js/importer.js      comparar Excel nuevo con lo guardado
js/merge.js         unir copias de seguridad
js/geocode.js       buscar direcciones
js/routing.js       rutas y enlaces de Google Maps
js/tsp.js           orden más corto de visitas
js/map.js           mapa (Leaflet)
js/views/           cada pantalla
vendor/             Leaflet, markercluster, MapLibre, SheetJS, tipografía Atkinson Hyperlegible
js/mapstyle.js      colores y capas del mapa
ejemplo/            Excel de ejemplo con clientes inventados
docs/diseno.md      decisiones de diseño
```

Licencias de terceros en `vendor/`. Iconos de Lucide (ISC).
