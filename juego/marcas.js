// Marcas de las ruedas: una cinta por rueda que se pinta sobre el suelo y se borra poco a poco.
//  · Barro: rodadas hondas y oscuras. Hierba: la hierba aplastada (con lluvia, barro). Nieve: surcos grises.
//    Hielo: rayas blancas del hielo arañado. Tierra y arena: huellas suaves (más marcadas con lluvia).
//  · Asfalto y adoquín: goma negra solo al derrapar, patinar o bloquear (con lluvia no queda goma).
//  · Agua (vado y charcos): estela de espuma que dura un momento; al salir, las ruedas dejan huellas mojadas
//    unos metros.
// Todo va en una sola malla (un anillo de tramos que se reutilizan) con un sombreador que las difumina por los
// bordes, dibuja el dibujo del neumático y las desvanece con el tiempo.
import * as THREE from 'three';
import { SUPERFICIES } from './pista.js';

const MAX = 6000;   // tramos (4 vértices cada uno)
const PASO = 0.32;  // m entre puntos de la cinta

// Cada estilo: color, opacidad, duración (s), ancho (× el del neumático) y si lleva dibujo del neumático
const ESTILOS = {
  barro:   { color: '#2e2014', a: 0.85, vida: 150, ancho: 1.1, dibujo: 1 },
  hierba:  { color: '#24361a', a: 0.72, vida: 110, ancho: 1.05, dibujo: 0.5 },
  hierbaM: { color: '#33261a', a: 0.82, vida: 140, ancho: 1.1, dibujo: 0.8 },
  nieve:   { color: '#9aa8ba', a: 0.75, vida: 180, ancho: 1.05, dibujo: 1 },
  hielo:   { color: '#f3faff', a: 0.5, vida: 160, ancho: 0.9, dibujo: 0.2 },
  tierra:  { color: '#4a3826', a: 0.48, vida: 90, ancho: 1, dibujo: 0.8 },
  tierraM: { color: '#2f2216', a: 0.78, vida: 130, ancho: 1.05, dibujo: 1 },
  arena:   { color: '#8c7650', a: 0.5, vida: 100, ancho: 1.1, dibujo: 0.6 },
  grava:   { color: '#463c30', a: 0.4, vida: 70, ancho: 1, dibujo: 0.3 },
  goma:    { color: '#111111', a: 0.55, vida: 120, ancho: 0.95, dibujo: 0 },
  espuma:  { color: '#dbe8ee', a: 0.42, vida: 2.8, ancho: 1.9, dibujo: 0.75 },
  mojado:  { color: '#1d1d1f', a: 0.42, vida: 18, ancho: 0.95, dibujo: 0.7 }
};

export class Marcas {
  constructor(scene, pista) {
    this.pista = pista;
    const n = MAX * 4;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
    this.datos = new Float32Array(n * 4); // nacimiento, vida, opacidad, dibujo
    this.uv = new Float32Array(n * 2);    // a lo ancho (0–1), a lo largo (m)
    const idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    const g = this.geo = new THREE.BufferGeometry();
    const attr = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr(this.pos, 3)); g.setAttribute('color', attr(this.col, 3));
    g.setAttribute('aDatos', attr(this.datos, 4)); g.setAttribute('aUv', attr(this.uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, vertexColors: true, side: THREE.DoubleSide, // (la cinta puede quedar de espaldas según el sentido)
      polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTiempo: { value: 0 }, uLuz: { value: 1 } }]),
      vertexShader: `
        attribute vec4 aDatos; attribute vec2 aUv;
        varying vec3 vCol; varying vec4 vDatos; varying vec2 vUv;
        #include <fog_pars_vertex>
        void main() {
          vCol = color; vDatos = aDatos; vUv = aUv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uTiempo; uniform float uLuz;
        varying vec3 vCol; varying vec4 vDatos; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main() {
          if (vDatos.y <= 0.0) discard;
          float edad = uTiempo - vDatos.x;
          float a = vDatos.z * (1.0 - smoothstep(vDatos.y * 0.55, vDatos.y, edad));
          a *= smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          // dibujo del neumático: tacos en diagonal
          float tacos = step(0.45, fract(vUv.y * 5.5 + abs(vUv.x - 0.5) * 1.6));
          a *= mix(1.0, 0.55 + 0.45 * tacos, vDatos.w);
          if (a < 0.01) discard;
          gl_FragColor = vec4(vCol * uLuz, a);
          #include <fog_fragment>
        }`
    });
    this.malla = new THREE.Mesh(g, this.mat);
    this.malla.frustumCulled = false; this.malla.renderOrder = 1; this.malla.name = 'MarcasRuedas';
    scene.add(this.malla);
    this.sig = 0; this.t = 0; this.min = Infinity; this.max = -1;
    this.ruedas = new Map(); // estado de cada rueda (por objeto)
    this._c = new THREE.Color();
  }

  // 0 de noche … 1 de día (las marcas no se iluminan: así no brillan a oscuras)
  setLuz(l) { this.mat.uniforms.uLuz.value = l; }

  limpiar() {
    this.datos.fill(0); this.geo.attributes.aDatos.needsUpdate = true;
    this.ruedas.clear(); this.sig = 0;
  }

  // Estilo de la marca de una rueda (o null: no deja)
  estilo(w, est, lluvia) {
    if (!w.contacto) { est.mojada = Math.max(0, est.mojada - 0.02); return null; }
    if (w.agua > 0.04) { est.mojada = 1; return 'espuma'; }
    const s = w.sup, liso = s === 'asfalto' || s === 'piedra' || s === 'roca';
    if (liso) {
      if (!lluvia && (w.deslizando > 0.35 || w.patinando > 0.45)) return 'goma';
      if (est.mojada > 0.02) return 'mojado';
      return null;
    }
    if (s === 'barro') return 'barro';
    if (s === 'hierba') return lluvia > 0.3 ? 'hierbaM' : 'hierba';
    if (s === 'tierra') return lluvia > 0.3 ? 'tierraM' : 'tierra';
    if (s === 'nieve' || s === 'hielo' || s === 'arena' || s === 'grava') return s;
    return est.mojada > 0.02 ? 'mojado' : null;
  }

  // coche: el Coche de coche.js (se usan sus ruedas de la física); ancho: del neumático (m); moto: una rodada por eje
  actualizar(dt, coche, ancho, lluvia) {
    this.t += dt;
    this.mat.uniforms.uTiempo.value = this.t;
    const ruedas = coche.moto ? [coche.ruedas[0], coche.ruedas[2]] : coche.ruedas;
    for (const w of ruedas) {
      let est = this.ruedas.get(w);
      if (!est) this.ruedas.set(w, est = { x: 0, z: 0, y: 0, ok: false, mojada: 0, largo: 0, ex: 0, ez: 0 });
      // en la moto, la rodada va por el centro (las ruedas de la física van a los lados)
      const p = coche.moto ? coche.aMundo(0, w.lz) : { x: w.x, z: w.z };
      if (p.x === undefined) continue;
      const tipo = this.estilo(w, est, lluvia);
      const dx = p.x - est.x, dz = p.z - est.z, d = Math.hypot(dx, dz);
      if (!tipo) { est.ok = false; continue; }
      if (!est.ok || d > 3) { Object.assign(est, { x: p.x, z: p.z, ok: true, tipo }); est.y = this._altura(p.x, p.z, tipo); this._bordes(est, coche); continue; }
      if (d < PASO) continue;
      // huellas mojadas: se van secando con los metros
      if (tipo !== 'espuma') est.mojada = Math.max(0, est.mojada - d / 28);
      const E = ESTILOS[tipo];
      let a = E.a;
      if (tipo === 'goma') a *= Math.min(1, Math.max(w.deslizando, w.patinando));
      if (tipo === 'mojado') a *= est.mojada;
      if (tipo === 'hielo' || tipo === 'tierra' || tipo === 'grava' || tipo === 'arena') a *= 0.7 + 0.6 * Math.min(1, w.deslizando + w.patinando);
      const media = ancho * E.ancho / 2;
      const nx = -dz / d, nz = dx / d; // perpendicular al avance
      const y1 = this._altura(p.x, p.z, tipo);
      // si el tramo anterior era de otro estilo, se empieza la cinta aquí mismo (sin estirar el color)
      const i = this.sig; this.sig = (this.sig + 1) % MAX;
      const ax = est.ex || est.x - nx * media, az = est.ez || est.z - nz * media;
      const bx = est.ex2 || est.x + nx * media, bz = est.ez2 || est.z + nz * media;
      const cx = p.x - nx * media, cz = p.z - nz * media, ex = p.x + nx * media, ez = p.z + nz * media;
      const v0 = est.largo, v1 = est.largo + d;
      this._vertice(i * 4, ax, est.y, az, 0, v0);
      this._vertice(i * 4 + 1, bx, est.y, bz, 1, v0);
      this._vertice(i * 4 + 2, cx, y1, cz, 0, v1);
      this._vertice(i * 4 + 3, ex, y1, ez, 1, v1);
      this._c.set(E.color);
      for (let k = 0; k < 4; k++) {
        this.col.set([this._c.r, this._c.g, this._c.b], (i * 4 + k) * 3);
        this.datos.set([this.t, E.vida, a, E.dibujo], (i * 4 + k) * 4);
      }
      this.min = Math.min(this.min, i); this.max = Math.max(this.max, i);
      Object.assign(est, { x: p.x, z: p.z, y: y1, largo: v1 % 1000, ex: cx, ez: cz, ex2: ex, ez2: ez, tipo });
    }
    if (this.max >= 0) {
      const g = this.geo;
      for (const [nombre, k] of [['position', 3], ['color', 3], ['aDatos', 4], ['aUv', 2]]) {
        const at = g.attributes[nombre];
        // (sin borrar los tramos pendientes: puede llamarse varias veces antes de dibujar; three.js los junta y los borra al subirlos)
        at.addUpdateRange(this.min * 4 * k, (this.max - this.min + 1) * 4 * k); at.needsUpdate = true;
      }
      this.min = Infinity; this.max = -1;
    }
  }
  _bordes(est) { est.ex = est.ez = est.ex2 = est.ez2 = 0; est.largo = 0; }
  _vertice(j, x, y, z, u, v) { this.pos.set([x, y, z], j * 3); this.uv.set([u, v], j * 2); }
  // altura de la marca: sobre la calzada o el terreno; la espuma, sobre el agua (en los charcos, sobre su lámina)
  _altura(x, z, tipo) {
    const q = this.pista.consultar(x, z);
    if (tipo === 'espuma') return q.charco ? q.y + 0.075 : q.y + q.agua + 0.03;
    return q.y + 0.06; // (la cinta del camino de Mundos- queda a veces unos centímetros por encima de la física)
  }
}

// Ancho de las marcas según el coche (medidas de modelo-coche.js)
export function anchoNeumatico(m) {
  if (m.moto) return 0.14;
  return Math.max(0.2, Math.min(0.5, m.radio * 0.62));
}
export { ESTILOS, SUPERFICIES };
