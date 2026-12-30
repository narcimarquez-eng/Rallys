class_name Marcador
extends Control
## Lo que se ve en carrera: velocidad, cuentavueltas, tiempos, minimapa y las notas del copiloto.
var juego: Node
var _aviso := ""
var _t_aviso := 0.0
var _color_aviso := Color.WHITE
var _mapa := PackedVector2Array()
var _f: Font

func _ready() -> void: set_anchors_and_offsets_preset(PRESET_FULL_RECT); mouse_filter = MOUSE_FILTER_IGNORE; _f = get_theme_default_font()

func avisar(t: String, color := Color.WHITE, seg := 2.2) -> void: _aviso = t; _color_aviso = color; _t_aviso = seg

static func tiempo(t: float) -> String:
	if t <= 0.0: return "--:--.---"
	var ms := int(round(t * 1000.0)); return "%d:%02d.%03d" % [ms / 60000, ms / 1000 % 60, ms % 1000]

func _process(dt: float) -> void: _t_aviso -= dt; queue_redraw()

func _txt(p: Vector2, t: String, tam: int, c := Color.WHITE, al := 0) -> void: # al: 0 izquierda, 1 centro, 2 derecha
	var w := _f.get_string_size(t, HORIZONTAL_ALIGNMENT_LEFT, -1, tam).x; p.x -= w * al * 0.5
	draw_string_outline(_f, p, t, HORIZONTAL_ALIGNMENT_LEFT, -1, tam, maxi(4, tam / 6), Color(0, 0, 0, 0.55)); draw_string(_f, p, t, HORIZONTAL_ALIGNMENT_LEFT, -1, tam, c)

func _draw() -> void:
	if juego == null or juego.coche == null: return
	var s := size; var c: Coche = juego.coche; var t: Tramo = juego.tramo; var gris := Color(1, 1, 1, 0.7)
	# velocidad (con mandos táctiles va arriba en el centro, que abajo están los dedos)
	var o := Vector2(s.x - 130, s.y - 120) if not juego.tactil.visible else Vector2(s.x / 2, s.y - 92)
	var frac := clampf((c.rpm - 0.0) / 8000.0, 0.0, 1.0); var a0 := PI * 0.8; var a1 := PI * 2.2
	draw_arc(o, 78, a0, a1, 48, Color(0, 0, 0, 0.4), 13, true); draw_arc(o, 78, lerpf(a0, a1, 6700.0 / 8000.0), a1, 16, Color(0.9, 0.15, 0.1, 0.6), 13, true)
	draw_arc(o, 78, a0, lerpf(a0, a1, frac), 48, Color(1, 0.35, 0.2) if c.rpm > 6700.0 else Color(0.98, 0.72, 0.2), 9, true)
	_txt(o + Vector2(0, 12), str(int(absf(c.velocidad) * 3.6)), 48, Color.WHITE, 1); _txt(o + Vector2(0, 34), "km/h", 15, gris, 1)
	_txt(o + Vector2(0, 72), "R" if c.atras else str(c.marcha), 30, Color(0.98, 0.8, 0.35), 1)
	# tiempos
	_txt(Vector2(28, 48), tiempo(juego.t_vuelta) if juego.t_vuelta > 0 else "0:00.000", 36)
	_txt(Vector2(28, 76), "Vuelta %d/%d" % [mini(juego.vuelta, juego.vueltas), juego.vueltas], 18, gris)
	_txt(Vector2(28, 100), "Récord " + tiempo(juego.record), 18, Color(0.98, 0.8, 0.35))
	if juego.demo: _txt(Vector2(s.x / 2, 40), "Demostración · toca o pulsa una tecla para volver al menú", 18, gris, 1)
	_minimapa(Rect2(s.x - 190, 22, 165, 165), t, c)
	if juego.estado == juego.CARRERA: _notas(Vector2(s.x / 2, 92), t)
	if _t_aviso > 0.0: var k := _color_aviso; k.a = clampf(_t_aviso * 2.0, 0, 1); _txt(Vector2(s.x / 2, s.y * 0.36), _aviso, 54 if _aviso.length() > 3 else 120, k, 1)

func _minimapa(r: Rect2, t: Tramo, c: Coche) -> void:
	if _mapa.is_empty():
		for i in range(0, t.n(), 8): _mapa.append(Vector2(t.puntos[i].x, t.puntos[i].z) / t.lado + Vector2(0.5, 0.5))
		_mapa.append(_mapa[0])
	var m := PackedVector2Array()
	for p in _mapa: m.append(r.position + p * r.size)
	draw_polyline(m, Color(0, 0, 0, 0.55), 7, true); draw_polyline(m, Color(1, 1, 1, 0.9), 3, true)
	for k in 4: draw_circle(m[int(k / 4.0 * (m.size() - 1))], 3.5, Color(0.95, 0.55, 0.05) if k else Color(0.9, 0.1, 0.1))
	var p := r.position + (Vector2(c.global_position.x, c.global_position.z) / t.lado + Vector2(0.5, 0.5)) * r.size
	draw_circle(p, 6.5, Color.BLACK); draw_circle(p, 5, Color(0.25, 0.65, 1.0))

func _notas(o: Vector2, t: Tramo) -> void:
	# próxima curva: del 1 (horquilla) al 6 (casi recta), como las notas de rally
	var i: int = juego.idx; var lej := int((25.0 + maxf(0.0, juego.coche.velocidad) * 2.6) / t.paso()); var k := 0
	while k < lej and absf(t.curvas[posmod(i + k, t.n())]) < 0.0065: k += 1
	if k >= lej: return
	var sg := signf(t.curvas[posmod(i + k, t.n())]); var mx := 0.0; var j := k
	while j < k + 60 and t.curvas[posmod(i + j, t.n())] * sg > 0.004: mx = maxf(mx, absf(t.curvas[posmod(i + j, t.n())])); j += 1
	var r := 1.0 / mx; var num := 1 if r < 28 else (2 if r < 42 else (3 if r < 60 else (4 if r < 85 else (5 if r < 115 else 6))))
	var col: Color = [Color(0.95, 0.2, 0.15), Color(0.98, 0.42, 0.12), Color(1, 0.65, 0.15), Color(1, 0.85, 0.25), Color(0.75, 0.9, 0.35), Color(0.45, 0.85, 0.45)][num - 1]
	draw_rect(Rect2(o - Vector2(92, 58), Vector2(184, 84)), Color(0.04, 0.05, 0.07, 0.5))
	# flecha: recta y giro según lo cerrada que es (el signo + es a la izquierda)
	var ang: float = [2.5, 1.9, 1.5, 1.1, 0.75, 0.45][num - 1]; var p := o + Vector2(-46, 18); var v := PackedVector2Array([p, p + Vector2(0, -14)]); var d := -PI / 2
	for q in 12: d -= sg * ang / 12.0; v.append(v[-1] + Vector2(cos(d), sin(d)) * 4.2)
	draw_polyline(v, col, 7, true); var f := v[-1]; var u := Vector2(cos(d), sin(d)); draw_colored_polygon(PackedVector2Array([f + u * 15, f + u.orthogonal() * 10, f - u.orthogonal() * 10]), col)
	_txt(o + Vector2(36, 4), str(num), 48, col, 1); _txt(o + Vector2(36, 21), "%d m" % (k * t.paso()) if k > 2 else "ya", 14, Color(1, 1, 1, 0.8), 1)
