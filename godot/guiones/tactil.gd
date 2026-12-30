class_name Tactil
extends Control
## Mandos en pantalla para el móvil: flechas a la izquierda; pedales y freno de mano a la derecha. Admite varios dedos.
signal pulsado(que: String)
var gas := 0.0
var freno := 0.0
var volante := 0.0
var mano := false
var _dedos := {}
var _zonas := {}

func _ready() -> void: set_anchors_and_offsets_preset(PRESET_FULL_RECT); mouse_filter = MOUSE_FILTER_IGNORE; resized.connect(_colocar); _colocar()

func _colocar() -> void:
	var s := size; if s.x < 10: s = get_viewport_rect().size
	var r := s.y * 0.105; var m := s.y * 0.05 + 18.0
	_zonas = {"izq": [Vector2(m + r, s.y - m - r), r, "izq"], "der": [Vector2(m + r * 3.35, s.y - m - r), r, "der"],
		"gas": [Vector2(s.x - m - r, s.y - m - r * 1.25), r * 1.2, "GAS"], "freno": [Vector2(s.x - m - r * 3.6, s.y - m - r), r, "FRENO"], "mano": [Vector2(s.x - m - r * 3.0, s.y - m - r * 3.3), r * 0.78, "MANO"],
		"camara": [Vector2(s.x - m - r * 0.5, s.y * 0.40), r * 0.52, "CÁM"], "volver": [Vector2(s.x - m - r * 1.9, s.y * 0.40), r * 0.52, "volver"]}
	queue_redraw()

func _input(e: InputEvent) -> void:
	if not is_visible_in_tree(): _dedos.clear(); return
	if e is InputEventScreenTouch:
		var p := _local(e.position)
		if e.pressed:
			_dedos[e.index] = p; var z := _zona(p)
			if z in ["camara", "volver"]: pulsado.emit(z)
		else: _dedos.erase(e.index)
	elif e is InputEventScreenDrag: _dedos[e.index] = _local(e.position)
	else: return
	queue_redraw()

func _local(p: Vector2) -> Vector2: return get_global_transform_with_canvas().affine_inverse() * p
func _zona(p: Vector2) -> String:
	var mejor := ""; var dm := 1.35
	for z in _zonas: var d: float = p.distance_to(_zonas[z][0]) / _zonas[z][1]; if d < dm: dm = d; mejor = z
	return mejor

func _process(_dt: float) -> void:
	var h := {}
	for k in _dedos: h[_zona(_dedos[k])] = true
	gas = 1.0 if h.has("gas") else 0.0; freno = 1.0 if h.has("freno") else 0.0; mano = h.has("mano")
	volante = (1.0 if h.has("der") else 0.0) - (1.0 if h.has("izq") else 0.0)

func _draw() -> void:
	var f := get_theme_default_font(); var h := {}
	for k in _dedos: h[_zona(_dedos[k])] = true
	for z in _zonas:
		var c: Vector2 = _zonas[z][0]; var r: float = _zonas[z][1]; var on := h.has(z)
		draw_circle(c, r, Color(1, 1, 1, 0.34) if on else Color(0.05, 0.07, 0.09, 0.38)); draw_arc(c, r, 0, TAU, 48, Color(1, 1, 1, 0.55), 2.0, true)
		# las flechas van dibujadas: en la web no hay fuente que tenga esos símbolos
		if z in ["izq", "der"]:
			var q := r * (0.42 if z == "der" else -0.42); draw_colored_polygon([c + Vector2(q, 0), c + Vector2(-q * 0.7, -r * 0.42), c + Vector2(-q * 0.7, r * 0.42)], Color(1, 1, 1, 0.9)); continue
		if z == "volver":
			draw_arc(c, r * 0.42, -PI * 0.35, PI * 1.25, 24, Color(1, 1, 1, 0.9), r * 0.13, true)
			var pt := c + Vector2.from_angle(-PI * 0.35) * r * 0.42; draw_colored_polygon([pt + Vector2(-r * 0.3, -r * 0.08), pt + Vector2(r * 0.12, -r * 0.26), pt + Vector2(r * 0.1, r * 0.2)], Color(1, 1, 1, 0.9)); continue
		var t: String = _zonas[z][2]; var tam := int(r * 0.36); var w := f.get_string_size(t, HORIZONTAL_ALIGNMENT_LEFT, -1, tam)
		draw_string(f, c + Vector2(-w.x / 2, tam * 0.36), t, HORIZONTAL_ALIGNMENT_LEFT, -1, tam, Color(1, 1, 1, 0.9))
