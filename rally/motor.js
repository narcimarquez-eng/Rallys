// Motor del rally, que se inyecta DENTRO del visor de Moguer-3d y corre en su
// mismo realm: importa su mismo three, mete el coche y las puertas en su escena
// y le toma prestada la camara. El pueblo, el terreno, las fachadas, los
// balcones y el arbolado son los suyos; aqui solo esta el coche.
import * as THREE from 'three';

const R = window.__rally;                 // puente con la pagina de fuera
const M = window._moguer;
const P = R.P;
const escena = M.naturaleza.grupo.parent;
const cota = (x, z) => M.cotaGlobal(x, z);

// ---------------------------------------------------------------- datos
const eje = P.eje.map(p => ({ x: p[0], z: p[1], y: p[2] }));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const CONTROLES = P.controles.map(i => ({ i, p: eje[i] }));

// ---------------------------------------------------------------- el coche
const coche = new THREE.Group();
{
  const pintura = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.38, metalness: 0.25 });
  const cristal = new THREE.MeshStandardMaterial({ color: 0x16203a, roughness: 0.18, metalness: 0.6 });
  const goma = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.95 });
  const carr = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.56, 4.05), pintura);
  carr.position.y = 0.62;
  const morro = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.30, 1.15), pintura);
  morro.position.set(0, 0.46, 1.75);
  const tec = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.52, 1.95), cristal);
  tec.position.set(0, 1.14, -0.22);
  const aleron = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.09, 0.34), pintura);
  aleron.position.set(0, 1.26, -1.95);
  for (const m of [carr, morro, tec, aleron]) { m.castShadow = true; coche.add(m); }
  const ruedas = [];
  for (const [sx, sz] of [[-0.88, 1.34], [0.88, 1.34], [-0.88, -1.36], [0.88, -1.36]]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18), goma);
    r.rotation.z = Math.PI / 2;
    r.position.set(sx, 0.34, sz);
    r.castShadow = true;
    coche.add(r); ruedas.push(r);
  }
  coche.ruedas = ruedas;
}
escena.add(coche);

// ---------------------------------------------------------------- puertas de control
{
  const g = new THREE.Group();
  CONTROLES.forEach((c, k) => {
    const a = eje[c.i], b = eje[Math.min(c.i + 1, eje.length - 1)];
    const vx = b.x - a.x, vz = b.z - a.z, L = Math.hypot(vx, vz) || 1;
    const nx = -vz / L, nz = vx / L;
    const an = (P.tramos[Math.min(c.i, P.tramos.length - 1)].ancho) / 2 + 0.7;
    const col = k === 0 ? 0x4caf50 : k === CONTROLES.length - 1 ? 0xd94f3d : 0xe8c547;
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 });
    const y = cota(a.x, a.z);
    for (const lado of [1, -1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.4, 0.22), mat);
      p.position.set(a.x + nx * an * lado, y + 1.7, a.z + nz * an * lado);
      p.castShadow = true; g.add(p);
    }
    const banda = new THREE.Mesh(new THREE.BoxGeometry(an * 2, 0.55, 0.12), mat);
    banda.position.set(a.x, y + 3.3, a.z);
    banda.rotation.y = Math.atan2(nx, nz) + Math.PI / 2;
    banda.castShadow = true; g.add(banda);
  });
  escena.add(g);
  R.puertas = g;
}

// ---------------------------------------------------------------- polvo
const polvo = [];
{
  const geo = new THREE.SphereGeometry(0.42, 7, 6);
  for (let i = 0; i < 46; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xcdb493, transparent: true, opacity: 0.5, depthWrite: false }));
    m.visible = false; escena.add(m);
    polvo.push({ m, v: new THREE.Vector3(), t: 0 });
  }
}

// ---------------------------------------------------------------- firme y muros
const CELT = 40, rejT = new Map();
P.tramos.forEach(t => {
  const a = eje[t.i], b = eje[t.i + 1];
  if (!b) return;
  for (const [x, z] of [[a.x, a.z], [b.x, b.z]]) {
    const k = Math.floor(x / CELT) + ',' + Math.floor(z / CELT);
    if (!rejT.has(k)) rejT.set(k, []);
    rejT.get(k).push(t);
  }
});
function firmeEn(x, z) {
  let mejor = null;
  const cx = Math.floor(x / CELT), cz = Math.floor(z / CELT);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    for (const t of rejT.get((cx + dx) + ',' + (cz + dz)) || []) {
      const a = eje[t.i], b = eje[t.i + 1];
      const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz;
      let s = L2 ? ((x - a.x) * vx + (z - a.z) * vz) / L2 : 0;
      s = Math.max(0, Math.min(1, s));
      const d = Math.hypot(x - (a.x + vx * s), z - (a.z + vz * s));
      if (!mejor || d < mejor.d) mejor = { d, t };
    }
  }
  if (mejor && mejor.d <= mejor.t.ancho / 2 + 0.6) return mejor.t;
  if (mejor && mejor.d <= mejor.t.ancho / 2 + 2.2)
    return { ...mejor.t, firme: 'arcén', agarre: mejor.t.agarre * 0.7 };
  return { calle: 'fuera de la carretera', firme: 'campo', agarre: 0.42, ancho: 0, m: mejor ? mejor.t.m : 0 };
}

const CEL = 24, rejilla = new Map();
P.muros.forEach((m, i) => {
  for (const [x, z] of [[m[0], m[1]], [m[2], m[3]]]) {
    const k = Math.floor(x / CEL) + ',' + Math.floor(z / CEL);
    if (!rejilla.has(k)) rejilla.set(k, []);
    rejilla.get(k).push(i);
  }
});
function choques(x, z, r) {
  const cx = Math.floor(x / CEL), cz = Math.floor(z / CEL);
  let nx = 0, nz = 0, golpe = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    for (const i of rejilla.get((cx + dx) + ',' + (cz + dz)) || []) {
      const [ax, az, bx, bz] = P.muros[i];
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
      let s = L2 ? ((x - ax) * vx + (z - az) * vz) / L2 : 0;
      s = Math.max(0, Math.min(1, s));
      const dxp = x - (ax + vx * s), dzp = z - (az + vz * s);
      const d = Math.hypot(dxp, dzp);
      if (d < r && d > 1e-4) {
        const f = (r - d) / r;
        nx += dxp / d * f; nz += dzp / d * f; golpe = Math.max(golpe, f);
      }
    }
  }
  return { nx, nz, golpe };
}

// ---------------------------------------------------------------- estado
const SAL = P.salida || 0;
const E = {
  x: eje[SAL].x, z: eje[SAL].z, rumbo: 0, vx: 0, vz: 0,
  t: 0, corriendo: false, control: 0, acabado: false, giroRueda: 0,
};
{
  const a = eje[SAL], b = eje[Math.min(SAL + 4, eje.length - 1)];
  E.rumbo = Math.atan2(b.x - a.x, b.z - a.z);
}
let autoI = SAL;
R.E = E;
R.ir = m => {
  const t = P.tramos.reduce((a, b) => Math.abs(b.m - m) < Math.abs(a.m - m) ? b : a);
  const a = eje[t.i], b = eje[Math.min(t.i + 1, eje.length - 1)];
  E.x = a.x; E.z = a.z; E.vx = 0; E.vz = 0;
  E.rumbo = Math.atan2(b.x - a.x, b.z - a.z);
  autoI = t.i;
  E.control = CONTROLES.filter(c => c.i <= t.i).length;
  M.pie.p.set(E.x, cota(E.x, E.z) + 1.65, E.z);
  return { calle: t.calle, firme: t.firme, m: t.m, control: E.control + '/' + CONTROLES.length };
};

// ---------------------------------------------------------------- piloto automatico
function pilotoAuto() {
  while (autoI < eje.length - 2) {
    const a = eje[autoI], b = eje[autoI + 1];
    const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz || 1;
    const t = ((E.x - a.x) * vx + (E.z - a.z) * vz) / L2;
    if (t > 0.9) autoI++; else break;
  }
  const vel = Math.hypot(E.vx, E.vz);
  let j = autoI, acum = 0;
  const mira = Math.max(10, Math.min(34, 9 + vel * 0.8));
  while (j < eje.length - 2 && acum < mira) { acum += dist(eje[j], eje[j + 1]); j++; }
  let k = j, acum2 = 0, curva = 0;
  while (k < eje.length - 2 && acum2 < 70) {
    const a = eje[k], b = eje[k + 1], c = eje[Math.min(k + 2, eje.length - 1)];
    const a1 = Math.atan2(b.x - a.x, b.z - a.z), a2 = Math.atan2(c.x - b.x, c.z - b.z);
    let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    curva += Math.abs(d); acum2 += dist(a, b); k++;
  }
  let dif = Math.atan2(eje[j].x - E.x, eje[j].z - E.z) - E.rumbo;
  while (dif > Math.PI) dif -= 2 * Math.PI;
  while (dif < -Math.PI) dif += 2 * Math.PI;
  const vObj = Math.max(7, 30 - curva * 13);
  const T = R.teclas; T.clear();
  if (dif > 0.035) T.add('arrowleft');
  if (dif < -0.035) T.add('arrowright');
  if (vel < vObj) T.add('arrowup');
  else if (vel > vObj * 1.22) T.add('arrowdown');
  if (Math.abs(dif) > 1.1 && vel < 2) T.add('arrowdown');
}

// ---------------------------------------------------------------- fisica
function paso(dt) {
  if (R.auto) pilotoAuto();

  const T = R.teclas;
  const gas = (T.has('arrowup') || T.has('w')) ? 1 : 0;
  const freno = (T.has('arrowdown') || T.has('s')) ? 1 : 0;
  const giro = (T.has('arrowleft') || T.has('a') ? 1 : 0) - (T.has('arrowright') || T.has('d') ? 1 : 0);
  const mano = T.has(' ');

  const suelo = firmeEn(E.x, E.z);
  const agarre = suelo.agarre;
  const sin = Math.sin(E.rumbo), cos = Math.cos(E.rumbo);
  let vl = E.vx * sin + E.vz * cos;
  let vt = E.vx * cos - E.vz * sin;
  if (!E.corriendo && (gas || freno)) { E.corriendo = true; E.t = 0; }

  const vmax = 44 * (0.72 + 0.28 * agarre);
  const motor = gas * 9.6 * agarre * Math.max(0.18, 1 - Math.abs(vl) / vmax);
  const frenada = freno * (vl > 0.4 ? 15 * agarre : -5.5 * agarre);
  const rod = suelo.firme === 'campo' ? 3.6 : suelo.firme === 'tierra' ? 1.05 : 0.5;
  vl += (motor - frenada - Math.sign(vl) * (rod + 0.0026 * vl * vl)) * dt;
  if (!gas && !freno && Math.abs(vl) < 0.35) vl = 0;

  const lim = Math.min(1, Math.abs(vl) / 7);
  const maxGiro = 1.55 * lim * (1 - Math.min(0.55, Math.abs(vl) / 70));
  const dRumbo = giro * maxGiro * (mano ? 1.35 : 1) * dt * Math.sign(vl || 1);
  E.rumbo += dRumbo;
  vt += -dRumbo / Math.max(dt, 1e-3) * vl * dt * 0.92;
  const maxLat = (mano ? 3.6 : 8.2) * agarre;
  vt -= Math.sign(vt) * Math.min(Math.abs(vt), maxLat * dt * 3.4);

  E.vx = vl * sin + vt * cos;
  E.vz = vl * cos - vt * sin;
  let nx2 = E.x + E.vx * dt, nz2 = E.z + E.vz * dt;

  const RC = 1.15;
  const ch = choques(nx2, nz2, RC);
  let golpe = 0;
  if (ch.golpe > 0) {
    const n = Math.hypot(ch.nx, ch.nz) || 1;
    const ux = ch.nx / n, uz = ch.nz / n;
    nx2 += ux * ch.golpe * RC * 1.05;
    nz2 += uz * ch.golpe * RC * 1.05;
    const vn = E.vx * ux + E.vz * uz;
    if (vn < 0) {
      E.vx -= ux * vn * 1.15; E.vz -= uz * vn * 1.15;
      golpe = -vn;
      const tl = E.vx * -uz + E.vz * ux;
      const fr = Math.min(Math.abs(tl), 3.0 + Math.abs(vn) * 0.5) * Math.sign(tl);
      E.vx -= -uz * fr * 0.35; E.vz -= ux * fr * 0.35;
    }
  }
  E.x = nx2; E.z = nz2;

  // apoyo en el terreno del visor
  const y = cota(E.x, E.z);
  const d = 1.1;
  const zx = cota(E.x + d, E.z) - cota(E.x - d, E.z);
  const zz = cota(E.x, E.z + d) - cota(E.x, E.z - d);
  coche.position.set(E.x, y, E.z);
  coche.rotation.set(0, 0, 0);
  coche.rotateY(E.rumbo);
  coche.rotateX(Math.atan2(zz * Math.cos(E.rumbo) - zx * Math.sin(E.rumbo), 2 * d));
  coche.rotateZ(-Math.atan2(zx * Math.cos(E.rumbo) + zz * Math.sin(E.rumbo), 2 * d));
  E.giroRueda += vl * dt / 0.34;
  for (let i = 0; i < 4; i++) {
    const r = coche.ruedas[i];
    r.rotation.set(0, 0, Math.PI / 2);
    r.rotateY(0);
    r.rotation.x = 0;
    r.rotation.y = i < 2 ? giro * 0.42 : 0;
  }

  if (E.corriendo && !E.acabado) E.t += dt;

  // controles de paso
  let hito = null;
  if (!E.acabado && E.control < CONTROLES.length) {
    const c = CONTROLES[E.control];
    if (Math.hypot(E.x - c.p.x, E.z - c.p.z) < 14) {
      E.control++;
      if (E.control >= CONTROLES.length) { E.acabado = true; hito = { meta: true, t: E.t }; }
      else {
        const h = P.hitos.find(([, i]) => Math.abs(i - c.i) < 30);
        hito = { texto: h ? h[0] : `control ${E.control}/${CONTROLES.length}`, t: E.t };
      }
    }
  }

  // polvo al derrapar en tierra
  if (Math.abs(vt) > 2.4 && (suelo.firme === 'tierra' || suelo.firme === 'campo')) {
    const p = polvo.find(q => q.t <= 0);
    if (p) {
      p.t = 0.75; p.m.visible = true;
      p.m.position.set(E.x - sin * 1.6 + (Math.random() - .5), y + 0.25, E.z - cos * 1.6 + (Math.random() - .5));
      p.v.set((Math.random() - .5) * 3, 1.4 + Math.random(), (Math.random() - .5) * 3);
      p.m.scale.setScalar(0.6 + Math.random() * 0.8);
    }
  }
  for (const p of polvo) {
    if (p.t <= 0) { p.m.visible = false; continue; }
    p.t -= dt;
    p.m.position.addScaledVector(p.v, dt);
    p.v.y -= 1.6 * dt;
    p.m.material.opacity = Math.max(0, p.t / 0.75) * 0.5;
  }

  // el visor carga las zonas segun donde este "a pie": lo llevamos con el coche
  M.pie.p.set(E.x, y + 1.65, E.z);

  R.estado = {
    t: E.t, vel: Math.hypot(E.vx, E.vz) * 3.6, calle: suelo.calle, firme: suelo.firme,
    agarre, m: suelo.m, largo: P.largo, control: E.control, controles: CONTROLES.length,
    acabado: E.acabado, golpe, x: E.x, z: E.z, y, rumbo: E.rumbo,
  };
  // con varios pasos por fotograma, un control podria pisar al anterior antes de
  // que el HUD lo lea: se encolan y el HUD los va sacando
  if (hito) R.cola.push(hito);
}

// Paso fijo: con el pueblo entero cargado el fotograma puede irse por debajo de
// 20 fps, y si la fisica va atada al fotograma el coche se arrastra. Se acumula
// el tiempo real y se dan pasos de 1/60 s, con tope para no congelar el bucle
// tras un parón largo (una zona que entra en HD, por ejemplo).
const DT = 1 / 60;
let antes = performance.now(), acumulado = 0;
function avanzar(ahora) {
  acumulado += Math.min(0.3, Math.max(0, (ahora - antes) / 1000));
  antes = ahora;
  let n = 0;
  while (acumulado >= DT && n < 14) { paso(DT); acumulado -= DT; n++; }
  if (n === 0 && !R.estado) paso(DT);
}

// ---------------------------------------------------------------- camara prestada
// El visor no deja su camara a la vista, asi que la pillamos al vuelo: three
// llama a camera.updateMatrixWorld() al empezar a dibujar, justo despues de que
// su bucle la haya colocado. Nos colgamos de ahi (de la instancia, porque en
// three los metodos del renderer son propios y parchear el prototipo no vale),
// corremos la fisica y la ponemos donde toca. Sin un fotograma de retraso.
function tomarCamara(cam) {
  const orig = cam.updateMatrixWorld.bind(cam);
  cam.updateMatrixWorld = function (forzar) {
    try {
      avanzar(performance.now());
      const y = coche.position.y;
      const sin = Math.sin(E.rumbo), cos = Math.cos(E.rumbo);
      const vel = Math.hypot(E.vx, E.vz);
      if (R.vista === 1) {                      // cenital
        cam.position.set(E.x, y + 130, E.z + 0.01);
        cam.lookAt(E.x, y, E.z);
      } else if (R.vista === 2) {               // capo
        cam.position.set(E.x + sin * 0.3, y + 1.3, E.z + cos * 0.3);
        cam.lookAt(E.x + sin * 30, y + 1.62, E.z + cos * 30);
      } else {                                  // persecucion
        const atras = 7.4 + vel * 0.1;
        const ox = E.x - sin * atras, oz = E.z - cos * atras;
        cam.position.set(ox, Math.max(cota(ox, oz) + 2.1, y + 2.9), oz);
        cam.lookAt(E.x + sin * 6, y + 1.2, E.z + cos * 6);
      }
    } catch (e) {
      if (!window.__rallyErr) { window.__rallyErr = String(e && e.stack || e); console.error(e); }
    }
    return orig(forzar);
  };
  R.cam = cam;
}
{
  const proto = THREE.Object3D.prototype;
  const orig = proto.updateMatrixWorld;
  proto.updateMatrixWorld = function (forzar) {
    if (this.isPerspectiveCamera) {
      proto.updateMatrixWorld = orig;           // fuera el parche global en cuanto la tenemos
      tomarCamara(this);
      return this.updateMatrixWorld(forzar);
    }
    return orig.call(this, forzar);
  };
}

R.listo = true;
