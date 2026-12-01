// Texturas reales del suelo y de los caminos, en una sola textura por capas (DataArrayTexture):
//   - 12 texturas del atlas de terreno de ambientCG (assets/terreno/atlas.jpg, CC0), una por material del suelo
//   - fotos de la biblioteca del Creador de Pueblos (assets/texturas/suelo/…) para caminos y baldosa
// El terreno mezcla las capas con un «mapa de mezcla» (pesos por punto de la rejilla, filtrados para que las
// transiciones sean suaves) y los caminos llevan su capa por vértice. Se repiten en metros y se muestrean dos veces
// a escalas distintas para que no se note la repetición.
import * as THREE from 'three';

const E = window.Escenario;
const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r; // MUNDOS_BASE: carpeta de esta copia (p. ej. 'vendor/mundos/')

// Fuentes de cada capa: { atlas: celda } o { foto: 'grupo/tNN' }
export const CAPAS = [
  { atlas: 0 },   // 0 hierba
  { atlas: 37 },  // 1 hierba seca
  { atlas: 34 },  // 2 tierra
  { atlas: 57 },  // 3 roca
  { atlas: 41 },  // 4 arena
  { atlas: 90 },  // 5 nieve
  { atlas: 79 },  // 6 asfalto
  { atlas: 25 },  // 7 barro
  { atlas: 72 },  // 8 grava
  { atlas: 10 },  // 9 musgo
  { atlas: 63 },  // 10 ceniza
  { atlas: 94 },  // 11 hielo
  { foto: 'suelo/t02' }, // 12 baldosa / adoquín
  { foto: 'suelo/t03' }, // 13 camino de grava (tierra con grava)
  { foto: 'suelo/t07' }, // 14 camino de tierra (tierra con piedras)
  { foto: 'suelo/t08' }, // 15 empedrado
  // 16–21: rocas con foto real (assets/rocas/, las mismas que las rocas 3D): paredes, riscos y cumbres
  { roca: 'granito' }, { roca: 'gris' }, { roca: 'musgo' }, { roca: 'estratos' }, { roca: 'ocre' }, { roca: 'oscura' }
];
// Capas de la mezcla del terreno: 6 texturas RGBA = 24 pesos por punto
const CAPAS_MEZCLA = 6;
// Material del suelo (id de Escenario.MATERIALES) → capa
export const CAPA_MATERIAL = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9, 11: 10, 12: 11, 13: 12, 14: 16, 15: 17, 16: 18, 17: 19, 18: 20, 19: 21 };
// Tipo de camino → capa y metros que ocupa cada repetición de la textura
export const CAPA_CAMINO = { tierra: [14, 4], grava: [13, 3.2], asfalto: [6, 3], piedra: [15, 3.5], arena: [4, 4], barro: [7, 4], nieve: [5, 4], adoquin: [12, 2.5] };
const ESCALA_TERRENO = 4; // m por repetición en el terreno
const GANANCIA_ROCA = { granito: 1.0, gris: 1.25, musgo: 1.25, estratos: 1.05, ocre: 1.2, oscura: 1.45 };
// Rugosidad física base por capa (0..21): hielo/barro/asfalto más suaves, hierba/arena/tierra/roca más mates
const RUGOSIDAD_CAPA = [
  0.88, 0.90, 0.92, 0.84, 0.91, 0.72, 0.66, 0.48, 0.86, 0.88, 0.94, 0.34,
  0.76, 0.86, 0.90, 0.78, 0.82, 0.84, 0.86, 0.82, 0.84, 0.80
];
// Fuerza del relieve normal por capa (más acusado en rocas, adoquines y grava)
const RELIEVE_CAPA = [
  2.2, 2.3, 2.8, 4.0, 2.0, 1.8, 2.2, 2.6, 3.8, 2.6, 3.0, 1.6,
  3.8, 3.4, 3.0, 4.2, 4.4, 4.4, 4.0, 4.6, 4.2, 4.4
];

function cargarImagen(src) {
  return new Promise((ok, mal) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => mal(new Error('No se pudo cargar ' + src)); im.src = rutaMundos(src); });
}

let promesa = null;
// Carga las texturas una vez: Promise<{ capas: DataArrayTexture (RGB=albedo, A=altura), normales: DataArrayTexture (RG=normal, B=roughness, A=AO), atlasCelda(i) }>
export function cargarSuelos(tam) {
  if (promesa) return promesa;
  tam = tam || 512;
  promesa = (async () => {
    const atlas = await cargarImagen('assets/terreno/atlas.jpg');
    const fotos = {};
    const normalesRoca = {};
    await Promise.all(CAPAS.filter(c => c.foto).map(async c => { fotos[c.foto] = await cargarImagen('assets/texturas/' + c.foto + '.jpg'); }));
    await Promise.all(CAPAS.filter(c => c.roca).map(async c => {
      fotos['roca/' + c.roca] = await cargarImagen('assets/rocas/' + c.roca + '.jpg');
      normalesRoca[c.roca] = await cargarImagen('assets/rocas/' + c.roca + '_n.jpg').catch(() => null);
    }));
    const cv = document.createElement('canvas'); cv.width = cv.height = tam;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const tamCapa = tam * tam * 4;
    const datos = new Uint8Array(tamCapa * CAPAS.length);
    const datosNorm = new Uint8Array(tamCapa * CAPAS.length);
    const alturaTmp = new Float32Array(tam * tam);
    const celda = atlas.width / 10;

    CAPAS.forEach((c, i) => {
      ctx.clearRect(0, 0, tam, tam);
      if (c.atlas != null) ctx.drawImage(atlas, (c.atlas % 10) * celda, Math.floor(c.atlas / 10) * celda, celda, celda, 0, 0, tam, tam);
      else if (c.roca) {
        ctx.filter = 'brightness(' + (GANANCIA_ROCA[c.roca] || 1) + ')';
        ctx.drawImage(fotos['roca/' + c.roca], 0, 0, tam, tam);
        ctx.filter = 'none';
      } else ctx.drawImage(fotos[c.foto], 0, 0, tam, tam);

      const img = ctx.getImageData(0, 0, tam, tam).data;
      const baseOff = i * tamCapa;
      // 1) Calcula mapa de altura normalizado (luminancia + contraste local) y guárdalo en el canal Alpha de uCapas
      let minL = 1, maxL = 0;
      for (let k = 0; k < tam * tam; k++) {
        const o = k * 4;
        const l = (img[o] * 0.299 + img[o + 1] * 0.587 + img[o + 2] * 0.114) / 255;
        alturaTmp[k] = l;
        if (l < minL) minL = l;
        if (l > maxL) maxL = l;
      }
      const invR = 1 / Math.max(0.08, maxL - minL);
      for (let k = 0; k < tam * tam; k++) {
        const o = k * 4;
        const h = Math.max(0, Math.min(1, (alturaTmp[k] - minL) * invR));
        alturaTmp[k] = h;
        datos[baseOff + o] = img[o];
        datos[baseOff + o + 1] = img[o + 1];
        datos[baseOff + o + 2] = img[o + 2];
        datos[baseOff + o + 3] = Math.round(h * 255); // canal A = altura para height-blending
      }

      // 2) Empaqueta PBR (R=normalX, G=normalY, B=roughness, A=AO de cavidad) en datosNorm
      let normReal = null;
      if (c.roca && normalesRoca[c.roca]) {
        ctx.clearRect(0, 0, tam, tam);
        ctx.drawImage(normalesRoca[c.roca], 0, 0, tam, tam);
        normReal = ctx.getImageData(0, 0, tam, tam).data;
      }
      const roughBase = RUGOSIDAD_CAPA[i] != null ? RUGOSIDAD_CAPA[i] : 0.86;
      const fuerza = RELIEVE_CAPA[i] != null ? RELIEVE_CAPA[i] : 2.8;
      const hAt = (x, y) => alturaTmp[((y + tam) % tam) * tam + ((x + tam) % tam)];

      for (let y = 0; y < tam; y++) {
        for (let x = 0; x < tam; x++) {
          const k = y * tam + x, o = k * 4;
          const h = alturaTmp[k];
          let nxB, nyB;
          if (normReal) {
            nxB = normReal[o];
            nyB = normReal[o + 1];
          } else {
            const tl = hAt(x - 1, y - 1), t = hAt(x, y - 1), tr = hAt(x + 1, y - 1);
            const l = hAt(x - 1, y), r = hAt(x + 1, y);
            const bl = hAt(x - 1, y + 1), b = hAt(x, y + 1), br = hAt(x + 1, y + 1);
            const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
            const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
            const nx = -dx * fuerza, ny = dy * fuerza, nz = 1.0;
            const inv = 1 / Math.hypot(nx, ny, nz);
            nxB = Math.round((nx * inv * 0.5 + 0.5) * 255);
            nyB = Math.round((ny * inv * 0.5 + 0.5) * 255);
          }
          // Rugosidad modulada por micro-relieve (cavidades más mates, crestas ligeramente más pulidas)
          const rough = Math.max(0.22, Math.min(0.99, roughBase + (0.5 - h) * 0.22));
          // AO de cavidad derivado de la altura local
          const ao = Math.max(0.42, Math.min(1.0, 0.58 + h * 0.42));
          datosNorm[baseOff + o] = nxB;
          datosNorm[baseOff + o + 1] = nyB;
          datosNorm[baseOff + o + 2] = Math.round(rough * 255);
          datosNorm[baseOff + o + 3] = Math.round(ao * 255);
        }
      }
    });

    const crearArrayTex = arr => {
      const t = new THREE.DataArrayTexture(arr, tam, tam, CAPAS.length);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true; t.anisotropy = 4;
      t.colorSpace = THREE.NoColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const tex = crearArrayTex(datos);
    const texNorm = crearArrayTex(datosNorm);

    const cacheCelda = {};
    const atlasCelda = i => {
      if (cacheCelda[i]) return cacheCelda[i];
      const c2 = document.createElement('canvas'); c2.width = c2.height = 256;
      c2.getContext('2d').drawImage(atlas, (i % 10) * celda, Math.floor(i / 10) * celda, celda, celda, 0, 0, 256, 256);
      const t = new THREE.CanvasTexture(c2); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return (cacheCelda[i] = t);
    };
    return { capas: tex, normales: texNorm, atlasCelda };
  })();
  promesa.catch(e => { console.warn('Texturas del suelo:', e); promesa = null; });
  return promesa;
}

// Trozo de GLSL común: muestra una capa dos veces a escalas distintas (rompe la repetición)
// Devuelve vec4(albedoLineal.rgb, altura) y soporta muestraPBR (RG=normal, B=roughness, A=AO)
const GLSL_CAPA = /* glsl */`
  uniform highp sampler2DArray uCapas;
  vec3 aLineal(vec3 c) { return pow(c, vec3(2.2)); }
  vec4 muestraCapaH(float capa, vec2 uv, vec2 dx, vec2 dy, float ruptura) {
    vec4 a = textureGrad(uCapas, vec3(uv, capa), dx, dy);
    if (ruptura < 0.5) return vec4(aLineal(a.rgb), a.a);
    mat2 giro = mat2(0.8, -0.6, 0.6, 0.8);
    vec2 uv2 = giro * uv * 0.37 + vec2(0.31, 0.17);
    vec4 b = textureGrad(uCapas, vec3(uv2, capa), giro * dx * 0.37, giro * dy * 0.37);
    return vec4(aLineal(mix(a.rgb, b.rgb, 0.42)), mix(a.a, b.a, 0.38));
  }
  vec3 muestraCapa(float capa, vec2 uv, vec2 dx, vec2 dy, float ruptura) {
    return muestraCapaH(capa, uv, dx, dy, ruptura).rgb;
  }
  float ruidoSuelo(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }`;

// --- Terreno: mapa de mezcla (6 capas RGBA = 24 pesos por punto de la rejilla) ---
export function crearMezcla(res) {
  const datos = new Uint8Array(res * res * 4 * CAPAS_MEZCLA);
  const t = new THREE.DataArrayTexture(datos, res, res, CAPAS_MEZCLA);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
// Escribe en la mezcla el material de cada punto de la región (uno de los 24 canales a 255)
const SIN_DETALLE = new Set([3, 7, 8, 9, 13]); // tierra de las sendas, asfalto, barro, grava, baldosa
export function actualizarMezcla(mezcla, esc, reg, rango) {
  const t = esc.terreno, r = t.res, d = mezcla.image.data, capa = r * r * 4, h = t.alturas, p = E.paso(esc);
  const pon = (k, ci, w) => { const o = (ci >> 2) * capa + k * 4 + (ci & 3); d[o] = Math.min(255, d[o] + w); };
  const CAPA_GRAVA = CAPA_MATERIAL[9], CAPA_SECA = CAPA_MATERIAL[2];
  for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
    const k = j * r + i;
    for (let c = 0; c < CAPAS_MEZCLA; c++) { const o = c * capa + k * 4; d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0; }
    const mat = E.materialEn(esc, i, j, rango), ci = CAPA_MATERIAL[mat] ?? 0;
    pon(k, ci, 255);
    if (SIN_DETALLE.has(mat) || mat >= 14 || i < 3 || j < 3 || i > r - 4 || j > r - 4) continue;
    const s0 = E.pendienteIdx(esc, i, j);
    if (s0 > 0.75) continue;
    let pie = 0, sum = 0, n = 0;
    for (const [a, b] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]]) {
      const kk = (j + b) * r + i + a, dh = h[kk] - h[k];
      if (dh > p * 2.5 && E.pendienteIdx(esc, i + a, j + b) > 0.9) pie = Math.max(pie, Math.min(1, (dh - p * 2.5) / (p * 4)));
      sum += h[kk]; n++;
    }
    if (pie > 0) pon(k, CAPA_GRAVA, Math.round(200 * pie));
    const cresta = h[k] - sum / n;
    if ((mat === 1 || mat === 10) && cresta > 0.3) pon(k, CAPA_SECA, Math.round(Math.min(1, (cresta - 0.3) / 1.2) * 150));
  }
  mezcla.needsUpdate = true;
}

// MEJORA 3: Terreno Triplanar PBR completo (normal + roughness + AO + mezcla por altura / height-blending)
export function materialTerreno(suelos, mezcla, esc, opts) {
  const baja = opts && opts.calidad === 'baja';
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const u = {
    uCapas: { value: suelos.capas },
    uCapasNorm: { value: suelos.normales },
    uMezcla: { value: mezcla },
    uTam: { value: esc.terreno.tam },
    uRes: { value: esc.terreno.res },
    uEscala: { value: ESCALA_TERRENO },
    uTiempo: { value: 0 },
    uSombraNubes: { value: 0 },
    uPbrActivo: { value: 1 },
    uRuptura: { value: 1 },
    uReboteActivo: { value: 1 },
    uDirSol: { value: new THREE.Vector3(0.3, 0.8, 0.3) },
    uRebote: { value: new THREE.Color('#5a4636') }
  };
  m.userData.u = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    if (!baja) sh.defines = Object.assign(sh.defines || {}, { DETALLE_ROCA: 1 });
    sh.vertexShader = 'varying vec3 vPosMundo;\nvarying vec3 vNormMundo;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vPosMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;\n vNormMundo = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = `varying vec3 vPosMundo; varying vec3 vNormMundo;
      uniform highp sampler2DArray uMezcla;
      uniform highp sampler2DArray uCapasNorm;
      uniform float uTam, uRes, uEscala, uTiempo, uSombraNubes, uPbrActivo, uRuptura, uReboteActivo;
      uniform vec3 uDirSol, uRebote;
      vec3 tNormPert;
      float tRoughPbr;
      ${GLSL_CAPA}
      vec4 muestraPBR(float capa, vec2 uv, vec2 dx, vec2 dy, float ruptura) {
        vec4 a = textureGrad(uCapasNorm, vec3(uv, capa), dx, dy);
        if (ruptura < 0.5) return a;
        mat2 giro = mat2(0.8, -0.6, 0.6, 0.8);
        vec2 uv2 = giro * uv * 0.37 + vec2(0.31, 0.17);
        vec4 b = textureGrad(uCapasNorm, vec3(uv2, capa), giro * dx * 0.37, giro * dy * 0.37);
        return mix(a, b, 0.35);
      }
    ` + sh.fragmentShader
      .replace('#include <map_fragment>', `
      tNormPert = vec3(0.0);
      tRoughPbr = 0.94;
      {
        vec2 q = vPosMundo.xz;
        vec2 ruido = (vec2(ruidoSuelo(q * 0.21), ruidoSuelo(q * 0.21 + 17.3)) - 0.5) * uRuptura;
        vec2 su = (q + uTam * 0.5) / uTam * (uRes - 1.0) / uRes + 0.5 / uRes + ruido * 1.4 / uRes;
        vec4 w0 = texture(uMezcla, vec3(su, 0.0)), w1 = texture(uMezcla, vec3(su, 1.0)), w2 = texture(uMezcla, vec3(su, 2.0)), w3 = texture(uMezcla, vec3(su, 3.0));
        vec4 w4 = texture(uMezcla, vec3(su, 4.0)), w5 = texture(uMezcla, vec3(su, 5.0));
        highp float pesos[24];
        pesos[0] = w0.r; pesos[1] = w0.g; pesos[2] = w0.b; pesos[3] = w0.a;
        pesos[4] = w1.r; pesos[5] = w1.g; pesos[6] = w1.b; pesos[7] = w1.a;
        pesos[8] = w2.r; pesos[9] = w2.g; pesos[10] = w2.b; pesos[11] = w2.a;
        pesos[12] = w3.r; pesos[13] = w3.g; pesos[14] = w3.b; pesos[15] = w3.a;
        pesos[16] = w4.r; pesos[17] = w4.g; pesos[18] = w4.b; pesos[19] = w4.a;
        pesos[20] = w5.r; pesos[21] = w5.g; pesos[22] = w5.b; pesos[23] = w5.a;

        // Proyección Triplanar completa (ejes X, Y, Z) para eliminar cualquier estiramiento en acantilados y laderas
        vec3 nW = normalize(vNormMundo);
        vec3 tri = pow(abs(nW), vec3(4.0));
        tri /= max(1e-4, tri.x + tri.y + tri.z);
        float pared = smoothstep(0.38, 0.72, 1.0 - abs(nW.y));

        vec2 uvY = q / uEscala;
        vec2 uvX = vPosMundo.zy / uEscala;
        vec2 uvZ = vPosMundo.xy / uEscala;
        vec2 dxY = dFdx(uvY), dyY = dFdy(uvY);
        vec2 dxX = dFdx(uvX), dyX = dFdy(uvX);
        vec2 dxZ = dFdx(uvZ), dyZ = dFdy(uvZ);

        // 1ª pasada: muestreo triplanar + cálculo de altura máxima para Height-Blending
        vec3 accCol = vec3(0.0);
        vec3 accNorm = vec3(0.0);
        float accRough = 0.0;
        float accAO = 0.0;
        float totW = 0.0;

        float maxScore = -1.0;
        highp vec4 cMuestras[4];
        highp vec4 nMuestras[4];
        highp float wMuestras[4];
        int nActivas = 0;

        // Selecciona las capas activas principales (máx 4 por fragmento: muy rápido y nítido)
        for (int i = 0; i < 24; i++) {
          float w = pesos[i];
          if (w <= 0.015) continue;
          vec4 ch = vec4(0.0);
          vec4 np = vec4(0.5, 0.5, 0.9, 1.0);
          vec3 nPertL = vec3(0.0);
          if (tri.y > 0.02) {
            ch += muestraCapaH(float(i), uvY, dxY, dyY, uRuptura) * tri.y;
            if (uPbrActivo > 0.5) {
              vec4 py = muestraPBR(float(i), uvY, dxY, dyY, uRuptura);
              np += py * tri.y;
              vec2 g = (py.rg * 2.0 - 1.0) * tri.y;
              nPertL += vec3(g.x, 0.0, g.y);
            }
          }
          if (tri.x > 0.02) {
            ch += muestraCapaH(float(i), uvX, dxX, dyX, uRuptura) * tri.x;
            if (uPbrActivo > 0.5) {
              vec4 px = muestraPBR(float(i), uvX, dxX, dyX, uRuptura);
              np += px * tri.x;
              vec2 g = (px.rg * 2.0 - 1.0) * tri.x;
              nPertL += vec3(0.0, g.y, g.x);
            }
          }
          if (tri.z > 0.02) {
            ch += muestraCapaH(float(i), uvZ, dxZ, dyZ, uRuptura) * tri.z;
            if (uPbrActivo > 0.5) {
              vec4 pz = muestraPBR(float(i), uvZ, dxZ, dyZ, uRuptura);
              np += pz * tri.z;
              vec2 g = (pz.rg * 2.0 - 1.0) * tri.z;
              nPertL += vec3(g.x, g.y, 0.0);
            }
          }
          if (uPbrActivo <= 0.5) np = vec4(0.5, 0.5, 0.94, 1.0);
          else np -= vec4(0.5, 0.5, 0.9, 1.0); // compensar inicialización

          float score = w + (uPbrActivo > 0.5 ? ch.a * 0.42 : 0.0);
          if (score > maxScore) maxScore = score;
          if (nActivas < 4) {
            cMuestras[nActivas] = vec4(ch.rgb, score);
            nMuestras[nActivas] = vec4(nPertL.x, nPertL.y, nPertL.z, np.b);
            wMuestras[nActivas] = np.a; // guarda AO en wMuestras temporalmente
            nActivas++;
          } else {
            accCol += ch.rgb * w * w;
            accNorm += nPertL * w * w;
            accRough += np.b * w * w;
            accAO += np.a * w * w;
            totW += w * w;
          }
        }

        // Height-Blending real: la textura más alta sobresale con borde natural en lugar de un fundido borroso
        float profundidad = mix(0.65, 0.16, uPbrActivo);
        for (int k = 0; k < 4; k++) {
          if (k >= nActivas) break;
          float hw = max(cMuestras[k].a - (maxScore - profundidad), 0.0001);
          hw = hw * hw;
          accCol += cMuestras[k].rgb * hw;
          accNorm += nMuestras[k].xyz * hw;
          accRough += nMuestras[k].w * hw;
          accAO += wMuestras[k] * hw;
          totW += hw;
        }

        vec3 texBase = totW > 0.0 ? accCol / totW : vec3(0.5);
        tNormPert = totW > 0.0 ? accNorm / totW : vec3(0.0);
        tRoughPbr = totW > 0.0 ? clamp(accRough / totW, 0.25, 0.98) : 0.94;
        float aoTex = totW > 0.0 ? clamp(accAO / totW, 0.45, 1.0) : 1.0;

        diffuseColor.rgb *= mix(vec3(0.52), texBase, 0.28 + 0.72 * uPbrActivo);

        // Estratos rocosos y oclusión ambiental de micro-cavidades
        if (uPbrActivo > 0.5) {
          float estrato = 0.86 + 0.2 * smoothstep(-0.4, 0.4, sin(vPosMundo.y * 0.55 + ruidoSuelo(q * 0.03) * 5.0)) + 0.06 * sin(vPosMundo.y * 2.1);
          diffuseColor.rgb *= mix(1.0, estrato, pared);
          float aoMicro = (0.86 + 0.16 * ruidoSuelo(q * 0.65 + 4.2)) * mix(1.0, aoTex, 0.75);
          diffuseColor.rgb *= aoMicro;
        }
        // Variación cromática a gran escala (ruptura de repetición en llanuras y laderas)
        if (uRuptura > 0.5) {
          float mg = ruidoSuelo(q * 0.009 + 11.0) * 0.6 + ruidoSuelo(q * 0.018 - 4.0) * 0.4;
          diffuseColor.rgb *= mix(vec3(0.9, 0.92, 0.95), vec3(1.07, 1.03, 0.95), mg);
        }
        // Sombras de las nubes en movimiento
        if (uSombraNubes > 0.01) {
          vec2 qn = q * 0.0035 + uTiempo * vec2(0.012, 0.005);
          float nn = ruidoSuelo(qn) * 0.55 + ruidoSuelo(qn * 2.3 + 5.1) * 0.3 + ruidoSuelo(qn * 5.2 - 2.7) * 0.15;
          diffuseColor.rgb *= mix(1.0, 0.6, smoothstep(0.5, 0.66, nn) * uSombraNubes);
        }
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(0.95, tRoughPbr, uPbrActivo);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef DETALLE_ROCA
      if (uPbrActivo > 0.5) {
        // 1) Normal triplanar real desde uCapasNorm (mapas *_n.jpg de roca y Sobel del atlas)
        vec3 pert = tNormPert * 0.62;
        // 2) Micro-relieve procedural extra en acantilados escarpados
        vec3 nW = normalize(vNormMundo);
        float pr = smoothstep(0.35, 0.7, 1.0 - abs(nW.y));
        if (pr > 0.01) {
          bool ejeX = abs(nW.x) > abs(nW.z);
          vec2 pq = (ejeX ? vPosMundo.zy : vPosMundo.xy) * 0.85;
          float e = 0.12, n0 = ruidoSuelo(pq) + 0.5 * ruidoSuelo(pq * 2.7 + 3.1);
          float du = ruidoSuelo(pq + vec2(e, 0.0)) + 0.5 * ruidoSuelo((pq + vec2(e, 0.0)) * 2.7 + 3.1) - n0;
          float dv = ruidoSuelo(pq + vec2(0.0, e)) + 0.5 * ruidoSuelo((pq + vec2(0.0, e)) * 2.7 + 3.1) - n0;
          vec3 T = ejeX ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), B = vec3(0.0, 1.0, 0.0);
          pert += (T * du + B * dv) / e * 0.20 * pr;
        }
        normal = normalize(normal - mat3(viewMatrix) * pert);
      }
      #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef DETALLE_ROCA
      if (uReboteActivo > 0.5) {
        vec3 nW = normalize(vNormMundo);
        float contra = clamp(-dot(nW, normalize(uDirSol)), 0.0, 1.0) * smoothstep(0.2, 0.7, 1.0 - abs(nW.y));
        totalEmissiveRadiance += diffuseColor.rgb * uRebote * contra * 0.6;
      }
      #endif`);
  };
  m.customProgramCacheKey = () => 'terreno-triplanar-pbr-9' + (baja ? 'b' : '');
  return m;
}

// --- Caminos: pesos de cada superficie por vértice (aPesosA/aPesosB, en el orden de Escenario.TIPOS_CAMINO, así la
// transición entre tramos se interpola bien), aExtra.y = línea blanca, aExtra.z = opacidad (borde difuminado)
export function materialCamino(suelos) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, alphaHash: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const capas = E.TIPOS_CAMINO.map(t => capaCamino(t[0])).concat([0]).slice(0, 8);
  const u = { uCapas: { value: suelos.capas }, uCapaTipo: { value: capas }, uRuptura: { value: 1 } };
  m.userData.u = u;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = `attribute vec4 aPesosA; attribute vec4 aPesosB; attribute vec3 aExtra; varying vec4 vPa; varying vec4 vPb; varying vec3 vExtra; varying vec2 vUvCam;
    ` + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vPa = aPesosA; vPb = aPesosB; vExtra = aExtra; vUvCam = uv;');
    sh.fragmentShader = `varying vec4 vPa; varying vec4 vPb; varying vec3 vExtra; varying vec2 vUvCam;
      uniform highp float uCapaTipo[8];
      uniform highp float uRuptura;
      ${GLSL_CAPA}
    ` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        {
          highp float pw[8];
          pw[0] = vPa.x; pw[1] = vPa.y; pw[2] = vPa.z; pw[3] = vPa.w;
          pw[4] = vPb.x; pw[5] = vPb.y; pw[6] = vPb.z; pw[7] = vPb.w;
          vec3 acc = vec3(0.0); float tot = 0.0;
          vec2 cdx = dFdx(vUvCam), cdy = dFdy(vUvCam);
          for (int i = 0; i < 8; i++) { if (pw[i] > 0.01) { acc += muestraCapa(uCapaTipo[i], vUvCam, cdx, cdy, uRuptura) * pw[i]; tot += pw[i]; } }
          diffuseColor.rgb *= tot > 0.0 ? acc / tot : vec3(0.5);
          diffuseColor.a *= vExtra.z;
        }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86), clamp(vExtra.y, 0.0, 1.0));');
  };
  m.customProgramCacheKey = () => 'camino-capas-4';
  return m;
}
export const escalaCamino = tipo => (CAPA_CAMINO[tipo] || CAPA_CAMINO.tierra)[1];
export const capaCamino = tipo => (CAPA_CAMINO[tipo] || CAPA_CAMINO.tierra)[0];

// UV en metros para formas básicas (proyección según la normal de cada cara): la textura no se estira con el tamaño
// También genera uv2 para que aoMap funcione en Three.js.
export function uvEnMetros(geo, metros) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  if (!p || !n) return geo;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let a, b;
    if (ay >= ax && ay >= az) { a = p.getX(i); b = p.getZ(i); } else if (ax >= az) { a = p.getZ(i); b = p.getY(i); } else { a = p.getX(i); b = p.getY(i); }
    uv[i * 2] = a / metros; uv[i * 2 + 1] = b / metros;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uv), 2));
  return geo;
}
