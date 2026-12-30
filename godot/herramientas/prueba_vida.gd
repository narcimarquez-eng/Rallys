extends SceneTree
## godot --headless --path . --fixed-fps 60 --script herramientas/prueba_vida.gd
## Los rebaños pastan, huyen del coche sin que los alcance, se paran y vuelven a su sitio; el público está fuera de la pista.
var fallos := 0
func _comprueba(q: String, ok: bool, dato := "") -> void:
	print(("bien  " if ok else "MAL   ") + q + ("  (" + dato + ")" if dato else "")); fallos += 0 if ok else 1
func _initialize() -> void:
	var t: Node = load("res://guiones/tramo.gd").new(); root.add_child(t); t.cargar(false, "canon" if "--tramo=canon" in OS.get_cmdline_user_args() else "pinsapar"); t.set_process(false)
	var c: Node = load("res://guiones/coche.gd").new(); c.tramo = t; c.montar("rally_wrc"); root.add_child(c); c.freeze = true; t.vida.coche = c; t.hierba.coche = c; t.circuito.coche = c; await process_frame; t.vida.set_process(false)
	var v: Node = t.vida; print("personas=%d grupos=%d rebaños=%d aves=%d manchas=%d" % [v.personas, v._grupos.size(), v._rebanos.size(), v._rapaces.size(), v._manchas.size()])
	_comprueba("hay público, rebaños y flores", v.personas > 120 and v._rebanos.size() >= 6 and v._manchas.size() > 100)
	var cerca := INF; var dentro := 0
	for n in v.get_children():
		if not (n is MultiMeshInstance3D and n.multimesh.use_custom_data and n.material_override.get_shader_parameter("persona")): continue
		for i in n.multimesh.instance_count: var p: Vector3 = n.position + n.multimesh.get_instance_transform(i).origin; var j: int = t.cercano(p); var b: float = (Vector2(p.x, p.z) - Vector2(t.punto(j).x, t.punto(j).z)).length() - t.semianchos[j]; cerca = minf(cerca, b); dentro += 1 if b < 1.5 else 0
	_comprueba("nadie en la pista", dentro == 0, "el más próximo, a %.1f m del borde" % cerca)
	var minimo := INF; var huyen := 0; var pistas := 0; var bichos := 0; var malo := 0
	for r in v._rebanos: # el coche pasa por la carretera a 100 km/h junto a cada rebaño
		var i0: int = r.i; bichos += r.bichos.size(); var visto := {}
		for f in 60 * 9:
			var s: float = f / 60.0 * 28.0 - 130.0; var i: int = i0 + int(s / t.paso()); var p: Vector3 = t.punto(i).lerp(t.punto(i + 1), fposmod(s / t.paso(), 1.0)); c.global_position = p; c.linear_velocity = t.rumbo(i) * 28.0; v._pinta_rebano(r, 1.0 / 60.0)
			for b in r.bichos:
				minimo = minf(minimo, b.p.distance_to(p)); if b.que == 2: visto[b.azar] = true
				if not b.p.is_finite(): malo += 1
				if f % 20 == 0 and v._borde(b.p) < 0.0: pistas += 1
		huyen += visto.size()
	_comprueba("huyen al pasar el coche", huyen > bichos * 0.6, "%d de %d" % [huyen, bichos]); _comprueba("el coche no toca a ninguno", minimo > 2.4 and malo == 0, "mínimo %.1f m" % minimo); _comprueba("ninguno acaba en la carretera", pistas == 0, str(pistas))
	var r0: Dictionary = v._rebanos[0]; c.global_position = Vector3(0, 900, 0); c.linear_velocity = Vector3.ZERO
	for f in 60 * 20: v._pinta_rebano(r0, 1.0 / 60.0)
	_comprueba("se calman", r0.bichos.all(func(b): return b.que == 0 and b.va < 0.1))
	v.recoger(); _comprueba("al volver a salir están en su sitio", v._rebanos.all(func(r): return r.bichos.all(func(b): return (b.p - b.casa).slide(Vector3.UP).length() < 0.1)))
	print("%d fallos" % fallos); quit(fallos)
