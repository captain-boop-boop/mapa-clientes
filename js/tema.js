// Tema claro: se pone en <html> antes de pintar nada, para que al abrir no se vea un destello
// oscuro. Lee la copia que deja main.js en localStorage; en cuanto carga la app, manda el ajuste
// guardado (Ajustes, «Tema»). Va como script normal en <head> (la seguridad de la página no
// deja scripts escritos dentro del HTML).
(function () {
  try {
    if (localStorage.getItem('mis-clientes-tema') === 'claro') {
      document.documentElement.setAttribute('data-tema', 'claro');
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', '#FFFFFF');
    }
  } catch (e) { /* sin localStorage: se queda en oscuro hasta que cargue el ajuste */ }
})();
