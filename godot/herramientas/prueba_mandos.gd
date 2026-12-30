extends SceneTree
## Prueba de mandos, vuelco, pausa y récord: godot --headless --path . --fixed-fps 60 --audio-driver Dummy --script herramientas/prueba_mandos.gd
var fallos := 0
func _init() -> void: _corre()
func ver(que: String, ok: bool) -> void: print(("bien  " if ok else "FALLO ") + que); if not ok: fallos += 1
func cuadros(n: int) -> void: for i in n: await process_frame
func dedo(j: Node, zona: String, i: int, pulsa: bool) -> void:
	var e := InputEventScreenTouch.new(); e.index = i; e.pressed = pulsa; e.position = root.get_screen_transform() * j.tactil.get_global_transform_with_canvas() * (j.tactil._zonas[zona][0] as Vector2); Input.parse_input_event(e)
func tecla(k: Key, pulsa: bool) -> void: var e := InputEventKey.new(); e.physical_keycode = k; e.pressed = pulsa; Input.parse_input_event(e)
func _corre() -> void:
	await process_frame
	var guardado := FileAccess.get_file_as_bytes("user://rallys.cfg"); DirAccess.remove_absolute("user://rallys.cfg")
	var j: Node = load("res://principal.tscn").instantiate(); root.add_child(j)
	while j.estado != j.MENU: await process_frame
	ver("abre en el menú", j._panel != null); ver("sin récord al empezar", j.record == 0.0)
	await cuadros(60); ver("el coche espera quieto en la salida", j.coche.linear_velocity.length() < 0.1)
	j._salir_a_pista(); j.tactil.visible = true; tecla(KEY_W, true); await cuadros(120); ver("no arranca antes del ¡YA!", j.coche.linear_velocity.length() < 0.3); tecla(KEY_W, false)
	while j.estado != j.CARRERA: await process_frame
	dedo(j, "gas", 0, true); await cuadros(180); ver("pedal táctil acelera (%.0f km/h en 3 s)" % (j.coche.velocidad * 3.6), j.coche.velocidad > 12.0)
	var r: float = j.coche.global_rotation.y; dedo(j, "izq", 1, true); await cuadros(35); ver("gira a la izquierda con dos dedos a la vez", wrapf(j.coche.global_rotation.y - r, -PI, PI) > 0.05 and j.coche.gas > 0.9); dedo(j, "izq", 1, false)
	dedo(j, "gas", 0, false); dedo(j, "freno", 0, true); var v0: float = j.coche.velocidad; var t := 0
	while j.coche.velocidad > 0.5 and t < 400: await process_frame; t += 1
	ver("frena (de %.0f km/h a 0 en %.1f s)" % [v0 * 3.6, t / 60.0], t < 240); await cuadros(120); ver("y luego marcha atrás", j.coche.velocidad < -1.5); dedo(j, "freno", 0, false)
	tecla(KEY_ESCAPE, true); await cuadros(3); tecla(KEY_ESCAPE, false); ver("Esc pausa", paused); var p: Vector3 = j.coche.global_position; await cuadros(30); ver("en pausa no se mueve", p.is_equal_approx(j.coche.global_position)); j.pausar(); ver("y sigue", not paused)
	j.coche.global_transform = Transform3D(Basis(Vector3.FORWARD, PI) * j.coche.basis, j.coche.global_position + Vector3(0, 2.5, 0)); j.coche.linear_velocity = Vector3.ZERO; await cuadros(320); ver("volcado: vuelve solo a la pista", not j.coche.volcado() and j._recolocado >= 1)
	# atajo: saltarse controles no cuenta
	j._salir_a_pista(); while j.estado != j.CARRERA: await process_frame
	j.coche.colocar(j.tramo.salida(j.tramo.n() - 12)); j.idx = j.tramo.n() - 12; j.coche.linear_velocity = j.tramo.rumbo(0) * 14.0; await cuadros(150); ver("cruzar la meta sin los controles no da la vuelta", j.vuelta == 1 and j.estado == j.CARRERA)
	for k in [1, 2, 3, 0]:
		var i: int = posmod(j.tramo.indice(j.tramo.largo * k / 4.0) - 8, j.tramo.n()); j.coche.colocar(j.tramo.salida(i)); j.idx = i; j.coche.linear_velocity = j.tramo.rumbo(i) * 15.0; await cuadros(110)
	ver("con los tres controles y la meta, termina", j.estado == j.FIN); var c := ConfigFile.new(); c.load("user://rallys.cfg"); ver("récord guardado (%s)" % c.get_value(j._seccion(), "vuelta", 0.0), c.get_value(j._seccion(), "vuelta", 0.0) > 0.0 and c.get_value(j._seccion(), "parciales", []).size() == 4)
	ver("están todos los tramos para elegir", j._tramos().size() == Tramo.PISTAS.size())
	for m in 3: j._accion("camara"); await cuadros(5)
	j.menu(); await cuadros(5)
	var rec: float = j.record; var ids := Coche.fichas().keys(); var mal := []
	for k in ids.size(): # los 18 desde el menú: montan 4 ruedas y se quedan apoyados y quietos
		j.cambiar_coche(1); await cuadros(50); var co: Coche = j.coche
		if co.id != ids[(k + 1) % ids.size()] or co.ruedas.size() != 4 or co.en_suelo != 4 or co.linear_velocity.length() > 0.15 or co.global_transform.basis.y.y < 0.95: mal.append("%s (suelo %d, %.2f m/s)" % [co.id, co.en_suelo, co.linear_velocity.length()])
		if k == 0: ver("cada coche tiene su récord", j.record == 0.0)
	ver("los %d coches se montan y se apoyan %s" % [ids.size(), mal], mal.is_empty()); ver("al volver al WRC vuelve su récord", j.cual == "rally_wrc" and j.record == rec and rec > 0.0)
	if guardado.size(): var f := FileAccess.open("user://rallys.cfg", FileAccess.WRITE); f.store_buffer(guardado); f.close()
	else: DirAccess.remove_absolute("user://rallys.cfg")
	print("TOTAL fallos: ", fallos); quit(fallos)
