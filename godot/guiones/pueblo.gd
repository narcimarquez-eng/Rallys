class_name Pueblo
extends Node3D
## Las casas y calles de un tramo urbano (hoy, Moguer): mallas de herramientas/moguer, sus choques y la iglesia.

var mats: Array[ShaderMaterial] = []
var _muros := {} # por cuadros de 8 m: [p, q] de cada pared

func montar(t: Tramo, d: Dictionary, alta: bool) -> void:
	var casas := ShaderMaterial.new(); casas.shader = load("res://sombreadores/fachadas.gdshader"); casas.set_shader_parameter("color_tex", load("res://recursos/terreno/casas_color_1024.webp")); casas.set_shader_parameter("normal_tex", load("res://recursos/terreno/casas_normal_512.webp")); casas.set_shader_parameter("detalle", alta)
	var calle := ShaderMaterial.new(); calle.shader = load("res://sombreadores/calle.gdshader")
	for p in ["suelo_color", "suelo_normal"]: calle.set_shader_parameter(p, t._mat_suelo.get_shader_parameter(p))
	mats = [casas, calle]
	var firme := StaticBody3D.new(); firme.collision_layer = 1; add_child(firme)
	for nom in ["casas", "detalle", "calle"]:
		var z := FileAccess.get_file_as_bytes(t._dir + nom + ".bin") # (tamaño en claro y zstd: comprime.py)
		for q in bytes_to_var(z.slice(8).decompress(z.decode_u64(0), FileAccess.COMPRESSION_ZSTD)):
			var ca: int = q[4] / 4; var ma := ArrayMesh.new(); var corto: bool = q[4] < 65536; var ix := indices(ca)
			ma.set("_surfaces", [{"primitive": Mesh.PRIMITIVE_TRIANGLES, "format": q[1], "vertex_data": q[2], "attribute_data": q[3], "vertex_count": q[4], "aabb": q[5], "uv_scale": q[6], "index_data": _a16(ix) if corto else ix.to_byte_array(), "index_count": ix.size()}])
			var m := MeshInstance3D.new(); m.mesh = ma; m.position = q[0]; add_child(m)
			m.material_override = calle if nom == "calle" else casas; m.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF; m.lod_bias = 100.0
			if nom == "detalle": m.visibility_range_end = 150.0 if alta else 85.0; m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if alta else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			elif nom == "casas" and not alta: m.visibility_range_end = 480.0
			if nom == "calle": m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; var c := CollisionShape3D.new(); c.shape = m.mesh.create_trimesh_shape(); c.position = m.position; firme.add_child(c)
	# paredes: una caja por tramo de fachada, hacia dentro de la casa
	var muros := StaticBody3D.new(); muros.collision_layer = 2; var fis := PhysicsMaterial.new(); fis.friction = 0.25; muros.physics_material_override = fis; add_child(muros)
	var w := t._lee_tabla("choques")
	for k in range(0, w.size(), 5): _muro(muros, Vector2(w[k], w[k + 1]), Vector2(w[k + 2], w[k + 3]), w[k + 4])
	var ar := t._lee_tabla("arboles") # los troncos también estorban
	for k in range(0, ar.size(), 6): _apunta(Vector2(ar[k] + 0.3, ar[k + 2] + 0.35), Vector2(ar[k] - 0.3, ar[k + 2] + 0.35)); _apunta(Vector2(ar[k] - 0.3, ar[k + 2] - 0.35), Vector2(ar[k] + 0.3, ar[k + 2] - 0.35))
	# la iglesia de Nuestra Señora de la Granada
	var ig: Array = d.iglesia; var g: Node3D = (load("res://recursos/edificios/iglesia.glb") as PackedScene).instantiate()
	g.transform = Transform3D(Basis(Vector3.UP, ig[3]).scaled(Vector3.ONE * ig[4]), Vector3(ig[0], ig[1], ig[2])) * Transform3D(Basis.IDENTITY, -Vector3(ig[5], ig[6], ig[7])); add_child(g)
	var h: Array = d.huella_iglesia
	for k in h.size() - 1: _muro(muros, Vector2(h[k + 1][0], h[k + 1][1]), Vector2(h[k][0], h[k][1]), ig[1])

static var _ix := PackedInt32Array()
static var _ix16 := PackedByteArray()
## Índices de «caras» cuadriláteros seguidos
static func indices(caras: int) -> PackedInt32Array:
	var de := _ix.size() / 6
	if caras > de:
		_ix.resize(caras * 6); _ix16.resize(mini(caras, 16384) * 12)
		for k in range(de, caras):
			for j in 6: var v: int = k * 4 + [0, 1, 2, 0, 2, 3][j]; _ix[k * 6 + j] = v; if k < 16384: _ix16.encode_u16((k * 6 + j) * 2, v)
	return _ix.slice(0, caras * 6)
static func _a16(ix: PackedInt32Array) -> PackedByteArray: return _ix16.slice(0, ix.size() * 2)

## ¿Hay una pared a menos de «r» metros?
func toca(x: float, z: float, r: float) -> bool:
	var a := Vector2(x, z)
	for w in _muros.get(Vector2i((a / 8.0).floor()), []):
		var l: float = w[0].distance_to(w[1]); var u: Vector2 = (w[1] - w[0]) / l; var d: Vector2 = a - w[0]; var s := d.dot(u); var f := d.dot(Vector2(u.y, -u.x))
		if s > -r and s < l + r and f < r and f > -0.7 - r: return true
	return false

func _apunta(p: Vector2, q: Vector2) -> void:
	for i in range(floori(minf(p.x, q.x) / 8.0 - 0.2), floori(maxf(p.x, q.x) / 8.0 + 0.2) + 1): for j in range(floori(minf(p.y, q.y) / 8.0 - 0.2), floori(maxf(p.y, q.y) / 8.0 + 0.2) + 1): _muros.get_or_add(Vector2i(i, j), []).append([p, q])

func _muro(b: StaticBody3D, p: Vector2, q: Vector2, y: float) -> void:
	_apunta(p, q)
	var u := (q - p).normalized(); var f := Vector2(u.y, -u.x); var m := (p + q) / 2.0 - f * 0.35; var s := BoxShape3D.new(); s.size = Vector3(p.distance_to(q), 9.0, 0.7)
	var c := CollisionShape3D.new(); c.shape = s; c.transform = Transform3D(Basis(Vector3(u.x, 0, u.y), Vector3.UP, Vector3(u.x, 0, u.y).cross(Vector3.UP)), Vector3(m.x, y + 3.5, m.y)); b.add_child(c)
