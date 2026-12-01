// Motor de los 5 pilares del fotorrealismo compartido por el Editor, el Visor, el Creador de Pueblos
// y cualquier juego que cargue Escena3D + escenario-core.js.
// Cada pilar puede activarse o desactivarse por separado, o alternar en bloque (Sin Realismo vs Fotorrealista).
import * as THREE from 'three';

export const PILARES_DEFECTO = Object.freeze({
  ibl: true,              // 1. Iluminación Global (IBL PMREM + sol rasante + Hemisphere + rebote cálido)
  pbr: true,              // 2. Materiales PBR reales (Poly Haven 2K + caché IndexedDB + respaldo Canvas + uv2/aoMap)
  geometria: true,        // 3. Geometría orgánica / biselada (ExtrudeGeometry + InstancedMesh + sombras de contacto AO)
  atmosfera: true,        // 4. Atmósfera y escala física (FogExp2 acoplada al horizonte + bruma y haces volumétricos de fondo)
  post: true,             // 5. Cámara y postprocesado (ACESFilmic + SRGB + PCFSoftShadowMap + EffectComposer)
  csm: true,              // Sombras en cascada (3 cascadas con texel-snapping para mundos de 1–8 km)
  bloom: true,            // Bloom sutil en EffectComposer (farolas, agua, atardeceres)
  ssao: false,            // Oclusión ambiental en pantalla (SSAO; activo en perfil Cinematográfico)
  perfil: 'equilibrado',  // 'movil' | 'equilibrado' | 'cinematografico'
  packPbr: 'auto',        // 'auto' (según bioma) | 'templado' | 'mediterraneo' | 'desierto' | 'nevado' | 'volcanico' | 'otono'
  autoFps: false          // Ajuste automático de perfil según FPS reales del dispositivo
});

export const PERFILES_RENDIMIENTO = Object.freeze({
  movil: {
    id: 'movil', nombre: 'Móvil (rendimiento)',
    pixelRatioMax: 1.25, csm: false, cascadas: 1, mapaSombra: 1024,
    bloom: false, ssao: false, vignette: false
  },
  equilibrado: {
    id: 'equilibrado', nombre: 'Equilibrado (60 FPS)',
    pixelRatioMax: 1.6, csm: true, cascadas: 3, mapaSombra: 2048,
    bloom: true, ssao: false, vignette: true
  },
  cinematografico: {
    id: 'cinematografico', nombre: 'Cinematográfico (máximo)',
    pixelRatioMax: 2.0, csm: true, cascadas: 3, mapaSombra: 2048,
    bloom: true, ssao: true, vignette: true
  }
});

export const PILARES_META = [
  { id: 'ibl', nombre: '1. Iluminación Global (IBL + Rebotes)', corto: 'IBL + Rebotes', desc: 'Mapa PMREM del cielo, sol lateral-frontal rasante, HemisphereLight y luz de rebote cálida.' },
  { id: 'pbr', nombre: '2. Materiales PBR 2K (Poly Haven)', corto: 'PBR 2K', desc: 'Mapas Diffuse, nor_gl, Rough y AO desde Poly Haven 2K (con caché IndexedDB y respaldo Canvas) + terreno triplanar.' },
  { id: 'geometria', nombre: '3. Geometría orgánica y biseles', corto: 'Geometría / AO', desc: 'InstancedMesh variado, aristas biseladas (ExtrudeGeometry), ruptura de patrones y sombras de contacto AO.' },
  { id: 'atmosfera', nombre: '4. Atmósfera y escala física', corto: 'Atmósfera', desc: 'Perspectiva aérea FogExp2 acoplada al horizonte y capas suaves de bruma/haces volumétricos al fondo.' },
  { id: 'post', nombre: '5. Cámara y postprocesado', corto: 'Postprocesado', desc: 'ACESFilmicToneMapping, sRGB, sombras CSM/PCFSoft (2048 px), Bloom, SSAO y color grading.' }
];

export function normalizarPilares(cfg) {
  if (typeof cfg === 'boolean') {
    return Object.assign({}, PILARES_DEFECTO, {
      ibl: cfg, pbr: cfg, geometria: cfg, atmosfera: cfg, post: cfg,
      csm: cfg, bloom: cfg, ssao: false
    });
  }
  const src = cfg && typeof cfg === 'object' ? cfg : {};
  const perfil = PERFILES_RENDIMIENTO[src.perfil] ? src.perfil : PILARES_DEFECTO.perfil;
  return {
    ibl: src.ibl !== false,
    pbr: src.pbr !== false,
    geometria: src.geometria !== false,
    atmosfera: src.atmosfera !== false,
    post: src.post !== false,
    csm: src.csm !== undefined ? !!src.csm : true,
    bloom: src.bloom !== undefined ? !!src.bloom : true,
    ssao: src.ssao !== undefined ? !!src.ssao : false,
    perfil,
    packPbr: typeof src.packPbr === 'string' && src.packPbr ? src.packPbr : 'auto',
    autoFps: !!src.autoFps
  };
}

export function esTodoFotorrealista(p) {
  return !!(p && p.ibl && p.pbr && p.geometria && p.atmosfera && p.post);
}

export function esSinRealismo(p) {
  return !!(p && !p.ibl && !p.pbr && !p.geometria && !p.atmosfera && !p.post);
}

// ---------------------------------------------------------------------------
// PILAR 1: Iluminación Global (IBL PMREM procedural + rebote cálido + sol rasante)
// ---------------------------------------------------------------------------
export function crearPMREMProcedural(renderer, opts) {
  opts = opts || {};
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const escena = new THREE.Scene();
  const cCielo = new THREE.Color(opts.colorCielo || '#6cb4ee');
  const cHoriz = new THREE.Color(opts.colorHorizonte || '#d8e6f2');
  const cSuelo = new THREE.Color(opts.colorSuelo || '#6b5b47');
  const cSol = new THREE.Color(opts.colorSol || '#fff1d0');
  const dirSol = (opts.dirSol ? opts.dirSol.clone() : new THREE.Vector3(0.65, 0.45, 0.55)).normalize();

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uCielo: { value: cCielo },
      uHoriz: { value: cHoriz },
      uSuelo: { value: cSuelo },
      uSol: { value: cSol },
      uDirSol: { value: dirSol }
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCielo, uHoriz, uSuelo, uSol, uDirSol;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = d.y >= 0.0
          ? mix(uHoriz, uCielo, pow(clamp(d.y, 0.0, 1.0), 0.55))
          : mix(uHoriz, uSuelo, pow(clamp(-d.y, 0.0, 1.0), 0.45));
        float s = max(dot(d, normalize(uDirSol)), 0.0);
        col += uSol * (pow(s, 14.0) * 0.45 + pow(s, 180.0) * 2.4);
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  const domo = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), mat);
  escena.add(domo);

  let rtViejo = null;
  return {
    actualizar(params) {
      if (params) {
        if (params.colorCielo) mat.uniforms.uCielo.value.set(params.colorCielo);
        if (params.colorHorizonte) mat.uniforms.uHoriz.value.set(params.colorHorizonte);
        if (params.colorSuelo) mat.uniforms.uSuelo.value.set(params.colorSuelo);
        if (params.colorSol) mat.uniforms.uSol.value.set(params.colorSol);
        if (params.dirSol) mat.uniforms.uDirSol.value.copy(params.dirSol).normalize();
      }
      const rt = pmrem.fromScene(escena, 0.02);
      if (rtViejo) rtViejo.dispose();
      rtViejo = rt;
      return rt.texture;
    },
    dispose() {
      if (rtViejo) rtViejo.dispose();
      domo.geometry.dispose();
      mat.dispose();
      pmrem.dispose();
    }
  };
}

export function crearLuzRebote() {
  const rebote = new THREE.DirectionalLight('#ffbe82', 0.55);
  rebote.castShadow = false;
  rebote.name = 'luz-rebote-calida';
  return rebote;
}

// Garantiza un ángulo solar lateral-frontal rasante para esculpir relieve y volumen (nunca cenital plano ni puro contraluz)
export function direccionSolRasante(dirOriginal, activo) {
  const d = dirOriginal.clone().normalize();
  if (!activo) return d;
  // Si el sol está demasiado cenital (> 54°) lo bajamos suavemente a un ángulo rasante (~34°–46°)
  const elev = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
  const azim = Math.atan2(d.x, d.z);
  const elevObj = elev > 0.12 ? THREE.MathUtils.clamp(elev * 0.68, 0.38, 0.72) : elev;
  // Desplazamos ligeramente el acimut hacia un lateral-frontal (+38°) para evitar contraluz puro en la cámara inicial
  const azimObj = azim + 0.35;
  return new THREE.Vector3(
    Math.cos(elevObj) * Math.sin(azimObj),
    Math.sin(elevObj),
    Math.cos(elevObj) * Math.cos(azimObj)
  ).normalize();
}

export function actualizarLuzRebote(luzRebote, dirSol, foco, radio, dia, ocaso, activo) {
  if (!luzRebote) return;
  if (!activo) {
    luzRebote.intensity = 0;
    return;
  }
  const d = dirSol || new THREE.Vector3(0.5, 0.6, 0.5);
  const r = radio || 200;
  // Dirección opuesta horizontalmente y baja (luz cálida rebotada desde el suelo y fachadas)
  const dirOp = new THREE.Vector3(-d.x, 0.28, -d.z).normalize();
  if (foco) {
    luzRebote.position.copy(foco).addScaledVector(dirOp, r * 2);
    if (luzRebote.target) luzRebote.target.position.copy(foco);
  } else {
    luzRebote.position.copy(dirOp).multiplyScalar(140);
  }
  const cDia = new THREE.Color('#ffbe82');
  const cOcaso = new THREE.Color('#ff8c50');
  const cNoche = new THREE.Color('#354a75');
  luzRebote.color.copy(cDia).lerp(cOcaso, ocaso || 0).lerp(cNoche, 1 - (dia == null ? 1 : dia));
  luzRebote.intensity = (0.08 + 0.56 * (dia == null ? 1 : dia)) * (1 + (ocaso || 0) * 0.35);
}

// ---------------------------------------------------------------------------
// MEJORA 1: Sombras en Cascada (CSM de 3 bandas con texel-snapping)
// Compatible con todos los materiales custom (terreno, agua, pradera, árboles, GLB) sin doble iluminación.
// Las 3 luces direccionales comparten dirección y color y reparten la intensidad solar (0.55 + 0.30 + 0.15 = 1.0),
// de modo que cerca del jugador se obtiene nitidez milimétrica (~2 cm/texel) y cobertura suave hasta 500+ m.
// ---------------------------------------------------------------------------
const _csmFwd = new THREE.Vector3();
const _csmCentro = new THREE.Vector3();
const _csmRight = new THREE.Vector3();
const _csmUp = new THREE.Vector3();
const _csmWorldUp = new THREE.Vector3(0, 1, 0);

export class SistemaSombrasCascada {
  constructor(scene, solPrincipal, opts) {
    this.scene = scene;
    this.sol0 = solPrincipal; // Cascada 0 (cercana de máxima precisión)
    this.o = Object.assign({ activo: true, calidad: 'media' }, opts || {});
    this.pesos = [0.64, 0.24, 0.12];
    this.radiosBase = [42, 148, 460];

    const crearSecundaria = (nombre, res, normalBias) => {
      const l = new THREE.DirectionalLight('#fff4e0', 0);
      l.name = nombre;
      l.castShadow = false;
      l.shadow.mapSize.set(res, res);
      l.shadow.bias = -0.0004;
      l.shadow.normalBias = normalBias;
      l.shadow.radius = 2.2;
      scene.add(l, l.target);
      return l;
    };
    this.sol1 = crearSecundaria('csm-cascada-media', 1024, 0.55);
    this.sol2 = crearSecundaria('csm-cascada-lejana', 1024, 1.15);
    this.luces = [this.sol0, this.sol1, this.sol2];
    this._intensidadTotal = solPrincipal.intensity || 2.4;
    this._color = solPrincipal.color.clone();
    this._activo = !!this.o.activo;
    this._sombrasPermitidas = true;
  }

  configurar({ activo, sombras, perfil, calidad }) {
    if (activo !== undefined) this._activo = !!activo;
    if (sombras !== undefined) this._sombrasPermitidas = !!sombras;
    if (calidad !== undefined) this.o.calidad = calidad;
    const p = PERFILES_RENDIMIENTO[perfil] || PERFILES_RENDIMIENTO.equilibrado;
    const usarCsm = this._activo && this._sombrasPermitidas && p.csm && this.o.calidad !== 'baja';

    const res0 = !this._sombrasPermitidas ? 512 : (this.o.calidad === 'alta' ? 4096 : p.mapaSombra);
    const res1 = perfil === 'cinematografico' ? 2048 : 1024;
    const res2 = 1024;
    const resList = [res0, res1, res2];

    for (let i = 0; i < 3; i++) {
      const l = this.luces[i];
      const cast = i === 0 ? this._sombrasPermitidas : usarCsm;
      l.castShadow = cast;
      const sm = resList[i];
      if (l.shadow && (l.shadow.mapSize.width !== sm || l.shadow.mapSize.height !== sm)) {
        l.shadow.mapSize.set(sm, sm);
        if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
      }
    }
    this.aplicarLuz(this._color, this._intensidadTotal);
  }

  aplicarLuz(color, intensidadTotal) {
    if (color) this._color.copy(color);
    if (intensidadTotal != null) this._intensidadTotal = intensidadTotal;
    const usarCsm = this.sol1.castShadow && this.sol2.castShadow;
    if (usarCsm) {
      for (let i = 0; i < 3; i++) {
        this.luces[i].color.copy(this._color);
        this.luces[i].intensity = this._intensidadTotal * this.pesos[i];
      }
    } else {
      this.sol0.color.copy(this._color);
      this.sol0.intensity = this._intensidadTotal;
      this.sol1.intensity = 0;
      this.sol2.intensity = 0;
    }
  }

  _ajustarFrustum(luz, dirSol, centro, radio, normalBias) {
    // Texel-snapping en el plano ortogonal a la luz para eliminar temblor/shimmering al mover la cámara
    const d = dirSol;
    _csmRight.crossVectors(_csmWorldUp, d);
    if (_csmRight.lengthSq() < 1e-4) _csmRight.set(1, 0, 0);
    else _csmRight.normalize();
    _csmUp.crossVectors(d, _csmRight).normalize();

    const mapW = Math.max(256, luz.shadow.mapSize.width || 1024);
    const texel = (radio * 2) / mapW;
    const rx = Math.floor(centro.dot(_csmRight) / texel) * texel;
    const ry = Math.floor(centro.dot(_csmUp) / texel) * texel;
    const rz = centro.dot(d);
    _csmCentro.copy(_csmRight).multiplyScalar(rx).addScaledVector(_csmUp, ry).addScaledVector(d, rz);

    const dist = Math.max(radio * 2.8, 160);
    luz.target.position.copy(_csmCentro);
    luz.position.copy(_csmCentro).addScaledVector(d, dist);
    luz.target.updateMatrixWorld();

    const c = luz.shadow.camera;
    c.left = -radio; c.right = radio; c.top = radio; c.bottom = -radio;
    c.near = 1; c.far = dist + radio * 3.2;
    c.updateProjectionMatrix();
    luz.shadow.normalBias = normalBias;
  }

  actualizar(camara, dirSol, foco, radioSimple, tamMundo) {
    if (!dirSol) return;
    const usarCsm = this.sol1.castShadow && this.sol2.castShadow;
    if (!usarCsm) {
      const r = radioSimple || 200;
      this._ajustarFrustum(this.sol0, dirSol, foco || _csmCentro.set(0, 0, 0), r, 0.22);
      return;
    }
    const escalaMundo = THREE.MathUtils.clamp((tamMundo || 1024) / 1024, 0.65, 2.2);
    const base = camara ? camara.position : (foco || _csmCentro.set(0, 0, 0));
    if (camara) {
      camara.getWorldDirection(_csmFwd);
      _csmFwd.y = 0;
      if (_csmFwd.lengthSq() < 1e-4) _csmFwd.set(0, 0, -1);
      else _csmFwd.normalize();
    } else {
      _csmFwd.set(0, 0, 0);
    }
    const alturaCam = camara && foco ? Math.max(0, camara.position.y - foco.y) : 15;
    const factorAltura = THREE.MathUtils.clamp(1 + alturaCam / 220, 1, 2.4);

    const r0 = Math.min(110, this.radiosBase[0] * factorAltura);
    const r1 = Math.min(320, this.radiosBase[1] * Math.sqrt(escalaMundo) * Math.min(1.6, factorAltura));
    const r2 = Math.min(900, this.radiosBase[2] * escalaMundo);

    const c0 = new THREE.Vector3().copy(base).addScaledVector(_csmFwd, r0 * 0.58);
    if (foco) c0.y = foco.y;
    const c1 = new THREE.Vector3().copy(base).addScaledVector(_csmFwd, r1 * 0.55);
    if (foco) c1.y = foco.y;
    const c2 = new THREE.Vector3().copy(foco || base).lerp(base, 0.35).addScaledVector(_csmFwd, r2 * 0.35);

    this._ajustarFrustum(this.sol0, dirSol, c0, r0, 0.06);
    this._ajustarFrustum(this.sol1, dirSol, c1, r1, 0.44);
    this._ajustarFrustum(this.sol2, dirSol, c2, r2, 1.15);
  }
}

// ---------------------------------------------------------------------------
// MEJORA 5: Monitor automático de FPS (auto-ajuste de perfil de rendimiento)
// ---------------------------------------------------------------------------
export class MonitorFPS {
  constructor(alAjustar) {
    this.alAjustar = alAjustar;
    this._frames = 0;
    this._tiempo = 0;
    this._fps = 60;
    this._cooldown = 4; // segundos de margen al arrancar antes de bajar perfil
  }
  get fps() { return this._fps; }
  actualizar(dt, perfilActual, autoActivo) {
    this._frames++;
    this._tiempo += dt;
    if (this._cooldown > 0) this._cooldown -= dt;
    if (this._tiempo < 1.5) return;
    this._fps = Math.round(this._frames / this._tiempo);
    this._frames = 0;
    this._tiempo = 0;
    if (!autoActivo || this._cooldown > 0 || !this.alAjustar) return;
    if (this._fps < 28) {
      const sig = perfilActual === 'cinematografico' ? 'equilibrado' : perfilActual === 'equilibrado' ? 'movil' : null;
      if (sig) { this._cooldown = 8; this.alAjustar(sig, this._fps); }
    } else if (this._fps > 55 && perfilActual === 'movil') {
      this._cooldown = 10;
      this.alAjustar('equilibrado', this._fps);
    }
  }
}

// ---------------------------------------------------------------------------
// PILAR 2 + MEJORA 4: Materiales PBR reales (Poly Haven 2K + caché IndexedDB + packs por bioma + respaldo Canvas + uv2)
// ---------------------------------------------------------------------------
export const SETS_PBR_BIOMA = {
  templado: {
    nombre: 'Templado / Bosque',
    piedra: 'rock_wall_04', madera: 'wood_planks', roca: 'rock_08',
    suelo: 'aerial_grass_rock', tejado: 'clay_roof_tiles_02', ladrillo: 'red_brick'
  },
  mediterraneo: {
    nombre: 'Mediterráneo / Andaluz',
    piedra: 'stone_wall', madera: 'weathered_brown_planks', roca: 'limestone_rock',
    suelo: 'dry_ground_01', tejado: 'roof_slates_02', ladrillo: 'plastered_wall'
  },
  desierto: {
    nombre: 'Desierto / Cañón',
    piedra: 'sandstone_blocks_05', madera: 'bark_brown_02', roca: 'rock_boulder_dry',
    suelo: 'sand_01', tejado: 'clay_roof_tiles_02', ladrillo: 'mud_cracked_dry_03'
  },
  nevado: {
    nombre: 'Nevado / Alpino',
    piedra: 'cobblestone_05', madera: 'dark_wood', roca: 'rock_07',
    suelo: 'snow_02', tejado: 'roof_slates_02', ladrillo: 'grey_stone_path'
  },
  otono: {
    nombre: 'Otoño / Robledal',
    piedra: 'mossy_cobblestone', madera: 'wood_planks', roca: 'mossy_rock',
    suelo: 'forest_leaves_02', tejado: 'clay_roof_tiles_02', ladrillo: 'red_brick'
  },
  volcanico: {
    nombre: 'Volcánico / Basalto',
    piedra: 'dark_brick_wall', madera: 'burned_wood', roca: 'volcanic_rock',
    suelo: 'gravel_ground_01', tejado: 'roof_slates_02', ladrillo: 'dark_brick_wall'
  }
};

export const BIOMAS_PBR = [
  ['auto', 'Automático (según bioma)'],
  ...Object.entries(SETS_PBR_BIOMA).map(([k, v]) => [k, v.nombre])
];

export const POLYHAVEN_IDS = Object.assign({}, SETS_PBR_BIOMA.templado);
let packPBRActual = 'templado';

export function categoriaDeTextura(id) {
  if (!id || typeof id !== 'string') return 'piedra';
  if (id.startsWith('madera')) return 'madera';
  if (id.startsWith('tejados')) return 'tejado';
  if (id.startsWith('suelo') || id.startsWith('msuelo') || id.startsWith('hierba')) return 'suelo';
  if (id.startsWith('mpared') || id.startsWith('mmuro')) return 'ladrillo';
  return 'piedra';
}

export function asegurarUV2(geo) {
  if (!geo || !geo.attributes || !geo.attributes.uv) return geo;
  if (!geo.attributes.uv2) {
    geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(geo.attributes.uv.array), 2));
  }
  return geo;
}

// Ruido hash/fBm periódico para respaldo procedural en Canvas (sin costuras al repetir)
function hash2(ix, iy, sem) {
  const s = Math.sin(ix * 127.1 + iy * 311.7 + sem * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}
function ruidoPer(x, y, per, sem) {
  const gx = ((x % per) + per) % per, gy = ((y % per) + per) % per;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const ix1 = (ix + 1) % per, iy1 = (iy + 1) % per;
  const a = hash2(ix, iy, sem), b = hash2(ix1, iy, sem);
  const c = hash2(ix, iy1, sem), d = hash2(ix1, iy1, sem);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}
function fbmPer(u, v, freq, oct, sem) {
  let sum = 0, amp = 0.5, norm = 0, f = freq;
  for (let o = 0; o < oct; o++) {
    sum += ruidoPer(u * f, v * f, f, sem + o * 13.7) * amp;
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

// Genera mapas PBR completos (Diffuse, nor_gl, Rough, AO) en Canvas como respaldo instantáneo y offline
export function generarPBRProcedural(categoria, tam) {
  tam = tam || 256;
  const N = tam * tam;
  const altura = new Float32Array(N);
  const cDiff = document.createElement('canvas'); cDiff.width = cDiff.height = tam;
  const cNorm = document.createElement('canvas'); cNorm.width = cNorm.height = tam;
  const cRough = document.createElement('canvas'); cRough.width = cRough.height = tam;
  const cAO = document.createElement('canvas'); cAO.width = cAO.height = tam;

  const ctxD = cDiff.getContext('2d'), imD = ctxD.createImageData(tam, tam);
  const ctxN = cNorm.getContext('2d'), imN = ctxN.createImageData(tam, tam);
  const ctxR = cRough.getContext('2d'), imR = ctxR.createImageData(tam, tam);
  const ctxA = cAO.getContext('2d'), imA = ctxA.createImageData(tam, tam);

  const pal = {
    piedra: { base: [134, 128, 118], oscuro: [76, 72, 66], sem: 11, fuerza: 4.5, rMin: 0.72, rMax: 0.96 },
    roca: { base: [118, 114, 108], oscuro: [60, 58, 55], sem: 23, fuerza: 5.2, rMin: 0.75, rMax: 0.98 },
    madera: { base: [152, 114, 78], oscuro: [88, 62, 38], sem: 37, fuerza: 3.4, rMin: 0.62, rMax: 0.9 },
    suelo: { base: [116, 104, 80], oscuro: [68, 62, 46], sem: 51, fuerza: 3.8, rMin: 0.8, rMax: 0.98 },
    tejado: { base: [164, 92, 62], oscuro: [96, 52, 36], sem: 67, fuerza: 4.6, rMin: 0.68, rMax: 0.92 },
    ladrillo: { base: [158, 98, 76], oscuro: [108, 98, 86], sem: 83, fuerza: 4.2, rMin: 0.74, rMax: 0.95 }
  }[categoria] || { base: [130, 126, 120], oscuro: [74, 70, 66], sem: 11, fuerza: 4.2, rMin: 0.75, rMax: 0.95 };

  for (let y = 0; y < tam; y++) {
    const v = y / tam;
    for (let x = 0; x < tam; x++) {
      const u = x / tam;
      const k = y * tam + x;
      let h = fbmPer(u, v, 8, 4, pal.sem);
      let junta = 0;

      if (categoria === 'madera') {
        const tablas = 6;
        const tf = (v * tablas) % 1;
        const borde = Math.min(tf, 1 - tf);
        junta = borde < 0.045 ? 1 - borde / 0.045 : 0;
        const veta = fbmPer(u, v * 4, 4, 4, pal.sem + 5);
        h = (0.55 * Math.sin((v * 24 + veta * 3.5) * Math.PI * 2) * 0.22 + 0.55 + (veta - 0.5) * 0.45) * (1 - junta * 0.65);
      } else if (categoria === 'ladrillo' || categoria === 'piedra' || categoria === 'tejado') {
        const filas = categoria === 'tejado' ? 8 : categoria === 'ladrillo' ? 8 : 5;
        const cols = categoria === 'tejado' ? 6 : 4;
        const fi = Math.floor(v * filas);
        const off = (fi % 2) * 0.5;
        const fu = ((u * cols + off) % 1 + 1) % 1;
        const fv = (v * filas) % 1;
        const distBorde = Math.min(fu, 1 - fu, fv, 1 - fv);
        const grosor = categoria === 'piedra' ? 0.065 : 0.05;
        junta = distBorde < grosor ? 1 - distBorde / grosor : 0;
        const micro = fbmPer(u, v, 16, 3, pal.sem + 9);
        const bloqueVar = hash2(Math.floor(u * cols + off) % cols, fi, pal.sem + 2) * 0.24;
        if (categoria === 'tejado') {
          const arco = Math.sin(fu * Math.PI);
          h = (0.35 + arco * 0.45 + micro * 0.2) * (1 - junta * 0.55);
        } else {
          h = (0.48 + bloqueVar + (h - 0.5) * 0.35 + (micro - 0.5) * 0.25) * (1 - junta * 0.72);
        }
      } else if (categoria === 'roca') {
        const grieta = Math.abs(fbmPer(u, v, 6, 4, pal.sem + 17) - 0.5) * 2;
        const estrato = Math.sin((v * 5 + h * 1.4) * Math.PI * 2) * 0.14;
        h = THREE.MathUtils.clamp(h * 0.6 + Math.pow(grieta, 0.55) * 0.42 + estrato, 0, 1);
      } else {
        // suelo orgánico con guijarros
        const micro = fbmPer(u, v, 16, 3, pal.sem + 3);
        h = THREE.MathUtils.clamp(h * 0.62 + micro * 0.38, 0, 1);
      }

      altura[k] = THREE.MathUtils.clamp(h, 0, 1);
      const tCol = THREE.MathUtils.clamp(h * 1.1 - junta * 0.45, 0, 1);
      const r = pal.oscuro[0] + (pal.base[0] - pal.oscuro[0]) * tCol;
      const g = pal.oscuro[1] + (pal.base[1] - pal.oscuro[1]) * tCol;
      const b = pal.oscuro[2] + (pal.base[2] - pal.oscuro[2]) * tCol;
      const o = k * 4;
      imD.data[o] = r; imD.data[o + 1] = g; imD.data[o + 2] = b; imD.data[o + 3] = 255;

      const rough = Math.round(THREE.MathUtils.lerp(pal.rMax, pal.rMin, tCol) * 255);
      imR.data[o] = imR.data[o + 1] = imR.data[o + 2] = rough; imR.data[o + 3] = 255;

      const ao = Math.round(THREE.MathUtils.clamp(0.28 + h * 0.72 - junta * 0.38, 0.12, 1) * 255);
      imA.data[o] = imA.data[o + 1] = imA.data[o + 2] = ao; imA.data[o + 3] = 255;
    }
  }

  // Mapa de normales OpenGL (nor_gl) mediante filtro de Sobel periódico
  const hAt = (x, y) => altura[((y + tam) % tam) * tam + ((x + tam) % tam)];
  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      const tl = hAt(x - 1, y - 1), t = hAt(x, y - 1), tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y), r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1), b = hAt(x, y + 1), br = hAt(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dx * pal.fuerza, ny = dy * pal.fuerza, nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const o = (y * tam + x) * 4;
      imN.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      imN.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      imN.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      imN.data[o + 3] = 255;
    }
  }

  ctxD.putImageData(imD, 0, 0);
  ctxN.putImageData(imN, 0, 0);
  ctxR.putImageData(imR, 0, 0);
  ctxA.putImageData(imA, 0, 0);

  const prep = (cv, srgb) => {
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    map: prep(cDiff, true),
    normalMap: prep(cNorm, false),
    roughnessMap: prep(cRough, false),
    aoMap: prep(cAO, false),
    origen: 'procedural'
  };
}

const cachePBR = new Map();
const materialesPBRRegistrados = new Set();
const cargadorTex = new THREE.TextureLoader();
cargadorTex.setCrossOrigin('anonymous');

// --- Caché persistente IndexedDB para mapas Poly Haven 2K (sin redescargar en recargas) ---
const IDB_NOMBRE = 'escenarios-pbr-polyhaven';
const IDB_STORE = 'mapas';
let _idbProm = null;
let _idbHits = 0;

function abrirCacheIDB() {
  if (_idbProm) return _idbProm;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  _idbProm = new Promise(ok => {
    try {
      const req = indexedDB.open(IDB_NOMBRE, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(null);
    } catch (e) { ok(null); }
  });
  return _idbProm;
}

async function leerBlobIDB(clave) {
  const db = await abrirCacheIDB();
  if (!db) return null;
  return new Promise(ok => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(clave);
      req.onsuccess = () => ok(req.result || null);
      req.onerror = () => ok(null);
    } catch (e) { ok(null); }
  });
}

async function guardarBlobIDB(clave, blob) {
  const db = await abrirCacheIDB();
  if (!db || !blob) return;
  return new Promise(ok => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, clave);
      tx.oncomplete = () => ok(true);
      tx.onerror = () => ok(false);
    } catch (e) { ok(false); }
  });
}

export async function limpiarCachePolyHaven() {
  const db = await abrirCacheIDB();
  _idbHits = 0;
  if (!db) return false;
  return new Promise(ok => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => ok(true);
      tx.onerror = () => ok(false);
    } catch (e) { ok(false); }
  });
}

function texturaDesdeBlob(blob, srgb) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(blob);
    cargadorTex.load(url, t => {
      URL.revokeObjectURL(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      ok(t);
    }, undefined, err => { URL.revokeObjectURL(url); mal(err); });
  });
}

function elegirUrlPolyHaven(bloque) {
  if (!bloque || typeof bloque !== 'object') return null;
  for (const res of ['2k', '1k']) {
    const r = bloque[res];
    if (!r) continue;
    for (const ext of ['jpg', 'png']) {
      if (r[ext] && r[ext].url) return r[ext].url;
    }
  }
  return null;
}

async function cargarTexConCache(claveIDB, url, srgb) {
  const cached = await leerBlobIDB(claveIDB);
  if (cached) {
    try {
      const t = await texturaDesdeBlob(cached, srgb);
      _idbHits++;
      return { tex: t, desdeIDB: true };
    } catch (e) { /* seguir a red */ }
  }
  if (!url || typeof fetch !== 'function') return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 11000) : null;
  try {
    const resp = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const blob = await resp.blob();
    guardarBlobIDB(claveIDB, blob);
    const t = await texturaDesdeBlob(blob, srgb);
    return { tex: t, desdeIDB: false };
  } catch (e) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function idPolyHavenPara(categoria, pack) {
  const set = SETS_PBR_BIOMA[pack] || SETS_PBR_BIOMA.templado;
  return set[categoria] || SETS_PBR_BIOMA.templado[categoria] || 'rock_wall_04';
}

// Carga un set PBR 2K desde caché IndexedDB o Poly Haven (https://api.polyhaven.com/files/{id}) con respaldo Canvas inmediato
export function cargarSetPBR(categoria, alActualizar, packForzado) {
  const cat = SETS_PBR_BIOMA.templado[categoria] ? categoria : 'piedra';
  const pack = SETS_PBR_BIOMA[packForzado] ? packForzado : packPBRActual;
  const phId = idPolyHavenPara(cat, pack);
  const clave = pack + ':' + cat + ':' + phId;
  let entry = cachePBR.get(clave);
  if (!entry) {
    const proc = generarPBRProcedural(cat, 256);
    entry = {
      clave,
      pack,
      categoria: cat,
      id: phId,
      map: proc.map,
      normalMap: proc.normalMap,
      roughnessMap: proc.roughnessMap,
      aoMap: proc.aoMap,
      origen: 'procedural',
      estado: 'cargando',
      suscriptores: new Set()
    };
    cachePBR.set(clave, entry);

    (async () => {
      // 1) Intento instantáneo desde caché IndexedDB (cero peticiones de red si ya se descargó)
      const [cD, cN, cR, cA] = await Promise.all([
        leerBlobIDB(phId + ':diff').then(b => b ? texturaDesdeBlob(b, true).catch(() => null) : null),
        leerBlobIDB(phId + ':nor').then(b => b ? texturaDesdeBlob(b, false).catch(() => null) : null),
        leerBlobIDB(phId + ':rough').then(b => b ? texturaDesdeBlob(b, false).catch(() => null) : null),
        leerBlobIDB(phId + ':ao').then(b => b ? texturaDesdeBlob(b, false).catch(() => null) : null)
      ]);
      if (cD || cN || cR || cA) {
        _idbHits++;
        if (cD) entry.map = cD;
        if (cN) entry.normalMap = cN;
        if (cR) entry.roughnessMap = cR;
        if (cA) entry.aoMap = cA;
        entry.origen = 'polyhaven-idb';
        entry.estado = 'polyhaven-idb';
        for (const fn of entry.suscriptores) { try { fn(entry); } catch (e) { /* nada */ } }
        return;
      }

      // 2) Descarga desde API pública Poly Haven 2K (Diffuse, nor_gl, Rough, AO) y guarda en IndexedDB
      if (typeof fetch !== 'function') { entry.estado = 'procedural'; return; }
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 9500) : null;
      try {
        const r = await fetch('https://api.polyhaven.com/files/' + encodeURIComponent(entry.id), ctrl ? { signal: ctrl.signal } : undefined);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const json = await r.json();
        const uDiff = elegirUrlPolyHaven(json.Diffuse || json.diff);
        const uNorm = elegirUrlPolyHaven(json.nor_gl || json.Normal);
        const uRough = elegirUrlPolyHaven(json.Rough || json.rough);
        const uAO = elegirUrlPolyHaven(json.AO || json.ao);
        const [rD, rN, rR, rA] = await Promise.all([
          uDiff ? cargarTexConCache(phId + ':diff', uDiff, true) : null,
          uNorm ? cargarTexConCache(phId + ':nor', uNorm, false) : null,
          uRough ? cargarTexConCache(phId + ':rough', uRough, false) : null,
          uAO ? cargarTexConCache(phId + ':ao', uAO, false) : null
        ]);
        if ((rD && rD.tex) || (rN && rN.tex) || (rR && rR.tex) || (rA && rA.tex)) {
          if (rD && rD.tex) entry.map = rD.tex;
          if (rN && rN.tex) entry.normalMap = rN.tex;
          if (rR && rR.tex) entry.roughnessMap = rR.tex;
          if (rA && rA.tex) entry.aoMap = rA.tex;
          entry.origen = 'polyhaven';
          entry.estado = 'polyhaven';
          for (const fn of entry.suscriptores) { try { fn(entry); } catch (e) { /* nada */ } }
        } else {
          entry.estado = 'procedural';
        }
      } catch (e) {
        entry.estado = 'procedural';
      } finally {
        if (timer) clearTimeout(timer);
      }
    })();
  }
  if (alActualizar) entry.suscriptores.add(alActualizar);
  return entry;
}

// Cambia el pack PBR de Poly Haven 2K (p. ej. según bioma) y actualiza todos los materiales vinculados en caliente
export function setPackPBR(pack, biomaEscenario) {
  const resuelto = (pack && pack !== 'auto' && SETS_PBR_BIOMA[pack])
    ? pack
    : (SETS_PBR_BIOMA[biomaEscenario] ? biomaEscenario : 'templado');
  if (resuelto === packPBRActual) return resuelto;
  packPBRActual = resuelto;
  Object.assign(POLYHAVEN_IDS, SETS_PBR_BIOMA[resuelto]);
  for (const mat of materialesPBRRegistrados) {
    if (!mat || !mat.userData || !mat.userData.pbrInfo) continue;
    const cat = mat.userData.pbrInfo.categoria;
    const nuevoSet = cargarSetPBR(cat, s => {
      if (mat.userData.pbrActivo && mat.userData.pbrSet === s) mat.userData.aplicarPBR(true);
    }, resuelto);
    mat.userData.pbrSet = nuevoSet;
    if (mat.userData.pbrActivo && mat.userData.aplicarPBR) mat.userData.aplicarPBR(true);
  }
  return resuelto;
}

export function getPackPBRActual() { return packPBRActual; }

export function estadoPolyHaven() {
  let ph = 0, idb = 0, total = 0;
  for (const e of cachePBR.values()) {
    if (e.pack !== packPBRActual) continue;
    total++;
    if (e.origen === 'polyhaven') ph++;
    else if (e.origen === 'polyhaven-idb') { ph++; idb++; }
  }
  const nom = (SETS_PBR_BIOMA[packPBRActual] || SETS_PBR_BIOMA.templado).nombre;
  if (!total) return `PBR ${nom} (Poly Haven 2K / caché IDB)`;
  if (ph > 0) return `Poly Haven 2K · ${nom} (${ph}/${total}${idb ? ', ' + idb + ' en caché IDB' : ''})`;
  return `Respaldo PBR Canvas · ${nom}`;
}

// Vincula un MeshStandardMaterial al sistema PBR (mantiene su albedo si ya tenía foto local y le añade nor_gl, Rough y AO)
export function vincularMaterialPBR(mat, categoria, opts) {
  if (!mat || !mat.isMeshStandardMaterial) return mat;
  opts = opts || {};
  const cat = categoria || 'piedra';
  const conservarAlbedo = opts.conservarAlbedo !== false && !!mat.map;
  const escalaNormal = opts.escalaNormal || 1.15;
  const aoInt = opts.aoIntensity || 0.72;

  mat.userData.pbrInfo = {
    categoria: cat,
    conservarAlbedo,
    escalaNormal,
    aoInt,
    mapOriginal: mat.map || null,
    roughOriginal: mat.roughness
  };

  const aplicarSet = (set, activo) => {
    const info = mat.userData.pbrInfo;
    if (!info) return;
    if (activo) {
      if (!info.conservarAlbedo) mat.map = set.map;
      mat.normalMap = set.normalMap;
      mat.normalScale = new THREE.Vector2(info.escalaNormal, info.escalaNormal);
      mat.roughnessMap = set.roughnessMap;
      mat.aoMap = set.aoMap;
      mat.aoMapIntensity = info.aoInt;
      mat.roughness = 0.92;
    } else {
      mat.map = info.mapOriginal;
      mat.normalMap = null;
      mat.roughnessMap = null;
      mat.aoMap = null;
      mat.aoMapIntensity = 0;
      mat.roughness = info.roughOriginal != null ? info.roughOriginal : 0.9;
    }
    mat.needsUpdate = true;
  };

  const set = cargarSetPBR(cat, s => {
    if (mat.userData.pbrActivo) aplicarSet(s, true);
  });
  mat.userData.pbrSet = set;
  mat.userData.aplicarPBR = activo => {
    mat.userData.pbrActivo = !!activo;
    aplicarSet(mat.userData.pbrSet, !!activo);
  };
  mat.userData.aplicarPBR(opts.activo !== false);
  materialesPBRRegistrados.add(mat);
  return mat;
}

// ---------------------------------------------------------------------------
// PILAR 3: Geometría orgánica / biselada (ExtrudeGeometry) y sombras de contacto AO
// ---------------------------------------------------------------------------
export function crearCajaBiselada(ancho, alto, fondo, bisel, repeticion) {
  const b = Math.min(bisel == null ? 0.09 : bisel, ancho * 0.14, alto * 0.14, fondo * 0.14);
  const w = Math.max(0.05, ancho - b * 2);
  const h = Math.max(0.05, alto - b * 2);
  const d = Math.max(0.05, fondo - b * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -h / 2);
  shape.lineTo(w / 2, -h / 2);
  shape.lineTo(w / 2, h / 2);
  shape.lineTo(-w / 2, h / 2);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: b > 0.005,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 2
  });
  geo.translate(0, 0, -d / 2);
  geo.computeVertexNormals();

  // Proyección triplanar de UVs en metros + uv2 para aoMap
  const p = geo.attributes.position, n = geo.attributes.normal;
  const rep = repeticion || 1.5;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / rep;
    uv[i * 2 + 1] = v / rep;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  asegurarUV2(geo);
  return geo;
}

let matContactoAO = null;
function obtenerMatContactoAO() {
  if (matContactoAO) return matContactoAO;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
  g.addColorStop(0, 'rgba(8, 10, 14, 0.56)');
  g.addColorStop(0.55, 'rgba(8, 10, 14, 0.34)');
  g.addColorStop(0.82, 'rgba(8, 10, 14, 0.12)');
  g.addColorStop(1, 'rgba(8, 10, 14, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  matContactoAO = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });
  return matContactoAO;
}

export function crearSombraContactoAO(ancho, fondo, y) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(ancho * 1.38, fondo * 1.38).rotateX(-Math.PI / 2),
    obtenerMatContactoAO()
  );
  m.position.y = y != null ? y : 0.04;
  m.renderOrder = 1;
  m.userData.esContactoAO = true;
  return m;
}

// ---------------------------------------------------------------------------
// PILAR 4: Atmósfera y escala física (FogExp2 + bruma suave y haces volumétricos de fondo)
// ---------------------------------------------------------------------------
export function calcularDensidadFogExp2(niebla01, tamMundo) {
  const n = THREE.MathUtils.clamp(niebla01 == null ? 0.35 : niebla01, 0, 1);
  // Escala físicamente según el tamaño del escenario:
  // ~0.003–0.004 en pueblos/escenarios medios (~250–512 m) y más sutil (~0.0005–0.0022) en mundos de 1–4 km
  const tam = Math.max(180, tamMundo || 512);
  const escala = THREE.MathUtils.clamp(380 / tam, 0.22, 1.15);
  return THREE.MathUtils.lerp(0.00045, 0.0048, n) * escala;
}

export function crearAtmosferaVolumetrica(radio) {
  const R = radio || 600;
  const grupo = new THREE.Group();
  grupo.name = 'atmosfera-volumetrica';
  grupo.userData.esAtmosferaVol = true;

  const u = {
    uTiempo: { value: 0 },
    uColorHoriz: { value: new THREE.Color('#c8dced') },
    uColorSol: { value: new THREE.Color('#ffe8be') },
    uDirSol: { value: new THREE.Vector3(0.5, 0.4, 0.5).normalize() },
    uIntensidad: { value: 0.55 }
  };

  // 1) Banda de bruma atmosférica suave solo en el fondo / horizonte
  const matBruma = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vDir;
      void main() {
        vUv = uv;
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTiempo, uIntensidad;
      uniform vec3 uColorHoriz, uColorSol, uDirSol;
      varying vec2 vUv;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        // Banda suave concentrada en el tercio inferior sobre el horizonte
        float banda = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.28, 0.88, vUv.y));
        vec2 uvN = vec2(vUv.x * 10.0 + uTiempo * 0.015, vUv.y * 3.0);
        float capa1 = noise(uvN);
        float capa2 = noise(uvN * 2.3 - vec2(uTiempo * 0.025, 0.0));
        float bruma = (0.55 + 0.45 * (capa1 * 0.65 + capa2 * 0.35)) * banda;
        float haciaSol = pow(max(dot(normalize(vDir), normalize(uDirSol)), 0.0), 4.0);
        // Haces volumétricos sutiles solo hacia el cuadrante solar en el fondo
        float haz = sin(vUv.x * 62.8318 + uTiempo * 0.08) * 0.5 + 0.5;
        float haces = pow(haz, 2.2) * pow(max(dot(normalize(vDir), normalize(uDirSol)), 0.0), 6.0) * (1.0 - smoothstep(0.55, 0.98, vUv.y));
        vec3 col = mix(uColorHoriz, uColorSol, clamp(haciaSol * 0.65 + haces * 0.5, 0.0, 0.85));
        float alfa = clamp((bruma * 0.24 + haces * 0.16) * uIntensidad, 0.0, 0.36);
        gl_FragColor = vec4(col, alfa);
      }`
  });

  const cilindro = new THREE.Mesh(new THREE.CylinderGeometry(R, R, R * 0.42, 48, 1, true), matBruma);
  cilindro.position.y = R * 0.12;
  cilindro.frustumCulled = false;
  cilindro.renderOrder = -10;
  grupo.add(cilindro);

  grupo.userData.uniforms = u;
  grupo.userData.cilindro = cilindro;
  grupo.userData.radioBase = R;
  grupo.userData.dispose = () => {
    cilindro.geometry.dispose();
    matBruma.dispose();
  };
  return grupo;
}

export function actualizarAtmosferaVolumetrica(grupo, params) {
  if (!grupo || !grupo.userData.uniforms) return;
  const u = grupo.userData.uniforms;
  if (params.tiempo != null) u.uTiempo.value = params.tiempo;
  if (params.colorHorizonte) u.uColorHoriz.value.copy(params.colorHorizonte);
  if (params.colorSol) u.uColorSol.value.copy(params.colorSol);
  if (params.dirSol) u.uDirSol.value.copy(params.dirSol).normalize();
  if (params.intensidad != null) u.uIntensidad.value = params.intensidad;
  if (params.camara) {
    grupo.position.set(params.camara.position.x, (params.baseY || 0), params.camara.position.z);
  }
  if (params.radio && grupo.userData.radioBase) {
    const s = Math.max(0.35, params.radio / grupo.userData.radioBase);
    grupo.scale.setScalar(s);
  }
}

// ---------------------------------------------------------------------------
// PILAR 5: Cámara y postprocesado (ACESFilmic + SRGB + PCFSoftShadowMap 2048px + órbita suave)
// ---------------------------------------------------------------------------
export function aplicarPostprocesado(renderer, sol, controles, activo, opts) {
  opts = opts || {};
  if (!renderer) return;
  const calidad = opts.calidad || 'media';
  const dia = opts.dia == null ? 1 : opts.dia;

  // Espacio de color sRGB e iluminación físicamente correcta (estándar en Three.js r155+)
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ('useLegacyLights' in renderer) renderer.useLegacyLights = false;

  const tipoAntes = renderer.shadowMap.type;
  const habAntes = renderer.shadowMap.enabled;

  if (activo) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = opts.exposicion != null ? opts.exposicion : (0.36 + 0.26 * dia);
    const perfilObj = PERFILES_RENDIMIENTO[opts.perfil] || PERFILES_RENDIMIENTO.equilibrado;
    const dprMax = Math.min(window.devicePixelRatio || 1, perfilObj.pixelRatioMax || 2);
    if (Math.abs(renderer.getPixelRatio() - dprMax) > 0.05) renderer.setPixelRatio(dprMax);
    const permitirSombras = calidad !== 'baja';
    renderer.shadowMap.enabled = permitirSombras;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap != null ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (sol) {
      sol.castShadow = permitirSombras;
      const sm = calidad === 'alta' ? 4096 : (perfilObj.mapaSombra || 2048);
      if (sol.shadow && (sol.shadow.mapSize.width !== sm || sol.shadow.mapSize.height !== sm)) {
        sol.shadow.mapSize.set(sm, sm);
        if (sol.shadow.map) { sol.shadow.map.dispose(); sol.shadow.map = null; }
      }
    }
    if (controles) {
      controles.enableDamping = true;
      controles.dampingFactor = opts.dampingFactor || 0.08;
    }
  } else {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = false;
    if (sol) sol.castShadow = false;
    if (controles) {
      controles.enableDamping = false;
    }
  }

  if (tipoAntes !== renderer.shadowMap.type || habAntes !== renderer.shadowMap.enabled) {
    renderer.shadowMap.needsUpdate = true;
    if (opts.scene) {
      opts.scene.traverse(o => {
        if (!o.isMesh || !o.material) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (m && m.needsUpdate !== undefined) m.needsUpdate = true;
      });
    }
  }
}
