class_name Coche
extends RigidBody3D
## Coche de rally sobre RigidBody3D: suspensión por rayos y neumáticos con caída de agarre, círculo de fricción y
## ayudas. Los parámetros y la forma de la curva son los del juego web (juego/coche.js). +z hacia delante, +x izquierda.

const G := 9.81
const AYUDAS := {
	"altas": {"esc": 1.0, "derrape": 0.12, "tc": 1.0, "v_giro": 11.0, "caida": 1.2},
	"medias": {"esc": 0.65, "derrape": 0.26, "tc": 0.7, "v_giro": 13.0, "caida": 1.3},
	"no": {"esc": 0.0, "derrape": 9.0, "tc": 0.0, "v_giro": 18.0, "caida": 1.45},
}
const MARCHAS := [3.3, 2.2, 1.65, 1.3, 1.06, 0.88]
const ATRAS := 3.2
const RALENTI := 900.0
const CORTE := 7400.0

# WRC (coches/indice.json del juego web)
var masa := 1230.0
var potencia := 280.0 # kW
var reparto := 0.5
var recorrido := 0.21
var tope := 0.15
var alto_cdg := 0.46
var amortiguacion := 0.36
var frenada := 1.12
var reparto_freno := 0.64
var agarre_suelto := 1.08
var giro_max := 0.6
var aire := 0.9
var radio := 0.339
var ejes := 1.3        # del centro a cada eje
var via := 0.88        # del centro al apoyo de cada rueda
var x_rueda := 0.9837  # dónde va el modelo de la rueda

var ayudas := "altas"
var tramo: Tramo
var gas := 0.0
var freno := 0.0
var volante := 0.0 # −1 izquierda … 1 derecha
var mano := false
var analogico := false
var suelto := false # sin control (cuenta atrás): frenado

var marcha := 1
var atras := false
var rpm := RALENTI
var giro := 0.0
var velocidad := 0.0   # m/s hacia delante
var en_suelo := 0
var golpe := 0.0
var ruedas: Array[Dictionary] = []

var _cambio := 0.0
var _k := 0.0
var _c := 0.0
var _iz := 0.0
var _pilotos: Array[StandardMaterial3D] = []
var _v_ant := Vector3.ZERO

func _ready() -> void:
	mass = masa; center_of_mass_mode = CENTER_OF_MASS_MODE_CUSTOM; center_of_mass = Vector3(0, alto_cdg, 0.05)
	collision_layer = 4; collision_mask = 3; can_sleep = false; continuous_cd = true; linear_damp = 0.0; angular_damp = 0.05
	var fis := PhysicsMaterial.new(); fis.friction = 0.25; fis.bounce = 0.05; physics_material_override = fis
	inertia = Vector3(masa * 2.0, masa * 2.05, masa * 0.62) # cabeceo, guiñada y balanceo
	_iz = inertia.y
	for d in [[Vector3(1.75, 0.5, 3.7), Vector3(0, 0.62, 0)], [Vector3(1.4, 0.5, 1.9), Vector3(0, 1.15, -0.35)]]:
		var c := CollisionShape3D.new(); var f := BoxShape3D.new(); f.size = d[0]; c.shape = f; c.position = d[1]; add_child(c)
	_k = masa * G / 4.0 / recorrido; _c = 2.0 * amortiguacion * sqrt(_k * masa / 4.0)
	var cuerpo: Node3D = load("res://recursos/coches/wrc_cuerpo.glb").instantiate(); add_child(cuerpo)
	_acabados(cuerpo)
	for i in 4: # 0 del. izq., 1 del. der., 2 tras. izq., 3 tras. der.
		var s := 1.0 if i % 2 == 0 else -1.0; var del := i < 2; var l := "i" if s > 0 else "d"
		var eje := Node3D.new(); add_child(eje); eje.position = Vector3(s * x_rueda, radio, ejes if del else -ejes)
		var pinza: Node3D = load("res://recursos/coches/wrc_pinza_%s.glb" % l).instantiate(); eje.add_child(pinza)
		var r: Node3D = load("res://recursos/coches/wrc_rueda_%s.glb" % l).instantiate(); eje.add_child(r)
		ruedas.append({"eje": eje, "malla": r, "local": Vector3(s * via, radio, ejes if del else -ejes), "del": del, "comp": 0.0, "ant": 0.0,
			"suelo": false, "tipo": "tierra", "punto": Vector3.ZERO, "normal": Vector3.UP, "omega": 0.0, "desliza": 0.0, "fz": 0.0})

func _acabados(cuerpo: Node3D) -> void:
	for m in cuerpo.find_children("*", "MeshInstance3D", true, false):
		# dan sombra solo las piezas grandes (son 50 materiales: cada una se dibujaría otra vez por cada mapa de sombras)
		if not (String(m.name).begins_with("BodyShell") or String(m.name) in ["RoofPanel", "RoofWrcGurney", "RallyPodCowl", "Underfloor"]): m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		for s in m.mesh.get_surface_count():
			var mat := m.mesh.surface_get_material(s) as BaseMaterial3D
			if mat == null: continue
			if mat.metallic > 0.6 and mat.clearcoat_enabled: mat.metallic = 0.35; mat.roughness = 0.3 # chapa: con tanto metal se ve negra a la sombra
			if mat.emission_enabled and mat.emission.r > 0.8 and mat.emission.g < 0.15: _pilotos.append(mat)

func colocar(t: Transform3D) -> void:
	t.origin += t.basis.y * 0.03
	global_transform = t; linear_velocity = Vector3.ZERO; angular_velocity = Vector3.ZERO
	marcha = 1; atras = false; rpm = RALENTI; giro = 0.0; _cambio = 0.0; _v_ant = Vector3.ZERO
	for r in ruedas: r.comp = recorrido; r.ant = recorrido; r.omega = 0.0
	reset_physics_interpolation()

func _par(x_rpm: float) -> float:
	var pmax := potencia * 1000.0 / (5200.0 * PI / 30.0) * 1.12
	var x := clampf((x_rpm - RALENTI) / (CORTE - RALENTI), 0.0, 1.0)
	return pmax * (0.62 + 0.38 * sin(x * PI * 0.95))

static func _bache(x: float, z: float) -> float: # irregularidad del firme, −1…1
	return 0.5 * sin(x * 2.1 + 1.3 * sin(z * 1.7)) * cos(z * 1.9 + x * 0.6) + 0.5 * sin(x * 5.3 + z * 1.1) * sin(z * 4.7 - x * 0.8)

func _physics_process(dt: float) -> void:
	var a: Dictionary = AYUDAS[ayudas]; var b := global_transform.basis; var up := b.y
	var cdg := to_global(center_of_mass)
	var vl := linear_velocity.dot(b.z); velocidad = vl
	var salto_v := (linear_velocity - _v_ant).length(); golpe = maxf(golpe - dt * 3.0, 0.0)
	if get_contact_count() > 0 or salto_v > 1.6: golpe = maxf(golpe, clampf(salto_v / 6.0, 0.0, 1.0))
	_v_ant = linear_velocity
	var g_ := 0.0 if suelto else gas; var f_ := 0.0 if suelto else freno; var mano_ := mano or suelto

	# dirección: menos giro cuanto más rápido, con velocidad de volante limitada
	var gm: float = giro_max / (1.0 + absf(vl) / a.v_giro)
	# contravolante: si el coche va cruzado, el límite crece para poder corregir
	var beta := atan2(linear_velocity.dot(b.x), maxf(absf(vl), 3.0)) if linear_velocity.length() > 5.0 else 0.0
	var objetivo := -volante * gm
	if signf(objetivo) == signf(beta): objetivo = clampf(objetivo * (1.0 + absf(beta) * 2.2), -giro_max, giro_max)
	var rap := gm * (6.0 if absf(objetivo) < absf(giro) else 3.2) * (2.5 if analogico else 1.0)
	giro = move_toward(giro, objetivo, rap * dt)

	# suspensión
	var esp := get_world_3d().direct_space_state; en_suelo = 0; var mu_med := 0.0
	const ARRIBA := 0.45
	for r in ruedas:
		var o := to_global(r.local + Vector3(0, ARRIBA, 0))
		var q := PhysicsRayQueryParameters3D.create(o, o - up * (ARRIBA + recorrido + radio), 3, [get_rid()])
		var h := esp.intersect_ray(q)
		r.ant = r.comp; r.suelo = not h.is_empty()
		if r.suelo:
			r.punto = h.position; r.normal = h.normal; r.tipo = tramo.suelo(h.position.x, h.position.z)
			var dist: float = o.distance_to(h.position) - ARRIBA - radio
			dist -= Tramo.SUELOS[r.tipo].bache * _bache(h.position.x, h.position.z)
			r.comp = recorrido - dist
			var vel := clampf((r.comp - r.ant) / dt, -6.0, 6.0)
			var fz: float = _k * r.comp + _c * vel
			var ex: float = r.comp - recorrido - tope
			if ex > 0.0: fz += _k * 10.0 * ex + _c * 2.5 * maxf(0.0, vel)
			r.fz = clampf(fz, 0.0, masa * G * 3.5); en_suelo += 1; mu_med += Tramo.SUELOS[r.tipo].agarre * agarre_suelto
		else: r.comp = maxf(0.0, r.comp - 3.0 * dt); r.fz = 0.0
	mu_med = mu_med / en_suelo if en_suelo else 0.0
	for e in [0, 2]: # estabilizadoras
		var d: float = (ruedas[e].comp - ruedas[e + 1].comp) * _k * 0.45
		if ruedas[e].suelo: ruedas[e].fz = maxf(0.0, ruedas[e].fz + d)
		if ruedas[e + 1].suelo: ruedas[e + 1].fz = maxf(0.0, ruedas[e + 1].fz - d)

	# motor y cambio
	_cambio = maxf(0.0, _cambio - dt)
	if not atras and f_ > 0.3 and g_ < 0.1 and vl < 0.8 and not suelto: atras = true
	elif atras and (g_ > 0.1 and vl > -0.8 or suelto): atras = false
	var ac := f_ if atras else g_; var fr := g_ if atras else f_
	var grupo := 4.2 * radio / 0.33
	var rel: float = (ATRAS if atras else MARCHAS[marcha - 1]) * grupo
	var rr := absf(vl) / radio * rel * 60.0 / TAU
	if not atras and _cambio <= 0.0:
		if rr > 6900.0 and marcha < MARCHAS.size(): marcha += 1; _cambio = 0.14
		elif marcha > 1 and rr < 3300.0 * (0.6 if marcha == 2 else 1.0): marcha -= 1; _cambio = 0.1
		rel = MARCHAS[marcha - 1] * grupo; rr = absf(vl) / radio * rel * 60.0 / TAU
	var pat := 0.0
	for r in ruedas: pat = maxf(pat, r.desliza if not r.del else 0.0)
	var obj := maxf(RALENTI, rr)
	if en_suelo == 0: obj = maxf(obj, RALENTI + ac * (CORTE - RALENTI) * 0.85)
	elif suelto: obj = RALENTI + gas * 4600.0
	elif marcha == 1 and absf(vl) < 9.0: obj = maxf(obj, RALENTI + ac * 3400.0)
	rpm += (minf(CORTE, obj) - rpm) * minf(1.0, dt * 14.0)
	var fm := 0.0
	if _cambio <= 0.0 and ac > 0.0:
		fm = _par(rpm) * rel * 0.88 / radio * ac * (0.2 if rpm > CORTE - 50.0 else 1.0)
		if atras: fm = -fm if vl > -9.0 else 0.0

	# estabilidad: si gira más de lo que pide el volante o derrapa de más, corta gas y lo endereza
	var yaw := angular_velocity.dot(up); var tz := 0.0
	if a.esc > 0.0 and vl > 4.0 and en_suelo >= 3 and not mano_:
		var rl := mu_med * G / maxf(4.0, absf(vl)) * 1.12
		var ro := clampf(vl * tan(giro) / (2.0 * ejes), -rl, rl); var hol: float = 0.06 + 0.25 * (1.0 - a.esc); var fa: float = 1.12 + 0.3 * (1.0 - a.esc)
		var ex := yaw - clampf(yaw, (-hol if ro >= 0.0 else ro * fa - hol), (ro * fa + hol if ro >= 0.0 else hol))
		var sobra := beta - clampf(beta, -a.derrape, a.derrape)
		tz = clampf((-ex * 9.0 + sobra * 7.0) * _iz * a.esc, -mu_med * masa * G * via * 1.2, mu_med * masa * G * via * 1.2)
		fm *= maxf(0.2, 1.0 - a.esc * (absf(ex) * 2.5 + absf(sobra) * 3.0))
		apply_torque(up * tz)

	# neumáticos
	for r in ruedas:
		var ang := giro if r.del else 0.0
		if not r.suelo:
			r.omega = lerpf(r.omega, vl / radio + fm / masa * 6.0, dt * 4.0); r.desliza = 0.0; continue
		var nn: Vector3 = r.normal; var su: Dictionary = Tramo.SUELOS[r.tipo]; var mu: float = su.agarre * agarre_suelto
		var ad := b.z.rotated(up, ang); ad = (ad - nn * ad.dot(nn)).normalized(); var la := nn.cross(ad)
		var rel_p: Vector3 = r.punto - cdg; var vp := linear_velocity + angular_velocity.cross(rel_p)
		var v_ad := vp.dot(ad); var v_la := vp.dot(la); var lim: float = mu * r.fz
		var alfa := atan2(v_la, maxf(absf(v_ad), 3.0))
		var fy := -lim * (0.55 if mano_ and not r.del else 1.0) * sin(a.caida * atan((7.0 + 7.0 * minf(1.0, mu)) * alfa))
		var lento := maxf(0.0, 1.0 - absf(v_ad) / 3.0); fy = lerpf(fy, clampf(-v_la * masa * 2.5, -lim, lim), lento)
		var fx := fm * (reparto if r.del else 1.0 - reparto) * 0.5
		if a.tc > 0.0 and fx != 0.0:
			var libre := sqrt(maxf(0.0, (lim * 0.94) ** 2 - fy * fy)); if absf(fx) > libre: fx = lerpf(fx, signf(fx) * maxf(libre, lim * 0.15), a.tc)
		var pide := absf(fx) / maxf(lim, 1.0)
		var fb := fr * frenada * masa * G * (reparto_freno if r.del else 1.0 - reparto_freno) * 0.5
		if mano_ and not r.del: fb = maxf(fb, lim * 0.95)
		if suelto: fb = masa * G * 0.3
		if fb > 0.0: fx += clampf(-v_ad * masa * 6.0, -fb, fb)
		fx -= clampf(v_ad * 40.0, -1.0, 1.0) * su.rodadura * r.fz
		var tt := Vector2(fx, fy).length(); var pasa := tt / maxf(lim, 1.0)
		if tt > lim: fx *= lim / tt; fy *= lim / tt
		apply_force(nn * r.fz, r.punto - global_position) # (la posición va respecto al origen del cuerpo)
		apply_force(ad * fx + la * fy, r.punto - global_position + up * (alto_cdg * 0.35)) # algo más arriba del suelo: vuelca menos
		var bloq: bool = mano_ and not r.del
		var des := clampf((absf(alfa) - 0.12) * 3.0, 0.0, 1.0) if absf(vl) > 3.0 else 0.0
		r.desliza = clampf(maxf(des, maxf((pasa - 1.0) * 0.8, (pide - 1.0) * 0.8 if ac > 0.5 else 0.0)) + (0.6 if bloq and absf(vl) > 2.0 else 0.0), 0.0, 1.0)
		r.omega = 0.0 if bloq else v_ad / radio * (1.0 + (clampf(pide - 0.9, 0.0, 1.0) if fm != 0.0 else 0.0))

	apply_central_force(-linear_velocity * linear_velocity.length() * aire)
	if en_suelo == 0: # en el aire se estabiliza un poco, para caer sobre las ruedas
		var lado_ := up.cross(Vector3.UP); apply_torque(lado_ * masa * 1.4 - angular_velocity * masa * 0.9)

func _process(dt: float) -> void:
	for r in ruedas:
		var e: Node3D = r.eje; var baja: float = clampf(r.comp - recorrido, -recorrido, tope)
		e.position.y = lerpf(e.position.y, radio + baja, minf(1.0, dt * 30.0))
		if r.del: e.rotation.y = giro
		r.malla.rotate_x(r.omega * dt)
	var luz := 6.0 if (freno > 0.05 and not atras) or mano else 1.2
	for m in _pilotos: m.emission_energy_multiplier = luz

func volcado() -> bool: return global_transform.basis.y.y < 0.35
