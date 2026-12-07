#!/usr/bin/env python3
"""Saca de pista/tramo.json lo poco que el rally necesita cuando el mundo lo
dibuja el visor de Moguer-3d: el eje, el firme, los controles y los muros con
los que choca el coche. Todo lo demas (terreno, casas, fachadas, balcones,
arbolado) lo pone ya el visor, asi que aqui sobra.

Las coordenadas se pasan al marco del visor continuo de Moguer-3d:
    X = E - 691697.0        Z = -(N - 4127550.0)
"""
import json
import math
import os

CX0, CY0 = 691697.0, 4127550.0
DIST_MURO = 34.0          # muros a mas de esto del eje no se tocan nunca

aqui = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = json.load(open(os.path.join(aqui, 'pista', 'tramo.json')))
x0, y0 = P['caja'][0], P['caja'][1]
dX, dZ = x0 - CX0, CY0 - y0          # X = x + dX ; Z = dZ - y

eje = [[round(p[0] + dX, 2), round(dZ - p[1], 2), round(p[2], 2)] for p in P['eje']]

# rejilla del eje para medir distancias deprisa
CEL = 40.0
rej = {}
for i, p in enumerate(eje):
    rej.setdefault((int(p[0] // CEL), int(p[1] // CEL)), []).append(i)

def cerca(x, z, lim):
    cx, cz = int(x // CEL), int(z // CEL)
    r = int(lim // CEL) + 1
    m = lim * lim
    for a in range(cx - r, cx + r + 1):
        for b in range(cz - r, cz + r + 1):
            for i in rej.get((a, b), ()):
                p = eje[i]
                d = (p[0] - x) ** 2 + (p[1] - z) ** 2
                if d < m:
                    return True
    return False

muros = []
for c in P['casas']:
    r = c['r']
    for k in range(len(r)):
        a, b = r[k], r[(k + 1) % len(r)]
        ax, az = a[0] + dX, dZ - a[1]
        bx, bz = b[0] + dX, dZ - b[1]
        if not (cerca(ax, az, DIST_MURO) or cerca(bx, bz, DIST_MURO)):
            continue
        muros.append([round(ax, 2), round(az, 2), round(bx, 2), round(bz, 2)])

# quitar repetidos (las zonas de Moguer-3d traen casas de las vecinas)
vis, limpio = set(), []
for m in muros:
    k = tuple(sorted([(m[0], m[1]), (m[2], m[3])]))
    if k in vis:
        continue
    vis.add(k)
    limpio.append(m)

sal = {
    'nombre': P['nombre'],
    'largo': P['largo'],
    'salida': P['salida'],
    'marco': {'cx0': CX0, 'cy0': CY0},
    'eje': eje,
    'tramos': P['tramos'],
    'controles': P['controles'],
    'hitos': P['hitos'],
    'muros': limpio,
}
destino = os.path.join(aqui, 'pista', 'visor.json')
json.dump(sal, open(destino, 'w'), separators=(',', ':'), ensure_ascii=False)
print('%d puntos de eje, %d tramos, %d muros -> %s (%.1f MB)' % (
    len(eje), len(P['tramos']), len(limpio), destino,
    os.path.getsize(destino) / 1e6))
