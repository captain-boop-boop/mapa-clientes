"""Teselas vectoriales inventadas para las pruebas (sin internet).

Genera, para cualquier tesela, una cuadrícula de calles con nombre, avenidas,
una autovía con su número, parques, agua, edificios y nombres de pueblos.
No es Madrid de verdad: solo sirve para comprobar que el estilo pinta bien.
"""
import math
import mapbox_vector_tile
from shapely.geometry import LineString, Polygon, Point, box

R = 6378137.0


def merc(lon, lat):
    x = math.radians(lon) * R
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R
    return x, y


def tile_bounds(z, x, y):
    n = 2 ** z
    size = 2 * math.pi * R / n
    minx = -math.pi * R + x * size
    maxy = math.pi * R - y * size
    return minx, maxy - size, minx + size, maxy


STREETS = ['Calle Mayor', 'Calle de la Iglesia', 'Calle del Sol', 'Calle Real', 'Calle de Toledo', 'Calle Madrid',
           'Calle de la Paz', 'Calle Alcalá', 'Calle del Prado', 'Calle de Valencia', 'Calle San José', 'Calle Jardines']
TOWNS = [('Getafe', 40.3057, -3.7315, 'town'), ('Leganés', 40.3311, -3.7636, 'town'), ('Alcorcón', 40.3459, -3.8248, 'town'),
         ('Móstoles', 40.3221, -3.8650, 'town'), ('Fuenlabrada', 40.2842, -3.7942, 'town'), ('Parla', 40.2369, -3.7672, 'town'),
         ('Pinto', 40.2416, -3.6998, 'town'), ('Madrid', 40.4168, -3.7038, 'city'), ('Villaverde', 40.3460, -3.7000, 'suburb'),
         ('Zarzaquemada', 40.3370, -3.7470, 'suburb')]


def lines_in(bounds, step, horizontal):
    minx, miny, maxx, maxy = bounds
    out = []
    if horizontal:
        start = math.floor(miny / step) * step
        v = start
        while v <= maxy:
            out.append((v, LineString([(minx - 50, v), (maxx + 50, v)])))
            v += step
    else:
        start = math.floor(minx / step) * step
        v = start
        while v <= maxx:
            out.append((v, LineString([(v, miny - 50), (v, maxy + 50)])))
            v += step
    return out


def make_tile(z, x, y):
    b = tile_bounds(z, x, y)
    clip = box(*b).buffer((b[2] - b[0]) * 0.05)
    trans, names, places, landuse, parks, water, buildings, housenumbers, boundary = [], [], [], [], [], [], [], [], []

    def add_road(geom, cls, name='', ref=''):
        g = geom.intersection(clip)
        if g.is_empty:
            return
        trans.append({'geometry': g.wkt, 'properties': {'class': cls}})
        if name or ref:
            p = {'class': cls}
            if name:
                p['name'] = name
            if ref:
                p['ref'] = ref
                p['ref_length'] = len(ref)
            names.append({'geometry': g.wkt, 'properties': p})

    # Zona urbana y un parque grande
    landuse.append({'geometry': clip.wkt, 'properties': {'class': 'residential'}})
    cx, cy = merc(-3.745, 40.322)
    parks.append({'geometry': Point(cx, cy).buffer(900).intersection(clip).wkt, 'properties': {'class': 'park'}})
    # Río
    rx = [merc(-3.90 + i * 0.02, 40.36 - 0.02 * math.sin(i / 2)) for i in range(20)]
    river = LineString(rx).intersection(clip)
    if not river.is_empty:
        water.append({'geometry': LineString(rx).buffer(60).intersection(clip).wkt, 'properties': {'class': 'river'}})

    # Calles (cada ~280 m) y avenidas (cada ~2,2 km)
    if z >= 12:
        for i, (v, ln) in enumerate(lines_in(b, 280, True)):
            add_road(ln, 'minor', STREETS[int(abs(v) / 280) % len(STREETS)])
        for i, (v, ln) in enumerate(lines_in(b, 280, False)):
            add_road(ln, 'minor', STREETS[(int(abs(v) / 280) + 5) % len(STREETS)])
    for v, ln in lines_in(b, 4480, True):
        add_road(ln, 'primary', 'Avenida de España', 'M-406' if int(abs(v) / 4480) % 3 == 0 else '')
    for v, ln in lines_in(b, 8960, False):
        add_road(ln, 'secondary', 'Calle de Leganés', 'M-506' if int(abs(v) / 8960) % 2 == 0 else '')
    # Autovía en diagonal
    a = merc(-4.0, 40.10)
    c = merc(-3.55, 40.55)
    add_road(LineString([a, c]), 'motorway', 'Autovía de Toledo', 'A-42')
    a2 = merc(-4.0, 40.40)
    c2 = merc(-3.4, 40.25)
    add_road(LineString([a2, c2]), 'motorway', 'Autovía de Circunvalación', 'M-40')

    # Edificios en las manzanas
    if z >= 14:
        minx, miny, maxx, maxy = b
        sx = math.floor(minx / 280) * 280
        sy = math.floor(miny / 280) * 280
        xx = sx
        while xx < maxx:
            yy = sy
            while yy < maxy:
                for k in range(4):
                    bx = xx + 30 + (k % 2) * 120
                    by = yy + 30 + (k // 2) * 120
                    buildings.append({'geometry': box(bx, by, bx + 100, by + 100).wkt, 'properties': {}})
                    if z >= 14:
                        housenumbers.append({'geometry': Point(bx + 50, by + 50).wkt, 'properties': {'housenumber': str(2 * k + 1 + int(abs(xx) / 280) % 30)}})
                yy += 280
            xx += 280

    for name, lat, lon, cls in TOWNS:
        px, py = merc(lon, lat)
        if box(*b).contains(Point(px, py)):
            places.append({'geometry': Point(px, py).wkt, 'properties': {'name': name, 'class': cls, 'rank': 5 if cls == 'city' else 10}})

    layers = [
        {'name': 'landuse', 'features': landuse},
        {'name': 'park', 'features': parks},
        {'name': 'water', 'features': water},
        {'name': 'building', 'features': buildings},
        {'name': 'transportation', 'features': trans},
        {'name': 'transportation_name', 'features': names},
        {'name': 'housenumber', 'features': housenumbers},
        {'name': 'place', 'features': places},
        {'name': 'poi', 'features': [{'geometry': Point(*merc(-3.7315, 40.3057)).wkt, 'properties': {'name': 'Teatro Federico García Lorca', 'class': 'theatre'}}]},
    ]
    layers = [l for l in layers if l['features']]
    return mapbox_vector_tile.encode(layers, default_options={'quantize_bounds': b, 'extents': 4096})
