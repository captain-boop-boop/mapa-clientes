// Utilidades puras sobre clientes. Sin DOM: se usan también en los tests de Node.

export const FIELDS = [
  { key: 'nombre', label: 'Nombre', required: true },
  { key: 'contacto', label: 'Persona de contacto' },
  { key: 'telefono', label: 'Teléfono', type: 'tel' },
  { key: 'telefono2', label: 'Otro teléfono', type: 'tel' },
  { key: 'email', label: 'Correo', type: 'email' },
  { key: 'direccion', label: 'Dirección (calle y número)' },
  { key: 'cp', label: 'Código postal', type: 'cp' },
  { key: 'poblacion', label: 'Población' },
  { key: 'observaciones', label: 'Observaciones', multiline: true },
  { key: 'codigo', label: 'Código de cliente' },
];

export const FIELD_KEYS = FIELDS.map((f) => f.key);
export const ADDRESS_KEYS = ['direccion', 'cp', 'poblacion'];

// Rectángulo que contiene la Comunidad de Madrid (con algo de margen).
export const CAM_BOUNDS = { south: 39.85, north: 41.2, west: -4.6, east: -3.0 };
export const MADRID_CENTER = [40.4168, -3.7038];

export function inCAM(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= CAM_BOUNDS.south && lat <= CAM_BOUNDS.north &&
    lng >= CAM_BOUNDS.west && lng <= CAM_BOUNDS.east
  );
}

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// Quita tildes, pasa a minúsculas, quita signos y espacios repetidos.
export function norm(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[º°ª]/g, ' ')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// Normaliza una dirección para compararla: "C/ Mayor, 5" == "calle mayor 5".
export function normAddress(value) {
  return norm(value)
    .replace(/\b(c|cl|cll|calle)\b/g, 'calle')
    .replace(/\b(av|avd|avda|avenida)\b/g, 'avenida')
    .replace(/\b(pl|pza|plz|plaza)\b/g, 'plaza')
    .replace(/\b(ps|pº|po|paseo)\b/g, 'paseo')
    .replace(/\b(ctra|carretera)\b/g, 'carretera')
    .replace(/\b(n|num|numero|no)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// El texto tal y como está en su Excel: no se juntan espacios ni se quitan saltos de
// línea, para que al sacar el Excel salga igual. Una celda con solo espacios cuenta como vacía.
export function keepCell(value) {
  if (value === null || value === undefined) return '';
  const t = String(value).replace(/\r\n?/g, '\n');
  return t.trim() ? t : '';
}

export function cleanText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    // Evita "916123456.0" o notación científica en teléfonos largos
    return Number.isInteger(value) ? String(value) : String(value);
  }
  return String(value).replace(/\s+/g, ' ').trim();
}

export function cleanCP(value) {
  const t = cleanText(value).replace(/\D/g, '');
  if (!t) return '';
  return t.length < 5 ? t.padStart(5, '0') : t.slice(0, 5);
}

export function cleanPhone(value) {
  let t = typeof value === 'number' ? String(value) : keepCell(value);
  if (!t) return '';
  // Si el Excel lo guardó como número con decimales
  t = t.replace(/\.0+$/, '');
  return t;
}

export function phoneDigits(phone) {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = '+' + d.slice(2);
  return d;
}

// Números a los que se puede llamar dentro de lo que pone en la celda del teléfono,
// sin cambiar la celda: «610216604 Raúl (Dueño) y 917987140», «915213198, 915220009»,
// «NO MADRID» (ninguno). Devuelve [{number, label}].
export function phoneOptions(text) {
  const t = cleanText(text).replace(/\.0+$/, '');
  if (!t) return [];
  const out = [];
  for (const part of t.split(/\s+y\s+|\s*[,;/]\s*/i)) {
    const found = [];
    for (const m of part.match(/\+?\d[\d .\-]*\d/g) || []) {
      const d = phoneDigits(m);
      const nat = d.replace(/^\+34/, '');
      if (/^[6789]\d{8}$/.test(nat)) found.push({ number: nat, raw: m });
      else if (/^[6789]\d{8}[6789]\d{8}$/.test(nat)) found.push({ number: nat.slice(0, 9), raw: m }, { number: nat.slice(9), raw: '' });
      else if (d.startsWith('+') && !d.startsWith('+34') && d.length >= 11) found.push({ number: d, raw: m });
    }
    let label = part;
    for (const f of found) if (f.raw) label = label.replace(f.raw, ' ');
    label = label.replace(/^[\s:\-]*(es|de)\s+/i, '').replace(/[\s:\-]+$/, '').replace(/^[\s:\-]+/, '').replace(/\s+/g, ' ').trim();
    for (const f of found) out.push({ number: f.number, label: found.length === 1 ? label : '' });
  }
  return out;
}

// Todos los números de un cliente, primero los de su teléfono principal
export function callOptions(c) {
  const seen = new Set();
  return [...phoneOptions(c.telefono), ...phoneOptions(c.telefono2)].filter((o) => !seen.has(o.number) && seen.add(o.number));
}

// El número al que llama el botón «Llamar»
export function primaryPhone(c) {
  const o = callOptions(c)[0];
  return o ? o.number : '';
}

// Devuelve el teléfono en formato apto para enlaces tel: y wa.me
export function telHref(phone) {
  const o = phoneOptions(phone)[0];
  return o ? 'tel:' + o.number : '';
}

export function isMobileES(phone) {
  let d = phoneDigits(phone).replace(/^\+34/, '');
  return /^[67]\d{8}$/.test(d);
}

export function whatsappHref(phone) {
  let d = phoneDigits(phone);
  if (!d) return '';
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.length === 9) d = '34' + d;
  return 'https://wa.me/' + d;
}

export function parseCoord(value) {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number') return value;
  const t = String(value).trim().replace(',', '.');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
}

export function addressLine(c) {
  const parts = [];
  if (c.direccion) parts.push(c.direccion);
  const town = [c.cp, c.poblacion].filter(Boolean).join(' ');
  if (town) parts.push(town);
  return parts.join(', ');
}

// Desarrolla abreviaturas habituales para que el buscador las entienda mejor.
// Lo que va detrás del número del portal (piso, letra, local, edificio...) no ayuda al
// buscador y a veces lo confunde: «CALLE JOSE ABASCAL, 44 - 4º», «LOPEZ DE HOYOS 9 1º IZDA».
const FLOOR_WORDS = /[ºª°]|\b(bajo|bj|local|loc|piso|planta|plt|plta|pl|p\d+|nav|nv|esq|entreplanta|izda|izqda|izq|iz|dcha|drcha|dr|derecha|izquierda|ofic|oficina|of|esc|escalera|portal|puerta|pta|ed|edificio|nave)\b/i;
export function stripFloor(dir) {
  let d = String(dir || '').replace(/,?\s*\bn[º°o]\.?\s*(\d)/gi, ' $1').split(/\s+[-–]\s+/)[0];
  const m = d.match(/^(.*?[a-zñ.]\s*,?\s*\d+[a-z]?)\b(.*)$/i);
  // «RIOS ROSAS 44 7 B»: detrás del portal solo quedan piso y letra
  if (m && (FLOOR_WORDS.test(m[2]) || /^\s+\d{1,2}\s*[a-z]?\s*$/i.test(m[2]))) d = m[1];
  return d;
}

// Barrios de Madrid capital que a veces se ponen como población
const MADRID_DISTRICTS = ['villaverde', 'vallecas', 'puente de vallecas', 'villa de vallecas', 'carabanchel', 'usera',
  'latina', 'tetuan', 'chamartin', 'chamberi', 'salamanca', 'retiro', 'arganzuela', 'moncloa', 'fuencarral',
  'hortaleza', 'barajas', 'vicalvaro', 'moratalaz', 'ciudad lineal', 'san blas', 'canillejas', 'aravaca', 'el pardo'];

// La población como la entiende el buscador (sin cambiar lo que está guardado)
export function expandTown(t) {
  let s = String(t || '').replace(/\s+/g, ' ').trim()
    .replace(/^S\.\s*/i, 'San ').replace(/^Sta\.?\s+/i, 'Santa ').replace(/^Sto\.?\s+/i, 'Santo ');
  if (MADRID_DISTRICTS.includes(norm(s))) s += ', Madrid';
  return s;
}

// Cómo se llaman los tipos de vía cuando van al principio de la dirección
const STREET_TYPES = [
  [/^(C\s*\/|CL|CLL|CALLE)\.?\s+/i, 'Calle '], [/^(AV|AVD|AVDA|AVENIDA)\.?\s+/i, 'Avenida '],
  [/^(PZ|PZA|PLZA|PL|PLAZA)\.?\s+/i, 'Plaza '], [/^(PS|P[º°]|PSO|PASEO)\.?\s+/i, 'Paseo '],
  [/^(CR|CTRA|CARRETERA)\.?\s+/i, 'Carretera '], [/^(RD|RDA|RONDA)\.?\s+/i, 'Ronda '],
  [/^(CM|CMNO|CAMINO)\.?\s+/i, 'Camino '], [/^(TR|TRAV|TRAVESIA|TRAVESÍA)\.?\s+/i, 'Travesía '],
  [/^(GV)\.?\s+/i, 'Gran Vía '], [/^(GTA|GLORIETA)\.?\s+/i, 'Glorieta '],
];
const LATER_STREET = /\s(C\s*\/|CL|CALLE|AV|AVDA|AVENIDA)\.?\s+(?=[A-ZÁÉÍÓÚÑ])/i;
// Polígono, parque empresarial... en medio de la dirección («DEL COBALTO PL SUR 21»)
const ESTATE = /\s+\(?\b(PL|PG|PGNO|POL|POLG|POLIG|PQ|PQUE|PAE|P\.\s*A\.\s*E|P\.\s*I|PI)\b\.?[^\d,()]*\)?(?=\s+\d|\s*,|\s*$)/i;

export function expandAddress(dir) {
  let d = String(dir || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  // «PQ TECNOLOGICO DE MADRID CL EINSTEIN»: la calle es lo de después
  const later = d.slice(1).search(LATER_STREET);
  if (later >= 0) d = d.slice(later + 2);
  d = d.replace(ESTATE, '');
  d = stripFloor(d);
  for (const [re, name] of STREET_TYPES) if (re.test(d)) { d = d.replace(re, name); break; }
  return d
    .replace(/\bs\/n\b/gi, '')
    .replace(/,\s*(\d+[a-z]?)\b/i, ' $1')
    .replace(/[.,\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// El municipio para el buscador: el de su Excel; sin él, Madrid si el código postal
// es de la capital (280xx). El código postal NO se manda: con él CartoCiudad no
// encuentra la dirección o, peor, devuelve otro número de la misma calle.
export function geocodeTown(c) {
  if (c.poblacion) return expandTown(c.poblacion);
  const cp = cleanCP(c.cp);
  if (!cp || /^280\d\d$/.test(cp)) return 'Madrid';
  return '';
}

// Texto que se manda al buscador de direcciones.
export function geocodeQuery(c) {
  return [c.direccion ? expandAddress(c.direccion) : '', geocodeTown(c)].filter(Boolean).join(', ');
}

export function hasLocation(c) {
  return Number.isFinite(c.lat) && Number.isFinite(c.lng);
}

export function haversine(a, b) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function formatDistance(m) {
  if (!Number.isFinite(m)) return '';
  if (m < 1000) return Math.round(m / 10) * 10 + ' m';
  const km = m / 1000;
  return (km < 10 ? km.toFixed(1) : Math.round(km).toString()).replace('.', ',') + ' km';
}

// Tiempo aproximado en coche a partir de la distancia en línea recta (sin internet,
// sin tráfico): se alarga un 35 % por las curvas y la velocidad media depende del trayecto
export function driveMinutes(m) {
  if (!Number.isFinite(m)) return null;
  const km = (m * 1.35) / 1000;
  const speed = km < 3 ? 20 : km < 10 ? 30 : km < 30 ? 45 : 65;
  return (km / speed) * 60;
}
export function formatDriveTime(m) {
  const min = driveMinutes(m);
  if (min === null) return '';
  if (min < 10) return `${Math.max(2, Math.round(min))} min`;
  if (min < 60) return `${Math.round(min / 5) * 5} min`;
  const total = Math.round(min / 5) * 5;
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export function formatDuration(s) {
  if (!Number.isFinite(s)) return '';
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function daysAgo(iso, now = new Date()) {
  if (!iso) return Infinity;
  const diff = startOfDay(now) - startOfDay(new Date(iso));
  return Math.round(diff / 86400000);
}

export function formatDateShort(iso) {
  const d = new Date(iso);
  const now = new Date();
  const s = `${d.getDate()} ${MESES[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? s : `${s} ${d.getFullYear()}`;
}

export function formatDateLong(iso) {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

export function formatRelative(iso, now = new Date()) {
  if (!iso) return '';
  const n = daysAgo(iso, now);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'ayer';
  if (n < 30) return `hace ${n} días`;
  return 'el ' + formatDateShort(iso);
}

export function lastVisit(c) {
  const v = (c.visitas || []).filter((x) => !x.borrada);
  if (!v.length) return null;
  return v.reduce((a, b) => (a.fecha > b.fecha ? a : b)).fecha;
}

export function activeNotes(c) {
  return (c.notas || []).filter((n) => !n.borrada).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}

export function newClient(fields = {}, now = new Date().toISOString()) {
  const c = {
    id: uid(),
    creado: now,
    modificado: now,
    notas: [],
    visitas: [],
    extra: {},
    lat: null,
    lng: null,
    geo: 'pendiente', // pendiente | exacta | calle | pueblo | manual | fallo
  };
  for (const k of FIELD_KEYS) c[k] = fields[k] !== undefined ? keepCell(fields[k]) : '';
  return c;
}

// ---------- Cambios por dato (para unir aparatos sin perder nada) ----------
// Cada cliente guarda en `mod` cuándo se cambió cada dato. Al unir dos
// versiones, de cada dato gana la más reciente: si en el móvil se cambia el
// teléfono y en el ordenador la dirección, se quedan los dos cambios.
export const LOC_KEYS = ['lat', 'lng', 'geo', 'geoLabel', 'geoFecha'];
export const MERGE_GROUPS = [...FIELD_KEYS, 'extra', 'loc', 'borrado', 'excel', 'revisar', 'cara'];
export function groupOf(key) {
  if (LOC_KEYS.includes(key)) return 'loc';
  if (key === 'origen') return 'excel';
  return key;
}
export function groupKeys(g) {
  if (g === 'loc') return LOC_KEYS;
  if (g === 'excel') return ['excel', 'origen'];
  return [g];
}
// Un instante después de `iso` (para que un cambio nuevo siempre gane al anterior,
// aunque el reloj de este aparato vaya atrasado respecto al del otro)
export function after(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + 1).toISOString() : '';
}
// Fecha para un cambio hecho ahora que tiene que ganar al anterior (`prev`), aunque `prev`
// venga de un aparato con la hora adelantada
export function stampAfter(prev, now) {
  return prev && prev >= now ? after(prev) : now;
}

// Marca como cambiados ahora los datos indicados (claves o grupos)
export function touch(c, keys, now = new Date().toISOString()) {
  if (!c.mod) {
    // Primera vez: todos los datos cuentan como cambiados cuando se cambió el cliente
    const base = c.modificado || c.creado || '';
    c.mod = Object.fromEntries(MERGE_GROUPS.map((g) => [g, base]));
  } else {
    c.mod = { ...c.mod };
  }
  let last = c.modificado || '';
  // La primera vez que una columna propia lleva su fecha, las demás cuentan desde la
  // última vez que se cambió alguna (extraBase)
  if (keys.some((k) => k.startsWith('extra:')) && !c.mod.extraBase) c.mod.extraBase = c.mod.extra || c.modificado || c.creado || '';
  for (const k of keys) {
    // «extra:Título»: una columna propia; lleva su propia fecha para que dos aparatos que
    // cambian columnas distintas del mismo cliente no se pisen
    const gs = k.startsWith('extra:') ? [k, 'extra'] : [groupOf(k)];
    for (const g of gs) {
      if (!g.startsWith('extra:') && !MERGE_GROUPS.includes(g)) continue;
      const prev = c.mod[g] || '';
      const t = stampAfter(prev, now);
      c.mod[g] = t;
      if (t > last) last = t;
    }
  }
  c.modificado = now > last ? now : last;
  return c;
}

// Las columnas propias que cambian entre dos versiones de `extra`
export function extraChanges(before = {}, after_ = {}) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after_ || {})]);
  return [...keys].filter((k) => (before || {})[k] !== (after_ || {})[k]).map((k) => 'extra:' + k);
}

// Último momento en que se cambió algo del cliente (datos, notas o visitas)
export function lastChange(c) {
  let t = c.modificado || c.creado || '';
  for (const v of Object.values(c.mod || {})) if (v > t) t = v;
  for (const x of [...(c.notas || []), ...(c.visitas || [])]) {
    for (const f of [x.fecha, x.borrada, x.restaurada]) if (f && f > t) t = f;
  }
  return t;
}

// Ordena por nombre en español
export function byName(a, b) {
  return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
}
