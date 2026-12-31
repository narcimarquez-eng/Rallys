class_name Tramo
extends Node3D
## El tramo: terreno, carretera y vegetación, leídos de lo que genera herramientas/generar_tramo.py.

const SUELOS := {
	"tierra": {"nombre": "Tierra", "agarre": 0.68, "rodadura": 0.032, "bache": 0.016, "polvo": Color(0.66, 0.52, 0.36), "sonido": 0.8},
	"grava": {"nombre": "Grava", "agarre": 0.74, "rodadura": 0.028, "bache": 0.02, "polvo": Color(0.62, 0.59, 0.54), "sonido": 1.0},
	"cuneta": {"nombre": "Cuneta", "agarre": 0.58, "rodadura": 0.06, "bache": 0.03, "polvo": Color(0.5, 0.4, 0.28), "sonido": 0.7},
	"asfalto": {"nombre": "Asfalto", "agarre": 0.98, "rodadura": 0.014, "bache": 0.004, "polvo": Color(0.5, 0.48, 0.45), "sonido": 0.12, "limpio": true},
	"adoquin": {"nombre": "Adoquín", "agarre": 0.84, "rodadura": 0.02, "bache": 0.012, "polvo": Color(0.52, 0.5, 0.46), "sonido": 0.4, "limpio": true},
	"losas": {"nombre": "Losas", "agarre": 0.88, "rodadura": 0.016, "bache": 0.004, "polvo": Color(0.55, 0.52, 0.47), "sonido": 0.15, "limpio": true},
	"acera": {"nombre": "Acera", "agarre": 0.86, "rodadura": 0.02, "bache": 0.006, "polvo": Color(0.55, 0.52, 0.47), "sonido": 0.2, "limpio": true},
	"hierba": {"nombre": "Hierba", "agarre": 0.55, "rodadura": 0.075, "bache": 0.03, "polvo": Color(0.45, 0.43, 0.28), "sonido": 0.45},
}
## Lo que distingue a cada tramo. árboles: [modelo, tinte de las hojas]; hierba: cuánta, 0…1; fauna: qué rebaños
const PISTAS := {
	"pinsapar": {"nombre": "Puerto del Pinsapar", "firme": "tierra y grava", "suelo": "suelo", "atlas": "atlas", "arboles": [["pinsapo", Color(0.92, 0.98, 0.72)], ["pino_pinonero", Color(1.0, 1.0, 0.88)], ["liquidambar", Color(0.95, 0.72, 0.5)]], "foto": 20.0, "matas": ["fern_02", "shrub_03"], "tinte_matas": Color(1.5, 1.6, 1.2),
		"rocas": ["rock_moss_set_01", "namaqualand_boulder_02"], "tinte_rocas": Color(2.1, 2.0, 1.9), "hierba": 1.0, "flores": 1.0, "fauna": ["alpine-ibex", "merino", "red-hind", "goat", "wild-boar", "limousin", "fallow-doe", "mouflon"]},
	"canon": {"nombre": "Cañón Rojo", "faldon": 14.0, "firme": "arena y piedra", "suelo": "canon", "atlas": "atlas_canon", "arboles": [["quiver_tree_01", Color.WHITE], ["quiver_tree_02", Color.WHITE], ["dead_quiver_trunk", Color.WHITE]], "foto": 9.0, "matas": ["shrub_03"], "tinte_matas": Color(1.7, 1.45, 0.95),
		"rocas": ["namaqualand_boulder_02", "namaqualand_boulder_03", "namaqualand_boulder_05"], "tinte_rocas": Color(2.0, 1.36, 1.0), "hierba": 0.13, "flores": 0.25, "fauna": ["goat", "mouflon", "alpine-ibex"],
		"polvo": {"tierra": Color(0.72, 0.42, 0.26), "grava": Color(0.74, 0.56, 0.38), "cuneta": Color(0.62, 0.34, 0.2), "hierba": Color(0.66, 0.42, 0.26)}},
	"moguer": {"nombre": "Moguer", "trazado": 2, "firme": "asfalto, losas y adoquín", "pueblo": true, "suelo": "moguer", "atlas": "atlas_moguer", "arboles": [["palmera_datilera", Color(1.0, 1.0, 0.85)], ["tree_small_02", Color(0.40, 0.62, 0.30)], ["pino_pinonero", Color(1.0, 1.0, 0.88)]], "foto": 15.0, "matas": [], "tinte_matas": Color.WHITE,
		"rocas": [], "tinte_rocas": Color.WHITE, "hierba": 0.0, "flores": 0.0, "fauna": [], "polvo": {"hierba": Color(0.62, 0.5, 0.36)}},
}
const TROZO := 64 # celdas por trozo de terreno
const PASOS := [1, 2, 4, 8]

var lado := 0.0
var celdas := 0
var celda := 0.0
var largo := 0.0
var puntos := PackedVector3Array()   # eje de la carretera
var semianchos := PackedFloat32Array()
var curvas := PackedFloat32Array()   # 1/m, + a la izquierda
var peraltes := PackedFloat32Array()
var firmes := PackedFloat32Array()
var alta := false
var huecos := [] # en un pueblo: metros libres a izquierda y derecha del eje, hasta la primera casa, y alto de la acera a cada lado
var pueblo: Pueblo
var _alza := 0.0 # lo que la calle va por encima del terreno
var hierba: Hierba
var circuito: Circuito
var vida: Vida
var agarre := 1.0 # lo que quita la lluvia

var _alturas := PackedFloat32Array()
var _mapa := PackedByteArray()
var cual := "pinsapar"
var pista: Dictionary = PISTAS.pinsapar
var _dir := "res://recursos/tramos/pinsapar/"
var _trozos: Array[MeshInstance3D] = []
var _niveles: Array[int] = []
var _mallas: Array[Mesh] = []
var _mat_suelo: ShaderMaterial
var _reloj := 0.0

func cargar(calidad_alta: bool, cual_ := "pinsapar") -> void:
	alta = calidad_alta; cual = cual_; pista = PISTAS[cual]; _dir = "res://recursos/tramos/%s/" % cual
	var d: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(_dir + "tramo.json"))
	lado = d.lado; celdas = int(d.celdas); celda = lado / celdas; largo = d.largo
	for p in d.puntos:
		puntos.append(Vector3(p[0], p[1], p[2])); semianchos.append(p[3]); curvas.append(p[4] / 1000.0); peraltes.append(p[5]); firmes.append(p[6])
	var n1 := celdas + 1
	var crudo := _lee("alturas", n1 * n1 * 4)
	_alturas = crudo.to_float32_array()
	_mapa = _lee("mapa", n1 * n1 * 4)
	_terreno(crudo, n1)
	_lejos(d)
	_colision(n1)
	if pista.has("pueblo"): huecos = d.huecos; _alza = 0.15; pueblo = Pueblo.new(); add_child(pueblo); pueblo.montar(self, d, alta)
	_vegetacion()
	circuito = Circuito.new(); add_child(circuito); circuito.montar(self, alta)
	vida = Vida.new(); add_child(vida); vida.montar(self, _mat_suelo, alta)

func _lee(nombre: String, tam: int) -> PackedByteArray:
	return FileAccess.get_file_as_bytes(_dir + nombre + ".bin").decompress(tam, FileAccess.COMPRESSION_GZIP)

func _lee_tabla(nombre: String) -> PackedFloat32Array:
	return FileAccess.get_file_as_bytes(_dir + nombre + ".bin").decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP).to_float32_array()

# ---------------------------------------------------------------- consultas

func altura(x: float, z: float) -> float:
	var u := clampf((x + lado * 0.5) / celda, 0.0, celdas - 0.001); var v := clampf((z + lado * 0.5) / celda, 0.0, celdas - 0.001)
	var i := int(u); var j := int(v); var fx := u - i; var fz := v - j; var k := j * (celdas + 1) + i; var w := celdas + 1
	return lerpf(lerpf(_alturas[k], _alturas[k + 1], fx), lerpf(_alturas[k + w], _alturas[k + w + 1], fx), fz) + _alza

## Tipo de suelo en un punto, de los de SUELOS
func suelo(x: float, z: float) -> String:
	var u := clampi(roundi((x + lado * 0.5) / celda), 0, celdas); var v := clampi(roundi((z + lado * 0.5) / celda), 0, celdas)
	var k := (v * (celdas + 1) + u) * 4
	var borde := absf(_mapa[k] - 127.5) / 10.0 - _mapa[k + 1] / 20.0
	if pueblo: return ("asfalto" if _mapa[k + 2] < 64 else "adoquin" if _mapa[k + 2] < 192 else "losas") if borde < 0.05 else "acera" if borde < 2.5 or _mapa[k + 3] > 90 else "hierba"
	if borde > 2.4: return "hierba"
	if borde > 0.3: return "cuneta"
	return "grava" if _mapa[k + 2] > 127 else "tierra"

func polvo(tipo: String) -> Color: return pista.get("polvo", {}).get(tipo, SUELOS[tipo].polvo)
func n() -> int: return puntos.size()
func indice(s: float) -> int: return posmod(int(s / largo * n()), n())
## En un pueblo, metros del borde de la calzada a la pared más cercana de ese lado (1 izquierda, −1 derecha), mirando también los puntos vecinos
func margen(i: int, l: int) -> float: return range(i - 2, i + 3).reduce(func(m, k): return minf(m, huecos[posmod(k, n())][0 if l > 0 else 1] - semianchos[posmod(k, n())]), 99.0)
## Dónde se pisa de verdad junto al punto i: en un pueblo, encima de la acera
func pie(p: Vector3, i: int) -> float:
	if not pueblo: return altura(p.x, p.z)
	var r := rumbo(i); var d := p - punto(i); var a := clampf(d.dot(r) / paso(), -1.0, 1.0); var l := d.dot(Vector3.UP.cross(r).normalized())
	return lerpf(punto(i).y, punto(i + (1 if a > 0.0 else -1)).y, absf(a)) + (lerpf(huecos[posmod(i, n())][2 if l > 0.0 else 3], huecos[posmod(i + (1 if a > 0.0 else -1), n())][2 if l > 0.0 else 3], absf(a)) + 0.005 if absf(l) > semianchos[posmod(i, n())] else 0.0)
func paso() -> float: return largo / n()
func punto(i: int) -> Vector3: return puntos[posmod(i, n())]
func rumbo(i: int) -> Vector3: return (punto(i + 1) - punto(i - 1)).normalized()

## Índice del eje más cercano, buscando alrededor de uno conocido (−1: por toda la pista)
func cercano(p: Vector3, desde := -1, radio := 25) -> int:
	var mejor := 0; var dm := INF
	var a := 0 if desde < 0 else desde - radio; var b := n() if desde < 0 else desde + radio + 1
	for k in range(a, b):
		var q := punto(k); var dd := (q.x - p.x) ** 2 + (q.z - p.z) ** 2
		if dd < dm: dm = dd; mejor = posmod(k, n())
	return mejor

## Colocación sobre la pista, mirando hacia delante (+z del coche)
func salida(i: int, lateral := 0.0) -> Transform3D:
	var t := rumbo(i); var z := t
	var x := Vector3.UP.cross(z).normalized()
	x = (x + Vector3.UP * peraltes[posmod(i, n())]).normalized()
	var y := z.cross(x).normalized()
	var p := punto(i) + x * lateral
	p.y = altura(p.x, p.z)
	return Transform3D(Basis(x, y, z), p)

# ---------------------------------------------------------------- terreno

func _malla_trozo(paso_: int, cuantas: int, tam: float) -> ArrayMesh:
	# Rejilla plana con un faldón alrededor que tapa las juntas entre niveles
	var m := cuantas / paso_; var v := PackedVector3Array(); var ix := PackedInt32Array(); var w := m + 3; var c := tam / cuantas * paso_
	for j in range(-1, m + 2):
		for i in range(-1, m + 2):
			var f := i < 0 or j < 0 or i > m or j > m
			v.append(Vector3(clampi(i, 0, m) * c, -float(pista.get("faldon", 0.35)) * paso_ if f else 0.0, clampi(j, 0, m) * c))
	for j in m + 2:
		for i in m + 2:
			var a := j * w + i
			ix.append_array([a, a + 1, a + w, a + 1, a + w + 1, a + w])
	var ar := []; ar.resize(Mesh.ARRAY_MAX); ar[Mesh.ARRAY_VERTEX] = v; ar[Mesh.ARRAY_INDEX] = ix
	var r := ArrayMesh.new(); r.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, ar)
	return r

func _material_suelo(alt: PackedByteArray, nor: PackedByteArray, n1: int, tam: float) -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://sombreadores/terreno.gdshader")
	m.set_shader_parameter("alturas", ImageTexture.create_from_image(Image.create_from_data(n1, n1, false, Image.FORMAT_RF, alt)))
	var inor := Image.create_from_data(n1, n1, false, Image.FORMAT_RGBA8, nor); inor.generate_mipmaps()
	m.set_shader_parameter("normales", ImageTexture.create_from_image(inor))
	var t := "2048" if alta and ResourceLoader.exists("res://recursos/terreno/%s_color_2048.webp" % pista.suelo) else "1024"
	m.set_shader_parameter("suelo_color", load("res://recursos/terreno/%s_color_%s.webp" % [pista.suelo, t]))
	m.set_shader_parameter("suelo_normal", load("res://recursos/terreno/%s_normal_%s.webp" % [pista.suelo, t]))
	m.set_shader_parameter("lado", tam); m.set_shader_parameter("celdas", float(n1 - 1)); m.set_shader_parameter("detalle", alta); m.set_shader_parameter("desierto", cual == "canon"); m.set_shader_parameter("rebote", 0.55 if RenderingServer.get_current_rendering_method() == "gl_compatibility" else 0.08); m.set_shader_parameter("pueblo", pista.has("pueblo"))
	return m

func _terreno(crudo: PackedByteArray, n1: int) -> void:
	_mat_suelo = _material_suelo(crudo, _lee("normales", n1 * n1 * 4), n1, lado)
	_mat_suelo.set_shader_parameter("mapa", ImageTexture.create_from_image(Image.create_from_data(n1, n1, false, Image.FORMAT_RGBA8, _mapa)))
	for p in PASOS:
		var m := _malla_trozo(p, TROZO, TROZO * celda); m.surface_set_material(0, _mat_suelo); _mallas.append(m)
	for j in celdas / TROZO:
		for i in celdas / TROZO:
			var lo := INF; var hi := -INF
			for b in range(0, TROZO + 1, 4):
				for a in range(0, TROZO + 1, 4):
					var h := _alturas[(j * TROZO + b) * n1 + i * TROZO + a]; lo = minf(lo, h); hi = maxf(hi, h)
			var t := MeshInstance3D.new(); t.mesh = _mallas[3]
			t.position = Vector3(i * TROZO * celda - lado / 2, 0, j * TROZO * celda - lado / 2)
			t.custom_aabb = AABB(Vector3(0, lo - 6, 0), Vector3(TROZO * celda, hi - lo + 12, TROZO * celda))
			t.set_meta("centro", t.position + Vector3(TROZO * celda / 2, (lo + hi) / 2, TROZO * celda / 2))
			t.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
			add_child(t); _trozos.append(t); _niveles.append(3)

func _lejos(d: Dictionary) -> void:
	var nl := int(d.lejos_celdas); var tam: float = d.lejos_lado
	var m := _material_suelo(_lee("lejos", (nl + 1) * (nl + 1) * 4), _lee("lejos_normales", (nl + 1) * (nl + 1) * 4), nl + 1, tam)
	m.set_shader_parameter("lejano", true)
	var paso_ := 80; var mallas := [1, 4].map(func(p): var q := _malla_trozo(p, paso_, tam / nl * paso_); q.surface_set_material(0, m); return q)
	for j in nl / paso_:
		for i in nl / paso_:
			var t := MeshInstance3D.new(); t.mesh = mallas[0 if nl <= 320 or maxf(absf(i - nl / paso_ / 2.0 + 0.5), absf(j - nl / paso_ / 2.0 + 0.5)) < 2.0 else 1]; t.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			t.position = Vector3(i * paso_ * tam / nl - tam / 2, 0, j * paso_ * tam / nl - tam / 2)
			t.custom_aabb = AABB(Vector3(0, -200, 0), Vector3(paso_ * tam / nl, 1500, paso_ * tam / nl))
			t.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
			add_child(t)

func _process(dt: float) -> void:
	_reloj -= dt
	if _reloj > 0.0: return
	_reloj = 0.2
	var cam := get_viewport().get_camera_3d()
	if cam: ajustar_detalle(cam.global_position)

func ajustar_detalle(p: Vector3) -> void:
	var f := (1.5 if alta else 1.0) * (1.35 if pista.has("faldon") else 1.0) # paredes: con triángulos grandes se ven los picos
	for k in _trozos.size():
		var c: Vector3 = _trozos[k].get_meta("centro"); var dd := p.distance_to(c)
		var nivel := 0 if dd < 120 * f else (1 if dd < 230 * f else (2 if dd < 420 * f or pista.has("faldon") else 3))
		if nivel != _niveles[k]: _niveles[k] = nivel; _trozos[k].mesh = _mallas[nivel]

func _colision(n1: int) -> void:
	var f := HeightMapShape3D.new(); f.map_width = n1; f.map_depth = n1
	var e := PackedFloat32Array(); e.resize(_alturas.size())
	for i in e.size(): e[i] = _alturas[i] / celda
	f.map_data = e
	var c := CollisionShape3D.new(); c.shape = f; c.scale = Vector3.ONE * celda
	var b := StaticBody3D.new(); b.add_child(c); b.collision_layer = 1; add_child(b)
	var fis := PhysicsMaterial.new(); fis.friction = 0.5; b.physics_material_override = fis

# ---------------------------------------------------------------- vegetación

func _mallas_de(ruta: String) -> Array:
	var r := []; var e: Node = (load(ruta) as PackedScene).instantiate()
	for m in e.find_children("*", "MeshInstance3D", true, false):
		var mi: MeshInstance3D = m
		var t := mi.transform; var q := mi.get_parent()
		while q and q is Node3D: t = q.transform * t; q = q.get_parent()
		r.append([mi.mesh, t, String(mi.name)])
	e.free()
	return r

static func follaje(tex: Texture2D, viento: float, arriba: float, hasta := 0.0, tinte := Color.WHITE, corte := 0.4, copa := false) -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://sombreadores/%s.gdshader" % ("copa" if copa else "follaje"))
	m.set_shader_parameter("color_tex", tex); m.set_shader_parameter("viento", viento); m.set_shader_parameter("hacia_arriba", arriba)
	m.set_shader_parameter("hasta", hasta); m.set_shader_parameter("tinte", tinte); m.set_shader_parameter("corte", corte)
	return m

func _siembra(tabla: PackedFloat32Array, tam: float, hecho: Callable) -> void:
	# reparte las matas en cuadros de «tam» metros y llama a hecho(tipo, transforms, centro)
	var g := {}
	for k in range(0, tabla.size(), 6):
		var c := Vector3i(floori(tabla[k] / tam), floori(tabla[k + 2] / tam), int(tabla[k + 5]))
		if not g.has(c): g[c] = []
		var b := Basis(Vector3.UP, tabla[k + 3]).scaled(Vector3.ONE * tabla[k + 4])
		g[c].append(Transform3D(b, Vector3(tabla[k], tabla[k + 1], tabla[k + 2])))
	for c in g: hecho.call(c.z, g[c])

func _multi(malla: Mesh, base: Transform3D, ts: Array, desde: float, hasta: float, sombra: bool, material: Material = null) -> void:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = malla; mm.instance_count = ts.size()
	# centro propio: la distancia para mostrar u ocultar se mide desde ahí
	var o := Vector3.ZERO
	for t in ts: o += t.origin
	o /= ts.size()
	for i in ts.size():
		var t: Transform3D = ts[i]; t.origin -= o; mm.set_instance_transform(i, t * base)
	var ni := MultiMeshInstance3D.new(); ni.multimesh = mm; ni.position = o
	ni.visibility_range_begin = desde; ni.visibility_range_end = hasta
	ni.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if sombra else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if material: ni.material_override = material
	if not sombra or malla.surface_get_material(0) is ShaderMaterial or material: ni.lod_bias = 100.0 # las hojas no se simplifican: se rompen
	ni.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
	add_child(ni)

func _vegetacion() -> void:
	var cambio := 130.0 if alta else 62.0
	# árboles: modelo cerca, foto que mira a la cámara lejos
	var tintes: Array = pista.arboles.map(func(a): return a[1]); var modelos := []; var fotos := []
	for nom in pista.arboles.map(func(a): return a[0]):
		var ms := _mallas_de("res://recursos/arboles/%s.glb" % nom)
		for m in ms:
			for s in m[0].get_surface_count():
				var mat := m[0].surface_get_material(s) as BaseMaterial3D
				if mat and mat.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED: m[0].surface_set_material(s, follaje(mat.albedo_texture, 0.008, 0.45, 0.0, tintes[modelos.size()], 0.4, true))
		modelos.append(ms)
		var q := QuadMesh.new(); var foto: Texture2D = load("res://recursos/arboles/%s_foto.png" % nom)
		var alto: float = pista.foto; q.size = Vector2(alto * foto.get_width() / foto.get_height(), alto); q.center_offset = Vector3(0, alto * 0.48, 0)
		var im := ShaderMaterial.new(); im.shader = load("res://sombreadores/impostor.gdshader"); im.set_shader_parameter("foto", foto); im.set_shader_parameter("desde", cambio); im.set_shader_parameter("tinte", tintes[fotos.size()]); q.material = im
		fotos.append(q)
	var arboles := _lee_tabla("arboles")
	_siembra(arboles, 32.0, func(tipo: int, ts: Array):
		for m in modelos[tipo]: _multi(m[0], m[1], ts, 0.0, cambio + 23.0, true)) # (23 m: media diagonal del cuadro)
	_siembra(arboles, 128.0, func(tipo: int, ts: Array): _multi(fotos[tipo], Transform3D.IDENTITY, ts, 0.0, 0.0, false))
	# troncos con los que se choca: solo los que quedan cerca de la carretera
	var b := StaticBody3D.new(); b.collision_layer = 2; b.add_to_group("troncos"); add_child(b)
	var cil := CylinderShape3D.new(); cil.radius = 0.28; cil.height = 5.0
	for k in range(0, arboles.size(), 6):
		var p := Vector3(arboles[k], arboles[k + 1] + 2.3, arboles[k + 2])
		if _cerca(p.x, p.z): var c := CollisionShape3D.new(); c.shape = cil; c.position = p; b.add_child(c)
	# matas: 4 helechos y 4 arbustos
	var mat_h := []
	var lej_m := 95.0 if alta else 48.0
	for q in pista.matas:
		var hojas := follaje(load("res://recursos/naturaleza/%s.webp" % q), 0.05, 0.6, 0.0, pista.tinte_matas)
		for m in _mallas_de("res://recursos/naturaleza/%s.glb" % q): m.append(hojas); mat_h.append(m)
	_siembra(_lee_tabla("matas"), 32.0, func(tipo: int, ts: Array):
		tipo %= mat_h.size(); _multi(mat_h[tipo][0], _al_origen(mat_h[tipo]), ts, 0.0, lej_m, alta, mat_h[tipo][3]))
	# rocas
	var ro := []
	for q in pista.rocas: ro += _mallas_de("res://recursos/naturaleza/%s.glb" % q)
	for r in ro: (r[0].surface_get_material(0) as BaseMaterial3D).albedo_color = pista.tinte_rocas # sus fotos son muy oscuras
	var rocas := _lee_tabla("rocas")
	_siembra(rocas, 64.0, func(tipo: int, ts: Array): tipo %= ro.size(); _multi(ro[tipo][0], _al_origen(ro[tipo]), ts, 0.0, 260.0 if alta else 150.0, true))
	var piedra := StaticBody3D.new(); piedra.collision_layer = 2; add_child(piedra); var formas := {}
	for k in range(0, rocas.size(), 6):
		var t := int(rocas[k + 5]) % ro.size(); var e := rocas[k + 4]
		if e < 0.34 or not _cerca(rocas[k], rocas[k + 2]): continue # (los cantos no paran un coche)
		var bb: AABB = ro[t][0].get_aabb()
		if bb.size.y * e < 0.35: continue # las piedras pequeñas no paran el coche
		if not formas.has(t): formas[t] = ro[t][0].create_convex_shape(true, true)
		var c := CollisionShape3D.new(); c.shape = formas[t]
		c.transform = Transform3D(Basis(Vector3.UP, rocas[k + 3]).scaled(Vector3.ONE * e), Vector3(rocas[k], rocas[k + 1], rocas[k + 2])) * _al_origen(ro[t]); piedra.add_child(c)
	# hierba: briznas alrededor de la cámara y, de la tabla, unas cuantas matas altas
	if pista.hierba <= 0.0: return
	hierba = Hierba.new(); add_child(hierba); hierba.montar(self, _mat_suelo, alta)
	var lej_h := 70.0 if alta else 36.0; var parte := 0.32 if alta else 0.22; var mata_h := hierba.de_matas(_mat_suelo, lej_h); var mallas_h := []
	for i in 4: mallas_h.append(Hierba.mata(20 + i, alta))
	var cuenta := [0]
	_siembra(_lee_tabla("hierba"), 24.0, func(_tipo: int, ts: Array):
		ts = ts.filter(func(t): return fmod(absf(t.origin.x * 7.13), 1.0) < parte)
		cuenta[0] += 1
		if ts.size(): _multi(mallas_h[cuenta[0] % 4], Transform3D.IDENTITY, ts, 0.0, lej_h + 17.0, false, mata_h))

func _al_origen(m: Array) -> Transform3D: # los juegos de Poly Haven traen las piezas en fila: se centran
	var bb: AABB = m[1] * (m[0] as Mesh).get_aabb(); var t: Transform3D = m[1]
	t.origin -= Vector3(bb.get_center().x, bb.position.y, bb.get_center().z)
	return t

func _cerca(x: float, z: float) -> bool:
	var u := clampi(roundi((x + lado * 0.5) / celda), 0, celdas); var v := clampi(roundi((z + lado * 0.5) / celda), 0, celdas)
	for d in [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [4, 4], [-4, 4], [4, -4], [-4, -4]]:
		var k := (clampi(v + d[1], 0, celdas) * (celdas + 1) + clampi(u + d[0], 0, celdas)) * 4
		if _mapa[k] > 1 and _mapa[k] < 254: return true
	return false
