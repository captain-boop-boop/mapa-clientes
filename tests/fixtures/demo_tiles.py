"""Teselas vectoriales inventadas pero con la forma de la Comunidad de Madrid,
para grabar demostraciones sin internet: M-30, M-40, M-45 y M-50, las
autovías radiales, el Manzanares, el Jarama y el Henares, los parques grandes
y los pueblos donde están, cada uno con sus calles. No es el mapa de verdad
(ese lo da OpenFreeMap), pero se le parece lo bastante para enseñar la app.
"""
import math
import mapbox_vector_tile
from shapely.geometry import LineString, Polygon, Point, box
from shapely import affinity
from shapely.ops import unary_union

R = 6378137.0
K = 1 / math.cos(math.radians(40.4))  # metros reales a metros de Mercator a esta latitud


def merc(lon, lat):
    return math.radians(lon) * R, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R


def tile_bounds(z, x, y):
    n = 2 ** z
    size = 2 * math.pi * R / n
    minx = -math.pi * R + x * size
    maxy = math.pi * R - y * size
    return minx, maxy - size, minx + size, maxy


def line(pts):
    return LineString([merc(lon, lat) for lat, lon in pts])


def ring(lat, lon, rx_km, ry_km, a0=0, a1=360, n=96):
    cx, cy = merc(lon, lat)
    out = []
    for i in range(n + 1):
        t = math.radians(a0 + (a1 - a0) * i / n)
        out.append((cx + rx_km * 1000 * K * math.cos(t), cy + ry_km * 1000 * K * math.sin(t)))
    return LineString(out)


def blob(lat, lon, r_m, squash=1.0, rot=0, wobble=0.12, seed=0):
    cx, cy = merc(lon, lat)
    pts = []
    for i in range(36):
        t = 2 * math.pi * i / 36
        f = 1 + wobble * math.sin(3 * t + seed) + wobble * 0.6 * math.sin(5 * t + seed * 1.7)
        pts.append((cx + r_m * K * f * math.cos(t), cy + r_m * K * squash * f * math.sin(t)))
    return affinity.rotate(Polygon(pts), rot, origin=(cx, cy))


# (nombre, lat, lon, radio en m, clase)
TOWNS = [
    ('Madrid', 40.4168, -3.7038, 6200, 'city'),
    ('Getafe', 40.3057, -3.7315, 1900, 'town'), ('Leganés', 40.3311, -3.7636, 1900, 'town'),
    ('Alcorcón', 40.3459, -3.8248, 1700, 'town'), ('Móstoles', 40.3221, -3.8650, 2000, 'town'),
    ('Fuenlabrada', 40.2842, -3.7942, 2000, 'town'), ('Parla', 40.2369, -3.7672, 1500, 'town'),
    ('Pinto', 40.2416, -3.6998, 1100, 'town'), ('Valdemoro', 40.1906, -3.6744, 1200, 'town'),
    ('Alcalá de Henares', 40.4818, -3.3640, 2100, 'town'), ('Torrejón de Ardoz', 40.4572, -3.4790, 1700, 'town'),
    ('Coslada', 40.4238, -3.5613, 1100, 'town'), ('San Fernando de Henares', 40.4240, -3.5320, 900, 'town'),
    ('Rivas-Vaciamadrid', 40.3260, -3.5180, 1500, 'town'), ('Arganda del Rey', 40.3008, -3.4381, 1100, 'town'),
    ('Alcobendas', 40.5400, -3.6420, 1400, 'town'), ('San Sebastián de los Reyes', 40.5530, -3.6200, 1200, 'town'),
    ('Tres Cantos', 40.6000, -3.7086, 1300, 'town'), ('Las Rozas de Madrid', 40.4929, -3.8737, 1500, 'town'),
    ('Majadahonda', 40.4730, -3.8720, 1100, 'town'), ('Pozuelo de Alarcón', 40.4350, -3.8137, 1500, 'town'),
    ('Boadilla del Monte', 40.4050, -3.8770, 1100, 'town'), ('Collado Villalba', 40.6350, -4.0050, 1400, 'town'),
    ('Villaviciosa de Odón', 40.3580, -3.9000, 900, 'town'), ('Navalcarnero', 40.2870, -4.0130, 900, 'town'),
    ('Aranjuez', 40.0320, -3.6030, 1400, 'town'), ('Colmenar Viejo', 40.6590, -3.7650, 1200, 'town'),
]
SUBURBS = [('Centro', 40.4155, -3.7074), ('Chamberí', 40.4340, -3.7040), ('Salamanca', 40.4300, -3.6770),
           ('Chamartín', 40.4600, -3.6770), ('Tetuán', 40.4600, -3.6980), ('Arganzuela', 40.3980, -3.6990),
           ('Retiro', 40.4110, -3.6760), ('Moncloa', 40.4350, -3.7300), ('Latina', 40.4030, -3.7400),
           ('Carabanchel', 40.3830, -3.7270), ('Usera', 40.3830, -3.7060), ('Puente de Vallecas', 40.3900, -3.6600),
           ('Moratalaz', 40.4070, -3.6450), ('Ciudad Lineal', 40.4400, -3.6500), ('Hortaleza', 40.4720, -3.6400),
           ('Villaverde', 40.3460, -3.7000), ('Fuencarral', 40.4950, -3.7000), ('San Blas', 40.4300, -3.6150),
           ('Zarzaquemada', 40.3370, -3.7470), ('Barajas', 40.4730, -3.5800)]
STREETS = ['Calle Mayor', 'Calle Real', 'Calle de la Iglesia', 'Calle del Sol', 'Calle de Toledo', 'Calle Madrid',
           'Calle de la Paz', 'Calle Alcalá', 'Calle del Prado', 'Calle de Valencia', 'Calle San José', 'Calle Jardines',
           'Calle de Segovia', 'Calle del Carmen', 'Calle Cervantes', 'Calle Goya', 'Calle Velázquez', 'Calle Hortaleza',
           'Calle de la Constitución', 'Calle Doctor Fleming', 'Calle Príncipe', 'Calle del Pilar', 'Calle Castilla', 'Calle Andalucía']
AVENUES = ['Avenida de España', 'Avenida de la Libertad', 'Avenida de Europa', 'Avenida de los Reyes Católicos',
           'Avenida de la Constitución', 'Paseo de la Estación', 'Avenida de Madrid', 'Avenida de Portugal']

# Autovías: (ref, nombre, geometría)
SOL = (40.4168, -3.7038)
MOTORWAYS = [
    ('M-30', 'Calle 30', ring(40.420, -3.692, 4.0, 4.7)),
    ('M-40', 'Autovía de Circunvalación M-40', ring(40.412, -3.690, 8.6, 9.6)),
    ('M-45', 'Autovía M-45', ring(40.405, -3.700, 12.0, 11.2, 150, 375)),
    ('M-50', 'Autovía M-50', ring(40.420, -3.690, 18.5, 16.0, 120, 420)),
    ('A-1', 'Autovía del Norte', line([(40.462, -3.680), (40.53, -3.650), (40.60, -3.630), (40.72, -3.600)])),
    ('A-2', 'Autovía del Nordeste', line([(40.440, -3.648), (40.452, -3.560), (40.462, -3.470), (40.482, -3.380), (40.52, -3.250)])),
    ('A-3', 'Autovía del Este', line([(40.398, -3.655), (40.37, -3.580), (40.33, -3.470), (40.30, -3.360), (40.25, -3.200)])),
    ('A-4', 'Autovía del Sur', line([(40.380, -3.690), (40.32, -3.700), (40.25, -3.690), (40.19, -3.665), (40.05, -3.610)])),
    ('A-42', 'Autovía de Toledo', line([(40.383, -3.712), (40.33, -3.735), (40.27, -3.760), (40.22, -3.775), (40.08, -3.820)])),
    ('A-5', 'Autovía del Suroeste', line([(40.395, -3.735), (40.37, -3.800), (40.335, -3.870), (40.30, -3.990), (40.25, -4.150)])),
    ('A-6', 'Autovía del Noroeste', line([(40.448, -3.725), (40.47, -3.800), (40.495, -3.880), (40.56, -3.950), (40.64, -4.020), (40.72, -4.120)])),
    ('M-607', 'Carretera de Colmenar', line([(40.465, -3.700), (40.53, -3.705), (40.60, -3.712), (40.66, -3.760)])),
]
PRIMARIES = [
    ('M-406', 'Avenida de Juan Carlos I', line([(40.300, -3.735), (40.325, -3.770), (40.345, -3.825), (40.322, -3.865)])),
    ('M-506', 'Carretera de Fuenlabrada', line([(40.322, -3.865), (40.284, -3.794), (40.300, -3.735), (40.241, -3.700)])),
    ('M-407', 'Carretera de Leganés', line([(40.331, -3.764), (40.284, -3.794), (40.237, -3.767)])),
    ('M-301', 'Avenida de Andalucía', line([(40.380, -3.690), (40.30, -3.640), (40.242, -3.700)])),
    ('M-511', 'Carretera de Boadilla', line([(40.405, -3.877), (40.43, -3.820), (40.418, -3.760)])),
    ('M-503', 'Carretera de Pozuelo', line([(40.435, -3.814), (40.473, -3.872), (40.493, -3.874)])),
    ('M-100', 'Carretera de Alcalá', line([(40.482, -3.364), (40.457, -3.479), (40.424, -3.561)])),
]
RIVERS = [
    ('Río Manzanares', line([(40.70, -3.85), (40.60, -3.80), (40.52, -3.77), (40.45, -3.735), (40.42, -3.722), (40.40, -3.712),
                             (40.38, -3.700), (40.35, -3.680), (40.32, -3.640), (40.29, -3.590), (40.25, -3.545)]), 55),
    ('Río Jarama', line([(40.70, -3.55), (40.60, -3.540), (40.50, -3.550), (40.44, -3.545), (40.38, -3.530),
                         (40.32, -3.540), (40.25, -3.545), (40.15, -3.570), (40.04, -3.600)]), 70),
    ('Río Henares', line([(40.55, -3.200), (40.49, -3.330), (40.47, -3.420), (40.44, -3.510), (40.43, -3.545)]), 45),
]
PARKS = [
    blob(40.418, -3.757, 2300, 0.9, 20, seed=1), blob(40.4153, -3.6844, 620, 1.15, 0, 0.05, seed=2),
    blob(40.463, -3.612, 700, 0.8, 30, seed=3), blob(40.397, -3.712, 450, 2.2, 75, 0.05, seed=4),
    blob(40.452, -3.712, 380, 1.0, 0, seed=5), blob(40.390, -3.765, 420, 1.0, 0, seed=6),
    blob(40.332, -3.762, 450, 1.0, 0, seed=7), blob(40.305, -3.722, 380, 1.0, 0, seed=8),
]
WOODS = [blob(40.545, -3.790, 6200, 0.85, 10, 0.18, seed=9), blob(40.68, -3.98, 7500, 0.7, -20, 0.2, seed=10),
         blob(40.37, -3.95, 3000, 0.6, 30, 0.2, seed=11), blob(40.05, -3.62, 2600, 0.8, 0, 0.2, seed=12)]
AIRPORT = blob(40.493, -3.570, 2600, 0.7, -25, 0.08, seed=13)

TOWN_SHAPES = []
for i, (name, lat, lon, r, cls) in enumerate(TOWNS):
    if name == 'Madrid':
        shape = blob(lat + 0.012, lon + 0.005, r, 1.25, -8, 0.10, seed=i)
    else:
        shape = blob(lat, lon, r, 0.75 + (i % 4) * 0.12, (i * 37) % 180, 0.14, seed=i)
    TOWN_SHAPES.append((name, lat, lon, r, cls, shape, (i * 23) % 90))
URBAN = unary_union([s[5] for s in TOWN_SHAPES])


def grid(shape, lat, lon, angle, step):
    """Calles en cuadrícula girada dentro de la forma del pueblo."""
    cx, cy = merc(lon, lat)
    minx, miny, maxx, maxy = shape.bounds
    reach = max(maxx - minx, maxy - miny)
    out = []
    n = int(reach / step) + 2
    for k in range(-n, n + 1):
        for horiz in (True, False):
            if horiz:
                ln = LineString([(cx - reach, cy + k * step), (cx + reach, cy + k * step)])
            else:
                ln = LineString([(cx + k * step, cy - reach), (cx + k * step, cy + reach)])
            out.append((k, horiz, affinity.rotate(ln, angle, origin=(cx, cy))))
    return out


def make_tile(z, x, y):
    b = tile_bounds(z, x, y)
    tile = box(*b)
    clip = tile.buffer((b[2] - b[0]) * 0.06)
    L = {k: [] for k in ('landcover', 'landuse', 'park', 'water', 'waterway', 'building', 'transportation',
                         'transportation_name', 'place', 'aeroway', 'boundary')}

    def feat(layer, geom, props):
        g = geom.intersection(clip)
        if not g.is_empty:
            L[layer].append({'geometry': g.wkt, 'properties': props})

    def road(geom, cls, name='', ref=''):
        g = geom.intersection(clip)
        if g.is_empty:
            return
        L['transportation'].append({'geometry': g.wkt, 'properties': {'class': cls}})
        if name or ref:
            p = {'class': cls}
            if name:
                p['name'] = name
            if ref:
                p['ref'] = ref
                p['ref_length'] = len(ref)
            L['transportation_name'].append({'geometry': g.wkt, 'properties': p})

    for w in WOODS:
        feat('landcover', w, {'class': 'wood'})
    feat('landuse', URBAN, {'class': 'residential'})
    for p in PARKS:
        feat('park', p, {'class': 'park'})
    feat('aeroway', AIRPORT, {'class': 'aerodrome'})
    for name, ln, width in RIVERS:
        feat('water', ln.buffer(width * K), {'class': 'river'})
        feat('waterway', ln, {'class': 'river', 'name': name})

    # Calles de cada pueblo
    urban_here = [t for t in TOWN_SHAPES if t[5].intersects(clip)]
    for ti, (name, lat, lon, r, cls, shape, angle) in enumerate(urban_here):
        area = shape.intersection(clip)
        if area.is_empty:
            continue
        if z >= 12:
            step = 135 * K if z >= 14 else 270 * K
            for k, horiz, ln in grid(shape, lat, lon, angle, step):
                seg = ln.intersection(area)
                if seg.is_empty:
                    continue
                nm = STREETS[(abs(k) * 7 + (3 if horiz else 11) + len(name)) % len(STREETS)]
                road(seg, 'minor', nm)
        # Dos avenidas que cruzan el centro
        cx, cy = merc(lon, lat)
        for j, a in enumerate((angle + 12, angle + 98)):
            ln = affinity.rotate(LineString([(cx - r * 1.3 * K, cy), (cx + r * 1.3 * K, cy)]), a, origin=(cx, cy))
            road(ln.intersection(shape), 'secondary' if name != 'Madrid' else 'primary', AVENUES[(len(name) + j) % len(AVENUES)])
        # Edificios en las manzanas
        if z >= 15:
            step = 135 * K
            minx, miny, maxx, maxy = tile.bounds
            # Manzanas: cuadros girados entre las calles, con cuatro edificios cada una
            gx0 = math.floor((minx - cx) / step) - 2
            gy0 = math.floor((miny - cy) / step) - 2
            nx = int((maxx - minx) / step) + 5
            for i in range(gx0, gx0 + nx):
                for j in range(gy0, gy0 + nx):
                    bx, by = cx + i * step + step * 0.14, cy + j * step + step * 0.14
                    blk = affinity.rotate(box(bx, by, bx + step * 0.72, by + step * 0.72), angle, origin=(cx, cy))
                    if blk.centroid.within(shape) and blk.intersects(tile):
                        for q in range(4):
                            sx, sy = bx + (q % 2) * step * 0.37, by + (q // 2) * step * 0.37
                            bld = affinity.rotate(box(sx, sy, sx + step * 0.33, sy + step * 0.33), angle, origin=(cx, cy))
                            L['building'].append({'geometry': bld.intersection(clip).wkt, 'properties': {}})

    for ref, name, ln in PRIMARIES:
        road(ln, 'primary', name, ref)
    for ref, name, ln in MOTORWAYS:
        road(ln, 'motorway', name, ref)

    for i, (name, lat, lon, r, cls, shape, angle) in enumerate(TOWN_SHAPES):
        px, py = merc(lon, lat)
        if tile.contains(Point(px, py)):
            L['place'].append({'geometry': Point(px, py).wkt, 'properties': {'name': name, 'class': cls, 'rank': 2 if cls == 'city' else 8 + i % 3}})
    for i, (name, lat, lon) in enumerate(SUBURBS):
        px, py = merc(lon, lat)
        if tile.contains(Point(px, py)):
            L['place'].append({'geometry': Point(px, py).wkt, 'properties': {'name': name, 'class': 'suburb', 'rank': 12 + i % 4}})

    layers = [{'name': k, 'features': v} for k, v in L.items() if v]
    return mapbox_vector_tile.encode(layers, default_options={'quantize_bounds': b, 'extents': 4096})
