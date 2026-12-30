class_name Hierba
extends Node3D
## Hierba de briznas: tres alfombras de cuadros que siguen a la cámara (tupida, media y lejana) y matas altas fijas.

var tramo: Tramo
var coche: Coche
var _mats: Array[ShaderMaterial] = []
var _capas: Array[Dictionary] = []

func montar(t: Tramo, suelo: ShaderMaterial, alta: bool) -> void:
	tramo = t
	# [alcance m, lado del cuadro m, briznas por m², tramos por brizna, largo, ancho]
	var capas := [[17.0, 4.0, 210.0, 4, 0.20, 0.0042], [46.0, 11.0, 52.0, 3, 0.27, 0.0052], [105.0, 24.0, 12.0, 2, 0.32, 0.0066]] if alta \
		else [[8.5, 3.0, 150.0, 3, 0.20, 0.0058], [26.0, 8.0, 32.0, 2, 0.27, 0.0090], [58.0, 16.0, 7.0, 1, 0.32, 0.0150]]
	for c in capas:
		var m := _material(suelo, c[0], false); var malla := _alfombra(c); malla.surface_set_material(0, m)
		var r := ceili(c[0] / c[1]); var piezas := []
		for j in range(-r, r + 1):
			for i in range(-r, r + 1):
				if Vector2(maxf(0.0, absf(i) - 1.0), maxf(0.0, absf(j) - 1.0)).length() * c[1] > c[0]: continue
				var n := MeshInstance3D.new(); n.mesh = malla; n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; n.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
				add_child(n); piezas.append([n, i, j])
		_capas.append({"lado": c[1], "piezas": piezas, "en": Vector2i(999999, 0)})

func _material(suelo: ShaderMaterial, alcance: float, mata: bool) -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://sombreadores/hierba.gdshader")
	for p in ["alturas", "normales", "mapa", "lado", "celdas"]: m.set_shader_parameter(p, suelo.get_shader_parameter(p))
	m.set_shader_parameter("alcance", alcance); m.set_shader_parameter("mata", mata); m.set_shader_parameter("cuanta", tramo.pista.hierba); m.set_shader_parameter("luz", 1.7 if RenderingServer.get_current_rendering_method() == "gl_compatibility" else 1.0); _mats.append(m); return m

## Material para las matas altas, que se siembran con la tabla del tramo
func de_matas(suelo: ShaderMaterial, alcance: float) -> ShaderMaterial: return _material(suelo, alcance, true)

static func _malla(briznas: Array) -> ArrayMesh: # brizna: [raíz x, raíz z, azar, largo, ancho, caída x, caída z, azar2, espiga, tramos]
	var v := PackedVector3Array(); var uv := PackedVector2Array(); var c0 := PackedFloat32Array(); var c1 := PackedFloat32Array(); var ind := PackedInt32Array()
	for b in briznas:
		var s: int = b[9]; var k := v.size()
		for i in s + 1:
			var t := float(i) / s; if b[8]: t = [0.0, 0.33, 0.66, 0.72, 0.9, 1.0][i]
			for l in ([0.0] if i == s else [-1.0, 1.0]):
				v.append(Vector3(b[0] + b[5] * b[3] * t * t, b[3] * t, b[1] + b[6] * b[3] * t * t)); uv.append(Vector2(l, b[7] + (1.0 if b[8] else 0.0)))
				c0.append_array([b[0], b[1], t, b[2]]); c1.append_array([b[3], b[4], b[5], b[6]])
		for i in s - 1: ind.append_array([k + i * 2, k + i * 2 + 1, k + i * 2 + 2, k + i * 2 + 1, k + i * 2 + 3, k + i * 2 + 2])
		ind.append_array([k + s * 2 - 2, k + s * 2 - 1, k + s * 2])
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = v; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_CUSTOM0] = c0; a[Mesh.ARRAY_CUSTOM1] = c1; a[Mesh.ARRAY_INDEX] = ind
	var no := PackedVector3Array(); no.resize(v.size()); no.fill(Vector3.UP); a[Mesh.ARRAY_NORMAL] = no
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT))
	return m

func _alfombra(c: Array) -> ArrayMesh:
	var az := RandomNumberGenerator.new(); az.seed = int(c[0]); var b := []; var l: float = c[1]; var n := int(l * l * c[2])
	while b.size() < n: # en macollas pequeñas, no una a una: así crece la hierba
		var cx := az.randf_range(-l, l) / 2.0; var cz := az.randf_range(-l, l) / 2.0; var tono := az.randf(); var hay := az.randf(); var alto := az.randf_range(0.65, 1.3)
		for i in az.randi_range(3, 9):
			var g := az.randf() * TAU; var r := absf(az.randfn(0.0, 0.045)); var cae := az.randf_range(0.15, 0.95); var espiga: bool = az.randf() < 0.02 and c[3] >= 3
			b.append([cx + cos(g) * r, cz + sin(g) * r, clampf(tono + az.randfn(0.0, 0.16), 0.0, 1.0), c[4] * alto * az.randf_range(0.6, 1.25) * (1.7 if espiga else 1.0), c[5] * az.randf_range(0.7, 1.35) * (0.7 if espiga else 1.0),
				cos(g) * cae * (0.4 if espiga else 1.0), sin(g) * cae * (0.4 if espiga else 1.0), clampf(hay * 0.9 + az.randf() * 0.1, 0.0, 0.99), espiga, 5 if espiga else c[3]])
	return _malla(b)

## Una mata alta: briznas largas que se abren en surtidor, con algunas espigas
static func mata(semilla: int, tupida: bool) -> ArrayMesh:
	var az := RandomNumberGenerator.new(); az.seed = semilla; var b := []; var n := 62 if tupida else 30
	for i in n:
		var g := az.randf() * TAU; var r := sqrt(az.randf()) * 0.13; var fuera := r / 0.13; var espiga := i < n / 9; var cae := (0.2 if espiga else 0.25 + 0.75 * fuera) * az.randf_range(0.6, 1.25)
		b.append([cos(g) * r, sin(g) * r, clampf(az.randfn(0.55, 0.22), 0.0, 1.0), (az.randf_range(0.62, 0.85) if espiga else az.randf_range(0.28, 0.58)), (0.004 if tupida else 0.0062) * (0.7 if espiga else 1.0) * az.randf_range(0.8, 1.4), cos(g) * cae, sin(g) * cae, az.randf() * 0.99, espiga, 5 if espiga else (5 if tupida else 3)])
	return _malla(b)

func _process(_dt: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null: return
	if coche:
		var p := coche.global_position; var z := coche.global_transform.basis.z; var q := Vector2(z.x, z.z).normalized()
		for m in _mats: m.set_shader_parameter("coche", Vector4(p.x, p.y, p.z, coche.largo / 2.0)); m.set_shader_parameter("coche_z", q)
	var o := cam.global_position
	for c in _capas:
		var l: float = c.lado; var en := Vector2i(floori(o.x / l), floori(o.z / l))
		if en == c.en: continue
		c.en = en
		for e in c.piezas:
			var x: float = (en.x + e[1] + 0.5) * l; var z: float = (en.y + e[2] + 0.5) * l; var n: MeshInstance3D = e[0]
			var lo := INF; var hi := -INF
			for d in [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]: var h := tramo.altura(x + d[0] * l, z + d[1] * l); lo = minf(lo, h); hi = maxf(hi, h)
			n.position = Vector3(x, 0, z); n.rotation.y = (absi((en.x + e[1]) * 7 + (en.y + e[2]) * 13) % 4) * PI / 2.0
			n.custom_aabb = AABB(Vector3(-l / 2 - 0.6, lo - 1.5, -l / 2 - 0.6), Vector3(l + 1.2, hi - lo + 4.0, l + 1.2))
