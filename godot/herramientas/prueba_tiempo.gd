extends SceneTree
## godot --headless --path . --fixed-fps 60 --audio-driver Dummy --script herramientas/prueba_tiempo.gd · los cuatro tiempos, con cambio de coche entre medias, y la música
var fallos := 0
func ver(q: String, ok: bool) -> void: print(("bien  " if ok else "FALLO ") + q); fallos += 0 if ok else 1
func _initialize() -> void:
	await process_frame
	var j: Node = load("res://principal.tscn").instantiate(); root.add_child(j)
	while j.estado != j.MENU: await process_frame
	for t in Tiempo.TIEMPOS:
		j.que_tiempo = t; j.tiempo.poner(t); j.menu(); j.cambiar_coche(1); for k in 4: await process_frame
		var d: Dictionary = Tiempo.TIEMPOS[t]; var f: SpotLight3D = j.tiempo._faro
		ver("%s: agarre %.2f" % [t, j.tramo.agarre], is_equal_approx(j.tramo.agarre, d.get("agarre", 1.0)))
		ver("%s: faros y lluvia" % t, f.visible == d.has("faros") and j.tiempo._lluvia.visible == (t == "lluvia") and (not f.visible or (-f.global_basis.z).dot(j.coche.global_basis.z) > 0.95 and f.global_position.distance_to(j.coche.global_position) < 5.0))
		ver("%s: récord aparte solo con lluvia" % t, j._seccion().ends_with("_lluvia") == (t == "lluvia"))
	var s: Sonido = j.sonido; s.activo = true; s.musica = true; for k in 90: await process_frame
	ver("suena la música del menú", s._p.m_menu.playing and not s._p.m_tramo.playing); j._salir_a_pista(); for k in 150: await process_frame
	ver("en carrera cambia", s._p.m_tramo.playing and not s._p.m_menu.playing); s.musica = false; for k in 90: await process_frame
	ver("y se puede quitar", not s._p.m_tramo.playing and not s._p.m_menu.playing); print("%d fallos" % fallos); quit(fallos)
