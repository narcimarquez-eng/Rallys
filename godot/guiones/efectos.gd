class_name Efectos
extends Node3D
## Polvo, piedras y rodadas de las ruedas.
const HUELLAS := 1400
var coche: Coche
var alta := false
var mojado := 0.0 # con el suelo mojado no hay polvo: salta agua sucia
var _polvo: Array[GPUParticles3D] = []
var _piedras: Array[GPUParticles3D] = []
var _mm: MultiMesh
var _sig := 0
var _ult := [Vector3.INF, Vector3.INF, Vector3.INF, Vector3.INF]

func montar(c: Coche, calidad_alta: bool) -> void:
	coche = c; alta = calidad_alta
	for i in 4: _polvo.append(_emisor(120 if alta else 60, 1.7, 0.9, _mat_polvo(), true)); _piedras.append(_emisor(26 if alta else 12, 0.7, 0.05, _mat_piedra(), false))
	_mm = MultiMesh.new(); _mm.transform_format = MultiMesh.TRANSFORM_3D; _mm.use_colors = true
	var q := QuadMesh.new(); q.size = Vector2.ONE; q.orientation = PlaneMesh.FACE_Y
	var m := StandardMaterial3D.new(); m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; m.vertex_color_use_as_albedo = true; m.albedo_texture = _borrosa(false); m.roughness = 1.0
	m.render_priority = -1; q.material = m; _mm.mesh = q; _mm.instance_count = HUELLAS
	for i in HUELLAS: _mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3.ONE * 0.0001), Vector3(0, -500, 0))); _mm.set_instance_color(i, Color(0, 0, 0, 0))
	var mi := MultiMeshInstance3D.new(); mi.multimesh = _mm; mi.custom_aabb = AABB(Vector3(-900, -100, -900), Vector3(1800, 600, 1800)); mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF; add_child(mi)

func _borrosa(redonda: bool) -> Texture2D:
	var im := Image.create(64, 64, true, Image.FORMAT_RGBA8); var ru := FastNoiseLite.new(); ru.frequency = 0.055; ru.seed = 5
	for y in 64:
		for x in 64:
			var u := x / 31.5 - 1.0; var v := y / 31.5 - 1.0
			var a := clampf(1.0 - sqrt(u * u + v * v), 0.0, 1.0) if redonda else clampf((1.0 - absf(u)) * 3.0, 0.0, 1.0)
			a = smoothstep(0.0, 1.0, a) * clampf(0.75 + ru.get_noise_2d(x, y) * 0.9, 0.0, 1.0); im.set_pixel(x, y, Color(1, 1, 1, a))
	im.generate_mipmaps(); return ImageTexture.create_from_image(im)

func _mat_polvo() -> Material:
	var m := StandardMaterial3D.new(); m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; m.albedo_texture = _borrosa(true); m.vertex_color_use_as_albedo = true
	m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES; m.roughness = 1.0; m.shading_mode = BaseMaterial3D.SHADING_MODE_PER_VERTEX; m.disable_receive_shadows = true
	if alta: m.proximity_fade_enabled = true; m.proximity_fade_distance = 0.6
	m.distance_fade_mode = BaseMaterial3D.DISTANCE_FADE_PIXEL_ALPHA; m.distance_fade_min_distance = 0.8; m.distance_fade_max_distance = 3.0
	return m

func _mat_piedra() -> Material:
	var m := StandardMaterial3D.new(); m.albedo_color = Color(0.4, 0.34, 0.27); m.roughness = 1.0; return m

func _emisor(cuantas: int, vida: float, tam: float, mat: Material, polvo: bool) -> GPUParticles3D:
	var p := GPUParticles3D.new(); p.amount = cuantas; p.lifetime = vida; p.local_coords = false; p.emitting = false; p.fixed_fps = 0 if alta else 30
	p.visibility_aabb = AABB(Vector3(-40, -10, -40), Vector3(80, 30, 80)); p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var pm := ParticleProcessMaterial.new(); pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE; pm.emission_sphere_radius = 0.16
	pm.direction = Vector3(0, 0.55, -1); pm.spread = 24.0; pm.inherit_velocity_ratio = 0.0
	if polvo:
		pm.gravity = Vector3(0.6, 0.5, 0.2); pm.inherit_velocity_ratio = 0.3; pm.initial_velocity_min = 1.0; pm.initial_velocity_max = 3.4; pm.damping_min = 0.8; pm.damping_max = 1.6; pm.angle_min = -180; pm.angle_max = 180; pm.angular_velocity_min = -30; pm.angular_velocity_max = 30
		pm.scale_min = 0.7; pm.scale_max = 1.5; var c := Curve.new(); c.max_value = 5.0; c.add_point(Vector2(0, 0.7)); c.add_point(Vector2(0.14, 1.9)); c.add_point(Vector2(1, 4.6)); var ct := CurveTexture.new(); ct.curve = c; pm.scale_curve = ct
		var g := Gradient.new(); g.set_color(0, Color(1, 1, 1, 0.0)); g.set_color(1, Color(1, 1, 1, 0.0)); g.add_point(0.05, Color(1, 1, 1, 0.5)); g.add_point(0.35, Color(1, 1, 1, 0.3)); var gt := GradientTexture1D.new(); gt.gradient = g; pm.color_ramp = gt
		var q := QuadMesh.new(); q.size = Vector2.ONE * tam; q.material = mat; p.draw_pass_1 = q
	else:
		pm.gravity = Vector3(0, -9.8, 0); pm.initial_velocity_min = 2.5; pm.initial_velocity_max = 7.0; pm.scale_min = 0.4; pm.scale_max = 1.3
		var b := BoxMesh.new(); b.size = Vector3(tam, tam * 0.7, tam * 0.8); b.material = mat; p.draw_pass_1 = b
	p.process_material = pm; add_child(p); return p

func _physics_process(_dt: float) -> void:
	if coche == null: return
	var v := coche.linear_velocity.length()
	for i in 4:
		var r: Dictionary = coche.ruedas[i]; var d: float = r.desliza
		var fuerza := clampf((v - 5.0) / 26.0, 0.0, 1.0) * (0.35 if r.del else 0.75) + d * 0.7 if r.suelo else 0.0
		var limpio: bool = Tramo.SUELOS[r.tipo].has("limpio") # en la calle no hay polvo: solo el humo de la goma, o el agua
		if limpio and mojado < 0.3: fuerza = maxf(0.0, d - 0.3) * 0.7 if r.suelo else 0.0
		var p := _polvo[i]; p.emitting = fuerza > 0.07
		if p.emitting:
			p.global_transform = Transform3D(coche.global_transform.basis.orthonormalized(), r.punto + Vector3(0, 0.28, 0)); p.amount_ratio = clampf(fuerza * 1.3 * (1.0 - mojado * 0.55), 0.12, 1.0)
			(p.process_material as ParticleProcessMaterial).color = coche.tramo.polvo(r.tipo).lightened(0.3).lerp(Color(0.62, 0.62, 0.60, 0.55), mojado)
		var q := _piedras[i]; q.emitting = r.suelo and not limpio and (d > 0.3 or (v > 17.0 and not r.del))
		if q.emitting: q.global_transform = p.global_transform if p.emitting else q.global_transform; q.amount_ratio = clampf(d + v / 60.0, 0.1, 1.0)
		_rodada(i, r, v, d)

func _rodada(i: int, r: Dictionary, v: float, d: float) -> void:
	if not r.suelo or v < 1.0: _ult[i] = Vector3.INF; return
	var p: Vector3 = r.punto
	if _ult[i] == Vector3.INF: _ult[i] = p; return
	var t: Vector3 = p - _ult[i]; var l := t.length()
	if l < 0.55: return
	if l < 4.0:
		var n: Vector3 = r.normal; var z := t / l; var x := n.cross(z).normalized(); var y := z.cross(x)
		_mm.set_instance_transform(_sig, Transform3D(Basis(x * (0.24 + d * 0.12), y, z * (l * 1.12)), _ult[i] + t * 0.5 + n * 0.025))
		_mm.set_instance_color(_sig, Color(0.13, 0.09, 0.06, 0.22 + d * 0.5)); _sig = (_sig + 1) % HUELLAS
	_ult[i] = p

func limpiar() -> void: _ult = [Vector3.INF, Vector3.INF, Vector3.INF, Vector3.INF]
