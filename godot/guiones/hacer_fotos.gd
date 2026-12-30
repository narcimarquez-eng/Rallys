extends Node
## Hace las «fotos» de los árboles lejanos: godot --path . res://guiones/hacer_fotos.tscn
func _ready() -> void:
	for nom in ["pinsapo", "pino_pinonero", "liquidambar"]:
		var v := SubViewport.new(); v.size = Vector2i(512, 512); v.transparent_bg = true; v.own_world_3d = true; v.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(v)
		var e: Node3D = load("res://recursos/arboles/%s.glb" % nom).instantiate(); v.add_child(e)
		for m in e.find_children("*", "MeshInstance3D", true, false):
			for s in m.mesh.get_surface_count():
				var mat: BaseMaterial3D = m.mesh.surface_get_material(s).duplicate()
				mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; mat.cull_mode = BaseMaterial3D.CULL_DISABLED
				if mat.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED: mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; mat.alpha_scissor_threshold = 0.4
				m.set_surface_override_material(s, mat)
		var c := Camera3D.new(); c.projection = Camera3D.PROJECTION_ORTHOGONAL; c.size = 20.0; c.position = Vector3(0, 9.6, 40); c.far = 100; v.add_child(c)
		for i in 4: await RenderingServer.frame_post_draw
		var im := v.get_texture().get_image(); im.convert(Image.FORMAT_RGBA8)
		_rellena(im); im.save_png("res://recursos/arboles/%s_foto.png" % nom); print(nom, " ", im.get_used_rect())
	for v_ in ["", "_seca"]: await _hierba(v_)
	get_tree().quit()

func _hierba(cual: String) -> void: # una mata tupida de 1,4 × 0,47 m con las briznas de Poly Haven
	var v := SubViewport.new(); v.size = Vector2i(768, 256); v.transparent_bg = true; v.own_world_3d = true; v.msaa_3d = Viewport.MSAA_4X; v.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(v)
	var e: Node3D = load("res://recursos/naturaleza/grass_medium_01.glb").instantiate(); var piezas := []
	for m in e.find_children("*", "MeshInstance3D", true, false): if not String(m.name).contains("tiny"): piezas.append(m.mesh)
	var az := RandomNumberGenerator.new(); az.seed = 11
	for i in 46:
		var mat := StandardMaterial3D.new(); mat.albedo_texture = load("res://recursos/naturaleza/grass_medium_01%s.webp" % cual); mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; mat.alpha_scissor_threshold = 0.35; var z := az.randf_range(-0.4, 0.4); mat.albedo_color = Color.WHITE * (1.25 + z * 0.9) # más oscura detrás
		var m := MeshInstance3D.new(); m.mesh = piezas[az.randi() % piezas.size()]; m.material_override = mat; var x := az.randfn(0.0, 0.27); m.scale = Vector3.ONE * az.randf_range(0.9, 1.5) * (1.15 - absf(x) * 0.8)
		var bb: AABB = m.mesh.get_aabb(); m.rotation.y = az.randf() * TAU; m.position = Vector3(clampf(x, -0.52, 0.52), -bb.position.y * m.scale.y, z) - m.basis * Vector3(bb.get_center().x, 0, bb.get_center().z); v.add_child(m)
	var c := Camera3D.new(); c.projection = Camera3D.PROJECTION_ORTHOGONAL; c.size = 0.4667; c.position = Vector3(0, 0.22, 5); v.add_child(c)
	for i in 4: await RenderingServer.frame_post_draw
	var im := v.get_texture().get_image(); im.convert(Image.FORMAT_RGBA8); _rellena(im); im.save_png("res://recursos/naturaleza/hierba%s_foto.png" % cual); print("hierba", cual, " ", im.get_used_rect())

func _rellena(im: Image) -> void: # el fondo toma el color medio del árbol: sin halo oscuro en el borde
	var s := Vector3.ZERO; var n := 0
	for y in im.get_height():
		for x in im.get_width():
			var c := im.get_pixel(x, y)
			if c.a > 0.9: s += Vector3(c.r, c.g, c.b); n += 1
	s /= maxi(1, n)
	for y in im.get_height():
		for x in im.get_width():
			var c := im.get_pixel(x, y)
			if c.a < 0.5: im.set_pixel(x, y, Color(s.x, s.y, s.z, 0.0))
			else: im.set_pixel(x, y, Color(c.r, c.g, c.b, 1.0))
