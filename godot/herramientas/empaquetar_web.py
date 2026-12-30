"""Parte la exportación web de Godot en paquetes comprimidos y monta la página para publicarla como artefacto.
  godot --headless --path . --export-release Web salida/web/index.html
  python3 herramientas/empaquetar_web.py            → salida/artefacto/
juego.pck: todo menos lo demás · texturas_s3tc/etc2.pck: las de PC o las de móvil · coches.pck: todos menos el WRC · canon*.pck y moguer*.pck: los otros tramos"""
import gzip, json, os, re, shutil, struct, subprocess, sys, tempfile
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); WEB = RAIZ + '/salida/web/'; SAL = RAIZ + '/salida/artefacto/'
f = open(WEB + 'index.pck', 'rb'); assert f.read(4) == b'GDPC'; ver = struct.unpack('<4I', f.read(16)); f.read(4); base, dir_ = struct.unpack('<2Q', f.read(16)); assert ver[0] >= 3
f.seek(dir_); lista = []
for _ in range(struct.unpack('<I', f.read(4))[0]):
    n, = struct.unpack('<I', f.read(4)); ruta = f.read(n).rstrip(b'\0').decode(); o, t = struct.unpack('<2Q', f.read(16)); f.read(20); lista.append((ruta.removeprefix('res://'), base + o, t))
assert not any(x[0].startswith('salida/') for x in lista), 'la exportación se ha llevado la carpeta salida/'
# qué archivos importados son de los coches que no van en el paquete principal
def leer(x): f.seek(x[1]); return f.read(x[2])
de_coches = set()
for x in lista:
    if re.match(r'recursos/coches/(?!rally_wrc/)[^/]+/', x[0]):
        de_coches.add(x[0])
        if x[0].endswith('.import'): de_coches |= set(re.findall(r'res://(\.godot/imported/[^"]+)', leer(x).decode()))
de_wrc = set()
for x in lista:
    if x[0].startswith('recursos/coches/rally_wrc/') and x[0].endswith('.import'): de_wrc |= set(re.findall(r'res://(\.godot/imported/[^"]+)', leer(x).decode()))
TRAMOS = {'canon': r'recursos/(tramos/canon/|terreno/canon_|circuito/atlas_canon|arboles/(dead_)?quiver_|naturaleza/namaqualand_boulder_0[35])',
          'moguer': r'recursos/(tramos/moguer/|terreno/(moguer|casas)_|circuito/atlas_moguer|arboles/(palmera_|tree_small_)|edificios/)'}
de_tramo = {}
for x in lista:
    for t, cuales in TRAMOS.items():
        if not re.match(cuales, x[0]): continue
        de_tramo[x[0]] = t
        if x[0].endswith('.import'): de_tramo.update((a, t) for a in re.findall(r'res://(\.godot/imported/[^"]+)', leer(x).decode()))
def paquete(r):
    if r in de_coches - de_wrc: return 'coches'
    m = re.search(r'\.(s3tc|etc2)\.ctex(array)?$', r)
    if r in de_tramo: return de_tramo[r] + ('_' + m[1] if m else '')
    return 'texturas_' + m[1] if m else 'juego'
shutil.rmtree(SAL, ignore_errors=True); os.makedirs(SAL); tmp = tempfile.mkdtemp(); planes = {}
for i, x in enumerate(lista):
    p = f'{tmp}/{i}'; open(p, 'wb').write(leer(x)); planes.setdefault(paquete(x[0]), []).append(['res://' + x[0], p])
json.dump({f'{tmp}/{k}.pck': v for k, v in planes.items()}, open(tmp + '/plan.json', 'w'))
open(tmp + '/e.gd', 'w').write('''extends SceneTree
func _init() -> void:
	var plan: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("%s/plan.json"))
	for k in plan:
		var p := PCKPacker.new(); assert(p.pck_start(k) == OK)
		for a in plan[k]: assert(p.add_file(a[0], a[1]) == OK)
		p.flush()
	quit()
''' % tmp)
subprocess.run(['godot', '--headless', '--path', tmp, '--script', tmp + '/e.gd'], check=True, capture_output=True)
pesos = {}; TROZO = 28 * 2 ** 20 # el artefacto admite 32 MB por archivo
for nom, origen in [('index.wasm', WEB + 'index.wasm')] + [(k + '.pck', f'{tmp}/{k}.pck') for k in planes]:
    d = open(origen, 'rb').read(); z = gzip.compress(d, 9, mtime=0); n = -(-len(z) // TROZO); sal = [nom.replace('.', '_') + (f'_{i + 1}' if n > 1 else '') + '.bin' for i in range(n)]
    for i, a in enumerate(sal): open(SAL + a, 'wb').write(z[i * TROZO:(i + 1) * TROZO])
    pesos[nom] = {'archivos': sal, 'bytes': len(d), 'gz': len(z)}; print(nom.ljust(20), f'{len(d)/1e6:6.1f} MB → {len(z)/1e6:5.1f} MB')
for a in ['index.js', 'index.audio.worklet.js', 'index.audio.position.worklet.js']: shutil.copy(WEB + a, SAL)
shutil.copy(RAIZ + '/web/cartel.jpg', SAL)
html = open(RAIZ + '/web/artefacto.html').read().replace('/*PESOS*/', json.dumps(pesos)); open(SAL + 'index.html', 'w').write(html); shutil.rmtree(tmp)
print('total', round(sum(os.path.getsize(SAL + a) for a in os.listdir(SAL)) / 1e6, 1), 'MB en', SAL)
