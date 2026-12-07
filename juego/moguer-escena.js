// Renderizador continuo de Moguer 3D dentro de la escena de Rallys.
// Carga los archivos originales de Moguer-3d/demo/ (zonas.json, base.json, detalle.json,
// iglesia.json, fondo.json, naturaleza.json y texturas de suelo), los dibuja en la misma
// escena Three.js del coche y añade los arcos de salida/meta, controles, señales de curva
// y vallas de desvío del circuito.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CX0 = 691697.0;
const CY0 = 4127550.0;
const BLANCOS = [0xf4f1ea, 0xf7f4ee, 0xefe9dc, 0xf2eee4];

const CLIP_PLANOS = [
  { inside: (v, lim) => v[0] >= -lim - 1e-6, hit: (a, b, lim) => (-lim - a[0]) / ((b[0] - a[0]) || 1e-12) },
  { inside: (v, lim) => v[0] <= lim + 1e-6, hit: (a, b, lim) => (lim - a[0]) / ((b[0] - a[0]) || 1e-12) },
  { inside: (v, lim) => v[2] >= -lim - 1e-6, hit: (a, b, lim) => (-lim - a[2]) / ((b[2] - a[2]) || 1e-12) },
  { inside: (v, lim) => v[2] <= lim + 1e-6, hit: (a, b, lim) => (lim - a[2]) / ((b[2] - a[2]) || 1e-12) },
];

function b64url(b64, tipo) {
  const s = atob(b64), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return URL.createObjectURL(new Blob([u], { type: tipo }));
}

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1);
  }
  return ys[ys.length - 1];
}

function hacerCotaLocal(esc) {
  const { nx, ny, paso, z } = esc.mdt;
  const [cx0, cz0] = esc.caja;
  return (x, zz) => {
    const fx = (x - cx0) / paso - 0.5, fy = (zz - cz0) / paso - 0.5;
    const i = Math.min(Math.max(Math.floor(fx), 0), nx - 2);
    const j = Math.min(Math.max(Math.floor(fy), 0), ny - 2);
    const tx = Math.min(Math.max(fx - i, 0), 1);
    const ty = Math.min(Math.max(fy - j, 0), 1);
    const a = z[j * nx + i] * (1 - tx) + z[j * nx + i + 1] * tx;
    const b = z[(j + 1) * nx + i] * (1 - tx) + z[(j + 1) * nx + i + 1] * tx;
    return a * (1 - ty) + b * ty;
  };
}

function recortarTriangulosSuelo(pos, uv, idx, yOff, lim, dst) {
  const mapaV = new Map();
  const pushV = vi => {
    let ni = mapaV.get(vi);
    if (ni === undefined) {
      ni = dst.pos.length / 3;
      mapaV.set(vi, ni);
      const p3 = vi * 3, u2 = vi * 2;
      dst.pos.push(pos[p3], pos[p3 + 1] + yOff, pos[p3 + 2]);
      dst.uv.push(uv[u2], uv[u2 + 1]);
    }
    return ni;
  };
  const lerp5 = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
    a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t,
  ];
  const getV = vi => {
    const p3 = vi * 3, u2 = vi * 2;
    return [pos[p3], pos[p3 + 1] + yOff, pos[p3 + 2], uv[u2], uv[u2 + 1]];
  };
  for (let k = 0; k < idx.length; k += 3) {
    const i0 = idx[k], i1 = idx[k + 1], i2 = idx[k + 2];
    const x0 = pos[i0 * 3], z0 = pos[i0 * 3 + 2];
    const x1 = pos[i1 * 3], z1 = pos[i1 * 3 + 2];
    const x2 = pos[i2 * 3], z2 = pos[i2 * 3 + 2];
    if ((x0 < -lim && x1 < -lim && x2 < -lim) || (x0 > lim && x1 > lim && x2 > lim) ||
        (z0 < -lim && z1 < -lim && z2 < -lim) || (z0 > lim && z1 > lim && z2 > lim)) continue;
    if (x0 >= -lim && x0 <= lim && z0 >= -lim && z0 <= lim &&
        x1 >= -lim && x1 <= lim && z1 >= -lim && z1 <= lim &&
        x2 >= -lim && x2 <= lim && z2 >= -lim && z2 <= lim) {
      dst.idx.push(pushV(i0), pushV(i1), pushV(i2));
      continue;
    }
    let poly = [getV(i0), getV(i1), getV(i2)];
    for (const pl of CLIP_PLANOS) {
      if (poly.length < 3) break;
      const out = [];
      for (let a = 0; a < poly.length; a++) {
        const A = poly[a], B = poly[(a + 1) % poly.length];
        const inA = pl.inside(A, lim), inB = pl.inside(B, lim);
        if (inB) {
          if (!inA) out.push(lerp5(A, B, Math.min(1, Math.max(0, pl.hit(A, B, lim)))));
          out.push(B);
        } else if (inA) {
          out.push(lerp5(A, B, Math.min(1, Math.max(0, pl.hit(A, B, lim)))));
        }
      }
      poly = out;
    }
    if (poly.length >= 3) {
      const base = dst.pos.length / 3;
      for (const v of poly) {
        dst.pos.push(Math.min(lim, Math.max(-lim, v[0])), v[1], Math.min(lim, Math.max(-lim, v[2])));
        dst.uv.push(v[3], v[4]);
      }
      for (let p = 1; p + 1 < poly.length; p++) dst.idx.push(base, base + p, base + p + 1);
    }
  }
}

function quad(arr, a, b, y0, y1, color) {
  const P = [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const U = [[0, y0 / 2.2], [L / 2.2, y0 / 2.2], [L / 2.2, y1 / 2.2], [0, y1 / 2.2]];
  for (const i of [0, 1, 2, 0, 2, 3]) {
    arr.pos.push(...P[i]);
    arr.col.push(...color);
    if (arr.uv1) arr.uv1.push(...U[i]);
  }
}

function fachadaGenerica(G, a, b, n, base, pl, alto, color) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const veces = Math.max(1, Math.round(L / 3.2));
  const p = (s, y) => [a[0] + (b[0] - a[0]) * s + n[0] * 0.02, y, a[1] + (b[1] - a[1]) * s + n[1] * 0.02];
  const banda = (y0, y1, v0, v1) => {
    const P = [[0, y0, 0, v0], [1, y0, veces, v0], [1, y1, veces, v1], [0, y1, 0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      G.pos.push(...p(P[k][0], P[k][1]));
      G.uv.push(P[k][2], P[k][3]);
      G.col.push(...color);
    }
  };
  for (let k = 0; k < pl; k++) banda(base + 3.2 * k, base + 3.2 * (k + 1), k ? 0.5 : 0, k ? 1 : 0.5);
  if (alto > 3.2 * pl) banda(base + 3.2 * pl, base + alto, 0.5, 0.52);
}

// Texturas compartidas de estuco y fachada genérica (creadas una sola vez)
let cacheComun = null;
function obtenerComun() {
  if (cacheComun) return cacheComun;
  const N = 256, cvB = document.createElement('canvas'), cvR = document.createElement('canvas');
  cvB.width = cvB.height = cvR.width = cvR.height = N;
  const gB = cvB.getContext('2d'), gR = cvR.getContext('2d');
  const imB = gB.createImageData(N, N), imR = gR.createImageData(N, N);
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const base = new Float32Array(N * N);
  for (let i = 0; i < base.length; i++) base[i] = rnd();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = base[y * N + x];
    const m = (base[((y - 2 + N) % N) * N + x] + base[((y + 2) % N) * N + x] + base[y * N + ((x - 2 + N) % N)] + base[y * N + ((x + 2) % N)]) * 0.25;
    const g = (base[((y - 6 + N) % N) * N + ((x - 6 + N) % N)] + base[((y + 6) % N) * N + ((x + 6) % N)]) * 0.5;
    const v = 128 + (c - 0.5) * 38 + (m - 0.5) * 44 + (g - 0.5) * 32;
    const r = 216 + (c - 0.5) * 28 + (m - 0.5) * 20;
    const idx = (y * N + x) * 4;
    imB.data[idx] = imB.data[idx + 1] = imB.data[idx + 2] = Math.max(0, Math.min(255, v)); imB.data[idx + 3] = 255;
    imR.data[idx] = imR.data[idx + 1] = imR.data[idx + 2] = Math.max(165, Math.min(255, r)); imR.data[idx + 3] = 255;
  }
  gB.putImageData(imB, 0, 0); gR.putImageData(imR, 0, 0);
  const mk = cv => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if ('channel' in t) t.channel = 1;
    return t;
  };
  const cvG = document.createElement('canvas'); cvG.width = 256; cvG.height = 512;
  const gg = cvG.getContext('2d');
  const W = 256, H = 256, px = W / 3.2;
  const planta = (y0, alta) => {
    gg.fillStyle = '#ffffff'; gg.fillRect(0, y0, W, H);
    for (let i = 0; i < 400; i++) { gg.fillStyle = `rgba(0,0,0,${Math.random() * 0.03})`; gg.fillRect(Math.random() * W, y0 + Math.random() * H, 3, 3); }
    const x0 = 1.05 * px, x1 = 2.15 * px;
    if (!alta) {
      gg.fillStyle = '#b9ab94'; gg.fillRect(0, y0 + H - 0.7 * px, W, 0.7 * px);
      gg.fillStyle = '#a3957d'; gg.fillRect(0, y0 + H - 0.72 * px, W, 4);
      const v0 = y0 + H - 2.4 * px, v1 = y0 + H - 0.9 * px;
      gg.fillStyle = '#e8e4da'; gg.fillRect(x0 - 6, v0 - 6, x1 - x0 + 12, v1 - v0 + 12);
      gg.fillStyle = '#3a4048'; gg.fillRect(x0, v0, x1 - x0, v1 - v0);
      gg.strokeStyle = '#151515'; gg.lineWidth = 3;
      for (let x = x0 + 8; x < x1; x += 11) { gg.beginPath(); gg.moveTo(x, v0 - 4); gg.lineTo(x, v1 + 4); gg.stroke(); }
      for (const y of [v0 + 6, (v0 + v1) / 2, v1 - 6]) { gg.beginPath(); gg.moveTo(x0 - 4, y); gg.lineTo(x1 + 4, y); gg.stroke(); }
      gg.fillStyle = '#d6d0c2'; gg.fillRect(x0 - 8, v1 + 6, x1 - x0 + 16, 7);
    } else {
      const v0 = y0 + H - 2.5 * px, v1 = y0 + H - 0.05 * px;
      gg.fillStyle = '#e8e4da'; gg.fillRect(x0 - 6, v0 - 6, x1 - x0 + 12, v1 - v0 + 6);
      gg.fillStyle = '#5b3d28'; gg.fillRect(x0, v0, x1 - x0, v1 - v0);
      gg.fillStyle = '#3a4048'; gg.fillRect(x0 + 8, v0 + 8, (x1 - x0) / 2 - 12, (v1 - v0) * 0.45);
      gg.fillRect((x0 + x1) / 2 + 4, v0 + 8, (x1 - x0) / 2 - 12, (v1 - v0) * 0.45);
      gg.fillStyle = '#c9c2b2'; gg.fillRect(x0 - 18, v1 - 8, x1 - x0 + 36, 10);
      gg.strokeStyle = '#151515'; gg.lineWidth = 2.5;
      gg.beginPath(); gg.moveTo(x0 - 16, v1 - 8 - 0.95 * px); gg.lineTo(x1 + 16, v1 - 8 - 0.95 * px); gg.stroke();
      for (let x = x0 - 14; x <= x1 + 14; x += 9) { gg.beginPath(); gg.moveTo(x, v1 - 8 - 0.95 * px); gg.lineTo(x, v1 - 8); gg.stroke(); }
    }
  };
  planta(256, false); planta(0, true);
  const TEXG = new THREE.CanvasTexture(cvG);
  TEXG.colorSpace = THREE.SRGBColorSpace;
  TEXG.wrapS = THREE.RepeatWrapping;
  TEXG.anisotropy = 4;

  cacheComun = { stuccoBump: mk(cvB), stuccoRough: mk(cvR), TEXG };
  return cacheComun;
}

export async function resolverMoguerBase(baseHint, raizUrl) {
  const qs = new URLSearchParams(location.search);
  const param = qs.get('moguer');
  if (param) return param.endsWith('/') ? param : param + '/';
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    try {
      const localBase = new URL('../Moguer-3d/demo/', raizUrl).href;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1200);
      const r = await fetch(localBase + 'zonas.json', { method: 'HEAD', signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) return localBase;
    } catch { /* fallback a GitHub Pages */ }
  }
  const b = baseHint || 'https://narcimarquez-eng.github.io/Moguer-3d/demo/';
  return b.endsWith('/') ? b : b + '/';
}

export class EscenaMoguer {
  constructor({ scene, renderer, calidad = 'media', moguerBase, alAviso, onArboles }) {
    this.scene = scene;
    this.renderer = renderer;
    this.calidad = calidad;
    this.base = moguerBase.endsWith('/') ? moguerBase : moguerBase + '/';
    this.alAviso = alAviso || (() => {});
    this.onArboles = onArboles || null;

    this.objetos = new Map();
    this.pueblosVivos = new Map();
    this.cieloFoto = null;
    this._dia = 1;
    this.hora = 12;
    this.nieblaBase = 0.22;

    this.zonas = [];
    this.zonasById = new Map();
    this.zonasByXY = new Map();
    this.zonasCargadas = new Set();
    this.fondoCota = null;
    this.blobUrlsGlobales = [];
    this.waterBump = null;
    this.grupoMundo = new THREE.Group();
    this.grupoMundo.name = 'Moguer3D';
    this.grupoNat = new THREE.Group();
    this.grupoNat.name = 'MoguerNaturaleza';
    this.grupoProps = new THREE.Group();
    this.grupoProps.name = 'MoguerCircuitoProps';
    this.natChunks = [];
    this.foco = { x: 0, z: 0 };
    this._tStream = 0;
    this._destruido = false;

    const baja = calidad === 'baja', alta = calidad === 'alta';
    this.maxHdZonas = baja ? 1 : alta ? 4 : 2;
    this.maxHdFachadas = baja ? 400 : alta ? 1100 : 680;
    this.radioHdCarga = baja ? 110 : alta ? 165 : 140;
    this.radioHdDescarga = 260;
    this.radioBase = baja ? 520 : alta ? 950 : 720;

    // Luces compatibles con Mundos- (tiempo.js y luces.js leen sol, hemi, _dia)
    this.hemi = new THREE.HemisphereLight(0xeef5ff, 0xb0a080, 1.35);
    this.sol = new THREE.DirectionalLight(0xfff3e0, 1.85);
    this.sol.position.set(-120, 220, 90);
    this.sol.castShadow = !baja;
    const smSize = alta ? 2048 : 1024;
    this.sol.shadow.mapSize.set(smSize, smSize);
    Object.assign(this.sol.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 10, far: 650 });
    this.sol.shadow.bias = -0.0005;

    this.scene.background = new THREE.Color(0x9cc3e6);
    this.scene.fog = new THREE.Fog(0xb9d2e8, 550, 2500);
    this.scene.add(this.hemi, this.sol, this.sol.target, this.grupoMundo, this.grupoNat, this.grupoProps);

    this._texLoader = new THREE.TextureLoader();
    this._texLoader.setCrossOrigin('anonymous');
    this._gltfLoader = new GLTFLoader();
    this._maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
  }

  _tex(url) {
    return new Promise(resolve => {
      this._texLoader.load(
        url,
        t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this._maxAniso; resolve(t); },
        undefined,
        () => resolve(null)
      );
    });
  }

  _crearOrtoTextura(b64, maxPx) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        if (this._destruido) { resolve(null); return; }
        let t;
        if (maxPx && img.width > maxPx) {
          const cv = document.createElement('canvas');
          cv.width = maxPx;
          cv.height = Math.max(1, Math.round(maxPx * img.height / img.width));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          t = new THREE.CanvasTexture(cv);
        } else {
          t = new THREE.Texture(img);
          t.needsUpdate = true;
        }
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = this._maxAniso;
        resolve(t);
      };
      img.onerror = () => resolve(null);
      img.src = 'data:image/jpeg;base64,' + b64;
    });
  }

  zonaEnPunto(wx, wz) {
    const gx = Math.floor((wx + CX0 - 690047) / 300);
    const gy = Math.floor((CY0 - wz - 4125300) / 300);
    return this.zonasByXY.get(`${gx},${gy}`) || null;
  }

  cotaGlobal(wx, wz) {
    const z = this.zonaEnPunto(wx, wz);
    if (z && z.cotaLocal) return z.cotaLocal(wx - z.dx, wz - z.dz);
    for (const z2 of this.zonas) {
      if (z2.cotaLocal && Math.abs(wx - z2.dx) <= 190 && Math.abs(wz - z2.dz) <= 190) {
        return z2.cotaLocal(wx - z2.dx, wz - z2.dz);
      }
    }
    return this.fondoCota ? this.fondoCota(wx, wz) : 45;
  }

  // Altura exacta coincidente con la malla visual bajo (wx, wz)
  cotaEn(wx, wz, enCalzada, esAndalucia) {
    const z = this.zonaEnPunto(wx, wz);
    if (z && z.cotaLocal) {
      const c = z.cotaLocal(wx - z.dx, wz - z.dz);
      return enCalzada ? c + (esAndalucia ? 0.05 : 0.03) : c - 0.14;
    }
    for (const z2 of this.zonas) {
      if (z2.cotaLocal && Math.abs(wx - z2.dx) <= 190 && Math.abs(wz - z2.dz) <= 190) {
        const c = z2.cotaLocal(wx - z2.dx, wz - z2.dz);
        return enCalzada ? c + (esAndalucia ? 0.05 : 0.03) : c - 0.14;
      }
    }
    if (!enCalzada && this.fondoCota) return this.fondoCota(wx, wz) - 1.2;
    return null;
  }

  async construir(esc) {
    this.esc = esc;
    this.datos = esc.datos;
    const comun = obtenerComun();
    this.stuccoBump = comun.stuccoBump;
    this.stuccoRough = comun.stuccoRough;
    this.TEXG = comun.TEXG;

    // Texturas de suelo y materiales compartidos de Moguer
    const [tA, tB, tC, tAc, tBo, zonasResp] = await Promise.all([
      this._tex(this.base + 'suelo_andalucia.jpg'),
      this._tex(this.base + 'suelo_adoquin.jpg'),
      this._tex(this.base + 'suelo_asfalto.jpg'),
      this._tex(this.base + 'suelo_acera.jpg'),
      this._tex(this.base + 'suelo_bordillo.jpg'),
      fetch(this.base + 'zonas.json').then(r => { if (!r.ok) throw new Error('Sin zonas.json de Moguer'); return r.json(); }),
    ]);
    if (this._destruido) return;
    if (tC) tC.wrapS = tC.wrapT = THREE.RepeatWrapping;
    if (tA) { tA.wrapS = THREE.RepeatWrapping; tA.wrapT = THREE.ClampToEdgeWrapping; }
    if (tB) tB.wrapS = tB.wrapT = THREE.RepeatWrapping;
    if (tAc) tAc.wrapS = tAc.wrapT = THREE.RepeatWrapping;
    if (tBo) { tBo.wrapS = THREE.RepeatWrapping; tBo.wrapT = THREE.ClampToEdgeWrapping; }

    this.matSuelo = {
      andalucia: new THREE.MeshStandardMaterial({ map: tA, roughness: 0.82, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      adoquin: new THREE.MeshStandardMaterial({ map: tB, roughness: 0.84, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      asfalto: new THREE.MeshStandardMaterial({ map: tC, roughness: 0.86, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 }),
      acera: new THREE.MeshStandardMaterial({ map: tAc, roughness: 0.85, metalness: 0.0 }),
      bordillo: new THREE.MeshStandardMaterial({ map: tBo, roughness: 0.80, metalness: 0.0 }),
    };
    this.matMuro = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.90, metalness: 0.0,
      bumpMap: this.stuccoBump, bumpScale: 0.024, roughnessMap: this.stuccoRough, side: THREE.DoubleSide,
    });
    this.matGen = new THREE.MeshStandardMaterial({
      map: this.TEXG, vertexColors: true, roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide,
    });

    this.zonas = zonasResp;
    for (const z of this.zonas) {
      const [b0, b1, b2, b3] = z.bbox || [CX0 - 150, CY0 - 150, CX0 + 150, CY0 + 150];
      z.dx = (b0 + b2) * 0.5 - CX0;
      z.dz = -((b1 + b3) * 0.5 - CY0);
      z.baseState = 'idle';
      z.hdState = 'idle';
      z.detalleCancelado = false;
      this.zonasById.set(z.id, z);
      this.zonasByXY.set(`${z.x},${z.y}`, z);
    }

    // Punto de salida (para precarga inicial)
    const p0 = this.datos.eje[this.datos.salida || 0];
    this.foco = { x: p0[0], z: p0[1] };

    // Precargar la base de la zona de salida (y su vecina inmediata) para arrancar en ~1-2 s;
    // el detalle HD y el resto de zonas de la ruta se cargan en streaming en segundo plano.
    const rutaIds = this.datos.zonasRuta || [];
    const iniciales = [];
    const zIni = this.zonaEnPunto(p0[0], p0[1]);
    if (zIni) iniciales.push(zIni);
    for (const zid of rutaIds) {
      const z = this.zonasById.get(zid);
      if (z && !iniciales.includes(z) && Math.hypot(z.dx - p0[0], z.dz - p0[1]) <= 260) {
        iniciales.push(z);
      }
      if (iniciales.length >= 2) break;
    }
    await Promise.all(iniciales.map(z => this._cargarBaseZona(z)));
    if (this._destruido) return;

    // Decoración del circuito (arcos de meta/control, señales de curva, vallas de desvío)
    this._construirPropsCircuito();

    // Cargas en segundo plano (detalle HD inicial, iglesia, fondo lejano, naturaleza, resto de zonas)
    this._cargarIglesia();
    this._cargarFondo();
    this._cargarNaturaleza();
    this._actualizarStreaming(true);
  }

  _construirBaseDesdeDatos(z, esc, suelos, ortoTex) {
    z.esc = esc;
    z.cotaLocal = hacerCotaLocal(esc);
    const cotaL = z.cotaLocal;
    const [cx0, cz0, cx1, cz1] = esc.caja;
    const uvOrto = (x, zz) => [(x - cx0) / (cx1 - cx0), 1 - (zz - cz0) / (cz1 - cz0)];

    const root = new THREE.Group();
    root.position.set(z.dx, 0, z.dz);
    z.rootGroup = root;
    z.baseTextures = ortoTex ? [ortoTex] : [];
    z.fotoMallas = [];
    z.elementos = [];

    // 1) Relieve exacto 300x300 m
    const gTerr = new THREE.PlaneGeometry(300, 300, 150, 150);
    gTerr.rotateX(-Math.PI / 2);
    const pTerr = gTerr.attributes.position, uvTerr = gTerr.attributes.uv;
    for (let k = 0; k < pTerr.count; k++) {
      const x = pTerr.getX(k), zz = pTerr.getZ(k);
      pTerr.setXYZ(k, x, cotaL(x, zz) - 0.15, zz);
      uvTerr.setXY(k, (x - cx0) / (cx1 - cx0), 1 - (zz - cz0) / (cz1 - cz0));
    }
    gTerr.computeVertexNormals();
    const mTerr = new THREE.Mesh(gTerr, new THREE.MeshLambertMaterial({ map: ortoTex }));
    mTerr.receiveShadow = true;
    root.add(mTerr);

    // 2) Suelos recortados al cuadrado [-150, +150]
    const porModo = {};
    for (const s of suelos) {
      if (!this.matSuelo[s.modo]) continue;
      const dst = porModo[s.modo] || (porModo[s.modo] = { pos: [], uv: [], idx: [] });
      const yOff = s.modo === 'andalucia' ? 0.02 : 0.0;
      recortarTriangulosSuelo(s.pos, s.uv, s.idx, yOff, 150.0, dst);
    }
    for (const [modoS, d] of Object.entries(porModo)) {
      if (!d.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
      g.setIndex(d.idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.matSuelo[modoS]);
      m.receiveShadow = true;
      m.castShadow = (modoS === 'bordillo');
      m.renderOrder = modoS === 'andalucia' ? 2 : (modoS === 'acera' || modoS === 'bordillo') ? 0 : 1;
      root.add(m);
    }

    // 3) Casas exclusivas + fachadas base + geometría HD para fotos
    const M = { pos: [], col: [], uv1: [] };
    const BF = { pos: [], col: [], uv1: [] };
    const G = { pos: [], uv: [], col: [] };
    const techos = [], fotosGeo = new Map();
    const rgb = a => new THREE.Color().setRGB(a[0] / 255, a[1] / 255, a[2] / 255, THREE.SRGBColorSpace);
    const zocaloGris = new THREE.Color(0xb7a58a);

    for (const c of esc.casas) {
      if (c.fuera) continue;
      const r = c.r, y0 = (c.b0 ?? c.b) - 1.0;
      const fach = c.fach || [];
      const info = (fach[0] && esc.fotos[fach[0].foto]) || (c.ref && esc.fotos[c.ref]);
      const blanco = info ? rgb(info.pared) : new THREE.Color(BLANCOS[(r.length * 7 + Math.round(c.b * 10)) % BLANCOS.length]);
      const zocalo = info ? rgb(info.zocalo) : zocaloGris;
      const y1 = c.b + (fach.length && info && info.hf ? info.hf : c.h);

      const conFoto = new Set();
      for (const F of fach) for (const [a, b] of F.f) conFoto.add(`${a}|${b}`).add(`${b}|${a}`);
      const genericas = new Set();
      for (const [a, b, nx, nz] of c.fg || []) {
        genericas.add(`${a}|${b}`).add(`${b}|${a}`);
        fachadaGenerica(G, a, b, [nx, nz], c.b, Math.max(1, c.pl || 1), c.h, blanco.toArray());
        quad(M, a, b, y0, c.b, zocalo.toArray());
      }
      for (let k = 0; k < r.length; k++) {
        const a = r[k], b = r[(k + 1) % r.length];
        if (conFoto.has(`${a}|${b}`) || genericas.has(`${a}|${b}`)) continue;
        quad(M, a, b, y0, c.b + 0.7, zocalo.toArray());
        quad(M, a, b, c.b + 0.7, y1, blanco.toArray());
      }
      const shape = new THREE.Shape(r.map(([x, zz]) => new THREE.Vector2(x, -zz)));
      const sg = new THREE.ShapeGeometry(shape);
      const sp = sg.attributes.position, uvs = [], pos = [];
      for (let k = 0; k < sp.count; k++) {
        const x = sp.getX(k), zz = -sp.getY(k);
        pos.push(x, y1, zz);
        uvs.push(...uvOrto(x, zz));
      }
      techos.push({ pos, uvs, ix: sg.index.array });
      sg.dispose();

      for (const F of fach) {
        const finfo = esc.fotos[F.foto];
        if (!finfo) continue;
        const largos = F.f.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
        const total = F.ft || largos.reduce((s, v) => s + v, 0);
        const V = finfo.v || [[0, 0], [1, c.h]];
        const anchoFoto = finfo && finfo.asp ? finfo.asp * V[V.length - 1][1] : total;
        const veces = finfo.veces || (total / anchoFoto >= 1.5 ? Math.round(total / anchoFoto) : 1);
        const gf = fotosGeo.get(F.foto) || { pos: [], uv: [], uv1: [] };
        const vDe = m => interp(m, V.map(p => p[1]), V.map(p => p[0]));
        const ytop = V[V.length - 1][1];
        const huecos = [];
        for (const h of finfo.huecos || []) for (let rr = 0; rr < veces; rr++) {
          huecos.push({ s0: (rr + h.u0) / veces * total, s1: (rr + h.u1) / veces * total, y0: h.y0, y1: Math.min(h.y1, ytop), clase: h.clase, arco: h.arco || null });
        }
        const sombraHueco = blanco.clone().multiplyScalar(0.62).toArray();
        let S0 = F.fo || 0;
        const bArr = blanco.toArray(), zArr = zocalo.toArray();

        F.f.forEach(([a, b], i) => {
          quad(BF, a, b, c.b, Math.min(y1, c.b + 0.7), zArr);
          if (y1 > c.b + 0.7) quad(BF, a, b, c.b + 0.7, y1, bArr);

          const L = largos[i], eu = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = F.fn ? F.fn[i] : [0, 0];
          const pt = (s, m, d = 0) => [a[0] + eu[0] * s - n[0] * d, c.b + m, a[1] + eu[1] * s - n[1] * d];
          const uvDe = (s, m) => [(S0 + s) / total * veces, vDe(m)];
          const uv1De = (s, m) => [(S0 + s) / 2.2, m / 2.2];
          const hs = huecos.map(h => {
            const os0 = h.s0 - S0, os1 = h.s1 - S0;
            return { ...h, s0: Math.max(os0, 0), s1: Math.min(os1, L), clipped: (os0 < -0.02 || os1 > L + 0.02) };
          }).filter(h => h.s1 - h.s0 > 0.15);
          const xs = [...new Set([0, L, ...hs.flatMap(h => [h.s0, h.s1])])].sort((p, q) => p - q);
          const ys = [...new Set([...V.map(p => p[1]), ...hs.flatMap(h => [h.y0, h.y1])].filter(m => m >= 0 && m <= ytop))].sort((p, q) => p - q);
          const tri = P => { for (const k of [0, 1, 2, 0, 2, 3]) { gf.pos.push(...P[k].p); gf.uv.push(...P[k].uv); gf.uv1.push(...P[k].uv1); } };
          const tri3 = P => { for (const k of [0, 1, 2]) { gf.pos.push(...P[k].p); gf.uv.push(...P[k].uv); gf.uv1.push(...P[k].uv1); } };
          for (let ix = 0; ix + 1 < xs.length; ix++) for (let iy = 0; iy + 1 < ys.length; iy++) {
            const sa = xs[ix], sb = xs[ix + 1], ma = ys[iy], mb = ys[iy + 1], sc = (sa + sb) / 2, mc = (ma + mb) / 2;
            if (hs.some(h => sc > h.s0 && sc < h.s1 && mc > h.y0 && mc < h.y1)) continue;
            tri([[sa, ma], [sb, ma], [sb, mb], [sa, mb]].map(([s, m]) => ({ p: pt(s, m), uv: uvDe(s, m), uv1: uv1De(s, m) })));
          }
          for (const h of hs) {
            const d = h.clase === 'ventana' ? 0.22 : 0.3;
            const lado = (s1, m1, s2, m2) => {
              const P = [pt(s1, m1), pt(s2, m2), pt(s2, m2, d), pt(s1, m1, d)];
              const U = [uv1De(s1, m1), uv1De(s2, m2), uv1De(s2, m2), uv1De(s1, m1)];
              for (const k of [0, 1, 2, 0, 2, 3]) { M.pos.push(...P[k]); M.col.push(...sombraHueco); M.uv1.push(...U[k]); }
            };
            if (h.arco && !h.clipped && (h.s1 - h.s0) > 0.15 && (h.y1 - h.y0) > 0.25) {
              const rx = (h.s1 - h.s0) * 0.5, sc = (h.s0 + h.s1) * 0.5;
              const ry = h.arco === 'rebajado' ? Math.min(rx * 0.42, (h.y1 - h.y0) * 0.25) : Math.min(rx, (h.y1 - h.y0) * 0.46);
              const yImp = h.y1 - ry, N = 12, A = [];
              for (let k = 0; k <= N; k++) { const th = Math.PI * k / N; A.push([sc + rx * Math.cos(th), yImp + ry * Math.sin(th)]); }
              const mk = (s, m, dep = 0) => ({ p: pt(s, m, dep), uv: uvDe(s, m), uv1: uv1De(s, m) });
              for (let k = 0; k < N / 2; k++) tri3([mk(A[k][0], A[k][1]), mk(h.s1, h.y1), mk(A[k + 1][0], A[k + 1][1])]);
              for (let k = N / 2; k < N; k++) tri3([mk(A[k][0], A[k][1]), mk(h.s0, h.y1), mk(A[k + 1][0], A[k + 1][1])]);
              if (yImp > h.y0 + 0.02) tri([[h.s0, h.y0], [h.s1, h.y0], [h.s1, yImp], [h.s0, yImp]].map(([s, m]) => mk(s, m, d)));
              for (let k = 0; k < N; k++) tri3([mk(sc, yImp, d), mk(A[k][0], A[k][1], d), mk(A[k + 1][0], A[k + 1][1], d)]);
              if (yImp > h.y0 + 0.02) { lado(h.s0, h.y0, h.s0, yImp); lado(h.s1, h.y0, h.s1, yImp); }
              lado(h.s0, h.y0, h.s1, h.y0);
              for (let k = 0; k < N; k++) lado(A[k][0], A[k][1], A[k + 1][0], A[k + 1][1]);
            } else {
              tri([[h.s0, h.y0], [h.s1, h.y0], [h.s1, h.y1], [h.s0, h.y1]].map(([s, m]) => ({ p: pt(s, m, d), uv: uvDe(s, m), uv1: uv1De(s, m) })));
              lado(h.s0, h.y0, h.s0, h.y1); lado(h.s1, h.y0, h.s1, h.y1); lado(h.s0, h.y1, h.s1, h.y1); lado(h.s0, h.y0, h.s1, h.y0);
            }
          }
          quad(M, a, b, y0, c.b + (V[0] ? V[0][1] : 0), zocalo.toArray());
          S0 += L;
        });
        fotosGeo.set(F.foto, gf);
      }
    }
    z.fotosGeo = fotosGeo;

    if (M.pos.length) {
      const gM = new THREE.BufferGeometry();
      gM.setAttribute('position', new THREE.Float32BufferAttribute(M.pos, 3));
      gM.setAttribute('color', new THREE.Float32BufferAttribute(M.col, 3));
      gM.setAttribute('uv1', new THREE.Float32BufferAttribute(M.uv1, 2));
      gM.computeVertexNormals();
      const mM = new THREE.Mesh(gM, this.matMuro);
      mM.castShadow = mM.receiveShadow = true;
      root.add(mM);
    }
    if (BF.pos.length) {
      const gBF = new THREE.BufferGeometry();
      gBF.setAttribute('position', new THREE.Float32BufferAttribute(BF.pos, 3));
      gBF.setAttribute('color', new THREE.Float32BufferAttribute(BF.col, 3));
      gBF.setAttribute('uv1', new THREE.Float32BufferAttribute(BF.uv1, 2));
      gBF.computeVertexNormals();
      const mBF = new THREE.Mesh(gBF, this.matMuro);
      mBF.castShadow = mBF.receiveShadow = true;
      z.baseFachadaMesh = mBF;
      root.add(mBF);
    }
    if (G.pos.length) {
      const gG = new THREE.BufferGeometry();
      gG.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
      gG.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      gG.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
      gG.computeVertexNormals();
      const mG = new THREE.Mesh(gG, this.matGen);
      mG.receiveShadow = true;
      root.add(mG);
    }
    if (techos.length) {
      const pos = [], uv = [], ix = [];
      for (const t of techos) { const o = pos.length / 3; pos.push(...t.pos); uv.push(...t.uvs); for (const i of t.ix) ix.push(i + o); }
      const gT = new THREE.BufferGeometry();
      gT.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      gT.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      gT.setIndex(ix);
      gT.computeVertexNormals();
      const mT = new THREE.Mesh(gT, new THREE.MeshStandardMaterial({ map: ortoTex, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide }));
      mT.castShadow = mT.receiveShadow = true;
      root.add(mT);
    }

    this.grupoMundo.add(root);
    this.zonasCargadas.add(z);
  }

  async _cargarBaseZona(z) {
    if (z.baseState !== 'idle' || this._destruido) return;
    z.baseState = 'loading';
    try {
      const rb = await fetch(`${this.base}zonas/${z.id}/base.json`);
      if (!rb.ok || this._destruido) throw new Error('sin base.json');
      const b2 = await rb.json();
      if (this._destruido) return;
      const maxPx = this.calidad === 'baja' ? 512 : z.fachadas > 0 ? 768 : 512;
      const ortoTex = await this._crearOrtoTextura(b2.orto, maxPx);
      if (this._destruido) { if (ortoTex) ortoTex.dispose(); return; }
      this._construirBaseDesdeDatos(z, b2.escena, b2.suelos, ortoTex);
      z.baseState = 'loaded';
    } catch (err) {
      z.baseState = 'error';
    }
  }

  _dividirElementosIron(mesh) {
    const g = mesh.geometry, col = g.attributes.color, pos = g.attributes.position;
    if (!col || !pos) return null;
    const gNon = g.index ? g.toNonIndexed() : g;
    const cA = gNon.attributes.color, pA = gNon.attributes.position, nA = gNon.attributes.normal;
    const iron = { p: [], c: [], n: [] }, obra = { p: [], c: [], n: [] };
    for (let i = 0; i < pA.count; i += 3) {
      const lum = (cA.getX(i) + cA.getY(i) + cA.getZ(i)) / 3;
      const dst = lum < 0.08 ? iron : obra;
      for (let k = 0; k < 3; k++) {
        const idx = i + k;
        dst.p.push(pA.getX(idx), pA.getY(idx), pA.getZ(idx));
        dst.c.push(cA.getX(idx), cA.getY(idx), cA.getZ(idx));
        if (nA) dst.n.push(nA.getX(idx), nA.getY(idx), nA.getZ(idx));
      }
    }
    const res = [];
    for (const [sub, esHierro] of [[iron, true], [obra, false]]) {
      if (!sub.p.length) continue;
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sub.p, 3));
      sg.setAttribute('color', new THREE.Float32BufferAttribute(sub.c, 3));
      if (sub.n.length) sg.setAttribute('normal', new THREE.Float32BufferAttribute(sub.n, 3));
      else sg.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true, flatShading: true, side: THREE.DoubleSide,
        roughness: esHierro ? 0.42 : 0.85, metalness: esHierro ? 0.55 : 0.0,
      });
      const sm = new THREE.Mesh(sg, mat);
      sm.castShadow = sm.receiveShadow = !esHierro;
      res.push(sm);
    }
    if (gNon !== g) gNon.dispose();
    return res;
  }

  _destruirDetalleGrupo(z) {
    if (z.detalleGroup) {
      if (z.rootGroup) z.rootGroup.remove(z.detalleGroup);
      z.detalleGroup.traverse(o => {
        if (!o.isMesh) return;
        if (o.geometry) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mt of mats) {
          if (!mt) continue;
          if (mt.map && mt.map !== this.TEXG) mt.map.dispose();
          mt.dispose();
        }
      });
    }
    if (z.blobUrls) for (const u of z.blobUrls) URL.revokeObjectURL(u);
    z.detalleGroup = null;
    z.blobUrls = null;
    z.fotoMallas = [];
    z.elementos = [];
    z.hdState = 'idle';
    if (z.baseFachadaMesh) z.baseFachadaMesh.visible = true;
  }

  async _cargarDetalleZona(z) {
    if (z.baseState !== 'loaded' || z.hdState !== 'idle' || this._destruido) return;
    z.hdState = 'loading';
    z.detalleCancelado = false;
    const blobUrls = [];
    const detGroup = new THREE.Group();
    try {
      const resp = await fetch(`${this.base}zonas/${z.id}/detalle.json`);
      if (!resp.ok || z.detalleCancelado || this._destruido) { z.hdState = 'idle'; return; }
      const detJson = await resp.json();
      if (z.detalleCancelado || this._destruido) { z.hdState = 'idle'; return; }

      const FOTO = {};
      for (const [k, b64] of Object.entries(detJson.fotos || {})) {
        const u = b64url(b64, 'image/webp');
        blobUrls.push(u);
        FOTO[k] = u;
      }

      const fotoMallas = [];
      await Promise.all([...z.fotosGeo].map(async ([ref, d]) => {
        if (z.detalleCancelado || this._destruido || !d.pos.length) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
        g.setAttribute('uv1', new THREE.Float32BufferAttribute(d.uv1, 2));
        g.computeVertexNormals();
        const t = FOTO[ref] ? await this._tex(FOTO[ref]) : null;
        if (z.detalleCancelado || this._destruido) { if (t) t.dispose(); g.dispose(); return; }
        if (t) t.wrapS = THREE.RepeatWrapping;
        const matPbr = new THREE.MeshStandardMaterial({
          map: t, roughness: 0.88, metalness: 0.0,
          bumpMap: this.stuccoBump, bumpScale: 0.032, roughnessMap: this.stuccoRough,
          side: THREE.DoubleSide, alphaTest: 0.5,
        });
        const m = new THREE.Mesh(g, matPbr);
        m.receiveShadow = true;
        detGroup.add(m);
        fotoMallas.push(m);
      }));

      const elementos = [];
      if (!z.detalleCancelado && !this._destruido && detJson.elementos) {
        try {
          const j = detJson.elementos;
          let bin = Uint8Array.from(atob(j.gz || j.glb), ch => ch.charCodeAt(0)).buffer;
          if (j.gz) bin = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
          const glb = await this._gltfLoader.parseAsync(bin, '');
          if (!z.detalleCancelado && !this._destruido && glb) {
            const reemplazos = [];
            glb.scene.traverse(o => {
              if (!o.isMesh) return;
              const partes = this._dividirElementosIron(o);
              if (partes && partes.length) reemplazos.push([o, partes]);
              else {
                o.material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.80, metalness: 0.08, side: THREE.DoubleSide });
                o.castShadow = o.receiveShadow = true;
                elementos.push(o);
              }
            });
            for (const [o, partes] of reemplazos) {
              const parent = o.parent;
              for (const sm of partes) { parent.add(sm); elementos.push(sm); }
              parent.remove(o);
              o.geometry.dispose();
            }
            detGroup.add(glb.scene);
          }
        } catch (e) { /* sin balcones */ }
      }

      z.detalleGroup = detGroup;
      z.blobUrls = blobUrls;
      if (z.detalleCancelado || this._destruido || !z.rootGroup) {
        this._destruirDetalleGrupo(z);
        return;
      }
      z.fotoMallas = fotoMallas;
      z.elementos = elementos;
      z.rootGroup.add(detGroup);
      if (z.baseFachadaMesh) z.baseFachadaMesh.visible = false;
      z.hdState = 'loaded';
    } catch (err) {
      console.warn('detalle zona', z.id, err);
      z.detalleGroup = detGroup;
      z.blobUrls = blobUrls;
      this._destruirDetalleGrupo(z);
    }
  }

  _descargarDetalleZona(z) {
    if (z.hdState === 'idle') return;
    z.detalleCancelado = true;
    if (z.hdState === 'loaded') this._destruirDetalleGrupo(z);
  }

  _actualizarStreaming(inicial = false) {
    if (this._destruido || !this.zonas.length) return;
    const rx = this.foco.x, rz = this.foco.z;
    const distToBox = z => Math.hypot(Math.max(0, Math.abs(rx - z.dx) - 150), Math.max(0, Math.abs(rz - z.dz) - 150));
    const enRuta = new Set(this.datos.zonasRuta || []);

    // 1) Cola Base: zonas cercanas (< radioBase) + todas las zonas de la ruta
    const enVueloBase = this.zonas.filter(z => z.baseState === 'loading').length;
    if (enVueloBase < 3) {
      const candBase = this.zonas
        .filter(z => z.baseState === 'idle' && (enRuta.has(z.id) || distToBox(z) <= this.radioBase))
        .map(z => [z, distToBox(z) - (enRuta.has(z.id) ? 400 : 0)])
        .sort((a, b) => a[1] - b[1]);
      const lim = inicial ? 4 : 3 - enVueloBase;
      for (let i = 0; i < Math.min(lim, candBase.length); i++) this._cargarBaseZona(candBase[i][0]);
    }

    // 2) Cola HD: zonas con fachadas más próximas al coche
    const cercanasHD = this.zonas
      .filter(z => z.fachadas > 0 && distToBox(z) <= this.radioHdCarga)
      .map(z => [z, distToBox(z)])
      .sort((a, b) => a[1] - b[1]);

    const deseadasHD = new Set();
    let sumFach = 0;
    for (const [z] of cercanasHD) {
      const f = z.fachadas || 1;
      if (deseadasHD.size > 0 && (deseadasHD.size >= this.maxHdZonas || sumFach + f > this.maxHdFachadas)) break;
      deseadasHD.add(z);
      sumFach += f;
    }

    const activasHD = this.zonas.filter(z => z.hdState !== 'idle').sort((a, b) => distToBox(a) - distToBox(b));
    let keepCount = 0, keepFach = 0;
    for (const z of activasHD) {
      const d = distToBox(z), f = z.fachadas || 1;
      if (deseadasHD.has(z)) { keepCount++; keepFach += f; continue; }
      if (d > this.radioHdDescarga || (deseadasHD.size > 0 && (keepCount >= this.maxHdZonas || keepFach + f > this.maxHdFachadas))) {
        this._descargarDetalleZona(z);
      } else {
        keepCount++;
        keepFach += f;
      }
    }

    let hdEnVuelo = this.zonas.filter(z => z.hdState === 'loading').length;
    for (const z of deseadasHD) {
      if (hdEnVuelo >= 2) break;
      if (z.baseState === 'loaded' && z.hdState === 'idle') {
        this._cargarDetalleZona(z);
        hdEnVuelo++;
      }
    }
  }

  async _cargarIglesia() {
    try {
      const I = await (await fetch(this.base + 'iglesia.json')).json();
      if (this._destruido) return;
      const x = I.utm[0] - CX0, zz = -(I.utm[1] - CY0);
      const bin = Uint8Array.from(atob(I.glb), ch => ch.charCodeAt(0)).buffer;
      const cib = window.createImageBitmap; window.createImageBitmap = undefined;
      let g;
      try { g = await this._gltfLoader.parseAsync(bin, ''); } finally { window.createImageBitmap = cib; }
      if (this._destruido) return;
      g.scene.traverse(o => {
        if (o.name && I.ocultar.some(p => o.name.startsWith(p))) o.visible = false;
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
      });
      g.scene.position.set(-I.centro_modelo[0], -I.centro_modelo[1], -I.centro_modelo[2]);
      const grupo = new THREE.Group();
      grupo.add(g.scene);
      const fZ = 0.945;     // acorta ~3.5 m de largo (~63.9 m -> ~60.4 m) para despejar Calle Tras Iglesia
      const shiftZ = -1.70; // mantiene fijo el testero este y retrae ~3.5 m el frente oeste (calzada)
      grupo.scale.set(I.escala, I.escala, I.escala * fZ);
      grupo.rotation.y = I.giro;
      grupo.position.set(
        x + shiftZ * Math.sin(I.giro),
        I.suelo,
        zz + shiftZ * Math.cos(I.giro)
      );
      this.grupoMundo.add(grupo);
      this.iglesiaCargada = true;
    } catch { /* sin iglesia */ }
  }

  async _cargarFondo() {
    try {
      const F = await (await fetch(this.base + 'fondo.json')).json();
      if (this._destruido) return;
      const [E0, N0, E1, N1] = F.utm, { nx, ny, paso, z: Z } = F;
      this.fondoCota = (wx, wz) => {
        const E = wx + CX0, N = CY0 - wz;
        const fx = (E - E0) / paso - 0.5, fy = (N1 - N) / paso - 0.5;
        const i = Math.min(Math.max(Math.floor(fx), 0), nx - 2);
        const j = Math.min(Math.max(Math.floor(fy), 0), ny - 2);
        const tx = Math.min(Math.max(fx - i, 0), 1);
        const ty = Math.min(Math.max(fy - j, 0), 1);
        const a = Z[j * nx + i] * (1 - tx) + Z[j * nx + i + 1] * tx;
        const b = Z[(j + 1) * nx + i] * (1 - tx) + Z[(j + 1) * nx + i + 1] * tx;
        return a * (1 - ty) + b * ty;
      };
      const u = b64url(F.orto, 'image/jpeg');
      this.blobUrlsGlobales.push(u);
      const of = await this._tex(u);
      if (this._destruido) return;
      const g = new THREE.PlaneGeometry((nx - 1) * paso, (ny - 1) * paso, nx - 1, ny - 1);
      g.rotateX(-Math.PI / 2);
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let k = 0; k < p.count; k++) {
        const i = k % nx, j = Math.floor(k / nx), E = E0 + (i + 0.5) * paso, N = N1 - (j + 0.5) * paso;
        p.setXYZ(k, E - CX0, Z[j * nx + i] - 1.2, -(N - CY0));
        uv.setXY(k, (E - E0) / (E1 - E0), (N - N0) / (N1 - N0));
      }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: of }));
      m.receiveShadow = true;
      this.grupoMundo.add(m);

      const W = { pos: [], col: [] }, col = new THREE.Color(0xf2eee4).toArray();
      const techoCol = new THREE.Color(0xc9b8a4).toArray();
      for (const c of F.sueltas || []) {
        const r = c.r.map(([E, N]) => [E - CX0, -(N - CY0)]);
        for (let k = 0; k < r.length; k++) quad(W, r[k], r[(k + 1) % r.length], c.b - 1.5, c.b + c.h, col);
        const sg = new THREE.ShapeGeometry(new THREE.Shape(r.map(([x, zz]) => new THREE.Vector2(x, -zz))));
        const sp = sg.attributes.position;
        for (const i of sg.index.array) { W.pos.push(sp.getX(i), c.b + c.h, -sp.getY(i)); W.col.push(...techoCol); }
        sg.dispose();
      }
      if (W.pos.length) {
        const gw = new THREE.BufferGeometry();
        gw.setAttribute('position', new THREE.Float32BufferAttribute(W.pos, 3));
        gw.setAttribute('color', new THREE.Float32BufferAttribute(W.col, 3));
        gw.computeVertexNormals();
        const mw = new THREE.Mesh(gw, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        this.grupoMundo.add(mw);
      }
    } catch { /* sin fondo */ }
  }

  async _cargarNaturaleza() {
    try {
      const resp = await fetch(this.base + 'naturaleza.json');
      if (!resp.ok || this._destruido) return;
      const N = await resp.json();
      if (this._destruido) return;

      // Filtro rápido de corredor respecto al circuito (no cargar 80k hierbas fuera de Moguer)
      const eje = this.datos.eje;
      const tramos = this.datos.tramos || [];
      const CEL = 50, rej = new Map();
      for (let i = 0; i < eje.length; i++) {
        const k = Math.floor(eje[i][0] / CEL) + ',' + Math.floor(eje[i][1] / CEL);
        let l = rej.get(k); if (!l) rej.set(k, l = []);
        l.push(i);
      }
      const distAlCircuito = (x, z, maxR) => {
        const cx = Math.floor(x / CEL), cz = Math.floor(z / CEL);
        const rad = Math.ceil(maxR / CEL);
        let best = Infinity, bestAncho = 7;
        for (let i = cx - rad; i <= cx + rad; i++) for (let j = cz - rad; j <= cz + rad; j++) {
          for (const idx of rej.get(i + ',' + j) || []) {
            const d = Math.hypot(x - eje[idx][0], z - eje[idx][1]);
            if (d < best) { best = d; bestAncho = (tramos[idx] && tramos[idx].ancho) || 7; }
          }
        }
        return { d: best, ancho: bestAncho };
      };

      // Intentar cargar ez-tree oficial de Moguer-3d; si falla, respaldo limpio procedural
      let Ez = null;
      try {
        Ez = await import(this.base + 'vendor/ez-tree.es.js');
      } catch { Ez = null; }
      if (this._destruido) return;

      const crearEspecie = (seed, h, cTronco, cCopa, tipoCopa) => {
        if (Ez && Ez.Tree) {
          try {
            const t = new Ez.Tree();
            t.loadPreset(tipoCopa === 'arbusto' ? 'Bush 1' : tipoCopa === 'olivo' ? 'Oak Small' : 'Oak Medium');
            t.options.seed = seed;
            if (tipoCopa === 'pino') t.options.leaves.type = Ez.LeafType.Pine;
            t.generate();
            const bG = t.branchesMesh.geometry.clone(), lG = t.leavesMesh.geometry.clone();
            bG.computeBoundingBox(); lG.computeBoundingBox();
            const minY = Math.min(bG.boundingBox.min.y, lG.boundingBox.min.y);
            const maxY = Math.max(bG.boundingBox.max.y, lG.boundingBox.max.y);
            const s = h / Math.max(0.1, maxY - minY);
            const yShift = -minY * s - 0.14;
            for (const g of [bG, lG]) { g.scale(s, s, s); g.translate(0, yShift, 0); g.computeBoundingSphere(); }
            const bMat = new THREE.MeshStandardMaterial({ map: t.branchesMesh.material.map || null, color: cTronco, roughness: 0.92 });
            const lMat = new THREE.MeshStandardMaterial({ map: t.leavesMesh.material.map || null, color: cCopa, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.84 });
            t.branchesMesh.geometry.dispose(); t.leavesMesh.geometry.dispose();
            t.branchesMesh.material.dispose(); t.leavesMesh.material.dispose();
            return { bGeo: bG, lGeo: lG, bMat, lMat };
          } catch { /* usar respaldo */ }
        }
        const bG = new THREE.CylinderGeometry(0.12, 0.22, h * 0.48, 6);
        bG.translate(0, h * 0.24 - 0.1, 0);
        const lG = tipoCopa === 'pino'
          ? new THREE.CylinderGeometry(h * 0.35, h * 0.18, h * 0.32, 8)
          : new THREE.DodecahedronGeometry(h * 0.32, 1);
        lG.translate(0, h * 0.65, 0);
        return {
          bGeo: bG, lGeo: lG,
          bMat: new THREE.MeshStandardMaterial({ color: cTronco, roughness: 0.92 }),
          lMat: new THREE.MeshStandardMaterial({ color: cCopa, roughness: 0.82 }),
        };
      };

      const especies = [
        crearEspecie(1427, 4.5, 0xa6927e, 0x7bb54b, 'naranjo'),
        crearEspecie(2201, 6.4, 0x7a624b, 0x5c8f3d, 'palmera'),
        crearEspecie(8821, 8.8, 0xb5957b, 0x6b9749, 'pino'),
        crearEspecie(5193, 4.4, 0xbeb6a8, 0xa3b883, 'olivo'),
      ];
      const espArbusto = crearEspecie(3104, 1.35, 0x8b745d, 0x749e4b, 'arbusto');

      const radioArb = this.calidad === 'baja' ? 140 : this.calidad === 'alta' ? 320 : 210;
      const arByType = [[], [], [], []];
      const arbolesColision = [];
      const arb = N.arboles || [];
      for (let i = 0; i < arb.length; i += 7) {
        const x = arb[i], y = arb[i + 1], z = arb[i + 2], s = arb[i + 3], rot = arb[i + 4], tp = arb[i + 5];
        const { d, ancho } = distAlCircuito(x, z, radioArb);
        if (d > radioArb || d < ancho * 0.5 + 1.6) continue;
        if (arByType[tp]) arByType[tp].push([x, y, z, s, rot]);
        if (d < 28) arbolesColision.push({ x, z, r: 0.32 * Math.max(0.8, s) });
      }
      if (this.onArboles && arbolesColision.length) this.onArboles(arbolesColision);

      const poblar = (geo, mat, items, castShadow, maxDist) => {
        if (!items.length || this._destruido) return;
        // Agrupar por celdas de 600x600 m para frustum culling por chunk sin multiplicar draw calls
        const chunks = new Map();
        for (const it of items) {
          const k = Math.floor(it[0] / 600) + ',' + Math.floor(it[2] / 600);
          let l = chunks.get(k); if (!l) chunks.set(k, l = []);
          l.push(it);
        }
        const dummy = new THREE.Object3D();
        for (const [ck, lista] of chunks) {
          const im = new THREE.InstancedMesh(geo, mat, lista.length);
          im.castShadow = castShadow && this.calidad === 'alta';
          im.receiveShadow = true;
          let cx = 0, cy = 0, cz = 0;
          for (let i = 0; i < lista.length; i++) {
            const it = lista[i];
            dummy.position.set(it[0], it[1], it[2]);
            dummy.rotation.set(0, it[4], 0);
            dummy.scale.setScalar(it[3]);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
            cx += it[0]; cy += it[1]; cz += it[2];
          }
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          this.grupoNat.add(im);
          this.natChunks.push({ mesh: im, x: cx / lista.length, z: cz / lista.length, maxDist });
        }
      };

      const maxDistArb = this.calidad === 'baja' ? 220 : this.calidad === 'alta' ? 460 : 320;
      for (let tp = 0; tp < 4; tp++) {
        poblar(especies[tp].bGeo, especies[tp].bMat, arByType[tp], true, maxDistArb);
        poblar(especies[tp].lGeo, especies[tp].lMat, arByType[tp], false, maxDistArb);
      }

      // Arbustos cercanos al circuito
      const radioMat = this.calidad === 'baja' ? 80 : 145;
      const arbuItems = [];
      const arbu = N.arbustos || [];
      for (let i = 0; i < arbu.length; i += 6) {
        if (arbu[i + 5] !== 0) continue;
        const x = arbu[i], y = arbu[i + 1], z = arbu[i + 2], s = arbu[i + 3], rot = arbu[i + 4];
        const { d, ancho } = distAlCircuito(x, z, radioMat);
        if (d > radioMat || d < ancho * 0.5 + 1.4) continue;
        arbuItems.push([x, y, z, s, rot]);
      }
      poblar(espArbusto.bGeo, espArbusto.bMat, arbuItems, false, 240);
      poblar(espArbusto.lGeo, espArbusto.lMat, arbuItems, false, 240);

      // Láminas de agua y arroyos animados
      const wCv = document.createElement('canvas'); wCv.width = wCv.height = 128;
      const wg = wCv.getContext('2d'), wIm = wg.createImageData(128, 128);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const v = 128 + 48 * Math.sin(x * 0.295 + y * 0.098) + 34 * Math.sin(y * 0.392 - x * 0.147);
        const val = Math.max(0, Math.min(255, v)), p = (y * 128 + x) * 4;
        wIm.data[p] = wIm.data[p + 1] = wIm.data[p + 2] = val; wIm.data[p + 3] = 255;
      }
      wg.putImageData(wIm, 0, 0);
      this.waterBump = new THREE.CanvasTexture(wCv);
      this.waterBump.wrapS = this.waterBump.wrapT = THREE.RepeatWrapping;
      const matAgua = new THREE.MeshStandardMaterial({
        color: 0x2d7488, roughness: 0.16, metalness: 0.22,
        bumpMap: this.waterBump, bumpScale: 0.045,
        transparent: true, opacity: 0.86, side: THREE.DoubleSide,
      });
      const wPos = [], wUv = [];
      for (const ag of N.aguas || []) {
        const pts = ag.pts;
        if (!pts || pts.length < 6) continue;
        const sh = new THREE.Shape();
        sh.moveTo(pts[0], -pts[1]);
        for (let i = 2; i < pts.length; i += 2) sh.lineTo(pts[i], -pts[i + 1]);
        sh.closePath();
        const sg = new THREE.ShapeGeometry(sh);
        const sp = sg.attributes.position, idx = sg.index ? sg.index.array : null;
        const pushV = k => { const px = sp.getX(k), pz = -sp.getY(k); wPos.push(px, ag.y, pz); wUv.push(px * 0.15, pz * 0.15); };
        if (idx) for (const k of idx) pushV(k);
        else for (let k = 0; k < sp.count; k++) pushV(k);
        sg.dispose();
      }
      if (wPos.length) {
        const gAg = new THREE.BufferGeometry();
        gAg.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        gAg.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
        gAg.computeVertexNormals();
        this.grupoNat.add(new THREE.Mesh(gAg, matAgua));
      }
    } catch { /* sin naturaleza */ }
  }

  _texturaCartel(texto, bg, fg, w = 512, h = 128) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.font = `bold ${Math.round(h * 0.56)}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(texto, w / 2, h / 2 + 2);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _texturaMeta(w = 512, h = 128) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    const sq = 32;
    for (let y = 0; y < h; y += sq) for (let x = 0; x < w; x += sq) {
      g.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#15171c' : '#f4f4f0';
      g.fillRect(x, y, sq, sq);
    }
    g.fillStyle = 'rgba(20, 24, 30, 0.82)';
    g.fillRect(w * 0.2, h * 0.2, w * 0.6, h * 0.6);
    g.fillStyle = '#f6c83b';
    g.font = 'bold 46px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('MOGUER · META', w / 2, h / 2 + 2);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _texturaChevron(lado) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#181a1f'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#f5c427'; g.lineWidth = 22; g.lineCap = 'square';
    for (const cx of [70, 150]) {
      g.beginPath();
      if (lado > 0) { g.moveTo(cx - 28, 22); g.lineTo(cx + 24, 64); g.lineTo(cx - 28, 106); }
      else { g.moveTo(cx + 28, 22); g.lineTo(cx - 24, 64); g.lineTo(cx + 28, 106); }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _texturaValla() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d');
    for (let x = 0; x < 256; x += 32) {
      g.fillStyle = (x / 32) % 2 === 0 ? '#d93829' : '#f4f4f0';
      g.fillRect(x, 0, 32, 64);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _construirPropsCircuito() {
    const D = this.datos;
    const eje = D.eje;
    const matPoste = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.45, metalness: 0.5 });
    const matMeta = new THREE.MeshStandardMaterial({ map: this._texturaMeta(), roughness: 0.65 });

    // 1) Arcos de salida/meta y controles
    const arcos = [];
    for (const el of this.esc.elementos || []) {
      if (el.tipo === 'meta' || el.tipo === 'checkpoint') arcos.push(el);
    }
    const geoPoste = new THREE.CylinderGeometry(0.14, 0.16, 4.4, 10);
    for (const el of arcos) {
      const esMeta = el.tipo === 'meta';
      const ancho = (el.props && el.props.ancho) || 8.0;
      const gArco = new THREE.Group();
      const y = this.cotaEn(el.x, el.z, true, false) ?? el.y ?? 45;
      gArco.position.set(el.x, y, el.z);
      gArco.rotation.y = (el.rotY || 0) * Math.PI / 180;
      for (const sx of [-ancho * 0.5 - 0.35, ancho * 0.5 + 0.35]) {
        const p = new THREE.Mesh(geoPoste, matPoste);
        p.position.set(sx, 2.2, 0);
        p.castShadow = true;
        gArco.add(p);
      }
      const matBanda = esMeta ? matMeta : new THREE.MeshStandardMaterial({
        map: this._texturaCartel(`CONTROL ${(el.props && el.props.orden) || ''}`, '#e5a918', '#15171c'),
        roughness: 0.65,
      });
      const banda = new THREE.Mesh(new THREE.BoxGeometry(ancho + 0.9, 0.9, 0.22), matBanda);
      banda.position.set(0, 4.05, 0);
      banda.castShadow = true;
      gArco.add(banda);
      this.grupoProps.add(gArco);
    }

    // 2) Señales chevron en curvas cerradas (verificando que no invadan la calzada)
    const matChevIzq = new THREE.MeshStandardMaterial({ map: this._texturaChevron(-1), roughness: 0.6 });
    const matChevDer = new THREE.MeshStandardMaterial({ map: this._texturaChevron(1), roughness: 0.6 });
    const geoTabla = new THREE.BoxGeometry(1.7, 0.85, 0.08);
    const geoPalo = new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8);
    const tramos = D.tramos || [];
    for (const c of D.curvas || []) {
      let enCalzada = false;
      for (let i = 0; i < eje.length; i++) {
        const half = ((tramos[i] && tramos[i].ancho) || 6) * 0.5 + 0.5;
        if (Math.hypot(eje[i][0] - c.x, eje[i][1] - c.z) < half) { enCalzada = true; break; }
      }
      if (enCalzada) continue;
      const g = new THREE.Group();
      const y = this.cotaEn(c.x, c.z, false, false) ?? c.y ?? 45;
      g.position.set(c.x, y, c.z);
      g.rotation.y = c.rot || 0;
      const palo = new THREE.Mesh(geoPalo, matPoste); palo.position.y = 0.85;
      const tabla = new THREE.Mesh(geoTabla, c.lado > 0 ? matChevDer : matChevIzq); tabla.position.y = 1.55;
      tabla.castShadow = true;
      g.add(palo, tabla);
      this.grupoProps.add(g);
    }

    // 3) Vallas de desvío en bocacalles laterales
    const matValla = new THREE.MeshStandardMaterial({ map: this._texturaValla(), roughness: 0.7 });
    const geoPata = new THREE.CylinderGeometry(0.05, 0.05, 1.05, 8);
    for (const dv of D.desvios || []) {
      const g = new THREE.Group();
      const y = this.cotaEn(dv.x, dv.z, false, false) ?? dv.y ?? 45;
      g.position.set(dv.x, y, dv.z);
      g.rotation.y = dv.rot || 0;
      const w = dv.ancho || 4.0;
      const tabla = new THREE.Mesh(new THREE.BoxGeometry(w, 0.34, 0.09), matValla);
      tabla.position.y = 0.78;
      tabla.castShadow = true;
      g.add(tabla);
      for (const sx of [-w * 0.42, w * 0.42]) {
        const pata = new THREE.Mesh(geoPata, matPoste);
        pata.position.set(sx, 0.52, 0);
        g.add(pata);
      }
      this.grupoProps.add(g);
    }
  }

  // --- API de Escena3D esperada por main.js y tiempo.js ---
  setCielo() { /* usa cielo/niebla de Moguer según la hora */ }

  setHora(h) {
    if (h == null || h === '') h = 12;
    this.hora = +h;
    // Factor día: 0 de noche (<=5.5 o >=20.5), 1 mediodía (10..17), transición suave al alba/ocaso
    let dia = 1;
    if (this.hora < 6 || this.hora > 20) dia = 0.08;
    else if (this.hora < 8.5) dia = 0.08 + 0.92 * ((this.hora - 6) / 2.5);
    else if (this.hora > 17.5) dia = 0.08 + 0.92 * ((20 - this.hora) / 2.5);
    this._dia = dia;

    const ocaso = Math.max(0, 1 - Math.abs(this.hora - 18.2) / 1.8) + Math.max(0, 1 - Math.abs(this.hora - 7.0) / 1.5);
    const cieloDia = new THREE.Color(0x9cc3e6);
    const cieloOcaso = new THREE.Color(0xd88b5a);
    const cieloNoche = new THREE.Color(0x111828);
    const bg = cieloNoche.clone().lerp(cieloDia, dia).lerp(cieloOcaso, Math.min(0.65, ocaso * 0.65));

    this.scene.background = bg;
    if (this.scene.fog) this.scene.fog.color.copy(bg).lerp(new THREE.Color(0xdce6f0), 0.22 * dia);
    this.hemi.intensity = 0.28 + 1.07 * dia;
    this.sol.intensity = 0.15 + 1.70 * dia;
    this.sol.color.copy(new THREE.Color(0xfff3e0)).lerp(new THREE.Color(0xff9b54), Math.min(0.7, ocaso * 0.7));
  }

  setNiebla(n) {
    this.nieblaBase = n;
    if (!this.scene.fog) return;
    const f = Math.max(0, Math.min(1, n || 0.2));
    this.scene.fog.near = 650 - f * 520;
    this.scene.fog.far = 2600 - f * 1700;
  }

  setFoco(x, z) {
    this.foco.x = x;
    this.foco.z = z;
    const y = this.cotaGlobal(x, z);
    const qx = Math.round(x / 4) * 4, qy = Math.round(y / 4) * 4, qz = Math.round(z / 4) * 4;
    if (this.sol.target.position.x !== qx || this.sol.target.position.y !== qy || this.sol.target.position.z !== qz) {
      this.sol.target.position.set(qx, qy, qz);
      this.sol.position.set(qx - 120, qy + 220, qz + 90);
    }
  }

  actualizar(dt, camara) {
    if (this._destruido) return;
    if (this.waterBump) this.waterBump.offset.y = (this.waterBump.offset.y + dt * 0.16) % 1;
    if (camara) {
      const cx = camara.position.x, cz = camara.position.z;
      for (const c of this.natChunks) {
        c.mesh.visible = Math.hypot(c.x - cx, c.z - cz) <= (c.maxDist || 480) + 220;
      }
    }
    if ((this._tStream += dt) >= 0.35) {
      this._tStream = 0;
      this._actualizarStreaming(false);
    }
  }

  dispose() {
    this._destruido = true;
    for (const z of this.zonas) {
      z.detalleCancelado = true;
      this._destruirDetalleGrupo(z);
      if (z.baseTextures) for (const t of z.baseTextures) t.dispose();
    }
    for (const u of this.blobUrlsGlobales) URL.revokeObjectURL(u);
    this.blobUrlsGlobales = [];
    for (const group of [this.grupoMundo, this.grupoNat, this.grupoProps]) {
      group.traverse(o => {
        if (!o.isMesh) return;
        if (o.geometry) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mt of mats) {
          if (!mt) continue;
          if (mt.map && mt.map !== cacheComun?.TEXG) mt.map.dispose();
          mt.dispose();
        }
      });
    }
    if (this.waterBump) this.waterBump.dispose();
  }
}
