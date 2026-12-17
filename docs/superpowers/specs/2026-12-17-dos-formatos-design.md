# Los dos formatos más parecidos (móvil y ordenador)

Fecha: 17/12/2026. Lo pide Samuel después de probar la versión con la tabla.
Este documento manda sobre lo anterior donde lo contradiga.

## Por qué

La app se ve de dos formas: la reducida (móvil o ventana estrecha) y la completa
(ordenador, ventana de 900 px o más). Hoy se parecen poco: los ajustes se llaman
distinto y se abren desde sitios distintos, el «+» está en un sitio en cada una,
el mapa del ordenador no tiene los botones del móvil y en «Más» hay cosas repetidas
o que no se usan. Samuel quiere las dos versiones, cada una con lo suyo, pero mucho
más parecidas, y menos cosas en pantalla.

Lo que no cambia: la app se adapta a su Excel, nunca se pierde información, antes de
algo irreversible se pregunta «¿Seguro…?», el móvil solo mira salvo «Añadir» y
«Editar contacto», y los textos van en español llano.

## Decisiones

### Navegación

1. **Ajustes**: se llama «Ajustes» en los dos formatos (nunca «Más») y se abre con un
   botón de tres puntos (icono `ellipsis`, `aria-label` «Ajustes»). Siempre en el mismo
   sitio: a la derecha de la fila del buscador.
   - Móvil, Mapa: dentro de la barra de búsqueda, donde hoy está la rueda.
   - Móvil, Clientes: a la derecha del buscador.
   - Ordenador: a la derecha del buscador del panel de clientes.
2. **Móvil, barra de abajo**: solo «Mapa» y «Clientes». El «+» sale de la barra.
3. **Móvil, Clientes**: sin el título «Clientes» arriba (ya lo dice la barra de abajo).
   Arriba queda el buscador con los tres puntos.
4. **Ordenador, sin pestañas**: como se ven a la vez los clientes y el mapa, no hay
   pestañas «Clientes / Ruta / Más». El panel de la izquierda es la lista de clientes.
   La ficha, la ruta, los ajustes, la tabla, la papelera… se abren en ese panel con la
   flecha de volver, como ya hacen las pantallas con flecha.
5. **Añadir**: un mismo botón en los dos formatos, en la misma zona. Es un botón
   flotante color melocotón con «+» y la palabra «Añadir», abajo a la derecha:
   - Móvil: sobre el mapa y sobre la lista de clientes, encima de la barra de abajo.
     En el mapa el botón «Dónde estoy» queda encima de él.
   - Ordenador: sobre el mapa, abajo a la derecha. Se quita «Nuevo» del panel.
   - No se ve en las pantallas de crear o editar un cliente, ni en la ruta guiada.

### Mapa

6. Se quita el aviso «N clientes por colocar bien» del mapa (está el botón «Sin
   ubicar» en Clientes). El aviso de progreso mientras se colocan clientes y el de
   «Sin conexión» se quedan, porque son pasajeros.
7. «Ruta del día» pasa a llamarse «Ruta».
8. La barra de búsqueda del mapa, un poco más fina.
9. **Ordenador**: el mapa tiene los mismos botones que en el móvil, salvo los que
   necesitan saber dónde estás (en el ordenador no se usa la ubicación): el botón
   «Ruta» (abre la ruta en el panel de la izquierda), el ojo para esconder los
   visitados y «Añadir». El buscador es el del panel (no se repite sobre el mapa).
   «Distancias» y «Dónde estoy» no salen en el ordenador.

### Clientes

10. «Por revisar (N)» y «Sin ubicar (N)» salen siempre, también con 0 y también en el
    móvil. En el móvil, «Por revisar» enseña las tarjetas sin los botones de decidir y
    una línea: «Esto se decide en el ordenador.»
11. **Tabla en el móvil**: el botón «Tabla» también en el móvil. Se puede mirar,
    buscar, filtrar, ordenar, elegir filas y «Ver en el mapa». No se puede escribir en
    las celdas, ni tocar columnas, ni borrar, ni cargar o descargar el Excel. Para
    añadir, el botón «Añadir».

### Ajustes

12. Se quitan:
    - la sección «Excel» (cargar, ver la tabla, sacar un Excel, por revisar): todo
      está en la tabla y en los botones de Clientes;
    - «Copia de seguridad» (enviar, recuperar o unir una copia): con la sincronización,
      cada cambio queda guardado en GitHub y se puede volver atrás;
    - «Saludo al abrir» (el saludo sigue saliendo; su nombre lo pone Samuel);
    - «Mapa sin cobertura» como botón: el mapa se guarda solo (punto 14);
    - «Mi casa», también en la ruta (la ruta sale de donde estás o del primer cliente);
    - «Clientes sin ubicar» (ya está en Clientes);
    - «Borrar todos los datos». No hay ningún «borrar todo».
13. Se quedan: el resumen de arriba (N clientes, sincronizados y cifrados), la
    sincronización (enlazado: solo una línea con cómo va; sin enlazar: el botón para
    enlazar, que usa Samuel al instalar), «Guardar el código de recuperación» mientras
    falte, «Historial de cambios», «Papelera», «Tamaño de la letra», «Cómo se usa» y,
    en «Opciones avanzadas», los créditos del mapa.

### Mapa sin internet

14. El mapa de la Comunidad de Madrid se guarda solo, sin botón: al abrir la app y al
    volver la conexión, si no está guardado (o es de una versión anterior), se
    descarga poco a poco en segundo plano. No se descarga con datos del móvil cuando el
    navegador dice que la conexión es de datos (`navigator.connection.type ===
    'cellular'`) o pide ahorrar datos (`saveData`). En Ajustes, una línea dice cómo va
    («Mapa sin internet: guardado» o «guardándose, 40 %»).

## Fuera de esto (se le pregunta a Samuel)

- Un tema claro para toda la app.
- Qué hacer con «Distancias» (son círculos de distancia alrededor de donde estás).
- Los títulos de su Excel en la ficha y en «Editar contacto», y las casillas que no
  tienen columna en su Excel.
