// Pista de Rallys adaptada al circuito real de Moguer 3D (escenarios/moguer-circuito.json).
// Implementa la misma interfaz pública que juego/pista.js para que coche.js, camaras.js,
// marcas.js, tiempo.js, cronometro.js, publico.js y main.js funcionen sin cambios.

import { SUPERFICIES } from './pista.js';

const CELDA = 16;

// Firme del circuito -> clave de SUPERFICIES
const DE_FIRME = {
  asfalto: 'asfalto',
  losas: 'piedra',
  adoquin: 'piedra',
  tierra: 'tierra',
  grava: 'grava',
  arena: 'arena',
  barro: 'barro',
};

export class PistaMoguer {
  // esc: escenario sintético creado en main.js ({ datos, moguerBase, ... }); escena: EscenaMoguer
  constructor(esc, escena) {
    this.esc = esc;
    this.escena = escena;
    this.datos = esc.datos;
    this.E = {
      alturaEn: (_e, x, z) => escena.cotaGlobal(x, z),
      esRio: () => false,
      dentro: () => true,
    };
    this.mar = -Infinity;
    this.rango = { min: 0, max: 100 };
    this.caminos = [this._prepararCamino()];
    this.rios = [];
    this.lagos = [];
    this.pueblos = [];
    this.presas = [];
    this.lluvia = 0;
    this.charcos = [];
    this._celdasCharcos = new Map();
  }

  _rejilla(mu) {
    const celdas = new Map();
    for (let k = 0; k + 1 < mu.length; k++) {
      const a = mu[k], b = mu[k + 1];
      const x0 = Math.floor(Math.min(a.x, b.x) / CELDA), x1 = Math.floor(Math.max(a.x, b.x) / CELDA);
      const z0 = Math.floor(Math.min(a.z, b.z) / CELDA), z1 = Math.floor(Math.max(a.z, b.z) / CELDA);
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const key = i + ',' + j;
        let l = celdas.get(key);
        if (!l) celdas.set(key, l = []);
        l.push(k);
      }
    }
    return celdas;
  }

  _prepararCamino() {
    const D = this.datos;
    const eje = D.eje;
    const tramos = D.tramos || [];
    const n = eje.length;
    const cerrado = D.cerrado !== false;

    // Muestreo fino (~1.5 m) conservando distancia acumulada, ancho, calle, firme y altura de referencia
    const mu = [];
    let dAcc = 0;
    const limite = cerrado ? n : n - 1;
    for (let i = 0; i < limite; i++) {
      const a = eje[i], b = eje[(i + 1) % n];
      const t = tramos[Math.min(i, tramos.length - 1)] || {};
      const dx = b[0] - a[0], dz = b[1] - a[1], dy = b[2] - a[2];
      const L = Math.hypot(dx, dz) || 1e-4;
      const pasos = Math.max(1, Math.round(L / 1.5));
      for (let s = 0; s < pasos; s++) {
        const u = s / pasos;
        mu.push({
          x: a[0] + dx * u,
          z: a[1] + dz * u,
          y: a[2] + dy * u,
          d: dAcc + L * u,
          ancho: t.ancho || 7,
          calle: t.calle || 'Moguer',
          firme: t.firme || 'asfalto',
          sup: DE_FIRME[t.firme] || 'asfalto',
        });
      }
      dAcc += L;
    }
    const ultimo = cerrado ? eje[0] : eje[n - 1];
    const tFin = tramos[cerrado ? 0 : Math.max(0, tramos.length - 1)] || {};
    mu.push({
      x: ultimo[0], z: ultimo[1], y: ultimo[2], d: dAcc,
      ancho: tFin.ancho || 7, calle: tFin.calle || 'Moguer',
      firme: tFin.firme || 'asfalto', sup: DE_FIRME[tFin.firme] || 'asfalto',
    });

    const c = this.esc.caminos && this.esc.caminos[0] ? this.esc.caminos[0] : { id: 'moguer', ancho: 7, cerrado, barreras: [] };
    return {
      c,
      mu,
      total: dAcc,
      celdas: this._rejilla(mu),
      puentes: [],
      cerrado,
      ultimo: 0,
    };
  }

  proyectar(p, x, z, radio) {
    radio = radio || 14;
    const i0 = Math.floor((x - radio) / CELDA), i1 = Math.floor((x + radio) / CELDA);
    const j0 = Math.floor((z - radio) / CELDA), j1 = Math.floor((z + radio) / CELDA);
    let best = null;
    const vistos = new Set();
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = p.celdas.get(i + ',' + j);
      if (!l) continue;
      for (const k of l) {
        if (vistos.has(k)) continue;
        vistos.add(k);
        const a = p.mu[k], b = p.mu[k + 1];
        const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
        const px = a.x + dx * t, pz = a.z + dz * t;
        const dist = Math.hypot(x - px, z - pz);
        if (!best || dist < best.dist) {
          const ll = Math.sqrt(l2);
          best = {
            d: a.d + (b.d - a.d) * t,
            dist,
            lado: (dx * (z - a.z) - dz * (x - a.x)) > 0 ? 1 : -1,
            k, t,
            x: px, z: pz,
            dx: dx / ll, dz: dz / ll,
            yEje: a.y + (b.y - a.y) * t,
            ancho: a.ancho,
            calle: a.calle,
            firme: a.firme,
            sup: a.sup,
          };
        }
      }
    }
    return best;
  }

  puntoEn(p, d) {
    const mu = p.mu, n = mu.length;
    if (p.cerrado) d = ((d % p.total) + p.total) % p.total;
    else d = Math.max(0, Math.min(p.total, d));
    let a = 0, b = n - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (mu[m].d < d) a = m;
      else b = m;
    }
    const t = (d - mu[a].d) / Math.max(1e-6, mu[b].d - mu[a].d);
    const x = mu[a].x + (mu[b].x - mu[a].x) * t;
    const z = mu[a].z + (mu[b].z - mu[a].z) * t;
    const l = Math.hypot(mu[b].x - mu[a].x, mu[b].z - mu[a].z) || 1;
    return { x, z, dx: (mu[b].x - mu[a].x) / l, dz: (mu[b].z - mu[a].z) / l, d };
  }

  masCercano(x, z) {
    const p = this.caminos[0];
    if (!p) return null;
    let pr = this.proyectar(p, x, z, 40);
    if (!pr) pr = this._proyectarTodo(p, x, z);
    return pr ? { p, pr } : null;
  }

  _proyectarTodo(p, x, z) {
    let best = null;
    for (let k = 0; k + 1 < p.mu.length; k++) {
      const a = p.mu[k], b = p.mu[k + 1];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const px = a.x + dx * t, pz = a.z + dz * t, dist = Math.hypot(x - px, z - pz);
      if (!best || dist < best.dist) {
        const ll = Math.sqrt(l2);
        best = {
          d: a.d + (b.d - a.d) * t, dist,
          lado: (dx * (z - a.z) - dz * (x - a.x)) > 0 ? 1 : -1,
          k, t, x: px, z: pz, dx: dx / ll, dz: dz / ll,
          yEje: a.y + (b.y - a.y) * t, ancho: a.ancho, calle: a.calle, firme: a.firme, sup: a.sup,
        };
      }
    }
    return best;
  }

  calleEn(x, z) {
    const p = this.caminos[0];
    if (!p) return '';
    const pr = this.proyectar(p, x, z, 18);
    return pr && pr.dist <= pr.ancho * 0.5 + 3.5 ? pr.calle : '';
  }

  consultar(x, z) {
    const p = this.caminos[0];
    const pr = p ? this.proyectar(p, x, z, 16) : null;
    const enCalzada = !!(pr && pr.dist <= pr.ancho * 0.5 + 0.8);
    const esAndalucia = !!(enCalzada && pr.firme === 'losas');

    const sueloBase = this.escena.cotaEn(x, z, enCalzada, esAndalucia);
    let y = sueloBase != null ? sueloBase : (pr ? pr.yEje : this.escena.cotaGlobal(x, z));
    const camino = enCalzada ? Object.assign({}, pr, { p }) : null;
    let tipo = camino ? camino.sup : (pr && pr.dist <= pr.ancho * 0.5 + 2.4 ? 'grava' : 'hierba');
    let agua = 0;

    // Charcos deterministas con lluvia
    let charco = null;
    if (this.charcos.length && camino) {
      const l = this._celdasCharcos.get(Math.floor(x / CELDA) + ',' + Math.floor(z / CELDA));
      if (l) for (const c of l) {
        const dx = x - c.x, dz = z - c.z;
        const a = (dx * c.dx + dz * c.dz) / c.rl, b = (dz * c.dx - dx * c.dz) / c.rt, r2 = a * a + b * b;
        if (r2 >= 1) continue;
        const h = c.hondo * Math.min(1, (1 - r2) * 2.5);
        if (h > agua) { agua = h; charco = c; }
      }
      if (charco && agua > 0.025) tipo = 'charco';
    }

    return { y, suelo: y, tipo, agua, camino, puente: null, pueblo: null, charco };
  }

  ponerLluvia(lluvia) {
    this.lluvia = Math.max(0, Math.min(1, lluvia || 0));
    this.charcos = [];
    this._celdasCharcos = new Map();
    if (!this.lluvia) return;
    let a = 1973;
    const azar = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const sep = 105 - 45 * this.lluvia;
    for (const p of this.caminos) {
      for (let d = 55 + azar() * sep; d < p.total - 30; d += sep * (0.6 + azar() * 0.9)) {
        const q = this.puntoEn(p, d);
        const pr = this.proyectar(p, q.x, q.z, 8);
        const ancho = pr ? pr.ancho : 6.5;
        const rt = 0.8 + azar() * 1.1 * (0.6 + 0.4 * this.lluvia);
        const rl = rt * (1.3 + azar() * 1.1);
        const lat = (azar() * 2 - 1) * Math.max(0, ancho / 2 - rt * 0.7 - 0.5);
        const x = q.x - q.dz * lat, z = q.z + q.dx * lat;
        const c = this.consultar(x, z);
        if (!c.camino) continue;
        const ya = this.consultar(x + q.dx * 3, z + q.dz * 3).y;
        const yb = this.consultar(x - q.dx * 3, z - q.dz * 3).y;
        if (Math.abs(ya - yb) / 6 > 0.07) continue;
        this.charcos.push({ x, z, dx: q.dx, dz: q.dz, rl, rt, y: c.y, hondo: 0.06 + azar() * 0.065 * (0.5 + this.lluvia), tipo: c.tipo });
      }
    }
    for (const c of this.charcos) {
      const r = c.rl;
      for (let i = Math.floor((c.x - r) / CELDA); i <= Math.floor((c.x + r) / CELDA); i++) {
        for (let j = Math.floor((c.z - r) / CELDA); j <= Math.floor((c.z + r) / CELDA); j++) {
          const k = i + ',' + j;
          let l = this._celdasCharcos.get(k);
          if (!l) this._celdasCharcos.set(k, l = []);
          l.push(c);
        }
      }
    }
  }
}

export { SUPERFICIES };
