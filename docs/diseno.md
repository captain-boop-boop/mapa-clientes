# Mis Clientes: diseño

## Para qué es

App para el padre de Samuel, que visita clientes por la Comunidad de Madrid y no se maneja bien con la tecnología. Usa Android. Tiene la lista de clientes en un Excel.

Tiene que poder:

- Cargar el Excel y ver cada cliente como un punto en un mapa sencillo (sin satélite).
- Verse a sí mismo en el mapa.
- Añadir clientes nuevos de forma fácil, que se ubiquen solos.
- Apuntar notas y cambiar datos más adelante.
- Volver a cargar el Excel actualizado y que la app detecte sola qué ha cambiado.
- Preparar la ruta del día, verla dibujada en el mapa y cambiar el orden si no le gusta (conoce bien Madrid).
- Conducir con Google Maps.

## Decisiones tomadas con Samuel

- **Nada de nube.** Los datos se guardan solo en el móvil.
- **Versión de ordenador** si se puede, comunicándose de forma sencilla.
- **Google Maps para conducir**, pero la ruta se ve y se decide dentro de la app.
- **Reimportar el Excel** detectando nuevos, cambiados y desaparecidos.

## Enfoques considerados

| Enfoque | Ventajas | Inconvenientes |
|---|---|---|
| Google My Maps (sin programar) | Cero código, importa Excel | La app de Android está descatalogada, notas incómodas en el móvil, sin rutas ni reimportación inteligente |
| App nativa Android (APK) | Integración total | Más trabajo, hay que instalar APK a mano y recompilar para cada cambio, sin versión de PC |
| **App web instalable (PWA)** ✔ | Se instala desde un enlace, se actualiza sola, la misma app sirve en el PC, funciona sin conexión | Los datos viven en el navegador: hace falta copia de seguridad fácil |

Elegida: **PWA** alojada en GitHub Pages.

## Cómo está hecha

- HTML + CSS + JavaScript sin paso de compilación (módulos ES). Se puede editar y subir tal cual.
- Librerías incluidas en `vendor/` (sin depender de CDNs): Leaflet (mapa), Leaflet.markercluster (agrupar puntos), SheetJS (leer y escribir Excel), tipografía Atkinson Hyperlegible (diseñada para leerse bien con poca visión), iconos Lucide.
- **Mapa:** teselas vectoriales de OpenFreeMap (datos de OpenStreetMap) dibujadas con MapLibre dentro de Leaflet, con un estilo propio: calles y carreteras con nombre, cartel azul para autovías (A-4, M-40) y blanco para carreteras (M-506), pueblos, parques y agua. **Sin ningún lugar** (tiendas, teatros, bares): en el mapa solo están los clientes, con su nombre al acercarse. Si el móvil no puede dibujar mapas vectoriales, se usa CARTO Voyager en imágenes.
- **Ubicar direcciones:** CartoCiudad (servicio oficial del IGN, muy bueno con direcciones españolas) y, si falla, Nominatim (OpenStreetMap). Gratis, sin claves.
- **Rutas:** OSRM (OpenStreetMap) para tiempos reales por carretera y el dibujo de la ruta. El orden óptimo se calcula en el propio móvil (exacto hasta 12 paradas, heurístico por encima). Si no hay conexión, estima en línea recta.
- **Datos:** IndexedDB del navegador, con petición de almacenamiento persistente.
- **Comunicación móvil ⇄ ordenador sin nube:** botón "Enviar copia" que genera un archivo y abre el menú de compartir de Android (WhatsApp, correo, Drive...). En el otro aparato, "Recuperar o unir una copia" fusiona sin perder notas (gana el cambio más reciente de cada cliente, las notas se suman).

## Reimportar el Excel

1. Se empareja cada fila con un cliente existente por: ID de la app (si el Excel lo exportó la propia app) → código de cliente → nombre + dirección → nombre + población → nombre si es único.
2. Para cada campo se compara con lo que traía el Excel la vez anterior. Solo se proponen los campos que el Excel ha cambiado, así no se pisan las correcciones hechas a mano en el móvil.
3. Resumen: nuevos (se añaden), con cambios (se puede desmarcar alguno), ya no están en el Excel (por defecto se mantienen; si se marcan van a la papelera) y sin cambios.
4. Si las columnas son las mismas que la vez anterior, se salta el paso de elegir columnas.

## Interfaz

- Pestañas abajo con icono y texto: Mapa, Clientes, Ruta, Más.
- Botones grandes (mínimo 56 px), letra grande y ajustable (Normal, Grande, Muy grande).
- El botón "atrás" de Android funciona (rutas con `#`).
- Las acciones de borrar se pueden deshacer y lo borrado va a una papelera.
- La visita guiada muestra cada parada como un cartel de carretera azul: grande, legible al sol, con "Llévame" (abre Google Maps navegando), "Llamar" y "Ya lo he visitado".
- En pantallas anchas (ordenador) el mapa queda siempre a la derecha y el panel a la izquierda.

## Lo que queda abierto

- Ajustar el detector de columnas cuando llegue el Excel real.
- Publicar en GitHub Pages (Samuel crea el repositorio `mapa-clientes`).
