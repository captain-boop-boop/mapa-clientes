"""Graba una demostración de la app en el móvil, paso a paso, con rótulos.

Usa la app de verdad con los mismos servicios simulados que las pruebas y un
mapa inventado con la forma de Madrid (sin internet). Guarda los fotogramas y
un guion con los tiempos de cada rótulo y cada toque; luego `demo_compose.py`
monta el vídeo.

    python3 tests/demo_video.py movil

AVISO: la parte de «Cargar el Excel» está al día en la primera subida (sin pantalla de
columnas). La SEGUNDA subida (v2, «Para cada cambio elige…», «Aplicar los cambios») sigue
con la pantalla antigua de diferencias: ahora son tarjetas «Nuevo / Antiguo» con «Con el
nuevo», «Con el antiguo» y «Decidir más tarde». Hay que actualizarla antes de volver a grabar.
"""
import base64, json, os, sys, time, subprocess
os.environ['DEMO_TILES'] = '1'
sys.path.insert(0, os.path.dirname(__file__))
import e2e
from e2e import BASE
from playwright.sync_api import sync_playwright

OUT = '/home/claude/demo-video'


class Rec:
    def __init__(self, page, name, size):
        self.page = page
        self.dir = os.path.join(OUT, name)
        os.makedirs(self.dir, exist_ok=True)
        for f in os.listdir(self.dir):
            os.remove(os.path.join(self.dir, f))
        self.cdp = page.context.new_cdp_session(page)
        self.frames, self.captions, self.taps = [], [], []
        self.size = size
        self.cdp.on('Page.screencastFrame', self._frame)
        self.t0 = None

    def _frame(self, p):
        t = time.monotonic()
        path = os.path.join(self.dir, f'f{len(self.frames):05d}.jpg')
        with open(path, 'wb') as fh:
            fh.write(base64.b64decode(p['data']))
        self.frames.append([t, os.path.basename(path)])
        try:
            self.cdp.send('Page.screencastFrameAck', {'sessionId': p['sessionId']})
        except Exception:
            pass

    def start(self):
        w, h = self.size
        self.cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'maxWidth': w, 'maxHeight': h})
        self.t0 = time.monotonic()

    def stop(self):
        self.page.wait_for_timeout(300)
        self.cdp.send('Page.stopScreencast')
        t0 = self.t0
        data = {
            'frames': [[round(t - t0, 3), f] for t, f in self.frames if t >= t0 - 0.5],
            'captions': [[round(t - t0, 3), txt] for t, txt in self.captions],
            'taps': [[round(t - t0, 3), x, y] for t, x, y in self.taps],
            'end': round(time.monotonic() - t0, 3),
        }
        with open(os.path.join(self.dir, 'guion.json'), 'w') as fh:
            json.dump(data, fh, ensure_ascii=False)

    def cap(self, text, wait=0):
        self.captions.append((time.monotonic(), text))
        if wait:
            self.page.wait_for_timeout(wait)

    def tap(self, loc, wait=900, pause=350):
        loc = loc.first
        loc.scroll_into_view_if_needed()
        bb = loc.bounding_box()
        if bb:
            self.taps.append((time.monotonic(), bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2))
        self.page.wait_for_timeout(pause)
        loc.click()
        self.page.wait_for_timeout(wait)

    def type(self, sel, text, delay=55):
        loc = self.page.locator(sel).first
        self.tap(loc, wait=200, pause=200)
        loc.fill('')
        loc.press_sequentially(text, delay=delay)

    def wait(self, ms):
        self.page.wait_for_timeout(ms)

    def central(self, sel, ymin=240, ymax=640):
        """El elemento más céntrico de los que no quedan tapados por el buscador ni la barra."""
        best, bd = None, None
        for loc in self.page.locator(sel).all():
            bb = loc.bounding_box()
            if not bb:
                continue
            cy = bb['y'] + bb['height'] / 2
            cx = bb['x'] + bb['width'] / 2
            if ymin < cy < ymax and 40 < cx < 372:
                d = abs(cy - 440) + abs(cx - 206)
                if bd is None or d < bd:
                    best, bd = loc, d
        return best


def movil(pw):
    app = e2e.App(pw)
    pg = app.page
    app.open()
    e2e.load_demo(app)
    pg.evaluate("""() => {
      const s = window.__app.store;
      s.setSetting('saludo', 'Fernandito');
      s.setSetting('casa', { lat: 40.3290, lng: -3.7650, label: 'Casa' });
    }""")
    pg.wait_for_timeout(600)
    rec = Rec(pg, 'movil', (824, 1760))
    rec.start()
    rec.cap('Al abrir la app: la entrada con su cara y el saludo')
    pg.goto(BASE + '#/mapa')
    pg.reload()
    rec.wait(7200)

    rec.cap('Sus clientes en el mapa. De lejos se agrupan, como en Google Maps')
    rec.wait(2600)
    rec.cap('Al tocar un grupo, se acerca y se separan')
    for _ in range(2):
        c = rec.central('.marker-cluster')
        if c is None:
            break
        rec.tap(c, wait=1800)

    rec.cap('Buscar un cliente por su nombre o por el pueblo')
    rec.type('.map-search input', 'ruiz', delay=140)
    rec.wait(900)
    rec.tap(pg.locator('.search-results button'), wait=1600)

    rec.cap('La tarjeta del cliente: dirección, kilómetros y minutos en coche')
    rec.wait(3200)
    rec.cap('«Llévame» abre Google Maps para ir conduciendo')
    rec.wait(2600)
    rec.cap('Llamar siempre pregunta antes, para no llamar sin querer')
    rec.tap(pg.locator('.sheet a.action', has_text='Llamar'), wait=2200)
    rec.tap(pg.locator('.modal button', has_text='No, cancelar'), wait=900)

    rec.cap('La ficha: todos sus datos y sus notas')
    rec.tap(pg.locator('.sheet .action', has_text='Ficha'), wait=1800)
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 420, behavior: "smooth"})')
    rec.wait(1800)
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 0, behavior: "smooth"})')
    rec.wait(1200)

    rec.cap('Para cambiar algo: «Editar contacto». Es el único sitio desde el móvil')
    rec.tap(pg.locator('button', has_text='Editar contacto'), wait=1400)
    rec.type('#f-nota', 'Quiere la impresora nueva', delay=45)
    rec.wait(500)
    rec.cap('Se guarda con su botón, y si se sale sin guardar, pregunta')
    rec.tap(pg.locator('button', has_text='Guardar cambios'), wait=1200)
    if pg.locator('.modal .btn-primary').count():
        rec.tap(pg.locator('.modal .btn-primary'), wait=1200)
    rec.wait(1600)
    pg.go_back()
    rec.wait(1200)
    if pg.locator('.sheet button[aria-label="Cerrar"]').count():
        rec.tap(pg.locator('.sheet button[aria-label="Cerrar"]'), wait=900)

    rec.cap('«Distancias»: anillos de 5, 10 y 20 km desde donde está')
    rec.tap(pg.locator('.map-chip', has_text='Distancias'), wait=1200)
    pg.evaluate("async () => { const m = await import('./js/map.js'); m.getMap().flyTo([40.33, -3.76], 10.4, {duration: 1.2}); }")
    rec.wait(3200)
    rec.tap(pg.locator('.map-chip', has_text='Distancias'), wait=700)

    rec.cap('«Ruta del día»: elige a quién va a ver hoy')
    rec.tap(pg.locator('.map-chip', has_text='Ruta del día'), wait=1300)
    rec.tap(pg.locator('button', has_text='Elegir clientes'), wait=1200)
    for name in ['Seguros Lozano', 'Gestoría Ruiz', 'Constructora Móstoles Sur', 'Clínica Dental Alcorcón', 'Autoescuela Parla Centro']:
        rec.tap(pg.locator('.client-row', has_text=name), wait=350, pause=200)
    rec.wait(500)
    rec.tap(pg.locator('button', has_text='Listo'), wait=1800)
    rec.cap('La app la ordena por el camino más corto, y la dibuja en el mapa')
    rec.tap(pg.locator('button', has_text='Ordenar por el camino más corto'), wait=2600)
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 99999, behavior: "smooth"})')
    rec.wait(1600)

    rec.cap('«Empezar la ruta»: va de uno en uno')
    rec.tap(pg.locator('button', has_text='Empezar la ruta'), wait=2000)
    rec.cap('«Llévame con Google Maps» y, al terminar, «Ya lo he visitado»')
    rec.wait(2400)
    rec.tap(pg.locator('button', has_text='Ya lo he visitado'), wait=1300)
    rec.tap(pg.locator('.modal button', has_text='Seguir sin nota'), wait=1800)
    rec.cap('Pasa solo al siguiente. Los visitados se ponen en verde en el mapa')
    rec.wait(2000)
    rec.tap(pg.locator('button', has_text='Ya lo he visitado'), wait=1200)
    rec.tap(pg.locator('.modal button', has_text='Seguir sin nota'), wait=1600)
    pg.evaluate("async () => { const m = await import('./js/map.js'); m.getMap().flyTo([40.31, -3.80], 11.4, {duration: 1}); }")
    rec.wait(2600)

    rec.cap('La lista de clientes: por cercanía o de la A a la Z')
    pg.evaluate("() => window.__app.navigate('#/mapa')")
    rec.wait(900)
    rec.tap(pg.locator('.tab', has_text='Clientes'), wait=1400)
    rec.tap(pg.locator('.chip', has_text='De la A a la Z'), wait=1200)
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 700, behavior: "smooth"})')
    rec.wait(1800)

    rec.cap('El botón + añade un cliente nuevo, que se coloca solo en el mapa')
    rec.tap(pg.locator('.tab-add'), wait=1300)
    rec.type('#f-nombre', 'Notaría Sur', delay=60)
    rec.type('#f-telefono', '916 00 11 22', delay=45)
    rec.type('#f-direccion', 'Calle Real 5', delay=50)
    rec.type('#f-poblacion', 'Pinto', delay=60)
    rec.tap(pg.locator('button', has_text='Buscar en el mapa'), wait=1800)
    rec.tap(pg.locator('button', has_text='Guardar cliente'), wait=2200)

    rec.cap('Ajustes: saludo, mapa sin cobertura, su casa, tamaño de letra y papelera')
    pg.evaluate("() => window.__app.navigate('#/mapa')")
    rec.wait(1200)
    rec.tap(pg.locator('.menu-btn'), wait=1400)
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 520, behavior: "smooth"})')
    rec.wait(2200)
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 1400, behavior: "smooth"})')
    rec.wait(2000)

    rec.cap('Al día siguiente, si no marcó la ruta, le pregunta a quién fue')
    pg.evaluate("""() => {
      const s = window.__app.store;
      const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(9, 0, 0, 0);
      s.state.route.usada = d.toISOString();
      s.setRouteOrder(s.state.route.stops);
    }""")
    rec.wait(300)
    pg.goto(BASE + '#/mapa')
    pg.reload()
    pg.wait_for_timeout(600)
    if pg.locator('#splash').count():
        pg.locator('#splash').click()
    pg.wait_for_selector('.past-route', timeout=15000)
    rec.wait(1600)
    rows = pg.locator('.past-row')
    rec.tap(rows.nth(0), wait=500, pause=250)
    if rows.count() > 2:
        rec.tap(rows.nth(2), wait=500, pause=250)
    rec.wait(700)
    rec.tap(pg.locator('.past-route .btn-primary'), wait=1500)
    if pg.locator('.past-route .btn-primary').count():
        rec.tap(pg.locator('.past-route .btn-primary'), wait=1500)
    rec.cap('Así queda apuntado cuándo fue, sin tener que acordarse de hacerlo')
    rec.wait(3000)
    rec.stop()
    app.close()


EXCEL_DEMO = [
    ['Cód.', 'Cliente', 'Persona de contacto', 'Teléfono', 'Dirección', 'C.P.', 'Población', 'Máquina', 'Zona'],
    ['C001', 'Gestoría Ruiz', 'Luis', '916821140', 'Calle Madrid 20', 28901, 'Getafe', 'Xerox VersaLink C405', 'Sur'],
    ['C002', 'Asesoría Gil Hermanos', 'Rosa', '916953210', 'Av. Juan Carlos I 8', 28912, 'Leganés', 'HP LaserJet M507', 'Sur'],
    ['C003', 'Clínica Dental Alcorcón', 'Carmen', '916112233', 'Calle Mayor 14', 28921, 'Alcorcón', 'HP Color M480', 'Oeste'],
    ['C004', 'Constructora Móstoles Sur', 'Andrés', '916470122', 'Calle Simón Hernández 31', 28936, 'Móstoles', 'Xerox AltaLink B8145', 'Oeste'],
    ['C005', 'Seguros Lozano', 'Pilar', '916904405', 'Calle de Leganés 18', 28945, 'Fuenlabrada', 'Xerox B415', 'Sur'],
    ['C006', 'Notaría Plaza Mayor', 'Elena', '918892011', 'Plaza de Cervantes 4', 28801, 'Alcalá de Henares', 'HP LaserJet M611', 'Este'],
    ['C007', 'Autoescuela Parla Centro', 'Antonio', '916992200', 'Calle Real 40', 28981, 'Parla', 'HP OfficeJet 9020', 'Sur'],
    ['C008', 'Logística Pinto', 'Isabel', '916913340', 'Calle Maestra María del Rosario 9', 28320, 'Pinto', 'Xerox C8170', 'Sur'],
    ['C009', 'Hotel Real Torrejón', 'Javier', '916756030', 'Calle Hospital 7', 28850, 'Torrejón de Ardoz', 'HP Color E87650', 'Este'],
    ['C010', 'Abogados Los Arcos', 'Fernando', '916372281', 'Calle Real 26', 28231, 'Las Rozas de Madrid', 'Xerox VersaLink B7125', 'Oeste'],
    ['C011', 'Arquitectos Pozuelo', 'Marta', '913520719', 'Calle Hospital 3', 28224, 'Pozuelo de Alarcón', 'HP DesignJet T850', 'Oeste'],
    ['C012', 'Despacho Carabanchel', 'Manuel', '914610877', 'Calle General Ricardos 95', 28019, 'Madrid', 'Xerox B305', 'Centro'],
]


def pc(pw):
    e2e.GH.update({'file': None, 'sha': None, 'n': 0, 'puts': 0, 'private': True, 'down': False, 'history': []})
    x1 = '/tmp/demo_clientes.xlsx'
    x2 = '/tmp/demo_clientes_v2.xlsx'
    e2e.make_excel(x1, [['CLIENTES - CARTERA FERNANDO'], []] + EXCEL_DEMO)
    v2 = [r[:] for r in EXCEL_DEMO]
    v2[2][3] = '916953299'                   # Asesoría: teléfono nuevo
    v2[3][4] = 'Calle Mayor 30'               # Clínica: dirección nueva
    v2.append(['C013', 'Colegio Gran Vía', 'Sergio', '916345012', 'Gran Vía 15', 28220, 'Majadahonda', 'Xerox VersaLink C7120', 'Oeste'])
    e2e.make_excel(x2, v2)
    app = e2e.App(pw, width=1366, height=820, mobile=False, dpr=1.4)
    pg = app.page
    app.open('#/mas')
    pg.evaluate("() => window.__app.store.setSetting('saludo', 'Fernandito')")
    rec = Rec(pg, 'pc', (1912, 1148))
    rec.start()
    rec.cap('En el ordenador, lo primero: cargar el Excel de clientes')
    rec.wait(1800)
    rec.tap(pg.get_by_text('Cargar el Excel de clientes'), wait=1200)
    with pg.expect_file_chooser() as fc:
        rec.tap(pg.get_by_text('Elegir el archivo Excel'), wait=200)
    fc.value.set_files(x1)
    rec.wait(1500)
    rec.cap('Se sube sin preguntar nada: las columnas se reconocen solas')
    rec.wait(2500)
    rec.cap('Y busca cada dirección para colocarla en el mapa')
    for _ in range(40):
        if not pg.evaluate("() => Object.values(window.__app.state.clients).some((c) => c.geo === 'pendiente')"):
            break
        pg.wait_for_timeout(400)
    rec.wait(2500)

    rec.cap('La tabla: el Excel definitivo, con lo apuntado en la app')
    rec.tap(pg.locator('.tab', has_text='Clientes'), wait=1000)
    rec.tap(pg.get_by_role('button', name='Tabla'), wait=3500)

    rec.cap('Si el Excel cambia, al cargarlo otra vez enseña qué ha cambiado')
    rec.tap(pg.locator('.tab', has_text='Más'), wait=900)
    rec.tap(pg.get_by_text('Cargar el Excel de clientes'), wait=1000)
    with pg.expect_file_chooser() as fc:
        rec.tap(pg.get_by_text('Elegir el archivo Excel'), wait=200)
    fc.value.set_files(x2)
    rec.wait(2600)
    rec.cap('Para cada cambio elige: lo del Excel, lo de la app o decidir más tarde')
    item = pg.locator('.diff-item.chg', has_text='Clínica Dental Alcorcón')
    item.scroll_into_view_if_needed()
    rec.wait(1200)
    rec.tap(item.get_by_role('button', name='Decidir más tarde'), wait=1200)
    rec.tap(pg.get_by_role('button', name='Aplicar los cambios'), wait=1500)
    rec.tap(pg.locator('.modal .btn-primary'), wait=1800)
    rec.cap('Lo que deja para más tarde le espera en «Por revisar»')
    rec.wait(3200)

    rec.cap('La ruta se puede preparar en el ordenador e imprimir para llevarla en papel')
    rec.tap(pg.locator('.tab', has_text='Ruta'), wait=1000)
    rec.tap(pg.get_by_role('button', name='Elegir clientes'), wait=1000)
    for name in ['Gestoría Ruiz', 'Asesoría Gil Hermanos', 'Seguros Lozano', 'Autoescuela Parla Centro', 'Logística Pinto']:
        rec.tap(pg.locator('.client-row', has_text=name), wait=250, pause=150)
    rec.tap(pg.get_by_role('button', name='Listo'), wait=1600)
    rec.tap(pg.get_by_role('button', name='Ordenar por el camino más corto'), wait=2200)
    pg.evaluate("() => { window.print = () => {}; }")
    rec.tap(pg.get_by_role('button', name='Imprimir la ruta'), wait=400)
    # Vista previa en pantalla de la hoja que sale por la impresora
    pg.evaluate(r"""() => {
      const rules = [];
      for (const sh of document.styleSheets) {
        let list; try { list = sh.cssRules; } catch (e) { continue; }
        for (const r of list) if (r instanceof CSSMediaRule && r.media.mediaText.includes('print')) {
          for (const x of r.cssRules) { const t = x.cssText; if (/^(html|body|@page)/.test(t)) continue; rules.push(t); }
        }
      }
      const st = document.createElement('style');
      st.id = 'demo-print';
      st.textContent = rules.join('\n') + '#print-sheet{display:block!important;position:fixed;top:24px;left:50%;transform:translateX(-50%);width:760px;height:calc(100vh - 48px);overflow:hidden;background:#fff;z-index:99999;padding:40px 46px;border-radius:6px;box-shadow:0 0 0 100vmax rgba(6,12,18,.72),0 20px 60px rgba(0,0,0,.5)}';
      document.head.append(st);
    }""")
    rec.wait(4600)
    pg.evaluate("() => { document.getElementById('demo-print')?.remove(); window.dispatchEvent(new Event('afterprint')); }")
    rec.wait(600)

    rec.cap('Sincronizar con el móvil: los datos van cifrados y pasan solos')
    rec.tap(pg.locator('.tab', has_text='Más'), wait=900)
    rec.tap(pg.get_by_text('Sincronizar con el móvil'), wait=1200)
    rec.type('#sync-repo', 'captain-boop-boop/mapa-clientes-datos', delay=25)
    rec.type('#sync-token', e2e.GH['token'], delay=25)
    rec.tap(pg.get_by_role('button', name='Activar la sincronización'), wait=1200)
    pg.wait_for_selector('.qr svg', timeout=10000)
    rec.wait(1800)
    rec.cap('El móvil se enlaza escaneando el código, y Samuel guarda el código de recuperación')
    pg.locator('#panel').evaluate('el => el.scrollTo({top: 99999, behavior: "smooth"})')
    rec.wait(3200)

    rec.cap('Historial: cada cambio queda guardado, con lo que cambió, y se puede volver atrás')
    pg.evaluate("""() => {
      const s = window.__app.store;
      const c = Object.values(s.state.clients).find((x) => x.nombre === 'Seguros Lozano');
      s.updateClient(c.id, { telefono: '916 90 44 99' });
    }""")
    e2e.wait_sync(app)
    pg.evaluate("""() => {
      const s = window.__app.store;
      const c = Object.values(s.state.clients).find((x) => x.nombre === 'Gestoría Ruiz');
      s.addNote(c.id, 'Quiere cambiar la Xerox por una a color');
    }""")
    e2e.wait_sync(app)
    rec.tap(pg.locator('.tab', has_text='Más'), wait=900)
    rec.tap(pg.get_by_text('Historial de cambios'), wait=2600)
    rec.tap(pg.locator('.hist-item').nth(1).get_by_text('Volver a como estaba aquí'), wait=2600)
    rec.tap(pg.locator('.modal button', has_text='No, dejarlo como está'), wait=1500)
    rec.stop()
    app.close()


if __name__ == '__main__':
    which = sys.argv[1] if len(sys.argv) > 1 else 'movil'
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(e2e.PORT), '--bind', '127.0.0.1'], cwd=e2e.ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        with sync_playwright() as pw:
            {'movil': movil, 'pc': pc}[which](pw)
    finally:
        srv.terminate()
    print('grabado', which)
