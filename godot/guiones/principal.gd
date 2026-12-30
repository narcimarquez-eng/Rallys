extends Node3D
## El juego: carga el tramo, lleva la carrera (cuenta atrás, controles, vueltas y récords) y los menús.
## Opciones tras «--»: --alta | --media, --auto (piloto automático), --prueba (una vuelta y sale), --fotos=carpeta
enum {CARGANDO, MENU, CUENTA, CARRERA, FIN}
const GUARDADO := "user://rallys.cfg"

var estado := CARGANDO
var coche: Coche
var tramo: Tramo
var camara: CamaraRally
var efectos: Efectos
var sonido: Sonido
var marcador: Marcador
var tactil: Tactil
var piloto := Piloto.new()
var vueltas := 1
var vuelta := 1
var control := 0
var idx := 0
var t_vuelta := 0.0
var t_total := 0.0
var mejor_carrera := 0.0
var record := 0.0
var parciales := []
var parciales_rec := []
var demo := false
var alta := false
var ayudas := "altas"
var cual := "rally_wrc"
var _auto := false
var _garaje: Control
var _pinta_garaje: Callable
var _coches_web := false
var _cuenta := 0.0
var _cfg := ConfigFile.new()
var _capa: CanvasLayer
var _panel: Control
var _pausa: Control
var _btn_pausa: Button
var _enganchado := 0.0
var _arg := {}
var _ambiente: Environment
var _sol: DirectionalLight3D
var tiempo: Tiempo
var que_tiempo := "despejado"
var cual_tramo := "pinsapar"
var _max_fuera := 0.0
var _recolocado := 0

func _ready() -> void:
	process_mode = PROCESS_MODE_ALWAYS
	if FileAccess.file_exists("/texturas.pck"): ProjectSettings.load_resource_pack("/texturas.pck") # web: las de este aparato
	for a in OS.get_cmdline_user_args(): var p := a.trim_prefix("--").split("="); _arg[p[0]] = p[1] if p.size() > 1 else ""
	_cfg.load(GUARDADO)
	alta = _cfg.get_value("opciones", "alta", not (OS.has_feature("mobile") or OS.has_feature("web"))); ayudas = _cfg.get_value("opciones", "ayudas", "altas"); vueltas = _cfg.get_value("opciones", "vueltas", 1)
	if _arg.has("ayudas"): ayudas = _arg.ayudas
	if _arg.has("alta"): alta = true
	if _arg.has("media"): alta = false
	que_tiempo = _arg.get("tiempo", _cfg.get_value("opciones", "tiempo", "despejado"))
	if not Tiempo.TIEMPOS.has(que_tiempo): que_tiempo = "despejado"
	cual_tramo = _arg.get("tramo", _cfg.get_value("opciones", "tramo", "pinsapar"))
	if cual_tramo not in _tramos(): cual_tramo = "pinsapar"
	cual = _arg.get("coche", _cfg.get_value("opciones", "coche", "rally_wrc"))
	if cual not in _disponibles(): cual = "rally_wrc"
	_lee_record()
	_acciones()
	_capa = CanvasLayer.new(); add_child(_capa)
	var carga := Label.new(); carga.text = "Cargando %s…" % Tramo.PISTAS[cual_tramo].nombre; carga.set_anchors_preset(Control.PRESET_FULL_RECT); carga.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; carga.vertical_alignment = VERTICAL_ALIGNMENT_CENTER; carga.add_theme_font_size_override("font_size", 28); _capa.add_child(carga)
	await get_tree().process_frame; await get_tree().process_frame
	var t0 := Time.get_ticks_msec()
	_entorno()
	tramo = Tramo.new(); tramo.process_mode = PROCESS_MODE_PAUSABLE; add_child(tramo); tramo.cargar(alta, cual_tramo)
	coche = Coche.new(); coche.tramo = tramo; coche.ayudas = ayudas; coche.montar(cual); coche.process_mode = PROCESS_MODE_PAUSABLE; add_child(coche); if tramo.hierba: tramo.hierba.coche = coche
	tramo.circuito.coche = coche; tramo.vida.coche = coche
	tiempo.al_tramo(tramo, coche);
	efectos = Efectos.new(); efectos.process_mode = PROCESS_MODE_PAUSABLE; add_child(efectos); efectos.montar(coche, alta); efectos.mojado = tiempo.mojado
	camara = CamaraRally.new(); camara.coche = coche; camara.tramo = tramo; camara.modo = _cfg.get_value("opciones", "camara", 0); add_child(camara); camara.make_current()
	sonido = Sonido.new(); sonido.activo = _cfg.get_value("opciones", "sonido", true); sonido.musica = _cfg.get_value("opciones", "musica", true); sonido.tiempo = tiempo; sonido.process_mode = PROCESS_MODE_PAUSABLE; add_child(sonido); sonido.montar(coche)
	tramo.circuito.golpeada.connect(func(f: float, chapa: bool): sonido.toca("chapa" if chapa else "golpe", linear_to_db(f) - 4.0))
	tactil = Tactil.new(); tactil.visible = false; _capa.add_child(tactil); tactil.pulsado.connect(_accion)
	marcador = Marcador.new(); marcador.juego = self; marcador.visible = false; _capa.add_child(marcador)
	_btn_pausa = Button.new(); _btn_pausa.text = " II "; _btn_pausa.focus_mode = Control.FOCUS_NONE; _btn_pausa.position = Vector2(28, 116); _btn_pausa.visible = false; _btn_pausa.pressed.connect(pausar); _capa.add_child(_btn_pausa)
	print("Cargado en %d ms (%s)" % [Time.get_ticks_msec() - t0, "alta" if alta else "media"])
	carga.queue_free(); tramo.ajustar_detalle(coche.global_position)
	if _arg.has("prueba"): _auto = true; vueltas = 1; Engine.time_scale = float(_arg.get("ritmo", "1") if _arg.get("ritmo", "") else "1"); _salir_a_pista(); return
	if _arg.has("fotos"): _fotos(); return
	menu()

func _movil() -> bool: return OS.has_feature("mobile") or OS.has_feature("web_android") or OS.has_feature("web_ios")

func _acciones() -> void:
	var t := {"gas": [KEY_W, KEY_UP], "freno": [KEY_S, KEY_DOWN], "izq": [KEY_A, KEY_LEFT], "der": [KEY_D, KEY_RIGHT], "mano": [KEY_SPACE], "camara": [KEY_C], "volver": [KEY_R], "pausa": [KEY_ESCAPE, KEY_P], "sonido": [KEY_M], "completa": [KEY_F]}
	var ej := {"gas": [JOY_AXIS_TRIGGER_RIGHT, 1], "freno": [JOY_AXIS_TRIGGER_LEFT, 1], "izq": [JOY_AXIS_LEFT_X, -1], "der": [JOY_AXIS_LEFT_X, 1]}
	var bo := {"mano": [JOY_BUTTON_A, JOY_BUTTON_B], "camara": [JOY_BUTTON_Y], "volver": [JOY_BUTTON_X], "pausa": [JOY_BUTTON_START], "izq": [JOY_BUTTON_DPAD_LEFT], "der": [JOY_BUTTON_DPAD_RIGHT]}
	for a in t:
		if InputMap.has_action(a): continue # al recargar la escena ya están
		InputMap.add_action(a, 0.08)
		for k in t[a]: var e := InputEventKey.new(); e.physical_keycode = k; InputMap.action_add_event(a, e)
		if ej.has(a): var e := InputEventJoypadMotion.new(); e.axis = ej[a][0]; e.axis_value = ej[a][1]; e.device = -1; InputMap.action_add_event(a, e)
		for b in bo.get(a, []): var e := InputEventJoypadButton.new(); e.button_index = b; e.device = -1; InputMap.action_add_event(a, e)

func _entorno() -> void:
	var ps := PanoramaSkyMaterial.new()
	var cielo := Sky.new(); cielo.sky_material = ps; cielo.radiance_size = Sky.RADIANCE_SIZE_256 if alta else Sky.RADIANCE_SIZE_128
	var e := Environment.new(); e.background_mode = Environment.BG_SKY; e.sky = cielo; e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	e.tonemap_mode = Environment.TONE_MAPPER_AGX if alta else Environment.TONE_MAPPER_FILMIC; e.tonemap_white = 6.0
	e.fog_enabled = true; e.fog_sun_scatter = 0.12
	e.adjustment_enabled = true
	e.glow_enabled = true; e.glow_intensity = 0.35; e.glow_bloom = 0.03; e.glow_hdr_threshold = 1.3
	if alta: e.ssao_enabled = true; e.ssao_radius = 1.4; e.ssao_intensity = 2.2; e.ssil_enabled = false
	var web := RenderingServer.get_current_rendering_method() == "gl_compatibility" # la versión web: ilumina con más contraste
	if web: e.glow_enabled = false; e.fog_sun_scatter = 0.0
	var we := WorldEnvironment.new(); we.environment = e; add_child(we); _ambiente = e
	_sol = DirectionalLight3D.new(); add_child(_sol)
	_sol.shadow_enabled = true; _sol.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS if alta else DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	_sol.directional_shadow_max_distance = 220.0 if alta else 85.0; _sol.directional_shadow_blend_splits = alta; _sol.shadow_bias = 0.05; _sol.shadow_normal_bias = 1.6; _sol.directional_shadow_fade_start = 0.8
	tiempo = Tiempo.new(); add_child(tiempo); tiempo.montar(e, _sol, alta); tiempo.poner(que_tiempo)
	var v := get_viewport(); v.msaa_3d = Viewport.MSAA_4X if alta else Viewport.MSAA_2X; v.mesh_lod_threshold = 1.0 if alta else 2.5
	if _movil() and not alta: v.scaling_3d_scale = 0.8

# ---------------------------------------------------------------- carrera

func _salir_a_pista(es_demo := false) -> void:
	sonido.en_carrera = true; demo = es_demo; _quita_panel(); camara.escaparate = false; vuelta = 1; control = 0; idx = 0; t_vuelta = 0.0; t_total = 0.0; parciales = []; _enganchado = 0.0
	tramo.circuito.recoger(); tramo.vida.recoger(); coche.ayudas = ayudas; coche.colocar(tramo.salida(tramo.n() - int(9.0 / tramo.paso()))); idx = tramo.cercano(coche.global_position); efectos.limpiar(); camara.saltar()
	piloto._i = -1; marcador.visible = true; tactil.visible = (DisplayServer.is_touchscreen_available() and not demo and not _auto) or _arg.has("tactil"); _btn_pausa.visible = not demo
	estado = CUENTA; _cuenta = 3.99; coche.suelto = true

func _physics_process(dt: float) -> void:
	if get_tree().paused or estado in [CARGANDO]: return
	if estado == MENU: return
	_mandos()
	if estado == CUENTA:
		var antes := int(_cuenta); _cuenta -= dt
		if int(_cuenta) != antes or antes == 3 and _cuenta + dt > 3.98:
			if _cuenta >= 1.0: marcador.avisar(str(int(_cuenta)), Color.WHITE, 0.8); sonido.toca("pitido", -6)
		if _cuenta < 1.0: marcador.avisar("¡YA!", Color(0.5, 1, 0.5), 1.0); sonido.toca("salida", -6); estado = CARRERA; coche.suelto = false
		return
	if estado != CARRERA: return
	var ant := idx; idx = tramo.cercano(coche.global_position, idx)
	var d := Vector2(coche.global_position.x - tramo.punto(idx).x, coche.global_position.z - tramo.punto(idx).z).length(); _max_fuera = maxf(_max_fuera, d)
	t_vuelta += dt; t_total += dt
	# controles en orden: 1, 2, 3 y la meta
	var sig := (control + 1) % 4; var meta := tramo.indice(tramo.largo * sig / 4.0); var paso_ := wrapi(idx - meta, -tramo.n() / 2, tramo.n() / 2); var pa := wrapi(ant - meta, -tramo.n() / 2, tramo.n() / 2)
	if pa < 0 and paso_ >= 0 and paso_ < 30 and d < 14.0: _pasa_control(sig)
	# atascado, volcado o perdido: de vuelta a la pista
	if coche.volcado() or d > 45.0 or (_auto and coche.linear_velocity.length() < 0.6): _enganchado += dt
	else: _enganchado = 0.0
	if _enganchado > 2.0: recolocar()

func _pasa_control(cual: int) -> void:
	parciales.append(t_vuelta); var k := parciales.size() - 1; var dif := ""
	if parciales_rec.size() > k and record > 0.0: dif = "%+.2f" % (t_vuelta - parciales_rec[k])
	var col := Color(0.5, 1, 0.5) if dif.begins_with("-") else (Color(1, 0.6, 0.5) if dif else Color.WHITE)
	control = cual
	if cual != 0: marcador.avisar("Control %d   %s   %s" % [cual, Marcador.tiempo(t_vuelta), dif], col); sonido.toca("control", -8); print("Control %d: %s" % [cual, Marcador.tiempo(t_vuelta)]); return
	print("Vuelta %d: %s" % [vuelta, Marcador.tiempo(t_vuelta)])
	var es_rec := (record == 0.0 or t_vuelta < record) and not demo and not _auto
	if es_rec: record = t_vuelta; parciales_rec = parciales.duplicate(); _cfg.set_value(_seccion(), "vuelta", record); _cfg.set_value(_seccion(), "parciales", parciales_rec); _cfg.save(GUARDADO)
	marcador.avisar("¡RÉCORD!  " + Marcador.tiempo(t_vuelta) if es_rec else "Vuelta  %s  %s" % [Marcador.tiempo(t_vuelta), dif], Color(1, 0.85, 0.3) if es_rec else col, 3.0); sonido.toca("salida", -8)
	mejor_carrera = t_vuelta if vuelta == 1 else minf(mejor_carrera, t_vuelta); parciales = []; vuelta += 1
	if vuelta > vueltas and not demo: _fin(es_rec)
	else: t_vuelta = 0.0

func _fin(es_rec: bool) -> void:
	estado = FIN
	if _arg.has("prueba"): print("PRUEBA " + cual + " total=%s recolocado=%d fuera_max=%.1f m derribadas=%d" % [Marcador.tiempo(t_total), _recolocado, _max_fuera, tramo.circuito.derribadas]); get_tree().quit(0 if _recolocado == 0 else 1); return
	await get_tree().create_timer(2.5).timeout
	if estado != FIN: return
	tactil.visible = false; _btn_pausa.visible = false
	var c := _abre_panel("Meta" if not es_rec else "¡Nuevo récord!")
	_texto(c, "Tiempo total   %s\nMejor vuelta   %s\nRécord   %s" % [Marcador.tiempo(t_total), Marcador.tiempo(mejor_carrera), Marcador.tiempo(record)], 24)
	_boton(c, "Otra vez", _salir_a_pista.bind(false)).grab_focus(); _boton(c, "Menú", menu)

func recolocar() -> void:
	_recolocado += 1; print("Recolocado en %d m" % (idx * tramo.paso())); _enganchado = 0.0; coche.colocar(tramo.salida(idx)); efectos.limpiar(); camara.saltar()

func _mandos() -> void:
	if estado == FIN: coche.gas = 0.0; coche.freno = 0.6 if coche.velocidad > 1.0 else 0.0; coche.mano = coche.velocidad <= 1.0; coche.volante = 0.0; return
	if demo or _auto: piloto.conducir(coche, tramo); return
	var x := Input.get_axis("izq", "der"); coche.analogico = absf(x) > 0.02 and absf(x) < 0.98
	coche.volante = clampf(x + tactil.volante, -1, 1); coche.gas = maxf(Input.get_action_strength("gas"), tactil.gas); coche.freno = maxf(Input.get_action_strength("freno"), tactil.freno); coche.mano = Input.is_action_pressed("mano") or tactil.mano

func _unhandled_input(e: InputEvent) -> void:
	if estado == CARGANDO: return
	if demo and ((e is InputEventKey or e is InputEventScreenTouch or e is InputEventMouseButton or e is InputEventJoypadButton) and e.pressed): menu(); return
	for a in ["camara", "volver", "pausa", "sonido", "completa"]:
		if e.is_action_pressed(a): _accion(a)

func _accion(a: String) -> void:
	match a:
		"camara": camara.modo = (camara.modo + 1) % (2 if coche.ojo_cabina == Vector3.INF else 3); camara.saltar(); marcador.avisar(CamaraRally.NOMBRES[camara.modo], Color.WHITE, 0.9); _cfg.set_value("opciones", "camara", camara.modo); _cfg.save(GUARDADO)
		"volver": if estado == CARRERA: recolocar()
		"pausa": pausar()
		"sonido": sonido.activo = not sonido.activo; _cfg.set_value("opciones", "sonido", sonido.activo); _cfg.save(GUARDADO)
		"completa": var w := get_window(); w.mode = Window.MODE_WINDOWED if w.mode == Window.MODE_FULLSCREEN else Window.MODE_FULLSCREEN

func _notification(q: int) -> void:
	if q == NOTIFICATION_APPLICATION_PAUSED and estado in [CUENTA, CARRERA] and not get_tree().paused: pausar()
	if q == NOTIFICATION_WM_GO_BACK_REQUEST: if estado in [CUENTA, CARRERA]: pausar()

func pausar() -> void:
	if get_tree().paused: get_tree().paused = false; _quita_panel(); return
	if demo or estado not in [CUENTA, CARRERA]: return
	get_tree().paused = true; var c := _abre_panel("Pausa")
	_boton(c, "Seguir", pausar).grab_focus(); _boton(c, "Empezar de nuevo", func(): get_tree().paused = false; _salir_a_pista()); _ayudas_btn(c); _boton(c, "Menú", func(): get_tree().paused = false; menu())

# ---------------------------------------------------------------- menús

func menu() -> void:
	estado = MENU; sonido.en_carrera = false; demo = false; marcador.visible = false; tactil.visible = false; _btn_pausa.visible = false
	coche.gas = 0.0; coche.freno = 0.0; coche.volante = 0.0; coche.suelto = true; coche.colocar(tramo.salida(tramo.n() - int(9.0 / tramo.paso()))); camara.saltar()
	camara.escaparate = true
	var c := _abre_panel("RALLYS", true)
	_texto(c, "%s · %.1f km · %s" % [tramo.pista.nombre, tramo.largo / 1000.0, tramo.pista.firme], 19)
	_boton(c, "¡A correr!", _salir_a_pista.bind(false)).grab_focus()
	var tr := _boton(c, "Tramo: " + tramo.pista.nombre, Callable())
	tr.pressed.connect(func():
		var ks := _tramos()
		if ks.size() < 2: tr.text = "El otro tramo se está descargando…"; return
		_cfg.set_value("opciones", "tramo", ks[(ks.find(cual_tramo) + 1) % ks.size()]); _cfg.save(GUARDADO); get_tree().reload_current_scene())
	var fila := HBoxContainer.new(); fila.add_theme_constant_override("separation", 10); c.add_child(fila)
	var v := _boton(fila, "", Callable()); v.text = "Vueltas: %d" % vueltas
	v.pressed.connect(func(): vueltas = {1: 3, 3: 5, 5: 1}.get(vueltas, 1); v.text = "Vueltas: %d" % vueltas; _cfg.set_value("opciones", "vueltas", vueltas); _cfg.save(GUARDADO))
	var mu := _boton(fila, "Música: " + ("sí" if sonido.musica else "no"), Callable())
	mu.pressed.connect(func(): sonido.musica = not sonido.musica; mu.text = "Música: " + ("sí" if sonido.musica else "no"); _cfg.set_value("opciones", "musica", sonido.musica); _cfg.save(GUARDADO))
	for b in [v, mu]: b.custom_minimum_size.x = 145; b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_ayudas_btn(c)
	var ti := _boton(c, "Tiempo: " + que_tiempo, Callable())
	ti.pressed.connect(func(): var ks := Tiempo.TIEMPOS.keys(); que_tiempo = ks[(ks.find(que_tiempo) + 1) % ks.size()]; tiempo.poner(que_tiempo); efectos.mojado = tiempo.mojado; ti.text = "Tiempo: " + que_tiempo; _lee_record(); _cfg.set_value("opciones", "tiempo", que_tiempo); _cfg.save(GUARDADO); if _pinta_garaje.is_valid(): _pinta_garaje.call())
	_boton(c, "Gráficos: %s" % ("altos" if alta else "medios"), func(): _cfg.set_value("opciones", "alta", not alta); _cfg.save(GUARDADO); get_tree().reload_current_scene())
	_boton(c, "Ver demostración", _salir_a_pista.bind(true))
	if not _movil():
		_texto(c, "WASD o flechas · Espacio: freno de mano · C: cámara\nR: volver a la pista · Esc: pausa · M: sonido · F: pantalla completa", 14)
		if not OS.has_feature("web"): _boton(c, "Salir", get_tree().quit)

	_abre_garaje()

# Selector de coche, abajo a la derecha: el coche se cambia ahí mismo, a la vista
func _abre_garaje() -> void:
	var p := PanelContainer.new(); p.add_theme_stylebox_override("panel", _fondo(18)); var c := VBoxContainer.new(); c.add_theme_constant_override("separation", 4); p.add_child(c); _capa.add_child(p); _garaje = p
	p.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT); p.grow_horizontal = Control.GROW_DIRECTION_BEGIN; p.grow_vertical = Control.GROW_DIRECTION_BEGIN; p.offset_right = -40; p.offset_bottom = -32
	var fila := HBoxContainer.new(); c.add_child(fila); var antes := _boton(fila, "<", Callable()); var nom := Label.new(); fila.add_child(nom); var luego := _boton(fila, ">", Callable())
	nom.add_theme_font_size_override("font_size", 25); nom.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; nom.custom_minimum_size.x = 410; nom.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	for b in [antes, luego]: b.custom_minimum_size = Vector2(66, 54); b.add_theme_font_size_override("font_size", 32)
	var datos := Label.new(); datos.add_theme_font_size_override("font_size", 17); datos.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; datos.custom_minimum_size = Vector2(550, 96); datos.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; c.add_child(datos)
	var pinta := func():
		var f: Dictionary = Coche.fichas()[cual]; nom.text = f.nombre
		var tr := "total" if coche.reparto > 0.0 and coche.reparto < 1.0 else ("delantera" if coche.reparto == 1.0 else "trasera")
		datos.text = "%s\n%d CV · %d kg · tracción %s\nRécord  %s" % [f.desc, roundi(coche.potencia * 1.36), coche.masa, tr, Marcador.tiempo(record)]
		if _disponibles().size() < 2: datos.text = "Los otros %d coches se están descargando…" % (Coche.fichas().size() - 1)
	_pinta_garaje = pinta
	antes.pressed.connect(func(): cambiar_coche(-1); pinta.call()); luego.pressed.connect(func(): cambiar_coche(1); pinta.call()); pinta.call()
	while _disponibles().size() < 2: # avisa solo cuando lleguen
		await get_tree().create_timer(1.0).timeout
		if not is_instance_valid(p) or p != _garaje: return
		if _disponibles().size() > 1: pinta.call()

# En la web los demás coches llegan de fondo en otro paquete: hasta entonces solo están los que ya vienen dentro
func _disponibles() -> Array:
	if OS.has_feature("web") and not _coches_web and FileAccess.file_exists("/coches.listo"): _coches_web = ProjectSettings.load_resource_pack("/coches.pck")
	return Coche.fichas().keys().filter(func(k): return ResourceLoader.exists(Coche.CARPETA + k + "/carroceria.glb"))

# Igual con los tramos: en la web el segundo y el tercero llegan después
func _tramos() -> Array:
	if OS.has_feature("web"):
		for t in ["canon", "moguer"]:
			if ResourceLoader.exists("res://recursos/circuito/atlas_%s.webp" % t) or not FileAccess.file_exists("/%s.listo" % t): continue
			for f in ["/%s.pck", "/%s_texturas.pck"]: ProjectSettings.load_resource_pack(f % t)
	return Tramo.PISTAS.keys().filter(func(k): return ResourceLoader.exists("res://recursos/circuito/%s.webp" % Tramo.PISTAS[k].atlas))

func cambiar_coche(paso: int) -> void:
	var ids := _disponibles()
	if ids.size() < 2: return
	cual = ids[posmod(ids.find(cual) + paso, ids.size())]; coche.montar(cual); coche.colocar(tramo.salida(tramo.n() - int(9.0 / tramo.paso())))
	_lee_record(); _cfg.set_value("opciones", "coche", cual); _cfg.save(GUARDADO)

# Un récord por tramo y coche, y aparte los de lluvia, que resbala (el del WRC conserva el sitio que tenía cuando era el único)
## Bajo qué nombre se guarda el récord (si un tramo cambia de recorrido, sube su «trazado» y se empieza de cero)
func _seccion() -> String: var t: String = cual_tramo + str(Tramo.PISTAS[cual_tramo].get("trazado", "")); return (t if cual == "rally_wrc" else t + "_" + cual) + ("_lluvia" if que_tiempo == "lluvia" else "")
func _lee_record() -> void: record = _cfg.get_value(_seccion(), "vuelta", 0.0); parciales_rec = _cfg.get_value(_seccion(), "parciales", [])

func _fondo(margen: int) -> StyleBoxFlat:
	var s := StyleBoxFlat.new(); s.bg_color = Color(0.05, 0.07, 0.09, 0.78); s.set_corner_radius_all(16); s.set_content_margin_all(margen); return s

func _ayudas_btn(c: Control) -> void:
	var b := _boton(c, "Ayudas: " + ayudas, Callable())
	b.pressed.connect(func(): ayudas = {"altas": "medias", "medias": "no", "no": "altas"}[ayudas]; coche.ayudas = ayudas; b.text = "Ayudas: " + ayudas; _cfg.set_value("opciones", "ayudas", ayudas); _cfg.save(GUARDADO))

func _abre_panel(titulo: String, izquierda := false) -> VBoxContainer:
	_quita_panel(); var p := PanelContainer.new(); p.add_theme_stylebox_override("panel", _fondo(26))
	var c := VBoxContainer.new(); c.add_theme_constant_override("separation", 10); p.add_child(c); _capa.add_child(p)
	p.set_anchors_and_offsets_preset(Control.PRESET_CENTER_LEFT if izquierda else Control.PRESET_CENTER); p.grow_horizontal = Control.GROW_DIRECTION_END if izquierda else Control.GROW_DIRECTION_BOTH; p.grow_vertical = Control.GROW_DIRECTION_BOTH
	if izquierda: p.offset_left = 48; p.offset_right = 48
	_texto(c, titulo, 46); _panel = p; return c

func _quita_panel() -> void:
	if _panel: _panel.queue_free(); _panel = null
	if _garaje: _garaje.queue_free(); _garaje = null

func _texto(c: Control, t: String, tam: int) -> void: var l := Label.new(); l.text = t; l.add_theme_font_size_override("font_size", tam); c.add_child(l)

func _boton(c: Control, t: String, f: Callable) -> Button:
	var b := Button.new(); b.text = t; b.custom_minimum_size = Vector2(300, 50); b.add_theme_font_size_override("font_size", 21)
	if f.is_valid(): b.pressed.connect(f)
	c.add_child(b); return b

# ---------------------------------------------------------------- capturas para revisar el aspecto

func _fotos() -> void: # con --fixed-fps 20 y --cuadros=20 conduce un segundo antes de cada foto, para que haya polvo
	var dir: String = _arg.fotos; _auto = true; var otra := Camera3D.new(); otra.far = 5200; otra.fov = 42; add_child(otra)
	if _arg.has("menu"): menu(); await _espera(4); await _guarda(dir, "menu")
	if _arg.has("garaje"): # todos los coches en el menú
		for k in (Coche.fichas().keys() if _arg.garaje == "" else Array(_arg.garaje.split(","))): cual = k; coche.montar(k); _lee_record(); menu(); await _espera(2); await _guarda(dir, k)
	if _arg.has("garaje") and not _arg.has("metas"): get_tree().quit(); return
	for m in Array(_arg.get("metas", "110").split(",")).map(func(x): return int(x)):
		_salir_a_pista(); var k := int((m - 18) / tramo.paso()); coche.suelto = false; coche.colocar(tramo.salida(k)); coche.linear_velocity = tramo.rumbo(k) * 16.0; idx = posmod(k, tramo.n()); piloto._i = -1
		camara.modo = int(_arg.get("camara", "0")); camara.saltar(); estado = CARRERA;
		tramo.ajustar_detalle(coche.global_position); await _espera(int(_arg.get("cuadros", "24"))); await _guarda(dir, "%04d" % m)
		if _arg.has("frente"):
			var t := coche.global_transform; otra.global_position = t * (Vector3(3.6, 1.3, 5.2) * coche.largo / 4.14); otra.look_at(t * Vector3(0, 0.7, 0.2)); otra.make_current(); marcador.visible = false
			await _espera(1); await _guarda(dir, "%04d_frente" % m); camara.make_current()
		if _arg.has("derribo"): # el coche se va recto contra lo que haya en la orilla
			var q := tramo.circuito.piezas[0]; for x in tramo.circuito.piezas: if x.cuerpo.global_position.distance_to(coche.global_position) < q.cuerpo.global_position.distance_to(coche.global_position): q = x
			var s := Transform3D(Basis(Vector3.UP, atan2(tramo.rumbo(k).x, tramo.rumbo(k).z)), q.sitio.origin); s.origin = s * Vector3(0.3, 0, -9.0); s.origin.y = tramo.altura(s.origin.x, s.origin.z); coche.colocar(s); coche.linear_velocity = s.basis.z * float(_arg.derribo if _arg.derribo else "18"); estado = 99; otra.global_position = s * Vector3(6.5, 1.7, 13); otra.look_at(s * Vector3(0, 0.8, 9.5)); otra.make_current(); marcador.visible = false
			for f in 5: await _espera(5); await _guarda(dir, "%04d_derribo%d" % [m, f])
			camara.make_current(); continue
		if _arg.has("orilla"): # a ras de suelo, junto a la cuneta
			var i := idx + 6; var q := tramo.salida(i, -signf(float(_arg.orilla if _arg.orilla else "1")) * (tramo.semianchos[posmod(i, tramo.n())] + 1.0)); otra.global_position = q * Vector3(0, 1.0, 0); otra.look_at(q * Vector3(signf(float(_arg.orilla if _arg.orilla else "1")) * -4.0, 0.3, 11)); otra.make_current(); marcador.visible = false
			await _espera(2); await _guarda(dir, "%04d_orilla" % m); camara.make_current()
	if _arg.has("vida"): # retratos: --vida=g0,r1,a5 (grupos, rebaños, aves)
		for q in _arg.vida.split(","):
			var c: Vector3 = tramo.vida._grupos[int(q.substr(1))] if q[0] == "g" else tramo.vida._manchas[int(q.substr(1))] if q[0] == "f" else (tramo.vida._rebanos[int(q.substr(1))].centro if q[0] == "r" else tramo.vida._rapaces[int(q.substr(1))].c)
			var i := tramo.cercano(c); var k := i - int(float(_arg.get("lejos", "12")) / tramo.paso()); _salir_a_pista(); coche.suelto = false; coche.colocar(tramo.salida(k)); coche.linear_velocity = tramo.rumbo(k) * 14.0; idx = posmod(k, tramo.n()); piloto._i = -1; estado = CARRERA; marcador.visible = false; tactil.visible = false
			var f := (tramo.punto(i) - c).slide(Vector3.UP).normalized().rotated(Vector3.UP, 0.5); var r := float(_arg.get("radio", "7")); otra.global_position = c + f * r; otra.global_position.y = maxf(tramo.altura(otra.global_position.x, otra.global_position.z), c.y - 1.0) + 1.7; otra.look_at(c + Vector3(0, 0.7, 0)); otra.make_current(); tramo.ajustar_detalle(c)
			await _espera(int(_arg.get("cuadros", "24"))); await _guarda(dir, q)
	get_tree().quit()

func _espera(n: int) -> void: for i in n: await get_tree().process_frame
func _guarda(dir: String, nom: String) -> void:
	await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_jpg("%s/%s.jpg" % [dir, nom], 0.9)
	print(nom, " tris=", Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME), " draws=", Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
