"""Fachadas andaluzas en relieve: huecos rehundidos, carpintería, rejas, balcones, molduras, zócalos y remates.
Cada vértice lleva posición, normal, color con el material en el alfa y uv en metros (v = altura sobre la acera)."""
import gzip, json, math
import numpy as np
CAL, MADERA, TEJA, LADRILLO, PIEDRA, HIERRO, VIDRIO, PERSIANA, LISO, CHAPA, TELA, HUECO = range(12)
UP = np.array([0., 1., 0.])
def hexa(h): return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
def tono(c, k): return tuple(min(1, max(0, v * k)) for v in c)

class Malla:
    def __init__(s): s.v, s.n, s.c, s.uv = [], [], [], []
    def cara(s, V, n, col, mat, uv, arriba=False):
        V = np.array(V, float); a, b = V[2] - V[0], V[3] - V[1]; g = np.array([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]); q = math.sqrt(g[0] ** 2 + g[1] ** 2 + g[2] ** 2)
        if q < 1e-9: return
        g /= q; n = g if n is None else np.asarray(n, float); n = -n if arriba and n[1] < 0 else n
        if g @ n > 0: V = V[[0, 3, 2, 1]]; uv = [uv[i] for i in (0, 3, 2, 1)]     # Godot: cara vista en el sentido del reloj
        s.v.append(V); s.n.append(n); s.c.append((*col[:3], mat)); s.uv.append(uv)
    def datos(s): return tuple(np.array(x, '<f4') for x in (s.v, s.n, s.c, s.uv)) if s.v else None
    def suma(s, d):
        if d: s.bl = getattr(s, 'bl', []) + [d]
    def escribe(s, ruta, lado):
        """por trozos de «lado» metros, en bruto: posiciones y normales (3 f32), color (4 f32), uv (2 f32)"""
        s.suma(s.datos()); V, n, c, uv = (np.concatenate(x) for x in zip(*s.bl)); m = len(V); k = np.floor(V.mean(1)[:, [0, 2]] / lado).astype(int); o = np.lexsort((k[:, 1], k[:, 0])); k = k[o]
        cor = np.r_[0, np.where(np.any(k[1:] != k[:-1], 1))[0] + 1, m]; V, n, c, uv = V[o], n[o], c[o], uv[o]; c[:, 3] = c[:, 3] * 5 / 255
        C = np.repeat(c[:, None], 4, 1); N = np.repeat(n[:, None], 4, 1); tr = []
        with open(ruta + '.crudo', 'wb') as f:
            for a, b in zip(cor[:-1], cor[1:]):
                q = V[a:b].reshape(-1, 3); org = np.round((q.min(0) + q.max(0)) / 2)
                for x in (q - org, N[a:b], C[a:b], uv[a:b]): f.write(np.ascontiguousarray(x, '<f4').tobytes())
                tr.append([int(b - a), *[float(x) for x in org]])
        json.dump(tr, open(ruta + '.json', 'w'), separators=(',', ':')); return m * 2

class Marco:
    """Sistema de una fachada: u a lo largo (de izquierda a derecha según se mira), y altura, d hacia fuera."""
    def __init__(s, t, g):
        s.n = np.array([t['n'][0], 0, t['n'][1]]); s.u = np.cross(-s.n, UP); a = np.array([t['a'][0], 0, t['a'][1]]); b = np.array([t['b'][0], 0, t['b'][1]]); s.o = a if (b - a) @ s.u > 0 else b; s.L = t['L']; s.g = g
        s.cotas = np.array([g(*(s.o + s.u * x)[[0, 2]]) for x in np.linspace(0, s.L, 9)])
    def suelo(s, u): return float(np.interp(u, np.linspace(0, s.L, 9), s.cotas))
    def p(s, u, y, d=0.): return s.o + s.u * u + UP * y + s.n * d
    def rect(s, m, u0, u1, y0, y1, d, col, mat):
        if u1 - u0 < .004 or y1 - y0 < .004: return
        g0, g1 = s.suelo(u0), s.suelo(u1); m.cara([s.p(u0, y0, d), s.p(u1, y0, d), s.p(u1, y1, d), s.p(u0, y1, d)], s.n, col, mat, [(u0, y0 - g0), (u1, y0 - g1), (u1, y1 - g1), (u0, y1 - g0)])
    def caja(s, m, u0, u1, y0, y1, d0, d1, col, mat=LISO, caras='fisa'):
        g = s.suelo((u0 + u1) / 2); f = lambda V, n, uv: m.cara(V, n, col, mat, uv); a, b = y0 - g, y1 - g
        if 'f' in caras: f([s.p(u0, y0, d1), s.p(u1, y0, d1), s.p(u1, y1, d1), s.p(u0, y1, d1)], s.n, [(u0, a), (u1, a), (u1, b), (u0, b)])
        if 'i' in caras: f([s.p(u0, y0, d0), s.p(u0, y0, d1), s.p(u0, y1, d1), s.p(u0, y1, d0)], -s.u, [(d0, a), (d1, a), (d1, b), (d0, b)]); f([s.p(u1, y0, d0), s.p(u1, y0, d1), s.p(u1, y1, d1), s.p(u1, y1, d0)], s.u, [(d0, a), (d1, a), (d1, b), (d0, b)])
        if 's' in caras: f([s.p(u0, y1, d0), s.p(u1, y1, d0), s.p(u1, y1, d1), s.p(u0, y1, d1)], UP, [(u0, b + d0), (u1, b + d0), (u1, b + d1), (u0, b + d1)])
        if 'a' in caras: f([s.p(u0, y0, d0), s.p(u1, y0, d0), s.p(u1, y0, d1), s.p(u0, y0, d1)], -UP, [(u0, a - d0), (u1, a - d0), (u1, a - d1), (u0, a - d1)])

def pared(m, a, b, n, y0, y1, col, g):
    A, B = np.array([a[0], 0, a[1]]), np.array([b[0], 0, b[1]]); L = np.linalg.norm(B - A); m.cara([A + UP * y0, B + UP * y0, B + UP * y1, A + UP * y1], [n[0], 0, n[1]], col, CAL, [(0, y0 - g), (L, y0 - g), (L, y1 - g), (0, y1 - g)])

def orejas(r):
    """triangula un polígono simple (en sentido positivo)"""
    ix = list(range(len(r))); out = []; cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); vueltas = 0
    while len(ix) > 3 and vueltas < 2000:
        vueltas += 1
        for k in range(len(ix)):
            i, j, l = ix[k - 1], ix[k], ix[(k + 1) % len(ix)]; a, b, c = r[i], r[j], r[l]
            if cr(a, b, c) <= 1e-9: 
                if abs(cr(a, b, c)) <= 1e-6: ix.pop(k); break
                continue
            if any(cr(a, b, r[q]) > 1e-9 and cr(b, c, r[q]) > 1e-9 and cr(c, a, r[q]) > 1e-9 for q in ix if q not in (i, j, l)): continue
            out.append((i, j, l)); ix.pop(k); break
        else: break
    if len(ix) == 3: out.append(tuple(ix))
    return out

def tejado(m, r, y, ficha, rng):
    teja = (ficha or {}).get('remate') == 'teja' or (not ficha and rng.random() < .35); col = (.62, .60, .57) if not teja else (.80, .62, .50)
    for i, j, l in orejas(r): V = [(r[k][0], y, r[k][1]) for k in (i, j, l)]; V.append(tuple((np.array(V[0]) + V[2]) / 2)); m.cara(V, UP, col, TEJA if teja else PIEDRA if False else LISO, [(v[0], v[2]) for v in V])

BLANCAS = ['f3f1ec', 'f1efe9', 'f4f2ee', 'efebe2']
def deducida(f, rng):
    """ficha para una casa sin describir: sus colores del Catastro y un reparto verosímil"""
    a = lambda c: '%02x%02x%02x' % tuple(int(v) for v in c); f = f or {}; p = f.get('pared', [242, 240, 235]); z = f.get('zocalo', [150, 140, 125])
    pa = a(p) if min(p) > 120 else str(rng.choice(BLANCAS)); mol = str(rng.choice(['d69a35 rc', 'd69a35 c', 'f3f1ec c', 'cfc0a2 rc', 'b4602f r', '', '', '', 'e3a868 c'])); alto = rng.choice(['.5', '.7', '.8', '1.0'])
    return dict(pared=pa, zoc=f'{a(z)}:{alto}' if rng.random() < .85 else None, mold=mol, remate=str(rng.choice(['teja', 'teja', 'pretil', 'pretil', 'pretil', 'baranda'])), a=None, b=None, carp=str(rng.choice(['4a2c1c', '6a3c20', '2c2826', '7a4a2a', '8a5a34', '3a4a40'])), persiana=str(rng.choice(['c9c4b6', 'b9b6ae', '6a4a34', '4a4a48', 'd8d4c8', '3a4c42'])))

ANCHO = dict(P=1.25, p=.85, A=1.7, G=2.9, E=2.3, X=2.5, Y=2.5, R=1.35, r=.7, V=1.15, O=1.05, B=1.05, Q=1.05, C=1.05, M=2.0, S=2.5)
def reparto(ficha, o, pl, L, rng):
    """las letras de cada planta para esta fachada, ajustadas a su largo"""
    f = ficha['a'] if o == 0 or not ficha.get('b') else ficha['b']
    if f is None:
        n = max(1, int(L / rng.uniform(2.5, 3.3))); b = list(rng.choice(list('RRVRE'), n, p=[.35, .25, .2, .15, .05])); b[int(rng.integers(n))] = 'P'
        if n > 3 and rng.random() < .4: b[int(rng.integers(n))] = 'G'
        f = [''.join(b)]; al = 'BBVBRC'[int(rng.integers(6))]; f += [''.join(al if al == 'C' or rng.random() < .8 else 'V' for _ in range(n)) for _ in range(5)]
    f = list(f); f += [f[-1].replace('R', 'V').replace('P', 'V').replace('A', 'V').replace('G', 'V').replace('E', 'V').replace('p', 'v') if len(f) == 1 else f[-1]] * max(0, pl - len(f))
    f = f[:max(pl, 1)]; k = max(len(q) for q in f); sal = []
    for q in f:
        q = q.lower() if False else q; paso = L / max(1, len(q))
        if o > 0 or ficha['a'] is None or paso < 1.75 or paso > 5.5:                                       # lado que no se describió, o que no cabe: se repite o se recorta
            n = max(1, int(round(L / 2.9))) if (paso < 1.75 or paso > 5.5) else len(q); q = (q * (n // len(q) + 1))[:n]
            if L < 1.9: q = '.'
        sal.append(q)
    return sal

def arco(u0, u1, y0, y1, pasos=10):
    """contorno de un hueco en arco: arranque a y1−radio"""
    r = min((u1 - u0) / 2, (y1 - y0) * .45); c = (u0 + u1) / 2; ys = y1 - r; return [(c - math.cos(math.pi * i / pasos) * (u1 - u0) / 2, ys + math.sin(math.pi * i / pasos) * r) for i in range(pasos + 1)]

def fachada(G, D, t, ficha, orden, rng, g, cerca, lejos=False):
    F = Marco(t, g); L = F.L; pl = t['pl']; base = float(np.mean(F.cotas)); alto = t['alto']; techo = base + alto; bajo = float(np.min(F.cotas)) - .5
    par = hexa(ficha['pared']); mo = ficha['mold'].split(' ') if ficha['mold'] else ['', '']; mc = hexa(mo[0]) if mo[0] else None; mk = mo[1] if len(mo) > 1 else ''
    carp = hexa(ficha.get('carp', '4a2e1e')); per = hexa(ficha.get('persiana', 'c9c4b6')); hie = (.10, .10, .11); esca = hexa(ficha.get('escaparate', '3a3632')); bar = hexa(ficha['barandilla']) if ficha.get('barandilla') else hie; port = hexa(ficha.get('portal', '4a5550'))
    zc, zh = (hexa(ficha['zoc'].split(':')[0]), float(ficha['zoc'].split(':')[1])) if ficha.get('zoc') else (None, 0); por = hexa(ficha['portada']) if ficha.get('portada') else None
    pisos = reparto(ficha, orden, pl, L, rng); fh = (alto - .45) / max(1, pl); M = D if cerca else None; remate = ficha['remate']
    nivel = [bajo] + [base + fh * (k + 1) + (.15 if k == 0 else 0) for k in range(pl - 1)] + [techo]
    huecos_bajos = []; vuelos = []
    if lejos: # calles de al lado: solo se ven de refilón
        F.rect(G, 0, L, bajo, techo, 0, par, CAL); F.rect(G, 0, L, bajo, base + .75, .01, zc or tono(par, .9), CAL); F.caja(G, 0, L, techo - .1, techo + (.9 if remate != 'teja' else .1), -.2, .12, mc or par, CAL, 'fs')
        for k in range(pl):
            n = max(1, int(L / 3)); y = base + fh * k
            for i in range(n):
                c = (i + .5) * L / n
                if L > 1.6: F.rect(G, c - .5, c + .5, y + (.2 if k or i % 3 == 0 else 1.0), y + 2.3, .012, carp if not k and i % 3 == 0 else tono(per, .8), MADERA if not k and i % 3 == 0 else PERSIANA)
        return
    for k in range(pl):
        y0, y1 = nivel[k], nivel[k + 1]; letras = pisos[k] if k < len(pisos) else '.'; n = len(letras); paso = L / n; hs = []
        mat = LADRILLO if ficha.get('ladrillo') and k == pl - 1 and pl > 1 else CAL; cp = hexa('b5583a') if mat == LADRILLO else hexa(ficha['arriba']) if ficha.get('arriba') and k == pl - 1 and pl > 1 else par
        for i, l in enumerate(letras):
            if l == '.': continue
            w = min(ANCHO.get(l, 1.1) * (1 + .06 * rng.standard_normal() if ficha['a'] is None else 1), paso * (.92 if l in 'XYSE' else .72), L - .3); c = (i + .5) * paso; gs = F.suelo(c) if k == 0 else y0; h = y1 - gs
            if w < .45: continue
            a = {'P': (.12, 2.45), 'p': (.12, 2.35), 'A': (.12, 2.85), 'G': (.02, 2.65), 'E': (.45, 2.5), 'X': (.12, 3.0), 'Y': (.95, h - .35), 'R': (.55, 2.65), 'r': (1.15, 2.0), 'V': (1.0, 2.25), 'v': (1.2, 2.0), 'O': (.6, 2.6), 'S': (.05, 2.5),
                 'B': (.10, 2.35), 'Q': (.10, 2.5), 'C': (.10, 2.35), 'M': (.10, 2.5)}.get(l, (.9, 2.2)) if k == 0 or l not in 'R' else (.45, 2.35)
            hs.append((l, c - w / 2, c + w / 2, gs + a[0], min(gs + a[1], y1 - .28)))
        # el muro, con sus huecos
        x = 0.
        for l, u0, u1, a, b in hs:
            F.rect(G, x, u0, y0, y1, 0, cp, mat); F.rect(G, u0, u1, y0, a, 0, cp, mat)
            if l in 'AXOQY':
                q = arco(u0, u1, a, b)
                for (p0, h0), (p1, h1) in zip(q[:-1], q[1:]): G.cara([F.p(p0, h0), F.p(p1, h1), F.p(p1, y1), F.p(p0, y1)], F.n, cp, mat, [(p0, h0 - base), (p1, h1 - base), (p1, y1 - base), (p0, y1 - base)])
            else: F.rect(G, u0, u1, b, y1, 0, cp, mat)
            x = u1
        F.rect(G, x, L, y0, y1, 0, cp, mat)
        for q, (l, u0, u1, a, b) in enumerate(hs):
            hueco(G, M, F, l, u0, u1, a, b, k, dict(par=cp, carp=carp, per=per, hie=hie, esca=esca, bar=bar, port=port, mc=mc if 'r' in mk else None, por=por, arcos=l in 'AXOQY', ficha=ficha), rng)
            if k == 0 and l in 'PpAGXS': huecos_bajos.append((u0 - (.16 if por and l in 'PA' else 0), u1 + (.16 if por and l in 'PA' else 0)))
        if k > 0: vuelos += balcones(G, M, F, hs, y0, bar, mc if 'c' in mk or 'r' in mk else None, par, L)
        if k > 0 and 'i' in mk: F.caja(G, 0, L, y0 - .30, y0 - .14, 0, .05, mc, CAL, 'fsa')
    # zócalo, cortado en las puertas y pegado a la cuesta
    if zc:
        x = 0.
        for u0, u1 in huecos_bajos + [(L, L)]:
            if u0 - x > .05:
                nt = max(1, int((u0 - x) / 4))
                for q in range(nt):
                    a, b = x + (u0 - x) * q / nt, x + (u0 - x) * (q + 1) / nt; ga, gb = F.suelo(a), F.suelo(b); mz = PIEDRA if min(zc) > .45 and max(zc) - min(zc) < .32 else CAL
                    G.cara([F.p(a, bajo, .03), F.p(b, bajo, .03), F.p(b, gb + zh, .03), F.p(a, ga + zh, .03)], F.n, zc, mz, [(a, bajo - ga), (b, bajo - gb), (b, zh), (a, zh)]); G.cara([F.p(a, ga + zh, 0), F.p(b, gb + zh, 0), F.p(b, gb + zh, .03), F.p(a, ga + zh, .03)], UP, tono(zc, .92), mz, [(a, zh), (b, zh), (b, zh), (a, zh)])
            x = max(x, u1)
    if mc and 'e' in mk: # pilastras de esquina
        for a, b in ((0, .38), (L - .38, L)): F.caja(G, a, b, bajo, techo, 0, .05, mc, CAL, 'fi')
    if ficha.get('franjas'):
        for a, b, c in ((1.02, 1.2, 'b03a30'), (1.32, 1.5, '2f5a96')): F.rect(G, 0, L, base + a, base + b, .004, hexa(c), CAL)
    corona(G, M, F, L, techo, remate, par, mc, mk, hie, rng, orden)
    adornos(G, M, F, L, base, nivel, pl, ficha, orden, rng, huecos_bajos, pisos)

def hueco(G, M, F, l, u0, u1, a, b, k, c, rng):
    f = .30 if l in 'PAGX' else .16; f = 1.6 if l in 'SY' else f; par, w = c['par'], u1 - u0; luz = tono(par, .88); base = F.suelo((u0 + u1) / 2)
    if c['arcos']:
        q = [(u0, a)] + arco(u0, u1, a, b) + [(u1, a)]
        for (p0, h0), (p1, h1) in zip(q[:-1], q[1:]):
            n = F.u * (h1 - h0) - UP * (p1 - p0); n = n / (np.linalg.norm(n) + 1e-9); G.cara([F.p(p0, h0, -f), F.p(p1, h1, -f), F.p(p1, h1), F.p(p0, h0)], n, luz, CAL, [(0, h0 - base), (0, h1 - base), (f, h1 - base), (f, h0 - base)])
        if c['mc']:
            cx = (u0 + u1) / 2; am = lambda p, h: (cx + (p - cx) * (1 + .32 / w), h + .16 if h > a + .05 else h)
            for (p0, h0), (p1, h1) in zip(q[:-1], q[1:]): A, B = am(p0, h0), am(p1, h1); G.cara([F.p(p0, h0, .04), F.p(p1, h1, .04), F.p(*B, .04), F.p(*A, .04)], F.n, c['mc'], CAL, [(0, h0 - base), (0, h1 - base), (.1, B[1] - base), (.1, A[1] - base)])
    else:
        for u, s in ((u0, 1), (u1, -1)): G.cara([F.p(u, a, -f), F.p(u, a), F.p(u, b), F.p(u, b, -f)], F.u * s, luz, CAL, [(0, a - base), (f, a - base), (f, b - base), (0, b - base)])
        G.cara([F.p(u0, b, -f), F.p(u1, b, -f), F.p(u1, b), F.p(u0, b)], -UP, tono(par, .8), CAL, [(u0, 3), (u1, 3), (u1, 3), (u0, 3)])
        if c['mc'] and l not in 'GSE':
            z = .13
            for A, B, C_, D_ in ((u0 - z, u0, a, b + z), (u1, u1 + z, a, b + z), (u0, u1, b, b + z)): F.caja(G, A, B, C_, D_, 0, .04, c['mc'], CAL, 'fisa')
            if k and l in 'BQCV': F.caja(G, u0 - .2, u1 + .2, b + z, b + z + .07, 0, .10, c['mc'], CAL)
        if c['por'] and l in 'P' and k == 0:
            for A, B, C_, D_, v in ((u0 - .36, u0, a - .2, b + .36, .12), (u1, u1 + .36, a - .2, b + .36, .12), (u0, u1, b, b + .36, .12), (u0 - .5, u1 + .5, b + .36, b + .52, .24)): F.caja(G, A, B, C_, D_, 0, v, c['por'], CAL)
    G.cara([F.p(u0, a, -f), F.p(u1, a, -f), F.p(u1, a, .06 if l in 'PpA' else 0), F.p(u0, a, .06 if l in 'PpA' else 0)], UP, (.72, .69, .63), PIEDRA, [(u0, -f), (u1, -f), (u1, 0), (u0, 0)])
    if l in 'PpA': F.caja(G, u0 - .08, u1 + .08, a - .5, a, 0, .22, (.74, .71, .65), PIEDRA)              # escalón
    if c['ficha'].get('tejadillo') and l == 'P' and M: F.caja(M, u0 - .35, u1 + .35, b + .18, b + .26, 0, .75, (.66, .30, .20), LISO); 
    dd = -f
    def fondo(x0, x1, y0, y1, d, col, mat): F.rect(G, x0, x1, y0, y1, d, col, mat)
    def marco(x0, x1, y0, y1, d, col, t=.055, partes=2, trav=()):
        m = M or G
        if not M: return
        for A, B, C_, D_ in ((x0, x0 + t, y0, y1), (x1 - t, x1, y0, y1), (x0, x1, y1 - t, y1), (x0, x1, y0, y0 + t)): F.caja(m, A, B, C_, D_, d, d + .05, col, LISO, 'fisa')
        for q in range(1, partes): x = x0 + (x1 - x0) * q / partes; F.caja(m, x - t / 2, x + t / 2, y0, y1, d, d + .045, col, LISO, 'fi')
        for q in trav: F.caja(m, x0, x1, q - t / 2, q + t / 2, d, d + .045, col, LISO, 'fs')
    blanco = (.86, .86, .84)
    if l in 'PpA':
        col = c['carp'] if not c['ficha'].get('hierro') else c['hie']; fondo(u0, u1, a, b, dd, col, MADERA)
        if M:
            hojas = 2 if w > 1.05 else 1
            for h in range(hojas):
                x0, x1 = u0 + w * h / hojas + .03, u0 + w * (h + 1) / hojas - .03; hh = (b - a) * (.72 if c['arcos'] else 1)
                for y0, y1 in ((.10, .36), (.41, .66), (.71, .94)): F.caja(M, x0 + .07, x1 - .07, a + hh * y0, a + hh * y1, dd, dd + .035, tono(col, 1.18), MADERA, 'fisa')
            F.caja(M, u0 + w / 2 - .09, u0 + w / 2 - .05, a + 1.0, a + 1.1, dd, dd + .08, (.75, .6, .3), LISO, 'fis')
    elif l == 'G':
        fondo(u0, u1, a, b, dd, c['port'], CHAPA)
    elif l == 'E':
        fondo(u0, u1, a, b, dd, (.16, .19, .21), VIDRIO); marco(u0, u1, a, b, dd, c['esca'], .08, 2, (b - .45,)); 
        if M and rng.random() < .8: tc = c['ficha'].get('toldo'); toldo(M, F, u0, u1, b, hexa(tc)) if tc else None
    elif l in 'XY':
        fondo(u0, u1, a, b, dd, (.20, .19, .17) if l == 'X' else (.62, .58, .48), HUECO if l == 'X' else CAL)
        if M:
            if l == 'X': barrotes(M, F, u0, u1, a, b - .1, -.16, c['hie'], .17, (a + .4, a + 1.5, b - (u1 - u0) / 2), arco_=(u0, u1, a, b))
            else: barrotes(M, F, u0, u1, a - .85, a + .05, -.1, (.9, .88, .8), .16, (a + .02,), gr=.03)
            for x in (u0 - .06, u1 + .06): F.caja(M, x - .13, x + .13, F.suelo(x) if l == 'X' else a, b - (u1 - u0) / 2, 0, .07, tono(par, .97), CAL, 'fi')
    elif l == 'S':
        fondo(u0, u1, a, b, dd, tono(par, .72), CAL); m = (u0 + u1) / 2; F.rect(G, m - .4, m + .4, a, a + 2.05, dd + .02, (.24, .17, .13), MADERA)
        if M: barrotes(M, F, u0, u1, a + .05, a + .95, -.12, (.80, .79, .74), .13, (a + .92, a + .12)); 
        if M and rng.random() < .55: F.caja(M, u0 + .1, u0 + w * .55, a + .1, b - .02, -.32, -.29, hexa(str(rng.choice(['d8d6cf', '7f9ab5', 'e4e0d4']))), TELA, 'f')
    elif l == 'M':
        v = .55; col = (.90, .89, .86) if rng.random() < .5 or 'efe' in c['ficha']['pared'] else (.30, .31, .32); F.caja(G, u0 - .1, u1 + .1, a - .30, a - .04, 0, v + .08, tono(par, .98), CAL); F.caja(G, u0 - .1, u1 + .1, b, b + .16, 0, v + .08, col, LISO)
        F.caja(G, u0, u1, a - .04, b, 0, v, (.20, .24, .27), VIDRIO, 'fi')
        if M:
            for q in range(6): x = u0 + w * q / 5; F.caja(M, x - .03, x + .03, a - .04, b, v, v + .035, col, LISO, 'fi')
            for h in (a + .75, b - .5, a): F.caja(M, u0 - .03, u1 + .03, h - .03, h + .04, 0, v + .04, col, LISO, 'fis')
    else: # ventanas y balcones: vidrio con su persiana, más o menos bajada
        cer = c['ficha'].get('cerrada'); baja = 1. if cer else float(rng.choice([.25, .4, .6, 1., 1.], p=[.25, .25, .2, .2, .1])); y1 = b
        fondo(u0, u1, a, b, dd, (.15, .18, .21), VIDRIO); corte = b - (b - a) * baja; F.rect(G, u0 + .03, u1 - .03, corte, b, dd + .05, c['per'], PERSIANA); marco(u0, u1, a, b, dd, blanco if sum(c['per']) > 1.5 else tono(c['per'], .9), .05, 2 if w > .8 else 1)
        if l not in 'BQC': F.caja(G, u0 - .06, u1 + .06, a - .07, a, 0, .09, (.80, .77, .70), PIEDRA)
        if M and l in 'Rr': reja(M, F, u0, u1, a, b, c['hie'], .20 if l == 'R' else .07, c['par'], l == 'R')

def barra(m, F, x, y0, y1, d, col, gr=.016):
    """barrote vertical en rombo: desde la calle solo se le ven dos caras"""
    e = gr * .75; g = F.suelo(x); c = d + gr / 2
    for l in (-1, 1): m.cara([F.p(x + l * e, y0, c), F.p(x, y0, c + e), F.p(x, y1, c + e), F.p(x + l * e, y1, c)], (F.n + F.u * l) * .7071, col, HIERRO, [(0, y0 - g), (.02, y0 - g), (.02, y1 - g), (0, y1 - g)])

def barrotes(m, F, u0, u1, y0, y1, d, col, paso, trav=(), gr=.016, arco_=None):
    n = max(2, int(round((u1 - u0) / paso))); 
    for i in range(1, n):
        x = u0 + (u1 - u0) * i / n; t = y1
        if arco_: r = min((arco_[1] - arco_[0]) / 2, (arco_[3] - arco_[2]) * .45); q = (x - (u0 + u1) / 2) / ((u1 - u0) / 2); t = arco_[3] - r + r * math.sqrt(max(0, 1 - q * q))
        barra(m, F, x, y0, t, d, col, gr)
    for h in trav: F.caja(m, u0, u1, h - .014, h + .014, d - .004, d + gr + .004, col, HIERRO, 'fsa')

def reja(m, F, u0, u1, a, b, col, v, par, repisa):
    u0 -= .07; u1 += .07; a -= .06; b += .06; barrotes(m, F, u0, u1, a, b, v, col, .125, (a + .03, a + (b - a) * .36, a + (b - a) * .70, b - .03))
    for x in (u0, u1): F.caja(m, x - .012, x + .012, a, b, v - .01, v + .02, col, HIERRO, 'fi')
    if v > .1:
        for x in (u0, u1):
            for h in (a + .03, (a + b) / 2, b - .03): F.caja(m, x - .010, x + .010, h - .012, h + .012, 0, v, col, HIERRO, 'isa')
            barra(m, F, x, a, b, v * .45, col)
    if repisa: F.caja(m, u0 - .05, u1 + .05, a - .10, a, 0, v + .07, tono(par, .96), CAL); F.caja(m, u0 - .05, u1 + .05, b, b + .07, 0, v + .07, tono(par, .96), CAL)

def balcones(G, M, F, hs, y0, col, mc, par, L):
    """una losa por balcón; los corridos (C) seguidos comparten la suya"""
    gr = []
    for l, u0, u1, a, b in hs:
        if l in 'BQ': gr.append([u0 - .32, u1 + .32])
        elif l == 'C':
            if gr and gr[-1][-1] == 'C': gr[-1][1] = u1 + .32
            else: gr.append([u0 - .32, u1 + .32, 'C'])
        elif gr and gr[-1][-1] == 'C': gr[-1].append('')
    for q in gr:
        u0, u1 = max(.05, q[0]), min(L - .05, q[1]); v = .62 if u1 - u0 > 2.2 else .48; lo = mc or tono(par, .97); F.caja(G, u0, u1, y0 - .04, y0 + .08, 0, v, lo, CAL); F.caja(G, u0 + .08, u1 - .08, y0 - .13, y0 - .04, 0, v - .12, lo, CAL); F.caja(G, u0 + .16, u1 - .16, y0 - .21, y0 - .13, 0, v - .26, lo, CAL)
        if not M: F.caja(G, u0 + .02, u1 - .02, y0 + .99, y0 + 1.03, v - .05, v - .01, col, HIERRO, 'fsa'); continue
        barrotes(M, F, u0 + .02, u1 - .02, y0 + .08, y0 + 1.02, v - .05, col, .115, (y0 + .16, y0 + .86, y0 + 1.03))
        for x in (u0 + .03, u1 - .03):
            F.caja(M, x - .014, x + .014, y0 + .08, y0 + 1.05, v - .055, v - .02, col, HIERRO, 'fi')
            for h in (y0 + .16, y0 + 1.03): F.caja(M, x - .010, x + .010, h - .014, h + .014, 0, v - .03, col, HIERRO, 'isa')
            for z in range(1, 4): barra(M, F, x, y0 + .08, y0 + 1.02, (v - .05) * z / 4, col)
    return gr

def corona(G, M, F, L, y, remate, par, mc, mk, hie, rng, orden):
    cc = mc if mc and 'c' in mk else tono(par, .99); fondo_ = -.22
    if remate == 'teja': # alero: moldura, vuelo de teja y las bocas de las canales
        F.caja(G, 0, L, y - .20, y - .08, 0, .10, cc, CAL, 'fsa'); F.caja(G, 0, L, y - .08, y, 0, .22, cc, CAL, 'fsai'); p = F.p; prof, sube = 2.4, .80
        te = (.74, .46, .33); G.cara([p(0, y + .02, .34), p(L, y + .02, .34), p(L, y + sube, -prof), p(0, y + sube, -prof)], F.n * .35 + UP, te, TEJA, [(0, 0), (L, 0), (L, 2.8), (0, 2.8)]); G.cara([p(0, y, .34), p(L, y, .34), p(L, y, 0), p(0, y, 0)], -UP, tono(te, .8), TEJA, [(0, 0), (L, 0), (L, .3), (0, .3)])
        G.cara([p(0, y, -prof), p(L, y, -prof), p(L, y + sube, -prof), p(0, y + sube, -prof)], -F.n, par, CAL, [(0, 3), (L, 3), (L, 4), (0, 4)])
        for u, s in ((0, -1), (L, 1)): G.cara([p(u, y, .3), p(u, y, -prof), p(u, y + sube, -prof), p(u, y + .02, .3)], F.u * s, par, CAL, [(0, 3), (2, 3), (2, 4), (0, 3)])
        n = max(2, int(L / .24))
        for i in range(n if M else 0): u = (i + .5) * L / n; q = .085; te2 = tono(te, rng.uniform(.8, 1.15)); m = M; [m.cara([p(u + q * a0, y + .02 + q * b0, .36), p(u + q * a1, y + .02 + q * b1, .36), p(u + q * a1, y + .22 + q * b1, -.34), p(u + q * a0, y + .22 + q * b0, -.34)], F.u * (a0 + a1) * .5 + UP * (b0 + b1) * .5, te2, LISO, [(0, 0), (.1, 0), (.1, .6), (0, .6)]) for a0, b0, a1, b1 in ((-1, 0, 0, 1), (0, 1, 1, 0))]
        return
    if remate == 'liso': F.caja(G, 0, L, y, y + .16, fondo_, .06, tono(par, .95), CAL, 'fisa'); return
    # cornisa escalonada y pretil
    for a, b, v in ((-.30, -.20, .06), (-.20, -.08, .13), (-.08, 0, .20)): F.caja(G, 0, L, y + a, y + b, 0, v, cc, CAL, 'fisa')
    if remate in ('balaustrada', 'baranda'):
        F.caja(G, 0, L, y, y + .22, fondo_, .02, par, CAL, 'fisa'); n = max(1, int(round(L / 2.6)))
        for i in range(n + 1): u = min(max(L * i / n, .16), L - .16); F.caja(G, u - .16, u + .16, y, y + 1.05, fondo_ - .04, .06, par, CAL); F.caja(G, u - .20, u + .20, y + 1.05, y + 1.13, fondo_ - .08, .10, par, CAL)
        m = M or G
        if remate == 'balaustrada':
            F.caja(G, 0, L, y + .84, y + .97, fondo_ + .02, .02, par, CAL, 'fsa'); k = int(L / (.24 if M else .7))
            for i in range(k): u = (i + .5) * L / k; F.caja(m, u - .035, u + .035, y + .22, y + .84, -.13, -.06, par, CAL, 'fi'); F.caja(m, u - .065, u + .065, y + .34, y + .58, -.16, -.03, par, CAL, 'fisa')
        elif M: barrotes(M, F, 0, L, y + .22, y + 1.0, -.1, hie, .14, (y + 1.0, y + .3))
        return
    alto = 1.0 if remate != 'fronton' else .5; F.caja(G, 0, L, y, y + alto, fondo_, .02, par, CAL, 'fi'); G.cara([F.p(0, y, fondo_), F.p(L, y, fondo_), F.p(L, y + alto, fondo_), F.p(0, y + alto, fondo_)], -F.n, par, CAL, [(0, 3), (L, 3), (L, 4), (0, 4)]); F.caja(G, -.03, L + .03, y + alto, y + alto + .10, fondo_ - .05, .09, cc, CAL)
    if remate == 'pinaculos':
        for i in range(int(L / 2.8) + 1):
            u = .25 + (L - .5) * i / max(1, int(L / 2.8))
            for a, b, r in ((.10, .32, .17), (.32, .40, .22), (.40, .72, .13), (.72, .92, .07)): F.caja(G, u - r, u + r, y + alto + a, y + alto + b, -.1 - r, -.1 + r, par, CAL)
    if remate in ('fronton', 'espadana') and orden == 0:
        c = L / 2; w = min(L / 2, 2.4); z = y + alto + .1; h = 1.9 if remate == 'fronton' else 0
        if h:
            G.cara([F.p(c - w, z), F.p(c + w, z), F.p(c, z + h), F.p(c, z + h)], F.n, par, CAL, [(0, 4), (4, 4), (2, 6), (2, 6)]); G.cara([F.p(c - w, z, -.3), F.p(c + w, z, -.3), F.p(c, z + h, -.3), F.p(c, z + h, -.3)], -F.n, par, CAL, [(0, 4), (4, 4), (2, 6), (2, 6)])
            for s in (-1, 1): n = F.u * s * h + UP * w; G.cara([F.p(c + s * (w + .12), z - .02, .1), F.p(c, z + h + .08, .1), F.p(c, z + h + .08, -.35), F.p(c + s * (w + .12), z - .02, -.35)], n / np.linalg.norm(n), cc, CAL, [(0, 4), (2, 4), (2, 4.4), (0, 4.4)]); F.caja(G, c + s * (w + .3) - .14, c + s * (w + .3) + .14, z, z + 1.1, -.3, 0, par, CAL)
            z += h; c0 = c
        else: # campanario de espadaña con su campana
            for s in (-1, 1): F.caja(G, c + s * .62 - .24, c + s * .62 + .24, z, z + 1.75, -.35, .05, par, CAL)
            F.caja(G, c - .98, c + .98, z + 1.75, z + 2.0, -.42, .12, cc, CAL); F.caja(G, c - .5, c + .5, z + 2.0, z + 2.35, -.32, .02, par, CAL)
            for a, b, r in ((.75, .85, .30), (.85, 1.15, .24), (1.15, 1.30, .16)): F.caja(G, c - r, c + r, z + a, z + b, -.15 - r, -.15 + r, (.45, .36, .18), HIERRO)
            z += 2.35
        F.caja(G, c - .025, c + .025, z, z + .75, -.17, -.12, hie, HIERRO); F.caja(G, c - .2, c + .2, z + .45, z + .50, -.17, -.12, hie, HIERRO)

def toldo(m, F, u0, u1, y, col):
    u0 -= .15; u1 += .15; n = np.array(F.n) * .6 + UP * .8; m.cara([F.p(u0, y + .25, .03), F.p(u1, y + .25, .03), F.p(u1, y - .28, 1.0), F.p(u0, y - .28, 1.0)], n, col, TELA, [(u0, 0), (u1, 0), (u1, 1), (u0, 1)]); m.cara([F.p(u0, y + .24, .03), F.p(u1, y + .24, .03), F.p(u1, y - .29, 1.0), F.p(u0, y - .29, 1.0)], -n, tono(col, .7), TELA, [(u0, 0), (u1, 0), (u1, 1), (u0, 1)]); F.caja(m, u0, u1, y - .48, y - .28, .99, 1.0, col, TELA, 'f')

def adornos(G, M, F, L, base, nivel, pl, ficha, orden, rng, puertas, pisos):
    if M:
        y = nivel[1] - .32 if pl > 1 else base + alto_(nivel) - .5                                                      # el cable de la fachada, que no falta en ninguna
        for h, r in ((y, .014), (y - .05, .010)): F.caja(M, 0, L, h, h + r * 2, .02, .02 + r * 2, (.16, .16, .16), LISO, 'fs')
        if rng.random() < .4: F.caja(M, L - .16, L - .07, base - .2, nivel[-1] - .3, .02, .11, tono(hexa(ficha['pared']), .9), LISO, 'fi')   # bajante
        libres = [u for u in np.arange(.6, L - .6, .5) if all(u < a - .5 or u > b + .5 for a, b in puertas)]
        if libres and rng.random() < .6: u = float(rng.choice(libres)); g = F.suelo(u); F.caja(M, u - .16, u + .16, g + .75, g + 1.2, .03, .06, (.82, .82, .80), LISO)          # contador
        if pl > 1 and rng.random() < .35 and ficha['a'] is None or (pl > 1 and rng.random() < .15):
            u = float(rng.uniform(.6, max(.7, L - .6))); h = nivel[1] + .1; F.caja(M, u - .40, u + .40, h - .55, h, .08, .38, (.88, .88, .86), LISO); F.caja(M, u - .30, u + .10, h - .49, h - .07, .38, .385, (.30, .31, .32), CHAPA, 'f')
    if ficha.get('rotulo') and orden == 0:
        c = hexa(ficha['rotulo']); n = len(pisos[0]); q = [i for i, l in enumerate(pisos[0]) if l == 'E'] or [int(n / 2)]; a, b = (min(q)) * L / n + .1, (max(q) + 1) * L / n - .1; y = nivel[1] - .62 if pl > 1 else base + 2.7; F.caja(G, a, b, y - .12, y + .34, .03, .10, c, LISO); k = int((b - a) / .24)
        for i in range(2, k - 2): # letras que no dicen nada: no son los comercios de verdad
            if rng.random() < .85 and M: u = a + (i + .5) * (b - a) / k; h = rng.uniform(.13, .18); F.caja(M, u - .07, u + .07, y + .11 - h / 2, y + .11 + h / 2, .10, .115, (.93, .92, .88) if sum(c) < 1.9 else (.12, .12, .14), LISO, 'f')
    if ficha.get('azulejo') and M:
        y = nivel[-1] - .62
        for i in range(int(L / .22)): u = (i + .5) * .22; F.caja(M, u - .10, u + .10, y, y + .20, .0, .012, hexa(['8f8a3a', '5f6e3a', 'c7a24a'][i % 3]), LISO, 'f')
    if ficha.get('tendedero') and M and orden == 0:
        y = nivel[1] + .75; F.caja(M, .3, L - .3, y, y + .012, .5, .512, (.8, .8, .8), LISO, 'fs')
        if rng.random() < .7:
            for i in range(int(rng.integers(4, 9))): u = .5 + i * .42; h = rng.uniform(.4, .75); F.caja(M, u, u + .34, y - h, y, .50, .515, hexa(str(rng.choice(['e8e6e0', '2c2c34', '3f6f9f', 'b8c23a', '8f2f3a', 'd9cdb8']))), TELA, 'f')
    if ficha.get('reloj') and orden == 0: # templete del reloj del Ayuntamiento
        y = nivel[-1] + 1.05; c = L / 2; par = hexa(ficha['pared']); al = hexa('b4602f'); F.caja(G, c - 1.1, c + 1.1, y, y + 2.2, -1.6, .10, par, CAL); F.caja(G, c - 1.3, c + 1.3, y + 2.2, y + 2.4, -1.8, .25, al, CAL); F.caja(G, c - .7, c + .7, y + 2.4, y + 3.3, -1.2, -.2, par, CAL); F.caja(G, c - .85, c + .85, y + 3.3, y + 3.45, -1.35, -.05, al, CAL)
        for i in range(16): a0, a1 = math.pi * i / 8, math.pi * (i + 1) / 8; q = lambda a, r=.62: F.p(c + math.cos(a) * r, y + 1.15 + math.sin(a) * r, .12); m0 = F.p(c, y + 1.15, .12); G.cara([m0, q(a0), q(a1), m0], F.n, (.95, .94, .90), LISO, [(0, 0)] * 4)
        for a, l in ((1.2, .42), (2.6, .32)): F.caja(G, c - .03 + min(0, math.cos(a) * l), c + .03 + max(0, math.cos(a) * l), y + 1.12, y + 1.18 + math.sin(a) * l * .2, .13, .14, (.08, .08, .08), LISO, 'f')
        for u in np.linspace(.3, L - .3, 9): F.caja(G, u - .12, u + .12, y, y + .5, -.2, .04, al, CAL); F.caja(G, u - .05, u + .05, y + .5, y + .95, -.13, -.03, al, CAL)
def alto_(nivel): return nivel[-1] - nivel[0] - .5

def farol(m, t, g):
    """farol fernandino sobre un brazo de forja"""
    F = Marco(t, lambda x, z: g); u = min(1.0, F.L / 4); y = g + 3.45; h = (.09, .09, .09); F.caja(m, u - .02, u + .02, y - .5, y + .1, 0, .04, h, HIERRO); F.caja(m, u - .015, u + .015, y, y + .03, 0, .62, h, HIERRO)
    for i in range(5): F.caja(m, u - .012, u + .012, y - .42 + i * .085, y - .33 + i * .085, .04 + i * .1, .14 + i * .1, h, HIERRO)
    F.caja(m, u - .12, u + .12, y + .10, y + .42, .50, .74, (.93, .90, .78), LISO); F.caja(m, u - .17, u + .17, y + .42, y + .47, .45, .79, h, HIERRO); F.caja(m, u - .09, u + .09, y + .47, y + .57, .53, .71, h, HIERRO); F.caja(m, u - .15, u + .15, y + .06, y + .10, .47, .77, h, HIERRO)
