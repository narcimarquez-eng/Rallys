// Colisiones del coche con las fachadas del Catastro de Moguer 3D, los desvíos
// vallados, los postes de los arcos de meta/controles y los árboles cercanos.
// Mantiene la misma API que juego/obstaculos.js (`resolver`, `cerca`, `construir`, `actualizarPueblos`).

const CELDA = 20;

export class ObstaculosMoguer {
  constructor(esc, pista) {
    this.esc = esc;
    this.pista = pista;
    this.datos = esc.datos;
    this.segmentos = []; // { ax, az, bx, bz, rebote, roce, sonido }
    this.circulos = [];  // { forma: 'c', x, z, r, rebote, roce, sonido }
    this.cajas = [];     // cajas orientadas de muros para `cerca()` (usada por Publico)
    this.rejSeg = new Map();
    this.rejCirc = new Map();
    this._construirBase();
  }

  _indexarSeg(seg, idx) {
    const x0 = Math.floor((Math.min(seg.ax, seg.bx) - 1) / CELDA);
    const x1 = Math.floor((Math.max(seg.ax, seg.bx) + 1) / CELDA);
    const z0 = Math.floor((Math.min(seg.az, seg.bz) - 1) / CELDA);
    const z1 = Math.floor((Math.max(seg.az, seg.bz) + 1) / CELDA);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = i + ',' + j;
      let l = this.rejSeg.get(k);
      if (!l) this.rejSeg.set(k, l = []);
      l.push(idx);
    }
  }

  _indexarCirc(c) {
    const i0 = Math.floor((c.x - c.r) / CELDA), i1 = Math.floor((c.x + c.r) / CELDA);
    const j0 = Math.floor((c.z - c.r) / CELDA), j1 = Math.floor((c.z + c.r) / CELDA);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i + ',' + j;
      let l = this.rejCirc.get(k);
      if (!l) this.rejCirc.set(k, l = []);
      l.push(c);
    }
  }

  _construirBase() {
    const D = this.datos;
    // 1) Muros de fachadas del Catastro + Iglesia
    for (const m of D.muros || []) {
      const [ax, az, bx, bz] = m;
      const seg = { ax, az, bx, bz, rebote: 0.14, roce: 0.22, sonido: 'piedra' };
      const idx = this.segmentos.length;
      this.segmentos.push(seg);
      this._indexarSeg(seg, idx);
      const cx = (ax + bx) * 0.5, cz = (az + bz) * 0.5;
      const L = Math.hypot(bx - ax, bz - az) || 0.5;
      const ang = Math.atan2(bz - az, bx - ax);
      this.cajas.push({
        forma: 'b', x: cx, z: cz, hx: L * 0.5, hz: 0.4,
        c: Math.cos(-ang), s: Math.sin(-ang), r: L * 0.5 + 0.5,
      });
    }

    // 2) Vallas de desvío en cruces secundarios (rebote suave tipo valla de madera)
    for (const dv of D.desvios || []) {
      const hw = (dv.ancho || 4.0) * 0.5;
      const c = Math.cos(dv.rot || 0), s = Math.sin(dv.rot || 0);
      const ax = dv.x - c * hw, az = dv.z + s * hw;
      const bx = dv.x + c * hw, bz = dv.z - s * hw;
      const seg = { ax, az, bx, bz, rebote: 0.22, roce: 0.2, sonido: 'madera' };
      const idx = this.segmentos.length;
      this.segmentos.push(seg);
      this._indexarSeg(seg, idx);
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

  construir() { return this.segmentos.length + this.circulos.length; }
  actualizarPueblos() { return 0; }
  get total() { return this.segmentos.length + this.circulos.length; }

  // Formas cercanas para `Publico` (evitar colocar espectadores dentro de edificios o postes)
  cerca(x, z, r) {
    const out = new Set();
    const i0 = Math.floor((x - r) / CELDA), i1 = Math.floor((x + r) / CELDA);
    const j0 = Math.floor((z - r) / CELDA), j1 = Math.floor((z + r) / CELDA);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i + ',' + j;
      for (const c of this.rejCirc.get(k) || []) out.add(c);
      for (const idx of this.rejSeg.get(k) || []) {
        const c = this.cajas[idx];
        if (c) out.add(c);
      }
    }
    return out;
  }

  resolver(coche, _dt) {
    const cs = Math.cos(coche.rumbo), sn = Math.sin(coche.rumbo);
    const vistosSeg = new Set();
    for (const ci of coche.circulos) {
      const px = coche.x + ci.lz * sn, pz = coche.z + ci.lz * cs, r = ci.r;
      const i0 = Math.floor((px - r - 1) / CELDA), i1 = Math.floor((px + r + 1) / CELDA);
      const j0 = Math.floor((pz - r - 1) / CELDA), j1 = Math.floor((pz + r + 1) / CELDA);

      // 1) Segmentos de muros y vallas
      vistosSeg.clear();
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const list = this.rejSeg.get(i + ',' + j);
        if (!list) continue;
        for (const idx of list) {
          if (vistosSeg.has(idx)) continue;
          vistosSeg.add(idx);
          const s = this.segmentos[idx];
          const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz;
          const u = l2 > 1e-8 ? Math.max(0, Math.min(1, ((px - s.ax) * vx + (pz - s.az) * vz) / l2)) : 0;
          const qx = s.ax + vx * u, qz = s.az + vz * u;
          const dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
          const pen = r - d;
          if (pen <= 0) continue;
          const nx = d > 1e-5 ? dx / d : 0, nz = d > 1e-5 ? dz / d : 1;
          const v = coche.choque(qx, qz, nx, nz, pen, s.rebote, s.roce);
          if (v > 0.5) coche.impactos.push({ v, sonido: s.sonido, x: qx, z: qz });
        }
      }

      // 2) Postes y troncos
      const vistosCirc = new Set();
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const list = this.rejCirc.get(i + ',' + j);
        if (!list) continue;
        for (const f of list) {
          if (vistosCirc.has(f)) continue;
          vistosCirc.add(f);
          const dx = px - f.x, dz = pz - f.z, d = Math.hypot(dx, dz);
          const pen = r + f.r - d;
          if (pen <= 0) continue;
          const nx = d > 1e-5 ? dx / d : 1, nz = d > 1e-5 ? dz / d : 0;
          const v = coche.choque(px - nx * r, pz - nz * r, nx, nz, pen, f.rebote, f.roce);
          if (v > 0.5) coche.impactos.push({ v, sonido: f.sonido, x: px - nx * r, z: pz - nz * r });
        }
      }
    }
  }
}
