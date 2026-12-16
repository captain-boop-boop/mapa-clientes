// Estilo propio del mapa (MapLibre) sobre las teselas de OpenFreeMap
// (esquema OpenMapTiles, datos de OpenStreetMap).
// Muestra calles, carreteras con su número, pueblos, parques y agua.
// No muestra lugares (tiendas, teatros, bares…): solo se ven los clientes.

export const OFM = 'https://tiles.openfreemap.org';

const C = {
  // Mapa claro «Más contraste»: fondo gris muy claro y calles bien marcadas
  land: '#f2f4f5',
  urban: '#e6eaec',
  industrial: '#e3e7ea',
  green: '#cfe5d2',
  wood: '#c2dfc7',
  farm: '#eef1f2',
  sand: '#f0eadb',
  water: '#a9c9e6',
  waterLabel: '#2f5f8a',
  building: '#dde2e6',
  buildingLine: '#c9d0d6',
  // Carreteras al estilo de los navegadores (Waze): limpias, redondeadas y de colores
  // suaves que no compiten con los pines de los clientes (que son rojo coral)
  motorway: '#ffcf70',
  motorwayCase: '#e0a53f',
  primary: '#fff0b3',
  primaryCase: '#e2cc7a',
  secondary: '#ffffff',
  secondaryCase: '#cdd4db',
  minor: '#ffffff',
  minorCase: '#d6dce2',
  path: '#a7b0b8',
  rail: '#a9b1b9',
  label: '#1f2933',
  town: '#111b25',
  suburb: '#4f5c68',
  halo: '#ffffff',
  boundary: '#8a76a6',
};

const NAME = ['coalesce', ['get', 'name'], ['get', 'name_en'], ''];
const HAS_NAME = ['!=', ['coalesce', ['get', 'name'], ['get', 'name_en'], ''], ''];
const REF = ['to-string', ['coalesce', ['get', 'ref'], '']];
const REGULAR = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];
const ITALIC = ['Noto Sans Italic'];

const z = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const lin = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];

// Anchos de cada tipo de vía según el zoom: crecen poco a poco, sin saltos, y las autovías
// no se vuelven enormes al acercarse
const W = {
  motorway: z(5, 0.8, 9, 1.4, 12, 2.8, 14, 4.6, 16, 8.5, 18, 15),
  ramp: z(10, 0.6, 12, 1.4, 14, 2.6, 16, 4.6, 18, 8),
  primary: z(8, 0.5, 10, 1.1, 12, 2.2, 14, 4.2, 16, 7.5, 18, 13),
  secondary: z(10, 0.5, 12, 1.5, 14, 3.6, 16, 6.8, 18, 12),
  tertiary: z(11, 0.4, 12, 1.1, 14, 3.2, 16, 6.2, 18, 11),
  minor: z(12, 0.4, 14, 2.4, 16, 5, 18, 9.5),
  service: z(14, 0.6, 16, 2.2, 18, 5),
};
// El borde: la vía más un filo fino, igual en todas
const casing = (w) => w.map((v, i) => (i >= 3 && i % 2 === 0 && typeof v === 'number' ? v + 1.4 : v));

const RAMP = ['==', ['get', 'ramp'], 1];
const roadClass = {
  motorway: ['all', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]], ['!', RAMP]],
  ramp: ['all', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]], RAMP],
  primary: ['==', ['get', 'class'], 'primary'],
  secondary: ['==', ['get', 'class'], 'secondary'],
  tertiary: ['==', ['get', 'class'], 'tertiary'],
  minor: ['in', ['get', 'class'], ['literal', ['minor', 'residential', 'unclassified', 'living_street']]],
  service: ['==', ['get', 'class'], 'service'],
};

function brunnel(kind) {
  if (kind === 'tunnel') return ['==', ['get', 'brunnel'], 'tunnel'];
  if (kind === 'bridge') return ['==', ['get', 'brunnel'], 'bridge'];
  return ['!', ['in', ['get', 'brunnel'], ['literal', ['tunnel', 'bridge']]]];
}

// Capas de carreteras: primero todos los bordes, luego todos los rellenos,
// de menor a mayor importancia, para que los cruces se vean limpios.
// Túneles: igual que la vía pero más claros (sin rayas); puentes: igual que la vía.
function roadLayers(kind) {
  const order = ['service', 'minor', 'tertiary', 'secondary', 'primary', 'ramp', 'motorway'];
  const fills = { service: C.minor, minor: C.minor, tertiary: C.minor, secondary: C.secondary, primary: C.primary, ramp: C.motorway, motorway: C.motorway };
  const cases = { service: C.minorCase, minor: C.minorCase, tertiary: C.minorCase, secondary: C.secondaryCase, primary: C.primaryCase, ramp: C.motorwayCase, motorway: C.motorwayCase };
  const minz = { service: 14, minor: 12, tertiary: 11, secondary: 10, primary: 8, ramp: 10, motorway: 5 };
  const tunnel = kind === 'tunnel';
  const layers = [];
  for (const cls of order) {
    layers.push({
      id: `${kind}-${cls}-casing`,
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: minz[cls],
      filter: ['all', roadClass[cls], brunnel(kind)],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': cases[cls],
        'line-width': casing(W[cls]),
        // El borde aparece poco a poco al acercarse, no de golpe
        'line-opacity': tunnel ? 0.35 : lin(minz[cls], 0, minz[cls] + 1.5, 1),
      },
    });
  }
  for (const cls of order) {
    layers.push({
      id: `${kind}-${cls}`,
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: minz[cls],
      filter: ['all', roadClass[cls], brunnel(kind)],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': fills[cls],
        'line-width': W[cls],
        ...(tunnel ? { 'line-opacity': 0.5 } : {}),
      },
    });
  }
  return layers;
}

export function buildStyle() {
  return {
    version: 8,
    name: 'Mis Clientes',
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      omt: {
        type: 'vector',
        url: `${OFM}/planet`,
        attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
      },
    },
    layers: [
      { id: 'tierra', type: 'background', paint: { 'background-color': C.land } },

      // Usos del suelo
      { id: 'cultivos', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'farmland'], paint: { 'fill-color': C.farm } },
      { id: 'arena', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'sand'], paint: { 'fill-color': C.sand } },
      {
        id: 'urbano', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 9,
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'suburb', 'quarter', 'neighbourhood']]],
        paint: { 'fill-color': C.urban, 'fill-opacity': lin(9, 0.5, 12, 1) },
      },
      {
        id: 'industrial', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 11,
        filter: ['in', ['get', 'class'], ['literal', ['industrial', 'commercial', 'retail', 'railway', 'garages']]],
        paint: { 'fill-color': C.industrial },
      },
      { id: 'hierba', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wetland']]], paint: { 'fill-color': C.green, 'fill-opacity': 0.8 } },
      { id: 'bosque', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': C.wood, 'fill-opacity': lin(6, 0.5, 11, 0.85) } },
      { id: 'parques', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': C.green, 'fill-opacity': lin(6, 0.4, 11, 0.9) } },
      {
        id: 'cementerios-deporte', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 12,
        filter: ['in', ['get', 'class'], ['literal', ['cemetery', 'pitch', 'stadium', 'playground']]],
        paint: { 'fill-color': C.green, 'fill-opacity': 0.7 },
      },

      // Agua
      { id: 'agua', type: 'fill', source: 'omt', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': C.water } },
      {
        id: 'rios', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 8,
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': C.water,
          'line-width': z(8, ['match', ['get', 'class'], 'river', 0.8, 0], 12, ['match', ['get', 'class'], 'river', 2, 0.4], 16, ['match', ['get', 'class'], 'river', 6, 2]),
        },
      },

      // Pistas de aeropuerto (sin nombre)
      { id: 'pistas', type: 'line', source: 'omt', 'source-layer': 'aeroway', minzoom: 11, filter: ['==', ['get', 'class'], 'runway'], paint: { 'line-color': '#ddd7e2', 'line-width': z(11, 2, 16, 30) } },

      // Edificios
      {
        id: 'edificios', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14,
        paint: { 'fill-color': C.building, 'fill-outline-color': C.buildingLine, 'fill-opacity': lin(14, 0, 15, 1) },
      },

      // Límites (comunidad y municipios)
      {
        id: 'limite-municipio', type: 'line', source: 'omt', 'source-layer': 'boundary', minzoom: 10,
        filter: ['all', ['==', ['get', 'admin_level'], 8], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': C.boundary, 'line-width': lin(10, 0.6, 14, 1.2), 'line-dasharray': [3, 2], 'line-opacity': 0.55 },
      },
      {
        id: 'limite-comunidad', type: 'line', source: 'omt', 'source-layer': 'boundary', minzoom: 4,
        filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': C.boundary, 'line-width': lin(4, 0.8, 10, 1.8), 'line-dasharray': [4, 2] },
      },

      // Caminos y vías de tren
      {
        id: 'caminos', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 15,
        filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
        paint: { 'line-color': C.path, 'line-width': lin(15, 0.8, 18, 1.6), 'line-dasharray': [2, 1.5] },
      },
      ...roadLayers('tunnel'),
      {
        id: 'tren', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 10,
        filter: ['all', ['==', ['get', 'class'], 'rail'], ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'line-color': C.rail, 'line-width': lin(10, 0.8, 16, 2.2) },
      },
      {
        id: 'tren-traviesas', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', ['==', ['get', 'class'], 'rail'], ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'line-color': '#8eadc9', 'line-width': lin(13, 0.6, 16, 1.2), 'line-dasharray': [3, 3] },
      },
      ...roadLayers('road'),
      ...roadLayers('bridge'),

      // ---------- Textos ----------
      {
        id: 'nombre-rio', type: 'symbol', source: 'omt', 'source-layer': 'waterway', minzoom: 12,
        filter: ['all', HAS_NAME, ['==', ['get', 'class'], 'river']],
        layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ITALIC, 'text-size': 12, 'symbol-spacing': 400, 'text-max-angle': 30 },
        paint: { 'text-color': C.waterLabel, 'text-halo-color': C.halo, 'text-halo-width': 1.3 },
      },
      {
        id: 'nombre-agua', type: 'symbol', source: 'omt', 'source-layer': 'water_name', minzoom: 11,
        filter: ['==', ['geometry-type'], 'Point'],
        layout: { 'text-field': NAME, 'text-font': ITALIC, 'text-size': 12, 'text-max-width': 8 },
        paint: { 'text-color': C.waterLabel, 'text-halo-color': C.halo, 'text-halo-width': 1.3 },
      },
      {
        id: 'numero-portal', type: 'symbol', source: 'omt', 'source-layer': 'housenumber', minzoom: 16.5,
        layout: { 'text-field': ['to-string', ['get', 'housenumber']], 'text-font': REGULAR, 'text-size': 10.5, 'text-padding': 3 },
        paint: { 'text-color': '#6d7d8c', 'text-halo-color': C.halo, 'text-halo-width': 1 },
      },
      {
        id: 'nombre-calle', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14.5,
        filter: ['all', HAS_NAME, ['in', ['get', 'class'], ['literal', ['minor', 'service', 'residential', 'unclassified', 'living_street']]]],
        layout: {
          'symbol-placement': 'line', 'text-field': NAME, 'text-font': REGULAR,
          'text-size': lin(14.5, 10.5, 17, 13, 19, 15), 'symbol-spacing': 280, 'text-max-angle': 30, 'text-padding': 2,
        },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.6 },
      },
      {
        id: 'nombre-avenida', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 12.5,
        filter: ['all', HAS_NAME, ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary']]]],
        layout: {
          'symbol-placement': 'line', 'text-field': NAME, 'text-font': REGULAR,
          'text-size': lin(12.5, 10.5, 16, 13, 19, 16), 'symbol-spacing': 320, 'text-max-angle': 30, 'text-padding': 2,
        },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.8 },
      },
      {
        id: 'nombre-autovia', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13,
        filter: ['all', HAS_NAME, ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]]],
        layout: {
          'symbol-placement': 'line', 'text-field': NAME, 'text-font': REGULAR,
          'text-size': lin(13, 11, 17, 13.5), 'symbol-spacing': 500, 'text-max-angle': 25,
        },
        paint: { 'text-color': '#8d4b37', 'text-halo-color': C.halo, 'text-halo-width': 1.8 },
      },
      {
        // Carreteras autonómicas (M-506…), en cartel blanco
        id: 'numero-carretera', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 10.5,
        filter: ['all', ['!=', REF, ''], ['<=', ['length', REF], 12],
          ['in', ['get', 'class'], ['literal', ['primary', 'secondary']]]],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': lin(8, 220, 13, 380, 17, 520),
          'text-field': ['let', 'r', REF,
            ['case', ['>=', ['index-of', ';', ['var', 'r']], 0],
              ['slice', ['var', 'r'], 0, ['index-of', ';', ['var', 'r']]], ['var', 'r']]],
          'text-font': BOLD,
          'text-size': lin(8, 10, 14, 11.5),
          'text-rotation-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'icon-image': ['match', ['get', 'class'], ['motorway', 'trunk'], 'cartel-azul', 'cartel-blanco'],
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [2, 5, 2, 5],
          'text-padding': 8,
        },
        paint: {
          'text-color': '#1f2933',
        },
      },
      {
        // Número de autovía en su cartel azul (A-4, M-40…)
        id: 'numero-autovia', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 7,
        filter: ['all', ['!=', REF, ''], ['<=', ['length', REF], 12],
          ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]]],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': lin(8, 220, 13, 380, 17, 520),
          'text-field': ['let', 'r', REF,
            ['case', ['>=', ['index-of', ';', ['var', 'r']], 0],
              ['slice', ['var', 'r'], 0, ['index-of', ';', ['var', 'r']]], ['var', 'r']]],
          'text-font': BOLD,
          'text-size': lin(8, 10, 14, 11.5),
          'text-rotation-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'icon-image': ['match', ['get', 'class'], ['motorway', 'trunk'], 'cartel-azul', 'cartel-blanco'],
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [2, 5, 2, 5],
          'text-padding': 8,
        },
        paint: {
          'text-color': '#ffffff',
        },
      },
      {
        id: 'barrios', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 12, maxzoom: 17,
        filter: ['in', ['get', 'class'], ['literal', ['suburb', 'quarter', 'neighbourhood']]],
        layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': lin(12, 11, 16, 14), 'text-max-width': 7, 'text-letter-spacing': 0.03, 'symbol-sort-key': ['get', 'rank'] },
        paint: { 'text-color': C.suburb, 'text-halo-color': C.halo, 'text-halo-width': 1.6 },
      },
      {
        id: 'aldeas', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11, maxzoom: 17,
        filter: ['in', ['get', 'class'], ['literal', ['hamlet', 'isolated_dwelling']]],
        layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': lin(11, 10.5, 15, 13), 'text-max-width': 7 },
        paint: { 'text-color': C.suburb, 'text-halo-color': C.halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'pueblos', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 9, maxzoom: 16,
        filter: ['==', ['get', 'class'], 'village'],
        layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': lin(9, 11, 13, 14.5, 15, 16), 'text-max-width': 7, 'symbol-sort-key': ['get', 'rank'] },
        paint: { 'text-color': '#2b3946', 'text-halo-color': C.halo, 'text-halo-width': 1.8 },
      },
      {
        id: 'municipios', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 7, maxzoom: 15,
        filter: ['==', ['get', 'class'], 'town'],
        layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': lin(7, 11, 10, 14, 13, 17), 'text-max-width': 7, 'symbol-sort-key': ['get', 'rank'] },
        paint: { 'text-color': C.town, 'text-halo-color': C.halo, 'text-halo-width': 2 },
      },
      {
        id: 'ciudades', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 4, maxzoom: 14,
        filter: ['==', ['get', 'class'], 'city'],
        layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': lin(4, 12, 8, 16, 11, 21, 13, 24), 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] },
        paint: { 'text-color': '#16222e', 'text-halo-color': C.halo, 'text-halo-width': 2.2 },
      },
    ],
  };
}

// Dibuja los cartelitos de carretera (se estiran para que quepa el número)
export function shieldImage(id) {
  const ratio = 2;
  const w = 24 * ratio;
  const h = 20 * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const blue = id === 'cartel-azul';
  const r = 5 * ratio;
  const pad = 1.5 * ratio;
  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.arcTo(w - pad, pad, w - pad, h - pad, r);
  ctx.arcTo(w - pad, h - pad, pad, h - pad, r);
  ctx.arcTo(pad, h - pad, pad, pad, r);
  ctx.arcTo(pad, pad, w - pad, pad, r);
  ctx.closePath();
  ctx.fillStyle = blue ? '#355c7d' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5 * ratio;
  ctx.strokeStyle = blue ? '#ffffff' : '#6c5b7b';
  ctx.stroke();
  const data = ctx.getImageData(0, 0, w, h);
  return {
    image: { width: w, height: h, data: new Uint8Array(data.data.buffer) },
    options: {
      pixelRatio: ratio,
      stretchX: [[r + pad, w - r - pad]],
      stretchY: [[r + pad, h - r - pad]],
      content: [pad + 3 * ratio, pad + 2 * ratio, w - pad - 3 * ratio, h - pad - 2 * ratio],
    },
  };
}
