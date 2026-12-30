"""Los coches de rally. Uso: python coches_rally.py <carpeta de salida> [id…]   (python con el módulo bpy)"""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from taller import *
BL, NE, RO, AM, AZ = (244, 245, 243), (14, 15, 17), (196, 22, 24), (255, 200, 20), (16, 62, 168)

def dorsal(v, n, z, y, zt=None, zc=None, h=.40, fondo=BL, tinta=NE, arriba=(255, 200, 20)):
    """Placa de la puerta con el número, y números en techo y capó."""
    w = h * 1.10; v.poli('S', [(z - w / 2, y - h / 2), (z + w / 2, y - h / 2), (z + w / 2, y + h / 2), (z - w / 2, y + h / 2)], fondo); v.poli('S', [(z - w / 2, y + h * .30), (z + w / 2, y + h * .30), (z + w / 2, y + h / 2), (z - w / 2, y + h / 2)], arriba)
    v.texto('S', z, y + h * .40, h * .085, 'RALLY DEL PINSAPAR', NE); v.texto('S', z, y - h * .10, h * .50, n, tinta)
    if zt is not None: v.poli('T', [(zt - .24, -.24), (zt + .24, -.24), (zt + .24, .24), (zt - .24, .24)], fondo); v.texto('T', zt, 0, .30, n, tinta, giro=90)
    if zc is not None: v.texto('T', zc, -.0, .18, n, fondo, giro=90)

def ruedas(af, ar, x, r, ancho, llanta, estilo='multi', tacos=True, xt=None):
    return [dict(id=i, x=s * (x if i[0] == 'F' else (xt or x)), z=af if i[0] == 'F' else ar, r=r, ancho=ancho, llanta=llanta, estilo=estilo, tacos=tacos) for i, s in (('FL', 1), ('FR', -1), ('RL', 1), ('RR', -1))]


def rally_wrc(sal):
    preparar(dict(rim=(.9, .9, .9), flap=(.55, .01, .01)))
    S = dict(zf=2.03, zr=-1.98, af=1.30, ar=-1.30, r=.335, arch=.392, belt=.925, peak=1.385, floor=.30, low=.07, rx=.13, rxf=.36, rxr=.30, ry=.14, rzf=.24, rzr=.14, flare=.060, flare_w=.17,
        plan=curve((-1.98, .82), (-1.45, .885), (-1.1, .885), (-.45, .845), (.45, .845), (1.25, .885), (1.6, .87), (2.03, .80)),
        shoulder=curve((-1.98, .985), (-1.3, .985), (-.6, .945), (.6, .905), (1.25, .865), (1.7, .79), (2.03, .705)), center=curve((-1.98, .99), (.6, .975), (1.0, .945), (1.4, .885), (1.75, .815), (2.03, .735)),
        sill=curve((-1.98, .33), (-1.6, .25), (-.8, .19), (1., .19), (1.7, .20), (2.03, .23)), nose=curve((0, .01), (.14, .03), (.38, .03), (.60, .01), (.82, -.05), (1, -.13)), tail=curve((0, -.06), (.2, .005), (.42, .03), (.58, .0), (.8, -.02), (1, -.03)),
        sweepf=.25, sweepr=.15, top_add=lambda x, z: .016 * smooth(z, .8, 1.2) * (math.exp(-abs(x - .60) / .05) - .4 * bump(x, .28, .2)),
        cab=dict(zb=(-1.86, .84), zt=(-1.50, .10), wb=curve((-1.86, .72), (-1.2, .785), (.3, .795), (.84, .755)), wt=.60, roof=curve((-1.7, 1.32), (-.9, 1.375), (-.25, 1.387), (.3, 1.35)), rx=.20, ry=.17, rz=.13, crown=.045, sweepf=.17, sweepr=.09, bow_f=.08, bow_r=.05))
    b = curve((0, -.03), (.12, .0), (.28, -.022), (.40, -.014), (.60, .006), (.72, .014), (.80, .004), (1, -.03))
    S['side'] = lambda Y, z: b(Y) + .015 * math.exp(-abs(Y - (.72 + .03 * z)) / .03) * smooth(1.9 - abs(z), 0, .6) - .022 * bump(Y, .32, .12) * bump(z, 0, .8)
    S['ys'] = spread(0, .55, 13) + spread(.58, .86, 13) + spread(.89, 1, 4); S['stations'] = lambda: cb.stations(S); car = Car('wrc', 'wrc', S)
    faro = Lamp().add('+z', rounded([(.44, .655), (.50, .575), (.74, .60), (.835, .70), (.80, .725), (.60, .70)], [.02, .03, .04, .02, .02, .05]), .085)
    parr = Lamp().add('+z', rounded([(0, .655), (0, .585), (.40, .585), (.385, .655)], [0, 0, .02, .02]), .06, False)
    pb = rounded([(0, .53), (0, .285), (.46, .285), (.50, .42), (.42, .53)], [0, 0, .04, .05, .04]); boca = Lamp().add('+z', pb, .09, False)
    tom = Lamp().add('+z', rounded([(.57, .30), (.74, .32), (.80, .47), (.62, .51)], .03), .08, False)
    pil = Lamp().add('-z', rounded([(.46, .87), (.78, .885), (.81, .72), (.70, .69), (.62, .79), (.46, .80)], .02), .055)
    L = (faro, parr, boca, tom, pil)
    lado = [([(-.24, .07), (.92, .06), (.60, .89), (-.24, .90)], [.05, .02, .08, .05]), ([(-.82, .22), (-.31, .07), (-.31, .90), (-.72, .86)], [.05, .05, .05, .09])]
    car.build_shell(lado, ([(0, .06), (.88, .06), (.90, .92), (0, .92)], .05), ([(0, .16), (.80, .18), (.80, .84), (0, .84)], .06), [h for l in L for h in l.holes()])
    faro.build(car, 'faro', rim='gloss'); pil.build(car, 'tail'); parr.build(car, 'parrilla'); boca.build(car, 'boca'); tom.build(car, 'toma')
    led, aro, rojo, reja = Mesh(), Mesh(), Mesh(), rejilla(car, '+z', pb, 0, 0)
    strip(car, led, '+z', [(.465, .655), (.60, .685), (.80, .712)], .007, -.012); [car.lamp_projector(aro, None, led, '+z', x, y, .034, -.045) for x, y in ((.575, .632), (.685, .655))]
    for y in (.602, .620, .638): strip(car, reja, '+z', [(0, y), (.385, y)], .003, -.016)
    strip(car, rojo, '-z', [(.48, .845), (.765, .858), (.785, .735)], .013, -.016)
    car.add('led', led, 'light', mirror=True, angle=60); car.add('aros', aro, 'darkchrome', mirror=True, angle=60); car.add('rejas', reja, 'gloss', mirror=True, angle=60); car.add('led_t', rojo, 'light_red', mirror=True, angle=60)
    # aerodinámica
    lip, dif = Mesh(), Mesh(); strip(car, lip, '+z', [(0, .225), (.60, .228), (.76, .26)], .016, .035, ry=.055); car.add('labio', lip, 'carbon', mirror=True, angle=60)
    can = Mesh()
    for y, l in ((.40, .20), (.53, .17)):
        p = [car.hit('+x', z, y + (1.95 - z) * .16, 0) for z in np.linspace(1.93, 1.93 - l, 5)]; p = [q for q in p if q]
        can.grid([[tuple(q + Vector((-.01, 0, 0))) for q in p], [tuple(q + Vector((.055 * min(1, i / 2 + .3), .012, 0))) for i, q in enumerate(p)], [tuple(q + Vector((-.01, -.008, 0))) for q in p]])
    car.add('canards', can, 'carbon', mirror=True); side_strip(car, 'taloneras', 'carbon', [(-.86, .235), (.86, .235)], .075, .045)
    car.patch('-z', rounded([(0, .53), (0, .36), (.62, .36), (.72, .43), (.60, .53)], [0, 0, .03, .03, .04]), .004, m=dif)
    for x in (.07, .20, .34, .48): q = car.hit('-z', x, .42); dif.box((x, .37, q.z - .02), (.012, .20, .13), .003)
    car.add('difusor', dif, 'carbon', mirror=True); wheel_trim(car, .034, .010, 'carbon'); z = car.hit('-z', .0, .43).z; tip = Mesh().lathe([(.05, -.12), (.05, .03), (.043, .034), (.041, .0), (.040, -.10), (.0005, -.10)], (0, .455, z), 'z', 24, -1); car.add('escape', tip, 'steel', angle=50)
    toma_techo(car, .02, .42, .085, .50)
    ala(car, -1.60, 1.440, .70, .27, .055, 'paint', deriva=(-.20, .09, .36), soportes=(.30,), base=1.30, segundo=(-1.80, 1.37, .13, .69))
    # capó: salidas de aire y pasadores
    v = Mesh(); vs = Mesh()
    car.patch('+y', rounded([(.17, 1.12), (.50, 1.16), (.47, 1.38), (.20, 1.34)], .03), .0015, m=v)
    for z in (1.18, 1.235, 1.29, 1.345): car.ribbon('+y', [(.20, z), (.46, z + .02)], .030, .013, m=vs)
    car.add('capo_salidas', v, 'dark', mirror=True); car.add('capo_lamas', vs, 'carbon', mirror=True)
    pas = Mesh(); [pas.lathe([(.022, 0), (.020, .007), (.008, .009), (.008, .018), (.0005, .019)], tuple(car.hit('+y', x, z)), 'y', 14) for x, z in ((.55, 1.70), (.58, .98))]; car.add('pasadores', pas, 'alu', mirror=True)
    car.gaps([('+x', [(-.28, .93), (-.30, .30), (-.24, .245), (.66, .245), (.80, .34), (.80, .90)]), ('+x', [(-.36, .94), (-.36, .30), (-.80, .30), (-.92, .52), (-1.10, .72), (-1.12, .95)]), ('+z', [(-.74, .725), (-.40, .70), (0, .69), (.40, .70), (.74, .725)]), ('-z', [(-.74, .66), (-.55, .58), (.55, .58), (.74, .66)])])
    car.mirrors(.56, .955, 'paint', .95); car.handles((-.10, -.86), .80, 'gloss'); vol = (.36, .80, .30); interior(car, vol); bajos(car, .20); ganchos(car, .255, .33); faldillas(car, .82, .335, ancho=.22); antenas(car, ((.0, -.70, .38), (.25, -.95, .30)))
    pod_faros(car, (-.45, -.155, .155, .45), .83, 1.86, .098)
    V = Vinilo(2.05, -2.0, 1.42, .95, AZ)
    V.poli('S', [(2.1, .15), (.95, .15), (.15, 1.5), (-.25, 1.5), (.55, .15)], AZ); V.poli('S', [(-.75, .0), (-1.30, 1.6), (-2.2, 1.6), (-2.2, .0)], BL); V.poli('S', [(-.62, .0), (-1.17, 1.6), (-1.27, 1.6), (-.72, .0)], RO); V.poli('S', [(-.50, .0), (-1.05, 1.6), (-1.11, 1.6), (-.56, .0)], AM)
    V.poli('T', [(-.9, -1.1), (-1.2, 0), (-.9, 1.1), (-2.2, 1.1), (-2.2, -1.1)], BL); V.poli('T', [(2.2, .30), (.6, .52), (.6, .66), (2.2, .40)], RO, True); V.poli('T', [(2.2, .24), (.6, .46), (.6, .49), (2.2, .27)], AM, True); V.poli('B', [(-1, 0), (1, 0), (1, 1.6), (-1, 1.6)], BL); V.poli('F', [(-1, 0), (1, 0), (1, .30), (-1, .30)], RO)
    dorsal(V, '7', .27, .64, -.62, .92, .40); V.texto('S', -1.36, .835, .070, 'NEVADA', AZ); V.texto('S', 1.27, .805, .050, 'TRAMO', BL); V.texto('B', 0, .72, .10, 'NEVADA', AZ); V.texto('F', 0, .565, .05, 'NEVADA', BL); V.texto('S', .30, .315, .055, 'ACEITES SIERRA', BL)
    V.texto('T', 1.45, 0, .11, 'NEVADA', BL, giro=90)
    V.ensuciar((1.30, -1.30), .335)
    terminar(car, V, ruedas(1.30, -1.30, .835, .335, .235, .205, 'multi'), sal, vol)


# ── Constructor común ────────────────────────────────────────────────────────────────────
PERFIL = [(0, -.03), (.12, .0), (.28, -.020), (.40, -.012), (.60, .006), (.72, .013), (.80, .004), (1, -.03)]
def forma(zf, zr, e, r, arch, belt, peak, a, m, zb, zt, wt, nariz, cola, capo=.05, s=.19, sf=None, sr=None, ea=None, perfil=PERFIL, pliegue=(.72, .015, .03), hueco=.022, nose=None, tail=None, top=None, wb=0, centro=None, hombro=None, cab={}, **k):
    """Carrocería a partir de sus cotas: ejes ±e, a y m = media anchura en los ejes y en las puertas."""
    ar = -(ea or e); d = belt
    S = dict(zf=zf, zr=zr, af=e, ar=ar, r=r, arch=arch, belt=belt, peak=peak, floor=s + .11, low=.07, rx=.13, rxf=.34, rxr=.28, ry=.14, rzf=.22, rzr=.14, flare=.05, flare_w=.16, sweepf=.23, sweepr=.14,
        plan=curve((zr, a - .06), (ar - .15, a), (ar + .2, a), (-.45, m), (.45, m), (e - .05, a), (e + .3, a - .015), (zf, a - .085)), sill=curve((zr, sr or s + .13), (ar - .3, s + .05), (-.8, s), (min(1., e - .2), s), (e + .35, s + .01), (zf, sf or s + .04)))
    h = hombro or [(zr, cola), (ar, cola + .005), (-.6, d + .02), (.6, d - .02), (e, lerp(d - .02, nariz, .22)), (zf - .33, lerp(d - .02, nariz, .58)), (zf, nariz)]
    S['shoulder'] = curve(*h); S['center'] = curve(*(centro or [(zr, cola + .005), (min(.5, zb[1] - .3), d + .05), (zb[1] + .15, d + .02), (e + .05, lerp(d + .02, nariz + capo * .6, .30)), (zf - .3, lerp(d + .02, nariz + capo * .6, .66)), (zf, nariz + capo * .6)]))
    S['nose'] = curve(*(nose or [(0, .01), (.14, .03), (.38, .03), (.60, .01), (.82, -.05), (1, -.13)])); S['tail'] = curve(*(tail or [(0, -.06), (.2, .005), (.42, .03), (.58, .0), (.8, -.02), (1, -.03)]))
    if top: S['top_add'] = top
    b = curve(*perfil); py, pa, pi = pliegue; S['side'] = lambda Y, z: b(Y) + pa * math.exp(-abs(Y - (py + pi * z)) / .03) * smooth(min(zf, -zr) - .1 - abs(z), 0, .6) - hueco * bump(Y, .32, .12) * bump(z, 0, .8)
    S['ys'] = spread(0, .55, 13) + spread(.58, .86, 13) + spread(.89, 1, 4); S['stations'] = lambda: cb.stations(S)
    S['cab'] = dict(zb=zb, zt=zt, wb=curve((zb[0], m - .125 + wb), (lerp(zb[0], zb[1], .3), m - .06 + wb), (lerp(zb[0], zb[1], .75), m - .05 + wb), (zb[1], m - .09 + wb)), wt=wt, roof=curve((zt[0] - .2, peak - .065), (zt[0] + (zt[1] - zt[0]) * .4, peak - .008), (lerp(zt[0], zt[1], .75), peak), (zt[1] + .2, peak - .035)), rx=.20, ry=.17, rz=.13, crown=.045, sweepf=.17, sweepr=.09, bow_f=.08, bow_r=.05)
    S['cab'].update(cab); S.update(k); return S

def simetrica(pts): return pts

def construir(id, S, faro, parr, pil, lado, colores={}, marco='gloss', ws=None, rw=None, puertas=(), tirador='gloss', asas=(), ala_=None, toma=None, pods=None, labio='carbon', canards=True, difusor=True, trim='carbon', trim_w=.034, salidas=None, escape='centro',
              vol=None, gancho=True, faldas='flap', antena=True, bajo=True, esp=.95, esp_y=None, extra=None, capo_l=True, zaga=True, rejilla_r=.0035, jaula=True, talon=.075):
    car = Car(id, id[:3], S); zf, zr, e, ar, belt = S['zf'], S['zr'], S['af'], S['ar'], S['belt']; L = []; H = []; sill = S['sill']; a = S['plan'](e)
    if faro.get('poly'): f = Lamp().add('+z', faro['poly'], faro.get('hondo', .085)); L.append((f, 'faro', dict(rim=faro.get('rim', 'gloss')))); H += f.holes()
    for x, y, r in faro.get('ojos', ()): f = Lamp().add('+z', circle(x, y, r, 28), .10); L.append((f, f'ojo{round(x * 1000)}', dict(rim=faro.get('rim', 'gloss')))); H += f.holes()
    for i, p in enumerate(parr): f = Lamp().add(p.get('eje', '+z'), p['poly'], p.get('hondo', .08), False); L.append((f, f'boca{i}', dict(rim=p.get('marco')))); H += f.holes()
    if pil.get('poly'): f = Lamp().add('-z', pil['poly'], .055); L.append((f, 'tail', dict(rim=pil.get('rim')))); H += f.holes()
    for x, y, r in pil.get('ojos', ()): f = Lamp().add('-z', circle(x, y, r, 24), .05); L.append((f, 'tailo', dict(rim='gloss'))); H += f.holes()
    car.build_shell(lado, ws or ([(0, .06), (.88, .06), (.90, .92), (0, .92)], .05), rw or ([(0, .16), (.80, .18), (.80, .84), (0, .84)], .06), H, frame=marco)
    for f, t, k in L: f.build(car, t, **k)
    led, aro, rojo, reja, fondo = Mesh(), Mesh(), Mesh(), Mesh(), Mesh()
    for l in faro.get('led', ()): strip(car, led, '+z', l, .007, -.012)
    for x, y, r in faro.get('proy', ()): car.lamp_projector(aro, None, led, '+z', x, y, r, -.045)
    for x, y, r in faro.get('ojos', ()):
        z = car.hit('+z', x, y).z; fondo.lathe([(r * .98, -.012), (r * .75, -.052), (r * .42, -.070), (.0005, -.074)], (x, y, z), 'z', 28); led.lathe([(r * .28, -.064), (r * .26, -.036), (.0005, -.030)], (x, y, z), 'z', 14)
    for p in parr:
        ej = p.get('eje', '+z')
        if p.get('malla', True): m = rejilla(car, ej, p['poly'], 0, 0, r=rejilla_r); k = len(reja.v); reja.v += m.v; reja.f += [tuple(k + i for i in f) for f in m.f]
        for y, x1 in p.get('barras', ()): strip(car, reja, ej, [(p.get('x0', 0), y), (x1, y)], .0045, -.016, ry=.007)
    for l in pil.get('led', ()): strip(car, rojo, '-z', l, pil.get('r', .013), -.016 if pil.get('poly') else .002)
    for x, y, r in pil.get('ojos', ()): z = car.hit('-z', x, y).z; rojo.lathe([(r * .92, -.03), (r * .55, -.018), (.0005, -.014)], (x, y, z), 'z', 24, -1)
    for n, m, r in (('led', led, 'light'), ('aros', aro, 'darkchrome'), ('parabolas', fondo, 'reflector'), ('rejas', reja, 'gloss'), ('led_t', rojo, 'light_red')):
        if m.v: car.add(n, m, r, mirror=True, angle=60)
    ys = sill(zf)
    if labio: lip = Mesh(); strip(car, lip, '+z', [(0, ys + .005), (a * .70, ys + .008), (a * .87, ys + .04)], .016, .032, ry=.052); car.add('labio', lip, labio, mirror=True, angle=60)
    if canards:
        can = Mesh()
        for dy, l in ((.17, .20), (.30, .17)):
            p = [car.hit('+x', z, ys + dy + (zf - .08 - z) * .16, 0) for z in np.linspace(zf - .10, zf - .10 - l, 5)]; p = [q for q in p if q]
            if len(p) > 2: can.grid([[tuple(q + Vector((-.01, 0, 0))) for q in p], [tuple(q + Vector((.055 * min(1, i / 2 + .3), .012, 0))) for i, q in enumerate(p)], [tuple(q + Vector((-.01, -.008, 0))) for q in p]])
        if can.v: car.add('canards', can, 'carbon', mirror=True)
    zt = e - S['arch'] - .06; zu = ar + S['arch'] + .06
    if talon: side_strip(car, 'taloneras', labio or 'textured', [(zu, sill(0) + talon * .6), (zt, sill(0) + talon * .6)], talon, .042)
    yt = sill(zr)
    if difusor:
        d = Mesh(); at = S['plan'](zr); car.patch('-z', rounded([(0, yt + .20), (0, yt + .03), (at * .76, yt + .03), (at * .88, yt + .10), (at * .73, yt + .20)], [0, 0, .03, .03, .04]), .004, m=d)
        for x in (.07, .20, .34, .48): q = car.hit('-z', x, yt + .09); d.box((x, yt + .05, q.z - .02), (.012, .18, .12), .003)
        car.add('difusor', d, 'carbon', mirror=True)
    if trim: wheel_trim(car, trim_w, .010, trim)
    if escape:
        q = car.hit('-z', 0, yt + .12) ; t = Mesh()
        for x in ((0,) if escape == 'centro' else (.42,) if escape == 'uno' else (-.45, .45)): z = car.hit('-z', abs(x), yt + .12).z; t.lathe([(.05, -.12), (.05, .03), (.043, .034), (.041, .0), (.040, -.10), (.0005, -.10)], (x, yt + .115, z), 'z', 22, -1)
        car.add('escape', t, 'steel', angle=50)
    if toma: toma_techo(car, *toma)
    for w in (ala_ or ()): ala(car, **w)
    if salidas:
        x0, x1, z0, z1 = salidas; v, vs = Mesh(), Mesh(); car.patch('+y', rounded([(x0, z0), (x1, z0 + .03), (x1 - .03, z1 + .03), (x0 + .02, z1)], .03), .0015, m=v)
        for z in np.linspace(z0 + .05, z1 - .01, 4): car.ribbon('+y', [(x0 + .03, z), (x1 - .04, z + .02)], .030, .013, m=vs)
        car.add('capo_salidas', v, 'dark', mirror=True); car.add('capo_lamas', vs, 'carbon', mirror=True)
    pas = Mesh(); zc = S['cab']['zb'][1]
    for x, z in ((a * .60, zf - .38), (a * .64, zc + .13)):
        q = car.hit('+y', x, z)
        if q: pas.lathe([(.022, 0), (.020, .007), (.008, .009), (.008, .018), (.0005, .019)], tuple(q), 'y', 12)
    car.add('pasadores', pas, 'alu', mirror=True); g = []; ap = S['shoulder']
    for z0, z1 in puertas:
        yb = sill(0) + .058; cur = z1 > zt - .05; cut = z0 < zu + .05; p = []
        p += [(z1, ap(z1) - .02), (z1, .5 * (ap(z1) + yb) + .02), (min(z1, zt - .04), yb + .05), (min(z1, zt - .04) - .05, yb)] if cur else [(z1, ap(z1) - .02), (z1, yb)]
        p += [(max(z0, zu + .05) + .04, yb), (max(z0, zu + .04), yb + .06), (z0, .55 * (ap(z0) + yb) + .08), (z0, ap(z0) - .02)] if cut else [(z0, yb), (z0, ap(z0) - .02)]
        g.append(('+x', p))
    if capo_l: yn = ap(zf) + .012; g.append(('+z', [(-a * .86, yn + .012), (-a * .45, yn - .004), (0, yn - .008), (a * .45, yn - .004), (a * .86, yn + .012)]))
    if zaga: g.append(('-z', [(-a * .84, yt + .34), (-a * .62, yt + .25), (a * .62, yt + .25), (a * .84, yt + .34)]))
    car.gaps(g)
    ye = esp_y or belt + .03; zm = zc - .26; car.mirrors(zm, ye, 'paint', esp)
    if asas: car.handles(asas, belt - .125, tirador)
    vol = vol or (S['cab']['wt'] * .60, belt - .10, zc - .55); interior(car, vol, jaula=jaula)
    if bajo: bajos(car, S['sill'](0) + .015, 2 * a * .72)
    if gancho: ganchos(car, ys + .03, yt + .02, .40)
    if faldas: faldillas(car, a - .06, S['r'], faldas, ancho=.22)
    if antena: antenas(car, ((.0, S['cab']['zt'][0] + .8, .38), (.25, S['cab']['zt'][0] + .5, .30)))
    if pods: pod_faros(car, **pods)
    if extra: extra(car)
    return car, vol

def fin(car, vol, V, sal, r, ancho, llanta, estilo='multi', tacos=True, x=None, xt=None, polvo=1.0, color=(112, 86, 60)):
    S = car.S; V.ensuciar((S['af'], S['ar']), S['r'], polvo, color, len(sal)); terminar(car, V, ruedas(S['af'], S['ar'], x or S['plan'](S['af']) + S['flare'] - ancho / 2 + .005, r, ancho, llanta, estilo, tacos, xt), sal, vol)

def lienzo(car, base): S = car.S; return Vinilo(S['zf'], S['zr'], S['peak'] + .02, S['plan'](S['af']) + S['flare'], base)
VE, NA, CR, PL, VI, CE, OR = (10, 62, 44), (232, 92, 16), (236, 228, 205), (150, 155, 162), (70, 24, 120), (122, 184, 214), (186, 140, 52)
Q4 = lambda x0, y0, x1, y1, r=.03: rounded([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], [0, 0, r, r] if x0 == 0 else r)
def V2(z0, zp, z1): return [([(z0, .10), (z1, .06), (z1 - .32, .89), (z0 + .12, .88)], [.06, .02, .08, .08])]
def V4(z0, zp, z1, cola=.10): return [([(zp + .035, .07), (z1, .06), (z1 - .32, .89), (zp + .035, .90)], [.05, .02, .08, .05]), ([(z0, .18), (zp - .035, .07), (zp - .035, .90), (z0 + cola, .86)], [.05, .05, .05, .09])]

def hatch_blender(sal):
    preparar(dict(rim=(.02, .02, .022), flap=(.02, .02, .02)))
    S = forma(2.0, -1.95, 1.29, .335, .390, .93, 1.415, .875, .84, (-1.85, .95), (-1.55, .05), .59, .72, .975, sweepf=.26, rxf=.44)
    car, vol = construir('hatch', S, dict(ojos=[(.60, .655, .092)], led=[]), [dict(poly=Q4(0, .60, .42, .675), malla=False, barras=((.618, .41), (.638, .41), (.657, .41))), dict(poly=rounded([(0, .515), (0, .28), (.40, .28), (.48, .515)], [0, 0, .05, .06])), dict(poly=rounded([(.585, .28), (.71, .30), (.755, .46), (.60, .50)], .035), malla=False)],
        dict(poly=rounded([(.55, .80), (.745, .815), (.765, .60), (.665, .585), (.655, .70), (.55, .70)], .022), led=[[(.57, .765), (.715, .772), (.725, .625)]]), V2(-.68, 0, .93), puertas=[(-.62, .80)], asas=(-.46,), marco='gloss',
        ala_=[dict(z=-1.56, y=1.455, medio=.62, cuerda=.24, deriva=(-.13, .05, .30), soportes=(.28,), base=1.33)], toma=(-.05, .36, .075, .42), salidas=(.16, .46, 1.18, 1.40))
    V = lienzo(car, AM); V.poli('S', [(-.95, 1.6), (-.35, .0), (-2.2, .0), (-2.2, 1.6)], NE); V.poli('S', [(-.80, 1.6), (-.20, 0), (-.27, 0), (-.87, 1.6)], BL); V.poli('T', [(-.75, -1), (-.95, 0), (-.75, 1), (-2.2, 1), (-2.2, -1)], NE); V.poli('T', [(2.1, .16), (.7, .34), (.7, .56), (2.1, .34)], NE, True); V.poli('S', [(2.2, .0), (2.2, .42), (1.0, .30), (1.0, 0)], NE); V.poli('B', [(-1, 0), (1, 0), (1, 1.6), (-1, 1.6)], NE)
    dorsal(V, '21', .24, .63, -.52, None, .38); V.texto('S', -1.32, .83, .075, 'PINSAPO', AM); V.texto('S', 1.27, .80, .05, 'RS RALLY', NE); V.texto('B', 0, .72, .10, 'PINSAPO', AM); V.texto('F', 0, .555, .05, 'PINSAPO', NE); V.texto('S', .3, .30, .05, 'FRENOS TAJO', NE)
    fin(car, vol, V, sal, .335, .225, .205, 'y')

def retro(sal):
    preparar(dict(rim=(.85, .85, .85), flap=(.02, .02, .02)))
    S = forma(1.98, -1.95, 1.28, .325, .385, .90, 1.345, .85, .80, (-1.72, .72), (-1.12, .02), .60, .735, .93, capo=.02, rx=.075, rxf=.12, rxr=.10, ry=.075, rzf=.08, rzr=.07, sweepf=.07, sweepr=.05, flare=.085, flare_w=.085, nose=[(0, .0), (.25, .03), (.45, .03), (.5, .0), (1, -.03)], tail=[(0, .0), (.25, .03), (.45, .03), (.5, .0), (1, -.02)], perfil=[(0, -.03), (.12, 0), (.5, .0), (.75, .006), (1, -.02)], pliegue=(.60, .010, 0), hueco=.008,
        cab=dict(rx=.11, ry=.10, rz=.07, crown=.03, sweepf=.08, sweepr=.05))
    car, vol = construir('retro', S, dict(poly=Q4(.40, .575, .76, .70, .015), proy=[(.49, .638, .046), (.65, .638, .046)], rim='gloss'), [dict(poly=Q4(0, .58, .37, .695, .012), malla=False, barras=tuple((y, .36) for y in (.60, .62, .64, .66, .68))), dict(poly=Q4(0, .295, .46, .43, .03)), dict(poly=Q4(.55, .30, .74, .42, .03))],
        dict(poly=Q4(.36, .66, .77, .81, .015), led=[[(.39, .775), (.74, .775)], [(.39, .735), (.74, .735)]]), V4(-.95, -.42, .93, .22), puertas=[(-.46, .72)], asas=(-.32,), ala_=[dict(z=-1.58, y=1.17, medio=.66, cuerda=.26, deriva=(-.16, .03, .30), soportes=(.40,), papel='paint')], salidas=(.10, .52, 1.05, 1.27), canards=False, talon=.06, escape='uno',
        pods=dict(xs=(-.50, -.17, .17, .50), y=.80, z=2.03, r=.10))
    V = lienzo(car, BL)
    for i, (c, d) in enumerate(((NE, .0), ((120, 24, 20), .085), (RO, .17), (AM, .255))): V.poli('S', [(2.1, .33 + d), (.9, .33 + d), (-.7, .62 + d), (-2.1, .62 + d), (-2.1, .695 + d), (-.7, .695 + d), (.9, .405 + d), (2.1, .405 + d)], c); V.poli('T', [(2.1, .02 + d * .9), (.6, .10 + d), (.6, .18 + d), (2.1, .08 + d * .9)], c, True)
    V.poli('T', [(-1.0, -1), (-1.0, 1), (-1.2, 1), (-1.2, -1)], RO); dorsal(V, '3', .20, .62, -.50, None, .36, arriba=(210, 210, 206)); V.texto('S', -1.28, .84, .07, 'TAJO 85', NE); V.texto('S', 1.27, .79, .05, 'TURBO', RO); V.texto('B', 0, .74, .09, 'TAJO', RO); V.texto('F', 0, .50, .06, 'TAJO', NE)
    fin(car, vol, V, sal, .325, .235, .195, 'mini')

def classic_blender(sal):
    preparar(dict(rim=(.55, .42, .16), flap=(.02, .02, .02)))
    S = forma(2.02, -1.90, 1.20, .325, .378, .82, 1.215, .80, .755, (-1.70, .55), (-.86, -.12), .50, .66, .76, capo=.03, rx=.24, rxf=.48, rxr=.44, ry=.27, rzf=.40, rzr=.40, sweepf=.13, sweepr=.20, flare=.045, flare_w=.12, nose_len=.8, nose=[(0, -.12), (.25, -.02), (.5, .02), (.75, 0), (1, -.05)], tail=[(0, -.14), (.3, -.02), (.55, .02), (.8, 0), (1, -.04)], pliegue=(.60, .006, 0), top=lambda x, z: .060 * bump(x, .80, .22) * smooth(z, .3, 1.2) + .030 * bump(x, .82, .22) * smooth(-z, .5, 1.1) + .018 * bump(x, 0, .2) * smooth(z, .6, .8) * (1 - smooth(z, 1.4, 1.8)), cab=dict(rx=.30, ry=.24, rz=.16, sweepf=.16, sweepr=.18, bow_r=.10))
    def cromo(car):
        m = Mesh()
        for ax, y, xm in (('+z', .335, .56), ('-z', .40, .54)): p = [car.hit(ax, x, y, .035) for x in spread(0, xm, 14)]; m.tube([q for q in p if q], .011, 8, ry=.028)
        car.add('paragolpes', m, 'chrome', mirror=True, angle=60); c = Mesh(); p = [car.hit('+y', x, z) for x, z in ((.50, .75), (.50, .85), (.43, 1.15), (.43, 1.25))]; [c.box((p[k].x, p[k].y + .012, p[k].z), (.030, .03, .16), .008) for k in (0, 2)]; car.add('correas', c, 'leather', mirror=True)
    car, vol = construir('classic', S, dict(ojos=[(.555, .60, .092)], rim='chrome'), [dict(poly=rounded([(0, .52), (0, .39), (.30, .39), (.40, .455), (.30, .52)], [0, 0, .08, .05, .08]), marco='chrome', malla=False, barras=((.42, .33), (.455, .38), (.49, .33)))],
        dict(ojos=[(.52, .575, .045), (.41, .575, .038)]), [([(-.52, .10), (.90, .08), (.46, .86), (.0, .88), (-.32, .60)], [.05, .02, .10, .16, .20])], ws=([(0, .08), (.84, .08), (.84, .90), (0, .90)], .06), rw=([(0, .16), (.74, .18), (.80, .86), (0, .86)], .08), marco='chrome', puertas=[(-.62, .46)], asas=(-.48,), tirador='chrome', labio=None, canards=False, difusor=False, trim=None, escape='uno', faldas='flap', esp=.72, extra=cromo, zaga=False,
        pods=dict(xs=(-.32, -.108, .108, .32), y=.72, z=2.02, r=.088, aro='chrome'))
    V = lienzo(car, (150, 14, 18)); V.poli('T', [(2.2, .11), (-2.2, .11), (-2.2, .20), (2.2, .20)], CR, True); V.poli('F', [(.11, 0), (.20, 0), (.20, 1), (.11, 1)], CR, True); V.poli('B', [(.11, 0), (.20, 0), (.20, 1), (.11, 1)], CR, True); V.poli('T', [(.72, -.8), (.72, .8), (.60, .8), (.60, -.8)], NE)
    V.poli('S', [(-.04 + .24 * math.cos(i * .2), .53 + .20 * math.sin(i * .2)) for i in range(32)], CR); V.texto('S', -.04, .53, .22, '60', NE); V.texto('T', -.48, 0, .24, '60', CR, giro=90); V.texto('S', -1.22, .77, .04, 'RONDA', CR); V.texto('S', 1.2, .765, .035, 'GRAN TURISMO', CR)
    fin(car, vol, V, sal, .325, .205, .20, 'mini', polvo=.9)

def sedan_blender(sal):
    preparar(dict(rim=(.60, .40, .10), flap=(.5, .35, .06)))
    S = forma(2.24, -2.20, 1.38, .345, .402, .93, 1.415, .885, .855, (-1.62, .92), (-.88, .06), .59, .735, 1.00, sweepf=.24, top=lambda x, z: .018 * smooth(z, .9, 1.3) * (math.exp(-abs(x - .58) / .05) - .3 * bump(x, .25, .2)) + .030 * bump(x, 0, .20) * smooth(z, .95, 1.1) * (1 - smooth(z, 1.40, 1.55)))
    def toma_capo(car):
        b = Mesh(); q = car.hit('+y', 0, 1.50); b.box((0, q.y + .035, 1.47), (.42, .055, .05), .02); car.add('toma_capo', b, 'dark'); t = Mesh(); rows = []
        for z, h in ((1.50, .062), (1.42, .075), (1.25, .060), (1.05, .008)): rows.append([(x, car.hit('+y', abs(x), z).y + h * (1 - (abs(x) / .27) ** 4) - .004, z) for x in spread(-.27, .27, 12)])
        t.grid(rows); car.add('toma_capo_t', t, 'paint', angle=60)
    car, vol = construir('sedan', S, dict(poly=rounded([(.40, .70), (.40, .60), (.55, .575), (.80, .625), (.83, .74), (.62, .715)], [.02, .02, .04, .03, .02, .05]), proy=[(.50, .645, .038), (.63, .655, .038)], led=[[(.42, .695), (.62, .70), (.80, .722)]]), [dict(poly=rounded([(0, .695), (0, .60), (.30, .60), (.35, .695)], [0, 0, .03, .02])), dict(poly=rounded([(0, .53), (0, .285), (.44, .285), (.52, .40), (.44, .53)], [0, 0, .04, .05, .04])), dict(poly=rounded([(.60, .30), (.76, .32), (.79, .45), (.63, .49)], .03), malla=False)],
        dict(poly=rounded([(.42, .87), (.42, .77), (.80, .745), (.82, .88)], .02), led=[[(.45, .845), (.79, .85)], [(.45, .80), (.79, .785)]]), V4(-.74, -.10, .93, .24), puertas=[(-.14, .80), (-1.06, -.20)], asas=(.02, -.92), toma=(-.02, .38, .08, .44), extra=toma_capo,
        ala_=[dict(z=-1.86, y=1.33, medio=.72, cuerda=.27, deriva=(-.20, .06, .34), soportes=(.44,), segundo=(-2.06, 1.265, .13, .71))], pods=None)
    V = lienzo(car, VE); O = (224, 178, 60); V.poli('S', [(2.4, .60), (.4, .42), (-2.4, .86), (-2.4, 1.02), (.3, .56), (2.4, .70)], O); V.poli('S', [(2.4, .56), (.4, .385), (-2.4, .82), (-2.4, .845), (.4, .41), (2.4, .585)], BL); V.poli('T', [(2.3, .14), (.8, .34), (.8, .48), (2.3, .24)], O, True); V.poli('T', [(-.8, -1), (-.95, 0), (-.8, 1), (-1.0, 1), (-1.15, 0), (-1.0, -1)], O)
    dorsal(V, '5', .30, .64, -.48, None, .38); V.texto('S', -1.45, .815, .055, 'NEVADA', BL); V.texto('S', 1.36, .79, .05, 'SIERRA', BL); V.texto('B', 0, .68, .11, 'SIERRA', O); V.texto('F', 0, .565, .05, 'SIERRA', O); V.texto('S', -.65, .33, .06, 'ACEITES SIERRA', O)
    fin(car, vol, V, sal, .345, .235, .215, '10')

def gt4(sal):
    preparar(dict(rim=(.05, .05, .055), flap=(.02, .02, .02)))
    S = forma(2.14, -2.18, 1.36, .345, .402, .885, 1.275, .905, .865, (-1.95, .86), (-.80, .02), .55, .68, .93, rxf=.46, rxr=.42, ry=.20, rzf=.32, rzr=.28, sweepf=.24, sweepr=.20, flare=.055, top=lambda x, z: .050 * bump(x, .80, .22) * smooth(z, .4, 1.3) + .030 * bump(x, .85, .2) * smooth(-z, .5, 1.2), pliegue=(.70, .006, .02), cab=dict(rx=.26, ry=.22, bow_r=.14, sweepr=.14))
    car, vol = construir('gt4', S, dict(ojos=[(.62, .645, .098)], rim='paint'), [dict(poly=rounded([(0, .46), (0, .29), (.36, .29), (.40, .46)], [0, 0, .04, .04])), dict(poly=rounded([(.47, .30), (.74, .32), (.77, .44), (.50, .46)], .035))],
        dict(poly=rounded([(0, .77), (0, .725), (.74, .705), (.80, .79), (.60, .785)], [0, 0, .02, .02, .02]), led=[[(0, .748), (.55, .748), (.76, .752)]], r=.009), [([(-.58, .12), (.92, .06), (.52, .88), (.02, .90), (-.40, .72)], [.06, .02, .10, .14, .2])], puertas=[(-.48, .70)], asas=(-.32,), salidas=(.14, .44, 1.20, 1.42), toma=(-.10, .34, .07, .40), escape='dos',
        ala_=[dict(z=-1.92, y=1.22, medio=.74, cuerda=.27, deriva=(-.10, .05, .30), soportes=(.42,))], pods=dict(xs=(-.36, -.12, .12, .36), y=.735, z=2.06, r=.088))
    V = lienzo(car, NA); V.poli('S', [(2.3, .0), (2.3, .40), (.8, .36), (-.9, .60), (-2.3, 1.15), (-2.3, 0)], NE); V.poli('S', [(2.3, .40), (.8, .36), (-.9, .60), (-2.3, 1.15), (-2.3, 1.21), (-.9, .64), (.8, .40), (2.3, .44)], BL); V.poli('T', [(2.3, -.16), (-2.3, -.16), (-2.3, .16), (2.3, .16)], NE); V.poli('T', [(2.3, .18), (-2.3, .18), (-2.3, .21), (2.3, .21)], BL, True)
    dorsal(V, '91', .16, .64, -.38, None, .36); V.texto('S', -1.36, .815, .055, 'MISTRAL', BL); V.texto('S', 1.34, .78, .05, 'R-GT', NE); V.texto('B', 0, .62, .11, 'MISTRAL', NA); V.texto('F', 0, .52, .05, 'MISTRAL', NE)
    fin(car, vol, V, sal, .345, .245, .225, '5')

def fastback(sal):
    preparar(dict(rim=(.60, .40, .10), flap=(.5, .35, .06)))
    S = forma(2.24, -2.24, 1.45, .355, .415, .95, 1.36, .905, .87, (-2.0, .78), (-.98, .02), .56, .775, 1.00, rxf=.22, rxr=.18, ry=.12, rzf=.14, rzr=.10, sweepf=.13, sweepr=.09, flare=.055, nose=[(0, .02), (.2, .03), (.5, .0), (.80, .03), (1, .0)], tail=[(0, 0), (.25, .03), (.5, .0), (.8, .0), (1, .02)], top=lambda x, z: .045 * bump(x, 0, .28) * smooth(z, .75, 1.0) * (1 - smooth(z, 1.85, 2.1)), pliegue=(.74, .016, .02), cab=dict(bow_r=.10, sweepr=.12))
    car, vol = construir('fastback', S, dict(ojos=[(.70, .675, .085)], rim='gloss'), [dict(poly=rounded([(0, .765), (0, .575), (.575, .575), (.60, .765)], [0, 0, .04, .04])), dict(poly=rounded([(0, .47), (0, .30), (.50, .30), (.54, .47)], [0, 0, .03, .03])), dict(poly=Q4(.64, .31, .78, .45, .03), malla=False)],
        dict(poly=Q4(.34, .72, .80, .87, .02), led=[[(.42, .74), (.42, .85)], [(.56, .74), (.56, .85)], [(.70, .74), (.70, .85)]], r=.022), [([(-.70, .14), (.92, .06), (.55, .88), (-.02, .90), (-.52, .66)], [.05, .02, .08, .14, .2])], puertas=[(-.56, .74)], asas=(-.40,), salidas=(.30, .56, 1.15, 1.40), toma=(-.10, .36, .075, .42), escape='dos',
        ala_=[dict(z=-1.96, y=1.24, medio=.76, cuerda=.26, deriva=(-.12, .05, .30), soportes=(.46,))], pods=dict(xs=(-.27, .27), y=.68, z=2.28, r=.085, apoyos=False))
    V = lienzo(car, (16, 17, 20)); O = (212, 164, 66); V.poli('T', [(2.4, .07), (-2.4, .07), (-2.4, .27), (2.4, .27)], O, True); V.poli('B', [(.07, 0), (.27, 0), (.27, 2), (.07, 2)], O, True); V.poli('S', [(2.4, .335), (-2.4, .335), (-2.4, .40), (2.4, .40)], O); V.poli('S', [(2.4, .30), (-2.4, .30), (-2.4, .32), (2.4, .32)], O)
    dorsal(V, '68', .16, .67, -.55, None, .36); V.texto('S', -1.45, .86, .065, 'GENAL', O); V.texto('S', 1.42, .85, .05, 'V8 RALLY', O); V.texto('B', 0, .60, .08, 'GENAL', BL)
    fin(car, vol, V, sal, .355, .25, .215, '5')

def gt_blender(sal):
    preparar(dict(rim=(.80, .81, .83), flap=(.55, .012, .01)))
    S = forma(2.26, -2.12, 1.40, .345, .402, .86, 1.245, .91, .865, (-1.72, .50), (-.92, -.22), .53, .665, .92, rxf=.42, rxr=.36, ry=.18, rzf=.30, rzr=.20, sweepf=.26, sweepr=.17, flare=.05, top=lambda x, z: .035 * bump(x, .78, .2) * smooth(z, .3, 1.2) + .020 * bump(x, 0, .25) * smooth(z, .7, .9) * (1 - smooth(z, 1.8, 2.1)), cab=dict(rx=.25, ry=.20, bow_r=.12, sweepr=.14))
    car, vol = construir('gt', S, dict(poly=rounded([(.44, .615), (.52, .555), (.78, .60), (.84, .70), (.70, .675)], [.02, .03, .03, .02, .04]), proy=[(.60, .615, .036), (.71, .635, .032)], led=[[(.46, .612), (.68, .665), (.81, .69)]]), [dict(poly=rounded([(0, .52), (0, .30), (.44, .30), (.50, .42), (.42, .52)], [0, 0, .04, .04, .05]), marco='gloss'), dict(poly=rounded([(.58, .31), (.76, .33), (.80, .45), (.62, .47)], .03), malla=False)],
        dict(poly=rounded([(.38, .80), (.38, .745), (.80, .715), (.82, .82)], .018), led=[[(.41, .772), (.60, .776), (.79, .782)]]), [([(-.62, .14), (.90, .06), (.46, .86), (-.02, .88), (-.42, .62)], [.05, .02, .10, .14, .2])], puertas=[(-.72, .42)], asas=(-.56,), salidas=(.16, .46, .96, 1.20), toma=(-.34, .32, .07, .38), escape='dos',
        ala_=[dict(z=-1.86, y=1.18, medio=.74, cuerda=.26, deriva=(-.12, .05, .30), soportes=(.44,))], pods=dict(xs=(-.36, -.12, .12, .36), y=.735, z=2.16, r=.085))
    V = lienzo(car, PL); V.poli('S', [(2.4, .0), (2.4, .55), (.9, .36), (-.4, .34), (-1.3, 1.4), (-2.4, 1.4), (-2.4, 0)], RO); V.poli('S', [(-.32, .30), (-1.26, 1.4), (-1.34, 1.4), (-.40, .30)], NE); V.poli('T', [(-.9, -1), (-.6, 0), (-.9, 1), (-2.4, 1), (-2.4, -1)], RO); V.poli('T', [(2.4, -.25), (.4, -.10), (.4, .10), (2.4, .25)], RO); V.poli('B', [(-1, 0), (1, 0), (1, 1.6), (-1, 1.6)], RO); V.poli('F', [(-1, 0), (1, 0), (1, .56), (-1, .56)], RO)
    dorsal(V, '14', -.02, .62, -.55, None, .36); V.texto('S', -1.42, .81, .055, 'LEVANTE', BL); V.texto('S', 1.38, .765, .05, 'LEVANTE', NE); V.texto('B', 0, .62, .11, 'LEVANTE', BL)
    fin(car, vol, V, sal, .345, .245, .225, 'multi')

def hyper_blender(sal):
    preparar(dict(rim=(.85, .32, .04), flap=(.02, .02, .02)))
    S = forma(2.12, -2.22, 1.35, .350, .408, .80, 1.165, .955, .89, (-1.55, .98), (-.52, .16), .47, .60, .90, capo=.0, rxf=.40, rxr=.30, ry=.16, rzf=.30, rzr=.16, sweepf=.30, sweepr=.13, flare=.045, flare_w=.2, top=lambda x, z: .085 * bump(x, .80, .24) * smooth(z, .5, 1.3) * (1 - smooth(z, 1.6, 2.1)) + .055 * bump(x, .84, .22) * smooth(-z, .4, 1.2), hueco=.05, tail=[(0, -.02), (.2, .0), (.42, .0), (.62, -.03), (.85, .02), (1, .04)], cab=dict(rx=.34, ry=.26, crown=.06, bow_r=.10, sweepf=.22, sweepr=.16))
    def hombros(car):
        d, m = Mesh(), Mesh(); car.patch('+x', rounded([(-.62, .74), (-.80, .74), (-.86, .50), (-.66, .44)], .04), .002, m=d); car.add('tomas_lat', d, 'dark', mirror=True); car.ribbon('+x', [(-.60, .76), (-.63, .43)], .03, .025, m=m); car.add('tomas_lama', m, 'carbon', mirror=True)
    car, vol = construir('hyper', S, dict(poly=rounded([(.48, .555), (.50, .505), (.80, .55), (.86, .66), (.80, .66), (.72, .59)], [.015, .02, .03, .02, .02, .04]), proy=[(.60, .545, .028), (.70, .562, .028)], led=[[(.50, .548), (.74, .588), (.83, .648)]]), [dict(poly=rounded([(0, .42), (0, .28), (.36, .28), (.42, .42)], [0, 0, .03, .04])), dict(poly=rounded([(.50, .28), (.80, .30), (.84, .43), (.54, .45)], .03))],
        dict(poly=rounded([(0, .76), (0, .715), (.80, .70), (.84, .78)], [0, 0, .02, .02]), led=[[(0, .74), (.50, .738), (.81, .742)]], r=.009), [([(-.60, .10), (.90, .06), (.40, .80), (-.05, .86), (-.40, .50)], [.05, .02, .12, .14, .15])], puertas=[(-.52, .68)], salidas=(.12, .40, 1.28, 1.52), toma=(-.02, .30, .10, .60), escape='centro', extra=hombros,
        ala_=[dict(z=-1.96, y=1.20, medio=.82, cuerda=.28, deriva=(-.16, .05, .36), soportes=(.40,))], pods=dict(xs=(-.32, -.107, .107, .32), y=.65, z=2.03, r=.078))
    V = lienzo(car, CE); V.poli('T', [(2.4, -.20), (-2.4, -.20), (-2.4, .20), (2.4, .20)], NA); V.poli('T', [(2.4, .20), (-2.4, .20), (-2.4, .235), (2.4, .235)], (12, 24, 60), True); V.poli('S', [(2.4, .38), (.5, .30), (-2.4, .56), (-2.4, .72), (.5, .40), (2.4, .47)], NA); V.poli('S', [(2.4, .35), (.5, .27), (-2.4, .53), (-2.4, .56), (.5, .30), (2.4, .38)], (12, 24, 60)); V.poli('F', [(-.2, 0), (.2, 0), (.2, 1), (-.2, 1)], NA); V.poli('B', [(-.2, 0), (.2, 0), (.2, 1), (-.2, 1)], NA)
    dorsal(V, '1', .20, .57, -.22, None, .30); V.texto('S', -1.35, .81, .05, 'ESTRECHO', (12, 24, 60)); V.texto('S', 1.32, .76, .045, 'ESTRECHO', (12, 24, 60)); V.texto('B', 0, .60, .09, 'ESTRECHO', (12, 24, 60))
    fin(car, vol, V, sal, .350, .265, .235, 'y')

# ── Altos: todocaminos y raid ────────────────────────────────────────────────────────────
def defensa(car, y, papel='textured', cuerno_=True, alto=.0):
    """Defensa delantera de tubo con placa inferior."""
    m = Mesh(); a = car.S['plan'](car.S['zf']); p = [car.hit('+z', x, y, .06) for x in spread(0, a * .80, 8)]; m.tube([q for q in p if q], .030, 10); z = car.hit('+z', .2, y).z
    if cuerno_: m.tube([(0, y + .20 + alto, z + .10), (.24, y + .20 + alto, z + .09), (.33, y + .13 + alto, z + .07), (.36, y, z + .06)], .024, 10)
    for x in (.18, .42): m.tube([(x, y - .11, z - .10), (x, y, z + .06)], .02, 8)
    car.add('defensa', m, papel, mirror=True, angle=60)
def barra_techo(car, n, z, dy=.075, r=.062, medio=None):
    y = car.cab_fn(.1, 1, .85).y + dy; m = medio or car.S['cab']['wt'] * .86; pod_faros(car, [lerp(-m, m, i / (n - 1)) for i in range(n)], y, z, r, apoyos=False)
def snorkel(car, z):
    m = Mesh(); q = car.hit('+x', z, car.S['belt'] - .13); C = car.S['cab']; t = car.cab_fn(1, .95, .92); x = q.x + .025; m.tube([(q.x - .02, q.y, z), (x, q.y + .02, z), (x, car.S['belt'] + .02, z - .10), (t.x + .05, t.y - .05, t.z + .02), (t.x + .05, t.y + .10, t.z)], .034, 10); m.box((t.x + .05, t.y + .15, t.z + .02), (.085, .13, .12), .025); m.v = [(-a, b, c) for a, b, c in m.v]; m.f = [f[::-1] for f in m.f]; car.add('snorkel', m, 'textured', angle=60)
def repuesto(car, x, y, z, r=.37, w=.24):
    t, l = Mesh(), Mesh(); t.lathe([(r * .60, 0), (r * .93, .01), (r, .05), (r, w - .05), (r * .93, w - .01), (r * .60, w)], (x, y, z), 'z', 36, -1); l.lathe([(r * .60, w - .01), (r * .55, w * .75), (r * .30, w * .6), (r * .12, w * .8), (.0005, w * .8)], (x, y, z), 'z', 28, -1)
    for i in range(24):
        a = 2 * math.pi * i / 24; t.box((x + math.cos(a) * r, y + math.sin(a) * r, z - w / 2), (.018, r * .16, w * .8), .0, rot=(0, 0, a))
    car.add('repuesto', t, 'rubber', angle=40); car.add('repuesto_ll', l, 'rim', angle=40)
def baca(car, z0, z1, carga=True):
    m, c, b = Mesh(), Mesh(), Mesh(); y = car.S['peak'] + .07; w = car.S['cab']['wt'] * .92
    for x in (w, w * .5, 0): m.tube([(x, y, z0), (x, y, z1)], .012, 6)
    for z in spread(z0, z1, 6): m.tube([(0, y, z), (w, y, z)], .012, 6); m.tube([(w, y - .07, z), (w, y + .10, z)], .011, 6)
    m.tube([(0, y + .10, z0), (w, y + .10, z0), (w, y + .10, z1), (0, y + .10, z1)], .014, 6); car.add('baca', m, 'textured', mirror=True, angle=60)
    if carga: L = z1 - z0; c.box((-w * .45, y + .13, z0 + L * .28), (.50, .22, .40), .03); c.box((w * .45, y + .11, z0 + L * .30), (.44, .18, .55), .03); car.add('cajas', c, 'textured', angle=40); b.box((-w * .45, y + .12, z0 + L * .66), (.36, .20, .18), .03); car.add('bidon', b, 'red', angle=40)
def aletines(car, w=.075, sal=.085, papel='textured'):
    """Aletines salientes atornillados."""
    S = car.S; m = Mesh()
    for az in (S['af'], S['ar']):
        ln = [p for p in resample(car.arch_outline(az, .0), .04) if p[1] > S['sill'](p[0]) + .03]; rows = []
        for p in ln:
            d = Vector((p[0] - az, p[1] - S['r'])); d.normalize(); q = car.hit('+x', p[0] + d.x * .03, p[1] + d.y * .03); x = q.x if q else S['plan'](az); o = Vector((p[0], p[1])) + d * w; q2 = car.hit('+x', o.x, o.y); x2 = q2.x if q2 else x
            rows.append([(x - .06, p[1], p[0]), (x + sal * .92, p[1], p[0]), (x + sal, p[1] + d.y * .012, p[0] + d.x * .012), (x + sal * .80, p[1] + d.y * w * .55, p[0] + d.x * w * .55), (x2 - .004, o.y, o.x)])
        m.grid(rows)
    car.add('aletines', m, papel, mirror=True, angle=45)
SILL = lambda s: dict(sf=s + .06, sr=s + .10)

def tucson(sal):
    preparar(dict(rim=(.9, .9, .9), flap=(.55, .012, .01)))
    S = forma(2.18, -2.08, 1.38, .385, .455, 1.09, 1.60, .90, .865, (-1.98, .98), (-1.62, .08), .63, .86, 1.12, s=.32, capo=.05, sf=.38, sr=.44, rxf=.24, rxr=.22, sweepf=.18, flare=.055, pliegue=(.66, .022, .05), ry=.11)
    def ex(car): defensa(car, .50, cuerno_=False); aletines(car, .05, .03)
    car, vol = construir('tucson', S, dict(poly=rounded([(.62, .72), (.64, .60), (.80, .62), (.82, .74)], .025), proy=[(.70, .67, .034), (.77, .68, .026)], led=[[(.63, .795), (.80, .83)]]), [dict(poly=rounded([(0, .84), (0, .60), (.42, .60), (.58, .70), (.60, .83)], [0, 0, .04, .05, .03]), marco='gloss'), dict(poly=rounded([(0, .54), (0, .42), (.55, .42), (.60, .54)], [0, 0, .03, .03]))],
        dict(poly=rounded([(0, 1.0), (0, .955), (.60, .955), (.66, .80), (.80, .80), (.82, 1.0)], [0, 0, .02, .02, .02, .02]), led=[[(0, .977), (.60, .977), (.79, .98)], [(.70, .83), (.70, .93)], [(.77, .83), (.77, .93)]], r=.010), V4(-.88, -.14, .93, .18), puertas=[(-.18, .84), (-1.02, -.24)], asas=(-.02, -.90), labio='textured', canards=False, talon=.09, toma=(-.02, .42, .09, .48), extra=ex,
        ala_=[dict(z=-1.70, y=1.66, medio=.64, cuerda=.24, deriva=(-.10, .05, .28), soportes=(.30,), base=1.50)], pods=dict(xs=(-.45, -.15, .15, .45), y=.985, z=2.09, r=.10))
    V = lienzo(car, BL); V.poli('S', [(2.4, 0), (1.3, 0), (.1, 1.8), (2.4, 1.8)], (20, 80, 170)); V.poli('S', [(1.18, 0), (1.08, 0), (-.12, 1.8), (-.02, 1.8)], (110, 180, 232)); V.poli('S', [(.98, 0), (.80, 0), (-.40, 1.8), (-.22, 1.8)], RO); V.poli('T', [(2.4, -1), (2.4, 1), (.75, 1), (.75, -1)], (20, 80, 170)); V.poli('T', [(.60, -1), (.60, 1), (.40, 1), (.40, -1)], RO); V.poli('F', [(-1, 0), (1, 0), (1, 2), (-1, 2)], (20, 80, 170)); V.poli('S', [(-1.4, 0), (-2.4, 1.2), (-2.4, 0)], (20, 80, 170))
    dorsal(V, '11', -.06, .76, -.62, None, .40); V.texto('S', -1.38, .955, .065, 'VELETA', (20, 80, 170)); V.texto('S', 1.36, .93, .055, 'VELETA', BL); V.texto('B', 0, .84, .10, 'VELETA', RO); V.texto('F', 0, .565, .045, 'VELETA', BL)
    fin(car, vol, V, sal, .385, .245, .225, 'multi')

def crossover(sal):
    preparar(dict(rim=(.05, .05, .055), flap=(.02, .02, .02)))
    S = forma(2.24, -2.18, 1.50, .46, .535, 1.18, 1.76, .92, .885, (-2.05, .92), (-1.72, .30), .69, 1.02, 1.22, s=.42, capo=.02, sf=.52, sr=.56, rx=.09, rxf=.14, rxr=.12, ry=.08, rzf=.10, rzr=.08, sweepf=.08, sweepr=.05, flare=.0, nose=[(0, -.02), (.2, .02), (.8, .02), (1, -.02)], tail=[(0, -.02), (.2, .02), (.8, .01), (1, 0)], perfil=[(0, -.03), (.12, 0), (.7, .004), (1, -.012)], pliegue=(.62, .010, 0), hueco=.018, cab=dict(rx=.12, ry=.11, rz=.08, crown=.03, sweepf=.08, sweepr=.04), square=True)
    def ex(car): aletines(car, .08, .085); defensa(car, .66, cuerno_=True, alto=.0); barra_techo(car, 6, .26, .075, .058); repuesto(car, 0, 1.06, S['zr'] + .01, .38, .22)
    car, vol = construir('crossover', S, dict(poly=Q4(.52, .86, .80, .96, .02), proy=[(.60, .91, .034), (.71, .91, .034)], led=[[(.54, .945), (.78, .945)]]), [dict(poly=Q4(0, .84, .47, .975, .025), malla=False, barras=((.875, .45), (.91, .45), (.945, .45))), dict(poly=Q4(0, .60, .56, .74, .03))],
        dict(poly=Q4(.70, .84, .83, 1.10, .02), led=[[(.765, .87), (.765, 1.07)]], r=.022), V4(-.90, -.16, .93, .08), puertas=[(-.20, .84), (-1.06, -.26)], asas=(-.04, -.94), labio='textured', canards=False, difusor=False, trim=None, talon=.10, extra=ex, escape='uno', salidas=(.18, .50, 1.35, 1.60), toma=(-.35, .34, .07, .42))
    V = lienzo(car, (128, 176, 28)); V.poli('S', [(2.4, 0), (2.4, .80), (-.2, .62), (-1.2, 1.9), (-2.4, 1.9), (-2.4, 0)], NE); V.poli('S', [(2.4, .80), (-.2, .62), (-1.2, 1.9), (-1.12, 1.9), (-.12, .66), (2.4, .85)], BL); V.poli('T', [(-.5, -1), (-.9, 0), (-.5, 1), (-2.4, 1), (-2.4, -1)], NE); V.poli('B', [(-1, 0), (1, 0), (1, 2), (-1, 2)], NE); V.poli('T', [(2.4, -.4), (1.0, -.4), (1.0, .4), (2.4, .4)], NE)
    dorsal(V, '33', .30, .90, -.55, None, .42); V.texto('S', -1.5, 1.07, .06, 'ENCINA', (128, 176, 28)); V.texto('S', 1.5, 1.07, .055, 'ENCINA EV', NE); V.texto('T', 1.5, 0, .14, 'ENCINA', (128, 176, 28), giro=90); V.texto('S', -.62, .92, .07, 'RAID', (128, 176, 28))
    fin(car, vol, V, sal, .46, .275, .235, 'y', x=.875, color=(150, 122, 84))

def suv_blender(sal):
    preparar(dict(rim=(.03, .03, .033), flap=(.02, .02, .02)))
    S = forma(2.10, -1.98, 1.48, .42, .505, 1.10, 1.58, .985, .90, (-1.55, 1.00), (-.98, .16), .62, .88, 1.16, s=.42, capo=.04, sf=.56, sr=.60, rxf=.26, rxr=.24, ry=.13, sweepf=.20, flare=.045, flare_w=.16, hueco=.028, top=lambda x, z: .05 * bump(x, .82, .2) * smooth(z, .6, 1.4) * (1 - smooth(z, 1.8, 2.1)) + .03 * bump(x, .82, .2) * smooth(-z, .6, 1.3))
    def ex(car):
        d = Mesh(); car.patch('+x', rounded([(-.60, 1.02), (-.90, 1.02), (-.92, .76), (-.68, .72)], .04), .002, m=d); car.add('tomas_lat', d, 'dark', mirror=True); barra_techo(car, 4, .06, .07, .066, .36); defensa(car, .62, cuerno_=False)
        u = Mesh(); [u.tube([(.56, .55, z), (.86, .44, z)], .022, 8) for z in (1.40, 1.56, -1.40, -1.56)]; car.add('trapecios', u, 'steel', mirror=True, angle=60)
    car, vol = construir('suv', S, dict(poly=rounded([(.56, .82), (.58, .755), (.84, .785), (.88, .88), (.72, .85)], [.015, .02, .02, .02, .03]), proy=[(.68, .80, .026), (.77, .81, .026)], led=[[(.58, .815), (.72, .842), (.86, .868)]]), [dict(poly=rounded([(0, .84), (0, .66), (.40, .66), (.50, .76), (.48, .84)], [0, 0, .04, .04, .03])), dict(poly=rounded([(.60, .60), (.82, .62), (.84, .72), (.64, .72)], .03), malla=False)],
        dict(poly=rounded([(.40, 1.03), (.40, .96), (.84, .94), (.86, 1.05)], .015), led=[[(.43, .995), (.83, .997)]], r=.010), [([(-.44, .10), (.92, .06), (.52, .86), (-.18, .90)], [.05, .02, .10, .12])], puertas=[(-.34, .80)], asas=(-.20,), labio=None, talon=.10, canards=True, toma=(-.34, .46, .12, .60), extra=ex, difusor=False, escape='dos', salidas=(.18, .48, 1.30, 1.56), trim='carbon', faldas=None,
        ala_=[dict(z=-1.66, y=1.50, medio=.78, cuerda=.26, deriva=(-.16, .04, .30), soportes=(.44,))])
    V = lienzo(car, (28, 30, 34)); V.poli('S', [(2.4, 0), (2.4, 1.6), (1.35, 1.6), (.75, 0)], NA); V.poli('S', [(1.35, 1.6), (.75, 0), (.65, 0), (1.25, 1.6)], BL); V.poli('S', [(-.95, 1.8), (-1.45, 0), (-2.4, 0), (-2.4, 1.8)], NA); V.poli('S', [(-.95, 1.8), (-1.45, 0), (-1.37, 0), (-.87, 1.8)], BL); V.poli('T', [(2.4, -1), (2.4, 1), (1.2, 1), (1.55, 0), (1.2, -1)], NA); V.poli('T', [(-1.1, -1), (-1.4, 0), (-1.1, 1), (-2.4, 1), (-2.4, -1)], NA); V.poli('F', [(-1, 0), (1, 0), (1, 2), (-1, 2)], NA); V.poli('B', [(-1, 0), (1, 0), (1, 2), (-1, 2)], NA)
    dorsal(V, '202', .20, .80, None, None, .40); V.texto('S', -1.60, 1.05, .055, 'LEVANTE', NE); V.texto('S', 1.55, 1.02, .05, 'LEVANTE', NE); V.texto('B', 0, .84, .13, 'LEVANTE', NE); V.texto('F', 0, .60, .05, 'RAID EV', NE)
    fin(car, vol, V, sal, .42, .29, .215, 'y', color=(168, 140, 98))

def trail_blender(sal):
    preparar(dict(rim=(.42, .43, .44), flap=(.02, .02, .02)))
    S = forma(1.98, -1.93, 1.33, .425, .50, 1.21, 1.84, .86, .855, (-1.90, .84), (-1.86, .50), .735, 1.10, 1.24, s=.50, capo=.03, sf=.62, sr=.62, rx=.075, rxf=.11, rxr=.09, ry=.075, rzf=.09, rzr=.07, flare=.0, sweepf=.035, sweepr=.02, square=True, nose=[(0, -.01), (.2, 0), (.8, 0), (1, -.02)], tail=[(0, 0), (1, 0)], perfil=[(0, -.03), (.10, 0), (.72, .004), (.78, .012), (.84, .004), (1, -.006)], pliegue=(.80, .010, 0), hueco=0, cab=dict(rx=.10, ry=.10, rz=.06, crown=.03, sweepf=.06, sweepr=.03, bow_f=.03, bow_r=0, barrel=0), wb=.0)
    def ex(car): aletines(car, .085, .10); defensa(car, .72, cuerno_=True, alto=.04); barra_techo(car, 5, .52, .08, .068); snorkel(car, .98); repuesto(car, 0, 1.08, S['zr'] + .01, .40, .23); baca(car, -1.70, -.10)
    car, vol = construir('trail', S, dict(ojos=[(.60, .965, .098)], rim='textured'), [dict(poly=Q4(0, .86, .44, 1.06, .03), malla=False, barras=tuple((y, .42) for y in (.89, .925, .96, .995, 1.03)))], dict(poly=Q4(.70, .90, .81, 1.12, .02), led=[[(.755, 1.04), (.755, 1.10)], [(.755, .92), (.755, .98)]], r=.03),
        [([(-.02, .10), (.90, .10), (.80, .88), (-.02, .88)], [.04, .04, .07, .04]), ([(-.88, .10), (-.10, .10), (-.10, .88), (-.88, .88)], [.07, .04, .04, .07])], ws=([(0, .08), (.90, .08), (.90, .90), (0, .90)], .05), rw=([(0, .14), (.80, .14), (.80, .84), (0, .84)], .06), marco='textured', puertas=[(-.54, .76)], asas=(-.40,), tirador='textured', labio='textured', canards=False, difusor=False, trim=None, escape='uno', extra=ex, esp=1.1, talon=.10, salidas=(.16, .46, 1.20, 1.42))
    V = lienzo(car, (206, 178, 128)); V.poli('S', [(2.2, .74), (-2.2, .74), (-2.2, .98), (2.2, .98)], RO); V.poli('S', [(2.2, 1.0), (-2.2, 1.0), (-2.2, 1.05), (2.2, 1.05)], NE); V.poli('S', [(2.2, .69), (-2.2, .69), (-2.2, .72), (2.2, .72)], NE); V.poli('T', [(2.1, -.36), (.85, -.36), (.85, .36), (2.1, .36)], NE); V.poli('S', [(-.8, 1.25), (-2.2, 1.25), (-2.2, 2.1), (-.8, 2.1)], BL)
    dorsal(V, '44', .12, .90, None, None, .40); V.texto('S', -1.38, 1.13, .055, 'SERRANÍA', NE); V.texto('S', 1.35, 1.13, .05, 'TRAIL', NE); V.texto('S', -.70, .86, .09, 'RAID', BL)
    fin(car, vol, V, sal, .425, .265, .215, 'acero', x=.86, color=(164, 136, 94))

def offroad_4x4(sal):
    preparar(dict(rim=(.70, .70, .70), flap=(.02, .02, .02), cage=(.55, .015, .012)))
    S = forma(2.08, -2.05, 1.43, .49, .575, 1.27, 1.93, .90, .89, (-.95, .86), (-.88, .56), .76, 1.17, 1.26, s=.58, capo=.03, sf=.70, sr=.72, rx=.07, rxf=.09, rxr=.07, ry=.06, rzf=.07, rzr=.05, flare=.0, sweepf=.03, sweepr=.01, square=True, nose=[(0, 0), (1, 0)], tail=[(0, 0), (1, 0)], perfil=[(0, -.02), (.10, 0), (.78, .0), (.84, .010), (.90, 0), (1, -.006)], pliegue=(.84, .006, 0), hueco=0, cab=dict(rx=.09, ry=.09, rz=.06, crown=.025, sweepf=.05, sweepr=.02, bow_f=.02, bow_r=0, barrel=0))
    def ex(car):
        aletines(car, .09, .12); defensa(car, .82, cuerno_=True, alto=.05); barra_techo(car, 6, .60, .08, .064); snorkel(car, .98); j = Mesh()
        for z in (-1.05, -1.90): j.tube([(.74, 1.22, z), (.72, 1.80 - .28 * (z < -1.5), z + .05), (-.72, 1.80 - .28 * (z < -1.5), z + .05), (-.74, 1.22, z)], .032, 10)
        for x in (-.72, .72): j.tube([(x, 1.80, -1.0), (x, 1.52, -1.85)], .028, 8)
        car.add('arco', j, 'textured', angle=60); [None for _ in (0,)]; t = Mesh(); t.lathe([(.28, 0), (.44, .01), (.47, .05), (.47, .20), (.44, .24), (.28, .25)], (0, 1.32, -1.50), 'y', 36); l = Mesh().lathe([(.28, .24), (.25, .18), (.12, .16), (.0005, .18)], (0, 1.32, -1.50), 'y', 28); car.add('repuesto', t, 'rubber', angle=40); car.add('repuesto_ll', l, 'rim', angle=40)
        for i in range(20): a = 2 * math.pi * i / 20; 
        c = Mesh(); c.box((.58, 1.36, -1.30), (.22, .24, .34), .03); car.add('bidones', c, 'red', mirror=True, angle=40); w = Mesh(); w.lathe([(.05, -.17), (.05, .17), (.0005, .17)][::1], (0, .84, S['zf'] + .02), 'x', 14); car.add('cabrestante', w, 'steel', angle=40)
    car, vol = construir('offroad', S, dict(ojos=[(.62, 1.00, .092)], rim='textured'), [dict(poly=Q4(0, .90, .42, 1.12, .02), marco='textured')], dict(ojos=[(.78, 1.08, .045), (.78, .96, .045)]), [([(-.80, .10), (.88, .10), (.80, .88), (-.80, .88)], [.05, .04, .06, .05])], ws=([(0, .08), (.90, .08), (.90, .90), (0, .90)], .05), rw=([(0, .14), (.80, .14), (.80, .84), (0, .84)], .06), marco='textured', puertas=[(-.66, .72)], asas=(-.50,), tirador='textured', labio='textured', canards=False, difusor=False, trim=None, escape='uno', extra=ex, esp=1.15, talon=.11, zaga=False, salidas=(.16, .46, 1.28, 1.50), antena=False)
    V = lienzo(car, BL); V.poli('S', [(2.3, .60), (.9, .60), (.2, 2.1), (2.3, 2.1)], (24, 104, 62)); V.poli('S', [(.78, .5), (.66, .5), (-.04, 2.1), (.08, 2.1)], NA); V.poli('S', [(-1.0, .5), (-1.4, 1.4), (-2.4, 1.4), (-2.4, .5)], (24, 104, 62)); V.poli('S', [(-.9, .5), (-1.3, 1.4), (-1.38, 1.4), (-.98, .5)], NA); V.poli('T', [(2.3, -1), (.9, -1), (.9, 1), (2.3, 1)], (24, 104, 62)); V.poli('T', [(1.2, -.30), (1.95, -.30), (1.95, .30), (1.2, .30)], NE); V.poli('F', [(-1, 0), (1, 0), (1, 2), (-1, 2)], (24, 104, 62)); V.poli('B', [(-1, 0), (1, 0), (1, 2), (-1, 2)], (24, 104, 62))
    dorsal(V, '77', -.05, .95, None, None, .42); V.texto('S', -1.62, 1.16, .055, 'ALCORNOCAL', BL); V.texto('S', 1.42, 1.165, .055, 'EXPEDICIÓN', BL); V.texto('B', 0, .98, .12, '4X4', BL)
    fin(car, vol, V, sal, .49, .30, .215, 'acero', x=.90, color=(150, 122, 84))

def buggy_baja(sal):
    preparar(dict(rim=(.05, .05, .055), flap=(.02, .02, .02), cage=(.55, .015, .012), steel=(.5, .5, .5)))
    S = forma(1.74, -1.62, 1.30, .48, .56, 1.00, 1.60, .74, .70, (-.98, .74), (-.84, .10), .54, .74, 1.10, s=.42, capo=.02, sf=.62, sr=.66, rx=.16, rxf=.40, rxr=.24, ry=.13, rzf=.22, rzr=.12, sweepf=.16, flare=.0, hueco=.05, cab=dict(rx=.16, ry=.14))
    def ex(car):
        j, u, m, f, g, mo = Mesh(), Mesh(), Mesh(), Mesh(), Mesh(), Mesh()
        for sg in (1,):     # jaula exterior: arcos, travesaños y zaga
            A, B, C, D, E = (.64, .94, .90), (.565, 1.60, .10), (.565, 1.62, -.80), (.60, 1.02, -1.42), (.66, .80, -.86); j.tube([A, B, C, D], .024, 10); j.tube([C, E], .024, 10); j.tube([(.62, 1.02, -.86), (.565, 1.62, -.80)], .024, 10); j.tube([B, E], .018, 8); j.tube([D, (.50, .62, -1.55), (.40, .60, -1.60)], .022, 8); j.tube([(.50, .66, 1.62), (.60, .84, 1.30), A], .02, 8)
            for p in (A, B, C, D, (.40, .60, -1.60), (.50, .66, 1.62)): j.tube([p, (0, p[1], p[2])], .021, 8)
            j.tube([B, (0, 1.62, -.80)], .016, 8)
        for z, y0 in ((1.30, .50), (-1.30, .52)):   # suspensión a la vista
            for dz in (-.20, .20): u.tube([(.42, y0 + .02, z + dz), (.86, .43, z)], .021, 8); u.tube([(.50, y0 + .22, z + dz * .8), (.86, .57, z)], .016, 8)
            u.tube([(.30, .50, z), (.90, .48, z)], .018, 8); u.box((.88, .49, z), (.07, .24, .09), .02)
            for dz in (-.07, .08):
                a, b = Vector((.72, .50, z + dz)), Vector((.56, 1.00 if z > 0 else 1.10, z + dz * 1.4)); u.tube([a, a.lerp(b, .6)], .022, 8); g.tube([a.lerp(b, .45), b], .034, 10); n = 40; ln = [a.lerp(b, .12 + .5 * i / n) for i in range(n + 1)]; m.tube([p + Vector((math.cos(i * 1.1) * .045, 0, math.sin(i * 1.1) * .045)) for i, p in enumerate(ln)], .0075, 5)
        car.add('jaula_ext', j, 'cage', mirror=True, angle=60); car.add('brazos', u, 'steel', mirror=True, angle=50); car.add('amortiguadores', g, 'alu', mirror=True, angle=50); car.add('muelles', m, 'caliper', mirror=True, angle=60)
        mo.box((0, .86, -1.42), (.50, .34, .42), .04); mo.box((0, 1.06, -1.42), (.30, .10, .34), .03); [mo.box((x, 1.02, -1.42), (.12, .10, .38), .03) for x in (-.19, .19)]; car.add('motor', mo, 'steel', angle=40)
        e = Mesh(); e.tube([(.20, .80, -1.42), (.32, .84, -1.60), (.24, 1.0, -1.72), (.20, 1.06, -1.80)], .035, 10); car.add('colectores', e, 'darkchrome', mirror=True, angle=60)
        fl = Mesh()   # guardabarros de fibra
        for z in (1.30, -1.30):
            rows = [[(.80, .50 + .56 * math.sin(a), z - .56 * math.cos(a)), (.95, .515 + .565 * math.sin(a), z - .565 * math.cos(a)), (1.13, .49 + .55 * math.sin(a), z - .55 * math.cos(a)), (1.14, .47 + .53 * math.sin(a), z - .53 * math.cos(a))] for a in np.linspace(.55, 2.35, 14)]; fl.grid(rows, flip=True); fl.grid([[(x, y - .012, w) for x, y, w in r] for r in rows])
            fl.tube([(.62, .80, z), (.90, 1.04, z)], .012, 6)
        car.add('guardabarros', fl, 'paint', mirror=True, angle=50)
        pod_faros(car, (-.42, -.14, .14, .42), 1.72, .10, .085, apoyos=False)
    car, vol = construir('buggy', S, dict(poly=rounded([(.36, .72), (.38, .665), (.60, .69), (.63, .77), (.50, .75)], .015), proy=[(.47, .70, .024), (.55, .712, .024)]), [dict(poly=rounded([(0, .705), (0, .655), (.24, .655), (.26, .705)], [0, 0, .015, .015]))],
        dict(ojos=[(.55, .96, .040), (.44, .96, .040)]), [([(-.80, .08), (.90, .05), (.50, .88), (-.70, .90)], [.05, .02, .08, .06])], puertas=[(-.62, .62)], asas=(), labio=None, canards=False, difusor=False, trim=None, escape=None, talon=.08, extra=ex, jaula=False, faldas=None, zaga=False, antena=True, esp=.8, salidas=(.10, .34, .98, 1.18), vol=(.32, .92, .20))
    for o in [o for o in car.objs if o.name.endswith('side_windows') or o.name.endswith('wheel_wells') or o.name.endswith('rear_glass')]: car.objs.remove(o); bpy.data.objects.remove(o)
    V = lienzo(car, BL); V.medio = 1.2; V.__init__(1.80, -1.70, 1.64, 1.17, BL); V.poli('S', [(1.8, 0), (1.8, 1.2), (.55, 1.2), (.0, 0)], RO); V.poli('S', [(.47, 1.2), (.38, 1.2), (-.17, 0), (-.08, 0)], NE); V.poli('T', [(1.8, -.42), (.6, -.30), (.6, .30), (1.8, .42)], RO); V.poli('T', [(1.8, .75), (1.8, 1.3), (.5, 1.3), (.5, .75)], RO, True); V.poli('S', [(-.75, 1.2), (-1.1, 0), (-1.8, 0), (-1.8, 1.2)], RO); V.poli('F', [(-1.2, 0), (1.2, 0), (1.2, 2), (-1.2, 2)], RO)
    dorsal(V, '99', -.10, .74, -.36, None, .32)
    fin(car, vol, V, sal, .48, .32, .20, 'y', x=.98, color=(168, 140, 98))

def mpv(sal):
    preparar(dict(rim=(.45, .46, .48), flap=(.02, .02, .02)))
    S = forma(2.42, -2.45, 1.60, .385, .455, 1.14, 1.90, .96, .935, (-2.36, 1.62), (-2.26, .55), .76, .90, 1.16, s=.30, capo=.05, sf=.36, sr=.40, rx=.10, rxf=.26, rxr=.10, ry=.10, rzf=.18, rzr=.07, sweepf=.20, sweepr=.04, flare=.02, tail=[(0, -.02), (.2, .02), (.8, .0), (1, 0)], pliegue=(.62, .012, .01), cab=dict(rx=.11, ry=.11, rz=.07, crown=.03, sweepf=.14, sweepr=.04, bow_f=.05, bow_r=0, barrel=-.03))
    def ex(car): f = Mesh(); f.box((0, 1.12, -1.08), (1.50, 1.24, 2.10), .05); car.add('mamparo', f, 'dash'); aletines(car, .055, .035); baca(car, -2.0, .10); barra_techo(car, 4, .62, .08, .068, .48); q = Mesh(); car.ribbon('+x', [(-2.1, .98), (-.45, .98)], .022, .006, m=q); car.add('carril', q, 'textured', mirror=True)
    car, vol = construir('mpv', S, dict(poly=rounded([(.56, .74), (.60, .66), (.84, .74), (.88, .90), (.74, .86)], [.02, .03, .03, .02, .04]), proy=[(.68, .755, .036), (.77, .79, .032)], led=[[(.59, .735), (.74, .84), (.85, .88)]]), [dict(poly=rounded([(0, .80), (0, .68), (.45, .68), (.50, .80)], [0, 0, .03, .03])), dict(poly=rounded([(0, .57), (0, .39), (.60, .39), (.65, .57)], [0, 0, .04, .04]))],
        dict(poly=Q4(.80, .84, .91, 1.22, .02), led=[[(.855, .88), (.855, 1.18)]], r=.018), [([(.20, .07), (.92, .05), (.62, .86), (.20, .88)], [.05, .02, .08, .05])], rw=([(0, .16), (.74, .16), (.74, .82), (0, .82)], .05), puertas=[(.08, 1.12), (-.96, .02)], asas=(.22, -.08), labio='textured', canards=False, difusor=False, trim=None, extra=ex, escape='uno', talon=.09, jaula=True, vol=(.44, 1.02, .98), pods=None)
    V = lienzo(car, BL); B2 = (18, 58, 150); V.poli('S', [(2.6, 0), (2.6, .92), (1.0, .92), (.2, .62), (-2.6, .62), (-2.6, 0)], B2); V.poli('S', [(2.6, .92), (1.0, .92), (.2, .62), (-2.6, .62), (-2.6, .70), (.16, .70), (.96, 1.0), (2.6, 1.0)], AM); V.poli('F', [(-1, 0), (1, 0), (1, 1), (-1, 1)], B2); V.poli('B', [(-1, 0), (1, 0), (1, .62), (-1, .62)], B2); V.poli('B', [(-1, .62), (1, .62), (1, .70), (-1, .70)], AM)
    V.texto('S', -1.12, 1.46, .20, 'ASISTENCIA', B2); V.texto('S', -1.12, 1.27, .075, 'RALLY DEL PINSAPAR', NE); V.texto('B', 0, .88, .11, 'ASISTENCIA', B2); V.texto('S', -.45, .50, .12, 'NEVADA', BL); V.texto('F', 0, .625, .06, 'NEVADA', BL); dorsal(V, '0', .58, .72, None, None, .30)
    fin(car, vol, V, sal, .385, .235, .215, 'acero')

def monster_truck(sal):
    preparar(dict(rim=(.75, .76, .78), cage=(.85, .30, .02), caliper=(.9, .65, .02)))
    S = forma(2.30, -2.35, 1.50, .82, .90, 1.98, 2.56, .98, .945, (-.90, .72), (-.70, .0), .66, 1.74, 1.98, s=1.36, capo=.04, sf=1.42, sr=1.42, rxf=.20, rxr=.12, ry=.10, rzf=.14, rzr=.08, sweepf=.13, sweepr=.05, flare=.05, flare_w=.12, hueco=.015, tail=[(0, 0), (1, 0)], top=lambda x, z: .045 * bump(x, 0, .30) * smooth(z, .75, 1.0) * (1 - smooth(z, 1.9, 2.2)))
    def ex(car):
        c, u, g, m = Mesh(), Mesh(), Mesh(), Mesh()
        for y in (1.02, 1.36): c.tube([(.42, y, 1.95), (.42, y, -1.95)], .042, 10)
        for z in (1.95, 1.0, .35, -.35, -1.0, -1.95): c.tube([(.42, 1.02, z), (.42, 1.36, z)], .032, 8); c.tube([(0, 1.02, z), (.42, 1.02, z)], .034, 8); c.tube([(0, 1.36, z), (.42, 1.36, z)], .034, 8)
        for a, b in ((1.95, 1.0), (1.0, .35), (.35, -.35), (-.35, -1.0), (-1.0, -1.95)): c.tube([(.42, 1.02, a), (.42, 1.36, b)], .024, 8)
        for z in (1.5, -1.5):
            u.tube([(0, .82, z), (1.22, .82, z)], .085, 12); u.lathe([(.0005, -.21), (.13, -.19), (.21, -.08), (.21, .08), (.13, .19), (.0005, .21)], (0, .82, z), 'z', 20)
            s = 1 if z > 0 else -1; u.tube([(.95, .74, z), (.46, 1.0, z - s * 1.05)], .034, 8); u.tube([(.80, .94, z), (.44, 1.30, z - s * .95)], .028, 8)
            for d in (.16, -.16):
                a, b = Vector((.94, .90, z + d)), Vector((.60, 1.86, z + d * 1.5)); g.tube([a, a.lerp(b, .55)], .036, 10); g.tube([a.lerp(b, .45), b], .058, 12); n = 60; m.tube([a.lerp(b, .08 + .5 * i / n) + Vector((math.cos(i * .95) * .085, 0, math.sin(i * .95) * .085)) for i in range(n + 1)], .013, 6)
        car.add('chasis_tubo', c, 'cage', mirror=True, angle=60); car.add('puentes', u, 'steel', mirror=True, angle=50); car.add('amortiguadores', g, 'alu', mirror=True, angle=50); car.add('muelles', m, 'caliper', mirror=True, angle=60)
        e = Mesh(); [e.tube([(.62, 1.62, z), (.98, 1.52, z - .03), (1.06, 1.40, z - .12)], .034, 10) for z in (.62, .50, .38, .26)]; car.add('escapes', e, 'chrome', mirror=True, angle=60)
        t = Mesh(); t.box((0, 1.985, -1.60), (1.50, .02, 1.30), .006); car.add('lona', t, 'textured'); defensa(car, 1.44, 'chrome', cuerno_=False)
        q = car.hit('+y', 0, 1.35); k, bo = Mesh(), Mesh(); k.box((0, q.y + .08, 1.30), (.34, .20, .46), .04); k.box((0, q.y + .21, 1.30), (.44, .08, .36), .03); car.add('compresor', k, 'chrome', angle=40); [bo.lathe([(.075, -.02), (.075, .05), (.055, .05), (.0005, .0)], (x, q.y + .21, 1.44 + .04), 'z', 16) for x in (-.11, .11)]; car.add('admision', bo, 'dark')
        barra_techo(car, 6, -.02, .08, .066)
    car, vol = construir('monster', S, dict(poly=rounded([(.56, 1.72), (.58, 1.57), (.86, 1.59), (.88, 1.74)], .025), proy=[(.66, 1.655, .042), (.77, 1.66, .042)], led=[[(.58, 1.70), (.85, 1.715)]]), [dict(poly=rounded([(0, 1.72), (0, 1.55), (.48, 1.55), (.50, 1.72)], [0, 0, .03, .03]), marco='chrome')],
        dict(poly=Q4(.80, 1.62, .90, 1.88, .02), led=[[(.85, 1.65), (.85, 1.85)]], r=.022), [([(-.62, .10), (.90, .06), (.42, .88), (-.55, .90)], [.05, .02, .09, .07])], puertas=[(-.62, .62)], asas=(-.46,), labio=None, canards=False, difusor=False, trim='chrome', escape=None, talon=.06, extra=ex, faldas=None, gancho=False, antena=True, bajo=False, zaga=False)
    V = lienzo(car, VI)
    for i, (c, e_) in enumerate((((225, 60, 10), 0), ((250, 140, 10), .10), ((255, 215, 40), .20))):
        p = [(2.5, 1.2)] + [q for k in range(5) for q in ((2.5 - k * .1 - e_ * .6, 1.42 + k * .10 + e_ * .2), (1.0 - k * .42 + e_ * 2.2 + (k % 2) * .35, 1.50 + k * .10), (1.7 - k * .16 + e_, 1.46 + k * .10))] + [(2.5, 2.05)]; V.poli('S', p, c)
        p = [(2.5, 0)] + [q for k in range(4) for q in ((1.9 - e_ * .5, .08 + k * .24), (.85 + e_ * 1.6 + (k % 2) * .3, .16 + k * .24), (1.7 - e_ * .5, .24 + k * .24))] + [(2.5, 1.05)]; V.poli('T', p, c, True); V.poli('F', [(-1.2, 1.0), (1.2, 1.0), (1.2, 1.58 - e_), (-1.2, 1.58 - e_)], c)
    V.texto('S', -1.45, 1.80, .13, 'COLOSO', AM); V.texto('S', .02, 1.72, .22, '8', BL); V.texto('B', 0, 1.72, .20, 'COLOSO', AM)
    fin(car, vol, V, sal, .82, .56, .36, 'mini', x=1.42, polvo=.5)

def heavy_truck(sal):
    preparar(dict(rim=(.75, .75, .76), flap=(.02, .02, .02)))
    S = forma(3.02, -3.05, 1.95, .60, .70, 1.72, 2.72, 1.18, 1.16, (1.02, 2.92), (1.08, 2.70), 1.04, 1.70, 1.74, s=.86, capo=.0, sf=.80, sr=1.0, rx=.05, rxf=.12, rxr=.05, ry=.03, rzf=.10, rzr=.04, sweepf=.07, sweepr=.01, flare=.0, hueco=0, square=True, nose=[(0, -.03), (.2, .02), (.9, .02), (1, .0)], tail=[(0, 0), (1, 0)], perfil=[(0, -.02), (.08, 0), (1, 0)], pliegue=(.55, .010, 0), hombro=[(-3.05, 1.74), (3.02, 1.74)], centro=[(-3.05, 1.75), (3.02, 1.75)], cab=dict(rx=.08, ry=.08, rz=.07, crown=.03, sweepf=.07, sweepr=.01, bow_f=.03, bow_r=0, barrel=0, roof=lambda z: 2.72), wb=.045)
    def ex(car):
        b, c, e, h = Mesh(), Mesh(), Mesh(), Mesh(); b.box((0, 2.30, -1.10), (2.34, 1.30, 3.86), .06); car.add('caja', b, 'paint', angle=30)
        for z in np.linspace(-2.7, .5, 7): c.box((1.178, 2.30, z), (.016, 1.22, .03), .004)
        for y in (1.68, 2.92): c.box((1.178, y, -1.10), (.02, .05, 3.80), .006)
        car.add('nervios', c, 'textured', mirror=True); aletines(car, .10, .05); defensa(car, 1.0, cuerno_=False); barra_techo(car, 6, 2.66, .09, .085, .86)
        e.tube([(1.10, 1.1, .86), (1.10, 2.95, .86), (1.10, 3.10, .80)], .06, 12); car.add('escape_v', e, 'steel', angle=60)
        for y in (.62, .86): h.box((1.12, y, 2.80), (.16, .03, .34), .008); h.tube([(1.19, .55, 2.66), (1.19, 1.0, 2.66)], .014, 6)
        car.add('estribos', h, 'steel', mirror=True, angle=40); u = Mesh(); u.box((0, .72, 0), (.80, .22, 5.2), .03)
        for z in (1.95, -1.95): u.tube([(-.95, .60, z), (.95, .60, z)], .075, 12); u.lathe([(.0005, -.2), (.13, -.18), (.2, -.06), (.2, .06), (.13, .18), (.0005, .2)], (0, .60, z), 'z', 18)
        car.add('bastidor', u, 'textured', angle=40); g = Mesh()
        for z in (1.95, -1.95):
            for d in (-.2, .2): g.tube([(.78, .66, z + d), (.62, 1.30, z + d * 1.3)], .045, 10)
        car.add('amortiguadores', g, 'caliper', mirror=True, angle=50); w = Mesh(); car.patch('+z', rounded([(0, 1.66), (0, 1.60), (.8, 1.60), (.8, 1.66)], [0, 0, .02, .02]), .004, m=w); car.add('visera_l', w, 'dark', mirror=True)
        v = Mesh(); v.grid([[(x, 2.62, 2.86 - .05 * (x / 1.04) ** 2) for x in spread(-1.0, 1.0, 8)], [(x, 2.56, 3.10 - .08 * (x / 1.04) ** 2) for x in spread(-1.0, 1.0, 8)]]); v.grid([[(x, 2.635, 2.86 - .05 * (x / 1.04) ** 2) for x in spread(-1.0, 1.0, 8)], [(x, 2.575, 3.10 - .08 * (x / 1.04) ** 2) for x in spread(-1.0, 1.0, 8)]], flip=True); car.add('visera', v, 'gloss')
    car, vol = construir('truck', S, dict(poly=Q4(.70, 1.05, 1.06, 1.24, .03), proy=[(.80, 1.145, .055), (.95, 1.145, .055)], led=[[(.73, 1.21), (1.03, 1.21)]]), [dict(poly=Q4(0, 1.04, .60, 1.24, .03)), dict(poly=Q4(0, 1.32, .72, 1.56, .03), malla=False, barras=((1.37, .70), (1.415, .70), (1.46, .70), (1.505, .70)))],
        dict(poly=Q4(.86, 1.12, 1.08, 1.26, .02), led=[[(.90, 1.19), (1.05, 1.19)]], r=.03), [([(-.70, .08), (.86, .08), (.80, .80), (-.70, .80)], [.06, .05, .08, .06])], ws=([(0, .06), (.93, .06), (.93, .84), (0, .84)], .05), rw=([(0, .3), (.4, .3), (.4, .7), (0, .7)], .05), marco='textured', puertas=[(1.12, 2.62)], asas=(1.30,), tirador='textured', labio='textured', canards=False, difusor=False, trim=None, extra=ex, escape=None, talon=.0, esp=1.7, esp_y=1.64, vol=(.62, 1.78, 2.42), capo_l=False, zaga=False, gancho=True, antena=False, jaula=True)
    V = lienzo(car, RO); V.__init__(3.10, -3.12, 2.98, 1.24, RO); B2 = (16, 52, 140); V.poli('S', [(.95, .7), (-.35, 3.1), (-1.35, 3.1), (-.05, .7)], BL); V.poli('S', [(-.05, .7), (-1.35, 3.1), (-3.2, 3.1), (-3.2, .7)], B2); V.poli('S', [(-.20, .7), (-1.50, 3.1), (-1.62, 3.1), (-.32, .7)], AM); V.poli('B', [(-1.3, 0), (1.3, 0), (1.3, 3), (-1.3, 3)], B2); V.poli('T', [(-1.0, -1.3), (-1.0, 1.3), (-3.2, 1.3), (-3.2, -1.3)], B2); V.poli('T', [(.9, -1.3), (.9, 1.3), (-.7, 1.3), (-.7, -1.3)], BL); V.poli('F', [(-1.3, 0), (1.3, 0), (1.3, 1.02), (-1.3, 1.02)], B2)
    V.texto('S', -2.16, 2.42, .26, 'PINSAPO', BL); V.texto('S', -2.10, 2.04, .13, 'RAID TEAM', AM); V.texto('B', 0, 2.40, .30, 'PINSAPO', BL); dorsal(V, '505', -.02, 2.30, None, None, .62); V.texto('S', 1.9, 1.56, .12, '505', BL); V.texto('F', 0, 1.665, .0601, 'PINSAPO', BL)
    fin(car, vol, V, sal, .60, .37, .30, 'acero', x=1.0, color=(168, 140, 98))

COCHES = {k: f for k, f in globals().items() if callable(f) and getattr(f, '__code__', None) and f.__code__.co_varnames[:1] == ('sal',)}
if __name__ == '__main__':
    for k in (sys.argv[2:] or COCHES): t = time.time(); COCHES[k](os.path.join(os.path.abspath(sys.argv[1]), k)); print(f'{k}: {time.time() - t:.0f} s')
