// Las presas en 3D (las de esc.presas, que pone juego/circuitos.js; la forma, en presa-forma.js):
//  · Hormigón: el paramento de aguas abajo (inclinado, con juntas entre bloques y manchas de humedad), el de aguas
//    arriba (casi vertical, con la marca del agua) y las aceras de la coronación a los lados de la carretera.
//  · El embalse, a un lado, con el agua unos metros por debajo de la carretera; al otro, la garganta con la poza al pie
//    de la presa y el río que sigue valle abajo (con el material de agua de Mundos-: reflejos, orillas claras).
//  · El agua que sale: el aliviadero del centro (una lámina que baja por el paramento desde las compuertas) y dos
//    desagües de fondo que salen en chorro; espuma y nubes de agua pulverizada donde caen.
// actualizar(dt) anima el agua y la espuma; ruido(x, z) dice cuánto se oye la cascada desde ahí (0–1).
import * as THREE from 'three';
import { formaPresa } from './presa-forma.js';

// ---- texturas hechas a mano (lienzo) ----
function texHormigon() {
  const t = 256, cv = document.createElement('canvas'); cv.width = cv.height = t;
  const g = cv.getContext('2d');
  g.fillStyle = '#a9a59b'; g.fillRect(0, 0, t, t);
  let a = 7; const azar = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  for (let k = 0; k < 2600; k++) { const v = 150 + azar() * 40 | 0; g.fillStyle = `rgba(${v},${v - 4},${v - 12},0.35)`; g.fillRect(azar() * t, azar() * t, 1 + azar() * 3, 1 + azar() * 3); }
  // manchas de humedad que bajan
  for (let k = 0; k < 14; k++) { const x = azar() * t, w = 4 + azar() * 16, gr = g.createLinearGradient(0, 0, 0, t); gr.addColorStop(0, 'rgba(70,72,66,0.0)'); gr.addColorStop(0.3 + azar() * 0.4, 'rgba(70,72,66,0.22)'); gr.addColorStop(1, 'rgba(70,72,66,0.05)'); g.fillStyle = gr; g.fillRect(x, 0, w, t); }
  // juntas: una vertical (entre bloques) y dos tongadas horizontales
  g.fillStyle = 'rgba(60,60,56,0.7)'; g.fillRect(0, 0, 2, t);
  g.fillStyle = 'rgba(80,80,74,0.45)'; g.fillRect(0, t / 2, t, 1); g.fillRect(0, 0, t, 1);
  const tx = new THREE.CanvasTexture(cv); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
  return tx;
}
// Agua que cae: el sombreador hace bajar rayas de espuma y la vuelve blanca abajo
function materialCaida() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uLuz: { value: 1 } }]),
    vertexShader: `varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uT; uniform float uLuz; varying vec2 vUv;
      #include <fog_pars_fragment>
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float r(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float y = vUv.y, x = vUv.x;
        float rayas = r(vec2(x * 22.0, y * 3.0 - uT * 2.6)) * 0.6 + r(vec2(x * 50.0, y * 7.0 - uT * 4.0)) * 0.4;
        float espuma = smoothstep(0.35, 0.95, rayas) + smoothstep(0.75, 1.0, y) * 0.8;
        vec3 c = mix(vec3(0.42, 0.58, 0.62), vec3(0.93, 0.97, 1.0), clamp(espuma, 0.0, 1.0));
        float a = (0.55 + 0.4 * espuma) * smoothstep(0.0, 0.08, x) * smoothstep(1.0, 0.92, x);
        gl_FragColor = vec4(c * uLuz, a);
        #include <fog_fragment>
      }`
  });
}
let texBruma = null;
function bruma() {
  if (texBruma) return texBruma;
  const t = 64, cv = document.createElement('canvas'); cv.width = cv.height = t;
  const g = cv.getContext('2d'), r = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
  r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.5, 'rgba(240,248,255,0.35)'); r.addColorStop(1, 'rgba(240,248,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, t, t);
  texBruma = new THREE.CanvasTexture(cv); return texBruma;
}

export class Presas {
  // escena: la Escena3D de Mundos- (para su material de agua y la altura del terreno); pista: para el suelo
  constructor(scene, escena, esc, pista) {
    this.scene = scene; this.grupo = new THREE.Group(); this.grupo.name = 'Presas';
    this.presas = (esc.presas || []).map(formaPresa);
    this.pista = pista; this.t = 0; this.focos = []; // focos: sitios donde cae agua (espuma y ruido)
    if (!this.presas.length) return;
    this.matHormigon = new THREE.MeshStandardMaterial({ map: texHormigon(), roughness: 0.92, metalness: 0, color: 0xdedad2, side: THREE.DoubleSide });
    this.matCaida = materialCaida();
    const agua = opts => { try { if (escena && escena.crearMaterialAgua) return escena.crearMaterialAgua(opts); } catch (e) { /* sin agua de Mundos- */ }
      return new THREE.MeshStandardMaterial({ color: 0x2f6f80, roughness: 0.08, transparent: true, opacity: 0.85 }); };
    this.matEmbalse = agua({ clave: 'embalse', colorSomero: '#5d9a96', colorHondo: '#0e3a4a', hondura: 5 });
    this.matRio = agua({ clave: 'rioPresa', flujo: [0.1, -1.2], colorSomero: '#7fb3a6', colorHondo: '#1b4a52', hondura: 1.2 });
    for (const F of this.presas) this._presa(F);
    this._bruma();
    scene.add(this.grupo);
  }

  suelo(x, z) { return this.pista.consultar(x, z).suelo; }

  // Malla de una rejilla nu × nv: punto(i, j) → [x, y, z], uv(i, j) → [u, v]
  _rejilla(nu, nv, punto, uv, mat, extra) {
    const pos = [], uvs = [], idx = [], prof = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = punto(i / nu, j / nv); pos.push(p[0], p[1], p[2]); const t = uv(i / nu, j / nv); uvs.push(t[0], t[1]);
      if (extra) prof.push(extra(p));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (extra) g.setAttribute('aProf', new THREE.Float32BufferAttribute(prof, 1));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); this.grupo.add(m); return m;
  }

  _presa(F) {
    const { S, wC, yC, Dm } = F, talud = F.talud || 0.75, u0 = -S / 2 - 8, u1 = S / 2 + 8, nu = Math.round((u1 - u0) / 3);
    const U = t => u0 + (u1 - u0) * t, P = (u, v, y) => { const q = F.mundo(u, v); return [q.x, y, q.z]; };
    // Paramento de aguas abajo: de la coronación al fondo (y 3 m más, metido en el suelo)
    const Hab = u => F.alturaParamento(u) > 0.5 ? F.alturaParamento(u) + 3 : Math.max(0, yC - this.suelo(F.mundo(u, -wC - 2).x, F.mundo(u, -wC - 2).z)) + 1;
    const abajo = this._rejilla(nu, 10, (a, b) => { const u = U(a), H = Hab(u); return P(u, -wC - 0.2 - talud * H * b, yC - 0.25 - H * b); },
      (a, b) => [U(a) / 15, -Hab(U(a)) * b / 15 * 1.25], this.matHormigon);
    abajo.receiveShadow = abajo.castShadow = true;
    // Paramento de aguas arriba: casi vertical
    const Har = u => { const p = F.profundidad(u, wC + 2); return p > 0.5 ? p + 3 : Math.max(0, yC - this.suelo(F.mundo(u, wC + 2).x, F.mundo(u, wC + 2).z)) + 1; };
    const arriba = this._rejilla(nu, 8, (a, b) => { const u = U(a), H = Har(u); return P(u, wC + 0.2 + 0.08 * H * b, yC - 0.25 - H * b); },
      (a, b) => [U(a) / 15, -Har(U(a)) * b / 15], this.matHormigon);
    arriba.receiveShadow = true;
    // Aceras de la coronación (entre la carretera y el borde) y el remate del borde
    for (const s of [-1, 1]) {
      this._rejilla(nu, 1, (a, b) => P(U(a), s * (F.ancho / 2 + 0.25 + (wC - F.ancho / 2) * b), yC + 0.12), (a, b) => [U(a) / 8, b], this.matHormigon).receiveShadow = true;
      this._rejilla(nu, 1, (a, b) => P(U(a), s * (wC + 0.2), yC + 0.12 - 0.55 * b), (a, b) => [U(a) / 8, b * 0.2], this.matHormigon);
    }
    // Aliviadero: compuertas (huecos oscuros) bajo la coronación y la lámina de agua por el paramento
    const anchoA = Math.min(20, S * 0.12), Hc = F.alturaParamento(0);
    const hueco = new THREE.MeshStandardMaterial({ color: 0x15191b, roughness: 1 });
    for (let k = 0; k < 3; k++) {
      const u = (k - 1) * anchoA / 3, q = F.mundo(u, -wC - 0.2 - talud * 2.2);
      const g = new THREE.Mesh(new THREE.BoxGeometry(anchoA / 3 - 1.2, 2.2, 0.6), hueco);
      g.position.set(q.x, yC - 2.6, q.z); g.rotation.y = Math.atan2(F.tx, F.tz) + Math.PI / 2; this.grupo.add(g);
    }
    const lamina = this._rejilla(6, 24, (a, b) => { const u = (a - 0.5) * anchoA, h = 2 + (Hc - 1) * b; return P(u, -wC - 0.2 - talud * h - 0.25, yC - 0.25 - h); }, (a, b) => [a, b], this.matCaida);
    lamina.renderOrder = 3;
    this.focos.push({ p: F.mundo(0, -wC - talud * Hc - 2), y: yC - Hc, fuerza: 1, ancho: anchoA });
    // Desagües de fondo: dos chorros que salen del paramento y caen en parábola
    for (const s of [-1, 1]) {
      const u = s * S * 0.2, H = F.alturaParamento(u);
      if (H < 12) continue;
      const hS = H * 0.72, salida = F.mundo(u, -wC - talud * hS - 0.4), ySal = yC - hS;
      const caja = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 2), hueco); caja.position.set(salida.x, ySal, salida.z); caja.rotation.y = Math.atan2(F.tx, F.tz) + Math.PI / 2; this.grupo.add(caja);
      // tiro horizontal a 11 m/s: cae «caida» metros en t = √(2·caida/g)
      const v0 = 11, g = 9.81, caida = Math.max(2, ySal - (yC - Dm)), tVuelo = Math.sqrt(2 * caida / g);
      const puntos = [];
      for (let k = 0; k <= 20; k++) { const t = tVuelo * k / 20, q = F.mundo(u, -wC - talud * hS - 0.4 - v0 * t); puntos.push(new THREE.Vector3(q.x, ySal - 0.5 * g * t * t, q.z)); }
      const curva = new THREE.CatmullRomCurve3(puntos);
      const tubo = new THREE.Mesh(new THREE.TubeGeometry(curva, 30, 0.9, 10, false), this.matCaida); tubo.renderOrder = 3; this.grupo.add(tubo);
      const fin = puntos[puntos.length - 1];
      this.focos.push({ p: { x: fin.x, z: fin.z }, y: fin.y, fuerza: 0.6, ancho: 6 });
    }
    // El embalse: una lámina de agua en todo el vaso (el terreno, más alto, la tapa donde no hay agua)
    const W = 340, prof = p => Math.max(0, F.nivel - this.suelo(p[0], p[2]));
    this._rejilla(40, 36, (a, b) => { const w = 0.15 + W * b * b, media = S / 2 + w * 0.55 + 25; return P((a - 0.5) * 2 * media, wC + w, F.nivel); }, (a, b) => [a, b], this.matEmbalse, prof).renderOrder = 1;
    // El río aguas abajo, con la poza al pie de la presa
    const w0 = F.pie(0) - 6, rioL = 900;
    // (cerca del pie, ancha como la poza; luego, solo el cauce)
    this._rejilla(14, 60, (a, b) => { const w = w0 + rioL * b * b, media = 13 + (S / 2 * 0.72) * Math.exp(-(((w - w0) / 40) ** 2)); return P(F.cauce(w) + (0.5 - a) * 2 * media, -wC - w, F.nivelRio(w)); } /* (u al revés: si no, la cara miraría hacia abajo) */, (a, b) => [a * 3, b * 30],
      this.matRio, p => Math.max(0, p[1] - this.suelo(p[0], p[2]))).renderOrder = 1;
  }

  // Espuma y agua pulverizada donde cae el agua
  _bruma() {
    const N = 420, pos = new Float32Array(N * 3), vida = new Float32Array(N), vel = new Float32Array(N * 3), foco = new Uint16Array(N);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.PointsMaterial({ map: bruma(), size: 7, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false, color: 0xf2f7fa, fog: true });
    this.bruma = new THREE.Points(g, m); this.bruma.frustumCulled = false; this.bruma.renderOrder = 4; this.grupo.add(this.bruma);
    Object.assign(this, { bPos: pos, bVida: vida, bVel: vel, bFoco: foco, bN: N });
    for (let k = 0; k < N; k++) this._nacer(k, Math.random() * 3);
  }
  _nacer(k, edad) {
    const f = this.focos[k % this.focos.length]; if (!f) return;
    const r = (Math.random() - 0.5) * f.ancho;
    this.bPos.set([f.p.x + r * (this.presas[0].tx), f.y + 0.5, f.p.z + r * (this.presas[0].tz)], k * 3);
    this.bVel.set([(Math.random() - 0.5) * 3, 1.5 + Math.random() * 3 * f.fuerza, (Math.random() - 0.5) * 3], k * 3);
    this.bVida[k] = edad || 0;
  }

  actualizar(dt, luz) {
    if (!this.presas.length) return;
    this.t += dt; this.matCaida.uniforms.uT.value = this.t;
    if (luz != null) this.matCaida.uniforms.uLuz.value = 0.35 + 0.65 * luz;
    const p = this.bPos, v = this.bVel;
    for (let k = 0; k < this.bN; k++) {
      this.bVida[k] += dt;
      if (this.bVida[k] > 3) { this._nacer(k, 0); continue; }
      const i = k * 3; v[i + 1] -= dt * 0.6; p[i] += v[i] * dt; p[i + 1] += v[i + 1] * dt; p[i + 2] += v[i + 2] * dt;
    }
    this.bruma.geometry.attributes.position.needsUpdate = true;
  }

  // Cuánto se oye la cascada en (x, y, z): 0 lejos … 1 al lado
  ruido(x, y, z) {
    let k = 0;
    for (const f of this.focos) { const d = Math.hypot(x - f.p.x, y - f.y, z - f.p.z); k = Math.max(k, f.fuerza * Math.max(0, 1 - d / 220) ** 1.6); }
    return k;
  }

  quitar() { this.scene.remove(this.grupo); this.grupo.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
}
