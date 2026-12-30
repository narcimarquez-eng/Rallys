class_name Piloto
extends RefCounted
## Piloto automático: sigue el eje con persecución pura y frena según las curvas que vienen. Conduce la demostración
## del menú y sirve para probar que el tramo se puede completar.
var ritmo := 0.82
var _i := -1

func conducir(c: Coche, t: Tramo) -> void:
	_i = t.cercano(c.global_position, _i)
	var v := maxf(0.0, c.velocidad)
	var mira := t.punto(_i + int(((6.0 + v * 0.42) if not t.pueblo or t.semianchos[posmod(_i + 4, t.n())] > 2.1 else 4.4 + v * 0.3) / t.paso())); var l := c.to_local(mira)
	var ang := atan2(l.x, l.z); var gm: float = c.giro_max / (1.0 + v / 11.0)
	c.analogico = true; c.volante = clampf(-atan(2.0 * c.ejes * 2.0 * sin(ang) / maxf(4.0, Vector2(l.x, l.z).length())) / gm * 1.15, -1.0, 1.0)
	var vmax := 60.0
	for k in range(0, 75):
		var j := posmod(_i + k, t.n()); var mu: float = 0.72 * ritmo * t.agarre
		var vc := sqrt(mu * 9.81 / maxf(absf(t.curvas[j]), 0.0012)); var d := k * t.paso()
		if t.pueblo and t.semianchos[j] < 2.1: vc = minf(vc, 7.0 + maxf(0.0, t.semianchos[j] - 1.3) * 9.0) # callejones
		vmax = minf(vmax, sqrt(vc * vc + 2.0 * mu * 9.81 * 0.62 * d))
	c.gas = clampf((vmax - v) * 0.5, 0.0, 1.0); c.freno = clampf((v - vmax) * 0.35, 0.0, 1.0) if v > 3.0 else 0.0; c.mano = false
