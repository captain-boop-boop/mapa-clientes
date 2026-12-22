# Puesta en marcha

Son unos 10 minutos en total. Los pasos 1 a 3 se hacen una sola vez.

## 1. Repositorio de la app (público, para GitHub Pages)

1. En GitHub, **New repository**. Nombre: `mapa-clientes`. Visibilidad: **Public**. Sin README ni nada más (vacío).
2. Dile a Claude que ya está creado: sube el código y activa Pages.
   Si lo haces tú: sube el contenido de esta carpeta a la rama `main` y en **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save**.
3. A los pocos minutos la app está en `https://captain-boop-boop.github.io/mapa-clientes/`.

El código es público, pero en este repositorio no hay ningún dato de clientes.

## 2. Repositorio de los datos (privado)

1. **New repository**. Nombre: `mapa-clientes-datos`. Visibilidad: **Private**. Vacío.

Aquí la app guardará un único archivo cifrado (`mis-clientes.datos`). Sin la clave, que solo está en los aparatos enlazados, no se puede leer. Cada cambio queda en el historial, así que también sirve de copias antiguas.

## 3. Llave de GitHub (token de grano fino)

1. GitHub → foto de perfil → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Token name**: `Mis Clientes`.
3. **Expiration**: lo más cómodo es *No expiration* (la llave solo sirve para ese repositorio privado). Si prefieres que caduque, pon 1 año: cuando caduque, la app avisa («Avisa a Samuel») y no se pierde nada; solo hay que crear otra y volver a activar.
4. **Repository access → Only select repositories →** `mapa-clientes-datos`.
5. **Permissions → Repository permissions → Contents: Read and write**. Nada más (Metadata: Read-only se pone sola).
6. **Generate token** y copia la llave (`github_pat_…`). Solo se ve una vez.

## 4. Activar en el ordenador

1. Abre la app en Chrome o Edge en el ordenador.
2. **Ajustes (los tres puntos, a la derecha del buscador) → Sincronizar con el móvil**.
3. Repositorio: `captain-boop-boop/mapa-clientes-datos`. Pega la llave. **Activar la sincronización**.
4. La app comprueba que el repositorio es privado y que la llave sirve, y sube los datos cifrados.
5. **Copia el código de recuperación** (en esa misma pantalla, abajo) y guárdalo en tu gestor de contraseñas. Es lo único que permite recuperar los datos si se pierden el móvil y el ordenador a la vez, porque la clave de cifrado solo vive en los aparatos. No lo compartas.
6. Para meter el Excel de tu padre: **Clientes → Tabla → Cargar Excel**. Desde ese momento la tabla del ordenador sustituye a su Excel (mira «La tabla del ordenador» más abajo).

## 5. Instalar en el móvil de tu padre y enlazar

1. En el móvil, abre el enlace de la app en **Chrome**.
2. Menú ⋮ → **Instalar aplicación** (o «Añadir a pantalla de inicio»). Ábrela desde el icono y acepta la ubicación.
3. En el ordenador: **Ajustes → Sincronizar con el móvil** (o «Detalles», si ya estaba enlazado) **→ Mostrar código para el móvil**.
4. En el móvil: **Ajustes (los tres puntos del buscador) → Sincronizar con el ordenador → Escanear el código**. Acepta el permiso de la cámara y apunta al código.
5. **Sí, enlazar**. En unos segundos aparecen los clientes.

Si el móvil no puede escanear desde la app (móviles muy antiguos), en el ordenador pulsa «El otro aparato no puede escanearlo» y lee el código con la cámara normal. Es menos seguro porque el enlace queda en el historial del navegador.

Recomendado en el móvil: **Ajustes → Tamaño de la letra** y, con wifi, **Ajustes → Guardar el mapa sin internet** (un toque; no se guarda solo). Las rutas salen de donde está el móvil; en el ordenador, del primer cliente.

**Ajustes → Tema**: «Oscuro» (el de siempre, por defecto) o «Claro», en cada aparato por separado (no se sincroniza); se aplica al momento y al abrir ya sale en el tema elegido, sin destello oscuro.

## La tabla del ordenador (sustituye al Excel de tu padre)

En el ordenador, **Clientes → Tabla** (el botón está a la derecha de «N clientes», debajo del buscador) es su Excel hecho app. Tiene las mismas columnas, en el mismo orden y con los mismos títulos. La app se adapta a su Excel y nunca le cambia un dato por su cuenta.

- **Escribir**: se hace clic en una celda y se escribe, como en el Excel. Se guarda solo. El nombre no puede quedar vacío: si se borra, avisa y no lo guarda. Cualquier otra celda sí se puede dejar vacía.
- **Filtros y orden**: cada columna tiene su filtro y se puede ordenar. También hay buscador arriba.
- **Columnas**: se pueden añadir columnas nuevas y quitarlas. Antes de quitar una, la app pregunta «¿Quitar la columna «…»?». Si es una columna propia de su Excel con algo escrito, avisa de que se borra lo escrito y no se puede deshacer; si es una de las que la app reconoce (nombre, teléfono…), lo de cada cliente se queda en su ficha.
- **Filas**: **Añadir cliente** crea una fila nueva. Se pueden marcar varias filas con la casilla de la izquierda y borrarlas: van a la papelera, y el aviso dice dónde recuperarlas («Los tienes en Ajustes, Papelera.»).
- **Ver en el mapa**: con las filas marcadas, el botón «Ver en el mapa» enseña solo esos clientes. Arriba hay una barra para volver a la tabla.
- **Las notas del móvil**: lo que se apunta en el móvil aparece en la columna de notas, seguido, con las frases separadas por un punto. Si se cambia el texto en la tabla, lo que se ve en la celda es lo que queda.
- **Descargar Excel**: baja un Excel con lo que hay en la tabla ahora mismo, con sus columnas. Las visitas no salen en el Excel.
- **Nombres de columna**: la columna sin título (la de su numeración) se llama «#» en la app y en el Excel descargado sigue sin título. Si el título de la columna de notas es una frase, la app la llama «Observaciones» (en el Excel descargado también) y sigue reconociendo su Excel de siempre. En las instalaciones de antes, la app lo arregla sola una vez al arrancar: si la columna de notas aún se llama como la frase de su Excel, pasa a «Observaciones» y llega así al otro aparato. Si Samuel le había puesto otro nombre en la tabla, no se toca.
- **Columnas escondidas del Excel descargado**: «Latitud», «Longitud» y «ID de la app» salen escondidas y sin ancho, para que no se noten. No hay que tocarlas.
- **Editar contacto y Añadir cliente**: «Persona de contacto», «Correo» y «Código de cliente» solo salen si su Excel tiene esa columna o el cliente ya tiene algo escrito ahí. Los correos y las personas se apuntan en Observaciones.
- **Cargar Excel**: sube un Excel, también uno antiguo. Solo entra lo que ese Excel ha cambiado desde la última vez; lo que se haya cambiado solo en la app se queda. Si un mismo dato cambió en el Excel y en la app, de momento entra lo del Excel y al terminar se pregunta (mira «Nuevo / Antiguo» más abajo). Nunca se borra ningún cliente al subir.

**En el móvil** (y en el ordenador con la ventana estrecha) la tabla está en el mismo sitio, pero **solo para mirar**: se puede buscar, filtrar, ordenar, marcar filas y «Ver en el mapa». No se escribe en las celdas, no hay menú de columna, ni borrar, ni cargar o descargar el Excel. Al tocar el nombre se abre la ficha; ahí, «Editar contacto» cambia los datos. Para añadir, el botón «Añadir cliente». La barra de abajo tiene el zoom con − y + y una barra propia para ir a los lados (la normal del móvil no se ve).

### Datos distintos en el Excel y en la app: «Nuevo / Antiguo»

Si un mismo dato se ha cambiado en el Excel y también en la app, al terminar de subir sale una tarjeta por cada dato con **Nuevo** (lo del Excel) y **Antiguo** (lo de la app, con cuándo se cambió). Hay tres botones: **Con el nuevo**, **Con el antiguo** y **Decidir más tarde**.

Lo que se deja para más tarde espera en **Clientes → Por revisar**. Cuando se quiera, se entra y se elige con calma. Mientras tanto, en el mapa esos clientes salen en naranja con un «!». «Por revisar (N)» y «Sin ubicar (N)» salen siempre en Clientes, también con 0 (más apagados) y también en el móvil. En el móvil «Por revisar» enseña las mismas tarjetas sin botones, con la línea «Esto se decide en el ordenador.»

### Si una subida falla

A tu padre solo le sale una frase sencilla: **«No se ha podido subir el Excel. Lo dejo en pausa: avisa a Samuel.»** Si solo fallan algunas filas, esas quedan «en pausa» (el resumen dice «filas en pausa») y el resto entra con normalidad. No se pierde nada de lo que ya estaba.

Para ti queda guardado un informe técnico (el «aviso»). Se lee en una sesión con Claude, con el código de recuperación:

```
export MISCLIENTES_CODIGO='MISCLIENTES1:...'
node tools/datos.mjs avisos        # los últimos informes de errores
```

## El mapa

- **Naranja con «!»**: el cliente está «por revisar» (hay datos distintos pendientes de decidir).
- **Verde**: el cliente se ha visitado hoy.
- **El ojo** (arriba a la derecha del mapa; en el móvil, junto al buscador): esconde los clientes ya visitados, para ver solo los que faltan. Se vuelve a pulsar para mostrarlos. Se recuerda en ese aparato.
- **Ruta** (en el móvil, debajo del buscador; en el ordenador, arriba a la izquierda del mapa): abre la ruta y lleva el número de paradas. En el ordenador la ruta se abre en el panel de la izquierda.
- En el ordenador no salen «Distancias», «Dónde estoy» ni el buscador sobre el mapa: no se usa la ubicación y se busca en el panel.
- **WhatsApp**: la tarjeta del mapa del móvil tiene «WhatsApp» cuando el teléfono es un móvil español, igual que la ficha. En el ordenador ni la ficha ni la tarjeta tienen «Llamar» ni «WhatsApp».
- **Ubicar**: los textos dicen siempre «ubicar» («Sin ubicar», «Ubicar en el mapa», «Ubicando clientes en el mapa», «Ubicación aproximada»), nunca «colocar».
- Los clientes que no se han podido ubicar no salen como aviso en el mapa: están en **Clientes → Sin ubicar**. Sobre el mapa solo salen avisos pasajeros (mientras se ubican clientes nuevos y sin conexión).
- **Mapa sin internet**: se guarda con un toque en **Ajustes → Guardar el mapa sin internet**, en cada aparato, mejor con wifi. Baja el mapa de toda la Comunidad de Madrid hasta el zoom 13 (unos 1.950 trozos, unos 40 MB); más cerca se dibuja con esos mismos trozos. Nunca se baja solo (ni al abrir ni al volver la conexión): las normas de OpenFreeMap (https://openfreemap.org/tos/) solo permiten descargas empezadas por el usuario, de como mucho 3.000 trozos y 50 MB cada una y con 4 peticiones a la vez. Si se queda a medias (se corta la conexión, se cierra la app o llega a los 50 MB), el botón pasa a «Seguir guardando el mapa sin internet» y otro toque sigue sin repetir lo ya guardado. Si el navegador dice que la conexión es de datos del móvil o pide ahorrar datos, antes pregunta: «Estás con datos del móvil. Guardar el mapa gasta unos 40 MB. ¿Guardar igualmente?». Debajo del botón una línea dice cómo va: «Mapa sin internet: guardado el 21 de diciembre», «guardándose, 40 %» o «sin guardar». Pasados 90 días dice «(conviene actualizarlo)» y el botón pasa a «Actualizar el mapa sin internet», que vuelve a bajar los trozos y cambia los viejos por los nuevos (calles nuevas). Ya no existe la pantalla `#/mapa-guardado`.

## Los mismos nombres en los dos formatos

- **Añadir cliente**: el botón flotante, la pantalla de crear, la tabla y la lista vacía. En el móvil más estrecho con la letra «Muy grande» el botón solo enseña «Añadir» para no tapar media pantalla (para el lector de pantalla sigue siendo «Añadir cliente»).
- **Editar contacto**: un solo botón en la ficha, en el móvil y en el ordenador (ya no hay «Editar» arriba ni «Cambiar datos»). En el ordenador no sale «Estoy aquí» al añadir o editar: nunca se pide la ubicación.
- **Tabla**, **Cargar Excel** y **Descargar Excel**. La pantalla de la ruta se llama **Ruta**.
- **Borrar un cliente** (ficha del ordenador, «Editar contacto» en el móvil y la tabla): el aviso dice siempre «Irá a la papelera. Lo tienes en Ajustes, Papelera.» En las preguntas de peligro la salida es siempre «No, cancelar».
- **Papelera** (Ajustes → Papelera): lo borrado más reciente arriba, con una cabecera fina por día («Hoy», «Ayer», «15 de diciembre»; el año solo si no es el actual). Los que se borraron con una versión muy antigua, sin fecha, van al final en «Antes». Cada uno tiene «Recuperar». No hay «Vaciar la papelera» en ningún formato: desde la app no se borra nada del todo.
- **Vaciar la ruta**: al terminar la ruta guiada también pregunta antes, y es un botón discreto; el principal es «Volver a la lista».
- **Desenlazar este aparato**: solo en el ordenador (Ajustes → Sincronizar → Más opciones). En el móvil no sale.

## Historial y volver atrás

Cada vez que un aparato guarda cambios, GitHub guarda una versión completa (cifrada) en el repositorio privado. Hay dos formas de usarla:

- **Desde la app**: Ajustes → **Historial de cambios**. Cada versión dice cuándo, desde qué aparato y qué cambió. En el ordenador cada una tiene «Volver a como estaba aquí». En el móvil el historial solo se mira («Volver atrás se hace en el ordenador.»), porque volver atrás cambia los datos de todos los aparatos.
- **Sin la app, en una sesión con Claude**: con el código de recuperación y la herramienta `tools/datos.mjs`:

  ```
  export MISCLIENTES_CODIGO='MISCLIENTES1:...'
  node tools/datos.mjs historial 20      # qué cambió en cada versión
  node tools/datos.mjs clientes c3a1    # cómo estaba en una versión
  node tools/datos.mjs volver c3a1      # dejarlo así (pide confirmar)
  ```

  Si la llave de GitHub ha caducado, crea otra y ponla en `MISCLIENTES_TOKEN`. Después de una sesión así, si quieres, crea una llave nueva y vuelve a activar (paso 4) para que la del código deje de valer.

## Si algo falla

- **«No se está pasando al ordenador. Avisa a Samuel»**: la llave ha caducado o se ha borrado. Lo del móvil está a salvo. Crea otra llave (paso 3) y, en el ordenador, desenlaza y vuelve a activar; luego vuelve a enlazar el móvil. Como el móvil sigue enlazado (y en el móvil ya no sale «Desenlazar»), su pantalla de Sincronizar no tiene «Escanear el código»: en el ordenador pulsa «Mostrar código para el móvil» → «El otro aparato no puede escanearlo» y lee ese código con la cámara normal del móvil. Se abre la app, pregunta «¿Enlazar con el ordenador?» y con «Sí, enlazar» toma la llave nueva. Al enlazar, lo de cada aparato se junta sin perder nada.
- **El móvil se ha perdido o cambiado**: instala en el nuevo y enlaza (paso 5). Los datos vuelven desde el ordenador.
- **Se han perdido el móvil y el ordenador**: en el aparato nuevo abre `https://captain-boop-boop.github.io/mapa-clientes/#/enlazar?d=` seguido del código de recuperación sin el `MISCLIENTES1:` del principio, y toca «Sí, enlazar». Los datos bajan de GitHub. Si no te aclaras, pídeselo a Claude con el código.
- **Quieres empezar de cero en GitHub**: al activar con un repositorio que ya tiene datos, la app pregunta si empezar de nuevo. Lo anterior queda en el historial de GitHub.
