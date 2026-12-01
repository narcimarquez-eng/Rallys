// Dibujo 3D de un escenario con three.js. Lo usan el editor (index.html) y el visor (visor.html).
// Cada tipo de elemento tiene una función de dibujo registrada en DIBUJOS: para añadir tipos nuevos basta con
// registrarTipo() en escenario-core.js y registrarDibujo() aquí.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Vegetacion } from './vegetacion.js';
import { Pradera } from './pradera.js';
import { cargarGeneradorPueblos, construirPueblo, reservasDePueblo } from './pueblos3d.js';
import { geoRocaForma, materialRoca, piedrasDe, tinteRoca, formaAzar, setPBRRocas } from './rocas.js';
import { materialAgua, materialLava, ponerHondura, EntornoAgua } from './agua.js';
import { CieloFoto } from './cielo-foto.js';
import { CieloDinamico } from './cielo-dinamico.js';
import { cargarSuelos, crearMezcla, actualizarMezcla, materialTerreno, materialCamino, escalaCamino, uvEnMetros, CAPAS, CAPA_MATERIAL } from './suelos.js';
import {
  PILARES_DEFECTO, PILARES_META, PERFILES_RENDIMIENTO, BIOMAS_PBR,
  normalizarPilares, esTodoFotorrealista, esSinRealismo,
  crearLuzRebote, direccionSolRasante, actualizarLuzRebote,
  SistemaSombrasCascada, MonitorFPS,
  categoriaDeTextura, asegurarUV2, vincularMaterialPBR, estadoPolyHaven,
  setPackPBR, limpiarCachePolyHaven,
  crearCajaBiselada, crearSombraContactoAO,
  calcularDensidadFogExp2, crearAtmosferaVolumetrica, actualizarAtmosferaVolumetrica,
  aplicarPostprocesado
} from './fotorrealismo.js';
import { PipelinePostprocesado, crearOverlayComparador } from './postprocesado.js';
import { MundoSDK, FISICA_MATERIAL, FISICA_CAMINO } from './mundo-sdk.js';
import { SistemaClima, AudioEntorno } from './clima-audio.js';
export {
  PILARES_DEFECTO, PILARES_META, PERFILES_RENDIMIENTO, BIOMAS_PBR,
  normalizarPilares, esTodoFotorrealista, esSinRealismo,
  estadoPolyHaven, limpiarCachePolyHaven, crearOverlayComparador,
  MundoSDK, FISICA_MATERIAL, FISICA_CAMINO, SistemaClima, AudioEntorno
};

const E = window.Escenario;
const DEG = Math.PI / 180;
const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r; // MUNDOS_BASE: carpeta de esta copia (p. ej. 'vendor/mundos/')

// ---------------------------------------------------------------------------
// Utilidades de geometría con color por vértice
// ---------------------------------------------------------------------------
function pintarGeo(geo, color, variacion, semilla) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color), n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const rnd = E.mulberry32(semilla || 7);
  for (let k = 0; k < n; k += 3) {
    const v = variacion ? 1 + (rnd() - 0.5) * variacion : 1;
    for (let q = 0; q < 3 && k + q < n; q++) { arr[(k + q) * 3] = c.r * v; arr[(k + q) * 3 + 1] = c.g * v; arr[(k + q) * 3 + 2] = c.b * v; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}
function unir(geos) { const g = mergeGeometries(geos, false); g.computeVertexNormals(); return g; }
function mover(geo, x, y, z) { geo.translate(x, y, z); return geo; }

// Árboles a 10 m de alto (se escalan): una geometría por especie con tronco y copa en colores
const GEO_ARBOL = {};
function geoArbol(especie) {
  if (GEO_ARBOL[especie]) return GEO_ARBOL[especie];
  const T = '#6b4a2f', partes = [];
  switch (especie) {
    case 'pino':
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.25, 0.4, 4, 6), 0, 2, 0), T, 0.1));
      partes.push(pintarGeo(mover(new THREE.ConeGeometry(2.6, 4.5, 7), 0, 4.6, 0), '#2f5d33', 0.18, 1));
      partes.push(pintarGeo(mover(new THREE.ConeGeometry(2.0, 3.8, 7), 0, 6.6, 0), '#356a39', 0.18, 2));
      partes.push(pintarGeo(mover(new THREE.ConeGeometry(1.3, 3.0, 7), 0, 8.5, 0), '#3b7440', 0.18, 3));
      break;
    case 'abeto':
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.2, 0.35, 3, 6), 0, 1.5, 0), T, 0.1));
      partes.push(pintarGeo(mover(new THREE.ConeGeometry(2.2, 8.5, 8), 0, 5.6, 0), '#24472c', 0.2, 4));
      break;
    case 'palmera': {
      const tr = new THREE.CylinderGeometry(0.22, 0.38, 9, 6, 6);
      const p = tr.attributes.position;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k) + 4.5; p.setX(k, p.getX(k) + Math.pow(y / 9, 2) * 1.4); }
      partes.push(pintarGeo(mover(tr, 0, 4.5, 0), '#8a6b45', 0.15));
      for (let h = 0; h < 7; h++) {
        const hoja = new THREE.ConeGeometry(0.6, 4.2, 4, 1);
        hoja.scale(1, 1, 0.25); hoja.rotateZ(-Math.PI / 2 + 0.55); hoja.translate(2, 0, 0); hoja.rotateY(h / 7 * Math.PI * 2);
        partes.push(pintarGeo(mover(hoja, 1.4, 9, 0), h % 2 ? '#3f8a3a' : '#4f9a40', 0.15, h));
      }
      break;
    }
    case 'abedul':
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.18, 0.3, 6.5, 6), 0, 3.25, 0), '#e8e4da', 0.08));
      partes.push(pintarGeo(mover(new THREE.IcosahedronGeometry(2.2, 1), 0, 7.2, 0).scale(1, 1.35, 1), '#7fae4a', 0.2, 5));
      break;
    case 'seco':
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.2, 0.45, 7, 5), 0, 3.5, 0), '#5a4636', 0.1));
      for (let r = 0; r < 4; r++) { const b = new THREE.CylinderGeometry(0.06, 0.14, 3, 4); b.rotateZ(0.9); b.translate(1.1, 5 + r * 0.6, 0); b.rotateY(r * 1.7); partes.push(pintarGeo(b, '#5a4636', 0.1)); }
      break;
    case 'cactus':
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.55, 0.6, 6, 8), 0, 3, 0), '#4f8a43', 0.12));
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.35, 0.35, 2.2, 7), 1.1, 3.6, 0), '#4f8a43', 0.12));
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.35, 0.35, 1.0, 7).rotateZ(Math.PI / 2), 0.6, 2.6, 0), '#4f8a43', 0.12));
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.3, 0.3, 1.8, 7), -1.0, 4.2, 0), '#4f8a43', 0.12));
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 7).rotateZ(Math.PI / 2), -0.5, 3.4, 0), '#4f8a43', 0.12));
      break;
    default: // roble
      partes.push(pintarGeo(mover(new THREE.CylinderGeometry(0.35, 0.55, 4.5, 6), 0, 2.25, 0), T, 0.1));
      partes.push(pintarGeo(mover(new THREE.IcosahedronGeometry(3.0, 1), 0, 6.6, 0), '#4c7d32', 0.22, 6));
      partes.push(pintarGeo(mover(new THREE.IcosahedronGeometry(2.0, 1), 1.6, 5.6, 0.8), '#558a37', 0.22, 7));
      partes.push(pintarGeo(mover(new THREE.IcosahedronGeometry(1.9, 1), -1.5, 5.9, -0.6), '#477530', 0.22, 8));
  }
  return (GEO_ARBOL[especie] = unir(partes));
}
// Especie que se dibuja: las de modelo .glb pasan a su versión sencilla si los árboles realistas están desactivados
function especieReal(sp, ctx) { const g = E.ARBOLES_GLB[sp]; return g && !ctx.realistas ? g.sencillo : sp; }
function mezcla(ctx) { return (E.MEZCLA_BIOMA[ctx.esc.terreno.bioma] || E.MEZCLA_BIOMA.templado).map(sp => especieReal(sp, ctx)); }
// Árbol con modelo: lo dibuja la vegetación por instancias; el elemento solo lleva un cilindro invisible para poder tocarlo
function arbolesGlb(el, ctx, lista) {
  const g = new THREE.Group();
  ctx.vegetacion.registrar(el.id, lista);
  g.userData.alQuitar = () => ctx.vegetacion.quitar(el.id);
  return g;
}

// Rocas: 4 variantes de radio 1
const GEO_ROCA = [];
function geoRoca(v) {
  v = v % 4;
  if (GEO_ROCA[v]) return GEO_ROCA[v];
  const g = new THREE.IcosahedronGeometry(1, 1);
  const N = E.crearRuido(31 + v * 17), p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const f = 1 + N.ruido(x * 1.7 + v, z * 1.7 + y) * 0.35;
    p.setXYZ(k, x * f * (1 + v * 0.1), Math.max(-0.3, y * f * 0.65), z * f);
  }
  g.translate(0, 0.25, 0);
  return (GEO_ROCA[v] = unir([pintarGeo(g, '#ffffff', 0.25, v + 3)]));
}

// Rampa (cuña) de ancho x alto x largo, con la base en y = 0 y la subida hacia +z
function geoRampa(ancho, alto, largo) {
  const a = ancho / 2, l = largo / 2;
  const v = [
    -a, 0, -l, a, 0, -l, a, 0, l, -a, 0, l, // base
    -a, alto, l, a, alto, l // arista alta
  ];
  const idx = [0, 2, 1, 0, 3, 2, /* base */ 0, 1, 5, 0, 5, 4, /* rampa */ 3, 4, 5, 3, 5, 2, /* trasera */ 0, 4, 3, /* lado */ 1, 2, 5];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  const ng = g.toNonIndexed(); ng.computeVertexNormals();
  return ng;
}

// Texturas pequeñas generadas en un lienzo
function texturaRuido(tam, base, amp, semilla) {
  const c = document.createElement('canvas'); c.width = c.height = tam;
  const ctx = c.getContext('2d'), img = ctx.createImageData(tam, tam);
  const N = E.crearRuido(semilla || 5);
  for (let y = 0; y < tam; y++) for (let x = 0; x < tam; x++) {
    // ruido periódico: suma de dos octavas sobre un toro
    const a = x / tam * Math.PI * 2, b = y / tam * Math.PI * 2;
    const n = N.fbm(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + Math.cos(b) * 3, 4) * 0.6 + N.ruido(Math.sin(b) * 9 + 3, Math.cos(a) * 9) * 0.4;
    const v = Math.max(0, Math.min(255, base + n * amp));
    const k = (y * tam + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function texturaAjedrez() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) { ctx.fillStyle = (x + y) % 2 ? '#111' : '#fff'; ctx.fillRect(x * 16, y * 16, 16, 16); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  return t;
}
export function crearEtiqueta(texto, opts) {
  opts = opts || {};
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  const fs = 44;
  ctx.font = `bold ${fs}px system-ui, sans-serif`;
  const w = Math.ceil(ctx.measureText(texto).width) + 36;
  c.width = w; c.height = fs + 26;
  ctx.font = `bold ${fs}px system-ui, sans-serif`;
  ctx.fillStyle = opts.fondo || 'rgba(15,20,30,0.72)';
  const r = 16; ctx.beginPath(); ctx.roundRect(0, 0, w, c.height, r); ctx.fill();
  ctx.fillStyle = opts.color || '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(texto, 18, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: opts.depthTest !== false, transparent: true }));
  const alto = opts.alto || 3;
  s.scale.set(alto * w / c.height, alto, 1);
  s.renderOrder = 10;
  if (opts.tamPantalla) { s.material.sizeAttenuation = false; s.scale.set(opts.tamPantalla * w / c.height, opts.tamPantalla, 1); }
  return s;
}
function texturaTexto(texto, fondo, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = fondo; ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 12; ctx.strokeRect(6, 6, 500, 244);
  ctx.fillStyle = color || '#fff8e8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let fs = 90; ctx.font = `bold ${fs}px Georgia, serif`;
  while (ctx.measureText(texto).width > 470 && fs > 20) { fs -= 6; ctx.font = `bold ${fs}px Georgia, serif`; }
  ctx.fillText(texto, 256, 132);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BLANCO_SUELO = new THREE.Color(1.02, 1.02, 1.0);
const COLOR_VEG = { hierba: new THREE.Color('#8fe04a'), trigo: new THREE.Color('#f0c43a'), flores: new THREE.Color('#ef5fae'), hierbaAlta: new THREE.Color('#2f8f3a'), bambu: new THREE.Color('#b6ef6a'), juncos: new THREE.Color('#3b7a52') };
const COLOR_AREA = { pueblo: '#f5c542', zona: '#e74c3c', bosque: '#2ecc71', rocas: '#95a5a6', riscos: '#c08a52', lago: '#3498db' };
const COLOR_ZONA = { caza: '#e67e22', elite: '#9b59b6', jefe: '#c0392b', pvp: '#e84393', segura: '#2ecc71', arena: '#3498db' };

// ---------------------------------------------------------------------------
// Registro de dibujos por tipo de elemento
// ---------------------------------------------------------------------------
export const DIBUJOS = {};
export function registrarDibujo(tipo, fn) { DIBUJOS[tipo] = fn; }

const matCache = new Map();
function mat(color, extra) {
  const k = color + JSON.stringify(extra || {});
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85 }, extra || {})));
  return matCache.get(k);
}
const MAT_VC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
const MAT_VC_SUAVE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
function malla(geo, material, sombra) { const m = new THREE.Mesh(geo, material); m.castShadow = sombra !== false; m.receiveShadow = true; return m; }

// Formas básicas: color y, si se elige, una foto de la biblioteca repetida cada ~1,5 m (no se estira con el tamaño)
const matForma = (p, color) => p.textura ? matFoto(p.textura, color || p.color) : mat(color || p.color);
const geoForma = (g, p) => asegurarUV2(p.textura ? uvEnMetros(g, p.repeticion || 1.5) : g);
registrarDibujo('caja', (el, ctx) => {
  const p = el.props, g = new THREE.Group();
  const geo = ctx.geometria ? crearCajaBiselada(p.ancho, p.alto, p.fondo, 0.08, p.repeticion || 1.5) : geoForma(new THREE.BoxGeometry(p.ancho, p.alto, p.fondo), p);
  const m = malla(geo, matForma(p)); m.position.y = p.alto / 2; g.add(m);
  if (ctx.geometria) g.add(crearSombraContactoAO(p.ancho, p.fondo));
  return g;
});
// Plataformas con el aspecto del decorado (props.estilo):
//   'islote': roca con la piedra de las paredes del terreno y césped encima (la foto de la hierba del suelo)
//   'piedra': piedra plana para cruzar el agua · 'madera': tablones (repisas, balsas) · sin estilo: caja de colores
const TEX_PLAT = {};
function texPlat(nombre) {
  if (!TEX_PLAT[nombre]) { const t = new THREE.TextureLoader().load(rutaMundos('assets/rocas/' + nombre + '.jpg')); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; TEX_PLAT[nombre] = t; }
  return TEX_PLAT[nombre];
}
const GEO_PLAT = {};
function geoRocaBocaAbajo(forma, v) { // roca con la cara plana arriba (y = 0) y el resto colgando
  const k = forma + v;
  if (!GEO_PLAT[k]) { const g = geoRocaForma(forma, v).clone().rotateX(Math.PI); g.computeBoundingBox(); g.translate(0, -g.boundingBox.max.y, 0); g.computeBoundingBox(); GEO_PLAT[k] = g; }
  return GEO_PLAT[k];
}
// Capa de arriba del islote con el suelo del bioma (props.suelo = id de material: 2 hierba seca, 5 arena, 6 nieve,
// 11 ceniza…): la misma foto que el terreno (celda del atlas). Mientras carga, el color del material.
const MAT_SUELO_ISLOTE = {};
function matSueloIslote(id) {
  if (MAT_SUELO_ISLOTE[id]) return MAT_SUELO_ISLOTE[id];
  const def = E.MATERIALES.find(m => m.id === +id), m = new THREE.MeshStandardMaterial({ color: def ? def.color : '#7a8a5a', roughness: 0.95 });
  const capa = CAPAS[CAPA_MATERIAL[id]];
  if (capa && capa.atlas != null) cargarSuelos().then(s => { m.map = s.atlasCelda(capa.atlas); m.color.set('#ffffff'); m.needsUpdate = true; }).catch(() => {});
  return (MAT_SUELO_ISLOTE[id] = m);
}
function plataformaNatural(el) {
  const p = el.props, g = new THREE.Group(), h = E.hashTexto(el.id), top = p.grosor;
  if (p.estilo === 'madera') {
    const mat = matFoto('madera/t03', '#b08a63');
    const n = Math.max(3, Math.round(p.ancho / 0.5));
    for (let k = 0; k < n; k++) {
      const tb = malla(uvEnMetros(new THREE.BoxGeometry(p.ancho / n - 0.04, 0.16, p.fondo * (0.96 + ((h >> k) & 1) * 0.04)), 1), mat);
      tb.position.set(-p.ancho / 2 + (k + 0.5) * p.ancho / n, top - 0.08, 0); tb.rotation.z = (((h >> (k + 3)) & 3) - 1.5) * 0.006; g.add(tb);
    }
    for (const sz of [-1, 1]) { const vg = malla(uvEnMetros(new THREE.BoxGeometry(p.ancho, 0.18, 0.22), 1), matFoto('madera/t05', '#8a6a4a')); vg.position.set(0, top - 0.25, sz * p.fondo * 0.32); g.add(vg); }
    return g;
  }
  const roca = geoRocaBocaAbajo(p.estilo === 'piedra' ? 'losa' : 'canto', h % 3), bb = roca.boundingBox;
  const sx = p.ancho / (bb.max.x - bb.min.x) * 1.04, sz = p.fondo / (bb.max.z - bb.min.z) * 1.04;
  const hondo = p.estilo === 'piedra' ? Math.max(1.2, p.grosor * 1.6) : Math.max(2.2, Math.min(p.ancho, p.fondo) * 0.75);
  const mr = malla(roca, materialRoca(p.piedra || 'granito'));
  mr.scale.set(sx, hondo / (bb.max.y - bb.min.y), sz);
  mr.position.y = p.estilo === 'piedra' ? top : top - 0.3;
  g.add(mr);
  if (p.estilo === 'islote') { // césped y una capa de tierra encima de la roca
    const forma = new THREE.Shape(), n = 14;
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, rr = 1 + Math.sin(a * 3 + h) * 0.05; const x = Math.cos(a) * p.ancho / 2 * rr * 1.02, z = Math.sin(a) * p.fondo / 2 * rr * 1.02; if (k) forma.lineTo(x, z); else forma.moveTo(x, z); }
    const capa = new THREE.ExtrudeGeometry(forma, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.12, bevelSegments: 2 }).rotateX(Math.PI / 2);
    capa.translate(0, top, 0);
    capa.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(capa.attributes.position.count * 3).fill(0.9), 3)); // el material de roca usa color por vértice
    const uv = capa.attributes.uv, pos = capa.attributes.position;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2.5, pos.getZ(i) / 2.5);
    const mc = p.suelo ? matSueloIslote(p.suelo) : new THREE.MeshStandardMaterial({ map: texPlat('cesped'), roughness: 0.95 });
    const malCapa = new THREE.Mesh(capa, [mc, materialRoca(p.piedra || 'granito')]); // césped arriba, el canto de la misma roca malCapa.castShadow = malCapa.receiveShadow = true;
    g.add(malCapa);
  }
  return g;
}
// Plataforma que se mueve (props.movimiento): el dibujo se desplaza cada fotograma con la misma fórmula que el juego
function conMovimiento(el, g) {
  const mv = el.props.movimiento; if (!mv) return g;
  const fuera = new THREE.Group(); fuera.add(g);
  const a = (el.rotY || 0) * DEG, c = Math.cos(a), sn = Math.sin(a);
  fuera.userData.animar = t => {
    const w = 2 * Math.PI * (t / mv.periodo + (mv.fase || 0));
    const o = mv.tipo === 'circular' ? [mv.amplitud * Math.cos(w), 0, mv.amplitud * Math.sin(w)] : (mv.eje || [1, 0, 0]).map(v => v * mv.amplitud * Math.sin(w));
    g.position.set(o[0] * c - o[2] * sn, o[1], o[0] * sn + o[2] * c); // del mundo a los ejes del elemento (girado rotY)
  };
  return fuera;
}
registrarDibujo('plataforma', (el, ctx) => {
  if (el.props.estilo && el.props.estilo !== 'color') return conMovimiento(el, plataformaNatural(el));
  const p = el.props, g = new THREE.Group();
  const geoC = ctx.geometria ? crearCajaBiselada(p.ancho, p.grosor * 0.8, p.fondo, 0.06, p.repeticion || 1.5) : geoForma(new THREE.BoxGeometry(p.ancho, p.grosor * 0.8, p.fondo), p);
  const cuerpo = malla(geoC, matForma(p)); cuerpo.position.y = p.grosor * 0.4;
  const geoT = ctx.geometria ? crearCajaBiselada(p.ancho + 0.1, p.grosor * 0.2, p.fondo + 0.1, 0.03, 1.5) : asegurarUV2(new THREE.BoxGeometry(p.ancho + 0.1, p.grosor * 0.2, p.fondo + 0.1));
  const tapa = malla(geoT, mat(p.borde)); tapa.position.y = p.grosor * 0.9;
  g.add(cuerpo, tapa);
  if (ctx.geometria) g.add(crearSombraContactoAO(p.ancho, p.fondo));
  return g;
});
registrarDibujo('rampa', (el) => { const p = el.props; return malla(geoForma(geoRampa(p.ancho, p.alto, p.largo), p), matForma(p)); });
registrarDibujo('cilindro', (el) => { const p = el.props; const m = malla(geoForma(new THREE.CylinderGeometry(p.radio, p.radio, p.alto, 24), p), matForma(p)); m.position.y = p.alto / 2; return m; });
registrarDibujo('esfera', (el) => { const p = el.props; const m = malla(new THREE.SphereGeometry(p.radio, 24, 16), mat(p.color)); m.position.y = p.radio; return m; });
registrarDibujo('muro', (el, ctx) => {
  const p = el.props, g = new THREE.Group();
  const geo = ctx.geometria ? crearCajaBiselada(p.largo, p.alto, p.grosor, 0.07, p.repeticion || 1.5) : geoForma(new THREE.BoxGeometry(p.largo, p.alto, p.grosor), p);
  const m = malla(geo, matForma(p)); m.position.y = p.alto / 2 - 0.3; g.add(m);
  if (ctx.geometria) g.add(crearSombraContactoAO(p.largo, p.grosor));
  return g;
});
registrarDibujo('arbol', (el, ctx) => {
  const sp = especieReal(el.props.especie, ctx), glb = E.ARBOLES_GLB[sp];
  if (!glb) { const m = malla(geoArbol(sp), MAT_VC); m.scale.setScalar((el.props.alto || 9) / 10); return m; }
  const datos = () => [{ e: sp, x: el.x, y: E.alturaEn(ctx.esc, el.x, el.z) + (el.y || 0) - 0.15, z: el.z, alto: (el.props.alto || glb.alto) * (el.escala || 1), rot: (el.rotY || 0) * DEG, tinte: 1 }];
  const g = arbolesGlb(el, ctx, datos());
  const alto = (el.props.alto || glb.alto);
  const toque = new THREE.Mesh(new THREE.CylinderGeometry(alto * 0.22, alto * 0.22, alto, 8).translate(0, alto / 2, 0), new THREE.MeshBasicMaterial({ visible: false }));
  g.add(toque);
  g.userData.alColocar = () => ctx.vegetacion.registrar(el.id, datos());
  return g;
});
registrarDibujo('roca', (el, ctx) => {
  const h = E.hashTexto(el.id), p = el.props;
  const forma = !p.forma || p.forma === 'variada' ? formaAzar((h % 1000) / 1000) : p.forma;
  const ps = piedrasDe(p.piedra, h), mat = materialRoca(ps[h % ps.length], 0, tinteRoca(p.color));
  const m = malla(geoRocaForma(forma, h % 3), mat);
  m.scale.setScalar(p.tam); m.rotation.y = (h % 360) * DEG; void ctx; return m;
});

// Dispersión en un área (bosque, pedregal) con InstancedMesh; la altura sigue al terreno.
function dispersar(el, ctx, cantidad, crearInstancias) {
  const rng = E.crearAzar(el.props.semilla || 1), r = el.props.radio, esc = ctx.esc;
  const pts = [];
  const agua = esc.terreno.agua.activa ? esc.terreno.agua.nivel : -Infinity;
  const caminos = ctx.muestrasCaminos();
  const holgura = el.props.holgura || 0; // metros libres de más a los lados de los caminos (bosques junto a la pista)
  for (let k = 0; k < cantidad * 3 && pts.length < cantidad; k++) {
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * r;
    const x = el.x + Math.cos(a) * d, z = el.z + Math.sin(a) * d;
    if (!E.dentro(esc, x, z)) continue;
    const h = E.alturaEn(esc, x, z);
    if (h < agua + 0.6) continue;
    if (caminos.some(c => c.cerca(x, z, holgura))) continue;
    pts.push({ x, z, y: h, s: rng.next(), rot: rng.next() * Math.PI * 2, v: rng.next() });
  }
  return crearInstancias(pts, rng);
}
registrarDibujo('bosque', (el, ctx) => {
  const p = el.props, area = Math.PI * p.radio * p.radio;
  const n = Math.min(4000, Math.round(area / 1000 * p.densidad));
  return dispersar(el, ctx, n, (pts, rng) => {
    const g = new THREE.Group();
    const especies = p.especie === 'mixto' ? mezcla(ctx) : [especieReal(p.especie, ctx)];
    const porEspecie = {};
    const rocas = [];
    for (const q of pts) {
      if (q.v < (p.rocas || 0) * 0.5) { rocas.push(q); continue; }
      const sp = especies[Math.floor(q.v * 997) % especies.length];
      (porEspecie[sp] = porEspecie[sp] || []).push(q);
    }
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), ejeY = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    const conModelo = [];
    for (const [sp, lista] of Object.entries(porEspecie)) {
      const glb = E.ARBOLES_GLB[sp];
      if (glb) {
        for (const q of lista) conModelo.push({ e: sp, x: q.x, y: q.y - 0.15, z: q.z, alto: glb.alto * (p.tamano || 1) * (0.78 + q.s * 0.44), rot: q.rot, tinte: 0.85 + q.v * 0.3 });
        continue;
      }
      const im = new THREE.InstancedMesh(geoArbol(sp), MAT_VC, lista.length);
      lista.forEach((q, k) => {
        const alto = p.altoMin + (p.altoMax - p.altoMin) * q.s;
        p3.set(q.x - el.x, q.y - ctx.baseY - 0.2, q.z - el.z); q4.setFromAxisAngle(ejeY, q.rot); s3.setScalar(alto / 10);
        im.setMatrixAt(k, m4.compose(p3, q4, s3));
        col.setScalar(0.82 + q.v * 0.3); im.setColorAt(k, col);
      });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      g.add(im);
    }
    if (rocas.length) g.add(instanciasRocas(rocas, el, ctx, 0.5, 2.2, '#7d7a74', { piedra: 'mezcla', semilla: (p.semilla || 1) + 3 }));
    if (conModelo.length) { ctx.vegetacion.registrar(el.id, conModelo); g.userData.alQuitar = () => ctx.vegetacion.quitar(el.id); }
    g.userData.sinEscala = true;
    return g;
  });
});
// Rocas instanciadas: se agrupan por forma (canto, losa, bloque…, dos variantes de cada) y por foto de piedra.
// opts: { forma: 'variada' | 'canto' | …, piedra: 'mezcla' | 'granito' | …, semilla }
function instanciasRocas(pts, el, ctx, tMin, tMax, color, opts) {
  opts = opts || {};
  const g = new THREE.Group();
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), eu = new THREE.Euler(), col = new THREE.Color();
  const piedras = piedrasDe(opts.piedra, opts.semilla != null ? opts.semilla : (el.props.semilla || 1));
  const tinte = tinteRoca(color);
  const grupos = new Map();
  pts.forEach(q => {
    const t = (q.v * 7.13) % 1, forma = !opts.forma || opts.forma === 'variada' ? formaAzar(t) : opts.forma;
    const variante = Math.floor(q.v * 977) % 2, piedra = piedras[Math.floor(q.v * 313) % piedras.length];
    const k = forma + variante + piedra;
    if (!grupos.has(k)) grupos.set(k, { forma, variante, piedra, lista: [] });
    grupos.get(k).lista.push(q);
  });
  for (const gr of grupos.values()) {
    const im = new THREE.InstancedMesh(geoRocaForma(gr.forma, gr.variante), materialRoca(gr.piedra), gr.lista.length);
    gr.lista.forEach((q, k) => {
      const t = tMin + (tMax - tMin) * q.s * q.s;
      const incl = gr.forma === 'aguja' ? 0.12 : 0.18; // algo ladeadas, no todas rectas
      eu.set((q.v - 0.5) * incl, q.rot, (((q.v * 13.7) % 1) - 0.5) * incl);
      p3.set(q.x - el.x, q.y - ctx.baseY, q.z - el.z); q4.setFromEuler(eu); s3.setScalar(t);
      im.setMatrixAt(k, m4.compose(p3, q4, s3));
      col.copy(tinte).multiplyScalar(0.82 + ((q.v * 31.1) % 1) * 0.3); im.setColorAt(k, col);
    });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}
registrarDibujo('rocas', (el, ctx) => {
  const p = el.props;
  const g = dispersar(el, ctx, Math.min(2000, p.cantidad | 0), pts => instanciasRocas(pts, el, ctx, p.tamMin, p.tamMax, p.color, { forma: p.forma, piedra: p.piedra, semilla: p.semilla }));
  g.userData.sinEscala = true; return g;
});
// Riscos: peñascos de roca con foto real que asoman de las laderas empinadas y las cumbres. Cada risco es una
// aguja o un bloque grande, unas lajas apoyadas alrededor y derrubios ladera abajo, de la misma piedra.
function alturaGeo(geo) { if (!geo.boundingBox) geo.computeBoundingBox(); return Math.max(0.3, geo.boundingBox.max.y); }
registrarDibujo('riscos', (el, ctx) => {
  const p = el.props, esc = ctx.esc, rng = E.crearAzar((p.semilla || 1) * 7 + 3);
  const agua = esc.terreno.agua.activa ? esc.terreno.agua.nivel : -Infinity;
  const caminos = ctx.muestrasCaminos();
  const pend = (x, z) => { const e = 2; return Math.hypot(E.alturaEn(esc, x + e, z) - E.alturaEn(esc, x - e, z), E.alturaEn(esc, x, z + e) - E.alturaEn(esc, x, z - e)) / (2 * e); };
  // candidatos: en «laderas y cumbres» se quedan los más empinados y altos
  const cand = [];
  const n = Math.max(1, Math.min(200, p.cantidad | 0));
  for (let k = 0; k < n * 14; k++) {
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * p.radio;
    const x = el.x + Math.cos(a) * d, z = el.z + Math.sin(a) * d;
    if (!E.dentro(esc, x, z)) continue;
    const y = E.alturaEn(esc, x, z);
    if (y < agua + 1) continue;
    if (caminos.some(c => c.cerca(x, z, p.altoMax * 0.4 + 3))) continue;
    cand.push({ x, z, y, s: pend(x, z), v: rng.next() });
  }
  if (p.pendiente !== false) {
    const ys = cand.map(c => c.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
    cand.forEach(c => { c.nota = Math.min(1.5, c.s) + 0.6 * (c.y - y0) / Math.max(1, y1 - y0) + c.v * 0.25; });
    cand.sort((a, b) => b.nota - a.nota);
  }
  const elegidos = [], sep = Math.max(4, (p.altoMin + p.altoMax) * 0.45);
  for (const c of cand) {
    if (elegidos.length >= n) break;
    if (elegidos.some(o => Math.hypot(o.x - c.x, o.z - c.z) < sep)) continue;
    elegidos.push(c);
  }
  const mezcla = piedrasDe('mezcla', p.semilla || 1);
  const piedraDe = (x, z) => p.piedra === 'mezcla' ? mezcla[Math.floor(rng.next() * mezcla.length)]
    : p.piedra && p.piedra !== 'auto' ? p.piedra : (E.piedraPared(esc, x, z) || 'granito');
  // piezas: { forma, variante, piedra, x, y, z, alto, ancho, giro, incl: [x, z] }
  const piezas = [];
  const suelo = (x, z, r) => Math.min(E.alturaEn(esc, x, z), E.alturaEn(esc, x + r, z), E.alturaEn(esc, x - r, z), E.alturaEn(esc, x, z + r), E.alturaEn(esc, x, z - r));
  for (const c of elegidos) {
    const H = p.altoMin + (p.altoMax - p.altoMin) * Math.pow(rng.next(), 0.7);
    const piedra = piedraDe(c.x, c.z);
    // ladera abajo
    const e = 2, gx = E.alturaEn(esc, c.x + e, c.z) - E.alturaEn(esc, c.x - e, c.z), gz = E.alturaEn(esc, c.x, c.z + e) - E.alturaEn(esc, c.x, c.z - e);
    const gl = Math.hypot(gx, gz) || 1, bx = -gx / gl, bz = -gz / gl;
    const ancho = H * (0.3 + rng.next() * 0.18);
    const principal = rng.next() < 0.75 ? 'risco' : 'bloque';
    piezas.push({ forma: principal, variante: Math.floor(rng.next() * 2), piedra, x: c.x, z: c.z, y: suelo(c.x, c.z, ancho * 0.5), alto: H, ancho, giro: rng.next() * Math.PI * 2, incl: [bx * 0.1, bz * 0.1] });
    const nLajas = 2 + Math.floor(rng.next() * 3);
    for (let k = 0; k < nLajas; k++) {
      const a = rng.next() * Math.PI * 2, d = ancho * (0.55 + rng.next() * 0.6);
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, h = H * (0.3 + rng.next() * 0.4), w = h * (0.5 + rng.next() * 0.35);
      piezas.push({ forma: rng.next() < 0.45 ? 'risco' : rng.next() < 0.5 ? 'partida' : 'bloque', variante: Math.floor(rng.next() * 2), piedra, x, z, y: suelo(x, z, w * 0.5), alto: h, ancho: w,
        giro: rng.next() * Math.PI * 2, incl: [Math.cos(a) * 0.22, Math.sin(a) * 0.22] });
    }
    const nCantos = 3 + Math.floor(rng.next() * 5);
    for (let k = 0; k < nCantos; k++) {
      const d = ancho * (1.2 + rng.next() * 2.2), lat = (rng.next() - 0.5) * ancho * 2;
      const x = c.x + bx * d - bz * lat, z = c.z + bz * d + bx * lat, h = H * (0.05 + rng.next() * 0.08);
      piezas.push({ forma: rng.next() < 0.5 ? 'canto' : 'losa', variante: Math.floor(rng.next() * 2), piedra, x, z, y: E.alturaEn(esc, x, z), alto: h, ancho: h * 1.6, giro: rng.next() * Math.PI * 2, incl: [0.15, 0.1] });
    }
  }
  const g = new THREE.Group();
  const grupos = new Map();
  for (const q of piezas) { const k = q.forma + q.variante + q.piedra; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(q); }
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), eu = new THREE.Euler(), col = new THREE.Color();
  for (const lista of grupos.values()) {
    const { forma, variante, piedra } = lista[0];
    const geo = geoRocaForma(forma, variante), hg = alturaGeo(geo);
    if (!geo.boundingBox) geo.computeBoundingBox();
    const ag = Math.max(0.3, geo.boundingBox.max.x - geo.boundingBox.min.x);
    const im = new THREE.InstancedMesh(geo, materialRoca(piedra, 3.2), lista.length);
    lista.forEach((q, k) => {
      eu.set(q.incl[1], q.giro, -q.incl[0]);
      p3.set(q.x - el.x, q.y - ctx.baseY, q.z - el.z); q4.setFromEuler(eu);
      s3.set(q.ancho / ag, q.alto / hg, q.ancho / ag * (0.8 + ((k * 0.37) % 0.3)));
      im.setMatrixAt(k, m4.compose(p3, q4, s3));
      col.setScalar(0.88 + ((k * 0.618) % 1) * 0.2); im.setColorAt(k, col);
    });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
    g.add(im);
  }
  g.userData.sinEscala = true;
  return g;
});
// Lámina de agua rectangular (pozas, el río del cañón): a la altura del elemento; solo se ve donde el suelo queda debajo
registrarDibujo('agua', (el, ctx) => {
  const p = el.props;
  // (cada 1,5 m: la espuma alrededor de pilares y piedras se ve por vértice)
  const geo = new THREE.PlaneGeometry(p.ancho, p.largo, Math.max(2, Math.ceil(p.ancho / 1.5)), Math.max(2, Math.ceil(p.largo / 1.5))).rotateX(-Math.PI / 2);
  const uvs = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / 9, pos.getZ(i) / 9);
  const t = (el.rotY || 0) * DEG, c = Math.cos(t), sn = Math.sin(t);
  ponerHondura(geo, ctx.esc, ctx.baseY, (x, z) => ({ x: el.x + x * c + z * sn, z: el.z - x * sn + z * c }));
  const hondo = new THREE.Color(p.color || '#2f6f8f').multiplyScalar(0.45);
  const m = new THREE.Mesh(geo, p.lava ? ctx.materialLava({ color: p.color, flujo: [0, -0.6 * (p.corriente || 0.2)] }) : ctx.materialAgua({ colorHondo: '#' + hondo.getHexString(), colorSomero: '#4f8a80', hondura: 1.4, flujo: p.corriente ? [0, -1.2 * p.corriente] : undefined, clave: 'agua' + hondo.getHexString() + (p.corriente || 0) }));
  m.receiveShadow = true; m.renderOrder = 2;
  const g = new THREE.Group(); g.add(m); return g;
});
registrarDibujo('lago', (el, ctx) => {
  const p = el.props;
  // disco con anillos (para que la hondura varíe de la orilla al centro) y uv en metros
  const geo = new THREE.RingGeometry(0.01, p.radio * 1.35, 72, 18).rotateX(-Math.PI / 2); // la orilla la marca el terreno
  const uvs = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / 9, pos.getZ(i) / 9);
  const nivel = ctx.baseY + (p.nivel || 0) + 0.05;
  ponerHondura(geo, ctx.esc, nivel, (x, z) => ({ x: el.x + x, z: el.z + z }));
  const hp = geo.attributes.aProf; // el anillo de fuera, siempre fuera del agua: así no flota sobre terreno más bajo
  for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i), pos.getZ(i)) > p.radio * 1.3) hp.setX(i, Math.min(-0.35, hp.getX(i)));
  const hondo = new THREE.Color(p.color || '#2f6f8f').multiplyScalar(0.45);
  const m = new THREE.Mesh(geo, p.lava ? ctx.materialLava({ color: p.color }) : ctx.materialAgua({ colorHondo: '#' + hondo.getHexString(), colorSomero: '#4f8a80', hondura: 1.6, clave: 'lago' + hondo.getHexString() }));
  m.position.y = (p.nivel || 0) + 0.05; m.receiveShadow = true; m.renderOrder = 2;
  const g = new THREE.Group(); g.add(m); g.userData.sinEscala = true; return g;
});

// Marcas de juego
registrarDibujo('inicio', (el) => {
  const g = new THREE.Group(), c = el.props.color;
  const poste = malla(new THREE.CylinderGeometry(0.08, 0.08, 4, 8), mat('#dddddd')); poste.position.y = 2;
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 3.9, 0, 0, 2.9, 0, 0, 3.4, 1.6], 3)); tri.computeVertexNormals();
  const bandera = new THREE.Mesh(tri, new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide }));
  const flecha = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 3).rotateX(Math.PI / 2), mat(c, { emissive: c, emissiveIntensity: 0.25 }));
  flecha.position.set(0, 0.3, 2.2); flecha.scale.y = 0.2;
  const aro = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.8, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.7 }));
  aro.position.y = 0.08;
  g.add(poste, bandera, flecha, aro); return g;
});
function arco(ancho, alto, materialBanda, colorPoste) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) { const p = malla(new THREE.BoxGeometry(0.5, alto, 0.5), mat(colorPoste)); p.position.set(s * ancho / 2, alto / 2, 0); g.add(p); }
  const banda = malla(new THREE.BoxGeometry(ancho + 0.5, 1.1, 0.3), materialBanda); banda.position.y = alto;
  g.add(banda); return g;
}
let TEX_AJEDREZ = null;
registrarDibujo('meta', (el) => {
  if (!TEX_AJEDREZ) TEX_AJEDREZ = texturaAjedrez();
  const t = TEX_AJEDREZ.clone(); t.wrapS = THREE.RepeatWrapping; t.repeat.set(Math.max(1, el.props.ancho / 8), 1); t.needsUpdate = true;
  const g = arco(el.props.ancho, el.props.alto, new THREE.MeshStandardMaterial({ map: t }), '#eeeeee');
  const linea = new THREE.Mesh(new THREE.PlaneGeometry(el.props.ancho, 1.2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, polygonOffset: true, polygonOffsetFactor: -4 }));
  linea.position.y = 0.12; g.add(linea);
  return g;
});
registrarDibujo('checkpoint', (el) => {
  const g = arco(el.props.ancho, el.props.alto, mat(el.props.color, { emissive: el.props.color, emissiveIntensity: 0.35 }), '#dcdcdc');
  const et = crearEtiqueta(String(el.props.orden), { alto: 1.6, fondo: 'rgba(0,0,0,0)' }); et.position.y = el.props.alto + 1.3; g.add(et);
  return g;
});
registrarDibujo('moneda', (el) => {
  const m = malla(new THREE.CylinderGeometry(0.6, 0.6, 0.15, 24).rotateX(Math.PI / 2), mat(el.props.color, { metalness: 0.8, roughness: 0.3, emissive: el.props.color, emissiveIntensity: 0.2 }));
  m.position.y = 1; m.scale.setScalar(el.props.tam || 1); m.userData.girar = true;
  const g = new THREE.Group(); g.add(m); return g;
});
// Gema (los desvíos del mundo pequeño): cristal tallado de color, con un brillo suave y girando despacio
registrarDibujo('gema', (el) => {
  const p = el.props, c = new THREE.Color(p.color || '#3fb6c8');
  const geo = new THREE.OctahedronGeometry(0.5, 0).scale(1, 1.45, 1);
  const m = malla(geo, new THREE.MeshStandardMaterial({ color: c, metalness: 0.15, roughness: 0.12, emissive: c, emissiveIntensity: 0.35, transparent: true, opacity: 0.9, flatShading: true }));
  m.scale.setScalar(p.tam || 0.8); m.userData.girar = true;
  const g = new THREE.Group(); g.add(m); return g;
});
// Volumen Trigger (SDK del Mundo): visible en el editor o si mostrarAreas está activo
registrarDibujo('trigger', (el, ctx) => {
  const p = el.props, g = new THREE.Group();
  const visibleVol = ctx.editor || ctx.mostrarAreas;
  const col = new THREE.Color(p.color || '#3fa7d6');
  let geo;
  let cy = 0;
  if (p.forma === 'esfera') {
    const r = p.radio || 8;
    geo = new THREE.SphereGeometry(r, 20, 14);
    cy = r;
  } else if (p.forma === 'cilindro') {
    const r = p.radio || 8, h = p.alto || 6;
    geo = new THREE.CylinderGeometry(r, r, h, 24);
    cy = h * 0.5;
  } else {
    const w = p.ancho || 12, h = p.alto || 6, d = p.fondo || 12;
    geo = new THREE.BoxGeometry(w, h, d);
    cy = h * 0.5;
  }
  const matVol = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  const relleno = new THREE.Mesh(geo, matVol);
  relleno.position.y = cy;
  relleno.renderOrder = 4;
  const bordes = new THREE.LineSegments(
    new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 })
  );
  bordes.position.y = cy;
  bordes.renderOrder = 5;
  g.add(relleno, bordes);
  if (ctx.etiquetas !== false) {
    const txt = '⚡ ' + (el.nombre || 'Trigger') + ' [' + (p.etiqueta || 'evento') + ']';
    const et = crearEtiqueta(txt, { alto: 2.2, fondo: 'rgba(14,24,36,0.82)', color: '#d8f1ff' });
    et.position.y = (p.forma === 'esfera' ? (p.radio || 8) * 2 : (p.alto || 6)) + 1.4;
    g.add(et);
  }
  g.visible = !!visibleVol;
  g.userData.esTrigger = true;
  return g;
});
// Casa de sólido exacto (props.ancho × fondo × alto, azotea plana o tejado a dos aguas): paredes con la foto del estilo,
// zócalo de piedra, puerta con dintel, ventanas con contraventanas y alguna maceta, y una cornisa de tejas bajo la azotea.
// Todo lo que sobresale lo hace menos de 0,3 m y por debajo de la azotea: el sólido (esc.juego.solidos) es la caja.
const VERDES = ['#3f5a3a', '#2f4f6a', '#6a3b2a', '#4a4a4a', '#7a5a2a'];
// Detalle de una azotea (solo se ve; el sólido de la casa es su caja hasta H): pretil bajo en el borde y, en las esquinas
// (fuera del centro, por donde se salta), macetas, una chimenea, un depósito de agua o un tendedero, según la casa
function azotea(g, p, h, piedraClara, madera) {
  const A = p.ancho, F = p.fondo, H = p.alto, rnd = E.mulberry32(h || 1);
  const pretil = matFoto('piedra/t05', '#e6e0d6');
  for (const [w, d, x, z] of [[A + 0.2, 0.16, 0, F / 2 + 0.02], [A + 0.2, 0.16, 0, -F / 2 - 0.02], [0.16, F + 0.2, A / 2 + 0.02, 0], [0.16, F + 0.2, -A / 2 - 0.02, 0]]) {
    const m = malla(uvEnMetros(new THREE.BoxGeometry(w, 0.22, d), 1), pretil); m.position.set(x, H + 0.11, z); g.add(m);
  }
  const esquinas = [[1, 1], [-1, 1], [1, -1], [-1, -1]].sort(() => rnd() - 0.5), en = (e, m) => [e[0] * (A / 2 - m), e[1] * (F / 2 - m)];
  const barro = new THREE.MeshStandardMaterial({ color: '#9a5232', roughness: 0.9 }), verde = new THREE.MeshStandardMaterial({ color: '#4a7a32', roughness: 0.9 });
  const extras = ['chimenea', 'deposito', 'tendedero', 'macetas', 'macetas'].sort(() => rnd() - 0.5).slice(0, 2 + Math.floor(rnd() * 2));
  extras.forEach((tipo, k) => {
    const e = esquinas[k % 4];
    if (tipo === 'chimenea') { const [x, z] = en(e, 0.45); const c = malla(uvEnMetros(new THREE.BoxGeometry(0.55, 1.1, 0.55), 1), piedraClara); c.position.set(x, H + 0.55, z); g.add(c);
      const t = malla(new THREE.BoxGeometry(0.7, 0.1, 0.7), matFoto(p.cubierta || 'tejados/t01', '#ffffff')); t.position.set(x, H + 1.2, z); g.add(t); }
    else if (tipo === 'deposito') { const [x, z] = en(e, 0.6); const d = malla(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 14), new THREE.MeshStandardMaterial({ color: '#8f9aa0', metalness: 0.5, roughness: 0.4 })); d.position.set(x, H + 0.65, z); g.add(d);
      for (const sx of [-1, 1]) { const pata = malla(new THREE.BoxGeometry(0.08, 0.2, 0.7), madera); pata.position.set(x + sx * 0.25, H + 0.1, z); g.add(pata); } }
    else if (tipo === 'tendedero') { const [x, z] = en(e, 0.25), L = Math.min(2.2, F * 0.45);
      for (const sz of [0, -Math.sign(e[1]) * L]) { const po = malla(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 5), madera); po.position.set(x, H + 0.75, z + sz); g.add(po); }
      const COL = ['#e8e2d4', '#b5653a', '#5a6e7a', '#c9b45a'];
      for (let i = 0; i < 3; i++) { const ropa = malla(new THREE.PlaneGeometry(0.45, 0.5), new THREE.MeshStandardMaterial({ color: COL[(h + i) % 4], side: THREE.DoubleSide, roughness: 0.95 }), false); ropa.rotation.y = Math.PI / 2; ropa.position.set(x, H + 1.2, z - Math.sign(e[1]) * L * (i + 0.7) / 3.4); g.add(ropa); } }
    else for (let i = 0; i < 2; i++) { const [x, z] = en(e, 0.3 + i * 0.45); const m = malla(new THREE.CylinderGeometry(0.17, 0.13, 0.28, 10), barro); m.position.set(e[0] > 0 ? x : x, H + 0.14, i ? z : z - Math.sign(e[1]) * 0.45 + Math.sign(e[1]) * 0.45); m.position.x = e[0] * (A / 2 - 0.3 - i * 0.45); g.add(m);
      const pl = malla(new THREE.SphereGeometry(0.24, 8, 6), verde); pl.position.copy(m.position).setY(H + 0.38); g.add(pl); }
  });
}
registrarDibujo('casa', (el) => {
  const p = el.props, g = new THREE.Group(), A = p.ancho, F = p.fondo, H = p.alto, h = E.hashTexto(el.id);
  const Hm = p.tejado === 'dos_aguas' ? H : H - 0.06; // (con azotea, los muros acaban bajo la losa: sin caras a la misma altura que parpadeen)
  const muros = malla(uvEnMetros(new THREE.BoxGeometry(A, Hm + 0.5, F).translate(0, (Hm - 0.5) / 2, 0), 1.6), matFoto(p.pared || 'piedra/t07', '#ffffff'));
  g.add(muros);
  // zócalo de piedra a media altura de la puerta
  const zocalo = malla(uvEnMetros(new THREE.BoxGeometry(A + 0.08, Math.min(0.9, H * 0.3) + 0.5, F + 0.08).translate(0, (Math.min(0.9, H * 0.3) - 0.5) / 2, 0), 1.2), matFoto('piedra/t05', '#d8d2c8'));
  g.add(zocalo);
  const madera = matFoto('madera/t05', '#ffffff'), piedraClara = matFoto('piedra/t02', '#ffffff');
  if (p.tejado === 'dos_aguas') {
    const t = p.altoTejado || 2, v = 0.35, fz = F / 2 + v;
    const geo = new THREE.BufferGeometry();
    const P = [[-A / 2 - v, 0, -fz], [A / 2 + v, 0, -fz], [A / 2 + v, t, 0], [-A / 2 - v, t, 0], [-A / 2 - v, 0, fz], [A / 2 + v, 0, fz]];
    const caras = [[0, 3, 2], [0, 2, 1], [4, 5, 2], [4, 2, 3], [0, 4, 3], [1, 2, 5]];
    const pos = []; caras.forEach(cara => cara.forEach(i => pos.push(...P[i])));
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const tej = malla(uvEnMetros(geo, 2.2), matFoto(p.cubierta || 'tejados/t01', '#ffffff', { side: THREE.DoubleSide }));
    tej.position.y = H; g.add(tej);
  } else {
    // azotea: losa clara con cornisa y, por debajo, un faldón de tejas de 0,25 m (tejaroz)
    // el suelo de la azotea cambia de una casa a otra (losas de piedra, baldosas, ladrillo); su cara de arriba está en H
    const SUELOS_AZOTEA = ['piedra/t02', 'mlosa/t02', 'msuelo/t03', 'msuelo/t04', 'msuelo/t06', 'mlosa/t04'];
    const suelo = matFoto(SUELOS_AZOTEA[h % SUELOS_AZOTEA.length], '#ffffff');
    const losa = malla(uvEnMetros(new THREE.BoxGeometry(A + 0.2, 0.2, F + 0.2), 1.5), suelo);
    losa.position.y = H - 0.1; g.add(losa);
    const tejaroz = malla(uvEnMetros(new THREE.BoxGeometry(A + 0.5, 0.22, F + 0.5), 1.2), matFoto(p.cubierta || 'tejados/t01', '#ffffff'));
    tejaroz.position.y = H - 0.38; g.add(tejaroz);
    azotea(g, p, h, piedraClara, madera);
  }
  if (H >= 2.4) {
    // fachada (+z local): puerta con dintel de piedra; ventanas con contraventanas en las plantas que quepan
    const pu = malla(uvEnMetros(new THREE.BoxGeometry(1.1, 2.1, 0.12), 1), madera); pu.position.set(-A * 0.2, 1.05, F / 2 + 0.03); g.add(pu);
    const di = malla(uvEnMetros(new THREE.BoxGeometry(1.5, 0.22, 0.2), 1), piedraClara); di.position.set(-A * 0.2, 2.22, F / 2 + 0.05); g.add(di);
    const color = VERDES[h % VERDES.length], hoja = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    const vidrio = new THREE.MeshStandardMaterial({ color: '#1d2228', roughness: 0.3, metalness: 0.1 });
    const barro = new THREE.MeshStandardMaterial({ color: '#8a4a2a', roughness: 0.9 }), verde = new THREE.MeshStandardMaterial({ color: '#3d6a2a', roughness: 0.9 });
    const flor = new THREE.MeshStandardMaterial({ color: ['#c0392b', '#d35a8a', '#e6e6e6', '#e08a1a'][h % 4], roughness: 0.8 });
    for (const [cara, sx, ancho] of [[1, 1, A], [-1, 1, A], [1, 0, F]]) {
      for (let y = 1.3; y + 1.2 < H; y += 2.6) {
        const xs = cara === 1 && sx === 1 ? [A * 0.22] : [-ancho * 0.2, ancho * 0.2];
        for (const x of xs) {
          const grupo = new THREE.Group();
          const v = malla(new THREE.BoxGeometry(0.8, 1.0, 0.06), vidrio); grupo.add(v);
          const marco = malla(new THREE.BoxGeometry(1.0, 0.12, 0.18), piedraClara); marco.position.y = -0.56; grupo.add(marco);
          for (const l of [-1, 1]) { const c = malla(new THREE.BoxGeometry(0.42, 1.04, 0.05), hoja); c.position.set(l * 0.66, 0, 0.04); c.rotation.y = l * 0.35; grupo.add(c); }
          if (((h >> (Math.round(x * 3) & 7)) & 1) === 1) { // maceta con flores en el alféizar
            const ma = malla(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 10), barro); ma.position.set(0, -0.38, 0.14); grupo.add(ma);
            const pl = malla(new THREE.SphereGeometry(0.2, 8, 6), verde); pl.position.set(0, -0.2, 0.14); grupo.add(pl);
            const fl = malla(new THREE.SphereGeometry(0.09, 6, 4), flor); fl.position.set(0.06, -0.08, 0.2); grupo.add(fl);
          }
          if (sx === 1) { grupo.position.set(x, y + 0.5, cara * (F / 2 + 0.03)); if (cara === -1) grupo.rotation.y = Math.PI; }
          else { grupo.position.set(A / 2 + 0.03, y + 0.5, x); grupo.rotation.y = Math.PI / 2; }
          g.add(grupo);
        }
      }
    }
  }
  return g;
});
// Cascada: lámina de agua vertical (props.ancho × alto, de la base del elemento hacia arriba) que cae hacia su +z local,
// con el agua que corre hacia abajo y espuma al pie. Con props.lava, de lava.
registrarDibujo('cascada', (el, ctx) => {
  const p = el.props, g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(p.ancho, p.alto, 2, Math.max(2, Math.ceil(p.alto / 2))).translate(0, p.alto / 2, 0);
  const uvs = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / 4, pos.getY(i) / 4);
  geo.setAttribute('aProf', new THREE.BufferAttribute(new Float32Array(pos.count).fill(2), 1));
  const c = new THREE.Color(p.color || '#2c6c7a');
  const m = new THREE.Mesh(geo, p.lava ? ctx.materialLava({ color: p.color, flujo: [0, 1.5] })
    : ctx.materialAgua({ colorHondo: '#' + c.clone().multiplyScalar(0.6).getHexString(), colorSomero: '#cfe3e6', hondura: 3, flujo: [0, 3], clave: 'cascada' + c.getHexString() }));
  m.material.side = THREE.DoubleSide; m.renderOrder = 2;
  g.add(m);
  if (!p.lava) { // espuma al pie
    const esp = new THREE.Mesh(new THREE.CircleGeometry(p.ancho * 0.8, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f2f6f7', transparent: true, opacity: 0.55, roughness: 0.9, depthWrite: false }));
    esp.position.set(0, 0.6, p.ancho * 0.4); g.add(esp);
  }
  g.userData.sinEscala = true;
  return g;
});
// ----- Elementos del juego de plataformas, con la estética del decorado -----
// Trampolín: seta grande (sombrero de color tierra con motas claras) o tronco elástico (corteza y testa)
registrarDibujo('trampolin', (el) => {
  const p = el.props, g = new THREE.Group(), r = p.radio || 1.4, h = p.alto || 0.6;
  if (p.forma === 'tronco') {
    const lado = malla(uvEnMetros(new THREE.CylinderGeometry(r, r * 1.05, h, 20, 1, true).translate(0, h / 2, 0), 1), matFoto('madera/t08', '#ffffff'));
    const tapa = malla(new THREE.CircleGeometry(r, 20).rotateX(-Math.PI / 2).translate(0, h, 0), matFoto('madera/t02', '#ffffff'));
    g.add(lado, tapa);
  } else {
    const pie = malla(new THREE.CylinderGeometry(r * 0.32, r * 0.42, h * 0.9, 12).translate(0, h * 0.45, 0), new THREE.MeshStandardMaterial({ color: '#d9cdb4', roughness: 0.9 }));
    const som = malla(new THREE.SphereGeometry(r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1).translate(0, h * 0.75, 0), new THREE.MeshStandardMaterial({ color: '#8a4a2c', roughness: 0.75 }));
    g.add(pie, som);
    const mota = new THREE.MeshStandardMaterial({ color: '#e8dcc4', roughness: 0.9 }), hh = E.hashTexto(el.id);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + (hh % 10) * 0.3, rr = r * (0.35 + ((hh >> k) & 3) * 0.15);
      const m = malla(new THREE.SphereGeometry(r * 0.08, 6, 4).scale(1, 0.4, 1), mota);
      m.position.set(Math.cos(a) * rr, h * 0.75 + 0.32 * r * Math.sqrt(Math.max(0, 1 - (rr / r) ** 2)), Math.sin(a) * rr); g.add(m);
    }
  }
  return g;
});
// Géiser: corro de piedras con agua caliente (o lava y vapor) y un chorro que sale mientras está encendido, con la misma
// fórmula que el juego: encendido si ((t / periodo + fase) mod 1) · periodo < activo
registrarDibujo('geiser', (el, ctx) => {
  const p = el.props, g = new THREE.Group(), r = p.radio || 1.4;
  const pied = materialRoca('oscura');
  for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, m = malla(geoRocaForma('canto', k % 3), pied); m.scale.setScalar(r * 0.35); m.position.set(Math.cos(a) * r * 1.05, 0.05, Math.sin(a) * r * 1.05); g.add(m); }
  const charco = new THREE.Mesh(new THREE.CircleGeometry(r, 20).rotateX(-Math.PI / 2).translate(0, 0.08, 0),
    p.agua === false ? new THREE.MeshStandardMaterial({ color: '#2a0d05', emissive: '#ff5a1f', emissiveIntensity: 1.2, roughness: 0.6 }) : new THREE.MeshStandardMaterial({ color: '#7fb8c0', roughness: 0.1, transparent: true, opacity: 0.8 }));
  g.add(charco);
  const chorro = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.8, 1, 16, 1, true).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: p.agua === false ? '#d8d0c8' : '#eef6f8', transparent: true, opacity: 0.55, roughness: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  g.add(chorro);
  g.userData.animar = t => {
    const per = p.periodo || 4, fase = ((t / per + (p.fase || 0)) % 1 + 1) % 1, on = fase * per < (p.activo || 2);
    const alto = on ? (p.impulso || 6) * (0.85 + 0.15 * Math.sin(t * 9)) : 0.4 + 0.2 * Math.sin(t * 3);
    chorro.scale.set(1, Math.max(0.05, alto), 1); chorro.material.opacity = on ? 0.6 : 0.25;
  };
  g.userData.animar(0);
  return g;
});
// Tirolina: dos postes de madera con travesaño y el cable de lo alto del primero a props.hasta (en coordenadas del mundo)
registrarDibujo('tirolina', (el, ctx) => {
  const p = el.props, g = new THREE.Group(), madera = matFoto('madera/t08', '#ffffff'), H = p.alto || 4;
  const a = (el.rotY || 0) * DEG, c = Math.cos(a), sn = Math.sin(a);
  const base0 = ctx.baseY + (el.y || 0);
  const local = (x, y, z) => { const dx = x - el.x, dz = z - el.z; return new THREE.Vector3(dx * c - dz * sn, y - base0, dx * sn + dz * c); };
  const poste = (pos, alto) => {
    const m = malla(uvEnMetros(new THREE.CylinderGeometry(0.16, 0.2, alto + 0.6, 8).translate(0, (alto - 0.6) / 2, 0), 1), madera); m.position.copy(pos); g.add(m);
    const tr = malla(new THREE.BoxGeometry(1.2, 0.18, 0.18), madera); tr.position.set(pos.x, pos.y + alto - 0.2, pos.z); g.add(tr);
  };
  const ini = new THREE.Vector3(0, H, 0), fin = local(p.hasta.x, p.hasta.y, p.hasta.z);
  poste(new THREE.Vector3(0, 0, 0), H);
  const sueloFin = E.alturaEn(ctx.esc, p.hasta.x, p.hasta.z) - base0;
  poste(new THREE.Vector3(fin.x, sueloFin, fin.z), fin.y - sueloFin + 0.3);
  const curva = new THREE.QuadraticBezierCurve3(ini, ini.clone().lerp(fin, 0.5).add(new THREE.Vector3(0, -0.4, 0)), fin);
  g.add(malla(new THREE.TubeGeometry(curva, 40, 0.03, 5), new THREE.MeshStandardMaterial({ color: '#3a3a3a', metalness: 0.6, roughness: 0.4 })));
  const polea = malla(new THREE.TorusGeometry(0.18, 0.05, 6, 12), new THREE.MeshStandardMaterial({ color: '#6a5a4a', metalness: 0.5, roughness: 0.5 }));
  polea.position.copy(ini).add(new THREE.Vector3(0, -0.1, 0)); g.add(polea);
  g.userData.sinEscala = true;
  return g;
});
// Viento: motas (polvo, arena o nieve) que viajan en su dirección dentro de su volumen
registrarDibujo('viento', (el, ctx) => {
  const p = el.props, g = new THREE.Group(), n = 70, pos = new Float32Array(n * 3), semillas = [];
  const a = (el.rotY || 0) * DEG, c = Math.cos(a), sn = Math.sin(a), d = p.direccion || [0, 1, 0];
  const dl = [d[0] * c - d[2] * sn, d[1], d[0] * sn + d[2] * c]; // dirección en los ejes del elemento
  for (let k = 0; k < n; k++) semillas.push([Math.random() - 0.5, Math.random(), Math.random() - 0.5, Math.random()]);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const nieve = ctx.esc.terreno.bioma === 'nevado';
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: nieve ? '#ffffff' : '#d8c8a8', size: nieve ? 0.18 : 0.12, transparent: true, opacity: 0.7, depthWrite: false }));
  pts.frustumCulled = false; g.add(pts);
  const W = p.radio ? p.radio * 2 : p.ancho, Lr = p.radio ? p.radio * 2 : p.largo, Hh = p.alto;
  g.userData.animar = t => {
    for (let k = 0; k < n; k++) {
      const s = semillas[k], f = ((t * (0.15 + s[3] * 0.1) * Math.sqrt(p.fuerza || 4) + s[3]) % 1);
      pos[k * 3] = s[0] * W + dl[0] * (f - 0.5) * W; pos[k * 3 + 1] = (dl[1] ? f : s[1]) * Hh; pos[k * 3 + 2] = s[2] * Lr + dl[2] * (f - 0.5) * Lr;
    }
    geo.attributes.position.needsUpdate = true;
  };
  g.userData.animar(0);
  g.userData.sinEscala = true;
  return g;
});
// Potenciador: un objeto con la estética del decorado que flota y gira: pluma (doble salto), botas de cuero
// (velocidad), brújula de latón (imán) o cometa de tela (planeador)
registrarDibujo('potenciador', (el) => {
  const p = el.props, g = new THREE.Group(), o = new THREE.Group();
  const cuero = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.7 }), laton = new THREE.MeshStandardMaterial({ color: '#b08d3c', metalness: 0.8, roughness: 0.35 });
  if (p.tipo === 'doble_salto') {
    const pluma = malla(new THREE.SphereGeometry(0.5, 12, 8).scale(0.25, 1, 0.05), new THREE.MeshStandardMaterial({ color: '#efeae0', roughness: 0.8, side: THREE.DoubleSide }));
    const canon = malla(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 5), new THREE.MeshStandardMaterial({ color: '#cfc4b0' }));
    pluma.rotation.z = 0.4; canon.rotation.z = 0.4; o.add(pluma, canon);
  } else if (p.tipo === 'velocidad') {
    for (const x of [-0.18, 0.18]) {
      const caña = malla(new THREE.BoxGeometry(0.22, 0.45, 0.24), cuero); caña.position.set(x, 0.22, -0.06);
      const pie = malla(new THREE.BoxGeometry(0.22, 0.14, 0.44), cuero); pie.position.set(x, 0.02, 0.04);
      o.add(caña, pie);
    }
  } else if (p.tipo === 'iman') {
    const caja = malla(new THREE.CylinderGeometry(0.35, 0.35, 0.1, 24), laton); caja.rotation.x = Math.PI / 2; o.add(caja);
    const esfera = malla(new THREE.CircleGeometry(0.3, 24), new THREE.MeshStandardMaterial({ color: '#efe6d0', roughness: 0.6 })); esfera.position.z = 0.051; o.add(esfera);
    const aguja = malla(new THREE.ConeGeometry(0.04, 0.5, 4), new THREE.MeshStandardMaterial({ color: '#8a2a1a' })); aguja.position.z = 0.06; o.add(aguja);
  } else { // planeador: cometa de tela con cruz de madera
    const tela = new THREE.BufferGeometry();
    tela.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.6, 0, -0.4, 0, 0, 0, -0.7, 0, 0, 0.6, 0, 0, -0.7, 0, 0.4, 0, 0], 3)); tela.computeVertexNormals();
    o.add(malla(tela, new THREE.MeshStandardMaterial({ color: '#b5653a', roughness: 0.9, side: THREE.DoubleSide })));
    const vara = new THREE.MeshStandardMaterial({ color: '#8a6a44' });
    const v1 = malla(new THREE.CylinderGeometry(0.015, 0.015, 1.3, 4), vara); v1.position.y = -0.05; o.add(v1);
    const v2 = malla(new THREE.CylinderGeometry(0.015, 0.015, 0.8, 4), vara); v2.rotation.z = Math.PI / 2; o.add(v2);
  }
  o.userData.girar = true; o.position.y = 0.2;
  const brillo = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 10), new THREE.MeshBasicMaterial({ color: '#fff1c4', transparent: true, opacity: 0.12, depthWrite: false }));
  g.add(o, brillo);
  return g;
});
// Accesos a los tejados. Escalera de piedra: peldaños macizos (ancho × largo, sube alto hacia +z local), con la foto de la
// piedra; para chocar es una rampa. Escalera de mano: dos largueros y travesaños de madera apoyados en la fachada (el pie
// en el elemento, mirando a +z local, hacia el que sube). Andamio: postes y tablones a las alturas de props.niveles.
registrarDibujo('escalera', (el) => {
  const p = el.props, g = new THREE.Group(), n = Math.max(3, Math.round(p.alto / 0.2)), mat = matFoto(p.textura || 'piedra/t05', '#ffffff');
  for (let k = 0; k < n; k++) {
    const h = p.alto * (k + 1) / n, z0 = -p.largo / 2 + p.largo * k / n, prof = p.largo - p.largo * k / n;
    const m = malla(uvEnMetros(new THREE.BoxGeometry(p.ancho, p.alto / n, prof), 1), mat);
    m.position.set(0, h - p.alto / n / 2, z0 + prof / 2); g.add(m);
  }
  return g;
});
registrarDibujo('escalera_mano', (el) => {
  const p = el.props, g = new THREE.Group(), madera = matFoto('madera/t03', '#ffffff'), incl = 0.25; // apoyada, algo inclinada
  const largo = p.alto / Math.cos(incl);
  for (const x of [-p.ancho / 2, p.ancho / 2]) { const l = malla(uvEnMetros(new THREE.BoxGeometry(0.07, largo, 0.07), 1), madera); l.position.set(x, largo / 2, 0); g.add(l); }
  for (let y = 0.3; y < largo - 0.1; y += 0.3) { const t = malla(new THREE.CylinderGeometry(0.025, 0.025, p.ancho, 6), madera); t.rotation.z = Math.PI / 2; t.position.set(0, y, 0); g.add(t); }
  // (x, z) del elemento = pie de la fachada: la punta se apoya ahí arriba y el pie queda separado hacia +z (el que sube)
  g.rotation.x = -incl; g.position.z = p.alto * Math.tan(incl);
  return g;
});
registrarDibujo('andamio', (el) => {
  const p = el.props, g = new THREE.Group(), madera = matFoto('madera/t08', '#ffffff'), tabla = matFoto('madera/t01', '#ffffff');
  const top = Math.max(...p.niveles) + 0.9;
  for (const x of [-p.ancho / 2, p.ancho / 2]) for (const z of [-p.fondo / 2, p.fondo / 2]) { const m = malla(new THREE.CylinderGeometry(0.06, 0.07, top, 6), madera); m.position.set(x, top / 2, z); g.add(m); }
  for (const h of p.niveles) {
    const t = malla(uvEnMetros(new THREE.BoxGeometry(p.ancho, p.grosor, p.fondo), 1), tabla); t.position.y = h - p.grosor / 2; g.add(t);
    const b = malla(new THREE.BoxGeometry(p.ancho, 0.06, 0.06), madera); b.position.set(0, h + 0.8, p.fondo / 2); g.add(b); // barandilla
  }
  return g;
});
registrarDibujo('solar', () => new THREE.Group());
// Entrada apilada (cajas, barriles, pacas, carro con toldo, porche, pozo, muro de huerto, balcón): cada pieza ocupa su caja
// (ancho × fondo, del suelo a su alto) y lo de arriba está justo a esa altura, que es por donde se pisa
const MAT_AP = {};
const matAp = (k, o) => MAT_AP[k] || (MAT_AP[k] = new THREE.MeshStandardMaterial(o));
registrarDibujo('apilado', (el, ctx) => {
  const g = new THREE.Group(), r = (el.rotY || 0) * DEG, c = Math.cos(r), sn = Math.sin(r);
  const madera = matFoto('madera/t03', '#ffffff'), tablas = matFoto('madera/t08', '#ffffff'), piedra = matFoto('piedra/t05', '#ffffff'), hierro = matAp('hierro', { color: '#33302c', metalness: 0.6, roughness: 0.5 });
  const caja = (w, h, d, m, x, y, z) => { const b = malla(uvEnMetros(new THREE.BoxGeometry(w, h, d), 1), m); b.position.set(x, y, z); return b; };
  const TELAS = ['#b5653a', '#e8e2d4', '#5a6e7a', '#a83a3a', '#6a8a4a'];
  el.props.piezas.forEach((q, k) => {
    const dx = q.x - el.x, dz = q.z - el.z, p = new THREE.Group();
    p.position.set(dx * c - dz * sn, 0, dx * sn + dz * c);
    const W = q.ancho, F = q.fondo, H = q.alto, h = E.hashTexto(el.id + k);
    switch (q.aspecto) {
      case 'caja': { // cajas de madera apiladas hasta la altura
        const n = Math.max(1, Math.round(H / 0.75)), hh = H / n;
        for (let i = 0; i < n; i++) { const b = caja(W - (i % 2) * 0.08, hh - 0.02, F - (i % 2) * 0.08, i % 2 ? madera : tablas, 0, hh * (i + 0.5), 0); b.rotation.y = (i % 2 ? 0.04 : -0.03); p.add(b);
          for (const sz of [-1, 1]) p.add(caja(W + 0.02, 0.06, 0.05, hierro, 0, hh * (i + 0.5), sz * (F / 2 - 0.02))); }
        break;
      }
      case 'barril': { // barriles de pie, con aros, que llenan la pieza; encima, una tapa de tablas a la altura
        const nx = Math.max(1, Math.round(W / 0.75)), nz = Math.max(1, Math.round(F / 0.75)), rr = Math.min(W / nx, F / nz) / 2 - 0.02;
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = -W / 2 + (i + 0.5) * W / nx, z = -F / 2 + (j + 0.5) * F / nz;
          const b = malla(new THREE.CylinderGeometry(rr * 0.92, rr * 0.92, H - 0.06, 12), madera); b.position.set(x, (H - 0.06) / 2, z); p.add(b);
          for (const y of [0.2, 0.5, 0.8]) { const a = malla(new THREE.TorusGeometry(rr * 0.95, 0.025, 4, 14), hierro, false); a.rotation.x = Math.PI / 2; a.position.set(x, (H - 0.06) * y, z); p.add(a); } }
        p.add(caja(W, 0.06, F, tablas, 0, H - 0.03, 0)); break;
      }
      case 'paca': { const paja = matAp('paja', { color: '#d6b45a', roughness: 1 }), n = Math.max(1, Math.round(H / 0.5)), hh = H / n;
        for (let i = 0; i < n; i++) { p.add(caja(W, hh - 0.02, F, paja, (i % 2 ? 0.05 : -0.05), hh * (i + 0.5), 0));
          for (const sx of [-0.25, 0.25]) p.add(caja(0.03, hh, F + 0.02, matAp('cuerdaPaja', { color: '#8a6a3a' }), sx * W, hh * (i + 0.5), 0)); }
        break;
      }
      case 'carro': { // plataforma del carro a la altura, ruedas y varas
        p.add(caja(W, 0.12, F, tablas, 0, H - 0.06, 0));
        for (const sx of [-1, 1]) p.add(caja(0.08, 0.35, F, madera, sx * (W / 2 - 0.04), H + 0.12, 0));
        for (const sx of [-1, 1]) for (const sz of [-0.3, 0.3]) { const rd = malla(new THREE.CylinderGeometry(H * 0.45, H * 0.45, 0.1, 16), madera); rd.rotation.z = Math.PI / 2; rd.position.set(sx * (W / 2 + 0.06), H * 0.45, sz * F); p.add(rd); }
        for (const sx of [-0.3, 0.3]) { const v = caja(0.08, 0.08, 1.8, madera, sx * W, H * 0.55, -F / 2 - 0.8); v.rotation.x = -0.25; p.add(v); }
        break;
      }
      case 'toldo': case 'tejadillo': { // tejadillo (de tejas) o toldo (de tela) sobre cuatro palos, plano por arriba
        const techo = q.aspecto === 'toldo' ? matAp('tela' + (h % 5), { color: TELAS[h % 5], roughness: 0.95 }) : matFoto('tejados/t01', '#ffffff');
        p.add(caja(W, 0.12, F, techo, 0, H - 0.06, 0));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const po = malla(new THREE.CylinderGeometry(0.06, 0.07, H - 0.12, 6), madera); po.position.set(sx * (W / 2 - 0.12), (H - 0.12) / 2, sz * (F / 2 - 0.12)); p.add(po); }
        if (q.aspecto === 'toldo') for (let i = 0; i < 6; i++) p.add(caja(W / 6 - 0.01, 0.25, 0.02, matAp('tela' + ((h + i) % 5), { color: TELAS[(h + i) % 5], roughness: 0.95 }), -W / 2 + (i + 0.5) * W / 6, H - 0.24, -F / 2));
        break;
      }
      case 'brocal': { // pozo: brocal de piedra a la altura, con agua dentro
        const b = malla(uvEnMetros(new THREE.CylinderGeometry(Math.min(W, F) / 2, Math.min(W, F) / 2 + 0.05, H, 14), 1), piedra); b.position.y = H / 2; p.add(b);
        const ag = new THREE.Mesh(new THREE.CircleGeometry(Math.min(W, F) / 2 - 0.15, 14).rotateX(-Math.PI / 2), matAp('aguaPozo', { color: '#1e2a2e', roughness: 0.1 })); ag.position.y = H + 0.01; p.add(ag);
        break;
      }
      case 'muro': p.add(caja(W, H, F, matFoto('piedra/t01', '#e6e0d6'), 0, H / 2, 0)); p.add(caja(W + 0.1, 0.1, F + 0.1, piedra, 0, H - 0.05, 0)); break;
      case 'peldano': p.add(caja(W, H, F, piedra, 0, H / 2, 0)); break;
      case 'balcon': { // balcón de madera pegado a la fachada, con barandilla por fuera y ménsulas
        p.add(caja(W, 0.12, F, tablas, 0, H - 0.06, 0));
        for (const sx of [-1, 1]) { const m = caja(0.1, 0.5, F * 0.8, madera, sx * (W / 2 - 0.2), H - 0.35, 0); m.rotation.x = 0.4; p.add(m); }
        const deLado = el.props.lado === 'costado'; // de costado se sube de lado (eje x): las barandillas, delante y detrás
        for (const sx of [-1, 1]) {
          if (deLado) { p.add(caja(W, 0.06, 0.06, madera, 0, H + 0.9, sx * (F / 2 - 0.03))); for (let i = 0; i <= 4; i++) p.add(caja(0.05, 0.9, 0.05, madera, -W / 2 + i * W / 4, H + 0.45, sx * (F / 2 - 0.03))); }
          else { p.add(caja(0.06, 0.06, F, madera, sx * (W / 2 - 0.03), H + 0.9, 0)); for (let i = 0; i <= 3; i++) p.add(caja(0.05, 0.9, 0.05, madera, sx * (W / 2 - 0.03), H + 0.45, -F / 2 + i * F / 3)); }
        }
        break;
      }
      default: p.add(caja(W, H, F, madera, 0, H / 2, 0));
    }
    g.add(p);
  });
  return g;
});
// Peligros y enemigos (mundo pequeño): se mueven con Escenario.estadoPeligro(el, t), la misma función que usa el juego
const MAT_PE = {};
const matPe = (k, o) => MAT_PE[k] || (MAT_PE[k] = new THREE.MeshStandardMaterial(o));
const COLOR_BICHO = { escarabajo: ['#2f4a2a', '#7a9a3a'], erizo: ['#6a4a2c', '#3a2a1a'], escorpion: ['#b8874a', '#6a4a24'], escarabajo_hielo: ['#7ab0d0', '#e8f4ff'], salamandra: ['#3a1a14', '#ff6a1a'] };
function bicho(p) {
  const g = new THREE.Group(), [c1, c2] = COLOR_BICHO[p.aspecto] || COLOR_BICHO.escarabajo, R = p.radio, H = p.alto;
  const cuerpo = matPe('b1' + c1, { color: c1, roughness: 0.35, metalness: 0.15 }), detalle = matPe('b2' + c2, { color: c2, roughness: 0.6, emissive: p.aspecto === 'salamandra' ? c2 : '#000000', emissiveIntensity: p.aspecto === 'salamandra' ? 0.8 : 0 });
  const b = malla(new THREE.SphereGeometry(1, 16, 10), cuerpo); b.scale.set(R * 0.85, H * 0.42, R); b.position.y = H * 0.45; g.add(b);
  const cab = malla(new THREE.SphereGeometry(1, 12, 8), detalle); cab.scale.set(R * 0.45, H * 0.28, R * 0.4); cab.position.set(0, H * 0.42, R * 0.95); g.add(cab);
  for (const sx of [-1, 1]) { const o = malla(new THREE.SphereGeometry(R * 0.09, 8, 6), matPe('ojo', { color: '#111111', roughness: 0.2 })); o.position.set(sx * R * 0.2, H * 0.5, R * 1.25); g.add(o); }
  if (p.aspecto === 'erizo') for (let k = 0; k < 40; k++) { const u = Math.acos(1 - 1.4 * ((k + 0.5) / 40)), v = k * 2.4; const c = malla(new THREE.ConeGeometry(R * 0.07, R * 0.45, 5), detalle, false);
    const d = new THREE.Vector3(Math.sin(u) * Math.cos(v), Math.cos(u), Math.sin(u) * Math.sin(v) * 0.9 - 0.1).normalize(); c.position.set(d.x * R * 0.85, H * 0.45 + d.y * H * 0.42, d.z * R); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); g.add(c); }
  else for (let k = 0; k < 6; k++) { const sx = k % 2 ? 1 : -1, z = (Math.floor(k / 2) - 1) * R * 0.55; const l = malla(new THREE.CylinderGeometry(R * 0.05, R * 0.04, R * 0.9, 5), detalle, false); l.position.set(sx * R * 0.95, H * 0.22, z); l.rotation.z = sx * 1.1; g.add(l); }
  if (p.aspecto === 'escorpion') { let y = H * 0.55, z = -R * 0.9; for (let k = 0; k < 5; k++) { const sg = malla(new THREE.SphereGeometry(R * (0.22 - k * 0.02), 8, 6), cuerpo); y += H * 0.16; z -= R * (k < 3 ? 0.22 : -0.1); sg.position.set(0, y, z); g.add(sg); }
    for (const sx of [-1, 1]) { const pz = malla(new THREE.SphereGeometry(1, 8, 6), detalle); pz.scale.set(R * 0.22, R * 0.12, R * 0.32); pz.position.set(sx * R * 0.55, H * 0.35, R * 1.45); g.add(pz); } }
  return g;
}
function bolaRodante(p) {
  const R = p.radio;
  if (p.aspecto === 'roca' || p.aspecto === 'roca_lava') { const m = malla(geoRocaForma('canto', 1), p.aspecto === 'roca_lava' ? matPe('lava', { color: '#2a2220', roughness: 0.9, emissive: '#ff4a10', emissiveIntensity: 0.08 }) : materialRoca('granito')); m.scale.setScalar(R * 1.1); return m; }
  if (p.aspecto === 'bola_nieve') return malla(new THREE.IcosahedronGeometry(R, 2), matPe('nieve', { color: '#f4f8ff', roughness: 0.85 }));
  if (p.aspecto === 'rodadora') return new THREE.Mesh(new THREE.IcosahedronGeometry(R, 2), matPe('rodadora', { color: '#9a7a4a', wireframe: true }));
  const g = new THREE.Group(), cuerpo = malla(new THREE.SphereGeometry(R * 0.8, 14, 10), matPe('castana', { color: '#7a9a3a', roughness: 0.7 })); g.add(cuerpo);
  for (let k = 0; k < 60; k++) { const u = Math.acos(1 - 2 * (k + 0.5) / 60), v = k * 2.4, d = new THREE.Vector3(Math.sin(u) * Math.cos(v), Math.cos(u), Math.sin(u) * Math.sin(v)); const c = malla(new THREE.ConeGeometry(R * 0.06, R * 0.4, 4), matPe('puas', { color: '#a8b84a' }), false); c.position.copy(d).multiplyScalar(R * 0.85); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); g.add(c); }
  return g;
}
const COLOR_PINCHO = { madera: '#8a6a44', cactus: '#5a7a3a', hielo: '#bfe4ff', obsidiana: '#1d1a24' };
registrarDibujo('peligro', (el, ctx) => {
  const p = el.props, g = new THREE.Group(), y0 = ctx.baseY, rel = (x, y, z) => new THREE.Vector3(x - el.x, y - y0, z - el.z);
  if (p.clase === 'patrulla') {
    const b = bicho(p); g.add(b);
    const ang = Math.atan2(p.movimiento.eje[0], p.movimiento.eje[2]);
    g.userData.animar = t => { const e = E.estadoPeligro(el, t); b.position.copy(rel(e.x, e.y - p.alto / 2, e.z)); b.rotation.y = ang + e.giro; b.position.y += Math.abs(Math.sin(t * 9)) * 0.04; };
  } else if (p.clase === 'rodante') {
    const A = p.puntos[0], Z = p.puntos[p.puntos.length - 1], dir = new THREE.Vector3(Z.x - A.x, 0, Z.z - A.z).normalize(), eje = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    let b;
    if (p.ancho) { // tronco de lado a lado (props.ancho), que rueda sobre su eje
      b = new THREE.Group();
      const mt = p.aspecto === 'tronco_helado' ? matPe('troncoHielo', { color: '#cfe4f4', roughness: 0.35 }) : p.aspecto === 'tronco_ardiente' ? matPe('troncoArde', { color: '#2a1a12', roughness: 0.9, emissive: '#ff5a10', emissiveIntensity: 0.25 }) : matFoto('madera/t08', '#ffffff');
      const t = malla(uvEnMetros(new THREE.CylinderGeometry(p.radio, p.radio, p.ancho, 14), 1), mt); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), eje); b.add(t);
      for (const sx of [-1, 1]) { const tapa = malla(new THREE.CircleGeometry(p.radio * 0.98, 14), matFoto('madera/t02', '#ffffff')); tapa.position.copy(eje).multiplyScalar(sx * (p.ancho / 2 + 0.005)); tapa.lookAt(eje.clone().multiplyScalar(sx * 10)); b.add(tapa); }
    } else b = bolaRodante(p);
    g.add(b);
    g.userData.animar = t => { const e = E.estadoPeligro(el, t); b.visible = e.visible; if (!e.visible) return; b.position.copy(rel(e.x, e.y, e.z)); b.quaternion.setFromAxisAngle(eje, e.giro); };
  } else if (p.clase === 'pinchos') {
    const pin = new THREE.Group(), col = COLOR_PINCHO[p.aspecto] || COLOR_PINCHO.madera, mt = matPe('pin' + col, { color: col, roughness: p.aspecto === 'hielo' ? 0.15 : 0.6, metalness: p.aspecto === 'obsidiana' ? 0.3 : 0, transparent: p.aspecto === 'hielo', opacity: p.aspecto === 'hielo' ? 0.85 : 1 });
    const nx = Math.max(2, Math.round(p.ancho / 0.35)), nz = Math.max(2, Math.round(p.fondo / 0.35));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const c = malla(new THREE.ConeGeometry(0.13, p.alto * (0.8 + ((i * 7 + j * 3) % 5) * 0.08), 5), mt); c.position.set(-p.ancho / 2 + (i + 0.5) * p.ancho / nx, p.alto / 2, -p.fondo / 2 + (j + 0.5) * p.fondo / nz); pin.add(c); }
    const base = malla(new THREE.BoxGeometry(p.ancho + 0.2, 0.08, p.fondo + 0.2), matPe('basePin', { color: '#3a332c', roughness: 0.9 })); base.position.y = 0.02; g.add(base, pin);
    if (p.ciclo) g.userData.animar = t => { const c = p.ciclo, u = ((t / c.periodo + (c.fase || 0)) % 1 + 1) % 1, fuera = u < c.fuera, aviso = !fuera && (1 - u) * c.periodo < 0.35;
      const obj = fuera ? 0 : aviso ? -p.alto * 0.7 : -p.alto * 1.05; pin.position.y += (obj - pin.position.y) * 0.5; };
  } else if (p.clase === 'pendulo') {
    const plano = new THREE.Vector3(p.plano[0], 0, p.plano[2]), piv = rel(p.pivote.x, p.pivote.y, p.pivote.z), madera = matFoto('madera/t08', '#ffffff');
    const pie = piv.clone().addScaledVector(plano, p.poste || 6), altoPoste = piv.y + 0.4;
    const poste = malla(new THREE.CylinderGeometry(0.22, 0.28, altoPoste, 8), madera); poste.position.set(pie.x, altoPoste / 2, pie.z); g.add(poste);
    const viga = malla(new THREE.BoxGeometry(0.3, 0.3, (p.poste || 6) + 0.6), madera); viga.position.copy(piv.clone().addScaledVector(plano, (p.poste || 6) / 2)).setY(piv.y + 0.25); viga.lookAt(viga.position.clone().add(plano).setY(viga.position.y)); g.add(viga);
    const brazo = new THREE.Group(); brazo.position.copy(piv); g.add(brazo);
    const cuerda = malla(new THREE.CylinderGeometry(0.05, 0.05, p.largo, 6), matPe('cuerda', { color: '#5a4a34' }), false); cuerda.position.y = -p.largo / 2; brazo.add(cuerda);
    const tg = new THREE.Vector3(0, 1, 0).cross(plano).normalize();
    let cabeza;
    if (p.aspecto === 'hacha') { cabeza = malla(new THREE.BoxGeometry(0.12, 1.1, 1.3), matPe('acero', { color: '#8a8f96', metalness: 0.8, roughness: 0.3 })); cabeza.lookAt(plano); }
    else { cabeza = malla(uvEnMetros(new THREE.CylinderGeometry(p.radio, p.radio, 2 * p.radio + 0.2, 12), 1), p.aspecto === 'tronco_helado' ? matPe('hielo2', { color: '#d8ecff', roughness: 0.3 }) : madera); cabeza.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tg); }
    cabeza.position.y = -p.largo; brazo.add(cabeza);
    const ejeGiro = new THREE.Vector3(0, -1, 0).cross(plano).normalize();
    g.userData.animar = t => { const e = E.estadoPeligro(el, t); brazo.quaternion.setFromAxisAngle(ejeGiro, e.giro); };
  } else if (p.clase === 'llamarada') {
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, m = malla(geoRocaForma('canto', k % 3), matPe('lava', { color: '#2a2220', roughness: 0.9, emissive: '#ff4a10', emissiveIntensity: 0.08 })); m.scale.setScalar(0.35 + (k % 3) * 0.08); m.position.set(Math.cos(a) * p.radio, 0.1, Math.sin(a) * p.radio); g.add(m); }
    const brasa = new THREE.Mesh(new THREE.CircleGeometry(p.radio * 0.9, 16).rotateX(-Math.PI / 2), matPe('brasa', { color: '#401008', emissive: '#ff5a10', emissiveIntensity: 1.2 })); brasa.position.y = 0.05; g.add(brasa);
    const fuego = new THREE.Mesh(new THREE.ConeGeometry(p.radio, 1, 14, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#ffb03a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const nucleo = new THREE.Mesh(new THREE.ConeGeometry(p.radio * 0.55, 1, 10, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#fff2b0', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.add(fuego, nucleo);
    g.userData.animar = t => { const e = E.estadoPeligro(el, t), h = e.activo ? p.alto * (0.9 + Math.sin(t * 23) * 0.1) : 0.001; fuego.scale.set(1 + Math.sin(t * 17) * 0.06, h, 1); nucleo.scale.set(1, h * 0.7, 1); fuego.visible = nucleo.visible = e.activo; brasa.material.emissiveIntensity = e.activo ? 1.6 : 0.7 + Math.sin(t * 5) * 0.2; };
  }
  if (g.userData.animar) g.userData.animar(ctx.tiempo ? ctx.tiempo() : 0);
  return g;
});
// Adornos (solo se ven): con las fotos de la biblioteca y colores apagados. Los de detalle 2 no se dibujan en calidad baja.
const MAT_AD = {};
const matAd = (k, f) => MAT_AD[k] || (MAT_AD[k] = f());
registrarDibujo('adorno', (el, ctx) => {
  const p = el.props, g = new THREE.Group();
  if (p.detalle > 1 && ctx.calidad === 'baja') return g;
  const rnd = E.mulberry32(p.semilla || 1), L = p.largo || 4;
  const madera = matFoto('madera/t08', '#ffffff'), tabla = matFoto('madera/t03', '#ffffff'), piedra = matFoto('piedra/t05', '#ffffff');
  const caja = (w, h, d, m, x, y, z, ry) => { const b = malla(uvEnMetros(new THREE.BoxGeometry(w, h, d), 1), m); b.position.set(x, y, z); if (ry) b.rotation.y = ry; g.add(b); return b; };
  const cil = (r1, r2, h, m, x, y, z, seg) => { const c = malla(new THREE.CylinderGeometry(r1, r2, h, seg || 8), m); c.position.set(x, y, z); g.add(c); return c; };
  const roca = (tam, x, y, z, piedraTipo) => { const m = malla(geoRocaForma(formaAzar(rnd), Math.floor(rnd() * 3)), materialRoca(piedraTipo || 'granito')); m.scale.set(tam, tam * (0.5 + rnd() * 0.4), tam * (0.8 + rnd() * 0.4)); m.position.set(x, y, z); m.rotation.y = rnd() * 6.28; g.add(m); return m; };
  switch (p.tipo) {
    case 'valla': { const n = Math.max(2, Math.round(L / 1.6)); for (let k = 0; k <= n; k++) caja(0.12, 1.1, 0.12, madera, -L / 2 + k * L / n, 0.45, 0, (rnd() - 0.5) * 0.1); for (const y of [0.45, 0.85]) caja(L, 0.08, 0.05, tabla, 0, y, 0.07); break; }
    case 'murete': caja(L, 0.8 + rnd() * 0.3, 0.55, piedra, 0, 0.3, 0); break;
    case 'ruina': { const n = Math.max(2, Math.round(L / 1.5)); for (let k = 0; k < n; k++) { const h = 0.6 + rnd() * 2.4; caja(L / n + 0.02, h, 0.7, matFoto('piedra/t01', '#e8e2d8'), -L / 2 + (k + 0.5) * L / n, h / 2 - 0.2, 0); } break; }
    case 'carro': {
      caja(2.2, 0.5, 1.3, tabla, 0, 0.95, 0); caja(2.3, 0.08, 1.4, madera, 0, 0.7, 0);
      for (const sx of [-0.6, 0.6]) for (const sz of [-0.72, 0.72]) { const r = malla(new THREE.CylinderGeometry(0.5, 0.5, 0.08, 14), madera); r.rotation.x = Math.PI / 2; r.position.set(sx, 0.5, sz); g.add(r); }
      for (const sz of [-0.4, 0.4]) caja(1.8, 0.06, 0.06, madera, 1.9, 0.6, sz);
      g.rotation.z = 0; break;
    }
    case 'pozo': {
      const anillo = malla(uvEnMetros(new THREE.CylinderGeometry(0.9, 0.95, 0.9, 16, 1, true).translate(0, 0.35, 0), 1), matFoto('piedra/t06', '#ffffff', { side: THREE.DoubleSide })); g.add(anillo);
      const agua = new THREE.Mesh(new THREE.CircleGeometry(0.85, 16).rotateX(-Math.PI / 2), matAd('aguaPozo', () => new THREE.MeshStandardMaterial({ color: '#1e2a2e', roughness: 0.1 }))); agua.position.y = 0.3; g.add(agua);
      for (const sx of [-0.85, 0.85]) caja(0.12, 2.0, 0.12, madera, sx, 1.0, 0);
      const techo = malla(uvEnMetros(new THREE.BoxGeometry(2.1, 0.08, 1.4), 1), matFoto('tejados/t01', '#ffffff')); techo.position.y = 2.05; g.add(techo);
      const cubo = cil(0.15, 0.12, 0.25, matAd('cubo', () => new THREE.MeshStandardMaterial({ color: '#6a5034', roughness: 0.8 })), 0, 1.2, 0); break;
    }
    case 'farol': {
      cil(0.05, 0.07, 3, matAd('hierro', () => new THREE.MeshStandardMaterial({ color: '#2a2a2a', metalness: 0.6, roughness: 0.5 })), 0, 1.5, 0);
      const luz = caja(0.3, 0.42, 0.3, matAd('farolLuz', () => new THREE.MeshStandardMaterial({ color: '#3a2a10', emissive: '#ffbf6a', emissiveIntensity: 1.4, roughness: 0.6 })), 0, 3.15, 0);
      caja(0.38, 0.06, 0.38, matAd('hierro', () => null), 0, 3.4, 0); luz.castShadow = false; break;
    }
    case 'tendedero': case 'banderines': {
      for (const sx of [-L / 2, L / 2]) caja(0.08, 2.4, 0.08, madera, sx, 1.2, 0);
      const cuerda = caja(L, 0.015, 0.015, matAd('cuerda', () => new THREE.MeshStandardMaterial({ color: '#cfc3a8' })), 0, 2.25, 0); cuerda.castShadow = false;
      const COL = ['#b5653a', '#e8e2d4', '#5a6e7a', '#8a7a4a', '#a85a5a', '#6a7a5a'];
      const n = p.tipo === 'banderines' ? Math.round(L / 0.5) : 4;
      for (let k = 0; k < n; k++) {
        const x = -L / 2 + (k + 0.5) * L / n, c = COL[Math.floor(rnd() * COL.length)];
        const mt = matAd('tela' + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, side: THREE.DoubleSide }));
        if (p.tipo === 'banderines') { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.18, 0, 0, 0.18, 0, 0, 0, -0.35, 0], 3)); tri.computeVertexNormals(); const m = malla(tri, mt); m.position.set(x, 2.24 - Math.sin((k + 0.5) / n * Math.PI) * 0.2, 0); g.add(m); }
        else { const m = malla(new THREE.PlaneGeometry(0.6 + rnd() * 0.4, 0.5 + rnd() * 0.5), mt); m.position.set(x, 1.95, 0); g.add(m); }
      }
      break;
    }
    case 'seta': for (let k = 0; k < 3 + Math.floor(rnd() * 3); k++) {
      const x = (rnd() - 0.5) * 1.2, z = (rnd() - 0.5) * 1.2, s = 0.12 + rnd() * 0.12;
      cil(s * 0.3, s * 0.4, s * 1.2, matAd('pieSeta', () => new THREE.MeshStandardMaterial({ color: '#e0d6c0' })), x, s * 0.6, z, 6);
      const c = malla(new THREE.SphereGeometry(s, 10, 6, 0, 6.29, 0, Math.PI / 2).scale(1, 0.55, 1), matAd('somSeta', () => new THREE.MeshStandardMaterial({ color: '#8a4a2c', roughness: 0.7 }))); c.position.set(x, s * 1.2, z); g.add(c);
    } break;
    case 'tronco': {
      const r = 0.25 + rnd() * 0.15, t = malla(uvEnMetros(new THREE.CylinderGeometry(r, r * 1.1, L, 12, 1, true), 1), madera); t.rotation.z = Math.PI / 2; t.position.y = r * 0.8; g.add(t);
      for (const sx of [-L / 2, L / 2]) { const tapa = malla(new THREE.CircleGeometry(r, 12), matFoto('madera/t02', '#ffffff')); tapa.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2; tapa.position.set(sx, r * 0.8, 0); g.add(tapa); }
      break;
    }
    case 'hito': { let y = 0; for (let k = 0; k < 5; k++) { const tam = 0.55 - k * 0.08; const m = roca(tam, (rnd() - 0.5) * 0.08, y + tam * 0.25, (rnd() - 0.5) * 0.08, 'gris'); m.scale.y = tam * 0.45; y += tam * 0.42; } break; }
    case 'cantos': for (let k = 0; k < 5; k++) roca(0.2 + rnd() * 0.45, (rnd() - 0.5) * 2.5, 0.05, (rnd() - 0.5) * 2.5, ctx.esc.terreno.bioma === 'volcanico' ? 'oscura' : ctx.esc.terreno.bioma === 'desierto' ? 'ocre' : 'granito'); break;
    case 'huesos': {
      const hueso = matAd('hueso', () => new THREE.MeshStandardMaterial({ color: '#d9d0bc', roughness: 0.85 }));
      for (let k = 0; k < 4; k++) { const b = cil(0.04, 0.05, 0.5 + rnd() * 0.5, hueso, (rnd() - 0.5) * 1.2, 0.05, (rnd() - 0.5) * 1.2, 5); b.rotation.z = Math.PI / 2; b.rotation.y = rnd() * 6.28; }
      const cr = malla(new THREE.SphereGeometry(0.18, 8, 6).scale(1, 0.8, 1.3), hueso); cr.position.set(0.3, 0.12, 0); g.add(cr); break;
    }
    case 'fumarola': {
      for (let k = 0; k < 4; k++) roca(0.35 + rnd() * 0.4, (rnd() - 0.5) * 1.4, 0.05, (rnd() - 0.5) * 1.4, 'oscura');
      const n = 26, pos = new Float32Array(n * 3), sem = []; for (let k = 0; k < n; k++) sem.push([rnd() - 0.5, rnd(), rnd() - 0.5]);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, matAd('humo', () => new THREE.PointsMaterial({ color: '#cfc8c0', size: 0.9, transparent: true, opacity: 0.25, depthWrite: false }))); pts.frustumCulled = false; g.add(pts);
      g.userData.animar = t => { for (let k = 0; k < n; k++) { const f = (t * 0.12 + sem[k][1]) % 1; pos[k * 3] = sem[k][0] * (0.4 + f * 1.6); pos[k * 3 + 1] = 0.3 + f * 4; pos[k * 3 + 2] = sem[k][2] * (0.4 + f * 1.6); } geo.attributes.position.needsUpdate = true; };
      g.userData.animar(0); break;
    }
    case 'cactus': {
      const verde = matAd('cactus', () => new THREE.MeshStandardMaterial({ color: '#5a6e3e', roughness: 0.8 })), H = 1.6 + rnd() * 1.6;
      cil(0.18, 0.2, H, verde, 0, H / 2, 0, 10);
      for (const lado of [-1, 1]) if (rnd() < 0.75) { const y = H * (0.35 + rnd() * 0.3), b = cil(0.12, 0.12, 0.5, verde, lado * 0.35, y, 0, 8); b.rotation.z = Math.PI / 2; cil(0.12, 0.12, 0.7, verde, lado * 0.55, y + 0.35, 0, 8); }
      break;
    }
  }
  return g;
});
// Zona resbaladiza y casas: la zona solo es un dato para el juego (el suelo ya tiene su material); no se dibuja
registrarDibujo('zona_deslizar', () => new THREE.Group());
registrarDibujo('luz', (el, ctx) => {
  const g = new THREE.Group(), p = el.props;
  const bombilla = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: p.color }));
  bombilla.position.y = 3;
  const poste = malla(new THREE.CylinderGeometry(0.07, 0.1, 3, 8), mat('#333333')); poste.position.y = 1.5;
  const luz = new THREE.PointLight(p.color, p.intensidad, p.alcance, 2); luz.position.y = 3;
  g.add(bombilla, poste, luz); void ctx; return g;
});
registrarDibujo('cartel', (el) => {
  const g = new THREE.Group();
  const poste = malla(new THREE.BoxGeometry(0.25, 2.6, 0.25), mat('#5a3d22')); poste.position.y = 1.3;
  const tabla = malla(new THREE.BoxGeometry(2.6, 1.3, 0.12), [mat(el.props.color), mat(el.props.color), mat(el.props.color), mat(el.props.color),
    new THREE.MeshStandardMaterial({ map: texturaTexto(el.props.texto || '', el.props.color) }), new THREE.MeshStandardMaterial({ map: texturaTexto(el.props.texto || '', el.props.color) })]);
  tabla.position.y = 2.5;
  g.add(poste, tabla); return g;
});
registrarDibujo('camara', (el, ctx) => {
  const g = new THREE.Group();
  if (!ctx.editor) return g;
  const c = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.6, 4).rotateX(-Math.PI / 2), mat('#222', { emissive: '#3498db', emissiveIntensity: 0.6 }));
  c.position.y = el.props.altura; c.rotation.x = el.props.inclinacion * DEG;
  const palo = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, el.props.altura, 4), new THREE.MeshBasicMaterial({ color: '#3498db' })); palo.position.y = el.props.altura / 2;
  g.add(c, palo); return g;
});

// Modelos GLB (importados o de la biblioteca del Creador RPG)
function marcadorFalta(texto) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), new THREE.MeshStandardMaterial({ color: '#c0392b', wireframe: true }));
  m.position.y = 0.75; g.add(m);
  const et = crearEtiqueta(texto, { alto: 0.8 }); et.position.y = 2.2; g.add(et);
  return g;
}
function dibujarModelo(el, ctx, ruta, altura) {
  const g = new THREE.Group();
  if (!ruta) { g.add(marcadorFalta('Sin modelo')); return g; }
  const temporal = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#888', wireframe: true }));
  temporal.position.y = 0.5; temporal.scale.setScalar(Math.max(1, altura || 2)); g.add(temporal);
  ctx.cargarModelo(ruta).then(res => {
    g.remove(temporal);
    if (!res) { g.add(marcadorFalta('No se pudo cargar')); return; }
    const obj = SkeletonUtils.clone(res.escena);
    // base en y = 0, centrado en x/z y, si se pide, escalado a una altura
    const caja = new THREE.Box3().setFromObject(obj), tam = caja.getSize(new THREE.Vector3());
    const s = altura > 0 && tam.y > 0 ? altura / tam.y : 1;
    obj.scale.multiplyScalar(s);
    const c = caja.getCenter(new THREE.Vector3());
    obj.position.set(-c.x * s, -caja.min.y * s, -c.z * s);
    obj.traverse(o => { if (o.isMesh) { o.castShadow = el.props.sombras !== false; o.receiveShadow = true; } });
    g.add(obj);
    if (res.animaciones && res.animaciones.length) ctx.animar(obj, res.animaciones);
    ctx.alCambiar();
  });
  return g;
}
// Puentes: el .glb tal cual (cruza a lo largo de su X), estirado al largo y al ancho de la calzada
registrarDibujo('puente', (el, ctx) => {
  const def = E.PUENTES[el.props.modelo] || E.PUENTES.romano;
  const g = new THREE.Group();
  const sx = (el.props.largo || def.vano) / def.vano, sz = (el.props.ancho || def.calzada) / def.calzada;
  const tmp = new THREE.Mesh(new THREE.BoxGeometry(def.vano * sx, def.centro, def.calzada * sz), new THREE.MeshBasicMaterial({ color: '#888', wireframe: true }));
  tmp.position.y = def.centro / 2; g.add(tmp);
  ctx.cargarModelo(def.archivo).then(res => {
    g.remove(tmp);
    if (!res) { g.add(marcadorFalta('No se pudo cargar el puente')); return; }
    const obj = SkeletonUtils.clone(res.escena);
    obj.scale.set(sx, 1, sz);
    obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(obj);
    ctx.alCambiar();
  });
  return g;
});
// Edificios de esta app (glb/edificios/) con su altura real: se usa si el elemento no pide otra
export const EDIFICIOS = [
  { ruta: 'glb/edificios/iglesia_granada_moguer.glb', nombre: 'Iglesia de la Granada (Moguer) · torre de 48 m', alto: 48 }
];
registrarDibujo('glb', (el, ctx) => dibujarModelo(el, ctx, el.props.modelo, el.props.alturaObjetivo || (EDIFICIOS.find(e => e.ruta === el.props.modelo) || {}).alto || 0));
registrarDibujo('enemigo', (el, ctx) => {
  const g = dibujarModelo(el, ctx, el.props.modelo, el.props.alturaObjetivo || 2.4);
  if (ctx.editor || ctx.etiquetas) { const et = crearEtiqueta((el.nombre || 'Enemigo') + ' · Nv ' + el.props.nivel, { alto: 0.9 }); et.position.y = (el.props.alturaObjetivo || 2.4) + 1; g.add(et); }
  return g;
});

// RPG: maqueta del pueblo (casas y muralla a partir de su configuración del Creador de Pueblos)
const PALETAS_PUEBLO = {
  andaluz: ['#f5f2ea', '#b4532a'], l2_fantasy: ['#d9cdb4', '#8b3a2f'], european: ['#e8dcc6', '#9c4a30'], fortified: ['#b8ad9c', '#5d4a3a'], trade: ['#e6d2a8', '#a4532d'],
  dwarven: ['#8f8577', '#4b4038'], elven: ['#e9efe0', '#3f7a5a'], desert: ['#e3c99a', '#c9a46a'], nordic: ['#8a6a4a', '#3e4a52'], oriental: ['#e7dcc8', '#7a2a2a'], swamp: ['#7a6a52', '#4a5a3a']
};
registrarDibujo('pueblo', (el, ctx) => {
  const cfg = el.props.cfg || E.cfgPuebloPorDefecto(1, 3), R = el.props.radio, esc = ctx.esc;
  const g = new THREE.Group(); g.userData.sinEscala = true;
  const [pared, tejado] = PALETAS_PUEBLO[cfg.style] || PALETAS_PUEBLO.european;
  const rng = E.crearAzar(cfg.seed || 1);
  const yLocal = (x, z) => E.alturaEn(esc, el.x + x, el.z + z) - ctx.baseY;
  // Suelo de la plaza y calles principales
  const suelo = new THREE.CircleGeometry(R * 0.2, 40).rotateX(-Math.PI / 2);
  const ps = suelo.attributes.position;
  for (let k = 0; k < ps.count; k++) ps.setY(k, yLocal(ps.getX(k), ps.getZ(k)) + 0.08);
  const mSuelo = malla(pintarGeo(suelo, '#b3a48e', 0.05), MAT_VC_SUAVE, false); mSuelo.userData.maqueta = true; g.add(mSuelo);
  const geos = [];
  const rot = (cfg.rotation || 0) * DEG;
  // calles: las 4 principales y, hasta el borde del terreno del pueblo, las de salida hacia los caminos
  const calles = [0, 1, 2, 3].map(s => ({ a: rot + s * Math.PI / 2, largo: R * 0.95 }));
  for (const ex of (cfg.exits || [])) calles.push({ a: rot + ex.angle * DEG, largo: E.mitadTerrenoPueblo(cfg) / Math.max(Math.abs(Math.cos(ex.angle * DEG)), Math.abs(Math.sin(ex.angle * DEG))) });
  calles.forEach((cl, s) => {
    const a = cl.a, ancho = cfg.roadWidth || 7, n = Math.ceil(cl.largo / 4);
    const calle = new THREE.PlaneGeometry(ancho, cl.largo, 1, n).rotateX(-Math.PI / 2);
    calle.translate(0, 0, cl.largo / 2); calle.rotateY(-a + Math.PI / 2);
    const pc = calle.attributes.position;
    for (let k = 0; k < pc.count; k++) pc.setY(k, yLocal(pc.getX(k), pc.getZ(k)) + 0.07);
    geos.push(pintarGeo(calle, '#9c8f7c', 0.05, s));
  });
  // Casas en anillos, sin pisar las calles
  const nCasas = Math.round((cfg.size || 3) * 9 * (cfg.houseDensity || 80) / 80);
  // sin casas en los solares de los edificios del escenario (la iglesia…)
  const solares = reservasDePueblo(esc, el, E.dentroTerrenoPueblo).pols;
  const enSolar = (x, z) => solares.some(P => { let d = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) d = !d; } return d; });
  const casas = [];
  for (let k = 0; k < nCasas * 6 && casas.length < nCasas; k++) {
    const a = rng.next() * Math.PI * 2, d = R * (0.24 + rng.next() * 0.58);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    // distancia a las calles (4 rectas desde el centro)
    let lejos = true;
    for (let s = 0; s < 4; s++) { const b = rot + s * Math.PI / 2; const dist = Math.abs(-Math.sin(b) * x + Math.cos(b) * z); const proy = Math.cos(b) * x + Math.sin(b) * z; if (proy > 0 && dist < (cfg.roadWidth || 7) / 2 + 5) lejos = false; }
    if (!lejos || casas.some(c => Math.hypot(c.x - x, c.z - z) < 11)) continue;
    if ([[0, 0], [6, 6], [-6, 6], [6, -6], [-6, -6]].some(([ox, oz]) => enSolar(el.x + x + ox, el.z + z + oz))) continue;
    casas.push({ x, z, w: 6 + rng.next() * 4, f: 6 + rng.next() * 3, pisos: 1 + Math.floor(rng.next() * (cfg.maxFloors || 2)), a: Math.atan2(z, x) });
  }
  for (const c of casas) {
    const h = c.pisos * 3.2, y = yLocal(c.x, c.z);
    const cuerpo = new THREE.BoxGeometry(c.w, h + 1, c.f); cuerpo.translate(0, (h + 1) / 2 - 1, 0);
    const techo = new THREE.ConeGeometry(Math.hypot(c.w, c.f) / 2 + 0.4, 3.4, 4); techo.rotateY(Math.PI / 4); techo.scale(c.w / Math.hypot(c.w, c.f) * 1.41, 1, c.f / Math.hypot(c.w, c.f) * 1.41); techo.translate(0, h + 1.7, 0);
    for (const [geo, col] of [[cuerpo, pared], [techo, tejado]]) { geo.rotateY(-c.a); geo.translate(c.x, y, c.z); geos.push(pintarGeo(geo, col, 0.12, Math.round(c.x * 13))); }
  }
  // Muralla con 4 puertas y torres
  if (cfg.hasWalls) {
    const rm = R * 0.88, segs = 48;
    for (let k = 0; k < segs; k++) {
      const a0 = k / segs * Math.PI * 2, a1 = (k + 1) / segs * Math.PI * 2, am = (a0 + a1) / 2;
      const enPuerta = [0, 1, 2, 3].some(s => { let d = Math.abs(((am - rot - s * Math.PI / 2) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI); return d < 0.07; });
      if (enPuerta) continue;
      const x0 = Math.cos(a0) * rm, z0 = Math.sin(a0) * rm, x1 = Math.cos(a1) * rm, z1 = Math.sin(a1) * rm;
      const largo = Math.hypot(x1 - x0, z1 - z0) + 0.4, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const w = new THREE.BoxGeometry(largo, 7, 1.6); w.translate(0, 2.5, 0); w.rotateY(-Math.atan2(z1 - z0, x1 - x0)); w.translate(mx, yLocal(mx, mz), mz);
      geos.push(pintarGeo(w, '#8d8478', 0.08, k));
      if (k % 6 === 0) { const t = new THREE.CylinderGeometry(2.4, 2.6, 11, 8); t.translate(x0, yLocal(x0, z0) + 4, z0); geos.push(pintarGeo(t, '#7f776b', 0.08, k + 99)); }
    }
  }
  if (geos.length) { const mq = malla(unir(geos), MAT_VC); mq.userData.maqueta = true; g.add(mq); }
  if (ctx.editor || ctx.etiquetas) { const et = crearEtiqueta('🏘 ' + el.nombre + ' · Nv ' + (el.props.nivel || 1), { alto: Math.max(4, R * 0.06) }); et.position.y = yLocal(0, 0) + 22; g.add(et); }
  return g;
});
registrarDibujo('zona', (el, ctx) => {
  const p = el.props, g = new THREE.Group(); g.userData.sinEscala = true;
  const col = COLOR_ZONA[p.subtipo] || '#e74c3c';
  // Enemigos colocados en la zona
  const lista = (p.enemigos || []).filter(e => e && e.modelo);
  const rng = E.crearAzar(p.semilla || 1);
  let total = 0;
  for (const en of lista) {
    for (let k = 0; k < Math.min(20, en.cantidad || 1) && total < 40; k++, total++) {
      const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * p.radio * 0.75;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const m = dibujarModelo({ props: { sombras: true } }, ctx, en.modelo, en.alto || 2.4);
      m.position.set(x, E.alturaEn(ctx.esc, el.x + x, el.z + z) - ctx.baseY, z);
      m.rotation.y = rng.next() * Math.PI * 2;
      g.add(m);
    }
  }
  if (ctx.editor || ctx.etiquetas) {
    const et = crearEtiqueta('⚔ ' + el.nombre + ' · Nv ' + p.nivelMin + '–' + p.nivelMax, { alto: Math.max(3, p.radio * 0.05), fondo: 'rgba(80,10,10,0.7)' });
    et.position.y = E.alturaEn(ctx.esc, el.x, el.z) - ctx.baseY + 12; g.add(et);
  }
  g.userData.colorArea = col;
  return g;
});
registrarDibujo('mazmorra', (el, ctx) => {
  const g = new THREE.Group();
  const piedra = '#6f6a63';
  for (const s of [-1, 1]) { const p = malla(new THREE.BoxGeometry(1.6, 6, 1.6), mat(piedra)); p.position.set(s * 3, 3, 0); g.add(p); }
  const din = malla(new THREE.BoxGeometry(8.2, 1.6, 2), mat('#5d5852')); din.position.y = 6.6; g.add(din);
  const hueco = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 6), new THREE.MeshBasicMaterial({ color: '#050505' })); hueco.position.set(0, 3, -0.2); g.add(hueco);
  const fondo = malla(new THREE.BoxGeometry(9, 8, 6), mat('#57524b')); fondo.position.set(0, 3.5, -3.4); g.add(fondo);
  for (let k = 0; k < 5; k++) { const r = malla(geoRoca(k), mat('#6a655d', { vertexColors: true, flatShading: true })); r.scale.setScalar(1.5 + (k % 3)); r.position.set(-5 + k * 2.5, 0, -6 - (k % 2) * 2); g.add(r); }
  if (ctx.editor || ctx.etiquetas) { const et = crearEtiqueta('🕳 ' + el.nombre + ' · Nv ' + el.props.nivel, { alto: 2.4 }); et.position.y = 10; g.add(et); }
  return g;
});

// ---------------------------------------------------------------------------
// Vallas y barreras a lado y lado de los caminos (por instancias; las piezas largas van de un poste al siguiente)
// ---------------------------------------------------------------------------
const BLANCO = new THREE.Color(1, 1, 1);
function texturaRayas(c1, c2, n) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 8;
  const ctx = cv.getContext('2d');
  for (let k = 0; k < n * 2; k++) { ctx.fillStyle = k % 2 ? c2 : c1; ctx.fillRect(k * 64 / (n * 2), 0, 64 / (n * 2) + 1, 8); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Material con una foto de la biblioteca del Creador de Pueblos (assets/texturas, js/texturas-lib.js)
// Enriquecido con los mapas PBR 2K de Poly Haven / respaldo procedural en Canvas (nor_gl, Rough, AO) cuando el pilar PBR está activo.
const cacheFotos = new Map();
let pbrGlobalActivo = true;
function matFoto(id, color, extra) {
  const k = id + color + JSON.stringify(extra || {});
  if (cacheFotos.has(k)) return cacheFotos.get(k);
  const T = window.TexturasLib;
  let map = T ? T.textura(THREE, id) : null;
  if (!map) { // grupos que no están en el catálogo de TexturasLib (setos, hierba): se cargan por su ruta
    map = new THREE.TextureLoader().load(rutaMundos('assets/texturas/' + id + '.jpg'));
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  }
  const m = new THREE.MeshStandardMaterial(Object.assign({ color: map ? color : '#9a8a78', map, roughness: 0.9 }, extra || {}));
  vincularMaterialPBR(m, categoriaDeTextura(id), { conservarAlbedo: !!map, activo: pbrGlobalActivo });
  cacheFotos.set(k, m);
  return m;
}
const cachePiezas = {};
const pieza = (id, crear) => () => cachePiezas[id] || (cachePiezas[id] = crear());
const PIEZAS = {
  poste_madera: pieza('poste_madera', () => ({ geo: new THREE.BoxGeometry(0.14, 1.15, 0.14).translate(0, 0.5, 0), mat: matFoto('madera/t01', '#c9b49a') })),
  riel_madera: pieza('riel_madera', () => ({ geo: new THREE.BoxGeometry(1, 0.11, 0.05), mat: matFoto('madera/t07', '#d8c6ae') })),
  poste_metal: pieza('poste_metal', () => ({ geo: new THREE.BoxGeometry(0.1, 0.8, 0.12).translate(0, 0.3, 0), mat: mat('#9aa1a8', { metalness: 0.15, roughness: 0.55 }) })),
  bionda: pieza('bionda', () => ({ geo: new THREE.BoxGeometry(1, 0.32, 0.07), mat: mat('#d3d8de', { metalness: 0.2, roughness: 0.35 }) })),
  neumatico: pieza('neumatico', () => ({ geo: new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).translate(0, 0.12, 0), mat: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }) })),
  muro: pieza('muro', () => {
    const f = new THREE.Shape([[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.12, 0.3], [0.09, 0.9], [-0.09, 0.9], [-0.12, 0.3], [-0.3, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(f, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2);
    return { geo: uvEnMetros(g, 1.5), mat: Object.assign(matFoto('piedra/t07', '#ffffff'), {}) };
  }),
  poste_cinta: pieza('poste_cinta', () => ({ geo: new THREE.CylinderGeometry(0.025, 0.03, 1.0, 6).translate(0, 0.5, 0), mat: mat('#e8e8e8'), sombra: false })),
  cinta: pieza('cinta', () => { const t = texturaRayas('#e3262b', '#ffffff', 4); return { geo: new THREE.PlaneGeometry(1, 0.08), mat: new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.6 }), sombra: false }; }),
  bala_paja: pieza('bala_paja', () => ({ geo: uvEnMetros(new THREE.BoxGeometry(1.2, 0.6, 0.6).translate(0, 0.3, 0), 0.6), mat: matFoto('hierba/t03', '#f2e2b0') })),
  cono: pieza('cono', () => ({ geo: unir([pintarGeo(new THREE.ConeGeometry(0.17, 0.5, 12).translate(0, 0.27, 0), '#f26a1b', 0), pintarGeo(new THREE.BoxGeometry(0.4, 0.03, 0.4).translate(0, 0.015, 0), '#222222', 0)]), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }) })),
  panel_publi: pieza('panel_publi', () => ({ geo: new THREE.BoxGeometry(2.8, 0.9, 0.06).translate(0, 0.85, 0), mat: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }) })),
  seto: pieza('seto', () => ({ geo: uvEnMetros(new THREE.BoxGeometry(1, 1.3, 0.9).translate(0, 0.62, 0), 1.2), mat: matFoto('setos/t01', '#ffffff', { roughness: 1 }) })),
  muro_piedra: pieza('muro_piedra', () => ({ geo: uvEnMetros(new THREE.BoxGeometry(1, 1.0, 0.6).translate(0, 0.45, 0), 1.2), mat: matFoto('piedra/t01', '#ffffff') })),
  pata_publi: pieza('pata_publi', () => ({ geo: new THREE.BoxGeometry(0.06, 0.45, 0.4).translate(0, 0.22, 0), mat: mat('#555a60') }))
};
const COLORES_PUBLI = ['#1f6fd1', '#d62a2a', '#f2c12e', '#2c9a4b', '#ffffff', '#111111'].map(c => new THREE.Color(c));

// Recorre las barreras de un camino y añade sus piezas a «piezas» (id → [{ m: Matrix4, color }])
function colocarBarreras(esc, c, piezas) {
  const mu = E.muestrearCamino(c, 1);
  const total = mu[mu.length - 1].d;
  if (total <= 0) return;
  const enD = d => {
    if (c.cerrado) d = ((d % total) + total) % total; else d = E.clamp(d, 0, total);
    let a = 0, b = mu.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (mu[m].d < d) a = m; else b = m; }
    const t = (d - mu[a].d) / Math.max(1e-6, mu[b].d - mu[a].d);
    let dx = mu[b].x - mu[a].x, dz = mu[b].z - mu[a].z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    return { x: mu[a].x + (mu[b].x - mu[a].x) * t, z: mu[a].z + (mu[b].z - mu[a].z) * t, dx, dz };
  };
  const meter = (id, m, color) => (piezas[id] = piezas[id] || []).push({ m, color });
  const q = new THREE.Quaternion(), eje = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
  const poner = (id, p, giro, esc1, color) => meter(id, new THREE.Matrix4().compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(eje, giro), s.setScalar(esc1 || 1)), color);
  // pieza larga de a a b (a la altura h sobre el suelo), con su largo como escala en x
  const tramo = (id, a, b, h, color) => {
    const dir = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z), largo = dir.length();
    if (largo < 0.05) return;
    meter(id, new THREE.Matrix4().compose(v.set((a.x + b.x) / 2, (a.y + b.y) / 2 + h, (a.z + b.z) / 2), new THREE.Quaternion().setFromUnitVectors(X, dir.normalize()), s.set(largo + 0.02, 1, 1)), color);
  };
  for (const b of c.barreras || []) {
    const def = (E.TIPOS_BARRERA.find(t => t[0] === b.tipo) || E.TIPOS_BARRERA[0])[2];
    let d0 = b.desde || 0, d1 = b.hasta == null ? total : b.hasta;
    if (d1 < d0) { if (!c.cerrado) continue; d1 += total; }
    const n = Math.max(1, Math.round((d1 - d0) / def.paso));
    const lados = b.lado === 'izq' ? [1] : b.lado === 'der' ? [-1] : [1, -1];
    for (const lado of lados) {
      const off = lado * (c.ancho / 2 + (b.separacion == null ? 1 : b.separacion));
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const p = enD(d0 + (d1 - d0) * k / n);
        const x = p.x - p.dz * off, z = p.z + p.dx * off;
        pts.push({ x, z, y: E.alturaEn(esc, x, z), giro: Math.atan2(p.dx, p.dz) });
      }
      const rnd = E.mulberry32(E.hashTexto(c.id + b.tipo + lado + d0));
      const pueblos = esc.elementos.filter(e => e.tipo === 'pueblo' && e.props.cfg);
      const enPueblo = p => pueblos.some(pu => E.dentroTerrenoPueblo(pu, p.x, p.z, -2));
      pts.forEach((p, k) => {
        if (enPueblo(p)) return; // dentro del pueblo mandan sus calles
        let sig = pts[k + 1];
        if (sig && enPueblo(sig)) sig = null;
        switch (b.tipo) {
          case 'valla_madera': poner('poste_madera', p, p.giro); if (sig) { tramo('riel_madera', p, sig, 0.45); tramo('riel_madera', p, sig, 0.9); } break;
          case 'guardarrail': poner('poste_metal', p, p.giro); if (sig) tramo('bionda', p, sig, 0.55); break;
          case 'muro': if (sig) tramo('muro', p, sig, 0, new THREE.Color(k % 2 ? '#c9c4ba' : '#bdb7ac')); break;
          case 'cinta': poner('poste_cinta', p, p.giro); if (sig) tramo('cinta', p, sig, 0.92); break;
          case 'seto': if (sig) tramo('seto', p, sig, 0, new THREE.Color().setHSL(0.3, 0.2, 0.85 + rnd() * 0.15)); break;
          case 'muro_piedra': if (sig) tramo('muro_piedra', p, sig, 0); break;
          case 'neumaticos': {
            const col = k % 2 ? new THREE.Color('#1c1c1c') : (k % 4 === 0 ? new THREE.Color('#e9e9e9') : new THREE.Color('#c62828'));
            for (let h = 0; h < 3; h++) poner('neumatico', { x: p.x, y: p.y + h * 0.24, z: p.z }, rnd() * 6, 1, h === 2 ? col : new THREE.Color('#1c1c1c'));
            break;
          }
          case 'balas_paja': if (k < pts.length - 1 || pts.length === 1) poner('bala_paja', p, p.giro + Math.PI / 2 + (rnd() - 0.5) * 0.1); break;
          case 'conos': poner('cono', p, rnd() * 6); break;
          case 'valla_publi': if (k < pts.length - 1 || pts.length === 1) {
            const giro = p.giro + Math.PI / 2;
            poner('panel_publi', p, giro, 1, COLORES_PUBLI[Math.floor(rnd() * COLORES_PUBLI.length)]);
            for (const sx of [-1.1, 1.1]) poner('pata_publi', { x: p.x + Math.cos(giro) * sx, y: p.y, z: p.z - Math.sin(giro) * sx }, giro);
          } break;
        }
      });
    }
  }
}

// ---------------------------------------------------------------------------
// La escena
// ---------------------------------------------------------------------------
export class Escena3D {
  // opts: { scene, renderer, editor, calidad: 'baja'|'media'|'alta', cargarModeloLocal(id) → Promise<ArrayBuffer>, alCambiar() }
  constructor(opts) {
    this.o = Object.assign({ editor: false, calidad: 'media', etiquetas: true, mostrarAreas: true }, opts);
    this.scene = opts.scene;
    this.renderer = opts.renderer;
    this.raiz = new THREE.Group(); this.scene.add(this.raiz);
    this.gTerreno = new THREE.Group(); this.gCaminos = new THREE.Group(); this.gElementos = new THREE.Group(); this.gAreas = new THREE.Group();
    this.gBarreras = new THREE.Group(); this.gBarreras.name = 'barreras';
    this.raiz.add(this.gTerreno, this.gCaminos, this.gElementos, this.gAreas, this.gBarreras);
    this.objetos = new Map(); // id → Object3D
    this.modelos = new Map(); // ruta → Promise<{ escena, animaciones }>
    this.mezcladores = [];
    this.reloj = 0;
    this._muestrasCaminos = null;
    this.loader = new GLTFLoader();
    const draco = new DRACOLoader(); draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.186.1/examples/jsm/libs/draco/gltf/');
    this.loader.setDRACOLoader(draco); this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.vegetacion = new Vegetacion({ renderer: this.renderer, loader: this.loader, calidad: this.o.calidad, especies: E.ARBOLES_GLB });
    this.raiz.add(this.vegetacion.grupo);
    this.tiempoAgua = { value: 0 };
    this.matsAgua = [];
    this.entornoAgua = new EntornoAgua(this.renderer);
    this.pradera = new Pradera({ renderer: this.renderer, calidad: this.o.calidad });
    this.raiz.add(this.pradera.grupo);
    // Texturas reales del suelo y de los caminos: mientras cargan se ven los colores planos. Si la gráfica no puede
    // con su shader, se vuelve a los colores planos y se avisa (con el error, para poder arreglarlo).
    const r0 = this.renderer;
    const antes = r0.debug.onShaderError;
    r0.debug.onShaderError = (gl, prog, vs, fs) => {
      const log = (gl.getProgramInfoLog(prog) || '') + ' ' + (gl.getShaderInfoLog(fs) || '') + ' ' + (gl.getShaderInfoLog(vs) || '');
      console.error('Error de shader:', log);
      const src = gl.getShaderSource(fs) || '';
      if (/muestraCapa/.test(src) && this.suelos) this.desactivarSuelos('La gráfica de este dispositivo no admite las texturas del suelo; se usan colores planos. (' + log.trim().slice(0, 160) + ')');
      else if (typeof antes === 'function') antes(gl, prog, vs, fs);
    };
    const tactil = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (this.o.texturasSuelo !== false) cargarSuelos(this.o.calidad === 'baja' || tactil ? 256 : 512).then(s => {
      if (this._sinSuelos) return;
      this.suelos = s;
      if (this.esc) { this.construirTerreno(); this.construirCaminos(); }
    }).catch(e => this.o.alAviso && this.o.alAviso('No se pudieron cargar las texturas del suelo: ' + e.message));
    this.fotorrealismo = normalizarPilares(opts.fotorrealismo);
    pbrGlobalActivo = this.fotorrealismo.pbr;
    setPBRRocas(this.fotorrealismo.pbr);
    this._crearAmbiente();
    this.texSuelo = texturaRuido(256, 200, 55, 11);
  }

  desactivarSuelos(motivo) {
    if (this._sinSuelos) return;
    this._sinSuelos = true; this.suelos = null; this._matCamino = null;
    setTimeout(() => { if (this.esc) { this.construirTerreno(); this.construirCaminos(); } }, 0);
    if (motivo && this.o.alAviso) this.o.alAviso(motivo);
  }

  // --- Cielo, sol, IBL, rebote cálido y atmósfera ---
  _crearAmbiente() {
    this.cielo = new Sky(); this.cielo.scale.setScalar(10000);
    const u = this.cielo.material.uniforms;
    u.turbidity.value = 2; u.rayleigh.value = 0.9; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    this.scene.add(this.cielo);
    // Cielo dinámico volumétrico (por defecto): Rayleigh+Mie, nubes animadas, sol HDR, estrellas y luna
    this.cieloDinamico = new CieloDinamico({ brillo: 2.15 });
    this.cieloDinamico.malla.visible = true;
    this.scene.add(this.cieloDinamico.malla);
    // Cielo con fotos 360° de nubes reales (opción secundaria) y Sky clásico procedural
    this.cieloFoto = new CieloFoto(this.o.rutaCielos);
    this.cieloFoto.malla.visible = false;
    this.scene.add(this.cieloFoto.malla);
    this.modoCielo = 'dinamico';
    this.sol = new THREE.DirectionalLight('#fff4e0', 2.4);
    this.sol.castShadow = this.o.calidad !== 'baja';
    const sm = this.o.calidad === 'alta' ? 4096 : 2048;
    this.sol.shadow.mapSize.set(sm, sm);
    this.sol.shadow.bias = -0.0003; this.sol.shadow.normalBias = 0.45; this.sol.shadow.radius = 2.5;
    this.scene.add(this.sol, this.sol.target);
    this._intensidadSol = 2.4;
    // Mejora 1: Sombras en cascada (CSM de 3 rangos con texel snapping)
    this.csm = new SistemaSombrasCascada(this.scene, this.sol, {
      activo: this.fotorrealismo.csm,
      sombras: this.o.calidad !== 'baja',
      perfil: this.fotorrealismo.perfil,
      calidad: this.o.calidad
    });
    this.hemi = new THREE.HemisphereLight('#cfe3ff', '#5a5040', 0.9);
    this.scene.add(this.hemi);
    // Pilar 1: luz de rebote cálida opuesta al sol + ambiente plano de respaldo cuando IBL está desactivado
    this.luzRebote = crearLuzRebote();
    this.scene.add(this.luzRebote, this.luzRebote.target);
    this.luzPlana = new THREE.AmbientLight('#ffffff', 0);
    this.scene.add(this.luzPlana);
    // Pilar 4: perspectiva aérea FogExp2 + capas suaves de bruma y haces volumétricos de fondo
    this._colorNiebla = new THREE.Color('#bcd3e6');
    this._niebla = 0.35;
    this.scene.fog = this.fotorrealismo.atmosfera ? new THREE.FogExp2(this._colorNiebla, 0.0018) : null;
    this.atmosferaVol = crearAtmosferaVolumetrica(700);
    this.atmosferaVol.visible = this.fotorrealismo.atmosfera;
    this.scene.add(this.atmosferaVol);
    this.foco = new THREE.Vector3();
    // Mejora 2 y 5: Postprocesado EffectComposer (lazy en render), comparador dividido y auto-ajuste por FPS
    this.post = null;
    this.comparador = { activo: false, split: 0.5 };
    this.monitorFps = new MonitorFPS((nuevoPerfil, fps) => {
      this.setPerfilRendimiento(nuevoPerfil);
      const meta = PERFILES_RENDIMIENTO[nuevoPerfil];
      if (this.o.alAviso) this.o.alAviso('Auto-FPS (' + fps + ' fps): perfil → ' + (meta ? meta.nombre : nuevoPerfil));
    });
    // Pilar 5: ACESFilmicToneMapping, sRGB, iluminación física, PCFSoftShadowMap y órbita suave
    aplicarPostprocesado(this.renderer, this.sol, this.o.controles, this.fotorrealismo.post, {
      calidad: this.o.calidad, perfil: this.fotorrealismo.perfil, dia: 1, scene: this.scene
    });
    // SDK del Mundo: colisionadores/consultas unificadas + clima dinámico (partículas/rayos) + audio ambiental procedural
    this.sdk = new MundoSDK(null, { escena3D: this, core: E });
    this.audio = new AudioEntorno();
    this.clima = new SistemaClima(this.scene, {
      alRelampago: inten => { if (this.audio) this.audio.reproducirTrueno(inten); }
    });
  }
  setClima(tipo, intensidad, viento) {
    const amb = this.esc && this.esc.ambiente;
    const t = tipo || (amb && amb.clima) || 'despejado';
    const it = intensidad != null ? intensidad : (amb && amb.climaIntensidad != null ? amb.climaIntensidad : 0.55);
    const vn = viento != null ? viento : (amb && amb.viento != null ? amb.viento : 0.35);
    if (amb) { amb.clima = t; amb.climaIntensidad = it; amb.viento = vn; }
    if (this.clima) this.clima.configurar(t, it, vn);
    if (this.audio) this.audio.setClima(t, it, vn);
    // Sincronizar sutilmente densidad de niebla / nubes cuando hay tormenta o lluvia
    if (this.cieloDinamico && (t === 'lluvia' || t === 'tormenta')) {
      const baseNubes = amb && amb.nubes != null ? amb.nubes : 0.45;
      const nub = Math.max(baseNubes, t === 'tormenta' ? 0.88 : 0.72);
      this.cieloDinamico.ajustar({ nubes: nub });
    } else if (this.cieloDinamico && amb) {
      this.cieloDinamico.ajustar({ nubes: amb.nubes == null ? 0.45 : amb.nubes });
    }
  }
  setAudioActivo(v) {
    return this.audio ? this.audio.setActivo(v) : false;
  }
  reconstruirSDK() {
    if (this.sdk && this.esc) this.sdk.usar(this.esc, this);
    return this.sdk;
  }
  setHora(h) {
    this.hora = h;
    const t = (h - 6) / 12; // 0 amanecer, 0.5 mediodía, 1 anochecer
    const elev = Math.sin(t * Math.PI) * 70; // grados
    const azim = 30 + (t - 0.5) * 160; // a mediodía el sol viene del lado de la cámara inicial (+x, +z)
    const dia = THREE.MathUtils.clamp((elev + 6) / 20, 0, 1);
    const ocaso = THREE.MathUtils.clamp(1 - Math.abs(elev - 4) / 14, 0, 1) * dia;
    const sunBase = new THREE.Vector3().setFromSphericalCoords(1, (90 - Math.max(elev, -10)) * DEG, azim * DEG);
    const ibl = this.fotorrealismo.ibl;
    const sun = direccionSolRasante(sunBase, ibl);
    this.cielo.material.uniforms.sunPosition.value.copy(sun);
    this.dirSol = sun.clone();
    this._intensidadSol = ibl ? (0.15 + 2.65 * dia) : (0.15 + 1.9 * dia);
    const colSol = new THREE.Color('#fff4e0').lerp(new THREE.Color('#ff9a52'), ocaso);
    if (dia < 0.05) colSol.set('#8fa6d8');
    if (this.csm) this.csm.aplicarLuz(colSol, this._intensidadSol);
    else { this.sol.color.copy(colSol); this.sol.intensity = this._intensidadSol; }
    this.hemi.intensity = ibl ? (0.22 + 0.85 * dia) : 0;
    this.luzPlana.intensity = ibl ? 0 : (0.28 + 0.72 * dia);
    this.vegetacion.setLuz(0.12 + 0.88 * dia);
    this._entornoPendiente = true;
    if (this.matsAgua) for (const m of this.matsAgua) m.envMapIntensity = ibl ? (0.12 + 0.22 * dia) : 0.02;
    this.hemi.color.set('#cfe3ff').lerp(new THREE.Color('#33406a'), 1 - dia);
    const bioma = this.esc && this.esc.terreno && this.esc.terreno.bioma;
    const sueloHemi = bioma === 'nevado' ? '#9bb2c9' : bioma === 'desierto' ? '#8f724d' : bioma === 'otono' ? '#7a5c3c' : bioma === 'volcanico' ? '#494240' : '#4f6443';
    this.hemi.groundColor.set(sueloHemi).lerp(new THREE.Color('#161b26'), 1 - dia);
    const nieblaDia = bioma === 'desierto' ? '#dfd0b8' : bioma === 'nevado' ? '#cfdeec' : bioma === 'otono' ? '#d4c8b4' : '#bcd3e6';
    const niebla = new THREE.Color(nieblaDia).lerp(new THREE.Color('#e6a77a'), ocaso).lerp(new THREE.Color('#0c1220'), 1 - dia);
    this._colorNiebla.copy(niebla);
    if (this.scene.fog) this.scene.fog.color.copy(niebla);
    this.scene.background = niebla.clone();
    this._dia = dia; this._ocaso = ocaso;
    if (this.terreno) this._luzTerreno(this.terreno.material);
    if (!ibl) this.scene.environment = null;
    else if (this._ajustarLuzCielo) this._ajustarLuzCielo();
    this.cieloFoto.ajustar(dia, ocaso, sun, niebla);
    if (this.cieloDinamico) {
      this.cieloDinamico.ajustar({
        dia, ocaso, dirSol: sun, colorSol: this.sol.color, horizonte: niebla,
        bioma: bioma || 'templado',
        brillo: this.fotorrealismo.post ? 2.15 : 1.15,
        realismo: this.fotorrealismo.atmosfera
      });
    }
    this._mostrarCielo();
    if (this.fotorrealismo.post) this.renderer.toneMappingExposure = 0.34 + 0.26 * dia;
    else this.renderer.toneMappingExposure = 1.0;
    if (this.post) this.post.actualizarAtmosfera(dia, ocaso);
    this._colocarSol();
    if (this.atmosferaVol) {
      actualizarAtmosferaVolumetrica(this.atmosferaVol, {
        colorHorizonte: niebla, colorSol: this.sol.color, dirSol: sun,
        intensidad: (0.25 + 0.75 * (this._niebla || 0.35)) * (0.2 + 0.8 * dia)
      });
    }
  }
  // modo: 'dinamico' (nubes animadas + sol HDR + estrellas, por defecto), 'foto' (fotos 360°) o 'procedural' (Sky clásico)
  setCielo(modo) {
    this.modoCielo = modo === 'foto' ? 'foto' : modo === 'procedural' ? 'procedural' : 'dinamico';
    if (this.modoCielo === 'foto') this.cieloFoto.cargar(() => { this._entornoPendiente = true; if (this.entornoAgua) this.entornoAgua.ultima = null; });
    this._mostrarCielo();
    this._entornoPendiente = true;
    if (this.entornoAgua) this.entornoAgua.ultima = null;
  }
  _mostrarCielo() {
    const din = this.modoCielo === 'dinamico';
    const foto = this.modoCielo === 'foto';
    if (this.cieloDinamico) this.cieloDinamico.malla.visible = din;
    this.cieloFoto.malla.visible = foto;
    this.cielo.visible = !din && !foto && (this._dia == null ? 1 : this._dia) > 0.02;
  }
  // Fuerza de las sombras de nubes (0–1): en dinámico y procedural sigue al deslizador de nubes; en fotos, suave constante.
  _sombraNubes() {
    if (!this.fotorrealismo.atmosfera) return 0;
    const a = this.esc && this.esc.ambiente;
    if (!a || a.sombrasNubes === false || this.o.sombrasNubes === false) return 0;
    const base = this.modoCielo === 'foto' ? 0.8 : Math.min(1, (a.nubes == null ? 0.45 : a.nubes) * 1.6);
    return base * (a.sombrasNubes == null ? 1 : +a.sombrasNubes) * (this._dia == null ? 1 : this._dia);
  }
  _ajustarLuzCielo() {
    if (!this.fotorrealismo.ibl) { this.scene.environment = null; return; }
    if (!this.scene.environment) return;
    const dia = this._dia == null ? 1 : this._dia;
    this.scene.environmentIntensity = 0.16 + 0.34 * dia;   // el cielo aclara las caras a la sombra sin quemar el resto
  }
  setNubes(n) { // 0–1
    const u = this.cielo.material.uniforms;
    if (u.cloudCoverage) { u.cloudCoverage.value = n; u.cloudDensity.value = 0.25 + n * 0.4; }
    if (this.cieloDinamico) {
      this.cieloDinamico.ajustar({ nubes: n });
      this._entornoPendiente = true;
    }
  }
  crearMaterialAgua(opts) {
    this._cacheAgua = this._cacheAgua || {};
    if (opts && opts.clave && this._cacheAgua[opts.clave]) return this._cacheAgua[opts.clave];
    const m = materialAgua(Object.assign({ tiempo: this.tiempoAgua, calidad: this.o.calidad }, opts));
    if (m.userData.u.uDirSol && this.dirSol) { m.userData.u.uDirSol.value.copy(this.dirSol); m.userData.u.uColorSol.value.copy(this.sol.color).multiplyScalar((this._intensidadSol || this.sol.intensity) / 2.75); }
    if (this.entornoAgua.textura) m.envMap = this.entornoAgua.textura;
    this.matsAgua.push(m); this._entornoPendiente = true;
    if (opts && opts.clave) this._cacheAgua[opts.clave] = m;
    return m;
  }
  setNiebla(n) { // 0–1
    this._niebla = n;
    if (!this.fotorrealismo.atmosfera) {
      this.scene.fog = null;
      return;
    }
    const tam = this.esc ? this.esc.terreno.tam : 1024;
    const dens = calcularDensidadFogExp2(n, tam);
    if (!this.scene.fog || !this.scene.fog.isFogExp2) {
      this.scene.fog = new THREE.FogExp2(this._colorNiebla, dens);
    } else {
      this.scene.fog.color.copy(this._colorNiebla);
      this.scene.fog.density = dens;
    }
    if (this.cieloDinamico) this.cieloDinamico.ajustar({ niebla: n, horizonte: this._colorNiebla });
    if (this.atmosferaVol) {
      actualizarAtmosferaVolumetrica(this.atmosferaVol, {
        intensidad: (0.25 + 0.75 * (n || 0.35)) * (0.2 + 0.8 * (this._dia == null ? 1 : this._dia))
      });
    }
  }
  setFoco(x, z, radio) {
    this.foco.set(x, this.esc ? E.alturaEn(this.esc, x, z) : 0, z);
    if (radio) this.radioSombra = radio;
    this._colocarSol();
  }
  _colocarSol(camara) {
    if (!this.dirSol) return;
    const r = this.radioSombra || 200;
    const tam = this.esc ? this.esc.terreno.tam : 1024;
    if (this.csm) {
      this.csm.actualizar(camara || this._ultimaCamara, this.dirSol, this.foco, r, tam);
    } else {
      this.sol.position.copy(this.foco).addScaledVector(this.dirSol, r * 3);
      this.sol.target.position.copy(this.foco);
      const c = this.sol.shadow.camera;
      c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = r * 7;
      c.updateProjectionMatrix();
    }
    actualizarLuzRebote(this.luzRebote, this.dirSol, this.foco, r, this._dia, this._ocaso, this.fotorrealismo.ibl);
  }

  // --- API pública del motor de fotorrealismo (usada por Editor, Visor y cualquier juego futuro) ---
  getFotorrealismo() {
    return Object.assign({}, this.fotorrealismo);
  }
  setModoFotorrealismo(activado) {
    const v = !!activado;
    return this.setFotorrealismo({ ibl: v, pbr: v, geometria: v, atmosfera: v, post: v });
  }
  setPerfilRendimiento(id) {
    const p = PERFILES_RENDIMIENTO[id] || PERFILES_RENDIMIENTO.equilibrado;
    return this.setFotorrealismo({
      perfil: p.id,
      csm: p.csm,
      bloom: p.bloom,
      ssao: p.ssao
    });
  }
  setComparadorDividido(activo, split) {
    this.comparador.activo = !!activo;
    if (typeof split === 'number') this.comparador.split = THREE.MathUtils.clamp(split, 0.05, 0.95);
    return this.getComparadorDividido();
  }
  getComparadorDividido() {
    return { activo: this.comparador.activo, split: this.comparador.split };
  }
  setFotorrealismo(parcial, opts) {
    opts = opts || {};
    const antes = Object.assign({}, this.fotorrealismo);
    const sig = normalizarPilares(Object.assign({}, this.fotorrealismo, parcial));
    this.fotorrealismo = sig;
    if (this.esc && this.esc.ambiente && opts.persistir !== false) {
      this.esc.ambiente.fotorrealismo = Object.assign({}, sig);
    }

    // Mejora 4: Pack PBR Poly Haven 2K por bioma (con caché IndexedDB)
    setPackPBR(sig.packPbr, this.esc && this.esc.terreno && this.esc.terreno.bioma);

    // Pilar 2: PBR 2K (Poly Haven / respaldo procedural Canvas) + uv2
    pbrGlobalActivo = sig.pbr;
    setPBRRocas(sig.pbr);
    for (const m of cacheFotos.values()) {
      if (m && m.userData && m.userData.aplicarPBR) m.userData.aplicarPBR(sig.pbr);
    }
    for (const ma of this.matsAgua || []) {
      if (ma && ma.normalScale) ma.normalScale.set(sig.pbr ? 0.4 : 0.06, sig.pbr ? 0.4 : 0.06);
    }
    this._sincronizarShaderTerreno();

    // Pilar 1: IBL PMREM + sol rasante + Hemisphere + luz de rebote cálida
    this._entornoPendiente = true;
    if (!sig.ibl) {
      this.scene.environment = null;
    } else if (this.entornoAgua && this.entornoAgua.textura && this.o.luzCielo !== false) {
      this.scene.environment = this.entornoAgua.textura;
    }
    if (this.hora != null) this.setHora(this.hora);

    // Pilar 3: Geometría orgánica / biselada + sombras de contacto AO + ruptura de patrones
    if (this._matCamino && this._matCamino.userData && this._matCamino.userData.u) {
      this._matCamino.userData.u.uRuptura.value = sig.geometria ? 1 : 0;
    }
    if (this.pradera) {
      const prefPradera = this.o.pradera !== false;
      this.pradera.setVisible(prefPradera && sig.geometria);
      if (this.pradera.setSombras) {
        this.pradera.setSombras(sig.post && this.o.calidad !== 'baja' && sig.perfil !== 'movil');
      }
    }
    this.gElementos.traverse(o => { if (o.userData && o.userData.esContactoAO) o.visible = sig.geometria; });
    if (this.esc && antes.geometria !== sig.geometria && !opts.sinReconstruir) {
      this.reconstruirElementos();
    }

    // Pilar 4: Atmósfera FogExp2 + capas de bruma y haces volumétricos de fondo
    if (this.atmosferaVol) this.atmosferaVol.visible = sig.atmosfera;
    this.setNiebla(this._niebla != null ? this._niebla : (this.esc ? this.esc.ambiente.niebla : 0.35));

    // Mejora 1: Sombras en cascada (CSM) + perfil de rendimiento
    if (this.csm) {
      this.csm.configurar({
        activo: sig.csm && sig.post,
        sombras: sig.post && this.o.calidad !== 'baja',
        perfil: sig.perfil,
        calidad: this.o.calidad
      });
      this.csm.aplicarLuz(this.sol.color, this._intensidadSol || 2.4);
      this._colocarSol();
    }

    // Pilar 5 + Mejora 2: ACESFilmic, sRGB, PCFSoftShadowMap, órbita suave y EffectComposer (Bloom + SSAO + Color Grading)
    aplicarPostprocesado(this.renderer, this.sol, this.o.controles, sig.post, {
      calidad: this.o.calidad,
      perfil: sig.perfil,
      dia: this._dia == null ? 1 : this._dia,
      scene: this.scene
    });
    if (this.post) {
      const perf = PERFILES_RENDIMIENTO[sig.perfil] || PERFILES_RENDIMIENTO.equilibrado;
      this.post.configurar({
        activo: sig.post,
        bloom: sig.bloom,
        ssao: sig.ssao,
        vignette: sig.post && perf.vignette
      });
    }

    if (this.o.alCambiarFotorrealismo) this.o.alCambiarFotorrealismo(this.getFotorrealismo());
    return this.getFotorrealismo();
  }
  _sincronizarShaderTerreno() {
    const uT = this.terreno && this.terreno.material && this.terreno.material.userData && this.terreno.material.userData.u;
    if (uT) {
      if (uT.uPbrActivo) uT.uPbrActivo.value = this.fotorrealismo.pbr ? 1 : 0;
      if (uT.uRuptura) uT.uRuptura.value = this.fotorrealismo.geometria ? 1 : 0;
      if (uT.uReboteActivo) uT.uReboteActivo.value = this.fotorrealismo.ibl ? 1 : 0;
    }
  }

  // Intercambio instantáneo por fotograma para el comparador en pantalla dividida (sin reconstruir geometría)
  _estadoSinRealismoRapido(sinRealismo) {
    const uT = this.terreno && this.terreno.material && this.terreno.material.userData && this.terreno.material.userData.u;
    const uC = this._matCamino && this._matCamino.userData && this._matCamino.userData.u;
    if (sinRealismo) {
      this._snapSplit = {
        env: this.scene.environment,
        fog: this.scene.fog,
        atmVis: this.atmosferaVol ? this.atmosferaVol.visible : false,
        hemiInt: this.hemi.intensity,
        rebInt: this.luzRebote.intensity,
        planaInt: this.luzPlana.intensity,
        tm: this.renderer.toneMapping,
        exp: this.renderer.toneMappingExposure,
        sm: this.renderer.shadowMap.enabled,
        pbr: uT && uT.uPbrActivo ? uT.uPbrActivo.value : 1,
        rup: uT && uT.uRuptura ? uT.uRuptura.value : 1,
        reb: uT && uT.uReboteActivo ? uT.uReboteActivo.value : 1,
        cRup: uC && uC.uRuptura ? uC.uRuptura.value : 1,
        solInt: this.sol.intensity,
        c1Int: this.csm ? this.csm.cascadas[1].luz.intensity : 0,
        c2Int: this.csm ? this.csm.cascadas[2].luz.intensity : 0,
        cieloReal: this.cieloDinamico ? this.cieloDinamico.uniforms.uRealismo.value : 1
      };
      this.scene.environment = null;
      this.scene.fog = null;
      if (this.atmosferaVol) this.atmosferaVol.visible = false;
      if (this.cieloDinamico) this.cieloDinamico.uniforms.uRealismo.value = 0;
      this.hemi.intensity = 0;
      this.luzRebote.intensity = 0;
      const dia = this._dia == null ? 1 : this._dia;
      this.luzPlana.intensity = 0.35 + 0.65 * dia;
      this.sol.intensity = 0.15 + 1.8 * dia;
      if (this.csm) { this.csm.cascadas[1].luz.intensity = 0; this.csm.cascadas[2].luz.intensity = 0; }
      this.renderer.shadowMap.enabled = false;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      if (uT) {
        if (uT.uPbrActivo) uT.uPbrActivo.value = 0;
        if (uT.uRuptura) uT.uRuptura.value = 0;
        if (uT.uReboteActivo) uT.uReboteActivo.value = 0;
      }
      if (uC && uC.uRuptura) uC.uRuptura.value = 0;
    } else if (this._snapSplit) {
      const s = this._snapSplit;
      this.scene.environment = s.env;
      this.scene.fog = s.fog;
      if (this.atmosferaVol) this.atmosferaVol.visible = s.atmVis;
      if (this.cieloDinamico) this.cieloDinamico.uniforms.uRealismo.value = s.cieloReal;
      this.hemi.intensity = s.hemiInt;
      this.luzRebote.intensity = s.rebInt;
      this.luzPlana.intensity = s.planaInt;
      this.sol.intensity = s.solInt;
      if (this.csm) { this.csm.cascadas[1].luz.intensity = s.c1Int; this.csm.cascadas[2].luz.intensity = s.c2Int; }
      this.renderer.shadowMap.enabled = s.sm;
      this.renderer.toneMapping = s.tm;
      this.renderer.toneMappingExposure = s.exp;
      if (uT) {
        if (uT.uPbrActivo) uT.uPbrActivo.value = s.pbr;
        if (uT.uRuptura) uT.uRuptura.value = s.rup;
        if (uT.uReboteActivo) uT.uReboteActivo.value = s.reb;
      }
      if (uC && uC.uRuptura) uC.uRuptura.value = s.cRup;
      this._snapSplit = null;
    }
  }

  // Render principal del motor (usa EffectComposer si aplica, y soporta comparador dividido en vivo)
  render(camara) {
    if (!camara) return;
    this._ultimaCamara = camara;
    if (!this.post) {
      const f = this.fotorrealismo;
      const perf = PERFILES_RENDIMIENTO[f.perfil] || PERFILES_RENDIMIENTO.equilibrado;
      this.post = new PipelinePostprocesado(this.renderer, this.scene, camara, {
        activo: f.post,
        bloom: f.bloom,
        ssao: f.ssao,
        vignette: f.post && perf.vignette
      });
      this.post.actualizarAtmosfera(this._dia, this._ocaso);
    }
    if (this.comparador && this.comparador.activo) {
      this.post.renderDividido(
        camara,
        this.comparador.split,
        () => this._estadoSinRealismoRapido(true),
        () => this._estadoSinRealismoRapido(false)
      );
    } else {
      this.post.render(camara);
    }
  }

  // --- Construcción completa ---
  construir(esc) {
    this.esc = esc;
    if (!this.o.fotorrealismo && esc.ambiente && esc.ambiente.fotorrealismo) {
      this.fotorrealismo = normalizarPilares(esc.ambiente.fotorrealismo);
      pbrGlobalActivo = this.fotorrealismo.pbr;
      setPBRRocas(this.fotorrealismo.pbr);
    }
    setPackPBR(this.fotorrealismo.packPbr, esc.terreno && esc.terreno.bioma);
    this.pradera.usar(esc, this);
    this._muestrasCaminos = null;
    this.construirTerreno();
    this.construirAgua();
    this.construirCaminos();
    this.reconstruirElementos();
    this.setHora(esc.ambiente.hora);
    this.setNiebla(esc.ambiente.niebla);
    this.setNubes(esc.ambiente.nubes == null ? 0.4 : esc.ambiente.nubes);
    this.setCielo(esc.ambiente.cielo);
    this.setClima(esc.ambiente.clima || 'despejado', esc.ambiente.climaIntensidad, esc.ambiente.viento);
    this.reconstruirSDK();
    this.setFoco(0, 0, Math.min(esc.terreno.tam * 0.6, this.o.editor ? 700 : 220));
    this.setFotorrealismo(this.fotorrealismo, { sinReconstruir: true, persistir: false });
  }

  construirTerreno() {
    const esc = this.esc, t = esc.terreno, r = t.res;
    if (this.terreno) { this.gTerreno.remove(this.terreno); this.terreno.geometry.dispose(); }
    if (this.falda) { this.gTerreno.remove(this.falda); this.falda.geometry.dispose(); }
    const geo = new THREE.PlaneGeometry(t.tam, t.tam, r - 1, r - 1).rotateX(-Math.PI / 2);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(r * r * 3), 3));
    // uv en metros para la textura de detalle + uv2 para aoMap
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * t.tam / 6, uv.getY(k) * t.tam / 6);
    asegurarUV2(geo);
    let m;
    if (this.suelos) { this.mezcla = crearMezcla(r); m = materialTerreno(this.suelos, this.mezcla, esc, { calidad: this.o.calidad }); this._luzTerreno(m); }
    else { this.mezcla = null; m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, map: this.texSuelo }); }
    this.terreno = new THREE.Mesh(geo, m);
    this._sincronizarShaderTerreno();
    this.terreno.receiveShadow = true; this.terreno.castShadow = this.o.calidad === 'alta';
    this.terreno.name = 'terreno';
    this.gTerreno.add(this.terreno);
    // detalle adaptativo (opción detalleTerreno: 'adaptativo'): la malla completa queda como fuente de datos, sin
    // dibujarse, y se dibujan trozos con el detalle según la distancia a la cámara (ver _trozosTerreno)
    this.adaptativo = this.o.detalleTerreno === 'adaptativo' && !this.o.editor;
    this.terreno.visible = !this.adaptativo;
    // Falda en los bordes para que el terreno parezca un bloque
    this.falda = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#5b4a3a', roughness: 1, side: THREE.DoubleSide }));
    this.falda.visible = t.bordes !== 'infinito' || this.o.editor;
    this.gTerreno.add(this.falda);
    this._rango = E.rangoAlturas(esc);
    this.actualizarTerreno();
  }

  // Dirección del sol y color de la luz rebotada (cálida a la hora dorada) para el terreno y el destello del agua
  _luzTerreno(m) {
    const u = m && m.userData && m.userData.u, dir = this.dirSol || new THREE.Vector3(0.3, 0.8, 0.3);
    const reb = new THREE.Color('#4a4a52').lerp(new THREE.Color('#8a5a3a'), this._ocaso || 0).multiplyScalar(0.4 + 0.6 * (this._dia == null ? 1 : this._dia));
    if (u && u.uDirSol) { u.uDirSol.value.copy(dir); u.uRebote.value.copy(reb); }
    for (const ma of this.matsAgua || []) if (ma.userData.u && ma.userData.u.uDirSol) { ma.userData.u.uDirSol.value.copy(dir); ma.userData.u.uColorSol.value.copy(this.sol.color).multiplyScalar((this._intensidadSol || this.sol.intensity) / 2.75); }
  }

  // Actualiza alturas y colores (en una región de la rejilla o entero)
  actualizarTerreno(reg, soloColor) {
    const esc = this.esc, t = esc.terreno, r = t.res;
    if (!this.terreno || this.terreno.geometry.attributes.position.count !== r * r) return this.construirTerreno();
    const pos = this.terreno.geometry.attributes.position, col = this.terreno.geometry.attributes.color;
    if (!reg) { reg = { i0: 0, i1: r - 1, j0: 0, j1: r - 1 }; E.olvidarRango(esc); this._rango = E.rangoCache(esc); }
    const i0 = Math.max(0, reg.i0 - 1), i1 = Math.min(r - 1, reg.i1 + 1), j0 = Math.max(0, reg.j0 - 1), j1 = Math.min(r - 1, reg.j1 + 1);
    const cols = E.MATERIALES.map(m => new THREE.Color(m.color));
    if (!this._ruidoColor || this._ruidoColor.semilla !== t.gen.semilla) { this._ruidoColor = E.crearRuido((t.gen.semilla || 1) + 555); this._ruidoColor.semilla = t.gen.semilla; }
    const N = this._ruidoColor, p = E.paso(esc), m0 = -t.tam / 2;
    const tinteP = (E.BIOMAS[t.bioma] || {}).tintePared || null;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * r + i;
      if (!soloColor) pos.setY(k, t.alturas[k]);
      const c = this.mezcla ? BLANCO_SUELO : (cols[E.materialEn(esc, i, j, this._rango)] || cols[1]);
      // variación: grano fino por vértice + manchas grandes, para que el suelo no sea plano
      const x = m0 + i * p, z = m0 + j * p;
      const mancha = N.fbm(x / 90, z / 90, 3);
      const v = (0.94 + ((Math.imul(k, 2654435761) >>> 0) % 1000) / 1000 * 0.12) * (0.92 + mancha * 0.16);
      const calido = Math.max(0, N.ruido(x / 260 + 7, z / 260 - 3)) * 0.12;
      let cr = (c.r + calido * 0.5) * v, cg = (c.g + calido * 0.25) * v, cb = c.b * v;
      // Paredes del bioma (arenisca roja en el desierto…): tinte sobre la roca de las pendientes fuertes
      if (tinteP && !t.materiales[k]) {
        const s = E.pendienteIdx(esc, i, j);
        if (s > 0.85) { const f = Math.min(1, (s - 0.85) / 0.6); cr *= 1 + (tinteP[0] - 1) * f; cg *= 1 + (tinteP[1] - 1) * f; cb *= 1 + (tinteP[2] - 1) * f; }
      }
      if (this.verVegetacion) { // en el editor, al pintar vegetación: color de lo que crece encima
        const veg = E.vegetacionEn(esc, x, z);
        if (veg) { const cv = COLOR_VEG[veg.tipo]; const f = 0.25 + 0.6 * veg.d; cr += (cv.r - cr) * f; cg += (cv.g - cg) * f; cb += (cv.b - cb) * f; }
      }
      col.setXYZ(k, cr, cg, cb);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    if (this.mezcla) actualizarMezcla(this.mezcla, esc, { i0, i1, j0, j1 }, this._rango);
    if (this.pradera) this.pradera.invalidar(i0 === 0 && j0 === 0 && i1 === r - 1 && j1 === r - 1 ? null : reg);
    if (!soloColor) {
      this.terreno.geometry.computeVertexNormals();
      this.terreno.geometry.computeBoundingSphere(); this.terreno.geometry.computeBoundingBox();
      this._actualizarFalda();
    }
    if (this.adaptativo) this._trozosTerreno();
  }

  // ---------------------------------------------------------------------------
  // Terreno con detalle adaptativo (para el móvil): trozos de TROZO × TROZO celdas, cada uno con 4 niveles de detalle
  // (un punto de cada 1, 2, 4 y 8) hechos de antemano, y con faldones verticales en los bordes que tapan las grietas
  // entre trozos de distinto detalle. Las alturas, normales y colores salen de la malla completa (oculta), así que
  // Escenario.alturaEn y las texturas no cambian. El nivel se elige con la distancia de la cámara al trozo (_detalleCerca).
  _trozosTerreno() {
    const t = this.esc.terreno, r = t.res, TROZO = 64, NIVELES = [1, 2, 4, 8];
    if (this.gTrozos) { this.gTerreno.remove(this.gTrozos); this.gTrozos.traverse(o => o.geometry && o.geometry.dispose()); }
    this.gTrozos = new THREE.Group(); this.gTrozos.name = 'terreno-trozos'; this.gTerreno.add(this.gTrozos);
    this.trozos = [];
    const src = this.terreno.geometry.attributes, P = src.position.array, Nn = src.normal.array, Cc = src.color.array, U = src.uv.array;
    const n = Math.ceil((r - 1) / TROZO), paso = E.paso(this.esc);
    for (let tj = 0; tj < n; tj++) for (let ti = 0; ti < n; ti++) {
      const i0 = ti * TROZO, j0 = tj * TROZO, i1 = Math.min(r - 1, i0 + TROZO), j1 = Math.min(r - 1, j0 + TROZO);
      const tr = { niveles: [], cx: 0, cz: 0, cy: 0, nivel: -1 };
      for (const st of NIVELES) {
        const pos = [], nor = [], col = [], uv = [], idx = [];
        const cols = [], filas = [];
        for (let i = i0; i <= i1; i += st) cols.push(i); if (cols[cols.length - 1] !== i1) cols.push(i1);
        for (let j = j0; j <= j1; j += st) filas.push(j); if (filas[filas.length - 1] !== j1) filas.push(j1);
        const W = cols.length, Hn = filas.length;
        const vert = (k, bajar) => { pos.push(P[k * 3], P[k * 3 + 1] - (bajar || 0), P[k * 3 + 2]); nor.push(Nn[k * 3], Nn[k * 3 + 1], Nn[k * 3 + 2]); col.push(Cc[k * 3], Cc[k * 3 + 1], Cc[k * 3 + 2]); uv.push(U[k * 2], U[k * 2 + 1]); return pos.length / 3 - 1; };
        for (const j of filas) for (const i of cols) vert(j * r + i);
        for (let b = 0; b < Hn - 1; b++) for (let a = 0; a < W - 1; a++) {
          const v0 = b * W + a, v1 = v0 + 1, v2 = v0 + W, v3 = v2 + 1;
          idx.push(v0, v2, v1, v1, v2, v3);
        }
        // faldones: en cada borde, una tira que baja (más honda cuanto menos detalle)
        const hondo = st * paso * 2 + 2;
        const borde = (lista) => {
          const arriba = lista.map(k => k), abajo = lista.map(k => vert(k.k, hondo));
          // (por las dos caras: así se ve desde cualquier lado sin cambiar el material del terreno)
          for (let q = 0; q < lista.length - 1; q++) idx.push(lista[q].v, abajo[q], lista[q + 1].v, lista[q + 1].v, abajo[q], abajo[q + 1],
            lista[q].v, lista[q + 1].v, abajo[q], lista[q + 1].v, abajo[q + 1], abajo[q]);
          return arriba;
        };
        const fila = (b) => cols.map((i, a) => ({ v: b * W + a, k: filas[b] * r + i }));
        const colu = (a) => filas.map((j, b) => ({ v: b * W + a, k: j * r + cols[a] }));
        borde(fila(0)); borde(fila(Hn - 1).reverse()); borde(colu(0).reverse()); borde(colu(W - 1));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx); g.computeBoundingSphere(); g.computeBoundingBox();
        const m = new THREE.Mesh(g, this.terreno.material);
        m.receiveShadow = true; m.castShadow = this.terreno.castShadow; m.visible = false; m.name = 'terreno-trozo';
        this.gTrozos.add(m); tr.niveles.push(m);
      }
      const bb = tr.niveles[0].geometry.boundingBox;
      tr.cx = (bb.min.x + bb.max.x) / 2; tr.cz = (bb.min.z + bb.max.z) / 2; tr.cy = (bb.min.y + bb.max.y) / 2; tr.radio = Math.hypot(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2;
      this.trozos.push(tr);
    }
    this._detalleCerca(null, true);
  }
  // Elige el detalle de cada trozo: completo a menos de 90 m de la cámara, la mitad hasta 200 m, un cuarto hasta 400 m y
  // un octavo más lejos (distancias al borde del trozo)
  _detalleCerca(camara, forzar) {
    if (!this.trozos) return;
    const cp = camara ? camara.position : (this._focoTrozos || new THREE.Vector3());
    if (camara) this._focoTrozos = cp.clone();
    for (const tr of this.trozos) {
      const d = Math.max(0, Math.hypot(cp.x - tr.cx, cp.z - tr.cz, (cp.y - tr.cy) * 0.5) - tr.radio);
      const nv = d < 90 ? 0 : d < 200 ? 1 : d < 400 ? 2 : 3;
      if (nv !== tr.nivel || forzar) { tr.niveles.forEach((m, k) => { m.visible = k === nv; }); tr.nivel = nv; }
    }
  }
  _actualizarFalda() {
    const esc = this.esc, t = esc.terreno, r = t.res, m = t.tam / 2, p = E.paso(esc);
    const fondo = Math.min(this._rango.min, t.agua.activa ? t.agua.nivel : this._rango.min) - Math.max(10, t.tam * 0.02);
    const borde = [];
    for (let i = 0; i < r; i++) borde.push([i, 0]);
    for (let j = 1; j < r; j++) borde.push([r - 1, j]);
    for (let i = r - 2; i >= 0; i--) borde.push([i, r - 1]);
    for (let j = r - 2; j >= 0; j--) borde.push([0, j]);
    const v = [];
    for (let k = 0; k < borde.length - 1; k++) {
      const [ia, ja] = borde[k], [ib, jb] = borde[k + 1];
      const ax = -m + ia * p, az = -m + ja * p, bx = -m + ib * p, bz = -m + jb * p;
      const ha = t.alturas[ja * r + ia], hb = t.alturas[jb * r + ib];
      v.push(ax, ha, az, bx, hb, bz, bx, fondo, bz, ax, ha, az, bx, fondo, bz, ax, fondo, az);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    this.falda.geometry.dispose(); this.falda.geometry = g;
  }

  construirAgua() {
    const esc = this.esc, a = esc.terreno.agua;
    if (this.agua) { this.gTerreno.remove(this.agua); this.agua.geometry.dispose(); this.agua = null; }
    if (!a.activa) return;
    const B = E.BIOMAS[esc.terreno.bioma] || E.BIOMAS.templado;
    const tam = this.o.editor || esc.terreno.bordes !== 'infinito' ? esc.terreno.tam : esc.terreno.tam * 8;
    const seg = Math.min(200, Math.max(64, Math.round(tam / 12)));
    const geo = new THREE.PlaneGeometry(tam, tam, seg, seg).rotateX(-Math.PI / 2);
    const uvs = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / 12, pos.getZ(i) / 12);
    ponerHondura(geo, esc, a.nivel);
    const hondo = new THREE.Color(a.color || B.agua).multiplyScalar(0.5);
    if (!this._matMar) this._matMar = this.crearMaterialAgua({ colorHondo: '#' + hondo.getHexString(), colorSomero: '#4f8f86', hondura: 3 });
    else this._matMar.userData.u.uHondo.value.copy(hondo);
    this.agua = new THREE.Mesh(geo, this._matMar);
    this.agua.position.y = a.nivel; this.agua.receiveShadow = true; this.agua.name = 'agua'; this.agua.renderOrder = 2;
    this.gTerreno.add(this.agua);
  }

  // --- Caminos ---
  muestrasCaminos() {
    if (this._muestrasCaminos) return this._muestrasCaminos;
    this._muestrasCaminos = this.esc.caminos.filter(c => c.puntos.length >= 2).map(c => {
      const rio = E.esRio(c);
      const mu = E.muestrearCamino(c, rio ? 2 : 3), lim = c.ancho / 2 + 1.5;
      const niv = rio ? E.nivelesRio(this.esc, c, mu) : null;
      const celdas = new Map();
      for (let k = 0; k < mu.length; k++) {
        const m = mu[k];
        if (niv) m.niv = niv[k];
        const key = Math.floor(m.x / 10) + ',' + Math.floor(m.z / 10);
        if (!celdas.has(key)) celdas.set(key, []);
        celdas.get(key).push(m);
      }
      return {
        esRio: rio,
        ancho: c.ancho,
        cerca(x, z, extra) {
          const cx = Math.floor(x / 10), cz = Math.floor(z / 10), L = lim + (extra || 0), n = Math.ceil(L / 10);
          for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const l = celdas.get((cx + a) + ',' + (cz + b)); if (l) for (const m of l) if (Math.hypot(m.x - x, m.z - z) < L) return true; }
          return false;
        },
        // distancia al borde del camino (hasta ~10 m; más allá, 99)
        borde(x, z) {
          const cx = Math.floor(x / 10), cz = Math.floor(z / 10);
          let d = Infinity;
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = celdas.get((cx + a) + ',' + (cz + b)); if (l) for (const m of l) d = Math.min(d, Math.hypot(m.x - x, m.z - z)); }
          return d === Infinity ? 99 : d - c.ancho / 2;
        },
        // información ribereña para juncos en ríos: distancia al eje, al borde y nivel de agua más cercano
        infoRio: rio ? (x, z) => {
          const cx = Math.floor(x / 10), cz = Math.floor(z / 10);
          let dMin = Infinity, nivMin = -Infinity;
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            const l = celdas.get((cx + a) + ',' + (cz + b));
            if (l) for (const m of l) {
              const d = Math.hypot(m.x - x, m.z - z);
              if (d < dMin) { dMin = d; nivMin = m.niv; }
            }
          }
          if (dMin === Infinity) return null;
          return { d: dMin, borde: dMin - c.ancho / 2, nivel: nivMin, ancho: c.ancho };
        } : null
      };
    });
    return this._muestrasCaminos;
  }
  construirCaminos() {
    this._muestrasCaminos = null;
    this.pradera.invalidar();
    for (const o of this.gCaminos.children.slice()) { this.gCaminos.remove(o); o.geometry && o.geometry.dispose(); }
    for (const c of this.esc.caminos) this.gCaminos.add(this._mallaCamino(c));
    this.construirBarreras();
  }
  construirBarreras() {
    for (const o of this.gBarreras.children.slice()) { this.gBarreras.remove(o); o.dispose && o.dispose(); }
    const piezas = {};
    for (const c of this.esc.caminos) if (c.puntos.length >= 2 && (c.barreras || []).length) colocarBarreras(this.esc, c, piezas);
    for (const [id, lista] of Object.entries(piezas)) {
      const def = PIEZAS[id]();
      const im = new THREE.InstancedMesh(def.geo, def.mat, lista.length);
      lista.forEach((it, k) => { im.setMatrixAt(k, it.m); if (it.color) im.setColorAt(k, it.color); });
      if (lista.some(it => it.color)) for (let k = 0; k < lista.length; k++) if (!lista[k].color) im.setColorAt(k, BLANCO);
      im.castShadow = def.sombra !== false; im.receiveShadow = true; im.computeBoundingSphere();
      this.gBarreras.add(im);
    }
  }
  _mallaRio(c) {
    const esc = this.esc, mu = E.muestrearCamino(c, 1.5), g = new THREE.BufferGeometry();
    if (mu.length >= 2) {
      const niv = E.nivelesRio(esc, c, mu), cruz = [-1.1, -0.8, -0.55, -0.35, -0.15, 0, 0.15, 0.35, 0.55, 0.8, 1.1], W = cruz.length; // ancha: la orilla la marca el terreno
      const pos = [], uv = [], idx = [], prof = [];
      for (let k = 0; k < mu.length; k++) {
        const a = mu[Math.max(0, k - 1)], b = mu[Math.min(mu.length - 1, k + 1)];
        let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        for (const u of cruz) { const x = mu[k].x - dz * u * c.ancho, z = mu[k].z + dx * u * c.ancho; pos.push(x, niv[k], z); uv.push((u + 0.5) * c.ancho / 5, mu[k].d / 5); prof.push(Math.abs(u) >= 0.8 ? Math.min(-0.35, niv[k] - E.alturaEn(esc, x, z)) : niv[k] - E.alturaEn(esc, x, z)); } // el borde exterior, siempre fuera del agua
        if (k > 0) for (let q = 0; q < W - 1; q++) { const a0 = (k - 1) * W + q, a1 = a0 + 1, b0 = k * W + q, b1 = b0 + 1; idx.push(a0, a1, b0, a1, b1, b0); }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('aProf', new THREE.Float32BufferAttribute(prof, 1));
      g.setIndex(idx); g.computeVertexNormals();
    }
    // río abajo: las ondas avanzan en el sentido del camino (v crece con la distancia)
    if (!this._matRio) this._matRio = this.crearMaterialAgua({ flujo: [0.08, -1], colorSomero: '#4d6f5c', colorHondo: '#0c2f36', hondura: 0.7 });
    const m = new THREE.Mesh(g, this._matRio);
    m.receiveShadow = true; m.userData.caminoId = c.id; m.renderOrder = 2;
    return m;
  }
  _mallaCamino(c) {
    const esc = this.esc;
    if (E.esRio(c)) return this._mallaRio(c);
    const mu = E.muestrearCamino(c, 1.5);
    const g = new THREE.BufferGeometry();
    if (mu.length < 2) { const m = new THREE.Mesh(g); m.userData.caminoId = c.id; return m; }
    // Color de la superficie en cada punto (por tramos, con 3 m de transición) y líneas blancas donde hay asfalto o bordes
    const colTipo = tp => { const t = E.TIPOS_CAMINO.find(x => x[0] === tp) || E.TIPOS_CAMINO[0]; return new THREE.Color(E.MATERIALES[t[2]].color); };
    const cache = {}, colDe = tp => cache[tp] || (cache[tp] = colTipo(tp));
    const blanco = new THREE.Color('#f2f2f2');
    const hayLineas = c.bordes || c.tipo === 'asfalto' || (c.tramos || []).some(t => t.tipo === 'asfalto');
    const tex = !!this.suelos;
    // con texturas: dos columnas más por fuera, transparentes, para fundir el borde con el terreno
    const cruz = (hayLineas ? [-0.5, -0.47, -0.462, -0.448, -0.44, -0.2, 0, 0.2, 0.44, 0.448, 0.462, 0.47, 0.5] : [-0.5, -0.42, -0.2, 0, 0.2, 0.42, 0.5]);
    if (tex) { cruz.unshift(-0.56); cruz.push(0.56); }
    const tipos = E.TIPOS_CAMINO.map(t => t[0]);
    // Puentes de este camino: bajo el tablero no se dibuja el camino y a los lados sube en rampa hasta él
    const puentes = E.puentesDeCamino(esc, c);
    const enPuente = d => puentes.some(b => d > b.d0 + 0.4 && d < b.d1 - 0.4);
    // rampa: { alto (tablero), f (0 lejos del puente … 1 en su extremo) } o null
    const rampaEn = d => {
      let r = null;
      for (const b of puentes) {
        const fuera = d < b.d0 ? b.d0 - d : d > b.d1 ? d - b.d1 : 0;
        if (fuera > b.rampa) continue;
        const f = THREE.MathUtils.smoothstep(1 - fuera / b.rampa, 0, 1);
        if (!r || f > r.f) r = { alto: b.alto, f };
      }
      return r;
    };
    const hueco = new Uint8Array(mu.length);
    const pueblos = esc.elementos.filter(e => e.tipo === 'pueblo' && e.props.cfg);
    let pesos = null;
    const pesosEn = d => { const p = new Array(8).fill(0); for (const dd of [d - 1.5, d, d, d + 1.5]) p[Math.max(0, tipos.indexOf(E.superficieEn(c, dd)))] += 0.25; return p; };
    const escTex = escalaCamino(c.tipo);
    const pA = [], pB = [], extra = [];
    let base = null, lineas = false;
    const muestraSup = d => {
      const a = colDe(E.superficieEn(c, d - 1.5)), b = colDe(E.superficieEn(c, d)), cc = colDe(E.superficieEn(c, d + 1.5));
      base = new THREE.Color((a.r + b.r * 2 + cc.r) / 4, (a.g + b.g * 2 + cc.g) / 4, (a.b + b.b * 2 + cc.b) / 4);
      lineas = c.bordes || E.superficieEn(c, d) === 'asfalto';
    };
    const colorEn = u => { const a = Math.abs(u); if (lineas && a > 0.445 && a < 0.465) return blanco; if (a > 0.466) return base.clone().multiplyScalar(0.82); return base; };
    const pos = [], col = [], uv = [], idx = [];
    const W = cruz.length;
    const agua = esc.terreno.agua.activa ? esc.terreno.agua.nivel + 0.3 : -Infinity;
    for (let k = 0; k < mu.length; k++) {
      const a = mu[Math.max(0, k - 1)], b = mu[Math.min(mu.length - 1, k + 1)];
      let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const nx = -dz, nz = dx;
      muestraSup(mu[k].d);
      if (tex) pesos = pesosEn(mu[k].d);
      // bajo un puente o dentro de un pueblo (allí la calzada son las calles del pueblo) no se dibuja
      hueco[k] = (puentes.length && enPuente(mu[k].d)) || pueblos.some(pu => E.dentroTerrenoPueblo(pu, mu[k].x, mu[k].z, 1)) ? 1 : 0;
      const rampa = puentes.length ? rampaEn(mu[k].d) : null;
      for (let q = 0; q < W; q++) {
        const u = cruz[q], x = mu[k].x + nx * u * c.ancho, z = mu[k].z + nz * u * c.ancho;
        let y = Math.max(E.alturaEn(esc, x, z), agua) + (Math.abs(u) > 0.49 ? 0.06 : 0.14);
        if (rampa) y = Math.max(y, THREE.MathUtils.lerp(y, rampa.alto + 0.05, rampa.f));
        pos.push(x, y, z);
        const v = 0.95 + ((k * 7 + q * 13) % 10) / 100;
        if (tex) {
          const au = Math.abs(u), linea = lineas && au > 0.445 && au < 0.465 ? 1 : 0;
          const borde = au > 0.47 ? 0.8 : 1; // arcén algo más oscuro
          col.push(v * borde, v * borde, v * borde);
          pA.push(pesos[0], pesos[1], pesos[2], pesos[3]); pB.push(pesos[4], pesos[5], pesos[6], pesos[7]);
          extra.push(0, linea, au > 0.55 ? 0 : au > 0.5 ? 0.55 : 1);
          uv.push((u + 0.5) * c.ancho / escTex, mu[k].d / escTex);
        } else {
          const cc = colorEn(u);
          col.push(cc.r * v, cc.g * v, cc.b * v);
          uv.push((u + 0.5) * c.ancho / 6, mu[k].d / 6);
        }
      }
      if (k > 0 && !(hueco[k] && hueco[k - 1])) for (let q = 0; q < W - 1; q++) { const a0 = (k - 1) * W + q, a1 = a0 + 1, b0 = k * W + q, b1 = b0 + 1; idx.push(a0, a1, b0, a1, b1, b0); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (tex) {
      g.setAttribute('aPesosA', new THREE.Float32BufferAttribute(pA, 4));
      g.setAttribute('aPesosB', new THREE.Float32BufferAttribute(pB, 4));
      g.setAttribute('aExtra', new THREE.Float32BufferAttribute(extra, 3));
    }
    g.setIndex(idx); g.computeVertexNormals();
    if (tex && !this._matCamino) this._matCamino = materialCamino(this.suelos);
    const m = new THREE.Mesh(g, tex ? this._matCamino : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: c.tipo === 'asfalto' ? 0.75 : 0.95, map: this.texSuelo, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.receiveShadow = true; m.userData.caminoId = c.id;
    return m;
  }

  // --- Elementos ---
  _ctx(el) {
    const self = this;
    return {
      esc: this.esc, editor: this.o.editor, etiquetas: this.o.etiquetas, mostrarAreas: this.o.mostrarAreas,
      baseY: this._baseY(el),
      cargarModelo: ruta => self.cargarModelo(ruta),
      animar: (obj, anims) => self._animar(obj, anims),
      muestrasCaminos: () => self.muestrasCaminos(),
      vegetacion: this.vegetacion,
      realistas: this.o.arbolesRealistas !== false && this.fotorrealismo.geometria,
      geometria: this.fotorrealismo.geometria,
      pbr: this.fotorrealismo.pbr,
      materialAgua: opts => self.crearMaterialAgua(opts),
      materialLava: opts => materialLava(Object.assign({ tiempo: self.tiempoAgua }, opts)),
      tiempo: () => self.tiempoJuego(),
      calidad: self.o.calidad,
      alCambiar: () => self.o.alCambiar && self.o.alCambiar()
    };
  }
  _baseY(el) { return E.alturaEn(this.esc, el.x, el.z) + (el.y || 0); }
  reconstruirElementos() {
    this.pradera.invalidar();
    for (const id of Array.from(this.objetos.keys())) this.quitarElemento(id);
    for (const el of this.esc.elementos) this.actualizarElemento(el);
  }
  actualizarElemento(el) {
    this.quitarElemento(el.id);
    if (el.tipo === 'puente' && this.esc) setTimeout(() => this.construirCaminos(), 0); // el camino sube al tablero
    const fn = DIBUJOS[el.tipo];
    const g = new THREE.Group();
    g.userData.elId = el.id;
    if (fn) { try { g.add(fn(el, this._ctx(el))); } catch (e) { console.error('Error dibujando', el, e); g.add(marcadorFalta('Error: ' + el.tipo)); } }
    else g.add(marcadorFalta('Tipo sin dibujo: ' + el.tipo));
    this.colocar(el, g);
    this.gElementos.add(g);
    this.objetos.set(el.id, g);
    // Contorno de las áreas
    const def = E.TIPOS[el.tipo];
    if (def && def.forma === 'area' && (this.o.editor || this.o.mostrarAreas)) {
      const col = (g.children[0] && g.children[0].userData.colorArea) || COLOR_AREA[el.tipo] || '#ffffff';
      const aro = this._aro(el.x, el.z, el.props.radio, col);
      aro.userData.elId = el.id; this.gAreas.add(aro);
      g.userData.aro = aro;
    }
    return g;
  }
  colocar(el, g) {
    g = g || this.objetos.get(el.id);
    if (!g) return;
    const def = E.TIPOS[el.tipo] || {};
    g.position.set(el.x, this._baseY(el), el.z);
    const area = def.forma === 'area';
    g.rotation.set(0, area ? 0 : (el.rotY || 0) * DEG, 0);
    g.scale.setScalar(area ? 1 : (el.escala || 1));
    g.traverse(o => { if (o.userData.alColocar) o.userData.alColocar(); });
  }
  // Pueblos completos: se construyen al acercarse la cámara (a menos de 900 m) y se quitan al alejarse (1200 m);
  // mientras tanto se ve la maqueta. Uno por vuelta, para no congelar la imagen.
  _pueblosCerca(camara, dt) {
    this._tPueblos = (this._tPueblos || 0) + dt;
    if (this._tPueblos < 0.4 || !this.esc) return;
    this._tPueblos = 0;
    this.pueblosVivos = this.pueblosVivos || new Map();
    const activos = this.o.pueblosReales !== false;
    const cp = camara.position;
    let construido = false;
    for (const el of this.esc.elementos) {
      if (el.tipo !== 'pueblo' || !el.props.cfg) continue;
      const d = Math.hypot(cp.x - el.x, cp.y - E.alturaEn(this.esc, el.x, el.z), cp.z - el.z);
      let vivo = this.pueblosVivos.get(el.id);
      if (vivo && (!activos || d > 1200)) { this._quitarPueblo(el.id); continue; }
      // si se ha movido un edificio con solar (la iglesia…) dentro del pueblo, se rehace
      if (vivo && vivo.firmaReservas != null && reservasDePueblo(this.esc, el, E.dentroTerrenoPueblo).firma !== vivo.firmaReservas && !construido) { this._quitarPueblo(el.id); vivo = null; }
      if (vivo || !activos || d > 900 || construido) continue;
      if (!window.VillageLib) {
        if (!this._cargandoPueblos) {
          this._cargandoPueblos = true;
          cargarGeneradorPueblos().catch(e => { console.warn(e); this.o.alAviso && this.o.alAviso('No se pudo cargar el generador de pueblos: ' + e.message); this.o.pueblosReales = false; })
            .finally(() => { this._cargandoPueblos = false; });
        }
        return;
      }
      const g = this.objetos.get(el.id);
      if (!g) continue;
      try {
        const rs = reservasDePueblo(this.esc, el, E.dentroTerrenoPueblo);
        const p = construirPueblo(window.VillageLib, el, g, (x, z) => E.alturaEn(this.esc, x, z), THREE, rs.pols);
        p.firmaReservas = rs.firma;
        // Asegura uv2 en mallas del pueblo para soportar aoMap y PBR
        p.grupo.traverse(o => { if (o.isMesh && o.geometry) asegurarUV2(o.geometry); });
        this.pueblosVivos.set(el.id, p);
        g.traverse(o => { if (o.userData.maqueta) o.visible = false; });
      } catch (e) { console.warn('Pueblo', el.nombre, e); this.pueblosVivos.set(el.id, { destroy() {} }); }
      construido = true;
      if (this.o.alCambiar) this.o.alCambiar();
    }
  }
  _quitarPueblo(id) {
    const p = this.pueblosVivos && this.pueblosVivos.get(id);
    if (!p) return;
    p.destroy(); this.pueblosVivos.delete(id);
    const g = this.objetos.get(id);
    if (g) g.traverse(o => { if (o.userData.maqueta) o.visible = true; });
  }
  setPueblosReales(v) { this.o.pueblosReales = v; if (!v && this.pueblosVivos) for (const id of Array.from(this.pueblosVivos.keys())) this._quitarPueblo(id); }
  quitarElemento(id) {
    this._quitarPueblo(id);
    const g = this.objetos.get(id);
    if (!g) return;
    this.gElementos.remove(g);
    g.traverse(o => { if (o.userData.alQuitar) o.userData.alQuitar(); });
    if (g.userData.aro) { this.gAreas.remove(g.userData.aro); g.userData.aro.geometry.dispose(); }
    this.mezcladores = this.mezcladores.filter(m => { let dentroG = false; m.raiz.traverseAncestors(a => { if (a === g) dentroG = true; }); return !dentroG; });
    g.traverse(o => { if (o.geometry && !Object.values(GEO_ARBOL).includes(o.geometry) && !GEO_ROCA.includes(o.geometry)) o.geometry.dispose(); });
    this.objetos.delete(id);
  }
  _aro(x, z, r, color) {
    const n = Math.max(48, Math.min(256, Math.round(r))), pts = [];
    for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; pts.push(px, E.sueloEn(this.esc, px, pz) + 0.6, pz); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.Line(g, new THREE.LineDashedMaterial({ color, dashSize: 4, gapSize: 2.5, transparent: true, opacity: 0.9, depthTest: false }));
    l.computeLineDistances(); l.renderOrder = 5;
    return l;
  }
  setMostrarAreas(v) {
    this.o.mostrarAreas = v;
    this.gAreas.visible = v;
    this.gElementos.traverse(o => { if (o.userData && o.userData.esTrigger) o.visible = !!(this.o.editor || v); });
  }

  // --- Modelos .glb ---
  // ruta: 'local:<id>' (importado, en IndexedDB), 'rpg:<ruta>' (biblioteca del Creador RPG) o una URL
  resolverRuta(ruta) {
    if (ruta.startsWith('rpg:')) return (this.esc.enlaces.rpgBase || E.RPG_BASE).replace(/\/?$/, '/') + ruta.slice(4);
    // base de los .glb relativos: la opción baseAssets, globalThis.MUNDOS_ASSETS (la de antes) o MUNDOS_BASE (la de todo)
    const base = this.o.baseAssets != null ? this.o.baseAssets : (globalThis.MUNDOS_ASSETS || globalThis.MUNDOS_BASE || '');
    if (base && !/^(https?:|blob:|data:|local:|\/)/i.test(ruta)) return base + ruta;
    return ruta;
  }
  cargarModelo(ruta) {
    const clave = ruta.startsWith('local:') ? ruta : this.resolverRuta(ruta);
    if (this.modelos.has(clave)) return this.modelos.get(clave);
    const pr = (async () => {
      try {
        this._cargando = (this._cargando || 0) + 1; this.o.alCargar && this.o.alCargar(this._cargando);
        let gltf;
        if (ruta.startsWith('local:')) {
          const buf = this.o.cargarModeloLocal ? await this.o.cargarModeloLocal(ruta.slice(6)) : null;
          if (!buf) throw new Error('Modelo local no encontrado: ' + ruta);
          gltf = await this.loader.parseAsync(buf, '');
        } else gltf = await this.loader.loadAsync(clave);
        return { escena: gltf.scene, animaciones: gltf.animations || [] };
      } catch (e) {
        console.warn('No se pudo cargar el modelo', ruta, e);
        this.modelos.delete(clave);
        return null;
      } finally { this._cargando--; this.o.alCargar && this.o.alCargar(this._cargando); }
    })();
    this.modelos.set(clave, pr);
    return pr;
  }
  _animar(obj, anims) {
    if (this.o.editor && !this.o.animarEnEditor) return;
    const mx = new THREE.AnimationMixer(obj);
    const clip = anims.find(a => /idle|reposo|espera|stand/i.test(a.name)) || anims[0];
    const accion = mx.clipAction(clip); accion.play(); accion.time = Math.random() * clip.duration;
    mx.raiz = obj;
    this.mezcladores.push(mx);
  }
  actualizar(dt, camara) {
    this.reloj += dt;
    if (camara) {
      this._ultimaCamara = camara;
      this.vegetacion.actualizar(camara, dt);
      this.pradera.actualizar(camara, dt);
      this._pueblosCerca(camara, dt);
      if (this.adaptativo) this._detalleCerca(camara);
      // Actualiza las cascadas CSM para mantener máxima nitidez alrededor de la cámara
      this._tCsm = (this._tCsm || 0) + dt;
      if (this.csm && this.csm.activo && this._tCsm > 0.12) {
        this._tCsm = 0;
        this._colocarSol(camara);
      }
    }
    if (this.monitorFps) this.monitorFps.actualizar(dt, this.fotorrealismo.perfil, this.fotorrealismo.autoFps);
    this.tiempoAgua.value += dt;
    // el cielo hecho mapa de entorno: reflejo del agua y luz ambiente del cielo para el terreno, las rocas y los árboles
    // (los coches del juego llevan su propio envMap). Se rehace al cambiar la hora (como mucho cada 1,5 s)
    const luzCielo = this.o.luzCielo !== false && this.fotorrealismo.ibl;
    if ((this.matsAgua.length || luzCielo) && this._entornoPendiente && this.reloj - (this._tEntorno || -9) > 1.5) {
      this._entornoPendiente = false; this._tEntorno = this.reloj;
      const domo = this.modoCielo === 'dinamico' ? this.cieloDinamico : (this.modoCielo === 'foto' ? this.cieloFoto : null);
      const tex = this.entornoAgua.actualizar(this.cielo, this._colorNiebla || this.scene.background, false, domo);
      for (const m of this.matsAgua) { if (!m.envMap) m.needsUpdate = true; m.envMap = tex; }
      if (luzCielo) { this.scene.environment = tex; this._ajustarLuzCielo(); }
    }
    if (this.cieloDinamico && this.cieloDinamico.malla.visible) this.cieloDinamico.actualizar(this.reloj);
    if (this.cieloFoto && this.cieloFoto.malla.visible) this.cieloFoto.actualizar(this.reloj);
    if (this.clima) this.clima.actualizar(dt, camara);
    if (this.atmosferaVol && this.atmosferaVol.visible) {
      const tam = this.esc ? this.esc.terreno.tam : 1024;
      actualizarAtmosferaVolumetrica(this.atmosferaVol, {
        tiempo: this.reloj, camara, radio: Math.min(2600, Math.max(420, tam * 0.85)),
        baseY: this._rango ? this._rango.min - 10 : -10
      });
    }
    // sombras de nubes en el terreno
    const uT = this.terreno && this.terreno.material && this.terreno.material.userData.u;
    if (uT && uT.uTiempo) { uT.uTiempo.value = this.reloj; uT.uSombraNubes.value = this._sombraNubes(); }
    if (this.cielo.material.uniforms.time) this.cielo.material.uniforms.time.value = this.reloj;
    for (const m of this.mezcladores) m.update(dt);
    const tj = this.tiempoJuego();
    this.gElementos.traverse(o => { if (o.userData.girar) o.rotation.y += dt * 2; if (o.userData.animar) o.userData.animar(tj, dt); });
  }
  // Reloj de lo que se anima con el tiempo (plataformas móviles, géiseres): opción tiempo() de la escena (el juego da el
  // suyo, en segundos desde el inicio de la partida) o, si no, los segundos desde que se abrió la escena
  tiempoJuego() { return this.o.tiempo ? this.o.tiempo() : this.tiempoAgua.value;
  }

  // --- Consultas ---
  // Punto del terreno bajo un rayo (marcha a lo largo del rayo sobre el mapa de alturas)
  rayoTerreno(rayo, conAgua) {
    const esc = this.esc;
    if (!esc) return null;
    const o = rayo.origin, d = rayo.direction;
    const pasoR = Math.max(0.5, E.paso(esc) * 0.5), max = esc.terreno.tam * 3;
    const suelo = (x, z) => conAgua ? E.sueloEn(esc, x, z) : E.alturaEn(esc, x, z);
    let tPrev = 0, prevSobre = o.y - suelo(o.x, o.z);
    if (prevSobre < 0) return null;
    // Avance con paso que crece con la distancia
    for (let t = pasoR; t < max; t += pasoR * (1 + t / 400)) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const m = esc.terreno.tam / 2;
      if (Math.abs(x) > m * 1.5 || Math.abs(z) > m * 1.5) { if (d.y >= 0) return null; continue; }
      const sobre = y - suelo(x, z);
      if (sobre < 0 && E.dentro(esc, x, z)) {
        let a = tPrev, b = t;
        for (let k = 0; k < 18; k++) { const c = (a + b) / 2; const yy = o.y + d.y * c, xx = o.x + d.x * c, zz = o.z + d.z * c; if (yy - suelo(xx, zz) > 0) a = c; else b = c; }
        const tt = (a + b) / 2;
        return new THREE.Vector3(o.x + d.x * tt, o.y + d.y * tt, o.z + d.z * tt);
      }
      tPrev = t; prevSobre = sobre;
    }
    return null;
  }
  // Elemento bajo un rayo (devuelve su id)
  rayoElemento(raycaster) {
    const hits = raycaster.intersectObjects(this.gElementos.children, true);
    for (const h of hits) {
      if (h.object.isSprite) continue;
      let o = h.object;
      while (o && !o.userData.elId) o = o.parent;
      if (o) return { id: o.userData.elId, punto: h.point, dist: h.distance };
    }
    return null;
  }
}
