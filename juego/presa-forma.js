// La forma de una presa (sin three.js: la usan el generador de circuitos, la física de la pista y el dibujo).
//
// Ejes locales: u a lo largo de la coronación (la carretera), v perpendicular, + hacia AGUAS ARRIBA (el embalse).
//  · Coronación: la franja |v| ≤ wC, plana a la cota yC, por la que va la carretera (con pretiles de hormigón).
//  · Aguas arriba (v > wC): el vaso del embalse, cada vez más ancho y menos hondo, lleno de agua hasta «nivel»
//    (unos metros por debajo de la carretera: se ve el paramento de hormigón por encima del agua).
//  · Aguas abajo (v < −wC): el paramento inclinado de hormigón hasta el fondo del valle (yC − Dm), la poza donde cae
//    el agua y el río que sigue valle abajo, un poco más bajo cada metro.
// p: { cx, cz, tx, tz (dirección de la carretera), S (largo del valle en la coronación), Dm (altura de la presa),
//      wC (media coronación), yC (cota), nivel (del embalse), vaso (largo del embalse), talud (del paramento) }

const suave = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export function formaPresa(p) {
  const nx = -p.tz, nz = p.tx; // normal: hacia aguas arriba
  const F = Object.assign({}, p, { nx, nz });
  const vaso = p.vaso || 360, pendRio = 0.018;
  F.local = (x, z) => { const dx = x - p.cx, dz = z - p.cz; return { u: dx * p.tx + dz * p.tz, v: dx * nx + dz * nz }; };
  F.mundo = (u, v) => ({ x: p.cx + p.tx * u + nx * v, z: p.cz + p.tz * u + nz * v });
  // Profundidad del terreno bajo la coronación (0 fuera del valle)
  F.profundidad = (u, v) => {
    const w = Math.abs(v) - p.wC;
    if (w <= 0) return 0;
    if (v > 0) { // el vaso del embalse
      if (w > vaso) return 0;
      const media = p.S / 2 + w * 0.55, k = 1 - Math.abs(u) / media;
      if (k <= 0) return 0;
      return p.Dm * suave(k * 1.7) * (1 - suave((w - vaso * 0.55) / (vaso * 0.45)));
    }
    // aguas abajo: una garganta más estrecha que baja poco a poco, con el cauce del río (con meandros) excavado en el
    // fondo y la poza al pie de la presa
    const media = p.S / 2 * 0.72 + w * 0.12, k = 1 - Math.abs(u) / media;
    if (k <= 0) return 0;
    const dc = (u - F.cauce(w)) / 9;
    return (p.Dm + w * pendRio) * suave(k * 1.8) + 1.6 * Math.exp(-dc * dc) * suave(k * 3) + 2.6 * Math.exp(-(((w - F.pie(u)) / 16) ** 2)) * suave(k * 3);
  };
  // Distancia (desde la coronación) a la que el paramento de aguas abajo llega al fondo
  F.alturaParamento = u => { const media = p.S / 2 * 0.72, k = 1 - Math.abs(u) / media; return k <= 0 ? 0 : p.Dm * suave(k * 1.8); };
  F.pie = u => F.alturaParamento(u) * (p.talud || 0.75);
  // Nivel del agua del río aguas abajo (w: metros desde la coronación)
  F.nivelRio = w => p.yC - p.Dm - Math.max(0, w) * pendRio - 0.7;
  // El centro del cauce (u) a w metros de la coronación: sale recto de la poza y luego hace meandros
  F.cauce = w => 14 * Math.sin(w / 70) * Math.min(1, Math.max(0, (w - 40) / 80));
  // ¿Hondura del agua en (x, z) con el suelo a la altura y? (embalse o río; 0 si no hay)
  F.agua = (x, z, y) => {
    const { u, v } = F.local(x, z), w = Math.abs(v) - p.wC;
    if (w <= 0) return 0;
    if (v > 0) {
      if (w > vaso || Math.abs(u) > p.S / 2 + w * 0.55 + 20) return 0;
      return Math.max(0, p.nivel - y);
    }
    if (Math.abs(u) > p.S / 2 * 0.72 + w * 0.12 + 10 || w > 900) return 0;
    return Math.max(0, F.nivelRio(w) - y);
  };
  // ¿Está (x, z) dentro de lo que toca la presa (para no poner nada encima)? margen en m
  F.dentro = (x, z, margen) => {
    const { u, v } = F.local(x, z), w = Math.abs(v) - p.wC, m = margen || 0;
    if (Math.abs(v) <= p.wC + m) return Math.abs(u) < p.S / 2 + 60 + m;
    if (v > 0) return w < vaso + m && Math.abs(u) < p.S / 2 + w * 0.55 + m;
    return Math.abs(u) < p.S / 2 * 0.72 + w * 0.12 + m;
  };
  return F;
}
