// Dentro de la caja aislada: recibe una dirección, pregunta a CartoCiudad (JSONP)
// y devuelve la respuesta a la app como datos simples.
(function () {
  var busy = Promise.resolve();
  function once(q) {
    return new Promise(function (resolve) {
      var name = 'cc_' + Math.random().toString(36).slice(2);
      var s = document.createElement('script');
      var done = false;
      function finish(data, error) {
        if (done) return;
        done = true;
        window[name] = function () {};
        window.callback = function () {};
        s.remove();
        clearTimeout(t);
        resolve({ data: data, error: error || null });
      }
      window[name] = function (d) { finish(d); };
      window.callback = function (d) { finish(d); }; // por si el servidor usa siempre "callback"
      var t = setTimeout(function () { finish(null, 'timeout'); }, 8000);
      s.onerror = function () { finish(null, 'network'); };
      s.src = 'https://www.cartociudad.es/geocoder/api/geocoder/findJsonp?q=' + encodeURIComponent(q) + '&callback=' + name;
      document.body.appendChild(s);
    });
  }
  window.addEventListener('message', function (ev) {
    var m = ev.data;
    if (!m || m.type !== 'geo' || typeof m.q !== 'string' || ev.source !== window.parent) return;
    busy = busy.then(function () { return once(m.q); }).then(function (r) {
      // Solo datos (JSON), nunca funciones ni objetos de esta página
      var safe = null;
      try { safe = r.data ? JSON.parse(JSON.stringify(r.data)) : null; } catch (e) { safe = null; }
      window.parent.postMessage({ type: 'geo-result', id: m.id, data: safe, error: r.error }, '*');
    });
  });
  window.parent.postMessage({ type: 'geo-ready' }, '*');
})();
