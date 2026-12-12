# La tabla del ordenador como su Excel

Fecha: 12/12/2026. Aprobado por Samuel en el chat, con sus correcciones.

## Por qué

Fernando lleva sus clientes en su propio Excel (`Fichero_Territorio.xlsx`). Samuel quiere que
deje de usar ese Excel y use el de la app, que se sincroniza con el móvil. Para que lo acepte,
la tabla del ordenador tiene que parecerse a su Excel y dejarle hacer lo mismo que hace allí.

Regla de Samuel: **la app se adapta al Excel, no al revés**. Su Excel no se toca, y lo que hay en
la app tiene que poder salir igual que su Excel.

## Objetivos

- La tabla del ordenador muestra sus columnas, con sus títulos y en su orden, y sus datos tal
  cual (incluida su columna A sin título y la columna vacía «Reference Field 1»).
- Se escribe directamente en las celdas. Cada cambio se guarda solo y llega al móvil.
- Filtro por columna como el autofiltro de su Excel, ordenar al pulsar el título y buscar.
- Añadir, renombrar y quitar columnas (quitar pide confirmación). Añadir fila = cliente nuevo.
- Descargar el Excel al ordenador con sus columnas. Subir un Excel, aunque sea viejo, sin
  deshacer lo que ya es más nuevo en la app.

## Fuera de alcance

- Fórmulas, colores, celdas combinadas, varias hojas: su Excel no los usa.
- Editar la tabla en el móvil (en el móvil sigue la ficha y «Editar contacto»).

## Decisiones de Samuel

- **Notas**: lo que escriba en el móvil va a su columna de notas, a continuación de lo que ya
  hay y **con su estilo**: texto seguido, frases separadas por punto, sin fecha.
- **Visitas**: no van al Excel («si no las tiene en su Excel es que no las necesita»). La app
  las sigue guardando para sí (verde en el mapa, ruta de ayer).
- **Título de la columna de notas** (es un trozo de la nota del cliente nº 12): se deja tal cual.
- **NO MADRID, BURGOS, LUGO…** en TELÉFONO: salen en el mapa como los demás; en la ficha se ve
  el texto, sin botón de llamar.

## Cómo se construye (decisiones del constructor)

- **Tabla propia**, sin librería de hojas de cálculo: lo justo (editar celda, filtrar, ordenar,
  columnas), con el mismo estilo de la app y sin licencias ni peso extra.
- **Definición de la hoja** sincronizada (columnas: id estable, título, campo o columna propia),
  en el archivo cifrado junto a los clientes, con fecha de cambio y gana la más nueva. Los datos
  de columnas propias siguen en `extra` de cada cliente, con la clave estable de la columna:
  renombrar solo cambia el título.
- **Notas**: cada nota del móvil se sigue guardando aparte (así dos aparatos que escriben a la
  vez no se pisan). En la tabla y en el Excel, la columna de notas muestra su texto y detrás las
  notas del móvil unidas con su estilo. Al editar esa celda o subir un Excel, se reconocen las
  notas del móvil que siguen igual al final del texto; el resto es su texto.
- **Excel descargado**: sus columnas en su orden y, escondidas, las que la app necesita para
  reconocer cada fila (ID y posición). Una hoja escondida guarda cómo estaba cada cliente al
  descargarlo.
- **Subir un Excel**: comparación a tres bandas por celda (cómo estaba al descargarlo, cómo
  viene, cómo está en la app). Solo se aplica lo que cambió en el Excel; lo que cambió en los dos
  sitios va a «Por revisar». Si el Excel no trae esa hoja (por ejemplo, su Excel antiguo), se
  compara con la última carga, como hasta ahora.

## Comprobado de verdad (12/12/2026, navegador real en el ordenador de Samuel)

- Mapa real y rutas reales (OSRM) funcionan. GitHub responde desde el navegador.
- Búsqueda de direcciones: con el código postal CartoCiudad fallaba mucho o daba otro portal;
  corregido (sin código postal y con alternativas).
- Mapa sin conexión: la Comunidad de Madrid completa son unos 7.500 trozos (70–150 MB).
  España completa serían unos 1,8 GB: no.
- No comprobado aquí: el modo sin conexión (el navegador de Claude no deja instalar el service
  worker); hay que mirarlo en Chrome.
