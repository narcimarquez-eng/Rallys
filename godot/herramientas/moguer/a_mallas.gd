extends SceneTree
## Empaqueta las mallas en bruto de generar.py tal como las quiere la tarjeta: godot --headless --path . -s herramientas/moguer/a_mallas.gd -- <carpeta de paso>
## Cada .bin: gzip de var_to_bytes([[posición, formato, vértices, atributos, nº de vértices, caja, escala uv], …]); los índices son siempre 0 1 2 0 2 3
## Falta después comprime.py, que lo deja en zstd, que es como lo lee guiones/pueblo.gd
func _init() -> void:
	var de := OS.get_cmdline_user_args()[0]
	for nom in ["casas", "detalle", "calle"]:
		var sal := []; var f := FileAccess.open(de + "/" + nom + ".crudo", FileAccess.READ); var tri := 0
		for t in JSON.parse_string(FileAccess.get_file_as_string(de + "/" + nom + ".json")):
			var n := int(t[0]) * 4; var a := []; a.resize(Mesh.ARRAY_MAX)
			a[Mesh.ARRAY_VERTEX] = f.get_buffer(n * 12).to_vector3_array(); a[Mesh.ARRAY_NORMAL] = f.get_buffer(n * 12).to_vector3_array(); a[Mesh.ARRAY_COLOR] = f.get_buffer(n * 16).to_color_array(); a[Mesh.ARRAY_TEX_UV] = f.get_buffer(n * 8).to_vector2_array()
			a[Mesh.ARRAY_INDEX] = Pueblo.indices(int(t[0])); tri += int(t[0]) * 2
			var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, 0 if nom == "calle" else Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES)
			var s: Dictionary = m.get("_surfaces")[0]; sal.append([Vector3(t[1], t[2], t[3]), s.format, s.vertex_data, s.attribute_data, s.vertex_count, s.aabb, s.uv_scale])
		var b := var_to_bytes(sal); var g := StreamPeerGZIP.new(); g.start_compression(false, 1 << 20); var z := PackedByteArray(); var o := 0
		while o < b.size():
			var r := g.put_partial_data(b.slice(o, o + 65536)); o += r[1]
			while g.get_available_bytes() > 0: z += g.get_partial_data(g.get_available_bytes())[1]
		g.finish()
		while g.get_available_bytes() > 0: z += g.get_partial_data(g.get_available_bytes())[1]
		var h := FileAccess.open("res://recursos/tramos/moguer/%s.bin" % nom, FileAccess.WRITE); h.store_buffer(z); print(nom, " ", sal.size(), " trozos, ", tri, " triángulos, ", z.size() / 1e6, " MB")
	quit()
