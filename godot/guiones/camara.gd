class_name CamaraRally
extends Camera3D
enum {PERSECUCION, CAPO, CABINA}
const NOMBRES := ["Persecución", "Capó", "Cabina"]
var modo := PERSECUCION
var coche: Coche
var tramo: Tramo
var _dir := Vector3.FORWARD
var _y := 0.0
var _t := 0.0

func saltar() -> void: _dir = coche.global_transform.basis.z; _y = coche.global_position.y; reset_physics_interpolation()

func _ready() -> void: near = 0.12; far = 5200.0; physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF; process_priority = 10

func _process(dt: float) -> void:
	if coche == null: return
	_t += dt
	var t := coche.get_global_transform_interpolated(); var v := coche.linear_velocity; var vel := v.length()
	var vib := clampf(vel / 45.0, 0.0, 1.0) * 0.006 + coche.golpe * 0.03
	var tiembla := Vector3(sin(_t * 47.0), sin(_t * 61.0 + 1.0), 0) * vib
	if modo == PERSECUCION:
		var obj := t.basis.z; obj.y = 0.0; obj = obj.normalized()
		if vel > 4.0 and not coche.atras: var w := v; w.y = 0.0; if w.length() > 1.0: obj = obj.slerp(w.normalized(), 0.45) if obj.dot(w.normalized()) > -0.5 else obj
		_dir = _dir.slerp(obj, 1.0 - exp(-dt * 5.5)).normalized() if _dir.dot(obj) > -0.98 else obj
		_y = lerpf(_y, t.origin.y, 1.0 - exp(-dt * 9.0))
		var lejos := 5.3 + clampf(vel / 45.0, 0.0, 1.0) * 1.2
		var p := Vector3(t.origin.x, _y, t.origin.z) - _dir * lejos + Vector3(0, 2.05, 0); p.y = maxf(p.y, tramo.altura(p.x, p.z) + 0.7)
		global_position = p + tiembla; look_at(Vector3(t.origin.x, _y + 1.05, t.origin.z) + _dir * 2.2); fov = lerpf(fov, 62.0 + clampf(vel / 45.0, 0.0, 1.0) * 14.0, minf(1.0, dt * 4.0))
	else:
		var pos := Vector3(0, 1.5, 0.72) if modo == CAPO else Vector3(-0.33, 1.12, -0.06)
		global_transform = t * Transform3D(Basis(Vector3.UP, PI), pos); if modo == CAPO: rotate_object_local(Vector3.RIGHT, -0.09) # por encima de los focos
		translate_object_local(tiembla); fov = 72.0 + clampf(vel / 45.0, 0.0, 1.0) * 6.0
