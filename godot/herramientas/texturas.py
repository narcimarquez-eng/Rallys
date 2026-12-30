#!/usr/bin/env python3
"""Baja de Poly Haven (CC0) las texturas del suelo y el cielo y las empaqueta para el sombreador del terreno.
Uso: python3 texturas.py <carpeta de descargas> [moguer | canon]   (sin lo segundo, los tramos de campo)
  suelo_color_*.png  → 6 capas en vertical: rgb = color, a = altura (para mezclar capas por relieve)
  suelo_normal_*.png → 6 capas en vertical: rg = normal (OpenGL), b = rugosidad, a = oclusión"""
import sys, os, json, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
CANON = ['red_sand', 'sandy_gravel_02', 'cliff_side', 'red_dirt_mud_01', 'dry_ground_rocks', 'red_mud_stones']   # el otro tramo
# Moguer. Suelo: campo, cemento, losas, asfalto, adoquín, acera. Casas: cal, madera, teja, ladrillo, piedra, cal vieja
MOGUER = ['dry_ground_rocks', 'concrete_floor_worn_001', 'large_grey_tiles', 'asphalt_02', 'cobblestone_floor_04', 'concrete_pavement']
CASAS = ['white_plaster_rough_01', 'wood_planks', 'clay_roof_tiles_02', 'brick_wall_001', 'large_floor_tiles_02', 'worn_plaster_wall']
CAPAS = ['rocky_terrain_02', 'grass_ground', 'rock_face_03', 'gravelly_sand', 'rocky_trail', 'brown_mud_dry']
CIELO = 'kloofendal_48d_partly_cloudy_puresky'
tmp = sys.argv[1]; aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'recursos')
os.makedirs(tmp, exist_ok=True)
UA = {'User-Agent': 'curl/8'}
def baja(u, o):
    if not os.path.exists(o):
        d = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90).read(); open(o, 'wb').write(d)
    return o
def ficha(a): return json.loads(urllib.request.urlopen(urllib.request.Request('https://api.polyhaven.com/files/' + a, headers=UA)).read())
def una(a):
    f = ficha(a); r = {}
    for k, n in (('Diffuse', 'c'), ('nor_gl', 'n'), ('Rough', 'r'), ('AO', 'o'), ('Displacement', 'h')):
        if k in f: r[n] = baja(f[k]['2k']['jpg']['url'], f'{tmp}/{a}_{n}.jpg')
    return r
def suelo(capas, nombre, tam):
    with ThreadPoolExecutor(6) as e: F = list(e.map(una, capas))
    C = Image.new('RGBA', (tam, tam * 6)); N = Image.new('RGBA', (tam, tam * 6))
    for i, f in enumerate(F):
        ab = lambda n, m: Image.open(f[n]).convert(m).resize((tam, tam), Image.LANCZOS) if n in f else Image.new(m, (tam, tam), 255)
        c = ab('c', 'RGB'); h = ab('h', 'L'); lo, hi = h.getextrema(); h = h.point(lambda v: int((v - lo) * 255 / max(1, hi - lo)))
        n = ab('n', 'RGB').split()
        C.paste(Image.merge('RGBA', (*c.split(), h)), (0, i * tam)); N.paste(Image.merge('RGBA', (n[0], n[1], ab('r', 'L'), ab('o', 'L'))), (0, i * tam))
    C.save(f'{aqui}/terreno/{nombre}_color_{tam}.webp', quality=92, exact=True); N.save(f'{aqui}/terreno/{nombre}_normal_{tam}.webp', quality=93, exact=True)
if sys.argv[2:] == ['moguer']: suelo(MOGUER, 'moguer', 1024); suelo(MOGUER, 'moguer', 2048); suelo(CASAS, 'casas', 1024); suelo(CASAS, 'casas', 512); os.remove('recursos/terreno/casas_normal_1024.webp'); os.remove('recursos/terreno/casas_color_512.webp'); sys.exit()
for tam in (1024, 2048): suelo(CANON, 'canon', tam)
if len(sys.argv) > 2: sys.exit()   # (con un segundo argumento, solo el cañón)
for tam in (1024, 2048): suelo(CAPAS, 'suelo', tam)
# plantas: color + transparencia en una imagen (Poly Haven los da por separado)
import numpy as np
from PIL import ImageFilter
for a, claves in (('fern_02', ('Diffuse',)), ('shrub_03', ('Diffuse',))):
    f = ficha(a); al = np.asarray(Image.open(baja(f['Alpha']['1k']['png']['url'], f'{tmp}/{a}_alfa.png'))).astype(float); al = (al / al.max()).clip(0, 1)
    for k in claves:
        c = np.asarray(Image.open(baja(f[k]['1k']['jpg']['url'], f'{tmp}/{a}_{k}.jpg')).convert('RGB')).astype(float); c = c * (al[..., None] > .5)
        for r in (2, 6, 20, 60): # el color se extiende por lo transparente para que no salga un borde oscuro
            m = (c.sum(2) > 0).astype(np.uint8) * 255; d = np.asarray(Image.fromarray(m).filter(ImageFilter.BoxBlur(r))).astype(float)[..., None] / 255
            b = np.asarray(Image.fromarray(c.astype(np.uint8)).filter(ImageFilter.BoxBlur(r))).astype(float) / np.maximum(d, .02); c = np.where(m[..., None] > 0, c, b.clip(0, 255))
        Image.fromarray(np.dstack([c, al * 255]).astype(np.uint8), 'RGBA').save(f"{aqui}/naturaleza/{a}{'_seca' if k == 'dry_diff' else ''}.webp", quality=90, exact=True)
f = ficha(CIELO)['hdri']
baja(f['2k']['hdr']['url'], f'{aqui}/cielo/cielo_2k.hdr'); baja(f['4k']['hdr']['url'], f'{aqui}/cielo/cielo_4k.hdr')
