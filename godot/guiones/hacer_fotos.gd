extends Node
## Hace las «fotos» de los árboles lejanos: godot --path . res://guiones/hacer_fotos.tscn
func _ready() -> void:
	for a in Tramo.PISTAS.values().reduce(func(r, p): return r + p.arboles.map(func(x): return [x[0], p.foto]), []):
		var nom: String = a[0]; var alto: float = a[1]
		if FileAccess.file_exists("res://recursos/arboles/%s_foto.png" % nom): continue # (bórrala para repetirla)
		var v := SubViewport.new(); v.size = Vector2i(512, 512); v.transparent_bg = true; v.own_world_3d = true; v.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(v)
		var e: Node3D = load("res://recursos/arboles/%s.glb" % nom).instantiate(); v.add_child(e)
		for m in e.find_children("*", "MeshInstance3D", true, false):
			for s in m.mesh.get_surface_count():
				var mat: BaseMaterial3D = m.mesh.surface_get_material(s).duplicate()
				mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; mat.cull_mode = BaseMaterial3D.CULL_DISABLED
				if mat.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED: mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; mat.alpha_scissor_threshold = 0.4
				m.set_surface_override_material(s, mat)
		var c := Camera3D.new(); c.projection = Camera3D.PROJECTION_ORTHOGONAL; c.size = alto; c.position = Vector3(0, alto * 0.48, 40); c.far = 100; v.add_child(c)
		for i in 4: await RenderingServer.frame_post_draw
		var im := v.get_texture().get_image(); im.convert(Image.FORMAT_RGBA8)
		_rellena(im); im.save_png("res://recursos/arboles/%s_foto.png" % nom); print(nom, " ", im.get_used_rect())
	get_tree().quit()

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
