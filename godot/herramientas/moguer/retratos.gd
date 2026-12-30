extends Node
## Retrata de frente las fachadas descritas, para compararlas con su foto: godot --path . res://herramientas/moguer/retratos.tscn -- <carpeta de paso> <salida> desde hasta
func _ready() -> void:
	var a := OS.get_cmdline_user_args(); var t := Tramo.new(); add_child(t); t.cargar(true, "moguer"); t.vida.visible = false; t.circuito.visible = false
	var e := WorldEnvironment.new(); e.environment = Environment.new(); e.environment.background_mode = Environment.BG_COLOR; e.environment.background_color = Color(0.55, 0.7, 0.9); e.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; e.environment.ambient_light_color = Color(0.8, 0.88, 1.0); e.environment.ambient_light_energy = 0.55; e.environment.tonemap_mode = Environment.TONE_MAPPER_AGX; add_child(e)
	var sol := DirectionalLight3D.new(); sol.light_energy = 1.4; add_child(sol); var c := Camera3D.new(); c.near = 0.3; c.fov = 60; add_child(c); c.current = true
	var l: Array = JSON.parse_string(FileAccess.get_file_as_string(a[0] + "/retratos.json"))
	for k in range(int(a[2]), mini(int(a[3]), l.size())):
		var r: Array = l[k]; var p := Vector3(r[1], r[5], r[2]); var q := Vector3(r[3], r[5], r[4]); var u := (q - p).normalized(); var n := Vector3(u.z, 0, -u.x); var m := (p + q) / 2.0; var an := p.distance_to(q)
		var d := clampf(maxf(an * 0.62, r[6] * 1.0), 5.0, 14.0); var h: float = r[6] * 0.5
		var o := m + n * d + Vector3.UP * h; var rayo := t.get_world_3d().direct_space_state; await get_tree().physics_frame
		var x := rayo.intersect_ray(PhysicsRayQueryParameters3D.create(m + n * 0.5 + Vector3.UP * 2.0, m + n * (d + 0.5) + Vector3.UP * 2.0, 2))
		if x: d = maxf(3.0, m.distance_to(x.position) - 0.4); o = m + n * d + Vector3.UP * h
		c.look_at_from_position(o + u * d * 0.12, m + Vector3.UP * h); c.fov = clampf(rad_to_deg(2.0 * atan(maxf(an * 0.40, r[6] * 0.62) / d)), 40.0, 100.0); sol.look_at_from_position(Vector3.ZERO, -n * 1.0 - Vector3.UP * 1.1 + u * 0.8)
		for i in 3: await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_jpg("%s/%s.jpg" % [a[1], r[0]], 0.9)
	get_tree().quit()
