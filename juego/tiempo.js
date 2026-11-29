// El tiempo: seco, lluvia o tormenta.
//  · Gotas: rayitas que caen alrededor de la cámara (en el mundo, así que al correr se ve cómo pasan), algo
//    inclinadas por el viento.
//  · Cielo encapotado: menos sol (y sombras más suaves), niebla gris más cerca, el cielo de fotos más oscuro.
//  · Tormenta: relámpagos que iluminan la escena un instante y, unos segundos después, el trueno (sonido.js).
//  · Charcos: los de pista.ponerLluvia, dibujados como láminas de agua que reflejan el cielo, con bordes irregulares.
// La física (menos agarre, charcos que frenan) está en pista.js y coche.js; las marcas y el agua que levantan las
// ruedas, en marcas.js y main.js.
import * as THREE from 'three';

export const TIEMPOS = {
  seco: { nombre: 'Seco', lluvia: 0 },
  lluvia: { nombre: 'Lluvia', lluvia: 0.65 },
  tormenta: { nombre: 'Tormenta', lluvia: 1 }
};

export class Tiempo {
  // escena: la Escena3D de Mundos-; tipo: clave de TIEMPOS; calidad: 'baja' | 'media' | 'alta'
  constructor(scene, escena, tipo, calidad) {
    this.scene = scene; this.escena = escena;
    this.tipo = TIEMPOS[tipo] ? tipo : 'seco';
    this.lluvia = TIEMPOS[this.tipo].lluvia;
    this.tormenta = this.tipo === 'tormenta';
    this.rayo = 0; this.proximoRayo = 6 + Math.random() * 10; this.truenos = [];
    this.alTrueno = null; // (distancia 0–1) → para el sonido
    this.objetos = [];
    if (!this.lluvia) return;
    // Gotas
    const n = Math.round((calidad === 'baja' ? 1800 : calidad === 'alta' ? 6000 : 3800) * (0.5 + 0.5 * this.lluvia));
    this.n = n; this.caja = { x: 46, y: 26, z: 46 };
    this.gotas = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) this.gotas.set([(Math.random() - 0.5) * this.caja.x, Math.random() * this.caja.y, (Math.random() - 0.5) * this.caja.z], k * 3);
    this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    // cada gota con su color: el del cielo, o muy clara dentro del haz de los faros (las gotas brillan en la luz)
    this.lineas = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.32 + 0.18 * this.lluvia, depthWrite: false, fog: true, blending: THREE.AdditiveBlending }));
    this.lineas.frustumCulled = false; this.lineas.renderOrder = 4; this.lineas.name = 'Lluvia';
    scene.add(this.lineas); this.objetos.push(this.lineas);
    this.velocidad = 11 + 4 * this.lluvia;  // m/s de caída
    this.viento = { x: 1.6 + 2.5 * this.lluvia, z: 0.8 };
    this.centro = new THREE.Vector3();
  }

  // Después de escena.setHora: cielo encapotado (hay que volver a llamarlo si cambia la hora)
  encapotar() {
    const e = this.escena, i = this.lluvia;
    if (!i || !e) return;
    const gris = new THREE.Color('#7f8a94').multiplyScalar(0.25 + 0.75 * (e._dia == null ? 1 : e._dia));
    e.sol.intensity *= 1 - 0.75 * i;
    e.hemi.intensity *= 1 - 0.1 * i;
    e.hemi.color.lerp(new THREE.Color('#c3ccd6'), 0.6 * i);
    this.scene.fog.color.lerp(gris, 0.75 * i);
    if (this.scene.background && this.scene.background.isColor) this.scene.background.copy(this.scene.fog.color);
    const u = e.cieloFoto && e.cieloFoto.uniforms;
    if (u) { u.uBrillo.value *= 1 - 0.5 * i; u.uHorizonte.value.copy(this.scene.fog.color); }
    this.base = { hemi: e.hemi.intensity, fondo: this.scene.fog.color.clone(), brillo: u ? u.uBrillo.value : 1 };
  }
  // Niebla: la del escenario o, con lluvia, más cerca
  niebla(n) { return this.lluvia ? Math.max(n, 0.42 + 0.3 * this.lluvia) : n; }

  // Charcos de la pista (pista.charcos) como láminas de agua que siguen el suelo
  dibujarCharcos(pista) {
    if (!pista.charcos.length) return;
    const tex = texturaCharco();
    const mat = new THREE.MeshStandardMaterial({ color: 0x5d6a76, roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0.82, alphaMap: tex, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const grupo = new THREE.Group(); grupo.name = 'Charcos';
    for (const c of pista.charcos) {
      const geo = new THREE.PlaneGeometry(c.rl * 2, c.rt * 2, 8, 6);
      geo.rotateX(-Math.PI / 2);
      const p = geo.attributes.position, ang = Math.atan2(c.dx, c.dz);
      const s = Math.sin(ang), k = Math.cos(ang);
      // el largo del charco (x de la placa) va a lo largo del camino
      for (let j = 0; j < p.count; j++) {
        const lx = p.getX(j), lz = p.getZ(j);
        const x = c.x + lx * s - lz * k, z = c.z + lx * k + lz * s; // (un giro, no un reflejo: la cara mira arriba)
        const q = pista.consultar(x, z); // (dentro del charco devuelve la calzada de debajo)
        p.setXYZ(j, x, q.y + 0.055, z);
      }
      geo.computeVertexNormals();
      // cada charco, con la mancha girada a su manera
      const uv = geo.attributes.uv, giro = (c.x * 7.3 + c.z * 3.1) % 1;
      for (let j = 0; j < uv.count; j++) { const u = uv.getX(j), v = uv.getY(j); uv.setXY(j, giro > 0.5 ? 1 - u : u, (giro * 4 % 1) > 0.5 ? 1 - v : v); }
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.renderOrder = 1;
      grupo.add(m);
    }
    this.scene.add(grupo); this.objetos.push(grupo);
  }

  // dt; camara: para centrar las gotas; haces: los de los faros (luces.js, haces()), para que brillen las gotas
  actualizar(dt, camara, haces) {
    if (!this.lluvia) return;
    const c = this.centro.copy(camara.position);
    const { x: X, y: Y, z: Z } = this.caja, n = this.n, vy = this.velocidad, wx = this.viento.x, wz = this.viento.z;
    const largo = 0.06; // s de estela de cada gota
    const dia = this.escena && this.escena._dia != null ? this.escena._dia : 1;
    const base = 0.25 + 0.55 * dia; // de noche, las gotas casi no se ven… salvo en los faros
    haces = haces || [];
    for (let k = 0; k < n; k++) {
      const j = k * 3;
      let x = this.gotas[j] + wx * dt, y = this.gotas[j + 1] - vy * dt, z = this.gotas[j + 2] + wz * dt;
      if (y < 0) { y += Y; x = (Math.random() - 0.5) * X; z = (Math.random() - 0.5) * Z; }
      this.gotas[j] = x; this.gotas[j + 1] = y; this.gotas[j + 2] = z;
      // la caja va con la cámara (envuelta: las gotas que se quedan atrás aparecen delante)
      const gx = c.x + mod(x - c.x, X) - X / 2, gz = c.z + mod(z - c.z, Z) - Z / 2, gy = c.y - Y * 0.45 + y;
      const i = k * 6;
      this.pos[i] = gx; this.pos[i + 1] = gy; this.pos[i + 2] = gz;
      this.pos[i + 3] = gx - wx * largo; this.pos[i + 4] = gy + vy * largo; this.pos[i + 5] = gz - wz * largo;
      let luz = base;
      for (const h of haces) {
        const dx = gx - h.pos.x, dy = gy - h.pos.y, dz = gz - h.pos.z, d = Math.hypot(dx, dy, dz);
        if (d > h.alcance || d < 0.3) continue;
        const c = (dx * h.dir.x + dy * h.dir.y + dz * h.dir.z) / d;
        if (c > h.cos) luz += 2.2 * (1 - d / h.alcance) * Math.min(1, (c - h.cos) / (1 - h.cos) * 3);
      }
      luz = Math.min(2.4, luz);
      this.col[i] = this.col[i + 3] = 0.7 * luz; this.col[i + 1] = this.col[i + 4] = 0.76 * luz; this.col[i + 2] = this.col[i + 5] = 0.82 * luz;
    }
    this.lineas.geometry.attributes.position.needsUpdate = true;
    this.lineas.geometry.attributes.color.needsUpdate = true;
    // Relámpagos y truenos
    if (this.tormenta && this.base) {
      this.proximoRayo -= dt;
      if (this.proximoRayo <= 0) {
        this.proximoRayo = 7 + Math.random() * 16;
        this.rayo = 1; this.dobleRayo = Math.random() < 0.5 ? 0.12 : -1;
        const dist = Math.random();
        this.truenos.push({ t: 0.4 + dist * 3, dist });
      }
      if (this.dobleRayo > 0) { this.dobleRayo -= dt; if (this.dobleRayo <= 0) this.rayo = 0.8; }
      const f = this.rayo;
      const e = this.escena;
      e.hemi.intensity = this.base.hemi + f * 2.2;
      this.scene.fog.color.copy(this.base.fondo).lerp(new THREE.Color('#dde6f5'), f * 0.55);
      if (this.scene.background && this.scene.background.isColor) this.scene.background.copy(this.scene.fog.color);
      if (e.cieloFoto) e.cieloFoto.uniforms.uBrillo.value = this.base.brillo + f * 0.9;
      this.rayo = Math.max(0, this.rayo - dt * 7);
      for (const t of this.truenos) { t.t -= dt; if (t.t <= 0 && this.alTrueno) this.alTrueno(t.dist); }
      this.truenos = this.truenos.filter(t => t.t > 0);
    }
  }

  quitar() {
    for (const o of this.objetos) { this.scene.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); }); }
    this.objetos = [];
  }
}

function mod(a, n) { return ((a % n) + n) % n; }

// Mancha de un charco: un óvalo de bordes irregulares y suaves (para el alphaMap)
let texCharco = null;
function texturaCharco() {
  if (texCharco) return texCharco;
  const t = 128, cv = document.createElement('canvas'); cv.width = cv.height = t;
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, t, t);
  // varios círculos difuminados que juntos hacen una mancha
  let a = 12345;
  const azar = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  g.filter = 'blur(6px)';
  for (let k = 0; k < 14; k++) {
    const ang = azar() * Math.PI * 2, r = azar() * 0.26;
    const x = t / 2 + Math.cos(ang) * r * t, y = t / 2 + Math.sin(ang) * r * t, rad = t * (0.12 + azar() * 0.16);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  texCharco = new THREE.CanvasTexture(cv);
  return texCharco;
}
