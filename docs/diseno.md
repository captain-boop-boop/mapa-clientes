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

- **Los datos viven en los aparatos.** Al principio, nada de nube; después Samuel eligió **sincronización automática y cifrada**: el archivo en GitHub no se puede leer sin la clave de los aparatos.
- **Ordenador + móvil**, con funciones distintas: el ordenador carga el Excel, escribe en la tabla definitiva, decide los cambios aplazados y no llama ni pide ubicación; el móvil ve el mapa, pide ubicación, llama preguntando antes y solo cambia clientes con «Añadir cliente» o con «Editar contacto» (la tabla y «Por revisar» también se ven en el móvil, pero solo para mirar).
- **Google Maps para conducir**, pero la ruta se ve y se decide dentro de la app. La ruta se usará poco; lo importante es moverse por el mapa y ver lo lejos que están los clientes.
- **Reimportar el Excel** detectando nuevos, cambiados y desaparecidos, con «Usar lo del Excel / Quedarme con lo mío / Decidir más tarde» y una sección «Por revisar».
- **«¿Seguro?»** antes de llamar, borrar o tomar decisiones.
- **Interfaz A**: abajo, Mapa | Clientes, y «Añadir cliente» flotante abajo a la derecha. Tema oscuro con su paleta (#F8B195, #F67280, #C06C84, #6C5B7B, #355C7D) y el mapa en tonos claros.
- **Bienvenida**: círculos que crecen a distinta velocidad y la caricatura del padre inclinándose a un lado y a otro (3,2 s).

## Enfoques considerados

| Enfoque | Ventajas | Inconvenientes |
|---|---|---|
| Google My Maps (sin programar) | Cero código, importa Excel | La app de Android está descatalogada, notas incómodas en el móvil, sin rutas ni reimportación inteligente |
| App nativa Android (APK) | Integración total | Más trabajo, hay que instalar APK a mano y recompilar para cada cambio, sin versión de PC |
| **App web instalable (PWA)** ✔ | Se instala desde un enlace, se actualiza sola (la versión nueva se baja por detrás y vale desde la siguiente vez que se abre), la misma app sirve en el PC, funciona sin conexión | Los datos viven en el navegador: hace falta copia de seguridad fácil |

Elegida: **PWA** alojada en GitHub Pages.

## Cómo está hecha

- HTML + CSS + JavaScript sin paso de compilación (módulos ES). Se puede editar y subir tal cual.
- Librerías incluidas en `vendor/` (sin depender de CDNs): Leaflet (mapa), Leaflet.markercluster (agrupar puntos), SheetJS (leer y escribir Excel), tipografía Atkinson Hyperlegible (diseñada para leerse bien con poca visión), iconos Lucide.
- **Mapa:** teselas vectoriales de OpenFreeMap (datos de OpenStreetMap) dibujadas con MapLibre dentro de Leaflet, con un estilo propio: calles y carreteras con nombre, mapa claro con autovías en melocotón y cartel azul (A-4, M-40), carteles blancos para carreteras (M-506), pueblos, parques y agua. **Sin ningún lugar** (tiendas, teatros, bares): en el mapa solo están los clientes, con su nombre al acercarse. Si el móvil no puede dibujar mapas vectoriales, se usa el mapa de OpenStreetMap en imágenes (CARTO, el de antes, empezó a pedir clave).
- **Ubicar direcciones:** CartoCiudad (servicio oficial del IGN, muy bueno con direcciones españolas) y, si falla, Nominatim (OpenStreetMap). Gratis, sin claves.
- **Rutas:** OSRM (OpenStreetMap) para tiempos reales por carretera y el dibujo de la ruta. El orden óptimo se calcula en el propio móvil (exacto hasta 12 paradas, heurístico por encima). Si no hay conexión, estima en línea recta.
- **Datos:** IndexedDB del navegador, con petición de almacenamiento persistente. Si el guardado falla, se avisa y se reintenta; si no se pudieron leer los datos, no se guarda encima. Si la app está abierta dos veces, las dos ventanas se unen en vez de pisarse.
- **Sincronización móvil ⇄ ordenador:** cifrado AES-GCM 256 en el aparato y un archivo en un repositorio privado de GitHub (API de contenidos, con control de versiones por `sha` y reintento si dos aparatos suben a la vez). Va sola: al abrir la app, unos segundos después de cada cambio, al volver la conexión y cada 2 minutos con la app abierta. Unión **dato a dato** (cada dato guarda cuándo se cambió; gana el más reciente, con protección ante relojes desfasados), notas y visitas se suman, y los clientes vaciados de la papelera dejan una marca con fecha para no volver (salvo que alguien los cambie después).
- **Enlazar el móvil:** el ordenador enseña un código QR con el repositorio, la llave y la clave, que se lee desde la propia app (así no queda en el historial del navegador). Un enlace no puede cambiar el sitio de un aparato ya enlazado.
- **Seguridad:** CSP estricta (solo código propio y los servicios de la lista), nombres pintados siempre como texto, y CartoCiudad (que responde con JSONP) dentro de un iframe aislado sin acceso a los datos.
- **Copia de seguridad en archivo:** ya no está en Ajustes; con la sincronización, el historial de cambios hace de copia. `tools/datos.mjs` sigue pudiendo leer y escribir los datos.

## Reimportar el Excel

1. Se empareja cada fila con un cliente existente por: ID de la app (si el Excel lo exportó la propia app) → código de cliente → nombre + dirección → nombre + población → nombre si es único.
2. Para cada campo se compara con lo que traía el Excel la vez anterior. Solo se proponen los campos que el Excel ha cambiado, así no se pisan las correcciones hechas a mano en el móvil.
3. Resumen: nuevos (se añaden), con cambios (en cada uno: usar lo del Excel, quedarme con lo mío o decidir más tarde), ya no están en el Excel (por defecto se mantienen; si se marcan van a la papelera) y sin cambios. Si un dato cambió también en la app desde el último Excel, se marca en rojo y por defecto se deja para más tarde. Antes de aplicar se pregunta con un resumen.
4. Lo aplazado va a **Por revisar** (Clientes, arriba, con el número), donde se ve «Ahora» y «En el Excel» y se decide con confirmación y «Deshacer».
5. Si las columnas son las mismas que la vez anterior, se salta el paso de elegir columnas.
6. La **tabla de clientes** y el Excel que se descarga usan las mismas columnas y el mismo orden que el Excel del padre, más notas, posición e ID al final (las visitas no van al Excel). Ese Excel se puede volver a cargar sin duplicar nada.

## Interfaz

- Móvil: abajo solo Mapa y Clientes. Ordenador: sin pestañas, la lista a la izquierda y el mapa a la derecha; la ficha, la ruta, los ajustes y lo demás se abren en ese panel con la flecha de volver.
- En los dos formatos, «Ajustes» son los tres puntos a la derecha del buscador, y «Añadir cliente» es un botón flotante melocotón abajo a la derecha (en el ordenador, sobre el mapa; en el móvil, en el mapa y en Clientes, con «Dónde estoy» encima). La barra de abajo del móvil y «Añadir cliente» se quitan al crear o editar un cliente y en la ruta guiada, para no salir sin querer.
- Sobre el mapa, los mismos botones en los dos formatos: «Ruta» (con el número de paradas; en el ordenador abre la ruta en el panel) y el ojo de los visitados. El móvil tiene además el buscador y «Dónde estoy»; en el ordenador no salen, porque no se usa la ubicación y el buscador es el del panel. En el mapa solo hay avisos pasajeros (mientras se ubican clientes y sin conexión); los que no se han podido ubicar están en Clientes, «Sin ubicar».
- Al salir de «Editar contacto» con cambios sin guardar, se pregunta (y cerrar el aviso cuenta como guardar).
- Los grupos de clientes juntos dicen «3 clientes» para no confundirlos con las paradas de la ruta.
- Botones grandes (mínimo 56 px), letra grande y ajustable (Normal, Grande, Muy grande).
- El botón "atrás" de Android funciona (rutas con `#`).
- Las acciones de borrar se pueden deshacer y lo borrado va a una papelera.
- La visita guiada muestra cada parada como un cartel de carretera azul: grande, legible al sol, con "Llévame" (abre Google Maps navegando), "Llamar" y "Ya lo he visitado".
- En pantallas anchas (ordenador) el mapa queda siempre a la derecha y el panel a la izquierda.

## Lo que queda abierto

- Ajustar el detector de columnas y la tabla cuando llegue el Excel real.
- Publicar en GitHub Pages (Samuel crea los repositorios: ver `docs/puesta-en-marcha.md`).
- Probar en el móvil real de su padre: mapa real de OpenFreeMap, OSRM, lector de QR y permisos.
