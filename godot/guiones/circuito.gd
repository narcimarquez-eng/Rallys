class_name Circuito
extends Node3D
## Lo que se monta alrededor de la carretera: arco, banderolas, señales, vallas, conos y paja (modelos de
## herramientas/blender/circuito.py). Todo menos el arco está suelto: si el coche lo toca, cae.

signal golpeada(fuerza: float, chapa: bool)

const MASAS := {"banderola": 7.0, "valla": 18.0, "cono": 4.0, "bala": 24.0} # kg; las señales, 9
const DE_CHAPA := ["flechas", "flechas_d", "peligro", "limite", "control_a", "control_r", "meta", "aviso", "valla"]

var tramo: Tramo
var coche: Coche
var piezas: Array[Dictionary] = []
var derribadas := 0
var _cayendo: Array[Dictionary] = []
var _mallas := {}
var _formas := {}
var _ver := 300.0

func montar(t: Tramo, alta: bool) -> void:
	tramo = t; _ver = 420.0 if alta else 240.0
	var tex: Texture2D = load("res://recursos/circuito/%s.webp" % t.pista.atlas)
	var impreso := StandardMaterial3D.new(); impreso.albedo_texture = tex; impreso.vertex_color_use_as_albedo = true; impreso.roughness = 0.55; impreso.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	var metal: StandardMaterial3D = impreso.duplicate(); metal.metallic = 0.75; metal.roughness = 0.42
	var tela := ShaderMaterial.new(); tela.shader = load("res://sombreadores/tela.gdshader"); tela.set_shader_parameter("color_tex", tex)
	var e: Node = (load("res://recursos/circuito/circuito.glb") as PackedScene).instantiate()
	for m in e.find_children("*", "MeshInstance3D", true, false):
		for s in m.mesh.get_surface_count():
			var n: String = m.mesh.surface_get_material(s).resource_name; m.mesh.surface_set_material(s, metal if n == "metal" else tela if n == "tela" else impreso)
		_mallas[String(m.name)] = m.mesh
	e.free()
	_colocar()

func _tipo(n: String) -> String: return n.get_slice("_", 0) if n.begins_with("banderola") or n.begins_with("valla") else n

## Pieza «n» junto al punto i de la carretera, a «fuera» m de su borde (lado 1: izquierda, −1: derecha), girada «giro» respecto a quien viene
func _pon(n: String, i: int, lado: int, fuera: float, giro := 0.0) -> void:
	if tramo.pueblo: # entre casas: se arrima a la pared, y si no cabe no se pone
		fuera = minf(fuera, tramo.margen(i, lado) - (0.4 if n != "bala" else 0.65))
		if fuera < (0.3 if n != "cono" else 0.1): return
	var r := tramo.rumbo(i); var x := Vector3.UP.cross(r).normalized(); var p := tramo.punto(i) + x * lado * (tramo.semianchos[posmod(i, tramo.n())] + fuera); p.y = tramo.pie(p, i)
	if tramo.pueblo and tramo.pueblo.toca(p.x, p.z, 0.2): return
	var t := _tipo(n); var malla: Mesh = _mallas[n]; var bb := malla.get_aabb()
	var c := RigidBody3D.new(); c.freeze_mode = RigidBody3D.FREEZE_MODE_STATIC; c.freeze = true; c.collision_layer = 0; c.collision_mask = 0
	c.mass = MASAS.get(t, 9.0); c.center_of_mass_mode = RigidBody3D.CENTER_OF_MASS_MODE_CUSTOM; c.center_of_mass = Vector3(0, 0.25 if t == "cono" else minf(bb.end.y * 0.55, 1.7), 0); c.angular_damp = 0.8; c.linear_damp = 0.15
	var fis := PhysicsMaterial.new(); fis.friction = 0.8; fis.bounce = 0.15; c.physics_material_override = fis
	if not _formas.has(n): # un poste (o el bulto entero) y la chapa
		var alto := bb.end.y; var f := []
		if t in ["cono", "bala", "valla"]: f.append(_forma(Vector3(bb.size.x, alto, maxf(bb.size.z * (1.0 if t != "valla" else 0.9), 0.1)), Vector3(0, alto / 2, 0)))
		elif t == "banderola": f.append(_forma(Vector3(0.08, 3.6, 0.08), Vector3(0.05, 1.85, 0))); f.append(_forma(Vector3(0.6, 0.1, 0.6), Vector3(0, 0.05, 0))); f.append(_forma(Vector3(0.7, 2.6, 0.05), Vector3(0.38, 2.4, 0)))
		else: f.append(_forma(Vector3(maxf(0.07, bb.size.x * (0.7 if n.begins_with("flechas") else 0.0)), alto, 0.07), Vector3(0, alto / 2, -0.05))); f.append(_forma(Vector3(bb.size.x, minf(bb.size.x, 0.9), 0.05), Vector3(0, alto - minf(bb.size.x, 0.9) / 2, 0)))
		_formas[n] = f
	for f in _formas[n]: var s := CollisionShape3D.new(); s.shape = f[0]; s.position = f[1]; c.add_child(s)
	var m := MeshInstance3D.new(); m.mesh = malla; m.visibility_range_end = _ver if t != "cono" else _ver * 0.6; m.lod_bias = 4.0; c.add_child(m)
	c.transform = Transform3D(Basis(Vector3.UP, atan2(-r.x, -r.z) + giro), p); add_child(c)
	var ancho := bb.size.x / 2.0 if t in ["valla", "bala"] or n.begins_with("flechas") else 0.12
	piezas.append({"cuerpo": c, "sitio": c.transform, "ancho": ancho, "en_pie": true, "chapa": t in DE_CHAPA, "choca": 11 if t == "banderola" else 15})

func _forma(tam: Vector3, pos: Vector3) -> Array: var b := BoxShape3D.new(); b.size = tam; return [b, pos]

func _colocar() -> void:
	var n := tramo.n(); var m := tramo.paso()
	# arco de salida y meta: es lo único que no cede
	var arco := StaticBody3D.new(); arco.collision_layer = 2; arco.transform = tramo.salida(0); arco.basis = Basis(Vector3.UP, atan2(tramo.rumbo(0).x, tramo.rumbo(0).z)); add_child(arco)
	var ma := MeshInstance3D.new(); ma.mesh = _mallas.arco; ma.visibility_range_end = 700.0; arco.add_child(ma)
	for x in [-6.6, 6.6]:
		for f in [_forma(Vector3(0.45, 6.4, 0.45), Vector3(x, 3.2, 0)), _forma(Vector3(1.1, 0.5, 1.8), Vector3(x, 0.2, 0))]: var c := CollisionShape3D.new(); c.shape = f[0]; c.position = f[1]; arco.add_child(c)
		if tramo.pueblo: var pata := arco.transform * Vector3(x, 0, 0); var ex := arco.basis.x * 0.6; tramo.pueblo._apunta(Vector2(pata.x + ex.x, pata.z + ex.z), Vector2(pata.x - ex.x, pata.z - ex.z)); tramo.pueblo._apunta(Vector2(pata.x - ex.x, pata.z - ex.z), Vector2(pata.x + ex.x, pata.z + ex.z)) # y el público, que lo sepa
	# zona de salida: vallas con lonas, banderolas y conos
	for k in 7:
		for l in [1, -1]: _pon("valla_%d" % ((k + (2 if l > 0 else 0)) % 4 + 1), -8 + k * 2 if k < 4 else k * 2 - 4, l, 3.4 if absi(k - 3) > 1 else 3.1, -l * PI / 2)
	for k in 5:
		for l in [1, -1]: _pon("banderola_" + ["roja", "azul", "verde", "roja", "azul"][(k + (1 if l > 0 else 0)) % 5], [-28, -20, -13, 9, 16][k], l, 2.2 if k != 2 else 2.6, 0.25 * l)
	for k in 4:
		for l in [1, -1]: _pon("cono", -5 + k * 1 - 6, l, 0.5)
	for l in [1, -1]: _pon("meta", -int(50.0 / m), l, 1.3)
	# curvas: señal de aviso, flechas por fuera y paja en el vértice de las más cerradas
	var i := 20
	while i < n - 10:
		if absf(tramo.curvas[i]) <= 0.0165: i += 1; continue
		var j := i; var peor := 0.0; var ap := i
		while j < n - 10 and absf(tramo.curvas[j]) > 0.0165:
			if absf(tramo.curvas[j]) > peor: peor = absf(tramo.curvas[j]); ap = j
			j += 1
		var izq := tramo.curvas[i] > 0; var fuera := -1 if izq else 1
		if j - i > 10:
			_pon("peligro", i - int(48.0 / m), -1, 1.4, -0.08)
			if peor > 0.03: _pon("limite", i - int(28.0 / m), -1, 1.4, -0.08)
		var k := i
		while k < j:
			var p := tramo.punto(k) + Vector3.UP.cross(tramo.rumbo(k)).normalized() * fuera * (tramo.semianchos[k] + 2.1); var hacia := tramo.punto(k - 14) - p; var r := tramo.rumbo(k)
			_pon("flechas" if izq else "flechas_d", k, fuera, 2.1, atan2(hacia.x, hacia.z) - atan2(-r.x, -r.z)); k += 7
		if peor > 0.022:
			for q in range(-2, 3): _pon("bala", ap + q * 2 + 1, fuera, 1.0 + 0.12 * (absi(q) % 2), PI / 2 + 0.12 * (q % 2)) # (2 m de paso: caben a lo largo)
			for q in 2: _pon("cono", ap - 3 + q * 6, -fuera, 0.5)
		if j - i > 24: _pon("aviso", j + 6, -fuera, 1.6)
		i = j
	if tramo.pueblo: # bocacalles cerradas con vallas; en los llanos grandes, una de cada tres
		for l in [1, -1]:
			var a := 14
			while a < n - 12:
				if _libre(a, l) < 2.4: a += 1; continue
				var b := a
				while b < n - 12 and _libre(b, l) >= 2.4: b += 1
				for q in range(a, b, 1 if b - a <= 9 else 3): _pon("valla_%d" % ((q + l) % 4 + 1), q, l, 1.0, -l * PI / 2)
				a = b
	# controles: aviso amarillo, control rojo y banderolas a los dos lados
	for k in [1, 2, 3]:
		var c := tramo.indice(tramo.largo * k / 4.0)
		for l in [1, -1]:
			_pon("control_a", c - int(40.0 / m), l, 1.2); _pon("control_r", c, l, 1.0); _pon("banderola_naranja", c + 1, l, 2.2, 0.2 * l); _pon("cono", c - 3, l, 0.4)
			_pon("valla_%d" % (k + 1 if k < 4 else 1), c + 5, l, 3.0, -l * PI / 2)

func _libre(i: int, l: int) -> float: return tramo.margen(i, l)

## Pone todo otra vez en su sitio
func recoger() -> void:
	derribadas = 0; _cayendo.clear()
	for q in piezas:
		if q.en_pie: continue
		var c: RigidBody3D = q.cuerpo; c.freeze = true; c.collision_layer = 0; c.collision_mask = 0; c.linear_velocity = Vector3.ZERO; c.angular_velocity = Vector3.ZERO; c.transform = q.sitio; c.reset_physics_interpolation(); q.en_pie = true

func _physics_process(dt: float) -> void:
	if coche == null: return
	var t := coche.global_transform; var o := t.origin; var v := coche.linear_velocity; var adelanto := v.length() * dt * 1.5; var alcance := coche.largo + adelanto + 1.5
	for q in piezas:
		if not q.en_pie: continue
		var s: Transform3D = q.sitio; var d := s.origin - o
		if absf(d.x) > alcance or absf(d.z) > alcance or absf(d.y) > 3.0: continue
		for k in [-1.0, 0.0, 1.0]:
			var p: Vector3 = d + s.basis.x * (k * q.ancho); var x := p.dot(t.basis.x); var z := p.dot(t.basis.z)
			if absf(x) < coche.via + 0.22 and absf(z) < coche.largo / 2.0 + 0.12 + adelanto: _tumba(q, v, s.origin + s.basis.x * (k * q.ancho)); break

	# mientras cae, el pie sigue agarrado: no se queda de pie resbalando delante del coche
	for k in range(_cayendo.size() - 1, -1, -1):
		var q := _cayendo[k]; var c: RigidBody3D = q.cuerpo; q.queda -= dt; var arriba: Vector3 = c.global_transform.basis.y
		if q.queda <= 0.0 or arriba.y < 0.35: _cayendo.remove_at(k); continue
		var eje: Vector3 = q.eje; var w := c.angular_velocity.dot(eje); var quiere := 1.6 + 4.0 * (1.0 - arriba.y)
		if w < quiere: c.angular_velocity += eje * (quiere - w)

func _tumba(q: Dictionary, v: Vector3, donde: Vector3) -> void:
	q.en_pie = false; derribadas += 1
	var c: RigidBody3D = q.cuerpo; var vel := Vector3(v.x, 0, v.z); var r := vel.length(); var dir: Vector3 = vel / r if r > 0.3 else (q.sitio.origin - coche.global_position).slide(Vector3.UP).normalized()
	r = maxf(r, 1.2)
	c.freeze = false; c.collision_layer = 8; c.collision_mask = q.choca # suelo, troncos, coche y otras piezas; la banderola pasa del coche o se quedaría apoyada en el capó (el coche no la tiene en su máscara: la aparta sin que lo frene a tirones)
	var hacia_fuera := (donde - coche.global_position).slide(Vector3.UP).slide(dir).limit_length(1.0)
	var h: float = maxf(c.center_of_mass.y, 0.3)
	# la base se queda clavada y lo de arriba cae hacia delante; cuanto más rápido, más se la lleva
	c.angular_velocity = Vector3.UP.cross(dir) * clampf(r * 0.55 / h, 1.4, 11.0) + Vector3.UP * randf_range(-1.0, 1.0) * minf(r * 0.15, 3.0)
	c.linear_velocity = dir * r * lerpf(0.5, 0.85, clampf(r / 30.0, 0.0, 1.0)) + hacia_fuera * r * 0.22 + Vector3.UP * minf(r * 0.11, 2.8)
	if h > 0.45: q.eje = Vector3.UP.cross(dir); q.queda = 1.6; _cayendo.append(q)
	coche.linear_velocity -= v * (c.mass / (c.mass + coche.masa)) * 0.7
	coche.golpe = maxf(coche.golpe, clampf(r / 40.0, 0.1, 0.5))
	golpeada.emit(clampf(r / 22.0, 0.15, 1.0), q.chapa)
