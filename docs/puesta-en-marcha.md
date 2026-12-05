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
2. **Más → Sincronizar con el móvil**.
3. Repositorio: `captain-boop-boop/mapa-clientes-datos`. Pega la llave. **Activar la sincronización**.
4. La app comprueba que el repositorio es privado y que la llave sirve, y sube los datos cifrados.
5. **Copia el código de recuperación** (en esa misma pantalla, abajo) y guárdalo en tu gestor de contraseñas. Es lo único que permite recuperar los datos si se pierden el móvil y el ordenador a la vez, porque la clave de cifrado solo vive en los aparatos. No lo compartas.
6. **Más → Cargar el Excel** cuando lo tengas.

## 5. Instalar en el móvil de tu padre y enlazar

1. En el móvil, abre el enlace de la app en **Chrome**.
2. Menú ⋮ → **Instalar aplicación** (o «Añadir a pantalla de inicio»). Ábrela desde el icono y acepta la ubicación.
3. En el ordenador: **Más → Sincronizar con el móvil → Mostrar código para el móvil**.
4. En el móvil: **Ajustes (la rueda) → Sincronizar con el ordenador → Escanear el código**. Acepta el permiso de la cámara y apunta al código.
5. **Sí, enlazar**. En unos segundos aparecen los clientes.

Si el móvil no puede escanear desde la app (móviles muy antiguos), en el ordenador pulsa «El otro aparato no puede escanearlo» y lee el código con la cámara normal. Es menos seguro porque el enlace queda en el historial del navegador.

Recomendado en el móvil: **Ajustes → Mi casa** (para empezar o acabar rutas en casa) y **Tamaño de la letra**.

## Historial y volver atrás

Cada vez que un aparato guarda cambios, GitHub guarda una versión completa (cifrada) en el repositorio privado. Hay dos formas de usarla:

- **Desde la app**: Más (o Ajustes → Opciones avanzadas en el móvil) → **Historial de cambios**. Cada versión dice cuándo, desde qué aparato y qué cambió, y tiene «Volver a como estaba aquí».
- **Sin la app, en una sesión con Claude**: con el código de recuperación y la herramienta `tools/datos.mjs`:

  ```
  export MISCLIENTES_CODIGO='MISCLIENTES1:...'
  node tools/datos.mjs historial 20      # qué cambió en cada versión
  node tools/datos.mjs clientes c3a1    # cómo estaba en una versión
  node tools/datos.mjs volver c3a1      # dejarlo así (pide confirmar)
  ```

  Si la llave de GitHub ha caducado, crea otra y ponla en `MISCLIENTES_TOKEN`. Después de una sesión así, si quieres, crea una llave nueva y vuelve a activar (paso 4) para que la del código deje de valer.

## Si algo falla

- **«No se está pasando al ordenador. Avisa a Samuel»**: la llave ha caducado o se ha borrado. Lo del móvil está a salvo. Crea otra llave (paso 3) y, en el ordenador, desenlaza y vuelve a activar; luego vuelve a enlazar el móvil (paso 5). Al enlazar, lo de cada aparato se junta sin perder nada.
- **El móvil se ha perdido o cambiado**: instala en el nuevo y enlaza (paso 5). Los datos vuelven desde el ordenador.
- **Se han perdido el móvil y el ordenador**: en el aparato nuevo abre `https://captain-boop-boop.github.io/mapa-clientes/#/enlazar?d=` seguido del código de recuperación sin el `MISCLIENTES1:` del principio, y toca «Sí, enlazar». Los datos bajan de GitHub. Si no te aclaras, pídeselo a Claude con el código.
- **Quieres empezar de cero en GitHub**: al activar con un repositorio que ya tiene datos, la app pregunta si empezar de nuevo. Lo anterior queda en el historial de GitHub.
