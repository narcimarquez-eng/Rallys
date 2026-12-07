// Colisiones sólidas del coche con los polígonos cerrados de las fachadas del Catastro
// e Iglesia de Moguer 3D, las vallas de desvíos, los postes de meta/controles y los árboles.
// Mantiene la misma API que juego/obstaculos.js (`resolver`, `cerca`, `construir`, `actualizarPueblos`).

const CELDA = 20;

function puntoEnPoligono(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], zi = pts[i][1];
    const xj = pts[j][0], zj = pts[j][1];
    if (((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

export class ObstaculosMoguer {
  constructor(esc, pista) {
    this.esc = esc;
    this.pista = pista;
    this.datos = esc.datos;
    this.poligonos = []; // { pts, edges, minX, maxX, minZ, maxZ }
    this.vallas = [];    // segmentos de desvíos { ax, az, bx, bz, rebote, roce, sonido }
    this.murosSueltos = []; // respaldo si un JSON antiguo trajera `muros`
    this.circulos = [];  // { forma: 'c', x, z, r, rebote, roce, sonido }
    this.cajas = [];     // formas para `cerca()` (usada por Publico)
    this.rejPoly = new Map();
    this.rejValla = new Map();
    this.rejMuro = new Map();
    this.rejCirc = new Map();
    this.rejCajas = new Map();
    this._construirBase();
  }

  _indexarRect(rej, idx, minX, minZ, maxX, maxZ, pad = 1) {
    const x0 = Math.floor((minX - pad) / CELDA);
    const x1 = Math.floor((maxX + pad) / CELDA);
    const z0 = Math.floor((minZ - pad) / CELDA);
    const z1 = Math.floor((maxZ + pad) / CELDA);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = i + ',' + j;
      let l = rej.get(k);
      if (!l) rej.set(k, l = []);
      l.push(idx);
    }
  }

  _indexarCirc(c) {
    this._indexarRect(this.rejCirc, c, c.x, c.z, c.x, c.z, c.r + 0.5);
  }

  _agregarCaja(x, z, hx, hz, ang, r) {
    const c = { forma: 'b', x, z, hx, hz, c: Math.cos(-ang), s: Math.sin(-ang), r };
    const idx = this.cajas.length;
    this.cajas.push(c);
    this._indexarRect(this.rejCajas, idx, x - r, z - r, x + r, z + r, 0.5);
  }

  _construirBase() {
    const D = this.datos;

    // 1) Polígonos cerrados del Catastro + Iglesia (orientados CCW en XZ -> normal exterior garantizada)
    for (const rawRing of D.casas || []) {
      if (!rawRing || rawRing.length < 3) continue;
      const pts = [];
      for (const p of rawRing) {
        const x = p[0], z = p[1];
        if (!pts.length || Math.hypot(x - pts[pts.length - 1][0], z - pts[pts.length - 1][1]) >= 0.05) {
          pts.push([x, z]);
        }
      }
      if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) {
        pts.pop();
      }
      if (pts.length < 3) continue;

      let area2 = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        area2 += a[0] * b[1] - b[0] * a[1];
      }
      if (Math.abs(area2) < 0.5) continue;
      if (area2 < 0) pts.reverse();

      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const edges = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % pts.length];
        if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
        if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
        const vx = bx - ax, vz = bz - az;
        const l2 = vx * vx + vz * vz;
        const len = Math.sqrt(l2);
        if (len < 1e-4) continue;
        // En CCW (x derecha, z abajo): tangente (vx, vz) -> normal exterior (+vz, -vx)
        const onx = vz / len, onz = -vx / len;
        edges.push({ ax, az, bx, bz, vx, vz, l2, onx, onz });
        const ang = Math.atan2(vz, vx);
        this._agregarCaja((ax + bx) * 0.5, (az + bz) * 0.5, len * 0.5, 0.45, ang, len * 0.5 + 0.5);
      }
      if (!edges.length) continue;

      const poly = { pts, edges, minX, maxX, minZ, maxZ };
      const pidx = this.poligonos.length;
      this.poligonos.push(poly);
      this._indexarRect(this.rejPoly, pidx, minX, minZ, maxX, maxZ, 1);

      const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
      const hx = (maxX - minX) * 0.5, hz = (maxZ - minZ) * 0.5;
      this._agregarCaja(cx, cz, hx, hz, 0, Math.hypot(hx, hz));
    }

    // Respaldo opcional si un escenario antiguo trajera `muros`
    if (!this.poligonos.length && D.muros) {
      for (const m of D.muros) {
        const [ax, az, bx, bz] = m;
        const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
        if (l2 < 1e-6) continue;
        const idx = this.murosSueltos.length;
        this.murosSueltos.push({ ax, az, bx, bz, vx, vz, l2, rebote: 0.14, roce: 0.22, sonido: 'piedra' });
        this._indexarRect(this.rejMuro, idx, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), 1);
        const L = Math.sqrt(l2);
        this._agregarCaja((ax + bx) * 0.5, (az + bz) * 0.5, L * 0.5, 0.4, Math.atan2(vz, vx), L * 0.5 + 0.5);
      }
    }

    // 2) Vallas de desvío en cruces secundarios (rebote suave tipo valla de madera)
    for (const dv of D.desvios || []) {
      const hw = (dv.ancho || 4.0) * 0.5;
      const c = Math.cos(dv.rot || 0), s = Math.sin(dv.rot || 0);
      const ax = dv.x - c * hw, az = dv.z + s * hw;
      const bx = dv.x + c * hw, bz = dv.z - s * hw;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
      const idx = this.vallas.length;
      this.vallas.push({ ax, az, bx, bz, vx, vz, l2, rebote: 0.22, roce: 0.2, sonido: 'madera' });
      this._indexarRect(this.rejValla, idx, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), 1);
    }

    // 3) Postes de meta y controles
    for (const el of this.esc.elementos || []) {
      if (el.tipo !== 'meta' && el.tipo !== 'checkpoint') continue;
      const ang = (el.rotY || 0) * Math.PI / 180;
      const c = Math.cos(ang), s = Math.sin(ang);
      const a = ((el.props && el.props.ancho) || 10) * 0.5 + 0.35;
      for (const sg of [-1, 1]) {
        const ci = { forma: 'c', x: el.x + sg * a * c, z: el.z - sg * a * s, r: 0.32, rebote: 0.2, roce: 0.2, sonido: 'metal' };
        this.circulos.push(ci);
        this._indexarCirc(ci);
      }
    }
  }

  agregarArboles(lista) {
    for (const a of lista) {
      const ci = { forma: 'c', x: a.x, z: a.z, r: a.r || 0.35, rebote: 0.1, roce: 0.3, sonido: 'madera' };
      this.circulos.push(ci);
      this._indexarCirc(ci);
    }
  }

  construir() { return this.poligonos.length + this.vallas.length + this.circulos.length; }
  actualizarPueblos() { return 0; }
  get total() { return this.poligonos.length + this.vallas.length + this.circulos.length; }

  // Formas cercanas para `Publico` (evitar colocar espectadores dentro de edificios o postes)
  cerca(x, z, r) {
    const out = new Set();
    const i0 = Math.floor((x - r) / CELDA), i1 = Math.floor((x + r) / CELDA);
    const j0 = Math.floor((z - r) / CELDA), j1 = Math.floor((z + r) / CELDA);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i + ',' + j;
      for (const c of this.rejCirc.get(k) || []) out.add(c);
      for (const idx of this.rejCajas.get(k) || []) {
        const c = this.cajas[idx];
        if (c) out.add(c);
      }
    }
    return out;
  }

  _bordeMasCercano(poly, px, pz) {
    let bestD2 = Infinity, bestQx = px, bestQz = pz, bestE = null;
    for (const e of poly.edges) {
      const u = Math.max(0, Math.min(1, ((px - e.ax) * e.vx + (pz - e.az) * e.vz) / e.l2));
      const qx = e.ax + e.vx * u, qz = e.az + e.vz * u;
      const dx = px - qx, dz = pz - qz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2; bestQx = qx; bestQz = qz; bestE = e;
      }
    }
    return { d2: bestD2, qx: bestQx, qz: bestQz, e: bestE };
  }

  _resolverSegmento(coche, px, pz, r, s) {
    const u = s.l2 > 1e-8 ? Math.max(0, Math.min(1, ((px - s.ax) * s.vx + (pz - s.az) * s.vz) / s.l2)) : 0;
    const qx = s.ax + s.vx * u, qz = s.az + s.vz * u;
    const dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
    const pen = r - d;
    if (pen <= 0) return false;
    const nx = d > 1e-5 ? dx / d : 0, nz = d > 1e-5 ? dz / d : 1;
    const v = coche.choque(qx, qz, nx, nz, pen, s.rebote, s.roce);
    if (v > 0.5) coche.impactos.push({ v, sonido: s.sonido, x: qx, z: qz });
    return true;
  }

  resolver(coche, _dt) {
    const puntos = [];
    for (const ci of coche.circulos) puntos.push({ lx: 0, lz: ci.lz, r: ci.r });
    if (!coche.moto && coche.m) {
      const hw = coche.m.ancho * 0.5 - 0.14;
      const hl = coche.m.largo * 0.5 - 0.14;
      const z0 = (coche.m.zCentro || 0) - coche.cdgZ;
      if (hw > 0.1 && hl > 0.2) {
        const rc = 0.16;
        puntos.push(
          { lx: -hw, lz: z0 + hl, r: rc },
          { lx: hw, lz: z0 + hl, r: rc },
          { lx: -hw, lz: z0 - hl, r: rc },
          { lx: hw, lz: z0 - hl, r: rc }
        );
      }
    }

    const vistosPoly = new Set();
    const vistosSeg = new Set();
    const vistosCirc = new Set();

    for (let iter = 0; iter < 3; iter++) {
      let huboChoque = false;
      const cs = Math.cos(coche.rumbo), sn = Math.sin(coche.rumbo);

      for (const ci of puntos) {
        let px = coche.x + ci.lx * cs + ci.lz * sn;
        let pz = coche.z - ci.lx * sn + ci.lz * cs;
        const r = ci.r;
        const i0 = Math.floor((px - r - 0.5) / CELDA), i1 = Math.floor((px + r + 0.5) / CELDA);
        const j0 = Math.floor((pz - r - 0.5) / CELDA), j1 = Math.floor((pz + r + 0.5) / CELDA);

        // 1) Polígonos sólidos de edificios e Iglesia
        if (this.poligonos.length) {
          vistosPoly.clear();
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const list = this.rejPoly.get(i + ',' + j);
            if (!list) continue;
            for (const pidx of list) {
              if (vistosPoly.has(pidx)) continue;
              vistosPoly.add(pidx);
              const poly = this.poligonos[pidx];
              if (px < poly.minX - r || px > poly.maxX + r || pz < poly.minZ - r || pz > poly.maxZ + r) continue;
              const dentro = puntoEnPoligono(px, pz, poly.pts);
              const { d2, qx, qz, e } = this._bordeMasCercano(poly, px, pz);
              if (!e) continue;
              if (dentro) {
                const d = Math.sqrt(d2);
                const pen = d + r + 0.04;
                const v = coche.choque(qx, qz, e.onx, e.onz, pen, 0.14, 0.22);
                if (v > 0.5) coche.impactos.push({ v, sonido: 'piedra', x: qx, z: qz });
                px = coche.x + ci.lx * cs + ci.lz * sn;
                pz = coche.z - ci.lx * sn + ci.lz * cs;
                huboChoque = true;
              } else if (d2 < r * r) {
                const d = Math.sqrt(d2);
                const pen = r - d;
                let nx = d > 1e-4 ? (px - qx) / d : e.onx;
                let nz = d > 1e-4 ? (pz - qz) / d : e.onz;
                if (nx * e.onx + nz * e.onz < -0.2) {
                  nx = e.onx; nz = e.onz;
                }
                const v = coche.choque(qx, qz, nx, nz, pen, 0.14, 0.22);
                if (v > 0.5) coche.impactos.push({ v, sonido: 'piedra', x: qx, z: qz });
                px = coche.x + ci.lx * cs + ci.lz * sn;
                pz = coche.z - ci.lx * sn + ci.lz * cs;
                huboChoque = true;
              }
            }
          }
        } else if (this.murosSueltos.length) {
          vistosSeg.clear();
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            for (const idx of this.rejMuro.get(i + ',' + j) || []) {
              if (vistosSeg.has(idx)) continue;
              vistosSeg.add(idx);
              if (this._resolverSegmento(coche, px, pz, r, this.murosSueltos[idx])) {
                px = coche.x + ci.lx * cs + ci.lz * sn;
                pz = coche.z - ci.lx * sn + ci.lz * cs;
                huboChoque = true;
              }
            }
          }
        }

        // 2) Vallas de desvío
        vistosSeg.clear();
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          for (const idx of this.rejValla.get(i + ',' + j) || []) {
            if (vistosSeg.has(idx)) continue;
            vistosSeg.add(idx);
            if (this._resolverSegmento(coche, px, pz, r, this.vallas[idx])) {
              px = coche.x + ci.lx * cs + ci.lz * sn;
              pz = coche.z - ci.lx * sn + ci.lz * cs;
              huboChoque = true;
            }
          }
        }

        // 3) Postes y troncos
        vistosCirc.clear();
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          for (const f of this.rejCirc.get(i + ',' + j) || []) {
            if (vistosCirc.has(f)) continue;
            vistosCirc.add(f);
            const dx = px - f.x, dz = pz - f.z, d = Math.hypot(dx, dz);
            const pen = r + f.r - d;
            if (pen <= 0) continue;
            const nx = d > 1e-5 ? dx / d : 1, nz = d > 1e-5 ? dz / d : 0;
            const v = coche.choque(px - nx * r, pz - nz * r, nx, nz, pen, f.rebote, f.roce);
            if (v > 0.5) coche.impactos.push({ v, sonido: f.sonido, x: px - nx * r, z: pz - nz * r });
            px = coche.x + ci.lx * cs + ci.lz * sn;
            pz = coche.z - ci.lx * sn + ci.lz * cs;
            huboChoque = true;
          }
        }
      }

      if (!huboChoque) break;
    }

    // 4) Invariante de seguridad duro: el centro del coche nunca puede quedar dentro de un edificio
    if (this.poligonos.length) {
      const rBase = Math.max(0.5, (coche.m ? coche.m.ancho : 1.6) * 0.48);
      const ci0 = Math.floor((coche.x - rBase - 1) / CELDA), ci1 = Math.floor((coche.x + rBase + 1) / CELDA);
      const cj0 = Math.floor((coche.z - rBase - 1) / CELDA), cj1 = Math.floor((coche.z + rBase + 1) / CELDA);
      vistosPoly.clear();
      for (let i = ci0; i <= ci1; i++) for (let j = cj0; j <= cj1; j++) {
        for (const pidx of this.rejPoly.get(i + ',' + j) || []) {
          if (vistosPoly.has(pidx)) continue;
          vistosPoly.add(pidx);
          const poly = this.poligonos[pidx];
          if (coche.x < poly.minX || coche.x > poly.maxX || coche.z < poly.minZ || coche.z > poly.maxZ) continue;
          if (!puntoEnPoligono(coche.x, coche.z, poly.pts)) continue;
          const { qx, qz, e } = this._bordeMasCercano(poly, coche.x, coche.z);
          if (!e) continue;
          coche.x = qx + e.onx * (rBase + 0.06);
          coche.z = qz + e.onz * (rBase + 0.06);
          const vn = coche.vx * e.onx + coche.vz * e.onz;
          if (vn < 0) {
            coche.vx -= vn * e.onx;
            coche.vz -= vn * e.onz;
          }
        }
      }
    }
  }
}
