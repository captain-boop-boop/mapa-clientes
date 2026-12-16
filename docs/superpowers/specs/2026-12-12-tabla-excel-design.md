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

## Añadido el 16/12/2026 (peticiones de Samuel tras probarla)

### Subir un Excel sin que su padre tenga que comprobar nada
- **Nunca** se le enseña la pantalla de «comprueba que cada dato está en su columna». La app
  reconoce las columnas sola (su Excel es casi siempre el mismo).
- **Problema de columna** (no se encuentra la del nombre, no se puede leer la fila de títulos, el
  archivo no es un Excel…): afecta a muchas filas, así que **no se sube nada**. A él le sale:
  «No se ha podido subir el Excel. Lo dejo en pausa: avisa a Samuel.» y queda un informe.
- **Problema de fila** (fila con datos pero sin nombre, el mismo cliente dos veces…): se sube todo
  lo demás y solo esas filas quedan en pausa; a él: «N filas se han quedado en pausa: avisa a
  Samuel.» y queda un informe.
- **Choque** (la misma celda cambiada en su Excel y en la app desde la última vez): se sube lo del
  Excel y, al terminar, una revisión: «Este cliente ya estaba, pero su teléfono ha cambiado con
  este Excel. ¿Con cuál me quedo?», con **Nuevo:** y **Antiguo:** debajo, y botones «Con el
  nuevo», «Con el antiguo» y «Decidir más tarde» (que lo deja en la lista de «Por revisar» que ya
  existe). Los cambios que solo vienen del Excel se aplican sin preguntar.
- Nunca se borra un cliente al subir un Excel (si falta en el Excel, se queda y se apunta en el
  informe).
- **Informe de errores**: técnico, para Samuel y para Claude, no para su padre. Se guarda cifrado
  junto a los datos (viaja con la sincronización) y se lee con `node tools/datos.mjs avisos` y el
  código de recuperación. Su padre solo ve la frase sencilla.

### Mapa
- Clientes «Por revisar» con dirección: en el mapa, en naranja (los visitados siguen en verde,
  los demás en rojo coral, los de ubicación aproximada en gris).
- Botón arriba a la derecha del mapa, solo icono, sin texto: oculta los visitados; otra pulsación
  los vuelve a mostrar.

### Lista de clientes
- Ordenada de la A a la Z: cabeceras finas (un tercio de la altura de una fila) con «Otros»
  (lo que empieza por número o símbolo) y luego «A», «B»… (Á cuenta como A; Ñ tras N).
- A la izquierda, un abecedario como el de Apple que aparece al desplazarse; al deslizar el dedo
  o el ratón por él salta a esa letra y la letra crece con un efecto de lupa.
- En el ordenador no se repite «Clientes» (fuera el título de debajo de las pestañas).

### Pestañas
- «Más» solo con los tres puntos, sin la palabra.
- La pestaña elegida se distingue con una sombra (parece levantada), no solo con el color.

### Tabla (además de lo anterior)
- Desde la fila de títulos hacia abajo, en claro, con la paleta de la app: la fila de títulos más
  oscura que las demás y las líneas verticales bien visibles.
- Abajo, fija, una barra como la de Excel: desplazamiento horizontal siempre a mano y zoom.

### Añadido (16/12, 20:14)
- Filas en pausa: a su padre le sale el aviso para que avise a Samuel, igual que con un fallo de
  columna. Nunca se pierde información ni se corta la cadena: lo que no se sube queda guardado en
  el informe con todos sus valores.
- Revisión de choques con más información para poder decidir: nombre y dirección del cliente,
  la columna (con su título del Excel), **Antiguo:** el valor que había y cuándo se cambió en la
  app, **Nuevo:** el que trae el Excel.
- Un cliente que falta en el Excel subido no es un error: se queda y se apunta en el informe.
  Los clientes solo se borran a mano desde la tabla de la app, tras un mensaje de confirmación.
- **Tabla: seleccionar varias filas** (casilla al principio de cada fila y otra en los títulos para
  todas las que se ven). Con filas seleccionadas aparece una barra: «Borrar» (con confirmación,
  van a la papelera como hasta ahora) y «Ver en el mapa»: el mapa muestra solo esos clientes, con
  una barra bien visible arriba «Viendo N clientes de la tabla» y un botón «Volver a la tabla».
- Mapa: los «Por revisar» en naranja **y con un signo de exclamación** en el pin.
