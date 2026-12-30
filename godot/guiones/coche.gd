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

const CARPETA := "res://recursos/coches/"
const DE_SERIE := {"masa": 1230.0, "potencia": 280.0, "reparto": 0.5, "recorrido": 0.18, "tope": 0.12, "alto_cdg": 0.48, "amortiguacion": 0.36,
	"frenada": 1.0, "reparto_freno": 0.64, "agarre_suelto": 1.0, "giro_max": 0.6, "aire": 0.9, "tono": 1.0}

# Conducción (recursos/coches/fichas.json)
var masa := 1230.0
var potencia := 280.0 # kW
var reparto := 0.5
var recorrido := 0.21
var tope := 0.15
var alto_cdg := 0.46
var amortiguacion := 0.36
var frenada := 1.0
var reparto_freno := 0.64
var agarre_suelto := 1.0
var giro_max := 0.6
var aire := 0.9
var tono := 1.0 # del motor: los eléctricos silban y el camión ronca
# Medidas (medidas.json, las saca herramientas/blender/taller.py)
var radio := 0.339
var ejes := 1.3        # media batalla
var via := 0.88        # del centro al apoyo de cada rueda
var largo := 4.1
var alto := 1.5
var ojo_capo := Vector3(0, 1.5, 0.72)
var ojo_cabina := Vector3.INF # sin volante modelado no hay vista de cabina

static var _fichas := {}
var id := ""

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
var _pilotos: Array[BaseMaterial3D] = []
var _extra: Array[Dictionary] = []
var _v_ant := Vector3.ZERO

static func fichas() -> Dictionary:
	if _fichas.is_empty(): _fichas = JSON.parse_string(FileAccess.get_file_as_string(CARPETA + "fichas.json"))
	return _fichas

func _ready() -> void:
	center_of_mass_mode = CENTER_OF_MASS_MODE_CUSTOM
	collision_layer = 4; collision_mask = 3; can_sleep = false; continuous_cd = true; linear_damp = 0.0; angular_damp = 0.05
	var fis := PhysicsMaterial.new(); fis.friction = 0.25; fis.bounce = 0.05; physics_material_override = fis
	if id == "": montar("rally_wrc")

## Monta el coche «cual»: ficha de conducción, colisión, carrocería y ruedas. Se puede llamar para cambiarlo por otro.
func montar(cual: String) -> void:
	for h in get_children(): remove_child(h); h.queue_free()
	ruedas = []; _pilotos = []; _extra = []; id = cual
	var datos: Dictionary = DE_SERIE.merged(fichas()[id].datos, true)
	for k in datos: set(k, datos[k])
	var m: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(CARPETA + id + "/medidas.json"))
	var por := {}
	for r in m.ruedas: por[r.id] = r
	var zd: float = por.FL.z; var zt: float = (por.RL.z + por.R2L.z) / 2.0 if por.has("R2L") else por.RL.z # el camión apoya entre sus dos ejes traseros
	ejes = (zd - zt) / 2.0; radio = por.RL.y; via = por.FL.x * 0.93; largo = m.max[2] - m.min[2]; alto = m.techo
	mass = masa; center_of_mass_mode = CENTER_OF_MASS_MODE_CUSTOM; center_of_mass = Vector3(0, alto_cdg, (zd + zt) / 2.0 + 0.05)
	var kl := pow(largo / 4.14, 2.0); inertia = Vector3(masa * 2.0 * kl, masa * 2.05 * kl, masa * 0.62 * pow(m.ancho / 1.95, 2.0) * pow(maxf(alto, 1.3) / 1.44, 1.0)) # cabeceo, guiñada y balanceo
	_iz = inertia.y; _k = masa * G / 4.0 / recorrido; _c = 2.0 * amortiguacion * sqrt(_k * masa / 4.0)
	# colisión: caja baja por encima de los bajos y otra para el habitáculo
	var y0 := maxf(radio * 1.05, 0.36); var y1: float = maxf(m.cintura - 0.08, y0 + 0.35); var medio: float = (m.min[2] + m.max[2]) / 2.0; var zc: float = (m.cabina[0] + m.cabina[1]) / 2.0
	for d in [[Vector3(m.ancho * 0.9, y1 - y0, largo * 0.9), Vector3(0, (y0 + y1) / 2.0, medio)], [Vector3(m.ancho * 0.72, maxf(alto - y1, 0.2), (m.cabina[1] - m.cabina[0]) * 0.8), Vector3(0, (y1 + alto) / 2.0, zc)]]:
		var c := CollisionShape3D.new(); var f := BoxShape3D.new(); f.size = d[0]; c.shape = f; c.position = d[1]; add_child(c)
	var cuerpo: Node3D = load(CARPETA + id + "/carroceria.glb").instantiate(); add_child(cuerpo); _acabados(cuerpo)
	for cual_rueda in ["FL", "FR", "RL", "RR", "R2L", "R2R"]: # las cuatro primeras son las de la física; el resto solo se ven
		if not por.has(cual_rueda): continue
		var r: Dictionary = por[cual_rueda]; var del: bool = r.id[0] == "F"; var s := signf(r.x)
		var eje := Node3D.new(); add_child(eje); eje.position = Vector3(r.x, r.y, r.z); eje.rotation.z = r.caida
		var pinza := cuerpo.find_child("Pinza_" + r.id, true, false)
		if pinza: # con su sitio en el coche, haya o no entrado ya en escena
			var tp := Transform3D.IDENTITY; var n: Node = pinza
			while n != cuerpo: tp = n.transform * tp; n = n.get_parent()
			pinza.owner = null; pinza.get_parent().remove_child(pinza); eje.add_child(pinza); pinza.transform = eje.transform.affine_inverse() * cuerpo.transform * tp
		var malla: Node3D = load("%s%s/%s.glb" % [CARPETA, id, r.malla]).instantiate(); eje.add_child(malla)
		if ruedas.size() == 4: _extra.append({"eje": eje, "malla": malla, "y": r.y, "de": 2 if s > 0 else 3}); continue
		ruedas.append({"eje": eje, "malla": malla, "y": r.y, "local": Vector3(s * via, radio, zd if del else zt), "del": del, "comp": recorrido, "ant": recorrido,
			"suelo": false, "tipo": "tierra", "punto": Vector3.ZERO, "normal": Vector3.UP, "omega": 0.0, "desliza": 0.0, "fz": 0.0})
	# cámaras: el capó, justo por encima de lo más alto que haya delante; la cabina, detrás del volante
	var zv: float = minf(m.cabina[1], m.max[2] - 0.7); var techo_capo := 0.0
	for p in m.perfil: if p[0] >= zv - 0.05: techo_capo = maxf(techo_capo, p[1])
	ojo_capo = Vector3(0, techo_capo + 0.26, zv - 0.05)
	ojo_cabina = Vector3(m.volante[0], m.volante[1] + 0.28, m.volante[2] - 0.38) if m.volante else Vector3.INF
	reset_physics_interpolation()

func _acabados(cuerpo: Node3D) -> void:
	for m in cuerpo.find_children("*", "MeshInstance3D", true, false):
		var opaca := true
		for s in m.mesh.get_surface_count():
			var mat := m.mesh.surface_get_material(s) as BaseMaterial3D
			if mat == null: continue
			var nom := mat.resource_name
			if nom in ["pintura", "techo"]: # chapa: con mucho metal se ve negra a la sombra
				mat.metallic = minf(mat.metallic, 0.35); mat.roughness = clampf(mat.roughness, 0.22, 0.5) if mat.roughness < 0.55 else mat.roughness
				mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC # rótulos nítidos de lado
				mat.clearcoat_enabled = RenderingServer.get_current_rendering_method() == "forward_plus"; mat.clearcoat = 0.8; mat.clearcoat_roughness = 0.08
			if nom.begins_with("pilotos"): _pilotos.append(mat)
			if mat.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED or nom in ["faros", "pilotos", "intermitentes"]: opaca = false
		if not opaca: m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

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
			r.fz = clampf(fz, 0.0, masa * G * 3.5); en_suelo += 1; mu_med += Tramo.SUELOS[r.tipo].agarre * agarre_suelto * tramo.agarre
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
		var nn: Vector3 = r.normal; var su: Dictionary = Tramo.SUELOS[r.tipo]; var mu: float = su.agarre * agarre_suelto * tramo.agarre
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
		e.position.y = lerpf(e.position.y, r.y + baja, minf(1.0, dt * 30.0))
		if r.del: e.rotation.y = giro
		r.malla.rotate_x(r.omega * dt)
	for x in _extra: x.eje.position.y = ruedas[x.de].eje.position.y - ruedas[x.de].y + x.y; x.malla.rotate_x(ruedas[x.de].omega * dt)
	var luz := 6.0 if (freno > 0.05 and not atras) or mano else 1.2
	for m in _pilotos: m.emission_energy_multiplier = luz

func volcado() -> bool: return global_transform.basis.y.y < 0.35
