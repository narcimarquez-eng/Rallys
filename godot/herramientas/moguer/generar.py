#!/usr/bin/env python3
"""Genera el tramo de Moguer: calles, relieve y casas (necesita numpy, scipy y pillow).
Uso: python3 generar.py <carpeta de Moguer-3d> <carpeta de paso> [vista.png]   → ../../recursos/tramos/moguer/ (y las mallas en bruto en la de
paso: las convierte  godot --headless --path ../.. -s herramientas/moguer/a_mallas.gd -- <carpeta de paso>)
Fuentes: Catastro (plantas y alturas), OpenStreetMap (calles) y MDT02 del IGN (relieve), por medio de Moguer-3d. Las fachadas del
centro están descritas a mano en casas.py; las demás se deducen del color, el zócalo y las plantas de cada casa.
Ejes: x este, z sur, y arriba; el origen es E 691697, N 4127550 (ETRS89, huso 29)."""
import sys, os, multiprocessing, json, gzip, zlib, collections, math
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter1d, gaussian_filter, map_coordinates, label, minimum_filter1d
from scipy.spatial import cKDTree
import fachadas as fc
from casas import F as FICHAS
aqui = os.path.dirname(os.path.abspath(__file__)); M3, TMP = sys.argv[1:3]; sal = os.path.join(aqui, '..', '..', 'recursos', 'tramos', 'moguer'); os.makedirs(sal, exist_ok=True)
CX, CY = 691697.0, 4127550.0
LADO, N = 1536.0, 1024; CEL = LADO / N; LEJOS, NL = 7680.0, 320
C = json.load(open(aqui + '/datos/circuito.json'))
# Desvíos sobre el circuito original: Costa Rica y Fuentes, enteras (del punto i al j del eje, por estos sitios; cada uno, con su calle)
DESVIOS = [(350, 398, [('Calle Molinos', [(-88, -396), (-93, -418), (-106.5, -472), (-112.5, -514)]), ('Calle Panamá', [(-106, -519), (-64, -538)]), ('Calle Perú', [(-59, -545), (-88, -627)]), ('Calle Argentina', [(-83, -634), (-10, -653)]),
              ('Calle Costa Rica', [(-3, -649), (20, -562), (25, -536), (28, -519), (35, -476), (44, -434)]), ('Plaza de la Coronación', [(52, -418), (60, -411), (71, -412), (78, -423)])]),
           (809, 906, [('Calle Pino de la Corona', [(261, 441), (284, 413.5), (345, 343), (374, 308)]), ('Calle Fuentes', [(374, 300), (350, 281), (308, 245), (276, 218), (264, 205), (243, 192), (222, 182), (207, 177), (186, 177), (173, 176), (155, 173), (135, 169), (91, 162), (63, 157)]),
              ('Calle Cristóbal Colón', [(52, 153), (50, 148), (56, 144)]), ('Calle Padre Gómez', [(63, 143), (93, 129), (127, 118)]), ('Calle Santarén', [(130.5, 112), (127, 80), (125, 69)])])]
def con_desvios(eje, nombres):
    E, N_, i = [], [], 0
    for a, b, partes_ in DESVIOS:
        E += eje[i:a]; N_ += nombres[i:a]; i = b
        for calle, pts in partes_:
            for p in pts:
                n = max(1, int(np.hypot(p[0] - E[-1][0], p[1] - E[-1][1]) / 3)); q = E[-1]
                for k in range(1, n + 1): E.append([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); N_.append(calle)
    return E + eje[i:], N_ + nombres[i:]
EJE, NOMBRES = con_desvios([p[:2] for p in C['eje']], [t['calle'] for t in C['tramos']])
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

# --- casas, calles y relieve
partes, fotos, calles = {}, {}, {}
for z in C['zonasRuta']:
    e = json.load(open(f'{M3}/demo/zonas/{z}/base.json'))['escena']; ox, oy = e['origen_utm']; f = lambda p: (p[0] + ox - CX, CY - oy + p[1])
    for c in e['casas']: r = [f(p) for p in c['r']]; partes[c['ref'], round(r[0][0], 1), round(r[0][1], 1)] = dict(ref=c['ref'], pl=c['pl'], h=c['h'], r=r)
    fotos.update(e['fotos'])
    for c in e['calles']: calles[c['id'], round(c['p'][0][0] + ox, 0), round(c['p'][0][1] - oy, 0)] = dict(nombre=c['nombre'], tipo=c['tipo'], ancho=c.get('ancho', 5.0), p=np.array([f(p) for p in c['p']]))
partes = list(partes.values()); calles = list(calles.values())
im = Image.open(M3 + '/datos/mdt02_moguer.tif'); MDT = np.asarray(im, np.float32); assert MDT.shape == (2200, 2300), MDT.shape
def cota(x, z): # el MDT02 empieza en E 690047, N 4129700
    return map_coordinates(MDT, [(np.asarray(z) + 4129700 - CY) / 2 - .5, (np.asarray(x) + CX - 690047) / 2 - .5], order=1, mode='nearest')

# --- qué hay construido (0,5 m) y a qué distancia
R, NR = .5, int(LADO / .5); idx = lambda v: np.clip(((np.asarray(v) + LADO / 2) / R).astype(int), 0, NR - 1)
im = Image.new('L', (NR, NR)); d = ImageDraw.Draw(im)
for p in partes: d.polygon([((a + LADO / 2) / R, (b + LADO / 2) / R) for a, b in p['r']], fill=255)
IG = json.load(open(M3 + '/demo/iglesia.json')); IGC = np.array([IG['utm'][0] - CX, CY - IG['utm'][1]]); IGD = np.array([2.2, -2.2]); IGH = [tuple(map(float, IGC + IGD + (np.array([a - CX, CY - b]) - IGC) * .88)) for a, b in IG['huella']]   # la huella es aproximada: entera, tapa la calle de atrás
d.polygon([((a + LADO / 2) / R, (b + LADO / 2) / R) for a, b in IGH], fill=255)
OCU = np.asarray(im) > 0; LIBRE = distance_transform_edt(~OCU) * R
SIGNO = LIBRE - distance_transform_edt(OCU) * R; GZ, GX = np.gradient(gaussian_filter(SIGNO, 1.5))
def libre(x, z, que=None): return map_coordinates(LIBRE if que is None else que, [(np.asarray(z) + LADO / 2) / R - .5, (np.asarray(x) + LADO / 2) / R - .5], order=1, mode='nearest')

# --- trazado: el eje real, con las esquinas abiertas todo lo que dejan las casas
def parejo(P, paso):
    Q = np.vstack([P, P[:1]]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]; m = int(round(s[-1] / paso)); t = np.linspace(0, s[-1], m, endpoint=False)
    return np.c_[np.interp(t, s, Q[:, 0]), np.interp(t, s, Q[:, 1])], s[-1]
P = np.array(EJE); P, _ = parejo(P, 1.0); P0 = P.copy()
for k in range(700): # (en la entrada a la calle Panamá se deja arrimar más a la esquina: si no, se llega cruzado a la boca, que es estrecha)
    P += .30 * ((np.roll(P, 1, 0) + np.roll(P, -1, 0)) / 2 - P)
    if k % 20 == 0: P += .10 * (gaussian_filter1d(P, 5, axis=0, mode='wrap') - P)
    q = libre(P[:, 0], P[:, 1], SIGNO); falta = np.clip(3.1 - 1.0 * np.exp(-((P[:, 0] + 110) ** 2 + (P[:, 1] + 517) ** 2) / 40) - q, 0, 2.5); i, j = idx(P[:, 1]), idx(P[:, 0]); g = np.c_[GX[i, j], GZ[i, j]]; g /= np.linalg.norm(g, axis=1)[:, None] + 1e-6; P += g * (falta * .22)[:, None]
    if k % 25 == 24: P, _ = parejo(P, 1.0)
for k in range(20): # en los callejones, por el medio
    n_ = np.roll(P, -2, 0) - np.roll(P, 2, 0); n_ /= np.linalg.norm(n_, axis=1)[:, None]; n_ = np.c_[n_[:, 1], -n_[:, 0]]; hh = []
    for l in (1, -1):
        a_ = np.full(len(P), 9.0)
        for s in np.arange(9, .2, -.25): q = P + n_ * l * s; a_[OCU[idx(q[:, 1]), idx(q[:, 0])]] = s
        hh.append(minimum_filter1d(a_, 5, mode='wrap'))
    e_ = gaussian_filter1d((hh[0] + hh[1] < 6.5).astype(float), 3, mode='wrap')[:, None]; P += n_ * e_ * gaussian_filter1d(np.where(hh[0] + hh[1] < 6.5, (hh[0] - hh[1]) * .3, 0), 2, mode='wrap')[:, None]; P += (gaussian_filter1d(P, 1.0 if k < 12 else .6, axis=0, mode='wrap') - P) * e_
P = gaussian_filter1d(P, .9, axis=0, mode='wrap'); P, LARGO = parejo(P, 2.0); M = len(P); PASO = LARGO / M
ini = (int(np.argmin(np.hypot(P[:, 0] - EJE[0][0], P[:, 1] - EJE[0][1]))) - 50) % M; P = np.roll(P, -ini, 0)
T = np.roll(P, -1, 0) - np.roll(P, 1, 0); T /= np.linalg.norm(T, axis=1)[:, None]; IZQ = np.c_[T[:, 1], -T[:, 0]]
rum = np.unwrap(np.arctan2(T[:, 0], T[:, 1])); dr = (np.roll(rum, -1) - np.roll(rum, 1) + np.pi) % (2 * np.pi) - np.pi; K = gaussian_filter1d(dr / (2 * PASO), 1.5, mode='wrap')
arb0 = cKDTree(np.array(EJE)); cual = arb0.query(P)[1]; nombre = [NOMBRES[i] for i in cual]
y = cota(P[:, 0], P[:, 1]); y = gaussian_filter1d(y, 7, mode='wrap')
for _ in range(300):
    d = np.roll(y, -1) - y; ex = d - np.clip(d, -.11 * PASO, .11 * PASO)
    if np.abs(ex).max() < 1e-3: break
    y += ex * .25; y -= np.roll(ex, 1) * .25; y = gaussian_filter1d(y, 1, mode='wrap')
y = gaussian_filter1d(y, 3, mode='wrap')
def hueco(lado): # metros libres hacia un lado, hasta la primera casa
    L = np.full(M, 16.0)
    for s in np.arange(16, .4, -.25): q = P + IZQ * lado * s; o = OCU[idx(q[:, 1]), idx(q[:, 0])]; L[o] = s
    return L
DI, DD = hueco(1), hueco(-1); mn = lambda a, n=5: gaussian_filter1d(minimum_filter1d(a, n, mode='wrap'), 1.5, mode='wrap')
# tipo de calle: 0 asfalto, 1 adoquín, 2 losas con cuadros (Andalucía), 3 mosaico de ondas (Reyes Católicos)
TIPO = {'Calle Andalucía': 2, 'Plaza del Cabildo': 2, 'Calle Reyes Católicos': 3, 'Calle Castillo': 1, 'Plaza de Nuestra Señora de Montemayor': 1, 'Calle Tras Iglesia': 1, 'Calle Santo Cristo': 1, 'Calle Santo Domingo': 1, 'Calle Betanzos': 1}
tipo = np.array([TIPO.get(n, 0) for n in nombre]); llana = gaussian_filter1d((tipo >= 2).astype(float), 1.5, mode='wrap')
sI, sD = mn(DI), mn(DD); semi = np.clip(np.minimum(sI, sD) - 1.05, 2.3, 4.3) * (1 - llana) + np.clip(np.minimum(sI, sD) - .35, 2.4, 5.0) * llana; semi = gaussian_filter1d(semi, 4, mode='wrap'); tope = np.maximum(minimum_filter1d(np.minimum(np.minimum(DI, DD), libre(P[:, 0], P[:, 1])), 5, mode='wrap') - .25, 1.3)
semi = np.minimum(semi, tope); semi = np.minimum(gaussian_filter1d(semi, 1.2, mode='wrap'), tope); print(f'  media calzada {semi.min():.1f}–{semi.max():.1f} m')
q = libre(P[:, 0], P[:, 1]); print('  estrecheces', [(k, nombre[k], round(float(q[k]), 1)) for k in range(M) if q[k] < 2.3 and q[k] == q[max(0, k - 6):k + 7].min()]); print(f'largo {LARGO:.0f} m, cota {y.min():.0f}–{y.max():.0f}, pendiente máx {np.abs(np.diff(y)).max()/PASO*100:.0f} %, radio mín {1/np.abs(K).max():.1f} m, libre mín {libre(P[:,0],P[:,1]).min():.1f} m, desvío del eje real máx {arb0.query(P)[0].max():.1f} m')

# --- terreno: el MDT, llevado a la rasante de la calle cerca de ella
ej = np.arange(N + 1) * CEL - LADO / 2; X, Z = np.meshgrid(ej, ej); H = gaussian_filter(cota(X, Z), 1.2); arb = cKDTree(P); Q = np.c_[X.ravel(), Z.ravel()]
D, I = arb.query(Q, distance_upper_bound=45); q = np.where(np.isfinite(D))[0]; i = I[q]; v = Q[q] - P[i]; lon = (v * T[i]).sum(1); lat = (v * IZQ[i]).sum(1); d = D[q]
yy = y[i] + np.clip(lon / PASO, -1, 1) * (np.where(lon > 0, y[(i + 1) % M] - y[i], y[i] - y[i - 1])); b = 1 - ss(13.5, 34, d); HUNDE = .15
h = H.ravel()[q]; H.ravel()[q] = h * (1 - b) + (yy - HUNDE) * b
def suelo(x, z):
    r = map_coordinates(H, [(np.atleast_1d(z) + LADO / 2) / CEL, (np.atleast_1d(x) + LADO / 2) / CEL], order=1, mode='nearest'); return r if np.ndim(x) else r[0]
c8 = lambda a: np.clip(np.round(a), 0, 255).astype(np.uint8); gz_, gx_ = np.gradient(H, CEL); nn = np.sqrt(1 + gx_ ** 2 + gz_ ** 2); pend = np.hypot(gx_, gz_)
nor = np.dstack([c8(127.5 - gx_ / nn * 127.5), c8(127.5 - gz_ / nn * 127.5), np.full(H.shape, 255, np.uint8), c8(pend * 127.5)])
Ds = np.full(H.size, 12.7); near = d < 12.6; Ds[q[near]] = lat[near]; Ds[q[~near]] = 12.7 * np.sign(lat[~near] + 1e-9); Ds = np.clip(Ds, -12.7, 12.7)
Ws = np.full(H.size, 3.5); Ws[q] = semi[i]; Fs = np.zeros(H.size); Fs[q] = np.where(tipo[i] >= 2, 1.0, (tipo[i] == 1) * .5)
ur = gaussian_filter(OCU.astype(np.float32), 24)[idx(Z.ravel()), idx(X.ravel())]; pueblo = ss(.03, .16, ur); casa = OCU[idx(Z.ravel()), idx(X.ravel())]
mapa = np.dstack([c8(127.5 + Ds.reshape(H.shape) * 10), c8(Ws.reshape(H.shape) * 20), c8(Fs.reshape(H.shape) * 255), c8(np.where(casa, 255, pueblo * 230)).reshape(H.shape)])
def guarda(n, a): gzip.open(f'{sal}/{n}.bin', 'wb', 9).write(np.ascontiguousarray(a).tobytes())
guarda('alturas', (np.round(H * 256) / 256).astype('<f4')); guarda('normales', nor); guarda('mapa', mapa)
el = np.arange(NL + 1) * LEJOS / NL - LEJOS / 2; XL, ZL = np.meshgrid(el, el); HL = gaussian_filter(MDT, 5); HL = map_coordinates(HL, [(ZL + 4129700 - CY) / 2, (XL + CX - 690047) / 2], order=1, mode='nearest')
HL = gaussian_filter(HL, 1.0); HL -= 45.0 * (np.maximum(np.abs(XL), np.abs(ZL)) < LADO / 2 - 5); a_, b_ = np.gradient(HL, LEJOS / NL); nn = np.sqrt(1 + a_ ** 2 + b_ ** 2)
guarda('lejos', HL.astype('<f4')); guarda('lejos_normales', np.dstack([c8(127.5 - b_ / nn * 127.5), c8(127.5 - a_ / nn * 127.5), np.full(HL.shape, 255, np.uint8), c8(np.hypot(a_, b_) * 127.5)]))

# --- la calle: una cinta de fachada a fachada, con bordillos y aceras
cal = fc.Malla(); bord = .13 * (1 - llana) * (1 - ss(7.5, 11, np.maximum(0, np.minimum(DI, DD)))); s_ = np.arange(M + 1) * PASO
perfil = []
for k in range(M):
    fila = []
    for l, dl in ((-1, DD), (1, DI)):
        lib = min(dl[k], dl[k - 1], dl[(k + 1) % M]) ; ext = min(max(lib + .7, semi[k] + .6), 13.0)
        if K[k] * l > .02: ext = min(ext, .92 / abs(K[k]))                  # por dentro de las curvas cerradas la cinta no se dobla sobre sí misma
        ext = max(ext, semi[k] + .35); b_k = bord[k] * (1 - ss(8, 11, dl[k])); w = semi[k]
        pts = [(w * .5, 0, 0), (w - .30, 0, 0), (w - .02, .0, 0), (w, b_k, 1), (w + .22, b_k, 1), (w + .24, b_k, 2), (max(ext, w + .3), b_k + .01, 2)]
        fila.append([(l * a, b, c) for a, b, c in pts])
    perfil.append(fila[0][::-1] + [(0, .025, 0)] + fila[1])
for k in range(M):
    k2 = (k + 1) % M; A, B = perfil[k], perfil[k2]
    for j in range(len(A) - 1):
        a, b, c_, d_ = A[j], A[j + 1], B[j + 1], B[j]; zona = min(a[2], b[2]) if a[2] != b[2] else a[2]
        if {a[2], b[2]} == {0, 1}: zona = 1
        V = [(P[n, 0] + IZQ[n, 0] * p[0], y[n] + p[1], P[n, 1] + IZQ[n, 1] * p[0]) for n, p in ((k, a), (k, b), (k2, c_), (k2, d_))]
        uv = [(a[0], s_[k]), (b[0], s_[k]), (c_[0], s_[k + 1]), (d_[0], s_[k + 1])]
        cal.cara(V, None, (semi[k] / 8, 0, 0), zona * 10 + int(tipo[k]), uv, arriba=True)
# las bocacalles y las demás calles, sin bordillo y un pelo más abajo
for c in calles:
    if c['tipo'] in ('footway', 'steps', 'path', 'proposed', 'construction'): continue
    L = np.r_[0, np.cumsum(np.hypot(*np.diff(c['p'], axis=0).T))]
    if L[-1] < 2: continue
    t = np.linspace(0, L[-1], max(2, int(L[-1] / 3) + 1)); q = np.c_[np.interp(t, L, c['p'][:, 0]), np.interp(t, L, c['p'][:, 1])]
    if np.abs(q).max() > LADO / 2 - 20 or arb.query(q)[0].min() > 180: continue
    tt = np.gradient(q, axis=0); tt /= np.linalg.norm(tt, axis=1)[:, None] + 1e-9; w = np.clip(c['ancho'] / 2 + .3, 2, 7); n_ = np.c_[tt[:, 1], -tt[:, 0]]; tp = 1 if c['tipo'] in ('pedestrian', 'living_street') else 0
    for k in range(len(q) - 1):
        V = []; uv = []
        for n, l in ((k, -1), (k, 1), (k + 1, 1), (k + 1, -1)): p = q[n] + n_[n] * l * w; V.append((p[0], float(suelo(*p)) + .12, p[1])); uv.append((l * w, t[n]))
        cal.cara(V, None, (w / 8, 0, 0), tp, uv, arriba=True)

# --- casas: tramos de fachada que dan a la calle
et, _ = label(LIBRE > .6); via = et[idx(P[:, 1]), idx(P[:, 0])]; via = np.bincount(via[via > 0]).argmax(); CALLE = distance_transform_edt(et != via) * R < 1.6
def a_la_calle(x, z): return not OCU[idx(z), idx(x)] and CALLE[idx(z), idx(x)]
grueso, fino = fc.Malla(), fc.Malla(); choca = []; cuenta = collections.Counter(); porref = collections.defaultdict(list)
def dentro(p, r):
    d = False
    for (a, b), (c, e) in zip(r, r[1:] + r[:1]):
        if (b > p[1]) != (e > p[1]) and p[0] < (c - a) * (p[1] - b) / (e - b) + a: d = not d
    return d
for p in partes:
    m = np.mean(p['r'], 0); p['d'] = float(min(arb.query(np.array(p['r']))[0])); p['c'] = m
    if p['d'] < 150 and not dentro(m, IGH): porref[p['ref']].append(p)
def parcela(ref, ps, grueso, fino, choca, cuenta):
    rng = np.random.default_rng(zlib.crc32(ref.encode())); tramos = []
    for p in ps:
        r = np.array(p['r']); ar = .5 * np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])
        if ar < 0: r = r[::-1]
        n = len(r); g = suelo(r[:, 0], r[:, 1]); p['g'] = float(np.min(g)); ficha = FICHAS.get(ref)
        if ficha and 'plantas' in ficha and p['d'] < 16: p['pl'] = ficha['plantas']
        alto = ficha['alto'] if ficha and 'alto' in ficha and p['d'] < 16 else max(3.0, p['pl'] * 3.35 + .45); p['alto'] = alto
        fc.tejado(grueso, r, float(np.mean(g)) + alto, ficha, rng)
        for k in range(n):
            a, b = r[k], r[(k + 1) % n]; L = float(np.hypot(*(b - a)))
            if L < .25: continue
            u = (b - a) / L; nn_ = np.array([u[1], -u[0]]); med = (a + b) / 2   # hacia fuera (recorrido con el área positiva en x,z)
            fuera = a_la_calle(*(med + nn_ * .8)) and (L < 2 or a_la_calle(*(a + u * L * .2 + nn_ * .8)) or a_la_calle(*(a + u * L * .8 + nn_ * .8)))
            if fuera and p['d'] < 130: tramos.append(dict(a=a, b=b, u=u, n=nn_, L=L, pl=p['pl'], alto=alto, d=float(arb.query(med)[0]), base=float(np.mean(g))))
            else: fc.pared(grueso, a, b, nn_, float(np.min(g)) - .6, float(np.mean(g)) + alto, fc.hexa((ficha or {}).get('pared', 'eeebe4')), float(np.mean(g)))
    # tramos seguidos y alineados → una sola fachada
    juntos = []
    for t in sorted(tramos, key=lambda t: -t['L']):
        for j in juntos:
            if j['pl'] == t['pl'] and j['u'] @ t['u'] > .985:
                if np.hypot(*(j['b'] - t['a'])) < .4: j['b'] = t['b']; break
                if np.hypot(*(j['a'] - t['b'])) < .4: j['a'] = t['a']; break
        else: juntos.append(t); continue
        j['L'] = float(np.hypot(*(j['b'] - j['a']))); j['u'] = (j['b'] - j['a']) / j['L']; j['n'] = np.array([j['u'][1], -j['u'][0]]); j['d'] = min(j['d'], t['d'])
    hacia = lambda t: float(np.dot(t['n'], P[arb.query((t['a'] + t['b']) / 2)[1]] - (t['a'] + t['b']) / 2)) / max(t['d'], 1)
    juntos.sort(key=lambda t: -(t['L'] * (1 if hacia(t) > .6 and t['d'] < 22 else .25)))
    ficha = FICHAS.get(ref) or fc.deducida(fotos.get(ref), rng)
    for o, t in enumerate(juntos):
        g = lambda x, z: float(suelo(x, z)) + HUNDE
        fc.fachada(grueso, fino, t, ficha, o, rng, g, cerca=t['d'] < 26, lejos=t['d'] > 42); cuenta['fachadas'] += 1; cuenta['a mano'] += ref in FICHAS
        if ref in FICHAS and o == 0: choca.append([ref, *map(float, t['a']), *map(float, t['b']), t['base'], t['alto']])
        if t['d'] < 24: choca.append([*t['a'], *t['b'], float(suelo(*t['a']))])
        if o == 0 and t['L'] > 7 and t['d'] < 14 and rng.random() < .5: fc.farol(fino, t, float(suelo(*((t['a'] + t['b']) / 2))))
def lote(refs):
    m, f, ch, cu = fc.Malla(), fc.Malla(), [], collections.Counter()
    for ref in refs: parcela(ref, porref[ref], m, f, ch, cu)
    return m.datos(), f.datos(), ch, cu
refs = list(porref); nl_ = 32
with multiprocessing.get_context('fork').Pool(4) as pool:
    for a, b, ch, cu in pool.imap(lote, [refs[i::nl_] for i in range(nl_)]): grueso.suma(a); fino.suma(b); choca += ch; cuenta.update(cu)
for nom, m in (('casas', grueso), ('detalle', fino), ('calle', cal)): tr = m.escribe(f'{TMP}/{nom}', 64.0 if nom != 'calle' else 96.0); print(f'  {nom}: {tr} triángulos')
json.dump([c for c in choca if isinstance(c[0], str)], open(TMP + '/retratos.json', 'w')); choca = [c for c in choca if not isinstance(c[0], str)]
guarda('choques', np.array(choca, '<f4')); print(' ', dict(cuenta), 'choques', len(choca), 'parcelas', len(porref))

# --- arbolado del inventario de Moguer-3d (0 palmera, 1 naranjo) y nada de campo dentro del pueblo
na = json.load(open(M3 + '/demo/naturaleza.json')); A = np.array(na['arboles'], float).reshape(-1, 7); A = A[(np.abs(A[:, 0]) < 740) & (np.abs(A[:, 2]) < 740)]
print('  especies', collections.Counter(A[:, 5].astype(int)))
dd = arb.query(A[:, [0, 2]])[0]; ds = np.array([semi[k] for k in arb.query(A[:, [0, 2]])[1]]); A = A[(dd > ds + .9) & (dd < 160) & ~OCU[idx(A[:, 2]), idx(A[:, 0])]]
ti = np.choose(A[:, 5].astype(int), [1, 0, 2, 1]); es = np.choose(ti, [.72, 1.0, .55]) * np.random.default_rng(3).uniform(.8, 1.15, len(A)); ar = np.c_[A[:, 0], suelo(A[:, 0], A[:, 2]), A[:, 2], A[:, 4], es, ti].astype('<f4')
guarda('arboles', ar); vacio = np.zeros((0, 6), '<f4')
for n in ('matas', 'rocas', 'hierba'): guarda(n, vacio)
json.dump({'nombre': 'Moguer', 'iglesia': [float(IGC[0] + IGD[0]), IG['suelo'], float(IGC[1] + IGD[1]), IG['giro'], IG['escala'] * .88, *IG['centro_modelo']], 'huella_iglesia': IGH, 'lado': LADO, 'celdas': N, 'lejos_lado': LEJOS, 'lejos_celdas': NL, 'largo': round(LARGO, 2), 'paso': PASO, 'calles': [[k, nombre[k]] for k in range(M) if k == 0 or nombre[k] != nombre[k - 1]],
           'puntos': [[round(float(c), 3) for c in (P[k, 0], y[k], P[k, 1], semi[k], K[k] * 1000, 0, float(tipo[k] == 1))] for k in range(M)], 'huecos': [[round(float(DI[k]), 2), round(float(DD[k]), 2), *(round(float(bord[k] * (1 - ss(8, 11, dl[k]))), 3) for dl in (DI, DD))] for k in range(M)]}, open(f'{sal}/tramo.json', 'w'), separators=(',', ':'))
print('  árboles', len(ar), 'peso total', round(sum(os.path.getsize(f'{sal}/{f}') for f in os.listdir(sal)) / 1e6, 1), 'MB')
if len(sys.argv) > 3:
    im = Image.fromarray(np.where(OCU, 200, 255).astype(np.uint8)).convert('RGB'); d = ImageDraw.Draw(im); w = lambda p: ((p[0] + LADO / 2) / R, (p[1] + LADO / 2) / R)
    for k in range(M):
        for l in (-1, 1): d.line([w(P[k] + IZQ[k] * l * semi[k]), w(P[(k + 1) % M] + IZQ[(k + 1) % M] * l * semi[(k + 1) % M])], fill='red', width=2)
    d.ellipse([w(P[0])[0] - 12, w(P[0])[1] - 12, w(P[0])[0] + 12, w(P[0])[1] + 12], fill='blue'); im.resize((1536, 1536), Image.LANCZOS).save(sys.argv[3])
