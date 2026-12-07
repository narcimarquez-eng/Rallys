// Coches de «Hacer coches» (narcimarquez-eng/Hacer-coches-): un .glb exportado con GLTFExporter.
//
// Lo que sale de allí (parametric_car.html → «⬇ Exportar GLB»):
//  · Metros, +Y arriba, el morro hacia +Z (eje delantero en z > 0), el suelo en y = 0 (las ruedas lo tocan).
//  · Raíz «LuxuryCar» con grupos Body, Cabin, FrontDetails, RearDetails, SideDetails, Interior y Wheels.
//  · Wheels tiene 4 grupos «Wheel» (al cargar: Wheel, Wheel_1…) con el origen en el centro de la rueda, en
//    (±ancho de vía/2, radio, ±eje). El nombre no dice cuál es cuál: se sabe por su posición.
//  · El conductor va en −x (asiento «SeatFront_-1», o «SeatCushionF_-1» en la versión antigua).
//  · Versión realista: cada rueda es «Wheel_FL/FR/RL/RR» (buje, con la pinza de freno) y dentro «WheelSpin_…», que gira.
//  · Trae luces puntuales (una por rueda y otra en la cabina) y, si había una zona seleccionada al exportar, la caja
//    azul de selección (malla en alambre sin nombre). Aquí se quitan; también las mallas con vértices NaN (algunas
//    piezas de detalle salen con medidas NaN).
//  · Camión 6x4: dos ejes traseros, «Wheel_RL/RR» y «Wheel_R2L/R2R» (para la física, un eje trasero en medio).
//  · Motos («Motorcycle»): «WheelSpin_F» y «WheelSpin_R»; el tren delantero cuelga de «Wheel_FL», cuyo eje Y local es
//    el de la dirección (con su lanzamiento). Aquí se les sienta un piloto y se inclinan en las curvas (colocarCoche).
// Cualquier otro .glb también vale: si no tiene ruedas con nombre se buscan por forma, y si no hay, el coche se mueve
// igual (sin ruedas animadas). Se escala a un largo creíble si viene en otras unidades.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const cargador = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function tieneNaN(geo) {
  const a = geo && geo.attributes && geo.attributes.position;
  if (!a) return false;
  for (let k = 0; k < a.array.length; k++) if (!Number.isFinite(a.array[k])) return true;
  return false;
}

// fuente: URL (string), ArrayBuffer (un .glb) o un THREE.Object3D ya hecho (los coches generados al momento).
// opciones: { girar180, escala }
export async function cargarCoche(fuente, opciones) {
  opciones = opciones || {};
  const raiz = fuente && fuente.isObject3D ? fuente
    : (typeof fuente === 'string' ? await cargador.loadAsync(fuente) : await cargador.parseAsync(fuente, '')).scene;
  // Limpieza
  const quitar = [];
  raiz.traverse(o => {
    if (o.isLight || o.isLine || o.isPoints) quitar.push(o); // luces y la caja de selección (líneas)
    else if (o.isMesh && (tieneNaN(o.geometry) || (o.material && o.material.wireframe))) quitar.push(o);
  });
  for (const o of quitar) o.parent && o.parent.remove(o);
  if (opciones.girar180) raiz.rotation.y = Math.PI;
  raiz.updateMatrixWorld(true);

  // Ruedas: por nombre, y si no, mallas o grupos casi cilíndricos cerca de las cuatro esquinas inferiores
  let ruedas = [];
  // Moto: dos ruedas en el plano x = 0 (no se sacan de su sitio: la delantera gira con la horquilla)
  let ruedaMotoF = null, ruedaMotoR = null, direccionMoto = null;
  raiz.traverse(o => {
    if (o.name === 'WheelSpin_F') ruedaMotoF = o; else if (o.name === 'WheelSpin_R') ruedaMotoR = o;
    else if (o.name === 'Wheel_FL' && !o.isMesh && !direccionMoto && /Moto|Motorcycle/.test((o.parent && o.parent.name) || '')) direccionMoto = o;
  });
  const esMoto = !!(ruedaMotoF && ruedaMotoR);
  if (esMoto) raiz.traverse(o => { if (/^SideStand/.test(o.name)) o.visible = false; }); // la pata de cabra
  // (en la versión realista del creador, «WheelSpin_FL»… es la parte que gira; la pinza de freno va aparte; el camión
  // 6x4 tiene además «WheelSpin_R2L/R2R»)
  if (!esMoto) raiz.traverse(o => { if (/^WheelSpin_(F|R|R2)[LR]$/.test(o.name)) ruedas.push(o); });
  if (esMoto) ruedas = [ruedaMotoF, ruedaMotoR];
  else if (ruedas.length < 4) { ruedas = []; raiz.traverse(o => { if (/^(wheel|rueda)(_\d+)?$/i.test(o.name) && !ruedas.some(r => isAncestro(r, o))) ruedas.push(o); }); }
  if (!esMoto && ruedas.length < 4) ruedas = buscarRuedasPorForma(raiz);
  const caja = new THREE.Box3();
  const cajaCuerpo = new THREE.Box3();
  raiz.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    caja.union(b);
    if (!ruedas.some(r => isAncestro(r, o))) cajaCuerpo.union(b);
  });
  // Escala: un coche mide entre 2,5 y 7 m; si no, se lleva a 4,3 m
  const largo0 = caja.max.z - caja.min.z, ancho0 = caja.max.x - caja.min.x;
  let escala = opciones.escala || 1;
  if (!opciones.escala && !esMoto && (Math.max(largo0, ancho0) < 2.2 || Math.max(largo0, ancho0) > 9)) escala = 4.3 / Math.max(largo0, ancho0);
  // modelo «de lado» (largo en x): se gira para que el largo vaya en z
  const deLado = !esMoto && ancho0 > largo0 * 1.3;

  const contenedor = new THREE.Group();
  const cuerpo = new THREE.Group(); // cabecea y se balancea; dentro va el modelo tal cual (con su giro y escala)
  contenedor.add(cuerpo);
  cuerpo.add(raiz);
  if (deLado) raiz.rotation.y += Math.PI / 2;
  raiz.scale.multiplyScalar(escala);
  contenedor.updateMatrixWorld(true);
  // Medidas con todo ya colocado; el suelo (lo más bajo de las ruedas o del coche) a y = 0
  const centros = ruedas.map(r => { const c = new THREE.Box3().setFromObject(r); return { obj: r, c: c.getCenter(new THREE.Vector3()), radio: (c.max.y - c.min.y) / 2, caja: c }; });
  const total = new THREE.Box3().setFromObject(raiz);
  const suelo = centros.length ? Math.min(...centros.map(w => w.caja.min.y)) : total.min.y;
  raiz.position.y -= suelo; contenedor.updateMatrixWorld(true);
  for (const w of centros) w.c.y -= suelo;
  total.setFromObject(raiz);

  let medidas;
  if (esMoto) {
    const [f, r] = centros;
    // la física va con cuatro ruedas: para la moto, una vía pequeña de mentira (el balanceo es su inclinación)
    medidas = { ejeDel: f.c.z, ejeTras: r.c.z, batalla: f.c.z - r.c.z, via: 0.5, radio: (f.radio + r.radio) / 2, moto: true };
  } else if (centros.length >= 4) {
    const zs = centros.map(w => w.c.z), xs = centros.map(w => Math.abs(w.c.x));
    // con dos ejes traseros (camión 6x4), el trasero de la física va entre los dos
    const zMax = Math.max(...zs), traseras = zs.filter(z => z < zMax - 0.5);
    const ejeDel = zMax, ejeTras = traseras.length ? traseras.reduce((a, b) => a + b, 0) / traseras.length : Math.min(...zs);
    medidas = { ejeDel, ejeTras, batalla: ejeDel - ejeTras, via: 2 * xs.reduce((a, b) => a + b, 0) / xs.length, radio: centros.reduce((a, w) => a + w.radio, 0) / centros.length };
  } else {
    const L = total.max.z - total.min.z;
    medidas = { ejeDel: total.max.z - L * 0.2, ejeTras: total.min.z + L * 0.2, batalla: L * 0.6, via: (total.max.x - total.min.x) * 0.85, radio: 0.33 };
  }
  Object.assign(medidas, {
    largo: total.max.z - total.min.z, ancho: total.max.x - total.min.x, alto: total.max.y - total.min.y,
    zCentro: (total.max.z + total.min.z) / 2, techo: total.max.y
  });
  // Ruedas: se sacan a un pivote propio (dirección y suspensión) en coordenadas del contenedor
  const piezasRueda = [];
  if (esMoto) centros.length = 0; // las ruedas de la moto se quedan en la moto (ver abajo)
  for (const w of centros) {
    const pivote = new THREE.Group();
    pivote.position.copy(w.c);
    const giro = new THREE.Group(); // gira con la dirección (Y) y rueda (X)
    giro.rotation.order = 'YXZ';
    pivote.add(giro);
    // mover la rueda dentro de «giro» conservando su posición en el mundo
    const mundo = w.obj.matrixWorld.clone();
    w.obj.parent.remove(w.obj);
    giro.add(w.obj);
    contenedor.add(pivote);
    contenedor.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(giro.matrixWorld).invert();
    w.obj.matrix.copy(inv.multiply(mundo)); w.obj.matrix.decompose(w.obj.position, w.obj.quaternion, w.obj.scale);
    piezasRueda.push({ pivote, giro, x: w.c.x, y: w.c.y, z: w.c.z, del: w.c.z > (medidas.ejeDel + medidas.ejeTras) / 2, izq: w.c.x > 0 });
  }
  // Cabina: el asiento del conductor (en Hacer coches, el delantero de −x) o, si no, una posición razonable
  let asiento = null;
  raiz.traverse(o => { if (!asiento && /^(SeatCushionF_-1|SeatFront_-1)/.test(o.name)) asiento = o; });
  let ojos;
  if (asiento) {
    const b = new THREE.Box3().setFromObject(asiento), c = b.getCenter(new THREE.Vector3());
    // «SeatFront» (versión realista) es el asiento entero, con respaldo: los ojos, a un metro del suelo del coche.
    // «SeatCushion» (antigua) es solo el cojín: los ojos, unos 72 cm por encima.
    const y = /^SeatFront/.test(asiento.name) ? b.min.y + 1.0 * escala : b.max.y + 0.72 * escala;
    ojos = new THREE.Vector3(c.x, Math.min(y, medidas.techo - 0.12 * escala), c.z - 0.12 * escala);
  } else {
    ojos = new THREE.Vector3(-medidas.via * 0.22, medidas.techo - 0.22, medidas.ejeTras + medidas.batalla * 0.45);
  }
  // Capó: sobre la base del parabrisas, mirando por encima del capó (que se ve abajo)
  const alturaEn = z => {
    const rayo = new THREE.Raycaster(new THREE.Vector3(0, medidas.techo + 1, z), new THREE.Vector3(0, -1, 0));
    const h = rayo.intersectObject(raiz, true).filter(g => !/glass|win|shield|roof/i.test(g.object.name));
    return h.length ? h[0].point.y : null;
  };
  // Si hay parabrisas («Windshield» en Hacer coches), justo delante de su base; si no, sobre el eje delantero
  let parabrisas = null;
  raiz.traverse(o => { if (!parabrisas && o.isMesh && /windshield|parabrisas/i.test(o.name)) parabrisas = new THREE.Box3().setFromObject(o); });
  let capo;
  if (esMoto) capo = null; // (la moto pone el suyo)
  else if (parabrisas) capo = new THREE.Vector3(0, parabrisas.min.y + 0.32 * escala, parabrisas.max.z + 0.12 * escala);
  else {
    const altoCapo = alturaEn(medidas.ejeDel) || medidas.techo * 0.65;
    capo = new THREE.Vector3(0, Math.min(medidas.techo - 0.05, altoCapo + 0.42), medidas.ejeDel - medidas.batalla * 0.15);
  }

  let moto = null;
  if (esMoto) {
    moto = prepararMoto(raiz, cuerpo, ruedaMotoF, ruedaMotoR, direccionMoto, medidas);
    ojos = moto.ojos; capo = moto.capo;
  }

  raiz.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = true; } });
  // Puntos de las cámaras de capó y cabina, pegados a la carrocería (cabecean y se balancean con ella)
  const anclaCabina = new THREE.Object3D(); anclaCabina.position.copy(ojos); cuerpo.add(anclaCabina);
  const anclaCapo = new THREE.Object3D(); anclaCapo.position.copy(capo); cuerpo.add(anclaCapo);
  return { objeto: contenedor, carroceria: cuerpo, ruedas: piezasRueda, medidas, ojos, capo, anclaCabina, anclaCapo, moto };
}

function isAncestro(a, o) { while (o) { if (o === a) return true; o = o.parent; } return false; }

function buscarRuedasPorForma(raiz) {
  const cands = [];
  raiz.traverse(o => {
    if (!o.isMesh) return;
    const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3());
    // casi redonda vista de lado (y ≈ z) y estrecha (x pequeña)
    if (s.y > 0.2 && Math.abs(s.y - s.z) < s.y * 0.15 && s.x < s.y * 0.8) cands.push({ o, b, s });
  });
  cands.sort((a, b) => b.s.y - a.s.y);
  const out = [];
  for (const c of cands) {
    const cen = c.b.getCenter(new THREE.Vector3());
    if (out.some(w => w.cen.distanceTo(cen) < c.s.y)) continue;
    out.push({ o: c.o, cen });
    if (out.length === 4) break;
  }
  return out.length === 4 ? out.map(w => w.o) : [];
}

// Coloca el modelo con el estado de la física (coche: Coche de coche.js). modelo: lo que devuelve cargarCoche.
// El contenedor va a la altura de la base y gira con el rumbo; la carrocería cabecea y se balancea; cada rueda baja
// o sube con su suspensión, gira con la dirección y rueda.
export function colocarCoche(modelo, coche) {
  const o = modelo.objeto;
  o.position.set(coche.x, coche.y, coche.z);
  // el centro de gravedad de la física está en z = cdgZ del modelo
  const s = Math.sin(coche.rumbo), c = Math.cos(coche.rumbo);
  o.position.x -= coche.cdgZ * s; o.position.z -= coche.cdgZ * c;
  o.rotation.order = 'YXZ';
  o.rotation.set(0, coche.rumbo, 0);
  // cabeceo y balanceo alrededor del centro de gravedad
  const car = modelo.carroceria;
  car.rotation.order = 'YXZ';
  const pivoteZ = coche.cdgZ, pivoteY = coche.p.alturaCdg;
  car.rotation.x = -coche.cab; car.rotation.z = coche.bal;
  // compensar para que gire alrededor del cdg y no del origen del modelo (la moto se inclina sobre la línea de
  // contacto de las ruedas, en el suelo)
  const q = new THREE.Quaternion().setFromEuler(car.rotation);
  const piv = new THREE.Vector3(0, modelo.moto ? 0 : pivoteY, pivoteZ);
  const rot = piv.clone().applyQuaternion(q);
  car.position.copy(piv).sub(rot);
  if (modelo.moto) {
    const mt = modelo.moto;
    // la suspensión de la física sube y baja toda la moto (el suelo, bajo las ruedas)
    car.position.y += ((coche.ruedas[0].y + coche.ruedas[2].y) / 2 - coche.y - coche.m.radio);
    mt.ruedaF.rotation.x = coche.ruedas[0].vueltas; mt.ruedaR.rotation.x = coche.ruedas[2].vueltas;
    // el manillar: el ángulo de las ruedas de la física, menos a alta velocidad (la moto gira inclinándose)
    if (mt.direccion) mt.direccion.quaternion.copy(mt.qDireccion).multiply(_q.setFromAxisAngle(_y, coche.giro * mt.factorGiro));
  }
  for (let k = 0; k < modelo.ruedas.length; k++) {
    const w = modelo.ruedas[k];
    // rueda física que le toca (0 DI, 1 DD, 2 TI, 3 TD)
    const f = coche.ruedas[(w.del ? 0 : 2) + (w.izq ? 0 : 1)];
    w.pivote.position.y = f.y - coche.y;
    w.giro.rotation.y = w.del ? coche.giro : 0;
    w.giro.rotation.x = f.vueltas;
  }
}

const _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 1, 0);

// Moto: deja las ruedas en su sitio (la delantera gira con la horquilla), le sienta un piloto entre el asiento, el
// manillar y las estriberas, y pone la cámara de «cabina» en el casco y la de «capó» sobre el manillar.
function prepararMoto(raiz, cuerpo, ruedaF, ruedaR, direccion, medidas) {
  cuerpo.updateMatrixWorld(true);
  const enCuerpo = o => { const b = new THREE.Box3(); o.traverse(m => { if (m.isMesh && m.visible) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); } }); return b; };
  const buscar = re => { let r = null; raiz.traverse(o => { if (!r && re.test(o.name)) r = o; }); return r; };
  const L = medidas.batalla;
  const asientoO = buscar(/^RiderSeat/), manillarO = buscar(/^Grips$/) || buscar(/^Handlebar/), estriberasO = buscar(/^Footpegs$/);
  const asiento = asientoO ? enCuerpo(asientoO) : null, manillar = manillarO ? enCuerpo(manillarO) : null, estriberas = estriberasO ? enCuerpo(estriberasO) : null;
  const zM = medidas.ejeTras + L / 2;
  const puno = manillar ? new THREE.Vector3(Math.max(0.28, manillar.max.x - 0.05), (manillar.min.y + manillar.max.y) / 2, (manillar.min.z + manillar.max.z) / 2)
    : new THREE.Vector3(0.33, 1.0, medidas.ejeDel - L * 0.25);
  const pie = estriberas ? new THREE.Vector3(Math.max(0.16, estriberas.max.x - 0.04), (estriberas.min.y + estriberas.max.y) / 2 + 0.03, (estriberas.min.z + estriberas.max.z) / 2)
    : new THREE.Vector3(0.18, 0.36, zM - 0.1);
  // cadera: sobre el asiento, a unos 55 cm por detrás de los puños (dentro del asiento)
  let cadera;
  if (asiento) {
    const z = Math.max(asiento.min.z + 0.12, Math.min(asiento.max.z - 0.08, puno.z - 0.56));
    cadera = new THREE.Vector3(0, asiento.max.y + 0.09, z);
  } else cadera = new THREE.Vector3(0, puno.y - 0.12, puno.z - 0.56);
  const piloto = new THREE.Group(); piloto.name = 'Piloto';
  const mono = new THREE.MeshStandardMaterial({ color: 0x23272f, roughness: 0.62, metalness: 0.05 });
  const casco = new THREE.MeshStandardMaterial({ color: 0xe8541e, roughness: 0.25, metalness: 0.1 });
  const visera = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.08, metalness: 0.6 });
  const botas = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 });
  const hueso = (a, b, r, mat, nombre) => {
    const largo = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, largo), 4, 10), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_y, b.clone().sub(a).normalize());
    m.name = nombre; piloto.add(m); return m;
  };
  // tronco: de la cadera hacia los puños, inclinado según lo lejos que estén (en las deportivas, casi tumbado)
  const dz = puno.z - cadera.z, alcance = Math.hypot(dz, puno.y - cadera.y);
  const tronco = 0.56, brazo = 0.56;
  const inclin = Math.max(0.12, Math.min(1.05, Math.acos(Math.max(-1, Math.min(1, (tronco * tronco + alcance * alcance - brazo * brazo) / (2 * tronco * alcance)))) + Math.atan2(puno.y - cadera.y, dz)));
  const hombros = new THREE.Vector3(0, cadera.y + Math.sin(inclin) * tronco, cadera.z + Math.cos(inclin) * tronco * 0.92);
  hueso(cadera, hombros, 0.17, mono, 'PilotoTronco');
  const cuello = hombros.clone().add(new THREE.Vector3(0, 0.1, 0.03));
  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 14), casco); cabeza.name = 'PilotoCasco';
  cabeza.position.copy(cuello).add(new THREE.Vector3(0, 0.12, 0.04)); piloto.add(cabeza);
  // visera: un trozo de esfera algo mayor, delante (phi = π/2 es +z en SphereGeometry)
  const vis = new THREE.Mesh(new THREE.SphereGeometry(0.149, 18, 10, Math.PI / 2 - 0.85, 1.7, 1.05, 0.62), visera); vis.name = 'PilotoVisera';
  vis.position.copy(cabeza.position); piloto.add(vis);
  for (const s of [1, -1]) {
    const h = hombros.clone().setX(s * 0.19), p = puno.clone().setX(s * puno.x);
    // codo: a medio camino, un poco hacia fuera y abajo
    const codo = h.clone().lerp(p, 0.5).add(new THREE.Vector3(s * 0.08, -0.06, 0));
    hueso(h, codo, 0.06, mono, 'PilotoBrazo'); hueso(codo, p, 0.052, mono, 'PilotoAntebrazo');
    const cad = cadera.clone().setX(s * 0.12), pe = pie.clone().setX(s * pie.x);
    // rodilla: delante, abrazando el depósito
    const rodilla = cad.clone().lerp(pe, 0.45).add(new THREE.Vector3(s * 0.07, 0.12, 0.3));
    hueso(cad, rodilla, 0.085, mono, 'PilotoMuslo'); hueso(rodilla, pe, 0.065, botas, 'PilotoPierna');
  }
  piloto.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  cuerpo.add(piloto);
  const qDireccion = direccion ? direccion.quaternion.clone() : null;
  return {
    ruedaF, ruedaR, direccion, qDireccion, piloto, factorGiro: 0.55,
    ojos: cabeza.position.clone().add(new THREE.Vector3(0, 0.02, 0.16)),
    capo: new THREE.Vector3(0, Math.max(puno.y, hombros.y - 0.1) + 0.12, puno.z + 0.12)
  };
}
