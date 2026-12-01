// Hierba, trigo, flores, hierba alta y bambú alrededor de la cámara, con los atlas de js/pradera-atlas.js.
// Qué crece en cada sitio lo decide Escenario.vegetacionEn (pintado a mano o automático sobre suelos de hierba).
// El suelo se reparte en teselas de 16 m; cada tesela se calcula una vez (cerca: matas cada ~0,9 m con la
// geometría de 3 planos; lejos: matas grandes cada ~2,2 m con la de 2 planos) y se guarda. Al moverse la cámara
// solo se juntan las teselas que tocan. Los bordes se funden con la distancia en el propio shader.
import * as THREE from 'three';

const E = window.Escenario;
const L = window.PraderaAtlasLib;
const TIPOS = ['hierba', 'trigo', 'flores', 'hierbaAlta', 'bambu', 'juncos'];
const TESELA = 16;
// Cuánto se inclina cada tipo (1 = lo normal)
const INCLINACION = { hierba: 1, flores: 0.8, hierbaAlta: 1.25, trigo: 0.3, bambu: 0.25, juncos: 0.42 };

// Radios (m): cerca = matas detalladas, lejos = fin de la pradera
export const RADIOS_PRADERA = {
  baja: { cerca: 26, lejos: 85, paso: 1.15, pasoLejos: 3.0 },
  media: { cerca: 45, lejos: 140, paso: 0.9, pasoLejos: 2.6 },
  alta: { cerca: 65, lejos: 210, paso: 0.85, pasoLejos: 2.5 }
};
// Color según el suelo donde crece (hierba seca más amarilla, musgo más oscuro…)
const TINTE_SUELO = { 1: [1, 1, 1], 2: [1.18, 1.03, 0.6], 10: [0.78, 0.94, 0.74], 3: [1.05, 0.96, 0.78], 5: [1.12, 1.02, 0.72], 8: [0.86, 0.86, 0.7], 6: [1.05, 1.08, 1.1] };

function hash(ix, iz, k) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(k + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Pradera {
  // opts: { renderer, calidad, sombras }
  constructor(opts) {
    this.o = opts;
    this.r = RADIOS_PRADERA[opts.calidad] || RADIOS_PRADERA.media;
    this.sombras = opts.sombras != null ? !!opts.sombras : (opts.calidad !== 'baja');
    this.grupo = new THREE.Group(); this.grupo.name = 'pradera';
    this.u = { uTime: { value: 0 }, uHeroXZ: { value: new THREE.Vector2() } };
    this.cache = new Map();     // 'tx,tz,nivel' → { tipo: { m: Float32Array, c: Float32Array, col: Float32Array, n } }
    this.capas = null;
    this.centro = null;
    this.visible = true;
  }
  _crearCapas() {
    if (!L) { console.warn('Falta PraderaAtlasLib (js/pradera-atlas.js)'); return; }
    const r = this.r, rend = this.o.renderer;
    const capCerca = Math.ceil(Math.PI * (r.cerca + TESELA * 1.5) ** 2 / (r.paso * r.paso));
    const capLejos = Math.ceil(Math.PI * (r.lejos + TESELA * 1.5) ** 2 / (r.pasoLejos * r.pasoLejos));
    this.capas = {};
    for (const tipo of TIPOS) {
      const cerca = L.crearCapaPradera(THREE, tipo, capCerca, this.u, rend, { fadeStart: r.cerca - 9, fadeEnd: r.cerca, castShadow: this.sombras });
      const lejos = L.crearCapaPradera(THREE, tipo, capLejos, this.u, rend, { esLejana: true, castShadow: false, texCompartida: cerca.userData.atlasTex, fadeInStart: r.cerca - 9, fadeInEnd: r.cerca - 1, fadeStart: r.lejos - 30, fadeEnd: r.lejos });
      for (const m of [cerca, lejos]) { m.visible = true; m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.grupo.add(m); }
      this.capas[tipo] = { cerca, lejos };
    }
  }
  setSombras(v) {
    this.sombras = !!v;
    if (!this.capas) return;
    for (const tipo of TIPOS) {
      const c = this.capas[tipo] && this.capas[tipo].cerca;
      if (c) c.castShadow = this.sombras;
    }
  }

  // Escenario y escena (para la altura, los caminos y las áreas que no llevan hierba)
  usar(esc, escena) { this.esc = esc; this.escena = escena; this.invalidar(); }
  // Vuelve a calcular todo, o solo las teselas de una región de la rejilla del terreno
  invalidar(reg) {
    if (!reg || !this.esc) { this.cache.clear(); this.centro = null; return; }
    const p = E.paso(this.esc), m = this.esc.terreno.tam / 2;
    const x0 = Math.floor((-m + reg.i0 * p) / TESELA) - 1, x1 = Math.floor((-m + reg.i1 * p) / TESELA) + 1;
    const z0 = Math.floor((-m + reg.j0 * p) / TESELA) - 1, z1 = Math.floor((-m + reg.j1 * p) / TESELA) + 1;
    for (const k of Array.from(this.cache.keys())) { const [tx, tz] = k.split(',').map(Number); if (tx >= x0 && tx <= x1 && tz >= z0 && tz <= z1) this.cache.delete(k); }
    this.centro = null;
  }
  setVisible(v) { this.visible = v; this.grupo.visible = v; }

  // ¿Hay algo encima que impida la hierba? Caminos y plazas de los pueblos (los juncos sí toleran orillas de ríos y lagos).
  _libre(x, z, esJuncos) {
    if (this.escena) {
      for (const c of this.escena.muestrasCaminos()) {
        if (esJuncos && c.esRio) continue;
        if (c.cerca(x, z)) return false;
      }
    }
    for (const a of this._areas) {
      if (esJuncos && a.esLago) {
        if (Math.hypot(a.x - x, a.z - z) < a.r * 0.84) return false;
      } else if (Math.hypot(a.x - x, a.z - z) < a.r) {
        return false;
      }
    }
    return true;
  }

  // Juncos y espadañas automáticos en orillas de ríos, lagos y márgenes someros de agua
  _orillaJuncos(x, z, y) {
    const esc = this.esc;
    if (!(esc.terreno.hierbaAuto > 0)) return null;
    const baseAuto = Math.min(1, 0.45 + esc.terreno.hierbaAuto * 0.65);
    const macizo = this._N ? this._N.ruido(x / 5.4 + 31.2, z / 5.4 - 19.7) * 0.5 + 0.5 : 0.65;
    let mejor = 0, enAgua = false;

    // 1) Orillas de ríos (riachuelos): racimos naturales a ambos lados, entrando ligeramente en la lámina somera
    if (this.escena && this.escena.muestrasCaminos) {
      for (const c of this.escena.muestrasCaminos()) {
        if (!c.esRio || !c.infoRio) continue;
        const info = c.infoRio(x, z);
        if (!info || info.borde > 2.7 || info.d < info.ancho * 0.28) continue;
        const dy = y - info.nivel;
        if (dy < -0.32 || dy > 0.85) continue;
        // Densidad máxima justo junto a la línea de agua (dy ~ -0.10..+0.35) y en la franja de orilla
        const wAlt = dy < 0 ? Math.max(0, 1 + dy / 0.32) : Math.max(0, 1 - dy / 0.85);
        const wBorde = info.borde < 0 ? Math.max(0.25, (info.d - info.ancho * 0.28) / Math.max(0.4, info.ancho * 0.22)) : Math.max(0, 1 - info.borde / 2.7);
        const w = wAlt * wBorde * (0.35 + macizo * 0.95) * baseAuto;
        if (w > mejor) { mejor = w; enAgua = dy < 0.03; }
      }
    }

    // 2) Orillas de lagos colocados como elemento
    for (const l of this._lagos) {
      const dist = Math.hypot(x - l.x, z - l.z);
      if (dist < l.r * 0.72 || dist > l.r * 1.18) continue;
      const dy = y - l.nivel;
      if (dy < -0.30 || dy > 0.65) continue;
      const wRad = dist < l.r ? (dist - l.r * 0.72) / (l.r * 0.28) : 1 - (dist - l.r) / (l.r * 0.18);
      const wAlt = dy < 0 ? Math.max(0, 1 + dy / 0.30) : Math.max(0, 1 - dy / 0.65);
      const w = wRad * wAlt * (0.28 + macizo * 0.95) * baseAuto;
      if (w > mejor) { mejor = w; enAgua = dy < 0.03; }
    }

    // 3) Humedales y ensenadas en el borde del agua global (solo en parches orgánicos para no tapar todas las playas)
    const ag = esc.terreno.agua;
    const bio = esc.terreno.bioma;
    if (ag && ag.activa && bio !== 'desierto' && bio !== 'volcanico' && bio !== 'nieve') {
      const dy = y - ag.nivel;
      if (dy >= -0.24 && dy <= 0.48) {
        const humedal = this._N ? this._N.fbm(x / 24 - 5.3, z / 24 + 13.7, 2) : 0;
        if (humedal > 0.06) {
          const wAlt = dy < 0 ? Math.max(0, 1 + dy / 0.24) : Math.max(0, 1 - dy / 0.48);
          const w = wAlt * Math.min(1, (humedal - 0.06) * 2.4) * (0.3 + macizo * 0.85) * baseAuto;
          if (w > mejor) { mejor = w; enAgua = dy < 0.03; }
        }
      }
    }

    return mejor > 0.16 ? { tipo: 'juncos', d: Math.min(1, mejor), suelo: 8, enAgua } : null;
  }

  // Bosque (con su sotobosque) en (x, z): { el, t (0 centro … 1 borde), dentro (0–1, para la sombra) }
  _bosqueEn(x, z) {
    for (const b of this._bosques) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < b.r * 1.08) return { el: b.el, t: d / b.r, dentro: Math.max(0, Math.min(1, (1.0 - d / b.r) / 0.25)) };
    }
    return null;
  }
  // Qué crece bajo los árboles según el sotobosque del bosque
  _sotobosque(bq, veg, x, z, ix, iz) {
    const p = bq.el.props, modo = p.sotobosque || 'natural', dens = p.densidadSoto == null ? 0.6 : p.densidadSoto;
    if (modo === 'prado') return veg;
    if (modo === 'nada') return bq.t > 0.95 ? veg : null;
    const agua = (this.esc.terreno.agua && this.esc.terreno.agua.activa) ? this.esc.terreno.agua.nivel : -Infinity;
    if (!veg && E.alturaEn(this.esc, x, z) < agua + 0.4) return null;
    const suelo = veg ? veg.suelo : 1;
    if (bq.t > 1) return veg; // fuera, pero cerca: el prado sigue
    if (modo === 'natural') {
      // orla de hierba alta en el borde; dentro, hierba de sombra con alguna flor suelta
      if (bq.t > 0.78) return { tipo: hash(ix, iz, 9) < 0.55 ? 'hierbaAlta' : 'hierba', d: Math.min(1, dens * 1.2), suelo };
      return { tipo: hash(ix, iz, 9) < 0.04 ? 'flores' : 'hierba', d: dens * (0.55 + 0.45 * bq.t), suelo };
    }
    return { tipo: modo, d: dens, suelo };
  }
  // Distancia (m) al borde del camino más cercano (o mucho si no hay ninguno cerca)
  _bordeCamino(x, z) {
    if (!this.escena || !this.escena.muestrasCaminos) return 99;
    let d = 99;
    for (const c of this.escena.muestrasCaminos()) if (!c.esRio && c.borde) d = Math.min(d, c.borde(x, z));
    return d;
  }
  // 0–1: cerca de lagos y del nivel del mar/río, la hierba crece más
  _humedad(x, z, y) {
    let h = 0;
    for (const l of this._lagos) { const d = Math.hypot(x - l.x, z - l.z) / l.r; if (d < 1.6) h = Math.max(h, Math.min(1, (1.6 - d) / 0.6)); }
    const agua = (this.esc.terreno.agua && this.esc.terreno.agua.activa) ? this.esc.terreno.agua.nivel : null;
    if (agua != null && y - agua < 3) h = Math.max(h, 1 - Math.max(0, y - agua) / 3);
    return h;
  }

  _tesela(tx, tz, lejos) {
    const clave = tx + ',' + tz + ',' + (lejos ? 1 : 0);
    let t = this.cache.get(clave);
    if (t) return t;
    // Presupuesto por fotograma: lo que no da tiempo se calcula en los siguientes (primero lo más cercano)
    if (performance.now() > this._limite) { this._pendiente = true; return null; }
    const esc = this.esc, pasoC = lejos ? this.r.pasoLejos : this.r.paso;
    const n = Math.ceil(TESELA / pasoC), pasoR = TESELA / n;
    const listas = {};
    const q = new THREE.Quaternion(), qi = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), m4 = new THREE.Matrix4(), eje = new THREE.Vector3(0, 1, 0);
    const vegArr = esc.terreno.vegetacion, resT = esc.terreno.res;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const ix = tx * n + a, iz = tz * n + b;
      const r1 = hash(ix, iz, lejos ? 7 : 1), r2 = hash(ix, iz, 2), r3 = hash(ix, iz, 3), r4 = hash(ix, iz, 4);
      const x = (ix + r1) * pasoR, z = (iz + hash(ix, iz, 5)) * pasoR;
      const yTerreno = E.alturaEn(esc, x, z);
      let veg = E.vegetacionEn(esc, x, z);
      // Si el usuario no borró a mano ni pintó otro tipo, comprobar orillas de ríos/lagos para juncos automáticos
      if (!veg || !veg.pintado) {
        let borrado = false;
        if (vegArr && E.dentro(esc, x, z)) {
          const g = E.aRejilla(esc, x, z);
          const gi = Math.max(0, Math.min(resT - 1, Math.round(g.gi)));
          const gj = Math.max(0, Math.min(resT - 1, Math.round(g.gj)));
          borrado = vegArr[gj * resT + gi] === E.VEG_NADA;
        }
        if (!borrado) {
          const junc = this._orillaJuncos(x, z, yTerreno);
          if (junc) veg = junc;
        }
      }
      // Bosques: el sotobosque manda sobre la hierba automática (lo pintado a mano y los juncos de ribera se respetan)
      let sombra = 0;
      const bq = (!veg || (!veg.pintado && veg.tipo !== 'juncos')) && this._bosqueEn(x, z);
      if (bq) {
        veg = this._sotobosque(bq, veg, x, z, ix, iz);
        sombra = bq.dentro;
      }
      if (!veg) continue;
      const esJuncos = veg.tipo === 'juncos';
      // corros: la densidad varía en manchas de unos 5 m (matas juntas y claros con tierra a la vista)
      const corro = this._N ? this._N.ruido(x / 5.5 + 11, z / 5.5 - 7) * 0.5 + 0.5 : 0.5;
      if (r2 > veg.d * (esJuncos ? (0.65 + corro * 0.75) : (0.55 + corro * 0.9))) continue;
      if (!this._libre(x, z, esJuncos)) continue;
      // las flores y el trigo llevan algo de hierba entre medias; la hierba, alguna flor suelta
      let tipo = veg.tipo;
      if (tipo === 'flores' && r3 < 0.4) tipo = 'hierba';
      else if (tipo === 'hierba' && r3 < 0.03) tipo = 'flores';
      else if (tipo === 'trigo' && r3 < 0.08) tipo = 'hierba';
      const y = yTerreno - (esJuncos && veg.enAgua ? 0.07 : 0.03);
      // Tamaño por zonas (corros de hierba alta y claros de hierba corta) + algo de cada mata
      const N = this._N, zona = N ? N.fbm(x / 16, z / 16, 2) : 0;
      let tam = Math.max(0.45, 1 + zona * 0.6) * (0.86 + r4 * 0.28);
      if (esJuncos) {
        tam = (0.78 + r4 * 0.46) * (0.88 + Math.max(-0.2, zona) * 0.32);
      } else {
        const borde = this._bordeCamino(x, z);             // junto a los caminos, hierba corta y pisada
        if (borde < 4) tam *= 0.55 + 0.45 * Math.max(0, borde) / 4;
        tam *= 1 + this._humedad(x, z, y) * 0.3;            // junto al agua, más alta
      }
      if (tipo === 'flores') tam *= r1 > 0.93 ? 1.55 : 0.7 + r4 * 0.55; // matas sueltas pequeñas y alguna grande
      if (sombra > 0 && tipo === 'hierba') tam *= 1 + sombra * 0.15;   // en la sombra, más larga
      const alto = tam * (esJuncos ? (0.86 + r2 * 0.34) : (0.85 + r2 * 0.3) * (tipo === 'trigo' ? 1 : 1 + zona * 0.12));
      // Inclinación: 5–15° al azar, más la ladera (hacia abajo) y el viento dominante; el trigo, juncos y bambú más erguidos
      const incl = INCLINACION[tipo] != null ? INCLINACION[tipo] : 1;
      const hx = E.alturaEn(esc, x + 0.8, z) - E.alturaEn(esc, x - 0.8, z), hz = E.alturaEn(esc, x, z + 0.8) - E.alturaEn(esc, x, z - 0.8);
      const aAzar = r3 * 7.7 + r4 * 3.1, gAzar = (5 + hash(ix, iz, 8) * 10) * Math.PI / 180;
      let lx = Math.cos(aAzar) * gAzar - hx * 0.18 + this._viento.x * 0.07;
      let lz = Math.sin(aAzar) * gAzar - hz * 0.18 + this._viento.z * 0.07;
      let g = Math.hypot(lx, lz) * incl;
      const gMax = 0.3; // nunca más de ~17°: tumbadas se ve que son tarjetas planas
      if (g > gMax) g = gMax;
      q.setFromAxisAngle(eje, r3 * Math.PI * 2 + r1 * 3);
      if (g > 0.001) { const l = Math.hypot(lx, lz); qi.setFromAxisAngle(v.set(lz / l, 0, -lx / l), g); q.premultiply(qi); }
      m4.compose(v.set(x, y, z), q, s.set(tam, alto, tam));
      const l = listas[tipo] || (listas[tipo] = { m: [], c: [], col: [] });
      for (const e of m4.elements) l.m.push(e);
      const celda = Math.floor(hash(ix, iz, 6) * 4);
      l.c.push(celda & 1, celda < 2 ? 1 : 0);
      const ti = (tipo === 'hierba' || tipo === 'hierbaAlta')
        ? (TINTE_SUELO[veg.suelo] || TINTE_SUELO[1])
        : (esJuncos ? (veg.enAgua ? [0.88, 0.96, 0.90] : [0.98, 0.98, 0.88]) : [1, 1, 1]);
      const bri = (0.9 + r1 * 0.2) * (1 - sombra * 0.28) * (1 + zona * 0.06);
      l.col.push(ti[0] * bri, ti[1] * bri, ti[2] * bri * (1 + sombra * 0.05));
    }
    t = {};
    for (const [tipo, l] of Object.entries(listas)) t[tipo] = { m: new Float32Array(l.m), c: new Float32Array(l.c), col: new Float32Array(l.col), n: l.c.length / 2 };
    this.cache.set(clave, t);
    if (this.cache.size > 1500) { const k = this.cache.keys().next().value; this.cache.delete(k); }
    return t;
  }

  _juntar(cx, cz) {
    if (!this.capas) this._crearCapas();
    if (!this.capas) return;
    // bosques con su sotobosque y lagos (humedad y juncos de orilla); si cambian, se rehace todo lo calculado
    this._bosques = this.esc.elementos.filter(e => e.tipo === 'bosque').map(e => ({ el: e, x: e.x, z: e.z, r: e.props.radio }));
    this._lagos = this.esc.elementos.filter(e => e.tipo === 'lago').map(e => ({
      x: e.x, z: e.z, r: e.props.radio,
      nivel: E.alturaEn(this.esc, e.x, e.z) + ((e.props && e.props.nivel) || 0) + 0.05
    }));
    const firma = this._bosques.map(b => [b.x, b.z, b.r, b.el.props.sotobosque, b.el.props.densidadSoto].join()).join('|') + '#' + this._lagos.map(l => [l.x, l.z, l.r, l.nivel.toFixed(2)].join()).join('|');
    if (firma !== this._firma) { this._firma = firma; this.cache.clear(); }
    const sem = (this.esc.terreno.gen && this.esc.terreno.gen.semilla) || 1;
    if (!this._N || this._N.sem !== sem) { this._N = E.crearRuido(sem * 7 + 101); this._N.sem = sem; const a = this._N.ruido(3.3, 7.7) * Math.PI * 2; this._viento = { x: Math.cos(a), z: Math.sin(a) }; }
    this._areas = this.esc.elementos.filter(e => e.tipo === 'pueblo').map(e => ({ x: e.x, z: e.z, r: e.props.radio * 0.3 }))
      .concat(this._lagos.map(l => ({ x: l.x, z: l.z, r: l.r * 0.85, esLago: true })));
    const cuenta = {};
    for (const tipo of TIPOS) cuenta[tipo] = { cerca: 0, lejos: 0 };
    const r = this.r, tMax = Math.ceil(r.lejos / TESELA) + 1;
    const tcx = Math.floor(cx / TESELA), tcz = Math.floor(cz / TESELA);
    const m = this.esc.terreno.tam / 2;
    this._limite = performance.now() + 4;
    this._pendiente = false;
    const orden = [];
    for (let a = -tMax; a <= tMax; a++) for (let b = -tMax; b <= tMax; b++) orden.push([a, b, a * a + b * b]);
    orden.sort((p, q) => p[2] - q[2]);
    for (const [a, b] of orden) {
      const tx = tcx + a, tz = tcz + b;
      const x0 = tx * TESELA, z0 = tz * TESELA;
      if (x0 > m || z0 > m || x0 + TESELA < -m || z0 + TESELA < -m) continue;
      // distancia mínima y máxima de la tesela a la cámara
      const dx = Math.max(x0 - cx, 0, cx - x0 - TESELA), dz = Math.max(z0 - cz, 0, cz - z0 - TESELA);
      const dMin = Math.hypot(dx, dz);
      const dMax = Math.hypot(Math.max(Math.abs(x0 - cx), Math.abs(x0 + TESELA - cx)), Math.max(Math.abs(z0 - cz), Math.abs(z0 + TESELA - cz)));
      if (dMin > r.lejos) continue;
      const niveles = [];
      if (dMin < r.cerca) niveles.push(false);
      if (dMax > r.cerca - 9) niveles.push(true);
      for (const lejos of niveles) {
        const t = this._tesela(tx, tz, lejos);
        if (!t) continue;
        for (const [tipo, d] of Object.entries(t)) {
          const capa = this.capas[tipo][lejos ? 'lejos' : 'cerca'], k = lejos ? 'lejos' : 'cerca';
          const i0 = cuenta[tipo][k], libre = capa.instanceMatrix.count - i0;
          const nn = Math.min(d.n, libre);
          if (nn <= 0) continue;
          capa.instanceMatrix.array.set(nn === d.n ? d.m : d.m.subarray(0, nn * 16), i0 * 16);
          capa.instanceColor.array.set(nn === d.n ? d.col : d.col.subarray(0, nn * 3), i0 * 3);
          capa.geometry.attributes.aCell.array.set(nn === d.n ? d.c : d.c.subarray(0, nn * 2), i0 * 2);
          cuenta[tipo][k] += nn;
        }
      }
    }
    for (const tipo of TIPOS) for (const k of ['cerca', 'lejos']) {
      const capa = this.capas[tipo][k];
      const n = capa.count = cuenta[tipo][k];
      // solo se sube a la GPU la parte usada de cada búfer
      for (const [a, ancho] of [[capa.instanceMatrix, 16], [capa.instanceColor, 3], [capa.geometry.attributes.aCell, 2]]) {
        a.clearUpdateRanges(); if (n) a.addUpdateRange(0, n * ancho); a.needsUpdate = n > 0;
      }
    }
    this.cuenta = cuenta;
  }

  actualizar(camara, dt) {
    this.u.uTime.value += dt;
    if (!this.esc || !this.visible) return;
    const cx = camara.position.x, cz = camara.position.z;
    this.u.uHeroXZ.value.set(cx, cz);
    // Muy alta sobre el suelo, la hierba no se distingue: no se dibuja
    const alto = camara.position.y - E.sueloEn(this.esc, cx, cz);
    const lejos = alto > this.r.lejos * 0.9;
    this.grupo.visible = !lejos;
    if (lejos) return;
    if (!this.centro || this._pendiente || Math.hypot(cx - this.centro.x, cz - this.centro.z) > 4) {
      this.centro = { x: cx, z: cz };
      this._juntar(cx, cz);
    }
  }

  resumen() {
    const r = {};
    for (const [t, c] of Object.entries(this.cuenta || {})) r[t] = c.cerca + '+' + c.lejos;
    return r;
  }
}
