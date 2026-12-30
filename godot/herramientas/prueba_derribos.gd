extends SceneTree
## Derribo de señales, banderolas y vallas: godot --headless --path . --fixed-fps 60 --audio-driver Dummy --script herramientas/prueba_derribos.gd
var fallos := 0
func _init() -> void: _corre()
func ver(que: String, ok: bool) -> void: print(("bien  " if ok else "FALLO ") + que); if not ok: fallos += 1
func cuadros(n: int) -> void: for i in n: await physics_frame
func _corre() -> void:
	await process_frame
	var j: Node = load("res://principal.tscn").instantiate(); root.add_child(j)
	while j.estado != j.MENU: await process_frame
	j._salir_a_pista(); j.estado = 99; var t: Tramo = j.tramo; var ci: Circuito = t.circuito; var co: Coche = j.coche; var i0 := 60
	print(ci.piezas.size(), " piezas"); var hechos := {}
	ver("todas en pie y fuera de la carretera", ci.piezas.all(func(q):
		var k := t.cercano(q.sitio.origin); return q.en_pie and (q.sitio.origin - t.punto(k)).slide(t.rumbo(k)).slide(Vector3.UP).length() > t.semianchos[k] - 0.1 + (q.ancho if q.ancho < 0.2 else 0.0)))
	for q in ci.piezas:
		var bb: AABB = q.cuerpo.get_child(q.cuerpo.get_child_count() - 1).mesh.get_aabb(); var clave := "%.2f×%.2f" % [bb.size.x, bb.end.y]
		if hechos.has(clave): continue
		hechos[clave] = 1; var sitio: Transform3D = q.sitio
		for v in [3.0, 12.0, 34.0]:
			q.sitio = t.salida(i0); q.sitio.basis = Basis(Vector3.UP, PI) * q.sitio.basis; q.cuerpo.transform = q.sitio
			var de := i0 - int((6.0 + v * 0.25) / t.paso()); co.colocar(t.salida(de)); co.suelto = false; co.gas = 0.0; co.freno = 0.0; co.volante = 0.0; co.linear_velocity = t.rumbo(de) * v
			var antes: float = v; var maxy := 0.0; var gira := 0.0; var n := 0
			while q.en_pie and n < 400: antes = co.linear_velocity.length(); await physics_frame; n += 1
			for k in 40: await physics_frame; maxy = maxf(maxy, co.global_position.y - t.altura(co.global_position.x, co.global_position.z)); gira = maxf(gira, absf(co.angular_velocity.y))
			var des := co.linear_velocity.length(); co.linear_velocity = t.rumbo(i0) * 12.0; await cuadros(150)
			var c: RigidBody3D = q.cuerpo; var cae := rad_to_deg(acos(clampf(c.basis.y.y, -1, 1))); var hondo := c.global_position.y - t.altura(c.global_position.x, c.global_position.z)
			ver("%s a %3.0f km/h: inclinada %3.0f°, se fue %4.1f m, coche %4.1f→%4.1f m/s, giro %.2f, alto %.2f" % [clave, v * 3.6, cae, c.position.distance_to(q.sitio.origin), antes, des, gira, maxy], not q.en_pie and (cae > 55.0 or bb.end.y < 0.8) and des > antes * 0.86 - 0.8 and gira < 0.35 and maxy < 0.45 and hondo > -0.8)
			ci.recoger(); await physics_frame
		q.sitio = sitio; q.cuerpo.transform = sitio
	ci.recoger(); await cuadros(2); ver("al volver a salir está todo en su sitio", ci.piezas.all(func(q): return q.en_pie and q.cuerpo.transform.is_equal_approx(q.sitio)))
	print("fallos: ", fallos); quit(fallos)
