extends SceneTree
## godot --headless --path . --fixed-fps 60 --script herramientas/prueba_moguer.gd
## La calle no tiene agujeros ni escalones, el terreno no asoma por encima, y ni la gente ni las vallas están en la calzada o dentro de una casa.
var fallos := 0
func _comprueba(q: String, ok: bool, dato := "") -> void:
	print(("bien  " if ok else "MAL   ") + q + ("  (" + dato + ")" if dato else "")); fallos += 0 if ok else 1
func _initialize() -> void:
	var t: Node = load("res://guiones/tramo.gd").new(); root.add_child(t); t.cargar(false, "moguer"); t.set_process(false); await physics_frame; await physics_frame
	var e: PhysicsDirectSpaceState3D = t.get_world_3d().direct_space_state; var n: int = t.n(); var sin_calle := 0; var salto := 0.0; var donde := -1; var paredes := []; var asoma := 0.0
	for i in n:
		var x: Vector3 = Vector3.UP.cross(t.rumbo(i)).normalized(); var w: float = t.semianchos[i]; var ant := INF
		for k in range(-10, 11):
			var p: Vector3 = t.punto(i) + x * w * 0.95 * k / 10.0 + t.rumbo(i) * 0.013 # (no justo en la junta de dos triángulos)
			var h := e.intersect_ray(PhysicsRayQueryParameters3D.create(p + Vector3.UP * 1.5, p - Vector3.UP * 3.0, 1))
			if h.is_empty() or h.collider.get_child_count() < 10: sin_calle += 1; print("  sin calle: ", i, " ", k, " ", h.get("position"), " eje ", t.punto(i)); continue # (lo primero que se encuentra ha de ser la calle, no el terreno)
			asoma = maxf(asoma, t.altura(p.x, p.z) - 0.15 - h.position.y)
			if ant != INF and absf(h.position.y - ant) > salto: salto = absf(h.position.y - ant); donde = i
			ant = h.position.y
		var a: Vector3 = t.punto(i) - x * w * 0.98 + Vector3.UP * 0.8; var c := e.intersect_ray(PhysicsRayQueryParameters3D.create(a, a + x * w * 1.96, 2))
		if not c.is_empty(): paredes.append(i)
	_comprueba("toda la calzada es calle", sin_calle == 0, "%d puntos de %d sin ella" % [sin_calle, n * 21]); _comprueba("sin escalones en la calzada", salto < 0.07, "el mayor, %.2f m en el punto %d" % [salto, donde])
	_comprueba("nada fijo dentro de la calzada", paredes.is_empty(), str(paredes.slice(0, 12)))
	var v: Node = t.vida; var dentro := 0; var en_casa := 0; var gente := 0; var hundidos := 0; var peor := 0.0; var atraviesan := 0; var bola := PhysicsShapeQueryParameters3D.new(); var s := SphereShape3D.new(); s.radius = 0.12; bola.shape = s; bola.collision_mask = 2
	for g in v.gentes:
		var p: Vector3 = g[0]; var si: Color = g[1]; var j: int = t.cercano(p); gente += 1
		if Vector2(p.x - t.punto(j).x, p.z - t.punto(j).z).length() < t.semianchos[j] + 0.2: dentro += 1
		bola.transform = Transform3D(Basis.IDENTITY, p + Vector3.UP); if not e.intersect_shape(bola, 1).is_empty(): en_casa += 1; print("  en casa: punto ", j, " ", p)
		var h := e.intersect_ray(PhysicsRayQueryParameters3D.create(p + Vector3.UP * 0.9, p - Vector3.UP, 1)); var dif: float = absf(h.position.y - p.y) if h else 9.0; peor = maxf(peor, dif); hundidos += int(dif > 0.06)
		if dif > 0.06: print("  pie ", j, " dif ", snappedf(p.y - h.position.y, 0.01) if h else 9.0, " lat ", snappedf(Vector2(p.x - t.punto(j).x, p.z - t.punto(j).z).length() - t.semianchos[j], 0.01), " curva ", snappedf(t.curvas[j], 0.01), " hueco ", t.huecos[j])
		var f := Vector3(si.r, 0, si.g); var u := Vector3(si.g, 0, -si.r) # apartándose todo lo que puede, en las cinco direcciones
		for q in [f * si.b, u * si.a, u * -si.a, f * si.b + u * si.a, f * si.b - u * si.a]:
			bola.transform = Transform3D(Basis.IDENTITY, p + q + Vector3.UP); if not e.intersect_shape(bola, 1).is_empty(): atraviesan += 1; break
	_comprueba("hay público", v.personas > 200, "%d" % v.personas); _comprueba("nadie en la calzada", dentro == 0, str(dentro)); _comprueba("nadie metido en una pared", en_casa == 0, str(en_casa))
	_comprueba("todos con los pies en la acera", hundidos == 0, "%d mal; el peor, %.2f m" % [hundidos, peor]); _comprueba("nadie atraviesa una pared al apartarse", atraviesan == 0, str(atraviesan))
	var mal := 0; var tapan := 0
	for q in t.circuito.piezas:
		var p: Vector3 = q.sitio.origin; var j: int = t.cercano(p); bola.transform = Transform3D(Basis.IDENTITY, p + Vector3.UP); if not e.intersect_shape(bola, 1).is_empty(): mal += 1
		if Vector2(p.x - t.punto(j).x, p.z - t.punto(j).z).length() < t.semianchos[j] - 0.1: tapan += 1
	_comprueba("piezas del circuito fuera de casas", mal == 0, "%d de %d" % [mal, t.circuito.piezas.size()]); _comprueba("piezas fuera de la calzada", tapan == 0, str(tapan))
	print("%d fallos" % fallos); quit(fallos)
