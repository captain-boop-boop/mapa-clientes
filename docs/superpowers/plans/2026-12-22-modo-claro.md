# Modo claro — plan

Lo pide Samuel el 22/12: un modo claro para toda la app, «intercambiable desde los ajustes».

**Goal:** Que toda la app (móvil y ordenador) se pueda ver en claro o en oscuro, eligiéndolo en Ajustes.

**Architecture:** Los colores salen de variables CSS en `css/app.css` (y `css/table.css`). El tema es un ajuste del aparato (`tema`: 'oscuro' por defecto, o 'claro') que pone `data-tema` en `<html>`; el modo claro redefine las variables y corrige los colores escritos a mano.

## Global Constraints

- Por defecto, oscuro (como ahora). Nada cambia para quien no toque el ajuste.
- En Ajustes, en los dos formatos: una fila «Tema» con dos opciones, «Oscuro» y «Claro» (el control segmentado que ya usa la app). Se guarda en el aparato (no se sincroniza) y se aplica al momento.
- Sin destello oscuro al abrir en claro: el tema se aplica antes de pintar (copia en `localStorage` con try/catch, además del ajuste guardado).
- Contraste legible (texto normal ≥ 4,5:1, texto grande e iconos ≥ 3:1) en las dos versiones. Melocotón, pines, avatares, naranja de «Por revisar» y verde de visitados se reconocen igual en los dos temas.
- Todas las pantallas: mapa y sus botones, lista, ficha, editar/añadir, tabla, ruta, ajustes, papelera, historial, sincronizar, avisos, diálogos «¿Seguro…?», toasts, el aviso de pausa del Excel, la revisión «Nuevo/Antiguo». La tabla ya es clara: que encaje en los dos temas.
- `<meta name="theme-color">` acorde al tema.
- Textos en español llano. Cada commit termina con las líneas de atribución de la sesión.

### Task 1: Modo claro

- [ ] Ajuste `tema` y su aplicación al arrancar y al cambiarlo (sin destello).
- [ ] Variables del tema claro y repaso de colores escritos a mano en `css/app.css`, `css/table.css` y estilos en JS.
- [ ] Fila «Tema» en Ajustes (los dos formatos); la ayuda lo menciona.
- [ ] e2e: cambiar a «Claro» aplica el tema, se mantiene al recargar y vuelve a «Oscuro»; capturas de las pantallas principales en claro en los dos formatos, revisadas a ojo.
