extends Node
## Busca rendijas entre los trozos del terreno: con el relieve solo y el cielo magenta, ver cielo por debajo de terreno es un agujero.
## Necesita pantalla: godot --path . --resolution 480x270 res://herramientas/prueba_huecos.tscn -- canon [media|alta]
func _ready() -> void:
	var a := OS.get_cmdline_user_args(); var t := Tramo.new(); add_child(t); var cual: String = a[0] if a else "pinsapar"
	t.cargar(a.size() > 1 and a[1] == "alta", cual)
	for n in t.get_children(): if n is GeometryInstance3D and not (n as MeshInstance3D and n.material_override == null and n.mesh is ArrayMesh and n.mesh.surface_get_material(0) is ShaderMaterial and n.mesh.surface_get_material(0).shader.resource_path.ends_with("terreno.gdshader")): n.visible = false
	t.circuito.visible = false; t.vida.visible = false; t.vida.set_process(false); if t.hierba: t.hierba.visible = false
	var we := WorldEnvironment.new(); var e := Environment.new(); e.background_mode = Environment.BG_COLOR; e.background_color = Color(1, 0, 1); we.environment = e; add_child(we)
	var c := Camera3D.new(); c.near = 0.2; c.far = 6000; c.fov = 75; add_child(c); c.current = true; RenderingServer.render_loop_enabled = false; var total := 0; var vistas := 0
	for k in 24:
		var i := int(t.n() * k / 24.0); var p: Vector3 = t.punto(i) + Vector3.UP.cross(t.rumbo(i)) * [0.0, 28.0, -28.0][k % 3]; p.y = maxf(t.altura(p.x, p.z), t.punto(i).y) + [1.8, 9.0, 4.0][(k / 3) % 3]
		c.global_position = p; t.ajustar_detalle(p); t.set_process(false)
		for g in 3:
			c.rotation = Vector3(0, TAU * (g / 3.0 + k * 0.07), 0); await get_tree().process_frame; RenderingServer.render_loop_enabled = true
			for q in 2: await RenderingServer.frame_post_draw
			RenderingServer.render_loop_enabled = false; var im := get_viewport().get_texture().get_image(); var malos := 0; vistas += 1
			for x in range(0, im.get_width(), 2):
				var tierra := 0
				for y in im.get_height():
					var o := im.get_pixel(x, y); var cielo := o.r > 0.9 and o.b > 0.9 and o.g < 0.15
					if not cielo: tierra += 1
					elif tierra > 2: malos += 1
			if malos > 3: total += malos; print("  hueco: punto ", i, " mirando ", roundi(rad_to_deg(c.rotation.y)), "  ", malos, " píxeles"); if OS.has_environment("GUARDA"): im.save_png("%s/h_%d_%d.png" % [OS.get_environment("GUARDA"), k, g])
	print("bien  sin huecos en %d vistas" % vistas if total == 0 else "MAL   %d píxeles de hueco" % total); get_tree().quit(int(total > 0))
