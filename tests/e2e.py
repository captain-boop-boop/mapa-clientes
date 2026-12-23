"""Pruebas en navegador con Playwright y Chrome.

Los servicios de internet (mapa, direcciones, rutas) se simulan.
Uso: python3 tests/e2e.py [escenario ...]
Las capturas se guardan en tests/out/.
"""
import json
import math
import os
import re
import subprocess
import sys
import time
import hashlib
from urllib.parse import urlsplit as urlparse, parse_qs, unquote

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'out')
os.makedirs(OUT, exist_ok=True)
PORT = 8765
BASE = f'http://127.0.0.1:{PORT}/'
TILE = open(os.path.join(ROOT, 'tests', 'fixtures', 'tile.png'), 'rb').read()
sys.path.insert(0, os.path.join(ROOT, 'tests', 'fixtures'))
GLYPHS = os.environ.get('GLYPHS_DIR', '/home/claude/deps/node_modules/smp-noto-glyphs/fixtures/glyphs')
_tile_cache = {}


def vector_tile(z, x, y):
    key = (z, x, y)
    if key not in _tile_cache:
        if os.environ.get('DEMO_TILES'):
            from demo_tiles import make_tile
        else:
            from fake_tiles import make_tile
        _tile_cache[key] = make_tile(z, x, y)
    return _tile_cache[key]


def glyph(rng):
    import gzip
    path = os.path.join(GLYPHS, rng + '.pbf.gz')
    if os.path.exists(path):
        return gzip.decompress(open(path, 'rb').read())
    return b''

TOWNS = {
    'getafe': (40.3057, -3.7315), 'leganes': (40.3311, -3.7636), 'alcorcon': (40.3459, -3.8248),
    'mostoles': (40.3221, -3.8650), 'fuenlabrada': (40.2842, -3.7942), 'alcala de henares': (40.4818, -3.3640),
    'torrejon': (40.4572, -3.4790), 'alcobendas': (40.5419, -3.6370), 'las rozas': (40.4929, -3.8737),
    'pozuelo': (40.4350, -3.8137), 'majadahonda': (40.4730, -3.8720), 'parla': (40.2369, -3.7672),
    'pinto': (40.2416, -3.6998), 'valdemoro': (40.1906, -3.6786), 'aranjuez': (40.0326, -3.6036),
    'tres cantos': (40.6007, -3.7082), 'coslada': (40.4260, -3.5613), 'rivas': (40.3537, -3.5417),
    'arganda': (40.3009, -3.4378), 'madrid': (40.4168, -3.7038),
}


def strip(s):
    import unicodedata
    s = unicodedata.normalize('NFD', s.lower())
    return ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')


def fake_geocode(q):
    """Devuelve (lat, lng, tipo) o None."""
    s = strip(q)
    if 'noexiste' in s:
        return None
    for town, (lat, lng) in TOWNS.items():
        if town in s and town != 'madrid':
            break
    else:
        lat, lng = TOWNS['madrid']
        town = 'madrid'
    h = int(hashlib.md5(s.encode()).hexdigest()[:8], 16)
    has_number = bool(re.search(r'\d', s.split(',')[0]))
    if 'solopueblo' in s or not has_number:
        return lat, lng, 'Municipio'
    return lat + ((h % 1000) - 500) / 60000, lng + (((h // 1000) % 1000) - 500) / 60000, 'portal'


def hav(a, b):
    R = 6371000
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    d = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(d))


def parse_coords(path):
    part = path.split('/driving/')[1]
    pts = []
    for p in part.split(';'):
        lng, lat = p.split(',')
        pts.append((float(lat), float(lng)))
    return pts


# GitHub falso compartido por todos los "aparatos" de una prueba
FAILS = []
# La app ya ha pintado su primera pantalla (en el ordenador no hay pestañas)
READY = '#panel > *, #map-overlay > *'
GH = {'file': None, 'sha': None, 'n': 0, 'puts': 0, 'token': 'github_pat_PRUEBA123', 'private': True, 'down': False, 'history': []}
GH_CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag',
           'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-None-Match, Accept',
           'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS'}


def github_handle(route, calls):
    import base64
    req = route.request
    u = urlparse(req.url.replace('/repos/captain-boop-boop/', '/repos/papa/'))
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers=GH_CORS)
    if GH['down']:
        return route.abort()
    def js(status, body, extra=None):
        return route.fulfill(status=status, body='' if body is None else json.dumps(body),
                             headers={**GH_CORS, 'Content-Type': 'application/json', **(extra or {})})
    if req.headers.get('authorization') != 'Bearer ' + GH['token']:
        calls.append(('gh', '401'))
        return js(401, {'message': 'Bad credentials'})
    if u.path == '/repos/papa/mapa-clientes-datos':
        return js(200, {'private': GH['private'], 'permissions': {'push': True}})
    if u.path == '/repos/papa/mapa-clientes-datos/commits' and req.method == 'GET':
        from urllib.parse import parse_qs
        q = parse_qs(u.query)
        per = int(q.get('per_page', ['30'])[0]); page = int(q.get('page', ['1'])[0])
        items = GH['history'][(page - 1) * per: page * per]
        calls.append(('gh', 'commits'))
        return js(200, [{'sha': x['sha'], 'commit': {'message': x['message'], 'committer': {'date': x['date']}}} for x in items])
    if u.path == '/repos/papa/mapa-clientes-datos/contents/mis-clientes.datos' and 'ref=' in (u.query or ''):
        from urllib.parse import parse_qs
        ref = parse_qs(u.query)['ref'][0]
        hit = next((x for x in GH['history'] if x['sha'] == ref), None)
        calls.append(('gh', 'get-ref'))
        if not hit:
            return js(404, {'message': 'No commit found'})
        b64 = base64.b64encode(hit['file'].encode()).decode()
        return js(200, {'sha': 'blob-' + ref, 'size': len(hit['file']), 'content': b64, 'encoding': 'base64'})
    if u.path == '/repos/papa/mapa-clientes-datos/contents/mis-clientes.datos':
        if req.method == 'GET':
            calls.append(('gh', 'get'))
            if GH['file'] is None:
                return js(404, {'message': 'Not Found'})
            etag = '"%s"' % GH['sha']
            if req.headers.get('if-none-match') == etag:
                calls.append(('gh', '304'))
                return route.fulfill(status=304, headers=GH_CORS)
            b64 = base64.b64encode(GH['file'].encode()).decode()
            return js(200, {'sha': GH['sha'], 'size': len(GH['file']), 'content': b64, 'encoding': 'base64'}, {'ETag': etag})
        if req.method == 'PUT':
            body = json.loads(req.post_data)
            if body.get('sha') != GH['sha']:
                calls.append(('gh', '409'))
                return js(409, {'message': 'does not match'})
            GH['file'] = base64.b64decode(body['content']).decode()
            GH['n'] += 1
            GH['sha'] = 'sha%d' % GH['n']
            GH['puts'] += 1
            import datetime
            GH['history'].insert(0, {'sha': 'c%d' % GH['n'], 'file': GH['file'], 'message': body.get('message', ''),
                                     'date': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')})
            calls.append(('gh', 'put'))
            return js(200, {'content': {'sha': GH['sha']}})
    return js(404, {'message': 'Not Found'})


def install_mocks(page, calls, offline=False):
    def handle(route):
        url = route.request.url
        u = urlparse(url)
        host = u.hostname or ''
        if host in ('localhost', '127.0.0.1'):
            return route.continue_()
        if host == 'api.github.com':
            return github_handle(route, calls)
        if offline and ('osrm' in host or 'routing' in host or 'cartociudad' in host or 'nominatim' in host):
            calls.append(('offline', host))
            return route.abort()
        if host == 'tiles.openfreemap.org':
            path = u.path
            cors = {'Access-Control-Allow-Origin': '*'}
            if path == '/planet':
                calls.append(('tilejson', path))
                tj = {'tilejson': '3.0.0', 'tiles': ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'], 'minzoom': 0, 'maxzoom': 14}
                return route.fulfill(status=200, body=json.dumps(tj), headers={**cors, 'Content-Type': 'application/json'})
            m = re.match(r'/planet/test/(\d+)/(\d+)/(\d+)\.pbf', path)
            if m:
                # Algún trozo del zoom más cercano que se guarda no existe (404): no debe impedir que el mapa cuente como guardado
                if int(m.group(1)) == 13 and (int(m.group(2)) + int(m.group(3))) % 9 == 0:
                    calls.append(('vtile404', path))
                    return route.fulfill(status=404, body='', headers=cors)
                calls.append(('vtile', path))
                return route.fulfill(status=200, body=vector_tile(*map(int, m.groups())), headers={**cors, 'Content-Type': 'application/x-protobuf'})
            m = re.match(r'/fonts/([^/]+)/(\d+-\d+)\.pbf', path)
            if m:
                calls.append(('glyph', unquote(m.group(1))))
                return route.fulfill(status=200, body=glyph(m.group(2)), headers={**cors, 'Content-Type': 'application/x-protobuf'})
            return route.fulfill(status=404, body='', headers=cors)
        if 'cartocdn' in host or 'openstreetmap.org' in host and host.startswith('tile'):
            return route.fulfill(status=200, body=TILE, headers={'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*'})
        if 'cartociudad' in host:
            qs = parse_qs(u.query)
            q = qs.get('q', [''])[0]
            cb = qs.get('callback', ['callback'])[0]
            calls.append(('carto', q))
            r = fake_geocode(q)
            data = {} if not r else {
                'type': r[2], 'lat': r[0], 'lng': r[1], 'tip_via': 'CALLE', 'address': q.split(',')[0].upper(),
                'portalNumber': None, 'postalCode': '', 'muni': q.split(',')[-1].strip(),
            }
            return route.fulfill(status=200, body=f'{cb}({json.dumps(data)})', headers={'Content-Type': 'application/javascript'})
        if 'nominatim' in host:
            q = parse_qs(u.query).get('q', [''])[0]
            calls.append(('nominatim', q))
            r = fake_geocode(q)
            body = [] if not r or r[2] != 'portal' else [{'lat': str(r[0]), 'lon': str(r[1]), 'addresstype': 'road', 'display_name': q}]
            return route.fulfill(status=200, body=json.dumps(body), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
        if '/table/v1/driving/' in url:
            pts = parse_coords(u.path)
            calls.append(('osrm-table', len(pts)))
            dist = [[hav(a, b) * 1.3 for b in pts] for a in pts]
            dur = [[d / 12 for d in row] for row in dist]
            return route.fulfill(status=200, body=json.dumps({'code': 'Ok', 'durations': dur, 'distances': dist}), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
        if '/route/v1/driving/' in url:
            pts = parse_coords(u.path)
            calls.append(('osrm-route', len(pts)))
            coords = []
            legs = []
            for a, b in zip(pts, pts[1:]):
                mid = (a[0], b[1])  # en forma de L, para que parezca calles
                coords += [[a[1], a[0]], [mid[1], mid[0]]]
                d = (hav(a, mid) + hav(mid, b))
                legs.append({'distance': d, 'duration': d / 12})
            coords.append([pts[-1][1], pts[-1][0]])
            body = {'code': 'Ok', 'routes': [{'geometry': {'coordinates': coords, 'type': 'LineString'}, 'legs': legs,
                                               'distance': sum(l['distance'] for l in legs), 'duration': sum(l['duration'] for l in legs)}]}
            return route.fulfill(status=200, body=json.dumps(body), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
        calls.append(('blocked', url))
        return route.abort()
    page.route('**/*', handle)


class App:
    def __init__(self, pw, width=412, height=880, mobile=True, geo=(40.3290, -3.7650), offline=False, dpr=None, news=False):
        self.browser = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # geo=None: sin permiso de ubicación (no se sabe dónde está)
        where = {'geolocation': {'latitude': geo[0], 'longitude': geo[1], 'accuracy': 25}, 'permissions': ['geolocation']} if geo else {}
        self.ctx = self.browser.new_context(
            viewport={'width': width, 'height': height}, device_scale_factor=dpr or (2 if mobile else 1),
            is_mobile=mobile, has_touch=mobile, locale='es-ES', timezone_id='Europe/Madrid',
            accept_downloads=True, **where)
        # En todas las pruebas el mapa sin internet usa una caja pequeña de Getafe (la app baja toda la Comunidad de Madrid)
        self.ctx.add_init_script("window.__MAPA_REGION = { w: -3.90, s: 40.20, e: -3.60, n: 40.40 };")
        # La tarjeta de «Novedades» solo sale en las pruebas que la miran (news=True)
        if not news:
            self.ctx.add_init_script("try { localStorage.setItem('mis-clientes-novedades', '9999-99-99'); } catch (e) {}")
        self.page = self.ctx.new_page()
        self.calls = []
        self.errors = []
        # Los trozos de mapa que no existen (404 de prueba) no son un error de la app
        self.page.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' and 'tiles.openfreemap.org' not in (m.location or {}).get('url', '') else None)
        self.page.on('pageerror', lambda e: self.errors.append('PAGEERROR ' + str(e)))
        install_mocks(self.page, self.calls, offline)

    def open(self, hash_='#/mapa'):
        self.page.goto(BASE + hash_)
        self.page.wait_for_selector(READY, state='attached')
        # La bienvenida tapa la pantalla 2,5 s: en las pruebas se quita
        self.page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
        self.page.wait_for_timeout(400)

    def shot(self, name):
        bad = self.page.evaluate(r"() => (document.body.innerText.match(/\b(null|undefined|NaN)\b/) || [''])[0]")
        if bad:
            print('  ✗ se ve «%s» en la pantalla %s' % (bad, name))
            FAILS.append('texto %s en %s' % (bad, name))
        self.page.wait_for_timeout(350)
        path = os.path.join(OUT, name + '.png')
        self.page.screenshot(path=path)
        return path

    def click_text(self, text, exact=False):
        self.page.get_by_text(text, exact=exact).first.click()
        self.page.wait_for_timeout(250)

    def state(self):
        return self.page.evaluate('() => JSON.parse(JSON.stringify(window.__app.state))')

    def close(self):
        self.browser.close()


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print('  ✓', msg)


# ---------------- Escenarios ----------------

def make_excel(path, rows):
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Clientes'
    for r in rows:
        ws.append(r)
    wb.save(path)


# Almacén Perdido: ni su calle ni su pueblo existen (el buscador prueba también el pueblo solo)
EXCEL_V1 = [
    ['LISTADO DE CLIENTES'],
    [],
    ['Cód.', 'Cliente', 'Persona de contacto', 'Teléfono', 'Dirección', 'C.P.', 'Población', 'Observaciones', 'Zona'],
    ['C001', 'Gestoría Ruiz', 'Luis', '916821140', 'Calle Madrid 20', 28901, 'Getafe', 'Abre a las 7', 'Sur'],
    ['C002', 'Asesoría Gil Hermanos', 'Rosa', '916953210', 'Av. Juan Carlos I 8', 28912, 'Leganés', '', 'Sur'],
    ['C003', 'Clínica Dental Alcorcón', 'Carmen', '612334556', 'Calle Mayor 14', 28921, 'Alcorcón', '', 'Oeste'],
    ['C004', 'Constructora Móstoles Sur', 'Andrés', '916470122', 'Calle Simón Hernández 31', 28936, 'Móstoles', '', 'Oeste'],
    ['C005', 'Seguros Lozano', 'Pilar', '916904405', 'Calle de Leganés 18', 28945, 'Fuenlabrada', '', 'Sur'],
    ['C006', 'Farmacia Plaza', 'Elena', '918892011', 'Plaza de Cervantes 4', 28801, 'Alcalá de Henares', '', 'Este'],
    ['C007', 'Kiosco Sin Número', 'Pepe', '', 'Calle Larga', '', 'Parla', '', 'Sur'],
    ['C008', 'Almacén Perdido', 'Ana', '', 'Calle Noexiste 99', '', 'Villanoexiste', '', 'Sur'],
]

EXCEL_V2 = [
    ['Cód.', 'Cliente', 'Persona de contacto', 'Teléfono', 'Dirección', 'C.P.', 'Población', 'Observaciones', 'Zona'],
    ['C001', 'Gestoría Ruiz', 'Luis', '916821140', 'Calle Madrid 20', 28901, 'Getafe', 'Abre a las 7', 'Sur'],
    ['C002', 'Asesoría Gil Hermanos', 'Rosa', '916953299', 'Av. Juan Carlos I 8', 28912, 'Leganés', '', 'Sur'],
    ['C003', 'Clínica Dental Alcorcón', 'Carmen', '612334556', 'Calle Mayor 30', 28921, 'Alcorcón', '', 'Oeste'],
    ['C005', 'Seguros Lozano', 'Pilar', '916904405', 'Calle de Leganés 18', 28945, 'Fuenlabrada', '', 'Sur'],
    ['C006', 'Farmacia Plaza', 'Elena', '918892011', 'Plaza de Cervantes 4', 28801, 'Alcalá de Henares', '', 'Este'],
    ['C007', 'Kiosco Sin Número', 'Pepe', '', 'Calle Larga', '', 'Parla', '', 'Sur'],
    ['C008', 'Almacén Perdido', 'Ana', '', 'Calle Noexiste 99', '', 'Villanoexiste', '', 'Sur'],
    ['C009', 'Distribuciones Valdemoro', 'Raúl', '918951026', 'Plaza de la Constitución 2', 28340, 'Valdemoro', '', 'Sur'],
]

FRASE_PARADA = 'No se ha podido subir el Excel. Lo dejo en pausa: avisa a Samuel.'


def app_version():
    src = open(os.path.join(ROOT, 'js', 'version.js'), encoding='utf-8').read()
    return re.search(r"VERSION = '([^']+)'", src).group(1)


def scenario_empty(pw):
    print('Escenario: app vacía')
    app = App(pw)
    app.open()
    app.shot('01-vacia-mapa')
    check(app.page.get_by_text('Todavía no hay clientes').count() > 0, 'muestra el estado vacío')
    check(app.page.locator('.tab-add').count() == 0 and app.page.locator('.map-ui .fab-add').is_visible(), 'sin el + de la barra: «Añadir» flota sobre el mapa')
    check(app.page.locator('#tabs .tab').count() == 2, 'dos pestañas: Mapa y Clientes')
    # En el mapa es solo un aviso: se cierra con «Entendido» y no vuelve a salir
    check(app.page.locator('.map-empty .notice button', has_text='Entendido').is_visible(), 'el aviso de que no hay clientes se puede cerrar')
    app.page.locator('.map-empty .notice button', has_text='Entendido').click()
    app.page.wait_for_timeout(200)
    check(not app.page.locator('.map-empty').is_visible(), 'al pulsar «Entendido» el aviso se quita y deja el mapa libre')
    app.page.reload()
    app.page.wait_for_timeout(1500)
    check(app.page.locator('.map-empty').count() == 1 and not app.page.locator('.map-empty').is_visible(), 'al volver a abrir la app el aviso ya no sale')
    csp = app.page.evaluate("() => document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]').content")
    check('tile.openstreetmap.org' in csp and 'cartocdn' not in csp, 'el mapa de respaldo es el de OpenStreetMap (CARTO pide clave)')
    app.click_text('Clientes', exact=True)
    app.page.wait_for_timeout(300)
    check(app.page.get_by_text('Todavía no hay clientes').is_visible(), 'en la lista sigue saliendo que no hay clientes')
    app.shot('02-vacia-clientes')
    app.page.goto(BASE + '#/ruta'); app.page.wait_for_timeout(300)
    app.shot('03-vacia-ruta')
    app.page.goto(BASE + '#/mas'); app.page.wait_for_timeout(300)
    app.shot('04-mas')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def do_import(app, xlsx):
    app.page.goto(BASE + '#/importar')
    app.page.wait_for_selector('text=Elegir el archivo Excel')
    with app.page.expect_file_chooser() as fc:
        app.click_text('Elegir el archivo Excel')
    fc.value.set_files(xlsx)
    app.page.wait_for_timeout(800)


def toast_text(app):
    t = app.page.locator('#toast-root .toast')
    return t.first.inner_text() if t.count() else ''


def by_code(st, code):
    return next(c for c in st['clients'].values() if c.get('codigo') == code)


def wait_geocoding(app):
    # Nominatim tiene 1,1 s de espera entre búsquedas
    for _ in range(80):
        if not [c for c in app.state()['clients'].values() if c['geo'] == 'pendiente']:
            break
        app.page.wait_for_timeout(500)
    app.page.wait_for_timeout(600)


def pc_with_v1(pw, name):
    """Ordenador con el Excel V1 ya subido."""
    x1 = os.path.join(OUT, name + '_v1.xlsx')
    make_excel(x1, EXCEL_V1)
    app = App(pw, width=1366, height=820, mobile=False)
    app.open()
    do_import(app, x1)
    check(len(app.state()['clients']) == 8, 'parte de los 8 clientes del Excel')
    return app


def scenario_import(pw):
    print('Escenario: subir el Excel sin comprobar columnas, ubicar y volver a subirlo')
    x1 = os.path.join(OUT, 'clientes_v1.xlsx')
    x2 = os.path.join(OUT, 'clientes_v2.xlsx')
    make_excel(x1, EXCEL_V1)
    make_excel(x2, EXCEL_V2)
    # En el móvil no se carga el Excel
    m = App(pw)
    m.open('#/importar')
    check('se carga desde el ordenador' in m.page.inner_text('#panel'), 'en el móvil no deja cargar el Excel')
    check(m.page.get_by_text('Elegir el archivo Excel').count() == 0, 'sin botón de cargar en el móvil')
    m.close()
    app = App(pw, width=1366, height=820, mobile=False)
    app.open()
    app.page.goto(BASE + '#/importar')
    app.page.wait_for_selector('text=Elegir el archivo Excel')
    app.shot('10-importar-elegir')
    do_import(app, x1)
    # Nunca la pantalla de columnas: se sube directamente
    check(app.page.locator('#map-nombre').count() == 0 and 'Comprueba que cada dato' not in app.page.inner_text('body'), 'no sale la pantalla de comprobar columnas')
    check(toast_text(app).startswith('Excel cargado: 8 nuevos'), 'resumen corto al terminar: ' + toast_text(app))
    check('#/mapa' in app.page.url, 'vuelve a los clientes')
    app.shot('11-importado')
    st = app.state()
    check(len(st['clients']) == 8, 'añade los 8 clientes')
    check(by_code(st, 'C001')['nombre'] == 'Gestoría Ruiz' and by_code(st, 'C001')['poblacion'] == 'Getafe', 'reconoce Cliente y Población solas')
    check([c['title'] for c in st['hoja']['cols']] == ['Cód.', 'Cliente', 'Persona de contacto', 'Teléfono', 'Dirección', 'C.P.', 'Población', 'Observaciones', 'Zona'], 'guarda la hoja con sus columnas en su orden')
    check(st['meta']['importSheet'] == 'Clientes', 'apunta la hoja del Excel que usó')
    check(not st['avisos'], 'una subida sin problemas no deja informe')
    wait_geocoding(app)
    st = app.state()
    geos = sorted(c['geo'] for c in st['clients'].values())
    print('   calidades:', geos)
    check(geos.count('exacta') == 6, '6 ubicados exactos')
    check(any(c[0] == 'carto' for c in app.calls), 'busca en CartoCiudad')
    gf = next((f for f in app.page.frames if f.url.endswith('geo-frame.html')), None)
    blocked = gf.evaluate("() => { try { indexedDB.open('mis-clientes'); return 'abierto'; } catch (e) { return 'bloqueado'; } }") if gf else 'sin caja'
    check(blocked == 'bloqueado', 'el código de CartoCiudad corre aislado: no puede abrir los datos de la app')
    check('pueblo' in geos and 'fallo' in geos, 'uno en el pueblo y uno no encontrado')
    app.shot('12-mapa-con-clientes')
    # Volver a subir: el padre añade una nota y corrige el teléfono de Gestoría Ruiz en la app
    app.page.evaluate("""() => {
      const s = window.__app.store;
      const c = Object.values(s.state.clients).find(x => x.codigo === 'C001');
      s.addNote(c.id, 'Pagar a 30 días');
      s.updateClient(c.id, {telefono: '600111222'});
    }""")
    do_import(app, x2)
    # Lo que solo cambió en el Excel entra sin preguntar; el que falta se queda sin decirle nada
    check(toast_text(app) == 'Excel cargado: 1 nuevo, 2 cambiados', 'resumen corto: ' + toast_text(app))
    check('#/mapa' in app.page.url and 'avisa a Samuel' not in app.page.inner_text('#panel'), 'sin preguntas ni avisos para su padre')
    app.shot('13-reimportado')
    st = app.state()
    c1 = by_code(st, 'C001')
    check(c1['telefono'] == '600111222', 'respeta el teléfono corregido a mano')
    check(len(c1['notas']) == 1, 'mantiene la nota')
    check(by_code(st, 'C002')['telefono'] == '916953299', 'aplica el teléfono cambiado en el Excel')
    check(by_code(st, 'C003')['direccion'] == 'Calle Mayor 30', 'aplica la dirección cambiada en el Excel')
    check(not by_code(st, 'C004').get('borrado'), 'el que falta en el Excel se queda')
    check(any(c.get('codigo') == 'C009' for c in st['clients'].values()), 'añade el nuevo')
    check(not any(c.get('revisar') for c in st['clients'].values()), 'nada por revisar')
    av = st['avisos'][-1]
    check(av['tipo'] == 'subida-informe' and av['aparato'] == 'ordenador', 'queda un informe para Samuel (no es un error)')
    check(av['detalles']['faltan'] == {'n': 1, 'ids': [by_code(st, 'C004')['id']]}, 'el informe apunta el cliente que falta (cuántos y cuáles)')
    check(av['detalles']['archivo'] == 'clientes_v2.xlsx' and av['detalles']['version'] == app_version(), 'el informe lleva el archivo y la versión de la app')
    # Tabla tipo Excel con las columnas del Excel del padre
    app.page.goto(BASE + '#/tabla')
    app.page.wait_for_timeout(500)
    ths = app.page.eval_on_selector_all('table.grid-table thead th[data-col]', 'els => els.map((e) => e.dataset.title)')
    check(ths[:9] == ['Cód.', 'Cliente', 'Persona de contacto', 'Teléfono', 'Dirección', 'C.P.', 'Población', 'Observaciones', 'Zona'], 'la tabla tiene las columnas del Excel en su orden')
    check(app.page.locator('table.grid-table tbody tr').count() == 9, 'la tabla enseña los 9 clientes')
    app.shot('16-tabla-excel')
    app.page.locator('table.grid-table tbody tr button.row-open').first.click()
    app.page.wait_for_timeout(400)
    check('#/cliente/' in app.page.url, 'el botón del principio de la fila abre la ficha')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def scenario_upload_stop(pw):
    print('Escenario: subir un Excel sin columna del nombre, y un fallo inesperado')
    app = pc_with_v1(pw, 'parada')
    wait_geocoding(app)  # que nada cambie solo mientras tanto
    before = app.state()
    bad = os.path.join(OUT, 'sin_nombre.xlsx')
    make_excel(bad, [
        ['Teléfono', 'Dirección', 'Población'],
        ['916000001', 'Calle Uno 1', 'Getafe'],
        ['916000002', 'Calle Dos 2', 'Leganés'],
        ['916000003', 'Calle Tres 3', 'Parla'],
    ])
    do_import(app, bad)
    panel = app.page.inner_text('#panel')
    check(FRASE_PARADA in panel, 'le sale la frase sencilla: ' + FRASE_PARADA)
    check('Comprueba que cada dato' not in panel and app.page.locator('select').count() == 0, 'sin pantalla de columnas')
    app.shot('17-subida-parada')
    st = app.state()
    check(json.dumps(st['clients'], sort_keys=True) == json.dumps(before['clients'], sort_keys=True), 'no se aplica nada')
    check(json.dumps(st['hoja'], sort_keys=True) == json.dumps(before['hoja'], sort_keys=True), 'la hoja tampoco cambia')
    av = st['avisos'][-1]
    check(av['tipo'] == 'subida-parada' and av['aparato'] == 'ordenador', 'queda el informe de subida parada')
    check(av['detalles']['problema']['motivo'] == 'sin-nombre', 'el informe dice que falta la columna del nombre')
    check(av['detalles']['titulos'] == ['Teléfono', 'Dirección', 'Población'], 'el informe lleva los títulos leídos')
    check(av['detalles']['archivo'] == 'sin_nombre.xlsx' and av['detalles']['version'] == app_version(), 'con el archivo y la versión de la app')
    # Un fallo que nadie esperaba (no se puede leer el archivo del disco): lo mismo, con la pila
    app.page.evaluate("() => { Blob.prototype.arrayBuffer = () => Promise.reject(new Error('disco roto')); }")
    with app.page.expect_file_chooser() as fc:
        app.click_text('Elegir otro archivo')
    fc.value.set_files(os.path.join(OUT, 'parada_v1.xlsx'))
    app.page.wait_for_timeout(800)
    panel = app.page.inner_text('#panel')
    check(FRASE_PARADA in panel and 'disco roto' not in panel, 'un fallo inesperado: la misma frase, sin el error a la vista')
    st = app.state()
    av = st['avisos'][-1]
    check(av['tipo'] == 'subida-parada' and 'disco roto' in av['detalles']['error'] and av['detalles']['aplicado'] is False, 'el informe lleva el error y que no se aplicó nada')
    check(json.dumps(st['clients'], sort_keys=True) == json.dumps(before['clients'], sort_keys=True), 'los clientes siguen como estaban')
    app.click_text('Entendido')
    app.page.wait_for_timeout(400)
    check('#/mapa' in app.page.url, '«Entendido» vuelve a los clientes')
    # Un fallo después de guardar los clientes (la pantalla de después no puede avisar): la subida
    # está hecha, así que ve la subida hecha (no la frase de parada) y el fallo va al informe
    app.page.reload()  # sin el fallo de antes
    app.page.wait_for_selector(READY, state='attached')
    app.page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
    nuevo = os.path.join(OUT, 'parada_nuevo.xlsx')
    make_excel(nuevo, EXCEL_V1[2:] + [['C012', 'Óptica Sur', 'Rafa', '916123123', 'Calle Mayor 2', 28901, 'Getafe', '', 'Sur']])
    app.page.evaluate("""() => { const orig = document.getElementById.bind(document);
      document.getElementById = (id) => (id === 'toast-root' ? null : orig(id)); }""")
    do_import(app, nuevo)
    panel = app.page.inner_text('#panel')
    check(FRASE_PARADA not in panel and 'Excel cargado: 1 nuevo' in panel, 'un fallo después de guardar: ve la subida hecha')
    app.shot('17b-subida-hecha-con-fallo')
    st = app.state()
    av = st['avisos'][-1]
    check(av['tipo'] == 'subida-fallo-despues' and av['detalles']['aplicado'] is True and [f['paso'] for f in av['detalles']['fallos']] == ['pantalla'], 'el informe dice que se aplicó y qué falló')
    check(any(c['nombre'] == 'Óptica Sur' for c in st['clients'].values()), 'lo subido se queda')
    errs = [e for e in app.errors if 'disco roto' not in e and "reading 'firstChild'" not in e]  # los fallos provocados
    check(not errs, 'sin otros errores en consola: ' + '; '.join(errs))
    app.close()


def scenario_upload_pause(pw):
    print('Escenario: subir un Excel con una fila sin nombre')
    app = pc_with_v1(pw, 'pausa')
    x = os.path.join(OUT, 'fila_sin_nombre.xlsx')
    make_excel(x, EXCEL_V1[2:] + [
        ['C010', '', 'Marta', '916777888', 'Calle Real 5', 28901, 'Getafe', 'Llamar antes', 'Sur'],
        ['C011', 'Papelería Nueva', 'Iván', '916555444', 'Calle Toledo 3', 28901, 'Getafe', '', 'Sur'],
    ])
    do_import(app, x)
    panel = app.page.inner_text('#panel')
    check('1 fila se ha quedado en pausa: avisa a Samuel.' in panel, 'le sale que 1 fila se ha quedado en pausa')
    check('Excel cargado: 1 nuevo' in panel, 'y el resumen de lo que sí se ha subido')
    app.shot('18-filas-en-pausa')
    st = app.state()
    check(any(c['nombre'] == 'Papelería Nueva' for c in st['clients'].values()), 'el resto se sube')
    check(not any(c.get('codigo') == 'C010' for c in st['clients'].values()), 'la fila sin nombre no se sube')
    av = st['avisos'][-1]
    check(av['tipo'] == 'subida-filas-en-pausa', 'queda el informe de filas en pausa')
    p = av['detalles']['pausadas'][0]
    vals = {v['columna']: v['valor'] for v in p['valores']}
    check(p['motivo'] == 'sin-nombre' and vals.get('Teléfono') == '916777888' and vals.get('Observaciones') == 'Llamar antes', 'con todos los valores de esa fila')
    app.click_text('Entendido')
    app.page.wait_for_timeout(400)
    check('#/mapa' in app.page.url, '«Entendido» vuelve a los clientes')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def scenario_upload_conflict(pw):
    print('Escenario: subir un Excel con datos cambiados también en la app')
    app = pc_with_v1(pw, 'choque')
    # En la app se cambian dos teléfonos...
    app.page.evaluate("""() => {
      const s = window.__app.store;
      const by = (code) => Object.values(s.state.clients).find(x => x.codigo === code);
      const gil = by('C002');
      s.updateClient(gil.id, {telefono: '600000002', extra: {...gil.extra, Zona: 'Centro'}});
      s.updateClient(by('C005').id, {telefono: '600000005'});
    }""")
    # ... y en su Excel también, con otros valores
    x = os.path.join(OUT, 'choque_v2.xlsx')
    rows = [list(r) for r in EXCEL_V1]
    rows[4][3] = '916953299'   # C002
    rows[4][8] = 'Norte'       # C002, Zona
    rows[7][3] = '916904499'   # C005
    make_excel(x, rows)
    do_import(app, x)
    today = time.strftime('%d/%m/%Y')
    panel = app.page.inner_text('#panel')
    check('¿Con cuál me quedo?' in panel and 'avisa a Samuel' not in panel, 'al terminar pregunta con cuál se queda')
    cards = app.page.locator('.conflict-card')
    check(cards.count() == 3, 'una tarjeta por cada dato (dos del mismo cliente)')
    gil = app.page.locator('.conflict-card', has_text='Asesoría Gil Hermanos').filter(has=app.page.locator('.col .t', has_text='Teléfono'))
    zona = app.page.locator('.conflict-card', has_text='Asesoría Gil Hermanos').filter(has=app.page.locator('.col .t', has_text='Zona'))
    t = gil.inner_text()
    check('Av. Juan Carlos I 8, Leganés' in t, 'con la dirección del cliente')
    check(gil.locator('.col .t').inner_text() == 'Teléfono', 'y el título de la columna como en su Excel')
    check(gil.locator('.val.nuevo .v').inner_text() == '916953299' and gil.locator('.val.antiguo .v').inner_text() == '600000002', 'Nuevo: lo del Excel; Antiguo: lo de la app')
    check(('Cambiado en la app el ' + today) in gil.locator('.val.antiguo').inner_text(), 'con la fecha en que se cambió en la app')
    check(app.state()['avisos'][-1]['tipo'] == 'subida-informe' and len(app.state()['avisos'][-1]['detalles']['choques']) == 3, 'los choques quedan en el informe')
    check('Excel cargado: 2 cambiados, 3 datos por decidir.' in panel, 'el resumen cuenta lo que hay por decidir')
    app.shot('19-choques')
    # Teléfono «Con el antiguo», luego Zona «Con el nuevo», luego «Deshacer» el teléfono: solo
    # vuelve a preguntar el teléfono; la Zona sigue decidida con su valor
    gil.get_by_role('button', name='Con el antiguo').click()
    app.page.wait_for_timeout(300)
    c2 = by_code(app.state(), 'C002')
    check(c2['telefono'] == '600000002' and [x['field'] for x in c2['revisar']['cambios']] == ['extra:Zona'], '«Con el antiguo» deja lo que había en la app')
    check('Me quedo con el antiguo: 600000002' in gil.inner_text(), 'la tarjeta dice con cuál se queda')
    zona.get_by_role('button', name='Con el nuevo').click()
    app.page.wait_for_timeout(300)
    c2 = by_code(app.state(), 'C002')
    check(c2['extra']['Zona'] == 'Norte' and not c2.get('revisar'), '«Con el nuevo» en la Zona deja lo del Excel')
    gil.get_by_role('button', name='Deshacer').click()
    app.page.wait_for_timeout(300)
    c2 = by_code(app.state(), 'C002')
    check(c2['telefono'] == '916953299' and gil.get_by_role('button', name='Con el antiguo').count() == 1, '«Deshacer» vuelve a preguntar')
    check('Me quedo con el nuevo: Norte' in zona.inner_text() and c2['extra']['Zona'] == 'Norte'
          and [x['field'] for x in c2['revisar']['cambios']] == ['telefono'], 'la Zona sigue decidida, con su valor')
    gil.get_by_role('button', name='Con el antiguo').click()
    app.page.wait_for_timeout(300)
    check(by_code(app.state(), 'C002')['telefono'] == '600000002', 'se vuelve a elegir el antiguo')
    # «Decidir más tarde»: se queda lo del Excel y va a «Por revisar»
    loz = app.page.locator('.conflict-card', has_text='Seguros Lozano')
    loz.get_by_role('button', name='Decidir más tarde').click()
    app.page.wait_for_timeout(300)
    check('Por revisar' in loz.inner_text(), 'la tarjeta dice que queda en Por revisar')
    c5 = by_code(app.state(), 'C005')
    check(c5['telefono'] == '916904499' and c5.get('revisar'), 'queda lo del Excel, pendiente de revisar')
    app.shot('20-choques-decididos')
    app.click_text('Terminar')
    app.page.wait_for_timeout(500)
    check('#/mapa' in app.page.url, '«Terminar» vuelve a los clientes')
    check(app.page.get_by_text('Por revisar (1)').count() == 1, 'en Clientes se ve Por revisar con el número')
    # Por revisar: Nuevo y Antiguo distintos (no el mismo valor dos veces)
    app.page.goto(BASE + '#/revisar')
    app.page.wait_for_timeout(400)
    card = app.page.locator('.conflict-card')
    check(card.count() == 1 and 'Seguros Lozano' in card.inner_text(), 'Por revisar muestra el que dejó para más tarde')
    check(card.locator('.val.nuevo .v').inner_text() == '916904499' and card.locator('.val.antiguo .v').inner_text() == '600000005', 'Por revisar: Nuevo y Antiguo de verdad')
    check(card.get_by_role('button', name='Decidir más tarde').count() == 1, 'con los mismos tres botones')
    app.shot('21-por-revisar')
    card.get_by_role('button', name='Con el antiguo').click()
    app.page.wait_for_timeout(300)
    check(by_code(app.state(), 'C005')['telefono'] == '600000005', 'desde Por revisar, «Con el antiguo» deja lo de la app')
    card.get_by_role('button', name='Deshacer').click()
    app.page.wait_for_timeout(300)
    card.get_by_role('button', name='Con el nuevo').click()
    app.page.wait_for_timeout(300)
    c5 = by_code(app.state(), 'C005')
    check(c5['telefono'] == '916904499' and not c5.get('revisar'), '«Con el nuevo» deja lo del Excel y ya no queda nada')
    app.shot('22-por-revisar-decidido')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(300)
    app.page.goto(BASE + '#/revisar')
    app.page.wait_for_timeout(400)
    check('No hay nada por revisar' in app.page.inner_text('#panel'), 'Por revisar queda vacío')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def load_demo(app):
    app.page.goto(BASE + '#/ejemplo')
    app.page.wait_for_selector('text=Añadir clientes de ejemplo')
    app.click_text('Añadir clientes de ejemplo')
    app.page.wait_for_timeout(900)


def scenario_map_and_client(pw):
    print('Escenario: mapa, tarjeta, ficha, notas, nuevo cliente')
    app = App(pw)
    app.open()
    load_demo(app)
    app.shot('20-mapa-ejemplo')
    # Zoom para ver pines sueltos y tocar uno
    app.page.evaluate("() => { const m = document.querySelector('#map'); }")
    app.page.fill('.map-search input', 'ruiz')
    app.page.wait_for_timeout(300)
    app.shot('21-buscar')
    app.page.locator('.search-results button').first.click()
    app.page.wait_for_timeout(700)
    app.shot('22-tarjeta')
    check(app.page.locator('.sheet h2').inner_text() == 'Gestoría Ruiz', 'abre la tarjeta del cliente')
    check(app.page.locator('.sheet .action', has_text='WhatsApp').count() == 0, 'un fijo: sin «WhatsApp» en la tarjeta (como en la ficha)')
    app.page.locator('.sheet a.action', has_text='Llamar').click()
    app.page.wait_for_timeout(300)
    check('¿Llamar a Gestoría Ruiz?' in app.page.inner_text('#modal-root'), 'pregunta antes de llamar')
    app.shot('22b-confirmar-llamada')
    app.page.locator('.modal button', has_text='No, cancelar').click()
    app.page.wait_for_timeout(300)
    app.page.locator('.sheet .action', has_text='A la ruta').click()
    app.page.wait_for_timeout(300)
    check(app.page.locator('.sheet .action.on').count() == 1, 'marca En la ruta')
    app.page.locator('.sheet .action', has_text='Ficha').click()
    app.page.wait_for_timeout(700)
    app.shot('23-ficha')
    check(app.page.locator('textarea[aria-label="Nueva nota"]').count() == 0, 'en la ficha del móvil no se escribe directamente')
    app.page.locator('button', has_text='Editar contacto').click()
    app.page.wait_for_timeout(500)
    check(app.page.evaluate("() => document.documentElement.dataset.tabs") == 'off', 'al editar se quita la barra de abajo')
    app.page.locator('button', has_text='Apuntar visita').click()
    app.page.wait_for_timeout(300)
    app.page.fill('.modal textarea', 'Pedido de 20 cajas')
    app.page.locator('.modal .btn-primary').click()
    app.page.wait_for_timeout(500)
    check(app.page.get_by_text('Pedido de 20 cajas').count() > 0, 'apunta la visita con nota')
    # Nota escrita y salir con «atrás» sin guardar: pregunta y guarda
    app.page.fill('#f-nota', 'Quiere el catálogo nuevo')
    app.page.fill('#f-telefono2', '600123123')
    app.shot('23b-editar-contacto')
    app.page.go_back()
    app.page.wait_for_timeout(500)
    check('¿Guardar los cambios?' in app.page.inner_text('#modal-root'), 'al salir con cambios pregunta si guardar')
    app.shot('23c-salir-sin-guardar')
    app.page.locator('.modal .btn-primary').click()
    app.page.wait_for_timeout(800)
    st = app.state()
    c = next(x for x in st['clients'].values() if x['nombre'] == 'Gestoría Ruiz')
    check(c['telefono2'] == '600123123' and any(n['texto'] == 'Quiere el catálogo nuevo' for n in c['notas']), 'guarda los datos y la nota escrita')
    check('/editar' not in app.page.url, 'y sale de Editar contacto')
    app.page.screenshot(path=os.path.join(OUT, '24-ficha-notas.png'), full_page=False)
    check(app.page.get_by_text('Pedido de 20 cajas').count() > 0, 'la ficha enseña la visita')
    # Volver con el botón atrás: vuelve al mapa con la tarjeta
    app.page.go_back()
    app.page.wait_for_timeout(700)
    check(app.page.locator('.sheet h2').count() == 1, 'al volver atrás sigue la tarjeta abierta')
    app.shot('25-vuelta-mapa')
    # Nuevo cliente
    app.page.goto(BASE + '#/nuevo')
    app.page.wait_for_timeout(500)
    app.page.fill('#f-nombre', 'Cafetería Nueva')
    app.page.fill('#f-telefono', '611222333')
    app.page.fill('#f-direccion', 'Calle Real 5')
    app.page.fill('#f-poblacion', 'Pinto')
    app.click_text('Buscar en el mapa')
    app.page.wait_for_timeout(800)
    app.shot('26-nuevo-cliente')
    check(app.page.get_by_text('Encontrado').count() > 0, 'encuentra la dirección del cliente nuevo')
    app.click_text('Guardar cliente')
    app.page.wait_for_timeout(700)
    app.shot('27-nuevo-guardado')
    st = app.state()
    nuevo = [c for c in st['clients'].values() if c['nombre'] == 'Cafetería Nueva'][0]
    check(nuevo['geo'] == 'exacta' and nuevo['lat'], 'cliente nuevo ubicado')
    # Un móvil: «WhatsApp» en la tarjeta del mapa, igual que en la ficha
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(500)
    app.page.fill('.map-search input', 'dental')
    app.page.wait_for_timeout(300)
    app.page.locator('.search-results button').first.click()
    app.page.wait_for_timeout(700)
    wa = app.page.locator('.sheet a.action', has_text='WhatsApp')
    labels = app.page.eval_on_selector_all('.sheet .actions > *', 'els => els.map((e) => e.innerText.trim())')
    check(wa.count() == 1 and wa.get_attribute('href') == 'https://wa.me/34612334556' and labels == ['Llamar', 'WhatsApp', 'Llévame', 'A la ruta', 'Ficha'],
          'un móvil: la tarjeta del mapa tiene «WhatsApp» junto a «Llamar»: %s' % labels)
    tops = app.page.eval_on_selector_all('.sheet .actions > *', 'els => els.map((e) => Math.round(e.getBoundingClientRect().top))')
    check(tops[0] == tops[1] == tops[2] and tops[3] == tops[4] and tops[3] > tops[0], 'cinco botones: tres arriba y dos abajo (%s)' % tops)
    app.shot('25b-tarjeta-whatsapp')
    wa.click()
    app.page.wait_for_timeout(300)
    check('¿Abrir WhatsApp con Clínica Dental Alcorcón?' in app.page.inner_text('#modal-root'), 'pregunta antes de abrir WhatsApp')
    app.page.locator('.modal button', has_text='No, cancelar').click()
    app.page.wait_for_timeout(300)
    app.page.locator('.sheet .action', has_text='Ficha').click()
    app.page.wait_for_timeout(700)
    check(app.page.locator('#panel a.action', has_text='WhatsApp').get_attribute('href') == 'https://wa.me/34612334556', 'y la ficha, el mismo «WhatsApp»')
    # Lista
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(500)
    app.shot('28-lista')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def scenario_route(pw):
    print('Escenario: ruta')
    app = App(pw)
    app.open()
    load_demo(app)
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(400)
    app.click_text('Elegir clientes')
    app.page.wait_for_timeout(400)
    app.shot('30-elegir')
    for name in ['Seguros Lozano', 'Gestoría Ruiz', 'Constructora Móstoles Sur', 'Clínica Dental Alcorcón', 'Autoescuela Parla Centro']:
        app.page.locator('.client-row', has_text=name).click()
        app.page.wait_for_timeout(120)
    check(len(app.state()['route']['stops']) == 5, '5 clientes en la ruta')
    app.page.locator('button', has_text='Listo').click()
    app.page.wait_for_timeout(1200)
    app.shot('31-ruta-plan')
    before = app.state()['route']['stops']
    app.click_text('Ordenar por el camino más corto')
    app.page.wait_for_timeout(1500)
    after = app.state()['route']['stops']
    print('   orden:', [app.state()['clients'][i]['nombre'] for i in after])
    check(sorted(before) == sorted(after), 'ordenar mantiene los mismos clientes')
    app.page.screenshot(path=os.path.join(OUT, '32-ruta-ordenada.png'))
    app.page.locator('#panel').evaluate('el => el.scrollTo(0, 99999)')
    app.shot('32b-ruta-abajo')
    # Mover una parada
    app.page.locator('button[aria-label="Bajar"]').first.click()
    app.page.wait_for_timeout(800)
    check(app.state()['route']['stops'][1] == after[0], 'bajar cambia el orden')
    app.click_text('Empezar la ruta')
    app.page.wait_for_timeout(900)
    app.shot('33-ruta-guiada')
    href = app.page.locator('.sign a.btn-go').get_attribute('href')
    check('google.com/maps/dir' in href and 'dir_action=navigate' in href, 'botón Llévame abre Google Maps navegando')
    app.click_text('Ya lo he visitado')
    app.page.wait_for_timeout(300)
    app.shot('34-visita-dialogo')
    app.click_text('Seguir sin nota')
    app.page.wait_for_timeout(700)
    app.shot('35-siguiente')
    st = app.state()
    check(len(st['route']['visited']) == 1 and st['route']['current'] == 1, 'pasa a la siguiente parada')
    check(app.page.inner_text('#panel .view-header h1') == 'Ruta', 'la pantalla se llama «Ruta»')
    # Al terminar: «Volver a la lista» es el principal y «Vaciar la ruta», discreto, pregunta antes
    for _ in range(4):
        app.click_text('Saltar este')
        app.page.wait_for_timeout(300)
    check('Ruta terminada' in app.page.inner_text('#panel'), 'ruta terminada')
    vaciar = app.page.locator('#panel .btn', has_text='Vaciar la ruta')
    check(app.page.locator('#panel .btn.btn-primary', has_text='Volver a la lista').count() == 1
          and 'btn-primary' not in vaciar.get_attribute('class') and vaciar.locator('.ico').count() == 0,
          '«Volver a la lista» es el botón principal; «Vaciar la ruta», discreto y sin papelera')
    app.shot('35b-ruta-terminada')
    vaciar.click()
    app.page.wait_for_timeout(300)
    check('¿Vaciar la ruta?' in app.page.inner_text('#modal-root'), '«Vaciar la ruta» pregunta antes')
    app.page.locator('.modal button', has_text='No, cancelar').click()
    app.page.wait_for_timeout(300)
    check(len(app.state()['route']['stops']) == 5, 'con «No, cancelar» la ruta se queda')
    vaciar.click()
    app.page.wait_for_timeout(300)
    app.page.locator('.modal .btn-danger').click()
    app.page.wait_for_timeout(400)
    check(len(app.state()['route']['stops']) == 0, 'al aceptar, la ruta se vacía')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def scenario_backup(pw):
    print('Escenario: descargar el Excel desde la tabla (ya no hay copias en archivo)')
    app = App(pw, width=1366, height=820, mobile=False)
    app.open('#/clientes')
    load_demo(app)
    app.page.evaluate("() => window.__app.store.addClient({nombre: 'Cliente del PC', poblacion: 'Getafe'}, {lat: 40.3, lng: -3.73})")
    app.page.goto(BASE + '#/tabla')
    app.page.wait_for_timeout(600)
    with app.page.expect_download() as dl:
        app.click_text('Descargar Excel')
    xp = os.path.join(OUT, 'export.xlsx')
    dl.value.save_as(xp)
    import openpyxl
    ws = openpyxl.load_workbook(xp).active
    check(ws.max_row == 26, 'el Excel descargado tiene 25 filas + cabecera')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


AJUSTES_QUITADOS = ['Enviar copia de seguridad', 'Recuperar o unir una copia', 'Saludo al abrir', 'Mapa sin cobertura', 'Mi casa',
                    'Clientes sin ubicar', 'Borrar todos los datos', 'Sacar un Excel', 'Cargar el Excel', 'Cargar Excel', 'Ver la tabla', 'Copia de seguridad']


def scenario_ajustes(pw):
    print('Escenario: Ajustes solo con lo que se usa, en los dos formatos')
    for nombre, kw in (('móvil', {}), ('ordenador', {'width': 1366, 'height': 820, 'mobile': False})):
        app = App(pw, **kw)
        app.open('#/clientes' if kw else '#/mapa')
        load_demo(app)
        app.page.goto(BASE + '#/mas')
        app.page.wait_for_timeout(400)
        txt = app.page.inner_text('#panel')
        check(not any(w in txt for w in AJUSTES_QUITADOS), f'{nombre}: Ajustes ya no tiene lo quitado')
        titulos = app.page.locator('#panel .menu-item .t').all_inner_texts()
        esperado = ['Sincronizar con el móvil' if kw else 'Sincronizar con el ordenador', 'Guardar el mapa sin internet', 'Papelera', 'Cómo se usa']
        check(titulos == esperado, f'{nombre}: Ajustes tiene solo {esperado} y salió {titulos}')
        check('Tamaño de la letra' in txt and 'Acerca de' in txt and 'clientes' in txt, f'{nombre}: queda la letra, los créditos y el resumen')
        check('Mapa sin internet: sin guardar' in txt, f'{nombre}: debajo del botón del mapa, cómo está')
        check(app.page.locator('#panel .view-header h1').inner_text() == 'Ajustes', f'{nombre}: la cabecera dice Ajustes')
        app.shot('ajustes-' + nombre)
        check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
        app.close()


def scenario_route_old_casa(pw):
    print('Escenario: ruta con ajustes viejos de casa')
    app = App(pw)
    app.open()
    load_demo(app)
    app.page.evaluate("""() => {
      const s = window.__app.store;
      s.setSetting('routeStart', 'casa');  // ajuste viejo: se toma como «primer cliente»
      s.setSetting('routeEnd', 'casa');
      Object.keys(s.state.clients).slice(0, 3).forEach((i) => s.addToRoute(i));
    }""")
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(1200)
    body = app.page.inner_text('#panel')
    check('Mi casa' not in body and 'mi casa' not in body, 'la ruta no ofrece casa')
    check(app.page.locator('label.toggle input').is_checked(), '«Volver al punto de salida» sale marcado con el ajuste viejo')
    check('Volver al punto de salida al terminar' in body, 'el texto habla del punto de salida')
    check('Salida: donde estoy' in body, 'sale de donde estoy con el ajuste viejo')
    antes = app.page.inner_text('.route-summary')
    app.ctx.set_geolocation({'latitude': 40.50, 'longitude': -3.50, 'accuracy': 25})
    app.page.wait_for_timeout(3500)
    check(app.page.inner_text('.route-summary') != antes, 'al llegar otra posición la ruta se recalcula con el ajuste viejo: %s -> %s' % (antes, app.page.inner_text('.route-summary')))
    app.click_text('Ordenar por el camino más corto')
    app.page.wait_for_timeout(800)
    check('No se ha podido' not in app.page.inner_text('#toast-root'), 'ordenar funciona con el ajuste viejo')
    app.click_text('Empezar la ruta')
    app.page.wait_for_timeout(500)
    check('Visita 1 de 3' in app.page.inner_text('#panel'), 'la ruta guiada empieza')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


# Cuenta las peticiones de la descarga del mapa sin internet (las del mapa que se ve van con otra forma)
COUNT_MAP_FETCHES = """(() => { const f = window.fetch; let n = 0; window.__mapFetches = 0; window.__mapMax = 0; window.__map404 = 0;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : '';
    if (!(init && init.cache !== undefined && /\\/planet\\/test\\/|\\/fonts\\//.test(url))) return f.apply(this, arguments);
    n++; window.__mapFetches++; window.__mapMax = Math.max(window.__mapMax, n);
    return f.apply(this, arguments).then((r) => { if (r.status === 404) window.__map404++; return r; }).finally(() => { n--; });
  }; })();"""


def fake_connection(kind, save_data):
    return ("Object.defineProperty(navigator, 'connection', { value: { type: '%s', saveData: %s, addEventListener() {}, removeEventListener() {} }, configurable: true });"
            % (kind, 'true' if save_data else 'false'))


def saved_tiles(app):
    return app.page.evaluate("async () => { const c = await caches.open('mapa-guardado-v1'); return (await c.keys()).length; }")


def map_row(app):
    return app.page.inner_text('#panel .map-save .menu-item .t')


MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']


def hoy_es():
    import datetime
    import zoneinfo
    d = datetime.datetime.now(zoneinfo.ZoneInfo('Europe/Madrid'))
    return f'{d.day} de {MESES[d.month - 1]}'


def reopen(app, hash_):
    app.page.goto(BASE + hash_)
    app.page.reload()
    app.page.wait_for_selector(READY, state='attached')
    app.page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
    app.page.wait_for_timeout(500)


def scenario_extra(pw):
    print('Escenario: sin conexión, colocar a mano, letra, papelera, pulsación larga')
    app = App(pw, offline=True)
    app.open()
    load_demo(app)
    app.page.evaluate("() => { const s = window.__app.store; Object.keys(s.state.clients).slice(0,3).forEach(i => s.addToRoute(i)); }")
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(1500)
    body = app.page.inner_text('#panel')
    check('Sin internet: distancias y tiempos aproximados' in body, 'sin conexión la ruta se estima en línea recta')
    app.click_text('Ordenar por el camino más corto')
    app.page.wait_for_timeout(800)
    check('No se ha podido' not in app.page.inner_text('#toast-root'), 'ordenar funciona sin conexión')
    app.shot('50-sin-conexion-ruta')
    # Cliente nuevo sin conexión: queda pendiente
    app.page.goto(BASE + '#/nuevo')
    app.page.wait_for_timeout(400)
    app.page.fill('#f-nombre', 'Cliente Sin Red')
    app.page.fill('#f-direccion', 'Calle Mayor 1')
    app.page.fill('#f-poblacion', 'Getafe')
    app.click_text('Guardar cliente')
    app.page.wait_for_timeout(800)
    st = app.state()
    c = [x for x in st['clients'].values() if x['nombre'] == 'Cliente Sin Red'][0]
    check(c['geo'] == 'pendiente', 'sin conexión queda pendiente de ubicar')
    app.close()

    app = App(pw)
    app.page.add_init_script(COUNT_MAP_FETCHES)
    app.open()
    load_demo(app)
    # Cliente sin ubicar: colocar a mano
    cid = app.page.evaluate("() => window.__app.store.addClient({nombre: 'Sin Sitio', poblacion: 'Pinto'}, null).id")
    app.page.evaluate(f"() => window.__app.store.updateClient('{cid}', {{geo: 'fallo'}})")
    app.page.goto(BASE + '#/sin-ubicar')
    app.page.wait_for_timeout(500)
    app.shot('51-sin-ubicar')
    app.page.locator('.client-row', has_text='Sin Sitio').click()
    app.page.wait_for_timeout(600)
    app.shot('52-ficha-sin-ubicar')
    check('entra en «Editar contacto»' in app.page.inner_text('#panel'), 'la ficha indica dónde corregir la ubicación')
    check('coloc' not in app.page.inner_text('#panel').lower(), 'dice «ubicar», nunca «colocar»')
    app.page.locator('button', has_text='Editar contacto').click()
    app.page.wait_for_timeout(600)
    box = app.page.locator('#map').bounding_box()
    app.page.mouse.click(box['x'] + box['width'] * 0.3, box['y'] + box['height'] * 0.6)
    app.page.wait_for_timeout(300)
    app.shot('53-colocando')
    app.page.locator('button[type=submit]').click()
    app.page.wait_for_timeout(600)
    c = app.state()['clients'][cid]
    check(c['geo'] == 'manual' and c['lat'], 'cliente colocado a mano')
    # La ruta ya no tiene «Mi casa»
    app.page.evaluate("() => { const s = window.__app.store; Object.keys(s.state.clients).slice(0,3).forEach(i => s.addToRoute(i)); }")
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(500)
    check(app.page.locator('.segmented button', has_text='Mi casa').count() == 0, 'la ruta no tiene «Mi casa»')
    app.page.locator('label.toggle input').check()
    app.page.wait_for_timeout(600)
    app.shot('55-ruta-sin-casa')
    # Letra grande
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_timeout(300)
    app.page.locator('.segmented button', has_text='Muy grande').click()
    app.page.wait_for_timeout(300)
    check(app.page.evaluate("() => getComputedStyle(document.documentElement).fontSize") == '23px', 'letra muy grande')
    app.shot('56-letra-muy-grande')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(400)
    app.shot('57-lista-letra-grande')
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_timeout(300)
    app.page.locator('.segmented button', has_text='Normal').click()
    # En el móvil no se borra ni se editan datos
    app.page.goto(BASE + f'#/cliente/{cid}')
    app.page.wait_for_timeout(500)
    check(app.page.get_by_text('Borrar cliente').count() == 0 and app.page.get_by_text('Cambiar datos').count() == 0, 'en la ficha del móvil solo se consulta')
    check(app.page.locator('button', has_text='Editar contacto').count() >= 1, 'la ficha del móvil tiene Editar contacto')
    # Borrar en el móvil (en «Editar contacto»): la misma frase para recuperarlo y la salida «No, cancelar»
    app.page.locator('button', has_text='Editar contacto').click()
    app.page.wait_for_timeout(500)
    app.page.locator('button', has_text='Borrar cliente').click()
    app.page.wait_for_timeout(300)
    modal = app.page.inner_text('#modal-root')
    check('Lo tienes en Ajustes, Papelera.' in modal and 'No, cancelar' in modal, 'al borrar en el móvil: «Lo tienes en Ajustes, Papelera.» y «No, cancelar»')
    app.page.locator('.modal button', has_text='No, cancelar').click()
    app.page.wait_for_timeout(300)
    check(not app.state()['clients'][cid].get('borrado'), 'con «No, cancelar» no se borra')
    app.page.goto(BASE + f'#/cliente/{cid}')
    app.page.wait_for_timeout(500)
    # Borrar y recuperar, en el ordenador
    app.page.set_viewport_size({'width': 1366, 'height': 820})
    app.page.wait_for_timeout(600)
    app.click_text('Borrar cliente')
    app.page.wait_for_timeout(300)
    check('Irá a la papelera. Lo tienes en Ajustes, Papelera.' in app.page.inner_text('#modal-root'), 'al borrar en el ordenador, la misma frase para recuperarlo')
    app.page.locator('.modal .btn-danger').click()
    app.page.wait_for_timeout(600)
    check(app.state()['clients'][cid].get('borrado'), 'cliente en la papelera')
    # Otros dos borrados: uno ayer y otro de una versión muy antigua (sin fecha de borrado)
    others = app.page.evaluate('''() => { const s = window.__app.store; const ids = Object.values(s.state.clients).filter((c) => !c.borrado).slice(0, 2).map((c) => c.id);
      ids.forEach((i) => s.deleteClient(i));
      const ayer = new Date(); ayer.setDate(ayer.getDate() - 1); s.state.clients[ids[0]].borrado = ayer.toISOString();
      s.state.clients[ids[1]].borrado = true; s.save('clients');
      return ids.map((i) => s.state.clients[i].nombre); }''')
    for w, h in ((1366, 820), (412, 880)):
        app.page.set_viewport_size({'width': w, 'height': h})
        app.page.goto(BASE + '#/mapa')
        app.page.wait_for_timeout(300)
        app.page.goto(BASE + '#/papelera')
        app.page.wait_for_timeout(500)
        heads = app.page.eval_on_selector_all('#panel .day-head', 'els => els.map((e) => e.textContent)')
        names = app.page.eval_on_selector_all('#panel .trash-list .client-row .name', 'els => els.map((e) => e.textContent)')
        fmt = 'ordenador' if w > 900 else 'móvil'
        check(heads == ['Hoy', 'Ayer', 'Antes'] and names == ['Sin Sitio', others[0], others[1]],
              f'{fmt}: papelera por día de borrado, lo último arriba, con «Antes» al final: {heads} {names}')
        h0 = rect(app, '#panel .day-head')
        check(app.page.eval_on_selector('#panel .day-head', 'e => e.classList.contains("letter-head")') and h0['b'] - h0['t'] < 40,
              f'{fmt}: cabeceras finas, como las de las letras')
        check(app.page.get_by_text('Vaciar').count() == 0, f'{fmt}: sin «Vaciar la papelera»')
        app.shot('57b-papelera-' + ('pc' if w > 900 else 'movil'))
    app.page.locator('.trash-list .client-row', has_text='Sin Sitio').locator('button', has_text='Recuperar').click()
    app.page.wait_for_timeout(300)
    check(not app.state()['clients'][cid].get('borrado'), 'cliente recuperado')
    app.page.evaluate("ids => { const s = window.__app.store; Object.values(s.state.clients).filter((c) => c.borrado).forEach((c) => s.restoreClient(c.id)); }", [])
    app.page.wait_for_timeout(300)
    # Pulsación larga en el mapa: nuevo cliente con posición
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(600)
    box = app.page.locator('#map').bounding_box()
    app.page.mouse.click(box['x'] + box['width'] * 0.5, box['y'] + box['height'] * 0.5, button='right')
    app.page.wait_for_timeout(700)
    check('#/nuevo' not in app.page.url, 'dejar el dedo pulsado en el mapa no crea clientes (solo el botón +)')
    # Android cierra la app mientras se escribe: al volver se recupera lo escrito
    anyid = next(c['id'] for c in app.state()['clients'].values() if not c.get('borrado'))
    app.page.goto(BASE + f'#/cliente/{anyid}/editar')
    app.page.wait_for_timeout(700)
    app.page.fill('#f-telefono2', '699000111')
    app.page.wait_for_timeout(800)
    app.page.goto(BASE + '#/mapa')
    app.page.reload()
    app.page.wait_for_selector(READY, state='attached')
    app.page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
    app.page.wait_for_selector('.toast button:has-text("Seguir")', timeout=5000)
    check('Dejaste cambios sin guardar' in app.page.inner_text('#toast-root'), 'al volver a abrir avisa de lo que quedó sin guardar')
    app.page.locator('.toast button', has_text='Seguir').click()
    app.page.wait_for_timeout(900)
    check(app.page.input_value('#f-telefono2') == '699000111', 'y recupera lo que se estaba escribiendo')
    app.page.locator('button[type=submit]').click()
    app.page.wait_for_timeout(600)
    check(app.state()['clients'][anyid]['telefono2'] == '699000111', 'se guarda al pulsar Guardar cambios')
    # Cliente nuevo sin nombre y «atrás»: pregunta y lo guarda con la dirección como nombre
    app.page.goto(BASE + '#/nuevo')
    app.page.wait_for_timeout(600)
    app.page.fill('#f-direccion', 'Calle Sin Nombre 5')
    app.page.go_back()
    app.page.wait_for_timeout(500)
    check('Calle Sin Nombre 5' in app.page.inner_text('#modal-root'), 'cliente nuevo sin nombre: pregunta y propone un nombre')
    app.page.locator('.modal .btn-primary').click()
    app.page.wait_for_timeout(600)
    check(any(c['nombre'] == 'Calle Sin Nombre 5' for c in app.state()['clients'].values()), 'y se guarda sin perder lo escrito')
    # Mapa sin internet: nunca se guarda solo (normas de OpenFreeMap); un toque en Ajustes lo guarda
    app.ctx.set_offline(False)
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_selector(READY, state='attached')
    app.page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
    app.page.wait_for_selector('text=Mapa sin internet: sin guardar', timeout=5000)
    app.page.wait_for_timeout(4000)
    check(saved_tiles(app) == 0 and app.page.evaluate('() => window.__mapFetches') == 0, 'con la app abierta un buen rato y sin tocar nada, no se baja el mapa')
    check(map_row(app) == 'Guardar el mapa sin internet', 'Ajustes tiene «Guardar el mapa sin internet»')
    app.page.locator('#panel .map-save .menu-item').click()
    app.page.wait_for_selector('text=Mapa sin internet: guardado el ' + hoy_es(), timeout=90000)
    app.shot('59b-mapa-guardado')
    check(app.page.locator('.modal').count() == 0, 'con wifi no pregunta nada')
    check(any(k == 'vtile404' for k, _ in app.calls), 'hubo trozos que no existen (404) y aun así queda «guardado»')
    check('guardándose' not in app.page.inner_text('body'), 'al terminar ya no dice «guardándose»')
    check(map_row(app) == 'Guardar el mapa sin internet', 'el botón sigue siendo «Guardar el mapa sin internet»')
    m = app.page.evaluate('() => window.__mapMax')
    check(1 <= m <= 4, f'como mucho 4 peticiones a la vez ({m})')
    info = app.page.evaluate("async () => { const c = await caches.open('mapa-guardado-v1'); const k = await c.keys(); return { n: k.length, sinVersion: k.every(r => !r.url.includes('/planet/test/')), fuentes: k.some(r => r.url.includes('/fonts/')), z14: k.some(r => r.url.includes('/planet/14/')) }; }")
    check(info['n'] > 50 and info['n'] <= 3000, f"guarda el mapa ({info['n']} trozos, como mucho 3.000 por descarga)")
    check(not info['z14'], 'hasta el zoom 13')
    check(info['sinVersion'] and info['fuentes'], 'los trozos se guardan sin la versión semanal y con las letras del mapa')
    # A medias (p. ej. se cerró la app): se sigue solo al volver a pulsar, sin repetir lo guardado
    app.page.evaluate("""async () => { const c = await caches.open('mapa-guardado-v1');
      const k = (await c.keys()).filter((r) => r.url.includes('/planet/13/')).slice(0, 10);
      for (const r of k) await c.delete(r);
      const s = window.__app.store; const i = await s.kvGet('mapaGuardado');
      await s.kvSet('mapaGuardado', { ...i, completo: false, cancelado: true, pendientes: 10 }); }""")
    reopen(app, '#/mas')
    app.page.wait_for_selector('#panel .map-save .menu-item', timeout=5000)
    app.page.wait_for_timeout(3000)
    check(map_row(app) == 'Seguir guardando el mapa sin internet', 'a medias, el botón dice «Seguir guardando el mapa sin internet»')
    check(app.page.evaluate('() => window.__mapFetches') == 0, 'y no sigue solo al abrir')
    app.page.locator('#panel .map-save .menu-item').click()
    app.page.wait_for_function("() => document.querySelector('#panel .map-save .t').textContent === 'Guardar el mapa sin internet'", timeout=30000)
    n404 = app.page.evaluate("() => window.__map404")
    check(app.page.evaluate('() => window.__mapFetches') - n404 == 10, 'al pulsar sigue con lo que faltaba, sin repetir lo guardado')
    check(saved_tiles(app) == info['n'], 'y queda entero otra vez')
    # Guardado hace más de 90 días: conviene actualizarlo; al pulsar se vuelve a bajar y se cambia por el nuevo
    app.page.evaluate("""async () => { const s = window.__app.store; const i = await s.kvGet('mapaGuardado');
      const viejo = new Date(Date.now() - 100 * 86400000).toISOString();
      await s.kvSet('mapaGuardado', { ...i, guardado: viejo, fecha: viejo }); }""")
    reopen(app, '#/mas')
    app.page.wait_for_selector('text=(conviene actualizarlo)', timeout=5000)
    check(map_row(app) == 'Actualizar el mapa sin internet', 'con más de 90 días: «(conviene actualizarlo)» y «Actualizar el mapa sin internet»')
    app.shot('59d-mapa-viejo')
    desde = app.page.evaluate('() => new Date().toISOString()')
    app.page.locator('#panel .map-save .menu-item').click()
    app.page.wait_for_selector('text=Mapa sin internet: guardado el ' + hoy_es(), timeout=90000)
    check('conviene' not in app.page.inner_text('#panel') and map_row(app) == 'Guardar el mapa sin internet', 'actualizado: guardado hoy')
    fresh = app.page.evaluate("""async (desde) => { const c = await caches.open('mapa-guardado-v1'); const k = await c.keys();
      let nuevos = 0; for (const r of k) { const res = await c.match(r); if ((res.headers.get('X-Guardado') || '') >= desde) nuevos++; }
      return { n: k.length, nuevos }; }""", desde)
    check(fresh['n'] == info['n'] and fresh['nuevos'] == fresh['n'], f"vuelve a bajar todos los trozos y cambia los viejos por los nuevos ({fresh})")
    check(app.page.evaluate('() => window.__mapFetches') - app.page.evaluate('() => window.__map404') == info['n'], 'una sola descarga con todo')
    
    p2 = app.ctx.new_page()
    p2.goto(BASE + '#/clientes')
    p2.wait_for_selector(READY, state='attached')
    p2.wait_for_timeout(500)
    p2.evaluate("() => window.__app.store.addClient({nombre: 'Desde la otra ventana', poblacion: 'Getafe'}, {lat: 40.3, lng: -3.73})")
    app.page.evaluate("() => window.__app.store.addClient({nombre: 'Desde esta ventana', poblacion: 'Parla'}, {lat: 40.24, lng: -3.77})")
    app.page.wait_for_timeout(1500)
    n1 = {c['nombre'] for c in app.state()['clients'].values()}
    n2 = {c['nombre'] for c in p2.evaluate('() => JSON.parse(JSON.stringify(window.__app.state))')['clients'].values()}
    check({'Desde la otra ventana', 'Desde esta ventana'} <= n1 and {'Desde la otra ventana', 'Desde esta ventana'} <= n2, 'dos ventanas abiertas a la vez se unen sin perder nada')
    p2.close()
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def gh_remote():
    """Lo que hay en el GitHub falso, descifrado con la clave del aparato."""
    return GH


def wait_sync(app, timeout=8000):
    app.page.wait_for_function("() => window.__app.sync.status.state !== 'syncing'", timeout=timeout)
    app.page.evaluate("() => window.__app.sync.syncNow()")
    app.page.wait_for_timeout(250)


def scenario_sync(pw):
    print('Escenario: sincronización cifrada ordenador ⇄ móvil')
    GH.update({'file': None, 'sha': None, 'n': 0, 'puts': 0, 'private': True, 'down': False})
    pc = App(pw, width=1366, height=820, mobile=False)
    pc.open('#/clientes')
    load_demo(pc)
    pc.page.goto(BASE + '#/mas')
    pc.page.wait_for_timeout(300)
    check(pc.page.get_by_text('Sincronizar con el móvil').count() == 1, 'en el ordenador aparece Sincronizar con el móvil')
    pc.click_text('Sincronizar con el móvil')
    pc.page.wait_for_selector('#sync-token')
    pc.shot('60-sincronizar-activar')
    # Repositorio público: se rechaza
    GH['private'] = False
    pc.page.fill('#sync-repo', 'papa/mapa-clientes-datos')
    pc.page.fill('#sync-token', GH['token'])
    pc.click_text('Activar la sincronización')
    pc.page.wait_for_timeout(500)
    check('público' in pc.page.inner_text('.form-error'), 'rechaza un repositorio público')
    GH['private'] = True
    pc.page.fill('#sync-token', 'github_pat_MAL')
    pc.click_text('Activar la sincronización')
    pc.page.wait_for_timeout(500)
    check('llave' in pc.page.inner_text('.form-error').lower(), 'avisa si la llave no vale')
    pc.page.fill('#sync-token', GH['token'])
    pc.click_text('Activar la sincronización')
    pc.page.wait_for_selector('.qr svg', timeout=8000)
    wait_sync(pc)
    check(GH['file'] is not None and GH['puts'] >= 1, 'sube los datos a GitHub')
    check('Gestoría Ruiz' not in GH['file'] and 'Getafe' not in GH['file'], 'en GitHub no hay nada legible (cifrado)')
    pc.shot('61-sincronizar-qr')
    qr_text = pc.page.get_attribute('.qr', 'data-text')
    check(qr_text.startswith('MISCLIENTES1:') and 'http' not in qr_text, 'el código QR es solo texto (no un enlace que quede en el historial)')
    check(GH['token'] not in qr_text, 'el código no lleva la llave a la vista')
    pasos = pc.page.inner_text('.qr-steps')
    check('Ajustes (los tres puntos junto al buscador), Sincronizar con el ordenador' in pasos and 'Más' not in pasos and 'rueda' not in pasos,
          'los pasos para el móvil dicen dónde está: Ajustes (los tres puntos), Sincronizar con el ordenador')

    # Plan B: código con enlace para móviles que no pueden escanear desde la app
    pc.click_text('El otro aparato no puede escanearlo')
    pc.page.locator('.modal .btn-primary').click()
    pc.page.wait_for_timeout(300)
    url = pc.page.get_attribute('.qr', 'data-url')
    check(url.startswith(BASE) and '#/enlazar?d=' in url, 'plan B: código con el enlace de la app')
    viejo = App(pw)
    viejo.open('#/mapa')
    viejo.page.goto(url)
    viejo.page.wait_for_timeout(500)
    check('d=' not in viejo.page.url, 'plan B: quita el código de la barra de direcciones')
    check(viejo.page.get_by_text('Sí, enlazar').count() == 1, 'plan B: pregunta antes de enlazar')
    viejo.close()

    # Móvil: tiene un cliente propio de antes y escanea el código desde la app
    movil = App(pw)
    movil.page.add_init_script("""
      window.__fakeQR = null;
      window.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; }
        async detect() { return window.__fakeQR ? [{ rawValue: window.__fakeQR }] : []; } };
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas'); c.width = 320; c.height = 240;
        const g = c.getContext('2d'); setInterval(() => { g.fillStyle = '#' + Math.floor(Math.random() * 4095).toString(16); g.fillRect(0, 0, 320, 240); }, 100);
        return c.captureStream(10);
      };
    """)
    movil.open('#/mapa')
    movil.page.evaluate("() => window.__app.store.addClient({nombre: 'Cliente del móvil', poblacion: 'Parla'}, {lat: 40.237, lng: -3.767})")
    movil.page.goto(BASE + '#/sincronizar')
    movil.page.wait_for_timeout(400)
    movil.shot('62a-movil-sin-enlazar')
    pasos = movil.page.inner_text('.qr-steps')
    check('Ajustes (los tres puntos junto al buscador), Sincronizar con el móvil' in pasos and 'Más' not in pasos,
          'en el móvil sin enlazar, los pasos del ordenador dicen Ajustes (los tres puntos), Sincronizar con el móvil')
    movil.page.get_by_role('button', name='Escanear el código').click()
    movil.page.wait_for_timeout(800)
    movil.shot('62b-escanear')
    movil.page.evaluate(f"() => {{ window.__fakeQR = {json.dumps(qr_text)}; }}")
    movil.page.wait_for_selector('button:has-text("Sí, enlazar")', timeout=5000)
    check('#/enlazar' in movil.page.url and 'd=' not in movil.page.url, 'al leer el código pasa a enlazar sin poner la llave en la dirección')
    movil.shot('62-enlazar-pregunta')
    movil.page.get_by_role('button', name='Sí, enlazar').click()
    movil.page.wait_for_selector('h2:has-text("Listo")', timeout=8000)
    movil.shot('63-enlazar-listo')
    st = movil.state()
    activos = [c for c in st['clients'].values() if not c.get('borrado')]
    check(len(activos) == 25, 'el móvil recibe los 24 del ordenador y conserva el suyo (25)')
    wait_sync(movil)

    # El ordenador recibe el cliente del móvil
    wait_sync(pc)
    st = pc.state()
    check(any(c['nombre'] == 'Cliente del móvil' for c in st['clients'].values()), 'el ordenador recibe el cliente del móvil')

    # Nota en el móvil sin internet: se guarda y se sube al volver
    cid = next(c['id'] for c in st['clients'].values() if c['nombre'] == 'Gestoría Ruiz')
    movil.ctx.set_offline(True)
    movil.page.evaluate("() => window.dispatchEvent(new Event('offline'))")
    movil.page.evaluate(f"() => window.__app.store.addNote('{cid}', 'Nota sin cobertura')")
    movil.page.wait_for_timeout(400)
    movil.page.goto(BASE + '#/sincronizar')
    movil.page.wait_for_timeout(400)
    check('Sin internet' in movil.page.inner_text('.sync-status'), 'sin internet lo dice y espera')
    movil.shot('64-sin-internet')
    puts_before = GH['puts']
    movil.ctx.set_offline(False)
    movil.page.evaluate("() => window.dispatchEvent(new Event('online'))")
    movil.page.wait_for_timeout(1500)
    wait_sync(movil)
    check(GH['puts'] > puts_before, 'al volver internet sube la nota sola')
    wait_sync(pc)
    st = pc.state()
    check(any(n['texto'] == 'Nota sin cobertura' for n in st['clients'][cid].get('notas', [])), 'la nota llega al ordenador')

    # Cambios a la vez en los dos: no se pierde nada
    pc.page.evaluate(f"() => window.__app.store.addNote('{cid}', 'Nota del ordenador')")
    movil.page.evaluate(f"() => window.__app.store.addNote('{cid}', 'Nota del móvil')")
    pc.page.wait_for_timeout(200)
    pc.page.evaluate("() => window.__app.sync.syncNow()")
    movil.page.evaluate("() => window.__app.sync.syncNow()")
    pc.page.wait_for_timeout(800)
    wait_sync(pc); wait_sync(movil); wait_sync(pc)
    for app, name in ((pc, 'ordenador'), (movil, 'móvil')):
        notas = [n['texto'] for n in app.state()['clients'][cid].get('notas', []) if not n.get('borrada')]
        check({'Nota sin cobertura', 'Nota del ordenador', 'Nota del móvil'} <= set(notas), f'el {name} tiene las tres notas')

    # Vaciar la papelera en el ordenador: no vuelve desde el móvil
    pc.page.evaluate(f"() => {{ window.__app.store.deleteClient('{cid}'); window.__app.store.purgeClient('{cid}'); }}")
    wait_sync(pc); wait_sync(movil); wait_sync(pc)
    check(cid not in movil.state()['clients'] and cid not in pc.state()['clients'], 'un cliente vaciado de la papelera desaparece de los dos')

    # Mientras se escribe una nota y llega una sincronización, no se pierde lo escrito
    other = next(c['id'] for c in pc.state()['clients'].values() if not c.get('borrado'))
    pc.page.goto(BASE + f'#/cliente/{other}')
    pc.page.wait_for_timeout(700)
    pc.page.fill('textarea[aria-label="Nueva nota"]', 'Escribiendo algo largo')
    movil.page.evaluate(f"() => window.__app.store.updateClient('{other}', {{telefono: '600999888'}})")
    wait_sync(movil)
    wait_sync(pc)
    check(pc.state()['clients'][other]['telefono'] == '600999888', 'llega el cambio de teléfono')
    check(pc.page.input_value('textarea[aria-label="Nueva nota"]') == 'Escribiendo algo largo', 'lo que se estaba escribiendo sigue ahí')

    # Llave caducada: aviso claro, sin perder lo de este aparato
    GH['token'] = 'github_pat_NUEVO'
    movil.page.goto(BASE + '#/mapa')
    movil.page.wait_for_timeout(300)
    movil.page.evaluate("() => window.__app.store.addClient({nombre: 'Tras caducar', poblacion: 'Getafe'}, {lat: 40.3, lng: -3.73})")
    movil.page.evaluate("() => window.__app.sync.syncNow()")
    movil.page.wait_for_timeout(600)
    check('Avisa a Samuel' in movil.page.inner_text('body'), 'si la llave caduca avisa una vez')
    check(any(c['nombre'] == 'Tras caducar' for c in movil.state()['clients'].values()), 'y lo nuevo sigue guardado en el móvil')
    movil.page.goto(BASE + '#/mas')
    movil.page.wait_for_timeout(400)
    movil.shot('65-ajustes-error')
    check(movil.page.get_by_text('Revisar').count() >= 1, 'en Ajustes se marca para revisar')

    # «Desenlazar» no sale en el móvil (lo usa Samuel, en el ordenador)
    movil.page.goto(BASE + '#/sincronizar')
    movil.page.wait_for_timeout(400)
    movil.page.get_by_text('Más opciones').click()
    movil.page.wait_for_timeout(200)
    check(movil.page.get_by_text('Desenlazar').count() == 0 and movil.page.get_by_text('Copiar el enlace para otro aparato').count() == 1,
          'en el móvil no sale «Desenlazar este aparato»')
    # Desenlazar, en el ordenador
    pc.page.goto(BASE + '#/sincronizar')
    pc.page.wait_for_timeout(300)
    pc.page.get_by_text('Más opciones').click()
    pc.click_text('Desenlazar este aparato')
    check('No, cancelar' in pc.page.inner_text('#modal-root'), 'desenlazar pregunta antes, con «No, cancelar»')
    pc.page.locator('.modal .btn-danger').click()
    pc.page.wait_for_timeout(400)
    check(pc.page.evaluate("() => window.__app.sync.isLinked()") is False, 'se puede desenlazar (con confirmación)')
    check(len(pc.state()['clients']) > 20, 'al desenlazar los clientes se quedan')
    for app in (pc, movil):
        # 404 (aún no hay archivo en GitHub) y 401 (llave caducada) son respuestas esperadas en esta prueba
        errs = [e for e in app.errors if 'api.github.com' not in e and 'status of 401' not in e and 'status of 404' not in e and 'ERR_INTERNET_DISCONNECTED' not in e]
        check(not errs, 'sin errores en consola: ' + '; '.join(errs))
    pc.close()
    movil.close()


def scenario_print(pw):
    print('Escenario: ruta en papel (ordenador)')
    app = App(pw, width=1366, height=820, mobile=False)
    app.open()
    load_demo(app)
    names = ['Seguros Lozano', 'Gestoría Ruiz', 'Constructora Móstoles Sur', 'Clínica Dental Alcorcón', 'Autoescuela Parla Centro', 'Logística Pinto']
    app.page.evaluate("""(names) => {
      const s = window.__app.store;
      const all = Object.values(s.state.clients);
      s.setRouteOrder(names.map((n) => all.find((c) => c.nombre === n).id));
      s.setSetting('routeStart', 'casa');  // ajuste viejo: se toma como «primer cliente»
      s.setSetting('routeEnd', 'salida');
    }""", names)
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(900)
    app.click_text('Ordenar por el camino más corto')
    app.page.wait_for_timeout(1500)
    check(app.page.get_by_text('Imprimir la ruta').count() == 1, 'en el ordenador hay botón de imprimir la ruta')
    app.page.evaluate("() => { window.__printed = 0; window.print = () => { window.__printed++; }; }")
    app.click_text('Imprimir la ruta')
    app.page.wait_for_timeout(300)
    check(app.page.evaluate('() => window.__printed') == 1, 'abre el cuadro de imprimir')
    rows = app.page.locator('#print-sheet tbody tr:not(.p-end)')
    check(rows.count() == 6, 'la hoja tiene las 6 visitas')
    text = app.page.inner_text('#print-sheet') if False else app.page.evaluate("() => document.getElementById('print-sheet').textContent")
    check('916 90 44 05' in text and 'Calle de Leganés 18' in text and 'Salgo de casa' not in text and 'Vuelta a casa' not in text,
          'lleva teléfono y dirección, y ya no habla de casa')
    app.page.emulate_media(media='print')
    app.page.wait_for_timeout(200)
    check(app.page.locator('#map').is_visible() is False, 'al imprimir solo sale la hoja, no la app')
    app.page.set_viewport_size({'width': 794, 'height': 1123})
    app.page.screenshot(path=os.path.join(OUT, '70-ruta-en-papel.png'), full_page=True)
    app.page.pdf(path=os.path.join(OUT, 'ruta-en-papel.pdf'), format='A4', prefer_css_page_size=True, print_background=True)
    app.page.emulate_media(media='screen')
    app.page.evaluate("() => window.dispatchEvent(new Event('afterprint'))")
    check(app.page.locator('#print-sheet').count() == 0, 'después de imprimir la hoja se quita')
    app.close()
    m = App(pw)
    m.open()
    load_demo(m)
    m.page.evaluate("() => { const s = window.__app.store; s.setRouteOrder(Object.keys(s.state.clients).slice(0, 2)); }")
    m.page.goto(BASE + '#/ruta')
    m.page.wait_for_timeout(600)
    check(m.page.get_by_text('Imprimir la ruta').count() == 0, 'en el móvil no aparece imprimir')
    m.close()


def scenario_yesterday(pw):
    print('Escenario: ruta de ayer sin apuntar y pines verdes')
    app = App(pw)
    app.open()
    load_demo(app)
    green = app.page.evaluate("""async () => {
      const s = window.__app.store;
      const c = Object.values(s.state.clients).find((x) => x.nombre === 'Notaría Plaza Mayor');
      s.addVisit(c.id);
      const m = await import('./js/map.js');
      m.focusPoint(c.lat, c.lng, 16);
      await new Promise((r) => setTimeout(r, 1200));
      return [...document.querySelectorAll('.pin-face svg > path:first-child')].map((p) => p.getAttribute('fill'));
    }""")
    check('#2ba376' in green, 'el visitado hoy tiene la gota verde')
    app.shot('79-gota-verde')
    names = ['Seguros Lozano', 'Gestoría Ruiz', 'Constructora Móstoles Sur', 'Clínica Dental Alcorcón']
    ids = app.page.evaluate("""(names) => {
      const s = window.__app.store;
      const all = Object.values(s.state.clients);
      const ids = names.map((n) => all.find((c) => c.nombre === n).id);
      s.setRouteOrder(ids);
      s.startRoute();
      s.addVisit(ids[3]);
      s.markRouteStop(ids[3], 'visited');
      const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(8, 30, 0, 0);
      s.state.route.usada = d.toISOString();
      s.setRouteOrder(s.state.route.stops);
      return ids;
    }""", names)
    app.page.wait_for_timeout(400)
    app.page.reload()
    app.page.wait_for_selector('.past-route', timeout=15000)
    app.page.wait_for_timeout(500)
    title = app.page.inner_text('.past-route h2')
    check(title == '¿A quién visitaste ayer?', 'al abrir pregunta por la ruta de ayer')
    rows = app.page.locator('.past-row')
    check(rows.count() == 3, 'solo pregunta por los 3 que no se apuntaron')
    rows.nth(0).click()
    rows.nth(2).click()
    app.page.wait_for_timeout(200)
    app.shot('80-ayer-pregunta')
    check('Apuntar 2 visitas' in app.page.inner_text('.past-route'), 'el botón dice cuántas apunta')
    app.click_text('Apuntar 2 visitas')
    app.page.wait_for_selector('text=¿Lo dejo en la ruta para hoy?', timeout=4000)
    app.shot('81-ayer-faltan')
    app.click_text('Sí, déjalo en la ruta')
    app.page.wait_for_timeout(500)
    st = app.state()
    def visits(i):
        return [v for v in st['clients'][i].get('visitas', []) if not v.get('borrada')]
    check(len(visits(ids[0])) == 1 and len(visits(ids[2])) == 1 and len(visits(ids[1])) == 0, 'apunta la visita a los marcados y no al que faltó')
    fecha = visits(ids[0])[0]['fecha']
    yday = app.page.evaluate("(f) => { const d = new Date(f); const y = new Date(); y.setDate(y.getDate() - 1); return d.toDateString() === y.toDateString() && d.getHours() === 12; }", fecha)
    check(yday, 'la visita queda con la fecha de ayer')
    check(st['route']['stops'] == [ids[1]] and not st['route'].get('usada'), 'el que faltó sigue en la ruta para hoy')
    app.page.reload()
    app.page.wait_for_timeout(3500)
    check(app.page.locator('.past-route').count() == 0, 'no vuelve a preguntar')
    app.close()


def scenario_history(pw):
    print('Escenario: historial de cambios y volver atrás')
    GH.update({'file': None, 'sha': None, 'n': 0, 'puts': 0, 'private': True, 'down': False, 'history': []})
    pc = App(pw, width=1366, height=820, mobile=False)
    pc.open('#/clientes')
    load_demo(pc)
    pc.page.goto(BASE + '#/sincronizar')
    pc.page.wait_for_selector('#sync-token')
    pc.page.fill('#sync-repo', 'papa/mapa-clientes-datos')
    pc.page.fill('#sync-token', GH['token'])
    pc.click_text('Activar la sincronización')
    pc.page.wait_for_selector('.qr svg', timeout=8000)
    wait_sync(pc)
    # Código de recuperación: recordatorio hasta que se guarde, copiar e imprimir
    check(pc.page.get_by_text('Falta guardar el código').count() == 1, 'recuerda que falta guardar el código de recuperación')
    pc.page.evaluate("() => { window.__printed = 0; window.print = () => { window.__printed++; }; }")
    pc.click_text('Imprimir una hoja con el código')
    pc.page.wait_for_timeout(300)
    check(pc.page.locator('#print-sheet.print-code svg').count() == 1 and pc.page.evaluate('() => window.__printed') == 1, 'imprime una hoja con el código y su QR')
    pc.page.locator('.modal button', has_text='Todavía no').click()
    pc.page.wait_for_timeout(300)
    pc.page.evaluate("() => window.dispatchEvent(new Event('afterprint'))")
    pc.page.goto(BASE + '#/mas')
    pc.page.wait_for_timeout(400)
    check(pc.page.get_by_text('Guardar el código de recuperación').count() == 1, 'en Más aparece pendiente guardar el código')
    pc.ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    pc.page.goto(BASE + '#/sincronizar')
    pc.page.wait_for_timeout(400)
    pc.click_text('Copiar el código')
    pc.page.wait_for_selector('.modal', timeout=3000)
    pc.page.locator('.modal button', has_text='Sí, ya está guardado').click()
    pc.page.wait_for_timeout(400)
    check(pc.page.get_by_text('Falta guardar el código').count() == 0, 'al guardarlo deja de recordarlo')
    copied = pc.page.evaluate('() => navigator.clipboard.readText()')
    check(copied.startswith('MISCLIENTES1:'), 'copia el código de recuperación')
    # Dos cambios, cada uno guardado en GitHub
    pc.page.evaluate("""async () => {
      const s = window.__app.store;
      const bar = Object.values(s.state.clients).find((c) => c.nombre === 'Gestoría Ruiz');
      s.updateClient ? s.updateClient(bar.id, { telefono: '699 000 111' }) : null;
    }""")
    has_update = pc.page.evaluate("() => typeof window.__app.store.updateClient === 'function'")
    check(has_update, 'la tienda tiene updateClient')
    wait_sync(pc)
    pc.page.evaluate("""() => {
      const s = window.__app.store;
      const bar = Object.values(s.state.clients).find((c) => c.nombre === 'Gestoría Ruiz');
      s.addNote(bar.id, 'Nota puesta sin querer');
      s.addClient({ nombre: 'Cliente de prueba', poblacion: 'Getafe' }, { lat: 40.3, lng: -3.73 });
    }""")
    wait_sync(pc)
    n_versions = len(GH['history'])
    check(n_versions >= 3, 'cada cambio queda como una versión en GitHub (%d)' % n_versions)
    check(all('(ordenador)' in x['message'] for x in GH['history']), 'cada versión dice desde qué aparato se guardó')
    pc.page.goto(BASE + '#/mas')
    pc.page.wait_for_timeout(300)
    pc.click_text('Historial de cambios')
    pc.page.wait_for_selector('.hist-item', timeout=8000)
    pc.page.wait_for_timeout(800)
    pc.shot('90-historial')
    txt = pc.page.inner_text('#panel')
    check('Así está ahora' in txt, 'marca la versión actual')
    check('Gestoría Ruiz' in txt and 'nota nueva' in txt and 'Cliente de prueba' in txt and 'cliente nuevo' in txt, 'dice qué cambió en cada versión')
    check('cambió teléfono' in txt, 'dice que cambió el teléfono')
    check('desde el ordenador' in txt, 'dice desde qué aparato')
    check(pc.page.get_by_text('Volver a como estaba aquí').count() >= 2, 'en el ordenador cada versión de antes tiene «Volver a como estaba aquí»')
    check('Volver atrás se hace en el ordenador' not in txt, 'en el ordenador no dice que se hace en el ordenador')
    # Volver a la versión de antes de la nota y el cliente nuevo
    pc.page.locator('.hist-item').nth(1).get_by_text('Volver a como estaba aquí').click()
    pc.page.wait_for_selector('.modal', timeout=3000)
    check('se puede deshacer' in pc.page.inner_text('.modal'), 'pregunta antes de volver atrás')
    pc.page.locator('.modal .btn-danger').click()
    pc.page.wait_for_timeout(2500)
    wait_sync(pc)
    st = pc.state()
    bar = next(c for c in st['clients'].values() if c['nombre'] == 'Gestoría Ruiz')
    nuevo = next(c for c in st['clients'].values() if c['nombre'] == 'Cliente de prueba')
    check(bar['telefono'] == '699 000 111', 'se queda el cambio de teléfono, que era de antes')
    check(all(n.get('borrada') for n in bar.get('notas', []) if n['texto'] == 'Nota puesta sin querer'), 'la nota puesta después se quita')
    check(bool(nuevo.get('borrado')), 'el cliente creado después va a la papelera')
    check(len(GH['history']) > n_versions, 'la vuelta atrás también queda en el historial')
    pc.page.wait_for_timeout(600)
    pc.shot('91-historial-vuelta')
    # En el móvil el historial solo se mira: volver atrás cambia los datos de todos los aparatos
    url = pc.page.evaluate('() => window.__app.sync.pairingUrl()')
    movil = App(pw)
    movil.open('#/mapa')
    movil.page.goto(url)
    movil.page.get_by_role('button', name='Sí, enlazar').click()
    movil.page.wait_for_selector('h2:has-text("Listo")', timeout=8000)
    wait_sync(movil)
    movil.page.goto(BASE + '#/mas')
    movil.page.wait_for_timeout(400)
    item = movil.page.locator('#panel .menu-item', has_text='Historial de cambios')
    sub = item.locator('.s').inner_text()
    check(sub == 'Cada cambio queda guardado: mira qué cambió.' and 'vuelve atrás' not in sub, 'en el móvil, Ajustes no invita a volver atrás: ' + sub)
    item.click()
    movil.page.wait_for_selector('.hist-item', timeout=8000)
    movil.page.wait_for_timeout(1200)
    mtxt = movil.page.inner_text('#panel')
    check(movil.page.locator('.hist-item').count() >= 3 and 'Así está ahora' in mtxt, 'el móvil ve las versiones')
    check(movil.page.get_by_text('Volver a como estaba aquí').count() == 0, 'el móvil no tiene «Volver a como estaba aquí»')
    check('Volver atrás se hace en el ordenador.' in mtxt and 'volver a cualquier versión' not in mtxt, 'y dice «Volver atrás se hace en el ordenador.»')
    movil.shot('92-historial-movil')
    check(not movil.errors, 'sin errores en consola: ' + '; '.join(movil.errors))
    movil.close()
    pc.close()


# Inventado, con la forma de su Excel del territorio: dos filas vacías arriba, columna A sin
# título con su numeración, títulos en inglés, «Reference Field 1» vacía y el título de la
# columna de notas que es una frase larga
NOTA_TIT = 'Nada: pero creo que es perro de presa y mejor no entrar sin avisar al dueño antes'
EXCEL_TERR = [
    [], [],
    [None, 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', NOTA_TIT],
    [1, 'Bar Luis', 'Calle Sol 4', 'Getafe', '28901', '916000002', None, '600000002', 'Abre tarde, llamar antes de ir porque cierra a mediodía y el dueño no siempre está'],
    [2, 'Ferretería Ana', 'Calle Luna 7', 'Leganés', '28911', '916000001', None, None, 'Cliente de toda la vida, pide siempre lo mismo cada mes y no hace falta insistir'],
    [3, 'Taller Paco', 'Avenida de Europa 10', 'Fuenlabrada', '28940', None, None, '611111111\n(solo mañanas)', 'Mejor por la mañana, siempre pregunta por el encargado y paga al contado en el momento'],
    [4, 'Papelería Sol', 'Calle Madrid 3', 'Getafe', '28901', '916000004', None, 'NO MADRID', 'Tienen dos máquinas en planta baja y una en la primera planta, la mejor es la nueva'],
    [5, 'Óptica Ávila', 'Plaza de Cervantes 2', 'Alcalá de Henares', '28801', '918000005', None, '918000006', 'Muy amable, pide siempre factura electrónica y llama él cuando necesita tóner'],
    [6, 'Zapatería Ñandú', 'Calle Toledo 8', 'GETAFE', '28902', None, None, '622222222', 'Local cerrado en agosto, volver en septiembre para hablar con el gerente y la contable'],
]


def scenario_table(pw):
    print('Escenario: la tabla del ordenador como su Excel')
    # (la del móvil, de solo mirar, está en el escenario «tabla-movil»)

    x = os.path.join(OUT, 'territorio_tabla.xlsx')
    make_excel(x, EXCEL_TERR)
    app = App(pw, width=1366, height=820, mobile=False)
    app.open()
    do_import(app, x)
    check(len(app.state()['clients']) == 6, 'sube los 6 clientes del Excel con la forma del suyo')
    wait_geocoding(app)
    st = app.state()
    cols = {c['title']: c['id'] for c in st['hoja']['cols']}
    ids = {c['nombre']: c['id'] for c in st['clients'].values()}
    app.page.evaluate("(id) => window.__app.store.addNote(id, 'Quiere el catálogo')", ids['Bar Luis'])
    page = app.page

    def rows():
        return page.locator('table.grid-table tbody tr').count()

    def cell(name, title):
        return page.locator(f'table.grid-table tr[data-id="{ids[name]}"] td[data-col="{cols[title]}"]')

    def th(title):
        return page.locator(f'table.grid-table thead th[data-col="{cols[title]}"]')

    def client(name):
        return app.state()['clients'][ids[name]]

    def edit(name, title, text, key='Enter'):
        cell(name, title).click()
        ed = page.locator('.cell-editor')
        ed.wait_for()
        ed.fill(text)
        ed.press(key)
        page.wait_for_timeout(300)

    def names():
        return page.eval_on_selector_all('table.grid-table tbody tr', '''(trs, id) => trs.map((tr) =>
          tr.querySelector(`td[data-col="${id}"]`).innerText)''', cols['Account Name'])

    page.goto(BASE + '#/tabla')
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(400)
    titles = page.eval_on_selector_all('table.grid-table thead th[data-col]', 'els => els.map((e) => e.dataset.title)')
    check(titles == ['', 'Account Name', 'Primary Address Line 1', 'Primary City', 'CP', 'Phone Number', 'Reference Field 1', 'TELÉFONO', 'Observaciones'],
          'sus columnas con sus títulos y en su orden, y la de notas (su título era una frase) como «Observaciones»: ' + repr(titles))
    first = page.locator('table.grid-table thead th[data-col]').first
    check(first.locator('.th-title').inner_text().strip() == '#' and first.locator('.th-filter').get_attribute('aria-label') == 'Filtrar «#»', 'la columna sin título se llama «#» en la cabecera y en los menús')
    check(rows() == 6, 'una fila por cliente')
    head = page.inner_text('#panel .view-header')
    check(page.inner_text('#panel .view-header h1') == 'Tabla' and all(w in head for w in ('Añadir cliente', 'Descargar Excel', 'Cargar Excel'))
          and 'Cargar un Excel' not in head, 'arriba: «Tabla», «Añadir cliente», «Descargar Excel» y «Cargar Excel»')
    check(names() == ['Bar Luis', 'Ferretería Ana', 'Taller Paco', 'Papelería Sol', 'Óptica Ávila', 'Zapatería Ñandú'], 'en el orden de su Excel')
    check(cell('Bar Luis', 'Observaciones').inner_text().endswith('está. Quiere el catálogo'), 'la nota del móvil sale en su columna de notas, sin fecha')
    look = page.evaluate('''() => {
      const lum = (c) => { const m = c.match(/\\d+(\\.\\d+)?/g).map(Number); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
      const th = document.querySelector('table.grid-table thead th[data-col]');
      const td = document.querySelector('table.grid-table tbody tr td[data-col]');
      const s = getComputedStyle(td);
      return { head: lum(getComputedStyle(th).backgroundColor), row: lum(s.backgroundColor), text: lum(getComputedStyle(th).color),
               v: parseFloat(s.borderRightWidth), h: parseFloat(s.borderBottomWidth), sticky: getComputedStyle(th).position };
    }''')
    check(look['row'] > 235 and look['head'] < look['row'] - 12 and look['text'] < 90, 'tabla clara: títulos más oscuros que las filas y con letra oscura ' + repr(look))
    check(look['v'] >= 1 and look['h'] >= 1 and look['sticky'] == 'sticky', 'líneas verticales y horizontales y títulos fijos arriba')
    app.shot('70-tabla')

    # «Editar contacto» y «Añadir»: sin Persona de contacto, Correo ni Código si su Excel no los tiene
    # y el cliente no tiene nada escrito en ellos; con un correo ya escrito, el correo sí sale
    def campos():
        return [page.locator('#f-' + k).count() for k in ('contacto', 'email', 'codigo')]
    page.goto(BASE + f'#/cliente/{ids["Bar Luis"]}/editar')
    page.wait_for_selector('#f-nombre')
    check(campos() == [0, 0, 0] and page.locator('#f-telefono').count() == 1 and page.locator('#f-observaciones').count() == 1, 'Editar contacto sin Persona de contacto, Correo ni Código (su Excel no los tiene)')
    page.goto(BASE + '#/nuevo')
    page.wait_for_selector('#f-nombre')
    check(campos() == [0, 0, 0], 'Añadir tampoco los enseña')
    page.evaluate("(id) => window.__app.store.updateClient(id, { email: 'luis@example.com' })", ids['Bar Luis'])
    page.goto(BASE + f'#/cliente/{ids["Bar Luis"]}/editar')
    page.wait_for_selector('#f-nombre')
    check(campos() == [0, 1, 0] and page.input_value('#f-email') == 'luis@example.com', 'con un correo ya escrito, el correo sí sale (no se esconde nada)')
    page.evaluate("(id) => window.__app.store.updateClient(id, { email: '' })", ids['Bar Luis'])
    page.goto(BASE + '#/tabla')
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(300)

    # Escribir en la celda de notas (la nota del móvil sigue siendo nota) y en otra columna
    edit('Bar Luis', 'Observaciones', 'Abre tarde, llamar antes de ir. Cierra en agosto. Quiere el catálogo')
    c = client('Bar Luis')
    check(c['observaciones'] == 'Abre tarde, llamar antes de ir. Cierra en agosto', 'la celda de notas guarda su texto: ' + c['observaciones'])
    check([n['texto'] for n in c['notas'] if not n.get('borrada')] == ['Quiere el catálogo'], 'y la nota del móvil no se duplica ni se pierde')
    check(cell('Bar Luis', 'Observaciones').inner_text() == 'Abre tarde, llamar antes de ir. Cierra en agosto. Quiere el catálogo', 'la celda enseña lo escrito')
    edit('Bar Luis', 'Reference Field 1', 'Ruta 3', key='Tab')
    check(client('Bar Luis')['extra'].get('Reference Field 1') == 'Ruta 3', 'escribe en una columna propia')
    ed_col = page.evaluate("() => { const e = document.querySelector('.cell-editor'); return e && e.closest('td').dataset.col; }")
    check(ed_col == cols['TELÉFONO'], 'Tab pasa a la celda de la derecha')
    page.locator('.cell-editor').fill('999')
    page.locator('.cell-editor').press('Escape')
    page.wait_for_timeout(200)
    check(page.locator('.cell-editor').count() == 0 and client('Bar Luis')['telefono'] == '600000002', 'Esc deja la celda como estaba')
    # Cerrar la pestaña con una celda abierta (sin salir de ella): lo escrito se guarda en el aparato
    cell('Ferretería Ana', 'Reference Field 1').click()
    page.locator('.cell-editor').wait_for()
    page.locator('.cell-editor').fill('Ruta 7')
    page.evaluate("() => window.dispatchEvent(new PageTransitionEvent('pagehide'))")
    page.wait_for_timeout(400)
    saved = page.evaluate('''(id) => new Promise((ok) => { const r = indexedDB.open('mis-clientes'); r.onsuccess = () => {
      const g = r.result.transaction('kv').objectStore('kv').get('state');
      g.onsuccess = () => ok((((g.result || {}).clients || {})[id] || {}).extra || {}); }; })''', ids['Ferretería Ana'])
    check(page.locator('.cell-editor').count() == 0 and saved.get('Reference Field 1') == 'Ruta 7',
          'al cerrar la pestaña con la celda abierta, lo escrito queda guardado: ' + repr(saved))

    # Celda con salto de línea (Alt+Intro en su Excel): pasar por ella sin escribir no la cambia
    paco = client('Taller Paco')
    check(paco['telefono'] == '611111111\n(solo mañanas)', 'el salto de línea de su celda se guarda tal cual')
    cell('Taller Paco', 'Reference Field 1').click()
    page.locator('.cell-editor').wait_for()
    page.keyboard.press('Tab')
    page.wait_for_timeout(200)
    ed = page.evaluate("() => { const e = document.querySelector('.cell-editor'); return e && [e.tagName, e.closest('td').dataset.col, e.value]; }")
    check(ed == ['TEXTAREA', cols['TELÉFONO'], '611111111\n(solo mañanas)'], 'una celda con salto de línea se abre en caja grande y entera: ' + repr(ed))
    page.keyboard.press('Tab')
    page.wait_for_timeout(200)
    page.keyboard.press('Escape')
    page.wait_for_timeout(300)
    p2 = client('Taller Paco')
    check(p2['telefono'] == paco['telefono'] and (p2.get('mod') or {}).get('telefono') == (paco.get('mod') or {}).get('telefono'),
          'pasar por ella con Tab no la cambia: ' + repr(p2['telefono']))

    # Ordenar al pulsar el título: Á con la A, Ó con la O y Ñ después de la N
    th('Account Name').locator('.th-title').click()
    page.wait_for_timeout(200)
    check(names() == ['Bar Luis', 'Ferretería Ana', 'Óptica Ávila', 'Papelería Sol', 'Taller Paco', 'Zapatería Ñandú'], 'ordena de la A a la Z')
    check('▲' in th('Account Name').inner_text(), 'marca ▲')
    th('Account Name').locator('.th-title').click()
    page.wait_for_timeout(200)
    check(names()[0] == 'Zapatería Ñandú' and '▼' in th('Account Name').inner_text(), 'y al revés con ▼')
    th('Account Name').locator('.th-title').click()
    page.wait_for_timeout(200)
    check(names()[0] == 'Bar Luis' and names()[2] == 'Taller Paco', 'la tercera vez vuelve a su orden')

    # Filtro con el embudo, como el autofiltro de Excel
    th('Phone Number').locator('.th-filter').click()
    pop = page.locator('.tbl-pop')
    pop.wait_for()
    opts = pop.locator('label.opt:not(.all) .lbl').all_inner_texts()
    check(opts[-1] == '(Vacías)', 'el filtro ofrece «(Vacías)» al final: ' + repr(opts))
    pop.get_by_role('button', name='Cancelar').click()
    th('Primary City').locator('.th-filter').click()
    pop.wait_for()
    opts = pop.locator('label.opt:not(.all) .lbl').all_inner_texts()
    check(opts == ['Alcalá de Henares', 'Fuenlabrada', 'Getafe', 'Leganés'], 'valores distintos ordenados, Getafe y GETAFE juntos: ' + repr(opts))
    pop.locator('label.opt.all input').uncheck()
    pop.locator('label.opt:not(.all)', has_text='Getafe').locator('input').check()
    app.shot('71-tabla-filtro')
    pop.get_by_role('button', name='Aceptar').click()
    page.wait_for_timeout(300)
    check(rows() == 3, 'filtra por población: 3 filas de Getafe')
    check(th('Primary City').locator('.th-filter.on').count() == 1, 'el embudo se marca cuando hay filtro')
    check('3 de 6 clientes' in page.inner_text('.tbl-bar'), 'la barra de abajo dice cuántos se ven')
    app.shot('72-tabla-filtrada')
    th('Primary City').locator('.th-filter').click()
    pop.wait_for()
    pop.locator('label.opt.all input').check()
    pop.get_by_role('button', name='Aceptar').click()
    page.wait_for_timeout(300)
    check(rows() == 6 and th('Primary City').locator('.th-filter.on').count() == 0, 'con «Seleccionar todo» vuelven todas')

    # Columna nueva «Zona»: escribir, renombrar a «Área» y quitarla
    th('Account Name').locator('.th-more').click()
    check(page.locator('.tbl-pop button', has_text='Quitar la columna').count() == 0, 'la columna del nombre no se puede quitar')
    page.keyboard.press('Escape')
    th('Primary City').locator('.th-more').click()
    page.locator('.tbl-pop button', has_text='Añadir columna a la derecha').click()
    page.locator('.modal input').fill('Zona')
    page.locator('.modal .btn-primary').click()
    page.wait_for_timeout(300)
    hoja = app.state()['hoja']['cols']
    i = [c['title'] for c in hoja].index('Zona')
    check(hoja[i - 1]['title'] == 'Primary City', 'añade «Zona» a la derecha de la población')
    cols['Zona'] = hoja[i]['id']
    edit('Bar Luis', 'Zona', 'Sur')
    check(client('Bar Luis')['extra'].get(cols['Zona']) == 'Sur', 'escribe en la columna nueva')
    th('Zona').locator('.th-more').click()
    page.locator('.tbl-pop button', has_text='Cambiar el nombre').click()
    page.locator('.modal input').fill('Área')
    page.locator('.modal .btn-primary').click()
    page.wait_for_timeout(300)
    check(th('Zona').get_attribute('data-title') == 'Área' and client('Bar Luis')['extra'].get(cols['Zona']) == 'Sur', 'renombrada a «Área» sin perder lo escrito')
    app.shot('73-tabla-columna-nueva')

    # Vaciar el nombre: no se guarda y se avisa
    edit('Taller Paco', 'Account Name', '')
    check('nombre' in toast_text(app), 'avisa de que el nombre no puede quedar vacío: ' + toast_text(app))
    check(client('Taller Paco')['nombre'] == 'Taller Paco' and cell('Taller Paco', 'Account Name').inner_text() == 'Taller Paco', 'y el nombre sigue')
    edit('Ferretería Ana', 'Phone Number', '')
    check(client('Ferretería Ana')['telefono2'] == '' and cell('Ferretería Ana', 'Phone Number').inner_text() == '', 'vaciar otra celda la deja vacía')

    # La ficha enseña lo escrito en la tabla
    page.locator(f'tr[data-id="{ids["Bar Luis"]}"] button.row-open').click()
    page.wait_for_timeout(600)
    check('#/cliente/' + ids['Bar Luis'] in page.url, 'el botón del principio de la fila abre la ficha')
    ficha = page.inner_text('#panel')
    check('Cierra en agosto' in ficha and 'Quiere el catálogo' in ficha, 'la ficha enseña la nota')
    check('Ruta 3' in ficha and 'Área' in ficha and 'Sur' in ficha, 'y los valores con el título de su columna')
    app.shot('74-ficha-desde-tabla')
    # La misma ficha en el móvil: el título actual («Área»), no la clave interna, y sin «Última visita»
    app.page.set_viewport_size({'width': 412, 'height': 880})
    page.wait_for_timeout(500)
    fm = page.inner_text('#app') if page.locator('#app').count() else page.inner_text('body')
    check('Área' in fm and 'Sur' in fm and cols['Zona'] not in fm and 'Última visita' not in fm, 'en el móvil la ficha muestra «Área» con su valor')
    page.evaluate("document.querySelectorAll('.section-title').forEach(e => { if (e.textContent === 'Datos') e.scrollIntoView(); })")
    page.wait_for_timeout(200)
    app.shot('74b-ficha-movil')
    app.page.set_viewport_size({'width': 1366, 'height': 820})
    page.wait_for_timeout(500)
    page.go_back()
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(300)

    th('Zona').locator('.th-more').click()
    page.locator('.tbl-pop button', has_text='Quitar la columna').click()
    page.wait_for_timeout(300)
    check('¿Quitar la columna «Área»?' in page.inner_text('#modal-root'), 'pregunta antes de quitar la columna')
    check('(1 cliente)' in page.inner_text('#modal-root'), 'y dice cuántos clientes tienen algo escrito en ella')
    page.locator('.modal .btn-danger').click()
    page.wait_for_timeout(300)
    check(th('Zona').count() == 0 and not any(c['id'] == cols['Zona'] for c in app.state()['hoja']['cols']), 'quita la columna')
    check(cols['Zona'] not in (client('Bar Luis').get('extra') or {}), 'y lo escrito en ella')

    # Añadir cliente: fila nueva arriba con el nombre para escribir
    page.locator('#panel .view-header button', has_text='Añadir cliente').click()
    page.wait_for_timeout(300)
    ed = page.locator('.cell-editor')
    check(ed.count() == 1 and ed.input_value() == 'Cliente nuevo', 'fila nueva con el nombre para escribir')
    ed.fill('Bodega Nueva')
    ed.press('Enter')
    page.wait_for_timeout(300)
    check(names()[0] == 'Bodega Nueva' and any(c['nombre'] == 'Bodega Nueva' for c in app.state()['clients'].values()), 'el cliente nuevo queda arriba')

    # Varias filas: ver en el mapa y volver con la selección
    for n in ('Bar Luis', 'Taller Paco'):
        page.locator(f'tr[data-id="{ids[n]}"] td.sel input').check()
    tools = page.locator('.tbl-tools')
    check(tools.locator('button', has_text='Borrar 2').count() == 1 and tools.locator('button', has_text='Ver en el mapa').count() == 1, 'con 2 elegidas: «Borrar 2» y «Ver en el mapa»')
    app.shot('75-tabla-seleccion')
    tools.locator('button', has_text='Ver en el mapa').click()
    page.wait_for_timeout(1200)
    check('#/mapa' in page.url, 'va al mapa')
    check('Viendo 2 clientes de la tabla' in page.inner_text('.map-tabla-bar'), 'barra arriba «Viendo 2 clientes de la tabla»')
    pins = page.locator('#map .leaflet-marker-icon.pin-face').count()
    check(pins == 2, 'el mapa enseña solo esos 2: %d pines' % pins)
    app.shot('76-mapa-seleccion')
    page.locator('.map-tabla-bar button', has_text='Volver a la tabla').click()
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(400)
    check('#/tabla' in page.url, 'vuelve a la tabla')
    marked = page.eval_on_selector_all('tbody td.sel input:checked', 'els => els.map((e) => e.closest("tr").dataset.id)')
    check(sorted(marked) == sorted([ids['Bar Luis'], ids['Taller Paco']]), 'con la selección intacta')

    # Con un filtro que esconde uno de los elegidos: se dice cuántos no se ven
    th('Primary City').locator('.th-filter').click()
    pop.wait_for()
    pop.locator('label.opt.all input').uncheck()
    pop.locator('label.opt:not(.all)', has_text='Getafe').locator('input').check()
    pop.get_by_role('button', name='Aceptar').click()
    page.wait_for_timeout(300)
    check('2 seleccionados (1 no se ve por el filtro)' in tools.inner_text(), 'la barra dice que 1 elegido no se ve por el filtro: ' + tools.inner_text())
    app.shot('75b-tabla-seleccion-escondida')

    # Borrar 2 con confirmación: a la papelera (también el que no se ve, nombrado en el aviso)
    tools.locator('button', has_text='Borrar 2').click()
    page.wait_for_timeout(300)
    modal = page.inner_text('#modal-root')
    check('¿Borrar 2 clientes?' in modal, 'pregunta antes de borrar')
    check('Bar Luis' in modal and 'no se ve por el filtro: Taller Paco' in modal, 'el aviso nombra también el que no se ve: ' + modal.replace('\n', ' | '))
    check('Irán a la papelera. Los tienes en Ajustes, Papelera.' in modal and 'No, cancelar' in modal, 'y dice dónde recuperarlos, como al borrar uno')
    page.locator('.modal .btn-danger').click()
    page.wait_for_timeout(400)
    check(client('Bar Luis').get('borrado') and client('Taller Paco').get('borrado'), 'los 2 van a la papelera')
    check(tools.locator('button', has_text='Borrar').count() == 0, 'se quita la selección')
    th('Primary City').locator('.th-filter').click()
    pop.wait_for()
    pop.locator('label.opt.all input').check()
    pop.get_by_role('button', name='Aceptar').click()
    page.wait_for_timeout(300)
    check(rows() == 5, 'y salen de la tabla')

    # Barra de abajo: siempre a la vista, mueve la tabla a los lados y cambia el tamaño
    box = page.locator('.tbl-bar').bounding_box()
    check(box and abs(box['y'] + box['height'] - 820) <= 2, 'la barra está fija abajo del todo')
    lefts = '''(ids) => ids.map((id) => Math.round(document.querySelector(`tbody tr td[data-col="${id}"]`).getBoundingClientRect().left))'''
    frozen = [cols[''], cols['Account Name']]
    before = page.evaluate(lefts, frozen)
    page.evaluate("() => { document.querySelector('.tbl-bar .hbar').scrollLeft = 400; }")
    page.wait_for_timeout(300)
    sl = page.evaluate("() => document.querySelector('.tbl-scroll').scrollLeft")
    check(sl > 100, 'la barra de abajo desplaza la tabla a los lados (%d)' % sl)
    after = page.evaluate(lefts, frozen)
    check(after == before, 'su columna de números y el nombre se quedan fijos a la izquierda: %r → %r' % (before, after))
    app.shot('77a-tabla-a-un-lado')
    page.evaluate("() => { document.querySelector('.tbl-scroll').scrollLeft = 0; }")
    page.wait_for_timeout(300)
    check(page.evaluate("() => document.querySelector('.tbl-bar .hbar').scrollLeft") == 0, 'y sigue a la tabla')
    h0 = cell('Ferretería Ana', 'Account Name').bounding_box()['height']
    page.locator('.tbl-bar button[aria-label="Acercar"]').click()
    page.locator('.tbl-bar button[aria-label="Acercar"]').click()
    page.wait_for_timeout(300)
    h1 = cell('Ferretería Ana', 'Account Name').bounding_box()['height']
    check('120 %' in page.inner_text('.tbl-bar') and h1 > h0 * 1.1, 'el zoom agranda la tabla (%.0f → %.0f)' % (h0, h1))
    app.shot('77-tabla-zoom')
    page.wait_for_timeout(400)
    check(app.state()['settings'].get('tablaZoom') == 120, 'se recuerda en este aparato')
    page.reload()
    page.wait_for_selector('table.grid-table tbody tr')
    page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
    page.wait_for_timeout(400)
    check('120 %' in page.inner_text('.tbl-bar'), 'al volver a abrir sigue a 120 %')
    page.locator('.tbl-bar input[type="range"]').fill('50')
    page.wait_for_timeout(300)
    h2 = cell('Ferretería Ana', 'Account Name').bounding_box()['height']
    check('50 %' in page.inner_text('.tbl-bar') and h2 < h0, 'el deslizador también: 50 %')
    check(page.locator('.tbl-bar button[aria-label="Alejar"]').is_disabled(), 'no baja de 50 %')
    page.locator('.tbl-bar input[type="range"]').fill('100')
    page.wait_for_timeout(200)

    # Títulos fijos al bajar con muchas filas
    page.evaluate("() => { for (let i = 0; i < 30; i++) window.__app.store.addClient({ nombre: 'Relleno ' + i }); }")
    page.wait_for_timeout(500)
    page.evaluate("() => { document.querySelector('.tbl-scroll').scrollTop = 600; }")
    page.wait_for_timeout(300)
    top = page.evaluate("""() => document.querySelector('table.grid-table thead th[data-col]').getBoundingClientRect().top
      - document.querySelector('.tbl-scroll').getBoundingClientRect().top""")
    check(abs(top) <= 1, 'la fila de títulos se queda arriba al bajar')
    app.shot('78-tabla-abajo')
    # Una instalación de antes: la columna de notas aún se llama como la frase. Al arrancar pasa a
    # «Observaciones» con su id de siempre, una sola vez (si luego él le pone la frase, se queda)
    def old_install():
        page.evaluate("""async () => { const s = window.__app.store;
          s.setSheet({ ...s.state.hoja, cols: s.state.hoja.cols.map((c) => c.key === 'observaciones' ? { ...c, title: c.id } : c) });
          await s.flush(); }""")
    def notes_col():
        return next(c for c in app.state()['hoja']['cols'] if c['key'] == 'observaciones')
    old_install()
    page.evaluate("() => window.__app.store.kvSet('migracion-observaciones', null)")
    mod0 = app.state()['hoja']['mod']
    reopen(app, '#/tabla')
    page.wait_for_timeout(600)
    n = notes_col()
    check(n['title'] == 'Observaciones' and n['id'] == NOTA_TIT and app.state()['hoja']['mod'] > mod0,
          'instalación de antes: al arrancar la columna de notas pasa a «Observaciones», con su id de siempre y guardada para el otro aparato')
    check(page.locator(f'table.grid-table thead th[data-col="{cols["Observaciones"]}"]').get_attribute('data-title') == 'Observaciones', 'y la tabla la enseña así')
    old_install()
    reopen(app, '#/tabla')
    page.wait_for_timeout(600)
    check(notes_col()['title'] == NOTA_TIT, 'el arreglo se hace una sola vez')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def pc_data(pw, rows, name):
    """Un ordenador sube ese Excel (inventado) y devuelve sus clientes y su hoja, ya en el mapa,
    para dárselos al móvil como si llegaran por la sincronización."""
    x = os.path.join(OUT, name + '.xlsx')
    make_excel(x, rows)
    pc = App(pw, width=1366, height=820, mobile=False)
    pc.open()
    do_import(pc, x)
    wait_geocoding(pc)
    data = pc.page.evaluate('() => JSON.parse(JSON.stringify({ clients: window.__app.state.clients, hoja: window.__app.state.hoja }))')
    pc.close()
    return data


def scenario_table_phone(pw):
    print('Escenario: en el móvil, «Por revisar» y «Sin ubicar» siempre y la tabla, solo para mirar')
    data = pc_data(pw, EXCEL_TERR, 'territorio_movil')
    ids = {c['nombre']: c['id'] for c in data['clients'].values()}
    cols = {c['title']: c['id'] for c in data['hoja']['cols']}
    # Un dato que el Excel trae distinto y se dejó para más tarde
    data['clients'][ids['Bar Luis']]['revisar'] = {'fecha': '2026-12-10T10:00:00.000Z', 'cambios': [{'field': 'telefono', 'label': 'TELÉFONO', 'despues': '699999999'}], 'coords': None}

    app = App(pw)
    page = app.page
    app.open('#/clientes')
    no_greeting(app)
    rev = page.locator('.list-tools .chip.review')
    bad = page.locator('.list-tools .chip.alert')
    check(rev.is_visible() and rev.inner_text().strip() == 'Por revisar (0)' and 'zero' in rev.get_attribute('class'),
          'en el móvil sale «Por revisar (0)», tranquilo')
    check(bad.is_visible() and bad.inner_text().strip() == 'Sin ubicar (0)' and 'zero' in bad.get_attribute('class'), 'y «Sin ubicar (0)», también tranquilo')
    tabla = page.locator('.list-tools .list-meta .table-chip')
    check(tabla.is_visible() and tabla.inner_text().strip() == 'Tabla', '«Tabla» también en el móvil, en la línea de cuántos hay')
    page.evaluate('(d) => window.__app.store.replaceClients(d.clients, d.hoja)', data)
    page.wait_for_timeout(500)
    check(rev.inner_text().strip() == 'Por revisar (1)' and 'zero' not in rev.get_attribute('class'), 'con uno pendiente: «Por revisar (1)»')
    meta = rect(app, '.list-tools .list-meta')
    t = rect(app, '.list-tools .list-meta .table-chip')
    check(t['r'] <= meta['r'] + 1 and t['l'] > meta['l'] + 60 and t['b'] - t['t'] >= 36, '«Tabla» a la derecha de «6 clientes», fácil de tocar: %s' % t)
    app.shot('120-movil-clientes-botones')
    before = json.dumps(app.state()['clients'], sort_keys=True)

    # ----- Por revisar: se mira, se decide en el ordenador -----
    rev.click()
    page.wait_for_timeout(500)
    check(page.url.endswith('#/revisar'), '«Por revisar» abre su pantalla en el móvil')
    card = page.locator('.conflict-card')
    check(card.count() == 1 and 'Bar Luis' in card.inner_text(), 'la tarjeta del dato pendiente')
    check(card.locator('.val.nuevo .v').inner_text() == '699999999' and card.locator('.val.antiguo .v').inner_text() == '600000002', 'con «Nuevo» y «Antiguo», como en el ordenador')
    note = page.locator('#panel .decide-pc')
    check(note.inner_text().strip() == 'Esto se decide en el ordenador.', 'la línea «Esto se decide en el ordenador.»')
    check(rect(app, '#panel .decide-pc')['b'] <= rect(app, '.conflict-card')['t'], 'arriba, antes de las tarjetas')
    buttons = page.eval_on_selector_all('#panel .view-body button', 'els => els.map((e) => e.innerText.trim())')
    check(not [b for b in buttons if any(w in b for w in ('Con el nuevo', 'Con el antiguo', 'Decidir', 'Deshacer'))] and card.locator('.choices').count() == 0,
          'sin botones para decidir ni deshacer: %r' % buttons)
    check('¿Con cuál me quedo?' not in page.inner_text('#panel'), 'y sin preguntar «¿Con cuál me quedo?»')
    app.shot('121-movil-por-revisar')
    page.locator('#panel .view-header button[aria-label="Volver"]').click()
    page.wait_for_timeout(500)

    # ----- La tabla, solo para mirar -----
    tabla.click()
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(500)
    check(page.url.endswith('#/tabla') and page.locator('table.grid-table tbody tr').count() == 6, '«Tabla» abre la tabla en el móvil, con los 6')
    head = page.inner_text('#panel .view-header')
    check(page.locator('#panel .view-header .btn:not([aria-label="Volver"])').count() == 0
          and not any(w in head for w in ('Añadir cliente', 'Descargar Excel', 'Cargar')), 'arriba, sin «Añadir cliente», «Descargar Excel» ni «Cargar un Excel»')
    check(page.locator('.th-more').count() == 0 and page.locator('.th-filter').count() == 9, 'en los títulos, el embudo del filtro y sin el menú de columna')
    add = page.locator('.tbl-add .fab-add')
    check(add.is_visible() and page.locator('.fab-add:visible').count() == 1, 'para añadir, el botón «Añadir» de siempre, abajo a la derecha')
    check(page.locator('#tabs').is_visible() and page.locator('#tabs .tab[aria-current="page"]').inner_text().strip() == 'Clientes', 'con la barra de abajo en «Clientes»')
    bar = rect(app, '.tbl-bar')
    a = rect(app, '.tbl-add .fab-add')
    tabs = rect(app, '#tabs')
    check(a['b'] <= bar['t'] and bar['b'] <= tabs['t'] + 1 and bar['l'] >= 0 and bar['r'] <= 412, '«Añadir» queda encima de la barra de abajo de la tabla: %s %s' % (a, bar))
    zb = page.eval_on_selector_all('.tbl-bar .zoom-btn', 'els => els.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.right]; })')
    check(all(w >= 40 and hh >= 40 and r <= 412 for w, hh, r in zb), 'el zoom con − y + que se tocan bien con el dedo y caben: %s' % zb)
    app.shot('122-movil-tabla')

    # Escribir: no se abre ninguna celda y nada cambia (ni tecleando ni pegando)
    cell = page.locator(f'table.grid-table tr[data-id="{ids["Ferretería Ana"]}"] td[data-col="{cols["Reference Field 1"]}"]')
    cell.click()
    page.wait_for_timeout(300)
    check(page.locator('.cell-editor').count() == 0, 'tocar una celda no la abre para escribir')
    check('Editar contacto' in toast_text(app), 'y dice cómo se cambia un dato: ' + toast_text(app))
    page.keyboard.type('Ruta 9')
    page.keyboard.press('Enter')
    page.keyboard.press('Tab')
    page.keyboard.type('xyz')
    page.evaluate("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'pegado');
      document.querySelector('table.grid-table tbody td[data-col]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }""")
    page.wait_for_timeout(400)
    check(page.locator('.cell-editor').count() == 0 and json.dumps(app.state()['clients'], sort_keys=True) == before, 'tecleando o pegando no cambia nada')

    # Buscar, ordenar y filtrar
    page.fill('.tbl-tools input[type="search"]', 'getafe')
    page.wait_for_timeout(500)
    check(page.locator('table.grid-table tbody tr').count() == 3, 'buscar: 3 de Getafe')
    page.fill('.tbl-tools input[type="search"]', '')
    page.wait_for_timeout(500)
    th = lambda title: page.locator(f'table.grid-table thead th[data-col="{cols[title]}"]')
    th('Account Name').locator('.th-title').click()
    page.wait_for_timeout(300)
    names = page.eval_on_selector_all('table.grid-table tbody tr', '(trs, id) => trs.map((tr) => tr.querySelector(`td[data-col="${id}"]`).innerText)', cols['Account Name'])
    check(names == ['Bar Luis', 'Ferretería Ana', 'Óptica Ávila', 'Papelería Sol', 'Taller Paco', 'Zapatería Ñandú'], 'ordenar de la A a la Z')
    th('Account Name').locator('.th-title').click()
    th('Account Name').locator('.th-title').click()
    page.wait_for_timeout(300)
    th('Primary City').locator('.th-filter').click()
    pop = page.locator('.tbl-pop')
    pop.wait_for()
    page.wait_for_timeout(200)
    check(pop.locator('.pop-item').count() == 0, 'el filtro solo filtra')
    check(page.evaluate('() => document.activeElement.tagName') != 'INPUT', 'sin poner el cursor en ninguna casilla (no sale el teclado)')
    pr = rect(app, '.tbl-pop')
    check(pr['l'] >= 0 and pr['r'] <= 412, 'y cabe en la pantalla: %s' % pr)
    pop.locator('label.opt.all input').uncheck()
    pop.locator('label.opt:not(.all)', has_text='Leganés').locator('input').check()
    pop.get_by_role('button', name='Aceptar').click()
    page.wait_for_timeout(400)
    check(page.locator('table.grid-table tbody tr').count() == 1 and '1 de 6 clientes' in page.inner_text('.tbl-bar'), 'filtrar por población')
    app.shot('123-movil-tabla-filtro')
    th('Primary City').locator('.th-filter').click()
    pop.wait_for()
    pop.locator('label.opt.all input').check()
    pop.get_by_role('button', name='Aceptar').click()
    page.wait_for_timeout(400)

    # A los lados: el nombre se queda fijo y deja ver las demás columnas
    page.evaluate("() => { document.querySelector('.tbl-scroll').scrollLeft = 0; }")
    page.wait_for_timeout(200)
    name_td = page.locator(f'table.grid-table tr[data-id="{ids["Bar Luis"]}"] td.name')
    open_td = page.locator(f'table.grid-table tr[data-id="{ids["Bar Luis"]}"] td.open')
    # En el móvil la barra de desplazamiento de verdad no se ve: la de abajo es una propia, que se arrastra
    check('own-hbar' in page.get_attribute('.tbl-bar', 'class') and page.locator('.tbl-bar .hbar-thumb').is_visible(),
          'abajo se ve la barra para ir a los lados (la propia, para el dedo)')
    tr = rect(app, '.tbl-bar .hbar-track')
    th0 = rect(app, '.tbl-bar .hbar-thumb')
    check(tr['b'] - tr['t'] >= 36 and th0['l'] <= tr['l'] + 1 and th0['r'] - th0['l'] >= 40, 'alta para el dedo, con la barrita al principio: %s %s' % (tr, th0))
    y = (tr['t'] + tr['b']) / 2
    page.mouse.move(th0['l'] + 10, y)
    page.mouse.down()
    page.mouse.move(th0['l'] + 90, y, steps=6)
    page.mouse.up()
    page.wait_for_timeout(300)
    sl = page.evaluate("() => document.querySelector('.tbl-scroll').scrollLeft")
    n1 = name_td.bounding_box()
    o1 = open_td.bounding_box()
    th1 = rect(app, '.tbl-bar .hbar-thumb')
    check(sl > 100 and abs(n1['x'] - (o1['x'] + o1['width'])) < 2 and th1['l'] > th0['l'] + 60,
          'arrastrándola, la tabla va a los lados (%d) y el nombre se queda fijo junto a la ficha' % sl)
    check(n1['x'] + n1['width'] <= 412 * 0.6, 'lo fijo a la izquierda (casilla, ficha y nombre) deja sitio: hasta %d px' % (n1['x'] + n1['width']))
    app.shot('124-movil-tabla-a-un-lado')
    page.evaluate("() => { document.querySelector('.tbl-scroll').scrollLeft = 0; }")
    page.wait_for_timeout(200)
    check(rect(app, '.tbl-bar .hbar-thumb')['l'] <= tr['l'] + 1, 'y la barrita sigue a la tabla')
    page.mouse.click(tr['r'] - 5, y)
    page.wait_for_timeout(300)
    at_end = page.evaluate("() => { const s = document.querySelector('.tbl-scroll'); return s.scrollWidth - s.clientWidth - s.scrollLeft; }")
    check(at_end < 2 and abs(name_td.bounding_box()['x'] - n1['x']) < 2, 'tocando al final de la barra, va al final (%d), con el nombre en su sitio' % at_end)
    page.evaluate("() => { document.querySelector('.tbl-scroll').scrollLeft = 0; }")
    page.wait_for_timeout(200)
    page.locator('.tbl-bar button[aria-label="Acercar"]').tap()
    page.wait_for_timeout(300)
    check('110 %' in page.inner_text('.tbl-bar'), 'el zoom con el dedo')
    page.locator('.tbl-bar button[aria-label="Alejar"]').tap()
    page.wait_for_timeout(300)

    # El nombre abre la ficha
    name_td.click()
    page.wait_for_timeout(600)
    check(page.url.endswith('#/cliente/' + ids['Bar Luis']), 'tocar el nombre abre su ficha')
    page.go_back()
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(400)

    # La última fila no queda debajo de «Añadir»
    page.evaluate('() => { const s = document.querySelector(".tbl-scroll"); s.scrollTop = s.scrollHeight; }')
    page.wait_for_timeout(300)
    last = page.locator('table.grid-table tbody tr').last.bounding_box()
    a = rect(app, '.tbl-add .fab-add')
    check(last['y'] + last['height'] <= a['t'], 'la última fila sube por encima de «Añadir»')
    page.evaluate('() => { document.querySelector(".tbl-scroll").scrollTop = 0; }')
    page.wait_for_timeout(200)

    # Elegir filas (tocando en su casilla) y verlas en el mapa
    for n in ('Bar Luis', 'Taller Paco'):
        box = page.locator(f'tr[data-id="{ids[n]}"] td.sel').bounding_box()
        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + 3)
        page.wait_for_timeout(150)
    tools = page.locator('.tbl-tools')
    check('2 seleccionados' in tools.inner_text(), 'tocando la casilla se eligen 2 filas')
    check(tools.locator('button', has_text='Ver en el mapa').count() == 1 and tools.locator('button', has_text='Borrar').count() == 0,
          '«Ver en el mapa» sí, «Borrar» no')
    app.shot('125-movil-tabla-seleccion')
    tools.locator('button', has_text='Ver en el mapa').click()
    page.wait_for_timeout(1200)
    check('#/mapa?tabla=1' in page.url and 'Viendo 2 clientes de la tabla' in page.inner_text('.map-tabla-bar'), 'el mapa con los 2 elegidos y la barra arriba')
    pins = page.locator('#map .leaflet-marker-icon.pin-face').count()
    check(pins == 2, 'solo esos 2: %d pines' % pins)
    back = page.locator('.map-tabla-bar button', has_text='Volver a la tabla')
    br = rect(app, '.map-tabla-bar')
    check(back.is_visible() and br['l'] >= 0 and br['r'] <= 412, 'con «Volver a la tabla» bien a la vista: %s' % br)
    check(page.locator('.map-ui .fab-add').is_visible(), 'y «Añadir» abajo, como en el mapa de siempre')
    check(page.locator('#tabs .tab[aria-current="page"]').inner_text().strip() == 'Clientes', 'abajo sigue encendido «Clientes» (se vuelve a la tabla)')
    app.shot('126-movil-mapa-seleccion')
    back.click()
    page.wait_for_selector('table.grid-table tbody tr')
    page.wait_for_timeout(400)
    marked = page.eval_on_selector_all('tbody td.sel input:checked', 'els => els.map((e) => e.closest("tr").dataset.id)')
    check(page.url.endswith('#/tabla') and sorted(marked) == sorted([ids['Bar Luis'], ids['Taller Paco']]), 'vuelve a la tabla con la selección')
    check(json.dumps(app.state()['clients'], sort_keys=True) == before, 'después de todo, ningún dato ha cambiado')

    # Al ensanchar la ventana, la tabla del ordenador (se escribe); al estrecharla, otra vez de mirar
    page.set_viewport_size({'width': 1366, 'height': 820})
    wait_js(page, "() => document.querySelectorAll('.th-more').length > 0 && !document.querySelector('.tbl-add')")
    check(page.locator('.th-more').count() > 0 and page.locator('#panel .view-header .btn', has_text='Descargar Excel').count() == 1
          and page.locator('.tbl-add').count() == 0, 'ancha: la tabla del ordenador')
    page.set_viewport_size({'width': 412, 'height': 880})
    wait_js(page, "() => !document.querySelector('.th-more') && document.querySelector('.tbl-add .fab-add')")
    check(page.locator('.th-more').count() == 0 and page.locator('.tbl-add .fab-add').is_visible(), 'estrecha otra vez: solo para mirar')

    # Móvil pequeño con la letra muy grande: todo cabe a lo ancho
    sobra = '''(sel) => [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5)
      .map((e) => (e.className && e.className.baseVal === undefined ? e.className : e.tagName) || e.tagName)'''
    page.set_viewport_size({'width': 360, 'height': 740})
    page.evaluate('() => window.__app.store.setSetting("font", "muy-grande")')
    page.wait_for_timeout(600)
    over = page.evaluate(sobra, '.tbl-bar *, .tbl-tools *, #panel .view-header *')
    check(not over and page.locator('.tbl-bar .zoom-btn').last.is_visible(), 'a 360 px con la letra muy grande, la barra de abajo y lo de arriba caben: %r' % over)
    app.shot('128-movil-tabla-360-muy-grande')
    page.locator('#panel .view-header button[aria-label="Volver"]').click()
    page.wait_for_timeout(600)
    over = page.evaluate(sobra, '.list-tools *')
    check(not over and page.locator('.list-tools .table-chip').is_visible(), 'y en Clientes, el buscador con sus tres puntos, los botones y «Tabla» también: %r' % over)
    app.shot('129-movil-clientes-360-muy-grande')
    page.evaluate('() => window.__app.store.setSetting("font", "normal")')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

    # Ordenador con la ventana estrecha: también de mirar, y dice que la haga más ancha para escribir
    n = App(pw, width=820, height=760, mobile=False)
    n.open('#/clientes')
    n.page.evaluate('(d) => window.__app.store.replaceClients(d.clients, d.hoja)', data)
    n.page.goto(BASE + '#/tabla')
    n.page.wait_for_selector('table.grid-table tbody tr')
    n.page.wait_for_timeout(400)
    n.page.locator(f'table.grid-table tr[data-id="{ids["Ferretería Ana"]}"] td[data-col="{cols["Reference Field 1"]}"]').click()
    n.page.wait_for_timeout(300)
    check(n.page.locator('.cell-editor').count() == 0 and 'haz la ventana más ancha' in toast_text(n), 'ventana estrecha: no se escribe y dice que la haga más ancha')
    check(not n.errors, 'sin errores en consola: ' + '; '.join(n.errors))
    n.close()

    # Ordenador: los dos botones siempre, también con 0
    pc = App(pw, width=1366, height=820, mobile=False)
    pc.open('#/clientes')
    no_greeting(pc)
    r0 = pc.page.locator('.list-tools .chip.review')
    b0 = pc.page.locator('.list-tools .chip.alert')
    check(r0.inner_text().strip() == 'Por revisar (0)' and b0.inner_text().strip() == 'Sin ubicar (0)' and 'zero' in r0.get_attribute('class'),
          'en el ordenador también, con 0')
    check(pc.page.locator('.list-tools .list-meta .table-chip').is_visible() and pc.page.locator('#panel .view-header').count() == 0,
          '«Tabla» en el mismo sitio que en el móvil, sin barra arriba')
    pc.page.evaluate('(d) => window.__app.store.replaceClients(d.clients, d.hoja)', data)
    pc.page.wait_for_timeout(400)
    r0.click()
    pc.page.wait_for_timeout(500)
    check(pc.page.locator('.conflict-card .choices button').count() == 3 and pc.page.locator('#panel .decide-pc').count() == 0,
          'en el ordenador «Por revisar» sigue con sus tres botones')
    pc.shot('127-pc-clientes-botones')
    check(not pc.errors, 'sin errores en consola: ' + '; '.join(pc.errors))
    pc.close()


def scenario_map_filter(pw):
    print('Escenario: mapa, «Por revisar» en naranja y ojo para ocultar visitados')
    app = App(pw)
    app.open()
    load_demo(app)
    ids = app.page.evaluate("""() => {
      const s = window.__app.store;
      const all = Object.values(s.state.clients).filter((c) => c.lat && c.geo === 'exacta');
      const [visto, revisar, normal] = all;
      s.addVisit(visto.id);
      revisar.revisar = { fecha: new Date().toISOString(), cambios: [{ field: 'telefono', label: 'Teléfono', despues: '600000002' }], coords: null };
      s.save('clients');
      return { visto: visto.id, revisar: revisar.id, normal: normal.id, v: visto.nombre, r: revisar.nombre, n: normal.nombre };
    }""")
    app.page.wait_for_timeout(600)
    pts = app.page.evaluate("""(ids) => {
      const s = window.__app.store;
      const cs = [ids.visto, ids.revisar, ids.normal].map((i) => s.state.clients[i]);
      return cs.map((c) => [c.lat, c.lng]);
    }""", ids)
    app.page.evaluate("""async (pts) => {
      const m = await import('./js/map.js');
      m.fitPoints(pts, 120);
    }""", pts)
    app.page.wait_for_timeout(1500)
    fills = lambda: app.page.evaluate("() => [...document.querySelectorAll('.pin-face svg > path:first-child')].map((p) => p.getAttribute('fill'))")
    f = fills()
    check('#2ba376' in f and '#ee6a1c' in f and '#e2546a' in f, 'se ven el verde, el naranja y el coral: %s' % f)
    check(app.page.locator('.pin-face svg text', has_text='!').count() == 1, 'el pin por revisar lleva un «!»')
    app.shot('80-mapa-colores')
    btn = app.page.locator('.map-ui button.map-eye')
    check(btn.count() == 1 and btn.get_attribute('aria-label') == 'Ocultar visitados', 'el botón del ojo dice «Ocultar visitados»')
    check(btn.inner_text().strip() == '', 'el botón no lleva texto')
    btn.click()
    app.page.wait_for_timeout(900)
    f = fills()
    check('#2ba376' not in f and '#ee6a1c' in f and '#e2546a' in f, 'al pulsar desaparece el verde: %s' % f)
    check(btn.get_attribute('aria-label') == 'Mostrar visitados', 'ahora dice «Mostrar visitados»')
    check(app.state()['settings'].get('ocultarVisitados') is True, 'se guarda el ajuste')
    app.shot('81-mapa-sin-visitados')
    app.page.wait_for_timeout(500)
    app.page.reload()
    app.page.wait_for_selector(READY, state='attached')
    app.page.evaluate("() => { const s = document.getElementById('splash'); if (s) s.remove(); }")
    app.page.wait_for_timeout(1500)
    check(app.page.locator('.map-ui button.map-eye').get_attribute('aria-label') == 'Mostrar visitados', 'tras recargar sigue oculto')
    check('#2ba376' not in fills(), 'tras recargar no sale el verde')
    app.page.locator('.map-ui button.map-eye').click()
    app.page.evaluate("async (pts) => { (await import('./js/map.js')).fitPoints(pts, 120); }", pts)
    app.page.wait_for_timeout(1500)
    check('#2ba376' in fills(), 'al pulsar otra vez vuelve el verde')
    check(app.page.locator('.map-ui button.map-eye').get_attribute('aria-label') == 'Ocultar visitados', 'y vuelve a decir «Ocultar visitados»')
    app.shot('82-mapa-con-visitados')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()
    # En un móvil estrecho el ojo no tapa los chips (ni con el aviso de ubicando)
    app = App(pw, width=360, height=740)
    app.open()
    load_demo(app)
    app.page.evaluate("() => { const s = window.__app.store; const c = Object.values(s.state.clients)[0]; s.state.route.stops = []; s.save('route'); }")
    app.page.wait_for_timeout(500)
    boxes = app.page.evaluate("""() => {
      const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
      return { eye: r(document.querySelector('.map-ui .map-eye')), chips: [...document.querySelectorAll('.map-ui .map-chip')].map(r),
               bar: r(document.querySelector('.map-search .search')) };
    }""")
    ey = boxes['eye']
    solape = [c for c in boxes['chips'] if not (c[2] <= ey[0] or c[0] >= ey[2] or c[3] <= ey[1] or c[1] >= ey[3])]
    check(not solape, 'a 360 px el ojo no tapa los chips: %s %s' % (ey, boxes['chips']))
    bar = boxes['bar']
    check(abs(ey[1] - bar[1]) < 1.5 and abs(ey[3] - bar[3]) < 1.5 and bar[2] <= ey[0], 'el ojo va a la derecha del buscador, igual de alto: %s %s' % (ey, bar))
    check(all(c[1] >= bar[3] + 2 for c in boxes['chips']), 'los chips van debajo del buscador: %s' % boxes['chips'])
    app.shot('83-mapa-360')
    app.close()


# Clientes inventados: empiezan por números, símbolos, tildes y Ñ (como los de su Excel)
NOMBRES_LETRAS = [
    '3GH Instalaciones', '24 Horas Kiosco', '(Bar) La Esquina', '7 Llaves Cerrajería',
    'Ácaro Limpiezas', 'Abeto Muebles', 'Asesoría Prado', 'Autos Lince',
    'Bar Pepe', 'Bodegas Rivas', 'Bazar Oriente', 'Cafetería Sol', 'Carpintería Hermanos Gil', 'Cristalería Norte',
    'Droguería Luna', 'Distribuciones Sur', 'Electricidad Ortiz', 'Estanco Mayor', 'Él y Ella Moda',
    'Ferretería Centro', 'Fruterías Vega', 'Fontanería Rápida', 'Gestoría Alba', 'Gráficas Alba',
    'Hostal Paloma', 'Herboristería Salud', 'Imprenta Rayo', 'Inmobiliaria Puerta', 'Joyería Brillo', 'Jardinería Verde',
    'Librería Papel', 'Lavandería Blanca', 'Mercería Hilo', 'Muebles Roble', 'Mármoles Sierra',
    'Nuria Peluquería', 'Neumáticos Paco', 'Ñu Distribuciones', 'Ñandú Viajes', 'Óptica Sol', 'Oficinas Torre',
    'Panadería Espiga', 'Papelería Lápiz', 'Pinturas Arco', 'Restaurante Olivo', 'Reformas Ladrillo',
    'Seguros Faro', 'Supermercado Plaza', 'Talleres Motor', 'Tintorería Seda', 'Viveros Rosal', 'Veterinaria Huellas',
    'Zapatería Luz',
]
LETRAS_ESPERADAS = ['Otros', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'L', 'M', 'N', 'Ñ', 'O', 'P', 'R', 'S', 'T', 'V', 'Z']


def add_named_clients(app, names, bad=0):
    app.page.evaluate("""async ({ names, bad }) => {
      const { newClient } = await import('./js/model.js');
      const s = window.__app.store;
      names.forEach((nombre, i) => {
        const c = newClient({ nombre, poblacion: 'Getafe', direccion: 'Calle Mayor ' + (i + 1) });
        c.lat = 40.30 + i * 0.002; c.lng = -3.73 - i * 0.002; c.geo = i < bad ? 'fallo' : 'exacta';
        if (i < bad) { c.lat = null; c.lng = null; }
        s.state.clients[c.id] = c;
      });
      s.save('clients');
    }""", {'names': names, 'bad': bad})
    app.page.wait_for_timeout(400)


def wait_js(page, js, timeout=4000):
    """Espera a que se cumpla algo en la página (con todas las pruebas a la vez, un cambio de tamaño tarda más)."""
    try:
        page.wait_for_function(js, timeout=timeout)
    except Exception:
        pass
    page.wait_for_timeout(150)


def no_greeting(app):
    app.page.wait_for_timeout(100)
    app.page.evaluate("() => document.querySelectorAll('.greeting').forEach((g) => g.remove())")


def letter_heads(app):
    return app.page.eval_on_selector_all('.letter-head', 'els => els.map((e) => e.textContent)')


def head_offset(app, letra):
    """Distancia (px) entre la cabecera de esa letra y el borde de abajo del buscador."""
    return app.page.evaluate("""(l) => {
      const h = document.querySelector(`.letter-head[data-letra="${l}"]`);
      return h ? h.getBoundingClientRect().top - document.querySelector('.list-tools').getBoundingClientRect().bottom : null;
    }""", letra)


def index_item_center(app, letra):
    return app.page.evaluate("""(l) => {
      const it = document.querySelector(`.alpha-item[data-letra="${l}"]`);
      const r = it.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];
    }""", letra)


def scroll_panel(app, dy):
    app.page.evaluate('(dy) => document.getElementById("panel").scrollBy(0, dy)', dy)
    app.page.wait_for_timeout(200)


def scenario_list_letters(pw):
    print('Escenario: lista con cabeceras por letra, abecedario y pestañas')
    # ----- Móvil sin ubicación: sin «Más cerca» -----
    app = App(pw, geo=None)
    app.open()
    add_named_clients(app, NOMBRES_LETRAS)
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_selector('.letter-head')
    app.page.wait_for_timeout(1200)
    check(app.page.locator('.chip', has_text='Más cerca').count() == 0, 'sin ubicación no sale «Más cerca»')
    check(app.page.get_by_text('De la A a la Z').count() == 0, 'ya no está el botón «De la A a la Z»')
    app.close()

    # ----- Móvil con ubicación -----
    app = App(pw)
    app.open()
    add_named_clients(app, NOMBRES_LETRAS)
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_selector('.letter-head')
    app.page.wait_for_timeout(600)
    no_greeting(app)
    heads = letter_heads(app)
    check(heads == LETRAS_ESPERADAS, 'cabeceras en orden, «Otros» primero y Ñ tras N: %s' % heads)
    otros = app.page.evaluate("""() => {
      const out = []; let inOtros = false;
      for (const li of document.querySelectorAll('.client-list > li')) {
        if (li.classList.contains('letter-head')) { inOtros = li.dataset.letra === 'Otros'; continue; }
        if (inOtros) out.push(li.querySelector('.name').textContent);
      }
      return out;
    }""")
    check(sorted(otros) == sorted(['3GH Instalaciones', '24 Horas Kiosco', '(Bar) La Esquina', '7 Llaves Cerrajería']), 'en «Otros» los que empiezan por número o símbolo: %s' % otros)
    a_group = app.page.evaluate("""() => {
      const h = document.querySelector('.letter-head[data-letra="A"]'); const out = [];
      for (let li = h.nextElementSibling; li && !li.classList.contains('letter-head'); li = li.nextElementSibling) out.push(li.querySelector('.name').textContent);
      return out;
    }""")
    check('Ácaro Limpiezas' in a_group, 'Ácaro va en la A: %s' % a_group)
    ratio = app.page.evaluate("() => document.querySelector('.letter-head').offsetHeight / document.querySelector('.client-row').offsetHeight")
    check(0.25 <= ratio <= 0.42, 'la cabecera es fina, más o menos un tercio de una fila (%.2f)' % ratio)
    check(app.page.get_by_text('De la A a la Z').count() == 0, 'no está el botón «De la A a la Z»')
    near = app.page.locator('.chip', has_text='Más cerca')
    check(near.count() == 1 and near.get_attribute('aria-pressed') == 'false', 'con ubicación sale «Más cerca», apagado')
    check('on' not in (app.page.get_attribute('.alpha-index', 'class') or ''), 'el abecedario no se ve sin desplazar')
    edge = app.page.evaluate("""() => {
      const li = document.querySelector('.client-list > li').getBoundingClientRect().left;
      const panel = document.getElementById('panel').getBoundingClientRect().left;
      return li - panel; }""")
    check(edge >= 28, 'las filas (y sus rayas) empiezan después de la franja del abecedario (%.1f px)' % edge)
    app.shot('90-lista-letras-movil')
    scroll_panel(app, 500)
    check('on' in app.page.get_attribute('.alpha-index', 'class'), 'al desplazar aparece el abecedario')
    labels = app.page.eval_on_selector_all('.alpha-item', 'els => els.map((e) => e.textContent)')
    check(labels[0] == '#' and labels[1:] == LETRAS_ESPERADAS[1:], 'el abecedario tiene «#» y solo las letras con clientes: %s' % labels)
    box = app.page.eval_on_selector('.alpha-index', 'e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.bottom]; }')
    tools_bottom = app.page.eval_on_selector('.list-tools', 'e => e.getBoundingClientRect().bottom')
    check(box[0] < 10 and abs(box[1] - tools_bottom) < 2, 'va a la izquierda, debajo del buscador: %s' % box)
    app.shot('91-lista-abecedario')
    # Junto a las letras (donde está el avatar del cliente) el toque llega a la fila, no al abecedario
    bx0, by0 = index_item_center(app, 'B')
    quien = app.page.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e && !!e.closest('.alpha-index'); }", [bx0 + 30, by0])
    check(quien is False, 'un toque junto a las letras no lo recoge el abecedario')
    # Deslizar el dedo de la B a la M (toques de verdad, como en Android)
    cdp = app.ctx.new_cdp_session(app.page)
    bx, by = index_item_center(app, 'B')
    mx, my = index_item_center(app, 'M')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': bx, 'y': by}]})
    app.page.wait_for_timeout(120)
    check(abs(head_offset(app, 'B')) < 2, 'al tocar la B salta a la B')
    for k in range(1, 9):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': bx, 'y': by + (my - by) * k / 8}]})
        app.page.wait_for_timeout(40)
    app.page.wait_for_timeout(250)
    check(abs(head_offset(app, 'M')) < 2, 'al deslizar el dedo hasta la M la lista va a la M (%s)' % head_offset(app, 'M'))
    check(app.page.locator('.alpha-bubble').count() == 0, 'sin burbuja con la letra grande')
    # La M, crecida, no se sale de la franja del abecedario: no tapa el avatar
    over = app.page.evaluate("""() => {
      const m = document.querySelector('.alpha-item[data-letra="M"]').getBoundingClientRect();
      const av = [...document.querySelectorAll('.client-row svg, .client-row img')].map((e) => e.getBoundingClientRect().left);
      return Math.min(...av) - m.right; }""")
    check(over >= 0, 'la letra crecida no llega a los avatares (%.1f px)' % over)
    scales = app.page.evaluate("""() => ['L', 'M', 'N', 'B'].map((l) => {
      const t = getComputedStyle(document.querySelector(`.alpha-item[data-letra="${l}"]`)).transform;
      return t === 'none' ? 1 : new DOMMatrix(t).a;
    })""")
    check(scales[1] > 1.6 and 1.05 < scales[0] < scales[1] and 1.05 < scales[2] < scales[1] and scales[3] < 1.01,
          'efecto lupa: la M crece y sus vecinas algo menos: %s' % [round(x, 2) for x in scales])
    app.shot('92-lista-lupa')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    app.page.wait_for_timeout(200)
    # Un toque en la R (aún visible)
    rx, ry = index_item_center(app, 'R')
    app.page.touchscreen.tap(rx, ry)
    app.page.wait_for_timeout(250)
    check(abs(head_offset(app, 'R')) < 2, 'un toque en la R salta a la R')
    app.page.wait_for_timeout(2200)
    check('on' not in app.page.get_attribute('.alpha-index', 'class'), 'al rato se esconde el abecedario')
    # Con «menos movimiento» no crece, pero salta y sale la burbuja
    app.page.emulate_media(reduced_motion='reduce')
    scroll_panel(app, -300)
    gx, gy = index_item_center(app, 'G')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': gx, 'y': gy}]})
    app.page.wait_for_timeout(150)
    still = app.page.eval_on_selector('.alpha-item[data-letra="G"]', 'e => getComputedStyle(e).transform')
    check(abs(head_offset(app, 'G')) < 2 and still == 'none', 'con «menos movimiento» salta a la G sin agrandar letras (%s)' % still)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    app.page.emulate_media(reduced_motion='no-preference')
    # «Más cerca»: encendido, por distancia y sin letras; apagado, otra vez de la A a la Z
    app.page.evaluate('() => document.getElementById("panel").scrollTo(0, 0)')
    near.click()
    app.page.wait_for_timeout(300)
    check(near.get_attribute('aria-pressed') == 'true', '«Más cerca» se enciende')
    check(app.page.locator('.letter-head').count() == 0, 'encendido no hay cabeceras de letras')
    scroll_panel(app, 400)
    check('on' not in app.page.get_attribute('.alpha-index', 'class'), 'ni abecedario al desplazar')
    app.page.evaluate('() => document.getElementById("panel").scrollTo(0, 0)')
    app.shot('93-lista-mas-cerca')
    near.click()
    app.page.wait_for_timeout(300)
    check(near.get_attribute('aria-pressed') == 'false' and letter_heads(app) == LETRAS_ESPERADAS, 'apagado vuelven las letras')
    # Pestaña elegida con sombra (móvil: la pastilla de Clientes)
    sh = app.page.evaluate("""() => [...document.querySelectorAll('#tabs .tab')].map((t) => [t.dataset.tab, getComputedStyle(t.querySelector('.ico')).boxShadow])""")
    sel = [x for x in sh if x[0] == 'clientes'][0][1]
    others = [x[1] for x in sh if x[0] != 'clientes']
    bg = app.page.evaluate("""() => [...document.querySelectorAll('#tabs .tab')].map((t) => [t.dataset.tab, getComputedStyle(t.querySelector('.ico')).backgroundColor])""")
    check(dict(bg)['clientes'] == 'rgba(255, 255, 255, 0.08)' and '0.9' not in sel, 'en el móvil la pestaña elegida es como los botones de la cabecera, sin tinte ni sombra fuerte: %s %s' % (bg, sel))
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

    # ----- Móvil estrecho: el buscador del mapa no se corta -----
    app = App(pw, width=360, height=740)
    app.open()
    add_named_clients(app, NOMBRES_LETRAS[:6])
    app.page.wait_for_selector('.map-search input')
    app.page.wait_for_timeout(500)
    no_greeting(app)
    ph = app.page.get_attribute('.map-search input', 'placeholder')
    fits = app.page.evaluate("""() => {
      const i = document.querySelector('.map-search input'); const cs = getComputedStyle(i);
      const c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      return c.measureText(i.placeholder).width <= i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    }""")
    check(ph == 'Buscar cliente' and fits, 'a 360 px el buscador del mapa dice «Buscar cliente» y cabe (%s)' % ph)
    app.shot('94-mapa-buscar-360')
    app.close()

    # ----- Ordenador -----
    app = App(pw, width=1366, height=820, mobile=False)
    app.open('#/clientes')
    add_named_clients(app, ['Sin Sitio Talleres'] + NOMBRES_LETRAS, bad=1)
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_selector('.letter-head')
    app.page.wait_for_timeout(600)
    no_greeting(app)
    check(app.page.locator('#panel .view-header').count() == 0, 'en el ordenador no se repite el título «Clientes» (ni hay barra arriba)')
    check(app.page.locator('.list-tools .list-meta .table-chip', has_text='Tabla').count() == 1 and app.page.locator('#panel .btn', has_text='Nuevo').count() == 0,
          'sigue «Tabla» (en la línea de cuántos hay) y ya no está «Nuevo» (ahora es «Añadir», sobre el mapa)')
    mas = app.page.locator('.list-tools .search-row > button[aria-label="Ajustes"]')
    check(mas.inner_text().strip() == '' and mas.get_attribute('title') == 'Ajustes', '«Ajustes» va solo con los tres puntos, a la derecha del buscador')
    svg = mas.locator('svg').bounding_box()
    check(svg and svg['width'] > 18, 'y los tres puntos se ven (%s)' % svg)
    check(not app.page.locator('#tabs').is_visible(), 'en el ordenador no hay pestañas')
    check(letter_heads(app)[:2] == ['Otros', 'A'] and app.page.locator('.chip', has_text='Más cerca').count() == 0, 'cabeceras también en el ordenador (sin «Más cerca»)')
    app.shot('95-lista-letras-pc')
    app.page.mouse.move(200, 600)
    app.page.mouse.wheel(0, 700)
    app.page.wait_for_timeout(300)
    check('on' in app.page.get_attribute('.alpha-index', 'class'), 'con la rueda del ratón aparece el abecedario')
    gx, gy = index_item_center(app, 'G')
    app.page.mouse.move(gx, gy - 40)
    app.page.mouse.move(gx, gy, steps=6)
    app.page.wait_for_timeout(250)
    check(abs(head_offset(app, 'G')) < 2, 'al pasar el ratón por la G salta a la G')
    app.shot('96-lista-lupa-pc')
    app.page.mouse.move(300, 400)
    app.page.wait_for_timeout(2200)
    check('on' not in app.page.get_attribute('.alpha-index', 'class'), 'al quitar el ratón se esconde al rato')
    # Con el ratón quieto en el borde mientras gira la rueda, no salta al aparecer debajo
    app.page.mouse.move(14, 560)
    app.page.mouse.wheel(0, 200)
    app.page.wait_for_timeout(300)
    before = app.page.evaluate('() => document.getElementById("panel").scrollTop')
    app.page.mouse.move(16, 575)
    app.page.wait_for_timeout(200)
    after = app.page.evaluate('() => document.getElementById("panel").scrollTop')
    check('on' in app.page.get_attribute('.alpha-index', 'class') and before == after, 'el abecedario aparece bajo el ratón quieto y no salta solo (%s → %s)' % (before, after))
    app.page.mouse.move(300, 400)
    app.page.wait_for_timeout(2200)
    # Más de 150 clientes (su padre tiene unos 320): la T está más allá de «Ver más» y se llega igual
    extra = [f'{w} {k}' for w in ['Almacenes', 'Bares', 'Comercial', 'Dental', 'Electro', 'Farmacia', 'Gráficas', 'Hostal', 'Imprenta', 'Joyas',
                                  'Lácteos', 'Muebles', 'Neumáticos', 'Ópticas', 'Papelería', 'Recambios', 'Suministros', 'Textil', 'Viajes', 'Zumos'] for k in range(1, 9)]
    add_named_clients(app, extra)
    app.page.wait_for_timeout(300)
    check(app.page.locator('text=Ver más').count() == 1 and app.page.locator('.letter-head[data-letra="T"]').count() == 0, 'con %d clientes la T aún no está pintada' % (len(extra) + 54))
    scroll_panel(app, 300)
    tx, ty = index_item_center(app, 'T')
    app.page.mouse.move(tx, ty - 30)
    app.page.mouse.move(tx, ty, steps=5)
    app.page.wait_for_timeout(300)
    check(abs(head_offset(app, 'T')) < 2 and app.page.locator('text=Ver más').count() == 0, 'al ir a la T se pintan todos y salta a la T')
    app.page.mouse.move(300, 400)
    # «Hace más que no voy» también se enciende y se apaga (encendido, sin letras)
    app.page.evaluate("() => { const s = window.__app.store; const c = Object.values(s.state.clients).find((x) => x.nombre === 'Bar Pepe'); s.addVisit(c.id); }")
    app.page.wait_for_timeout(400)
    visita = app.page.locator('.chip', has_text='Hace más que no voy')
    check(visita.count() == 1 and visita.get_attribute('aria-pressed') == 'false', 'con visitas sale «Hace más que no voy», apagado')
    visita.click()
    app.page.wait_for_timeout(300)
    check(visita.get_attribute('aria-pressed') == 'true' and app.page.locator('.letter-head').count() == 0, 'encendido, sin letras')
    visita.click()
    app.page.wait_for_timeout(300)
    check(visita.get_attribute('aria-pressed') == 'false' and app.page.locator('.letter-head').count() > 0, 'apagado, otra vez con letras')
    # Pantallas con flecha de volver: sin pestañas arriba y su título en su sitio
    app.page.evaluate('() => document.getElementById("panel").scrollTo(0, 0)')
    app.page.locator('.chip.alert').click()
    app.page.wait_for_selector('text=Clientes sin ubicar')
    app.page.wait_for_timeout(500)
    check(not app.page.locator('#tabs').is_visible(), '«Clientes sin ubicar»: sin pestañas')
    top = app.page.eval_on_selector('#panel .view-header', 'e => e.getBoundingClientRect().top')
    check(top < 2 and app.page.inner_text('#panel .view-header h1') == 'Clientes sin ubicar', 'el título sube arriba del todo (%s)' % top)
    app.shot('97-sin-ubicar-pc')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/clientes') and app.page.locator('.list-tools .search-row > button[aria-label="Ajustes"]').count() == 1,
          'al volver, otra vez la lista con su buscador')
    app.page.locator('.client-row', has_text='Bar Pepe').click()
    app.page.wait_for_timeout(600)
    check(not app.page.locator('#tabs').is_visible() and app.page.inner_text('#panel .view-header h1') == 'Bar Pepe', 'la ficha en el panel: sin pestañas y con su nombre arriba')
    app.shot('98-ficha-pc')
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_timeout(500)
    app.page.goto(BASE + '#/ayuda')
    app.page.wait_for_timeout(500)
    check(not app.page.locator('#tabs').is_visible(), 'ajustes («Cómo se usa»): sin pestañas')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

def rect(app, sel):
    return app.page.eval_on_selector(sel, 'e => { const r = e.getBoundingClientRect(); return {l: r.left, t: r.top, r: r.right, b: r.bottom}; }')


def dots_ok(app, sel):
    """El botón de Ajustes: sin texto y con los tres puntos (tres círculos), no la rueda."""
    b = app.page.locator(sel)
    return b.count() == 1 and b.inner_text().strip() == '' and b.locator('svg circle').count() == 3


def scenario_formats(pw):
    print('Escenario: los dos formatos («Añadir» abajo a la derecha y los tres puntos de Ajustes)')
    # ----- Móvil -----
    W = 412
    app = App(pw)
    app.open()
    add_named_clients(app, NOMBRES_LETRAS)
    app.page.wait_for_timeout(600)
    no_greeting(app)
    tabs = app.page.eval_on_selector_all('#tabs .tab', 'els => els.map((e) => e.dataset.tab)')
    check(tabs == ['mapa', 'clientes'] and app.page.locator('.tab-add').count() == 0, 'abajo solo Mapa y Clientes, sin el +: %s' % tabs)
    bar = rect(app, '#tabs')
    add = rect(app, '.map-ui .fab-add')
    check(app.page.inner_text('.map-ui .fab-add').strip() == 'Añadir cliente' and app.page.get_attribute('.map-ui .fab-add', 'aria-label') == 'Añadir cliente',
          'en el mapa, el botón dice «Añadir cliente»')
    check(W - 24 <= add['r'] <= W and bar['t'] - 70 <= add['b'] <= bar['t'] - 8, 'en el mapa, «Añadir» abajo a la derecha, encima de la barra: %s' % add)
    loc = rect(app, '.map-ui button[aria-label="Dónde estoy"]')
    check(loc['b'] <= add['t'] and abs(loc['r'] - add['r']) < 2, '«Dónde estoy» va justo encima de «Añadir»: %s' % loc)
    attr = rect(app, '.leaflet-control-attribution')
    check(add['b'] <= attr['t'] + 1, '«Añadir» no tapa los créditos del mapa: %s %s' % (add, attr))
    bg = app.page.eval_on_selector('.map-ui .fab-add', 'e => getComputedStyle(e).backgroundColor')
    check(bg == 'rgb(248, 177, 149)' and add['b'] - add['t'] >= 44, 'melocotón y de al menos 44 px de alto (%s, %.0f px)' % (bg, add['b'] - add['t']))
    check(dots_ok(app, '.map-search .search-row > button[aria-label="Ajustes"]'), 'junto a la barra del mapa, los tres puntos de Ajustes (no la rueda)')
    app.shot('100-movil-mapa-anadir')
    app.page.locator('.map-search button[aria-label="Ajustes"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/mas') and app.page.inner_text('#panel .view-header h1') == 'Ajustes'
          and app.page.locator('#panel .view-header button[aria-label="Volver"]').count() == 1, 'los tres puntos abren «Ajustes», con flecha de volver')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/mapa') and app.page.locator('.map-ui .fab-add').is_visible(), 'volver lleva al mapa')
    # Tarjeta de un cliente abierta: el botón no la tapa
    cid = app.page.evaluate("() => Object.values(window.__app.state.clients).find((c) => c.nombre === 'Bar Pepe').id")
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(300)
    app.page.goto(BASE + '#/mapa?sel=' + cid)
    app.page.wait_for_selector('.sheet')
    app.page.wait_for_timeout(400)
    check(not app.page.locator('.map-ui .fab-add').is_visible(), 'con la tarjeta de un cliente abierta no sale «Añadir»')
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(400)
    # Clientes
    app.page.locator('#tabs .tab[data-tab="clientes"]').click()
    app.page.wait_for_selector('.letter-head')
    app.page.wait_for_timeout(500)
    check(app.page.locator('#panel .view-header').count() == 0, 'en Clientes, sin el título «Clientes» arriba')
    check(dots_ok(app, '.list-tools .search-row > button[aria-label="Ajustes"]'), 'en Clientes, los tres puntos a la derecha del buscador')
    lbar, ldots = rect(app, '.list-tools .search'), rect(app, '.list-tools .search-row > button[aria-label="Ajustes"]')
    check(ldots['l'] >= lbar['r'] and ldots['b'] - ldots['t'] >= 44, 'y fuera de la barra, como en el mapa: %s %s' % (lbar, ldots))
    top = rect(app, '.list-tools .search')
    check(top['t'] < 30, 'el buscador va arriba del todo (%s)' % top)
    add2 = rect(app, '.list-add .fab-add')
    check(abs(add2['r'] - add['r']) < 2 and abs(add2['b'] - add['b']) < 2, '«Añadir» en el mismo sitio que en el mapa: %s %s' % (add2, add))
    app.page.evaluate('() => document.getElementById("panel").scrollTo(0, 1e6)')
    app.page.wait_for_timeout(400)
    last = app.page.eval_on_selector_all('.client-row', 'els => { const r = els[els.length - 1].getBoundingClientRect(); return r.bottom; }')
    check(last <= add2['t'], 'al final de la lista, «Añadir» no tapa el último cliente (%.0f ≤ %.0f)' % (last, add2['t']))
    app.shot('101-movil-clientes-anadir')
    app.page.locator('.list-tools button[aria-label="Ajustes"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.inner_text('#panel .view-header h1') == 'Ajustes', 'desde Clientes, los tres puntos también abren Ajustes')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/clientes'), 'y volver lleva a Clientes')
    app.page.locator('.list-add .fab-add').click()
    app.page.wait_for_timeout(600)
    check(app.page.url.endswith('#/nuevo') and app.page.inner_text('#panel .view-header h1') == 'Añadir cliente', '«Añadir cliente» abre la pantalla «Añadir cliente»')
    check(app.page.locator('#panel button', has_text='Estoy aquí').count() == 1, 'en el móvil, al añadir sí está «Estoy aquí»')
    check(app.page.locator('.fab-add:visible').count() == 0 and not app.page.locator('#tabs').is_visible(), 'al crear un cliente no salen «Añadir» ni la barra de abajo')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    app.page.goto(BASE + f'#/cliente/{cid}/editar')
    app.page.wait_for_timeout(600)
    check(app.page.locator('.fab-add:visible').count() == 0, 'al editar un cliente tampoco')
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(400)
    # Ruta guiada: sin «Añadir»
    app.page.evaluate("""() => { const s = window.__app.store; const ids = Object.values(s.state.clients).filter((c) => !c.borrado).slice(0, 2).map((c) => c.id);
      ids.forEach((i) => s.addToRoute(i)); s.startRoute(); }""")
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(700)
    check(app.page.locator('.fab-add:visible').count() == 0 and not app.page.locator('#tabs').is_visible(), 'en la ruta guiada no salen «Añadir» ni la barra')
    app.page.evaluate('() => { const s = window.__app.store; s.stopRoute(); s.clearRoute(); }')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

    # ----- Ordenador -----
    app = App(pw, width=1366, height=820, mobile=False)
    # Se cuenta cada vez que la app pide la ubicación (en el ordenador, nunca)
    app.ctx.add_init_script('''(() => { window.__geoCalls = 0; const g = navigator.geolocation; if (!g) return;
      for (const k of ['getCurrentPosition', 'watchPosition']) { const f = g[k].bind(g); g[k] = (...a) => { window.__geoCalls++; return f(...a); }; } })();''')
    app.open('#/clientes')
    add_named_clients(app, NOMBRES_LETRAS)
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_selector('.letter-head')
    app.page.wait_for_timeout(600)
    no_greeting(app)
    check(not app.page.locator('#tabs').is_visible(), 'sin pestañas: el panel empieza en la lista')
    check(app.page.locator('#panel .btn', has_text='Nuevo').count() == 0, 'sin «Nuevo» en el panel')
    check(app.page.locator('.fab-add:visible').count() == 1, 'un solo «Añadir»')
    a = rect(app, '#map-controls .fab-add')
    m = rect(app, '#map-wrap')
    p = rect(app, '#panel')
    check(a['l'] > p['r'] and m['r'] - 40 <= a['r'] <= m['r'] and m['b'] - 90 <= a['b'] <= m['b'] - 10, 'sobre el mapa, abajo a la derecha: %s' % a)
    attr = rect(app, '.leaflet-control-attribution')
    check(a['b'] <= attr['t'] + 1, 'sin tapar los créditos del mapa')
    bg = app.page.eval_on_selector('#map-controls .fab-add', 'e => getComputedStyle(e).backgroundColor')
    check(bg == 'rgb(248, 177, 149)' and app.page.inner_text('#map-controls .fab-add').strip() == 'Añadir cliente', 'el mismo botón melocotón «Añadir cliente»')
    check(dots_ok(app, '.list-tools .search-row > button[aria-label="Ajustes"]'), 'los tres puntos a la derecha del buscador del panel')
    app.shot('102-pc-anadir')
    # Con el teclado: se llega y se ve el foco
    app.page.focus('#map-controls .fab-add')
    app.page.keyboard.press('Shift+Tab')
    app.page.keyboard.press('Tab')
    ring = app.page.eval_on_selector('#map-controls .fab-add', 'e => [e.matches(":focus-visible"), getComputedStyle(e).outlineStyle]')
    check(ring[0] and ring[1] == 'solid', 'con el teclado se ve el foco en «Añadir» (%s)' % ring)
    app.page.locator('.list-tools button[aria-label="Ajustes"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.inner_text('#panel .view-header h1') == 'Ajustes' and app.page.locator('#panel .view-header button[aria-label="Volver"]').count() == 1,
          'los tres puntos abren «Ajustes» (nunca «Más») con flecha de volver')
    check(app.page.locator('#map-controls .fab-add').is_visible(), 'con Ajustes abierto, «Añadir» sigue sobre el mapa')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/clientes') and app.page.locator('.letter-head').count() > 0, 'volver lleva a la lista')
    app.page.locator('.client-row', has_text='Bar Pepe').click()
    app.page.wait_for_timeout(600)
    check(app.page.inner_text('#panel .view-header h1') == 'Bar Pepe' and app.page.locator('#map-controls .fab-add').is_visible(), 'con la ficha abierta, «Añadir» sigue sobre el mapa')
    # Ficha del ordenador: un solo botón «Editar contacto»; sin llamar, sin WhatsApp y sin «Estoy aquí»
    pepe = app.page.evaluate("() => { const s = window.__app.store; const c = Object.values(s.state.clients).find((x) => x.nombre === 'Bar Pepe'); s.updateClient(c.id, { telefono: '612 345 678' }); return c.id; }")
    app.page.wait_for_timeout(400)
    edits = app.page.locator('#panel button', has_text='Editar')
    check(edits.count() == 1 and edits.inner_text().strip() == 'Editar contacto' and app.page.get_by_text('Cambiar datos').count() == 0,
          'en la ficha del ordenador, un solo botón «Editar contacto»')
    check(app.page.locator('#panel .action', has_text='Llamar').count() == 0 and app.page.locator('#panel .action', has_text='WhatsApp').count() == 0
          and app.page.locator('#panel button', has_text='Estoy aquí').count() == 0, 'ni «Llamar», ni «WhatsApp», ni «Estoy aquí»')
    edits.click()
    app.page.wait_for_timeout(600)
    check(app.page.inner_text('#panel .view-header h1') == 'Editar contacto' and app.page.locator('#panel button', has_text='Estoy aquí').count() == 0,
          'al editar en el ordenador no está «Estoy aquí» (no se usa la ubicación)')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    # Colocando un punto a mano en el mapa, «Añadir» se aparta
    app.page.locator('#panel .btn', has_text='Mover en el mapa').click()
    app.page.wait_for_timeout(400)
    check(not app.page.locator('#map-controls .fab-add').is_visible() and app.page.get_attribute('#map-controls', 'data-picking') == 'si',
          'mientras se mueve un cliente en el mapa no sale «Añadir»')
    app.page.locator('#panel .btn', has_text='Cancelar').click()
    app.page.wait_for_timeout(400)
    check(app.page.locator('#map-controls .fab-add').is_visible(), 'al cancelar vuelve')
    z = app.page.evaluate("() => ['map-controls', 'map-overlay'].map((i) => Number(getComputedStyle(document.getElementById(i)).zIndex))")
    check(z[0] < z[1], 'los botones del mapa del ordenador quedan por debajo de lo que pone cada pantalla sobre el mapa (%s)' % z)
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/clientes'), 'y volver de la ficha lleva a la lista')
    app.page.goto(BASE + '#/ruta')
    app.page.wait_for_timeout(600)
    check(app.page.locator('#panel .view-header button[aria-label="Volver"]').count() == 1 and app.page.locator('#map-controls .fab-add').is_visible(),
          'la ruta se abre en el panel con flecha de volver, y «Añadir» sigue')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/clientes') and app.page.locator('.letter-head').count() > 0, 'volver de la ruta lleva a la lista')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(500)
    check(app.page.locator('#map-controls .fab-add').is_visible(), 'y al salir vuelve')
    app.page.locator('#map-controls .fab-add').click()
    app.page.wait_for_timeout(600)
    check(app.page.url.endswith('#/nuevo') and not app.page.locator('#map-controls .fab-add').is_visible(), '«Añadir cliente» abre su pantalla y se esconde mientras se crea')
    check(app.page.inner_text('#panel .view-header h1') == 'Añadir cliente' and app.page.locator('#panel button', has_text='Estoy aquí').count() == 0
          and 'Estoy aquí' not in app.page.inner_text('#panel'), 'al añadir en el ordenador, sin «Estoy aquí» ni su frase')
    check(app.page.evaluate('() => window.__geoCalls') == 0, 'en todo esto el ordenador no ha pedido la ubicación ni una vez')
    # Estrechar y ensanchar la ventana mientras se crea: sigue sin salir
    app.page.set_viewport_size({'width': 412, 'height': 820})
    app.page.wait_for_timeout(500)
    check(app.page.locator('.fab-add:visible').count() == 0 and not app.page.locator('#tabs').is_visible(), 'al estrecharla creando un cliente, ni «Añadir» ni barra')
    app.page.set_viewport_size({'width': 1366, 'height': 820})
    app.page.wait_for_timeout(500)
    check(app.page.locator('.fab-add:visible').count() == 0, 'y al ensancharla otra vez, tampoco')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.locator('#map-controls .fab-add').is_visible(), 'al salir de crear, vuelve «Añadir»')
    app.page.goto(BASE + '#/tabla')
    app.page.wait_for_timeout(800)
    check(app.page.locator('.fab-add:visible').count() == 0, 'con la tabla a lo ancho (sin mapa) no sale')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(600)
    # De ancha a estrecha y al revés con la lista abierta
    app.page.set_viewport_size({'width': 412, 'height': 820})
    app.page.wait_for_timeout(700)
    check(app.page.locator('#tabs').is_visible() and app.page.locator('.list-add .fab-add').is_visible() and not app.page.locator('#map-controls').is_visible(),
          'al estrecharla: barra de abajo y «Añadir» de la lista, sin los botones del mapa del ordenador')
    check(dots_ok(app, '.list-tools .search-row > button[aria-label="Ajustes"]'), 'y los tres puntos en su sitio')
    app.page.set_viewport_size({'width': 1366, 'height': 820})
    # Con el ordenador cargado (todas las pruebas a la vez) el cambio puede tardar algo más
    try:
        app.page.wait_for_function("() => { const t = document.getElementById('tabs'); const a = document.querySelector('#map-controls .fab-add');"
                                   " return t && !t.getClientRects().length && a && a.getClientRects().length && !document.querySelector('.list-add'); }", timeout=4000)
    except Exception:
        pass
    check(not app.page.locator('#tabs').is_visible() and app.page.locator('#map-controls .fab-add').is_visible() and app.page.locator('.list-add').count() == 0,
          'al ensancharla: sin pestañas y «Añadir» otra vez sobre el mapa')
    app.shot('103-pc-tras-estrechar')
    # La tarjeta del mapa del ordenador («Ver en el mapa» desde la tabla): sin «Llamar» ni «WhatsApp», como su ficha
    app.page.evaluate("async (id) => { (await import('./js/selection.js')).showOnMap([id]); }", pepe)
    app.page.goto(BASE + '#/mapa?tabla=1&sel=' + pepe)
    app.page.wait_for_selector('.sheet')
    app.page.wait_for_timeout(500)
    labels = app.page.eval_on_selector_all('.sheet .actions > *', 'els => els.map((e) => e.innerText.trim())')
    check('Llamar' not in labels and 'WhatsApp' not in labels and 'Ficha' in labels, 'en el ordenador la tarjeta del mapa no llama ni manda WhatsApp: %s' % labels)
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()



def overlap(a, b):
    return not (a['r'] <= b['l'] or a['l'] >= b['r'] or a['b'] <= b['t'] or a['t'] >= b['b'])


def scenario_map_buttons(pw):
    print('Escenario: el mapa igual en los dos formatos («Ruta», el ojo, sin el aviso de «por colocar bien»)')
    # ----- Móvil -----
    app = App(pw)
    app.open()
    add_named_clients(app, NOMBRES_LETRAS[:12], bad=3)
    app.page.wait_for_timeout(800)
    no_greeting(app)
    st = app.state()
    sin = [c for c in st['clients'].values() if c.get('geo') == 'fallo']
    check(len(sin) == 3, 'hay 3 clientes sin ubicar')
    over = app.page.inner_text('#map-overlay')
    check(app.page.locator('.map-ui .map-banner').count() == 0 and 'colocar bien' not in over and 'Revisar' not in over,
          'con clientes sin ubicar, el mapa del móvil ya no saca el aviso de «por colocar bien»')
    chips = app.page.eval_on_selector_all('.map-ui .map-chip', 'els => els.map((e) => e.innerText.trim())')
    check(chips == ['Ruta'] and 'Ruta del día' not in app.page.inner_text('body'), '«Ruta del día» ahora es «Ruta», y ya no está «Distancias»: %s' % chips)
    attr = app.page.locator('.leaflet-control-attribution')
    small = attr.evaluate('e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }')
    check(small[0] <= 30 and small[1] <= 30, 'los créditos del mapa, en pequeño: una «i» (%s)' % small)
    attr.click()
    app.page.wait_for_timeout(200)
    check('OpenStreetMap' in attr.inner_text() and attr.evaluate('e => e.getBoundingClientRect().width') > 60, 'al tocar la «i» se leen los créditos enteros')
    attr.click()
    check(not app.page.locator('.map-ui .route-chip .badge').is_visible(), 'sin paradas, «Ruta» no lleva número')
    app.page.evaluate("""() => { const s = window.__app.store; Object.values(s.state.clients).filter((c) => c.lat).slice(0, 2).forEach((c) => s.addToRoute(c.id)); }""")
    app.page.wait_for_timeout(300)
    check(app.page.inner_text('.map-ui .route-chip .badge') == '2', 'con 2 paradas, «Ruta» lleva un 2')
    # Buscador más fino, con los botones fáciles de tocar y la letra de 16 px o más
    app.page.fill('.map-search input', 'zzz')
    app.page.wait_for_timeout(200)
    bar = rect(app, '.map-search .search')
    dots = rect(app, '.map-search button[aria-label="Ajustes"]')
    clr = rect(app, '.map-search button[aria-label="Borrar búsqueda"]')
    fs = app.page.eval_on_selector('.map-search input', 'e => parseFloat(getComputedStyle(e).fontSize)')
    alto = bar['b'] - bar['t']
    check(alto <= 58, 'el buscador del mapa es más fino (%.0f px; antes 65)' % alto)
    check(min(dots['b'] - dots['t'], dots['r'] - dots['l'], clr['b'] - clr['t'], clr['r'] - clr['l']) >= 44 and fs >= 16,
          'sus botones miden 44 px o más y la letra %s px' % fs)
    check(clr['t'] >= bar['t'] and clr['b'] <= bar['b'] and clr['r'] <= bar['r'], 'la X de borrar cabe dentro de la barra')
    check(dots['l'] >= bar['r'] and abs(dots['t'] - bar['t']) < 1.5 and abs(dots['b'] - bar['b']) < 1.5, 'los tres puntos van fuera de la barra, a su derecha e igual de altos')
    app.page.fill('.map-search input', '')
    eye = rect(app, '.map-ui .map-eye')
    check(abs(eye['t'] - bar['t']) < 1.5 and abs(eye['b'] - bar['b']) < 1.5, 'el ojo, igual de alto que el buscador: %s %s' % (eye, bar))
    check(bar['r'] <= eye['l'] and eye['r'] <= dots['l'], 'en la fila: buscador, ojo y, al final, los tres puntos')
    app.shot('110-movil-mapa-fino')
    # Los avisos pasajeros se quedan: colocando clientes y sin conexión
    app.page.evaluate("""async () => { const g = (await import('./js/geoqueue.js')).geo; g.running = true; g.total = 10; g.done = 4; window.__app.store.emit('geo-progress'); }""")
    app.page.wait_for_timeout(200)
    check('Ubicando clientes en el mapa: 4 de 10' in app.page.inner_text('.map-ui .map-banner'), 'el aviso de «Ubicando clientes» se queda')
    ch = app.page.eval_on_selector_all('.map-ui .map-chip', 'els => els.map((e) => { const r = e.getBoundingClientRect(); return {l: r.left, t: r.top, r: r.right, b: r.bottom}; })')
    bn = rect(app, '.map-ui .map-banner')
    check(all(c['b'] <= bn['t'] for c in ch), 'y va debajo de los chips')
    app.page.evaluate("""async () => { const g = (await import('./js/geoqueue.js')).geo; g.running = false; g.offline = true; window.__app.store.emit('geo'); }""")
    app.page.wait_for_timeout(200)
    check('Sin conexión' in app.page.inner_text('.map-ui .map-banner'), 'y el de «Sin conexión», también')
    app.page.evaluate("""async () => { const g = (await import('./js/geoqueue.js')).geo; g.offline = false; window.__app.store.emit('geo'); }""")
    app.page.wait_for_timeout(200)
    check(app.page.locator('.map-ui .map-banner').count() == 0, 'al acabar se quitan')
    app.page.locator('.map-ui .route-chip').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/ruta') and app.page.inner_text('#panel .view-header h1') == 'Ruta', 'en el móvil, «Ruta» abre la ruta')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

    # ----- Ordenador -----
    app = App(pw, width=1366, height=820, mobile=False)
    app.open('#/clientes')
    add_named_clients(app, NOMBRES_LETRAS[:12], bad=3)
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_selector('.letter-head')
    app.page.wait_for_timeout(700)
    # El saludo al abrir va sobre el mapa, debajo de «Ruta» y el ojo, sin taparlos
    app.page.wait_for_selector('.greeting')
    g = rect(app, '.greeting')
    tapa = [s_ for s_ in ('#map-controls .route-chip', '#map-controls .map-eye', '.list-tools .search') if overlap(g, rect(app, s_))]
    check(not tapa and g['l'] >= rect(app, '#map-wrap')['l'], 'el saludo sale sobre el mapa sin tapar «Ruta», el ojo ni el buscador: %s %s' % (g, tapa))
    no_greeting(app)
    ruta = app.page.locator('#map-controls .route-chip')
    ojo = app.page.locator('#map-controls .map-eye')
    add = app.page.locator('#map-controls .fab-add')
    check(ruta.is_visible() and ruta.inner_text().strip() == 'Ruta' and ojo.is_visible() and add.is_visible(),
          'sobre el mapa del ordenador: «Ruta», el ojo y «Añadir»')
    check(ojo.get_attribute('aria-label') == 'Ocultar visitados' and ojo.inner_text().strip() == '', 'el ojo, sin texto, dice «Ocultar visitados»')
    check(app.page.locator('#map-overlay .map-search').count() == 0 and app.page.locator('.map-chip:visible', has_text='Distancias').count() == 0
          and app.page.locator('button[aria-label="Dónde estoy"]:visible').count() == 0,
          'sin buscador sobre el mapa, sin «Distancias» y sin «Dónde estoy»')
    m = rect(app, '#map-wrap')
    r = rect(app, '#map-controls .route-chip')
    e = rect(app, '#map-controls .map-eye')
    a = rect(app, '#map-controls .fab-add')
    check(r['l'] - m['l'] < 30 and r['t'] - m['t'] < 30, '«Ruta» arriba a la izquierda del mapa: %s' % r)
    check(m['r'] - e['r'] < 30 and e['t'] - m['t'] < 30, 'el ojo arriba a la derecha: %s' % e)
    check(abs((r['t'] + r['b']) / 2 - (e['t'] + e['b']) / 2) < 2, 'los dos a la misma altura')
    otros = {'zoom': rect(app, '.leaflet-control-zoom'), 'créditos': rect(app, '.leaflet-control-attribution'), 'Añadir': a}
    choques = [(n, k) for n, b in (('Ruta', r), ('ojo', e)) for k, o in otros.items() if overlap(b, o)]
    check(not choques, 'no se montan con los botones de acercar, los créditos ni «Añadir»: %s' % choques)
    check(not app.page.locator('#map-controls .route-chip .badge').is_visible(), 'sin paradas, sin número')
    app.shot('111-pc-mapa-botones')
    # El ojo esconde los visitados, como en el móvil
    pts = app.page.evaluate("""() => {
      const s = window.__app.store;
      const all = Object.values(s.state.clients).filter((c) => c.lat).sort((a, b) => a.lat - b.lat).slice(3, 6);
      s.addVisit(all[1].id);
      return all.map((c) => [c.lat, c.lng]);
    }""")
    app.page.wait_for_timeout(400)
    app.page.evaluate("async (pts) => { (await import('./js/map.js')).fitPoints(pts, 120); }", pts)
    app.page.wait_for_timeout(1500)
    fills = lambda: app.page.evaluate("() => [...document.querySelectorAll('.pin-face svg > path:first-child')].map((p) => p.getAttribute('fill'))")
    check('#2ba376' in fills(), 'se ve el visitado en verde: %s' % fills())
    ojo.click()
    app.page.wait_for_timeout(900)
    check('#2ba376' not in fills() and ojo.get_attribute('aria-label') == 'Mostrar visitados' and app.state()['settings'].get('ocultarVisitados') is True,
          'el ojo del ordenador esconde el visitado y se guarda: %s' % fills())
    app.shot('112-pc-ojo')
    # Con «Ruta» se abre la ruta en el panel y los botones se quedan
    app.page.evaluate("""() => { const s = window.__app.store; Object.values(s.state.clients).filter((c) => c.lat).slice(0, 2).forEach((c) => s.addToRoute(c.id)); }""")
    app.page.wait_for_timeout(300)
    check(app.page.inner_text('#map-controls .route-chip .badge') == '2', 'con 2 paradas, «Ruta» lleva un 2')
    ruta.click()
    app.page.wait_for_timeout(600)
    check(app.page.url.endswith('#/ruta') and app.page.inner_text('#panel .view-header h1') == 'Ruta'
          and app.page.locator('#panel .view-header button[aria-label="Volver"]').count() == 1, '«Ruta» abre la ruta en el panel, con flecha de volver')
    check(ruta.is_visible() and ojo.is_visible() and add.is_visible(), 'con la ruta abierta siguen «Ruta», el ojo y «Añadir»')
    app.shot('113-pc-ruta')
    ruta.click()
    app.page.wait_for_timeout(400)
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.url.endswith('#/clientes') and app.page.locator('.letter-head').count() > 0, 'pulsar «Ruta» otra vez no hace nada: un «Volver» lleva a la lista')
    app.page.locator('.list-tools button[aria-label="Ajustes"]').click()
    app.page.wait_for_timeout(500)
    check(app.page.inner_text('#panel .view-header h1') == 'Ajustes' and ruta.is_visible() and ojo.is_visible(), 'con Ajustes abierto, también')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    app.page.locator('.client-row', has_text='Bar Pepe').click()
    app.page.wait_for_timeout(600)
    check(app.page.inner_text('#panel .view-header h1') == 'Bar Pepe' and ruta.is_visible() and ojo.is_visible(), 'y con la ficha')
    # Colocando un punto a mano, creando o editando: se apartan
    app.page.locator('#panel .btn', has_text='Mover en el mapa').click()
    app.page.wait_for_timeout(400)
    check(not ruta.is_visible() and not ojo.is_visible(), 'mientras se mueve un cliente en el mapa no salen «Ruta» ni el ojo')
    app.page.locator('#panel .btn', has_text='Cancelar').click()
    app.page.wait_for_timeout(400)
    check(ruta.is_visible() and ojo.is_visible(), 'al cancelar vuelven')
    app.page.goto(BASE + '#/nuevo')
    app.page.wait_for_timeout(500)
    check(not ruta.is_visible() and not ojo.is_visible() and not add.is_visible(), 'creando un cliente no sale ninguno')
    app.page.locator('#panel .view-header button[aria-label="Volver"]').click()
    app.page.wait_for_timeout(500)
    check(ruta.is_visible() and ojo.is_visible() and add.is_visible(), 'al salir vuelven')
    # «Ver en el mapa» desde la tabla: ni ruta ni visitados que esconder
    app.page.goto(BASE + '#/tabla')
    app.page.wait_for_timeout(600)
    app.page.evaluate("""async () => { const ids = Object.values(window.__app.state.clients).filter((c) => c.lat).slice(0, 2).map((c) => c.id);
      (await import('./js/selection.js')).showOnMap(ids); window.__app.navigate('#/mapa?tabla=1'); }""")
    app.page.wait_for_selector('.map-tabla-bar')
    app.page.wait_for_timeout(500)
    check(not ruta.is_visible() and not ojo.is_visible(), 'en «Ver en el mapa» desde la tabla no salen «Ruta» ni el ojo')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(500)
    check(ruta.is_visible() and ojo.is_visible(), 'y de vuelta en la lista, sí')
    # Al estrechar la ventana, el ojo del móvil sigue igual (el mismo ajuste)
    app.page.set_viewport_size({'width': 412, 'height': 820})
    app.page.wait_for_timeout(500)
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(600)
    check(not app.page.locator('#map-controls').is_visible() and app.page.locator('.map-ui .map-eye').get_attribute('aria-label') == 'Mostrar visitados'
          and app.page.inner_text('.map-ui .route-chip .badge') == '2', 'al estrecharla salen los del móvil, con el mismo ojo y el mismo número')
    app.page.locator('.map-ui .map-eye').click()
    app.page.wait_for_timeout(300)
    app.page.set_viewport_size({'width': 1366, 'height': 820})
    app.page.wait_for_timeout(700)
    check(ojo.is_visible() and ojo.get_attribute('aria-label') == 'Ocultar visitados', 'y al ensancharla, el ojo del ordenador sabe lo que se cambió en el estrecho')
    app.page.evaluate('() => window.__app.store.clearRoute()')
    app.page.wait_for_timeout(300)
    check(not app.page.locator('#map-controls .route-chip .badge').is_visible(), 'al vaciar la ruta se quita el número')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

    # ----- Ordenador sin clientes: solo «Añadir» (como el móvil, que sin clientes no enseña «Ruta» ni el ojo) -----
    app = App(pw, width=1366, height=820, mobile=False)
    app.open('#/clientes')
    app.page.wait_for_timeout(500)
    check(app.page.locator('#map-controls .fab-add').is_visible() and not app.page.locator('#map-controls .route-chip').is_visible()
          and not app.page.locator('#map-controls .map-eye').is_visible(), 'sin clientes: «Añadir», sin «Ruta» ni el ojo')
    add_named_clients(app, NOMBRES_LETRAS[:2])
    app.page.wait_for_timeout(400)
    check(app.page.locator('#map-controls .route-chip').is_visible() and app.page.locator('#map-controls .map-eye').is_visible(), 'al llegar clientes, salen')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


def scenario_offline_map_cellular(pw):
    print('Escenario: el mapa sin internet solo se baja al pulsar, y con datos del móvil pregunta antes')
    app = App(pw)
    app.page.add_init_script(COUNT_MAP_FETCHES)
    app.page.add_init_script(fake_connection('cellular', False))
    app.open('#/mas')
    app.page.wait_for_selector('text=Mapa sin internet: sin guardar', timeout=15000)
    app.page.wait_for_timeout(6000)  # más que la espera de arranque de la versión que lo bajaba sola
    check(saved_tiles(app) == 0 and app.page.evaluate('() => window.__mapFetches') == 0, 'sin pulsar no se baja nada')
    app.page.locator('#panel .map-save .menu-item').click()
    app.page.wait_for_selector('.modal', timeout=3000)
    modal = app.page.inner_text('.modal')
    check('Estás con datos del móvil' in modal and 'Guardar el mapa gasta unos 40 MB. ¿Guardar igualmente?' in modal, 'con datos del móvil pregunta antes: ' + modal.replace('\n', ' / '))
    app.shot('59c-mapa-con-datos-del-movil')
    app.page.locator('.modal button', has_text='No, cancelar').click()
    app.page.wait_for_timeout(1500)
    check(saved_tiles(app) == 0 and app.page.evaluate('() => window.__mapFetches') == 0, 'con «No, cancelar» no se baja nada')
    check('Mapa sin internet: sin guardar' in app.page.inner_text('#panel'), 'y sigue «sin guardar»')
    # Pide ahorrar datos: también pregunta; con «Sí, guardar» se guarda
    app.page.evaluate(fake_connection('wifi', True))
    app.page.locator('#panel .map-save .menu-item').click()
    app.page.wait_for_selector('.modal', timeout=3000)
    check('Estás con datos del móvil' in app.page.inner_text('.modal'), 'con ahorro de datos también pregunta')
    app.page.locator('.modal button', has_text='Sí, guardar').click()
    app.page.wait_for_selector('text=Mapa sin internet: guardado el ' + hoy_es(), timeout=90000)
    check(saved_tiles(app) > 50, 'con «Sí, guardar» se guarda')
    # Con wifi no pregunta
    app.page.evaluate(fake_connection('wifi', False))
    app.page.locator('#panel .map-save .menu-item').click()
    app.page.wait_for_timeout(800)
    check(app.page.locator('.modal').count() == 0, 'con wifi no pregunta')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()


# Antes de que corra ningún script de la página: apunta el tema que tiene <html> en cuanto aparece
# <body> (antes de pintar nada) y el fondo al terminar de leer la página (antes de que arranque la app)
TEMA_AL_PINTAR = """
window.__temaAlPintar = null;
new MutationObserver((ms, obs) => {
  if (document.body) { window.__temaAlPintar = document.documentElement.getAttribute('data-tema') || 'ninguno'; obs.disconnect(); }
}).observe(document, { childList: true, subtree: true });
document.addEventListener('DOMContentLoaded', () => { window.__fondoAlLeer = getComputedStyle(document.body).backgroundColor; });
"""
FONDO_OSCURO, FONDO_CLARO, TEXTO_OSCURO = 'rgb(17, 29, 41)', 'rgb(248, 244, 240)', 'rgb(28, 43, 58)'


def tema_ahora(app):
    return app.page.evaluate("""() => ({
      attr: document.documentElement.getAttribute('data-tema'),
      fondo: getComputedStyle(document.body).backgroundColor,
      texto: getComputedStyle(document.body).color,
      meta: document.querySelector('meta[name="theme-color"]').content,
      copia: localStorage.getItem('mis-clientes-tema'),
      ajuste: window.__app.state.settings.tema,
    })""")


# Contraste del texto de ejemplo de un campo con el fondo que tiene debajo (el del campo o, si es
# transparente, el de su caja)
PLACEHOLDER_CONTRASTE = """(sel) => {
  const el = document.querySelector(sel);
  const rgb = (s) => (s.match(/[\\d.]+/g) || []).map(Number);
  const lum = (c) => { const t = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]; };
  let bg = null;
  for (let e = el; e && !bg; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || c[3] >= 0.99) bg = c; }
  const fg = rgb(getComputedStyle(el, '::placeholder').color);
  const [x, y] = [lum(fg), lum(bg || [255, 255, 255])];
  return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
}"""


def tema_boton(app, nombre):
    fila = app.page.locator('#panel .field').filter(has=app.page.locator('label', has_text=re.compile('^Tema$')))
    return fila.get_by_role('button', name=nombre, exact=True)


def scenario_tema(pw):
    print('Escenario: tema claro u oscuro desde Ajustes, sin destello al abrir')
    app = App(pw)
    app.ctx.add_init_script(TEMA_AL_PINTAR)
    app.open()
    load_demo(app)
    t = tema_ahora(app)
    check(t['attr'] is None and t['fondo'] == FONDO_OSCURO and t['ajuste'] == 'oscuro' and t['meta'] == '#0F1A24',
          'por defecto, oscuro como siempre: %s' % t)
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_timeout(400)
    check(app.page.locator('#panel .field label', has_text=re.compile('^Tema$')).count() == 1, 'en Ajustes, la fila «Tema»')
    check(tema_boton(app, 'Oscuro').get_attribute('aria-pressed') == 'true' and tema_boton(app, 'Claro').get_attribute('aria-pressed') == 'false',
          'con «Oscuro» elegido y «Claro» al lado')
    tema_boton(app, 'Claro').click()
    app.page.wait_for_timeout(300)
    t = tema_ahora(app)
    check(t['attr'] == 'claro' and t['ajuste'] == 'claro' and tema_boton(app, 'Claro').get_attribute('aria-pressed') == 'true',
          '«Claro» se aplica al momento: <html data-tema="claro">')
    check(t['fondo'] == FONDO_CLARO and t['texto'] == TEXTO_OSCURO, 'fondo claro y letra oscura: %s / %s' % (t['fondo'], t['texto']))
    check(t['meta'] == '#FFFFFF' and t['copia'] == 'claro', 'la barra del sistema en blanco y la copia para el arranque guardada')
    app.shot('tema-claro-ajustes')
    # Las pantallas principales del móvil en claro
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(900)
    no_greeting(app)
    tabs = app.page.eval_on_selector_all('#tabs .tab', 'els => els.map((t) => [t.getAttribute("aria-current"), getComputedStyle(t).color])')
    check(dict(tabs).get('page') == TEXTO_OSCURO and dict(tabs).get(None) == 'rgb(90, 104, 118)',
          'en claro, la pestaña elegida con la letra azul noche y la otra en gris: %s' % tabs)
    ratio = app.page.evaluate(PLACEHOLDER_CONTRASTE, '.map-search input')
    check(ratio >= 4.5, 'el texto de ejemplo del buscador del mapa se lee (%s:1)' % ratio)
    app.shot('tema-claro-mapa')
    app.page.fill('.map-search input', 'ruiz')
    app.page.wait_for_timeout(300)
    app.page.locator('.search-results button').first.click()
    app.page.wait_for_timeout(700)
    app.shot('tema-claro-tarjeta')
    app.page.locator('.sheet a.action', has_text='Llamar').click()
    app.page.wait_for_timeout(300)
    check('¿Llamar a Gestoría Ruiz?' in app.page.inner_text('#modal-root'), 'el aviso «¿Llamar…?» también en claro')
    app.shot('tema-claro-seguro')
    app.page.locator('.modal button', has_text='No, cancelar').click()
    app.page.wait_for_timeout(300)
    app.page.locator('.sheet .action', has_text='Ficha').click()
    app.page.wait_for_timeout(700)
    app.shot('tema-claro-ficha')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(500)
    ratio = app.page.evaluate(PLACEHOLDER_CONTRASTE, '.list-tools .search input')
    check(ratio >= 4.5, 'y el del buscador de Clientes (%s:1)' % ratio)
    app.shot('tema-claro-lista')
    # Al volver a abrir: ya en claro antes de pintar (sin destello oscuro) y se mantiene
    app.page.reload()
    app.page.wait_for_selector(READY, state='attached')
    app.page.wait_for_timeout(600)
    pinta = app.page.evaluate('() => [window.__temaAlPintar, window.__fondoAlLeer]')
    check(pinta[0] == 'claro', 'al abrir, <html> ya está en claro antes de pintar nada: %s' % pinta[0])
    check(pinta[1] == FONDO_CLARO, 'y el fondo ya es claro antes de que arranque la app: %s' % pinta[1])
    t = tema_ahora(app)
    check(t['attr'] == 'claro' and t['ajuste'] == 'claro' and t['fondo'] == FONDO_CLARO, 'después de cargar sigue en claro')
    # Manda el ajuste guardado: con una copia vieja en «claro» y el ajuste en «oscuro», queda oscuro
    app.page.evaluate("() => { window.__app.store.setSetting('tema', 'oscuro'); window.__app.store.flush(); localStorage.setItem('mis-clientes-tema', 'claro'); }")
    app.page.wait_for_timeout(400)
    app.page.reload()
    app.page.wait_for_selector(READY, state='attached')
    app.page.wait_for_timeout(600)
    t = tema_ahora(app)
    check(t['attr'] is None and t['fondo'] == FONDO_OSCURO and t['copia'] == 'oscuro', 'el ajuste guardado manda sobre la copia: %s' % t)
    # Vuelta a «Oscuro» desde Ajustes
    app.page.evaluate("() => window.__app.store.setSetting('tema', 'claro')")
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_timeout(400)
    tema_boton(app, 'Oscuro').click()
    app.page.wait_for_timeout(300)
    t = tema_ahora(app)
    check(t['attr'] is None and t['fondo'] == FONDO_OSCURO and t['meta'] == '#0F1A24' and t['copia'] == 'oscuro' and t['ajuste'] == 'oscuro',
          '«Oscuro» lo devuelve todo como estaba: %s' % t)
    app.page.reload()
    app.page.wait_for_selector(READY, state='attached')
    app.page.wait_for_timeout(500)
    check(app.page.evaluate('() => window.__temaAlPintar') == 'ninguno' and tema_ahora(app)['fondo'] == FONDO_OSCURO, 'y al abrir, oscuro desde el principio')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()

    # Ordenador: la misma fila en Ajustes; lista con el mapa, tabla y «Por revisar» en claro
    app = App(pw, width=1366, height=820, mobile=False)
    app.open('#/clientes')
    load_demo(app)
    app.page.evaluate("""() => {
      const s = window.__app.store;
      const c = Object.values(s.state.clients).find((x) => x.lat);
      c.revisar = { fecha: new Date().toISOString(), cambios: [{ field: 'telefono', label: 'Teléfono', despues: '600000002' }], coords: null };
      s.save('clients');
    }""")
    app.page.goto(BASE + '#/mas')
    app.page.wait_for_timeout(400)
    tema_boton(app, 'Claro').click()
    app.page.wait_for_timeout(300)
    t = tema_ahora(app)
    check(t['attr'] == 'claro' and t['fondo'] == FONDO_CLARO, 'en el ordenador, «Claro» en Ajustes también')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(900)
    no_greeting(app)
    app.shot('tema-claro-pc-lista')
    app.page.locator('.client-row').first.click()
    app.page.wait_for_timeout(600)
    ratio = app.page.evaluate(PLACEHOLDER_CONTRASTE, 'textarea[aria-label="Nueva nota"]')
    check(ratio >= 4.5, 'en el ordenador, el texto de ejemplo de la nota de la ficha se lee (%s:1)' % ratio)
    app.page.goto(BASE + '#/tabla')
    app.page.wait_for_selector('table.grid-table tbody tr')
    app.page.wait_for_timeout(400)
    ratio = app.page.evaluate(PLACEHOLDER_CONTRASTE, '.tbl-tools .search input')
    check(ratio >= 4.5, 'y el del buscador de la tabla (%s:1)' % ratio)
    app.shot('tema-claro-pc-tabla')
    app.page.goto(BASE + '#/revisar')
    app.page.wait_for_timeout(500)
    check(app.page.locator('.conflict-card').count() == 1, '«Por revisar» con su tarjeta Nuevo/Antiguo')
    app.shot('tema-claro-pc-revisar')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors))
    app.close()



CARA_SPY = """() => {
  window.__caras = 0;
  if (window.__spy) return;
  window.__spy = true;
  const orig = document.startViewTransition.bind(document);
  document.startViewTransition = (cb) => {
    const t = orig(cb);
    t.ready.then(() => {
      window.__caras += document.getAnimations().filter((a) => ((a.effect && a.effect.pseudoElement) || '').includes('(cara)')).length;
    }).catch(() => {});
    return t;
  };
}"""


def caras(app):
    return app.page.evaluate('() => window.__caras')


def marcadas(app):
    return app.page.evaluate("() => [...document.querySelectorAll('.av[data-cid]')].filter((e) => e.style.viewTransitionName).length")


def drag(app, sel, dy, steps=8, hold=0):
    b = app.page.locator(sel).first.bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    app.page.mouse.move(x, y)
    app.page.mouse.down()
    for i in range(1, steps + 1):
        app.page.mouse.move(x, y + dy * i / steps)
        app.page.wait_for_timeout(30 if not hold else 5)
    if hold:
        app.page.wait_for_timeout(hold)
    app.page.mouse.up()


def scenario_acabado(pw):
    print('Escenario: acabado (la cara viaja, la tarjeta se arrastra, tipografía y tacto)')
    app = App(pw)
    app.open()
    load_demo(app)
    no_greeting(app)

    # La cara viaja de la fila a la ficha y vuelve
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(700)
    app.page.evaluate(CARA_SPY)
    fila = app.page.locator('.client-row').first
    check(fila.locator('.av[data-cid]').count() == 1, 'las caras de la lista llevan el cliente (para viajar)')
    fila.click()
    app.page.wait_for_timeout(110)
    app.shot('140-cara-en-vuelo')
    app.page.wait_for_timeout(700)
    check(caras(app) > 0, 'al abrir la ficha desde la lista, la cara viaja')
    check(marcadas(app) == 0, 'después del viaje ninguna cara queda marcada')
    antes = caras(app)
    app.page.go_back()
    app.page.wait_for_timeout(800)
    check(caras(app) > antes, 'al volver a la lista, la cara vuelve a su fila')
    check(marcadas(app) == 0, 'tras volver ninguna cara queda marcada')

    # Tipografía y tacto
    nw = app.page.evaluate("() => { const e = document.querySelector('.client-row .sub .nw'); return e ? getComputedStyle(e).whiteSpace : null; }")
    check(nw == 'nowrap', 'la distancia de la fila no se parte por dentro')
    check(app.page.evaluate("() => getComputedStyle(document.querySelector('.client-row')).userSelect") == 'none', 'mantener pulsada una fila no selecciona su texto')
    check(app.page.evaluate("() => getComputedStyle(document.querySelector('.client-row')).touchAction") == 'manipulation', 'el doble toque sobre una fila no hace zoom')
    check(app.page.evaluate("() => getComputedStyle(document.querySelector('input')).userSelect") != 'none', 'lo escrito en los campos se sigue pudiendo seleccionar')

    # Desde la tarjeta del mapa también viaja
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(700)
    app.page.fill('.map-search input', 'ruiz')
    app.page.wait_for_timeout(300)
    app.page.locator('.search-results button').first.click()
    app.page.wait_for_timeout(800)
    app.page.evaluate(CARA_SPY)
    app.page.locator('.sheet .action', has_text='Ficha').click()
    app.page.wait_for_timeout(800)
    check(caras(app) > 0, 'al abrir la ficha desde la tarjeta del mapa, la cara viaja')
    antes = caras(app)
    app.page.go_back()
    app.page.wait_for_timeout(900)
    check(caras(app) > antes, 'al volver al mapa, la cara vuelve a su tarjeta')
    check(app.page.locator('.sheet.at-rest').count() == 1, 'al volver, la tarjeta ya está en su sitio (no vuelve a subir)')

    # La tarjeta se arrastra: poco, vuelve; mucho, se cierra
    if app.page.locator('.sheet').count() == 0:
        app.page.fill('.map-search input', 'ruiz')
        app.page.wait_for_timeout(300)
        app.page.locator('.search-results button').first.click()
        app.page.wait_for_timeout(800)
    check(app.page.locator('.sheet .drag-zone').count() == 2, 'la tarjeta se puede arrastrar desde el asa y la cabecera')
    drag(app, '.sheet-head h2', 40)
    app.page.wait_for_timeout(450)
    check(app.page.locator('.sheet').count() == 1, 'arrastrada un poco, la tarjeta no se cierra')
    check(app.page.evaluate("() => document.querySelector('.sheet').style.transform") == '', 'y vuelve a su sitio')
    drag(app, '.sheet-head h2', 40, steps=3, hold=600)
    app.page.wait_for_timeout(450)
    check(app.page.locator('.sheet').count() == 1, 'un tirón corto que se para antes de soltar no la cierra')
    drag(app, '.sheet-grip', 220)
    app.page.wait_for_timeout(500)
    check(app.page.locator('.sheet').count() == 0, 'arrastrada hacia abajo, la tarjeta se cierra')
    check(app.page.locator('.fab-add:visible').count() >= 1, 'al cerrarla vuelve el botón de añadir')
    app.shot('141-tarjeta-cerrada-arrastrando')
    # Si mientras baja se abre otro cliente, la tarjeta del nuevo no se cierra
    app.page.fill('.map-search input', 'ruiz')
    app.page.wait_for_timeout(300)
    app.page.locator('.search-results button').first.click()
    app.page.wait_for_timeout(700)
    drag(app, '.sheet-grip', 220)
    app.page.fill('.map-search input', 'gil')
    app.page.locator('.search-results button').first.click()
    app.page.wait_for_timeout(600)
    check(app.page.locator('.sheet h2').count() == 1 and 'Gil' in app.page.locator('.sheet h2').inner_text(), 'abrir otro cliente mientras baja la tarjeta no cierra la del nuevo')

    # Con movimiento reducido, nada vuela
    app.page.emulate_media(reduced_motion='reduce')
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(600)
    app.page.evaluate(CARA_SPY)
    app.page.locator('.client-row').first.click()
    app.page.wait_for_timeout(600)
    check(caras(app) == 0, 'con movimiento reducido la cara no vuela')
    app.close()

    # Centrar un cliente mientras el mapa no tiene tamaño (al cambiar de pantalla) no da errores
    pc = App(pw, width=1280, height=800, mobile=False)
    pc.open()
    pc.page.wait_for_timeout(1200)
    pc.page.evaluate("""async () => { const m = await import('./js/map.js'); const el = document.getElementById('map');
      el.style.display = 'none'; m.focusPoint(43.36, -8.41); await new Promise((r) => setTimeout(r, 200)); el.style.display = ''; }""")
    pc.page.wait_for_timeout(1500)
    check(not pc.errors, 'centrar el mapa sin tamaño espera a tenerlo (sin «Invalid LatLng»): ' + '; '.join(pc.errors)[:300])
    pc.close()



def drag_xy(app, sel, dx, dy, steps=8):
    b = app.page.locator(sel).first.bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    app.page.mouse.move(x, y)
    app.page.mouse.down()
    for i in range(1, steps + 1):
        app.page.mouse.move(x + dx * i / steps, y + dy * i / steps)
        app.page.wait_for_timeout(25)
    app.page.mouse.up()


def scenario_fijo(pw):
    print('Escenario: la página no se desplaza (el mapa ni la barra de abajo suben la app)')
    app = App(pw)
    app.open()
    no_greeting(app)
    r = app.page.evaluate("""() => { const se = document.scrollingElement; se.scrollTop = 300; window.scrollTo(0, 300);
      const t = document.getElementById('tabs').getBoundingClientRect();
      return { top: se.scrollTop + window.scrollY, pos: getComputedStyle(document.body).position, tabsBottom: Math.round(t.bottom), h: innerHeight,
        appH: Math.round(document.getElementById('app').getBoundingClientRect().height) }; }""")
    check(r['top'] == 0 and r['pos'] == 'fixed', f'la página no se desplaza ({r})')
    check(r['tabsBottom'] == r['h'] and r['appH'] == r['h'], 'la barra de abajo queda pegada abajo y la app ocupa la pantalla justa')
    load_demo(app)
    app.page.goto(BASE + '#/clientes')
    app.page.wait_for_timeout(700)
    antes = app.page.evaluate("() => document.getElementById('panel').scrollTop")
    app.page.mouse.wheel(0, 600)
    app.page.wait_for_timeout(400)
    check(app.page.evaluate("() => document.getElementById('panel').scrollTop") > antes, 'la lista sigue desplazándose por dentro')
    check(app.page.evaluate("() => document.scrollingElement.scrollTop") == 0, 'y la página no se mueve')
    app.close()


def scenario_pro(pw):
    print('Escenario: informe de fallos para Samuel y «Novedades» para su padre')
    app = App(pw, news=True)
    app.open()
    app.page.wait_for_timeout(7500)
    check(app.page.locator('#modal-root .news').count() == 0, 'en un móvil recién estrenado no salen novedades antiguas')
    check(app.page.evaluate("() => localStorage.getItem('mis-clientes-novedades')") == app.page.evaluate("async () => (await import('./js/novedades.js')).NOVEDADES[0].id"),
          'y quedan como vistas')
    # Con clientes (como el móvil de su padre al llegar esta versión) sí salen, una vez
    load_demo(app)
    app.page.evaluate("() => localStorage.removeItem('mis-clientes-novedades')")
    app.page.reload()
    app.page.locator('#modal-root .news').wait_for(state='visible', timeout=15000)
    check(app.page.locator('#modal-root .news li').count() >= 1, 'tras actualizar, sale «Novedades» con lo que ha cambiado')
    app.shot('160-novedades')
    app.page.locator('#modal-root .news button', has_text='Entendido').click()
    app.page.wait_for_timeout(300)
    app.page.reload()
    app.page.wait_for_timeout(8000)
    check(app.page.locator('#modal-root .news').count() == 0, 'y no vuelve a salir')
    # Un fallo inesperado queda apuntado para Samuel (una vez), el ruido de red no
    app.page.evaluate("""() => {
      setTimeout(() => { throw new Error('prueba de fallo e2e'); }, 0);
      setTimeout(() => { throw new Error('prueba de fallo e2e'); }, 10);
      Promise.reject(new Error('promesa e2e'));
      Promise.reject(new TypeError('Failed to fetch'));
    }""")
    app.page.wait_for_timeout(600)
    fallos = [a for a in (app.state().get('avisos') or []) if a.get('tipo') == 'fallo']
    msgs = [a['mensaje'] for a in fallos]
    check(msgs.count('prueba de fallo e2e') == 1 and 'promesa e2e' in msgs and not any('Failed to fetch' in m for m in msgs),
          'los fallos inesperados se apuntan para Samuel, una vez y sin el ruido de red: %s' % msgs)
    check(all(a['detalles'].get('version') and a['aparato'] == 'móvil' for a in fallos), 'con la versión y el aparato')
    app.close()


def scenario_repaso(pw):
    print('Escenario: repaso general (sin cobertura, nombres largos, novedades sin molestar)')
    app = App(pw, width=360, height=740, news=True)
    app.open()
    load_demo(app)
    p = app.page
    # Se instala y, con el servidor caído, se abre con lo guardado y sin esperar
    p.evaluate("""async () => { await navigator.serviceWorker.register('sw.js'); const r = await navigator.serviceWorker.ready;
      while (!r.active || r.active.state !== 'activated') await new Promise((f) => setTimeout(f, 100)); }""")
    ver = p.evaluate("async () => { const k = (await caches.keys()).filter((x) => x.startsWith('app-')); const t = await (await (await caches.open(k[0])).match('js/version.js')).text(); return [k, t]; }")
    check(len(ver[0]) == 1 and ver[0][0][4:] in ver[1], 'la copia guardada es entera y de una sola versión')
    app.ctx.set_offline(True)
    t0 = time.time()
    p.reload()
    p.wait_for_selector('#tabs .tab', timeout=30000)
    check(time.time() - t0 < 4, 'sin conexión la app se abre sin esperar (%.1f s)' % (time.time() - t0))
    app.ctx.set_offline(False)
    p.evaluate("async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); }")

    # Novedades: no interrumpe a quien está escribiendo; sale al volver al mapa
    p.evaluate("() => localStorage.removeItem('mis-clientes-novedades')")
    p.goto(BASE + '#/nuevo')
    p.reload()
    p.wait_for_timeout(11500)
    check(p.locator('#modal-root .news').count() == 0, '«Novedades» no sale encima de un formulario')
    p.goto(BASE + '#/mapa')
    p.locator('#modal-root .news').wait_for(state='visible', timeout=8000)
    check(True, 'y sale al volver al mapa')
    p.locator('#modal-root .news button', has_text='Entendido').click()
    p.wait_for_timeout(500)

    # El nombre largo se lee entero en la ficha; el formulario no se sale de la pantalla
    largo = 'ADAPTALIA ESPECIALIDADES DE EXTERNALIZACION SL'
    cid = p.evaluate("(n) => { const s = window.__app.store; const c = s.activeClients()[0]; s.updateClient(c.id, { nombre: n }); return c.id; }", largo)
    p.goto(BASE + '#/cliente/' + cid)
    p.wait_for_timeout(900)
    h1 = p.evaluate("() => { const e = document.querySelector('.view-header h1'); return [e.innerText, e.scrollHeight <= e.clientHeight + 1, e.scrollWidth <= e.clientWidth + 1]; }")
    check(h1 == [largo, True, True], 'el nombre largo se lee entero en la ficha: %s' % h1)
    app.shot('170-nombre-largo')
    for letra in ('normal', 'muy-grande'):
        p.evaluate("(f) => window.__app.store.setSetting('font', f)", letra)
        p.goto(BASE + '#/cliente/' + cid + '/editar')
        p.wait_for_timeout(900)
        ancho = p.evaluate("() => Math.max(...[...document.querySelectorAll('.cara-row, .cara-row *')].filter((e) => !e.closest('svg')).map((e) => e.getBoundingClientRect().right))")
        check(ancho <= 361, f'la elección de cara cabe en el móvil estrecho con letra {letra} ({ancho:.0f})')
        p.goto(BASE + '#/cliente/' + cid)
        p.wait_for_timeout(500)
    p.evaluate("() => window.__app.store.setSetting('font', 'normal')")
    app.close()


def scenario_ubicacion(pw):
    print('Escenario: sin permiso de ubicación (la tarjeta «Ver dónde estás»)')
    app = App(pw, geo=None)
    app.ctx.add_init_script("""(() => {
      const err = (fail) => setTimeout(() => fail({ code: 1, message: 'denied' }), 50);
      navigator.geolocation.watchPosition = (ok, fail) => { err(fail); return 1; };
      navigator.geolocation.getCurrentPosition = (ok, fail) => err(fail);
      navigator.geolocation.clearWatch = () => {};
    })();""")
    app.open()
    no_greeting(app)
    # Sin clientes no hay buscador arriba: los mensajes suben al margen de arriba
    app.page.evaluate("async () => (await import('./js/ui.js')).toast('Prueba de mensaje')")
    app.page.wait_for_timeout(300)
    t = rect(app, '#toast-root .toast')
    check(t['t'] <= 30, 'sin buscador arriba, el mensaje sale pegado al margen de arriba (%s)' % t)
    load_demo(app)
    app.page.goto(BASE + '#/mapa')
    app.page.wait_for_timeout(900)
    no_greeting(app)
    app.page.locator('.map-ui button[aria-label="Dónde estoy"]').click()
    app.page.wait_for_timeout(600)
    modal = app.page.locator('#modal-root .location-help')
    check(modal.is_visible() and 'Ver dónde estás' in modal.inner_text(), 'al tocar «Dónde estoy» sin permiso sale «Ver dónde estás»')
    uno = app.page.evaluate("() => 'HTMLGeolocationElement' in window")
    if uno:
        check(app.page.locator('#modal-root geolocation').count() == 1, 'con el botón de ubicación del navegador, basta un toque')
        app.page.wait_for_timeout(1200)
        info = app.page.evaluate("() => { const g = document.querySelector('#modal-root geolocation'); return [g.isValid, g.invalidReason, g.position === undefined ? 'sinpos' : 'pos']; }")
        valido = info[0] is not False
        check(valido, 'y el navegador no lo desactiva (nada lo emborrona por detrás)')
        check(app.page.locator('#modal-root .steps li').count() == 3, 'debajo, los pasos a mano por si no funciona')
    else:
        check(app.page.locator('#modal-root .steps li').count() == 3, 'tres pasos para activarla')
        check(app.page.locator('#modal-root button', has_text='probar otra vez').count() == 1, 'y «Ya está, probar otra vez»')
    app.shot('150-ver-donde-estas')
    app.page.locator('#modal-root button', has_text='Ahora no').click()
    app.page.wait_for_timeout(400)
    check(app.page.locator('#modal-root .location-help').count() == 0, '«Ahora no» la cierra')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors)[:300])
    app.close()


def scenario_saludo(pw):
    print('Escenario: saludo (según la hora, se quita deslizándolo o tocándolo)')
    app = App(pw)
    app.open()
    g = app.page.locator('.greeting')
    g.wait_for(state='visible', timeout=12000)
    texto = g.inner_text()
    hora = app.page.evaluate('() => new Date().getHours()')
    esperado = 'Buenos días' if 6 <= hora < 14 else 'Buenas tardes' if 14 <= hora < 21 else 'Buenas noches'
    check(texto.startswith(esperado), f'el saludo va según la hora ({hora} h: «{texto}»)')
    drag_xy(app, '.greeting', 20, 0)
    app.page.wait_for_timeout(400)
    check(g.count() == 1, 'movido un poco, el saludo se queda')
    drag_xy(app, '.greeting', 0, -90)
    app.page.wait_for_timeout(500)
    check(g.count() == 0, 'deslizado hacia arriba, el saludo se quita')

    app.page.reload()
    g.wait_for(state='visible', timeout=12000)
    drag_xy(app, '.greeting', -160, 10)
    app.page.wait_for_timeout(500)
    check(g.count() == 0, 'deslizado hacia un lado, el saludo se quita')

    app.page.reload()
    g.wait_for(state='visible', timeout=12000)
    app.page.wait_for_timeout(500)
    g.click()
    app.page.wait_for_timeout(500)
    check(g.count() == 0, 'tocándolo, el saludo se quita')
    check(not app.errors, 'sin errores en consola: ' + '; '.join(app.errors)[:300])
    app.close()


SCENARIOS = {
    'repaso': scenario_repaso,
    'pro': scenario_pro,
    'ubicacion': scenario_ubicacion,
    'fijo': scenario_fijo,
    'saludo': scenario_saludo,
    'acabado': scenario_acabado,
    'tema': scenario_tema,
    'formatos': scenario_formats,
    'mapa-botones': scenario_map_buttons,
    'lista-letras': scenario_list_letters,
    'mapa-filtro': scenario_map_filter,
    'tabla': scenario_table,
    'tabla-movil': scenario_table_phone,
    'extra': scenario_extra,
    'mapa-datos': scenario_offline_map_cellular,
    'empty': scenario_empty,
    'import': scenario_import,
    'subir-parada': scenario_upload_stop,
    'subir-pausa': scenario_upload_pause,
    'subir-choque': scenario_upload_conflict,
    'map': scenario_map_and_client,
    'route': scenario_route,
    'backup': scenario_backup,
    'ajustes': scenario_ajustes,
    'ruta-casa-vieja': scenario_route_old_casa,
    'sync': scenario_sync,
    'print': scenario_print,
    'ayer': scenario_yesterday,
    'historial': scenario_history,
}

if __name__ == '__main__':
    names = sys.argv[1:] or list(SCENARIOS)
    server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    failed = []
    try:
        with sync_playwright() as pw:
            for n in names:
                try:
                    SCENARIOS[n](pw)
                except Exception as e:  # noqa
                    failed.append(n)
                    print('  ✗', n, ':', e)
    finally:
        server.terminate()
    failed += FAILS
    print('FALLOS: ' + ', '.join(failed) if failed else 'TODO OK')
    sys.exit(1 if failed else 0)
