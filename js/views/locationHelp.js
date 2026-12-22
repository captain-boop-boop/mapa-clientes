// «Ver dónde estás»: cuando el móvil no deja usar la ubicación (o la tiene apagada), al tocar
// «Dónde estoy» sale una tarjeta corta que lleva a activarla. No hay avisos fijos: solo aparece
// cuando se quiere usar. Si el navegador trae su propio botón de ubicación (<geolocation>, en
// Chrome), basta un toque para volver a darle permiso; si no, tres pasos para ese móvil.

import { h, openModal } from '../ui.js';

const ua = () => (typeof navigator !== 'undefined' && navigator.userAgent) || '';
export const isIOS = () => /iPhone|iPad|iPod/.test(ua()) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/.test(ua());
const installed = () => !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true);

// Los pasos, en palabras sencillas, según el móvil y si la app está instalada
export function locationSteps(reason, { ios = isIOS(), android = isAndroid(), app = installed(), host = location.host } = {}) {
  if (reason === 'unavailable') {
    if (ios) return ['Abre Ajustes del iPhone.', 'Entra en «Privacidad y seguridad» y luego en «Localización».', 'Actívala y vuelve aquí.'];
    return ['Desliza el dedo hacia abajo desde arriba de la pantalla.', 'Toca «Ubicación» para encenderla.', 'Vuelve aquí.'];
  }
  if (ios) {
    return [
      'Abre Ajustes del iPhone, entra en «Privacidad y seguridad» y en «Localización», y comprueba que está activada.',
      'En esa lista, toca «Sitios web de Safari» y elige «Al usar la app».',
      'Vuelve aquí y, cuando lo pregunte, toca «Permitir».',
    ];
  }
  if (android && !app) {
    return ['Toca el icono que hay a la izquierda de la dirección, arriba.', 'Toca «Permisos» y luego «Ubicación».', 'Elige «Permitir» y vuelve aquí.'];
  }
  // Android con la app instalada (y cualquier otro caso): por los ajustes de Chrome
  return [
    'Abre Chrome y toca los tres puntos de arriba a la derecha.',
    'Entra en «Configuración», luego en «Configuración de sitios» y en «Ubicación».',
    `Busca «${host}», elige «Permitir» y vuelve aquí.`,
  ];
}

// retry(): vuelve a pedir la posición (en el iPhone, recarga: Safari no vuelve a preguntar sin recargar)
export function showLocationHelp({ reason = 'denied', retry }) {
  const oneTap = reason === 'denied' && typeof window !== 'undefined' && 'HTMLGeolocationElement' in window;
  openModal((close) => {
    const again = () => { close(); retry(); };
    // Con el botón del navegador, los pasos quedan debajo por si no funciona (no siempre avisa)
    const steps = h('div.location-steps',
      oneTap ? h('p.hint', 'Si no funciona, hazlo a mano:') : null,
      h('ol.steps', ...locationSteps(reason).map((t) => h('li', t))),
      h('button.btn.btn-block' + (oneTap ? '' : '.btn-primary'), { type: 'button', onclick: again }, isIOS() ? 'Ya está, volver a cargar' : 'Ya está, probar otra vez'));
    let geo = null;
    if (oneTap) {
      // El botón del propio navegador: si se había dicho que no, ofrece volver a permitirlo
      geo = document.createElement('geolocation');
      geo.className = 'geo-permission';
      geo.setAttribute('lang', 'es');
      geo.addEventListener('location', () => { if (geo.position) again(); });
    }
    return h('div.location-help',
      h('h2', 'Ver dónde estás'),
      h('p', reason === 'unavailable'
        ? 'La ubicación del móvil está apagada. Enciéndela para ponerte en el mapa y saber qué clientes tienes más cerca.'
        : 'Para ponerte en el mapa y saber qué clientes tienes más cerca, Mis Clientes necesita usar la ubicación del móvil.'),
      geo,
      steps,
      h('button.btn.btn-block.btn-ghost', { type: 'button', onclick: close }, 'Ahora no'));
  });
}
