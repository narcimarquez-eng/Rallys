"""Las piezas del circuito: arco de meta, banderolas, paneles de curva, señales, vallas, conos y balas de paja.
   python herramientas/blender/circuito.py recursos/circuito      → circuito.glb (una malla por pieza) y atlas.webp (todo lo impreso)
Cada pieza mira a +Z, con el suelo en y = 0. Materiales: impreso, metal, tela (los pone guiones/circuito.gd)."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from taller import *
import taller

T = 2048
RO, BL, NE, AM, NA, AZ, VE = (192, 20, 22), (240, 240, 236), (18, 18, 20), (250, 196, 24), (238, 104, 18), (20, 62, 156), (14, 104, 66)
im = Image.new('RGB', (T, T), (128, 128, 128)); D = ImageDraw.Draw(im); R = {}
def zona(n, x, y, w, h): R[n] = (x, y, w, h); return x, y, w, h
def texto(cx, cy, alto, t, color, giro=0, ancho=None):
    f = ImageFont.truetype(FUENTE, 200); a, b, c, d = f.getbbox(t); g = Image.new('RGBA', (c - a, d - b), (*color, 0)); ImageDraw.Draw(g).text((-a, -b), t, font=f, fill=(*color, 255))
    w = alto * g.width / g.height
    if ancho and w > ancho: alto *= ancho / w; w = ancho
    g = g.resize((max(1, int(w)), max(1, int(alto))), Image.LANCZOS); g = g.rotate(giro, expand=True) if giro else g; im.paste(g, (int(cx - g.width / 2), int(cy - g.height / 2)), g)
def cuadros(x, y, w, h, n, f):
    for i in range(n):
        for j in range(f): D.rectangle([x + i * w / n, y + j * h / f, x + (i + 1) * w / n - 1, y + (j + 1) * h / f - 1], fill=BL if (i + j) % 2 else NE)

def atlas(ruta, nombre='PUERTO DEL PINSAPAR', km='5,3'):
    x, y, w, h = zona('pancarta', 0, 0, 2048, 200); D.rectangle([x, y, x + w, y + h], fill=RO); D.polygon([(0, 0), (330, 0), (230, 200), (0, 200)], fill=NE); D.polygon([(350, 0), (374, 0), (274, 200), (250, 200)], fill=AM)
    D.polygon([(2048, 0), (1718, 0), (1818, 200), (2048, 200)], fill=NE); D.polygon([(1698, 0), (1674, 0), (1774, 200), (1798, 200)], fill=AM); texto(1024, 84, 92, nombre, BL, 0, 1180); texto(1024, 163, 30, f'TRAMO CRONOMETRADO  ·  {km} KM', AM); texto(134, 100, 52, 'RALLYS', BL, 0, 196); texto(1914, 100, 52, 'RALLYS', BL, 0, 196)
    cuadros(*zona('ajedrez', 0, 204, 2048, 72), 56, 2)
    x, y, w, h = zona('flechas', 0, 284, 512, 256); D.rectangle([x, y, x + w, y + h], fill=(236, 234, 228))
    for k in range(-1, 4): a = x + 40 + k * 150; D.polygon([(a + 75, y), (a + 150, y), (a + 75, y + 128), (a + 150, y + 256), (a + 75, y + 256), (a, y + 128)], fill=RO)
    D.rectangle([x + 513, y, x + 2048, y + h], fill=(128, 128, 128)); D.rectangle([x, y, x + w - 1, y + h - 1], outline=(236, 234, 228), width=9)
    x, y, w, h = zona('peligro', 516, 284, 256, 256); D.rectangle([x, y, x + w, y + h], fill=RO); D.polygon([(x + 128, y + 42), (x + 226, y + 222), (x + 30, y + 222)], fill=BL)   # curva peligrosa
    D.line([(x + 118, y + 208), (x + 118, y + 170), (x + 140, y + 146), (x + 122, y + 118)], fill=NE, width=17, joint='curve'); D.polygon([(x + 104, y + 124), (x + 142, y + 116), (x + 116, y + 88)], fill=NE)
    x, y, w, h = zona('limite', 776, 284, 256, 256); D.rectangle([x, y, x + w, y + h], fill=RO); D.ellipse([x + 32, y + 32, x + 224, y + 224], fill=BL); texto(x + 128, y + 128, 92, '40', NE)
    for n, fondo, tinta, px in (('control_a', AM, NE, 1036), ('control_r', RO, BL, 1296)):   # reloj: control horario
        x, y, w, h = zona(n, px, 284, 256, 256); D.rectangle([x, y, x + w, y + h], fill=fondo); D.ellipse([x + 60, y + 34, x + 196, y + 170], outline=tinta, width=13); D.line([(x + 128, y + 102), (x + 128, y + 58)], fill=tinta, width=11); D.line([(x + 128, y + 102), (x + 160, y + 122)], fill=tinta, width=11); D.rectangle([x + 116, y + 16, x + 140, y + 36], fill=tinta); texto(x + 128, y + 214, 38, 'CONTROL', tinta)
    x, y, w, h = zona('meta', 1556, 284, 256, 256); D.rectangle([x, y, x + w, y + h], fill=RO); cuadros(x + 40, y + 36, 176, 132, 6, 5); texto(x + 128, y + 212, 42, 'META', BL)
    x, y, w, h = zona('aviso', 1816, 284, 228, 256); D.rectangle([x, y, x + w, y + h], fill=AM); texto(x + 114, y + 60, 34, 'PELIGRO', NE); texto(x + 114, y + 118, 26, 'RALLY EN', NE); texto(x + 114, y + 152, 26, 'CURSO', NE); texto(x + 114, y + 210, 19, 'NO CRUZAR', RO)
    for i, (n, c1, c2, c3, t) in enumerate((('vela_roja', RO, NE, AM, 'RALLYS'), ('vela_azul', AZ, BL, RO, 'NEVADA'), ('vela_naranja', NA, NE, BL, 'CONTROL'), ('vela_verde', VE, NE, AM, 'SIERRA'))):
        x, y, w, h = zona(n, i * 256, 560, 252, 1020); D.rectangle([x, y, x + w, y + h], fill=c1); D.polygon([(x, y + h), (x, y + h - 330), (x + w, y + h - 150), (x + w, y + h)], fill=c2); D.polygon([(x, y + h - 330), (x, y + h - 372), (x + w, y + h - 192), (x + w, y + h - 150)], fill=c3); texto(x + 126, y + 440, 150, t, BL, 90, 520); cuadros(x, y + h - 60, w, 60, 8, 2) if n == 'vela_roja' else None
    for i, (n, c1, c2, t) in enumerate((('lona_1', AZ, BL, 'NEVADA'), ('lona_2', BL, RO, 'ACEITES SIERRA'), ('lona_3', AM, NE, 'PINSAPO'), ('lona_4', NE, NA, 'RALLYS'))):
        x, y, w, h = zona(n, 1026, 560 + i * 256, 1020, 252); D.rectangle([x, y, x + w, y + h], fill=c1); D.polygon([(x, y), (x + 120, y), (x + 30, y + h), (x, y + h)], fill=c2); D.polygon([(x + w, y), (x + w - 30, y), (x + w - 120, y + h), (x + w, y + h)], fill=c2); texto(x + w / 2, y + h / 2, 120, t, c2, 0, 760)
    for i, (n, c) in enumerate((('blanco', BL), ('rojo', RO), ('negro', NE), ('gris', (120, 121, 122)), ('hormigon', (150, 146, 138)), ('naranja', NA), ('amarillo', AM), ('goma', (30, 30, 31)), ('dorso', (142, 146, 148)), ('madera', (126, 94, 62)), ('luz', (255, 252, 240)))): x, y, w, h = zona(n, i * 64, 1600, 60, 60); D.rectangle([x, y, x + w, y + h], fill=c)
    x, y, w, h = zona('pata', 0, 1672, 1024, 150); D.rectangle([x, y, x + w, y + h], fill=RO); D.polygon([(0, y), (170, y), (90, y + h), (0, y + h)], fill=NE); D.polygon([(184, y), (204, y), (124, y + h), (104, y + h)], fill=AM); texto(600, y + 75, 92, 'RALLYS', BL)
    x, y, w, h = zona('paja', 1026, 1600, 1020, 440); rng = random.Random(4); D.rectangle([x, y, x + w, y + h], fill=(150, 118, 60))
    for i in range(16000):
        a, b = x + rng.random() * w, y + rng.random() * h; l, g = rng.uniform(14, 60), rng.gauss(0, .30); q = rng.uniform(.55, 1.4); D.line([(a, b), (min(x + w, a + l * math.cos(g)), min(y + h, max(y, b + l * math.sin(g))))], fill=tuple(int(min(255, c * q)) for c in (182, 146, 78)), width=rng.choice((1, 2, 2, 3)))
    # desgaste: polvo de abajo arriba y suciedad suave
    a = np.asarray(im).astype(np.float32); rg = np.random.default_rng(2); n = sum(p * np.asarray(Image.fromarray((rg.random((T // e, T // e)) * 255).astype(np.uint8)).resize((T, T), Image.BICUBIC), np.float32) / 255 for e, p in ((128, .5), (32, .3), (8, .2)))[..., None]
    k = np.clip((n - .45) * .5, 0, .16); a = a * (1 - k) + np.array((150, 126, 96), np.float32) * k; a[1600:1664, :704] = np.asarray(im)[1600:1664, :704]
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(ruta, quality=90)

class Pieza:
    def __init__(s, nombre): s.n, s.partes = nombre, []
    def pon(s, m, color, mat='impreso', ang=35):
        """Color liso del atlas."""
        x, y, w, h = R[color]; c = ((x + w / 2) / T, 1 - (y + h / 2) / T); s.partes.append((m, mat, ang, lambda p: c)); return s
    def imprime(s, m, z_, x0, x1, y0, y1, mat='impreso', espejo=False, giro=False, ejes=(0, 1), ang=35):
        """Impresión plana: x0..x1 e y0..y1 de la pieza, sobre la zona z_ del atlas."""
        x, y, w, h = R[z_]
        def uv(p):
            u, v = (p[ejes[0]] - x0) / (x1 - x0), (p[ejes[1]] - y0) / (y1 - y0); u = 1 - u if espejo else u; u, v = (v, 1 - u) if giro else (u, v); return ((x + 1.5 + min(1, max(0, u)) * (w - 3)) / T, 1 - (y + 1.5 + (1 - min(1, max(0, v))) * (h - 3)) / T)
        s.partes.append((m, mat, ang, uv)); return s
    def hacer(s):
        obs = []
        for m, mat, ang, uv in s.partes:
            o = objeto(s.n, m, mat, ang); me = o.data; l = me.uv_layers.new(name='UVMap')
            for lo in me.loops: q = me.vertices[lo.vertex_index].co; l.data[lo.index].uv = uv((q.x, q.z, -q.y))
            obs.append(o)
        bpy.context.view_layer.update(); oclusion(obs, 16, .5); f = [o for o in obs]
        with bpy.context.temp_override(active_object=f[0], selected_objects=f, selected_editable_objects=f): bpy.ops.object.join() if len(f) > 1 else None
        f[0].name = s.n; print(s.n, sum(len(p.vertices) - 2 for p in f[0].data.polygons), 'tris'); return f[0]

def cara(pol, z, detras=False):
    m = Mesh(); m.v = [(x, y, z) for x, y in pol]; m.f = [tuple(range(len(pol)))[::-1 if detras else 1]]; return m
def chapa(pol, g=.022):
    """Placa de señal con canto y pestaña trasera."""
    m = Mesh(); n = len(pol); cx, cy = sum(p[0] for p in pol) / n, sum(p[1] for p in pol) / n; d = [(cx + (x - cx) * .95, cy + (y - cy) * .95) for x, y in pol]
    m.v = [(x, y, 0) for x, y in pol] + [(x, y, -g) for x, y in pol] + [(x, y, -g) for x, y in d] + [(x, y, -.004) for x, y in d]
    for k in range(3): m.f += [(k * n + (i + 1) % n, k * n + i, (k + 1) * n + i, (k + 1) * n + (i + 1) % n) for i in range(n)]
    m.f.append(tuple(range(3 * n, 4 * n))[::-1]); return m
def poste(m, x, y1, z=-.05, r=.030, y0=-.35): m.tube([(x, y0, z), (x, y1, z)], r, 10)
def abrazaderas(m, xs, ys, z=-.05):
    for x in xs:
        for y in ys: m.box((x, y, z + .012), (.10, .035, .050), .004); m.box((x, y, z - .030), (.085, .030, .012), .003)

def senal(nombre, pol, zona_, lim, y1, xs=(0,), espejo=False):
    p = Pieza(nombre); p.imprime(cara(pol, .0015), zona_, *lim, espejo=espejo); p.pon(chapa(pol), 'dorso', 'metal'); m = Mesh(); y0 = min(q[1] for q in pol); yy = max(q[1] for q in pol)
    for x in xs: poste(m, x, y1)
    abrazaderas(m, xs, (y0 + (yy - y0) * .25, y0 + (yy - y0) * .72)); b = Mesh(); [b.lathe([(.034, 0), (.034, .012), (.0005, .016)], (x, y1, -.05), 'y', 10) for x in xs]; p.pon(m, 'gris', 'metal', 50).pon(b, 'negro')
    return p
def regular(n, r, cy, giro=0, rr=0): pol = [(r * math.sin(2 * math.pi * i / n + giro), cy + r * math.cos(2 * math.pi * i / n + giro)) for i in range(n)][::-1]; return rounded(pol, rr, 5) if rr else pol
def rect(w, h, cy, r=.05): return rounded([(-w / 2, cy - h / 2), (w / 2, cy - h / 2), (w / 2, cy + h / 2), (-w / 2, cy + h / 2)], r, 5)

def celosia(m, a, b, lado=.36, r=.024, paso=.55):
    """Torre de celosía entre dos puntos."""
    a, b = Vector(a), Vector(b); t = (b - a).normalized(); u = Vector((0, 0, 1)); s = t.cross(u).normalized(); k = lado / 2; L = (b - a).length; n = round(L / paso)
    esq = [s * i + u * j for i, j in ((k, k), (-k, k), (-k, -k), (k, -k))]
    for e in esq: m.tube([a + e, b + e], r, 8)
    for i in range(n + 1):
        p = a + t * (L * i / n)
        for q in range(4):
            e, f = esq[q], esq[(q + 1) % 4]; m.tube([p + e, p + f], r * .5, 5)
            if i < n: g = p + t * (L / n); m.tube([p + (e if i % 2 else f), g + (f if i % 2 else e)], r * .5, 5)

def arco():
    p = Pieza('arco'); m, h, k, f, l, c = (Mesh() for _ in range(6)); X = 6.6
    for x in (-X, X): celosia(m, (x, .30, 0), (x, 6.35, 0)); m.box((x, .27, 0), (.62, .05, .62), .01)
    celosia(m, (-X - .25, 5.35, 0), (X + .25, 5.35, 0)); celosia(m, (-X - .25, 6.2, 0), (X + .25, 6.2, 0), .30, .020, .6)
    for x in (-X, X):
        for dx, dz in ((0, .62), (0, -.62)): h.box((x + dx, .22, dz), (1.15, .46, .58), .05)
        for dz in (.62, -.62): m.tube([(x - .4, .47, dz), (x + .4, .47, dz)], .02, 6)
        for sz in (1, -1): c.tube([(x, 5.6, sz * .18), (x * 1.22, .05, sz * 2.6)], .008, 5); m.box((x * 1.22, .04, sz * 2.6), (.05, .30, .05), .006)
    for z, d in ((.215, False), (-.215, True)):      # pancarta algo combada, atada con ollaos
        for zz, y0, y1, zona_ in ((0, 5.24, 6.44, 'pancarta'), (.006, 4.83, 5.24, 'ajedrez')):
            g = Mesh(); g.grid([[(x, lerp(y0, y1, t), (z + math.copysign(zz + .018 * math.sin(x * 2.3 + t * 3) * math.sin(math.pi * t), z))) for x in spread(-6.95, 6.95, 40)] for t in spread(0, 1, 4)], flip=d); p.imprime(g, zona_, -6.95, 6.95, y0, y1, espejo=d, ang=180)
        for x in spread(-6.7, 6.7, 14):
            for y in (6.41, 4.86): k.box((x, y, z + math.copysign(.012, z)), (.05, .05, .012), .004)
        for sx in (-1, 1): g = Mesh(); g.grid([[(sx * X + x, y, z + math.copysign(.005 + .012 * math.sin(y * 5), z)) for x in (-.27, 0, .27)] for y in spread(.55, 3.35, 12)], flip=d); p.imprime(g, 'pata', sx * X - .27, sx * X + .27, .55, 3.35, giro=True, espejo=d, ang=180)
    for sx in (-1, 1):
        for q in (1, -1): g = Mesh(); g.grid([[(sx * X + q * .272, y, z) for z in (-.215, .215)] for y in spread(.55, 3.35, 4)], flip=q > 0); p.pon(g, 'rojo')
    for x in (-5, -2.5, 0, 2.5, 5):          # focos
        for sz in (1, -1): f.box((x, 6.62, sz * .22), (.34, .24, .12), .02, rot=(sz * .5, 0, 0)); m.tube([(x, 6.36, sz * .12), (x, 6.55, sz * .18)], .014, 6); l.box((x, 6.592, sz * .283), (.28, .18, .012), .003, rot=(sz * .5, 0, 0))
    r = Mesh(); r.box((0, 4.64, .0), (1.9, .34, .12), .02); [m.tube([(x, 4.8, 0), (x, 5.2, 0)], .015, 6) for x in (-.7, .7)]; p.pon(r, 'negro')
    for z in (.064, -.064): p.pon(Mesh().box((0, 4.64, z), (1.74, .035, .006), .001), 'amarillo')
    p.pon(m, 'gris', 'metal', 50).pon(h, 'hormigon').pon(k, 'gris', 'metal').pon(f, 'negro').pon(l, 'luz').pon(c, 'negro'); return p

def vela(n):
    """Banderola de pluma: mástil que se curva, tela con canto cosido y base de cruz."""
    p = Pieza('banderola_' + n[5:]); m, b = Mesh(), Mesh(); H = 3.9
    eje = curve((0, 0), (2.4, 0.0), (3.3, .10), (3.75, .34), (3.95, .72)); pts = [(eje(y), y, 0) for y in spread(-.02, 3.95, 22)]; m.tube(pts, .016, 8)
    for z, d in ((.004, False), (-.004, True)):
        g = Mesh(); filas = []
        for y in spread(.75, 3.90, 22):
            x0 = eje(y); x1 = .74 + .02 * math.sin(y); x1 = max(x0 + .02, x1 - (.0 if y > 1.05 else (1.05 - y) * .9)); filas.append([(lerp(x0, x1, t), y, z) for t in spread(0, 1, 6)])
        g.grid(filas, flip=d); p.imprime(g, n, 0, .76, .75, 3.92, 'tela', espejo=d, ang=180)
    for a in (0, math.pi / 2): b.box((0, .025, 0), (1.0, .035, .05), .01, rot=(0, a, 0))
    b.lathe([(.05, .0), (.045, .05), (.026, .07), (.024, .40), (.0005, .41)][1:], (0, 0, 0), 'y', 12); w = Mesh().lathe([(.10, .045), (.26, .05), (.30, .09), (.26, .13), (.10, .135), (.10, .045)], (0, 0, 0), 'y', 20); p.pon(m, 'blanco').pon(b, 'gris', 'metal').pon(w, 'goma'); return p

def valla(i):
    """Valla de público: marco curvado, barrotes, patas y lona."""
    p = Pieza(f'valla_{i}'); m, w = Mesh(), 2.24; m.tube([(x, y, 0) for x, y in rounded([(-w / 2, .16), (w / 2, .16), (w / 2, 1.08), (-w / 2, 1.08)], .10, 5)], .019, 8, closed=True)
    for x in np.linspace(-w / 2 + .12, w / 2 - .12, 17): m.tube([(x, .16, 0), (x, 1.08, 0)], .007, 5)
    for x in (-.8, .8): m.tube([(x, .16, 0), (x, .10, .05), (x, .015, .30)], .015, 6); m.tube([(x, .16, 0), (x, .10, -.05), (x, .015, -.30)], .015, 6)
    for z, d in ((.026, False), (-.026, True)): g = Mesh(); g.grid([[(x, y, z + math.copysign(.006 * math.sin(x * 9 + y * 5), z)) for x in spread(-1.03, 1.03, 14)] for y in spread(.42, .98, 4)], flip=d); p.imprime(g, f'lona_{i}', -1.03, 1.03, .42, .98, espejo=d, ang=180)
    return p.pon(m, 'gris', 'metal', 50)

def cono():
    p = Pieza('cono'); b = Mesh().box((0, .02, 0), (.40, .04, .40), .02); c, r = Mesh(), Mesh(); f = lambda y: lerp(.145, .028, (y - .04) / .70)
    for y0, y1, m in ((.04, .26, c), (.26, .40, r), (.40, .50, c), (.50, .60, r), (.60, .74, c)): m.lathe([(f(y0), y0), (f(y1), y1)], (0, 0, 0), 'y', 24)
    c.lathe([(.028, .74), (.020, .75), (.016, .70), (.0005, .70)], (0, 0, 0), 'y', 24); return p.pon(b, 'goma').pon(c, 'naranja').pon(r, 'blanco')

def bala():
    p = Pieza('bala'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=7, use_grid_fill=True); rg = random.Random(3); m = Mesh()
    for v in bm.verts:
        q = v.co; k = [abs(c) * 2 for c in q]; n = sum(1 for c in k if c > .99); f = 1 - .045 * (n >= 2) - .05 * (n == 3); ata = .02 * (math.exp(-((abs(q.x) - .22) / .05) ** 2)) * (max(k[1], k[2]) > .9)
        v.co = Vector((q.x * 1.05 * f, q.y * (.46 - ata * 2) * f, q.z * (.50 - ata * 2) * f)) + Vector([rg.gauss(0, .006) for _ in range(3)])
    bm.verts.index_update(); m.v = [(v.co.x, v.co.y + .235, v.co.z) for v in bm.verts]; caras = {'t': Mesh(), 'f': Mesh(), 'l': Mesh()}; bm.normal_update()
    for f in bm.faces: n = f.normal; k = 'l' if abs(n.x) > .7 else 't' if abs(n.y) > .7 else 'f'; caras[k].v = m.v; caras[k].f.append(tuple(v.index for v in f.verts))
    p.imprime(caras['t'], 'paja', -.53, .53, -.26, .26, ejes=(0, 2), ang=70).imprime(caras['f'], 'paja', -.53, .53, 0, .48, ang=70).imprime(caras['l'], 'paja', -.53, .53, 0, .48, ejes=(2, 1), ang=70); c = Mesh()
    for x in (-.23, .23): c.tube([(x, y + .235, z) for y, z in rounded([(-.222, -.242), (.222, -.242), (.222, .242), (-.222, .242)], .03, 3)], .005, 5, closed=True)
    h = Mesh()
    for i in range(70): a, b, z = rg.uniform(-.5, .5), rg.uniform(.02, .47), rg.choice((-.245, .245)); l = rg.uniform(.05, .13); t = rg.uniform(0, 6.28); q = Vector((a, b, z)); d = Vector((math.cos(t) * .8, math.sin(t) * .5, math.copysign(.6, z))) * l; s = Vector((0, .004, 0)); j = len(h.v); h.v += [tuple(q - s), tuple(q + s), tuple(q + d)]; h.f += [(j, j + 1, j + 2), (j + 2, j + 1, j)]
    return p.pon(c, 'naranja').pon(h, 'madera')

if __name__ == '__main__':
    sal = os.path.abspath(sys.argv[1]); cb.reset(); atlas(sal + '/atlas.webp')
    # el del otro tramo solo cambia el rótulo del arco: atlas(sal + '/atlas_canon.webp', 'CAÑÓN ROJO', '6,3'), atlas(sal + '/atlas_moguer.webp', 'MOGUER', '5,0')
    img = bpy.data.images.load(sal + '/atlas.webp')
    for n, me, ru in (('impreso', 0, .55), ('metal', .85, .42), ('tela', 0, .8)):
        m = cb.MATS[n] = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Metallic'].default_value = me; b.inputs['Roughness'].default_value = ru
        if os.environ.get('CON_TEXTURA'): t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; m.node_tree.links.new(t.outputs[0], b.inputs['Base Color'])
    tri = regular(3, .52, 1.62, 0, .06)
    P = [arco(), *(vela(n) for n in ('vela_roja', 'vela_azul', 'vela_naranja', 'vela_verde')), senal('flechas', rect(1.5, .75, 1.15), 'flechas', (-.75, .75, .775, 1.525), 1.60, (-.5, .5)), senal('flechas_d', rect(1.5, .75, 1.15), 'flechas', (-.75, .75, .775, 1.525), 1.60, (-.5, .5), True), senal('peligro', tri, 'peligro', (-.56, .56, 1.17, 2.29), 2.10),
         senal('limite', regular(28, .32, 1.72), 'limite', (-.32, .32, 1.40, 2.04), 2.02), *(senal(n, rect(.62, .62, 1.75), n, (-.31, .31, 1.44, 2.06), 2.02) for n in ('control_a', 'control_r', 'meta')), senal('aviso', rect(.50, .56, 1.0), 'aviso', (-.25, .25, .72, 1.28), 1.24), *(valla(i) for i in (1, 2, 3, 4)), cono(), bala()]
    obs = [p.hacer() for p in P]; exportar(obs, sal + '/circuito.glb'); print(round(os.path.getsize(sal + '/circuito.glb') / 1e6, 2), 'MB')
