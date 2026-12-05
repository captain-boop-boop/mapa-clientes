// Bienvenida: se quita al terminar la animación, al tocarla o, como mucho, a los 7 s.
(function () {
  var s = document.getElementById('splash');
  if (!s) return;
  function quitar() { if (s) { s.remove(); s = null; } }
  s.addEventListener('click', function () { s.classList.add('fuera'); setTimeout(quitar, 260); });
  s.addEventListener('animationend', function (e) { if (e.animationName === 'sp-out') quitar(); });
  setTimeout(quitar, 7000);
})();
