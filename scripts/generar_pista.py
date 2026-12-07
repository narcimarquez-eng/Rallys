"""Genera la pista del tramo Moguer -> La Ribera -> Ermita de Montemayor.

Junta tres fuentes:
  - el callejero de OpenStreetMap (datos/osm_calles.json, bajado de Overpass) para el
    trazado completo, porque las zonas de Moguer-3d solo cubren las casillas con casas
    y los caminos del campo salen cortados;
  - el relieve y la ortofoto del fondo de Moguer-3d (demo/fondo.json, malla de 10 m);
  - las casas: las huellas del Catastro de las zonas de Moguer-3d por donde pasa el
    tramo (con el color de pared y de zocalo sacado de su foto de fachada) y las casas
    sueltas del campo de fondo.json.

Salida: pista/tramo.json (+ pista/orto.jpg), que es lo que carga index.html.
"""
import base64
import collections
import heapq
import json
import math
import os
import sys
import urllib.parse
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..'))
MOGUER = os.environ.get('MOGUER_3D') or os.path.abspath(os.path.join(RAIZ, '..', 'Moguer-3d'))
OSM_CACHE = os.path.join(RAIZ, 'datos', 'osm_calles.json')
SALIDA = os.path.join(RAIZ, 'pista')

OVERPASS = [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
]
BBOX_WGS84 = '37.245,-6.865,37.302,-6.792'

# Puntos de paso del tramo, en UTM ETRS89 huso 29N (EPSG:25829)
PASOS = [
    ('Plaza del Cabildo', 691620, 4127545),
    ('La Ribera (marismas del Tinto)', 691396, 4129420),
    ('Ermita de Montemayor', 693811, 4126643),
]
RODABLE = {'residential', 'tertiary', 'unclassified', 'living_street', 'service', 'primary',
           'secondary', 'tertiary_link', 'primary_link', 'secondary_link', 'track', 'pedestrian',
           'road'}
# firme del juego por tipo de via de OSM: (nombre, agarre, textura)
FIRME = {
    'track': ('tierra', 0.62, 'tierra'),
    'path': ('tierra', 0.62, 'tierra'),
    'service': ('asfalto', 0.95, 'asfalto'),
    'residential': ('asfalto', 1.0, 'asfalto'),
    'tertiary': ('asfalto', 1.0, 'asfalto'),
    'secondary': ('asfalto', 1.0, 'asfalto'),
    'primary': ('asfalto', 1.0, 'asfalto'),
    'unclassified': ('asfalto', 0.95, 'asfalto'),
    'living_street': ('adoquin', 0.85, 'adoquin'),
    'pedestrian': ('losas', 0.9, 'andalucia'),
}
ANCHO_DEF = {'track': 4.5, 'path': 3.5, 'pedestrian': 6.0}
MARGEN = 110.0   # m de terreno a cada lado del eje
PASO_TERRENO = 10.0


def utm29(lat, lon):
    """WGS84 -> UTM 29N (ETRS89, EPSG:25829). Formulas de Snyder, sin pyproj."""
    a, f = 6378137.0, 1 / 298.257222101
    e2 = f * (2 - f)
    k0, lon0 = 0.9996, math.radians(-9.0)
    lat, lon = math.radians(lat), math.radians(lon)
    s = math.sin(lat)
    N = a / math.sqrt(1 - e2 * s * s)
    T = math.tan(lat) ** 2
    C = e2 / (1 - e2) * math.cos(lat) ** 2
    A = (lon - lon0) * math.cos(lat)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * lat
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * lat)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * lat)
             - (35 * e2 ** 3 / 3072) * math.sin(6 * lat))
    x = k0 * N * (A + (1 - T + C) * A ** 3 / 6
                  + (5 - 18 * T + T * T + 72 * C - 58 * e2 / (1 - e2)) * A ** 5 / 120) + 500000
    y = k0 * (M + N * math.tan(lat) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
              + (61 - 58 * T + T * T + 600 * C - 330 * e2 / (1 - e2)) * A ** 6 / 720))
    return x, y


def bajar_osm():
    if os.path.exists(OSM_CACHE) and os.path.getsize(OSM_CACHE) > 100000:
        return json.load(open(OSM_CACHE))['elements']
    q = f'[out:json][timeout:240];way["highway"]({BBOX_WGS84});out body geom;'
    datos = urllib.parse.urlencode({'data': q}).encode()
    for url in OVERPASS:
        try:
            print(f'Overpass: {url}')
            with urllib.request.urlopen(urllib.request.Request(
                    url, data=datos, headers={'User-Agent': 'Rallys/1.0'}), timeout=300) as r:
                txt = r.read()
            d = json.loads(txt)
            if d.get('elements'):
                os.makedirs(os.path.dirname(OSM_CACHE), exist_ok=True)
                open(OSM_CACHE, 'wb').write(txt)
                return d['elements']
        except Exception as e:
            print(f'  falla: {e}')
    raise SystemExit('No se pudo bajar el callejero de Overpass')


def red(elements):
    """Grafo de segmentos rodables en UTM. Nodos pegados a 0,5 m."""
    S = 0.5
    def nodo(p):
        return (round(p[0] / S), round(p[1] / S))
    segs = {}
    for w in elements:
        t = w.get('tags', {})
        hw = t.get('highway')
        if hw not in RODABLE:
            continue
        pts = [utm29(p['lat'], p['lon']) for p in (w.get('geometry') or []) if p]
        if len(pts) < 2:
            continue
        ancho = None
        for clave in ('width', 'est_width'):
            v = (t.get(clave) or '').replace(',', '.').strip()
            if v.replace('.', '', 1).isdigit():
                ancho = float(v)
                break
        info = dict(nombre=t.get('name') or t.get('ref') or '', tipo=hw, ancho=ancho,
                    sentido=t.get('oneway') == 'yes')
        for i in range(len(pts) - 1):
            a, b = nodo(pts[i]), nodo(pts[i + 1])
            if a == b:
                continue
            k = tuple(sorted([a, b]))
            if k not in segs:
                segs[k] = dict(info, L=math.dist(pts[i], pts[i + 1]), p0=pts[i], p1=pts[i + 1])
    G = collections.defaultdict(list)
    for (a, b), s in segs.items():
        G[a].append((b, (a, b)))
        G[b].append((a, (a, b)))
    return S, segs, G


def anchos_del_catastro():
    """Ancho medido entre fachadas en Moguer-3d, por nombre de calle."""
    zd = os.path.join(MOGUER, 'demo', 'zonas')
    acum = collections.defaultdict(list)
    if not os.path.isdir(zd):
        return {}
    for z in os.listdir(zd):
        p = os.path.join(zd, z, 'base.json')
        if not os.path.exists(p):
            continue
        for c in json.load(open(p))['escena']['calles']:
            if c.get('ancho'):
                acum[c['nombre']].append(c['ancho'])
    return {k: sum(v) / len(v) for k, v in acum.items()}


def ruta(S, segs, G, pasos):
    """Camino mas corto por los puntos de paso, penalizando lo ya recorrido."""
    usados = set()

    def cerca(x, y):
        return min(G, key=lambda n: (n[0] * S - x) ** 2 + (n[1] * S - y) ** 2)

    def dijkstra(src, dst):
        d = {src: 0.0}
        prev = {}
        pq = [(0.0, src)]
        while pq:
            du, u = heapq.heappop(pq)
            if u == dst:
                break
            if du > d.get(u, 1e18):
                continue
            for v, e in G[u]:
                c = segs[e]['L'] * (6.0 if e in usados else 1.0)
                nd = du + c
                if nd < d.get(v, 1e18):
                    d[v] = nd
                    prev[v] = (u, e)
                    heapq.heappush(pq, (nd, v))
        if dst not in d:
            return None
        r = [dst]
        evs = []
        cur = dst
        while cur != src:
            u, e = prev[cur]
            evs.append(e)
            cur = u
            r.append(cur)
        return r[::-1], evs[::-1]

    nodos, aristas, hitos = [], [], []
    for (n1, x1, y1), (n2, x2, y2) in zip(pasos, pasos[1:]):
        a, b = cerca(x1, y1), cerca(x2, y2)
        res = dijkstra(a, b)
        if res is None:
            raise SystemExit(f'Sin ruta de {n1} a {n2}: el callejero esta partido')
        r, evs = res
        usados.update(evs)
        hitos.append((n1, len(nodos)))
        nodos += r if not nodos else r[1:]
        aristas += evs
    hitos.append((pasos[-1][0], len(nodos) - 1))
    return nodos, aristas, hitos


def suavizar(vals, veces=6):
    for _ in range(veces):
        nv = vals[:]
        for i in range(1, len(vals) - 1):
            nv[i] = (vals[i - 1] + 2 * vals[i] + vals[i + 1]) / 4
        vals = nv
    return vals


def main():
    print('1. callejero')
    elementos = bajar_osm()
    S, segs, G = red(elementos)
    print(f'   {len(segs)} segmentos rodables, {len(G)} nodos')

    print('2. trazado')
    nodos, aristas, hitos = ruta(S, segs, G, PASOS)
    bruto = [(n[0] * S, n[1] * S) for n in nodos]
    anchos_cat = anchos_del_catastro()

    # El callejero de OSM solo pone vértices donde la calle cambia de dirección: rectas de
    # 40 m y curvas en ángulo. Se parte cada tramo en trozos de 6 m y se redondean un poco
    # las esquinas, para que el firme y el volante no vayan a saltos.
    PASO_EJE = 6.0
    eje, de_arista = [], []
    for k, (a, b) in enumerate(zip(bruto, bruto[1:])):
        L = math.dist(a, b)
        n = max(1, int(round(L / PASO_EJE)))
        for q in range(n):
            t = q / n
            eje.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            de_arista.append(k)
    eje.append(bruto[-1])
    de_arista.append(len(bruto) - 2)
    for _ in range(2):                      # redondeo suave de las esquinas
        nuevo_eje = eje[:]
        for i in range(1, len(eje) - 1):
            nuevo_eje[i] = ((eje[i - 1][0] + 2 * eje[i][0] + eje[i + 1][0]) / 4,
                            (eje[i - 1][1] + 2 * eje[i][1] + eje[i + 1][1]) / 4)
        eje = nuevo_eje
    # los hitos pasan del índice de nodo al índice del eje denso
    primer = {}
    for i, k in enumerate(de_arista):
        primer.setdefault(k, i)
    hitos = [(n, primer.get(min(i, len(bruto) - 2), 0)) for n, i in hitos]
    hitos[-1] = (hitos[-1][0], len(eje) - 2)
    print(f'   {len(bruto)} vértices de OSM -> {len(eje)} puntos de eje cada {PASO_EJE:.0f} m')

    print('3. relieve y ortofoto del fondo de Moguer-3d')
    fondo = json.load(open(os.path.join(MOGUER, 'demo', 'fondo.json')))
    fx, fy, fpaso, fnx, fny = fondo['utm'][0], fondo['utm'][1], fondo['paso'], fondo['nx'], fondo['ny']

    # la malla de fondo.json se recorre de norte a sur: la fila 0 es la del norte
    fy1 = fy + fny * fpaso

    def cota(x, y):
        gx = (x - fx) / fpaso - 0.5
        gy = (fy1 - y) / fpaso - 0.5
        i, j = math.floor(gx), math.floor(gy)
        i = max(0, min(fnx - 2, i))
        j = max(0, min(fny - 2, j))
        tx, ty = gx - i, gy - j
        z = fondo['z']
        z00, z10 = z[j * fnx + i], z[j * fnx + i + 1]
        z01, z11 = z[(j + 1) * fnx + i], z[(j + 1) * fnx + i + 1]
        return (z00 * (1 - tx) + z10 * tx) * (1 - ty) + (z01 * (1 - tx) + z11 * tx) * ty

    # perfil del eje, suavizado: una carretera no copia cada diente de la malla de 10 m
    perfil = suavizar([cota(x, y) for x, y in eje], 10)

    # ancho y firme de cada trozo del eje, heredados del segmento de OSM del que sale
    tramos = []
    acum = 0.0
    for i in range(len(eje) - 1):
        s = segs[aristas[min(de_arista[i], len(aristas) - 1)]]
        nombre, agarre, tex = FIRME.get(s['tipo'], ('asfalto', 1.0, 'asfalto'))
        ancho = s['ancho'] or anchos_cat.get(s['nombre']) or ANCHO_DEF.get(s['tipo'], 6.0)
        ancho = max(3.2, min(13.0, ancho))
        largo = math.dist(eje[i], eje[i + 1])
        tramos.append(dict(i=i, calle=s['nombre'] or '(sin nombre)', tipo=s['tipo'],
                           firme=nombre, agarre=agarre, tex=tex, ancho=round(ancho, 2),
                           m=round(acum, 1), largo=round(largo, 2)))
        acum += largo
    largo_total = acum

    print(f'   tramo de {largo_total/1000:.2f} km, cotas {min(perfil):.1f}-{max(perfil):.1f} m')

    # caja del corredor
    xs = [p[0] for p in eje]
    ys = [p[1] for p in eje]
    caja = [min(xs) - MARGEN, min(ys) - MARGEN, max(xs) + MARGEN, max(ys) + MARGEN]

    print('4. terreno del corredor')
    nx = int((caja[2] - caja[0]) / PASO_TERRENO) + 1
    ny = int((caja[3] - caja[1]) / PASO_TERRENO) + 1
    # rejilla de busqueda del eje para hundir el terreno a la rasante de la carretera
    rejilla = collections.defaultdict(list)
    for i in range(len(eje) - 1):
        for cx in {int(eje[i][0] // 25), int(eje[i + 1][0] // 25)}:
            for cy in {int(eje[i][1] // 25), int(eje[i + 1][1] // 25)}:
                rejilla[(cx, cy)].append(i)

    def cerca_eje(x, y, r=30.0):
        mejor = None
        cx, cy = int(x // 25), int(y // 25)
        for dx in (-2, -1, 0, 1, 2):
            for dy in (-2, -1, 0, 1, 2):
                for i in rejilla.get((cx + dx, cy + dy), ()):
                    ax, ay = eje[i]
                    bx, by = eje[i + 1]
                    vx, vy = bx - ax, by - ay
                    L2 = vx * vx + vy * vy
                    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / L2))
                    px, py = ax + vx * t, ay + vy * t
                    d = math.hypot(x - px, y - py)
                    if d < r and (mejor is None or d < mejor[0]):
                        an = tramos[i]['ancho'] if i < len(tramos) else 6.0
                        mejor = (d, perfil[i] + (perfil[i + 1] - perfil[i]) * t, an)
        return mejor

    zs = []
    for j in range(ny):
        y = caja[1] + j * PASO_TERRENO
        for i in range(nx):
            x = caja[0] + i * PASO_TERRENO
            z = cota(x, y)
            m = cerca_eje(x, y)
            if m:
                d, zr, an = m
                borde = an / 2 + 1.0
                if d <= borde:
                    z = zr
                else:
                    t = min(1.0, (d - borde) / 14.0)
                    t = t * t * (3 - 2 * t)
                    z = zr * (1 - t) + z * t
            zs.append(round(z, 2))
    print(f'   malla {nx}x{ny} cada {PASO_TERRENO:.0f} m')

    print('5. casas')
    casas = []
    vistas = set()
    sobre_eje = 0

    PASILLO = 1.75   # m libres a cada lado del eje: el coche mide 1,7 m de ancho

    def dist_seg_seg(a, b, c, d):
        def dist_pt_seg(p, q0, q1):
            vx, vy = q1[0] - q0[0], q1[1] - q0[1]
            L2 = vx * vx + vy * vy
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - q0[0]) * vx + (p[1] - q0[1]) * vy) / L2))
            return math.hypot(p[0] - (q0[0] + vx * t), p[1] - (q0[1] + vy * t))
        d1 = (b[0]-a[0])*(d[1]-c[1]) - (b[1]-a[1])*(d[0]-c[0])
        if abs(d1) > 1e-12:
            t = ((c[0]-a[0])*(d[1]-c[1]) - (c[1]-a[1])*(d[0]-c[0])) / d1
            u = ((c[0]-a[0])*(b[1]-a[1]) - (c[1]-a[1])*(b[0]-a[0])) / d1
            if 0 <= t <= 1 and 0 <= u <= 1:
                return 0.0
        return min(dist_pt_seg(a, c, d), dist_pt_seg(b, c, d),
                   dist_pt_seg(c, a, b), dist_pt_seg(d, a, b))

    # rejilla del eje por celdas de 25 m, ya construida arriba en `rejilla`
    def pisa_el_eje(pts):
        """True si la huella del Catastro deja el eje sin paso: la quitamos o el tramo
        queda cerrado (pasa en plazas peatonales y con porches y vuelos del Catastro)."""
        for k in range(len(pts)):
            a, b = pts[k], pts[(k + 1) % len(pts)]
            cx0, cx1 = sorted((int(a[0] // 25), int(b[0] // 25)))
            cy0, cy1 = sorted((int(a[1] // 25), int(b[1] // 25)))
            for cx in range(cx0 - 1, cx1 + 2):
                for cy in range(cy0 - 1, cy1 + 2):
                    for i in rejilla.get((cx, cy), ()):
                        if dist_seg_seg(a, b, eje[i], eje[i + 1]) < PASILLO:
                            return True
        return False
    zd = os.path.join(MOGUER, 'demo', 'zonas')
    if os.path.isdir(zd):
        for z in sorted(os.listdir(zd)):
            p = os.path.join(zd, z, 'base.json')
            if not os.path.exists(p):
                continue
            e = json.load(open(p))['escena']
            ox, oy = e['origen_utm']
            x0, y0, x1, y1 = e['caja']
            if not (caja[0] - 200 < ox < caja[2] + 200 and caja[1] - 200 < oy < caja[3] + 200):
                continue
            fotos = e.get('fotos') or {}
            for c in e['casas']:
                # la zona guarda alguna calle/casa de vecinas con origen distinto:
                # quedarse solo con lo que cae de verdad dentro de su recuadro
                if sum(1 for x, y in c['r'] if x0 <= x <= x1 and y0 <= y <= y1) < len(c['r']) * 0.6:
                    continue
                ref = c.get('ref')
                if ref and ref in vistas:
                    continue
                pts = [(x + ox, y + oy) for x, y in c['r']]
                if not any(caja[0] <= x <= caja[2] and caja[1] <= y <= caja[3] for x, y in pts):
                    continue
                if pisa_el_eje(pts):
                    sobre_eje += 1
                    continue
                if ref:
                    vistas.add(ref)
                f = fotos.get(ref) or {}
                casas.append(dict(r=[[round(x, 1), round(y, 1)] for x, y in pts],
                                  b=round(c.get('b0') or c['b'], 2), h=round(c['h'], 2),
                                  pared=f.get('pared'), zocalo=f.get('zocalo')))
    for c in fondo.get('sueltas', []):
        pts = c['r']
        if not any(caja[0] <= x <= caja[2] and caja[1] <= y <= caja[3] for x, y in pts):
            continue
        if pisa_el_eje(pts):
            sobre_eje += 1
            continue
        casas.append(dict(r=[[round(x, 1), round(y, 1)] for x, y in pts],
                          b=round(c['b'], 2), h=round(c['h'], 2), pared=None, zocalo=None))
    print(f'   {len(casas)} casas en el corredor ({sobre_eje} quitadas por pisar el eje)')

    print('6. salida, hitos y control')
    # la salida va en el primer punto del eje con al menos 3,5 m libres a los lados
    def hueco(i):
        x, y = eje[i]
        d = 99.0
        for c in casas:
            for k in range(len(c['r'])):
                ax, ay = c['r'][k]
                bx, by = c['r'][(k + 1) % len(c['r'])]
                if abs(ax - x) > 30 and abs(bx - x) > 30:
                    continue
                vx, vy = bx - ax, by - ay
                L2 = vx * vx + vy * vy
                t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / L2))
                d = min(d, math.hypot(x - (ax + vx * t), y - (ay + vy * t)))
        return d

    salida = 0
    for i in range(0, min(len(eje) - 6, 220)):
        if hueco(i) >= 3.5:
            salida = i
            break
    print(f'   salida en el punto {salida} del eje ({tramos[min(salida, len(tramos)-1)]["calle"]}), '
          f'{hueco(salida):.1f} m libres')
    # puntos de control cada ~450 m, mas la salida y la meta
    controles = []
    siguiente = 0.0
    for i, t in enumerate(tramos):
        if t['m'] >= siguiente:
            controles.append(i)
            siguiente = t['m'] + 450
    if controles[-1] != len(tramos) - 1:
        controles.append(len(tramos) - 1)

    os.makedirs(SALIDA, exist_ok=True)
    orto = fondo.get('orto')
    if orto:
        open(os.path.join(SALIDA, 'orto.jpg'), 'wb').write(base64.b64decode(orto))

    out = dict(
        nombre='Moguer - La Ribera - Ermita de Montemayor',
        epsg=25829,
        origen=[round(caja[0], 1), round(caja[1], 1)],
        caja=[round(v, 1) for v in caja],
        largo=round(largo_total, 1),
        salida=salida,
        eje=[[round(x - caja[0], 2), round(y - caja[1], 2), round(z, 2)]
             for (x, y), z in zip(eje, perfil)],
        tramos=tramos,
        controles=controles,
        hitos=[[n, i] for n, i in hitos],
        terreno=dict(nx=nx, ny=ny, paso=PASO_TERRENO, z=zs,
                     orto=dict(utm=[fx, fy], paso=fpaso, nx=fnx, ny=fny)),
        casas=[dict(c, r=[[round(x - caja[0], 1), round(y - caja[1], 1)] for x, y in c['r']])
               for c in casas],
        fuentes=dict(
            calles='OpenStreetMap (ODbL)',
            relieve='MDT02 / ortofoto PNOA, IGN-CNIG (CC BY 4.0), via Moguer-3d',
            casas='Direccion General del Catastro, via Moguer-3d'),
    )
    ruta_out = os.path.join(SALIDA, 'tramo.json')
    json.dump(out, open(ruta_out, 'w'), separators=(',', ':'))
    print(f'\nEscrito {ruta_out} ({os.path.getsize(ruta_out)/1e6:.2f} MB)')
    for n, i in hitos:
        print(f'   {n}: m {tramos[min(i, len(tramos)-1)]["m"]:.0f}')
    firmes = collections.Counter()
    for t in tramos:
        firmes[t['firme']] += t['largo']
    print('   firme:', {k: round(v) for k, v in firmes.most_common()})


if __name__ == '__main__':
    main()
