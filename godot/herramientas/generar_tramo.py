#!/usr/bin/env python3
"""Genera los tramos: relieve, carretera y vegetación (necesita numpy, scipy y pillow).
Uso: python3 generar_tramo.py pinsapar|canon [vista.png]   → escribe ../recursos/tramos/<tramo>/
Ejes: x este, z sur, y arriba. Para otra pista: añade su VERTICES, SALTOS, FIRMES, INICIO y su monte."""
import sys, os, json, gzip
import numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter, gaussian_filter1d, maximum_filter, zoom
from PIL import Image, ImageDraw

LADO, N = 1536.0, 1024                 # metros y celdas del terreno que se pisa
LEJOS, NL = 7680.0, 320                # montañas del fondo
CEL = LADO / N
CUAL = sys.argv[1] if len(sys.argv) > 1 else 'pinsapar'; CANON = CUAL == 'canon'; NL = 640 if CANON else NL; assert CUAL in ('pinsapar', 'canon')
rng = np.random.default_rng(48)
sal = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'recursos', 'tramos', CUAL)
os.makedirs(sal, exist_ok=True)

# (x, z, radio): la carretera va por esta poligonal, con un arco en cada vértice
VERTICES = [(-480, 500, 70), (-120, 570, 220), (280, 510, 140), (560, 420, 80), (610, 130, 80), (410, 60, 45), (600, -110, 24),
            (330, -160, 40), (430, -350, 45), (180, -430, 80), (20, -300, 60), (-130, -450, 60), (-340, -500, 90), (-560, -350, 70),
            (-390, -170, 26), (-610, -50, 32), (-330, 50, 60), (-120, -90, 55), (70, 90, 45), (-130, 270, 60), (-400, 220, 70), (-630, 330, 65)]
# fracción de la vuelta → (altura en m, largo en m): cambios de rasante y saltos
SALTOS = [(.095, .9, 15), (.30, 1.0, 16), (.455, 1.1, 16), (.70, 1.1, 17), (.845, 1.2, 17)]
# fracción de la vuelta desde la que el firme es: 0 tierra, 1 grava
FIRMES = [(0, 0), (.17, 1), (.36, 0), (.50, 1), (.62, 0), (.80, 1), (.90, 0)]
INICIO, NOMBRE, RAMPA, ANCHO = (-250, 545), 'Puerto del Pinsapar', .115, 3.7   # salida (en una recta), pendiente máxima y semiancho en recta
if CANON:   # más rápido y abierto, entre mesetas
    VERTICES = [(-600, 400, 90), (-430, 570, 90), (50, 545, 300), (420, 600, 110), (620, 430, 90), (540, 200, 60), (330, 250, 35), (200, 100, 50),
                (420, -20, 60), (620, -180, 70), (560, -480, 100), (300, -580, 130), (120, -420, 50), (230, -230, 45), (40, -130, 50), (-120, -330, 60),
                (-320, -560, 90), (-560, -500, 80), (-600, -260, 70), (-400, -160, 28), (-560, 20, 40), (-330, 130, 60), (-60, 100, 60), (-30, 300, 45),
                (-280, 330, 60), (-420, 250, 50)]
    SALTOS = [(.10, 1.1, 18), (.215, 1.0, 16), (.40, 1.3, 20), (.62, 1.1, 18), (.905, 1.0, 17)]
    FIRMES = [(0, 0), (.14, 1), (.30, 0), (.47, 1), (.55, 0), (.74, 1), (.84, 0)]
    INICIO, NOMBRE, RAMPA, ANCHO = (-120, 551), 'Cañón Rojo', .10, 4.0

def ruido(x, z, esc, oct=5, sem=0, crestas=False):
    """fBm de valor con gradientes suaves, periódico cada 256 celdas"""
    t = np.zeros_like(x); amp, tot = 1.0, 0.0
    for o in range(oct):
        g = np.random.default_rng(1000 * sem + o); ang = g.random((256, 256)) * 2 * np.pi; gx, gz = np.cos(ang), np.sin(ang)
        u, v = x / esc * 2 ** o + 37.3 * o, z / esc * 2 ** o + 11.7 * o
        i, j = np.floor(u).astype(int), np.floor(v).astype(int); fu, fv = u - i, v - j
        s = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
        e = lambda a, b: gx[(i + a) % 256, (j + b) % 256] * (fu - a) + gz[(i + a) % 256, (j + b) % 256] * (fv - b)
        a = e(0, 0) + (e(1, 0) - e(0, 0)) * s(fu); b = e(0, 1) + (e(1, 1) - e(0, 1)) * s(fu)
        r = (a + (b - a) * s(fv)) * 1.5
        t += amp * ((1 - 2 * np.abs(r)) if crestas else r); tot += amp; amp *= .48
    return t / tot

def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

EJE = None                             # la carretera, para que las mesetas la dejen pasar
def canon(x, z):
    """mesetas de paredes escalonadas con el fondo del cañón casi llano"""
    h = 22 + 34 * ruido(x, z, 520, 4, 21) + 5 * ruido(x, z, 90, 4, 22); r = np.hypot(x, z)
    m = ruido(x, z, 330, 4, 23) + .10 * ruido(x, z, 38, 3, 24) + ss(640, 1050, r) * .34
    if EJE is not None: d = EJE.query(np.c_[np.ravel(x), np.ravel(z)], distance_upper_bound=140)[0].reshape(np.shape(x)); d = np.where(np.isfinite(d), d, 140); m = m - .55 * (1 - ss(15, 66, d))
    alto = 1 + .9 * ss(700, 1900, r) + .35 * ruido(x, z, 700, 2, 25)
    for a, b, k in ((.02, .055, 17), (.085, .115, 24), (.17, .20, 31), (.29, .33, 38)): h = h + k * alto * ss(a, b, m)   # cada escalón, una pared
    return h + 6 * ss(-.05, .3, m)

def quebrado(x, z, d):
    """lo que rompe el llano y las paredes del cañón fuera de la pista: lomas, ramblas secas, lajas que asoman y derrubios al pie"""
    m = ruido(x, z, 330, 4, 23) + .10 * ruido(x, z, 38, 3, 24) + ss(640, 1050, np.hypot(x, z)) * .34 - .55 * (1 - ss(15, 66, d))
    h = 2.6 * ruido(x, z, 52, 4, 31) - 2.4 * ss(.62, .93, ruido(x, z, 95, 3, 33, True)) + .7 * ruido(x, z, 9, 3, 34)
    laja = ruido(x, z, 30, 4, 35); h += 1.5 * ss(.16, .20, laja) + 1.3 * ss(.30, .335, laja)
    pie = ruido(x, z, 24, 3, 36); h += (5.5 + 7 * pie) * ss(-.055, .022, m) * (1 - ss(.03, .05, m)) * ss(-.25, .25, pie + .1)
    for a, b in ((.02, .055), (.085, .115), (.17, .20), (.29, .33)): h += 7 * ruido(x, z, 13, 3, 37) * ss(a - .004, (a + b) / 2, m) * (1 - ss((a + b) / 2, b + .004, m))   # grietas en la pared
    return h * ss(9, 34, d) + (.45 * ruido(x, z, 6, 3, 38) + .5 * ss(.12, .2, ruido(x, z, 16, 3, 39))) * ss(7.5, 15, d)

def monte(x, z):
    if CANON: return canon(x, z)
    return sierra(x, z)

def sierra(x, z):
    """relieve antes de hacer la carretera"""
    h = 26 + 95 * ss(520, -420, z + .12 * x)                              # la ladera sube hacia el norte
    h += 42 * np.exp(-((x - 420) ** 2 + (z + 60) ** 2) / 210 ** 2)        # el espolón de las horquillas
    h += 34 * np.exp(-((x + 470) ** 2 + (z + 250) ** 2) / 200 ** 2)
    h -= 20 * np.exp(-((x + 60) ** 2 / 150 ** 2 + (z - 60) ** 2 / 330 ** 2))  # la vaguada
    h += 26 * ruido(x, z, 420, 5, 1) + 7 * ruido(x, z, 90, 4, 2)
    r = np.hypot(x, z)                                                    # la sierra alrededor
    cr = np.clip(ruido(x, z, 1500, 6, 3, True), -.3, 1)
    h += ss(720, 2300, r) * (170 + 620 * cr) * (.62 + .38 * ss(600, -900, z))
    return h

def trazar():
    V = np.array(VERTICES, float); n = len(V); P = []
    for i in range(n):
        a, b, c = V[i - 1, :2], V[i, :2], V[(i + 1) % n, :2]; u, w = (a - b), (c - b)
        lu, lw = np.linalg.norm(u), np.linalg.norm(w); u /= lu; w /= lw
        th = np.arccos(np.clip(u @ w, -1, 1)); T = V[i, 2] / np.tan(th / 2); T = min(T, .48 * lu, .48 * lw); R = T * np.tan(th / 2)
        bis = (u + w) / np.linalg.norm(u + w); C = b + bis * R / np.sin(th / 2)
        p0, p1 = b + u * T - C, b + w * T - C; a0 = np.arctan2(p0[1], p0[0]); d = (np.arctan2(p1[1], p1[0]) - a0 + np.pi) % (2 * np.pi) - np.pi
        for t in np.linspace(0, 1, max(3, int(abs(d) * R / 2))): P.append(C + R * np.array([np.cos(a0 + d * t), np.sin(a0 + d * t)]))
    P = np.array(P)
    def parejo(P, paso):
        Q = np.vstack([P, P[:1]]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]; m = int(round(s[-1] / paso))
        t = np.linspace(0, s[-1], m, endpoint=False); return np.c_[np.interp(t, s, Q[:, 0]), np.interp(t, s, Q[:, 1])], s[-1]
    P, L = parejo(P, 1.0); P = gaussian_filter1d(P, 7, axis=0, mode='wrap')
    d = np.roll(P, -1, 0) - np.roll(P, 1, 0); d /= np.linalg.norm(d, axis=1)[:, None]; a = np.linspace(0, 2 * np.pi, len(P), endpoint=False)
    k = np.abs(np.gradient(np.unwrap(np.arctan2(d[:, 0], d[:, 1])))); recto = gaussian_filter1d((k < .006).astype(float), 18, mode='wrap')
    recto *= ss(60, 170, np.hypot(P[:, 0] - INICIO[0], P[:, 1] - INICIO[1]))              # la recta de salida, recta
    f0 = np.argmin(np.hypot(P[:, 0] - INICIO[0], P[:, 1] - INICIO[1])) / len(P); fr = (np.arange(len(P)) / len(P) - f0) % 1
    for f, _, _ in SALTOS: recto *= 1 - np.exp(-((fr - f - .004) * L / 60) ** 4)   # ni los saltos
    onda = 4.2 * np.sin(29 * a + .7) + 2.6 * np.sin(43 * a + 2.1) + 2.2 * np.sin(17 * a + 4)
    P = P + np.c_[d[:, 1], -d[:, 0]] * (onda * recto ** 2)[:, None]           # las rectas ondulan un poco
    P, _ = parejo(P, 1.0); P = gaussian_filter1d(P, 7, axis=0, mode='wrap')   # curvas de transición
    return parejo(P, 2.0)

P, LARGO = trazar(); EJE = cKDTree(P); M = len(P); PASO = LARGO / M
T = np.roll(P, -1, 0) - np.roll(P, 1, 0); T /= np.linalg.norm(T, axis=1)[:, None]
rum = np.unwrap(np.arctan2(T[:, 0], T[:, 1])); dr = (np.roll(rum, -1) - np.roll(rum, 1) + np.pi) % (2 * np.pi) - np.pi
K = gaussian_filter1d(dr / (2 * PASO), 2, mode='wrap')                     # curvatura, + a la izquierda
IZQ = np.c_[T[:, 1], -T[:, 0]]                                             # izquierda en planta
# rasante: el monte suavizado, con la pendiente limitada, más los saltos
y = gaussian_filter1d(monte(P[:, 0], P[:, 1]), 28, mode='wrap')
for _ in range(400):
    d = np.roll(y, -1) - y; ex = d - np.clip(d, -RAMPA * PASO, RAMPA * PASO)
    if np.abs(ex).max() < 1e-3: break
    y += ex * .25; y -= np.roll(ex, 1) * .25; y = gaussian_filter1d(y, 1.0, mode='wrap')
y = gaussian_filter1d(y, 6, mode='wrap')
s_ = np.arange(M) * PASO
# la salida: a mitad de la recta sur
ini = int(np.argmin(np.hypot(P[:, 0] - INICIO[0], P[:, 1] - INICIO[1])))
for v in ('P', 'T', 'K', 'IZQ', 'y'): globals()[v] = np.roll(globals()[v], -ini, axis=0)
for f, a, l in SALTOS:
    d = (s_ - f * LARGO + LARGO / 2) % LARGO - LARGO / 2; i = int(f * M)
    print(f'  salto en {f*LARGO:.0f} m: radio de la curva {1/max(1e-4,np.abs(K[(np.arange(-12,20)+i)%M]).max()):.0f} m')
    y += a * np.exp(-np.where(d < 0, d / (l * 1.5), d / l) ** 2)
semi = ANCHO + 1.5 * ss(.012, .035, gaussian_filter1d(np.abs(K), 4, mode='wrap'))
semi = np.where((s_ < 40) | (s_ > LARGO - 40), 5.2, semi); semi = gaussian_filter1d(semi, 5, mode='wrap')
per = -np.clip(gaussian_filter1d(K, 5, mode='wrap') * 2.6, -.085, .085)    # peralte: baja hacia el interior
firme = np.zeros(M)
for f, t in FIRMES: firme[s_ >= f * LARGO] = t
firme = gaussian_filter1d(firme, 5, mode='wrap')

# --- terreno
ej = np.arange(N + 1) * CEL - LADO / 2; X, Z = np.meshgrid(ej, ej)          # [fila z, columna x]
H = monte(X, Z); arb = cKDTree(P); Q = np.c_[X.ravel(), Z.ravel()]
D, I = arb.query(Q, distance_upper_bound=90); den = np.isfinite(D); H += quebrado(X, Z, np.where(den, D, 90).reshape(H.shape)) if CANON else 0; q = np.where(den)[0]
i = I[q]; v = Q[q] - P[i]; lon = (v * T[i]).sum(1); lat = (v * IZQ[i]).sum(1)
fi = np.clip(lon / PASO, -1, 1); i2 = (i + np.sign(fi).astype(int)) % M; w = np.abs(fi)
inter = lambda a: a[i] * (1 - w) + a[i2] * w
semi_, per_, y_, fir_ = inter(semi), inter(per), inter(y), inter(firme)
ad = np.abs(lat); d = D[q]; h0 = H.ravel()[q]
perfil = y_ + np.clip(lat, -semi_ - 1.5, semi_ + 1.5) * per_
rod = lambda c: np.exp(-((ad - c) / .32) ** 2)
perfil -= .035 * rod(.85) * (1 - ss(semi_ - .5, semi_, ad)) ; perfil -= .22 * np.exp(-((ad - semi_ - 1.1) / .6) ** 2)  # roderas y cuneta
# lejos del borde: media de las rasantes cercanas (así dos ramales próximos no hacen un escalón)
Dk, Ik = arb.query(Q[q], k=48); wk = 1 / (Dk ** 3 + 1); med = (wk * y[Ik]).sum(1) / wk.sum(1)
b = ss(semi_ + 1.0, semi_ + 9, d); base = perfil * (1 - b) + med * b
anch = np.clip(np.abs(h0 - base) * 1.9, 10, 62)
t = ss(0, 1, (d - semi_ - 1.6) / anch); h = base * (1 - t) + h0 * t
h += (.55 * ruido(Q[q, 0], Q[q, 1], 14, 3, 5)) * ss(semi_ + 1.5, semi_ + 7, d)
H.ravel()[q] = h
f = np.ones(H.size, bool); f[q] = False; H.ravel()[f] += .55 * ruido(Q[f, 0], Q[f, 1], 14, 3, 5)
pend = np.hypot(*np.gradient(H, CEL))
print(f'largo {LARGO:.0f} m, rasante {y.min():.0f}–{y.max():.0f} m, pendiente máx {np.abs(np.diff(y)).max()/PASO*100:.0f} %, radio mín {1/np.abs(K).max():.0f} m')

# --- mapas: normales + oclusión, y pista (distancia lateral, semiancho, firme, bosque)
gz, gx = np.gradient(H, CEL); nn = np.sqrt(1 + gx ** 2 + gz ** 2)
con = gaussian_filter(H, 5) - H; ao = np.clip(1 - np.clip(con, 0, 3) * .16, .45, 1)
c8 = lambda a: np.clip(np.round(a), 0, 255).astype(np.uint8)
nor = np.dstack([c8(127.5 - gx / nn * 127.5), c8(127.5 - gz / nn * 127.5), c8(ao * 255), c8(np.clip(pend, 0, 2) * 127.5)])
Ds = np.full(H.size, 12.7); Ds[q] = np.clip(lat, -12.7, 12.7); Ds[q[d > 12.6]] = 12.7 * np.sign(lat[d > 12.6])
Ws = np.full(H.size, ANCHO); Ws[q] = semi_; Fs = np.zeros(H.size); Fs[q] = fir_
dist = np.full(H.size, 90.0); dist[q] = d - semi_; dist = dist.reshape(H.shape)
claros = ruido(X, Z, 230, 3, 7) + .25 * ruido(X, Z, 60, 2, 8)
bosque = ss(-.16, .12, claros) * ss(4, 14, dist) * (1 - ss(.75, 1.05, pend))
plaza = np.exp(-(((X - INICIO[0]) / 130) ** 2 + ((Z - INICIO[1]) / 60) ** 2) ** 2); bosque *= 1 - plaza
if CANON: bosque *= .30
mapa = np.dstack([c8(127.5 + Ds.reshape(H.shape) * 10), c8(Ws.reshape(H.shape) * 20), c8(Fs.reshape(H.shape) * 255), c8(bosque * 255)])
def guarda(n, a): gzip.open(f'{sal}/{n}.bin', 'wb', 9).write(a.tobytes())
guarda('alturas', (np.round(H * 256) / 256).astype('<f4')); guarda('normales', nor); guarda('mapa', mapa)
el = np.arange(NL + 1) * LEJOS / NL - LEJOS / 2; XL, ZL = np.meshgrid(el, el); HL = monte(XL, ZL)
hondo = np.maximum(np.abs(XL), np.abs(ZL)) < LADO / 2 - 5; HL -= hondo * 60
gz, gx = np.gradient(HL, LEJOS / NL); nn = np.sqrt(1 + gx ** 2 + gz ** 2)
guarda('lejos', (np.round(HL * 16) / 16).astype('<f4'))
guarda('lejos_normales', np.dstack([c8(127.5 - gx / nn * 127.5), c8(127.5 - gz / nn * 127.5), c8(np.full_like(gx, 255)), c8(np.hypot(gx, gz) * 127.5)]))

# --- vegetación y piedras: [x, y, z, giro, escala, tipo]
def en(A, x, z):
    u, v = (x + LADO / 2) / CEL, (z + LADO / 2) / CEL; i, j = np.clip(u.astype(int), 0, N - 1), np.clip(v.astype(int), 0, N - 1); a, b = u - i, v - j
    return (A[j, i] * (1 - a) + A[j, i + 1] * a) * (1 - b) + (A[j + 1, i] * (1 - a) + A[j + 1, i + 1] * a) * b
def sembrar(n, prob, sep, junto=0):
    x, z = rng.uniform(-LADO / 2 + 4, LADO / 2 - 4, (2, n))
    if junto: c = rng.integers(0, M, n); o = rng.uniform(-1, 1, (2, n)) * junto; x, z = P[c, 0] + o[0], P[c, 1] + o[1]
    ok = rng.random(n) < prob(x, z); x, z = x[ok], z[ok]
    t = cKDTree(np.c_[x, z]); fuera = np.zeros(len(x), bool)
    for a, b in t.query_pairs(sep): fuera[max(a, b)] |= not fuera[min(a, b)]
    return x[~fuera], z[~fuera]
def tabla(x, z, tipo, emin, emax, hundir): return np.c_[x, en(H, x, z) - hundir, z, rng.uniform(0, 6.283, len(x)), rng.uniform(emin, emax, len(x)), tipo].astype('<f4')
empi = maximum_filter(pend, 9)   # si hay pared a menos de 6 m
bq = lambda x, z: en(bosque, x, z)
x, z = sembrar(26000, lambda x, z: np.where(en(dist, x, z) > 3.6, .025 + .9 * bq(x, z), 0) * (en(pend, x, z) < .95), 5.2)
alt = en(H, x, z) + 22 * ruido(x, z, 160, 2, 9); r = rng.random(len(x))
tipo = np.where(alt > 88, np.where(r < .9, 0, 1), np.where(alt > 55, np.where(r < .45, 0, np.where(r < .93, 1, 2)), np.where(r < .72, 1, np.where(r < .84, 2, 0))))
if CANON:   # árboles carcaj, sueltos y en grupos
    x, z = sembrar(26000, lambda x, z: np.where(en(dist, x, z) > 3.8, np.where(en(dist, x, z) < 85, .02 + 1.1 * bq(x, z), .012 + .35 * bq(x, z)), 0) * (en(empi, x, z) < 1.1) * (en(pend, x, z) < .55), 6.5)
    r = rng.random(len(x)); tipo = np.where(r < .52, 0, np.where(r < .90, 1, 2))
arboles = tabla(x, z, tipo, .62, 1.12, .25)
x, z = sembrar(16000, lambda x, z: np.where((en(dist, x, z) > 2.2) & (en(dist, x, z) < 70), .10 + .5 * bq(x, z), 0) * (en(pend, x, z) < 1), 1.6, 70)
if CANON: q_ = rng.random(len(x)) < .75; x, z = x[q_], z[q_]
matas = tabla(x, z, rng.integers(0, 8, len(x)), .8, 1.7, .05)
x, z = sembrar(24000, lambda x, z: np.where((en(dist, x, z) > 2.0) & (en(dist, x, z) < 85), .05 + .5 * ss(.4, .9, en(pend, x, z)), 0), 2.2, 80)
if CANON:   # de sobra por el llano, y más al pie de las paredes
    x, z = sembrar(60000, lambda x, z: np.where(en(dist, x, z) > 2.2, .03 + .10 * ss(.1, .45, ruido(x, z, 34, 3, 41)) + .22 * (en(empi, x, z) > 1.2), 0) * (en(pend, x, z) < .7) * (en(dist, x, z) < 400), 2.0)
rocas = tabla(x, z, rng.integers(0, 7, len(x)), .5, 1.5, .12); g = rng.random(len(x)) < .12; rocas[g, 4] *= 1.9
if CANON:   # y cantos sueltos por toda la orilla
    x, z = sembrar(90000, lambda x, z: np.where(en(dist, x, z) > 1.5, .07 + .6 * ss(.05, .4, ruido(x, z, 18, 3, 42)), 0) * (en(pend, x, z) < .8) * (en(dist, x, z) < 45), .7, 45)
    rocas = np.r_[rocas, tabla(x, z, rng.integers(0, 7, len(x)), .10, .32, .02)]
cerca = en(dist, rocas[:, 0].astype(float), rocas[:, 2].astype(float)) < 4; rocas[cerca, 4] = np.minimum(rocas[cerca, 4], .7)
x, z = sembrar(420000, lambda x, z: np.where((en(dist, x, z) > .5) & (en(dist, x, z) < 26), (.3 + .7 * ss(-.15, .25, ruido(x, z, 9, 2, 12))) * (1 - ss(5, 26, en(dist, x, z)) * .8), 0) * (en(pend, x, z) < .8), .62, 28)
if CANON: q_ = rng.random(len(x)) < .30; x, z = x[q_], z[q_]
hierba = tabla(x, z, (rng.random(len(x)) < .4).astype(int), .8, 1.5, .03)
for n, a in (('árboles', arboles), ('matas', matas), ('rocas', rocas)): assert en(dist, a[:, 0].astype(float), a[:, 2].astype(float)).min() > 1.5, n + ' en la pista'
for n, a in (('arboles', arboles), ('matas', matas), ('rocas', rocas), ('hierba', hierba)): guarda(n, a); print(f'  {n}: {len(a)}')

json.dump({'nombre': NOMBRE, 'lado': LADO, 'celdas': N, 'lejos_lado': LEJOS, 'lejos_celdas': NL, 'largo': round(LARGO, 2), 'paso': PASO,
           'puntos': [[round(float(c), 3) for c in (P[k, 0], y[k], P[k, 1], semi[k], K[k] * 1000, per[k], firme[k])] for k in range(M)]},
          open(f'{sal}/tramo.json', 'w'), separators=(',', ':'))
if len(sys.argv) > 2:
    luz = np.clip((nor[..., 0] / 127.5 - 1) * -.5 + (nor[..., 1] / 127.5 - 1) * -.5 + .75, 0, 1)[..., None]
    im = np.dstack([90 + H * .5, 120 + H * .4 - bosque * 40, 80 + H * .3]) * (.35 + luz * .75); im = Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    pt = [((p[0] + LADO / 2) / CEL, (p[1] + LADO / 2) / CEL) for p in P]
    for k in range(M): dr.line([pt[k], pt[(k + 1) % M]], fill=(200, 200, 200) if firme[k] > .5 else (225, 170, 110), width=5)
    for f, _, _ in SALTOS: a = pt[int(f * M)]; dr.ellipse([a[0] - 6, a[1] - 6, a[0] + 6, a[1] + 6], outline='red', width=2)
    a = pt[0]; dr.ellipse([a[0] - 8, a[1] - 8, a[0] + 8, a[1] + 8], fill='white')
    im.save(sys.argv[2])
