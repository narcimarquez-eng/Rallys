class_name Sonido
extends Node
var coche: Coche
var activo := true
var musica := true
var en_carrera := false
var tiempo: Tiempo
var _p := {}
var _gas_ant := 0.0
var _gentio_ant := 0.0

func montar(c: Coche) -> void:
	coche = c
	for n in ["motor", "grava", "derrape", "viento", "publico", "lluvia"]:
		var w: AudioStreamWAV = load("res://recursos/sonido/%s.wav" % n); w.loop_mode = AudioStreamWAV.LOOP_FORWARD; w.loop_begin = 0; w.loop_end = int(w.get_length() * w.mix_rate)
		_p[n] = _nuevo(w); _p[n].volume_db = -80; _p[n].play()
	for n in ["golpe", "pitido", "salida", "control", "valvula", "chapa", "bocina"]: _p[n] = _nuevo(load("res://recursos/sonido/%s.wav" % n))

	for n in ["menu", "tramo"]: # la música sigue en la pausa
		var o: AudioStreamOggVorbis = load("res://recursos/musica/%s.ogg" % n); o.loop = true; var a := _nuevo(o); a.process_mode = Node.PROCESS_MODE_ALWAYS; a.volume_db = -80; _p["m_" + n] = a
	var m := Timer.new(); m.process_mode = Node.PROCESS_MODE_ALWAYS; m.wait_time = 0.05; m.autostart = true; m.timeout.connect(_musica); add_child(m)

func _musica() -> void: # funde de una canción a la otra; la que no se oye, se para
	for n in ["menu", "tramo"]:
		var a: AudioStreamPlayer = _p["m_" + n]; var debe: bool = musica and activo and en_carrera == (n == "tramo"); var x: float = (0.42 if n == "menu" else 0.20) * (0.4 if get_tree().paused else 1.0) if debe else 0.0
		if debe and not a.playing: a.play()
		var v := move_toward(db_to_linear(a.volume_db), x, 0.012); a.volume_db = linear_to_db(maxf(0.0001, v))
		if not debe and a.playing and v < 0.001: a.stop()

func _nuevo(w: AudioStream) -> AudioStreamPlayer:
	var a := AudioStreamPlayer.new(); a.stream = w; add_child(a); return a

func toca(n: String, vol := 0.0) -> void:
	if activo and _p.has(n): _p[n].volume_db = vol; _p[n].play()

func _process(dt: float) -> void:
	if coche == null: return
	var v := coche.linear_velocity.length(); var d := 0.0; var s := 0.0
	for r in coche.ruedas:
		if r.suelo: d += r.desliza * 0.25; s += Tramo.SUELOS[r.tipo].sonido * 0.25
	var ac := coche.freno if coche.atras else coche.gas
	_p.motor.pitch_scale = clampf(coche.rpm / 3000.0 * coche.tono, 0.2, 3.6)
	_vol("motor", (0.32 + 0.42 * ac) * (0.55 if coche.tono > 1.3 else 1.0) if activo else 0.0, dt)
	_vol("grava", s * clampf(v / 32.0, 0.0, 1.0) * 0.6 if activo else 0.0, dt); _p.grava.pitch_scale = 0.75 + clampf(v / 60.0, 0.0, 0.6)
	_vol("derrape", clampf(d * 0.6, 0.0, 0.5) if activo else 0.0, dt)
	_vol("viento", clampf((v - 8.0) / 45.0, 0.0, 1.0) * 0.35 if activo else 0.0, dt)
	var g := coche.tramo.vida.gentio; _vol("publico", g * g * (0.5 if en_carrera else 0.10) if activo else 0.0, dt)
	_vol("lluvia", (0.30 if tiempo and tiempo.cual == "lluvia" else 0.0) if activo else 0.0, dt)
	if en_carrera and g > 0.75 and _gentio_ant <= 0.75 and v > 9.0 and randf() < 0.5: toca("bocina", -15.0)
	_gentio_ant = g
	if _gas_ant > 0.7 and ac < 0.3 and coche.rpm > 4800.0 and coche.tono == 1.0: toca("valvula", -14.0)
	_gas_ant = lerpf(_gas_ant, ac, minf(1.0, dt * 12.0))
	if coche.golpe > 0.35 and not _p.golpe.playing: toca("golpe", linear_to_db(coche.golpe) - 3.0)

func _vol(n: String, x: float, dt: float) -> void: _p[n].volume_db = linear_to_db(maxf(0.0001, lerpf(db_to_linear(_p[n].volume_db), x, minf(1.0, dt * 14.0))))
