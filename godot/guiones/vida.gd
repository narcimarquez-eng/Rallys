class_name Vida
extends Node3D
## Lo que está vivo alrededor del tramo: público, comisarios, rebaños, rapaces y flores. Los modelos y sus movimientos los
## hornea herramientas/vida/hornear.mjs; aquí se colocan y se decide qué hace cada rebaño.

const CARPETA := "res://recursos/vida/"
const REBANOS := [["alpine-ibex", 5, 0.95], ["merino", 9, 1.0], ["red-hind", 5, 1.0], ["goat", 7, 1.0], ["wild-boar", 5, 1.1], ["limousin", 5, 1.1], ["fallow-doe", 5, 1.0], ["mouflon", 5, 1.0]] # animal, cuántos, tamaño
const FLORES := ["poppy", "oxeyeDaisy", "lavender", "chamomile", "cornflower"]
enum {PASTA, MIRA, HUYE}

var tramo: Tramo
var coche: Coche
var gentio := 0.0 # cuánto se oye al público: 0…1
var personas := 0
var gentes := [] # [dónde está, lo que puede moverse] de cada persona: para las pruebas, que sin pantalla los MultiMesh no saben decirlo
var _alta := false
var _bytes: PackedByteArray
var _modelos := {}
var _gente := [] # nombres por clase
var _huesos: ImageTexture
var _mats: Array[ShaderMaterial] = []
var _mats_flor: Array[ShaderMaterial] = []
var _grupos: Array[Vector3] = []
var _rebanos: Array[Dictionary] = []
var _rapaces: Array[Dictionary] = []
var _troncos := {}
var _manchas: Array[Vector3] = [] # de flores
var _az := RandomNumberGenerator.new()
var _t := 0.0

func montar(t: Tramo, suelo: ShaderMaterial, alta: bool) -> void:
	tramo = t; _alta = alta; _az.seed = 11
	var d: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(CARPETA + "vida.json"))
	_bytes = FileAccess.get_file_as_bytes(CARPETA + "vida.bin").decompress(int(d.bytes), FileAccess.COMPRESSION_GZIP)
	_huesos = ImageTexture.create_from_image(Image.create_from_data(int(d.huesos.ancho), int(d.huesos.alto), false, Image.FORMAT_RGBAH, _trozo(d.huesos.datos)))
	for m in d.modelos: _modelos[m.nombre] = m
	var ar := tramo._lee_tabla("arboles")
	for k in range(0, ar.size(), 6): _troncos[Vector2i(roundi(ar[k] / 2.0), roundi(ar[k + 2] / 2.0))] = true
	_publico(suelo); _fauna(suelo); _flores(); _bytes = PackedByteArray()

func _trozo(o: Array) -> PackedByteArray: return _bytes.slice(int(o[0]), int(o[0]) + int(o[1]))

func _malla(m: Dictionary) -> ArrayMesh:
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = _trozo(m.p).to_vector3_array(); a[Mesh.ARRAY_NORMAL] = _trozo(m.n).to_vector3_array(); a[Mesh.ARRAY_TEX_UV] = _trozo(m.uv).to_vector2_array()
	a[Mesh.ARRAY_CUSTOM0] = _trozo(m.c0).to_float32_array(); a[Mesh.ARRAY_INDEX] = _trozo(m.i).to_int32_array()
	var r := ArrayMesh.new(); r.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT); return r

func _material(suelo: ShaderMaterial, persona: bool) -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://sombreadores/vida.gdshader"); m.set_shader_parameter("huesos", _huesos); m.set_shader_parameter("persona", persona); m.set_shader_parameter("pueblo", tramo.pueblo != null)
	for p in ["alturas", "lado", "celdas"]: m.set_shader_parameter(p, suelo.get_shader_parameter(p))
	if persona: m.set_shader_parameter("foto", load(CARPETA + "gente.webp"))
	_mats.append(m); return m

## Un MultiMesh con su propio centro; «caja» de sobra, porque el sombreador mueve lo que dibuja
func _varios(malla: Mesh, mat: Material, ts: Array, datos: Array, desde: float, hasta: float, sombra: bool, holgura: float, sitio := []) -> MultiMeshInstance3D:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = sitio.size() > 0; mm.use_custom_data = datos.size() > 0; mm.mesh = malla; mm.instance_count = ts.size()
	var o := Vector3.ZERO
	for t in ts: o += t.origin
	o /= ts.size(); var caja := AABB()
	for i in ts.size(): var t: Transform3D = ts[i]; t.origin -= o; mm.set_instance_transform(i, t); caja = caja.expand(t.origin) if i else AABB(t.origin, Vector3.ZERO); if datos.size(): mm.set_instance_custom_data(i, datos[i])
	for i in sitio.size(): mm.set_instance_color(i, sitio[i])
	var ni := MultiMeshInstance3D.new(); ni.multimesh = mm; ni.position = o; ni.material_override = mat; ni.custom_aabb = caja.grow(holgura); ni.visibility_range_begin = desde; ni.visibility_range_end = hasta; ni.lod_bias = 100.0
	ni.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if sombra else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; ni.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF; add_child(ni); return ni

func _despejado(p: Vector3) -> bool:
	var c := Vector2i(roundi(p.x / 2.0), roundi(p.z / 2.0)); return not _troncos.has(c)

func _al_sol(p: Vector3) -> bool: # sin árboles a menos de cinco metros
	for a in range(-2, 3): for b in range(-2, 3): if _troncos.has(Vector2i(roundi(p.x / 2.0) + a, roundi(p.z / 2.0) + b)): return false
	return true

func _pendiente(p: Vector3) -> float: return Vector2(tramo.altura(p.x + 1.5, p.z) - tramo.altura(p.x - 1.5, p.z), tramo.altura(p.x, p.z + 1.5) - tramo.altura(p.x, p.z - 1.5)).length() / 3.0

func _junto(i: int, lado: int, fuera: float) -> Vector3:
	var x := Vector3.UP.cross(tramo.rumbo(i)).normalized(); var p := tramo.punto(i) + x * lado * (tramo.semianchos[posmod(i, tramo.n())] + fuera); p.y = tramo.altura(p.x, p.z); return p

# ---------------------------------------------------------------- público

func _publico(suelo: ShaderMaterial) -> void:
	var clases := {}
	for k in _modelos: if _modelos[k].tipo == "persona": clases.get_or_add(_modelos[k].clase, []).append(k)
	var cerca := {}; var lejos := {}; var mats := {}
	for k in _modelos:
		var m: Dictionary = _modelos[k]
		if m.tipo != "persona": continue
		cerca[k] = _malla(m.cerca); lejos[k] = _malla(m.lejos); var mt := _material(suelo, true); mats[k] = mt
		mt.set_shader_parameter("quieto", Vector2(m.clips.quieto[0], m.clips.quieto[1])); mt.set_shader_parameter("alegre", PackedVector2Array([Vector2(m.clips.anima[0], m.clips.anima[1]), Vector2(m.clips.aplaude[0], m.clips.aplaude[1]), Vector2(m.clips.saluda[0], m.clips.saluda[1])]))
	var n := tramo.n(); var m1 := tramo.paso(); var grupos := [] # [primer punto, último, lado, desde el borde, hasta, cuántos, comisarios, médicos]
	for l in [1, -1]: grupos.append([-9, 1, l, 4.3, 6.4, 20, 0, 0]); grupos.append([2, 11, l, 4.4, 6.6, 14, 1, 0])
	grupos.append([-24, -17, -1, 4.0, 6.0, 3, 1, 1])
	for k in [1, 2, 3]: var c := tramo.indice(tramo.largo * k / 4.0); grupos.append([c + 2, c + 9, 1, 4.0, 5.8, 9, 0, 0]); grupos.append([c + 2, c + 9, -1, 4.0, 5.8, 9, 0, 0]); grupos.append([c - 2, c - 1, 1 if k % 2 else -1, 1.9, 2.6, 0, 1, 0]); grupos.append([c + 11, c + 13, 1, 3.4, 4.6, 0, 1, 1])
	var i := 30
	while i < n - 40: # curvas: por dentro y a la salida, que por fuera es donde se cae el coche
		if absf(tramo.curvas[i]) <= 0.0165: i += 1; continue
		var j := i
		while j < n - 10 and absf(tramo.curvas[j]) > 0.0165: j += 1
		if j - i > 10: var l := 1 if tramo.curvas[i] > 0 else -1; grupos.append([i + 2, j + 2, l, 5.0, 9.5, clampi((j - i) / 3, 6, 12), 0, 0]); grupos.append([i - 8, i - 7, l, 2.6, 3.0, 0, 1, 0])
		i = j
	for s in range(150, n - 60, 170): grupos.append([s, s + 2, 1 if (s / 170) % 2 else -1, 4.5, 7.0, _az.randi_range(2, 4), 0, 0]) # y alguno suelto por el camino
	if tramo.pueblo: # la gente del pueblo, a las puertas
		for s in range(16, n - 30, 9): grupos.append([s, s + 8, 1 if (s / 9) % 2 else -1, 0, 0, _az.randi_range(1, 5), 0, 0])
	for g in grupos:
		var puestos: Array[Vector3] = []; var por := {}; var centro := Vector3.ZERO
		for q in g[5] + g[6] + g[7]:
			for intento in 14:
				var a := _az.randf_range(g[0], g[1]); var fu := _az.randf_range(g[3], g[4])
				if tramo.pueblo: # en la acera, contra la pared, o detrás de las vallas donde haya sitio
					var li: float = tramo.margen(floori(a), g[2]); if li < 1.15: continue # (donde la acera no da para apartarse, nadie)
					fu = _az.randf_range(1.5, minf(li - 0.9, 4.5)) if li > 2.6 else li - 0.55
				var p := _junto(floori(a), g[2], fu) + tramo.rumbo(floori(a)) * (a - floorf(a)) * m1; p.y = tramo.pie(p, tramo.cercano(p, floori(a), 8))
				if tramo.pueblo and (tramo.pueblo.toca(p.x, p.z, 0.42) or _a_la_via(p) < 0.3 or _en_codo(p)): continue
				if not _despejado(p) or _pendiente(p) > 0.75 or puestos.any(func(o): return o.distance_squared_to(p) < 0.55) or _borde(p) < (0.25 if tramo.pueblo else 1.9): continue
				puestos.append(p); centro += p; gentes.append([p, _sitio(p, tramo.cercano(p, floori(a), 8), g[2]) if tramo.pueblo else Color.WHITE])
				var cl: String = "medico" if q >= g[5] + g[6] else ("comisario" if q >= g[5] else ("niño" if _az.randf() < 0.13 else "adulto")); var quien: String = clases[cl][_az.randi() % clases[cl].size()]
				var mira := tramo.punto(floori(a)) - p; var esc := _az.randf_range(0.95, 1.05)
				por.get_or_add(quien, []).append([Transform3D(Basis(Vector3.UP, atan2(mira.x, mira.z) + _az.randfn(0.0, 0.25)).scaled(Vector3.ONE * esc), p), Color(_az.randf(), [0, 0, 1, 2][_az.randi() % 4], 1.0 if cl in ["adulto", "niño"] else 0.0, _az.randf()), gentes[-1][1]]); break
		if puestos.is_empty(): continue
		personas += puestos.size(); if g[5] > 1: _grupos.append(centro / puestos.size())
		for k in por:
			var ts: Array = por[k].map(func(x): return x[0]); var ds: Array = por[k].map(func(x): return x[1]); var si: Array = por[k].map(func(x): return x[2]) if tramo.pueblo else []; var corte := 34.0 if _alta else 17.0
			_varios(cerca[k], mats[k], ts, ds, 0.0, corte, true, 5.0, si); _varios(lejos[k], mats[k], ts, ds, corte, 260.0 if _alta else 130.0, true, 5.0, si)

## Lo que puede moverse alguien del pueblo sin meterse en una casa: hacia dónde queda la pared (x, z), cuánto hacia ella y cuánto a lo largo de la calle
func _sitio(p: Vector3, i: int, l: int) -> Color:
	var r := tramo.rumbo(i); r = Vector3(r.x, 0, r.z).normalized(); var f := Vector3.UP.cross(r) * l; var atras := 0.0; var lado := 0.0
	while atras < 2.4 and not tramo.pueblo.toca(p.x + f.x * (atras + 0.1), p.z + f.z * (atras + 0.1), 0.42): atras += 0.1
	while lado < 1.2 and [[1, 0.0], [-1, 0.0], [1, atras], [-1, atras]].all(func(q): var o: Vector3 = p + r * q[0] * (lado + 0.2) + f * q[1]; return not tramo.pueblo.toca(o.x, o.z, 0.42) and _despejado(o)): lado += 0.2
	return Color(f.x, f.z, atras, lado)

func _en_codo(p: Vector3) -> bool: # por dentro de una esquina cerrada, donde se cruzan las aceras
	var c := tramo.cercano(p); return range(c - 3, c + 4).any(func(k): var d := p - tramo.punto(k); return absf(tramo.curvas[posmod(k, tramo.n())]) * d.dot(Vector3.UP.cross(tramo.rumbo(k)).normalized()) * signf(tramo.curvas[posmod(k, tramo.n())]) > 0.3)

func _borde(p: Vector3) -> float: # lo mismo, leído del mapa: rápido, pero satura hacia los nueve metros
	var u := clampi(roundi((p.x + tramo.lado * 0.5) / tramo.celda), 0, tramo.celdas); var v := clampi(roundi((p.z + tramo.lado * 0.5) / tramo.celda), 0, tramo.celdas); var k := (v * (tramo.celdas + 1) + u) * 4
	return absf(tramo._mapa[k] - 127.5) / 10.0 - tramo._mapa[k + 1] / 20.0

func _a_la_via(p: Vector3) -> float: var i := tramo.cercano(p); return Vector2(p.x - tramo.punto(i).x, p.z - tramo.punto(i).z).length() - tramo.semianchos[i] # (del borde de cualquier tramo de la pista)

# ---------------------------------------------------------------- fauna

func _fauna(suelo: ShaderMaterial) -> void:
	if tramo.pista.fauna.is_empty(): return
	var mat := _material(suelo, false); var n := tramo.n(); var cual := 0; var mallas := {}; var i := 75; var hay := REBANOS.filter(func(r): return r[0] in tramo.pista.fauna)
	while i < n - 60:
		var p := Vector3.INF
		for intento in 24:
			var l := 1 if _az.randf() < 0.5 else -1; var q := _junto(i + _az.randi_range(-12, 12), l, _az.randf_range(13.0, 24.0))
			if _pendiente(q) < 0.42 and _a_la_via(q) > 11.0 and _despejado(q) and _grupos.all(func(o): return o.distance_to(q) > 30.0): p = q; break
		if p == Vector3.INF: i += 25; continue
		var f: Array = hay[cual % hay.size()]; var m: Dictionary = _modelos[f[0]]; cual += 1; i += 150
		if not mallas.has(f[0]): mallas[f[0]] = _malla(m.cerca)
		var bichos := []; var ts := []; var ds := []
		for k in f[1]:
			var q := p + Vector3(_az.randfn(0.0, 3.6), 0, _az.randfn(0.0, 3.6)); if _a_la_via(q) < 8.0 or bichos.any(func(b): return b.casa.distance_to(q) < 1.5): continue
			var b := {"casa": q, "p": q, "g": _az.randf() * TAU, "esc": f[2] * _az.randf_range(0.82, 1.08), "azar": _az.randf(), "que": PASTA, "mezcla": 0.0, "va": 0.0, "queda": 0.0, "a": 0.0, "tono": _az.randf_range(0.85, 1.12)}; b.g0 = b.g; bichos.append(b); ts.append(Transform3D(Basis(), q)); ds.append(Color(m.clips.graze[0], m.clips.graze[0], 0, 1))
		if bichos.is_empty(): continue
		var ni := _varios(mallas[f[0]], mat, ts, ds, 0.0, 330.0 if _alta else 190.0, true, 75.0)
		_rebanos.append({"centro": p, "i": tramo.cercano(p), "bichos": bichos, "nodo": ni, "clips": m.clips, "vel": 9.0 if f[0] != "limousin" else 6.5}); _pinta_rebano(_rebanos[-1], 0.0)
	# rapaces dando vueltas y perdices que saltan al pasar
	for k in 5: var c := tramo.punto(int(n * (k + 0.3) / 5.0)); _ave("buzzard" if k % 2 else "red-kite", c + Vector3(_az.randf_range(-40, 40), _az.randf_range(26, 45), _az.randf_range(-40, 40)), 1, mat, 1.6)
	for k in 6: _ave("grey-partridge", _junto(int(n * (k + 0.62) / 6.0) % n, 1 if k % 2 else -1, 6.0), 6, mat, 1.0)

func _ave(cual: String, c: Vector3, cuantas: int, mat: Material, esc: float) -> void:
	var m: Dictionary = _modelos[cual]; var ts := []; var ds := []; var aves := []
	for k in cuantas: ts.append(Transform3D(Basis.from_scale(Vector3.ONE * (esc if cuantas == 1 else 0.001)), c)); ds.append(Color(m.clips.flight[0], m.clips.flight[0], 0, 1)); aves.append({"azar": _az.randf(), "p": c + Vector3(_az.randfn(0, 1.2), 0, _az.randfn(0, 1.2)), "v": Vector3.ZERO})
	_rapaces.append({"c": c, "i": tramo.cercano(c), "aves": aves, "nodo": _varios(_malla(m.cerca), mat, ts, ds, 0.0, 420.0 if cuantas == 1 else 150.0, cuantas > 1, 70.0), "clip": m.clips.flight, "esc": esc, "r": _az.randf_range(16, 30), "vuelo": -1.0})

func _fila(clip: Array, t: float) -> float: return clip[0] + fposmod(t * clip[2] / clip[1], 1.0) * clip[1]

func _process(dt: float) -> void:
	if coche == null: return
	_t += dt; var c := coche.global_position; var z := coche.global_transform.basis.z; var q := Vector2(z.x, z.z).normalized()
	for m in _mats: m.set_shader_parameter("coche", c); m.set_shader_parameter("coche_z", q)
	for m in _mats_flor: m.set_shader_parameter("coche", Vector4(c.x, c.y, c.z, coche.largo / 2.0)); m.set_shader_parameter("coche_z", q)
	var cerca := INF
	for g in _grupos: cerca = minf(cerca, g.distance_to(c))
	gentio = lerpf(gentio, clampf(1.2 - cerca / 45.0, 0.0, 1.0), minf(1.0, dt * 2.5))
	for r in _rebanos: if r.centro.distance_to(c) < (260.0 if _alta else 170.0): _pinta_rebano(r, minf(dt, 0.05))
	for a in _rapaces: _vuela(a, dt, c)

func _pinta_rebano(r: Dictionary, dt: float) -> void:
	var mm: MultiMesh = r.nodo.multimesh; var o: Vector3 = r.nodo.position; var c := coche.global_position if coche else Vector3.INF; var v := coche.linear_velocity if coche else Vector3.ZERO; var k := 0
	for b in r.bichos:
		var d := Vector2(b.p.x - c.x, b.p.z - c.z); var lejos := d.length(); b.queda -= dt
		if lejos < 34.0 + b.azar * 16.0 and (v.length() > 5.0 or lejos < 9.0): # lejos del coche y de la carretera, abriéndose un poco
			if b.que != HUYE or b.queda < 1.5:
				var i := tramo.cercano(b.p, r.i, 45); var f := Vector2(b.p.x - tramo.punto(i).x, b.p.z - tramo.punto(i).z).normalized(); var h := (f * 1.6 + d.normalized() * 0.6 + Vector2(v.x, v.z).normalized() * 0.5).rotated((b.azar - 0.5) * 0.7); b.a = atan2(h.x, h.y); b.queda = 3.0 + b.azar * 1.6
			b.que = HUYE
		elif b.que == HUYE and b.queda <= 0.0: b.que = MIRA; b.queda = 6.0 + b.azar * 5.0; b.a = atan2(-d.x, -d.y)
		elif lejos < 85.0 and v.length() > 5.0 and b.que == PASTA: b.que = MIRA; b.queda = 5.0 + b.azar * 4.0; b.a = b.g + clampf(angle_difference(b.g, atan2(-d.x, -d.y)), -0.9, 0.9)
		elif b.que == MIRA and b.queda <= 0.0: b.que = PASTA
		if b.que == HUYE and dt > 0.0:
			b.va = move_toward(b.va, r.vel * (0.85 + b.azar * 0.3), dt * 16.0)
			var s := Vector2(sin(b.g), cos(b.g)); if tramo.altura(b.p.x + s.x * 4.0, b.p.z + s.y * 4.0) - b.p.y > 3.0 or not _despejado(b.p + Vector3(s.x, 0, s.y) * 4.0): b.a += dt * (2.5 if b.azar > 0.5 else -2.5)
		else: b.va = move_toward(b.va, 0.0, dt * 9.0)
		b.g += clampf(angle_difference(b.g, b.a), -dt * 5.0, dt * 5.0) if b.que != PASTA else 0.0
		b.p += Vector3(sin(b.g), 0, cos(b.g)) * b.va * dt
		if lejos < 3.2: b.p += Vector3(d.x, 0, d.y).normalized() * (3.2 - lejos) # nunca bajo las ruedas
		b.p.y = tramo.altura(b.p.x, b.p.z); var z := Vector3(sin(b.g), 0, cos(b.g)); z.y = clampf((tramo.altura(b.p.x + z.x * 0.6, b.p.z + z.z * 0.6) - tramo.altura(b.p.x - z.x * 0.6, b.p.z - z.z * 0.6)) / 1.2, -0.7, 0.7); z = z.normalized()
		var x := Vector3.UP.cross(z).normalized(); mm.set_instance_transform(k, Transform3D(Basis(x, z.cross(x), z).scaled(Vector3.ONE * b.esc), b.p - o))
		b.mezcla = move_toward(b.mezcla, 1.0 if b.que == HUYE and b.va > 1.0 else 0.0, dt * 5.0); b.mira = move_toward(b.get("mira", 0.0), 1.0 if b.que != PASTA else 0.0, dt * 2.0)
		var t: float = _t + b.azar * 20.0; var gal := _fila(r.clips.gallop, t * (0.6 + 0.4 * b.va / r.vel)) # de tres movimientos se mezclan dos: el galope manda
		mm.set_instance_custom_data(k, Color(_fila(r.clips.alert, t), gal, b.mezcla, b.tono) if b.mezcla > 0.0 else Color(_fila(r.clips.graze, t), _fila(r.clips.alert, t), smoothstep(0.0, 1.0, b.mira), b.tono)); k += 1

func _vuela(a: Dictionary, dt: float, c: Vector3) -> void:
	var mm: MultiMesh = a.nodo.multimesh; var o: Vector3 = a.nodo.position
	if a.aves.size() == 1: # en círculos, inclinada hacia dentro
		if a.c.distance_to(c) > 420.0: return
		var w: float = 9.0 / a.r; var g: float = _t * w + a.aves[0].azar * TAU; var z := Vector3(-sin(g), 0, cos(g)); var x := Vector3.UP.cross(z); var y := z.cross(x)
		var b := Basis(x, y, z).rotated(z, 0.42).scaled(Vector3.ONE * a.esc); mm.set_instance_transform(0, Transform3D(b, a.c + Vector3(cos(g), 0.12 * sin(_t * 0.4), sin(g)) * a.r - o)); mm.set_instance_custom_data(0, Color(_fila(a.clip, _t * 0.8), 0, 0, 1)); return
	if a.vuelo < 0.0:
		if a.c.distance_to(c) > 24.0 or coche.linear_velocity.length() < 5.0: return
		a.vuelo = 0.0; var i: int = a.i; var f: Vector3 = (a.c - tramo.punto(i)).slide(Vector3.UP).normalized() * 1.2 + coche.linear_velocity.slide(Vector3.UP).normalized()
		for v in a.aves: v.q = v.p; v.q.y = tramo.altura(v.p.x, v.p.z) + 0.15; v.v = f.normalized().rotated(Vector3.UP, (v.azar - 0.5) * 0.9) * (10.0 + v.azar * 4.0) + Vector3.UP * (5.0 + v.azar * 2.0)
	if a.vuelo > 9.0: return
	a.vuelo += dt; var k := 0
	for v in a.aves:
		v.v.y = lerpf(v.v.y, 0.3, dt * 0.5); v.q += v.v * dt; v.q.y = maxf(v.q.y, tramo.altura(v.q.x, v.q.z) + 0.6); var z: Vector3 = v.v.normalized(); var x := Vector3.UP.cross(z).normalized()
		mm.set_instance_transform(k, Transform3D(Basis(x, z.cross(x), z).scaled(Vector3.ONE * (1.15 if a.vuelo < 8.8 else 0.001)), v.q - o)); mm.set_instance_custom_data(k, Color(_fila(a.clip, _t * 1.4 + v.azar * 3.0), 0, 0, 1)); k += 1

## Cada animal, a su sitio (al empezar una carrera)
func recoger() -> void:
	for r in _rebanos:
		for b in r.bichos: b.p = b.casa; b.g = b.g0; b.que = PASTA; b.va = 0.0; b.mezcla = 0.0
		_pinta_rebano(r, 0.0)
	for a in _rapaces:
		if a.aves.size() > 1: a.vuelo = -1.0; for k in a.aves.size(): a.nodo.multimesh.set_instance_transform(k, Transform3D(Basis.from_scale(Vector3.ONE * 0.001), Vector3.ZERO))

# ---------------------------------------------------------------- flores

func _flores() -> void:
	if tramo.pista.flores <= 0.0: return
	var lej := 85.0 if _alta else 42.0; var mat := ShaderMaterial.new(); mat.shader = load("res://sombreadores/flor.gdshader"); mat.set_shader_parameter("alcance", lej); _mats_flor.append(mat)
	var mallas := {}
	for f in FLORES: for v in 2: mallas[f + str(v)] = _malla(_modelos[f + str(v)].cerca if _alta else _modelos[f + str(v)].lejos)
	var i := 6
	while i < tramo.n() - 6: # manchas de una o dos especies a los lados
		i += int(_az.randi_range(3, 10) / float(tramo.pista.flores)); var l := 1 if _az.randf() < 0.5 else -1; var c := _junto(i, l, 2.4 + 6.5 * _az.randf() * _az.randf()); var zona := (i / 90) * 7 % FLORES.size(); var esp: String = FLORES[zona if _az.randf() < 0.6 else _az.randi() % FLORES.size()]
		var r := _az.randf_range(1.2, 3.4); var ts := []; if not _al_sol(c): continue
		for k in int(r * r * 2.6) + 5:
			var a := _az.randf() * TAU; var q := c + Vector3(cos(a), 0, sin(a)) * r * sqrt(_az.randf())
			if _borde(q) < 1.0 or not _despejado(q) or _pendiente(q) > 0.8: continue
			q.y = tramo.altura(q.x, q.z) - 0.02; ts.append(Transform3D(Basis(Vector3.UP, _az.randf() * TAU).rotated(Vector3.RIGHT, _az.randfn(0.0, 0.08)).scaled(Vector3.ONE * _az.randf_range(0.6, 0.95)), q))
		if ts.size() > 2: _manchas.append(ts[0].origin); _varios(mallas[esp + str(_az.randi() % 2)], mat, ts, [], 0.0, lej + 4.0, false, 1.5)
