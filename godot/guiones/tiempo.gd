class_name Tiempo
extends Node3D
## El tiempo que hace: cielo, sol, niebla, suelo mojado, lluvia y faros. El sol cae siempre por el mismo rumbo, que es
## el de la foto del cielo despejado; las demás se giran al prepararlas.

const NOMBRES := {"despejado": "despejado", "atardecer": "atardecer", "lluvia": "lluvia", "niebla": "niebla"}
# foto, su energía, [color, energía, altura] del sol, ambiente, [color, energía, densidad, cuánto tapa el cielo, perspectiva aérea] de la niebla, exposición, contraste, saturación
const TIEMPOS := {
	"despejado": {"foto": "cielo_2k", "cielo": 0.85, "sol": [Color(1.0, 0.94, 0.84), 1.9, 48.0], "ambiente": 1.0, "niebla": [Color(0.62, 0.72, 0.85), 0.9, 0.00028, 0.0, 0.35], "exposicion": 1.05, "contraste": 1.06, "saturacion": 1.12},
	"atardecer": {"foto": "atardecer_2k", "cielo": 0.8, "sol": [Color(1.0, 0.72, 0.47), 2.2, 12.0], "ambiente": 0.95, "niebla": [Color(0.86, 0.60, 0.48), 0.75, 0.00065, 0.0, 0.45], "exposicion": 1.1, "contraste": 1.06, "saturacion": 0.98, "faros": 0.6, "cielo_web": 1.35},
	"lluvia": {"foto": "lluvia_2k", "cielo": 1.0, "sol": [Color(0.80, 0.87, 1.0), 0.45, 55.0], "ambiente": 1.5, "niebla": [Color(0.46, 0.51, 0.56), 0.85, 0.0032, 0.35, 0.2], "exposicion": 1.15, "contraste": 1.05, "saturacion": 0.95, "faros": 1.0, "mojado": 1.0, "agarre": 0.84, "cielo_web": 1.7},
	"niebla": {"foto": "niebla_1k", "cielo": 0.8, "sol": [Color(1.0, 0.95, 0.88), 0.45, 40.0], "ambiente": 1.1, "niebla": [Color(0.70, 0.73, 0.75), 0.85, 0.0105, 0.88, 0.0], "exposicion": 1.05, "contraste": 1.0, "saturacion": 0.92, "faros": 1.0, "mojado": 0.35, "agarre": 0.94},
}
var cual := "despejado"
var mojado := 0.0
var _web := false
var _alta := false
var _amb: Environment
var _sol: DirectionalLight3D
var _suelo: ShaderMaterial
var _lluvia: MeshInstance3D
var _mat: ShaderMaterial
var _faro: SpotLight3D
var _coche: Coche
var _t := 0.0
var _ant := Vector3.INF
var _vel := Vector3.ZERO

func montar(amb: Environment, sol: DirectionalLight3D, alta: bool) -> void: _amb = amb; _sol = sol; _alta = alta; _web = RenderingServer.get_current_rendering_method() == "gl_compatibility"

func poner(c: String) -> void:
	cual = c if TIEMPOS.has(c) else "despejado"; var d: Dictionary = TIEMPOS[cual]; var foto: String = "res://recursos/cielo/%s.hdr" % d.foto
	if _alta and cual == "despejado" and ResourceLoader.exists("res://recursos/cielo/cielo_4k.hdr"): foto = "res://recursos/cielo/cielo_4k.hdr"
	var ps: PanoramaSkyMaterial = _amb.sky.sky_material; ps.panorama = load(foto); ps.energy_multiplier = d.cielo * (d.get("cielo_web", 1.0) if _web else 1.0)
	_amb.ambient_light_energy = d.ambiente * (1.5 if _web else 1.0); _amb.tonemap_exposure = d.exposicion * (0.876 if _web else 1.0); _amb.adjustment_contrast = d.contraste * (0.906 if _web else 1.0); _amb.adjustment_saturation = d.saturacion * (0.893 if _web else 1.0)
	_amb.fog_light_color = d.niebla[0]; _amb.fog_light_energy = d.niebla[1]; _amb.fog_density = d.niebla[2]; _amb.fog_sky_affect = d.niebla[3]; _amb.fog_aerial_perspective = d.niebla[4]
	var az := 0.5947 * TAU; var el := deg_to_rad(d.sol[2]); _sol.look_at_from_position(Vector3.ZERO, -Vector3(sin(az) * cos(el), sin(el), -cos(az) * cos(el))); _sol.light_color = d.sol[0]; _sol.light_energy = d.sol[1] * (0.658 if _web else 1.0)
	mojado = d.get("mojado", 0.0); _al_tramo()

func al_tramo(t: Tramo, coche: Coche) -> void:
	_suelo = t._mat_suelo; set_meta("tramo", t)
	_faro = SpotLight3D.new(); _faro.spot_range = 48.0; _faro.spot_angle = 34.0; _faro.spot_angle_attenuation = 0.7; _faro.spot_attenuation = 0.9; _faro.light_color = Color(1.0, 0.95, 0.85); _faro.shadow_enabled = false; _faro.light_specular = 0.6; _faro.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF; add_child(_faro); _coche = coche # (no cuelga del coche: al cambiarlo se borra todo lo suyo)
	_mat = ShaderMaterial.new(); _mat.shader = load("res://sombreadores/lluvia.gdshader")
	for p in ["alturas", "lado", "celdas"]: _mat.set_shader_parameter(p, _suelo.get_shader_parameter(p))
	var az := RandomNumberGenerator.new(); az.seed = 4; var v := PackedVector3Array(); var uv := PackedVector2Array(); var c0 := PackedFloat32Array(); var ix := PackedInt32Array(); var gotas := 2600 if _alta else 1800; var salpican := 700 if _alta else 260
	for k in gotas + salpican:
		var b := v.size(); var q := [az.randf(), az.randf(), az.randf(), az.randf()]
		for e in [[-1.0, 0.0], [1.0, 0.0], [-1.0, 0.499], [1.0, 0.499]]: v.append(Vector3.ZERO); uv.append(Vector2(e[0], e[1] + (0.0 if k < gotas else 2.0))); c0.append_array(q)
		ix.append_array([b, b + 1, b + 2, b + 1, b + 3, b + 2])
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = v; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_CUSTOM0] = c0; a[Mesh.ARRAY_INDEX] = ix
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	_lluvia = MeshInstance3D.new(); _lluvia.mesh = m; _lluvia.material_override = _mat; _lluvia.custom_aabb = AABB(Vector3(-900, -200, -900), Vector3(1800, 900, 1800)); _lluvia.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; _lluvia.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF; add_child(_lluvia); _al_tramo()

func _al_tramo() -> void:
	if _suelo == null: return
	var t: Tramo = get_meta("tramo"); var d: Dictionary = TIEMPOS[cual]; t.agarre = d.get("agarre", 1.0); _suelo.set_shader_parameter("mojado", mojado);
	if t.pueblo: for m in t.pueblo.mats: m.set_shader_parameter("mojado", mojado)
	if t.pueblo and _web: _amb.ambient_light_sky_contribution = 0.3; _amb.ambient_light_color = Color(0.80, 0.87, 1.0) if cual != "atardecer" else Color(0.85, 0.78, 0.85); _amb.ambient_light_energy = d.ambiente * 0.52; _sol.light_energy = d.sol[1] * 0.42 # paredes blancas: con la luz de los otros tramos, unas se queman y otras se quedan negras
	_lluvia.visible = cual == "lluvia"
	var f: float = d.get("faros", 0.0); _faro.visible = f > 0.0; _faro.light_energy = f * (2.5 if _web else 5.0)

func _process(dt: float) -> void:
	if _faro and _faro.visible: _faro.global_transform = _coche.get_global_transform_interpolated() * Transform3D(Basis.from_euler(Vector3(0.07, PI, 0)), Vector3(0, _coche.alto * 0.48, _coche.largo * 0.5 + 0.1))
	if _lluvia == null or not _lluvia.visible: return
	var cam := get_viewport().get_camera_3d()
	if cam == null: return
	var p := cam.global_position; var v := (p - _ant) / maxf(dt, 0.001) if _ant != Vector3.INF else Vector3.ZERO; _ant = p
	if v.length() > 90.0: v = Vector3.ZERO # un salto de cámara
	_vel = _vel.lerp(v, minf(1.0, dt * 8.0)); _t = fposmod(_t + dt, 600.0); _mat.set_shader_parameter("camara", p); _mat.set_shader_parameter("vel", _vel); _mat.set_shader_parameter("t", _t)
