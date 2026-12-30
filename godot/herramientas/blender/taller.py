"""Taller de rally: ruedas, interior de carreras, equipamiento, decoración y salida a GLB.
Se apoya en car_bodies.py (de Hacer coches), que esculpe la chapa. Coordenadas: +X izquierda, +Y arriba, +Z morro."""
import json, math, os, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import car_bodies as cb
from car_bodies import Mesh, Lamp, Car, curve, spread, rounded, circle, smooth, bump, lerp, clamp, strip, side_strip, wheel_trim, resample

FUENTE = next(f for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-BoldOblique.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'] if os.path.exists(f))
# papel: (color lineal, metal, rugosidad, barniz, alfa, luz)
ACABADOS = dict(glass=((.012, .016, .018), 0, .03, 0, .42, 0), gloss=((.012, .012, .013), 0, .22, .5, 1, 0), dark=((.006, .006, .007), 0, .7, 0, 1, 0),
    plastic=((.018, .018, .019), 0, .75, 0, 1, 0), textured=((.022, .022, .023), 0, .62, 0, 1, 0), carbon=((.016, .017, .019), .2, .3, .8, 1, 0),
    chrome=((.62, .63, .65), 1, .12, 0, 1, 0), darkchrome=((.16, .165, .18), 1, .25, 0, 1, 0), alu=((.42, .43, .44), .9, .42, 0, 1, 0),
    light=((.95, .97, 1.), 0, .15, 0, 1, 1.6), light_red=((.75, .008, .006), 0, .2, 0, 1, 1.0), amber=((1., .28, .02), 0, .2, 0, 1, .5), lens=((.75, .8, .85), 0, .03, 0, .14, 0),
    mirror=((.7, .73, .76), 1, .05, 0, 1, 0), rubber=((.016, .0155, .015), 0, .88, 0, 1, 0), leather=((.02, .02, .022), 0, .8, 0, 1, 0), dash=((.013, .013, .014), 0, .9, 0, 1, 0),
    panel_gap=((.004, .004, .004), 0, .9, 0, 1, 0), red=((.55, .012, .01), 0, .45, 0, 1, 0), reflector=((.8, .82, .85), 1, .12, 0, 1, 0), steel=((.3, .3, .31), .9, .4, 0, 1, 0),
    cage=((.6, .61, .62), 0, .45, 0, 1, 0), belt=((.5, .01, .012), 0, .8, 0, 1, 0), flap=((.5, .012, .01), 0, .6, 0, 1, 0), rim=((.75, .76, .78), .55, .3, .4, 1, 0), caliper=((.6, .02, .01), .2, .35, .3, 1, 0), plate=((.8, .8, .8), 0, .4, 0, 1, 0))
NOMBRE = {'light': 'faros', 'light_red': 'pilotos', 'amber': 'intermitentes', 'glass': 'cristal', 'paint': 'pintura'}


def recortar(ob, moldes, op='DIFFERENCE'):
    """Booleana que comprueba el resultado: si se lleva media chapa, prueba otro método."""
    area = lambda me: sum(p.area for p in me.polygons)
    for c in moldes:
        a0 = area(ob.data); mejor = None
        for solver, propio in (('EXACT', False), ('MANIFOLD', False), ('EXACT', True), ('FLOAT', False)):
            mod = ob.modifiers.new('b', 'BOOLEAN'); mod.operation, mod.object, mod.solver = op, c, solver
            if solver == 'EXACT': mod.use_self = propio
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); ob.modifiers.clear(); a = area(me)
            if op == 'DIFFERENCE' and .55 * a0 < a < 1.3 * a0 or op != 'DIFFERENCE' and 1e-4 < a < .8 * a0: mejor = me; break
        if mejor is None: print('   ¡recorte fallido!', op, round(a / a0, 2)); continue
        ob.data = mejor
    return ob
Car.boolean = staticmethod(recortar)


def preparar(colores):
    cb.reset()
    for r in ['cage', 'belt', 'flap', 'rim', 'caliper']: cb.MATS[r] = bpy.data.materials.new(r)
    cb.MATS['roof'] = cb.MATS['paint']
    for r, m in cb.MATS.items():
        if r in ('paint', 'roof'): continue
        c, me, ru, ba, al, luz = ACABADOS[r]
        c = colores.get(r, c); m.name = NOMBRE.get(r, r); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF'].inputs
        b['Metallic'].default_value = me; b['Roughness'].default_value = ru; b['Coat Weight'].default_value = ba; b['Alpha'].default_value = al
        b['Base Color'].default_value = (*c, 1)
        if luz: b['Emission Color'].default_value = (*c, 1); b['Emission Strength'].default_value = luz
        if al < 1: m.surface_render_method = 'BLENDED'
        else: m.use_backface_culling = r not in ('flap', 'dash', 'belt')


# ── Decoración: se dibuja en metros sobre cinco vistas y se proyecta en la chapa ─────────
class Vinilo:
    T = 2048
    def __init__(s, zf, zr, alto, medio, base):
        s.zf, s.zr, s.alto, s.medio = zf + .06, zr - .06, alto + .03, medio + .05
        s.k = s.T / (s.zf - s.zr); hl = s.alto * s.k; ht = 2 * s.medio * s.k; f = min(1.0, (s.T - 480) / (2 * hl + ht)); s.kv = s.k * f
        s.filas = {'L': 0, 'R': int(s.alto * s.kv), 'T': int(2 * s.alto * s.kv)}; s.y4 = int(2 * s.alto * s.kv + 2 * s.medio * s.kv); s.h4 = s.T - s.y4
        s.im = Image.new('RGB', (s.T, s.T), base); s.base = base
    def px(s, v, a, b):
        """v: L/R (z, y) · T (z, x) · F/B (x, y) → píxel"""
        if v == 'L': return ((s.zf - a) * s.k, s.filas['L'] + (s.alto - b) * s.kv)
        if v == 'R': return ((a - s.zr) * s.k, s.filas['R'] + (s.alto - b) * s.kv)
        if v == 'T': return ((s.zf - a) * s.k, s.filas['T'] + (b + s.medio) * s.kv)
        w = s.T / 2; x = (a if v == 'F' else -a); return ((0 if v == 'F' else w) + (x + s.medio) / (2 * s.medio) * w, s.y4 + (s.alto - b) / s.alto * s.h4)
    def caja(s, v):
        if v in 'LRT': y = s.filas[v]; return (0, y, s.T, y + int((2 * s.medio if v == 'T' else s.alto) * s.kv))
        return (0 if v == 'F' else s.T // 2, s.y4, s.T // 2 if v == 'F' else s.T, s.T)
    def poli(s, v, pts, color, espejo=False):
        for w in ('LR' if v == 'S' else v):
            cj = s.caja(w); capa = Image.new('L', (cj[2] - cj[0], cj[3] - cj[1]), 0); d = ImageDraw.Draw(capa)
            for q in ([pts, [(a, -b) for a, b in pts]] if espejo and w == 'T' else [pts, [(-a, b) for a, b in pts]] if espejo else [pts]):
                d.polygon([(x - cj[0], y - cj[1]) for x, y in (s.px(w, *p) for p in q)], fill=255)
            s.im.paste(color, cj[:2], capa)
    def texto(s, v, a, b, alto, t, color, giro=0, fondo=None, margen=.0, fuente=None):
        for w in ('LR' if v == 'S' else v):
            f = ImageFont.truetype(fuente or FUENTE, 200); x0, y0, x1, y1 = f.getbbox(t); m = int(200 * margen)
            g = Image.new('RGBA', (x1 - x0 + 2 * m, y1 - y0 + 2 * m), (*fondo, 255) if fondo else (*color, 0)); ImageDraw.Draw(g).text((m - x0, m - y0), t, font=f, fill=(*color, 255))
            ph = alto * (1 + 2 * margen * 200 / max(1, y1 - y0)); kx, ky = (s.k, s.kv) if w in 'LRT' else (s.T / 2 / (2 * s.medio), s.h4 / s.alto)
            an = ph * g.width / g.height
            if giro: g = g.rotate(giro, expand=True); an, ph = ph, an
            g = g.resize((max(1, int(an * kx)), max(1, int(ph * ky))), Image.LANCZOS); x, y = s.px(w, a, b); s.im.paste(g, (int(x - g.width / 2), int(y - g.height / 2)), g)
    def ensuciar(s, ejes, r, fuerza=1.0, color=(112, 86, 60), semilla=3):
        """Barro: sube desde los bajos y se abre detrás de cada rueda, con salpicaduras."""
        rng = np.random.default_rng(semilla); a = np.asarray(s.im).astype(np.float32)
        def ruido(h, w, e):
            n = np.zeros((h, w), np.float32)
            for q, p in ((e, .5), (e // 3, .3), (max(2, e // 10), .2)): n += p * np.asarray(Image.fromarray((rng.random((h // q + 2, w // q + 2)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255
            return n
        for v in 'LRFB':
            x0, y0, x1, y1 = s.caja(v); h, w = y1 - y0, x1 - x0
            Y = s.alto * (1 - (np.arange(h) + .5) / h)[:, None]; n = ruido(h, w, 90)
            k = np.clip((.50 - Y) / .36, 0, 1) ** 1.5 * .75
            if v in 'LR':
                u = (np.arange(w) + .5) / s.k; Z = (s.zf - u if v == 'L' else s.zr + u)[None, :]
                for e in ejes:
                    d = e - Z; k = np.maximum(k, np.where(d > 0, np.exp(-((d - r * 1.2) / .30) ** 2) * np.clip((1.0 - Y) / .6, 0, 1) ** 1.3 * .85, 0))
            gota = (ruido(h, w, 14) > .70) * np.clip((.95 - Y) / .6, 0, 1) * .5
            k = np.clip(np.maximum(k * (n * 1.7), gota) * fuerza, 0, .92)[..., None]
            a[y0:y1, x0:x1] = a[y0:y1, x0:x1] * (1 - k) + np.array(color, np.float32) * k
        x0, y0, x1, y1 = s.caja('T'); k = (.10 * fuerza * ruido(y1 - y0, x1 - x0, 120))[..., None]; a[y0:y1, x0:x1] = a[y0:y1, x0:x1] * (1 - k) + np.array((150, 125, 95), np.float32) * k
        s.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    def uv(s, p, n):
        x, y, z = p; ax, ay, az = abs(n[0]), n[1], abs(n[2])
        v = 'T' if ay > .62 and ay > ax * .8 else ('F' if n[2] > 0 else 'B') if az > .72 else ('L' if x > 0 else 'R')
        return v
    def material(s):
        ruta = os.path.join(bpy.app.tempdir, 'vinilo.png'); s.im.save(ruta); m = cb.MATS['paint']; m.name = 'pintura'; m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(ruta); t.image.name = 'vinilo'; nt.links.new(t.outputs[0], b.inputs['Base Color'])
        b.inputs['Metallic'].default_value = .12; b.inputs['Roughness'].default_value = .34; b.inputs['Coat Weight'].default_value = 1; b.inputs['Coat Roughness'].default_value = .06; m.use_backface_culling = True


# ── Ruedas ───────────────────────────────────────────────────────────────────────────────
def rueda(radio, ancho, llanta, tacos=True, estilo='multi', nombre='Rueda'):
    """Rueda centrada en el origen, cara vista hacia +X."""
    g, b, d = Mesh(), Mesh(), Mesh(); w = ancho / 2; h = radio - llanta; c = (0, 0, 0)
    R = radio - (.012 if tacos else 0)
    g.lathe([(llanta - .012, -w * .80), (llanta + .004, -w * .92), (llanta + h * .45, -w * 1.03), (R - .028, -w * .97), (R - .006, -w * .84), (R, -w * .5), (R, w * .5), (R - .006, w * .84), (R - .028, w * .97), (llanta + h * .45, w * 1.03), (llanta + .004, w * .92), (llanta - .012, w * .80)], c, 'x', 44)
    g.lathe([(llanta + h * .62, w * 1.012), (llanta + h * .60, w * 1.045), (llanta + h * .52, w * 1.045), (llanta + h * .50, w * 1.02)], c, 'x', 44)
    if tacos:   # tacos de tierra, alternos
        n = max(26, int(2 * math.pi * radio / .075))
        for i in range(n):
            a = 2 * math.pi * i / n
            for j, (x, l, dx) in enumerate(((-w * .74, w * .42, 0), (-w * .24, w * .40, .5), (w * .24, w * .40, 0), (w * .74, w * .42, .5))):
                t = a + dx * 2 * math.pi / n; taco(g, x, t, l, 2 * math.pi / n * .60, R - .004, radio)
    rl = llanta
    b.lathe([(rl - .016, -w * .86), (rl + .004, -w * .88), (rl + .006, -w * .82), (rl - .022, -w * .70), (rl - .034, -w * .2), (rl - .030, w * .5), (rl - .014, w * .72), (rl + .005, w * .82), (rl + .010, w * .90), (rl - .002, w * .93), (rl - .016, w * .86), (rl - .034, w * .55), (rl - .046, w * .1), (rl - .04, -w * .7)], c, 'x', 40)
    cara, buje = w * .60, w * .36
    def radio_(a, r0, r1, a0, a1, x0, x1, gr=.022):
        m = Mesh(); L = r1 - r0; rows = []
        for t in (0, .35, .7, 1):
            r = r0 + L * t; an = lerp(a0, a1, t) / 2; x = lerp(x0, x1, t ** .8) - .010 * math.sin(math.pi * t)
            rows.append([(x - gr, r, -an), (x - .004, r, -an), (x, r, -an * .7), (x, r, an * .7), (x - .004, r, an), (x - gr, r, an)])
        m.grid(rows, flip=True)
        s, k = math.sin(a), math.cos(a); base = len(b.v)
        b.v += [(x, y * k - z * s, y * s + z * k) for x, y, z in m.v]; b.f += [tuple(base + i for i in f) for f in m.f]
    pares = {'multi': (8, 1), '5': (5, 0), 'y': (6, 1), '10': (10, 0), 'mini': (8, 0)}
    if estilo == 'acero':
        b.lathe([(rl - .03, w * .3), (rl * .80, w * .42), (rl * .62, w * .30), (rl * .42, w * .46), (rl * .20, w * .42), (.0005, w * .42)], c, 'x', 40)
        for i in range(12): a = 2 * math.pi * i / 12; d.lathe([(rl * .055, .001), (.0005, .001)], (w * .345, math.cos(a) * rl * .70, math.sin(a) * rl * .70), 'x', 12)
    else:
        n, doble = pares[estilo]
        for i in range(n):
            a = 2 * math.pi * i / n; an = {'multi': .020, 'y': .024, '5': .062, '10': .026, 'mini': .040}[estilo]
            if doble:
                e = .17 if estilo == 'multi' else .22
                for sg in (-1, 1): radio_(a + sg * e * .55, rl * .20, rl - .020, an * 1.2, an, buje + .012, cara)
            else: radio_(a, rl * .20, rl - .020, an * 1.25, an, buje + .012, cara)
        b.lathe([(rl * .30, buje - .035), (rl * .30, buje + .002), (rl * .24, buje + .014), (rl * .13, buje + .014), (rl * .12, buje - .004), (.0005, buje - .004)], c, 'x', 32)
    t5 = Mesh()
    for i in range(5): a = 2 * math.pi * i / 5 + .3; t5.lathe([(.0115, buje - .01), (.0115, buje + .020), (.008, buje + .026), (.0005, buje + .026)], (0, math.cos(a) * rl * .185, math.sin(a) * rl * .185), 'x', 6)
    disco = Mesh().lathe([(rl * .76, -.012), (rl * .76, .012), (rl * .40, .012), (rl * .38, .03), (.0005, .03)], (-w * .22, 0, 0), 'x', 40)
    disco.lathe([(rl * .38, -.012), (rl * .76, -.012)], (-w * .22, 0, 0), 'x', 40)
    return [(g, 'rubber', 32), (b, 'rim', 35), (d, 'dark', 40), (t5, 'steel', 30), (disco, 'steel', 30)]


def taco(g, x, t, l, da, r0, r1):
    b = len(g.v); an = da / 2
    for r, e in ((r0, 1.0), (r1, .84)):
        for sx, sa in ((-1, -1), (1, -1), (1, 1), (-1, 1)): a = t + sa * an * e; g.v.append((x + sx * l / 2 * e, math.cos(a) * r, math.sin(a) * r))
    g.f += [(b + 7, b + 6, b + 5, b + 4)] + [(b + i, b + 4 + i, b + 4 + (i + 1) % 4, b + (i + 1) % 4) for i in range(4)]


def objeto(nombre, m, papel, ang=38):
    me = bpy.data.meshes.new(nombre); me.from_pydata([cb.to_blender(p) for p in m.v], [], m.f); me.validate()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(ang)); o = bpy.data.objects.new(nombre, me); bpy.context.scene.collection.objects.link(o); me.materials.append(cb.MATS[papel]); return o


# ── Interior y equipo de carreras ────────────────────────────────────────────────────────
def interior(car, volante=(.36, .80, .28), asientos=True, zt=-.40, jaula=True, color_asiento='leather'):
    S, C = car.S, car.S['cab']; suelo = S['floor']; s, cin, tb, vol, sal = (Mesh() for _ in range(5)); belt, peak = S['belt'], S['peak']
    vx, vy, vz = volante
    for x in (-abs(vx), abs(vx)):     # baquets
        y0 = max(suelo + .04, vy - .56); z = vz - .56; ini = len(s.v), len(cin.v)
        s.box((x, y0, z + .02), (.44, .10, .46), .04); s.box((x - .215, y0 + .09, z), (.05, .20, .44), .022); s.box((x + .215, y0 + .09, z), (.05, .20, .44), .022)
        s.box((x, y0 + .32, z - .27), (.44, .60, .10), .045, rot=(-.20, 0, 0)); s.box((x, y0 + .70, z - .345), (.27, .24, .09), .04, rot=(-.20, 0, 0))
        for q in (-1, 1): s.box((x + q * .225, y0 + .42, z - .22), (.05, .32, .17), .022, rot=(-.20, 0, 0)); s.box((x + q * .155, y0 + .70, z - .29), (.045, .20, .16), .02, rot=(-.20, 0, 0)); cin.box((x + q * .085, y0 + .36, z - .205), (.05, .50, .012), .002, rot=(-.20, 0, 0))
        k = min(1, (peak - .10 - y0) / .90)      # con techo bajo, asiento más corto
        for m_, i_ in ((s, ini[0]), (cin, ini[1])): m_.v[i_:] = [(a, y0 + (b - y0) * k if b > y0 else b, c) for a, b, c in m_.v[i_:]]
    zp = C['zb'][1]; tb.box((0, vy + .02, min(vz + .30, zp - .16)), (C['wb'](vz) * 1.86, .17, .30), .06); tb.box((vx, vy + .115, vz + .20), (.30, .09, .16), .035)
    tb.box((0, suelo + .22, vz - .10), (.22, .34, .70), .04); sal.tube([(vx * .30, suelo + .38, vz - .08), (vx * .30, vy + .02, vz + .0)], .011, 8); sal.tube([(vx * .30, vy + .02, vz + .0), (vx * .30, vy + .07, vz + .0)], .02, 10)
    z0, wv = vz + .30, C['wb'](vz); tb.box((0, belt - .060, (z0 + zp + .10) / 2), (C['wb'](zp - .1) * 1.93, .03, max(.12, zp + .10 - z0)), .004)      # repisa hasta el capó y paneles de puerta
    bajo = lambda x, z: (car.hit('+y', x, z) or Vector((0, belt, 0))).y - .010      # justo bajo la chapa
    zi, zf_ = C['zb'][0] + .12, zp - .02
    for sg in (-1, 1): tb.grid([[(sg * (C['wb'](z) - .030), y, z) for z in spread(zi, zf_, 8)] for y in (suelo + .05, belt - .02)]); tb.grid([[(sg * (C['wb'](z) - .030), belt - .06, z) for z in spread(zi, zf_, 8)], [(sg * (C['wb'](z) + .035), bajo(C['wb'](z) + .035, z), z) for z in spread(zi, zf_, 8)]])
    xs = spread(-C['wb'](zp - .1) * .98, C['wb'](zp - .1) * .98, 14); tb.grid([[(x, belt - .07, zp - .14) for x in xs], [(x, bajo(abs(x), zp + .07), zp + .07) for x in xs]])
    n = 28; r = .165; eje = Vector((0, .36, -.93)).normalized(); u = Vector((1, 0, 0)); v = eje.cross(u); c = Vector(volante)
    vol.tube([c + u * (r * math.cos(2 * math.pi * k / n)) + v * (r * math.sin(2 * math.pi * k / n)) for k in range(n)], .0155, 8, closed=True)
    for a in (0, math.pi, -math.pi / 2, math.pi / 2)[:3]: vol.tube([c, c + (u * math.cos(a) + v * math.sin(a) * (1 if v.y < 0 else -1)) * r], .011, 6)
    vol.tube([c, c - eje * .22], .022, 8)
    car.add('asientos', s, color_asiento, angle=45); car.add('arneses', cin, 'belt'); car.add('salpicadero', tb, 'dash', angle=45); car.add('volante', vol, 'leather', angle=60); car.add('palanca', sal, 'steel', angle=60)
    if jaula:
        j = Mesh(); w = lambda h, z: car.cab_fn(1, (h + .14) / 1.14, z)
        def pt(Z, h, dx=.055, dy=.04): p = w(h, Z); return (p.x - dx, min(p.y, peak) - (dy if h > .8 else 0), p.z)
        za = .93; zm = clamp((vz - .92 - (C['zb'][0] + C['zb'][1]) / 2) / ((C['zb'][1] - C['zb'][0]) / 2), -.75, .2)
        a0, a1 = pt(za, .05), pt(za - .02, .90); m0, m1 = pt(zm, .05), pt(zm, .90)
        for sg in (-1, 1):
            f = lambda p: (p[0] * sg, p[1], p[2])
            j.tube([f((a0[0], suelo + .1, a0[2] - .05)), f(a0), f(a1), f(m1)], .020, 8); j.tube([f((m0[0], suelo, m0[2])), f(m0), f(m1)], .021, 8)
            zb = C['zb'][0] + .25; j.tube([f(m1), f((m1[0] * .92, max(belt - .10, suelo + .2), max(zb, m1[2] - 1.0)))], .019, 8)
            j.tube([f((m0[0], suelo + .15, m0[2])), f((a0[0], belt - .20, a0[2] - .30))], .017, 8); j.tube([f((m0[0], belt - .20, m0[2])), f((a0[0], suelo + .15, a0[2] - .30))], .017, 8)
        j.tube([m1, (-m1[0], m1[1], m1[2])], .021, 8); j.tube([a1, (-a1[0], a1[1], a1[2])], .018, 8)
        j.tube([m1, (-m0[0], m0[1], m0[2])], .018, 8); j.tube([(-m1[0], m1[1], m1[2]), m0], .018, 8); j.tube([m1, (-a1[0], a1[1], a1[2])], .016, 8); j.tube([(-m1[0], m1[1], m1[2]), a1], .016, 8)
        car.add('jaula', j, 'cage', angle=60)


def faro_redondo(car, x, y, z, r, aro='gloss', fondo=.09, sg=1, tapa=False, tag='extra'):
    """Faro auxiliar: carcasa, parábola, bombilla y cristal."""
    q = car.kit; c = (x, y, z)
    q['carcasa'].lathe([(.0005, -fondo), (r * .45, -fondo * .96), (r * .9, -fondo * .45), (r * 1.06, -.01), (r * 1.08, .012), (r * .98, .016), (r * .95, .002)], c, 'z', 28, sg)
    q['parabola'].lathe([(r * .96, .004), (r * .72, -.030), (r * .42, -.048), (.0005, -.054)], c, 'z', 28, sg); q['bombilla'].lathe([(r * .26, -.045), (r * .24, -.022), (.0005, -.016)], c, 'z', 14, sg)
    q['cristal'].lathe([(r * .96, .010), (r * .7, .020), (r * .35, .026), (.0005, .028)], c, 'z', 28, sg)


def cuerno(m, a, b, r=.010): m.tube([a, b], r, 6)


def pod_faros(car, xs, y, z, r=.092, barra=None, aro='gloss', apoyos=True):
    car.kit = dict(carcasa=Mesh(), parabola=Mesh(), bombilla=Mesh(), cristal=Mesh())
    for x in xs: faro_redondo(car, x, y, z, r)
    k = car.kit; car.add('aux_carcasa', k['carcasa'], aro, angle=50); car.add('aux_parabola', k['parabola'], 'reflector', angle=60); car.add('aux_luz', k['bombilla'], 'light', angle=60); car.add('aux_cristal', k['cristal'], 'lens')
    b = Mesh(); xm = max(abs(x) for x in xs) + r * .6
    yb = y - r * .98; b.tube([(-xm, yb, z - .04), (xm, yb, z - .04)], .013, 8)
    if apoyos:
        for x in (-xm * .55, xm * .55):
            p = car.hit('+y', x, z - .22) or car.hit('+z', x, yb - .02)
            if p: b.tube([(x, yb, z - .04), (p.x, p.y - .01, p.z)], .011, 6)
    car.add('aux_barra', b, 'textured', angle=60)


def toma_techo(car, z=-.02, w=.40, h=.085, l=.44, x=0):
    m, b = Mesh(), Mesh(); C = car.S['cab']; rows = []
    y = lambda zz: car.cab_fn(.05, 1, clamp((zz - C['zt'][0]) / (C['zt'][1] - C['zt'][0]) * 2 - 1, -.95, .95)).y
    for t in (0, .12, .45, .8, 1):
        zz = z - l * t; hh = h * (1 - smooth(t, .3, 1) * .93); ww = w / 2 * (1 - .28 * t); yy = y(zz) - .008
        rows.append([(x + ww * a, yy + hh * b_, zz) for a, b_ in ((1.06, 0), (1.0, .55), (.90, .92), (.72, 1.03), (0, 1.08), (-.72, 1.03), (-.90, .92), (-1.0, .55), (-1.06, 0))])
    m.grid(rows, flip=False); f = rows[0]; b.v += [(p[0] * .93 if x == 0 else p[0], y(z) + (p[1] - y(z)) * .86, p[2] - .012) for p in f]; b.f.append(tuple(range(len(f)))[::-1]); rm = Mesh().tube(f, .008, 6)
    car.add('toma_techo', m, 'paint', angle=50); car.add('toma_boca', b, 'dark'); car.add('toma_borde', rm, 'carbon', angle=60)


def perfil_ala(cuerda, grueso, comba=.04, n=9):
    a = [(-cuerda * t, grueso * 1.6 * (math.sqrt(t) * (1 - t)) + comba * t * t) for t in spread(0, 1, n)]; b = [(-cuerda * t, -grueso * .7 * (math.sqrt(t) * (1 - t)) + comba * t * t) for t in spread(1, 0, n)][1:-1]
    return a + b


def orientar(m):
    """Todas las caras hacia fuera (piezas cerradas)."""
    bm = bmesh.new(); vs = [bm.verts.new(v) for v in m.v]
    for f in m.f:
        try: bm.faces.new([vs[i] for i in f])
        except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.verts.index_update(); o = Mesh(); o.v = [tuple(v.co) for v in bm.verts]; o.f = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free(); return o


def ala(car, z, y, medio, cuerda=.26, comba=.05, papel='paint', deriva=None, soportes=(.42,), base=None, segundo=None, inclina=0.0, caida=0.0):
    m, d, s = Mesh(), Mesh(), Mesh()
    for (zz, yy, cu, me) in [(z, y, cuerda, medio)] + ([segundo] if segundo else []):
        p = perfil_ala(cu, .030, comba); rows = [[(x, yy + b + a * -inclina - caida * (abs(x) / me) ** 2, zz + a) for a, b in p] for x in spread(-me, me, 12)]
        m.grid(rows, closed=True, flip=False); k = len(m.v); n = len(p); m.v += rows[0] + rows[-1]; m.f += [tuple(range(k, k + n)), tuple(range(k + 2 * n - 1, k + n - 1, -1))]
    if deriva:
        h0, h1, l = deriva
        for sg in (-1, 1): d.box((sg * (medio + .006), y + (h0 + h1) / 2 - caida, z - l / 2 + .02), (.012, h1 - h0, l), .005)
    for x in soportes:
        for sg in (-1, 1):
            yb = base if base is not None else (car.hit('+y', x, z - cuerda * .4) or car.hit('+y', x, z - cuerda * .4, part='upper')).y
            s.box((sg * x, (y + yb) / 2, z - cuerda * .42), (.012, y - yb + .03, cuerda * .55), .004)
    m = orientar(m); car.add('ala', m, papel, angle=40); 
    if deriva: car.add('ala_derivas', d, 'carbon' if papel == 'paint' else papel, angle=40)
    if soportes: car.add('ala_soportes', s, 'carbon', angle=40)


def faldillas(car, ejes_x, r, papel='flap', alto=.30, ancho=.26, sep=.05):
    m = Mesh(); S = car.S
    for az in (S['af'], S['ar']): m.box((ejes_x - .02, r * .30 + alto / 2, az - S['arch'] - sep), (ancho, alto, .008), .002, rot=(.10, 0, 0))
    car.add('faldillas', m, papel, mirror=True)


def bajos(car, y=.20, ancho=1.25, fondo='alu'):
    S = car.S; m, u = Mesh(), Mesh(); zf, zr = S['zf'], S['zr']; m.box((0, y - .005, zf - .52), (ancho * .78, .010, .75), .003, rot=(-.10, 0, 0)); u.box((0, y + .045, 0), (ancho, .05, zf - zr - 1.0), .02); u.box((0, y + .10, zr + .5), (ancho * .8, .05, .7), .02)
    car.add('cubrecarter', m, fondo, angle=40); car.add('bajos', u, 'dark', angle=40)


def ganchos(car, y_f, y_r, x=.42):
    m = Mesh()
    for ax, y, sg in (('+z', y_f, 1), ('-z', y_r, -1)):
        q = car.hit(ax, x, y, 0); q = q or Vector((x, y, car.S['zf' if sg > 0 else 'zr'])); m.tube([(x + .030 * math.cos(a), y, q.z + sg * (.030 + .036 * math.sin(a))) for a in [2 * math.pi * k / 16 for k in range(16)]], .0085, 6, closed=True)
    car.add('ganchos', m, 'red', angle=60)


def antenas(car, puntos):
    m = Mesh()
    for x, z, h in puntos:
        p = car.hit('+y', x, z, 0, 'upper') or car.hit('+y', x, z); m.tube([(x, p.y - .01, z), (x, p.y + .02, z)], .014, 8); m.tube([(x, p.y + .015, z), (x, p.y + h * .6, z - h * .16), (x, p.y + h, z - h * .34)], .0022, 5)
    car.add('antenas', m, 'textured', angle=60)


def rejilla(car, eje, poly, ys, x1, papel='gloss', r=.0035, off=-.02, malla=True, part='lower'):
    """Rejilla de rombos dentro de un hueco."""
    m = Mesh(); x0 = min(p[0] for p in poly); xm = max(p[0] for p in poly); y0 = min(p[1] for p in poly); y1 = max(p[1] for p in poly); paso = .038; h = y1 - y0
    for sg in (-1, 1):
        x = x0 - h
        while x < xm + h:
            pts = [(x + (sg > 0) * 0 + (t if sg > 0 else h - t), y0 + t) for t in np.linspace(0, h, 12)]; run = []
            for p in pts + [(99, 99)]:
                if cb.inside(p, poly) or (x0 < 1e-3 and p[0] >= -.001 and cb.inside((max(p[0], .002), p[1]), poly)): run.append(p)
                elif run:
                    if len(run) > 1: strip(car, m, eje, run, r, off, step=.08, seg=4)
                    run = []
            x += paso
    return m


# ── Salida ───────────────────────────────────────────────────────────────────────────────
def oclusion(objs, rayos=20, largo=.55):
    """Sombra de contacto por vértice: rincones, juntas, interior y pasos de rueda quedan más oscuros."""
    dg = bpy.context.evaluated_depsgraph_get(); V, F = [], []
    for o in objs:
        if o.data.materials[0].name in ('cristal', 'lens'): continue
        b = len(V); V += [tuple(o.matrix_world @ v.co) for v in o.data.vertices]; F += [tuple(b + i for i in p.vertices) for p in o.data.polygons]
    tree = BVHTree.FromPolygons(V, F); rnd = random.Random(1); dirs = []
    for i in range(rayos):
        z = 1 - (i + .5) / rayos; a = i * 2.39996; r = math.sqrt(1 - z * z); dirs.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(z))).normalized())
    for o in objs:
        me = o.data; col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); cache = {}; luz = me.materials[0].name in ('faros', 'pilotos', 'intermitentes', 'cristal', 'lens'); N = len(me.loops)
        nn_ = np.empty(N * 3, np.float32); me.corner_normals.foreach_get('vector', nn_); nn_ = nn_.reshape(-1, 3).tolist(); vi_ = np.empty(N, np.int32); me.loops.foreach_get('vertex_index', vi_); vi_ = vi_.tolist(); sal = [1.0] * (4 * N)
        if luz: col.data.foreach_set('color', sal); continue
        for li in range(N):
            n = nn_[li]; vi = vi_[li]; k = (vi, round(n[0], 1), round(n[1], 1), round(n[2], 1))
            if k not in cache:
                p = o.matrix_world @ me.vertices[vi].co; nn = Vector(n); q = nn.to_track_quat('Z', 'Y'); s = 0; o0 = p + nn * .006
                for d in dirs:
                    h = tree.ray_cast(o0, q @ d, largo)
                    if h[0] is not None: s += 1 - (h[3] / largo) ** .7
                cache[k] = max(.10, 1 - s / rayos * 1.15)
            c = cache[k]; sal[4 * li:4 * li + 3] = (c, c, c)
        col.data.foreach_set('color', sal)


def uv_vinilo(objs, vin):
    for o in objs:
        me = o.data
        if me.materials[0] != cb.MATS['paint']: continue
        uv = me.uv_layers.new(name='UVMap')
        for p in me.polygons:
            n = p.normal; c = p.center; v = vin.uv((c.x, c.z, -c.y), (n.x, n.z, -n.y))
            for li in p.loop_indices:
                q = me.vertices[me.loops[li].vertex_index].co; x, y, z = q.x, q.z, -q.y
                a = vin.px(v, *((z, y) if v in 'LR' else (z, x) if v == 'T' else (x, y))); cj = vin.caja(v); u, w = clamp(a[0], cj[0] + 1, cj[2] - 1), clamp(a[1], cj[1] + 1, cj[3] - 1)
                uv.data[li].uv = (u / vin.T, 1 - w / vin.T)


def unir(objs, nombre):
    por = {}
    for o in objs: por.setdefault(o.data.materials[0].name, []).append(o)
    fin = []
    for mat, l in por.items():
        with bpy.context.temp_override(active_object=l[0], selected_objects=l, selected_editable_objects=l): bpy.ops.object.join() if len(l) > 1 else None
        l[0].name = nombre + '_' + mat; l[0].parent = None; fin.append(l[0])
    return fin


def exportar(objs, ruta):
    for o in bpy.data.objects: o.select_set(o in objs)
    bpy.ops.export_scene.gltf(filepath=ruta, export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_morph=False, export_extras=False, export_image_format='WEBP', export_image_quality=86, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True)
    return sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)


def terminar(car, vin, R, salida, volante):
    """R: ruedas = lista de dict(id, x, z, r, ancho, llanta, estilo, tacos)."""
    os.makedirs(salida, exist_ok=True); vin.material(); objs = list(car.objs); hechas = {}; pinzas = []
    for o in objs: o.parent = None
    for o in [o for o in objs if o.name.endswith('_roof_frame')]:      # forro interior de la cabina
        me = o.data.copy(); bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
        for v in bm.verts: v.co -= v.normal * .010
        bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.clear(); me.materials.append(cb.MATS['dash']); me.normals_split_custom_set([(0, 0, 0)] * len(me.loops)); f = bpy.data.objects.new('forro', me); bpy.context.scene.collection.objects.link(f); objs.append(f)
    uv_vinilo(objs, vin); bpy.context.view_layer.update(); med = []
    for q in R:
        clave = (q['r'], q['ancho'], q['llanta'], q['estilo'], q['x'] > 0); med.append(dict(id=q['id'], x=q['x'], y=q['r'], z=q['z'], caida=0, malla=None))
        if clave not in hechas:
            nom = 'rueda_' + q['id'].lower(); partes = []
            for m, papel, ang in rueda(q['r'], q['ancho'], q['llanta'], q['tacos'], q['estilo']):
                if not m.v: continue
                if q['x'] < 0: m.v = [(-x, y, z) for x, y, z in m.v]; m.f = [f[::-1] for f in m.f]
                partes.append(objeto('w', m, papel, ang))
            bpy.context.view_layer.update(); oclusion(partes, 12, .12); t = exportar(unir(partes, 'Rueda'), f'{salida}/{nom}.glb')
            for o in partes:
                try: bpy.data.objects.remove(o)
                except ReferenceError: pass
            hechas[clave] = nom; print('  ', nom, t, 'tris')
        med[-1]['malla'] = hechas[clave]
        p = Mesh(); rl = q['llanta']; sg = 1 if q['x'] > 0 else -1; xd = -q['ancho'] / 2 * .22 * sg
        for a in np.linspace(-.42, .42, 5): p.box((xd, math.cos(a + 1.57 * 0) * 0 + math.sin(a) * rl * .64, -math.cos(a) * rl * .64), (.085, rl * .20, rl * .26), .012, rot=(-a, 0, 0))
        o = objeto('Pinza_' + q['id'], p, 'caliper', 40); pinzas.append((o, q))
    ocultas = [o for o in bpy.data.objects if o.type == 'MESH' and o not in objs and o not in [p[0] for p in pinzas]]
    for o in ocultas: bpy.data.objects.remove(o)
    oclusion(objs); oclusion([p[0] for p in pinzas], 6, .05)
    pts = np.array([(v.co.x, v.co.z, -v.co.y) for o in objs for v in o.data.vertices]); perfil = []
    for z in np.arange(pts[:, 2].min(), pts[:, 2].max(), .1):
        s = pts[(abs(pts[:, 2] - z) < .10) & (abs(pts[:, 0]) < .55)]; perfil.append([round(float(z), 3), round(float(s[:, 1].max()) if len(s) else 0, 3)])
    S = car.S; C = S['cab']; r3 = lambda v: [round(float(x), 3) for x in v]
    fin = unir(objs, 'Chasis')
    for o, q in pinzas: o.location = cb.to_blender((q['x'], q['r'], q['z'])); fin.append(o)
    t = exportar(fin, f'{salida}/carroceria.glb')
    json.dump(dict(ruedas=med, min=r3(pts.min(0)), max=r3(pts.max(0)), cintura=S['belt'], techo=S['peak'], ancho=round(2 * max(S['plan'](z) for z in (0, S['af'], S['ar'])), 3), cabina=[C['zb'][0], C['zb'][1]], volante=list(volante) if volante else None, perfil=perfil), open(f'{salida}/medidas.json', 'w'))
    print(car.key, t, 'tris', len(fin), 'mallas', round(os.path.getsize(f'{salida}/carroceria.glb') / 1e6, 2), 'MB')
