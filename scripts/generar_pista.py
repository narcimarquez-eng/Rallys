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
import array
import collections
import gzip
import struct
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
PASO_TERRENO = 5.0    # el MDT02 es de 2 m; 5 m es el equilibrio malla/tamano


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


def huellas_cerca(moguer, caja):
    """Huellas del Catastro (y casas sueltas del campo) dentro de la caja, en UTM."""
    salida = []
    vistas = set()
    zd = os.path.join(moguer, 'demo', 'zonas')
    if os.path.isdir(zd):
        for z in sorted(os.listdir(zd)):
            ruta = os.path.join(zd, z, 'base.json')
            if not os.path.exists(ruta):
                continue
            e = json.load(open(ruta))['escena']
            ox, oy = e['origen_utm']
            x0, y0, x1, y1 = e['caja']
            if not (caja[0] - 200 < ox < caja[2] + 200 and caja[1] - 200 < oy < caja[3] + 200):
                continue
            for c in e['casas']:
                # cada zona guarda también casas de las vecinas, y alguna con el origen
                # equivocado: vale la copia que cae dentro del recuadro de su propia zona,
                # y solo una por referencia catastral
                if sum(1 for x, y in c['r'] if x0 <= x <= x1 and y0 <= y <= y1) < len(c['r']) * 0.6:
                    continue
                # la misma casa sale en varias zonas con décimas distintas: la marca
                # redondea a medio metro para reconocerla (dentro de una parcela puede
                # haber varias partes de edificio, que sí son casas distintas)
                marca = (c.get('ref'), len(c['r']),
                         tuple(round((x + ox) * 2) for x, _ in c['r']),
                         tuple(round((y + oy) * 2) for _, y in c['r']))
                if marca in vistas:
                    continue
                pts = [(x + ox, y + oy) for x, y in c['r']]
                if not any(caja[0] <= x <= caja[2] and caja[1] <= y <= caja[3] for x, y in pts):
                    continue
                vistas.add(marca)
                salida.append(pts)
    return salida


def en_poligono(x, y, pts):
    dentro = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def rejilla_huellas(huellas, celda=20):
    """Huellas por celda, para saber si un punto cae dentro de una casa."""
    rej = collections.defaultdict(list)
    for i, pts in enumerate(huellas):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        for cx in range(int(min(xs) // celda), int(max(xs) // celda) + 1):
            for cy in range(int(min(ys) // celda), int(max(ys) // celda) + 1):
                rej[(cx, cy)].append(i)
    return rej


def en_casa(x, y, huellas, rejh, celda=20):
    for i in rejh.get((int(x // celda), int(y // celda)), ()):
        pts = huellas[i]
        dentro = False
        j = len(pts) - 1
        for k in range(len(pts)):
            xi, yi = pts[k]
            xj, yj = pts[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
                dentro = not dentro
            j = k
        if dentro:
            return True
    return False


def rejilla_muros(huellas, celda=20):
    rej = collections.defaultdict(list)
    muros = []
    for pts in huellas:
        for k in range(len(pts)):
            a, b = pts[k], pts[(k + 1) % len(pts)]
            i = len(muros)
            muros.append((a, b))
            for cx in range(int(min(a[0], b[0]) // celda), int(max(a[0], b[0]) // celda) + 1):
                for cy in range(int(min(a[1], b[1]) // celda), int(max(a[1], b[1]) // celda) + 1):
                    rej[(cx, cy)].append(i)
    return muros, rej


def hueco_perpendicular(eje, i, muros, rej, huellas, rejh, alcance=16.0, celda=20):
    """Hueco libre de calle en el punto i del eje, medido en perpendicular.

    Devuelve (centro, izq, der): cuánto hay que correr el eje para quedar en medio de
    la calle y cuánto queda libre a cada lado de ese centro. Hace falta porque el eje
    de OpenStreetMap no va por el medio e incluso entra dentro de las huellas del
    Catastro (en la calle Andalucía pasa por dentro de varias casas): se cortan las
    fachadas con la perpendicular y se busca el tramo libre más cercano.
    """
    x, y = eje[i]
    ax, ay = eje[max(0, i - 1)]
    bx, by = eje[min(len(eje) - 1, i + 1)]
    vx, vy = bx - ax, by - ay
    L = math.hypot(vx, vy) or 1.0
    nx_, ny_ = -vy / L, vx / L
    cortes = []
    cx, cy = int(x // celda), int(y // celda)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for j in rej.get((cx + dx, cy + dy), ()):
                p0, p1 = muros[j]
                ex, ey = p1[0] - p0[0], p1[1] - p0[1]
                den = nx_ * ey - ny_ * ex
                if abs(den) < 1e-9:
                    continue
                qx, qy = p0[0] - x, p0[1] - y
                t = (qx * ey - qy * ex) / den          # a lo largo de la perpendicular
                u = (qx * ny_ - qy * nx_) / -den       # a lo largo del muro
                if -alcance <= t <= alcance and 0.0 <= u <= 1.0:
                    cortes.append(t)
    if not cortes:
        return 0.0, alcance, alcance
    cortes.sort()
    # cada trozo entre dos cortes es calle o casa: se mira su punto medio, porque
    # contar cruces falla cuando el rayo empieza dentro de una manzana
    bordes = [-alcance] + cortes + [alcance]
    libres = []
    for k in range(len(bordes) - 1):
        a, b = bordes[k], bordes[k + 1]
        if b - a <= 0.3:
            continue
        mx = x + nx_ * (a + b) / 2
        my = y + ny_ * (a + b) / 2
        if not en_casa(mx, my, huellas, rejh):
            libres.append((a, b))
    if not libres:
        return 0.0, 0.0, 0.0
    # el tramo libre que vale: el que pisa el eje; si el eje cae dentro de una casa,
    # el más ancho de los cercanos
    conel = [h for h in libres if h[0] <= 0 <= h[1]]
    if conel and conel[0][1] - conel[0][0] >= 3.0:
        a, b = conel[0]
    else:
        a, b = max(libres, key=lambda h: (h[1] - h[0]) - abs((h[0] + h[1]) / 2) * 0.35)
    medio = (a + b) / 2
    return medio, b - medio, medio - a


def relativa(c, caja):
    """Pasa la casa y sus fachadas al origen del corredor."""
    def pt(p):
        return [round(p[0] - caja[0], 1), round(p[1] - caja[1], 1)]
    d = dict(c, r=[pt(p) for p in c['r']])
    if c.get('fg'):
        d['fg'] = [[pt(a), pt(b), n] for a, b, n in c['fg']]
    if c.get('fach'):
        d['fach'] = [dict(F, f=[[pt(a), pt(b)] for a, b in F['f']]) for F in c['fach']]
    return d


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

    print('2b. centrado del eje entre fachadas')
    # El eje de OpenStreetMap no va por el medio de la calle: en la calle Andalucía hay
    # huellas del Catastro a 0,1 m. Moguer-3d lo resuelve con un desplazamiento medido
    # (`off`); aquí se mide el hueco libre a cada lado y se corre el eje al centro.
    xs0 = [p[0] for p in eje]
    ys0 = [p[1] for p in eje]
    caja0 = [min(xs0) - MARGEN, min(ys0) - MARGEN, max(xs0) + MARGEN, max(ys0) + MARGEN]
    huellas = huellas_cerca(MOGUER, caja0)
    muros_c, rej_c = rejilla_muros(huellas)
    rejh_c = rejilla_huellas(huellas)
    print(f'   {len(huellas)} huellas del Catastro alrededor del tramo')
    corrimiento = []
    for i in range(len(eje)):
        medio, izq, der = hueco_perpendicular(eje, i, muros_c, rej_c, huellas, rejh_c)
        corrimiento.append(max(-6.0, min(6.0, medio)))
    corrimiento = suavizar(corrimiento, 4)
    movidos = 0
    nuevo_eje = []
    for i, (x, y) in enumerate(eje):
        ax, ay = eje[max(0, i - 1)]
        bx, by = eje[min(len(eje) - 1, i + 1)]
        vx, vy = bx - ax, by - ay
        L = math.hypot(vx, vy) or 1.0
        d = corrimiento[i]
        if abs(d) > 0.3:
            movidos += 1
        nuevo_eje.append((x + (-vy / L) * d, y + (vx / L) * d))
    eje = nuevo_eje
    libre = [hueco_perpendicular(eje, i, muros_c, rej_c, huellas, rejh_c)[1:]
             for i in range(len(eje))]
    print(f'   {movidos} puntos corridos más de 30 cm (máximo '
          f'{max(abs(d) for d in corrimiento):.1f} m)')

    print('3. relieve y ortofoto del fondo de Moguer-3d')
    fondo = json.load(open(os.path.join(MOGUER, 'demo', 'fondo.json')))
    fx, fy, fpaso, fnx, fny = fondo['utm'][0], fondo['utm'][1], fondo['paso'], fondo['nx'], fondo['ny']

    # la malla de fondo.json se recorre de norte a sur: la fila 0 es la del norte
    fy1 = fy + fny * fpaso

    def cota_fondo(x, y):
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

    # El relieve fino: el MDT02 de 2 m del propio Moguer-3d (datos/mdt02_moguer.tif).
    # Cubre E 690047-694647 / N 4125300-4129700; fuera de ahi (el norte de las
    # marismas) se sigue con la malla de 10 m del fondo.
    mdt = None
    ruta_mdt = os.path.join(MOGUER, 'datos', 'mdt02_moguer.tif')
    if os.path.exists(ruta_mdt):
        try:
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
            from mdt02 import MDT02
            mdt = MDT02(ruta_mdt)
            print(f'   relieve del MDT02 de {mdt.paso:.0f} m ({mdt.w}x{mdt.h})')
        except Exception as e:
            print(f'   sin MDT02 ({e}), se sigue con la malla de 10 m')

    if mdt is not None:
        mx0, my1 = mdt.x0, mdt.y0
        mx1, my0 = mdt.x0 + mdt.w * mdt.paso, mdt.y0 - mdt.h * mdt.paso

        def cota(x, y):
            if mx0 + 2 < x < mx1 - 2 and my0 + 2 < y < my1 - 2:
                return mdt.cota(x, y)
            return cota_fondo(x, y)
    else:
        cota = cota_fondo

    # perfil del eje, suavizado: una carretera no copia cada diente de la malla de 10 m
    perfil = suavizar([cota(x, y) for x, y in eje], 10)

    # ancho y firme de cada trozo del eje, heredados del segmento de OSM del que sale
    SEMI_MIN = 1.75          # media calzada mínima: el coche mide 1,72 m
    tramos = []
    acum = 0.0
    for i in range(len(eje) - 1):
        s = segs[aristas[min(de_arista[i], len(aristas) - 1)]]
        nombre, agarre, tex = FIRME.get(s['tipo'], ('asfalto', 1.0, 'asfalto'))
        ancho = s['ancho'] or anchos_cat.get(s['nombre']) or ANCHO_DEF.get(s['tipo'], 6.0)
        ancho = max(3.2, min(13.0, ancho))
        largo = math.dist(eje[i], eje[i + 1])
        # la calzada se estrecha a lo que de verdad queda libre entre fachadas
        izq = min(libre[i][0], libre[i + 1][0]) - 0.25
        der = min(libre[i][1], libre[i + 1][1]) - 0.25
        al = max(SEMI_MIN, min(ancho / 2, izq))
        ar = max(SEMI_MIN, min(ancho / 2, der))
        tramos.append(dict(i=i, calle=s['nombre'] or '(sin nombre)', tipo=s['tipo'],
                           firme=nombre, agarre=agarre, tex=tex,
                           ancho=round(al + ar, 2), al=round(al, 2), ar=round(ar, 2),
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

    print('5. casas y fachadas')
    quitadas = []   # huellas borradas por pisar el eje: sus elementos tambien sobran
    DIST_FACHADA = 42.0      # solo las fachadas que se ven desde el tramo llevan imagen
    usadas = {}
    _cache_img = {}

    def imagenes(zona):
        """Imágenes de fachada de una zona (detalle.json de Moguer-3d): la foto
        enderezada, la rehecha en Python o la fachada simulada, según la calidad."""
        if zona not in _cache_img:
            ruta = os.path.join(MOGUER, 'demo', 'zonas', zona, 'detalle.json')
            try:
                _cache_img[zona] = json.load(open(ruta)).get('fotos') or {}
            except Exception:
                _cache_img[zona] = {}
        return _cache_img[zona]

    casas = []
    vistas = set()
    sobre_eje = 0

    PASILLO = 1.45   # solo se quita lo que cierra el paso: el coche mide 1,7 m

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
                # la misma casa sale en varias zonas: la que manda es la de la zona que
                # le puso la imagen de fachada (las vecinas le dibujan una genérica)
                # la misma casa sale en varias zonas con décimas distintas: la marca
                # redondea a medio metro para reconocerla
                marca = (ref, len(c['r']),
                         tuple(round((x + ox) * 2) for x, _ in c['r']),
                         tuple(round((y + oy) * 2) for _, y in c['r']))
                if marca in vistas and not c.get('fach'):
                    continue
                if marca in vistas and c.get('fach'):
                    vistas.discard(marca)
                    casas[:] = [k for k in casas if k.get('marca') != marca]
                pts = [(x + ox, y + oy) for x, y in c['r']]
                if not any(caja[0] <= x <= caja[2] and caja[1] <= y <= caja[3] for x, y in pts):
                    continue
                if pisa_el_eje(pts):
                    sobre_eje += 1
                    quitadas.append(pts)
                    continue
                vistas.add(marca)
                f = fotos.get(ref) or {}
                casa = dict(marca=marca,
                            r=[[round(x, 1), round(y, 1)] for x, y in pts],
                            b=round(c.get('b0') or c['b'], 2), h=round(c['h'], 2),
                            bc=round(c['b'], 2), pl=max(1, c.get('pl') or 1),
                            pared=f.get('pared'), zocalo=f.get('zocalo'))
                # fachadas a la calle: las dibujadas del Catastro (fg) y las que llevan
                # imagen de fachada (fach -> foto enderezada, rehecha o simulada en Python)
                dcx = sum(p[0] for p in pts) / len(pts)
                dcy = sum(p[1] for p in pts) / len(pts)
                cerca = cerca_eje(dcx, dcy, DIST_FACHADA) is not None
                if c.get('fg'):
                    casa['fg'] = [[[round(a[0] + ox, 1), round(a[1] + oy, 1)],
                                   [round(b[0] + ox, 1), round(b[1] + oy, 1)],
                                   [round(nx, 3), round(ny, 3)]]
                                  for a, b, nx, ny in c['fg']]
                if cerca and c.get('fach'):
                    fach = []
                    for F in c['fach']:
                        inf = fotos.get(F['foto'])
                        if not inf:
                            continue
                        img = imagenes(z).get(F['foto'])
                        if not img:
                            continue
                        clave = F['foto']
                        usadas[clave] = img
                        fach.append(dict(
                            foto=clave,
                            f=[[[round(a[0] + ox, 1), round(a[1] + oy, 1)],
                                [round(b[0] + ox, 1), round(b[1] + oy, 1)]] for a, b in F['f']],
                            fn=[[round(n[0], 3), round(n[1], 3)] for n in F.get('fn', [])],
                            ft=round(F.get('ft') or 0, 2), fo=round(F.get('fo') or 0, 2),
                            asp=inf.get('asp'), v=inf.get('v'), veces=inf.get('veces'),
                            hf=inf.get('hf'),
                            # huecos, rejas y balcones que Moguer-3d saca de la foto:
                            # sin ellos la fachada es la foto plana, con los vanos
                            # pintados y los peatones y manchas que trae la foto
                            el=[{k2: (round(v2, 4) if isinstance(v2, float) else v2)
                                 for k2, v2 in x.items()}
                                for x in (inf.get('elementos') or [])]))
                    if fach:
                        casa['fach'] = fach
                casas.append(casa)
    for c in fondo.get('sueltas', []):
        pts = c['r']
        if not any(caja[0] <= x <= caja[2] and caja[1] <= y <= caja[3] for x, y in pts):
            continue
        if pisa_el_eje(pts):
            sobre_eje += 1
            quitadas.append(pts)
            continue
        casas.append(dict(r=[[round(x, 1), round(y, 1)] for x, y in pts],
                          b=round(c['b'], 2), h=round(c['h'], 2), bc=round(c['b'], 2),
                          pl=1, pared=None, zocalo=None))
    con_fg = sum(1 for c in casas if c.get('fg'))
    con_foto = sum(1 for c in casas if c.get('fach'))
    print(f'   {len(casas)} casas en el corredor ({sobre_eje} quitadas por pisar el eje)')
    print(f'   fachadas a la calle: {con_fg} dibujadas del Catastro, {con_foto} con imagen '
          f'({len(usadas)} imágenes, {sum(len(v) for v in usadas.values())*3//4/1e6:.1f} MB)')

    print(f'   calzada media {sum(t["ancho"] for t in tramos)/len(tramos):.1f} m, '
          f'mínima {min(t["ancho"] for t in tramos):.1f} m, '
          f'{sum(1 for t in tramos if t["ancho"] < 5)} trozos de menos de 5 m')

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

    # ------------------------------------------------------------------
    print('7. balcones, rejas y cornisas (elementos.glb de Moguer-3d)')
    DIST_ELEM = 45.0

    # El terreno del corredor esta rebajado a la rasante de la carretera y las casas
    # se anclan a el, asi que los elementos (que vienen en su cota original del
    # Catastro) hay que bajarlos lo mismo que su casa o se quedan volando.
    def cota_pista(x, y):
        i = (x - caja[0]) / PASO_TERRENO
        j = (y - caja[1]) / PASO_TERRENO
        i0 = max(0, min(nx - 2, int(i)))
        j0 = max(0, min(ny - 2, int(j)))
        ti, tj = i - i0, j - j0
        z00 = zs[j0 * nx + i0]; z10 = zs[j0 * nx + i0 + 1]
        z01 = zs[(j0 + 1) * nx + i0]; z11 = zs[(j0 + 1) * nx + i0 + 1]
        return (z00 * (1 - ti) + z10 * ti) * (1 - tj) + (z01 * (1 - ti) + z11 * ti) * tj

    # Cada elemento va atado a SU casa: la que tiene la fachada mas cerca (no la del
    # centroide mas cercano, que en las manzanas largas es la de al lado). La casa se
    # ancla al terreno rebajado a la rasante, asi que el elemento baja lo mismo que
    # ella. Lo que no tiene casa a menos de 2 m es de una huella que ya no esta
    # (pisaba el eje) y se tira: si no, se queda la reja colgada en el aire.
    CERCA_CASA = 2.0
    rej_mur = collections.defaultdict(list)
    for ic, c in enumerate(casas):
        pr = c['r']
        cxm = sum(q[0] for q in pr) / len(pr)
        cym = sum(q[1] for q in pr) / len(pr)
        bb = c.get('bc', c['b'])
        c['_baja'] = min(bb, cota_pista(cxm, cym)) - bb          # <= 0
        for k in range(len(pr)):
            ax1, ay1 = pr[k]
            bx1, by1 = pr[(k + 1) % len(pr)]
            paso1 = max(1, int(math.hypot(bx1 - ax1, by1 - ay1) // 6) + 1)
            for t1 in range(paso1 + 1):
                u1 = t1 / paso1
                px1 = ax1 + (bx1 - ax1) * u1
                py1 = ay1 + (by1 - ay1) * u1
                rej_mur[(int(px1 // 6), int(py1 // 6))].append((px1, py1, ic))

    def casa_de(x, y):
        mejor, dm = None, CERCA_CASA ** 2
        cx1, cy1 = int(x // 6), int(y // 6)
        for dx1 in (-1, 0, 1):
            for dy1 in (-1, 0, 1):
                for px1, py1, ic in rej_mur.get((cx1 + dx1, cy1 + dy1), ()):
                    d1 = (x - px1) ** 2 + (y - py1) ** 2
                    if d1 < dm:
                        dm, mejor = d1, ic
        return mejor

    el_pos = bytearray()
    el_col = bytearray()
    el_idx = array.array('I')
    vistos_v = {}
    n_tri = 0
    zonas_el = 0
    if os.path.isdir(zd):
        for z in sorted(os.listdir(zd)):
            pd = os.path.join(zd, z, 'detalle.json')
            pb = os.path.join(zd, z, 'base.json')
            if not (os.path.exists(pd) and os.path.exists(pb)):
                continue
            esc = json.load(open(pb))['escena']
            bb = (esc.get('zona') or {}).get('bbox')
            if not bb:
                continue
            cE, cN = (bb[0] + bb[2]) / 2.0, (bb[1] + bb[3]) / 2.0
            if not (caja[0] - 220 < cE < caja[2] + 220 and caja[1] - 220 < cN < caja[3] + 220):
                continue
            el = (json.load(open(pd)) or {}).get('elementos')
            if not el:
                continue
            crudo = base64.b64decode(el.get('gz') or el.get('glb'))
            if el.get('gz'):
                crudo = gzip.decompress(crudo)
            largo = struct.unpack('<I', crudo[8:12])[0]
            off, trozos = 12, []
            while off < largo:
                clen, ctipo = struct.unpack('<II', crudo[off:off + 8])
                off += 8
                trozos.append((ctipo, crudo[off:off + clen]))
                off += clen
            gj = json.loads(trozos[0][1].decode('utf8').rstrip('\x00 '))
            BIN = trozos[1][1]
            if not gj.get('meshes') or not gj['meshes'][0].get('primitives'):
                continue
            prim = gj['meshes'][0]['primitives'][0]
            if prim.get('mode', 4) != 4 or 'indices' not in prim:
                continue

            def lee(i):
                ac = gj['accessors'][i]
                bv = gj['bufferViews'][ac['bufferView']]
                ini = bv.get('byteOffset', 0) + ac.get('byteOffset', 0)
                n = ac['count']
                if ac['componentType'] == 5125:
                    return struct.unpack_from(f'<{n}I', BIN, ini)
                if ac['componentType'] == 5123:
                    return struct.unpack_from(f'<{n}H', BIN, ini)
                if ac['componentType'] == 5126:
                    k = {'VEC3': 3, 'VEC4': 4, 'SCALAR': 1}[ac['type']]
                    return struct.unpack_from(f'<{n * k}f', BIN, ini)
                if ac['componentType'] == 5121:
                    k = {'VEC3': 3, 'VEC4': 4, 'SCALAR': 1}[ac['type']]
                    return BIN[ini:ini + n * k]
                raise ValueError(ac['componentType'])

            idx = lee(prim['indices'])
            pos = lee(prim['attributes']['POSITION'])
            colbytes = lee(prim['attributes']['COLOR_0']) if 'COLOR_0' in prim['attributes'] else None
            # la malla va en coordenadas de la zona: E = x + centro, N = centro - z
            antes = n_tri
            for t in range(0, len(idx), 3):
                a, b, c2 = idx[t], idx[t + 1], idx[t + 2]
                cx = (pos[a * 3] + pos[b * 3] + pos[c2 * 3]) / 3.0 + cE
                cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c2 * 3 + 2]) / 3.0
                cy = cN - cz
                m = cerca_eje(cx, cy, DIST_ELEM)
                if m is None:
                    continue
                ic = casa_de(cx, cy)
                if ic is None:
                    continue
                baja = casas[ic]['_baja']
                for v in (a, b, c2):
                    vx3 = round(pos[v * 3] + cE - caja[0], 3)
                    vy3 = round(pos[v * 3 + 1] + baja, 3)
                    vz3 = round((cN - pos[v * 3 + 2]) - caja[1], 3)
                    cc3 = bytes(colbytes[v * 4:v * 4 + 3]) if colbytes else b'\xc8\xc8\xc8'
                    llave = (vx3, vy3, vz3, cc3)
                    k3 = vistos_v.get(llave)
                    if k3 is None:
                        k3 = len(vistos_v)
                        vistos_v[llave] = k3
                        el_pos += struct.pack('<3f', vx3, vy3, vz3)
                        el_col += cc3
                    el_idx.append(k3)
                n_tri += 1
            if n_tri > antes:
                zonas_el += 1
    print(f'   {n_tri} triangulos y {len(vistos_v)} vertices de {zonas_el} zonas '
          f'({(len(el_pos) + len(el_col) + len(el_idx) * 4) / 1e6:.1f} MB)')

    # ------------------------------------------------------------------
    print('8. arboles y arbustos (naturaleza.json de Moguer-3d)')
    DIST_NAT = 120.0
    arboles, arbustos = [], []
    ruta_nat = os.path.join(MOGUER, 'demo', 'naturaleza.json')
    if os.path.exists(ruta_nat):
        N = json.load(open(ruta_nat))
        nx0, ny0 = N['cx0'], N['cy0']
        for nombre, paso_n, destino in (('arboles', 7, arboles), ('arbustos', 6, arbustos)):
            a = N.get(nombre) or []
            for i in range(0, len(a), paso_n):
                E = a[i] + nx0
                Nn = ny0 - a[i + 2]
                if not (caja[0] <= E <= caja[2] and caja[1] <= Nn <= caja[3]):
                    continue
                m = cerca_eje(E, Nn, DIST_NAT)
                if m is None:
                    continue
                if m[0] < m[2] / 2 + 0.5:        # no plantar arboles en la calzada
                    continue
                destino.append([round(E - caja[0], 1), round(Nn - caja[1], 1),
                                round(cota_pista(E, Nn), 2), round(a[i + 3], 3),
                                round(a[i + 4], 3), int(a[i + 5])])
        print(f'   {len(arboles)} arboles y {len(arbustos)} arbustos a menos de '
              f'{DIST_NAT:.0f} m del tramo')
    else:
        print('   sin naturaleza.json')

    os.makedirs(SALIDA, exist_ok=True)
    if n_tri:
        with open(os.path.join(SALIDA, 'elementos.bin'), 'wb') as fh:
            fh.write(struct.pack('<II', len(vistos_v), n_tri))
            fh.write(el_pos)                      # 3 float32 por vertice
            fh.write(el_col)                      # 3 bytes por vertice
            fh.write(el_idx.tobytes())            # 3 uint32 por triangulo
    rel = array.array('h', (max(-32000, min(32000, int(round(v * 100)))) for v in zs))
    if sys.byteorder != 'little':
        rel.byteswap()
    open(os.path.join(SALIDA, 'terreno.bin'), 'wb').write(rel.tobytes())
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
        terreno=dict(nx=nx, ny=ny, paso=PASO_TERRENO, bin='terreno.bin',
                     orto=dict(utm=[fx, fy], paso=fpaso, nx=fnx, ny=fny)),
        casas=[{k: v for k, v in relativa(c, caja).items()
                if k != 'marca' and not k.startswith('_')}
               for c in casas],
        fuentes=dict(
            calles='OpenStreetMap (ODbL)',
            relieve='MDT02 / ortofoto PNOA, IGN-CNIG (CC BY 4.0), via Moguer-3d',
            casas='Direccion General del Catastro, via Moguer-3d'),
        elementos=n_tri,
        arboles=arboles,
        arbustos=arbustos,
    )
    json.dump(usadas, open(os.path.join(SALIDA, 'fachadas.json'), 'w'), separators=(',', ':'))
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
