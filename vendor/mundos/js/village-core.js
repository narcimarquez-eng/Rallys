(function () {
  const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r; // MUNDOS_BASE: carpeta de esta copia (p. ej. 'vendor/mundos/')
  "use strict";

    // --- 1. GENERADOR PSEUDOALEATORIO REPRODUCIBLE (MULBERRY32) ---
    class PRNG {
      constructor(seed) { this.s = seed >>> 0; }
      next() {
        let t = this.s += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      }
      range(min, max) { return min + this.next() * (max - min); }
      int(min, max) { return Math.floor(this.range(min, max + 1)); }
      pick(arr) { return arr[this.int(0, arr.length - 1)]; }
    }

    // Ediciones manuales (js/pueblo-edits.js): índice de las operaciones guardadas en cfg.edits
    function indexEdits(cfg) {
      const EDITS = typeof PuebloEdits !== 'undefined' ? PuebloEdits : null;
      if (!EDITS) return noEdits();
      return EDITS.indexOps(EDITS.activeOps(cfg));
    }
    function noEdits() {
      return {
        removedHouses: new Set(), movedHouses: new Map(), addedHouses: [],
        removedStreets: new Set(), movedStreets: new Map(), addedStreets: new Map(),
        removedWalls: new Set(), gates: new Set(), addedLamps: [], removedLamps: new Set(),
        removedTrees: new Set(), addedTrees: [], removedFences: new Set(), addedFences: [],
        removedRocks: new Set(), addedRocks: [], removedHedges: new Set(), addedHedges: []
      };
    }

    // Hash de texto estable (para dar a cada casa añadida su propio azar)
    function hashStr(s) {
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    }

    // Árboles realistas (js/arboles.js, horneados con ez-tree): geometría y materiales por especie y nivel,
    // compartidos entre generaciones. Un nivel «cerca» (más hojas) junto al pueblo y «lejos» en el bosque.
    const TREE_SCALE = { roble: 0.8, alamo: 0.8, pino: 0.8, arbusto: 1.0 };
    const treeGeo = {};
    const treeMat = {};
    const sharedTreeGeos = new Set();

    // Modelos GLB para los puestos del mercado (anillo de la plaza junto a los gurús)
    const MODELOS_PUESTOS = [
      'glb/puestos/puesto_armas.glb',
      'glb/puestos/puesto_frutas.glb',
      'glb/puestos/puesto_libros.glb',
      'glb/puestos/puesto_pescado.glb'
    ];
    const cachePuestosGLB = {};
    const promesasCargaPuestos = {};

    // Texturas reales de muros y mampostería de piedra (assets/texturas/piedra/t01..t10.jpg)
    const STONE_TEXTURES = [
      { id: 't01', label: 'Sillería Cálida (P-01)', path: 'assets/texturas/piedra/t01.jpg' },
      { id: 't02', label: 'Sillería Clara (P-02)', path: 'assets/texturas/piedra/t02.jpg' },
      { id: 't03', label: 'Piedra Costera (P-03)', path: 'assets/texturas/piedra/t03.jpg' },
      { id: 't04', label: 'Muro de Bastión (P-04)', path: 'assets/texturas/piedra/t04.jpg' },
      { id: 't05', label: 'Ladrillo Antiguo (P-05)', path: 'assets/texturas/piedra/t05.jpg' },
      { id: 't06', label: 'Mampostería Rústica (P-06)', path: 'assets/texturas/piedra/t06.jpg' },
      { id: 't07', label: 'Caliza Tallada (P-07)', path: 'assets/texturas/piedra/t07.jpg' },
      { id: 't08', label: 'Basalto Oscuro (P-08)', path: 'assets/texturas/piedra/t08.jpg' },
      { id: 't09', label: 'Mármol Claro (P-09)', path: 'assets/texturas/piedra/t09.jpg' },
      { id: 't10', label: 'Bloques Musgosos (P-10)', path: 'assets/texturas/piedra/t10.jpg' }
    ];
    const STYLE_STONE_WALL_TEX = {
      l2_fantasy: 't02',
      european: 't01',
      frontier: 't06',
      elven: 't09',
      dwarven: 't08',
      fortified: 't04',
      trade: 't03',
      andaluz: 't07'   // encalado
    };

    // Catálogo de puentes GLB (glb/puente0.glb, puente1.glb, puente3.glb) + medidas exactas en eje local X
    const BRIDGE_GLBS = {
      puente0: {
        id: 'puente0',
        label: 'Romano 2 Arcos (GLB)',
        path: 'glb/puente0.glb',
        minX: -8.034, maxX: 8.034,
        deckHalfSpan: 8.0,
        roadHalfW: 1.56,
        outerHalfW: 1.96,
        cutwaterHalfW: 3.103,
        baseY: 0.010,
        deckEndY: 3.630,
        deckPeakY: 4.100,
        flatHalfX: 1.20,
        towerHalfX: 0,
        doorHalfW: 0,
        needsRamp: true,
        pierLocalXs: [-7.0, 0.0, 7.0],
        pierWidthLocalX: 1.45,
        pierDepthLocalZ: 3.8,
        submergedColor: '#57534e',
        riverWidth: 14.0, riverCauce: 9.0, riverBanco: 27.0,
        deckY(lx) {
          const ax = Math.min(8.0, Math.abs(lx));
          if (ax <= 1.2) return 4.10;
          return 4.10 - ((ax - 1.2) / 6.8) * 0.47;
        }
      },
      puente1: {
        id: 'puente1',
        label: 'Medieval con Torreón (GLB)',
        path: 'glb/puente1.glb',
        minX: -11.0, maxX: 11.0,
        deckHalfSpan: 11.0,
        roadHalfW: 1.36,
        outerHalfW: 1.724,
        cutwaterHalfW: 2.851,
        baseY: 0.033,
        deckEndY: 0.910,
        deckPeakY: 3.310,
        flatHalfX: 3.60,
        towerHalfX: 1.485,
        doorHalfW: 1.04,
        needsRamp: false,
        pierLocalXs: [-9.2, -4.4, 0.0, 4.4, 9.2],
        pierWidthLocalX: 1.25,
        pierDepthLocalZ: 3.4,
        submergedColor: '#52525b',
        riverWidth: 16.5, riverCauce: 10.5, riverBanco: 28.5,
        deckY(lx) {
          const ax = Math.min(11.0, Math.abs(lx));
          if (ax <= 3.6) return 3.31;
          return 3.31 - ((ax - 3.6) / 7.4) * 2.40;
        }
      },
      puente3: {
        id: 'puente3',
        label: 'Madera con Arcos (GLB)',
        path: 'glb/puente3.glb',
        minX: -5.744, maxX: 5.744,
        deckHalfSpan: 5.685,
        roadHalfW: 1.48,
        outerHalfW: 1.541,
        cutwaterHalfW: 1.541,
        baseY: -0.099,
        deckEndY: 1.182,
        deckPeakY: 2.008,
        flatHalfX: 1.95,
        towerHalfX: 0,
        doorHalfW: 0,
        needsRamp: false,
        pierLocalXs: [-3.55, 0.0, 3.55],
        pierWidthLocalX: 0.42,
        pierDepthLocalZ: 2.75,
        submergedColor: '#452715',
        riverWidth: 11.5, riverCauce: 7.5, riverBanco: 24.5,
        deckY(lx) {
          const ax = Math.min(5.685, Math.abs(lx));
          if (ax <= 1.95) return 2.008;
          return 2.008 - ((ax - 1.95) / (5.685 - 1.95)) * (2.008 - 1.182);
        }
      }
    };
    const BRIDGE_STYLES = ['principal', 'puente0', 'puente1', 'puente3'];
    const cachePuentesGLB = {};
    const promesasCargaPuentes = {};

    function resolveBridgeStyle(cfg) {
      const raw = cfg && cfg.bridgeStyle;
      if (raw === 'principal' || raw === 'puente0' || raw === 'puente1' || raw === 'puente3') return raw;
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        const idx = Math.abs(Math.floor(raw)) % 4;
        return ['principal', 'puente3', 'puente1', 'puente0'][idx];
      }
      if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
        const idx = Math.abs(parseInt(raw.trim(), 10)) % 4;
        return ['principal', 'puente3', 'puente1', 'puente0'][idx];
      }
      const seed = Math.abs(Math.floor((cfg && cfg.seed) || 1));
      return BRIDGE_STYLES[seed % BRIDGE_STYLES.length];
    }

    function riverParamsFor(cfg) {
      const style = resolveBridgeStyle(cfg);
      const glb = BRIDGE_GLBS[style];
      if (glb) {
        return {
          style,
          riverWidth: glb.riverWidth,
          riverCauce: glb.riverCauce,
          riverBanco: glb.riverBanco
        };
      }
      return { style: 'principal', riverWidth: 14.0, riverCauce: 9.0, riverBanco: 27.0 };
    }

    function calcularPuenteGLB(id, pA, pB, hA, hB, roadWidth, opts) {
      const meta = BRIDGE_GLBS[id] || BRIDGE_GLBS.puente0;
      const dx = pB.x - pA.x, dz = pB.z - pA.z;
      const L = Math.hypot(dx, dz) || 1;
      const ux = dx / L, uz = dz / L;
      const waterLevel = (opts && Number.isFinite(opts.waterLevel)) ? opts.waterLevel : -0.65;

      let rampLen = 0, rampRise = 0;
      if (meta.needsRamp && L > 12) {
        rampLen = L >= 18 ? Math.min(L * 0.16, 3.6) : Math.min(L * 0.12, 2.2);
        const hMin = Math.min(hA, hB);
        const targetEnd = Math.max(hMin + 0.72, waterLevel + 1.55);
        rampRise = Math.min(1.45, Math.max(0.70, targetEnd - hMin));
      }

      const glbSpan = Math.max(6.0, L - 2 * rampLen);
      const scaleX = glbSpan / (meta.deckHalfSpan * 2);
      const targetRoadW = Math.max(3.6, (roadWidth || 6.0) + 0.6);
      const scaleZ = targetRoadW / (meta.roadHalfW * 2);
      const scaleY = id === 'puente1'
        ? Math.max(1.38, Math.min(1.90, scaleX * 0.96))
        : (id === 'puente3'
          ? Math.max(1.18, Math.min(1.58, scaleX * 0.65))
          : Math.max(1.05, Math.min(1.45, scaleX * 0.78)));

      const glbEndHA = hA + rampRise;
      const glbEndHB = hB + rampRise;
      const midEndY = (glbEndHA + glbEndHB) * 0.5;
      const posY = midEndY - meta.deckEndY * scaleY;
      const pitch = Math.atan2(glbEndHB - glbEndHA, glbSpan);
      const angY = -Math.atan2(dz, dx);

      const cx = (pA.x + pB.x) * 0.5;
      const cz = (pA.z + pB.z) * 0.5;
      const glbA = { x: pA.x + ux * rampLen, z: pA.z + uz * rampLen };
      const glbB = { x: pB.x - ux * rampLen, z: pB.z - uz * rampLen };

      const topAt = (s) => {
        const sc = Math.max(0, Math.min(1, s));
        if (rampLen > 0) {
          const sR = rampLen / L;
          if (sc < sR) {
            return hA + (glbEndHA - hA) * (sc / sR);
          }
          if (sc > 1 - sR) {
            return hB + (glbEndHB - hB) * ((1 - sc) / sR);
          }
          const u = (sc - sR) / (1 - 2 * sR);
          const lx = (u - 0.5) * 2 * meta.deckHalfSpan;
          const base = glbEndHA + (glbEndHB - glbEndHA) * u;
          return base + (meta.deckY(lx) - meta.deckEndY) * scaleY;
        }
        const lx = (sc - 0.5) * 2 * meta.deckHalfSpan;
        const base = glbEndHA + (glbEndHB - glbEndHA) * sc;
        return base + (meta.deckY(lx) - meta.deckEndY) * scaleY;
      };

      return {
        id: meta.id,
        meta,
        pA, pB,
        glbA, glbB,
        hA, hB,
        glbEndHA, glbEndHB,
        L, glbSpan,
        ux, uz,
        cx, cz,
        angY, pitch,
        rampLen, rampRise,
        scaleX, scaleY, scaleZ,
        posY,
        halfWalkW: meta.roadHalfW * scaleZ,
        outerHalfW: meta.outerHalfW * scaleZ,
        waterLevel,
        topAt
      };
    }

    function cargarPuenteGLB(id, ThreeLib) {
      const meta = BRIDGE_GLBS[id];
      if (!meta) return Promise.resolve(null);
      if (cachePuentesGLB[id]) return Promise.resolve(cachePuentesGLB[id]);
      if (promesasCargaPuentes[id]) return promesasCargaPuentes[id];

      const GLTFLoaderClass = (ThreeLib && ThreeLib.GLTFLoader)
        || (typeof THREE !== 'undefined' && THREE.GLTFLoader)
        || (typeof window !== 'undefined' && window.THREE && window.THREE.GLTFLoader)
        || null;

      if (!GLTFLoaderClass) return Promise.resolve(null);

      promesasCargaPuentes[id] = new Promise(resolve => {
        try {
          const loader = new GLTFLoaderClass();
          loader.load(rutaMundos(meta.path), gltf => {
            if (gltf && gltf.scene) {
              gltf.scene.traverse(obj => {
                if (obj.isMesh) {
                  obj.castShadow = true;
                  obj.receiveShadow = true;
                  if (obj.geometry) {
                    obj.geometry.userData = obj.geometry.userData || {};
                    obj.geometry.userData.puenteGLB = true;
                  }
                }
              });
              cachePuentesGLB[id] = gltf.scene;
              resolve(gltf.scene);
            } else {
              resolve(null);
            }
          }, undefined, () => resolve(null));
        } catch (e) {
          resolve(null);
        }
      });
      return promesasCargaPuentes[id];
    }

    function preloadPuentesGLB(ThreeLib) {
      return Promise.all(Object.keys(BRIDGE_GLBS).map(id => cargarPuenteGLB(id, ThreeLib)));
    }

    // 4 texturas orgánicas con silueta recortada para setos (assets/texturas/setos/s01..s04.png)
    const HEDGE_TEXTURES = [
      { id: 's01', label: 'Boj Dorado (S-01)', path: 'assets/texturas/setos/s01.png' },
      { id: 's02', label: 'Hiedra Frondosa (S-02)', path: 'assets/texturas/setos/s02.png' },
      { id: 's03', label: 'Laurel Verde (S-03)', path: 'assets/texturas/setos/s03.png' },
      { id: 's04', label: 'Ciprés Plumoso (S-04)', path: 'assets/texturas/setos/s04.png' }
    ];

    const ROOF_TEXTURES = [
      { id: 't01', label: 'Teja árabe roja (T-01)', path: 'assets/texturas/tejados/t01.jpg' },
      { id: 't02', label: 'Pizarra (T-02)', path: 'assets/texturas/tejados/t02.jpg' },
      { id: 't03', label: 'Tablillas de madera (T-03)', path: 'assets/texturas/tejados/t03.jpg' },
      { id: 't04', label: 'Teja con musgo (T-04)', path: 'assets/texturas/tejados/t04.jpg' },
      { id: 't05', label: 'Chapa ondulada (T-05)', path: 'assets/texturas/tejados/t05.jpg' },
      { id: 't06', label: 'Tejas de asfalto (T-06)', path: 'assets/texturas/tejados/t06.jpg' },
      { id: 't07', label: 'Paja (T-07)', path: 'assets/texturas/tejados/t07.jpg' },
      { id: 't08', label: 'Teja plana (T-08)', path: 'assets/texturas/tejados/t08.jpg' },
      { id: 't09', label: 'Escamas de barro (T-09)', path: 'assets/texturas/tejados/t09.jpg' },
      { id: 't10', label: 'Losas con liquen (T-10)', path: 'assets/texturas/tejados/t10.jpg' }
    ];
    const STYLE_ROOF_VARIANTS = {
      // Teja árabe de barro: distintos cocidos y alguna con musgo
      andaluz: [
        { tex: 't01', tint: '#ffffff' },
        { tex: 't01', tint: '#fed7aa' },
        { tex: 't09', tint: '#ffffff' },
        { tex: 't04', tint: '#ffffff' },
        { tex: 't01', tint: '#fdba74' }
      ],
      l2_fantasy: [
        { tex: 't09', tint: '#3b82f6' },
        { tex: 't02', tint: '#60a5fa' },
        { tex: 't06', tint: '#818cf8' },
        { tex: 't10', tint: '#93c5fd' },
        { tex: 't03', tint: '#7dd3fc' },
        { tex: 't02', tint: '#ffffff' },
        { tex: 't01', tint: '#ffffff' }
      ],
      european: [
        { tex: 't01', tint: '#ffffff' },
        { tex: 't08', tint: '#ffffff' },
        { tex: 't09', tint: '#ffffff' },
        { tex: 't04', tint: '#ffffff' },
        { tex: 't03', tint: '#ffffff' },
        { tex: 't02', tint: '#cbd5e1' },
        { tex: 't01', tint: '#f87171' }
      ],
      frontier: [
        { tex: 't07', tint: '#ffffff' },
        { tex: 't03', tint: '#ffffff' },
        { tex: 't04', tint: '#ffffff' },
        { tex: 't10', tint: '#ffffff' },
        { tex: 't01', tint: '#fde68a' },
        { tex: 't08', tint: '#ffffff' }
      ],
      elven: [
        { tex: 't09', tint: '#2dd4bf' },
        { tex: 't02', tint: '#5eead4' },
        { tex: 't10', tint: '#7dd3fc' },
        { tex: 't03', tint: '#6ee7b7' },
        { tex: 't04', tint: '#ffffff' },
        { tex: 't06', tint: '#38bdf8' }
      ],
      dwarven: [
        { tex: 't02', tint: '#cbd5e1' },
        { tex: 't05', tint: '#94a3b8' },
        { tex: 't10', tint: '#e2e8f0' },
        { tex: 't06', tint: '#cbd5e1' },
        { tex: 't09', tint: '#fb923c' },
        { tex: 't05', tint: '#f59e0b' }
      ],
      fortified: [
        { tex: 't02', tint: '#94a3b8' },
        { tex: 't06', tint: '#cbd5e1' },
        { tex: 't05', tint: '#64748b' },
        { tex: 't10', tint: '#cbd5e1' },
        { tex: 't01', tint: '#ef4444' },
        { tex: 't08', tint: '#dc2626' }
      ],
      trade: [
        { tex: 't01', tint: '#ffffff' },
        { tex: 't08', tint: '#f87171' },
        { tex: 't09', tint: '#3b82f6' },
        { tex: 't02', tint: '#60a5fa' },
        { tex: 't03', tint: '#ffffff' },
        { tex: 't07', tint: '#ffffff' },
        { tex: 't10', tint: '#ffffff' }
      ]
    };
    const STYLE_STATIC_ROOFS = {
      l2_fantasy: { tex: 't02', tint: '#60a5fa' },
      european: { tex: 't01', tint: '#ffffff' },
      frontier: { tex: 't03', tint: '#ffffff' },
      elven: { tex: 't02', tint: '#5eead4' },
      dwarven: { tex: 't02', tint: '#cbd5e1' },
      fortified: { tex: 't02', tint: '#94a3b8' },
      trade: { tex: 't08', tint: '#f87171' },
      andaluz: { tex: 't01', tint: '#ffffff' }
    };

    function base64ToArrayBuffer(base64) {
      const binaryString = (typeof window !== 'undefined' && window.atob)
        ? window.atob(base64)
        : (typeof Buffer !== 'undefined' ? Buffer.from(base64, 'base64').toString('binary') : '');
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      return bytes.buffer;
    }

    function cargarPuestoGLB(ruta, ThreeLib) {
      if (cachePuestosGLB[ruta]) return Promise.resolve(cachePuestosGLB[ruta]);
      if (promesasCargaPuestos[ruta]) return promesasCargaPuestos[ruta];

      const GLTFLoaderClass = (ThreeLib && ThreeLib.GLTFLoader)
        || (typeof THREE !== 'undefined' && THREE.GLTFLoader)
        || (typeof window !== 'undefined' && window.THREE && window.THREE.GLTFLoader)
        || null;

      if (!GLTFLoaderClass) return Promise.resolve(null);

      const clave = ruta.replace(/^.*[\\\/]/, '').replace(/\.glb$/, '');

      promesasCargaPuestos[ruta] = new Promise(resolve => {
        try {
          const loader = new GLTFLoaderClass();

          // 1. Carga prioritaria instantánea desde memoria (window.PuestosDatos):
          // Funciona siempre, offline y en file:/// sin restricciones de CORS
          if (typeof window !== 'undefined' && window.PuestosDatos && window.PuestosDatos[clave]) {
            try {
              const buffer = base64ToArrayBuffer(window.PuestosDatos[clave]);
              loader.parse(buffer, '', gltf => {
                if (gltf && gltf.scene) {
                  cachePuestosGLB[ruta] = gltf.scene;
                  resolve(gltf.scene);
                } else {
                  cargarPorRed();
                }
              }, err => {
                console.warn('Fallo parseo puesto incrustado:', clave, err);
                cargarPorRed();
              });
              return;
            } catch (errParse) {
              console.warn('Error convirtiendo base64:', errParse);
            }
          }

          function cargarPorRed() {
            loader.load(rutaMundos(ruta), gltf => {
              if (gltf && gltf.scene) {
                cachePuestosGLB[ruta] = gltf.scene;
                resolve(gltf.scene);
              } else {
                resolve(null);
              }
            }, undefined, () => resolve(null));
          }

          cargarPorRed();
        } catch (e) {
          resolve(null);
        }
      });
      return promesasCargaPuestos[ruta];
    }

    function preloadPuestosGLB(ThreeLib) {
      return Promise.all(MODELOS_PUESTOS.map(r => cargarPuestoGLB(r, ThreeLib)));
    }
    function texturaDe(nombre) {
      const url = typeof TreeLib !== 'undefined' ? TreeLib.textura(nombre) : null;
      if (!url) return null;
      if (!treeMat['tex:' + nombre]) {
        const img = new Image();
        const tex = new THREE.Texture(img);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        img.onload = () => { tex.needsUpdate = true; };
        img.src = rutaMundos(url);
        treeMat['tex:' + nombre] = tex;
      }
      return treeMat['tex:' + nombre];
    }
    // { ramas: { geo, mat }, hojas: { geo, mat } } para una especie y un nivel; null si no existe
    function treeAsset(especie, nivel) {
      const key = especie + ':' + nivel;
      if (treeGeo[key]) return treeGeo[key];
      const d = typeof TreeLib !== 'undefined' ? TreeLib.datos(especie, nivel) : null;
      if (!d) return null;
      const geoDe = (p) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(p.nrm, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
        g.setIndex(new THREE.BufferAttribute(p.idx, 1));
        g.computeBoundingSphere();
        sharedTreeGeos.add(g);
        return g;
      };
      const matKey = (parte) => especie + ':' + parte;
      if (!treeMat[matKey('ramas')]) {
        treeMat[matKey('ramas')] = new THREE.MeshLambertMaterial({ map: texturaDe(TreeLib.corteza(especie)), side: THREE.DoubleSide });
      }
      if (!treeMat[matKey('hojas')]) {
        // Hojas recortadas por su canal alfa; el tinte de la especie se aplica al material
        treeMat[matKey('hojas')] = new THREE.MeshLambertMaterial({ map: texturaDe(TreeLib.hoja(especie)), color: new THREE.Color(TreeLib.tinta(especie)), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide });
      }
      return (treeGeo[key] = {
        ramas: { geo: geoDe(d.ramas), mat: treeMat[matKey('ramas')] },
        hojas: { geo: geoDe(d.hojas), mat: treeMat[matKey('hojas')] }
      });
    }
    // Detalle de los árboles por distancia a la cámara: dentro de TREE_LOD_M se ven con el nivel «cerca»
    const TREE_LOD_M = 70;
    const treeLodInv = new THREE.Matrix4(), treeLodCam = new THREE.Vector3();
    // Reparte los árboles de un grupo entre «cerca» y «lejos». Sin cámara (cz null) todos van en «cerca»
    // nivel: 'cerca' (con la cámara, de cerca o de lejos según la distancia), 'silueta' (una forma sencilla por
    // árbol, para el pueblo a más de 40 m de su muralla) o 'nada'. Sin cámara (cz null) todos van en «cerca».
    function repartirArboles(grupo, cx, cz, nivel = 'cerca') {
      const R2 = TREE_LOD_M * TREE_LOD_M;
      let nc = 0, nl = 0, ns = 0;
      grupo.arboles.forEach(a => {
        if (nivel === 'nada') return;
        if (nivel === 'silueta') { grupo.sil.setMatrixAt(ns, a.m); grupo.sil.setColorAt(ns, a.color); ns++; return; }
        const cerca = cz === null || (a.x - cx) * (a.x - cx) + (a.z - cz) * (a.z - cz) < R2;
        const parte = cerca ? grupo.cerca : grupo.lejos;
        const k = cerca ? nc++ : nl++;
        parte.ramas.setMatrixAt(k, a.m);
        parte.hojas.setMatrixAt(k, a.m);
        parte.hojas.setColorAt(k, a.color);
      });
      [[grupo.cerca, nc], [grupo.lejos, nl]].forEach(([parte, n]) => {
        [parte.ramas, parte.hojas].forEach(m => { m.count = n; m.visible = n > 0; if (n > 0) m.instanceMatrix.needsUpdate = true; });
        if (n > 0) parte.hojas.instanceColor.needsUpdate = true;
      });
      grupo.sil.count = ns; grupo.sil.visible = ns > 0;
      if (ns > 0) {
        grupo.sil.instanceMatrix.needsUpdate = true;
        if (grupo.sil.instanceColor) grupo.sil.instanceColor.needsUpdate = true;
      }
    }

    // Forma sencilla de un árbol: un elipsoide (80 triángulos) con la caja de sus partes, origen en el suelo
    const siluetaCache = new Map();
    function siluetaArbol(asset) {
      if (siluetaCache.has(asset)) return siluetaCache.get(asset);
      const caja = new THREE.Box3();
      [asset.ramas.geo, asset.hojas.geo].forEach(g => { g.computeBoundingBox(); caja.union(g.boundingBox); });
      const mx = (caja.max.x - caja.min.x) / 2, my = (caja.max.y - caja.min.y) / 2, mz = (caja.max.z - caja.min.z) / 2;
      const geo = new THREE.IcosahedronGeometry(1, 1);
      geo.scale(mx, my, mz);
      geo.translate((caja.max.x + caja.min.x) / 2, caja.min.y + my, (caja.max.z + caja.min.z) / 2);
      geo.computeBoundingSphere();
      sharedTreeGeos.add(geo);
      siluetaCache.set(asset, geo);
      return geo;
    }

    // Roca: icosaedro con relieve irregular y aplastado, para que parezca piedra (una sola geometría compartida)
    let rockGeoCache = null;
    function rockGeometry() {
      if (rockGeoCache) return rockGeoCache;
      const g = new THREE.IcosahedronGeometry(1, 1);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const n = 0.82 + 0.18 * Math.sin(x * 3.1 + z * 1.7) * Math.cos(y * 2.3 + x * 0.9) + 0.06 * Math.sin(y * 7.3 + z * 5.1);
        p.setXYZ(i, x * n, y * n * 0.75, z * n);
      }
      g.translate(0, 0.15, 0);
      g.computeVertexNormals();
      return (rockGeoCache = g);
    }

    let edgePebbleGeoCache = null;
    function edgePebbleGeometry() {
      if (edgePebbleGeoCache) return edgePebbleGeoCache;
      const GeoCtor = THREE.DodecahedronGeometry || THREE.IcosahedronGeometry;
      const g = new GeoCtor(1, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const n = 0.84 + 0.16 * Math.sin(x * 4.3 + z * 2.9) * Math.cos(y * 3.1 + x * 1.4);
        p.setXYZ(i, x * n * 1.18, y * n * 0.56, z * n * 0.96);
      }
      g.translate(0, 0.12, 0);
      g.computeVertexNormals();
      return (edgePebbleGeoCache = g);
    }

    // Especie de un árbol de fábrica: pino para las coníferas; el resto, según su posición (siempre la misma)
    function especieFor(isPine, x, z) {
      if (isPine) return 'pino';
      const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
      return h < 0.5 ? 'roble' : (h < 0.85 ? 'alamo' : 'arbusto');
    }

    // --- 2. CATÁLOGO DE ESTILOS ARQUITECTÓNICOS (LINEAGE 2) ---
    const ARCHITECTURAL_STYLES = {
      // Pueblo blanco: cal, teja árabe, calles de albero y adoquín, olivos y naranjos. Sus casas son la familia
      // «andaluza» de js/casas-glb.js (cfg.casas = 'andaluza', o por defecto en este estilo).
      andaluz: {
        name: 'Pueblo Andaluz',
        roofHex: '#b45309',
        roofAltHex: '#9a3412',
        roofPattern: 'terracotta',
        wallTints: [0xffffff, 0xfffbeb, 0xfefce8, 0xfff7ed],
        stuccoHex: '#fafaf9',
        stuccoTint: '#fef3c7',
        stoneHex: '#d6d3d1',
        stonePattern: 'fieldstone',
        stonePalette: ['#e7e5e4', '#d6d3d1', '#f5f5f4', '#c8b89a'],
        woodHex: '#5b3a1e',
        roadHex: '#c8a96a',
        curbHex: '#f5f5f4',
        grass1: '#6b7f3a',
        grass2: '#7d8c45',
        treeColors: [0x5b7a3a, 0x6f8f4a, 0x4a6b2f, 0x8a9a5b],
        magicHex: 0xf59e0b,
        towerStyle: 'round',
        palisade: false,
        defaultWalls: false,
        plazaAdoquin: true,   // plaza de adoquín de granito con cintas de piedra clara (sin mosaico)
        sinPuestos: true      // sin puestos de mercado en la plaza
      },
      l2_fantasy: {
        name: 'Fantasía Lineage 2',
        roofHex: '#1d4ed8',
        roofAltHex: '#1e40af',
        roofPattern: 'scale',
        wallTints: [0xffffff, 0xfef3c7, 0xf1f5f9, 0xe0f2fe],
        stuccoHex: '#f8fafc',
        stuccoTint: '#e0f2fe',
        stoneHex: '#64748b',
        stonePattern: 'marble_ashlar',
        stonePalette: ['#cbd5e1', '#94a3b8', '#e2e8f0', '#64748b'],
        woodHex: '#3e1a04',
        roadHex: '#475569',
        curbHex: '#cbd5e1',
        grass1: '#2d6a4f',
        grass2: '#40916c',
        treeColors: [0x2d6a4f, 0x40916c, 0x1b4332, 0x52b788],
        magicHex: 0x38bdf8,
        towerStyle: 'spire',
        palisade: false,
        defaultWalls: true
      },
      european: {
        name: 'Pueblo Medieval Europeo',
        roofHex: '#9a3412',
        roofAltHex: '#7c2d12',
        roofPattern: 'terracotta',
        wallTints: [0xfef3c7, 0xffedd5, 0xfde68a, 0xf8fafc],
        stuccoHex: '#fef3c7',
        stuccoTint: '#fde68a',
        stoneHex: '#57534e',
        stonePattern: 'fieldstone',
        stonePalette: ['#78716c', '#57534e', '#a8a29e', '#6b5b4f'],
        woodHex: '#3b1704',
        roadHex: '#57534e',
        curbHex: '#a8a29e',
        grass1: '#3a5a40',
        grass2: '#344e41',
        treeColors: [0x3a5a40, 0x588157, 0x344e41, 0xa3b18a],
        magicHex: 0xf59e0b,
        towerStyle: 'round',
        palisade: false,
        defaultWalls: true
      },
      frontier: {
        name: 'Asentamiento Rural de Frontera',
        roofHex: '#a16207',
        roofAltHex: '#713f12',
        roofPattern: 'shingle',
        wallTints: [0xfde68a, 0xfef08a, 0xd6d3d1, 0xe7e5e4],
        stuccoHex: '#fef08a',
        stuccoTint: '#d6d3d1',
        stoneHex: '#78716c',
        stonePattern: 'fieldstone',
        stonePalette: ['#78716c', '#a88b67', '#57534e', '#857865'],
        woodHex: '#5c2808',
        roadHex: '#785a3c',
        curbHex: '#a88b67',
        grass1: '#4d7c0f',
        grass2: '#3f6212',
        treeColors: [0x3f6212, 0x4d7c0f, 0x65a30d, 0x365314],
        magicHex: 0xfbbf24,
        towerStyle: 'round',
        palisade: true,
        defaultWalls: false
      },
      elven: {
        name: 'Pueblo Élfico Sagrado',
        roofHex: '#0d9488',
        roofAltHex: '#0284c7',
        roofPattern: 'leaf_copper',
        wallTints: [0xffffff, 0xf0fdfa, 0xe0f2fe, 0xccfbf1],
        stuccoHex: '#f0fdfa',
        stuccoTint: '#ccfbf1',
        stoneHex: '#cbd5e1',
        stonePattern: 'elven_marble',
        stonePalette: ['#e2e8f0', '#cbd5e1', '#f8fafc', '#99f6e4'],
        woodHex: '#78350f',
        roadHex: '#94a3b8',
        curbHex: '#f1f5f9',
        grass1: '#10b981',
        grass2: '#059669',
        treeColors: [0x10b981, 0x34d399, 0x2dd4bf, 0xf472b6, 0x6ee7b7],
        magicHex: 0x2dd4bf,
        towerStyle: 'spire',
        palisade: false,
        defaultWalls: false
      },
      dwarven: {
        name: 'Aldea Enana de Piedra',
        roofHex: '#334155',
        roofAltHex: '#b45309',
        roofPattern: 'slate_iron',
        wallTints: [0x94a3b8, 0xcbd5e1, 0xd6d3d1, 0xe2e8f0],
        stuccoHex: '#cbd5e1',
        stuccoTint: '#94a3b8',
        stoneHex: '#334155',
        stonePattern: 'basalt_rune',
        stonePalette: ['#334155', '#1e293b', '#475569', '#52525b'],
        woodHex: '#290e02',
        roadHex: '#1e293b',
        curbHex: '#64748b',
        grass1: '#475569',
        grass2: '#334155',
        treeColors: [0x1e3a2f, 0x334155, 0x3f6212],
        magicHex: 0xf97316,
        towerStyle: 'square',
        palisade: false,
        defaultWalls: true
      },
      fortified: {
        name: 'Bastión Fortificado',
        roofHex: '#1e293b',
        roofAltHex: '#7f1d1d',
        roofPattern: 'slate_iron',
        wallTints: [0xe2e8f0, 0xcbd5e1, 0xf1f5f9],
        stuccoHex: '#e2e8f0',
        stuccoTint: '#cbd5e1',
        stoneHex: '#475569',
        stonePattern: 'fortress_ashlar',
        stonePalette: ['#475569', '#334155', '#64748b', '#3f3f46'],
        woodHex: '#27120a',
        roadHex: '#334155',
        curbHex: '#94a3b8',
        grass1: '#344e41',
        grass2: '#2b3d34',
        treeColors: [0x2b3d34, 0x3a5a40, 0x1b4332],
        magicHex: 0xef4444,
        towerStyle: 'square',
        palisade: false,
        defaultWalls: true
      },
      trade: {
        name: 'Ciudad Comercial Fantástica',
        roofHex: '#b91c1c',
        roofAltHex: '#1d4ed8',
        roofPattern: 'terracotta',
        wallTints: [0xffffff, 0xffedd5, 0xfef3c7, 0xe0e7ff],
        stuccoHex: '#ffedd5',
        stuccoTint: '#fef3c7',
        stoneHex: '#64748b',
        stonePattern: 'coastal_brick',
        stonePalette: ['#9a3412', '#7c2d12', '#78716c', '#b45309'],
        woodHex: '#451a03',
        roadHex: '#475569',
        curbHex: '#e2e8f0',
        grass1: '#2d6a4f',
        grass2: '#3a5a40',
        treeColors: [0x2d6a4f, 0x40916c, 0xd97706, 0x15803d],
        magicHex: 0xa855f7,
        towerStyle: 'round',
        palisade: false,
        defaultWalls: true
      }
    };

    // --- 3. GENERACIÓN DE TEXTURAS PBR 2048x2048 CON BUMP MAP PROFUNDO ---
    function createAtlasAndRoadTextures(styleObj) {
      const size = 2048;
      const dCanvas = document.createElement('canvas');
      const bCanvas = document.createElement('canvas');
      dCanvas.width = dCanvas.height = size;
      bCanvas.width = bCanvas.height = size;

      const dCtx = dCanvas.getContext('2d');
      const bCtx = bCanvas.getContext('2d');

      // --- BANDA 1 (Y: 0 - 512): TEJA ESCAMADA / PIZARRA / TEJADO ESTILIZADO ---
      const roofPat = styleObj.roofPattern || 'scale';
      dCtx.fillStyle = styleObj.roofHex;
      dCtx.fillRect(0, 0, size, 512);
      bCtx.fillStyle = '#404040';
      bCtx.fillRect(0, 0, size, 512);

      const tileRows = roofPat === 'slate_iron' ? 10 : 14;
      const tileCols = roofPat === 'slate_iron' ? 36 : (roofPat === 'shingle' ? 44 : 52);
      const rH = 512 / tileRows;
      const cW = size / tileCols;

      for (let r = 0; r < tileRows; r++) {
        const y = r * rH;
        const shift = (r % 2) * (cW * 0.5);
        for (let c = -1; c <= tileCols; c++) {
          const x = c * cW + shift;
          const gD = dCtx.createLinearGradient(x, y, x + cW, y + rH);
          gD.addColorStop(0.0, styleObj.roofAltHex);
          gD.addColorStop(0.48, styleObj.roofHex);
          gD.addColorStop(0.92, '#0f172a');
          dCtx.fillStyle = gD;
          dCtx.fillRect(x + 2, y + 2, cW - 3, rH - 3);

          const hVar = ((r * 19 + c * 31) & 15) / 15;
          if (roofPat === 'slate_iron') {
            // Planchas de pizarra oscura y remaches metálicos
            dCtx.strokeStyle = 'rgba(148,163,184,0.32)';
            dCtx.lineWidth = 2;
            dCtx.strokeRect(x + 3, y + 3, cW - 5, rH - 5);
            dCtx.fillStyle = '#cbd5e1';
            dCtx.fillRect(x + 8, y + 8, 4, 4);
            dCtx.fillRect(x + cW - 12, y + 8, 4, 4);
          } else if (roofPat === 'leaf_copper') {
            // Escamas élficas con reflejo turquesa-dorado
            if (hVar > 0.5) {
              dCtx.fillStyle = 'rgba(253,224,71,0.12)';
              dCtx.fillRect(x + 4, y + 3, cW - 8, rH - 10);
            }
          } else if (roofPat === 'shingle') {
            // Tejas de madera rústica con veta vertical
            dCtx.fillStyle = hVar > 0.5 ? 'rgba(254,240,138,0.12)' : 'rgba(28,10,2,0.22)';
            dCtx.fillRect(x + 4, y + 2, cW * 0.35, rH - 6);
          } else if (hVar > 0.65) {
            dCtx.fillStyle = 'rgba(255,235,205,0.12)';
            dCtx.fillRect(x + 4, y + 3, cW - 8, rH - 8);
          } else if (hVar < 0.18) {
            dCtx.fillStyle = 'rgba(63,98,18,0.22)';
            dCtx.fillRect(x + 3, y + rH - 10, cW * 0.6, 5);
          }

          // Sombra inferior de solape de cada hilada de teja
          dCtx.fillStyle = 'rgba(0,0,0,0.48)';
          dCtx.fillRect(x, y + rH - 5, cW, 5);

          // Bump Map: lomo convexo blanco y canal cóncavo negro
          const gB = bCtx.createLinearGradient(x, y, x + cW, y);
          gB.addColorStop(0.0, '#101010');
          gB.addColorStop(0.5, '#ffffff');
          gB.addColorStop(1.0, '#101010');
          bCtx.fillStyle = gB;
          bCtx.fillRect(x + 2, y + 2, cW - 3, rH - 5);
        }
      }

      // --- BANDA 2 (Y: 512 - 1024): ESTUCO PROPIO DEL ESTILO + ENTRAMADO DE VIGAS Y CLAVIJAS ---
      const gradStucco = dCtx.createLinearGradient(0, 512, 0, 1024);
      gradStucco.addColorStop(0.0, styleObj.stuccoHex || '#f8fafc');
      gradStucco.addColorStop(0.72, styleObj.stuccoTint || '#f1f5f9');
      gradStucco.addColorStop(1.0, '#94a3b8');
      dCtx.fillStyle = gradStucco;
      dCtx.fillRect(0, 512, size, 512);
      bCtx.fillStyle = '#929292';
      bCtx.fillRect(0, 512, size, 512);

      for (let i = 0; i < 28000; i++) {
        const rx = Math.random() * size;
        const ry = 512 + Math.random() * 512;
        dCtx.fillStyle = i % 3 === 0 ? 'rgba(71,85,105,0.20)' : (i % 3 === 1 ? 'rgba(255,255,255,0.42)' : 'rgba(180,160,130,0.16)');
        dCtx.fillRect(rx, ry, 3.5, 3.5);
        bCtx.fillStyle = i % 2 === 0 ? '#747474' : '#b4b4b4';
        bCtx.fillRect(rx, ry, 3, 3);
      }

      // Vigas horizontales, verticales y tornapuntas diagonales con veta y clavijas
      const drawBeam = (x, y, w, h) => {
        dCtx.fillStyle = styleObj.woodHex;
        dCtx.fillRect(x, y, w, h);
        dCtx.strokeStyle = 'rgba(0,0,0,0.28)';
        dCtx.lineWidth = 1.5;
        if (w > h) {
          for (let gy = y + 4; gy < y + h - 3; gy += 5) {
            dCtx.beginPath(); dCtx.moveTo(x, gy); dCtx.lineTo(x + w, gy); dCtx.stroke();
          }
        } else {
          for (let gx = x + 4; gx < x + w - 3; gx += 5) {
            dCtx.beginPath(); dCtx.moveTo(gx, y); dCtx.lineTo(gx, y + h); dCtx.stroke();
          }
        }
        dCtx.strokeStyle = '#090502';
        dCtx.lineWidth = 4;
        dCtx.strokeRect(x, y, w, h);
        bCtx.fillStyle = '#e4e4e4';
        bCtx.fillRect(x, y, w, h);
      };

      drawBeam(0, 512, size, 26);
      drawBeam(0, 1024 - 26, size, 26);
      drawBeam(0, 755, size, 20);
      for (let x = 0; x < size; x += 256) {
        drawBeam(x, 512, 26, 512);
        dCtx.strokeStyle = styleObj.woodHex;
        dCtx.lineWidth = 20;
        dCtx.beginPath();
        dCtx.moveTo(x + 26, 1024 - 26);
        dCtx.lineTo(x + 128, 775);
        dCtx.lineTo(x + 256, 1024 - 26);
        dCtx.stroke();

        bCtx.strokeStyle = '#dcdcdc';
        bCtx.lineWidth = 20;
        bCtx.beginPath();
        bCtx.moveTo(x + 26, 1024 - 26);
        bCtx.lineTo(x + 128, 775);
        bCtx.lineTo(x + 256, 1024 - 26);
        bCtx.stroke();

        // Clavijas cuadradas de ensamblaje de carpintería
        dCtx.fillStyle = '#1c0a02';
        dCtx.fillRect(x + 9, 761, 8, 8);
        dCtx.fillRect(x + 9, 522, 8, 8);
        bCtx.fillStyle = '#ffffff';
        bCtx.fillRect(x + 9, 761, 8, 8);
      }

      // --- BANDA 3 (Y: 1024 - 1536): SILLERÍA DE PIEDRA / MURALLA DIFERENCIADA POR ESTILO ---
      const stonePat = styleObj.stonePattern || 'marble_ashlar';
      dCtx.fillStyle = stonePat === 'basalt_rune' ? '#0f172a' : (stonePat === 'elven_marble' ? '#475569' : '#16202e');
      dCtx.fillRect(0, 1024, size, 512);
      bCtx.fillStyle = '#050505';
      bCtx.fillRect(0, 1024, size, 512);

      const stRows = stonePat === 'coastal_brick' ? 12 : (stonePat === 'basalt_rune' ? 7 : 9);
      const stH = 512 / stRows;
      const stonePalette = styleObj.stonePalette || [styleObj.stoneHex, '#64748b', '#475569', '#94a3b8'];

      for (let r = 0; r < stRows; r++) {
        const y = 1024 + r * stH;
        let xCursor = (r % 2 === 0) ? 0 : -68;
        while (xCursor < size) {
          const blockW = stonePat === 'basalt_rune'
            ? (136 + ((r * 37 + Math.abs(xCursor)) % 56))
            : (stonePat === 'coastal_brick' ? 84 + ((r * 23 + Math.abs(xCursor)) % 38) : 98 + ((r * 41 + Math.abs(xCursor)) % 68));
          const pad = stonePat === 'coastal_brick' ? 3.5 : 4.5;
          const bx = xCursor + pad;
          const by = y + pad;
          const bw = blockW - pad * 2;
          const bh = stH - pad * 2;

          const baseCol = stonePalette[Math.abs(r * 13 + xCursor) % stonePalette.length];
          const gStone = dCtx.createLinearGradient(bx, by, bx + bw, by + bh);
          gStone.addColorStop(0.0, baseCol);
          gStone.addColorStop(0.6, styleObj.stoneHex);
          gStone.addColorStop(1.0, stonePat === 'elven_marble' ? '#94a3b8' : '#1e293b');
          dCtx.fillStyle = gStone;
          dCtx.fillRect(bx, by, bw, bh);

          // Margen tallado y bisel iluminado
          dCtx.fillStyle = stonePat === 'elven_marble' ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.22)';
          dCtx.fillRect(bx, by, bw, 5);
          dCtx.fillRect(bx, by, 5, bh);
          dCtx.fillStyle = 'rgba(0,0,0,0.46)';
          dCtx.fillRect(bx, by + bh - 5, bw, 5);
          dCtx.fillRect(bx + bw - 5, by, 5, bh);

          // Detalle único por patrón de piedra
          if (stonePat === 'basalt_rune' && (r + Math.floor(xCursor / 64)) % 4 === 0 && bw > 40) {
            // Veta de bronce/lava en piedra enana
            dCtx.strokeStyle = 'rgba(249,115,22,0.55)';
            dCtx.lineWidth = 2.5;
            dCtx.strokeRect(bx + 11, by + 9, bw - 22, bh - 18);
          } else if (stonePat === 'fortress_ashlar' && bw > 36 && bh > 22) {
            dCtx.strokeStyle = 'rgba(15,23,42,0.45)';
            dCtx.lineWidth = 2;
            dCtx.strokeRect(bx + 7, by + 6, bw - 14, bh - 12);
            dCtx.fillStyle = 'rgba(203,213,225,0.45)';
            dCtx.fillRect(bx + 10, by + 9, 4, 4);
            dCtx.fillRect(bx + bw - 14, by + 9, 4, 4);
          } else if (bw > 24 && bh > 18) {
            dCtx.strokeStyle = 'rgba(0,0,0,0.22)';
            dCtx.lineWidth = 1.5;
            dCtx.strokeRect(bx + 7, by + 6, bw - 14, bh - 12);
          }

          // Veta mineral y grano de cantera
          if ((r + xCursor) % 3 === 0) {
            dCtx.strokeStyle = stonePat === 'elven_marble' ? 'rgba(45,212,191,0.26)' : 'rgba(241,245,249,0.20)';
            dCtx.lineWidth = 1.4;
            dCtx.beginPath();
            dCtx.moveTo(bx + 8, by + bh * 0.3);
            dCtx.lineTo(bx + bw * 0.5, by + bh * 0.55);
            dCtx.lineTo(bx + bw - 8, by + bh * 0.72);
            dCtx.stroke();
          }
          for (let k = 0; k < 22; k++) {
            dCtx.fillStyle = k % 2 === 0 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.13)';
            dCtx.fillRect(bx + Math.random() * bw, by + Math.random() * bh, 4, 4);
          }

          // Bump Map: Sillar almohadillado en 3 niveles
          bCtx.fillStyle = '#a4a4a4';
          bCtx.fillRect(bx, by, bw, bh);
          bCtx.fillStyle = '#d4d4d4';
          bCtx.fillRect(bx + 5, by + 5, Math.max(2, bw - 10), Math.max(2, bh - 10));
          bCtx.fillStyle = '#f8f8f8';
          bCtx.fillRect(bx + 10, by + 9, Math.max(2, bw - 20), Math.max(2, bh - 18));

          xCursor += blockW;
        }
      }

      // --- BANDA 4 (Y: 1536 - 2048): TABLAZÓN DE ROBLE + HERRAJES FORJADOS ---
      dCtx.fillStyle = '#1c0a02';
      dCtx.fillRect(0, 1536, size, 512);
      bCtx.fillStyle = '#101010';
      bCtx.fillRect(0, 1536, size, 512);

      const plankW = 64;
      for (let x = 0; x < size; x += plankW) {
        const gPlank = dCtx.createLinearGradient(x, 1536, x + plankW, 1536);
        gPlank.addColorStop(0.0, '#290e02');
        gPlank.addColorStop(0.18, styleObj.woodHex);
        gPlank.addColorStop(0.82, styleObj.woodHex);
        gPlank.addColorStop(1.0, '#180801');
        dCtx.fillStyle = gPlank;
        dCtx.fillRect(x + 3, 1536, plankW - 6, 512);

        // Vetas orgánicas de madera
        for (let v = 0; v < 14; v++) {
          dCtx.fillStyle = v % 3 === 0 ? 'rgba(255,220,180,0.08)' : 'rgba(0,0,0,0.24)';
          dCtx.fillRect(x + 6 + (v * 3.8), 1536 + ((x + v * 43) % 280), 2, 210);
        }

        bCtx.fillStyle = '#cccccc';
        bCtx.fillRect(x + 4, 1536, plankW - 8, 512);

        // Bandas de forja y remaches cuadrados/octogonales
        [1640, 1940].forEach(strapY => {
          dCtx.fillStyle = '#1e293b';
          dCtx.fillRect(x, strapY, plankW, 28);
          dCtx.fillStyle = 'rgba(255,255,255,0.18)';
          dCtx.fillRect(x, strapY, plankW, 3);
          dCtx.fillStyle = '#cbd5e1';
          dCtx.fillRect(x + plankW * 0.5 - 5, strapY + 9, 10, 10);

          bCtx.fillStyle = '#ffffff';
          bCtx.fillRect(x, strapY, plankW, 28);
        });
      }

      const atlasTex = new THREE.CanvasTexture(dCanvas);
      atlasTex.wrapS = atlasTex.wrapT = THREE.RepeatWrapping;
      atlasTex.anisotropy = 8;
      if (THREE.SRGBColorSpace) atlasTex.colorSpace = THREE.SRGBColorSpace;

      const bumpTex = new THREE.CanvasTexture(bCanvas);
      bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
      bumpTex.anisotropy = 8;

      // --- TEXTURA DE CALZADA EMPEDRADA 1024x1024 CON RIGOLA CENTRAL, ADOQUINES BISELADOS Y BORDILLOS ---
      const roadSize = 1024;
      const roadCanvas = document.createElement('canvas');
      const roadBumpCanvas = document.createElement('canvas');
      roadCanvas.width = roadCanvas.height = roadSize;
      roadBumpCanvas.width = roadBumpCanvas.height = roadSize;
      const rCtx = roadCanvas.getContext('2d');
      const rbCtx = roadBumpCanvas.getContext('2d');

      rCtx.fillStyle = '#17202b';
      rCtx.fillRect(0, 0, roadSize, roadSize);
      rbCtx.fillStyle = '#0c0c0c';
      rbCtx.fillRect(0, 0, roadSize, roadSize);

      const cobblePalette = [styleObj.roadHex, '#64748b', '#475569', '#78716c', '#94a3b8', '#57534e'];
      const curbW = 68;
      const gutterX0 = roadSize * 0.5 - 42;
      const gutterX1 = roadSize * 0.5 + 42;

      for (let y = 0; y < roadSize; y += 34) {
        const rowIdx = Math.floor(y / 34);
        const shift = (rowIdx % 2 === 0) ? 0 : 24;
        for (let x = curbW - shift; x < roadSize - curbW; x += 48) {
          const cx0 = Math.max(curbW + 2, x + 3);
          const cx1 = Math.min(roadSize - curbW - 2, x + 45);
          if (cx1 - cx0 < 10) continue;
          // Dejar libre la rigola central de losas
          if (cx1 > gutterX0 && cx0 < gutterX1) continue;

          const cw = cx1 - cx0;
          const ch = 28;
          const colC = cobblePalette[Math.abs(rowIdx * 17 + Math.floor(x / 13)) % cobblePalette.length];
          const gC = rCtx.createLinearGradient(cx0, y + 3, cx1, y + 3 + ch);
          gC.addColorStop(0.0, colC);
          gC.addColorStop(1.0, '#334155');
          rCtx.fillStyle = gC;
          rCtx.fillRect(cx0, y + 3, cw, ch);

          rCtx.fillStyle = 'rgba(255,255,255,0.20)';
          rCtx.fillRect(cx0, y + 3, cw, 3);
          rCtx.fillRect(cx0, y + 3, 3, ch);
          rCtx.fillStyle = 'rgba(0,0,0,0.36)';
          rCtx.fillRect(cx0, y + ch, cw, 3);

          // Musgo sutil ocasional en las juntas de la calzada
          if (((rowIdx * 31 + x) & 15) === 0) {
            rCtx.fillStyle = 'rgba(63,98,18,0.38)';
            rCtx.fillRect(cx0 - 2, y, Math.min(18, cw), 4);
          }

          rbCtx.fillStyle = '#bdbdbd';
          rbCtx.fillRect(cx0, y + 3, cw, ch);
          rbCtx.fillStyle = '#ececec';
          rbCtx.fillRect(cx0 + 4, y + 6, Math.max(2, cw - 8), Math.max(2, ch - 6));
        }
      }

      // Canaleta / rigola central de grandes losas y tacos en rombo
      for (let gy = 0; gy < roadSize; gy += 85.333) {
        const ly = Math.round(gy) + 3;
        const lh = 79;
        rCtx.fillStyle = styleObj.curbHex;
        rCtx.fillRect(gutterX0 + 4, ly, 76, lh);
        rCtx.strokeStyle = 'rgba(255,255,255,0.22)';
        rCtx.lineWidth = 2;
        rCtx.strokeRect(gutterX0 + 6, ly + 2, 72, lh - 4);
        // Rombo decorativo central tallado en la losa maestra
        const mcx = roadSize * 0.5, mcy = ly + lh * 0.5;
        rCtx.fillStyle = styleObj.roadHex;
        rCtx.beginPath();
        rCtx.moveTo(mcx, mcy - 16); rCtx.lineTo(mcx + 16, mcy);
        rCtx.lineTo(mcx, mcy + 16); rCtx.lineTo(mcx - 16, mcy);
        rCtx.closePath();
        rCtx.fill();

        rbCtx.fillStyle = '#dcdcdc';
        rbCtx.fillRect(gutterX0 + 4, ly, 76, lh);
        rbCtx.fillStyle = '#b0b0b0';
        rbCtx.fillRect(mcx - 10, mcy - 10, 20, 20);
      }

      // Grandes sillares de bordillo biselados en ambos márgenes
      for (let by = 0; by < roadSize; by += 128) {
        [0, roadSize - curbW].forEach(bx => {
          rCtx.fillStyle = styleObj.curbHex;
          rCtx.fillRect(bx + 2, by + 3, curbW - 4, 122);
          rCtx.fillStyle = 'rgba(255,255,255,0.26)';
          rCtx.fillRect(bx + 2, by + 3, curbW - 4, 5);
          rCtx.fillStyle = 'rgba(0,0,0,0.40)';
          rCtx.fillRect(bx + 2, by + 120, curbW - 4, 5);

          rbCtx.fillStyle = '#f5f5f5';
          rbCtx.fillRect(bx + 2, by + 3, curbW - 4, 122);
        });
      }

      const roadTex = new THREE.CanvasTexture(roadCanvas);
      roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
      roadTex.anisotropy = 8;
      if (THREE.SRGBColorSpace) roadTex.colorSpace = THREE.SRGBColorSpace;

      const roadBumpTex = new THREE.CanvasTexture(roadBumpCanvas);
      roadBumpTex.wrapS = roadBumpTex.wrapT = THREE.RepeatWrapping;
      roadBumpTex.anisotropy = 8;

      // --- MOSAICO MONUMENTAL DE PLAZA CENTRAL 1024x1024 (ADOQUINADO CONCÉNTRICO, AZULEJOS Y ROSA DE 8 PUNTAS) ---
      const pSize = 1024;
      const plazaCanvas = document.createElement('canvas');
      const plazaBumpCanvas = document.createElement('canvas');
      plazaCanvas.width = plazaCanvas.height = pSize;
      plazaBumpCanvas.width = plazaBumpCanvas.height = pSize;
      const pCtx = plazaCanvas.getContext('2d');
      const pbCtx = plazaBumpCanvas.getContext('2d');
      const pcx = pSize * 0.5, pcy = pSize * 0.5;
      const maxR = pSize * 0.485;

      pCtx.fillStyle = '#1b2430';
      pCtx.fillRect(0, 0, pSize, pSize);
      pbCtx.fillStyle = '#121212';
      pbCtx.fillRect(0, 0, pSize, pSize);

      if (styleObj.plazaAdoquin) {
        // Plaza andaluza: adoquín de granito a matajunta, cuadriculado por cintas de piedra clara cada ~4 m,
        // un anillo de losas alrededor de la fuente y un bordillo de losas grandes
        const pxm = pSize / 31.6; // píxeles por metro (el disco mide 31,6 m)
        const granito = ['#8d8a83', '#7f7c75', '#99958d', '#74716b', '#86827a', '#a19c92', '#6d6a64'];
        let semillaA = 9173;
        const azar = () => { semillaA = (semillaA * 16807) % 2147483647; return semillaA / 2147483647; };
        pCtx.fillStyle = '#4a4741'; pCtx.fillRect(0, 0, pSize, pSize);
        pbCtx.fillStyle = '#202020'; pbCtx.fillRect(0, 0, pSize, pSize);
        const aw = 0.42 * pxm, ah = 0.24 * pxm;
        for (let fila = 0, y = 0; y < pSize; fila++, y += ah) {
          const off = (fila % 2) * aw * 0.5;
          for (let x = -off; x < pSize; x += aw) {
            const w = aw - 1.6 - azar() * 1.2, h = ah - 1.6 - azar() * 1.0;
            pCtx.fillStyle = granito[Math.floor(azar() * granito.length)];
            pCtx.fillRect(x + 0.8, y + 0.8, w, h);
            pCtx.fillStyle = 'rgba(255,255,255,' + (0.05 + azar() * 0.08).toFixed(3) + ')';
            pCtx.fillRect(x + 0.8, y + 0.8, w, 1.3);
            const b = 160 + Math.floor(azar() * 60);
            pbCtx.fillStyle = 'rgb(' + b + ',' + b + ',' + b + ')';
            pbCtx.fillRect(x + 0.8, y + 0.8, w, h);
          }
        }
        // cintas de piedra clara (cuadrícula de 4 m), como en las plazas empedradas con verdugadas
        const cinta = 0.32 * pxm, paso = 4 * pxm;
        for (let c = pcx % paso; c < pSize; c += paso) {
          pCtx.fillStyle = '#d8d0bf'; pCtx.fillRect(c - cinta / 2, 0, cinta, pSize); pCtx.fillRect(0, c - cinta / 2, pSize, cinta);
          pbCtx.fillStyle = '#e6e6e6'; pbCtx.fillRect(c - cinta / 2, 0, cinta, pSize); pbCtx.fillRect(0, c - cinta / 2, pSize, cinta);
          pCtx.fillStyle = 'rgba(60,50,40,0.35)';
          for (let t = 0; t < pSize; t += 0.6 * pxm) { pCtx.fillRect(c - cinta / 2, t, cinta, 1.2); pCtx.fillRect(t, c - cinta / 2, 1.2, cinta); }
        }
        // anillo de losas alrededor de la fuente (r 4 a 5,4 m) y bordillo exterior de losas grandes
        const anillo = (r0, r1, n, color) => {
          for (let k = 0; k < n; k++) {
            const a0 = k / n * Math.PI * 2 + 0.01, a1 = (k + 1) / n * Math.PI * 2 - 0.01;
            [[pCtx, color], [pbCtx, '#ededed']].forEach(([cx, col]) => {
              cx.fillStyle = col; cx.beginPath();
              cx.moveTo(pcx + Math.cos(a0) * r0, pcy + Math.sin(a0) * r0); cx.lineTo(pcx + Math.cos(a0) * r1, pcy + Math.sin(a0) * r1);
              cx.lineTo(pcx + Math.cos(a1) * r1, pcy + Math.sin(a1) * r1); cx.lineTo(pcx + Math.cos(a1) * r0, pcy + Math.sin(a1) * r0);
              cx.closePath(); cx.fill();
            });
          }
        };
        anillo(3.9 * pxm, 5.4 * pxm, 28, '#ddd5c4');
        anillo(maxR - 0.9 * pxm, maxR, 64, '#cfc6b3');
      } else {
      // 1. Anillos concéntricos de adoquines trapeciales labrados en abanico
      const ringCount = 16;
      const minRingR = pSize * 0.13;
      const ringStep = (maxR * 0.90 - minRingR) / ringCount;
      for (let ri = 0; ri < ringCount; ri++) {
        const r0 = minRingR + ri * ringStep + 2;
        const r1 = r0 + ringStep - 4;
        const segs = Math.max(24, Math.round((2 * Math.PI * ((r0 + r1) * 0.5)) / 26));
        const dAng = (Math.PI * 2) / segs;
        const esCenefaAnillo = (ri === 5 || ri === 11);

        for (let s = 0; s < segs; s++) {
          const a0 = s * dAng + (ri % 2) * (dAng * 0.5) + 0.008;
          const a1 = (s + 1) * dAng + (ri % 2) * (dAng * 0.5) - 0.008;
          const x00 = pcx + Math.cos(a0) * r0, y00 = pcy + Math.sin(a0) * r0;
          const x10 = pcx + Math.cos(a0) * r1, y10 = pcy + Math.sin(a0) * r1;
          const x11 = pcx + Math.cos(a1) * r1, y11 = pcy + Math.sin(a1) * r1;
          const x01 = pcx + Math.cos(a1) * r0, y01 = pcy + Math.sin(a1) * r0;

          pCtx.fillStyle = esCenefaAnillo
            ? ((s % 2 === 0) ? styleObj.roofHex : styleObj.curbHex)
            : cobblePalette[(ri * 7 + s * 3) % cobblePalette.length];
          pCtx.beginPath();
          pCtx.moveTo(x00, y00); pCtx.lineTo(x10, y10);
          pCtx.lineTo(x11, y11); pCtx.lineTo(x01, y01);
          pCtx.closePath();
          pCtx.fill();

          pbCtx.fillStyle = esCenefaAnillo ? '#eaeaea' : '#cbcbcb';
          pbCtx.beginPath();
          pbCtx.moveTo(x00, y00); pbCtx.lineTo(x10, y10);
          pbCtx.lineTo(x11, y11); pbCtx.lineTo(x01, y01);
          pbCtx.closePath();
          pbCtx.fill();
        }
      }

      // 2. Cenefa perimetral exterior de grandes losas y azulejos en rombo
      const borderR0 = maxR * 0.905, borderR1 = maxR;
      const borderSegs = 48;
      for (let s = 0; s < borderSegs; s++) {
        const a0 = (s / borderSegs) * Math.PI * 2 + 0.006;
        const a1 = ((s + 1) / borderSegs) * Math.PI * 2 - 0.006;
        const am = (a0 + a1) * 0.5;
        const rm = (borderR0 + borderR1) * 0.5;

        pCtx.fillStyle = styleObj.curbHex;
        pCtx.beginPath();
        pCtx.moveTo(pcx + Math.cos(a0) * borderR0, pcy + Math.sin(a0) * borderR0);
        pCtx.lineTo(pcx + Math.cos(a0) * borderR1, pcy + Math.sin(a0) * borderR1);
        pCtx.lineTo(pcx + Math.cos(a1) * borderR1, pcy + Math.sin(a1) * borderR1);
        pCtx.lineTo(pcx + Math.cos(a1) * borderR0, pcy + Math.sin(a1) * borderR0);
        pCtx.closePath();
        pCtx.fill();

        // Azulejo en rombo incrustado en cada losa perimetral
        const rx = pcx + Math.cos(am) * rm, ry = pcy + Math.sin(am) * rm;
        const ux = Math.cos(am), uy = Math.sin(am);
        const tx = -uy, ty = ux;
        pCtx.fillStyle = (s % 2 === 0) ? styleObj.roofHex : styleObj.roofAltHex;
        pCtx.beginPath();
        pCtx.moveTo(rx + ux * 16, ry + uy * 16);
        pCtx.lineTo(rx + tx * 11, ry + ty * 11);
        pCtx.lineTo(rx - ux * 16, ry - uy * 16);
        pCtx.lineTo(rx - tx * 11, ry - ty * 11);
        pCtx.closePath();
        pCtx.fill();

        pbCtx.fillStyle = '#f2f2f2';
        pbCtx.beginPath();
        pbCtx.moveTo(pcx + Math.cos(a0) * borderR0, pcy + Math.sin(a0) * borderR0);
        pbCtx.lineTo(pcx + Math.cos(a0) * borderR1, pcy + Math.sin(a0) * borderR1);
        pbCtx.lineTo(pcx + Math.cos(a1) * borderR1, pcy + Math.sin(a1) * borderR1);
        pbCtx.lineTo(pcx + Math.cos(a1) * borderR0, pcy + Math.sin(a1) * borderR0);
        pbCtx.closePath();
        pbCtx.fill();
      }

      // 3. Rosa de los vientos / Estrella de mosaico de 8 puntas alrededor de la fuente central
      const starOuter = pSize * 0.27;
      const starInner = pSize * 0.135;
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        const angL = ang - Math.PI / 8;
        const angR = ang + Math.PI / 8;
        const tipX = pcx + Math.cos(ang) * starOuter;
        const tipY = pcy + Math.sin(ang) * starOuter;
        const inLX = pcx + Math.cos(angL) * starInner;
        const inLY = pcy + Math.sin(angL) * starInner;
        const inRX = pcx + Math.cos(angR) * starInner;
        const inRY = pcy + Math.sin(angR) * starInner;

        // Faceta clara de la punta de estrella
        pCtx.fillStyle = (k % 2 === 0) ? '#f8fafc' : styleObj.curbHex;
        pCtx.beginPath();
        pCtx.moveTo(pcx, pcy); pCtx.lineTo(inLX, inLY); pCtx.lineTo(tipX, tipY);
        pCtx.closePath();
        pCtx.fill();
        pCtx.strokeStyle = '#0f172a';
        pCtx.lineWidth = 2.5;
        pCtx.stroke();

        // Faceta contrastada en sombra/azulejo de la punta de estrella
        pCtx.fillStyle = (k % 2 === 0) ? styleObj.roofHex : styleObj.stoneHex;
        pCtx.beginPath();
        pCtx.moveTo(pcx, pcy); pCtx.lineTo(tipX, tipY); pCtx.lineTo(inRX, inRY);
        pCtx.closePath();
        pCtx.fill();
        pCtx.stroke();

        pbCtx.fillStyle = '#f5f5f5';
        pbCtx.beginPath();
        pbCtx.moveTo(pcx, pcy); pbCtx.lineTo(inLX, inLY); pCtx.lineTo(tipX, tipY); pCtx.lineTo(inRX, inRY);
        pbCtx.closePath();
        pbCtx.fill();
        pbCtx.strokeStyle = '#181818';
        pbCtx.lineWidth = 3;
        pbCtx.stroke();
      }

      } // fin del mosaico (estilos sin plazaAdoquin)

      const plazaTex = new THREE.CanvasTexture(plazaCanvas);
      plazaTex.wrapS = plazaTex.wrapT = THREE.ClampToEdgeWrapping;
      plazaTex.anisotropy = 8;
      if (THREE.SRGBColorSpace) plazaTex.colorSpace = THREE.SRGBColorSpace;

      const plazaBumpTex = new THREE.CanvasTexture(plazaBumpCanvas);
      plazaBumpTex.wrapS = plazaBumpTex.wrapT = THREE.ClampToEdgeWrapping;
      plazaBumpTex.anisotropy = 8;

      return { atlasTex, bumpTex, roadTex, roadBumpTex, plazaTex, plazaBumpTex };
    }

    // Textura de Cristal Emplomado Medieval (Romboidal) para Ventanas
    function createLeadedWindowTexture() {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d');

      const grad = ctx.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0.0, '#0c4a6e');
      grad.addColorStop(0.5, '#0284c7');
      grad.addColorStop(1.0, '#082f49');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);

      // Emplomado en rombos
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      const step = 32;
      for (let i = -256; i <= 512; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256);
        ctx.moveTo(i, 256); ctx.lineTo(i + 256, 0);
        ctx.stroke();
      }
      // Reflejo diagonal especular
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(0, 40); ctx.lineTo(140, 0); ctx.lineTo(220, 0); ctx.lineTo(0, 180);
      ctx.fill();

      return new THREE.CanvasTexture(c);
    }

    function createGlowTexture() {
      const glowCanvas = document.createElement('canvas');
      glowCanvas.width = glowCanvas.height = 256;
      const gCtx = glowCanvas.getContext('2d');
      const rad = gCtx.createRadialGradient(128, 128, 2, 128, 128, 128);
      rad.addColorStop(0.0, 'rgba(254, 240, 138, 0.9)');
      rad.addColorStop(0.45, 'rgba(245, 158, 11, 0.4)');
      rad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
      gCtx.fillStyle = rad;
      gCtx.fillRect(0, 0, 256, 256);
      return new THREE.CanvasTexture(glowCanvas);
    }

    // --- 4. ESCENA, CÁMARA Y RENDERIZADOR ---
  function setStat(id, value) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  const ATMOSPHERES = {
    day:    { glow: 0.5, window: 0.15, pool: 0.0,  plaza: 1.2, forge: 2.0 },
    golden: { glow: 3.2, window: 1.4,  pool: 0.85, plaza: 2.5, forge: 3.0 },
    night:  { glow: 5.0, window: 2.5,  pool: 1.0,  plaza: 3.8, forge: 4.0 }
  };

  // Un "kit" reúne texturas y materiales de UN estilo. Cada pueblo de ese estilo se crea con el kit.
  function createKit(styleKey) {
    const styleObj = (styleKey && ARCHITECTURAL_STYLES[styleKey]) || ARCHITECTURAL_STYLES.l2_fantasy;
    const kitState = { instances: new Set(), levels: { plaza: 1.2, forge: 2.0 } };

    const glowTex = createGlowTexture();
    const leadedGlassTex = createLeadedWindowTexture();

    const matAtlas = new THREE.MeshStandardMaterial({
      roughness: 0.78,
      metalness: 0.12,
      bumpScale: 0.085
    });
    // Doble cara: las mallas de calle se generan con el orden de vértices invertido
    // y, sin esto, solo se verían desde abajo.
    const matRoad = new THREE.MeshStandardMaterial({
      roughness: 0.82,
      metalness: 0.06,
      bumpScale: 0.075,
      side: THREE.DoubleSide
    });
    const matPlaza = new THREE.MeshStandardMaterial({
      roughness: 0.74,
      metalness: 0.08,
      bumpScale: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2
    });
    const matCurb = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.85 });
    const waterU = {
      uTime: { value: 0 },
      uCielo: { value: new THREE.Color('#bfe6f7') },
      uDetOn: { value: 0 }
    };
    let waterNormTex = null;
    let waterDetTex = null;
    if (typeof THREE !== 'undefined' && THREE.DataTexture) {
      waterNormTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
      waterNormTex.wrapS = waterNormTex.wrapT = THREE.RepeatWrapping;
      waterNormTex.needsUpdate = true;
      waterDetTex = new THREE.DataTexture(new Uint8Array([128, 180, 195, 255]), 1, 1);
      waterDetTex.wrapS = waterDetTex.wrapT = THREE.RepeatWrapping;
      waterDetTex.needsUpdate = true;
    }
    if (typeof document !== 'undefined' && typeof THREE !== 'undefined' && THREE.TextureLoader) {
      try {
        const loader = new THREE.TextureLoader();
        const normLoaded = loader.load(rutaMundos('assets/agua/waternormals.jpg'), () => {
          normLoaded.wrapS = normLoaded.wrapT = THREE.RepeatWrapping;
          if (THREE.NoColorSpace) normLoaded.colorSpace = THREE.NoColorSpace;
          waterNormTex = normLoaded;
        });
        normLoaded.wrapS = normLoaded.wrapT = THREE.RepeatWrapping;
        if (THREE.NoColorSpace) normLoaded.colorSpace = THREE.NoColorSpace;
        waterNormTex = normLoaded;

        const detLoaded = loader.load(rutaMundos('assets/texturas/agua/t03.jpg'), () => {
          detLoaded.wrapS = detLoaded.wrapT = THREE.RepeatWrapping;
          if (THREE.SRGBColorSpace) detLoaded.colorSpace = THREE.SRGBColorSpace;
          waterDetTex = detLoaded;
          waterU.uDetOn.value = 1;
        });
        detLoaded.wrapS = detLoaded.wrapT = THREE.RepeatWrapping;
        if (THREE.SRGBColorSpace) detLoaded.colorSpace = THREE.SRGBColorSpace;
        waterDetTex = detLoaded;
      } catch (_) { /* entorno sin cargador de texturas */ }
    }
    const matWater = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide
    });
    if (THREE.ShaderChunk) {
      matWater.onBeforeCompile = shader => {
        shader.uniforms.uTime = waterU.uTime;
        shader.uniforms.tNorm = { value: waterNormTex };
        shader.uniforms.tAguaDet = { value: waterDetTex };
        shader.uniforms.uDetOn = waterU.uDetOn;
        shader.uniforms.uAguaHonda = { value: new THREE.Color('#1f5f74') };
        shader.uniforms.uAguaClara = { value: new THREE.Color('#3aa0b8') };
        shader.uniforms.uCielo = waterU.uCielo;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vMundo;\nvarying vec3 vMundo3;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMundo = (modelMatrix * vec4(transformed, 1.0)).xz;\n  vMundo3 = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vMundo;\nvarying vec3 vMundo3;\nuniform float uTime;\nuniform sampler2D tNorm;\nuniform sampler2D tAguaDet;\nuniform float uDetOn;\nuniform vec3 uAguaHonda;\nuniform vec3 uAguaClara;\nuniform vec3 uCielo;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec2 p = vMundo;
            float o1 = sin(p.x * 0.35 + uTime * 0.9) + sin(p.y * 0.42 - uTime * 0.7);
            float o2 = sin((p.x + p.y) * 0.9 + uTime * 1.6) + sin((p.x - p.y) * 0.7 - uTime * 1.2);
            vec2 n1 = texture2D(tNorm, p * 0.035 + vec2(uTime * 0.010, uTime * 0.006)).rg * 2.0 - 1.0;
            vec2 n2 = texture2D(tNorm, p * 0.07 - vec2(uTime * 0.008, uTime * 0.013)).rg * 2.0 - 1.0;
            vec2 nrm = (n1 + n2) * 0.5;
            float rizo = clamp(0.5 + 0.2 * o1 + 0.1 * o2 + 0.35 * dot(nrm, vec2(0.7, 0.7)), 0.0, 1.0);
            vec3 agua = mix(uAguaHonda, uAguaClara, rizo);
            agua *= 1.0 + 0.12 * dot(nrm, vec2(0.7, 0.7));
            if (uDetOn > 0.5) {
              vec3 detAgua = texture2D(tAguaDet, p * 0.08 + nrm * 0.03 + vec2(uTime * 0.010, -uTime * 0.007)).rgb;
              float dCamAgua = length(cameraPosition - vMundo3);
              float pesoDet = 0.26 * (1.0 - smoothstep(45.0, 160.0, dCamAgua));
              agua = mix(agua, agua * 0.58 + detAgua * 0.62, pesoDet);
            }
            float fino = sin(p.x * 1.7 + uTime * 1.1) * sin(p.y * 1.5 - uTime * 0.9);
            agua += vec3(0.04 * fino + smoothstep(1.4, 1.9, o1 + 0.5 * o2) * 0.08);
            #ifdef USE_COLOR
              agua = mix(agua, vec3(0.92, 0.97, 1.0), smoothstep(0.45, 1.0, vColor.r));
            #endif
            vec3 vista = normalize(cameraPosition - vMundo3);
            float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(vista.y, 0.0, 1.0), 4.0);
            agua = mix(agua, uCielo, clamp(fresnel * 0.85, 0.0, 0.9));
            diffuseColor.rgb = agua;
            #ifdef USE_COLOR
              diffuseColor.a *= vColor.g;
            #endif`);
      };
    }
    const matFoliage = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0.05 });
    const matSilueta = new THREE.MeshLambertMaterial({ color: '#ffffff' });   // siluetas de árboles lejanos (color por instancia)
    const matTrunk = new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.9 });
    const matIron = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.38, metalness: 0.88 });
    const matGlassGlow = new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 3.0, roughness: 0.15 });
    const matMagicCrystal = new THREE.MeshStandardMaterial({ color: '#e0f2fe', emissive: '#38bdf8', emissiveIntensity: 2.5, roughness: 0.1, metalness: 0.5 });
    const matWindowGlass = new THREE.MeshStandardMaterial({
      map: leadedGlassTex,
      bumpMap: leadedGlassTex,
      bumpScale: 0.02,
      emissive: '#0284c7',
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.75
    });
    const matLightPool = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const matRock = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.05 });
    const matGuijarro = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0.06, flatShading: true });
    const matCloth = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 });
    const matSignWood = new THREE.MeshStandardMaterial({ color: '#5c3a1e', roughness: 0.85 });
    const matBanner = new THREE.MeshStandardMaterial({ color: styleObj.roofHex || '#b91c1c', roughness: 0.72 });
    const matTerracotta = new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.86, metalness: 0.05 });
    const STREET_TEXTURES = [
      { id: 't01', label: 'Adoquín Río (T-01)', path: 'assets/texturas/suelo/t01.jpg' },
      { id: 't02', label: 'Loseta Cuadrada (T-02)', path: 'assets/texturas/suelo/t02.jpg' },
      { id: 't03', label: 'Tierra y Grava (T-03)', path: 'assets/texturas/suelo/t03.jpg' },
      { id: 't04', label: 'Sendero Rocoso (T-04)', path: 'assets/texturas/suelo/t04.jpg' },
      { id: 't05', label: 'Calzada con Musgo (T-05)', path: 'assets/texturas/suelo/t05.jpg' },
      { id: 't06', label: 'Empedrado Rústico (T-06)', path: 'assets/texturas/suelo/t06.jpg' },
      { id: 't07', label: 'Camino Polvoriento (T-07)', path: 'assets/texturas/suelo/t07.jpg' },
      { id: 't08', label: 'Calzada Antigua (T-08)', path: 'assets/texturas/suelo/t08.jpg' },
      { id: 't09', label: 'Lajas Grandes (T-09)', path: 'assets/texturas/suelo/t09.jpg' },
      { id: 't10', label: 'Piedra Rota (T-10)', path: 'assets/texturas/suelo/t10.jpg' }
    ];
    const streetTexCache = new Map();
    const streetMatCache = new Map();
    const resolveStreetTextureId = (cfg) => {
      const sel = (cfg && cfg.streetTexture) || 'auto';
      if (sel === 'atlas') return 'atlas';
      if (sel !== 'auto') return sel;
      const prng = new PRNG(((cfg && cfg.seed) || 77420) ^ 0x5f3759df);
      return STREET_TEXTURES[Math.floor(prng.next() * STREET_TEXTURES.length)].id;
    };
    const getStreetMaterialById = (texId, opts = {}) => {
      if (!texId || texId === 'atlas') return matAtlas;
      const alphaBorde = opts.alphaBorde !== false;
      const cacheKey = texId + (alphaBorde ? ':borde' : ':solido');
      if (streetMatCache.has(cacheKey)) return streetMatCache.get(cacheKey);
      const entry = STREET_TEXTURES.find(t => t.id === texId);
      if (!entry) return matAtlas;
      let tex = streetTexCache.get(texId);
      if (!tex && typeof THREE !== 'undefined' && THREE.TextureLoader) {
        tex = new THREE.TextureLoader().load(rutaMundos(entry.path));
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        streetTexCache.set(texId, tex);
      }
      if (!tex && typeof THREE !== 'undefined' && THREE.DataTexture) {
        tex = new THREE.DataTexture(new Uint8Array([165, 158, 148, 255]), 1, 1);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.needsUpdate = true;
      }
      const MatCallePbr = THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial;
      const matOpts = Object.assign({
        map: tex || null,
        bumpMap: tex || null,
        bumpScale: 0.24,
        color: '#e2e8f0',
        roughness: 0.84,
        metalness: 0.03,
        side: THREE.DoubleSide
      }, THREE.MeshPhysicalMaterial ? { clearcoat: 0.14, clearcoatRoughness: 0.28 } : {},
      alphaBorde ? {
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4
      } : {});
      const m = new MatCallePbr(matOpts);
      if (alphaBorde) {
        m.userData = Object.assign(m.userData || {}, { alphaBorde: true, texId });
        m.customProgramCacheKey = () => 'calle-urbana-borde-' + texId;
        m.onBeforeCompile = shader => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float aCalleFade;\nvarying vec3 vCalleWorld;\nvarying vec2 vCalleUv;\nvarying float vCalleFade;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCalleWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCalleUv = uv;\nvCalleFade = aCalleFade;');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', [
              '#include <common>',
              'varying vec3 vCalleWorld;',
              'varying vec2 vCalleUv;',
              'varying float vCalleFade;',
              'float calleHash2(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 43.21); return fract(p.x * p.y); }',
              'float calleNoise2(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(calleHash2(i), calleHash2(i + vec2(1.0, 0.0)), u.x), mix(calleHash2(i + vec2(0.0, 1.0)), calleHash2(i + vec2(1.0, 1.0)), u.x), u.y); }'
            ].join('\n'))
            .replace('#include <color_fragment>', [
              '#include <color_fragment>',
              'float dB = min(vCalleUv.x, 1.0 - vCalleUv.x);',
              'float nB = (calleNoise2(vCalleWorld.xz * 0.65 + 1.7) * 0.65 + calleNoise2(vCalleWorld.xz * 2.1 - 3.4) * 0.35 - 0.5) * 0.095;',
              'float edgeAlpha = smoothstep(0.015, 0.145, dB + nB) * clamp(vCalleFade, 0.0, 1.0);',
              'float dustMix = smoothstep(0.22, 0.04, dB) * 0.28;',
              'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.52, 0.45), dustMix);',
              'diffuseColor.a *= edgeAlpha;'
            ].join('\n'));
        };
      }
      streetMatCache.set(cacheKey, m);
      return m;
    };
    const materialCallePara = (cfg, opts = {}) => {
      const texId = resolveStreetTextureId(cfg);
      return texId === 'atlas' ? matAtlas : getStreetMaterialById(texId, opts);
    };
    const hedgeTexCache = new Map();
    const hedgeMatCache = new Map();
    const getHedgeMaterialById = (texId) => {
      if (hedgeMatCache.has(texId)) return hedgeMatCache.get(texId);
      const entry = HEDGE_TEXTURES.find(t => t.id === texId);
      if (!entry) return matFoliage;
      let tex = hedgeTexCache.get(texId);
      if (!tex && typeof THREE !== 'undefined' && THREE.TextureLoader) {
        tex = new THREE.TextureLoader().load(rutaMundos(entry.path), t => { t.needsUpdate = true; });
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        hedgeTexCache.set(texId, tex);
      }
      const m = new THREE.MeshStandardMaterial({
        map: tex || null,
        bumpMap: tex || null,
        bumpScale: 0.14,
        color: '#ffffff',
        side: THREE.FrontSide,
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.02
      });
      hedgeMatCache.set(texId, m);
      return m;
    };
    const roofTexCache = new Map();
    const roofMatCache = new Map();
    const getRoofTextureById = (texId) => {
      if (roofTexCache.has(texId)) return roofTexCache.get(texId);
      const entry = ROOF_TEXTURES.find(t => t.id === texId);
      if (!entry) return null;
      let tex = null;
      if (typeof THREE !== 'undefined' && THREE.TextureLoader) {
        tex = new THREE.TextureLoader().load(rutaMundos(entry.path), t => { t.needsUpdate = true; });
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        roofTexCache.set(texId, tex);
      }
      return tex;
    };
    const getRoofMaterialById = (texId, staticTintHex) => {
      const clave = texId + '|' + (staticTintHex || 'inst');
      if (roofMatCache.has(clave)) return roofMatCache.get(clave);
      const entry = ROOF_TEXTURES.find(t => t.id === texId);
      if (!entry) return matAtlas;
      const tex = getRoofTextureById(texId);
      const m = new THREE.MeshStandardMaterial({
        map: tex || null,
        bumpMap: tex || null,
        bumpScale: 0.09,
        color: staticTintHex || '#ffffff',
        roughness: texId === 't05' ? 0.56 : 0.78,
        metalness: texId === 't05' ? 0.25 : 0.08
      });
      // En tejados de colores (azul L2, turquesa élfico, rojo comercio…), desatura suavemente la base
      // cuando vColor tiene color vivo para que las tejas reales tomen el tono sin quedar apagadas.
      if (!staticTintHex && THREE.ShaderChunk) {
        m.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
              float _rLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
              float _rSat = max(vColor.r, max(vColor.g, vColor.b)) - min(vColor.r, min(vColor.g, vColor.b));
              vec3 _rBase = mix(diffuseColor.rgb, vec3(min(1.0, _rLum * 1.45)), smoothstep(0.06, 0.25, _rSat));
              diffuseColor.rgb = _rBase * vColor.rgb;
              diffuseColor.a *= vColor.a;
            #endif`
          );
        };
      }
      roofMatCache.set(clave, m);
      return m;
    };
    const getStyleStaticRoofMaterial = () => {
      const s = STYLE_STATIC_ROOFS[styleKey] || STYLE_STATIC_ROOFS.l2_fantasy;
      return getRoofMaterialById(s.tex, s.tint);
    };
    const stoneTexCache = new Map();
    const stoneMatCache = new Map();
    const getStoneMaterialById = (texId) => {
      const id = texId || 't01';
      if (stoneMatCache.has(id)) return stoneMatCache.get(id);
      const entry = STONE_TEXTURES.find(t => t.id === id);
      if (!entry) return matAtlas;
      let tex = stoneTexCache.get(id);
      if (!tex && typeof THREE !== 'undefined' && THREE.TextureLoader) {
        tex = new THREE.TextureLoader().load(rutaMundos(entry.path), t => { t.needsUpdate = true; });
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        stoneTexCache.set(id, tex);
      }
      const m = new THREE.MeshStandardMaterial({
        map: tex || null,
        bumpMap: tex || null,
        bumpScale: 0.085,
        color: '#e2e8f0',
        roughness: 0.85,
        metalness: 0.06
      });
      stoneMatCache.set(id, m);
      return m;
    };
    const getBridgeWallMaterial = () => {
      const texId = STYLE_STONE_WALL_TEX[styleKey] || 't01';
      return getStoneMaterialById(texId);
    };
    const getBridgeRoadMaterial = (cfg) => {
      const texId = resolveStreetTextureId(cfg);
      if (texId && texId !== 'atlas') return getStreetMaterialById(texId, { alphaBorde: false });
      const seed = Math.abs(Math.floor((cfg && cfg.seed) || 1));
      return getStreetMaterialById(STREET_TEXTURES[seed % STREET_TEXTURES.length].id, { alphaBorde: false });
    };
    const pickHouseRoof = (h, idx) => {
      const pal = STYLE_ROOF_VARIANTS[styleKey] || STYLE_ROOF_VARIANTS.l2_fantasy;
      const r = hash01(h.x * 1.37 + 19, h.z * 0.83 - 11);
      const i = (Math.floor(r * pal.length) + (idx % pal.length)) % pal.length;
      return pal[i];
    };
    const kitGeos = new Set();
    let kitProto = null;

    // --- 5. COMBINADOR DE GEOMETRÍAS Y CONSTRUCTORES ARQUITECTÓNICOS HD ---
    function mapUVBand(geom, vMin, vMax) {
      const uv = geom.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setY(i, vMin + uv.getY(i) * (vMax - vMin));
      }
      uv.needsUpdate = true;
    }

    function tileBoxUV(geom, tileSize = 3.2) {
      const pos = geom.attributes.position;
      let norm = geom.attributes.normal;
      if (!norm) { geom.computeVertexNormals(); norm = geom.attributes.normal; }
      const uv = geom.attributes.uv;
      if (!pos || !uv) return geom;
      const s = 1 / Math.max(0.25, tileSize);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const ax = Math.abs(norm ? norm.getX(i) : 0);
        const ay = Math.abs(norm ? norm.getY(i) : 1);
        const az = Math.abs(norm ? norm.getZ(i) : 0);
        if (ay >= ax && ay >= az) {
          uv.setXY(i, x * s, z * s);
        } else if (az >= ax) {
          uv.setXY(i, x * s, y * s);
        } else {
          uv.setXY(i, z * s, y * s);
        }
      }
      uv.needsUpdate = true;
      return geom;
    }

    // Fusiona un array de BufferGeometries en una sola malla optimizada sin requerir librerías externas
    function mergeGeometriesList(geoms) {
      let totalVerts = 0;
      let totalIndices = 0;
      geoms.forEach(g => {
        totalVerts += g.attributes.position.count;
        totalIndices += g.index ? g.index.count : g.attributes.position.count;
      });

      const posArr = new Float32Array(totalVerts * 3);
      const normArr = new Float32Array(totalVerts * 3);
      const uvArr = new Float32Array(totalVerts * 2);
      const idxArr = new Uint32Array(totalIndices);

      let vOffset = 0;
      let iOffset = 0;

      geoms.forEach(g => {
        const pos = g.attributes.position;
        const norm = g.attributes.normal;
        const uv = g.attributes.uv;
        const count = pos.count;

        posArr.set(pos.array, vOffset * 3);
        if (norm) normArr.set(norm.array, vOffset * 3);
        if (uv) uvArr.set(uv.array, vOffset * 2);

        if (g.index) {
          const indices = g.index.array;
          for (let i = 0; i < indices.length; i++) {
            idxArr[iOffset + i] = indices[i] + vOffset;
          }
          iOffset += indices.length;
        } else {
          for (let i = 0; i < count; i++) {
            idxArr[iOffset + i] = vOffset + i;
          }
          iOffset += count;
        }
        vOffset += count;
        g.dispose();
      });

      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
      return merged;
    }

    // 5.1 Muro con Sillería de Esquina en Relieve (Quoins) y Viga Maestra Superior
    function createDetailedWallGeometry(W, H, D) {
      const parts = [];

      // Cuerpo central de estuco y entramado
      const core = new THREE.BoxGeometry(W, H, D);
      mapUVBand(core, 0.50, 0.75);
      parts.push(core);

      // Faja de piedra divisoria de forjado (Cornisa entre plantas)
      const ledge = new THREE.BoxGeometry(W + 0.24, 0.22, D + 0.24);
      ledge.translate(0, H * 0.5 - 0.11, 0);
      mapUVBand(ledge, 0.25, 0.50);
      parts.push(ledge);

      // Sillares de esquina dentados (Quoins) alternando largo y corto en las 4 esquinas
      const qLevels = 5;
      const qH = (H - 0.24) / qLevels;
      const corners = [
        { sx: -1, sz: -1 },
        { sx:  1, sz: -1 },
        { sx: -1, sz:  1 },
        { sx:  1, sz:  1 }
      ];

      for (let i = 0; i < qLevels; i++) {
        const y = -H * 0.5 + qH * 0.5 + i * qH;
        const even = i % 2 === 0;
        const qw = even ? 0.55 : 0.36;
        const qd = even ? 0.36 : 0.55;

        corners.forEach(c => {
          const quoin = new THREE.BoxGeometry(qw, qH - 0.03, qd);
          quoin.translate(
            c.sx * (W * 0.5 - qw * 0.5 + 0.08),
            y,
            c.sz * (D * 0.5 - qd * 0.5 + 0.08)
          );
          mapUVBand(quoin, 0.25, 0.50); // Banda Piedra
          parts.push(quoin);
        });
      }

      return mergeGeometriesList(parts);
    }

    // 5.2 Ventana Compuesta HD: Repisa de piedra, dintel, marco profundo, parteluz en cruz y contraventanas
    function createDetailedWindowFrameGeometry() {
      const parts = [];
      const w = 1.25, h = 1.48;

      // 1. Repisa / Vierteaguas de piedra tallada inferior con ménsulas
      const sill = new THREE.BoxGeometry(w + 0.42, 0.16, 0.44);
      sill.translate(0, -h * 0.5 - 0.06, 0.08);
      mapUVBand(sill, 0.25, 0.50);
      parts.push(sill);

      [-0.52, 0.52].forEach(cx => {
        const corbel = new THREE.BoxGeometry(0.16, 0.18, 0.32);
        corbel.translate(cx, -h * 0.5 - 0.20, 0.04);
        mapUVBand(corbel, 0.25, 0.50);
        parts.push(corbel);
      });

      // 2. Dintel superior de piedra con clave central resaltada
      const lintel = new THREE.BoxGeometry(w + 0.36, 0.22, 0.38);
      lintel.translate(0, h * 0.5 + 0.08, 0.05);
      mapUVBand(lintel, 0.25, 0.50);
      parts.push(lintel);

      const keystone = new THREE.BoxGeometry(0.28, 0.30, 0.44);
      keystone.translate(0, h * 0.5 + 0.10, 0.07);
      mapUVBand(keystone, 0.25, 0.50);
      parts.push(keystone);

      // 3. Marco perimetral y parteluz en cruz (Mullions de madera)
      const jambL = new THREE.BoxGeometry(0.12, h, 0.32); jambL.translate(-w * 0.5, 0, 0.02); mapUVBand(jambL, 0.0, 0.25);
      const jambR = new THREE.BoxGeometry(0.12, h, 0.32); jambR.translate( w * 0.5, 0, 0.02); mapUVBand(jambR, 0.0, 0.25);
      const mullV = new THREE.BoxGeometry(0.08, h, 0.28); mullV.translate(0, 0, 0.04); mapUVBand(mullV, 0.0, 0.25);
      const mullH = new THREE.BoxGeometry(w, 0.08, 0.28); mullH.translate(0, 0.12, 0.04); mapUVBand(mullH, 0.0, 0.25);
      parts.push(jambL, jambR, mullV, mullH);

      // 4. Contraventanas de madera abiertas a ambos lados
      [-1, 1].forEach(side => {
        const shutter = new THREE.BoxGeometry(0.42, h - 0.06, 0.08);
        shutter.rotateY(side * -0.28);
        shutter.translate(side * (w * 0.5 + 0.26), 0, 0.12);
        mapUVBand(shutter, 0.0, 0.25);
        parts.push(shutter);
      });

      return mergeGeometriesList(parts);
    }

    // 5.3 Puerta Medieval Compuesta HD: Escalones de piedra, jambas de sillería, dintel, tablones y herrajes
    function createDetailedDoorGeometry() {
      const parts = [];
      const w = 1.45, h = 2.28;

      // 1. Escalinata de piedra de entrada (2 peldaños)
      const step1 = new THREE.BoxGeometry(w + 0.9, 0.20, 0.85);
      step1.translate(0, -h * 0.5 + 0.10, 0.32);
      mapUVBand(step1, 0.25, 0.50);
      const step2 = new THREE.BoxGeometry(w + 0.6, 0.20, 0.52);
      step2.translate(0, -h * 0.5 + 0.28, 0.18);
      mapUVBand(step2, 0.25, 0.50);
      parts.push(step1, step2);

      // 2. Jambas de bloques de piedra y gran dintel superior
      [-1, 1].forEach(side => {
        for (let b = 0; b < 4; b++) {
          const bw = (b % 2 === 0) ? 0.34 : 0.26;
          const block = new THREE.BoxGeometry(bw, h / 4 - 0.02, 0.42);
          block.translate(side * (w * 0.5 + 0.12), -h * 0.375 + b * (h / 4), 0.04);
          mapUVBand(block, 0.25, 0.50);
          parts.push(block);
        }
      });

      const archLintel = new THREE.BoxGeometry(w + 0.68, 0.34, 0.48);
      archLintel.translate(0, h * 0.5 + 0.14, 0.06);
      mapUVBand(archLintel, 0.25, 0.50);
      const archKey = new THREE.BoxGeometry(0.36, 0.44, 0.54);
      archKey.translate(0, h * 0.5 + 0.18, 0.08);
      mapUVBand(archKey, 0.25, 0.50);
      parts.push(archLintel, archKey);

      // 3. Hoja de madera maciza con travesaños
      const leaf = new THREE.BoxGeometry(w, h, 0.24);
      mapUVBand(leaf, 0.0, 0.25);
      parts.push(leaf);

      [-0.55, 0.55].forEach(by => {
        const brace = new THREE.BoxGeometry(w - 0.1, 0.14, 0.30);
        brace.translate(0, by, 0.02);
        mapUVBand(brace, 0.0, 0.25);
        parts.push(brace);
      });

      return mergeGeometriesList(parts);
    }

    function mapRoofSlopeUV(geom, scale = 2.2) {
      const pos = geom.attributes.position;
      let norm = geom.attributes.normal;
      if (!norm) { geom.computeVertexNormals(); norm = geom.attributes.normal; }
      const uv = geom.attributes.uv || new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        let nx = norm ? norm.getX(i) : 0, ny = norm ? norm.getY(i) : 1, nz = norm ? norm.getZ(i) : 0;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const hLen = Math.hypot(nx, nz);
        if (hLen > 0.1 && ny > 0.1 && Math.abs(nz) < 0.25) {
          const tx = -nz / hLen, tz = nx / hLen;
          const ux = -nx * ny / hLen, uy = hLen, uz = -nz * ny / hLen;
          uv.setXY(i, (x * tx + z * tz) / scale, (x * ux + y * uy + z * uz) / scale);
        } else if (Math.abs(nz) >= 0.5) {
          uv.setXY(i, x / scale, y / scale);
        } else {
          uv.setXY(i, z / scale, y / scale);
        }
      }
      if (!geom.attributes.uv) geom.setAttribute('uv', uv);
      uv.needsUpdate = true;
      return geom;
    }

    function mapConeRoofUV(geom, repU = 4, repV = 2) {
      const uv = geom.attributes.uv;
      if (!uv) return geom;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * repU, uv.getY(i) * repV);
      }
      uv.needsUpdate = true;
      return geom;
    }

    // 5.4 Cubierta a dos aguas (tejado con textura real y cabrios de madera separados)
    function createRoofShellGeometry(width, depth, ridgeH, overX, overZ, thick) {
      const hw = width * 0.5, slope = ridgeH / hw, drop = slope * overX, totD = depth + overZ * 2.0;

      const shape = new THREE.Shape();
      shape.moveTo(0, ridgeH + thick);
      shape.lineTo(-hw - overX, -drop + thick);
      shape.lineTo(-hw - overX, -drop);
      shape.lineTo(-hw, 0.0);
      shape.lineTo(0, ridgeH);
      shape.lineTo(hw, 0.0);
      shape.lineTo(hw + overX, -drop);
      shape.lineTo(hw + overX, -drop + thick);
      shape.closePath();

      const roofShell = new THREE.ExtrudeGeometry(shape, { steps: 1, depth: totD, bevelEnabled: false });
      roofShell.translate(0, 0, -totD * 0.5);
      roofShell.computeVertexNormals();
      mapRoofSlopeUV(roofShell, 2.2);
      return roofShell;
    }

    function createRoofTrimGeometry(width, depth, ridgeH, overX, overZ, thick) {
      const parts = [];
      const hw = width * 0.5, slope = ridgeH / hw, drop = slope * overX, totD = depth + overZ * 2.0;

      // Cabrios/Canecillos de madera bajo los aleros laterales y cumbrera
      const ridgeBeam = new THREE.BoxGeometry(0.28, 0.28, totD + 0.3);
      ridgeBeam.translate(0, ridgeH + thick, 0);
      mapUVBand(ridgeBeam, 0.0, 0.25);
      parts.push(ridgeBeam);

      for (let z = -totD * 0.45; z <= totD * 0.45; z += 1.25) {
        [-1, 1].forEach(side => {
          const rafter = new THREE.BoxGeometry(0.45, 0.16, 0.16);
          rafter.translate(side * (hw + overX * 0.55), -drop * 0.65, z);
          mapUVBand(rafter, 0.0, 0.25);
          parts.push(rafter);
        });
      }

      return mergeGeometriesList(parts);
    }

    function createRoofGeometry(width, depth, ridgeH, overX, overZ, thick) {
      const shell = createRoofShellGeometry(width, depth, ridgeH, overX, overZ, thick);
      const trim = createRoofTrimGeometry(width, depth, ridgeH, overX, overZ, thick);
      return mergeGeometriesList([shell, trim]);
    }

    // 5.5 Chimenea con corona escalonada de piedra y tiro cerámico
    function createDetailedChimneyGeometry() {
      const parts = [];
      const shaft = new THREE.BoxGeometry(0.92, 2.3, 0.92);
      mapUVBand(shaft, 0.25, 0.50);
      parts.push(shaft);

      const crown = new THREE.BoxGeometry(1.16, 0.24, 1.16);
      crown.translate(0, 1.18, 0);
      mapUVBand(crown, 0.25, 0.50);
      parts.push(crown);

      const pot = new THREE.CylinderGeometry(0.22, 0.26, 0.45, 8);
      pot.translate(0, 1.48, 0);
      mapUVBand(pot, 0.75, 1.00);
      parts.push(pot);

      return mergeGeometriesList(parts);
    }

    function createGableGeometry(width, ridgeH, thick) {
      const hw = width * 0.5;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, 0.0); shape.lineTo(hw, 0.0); shape.lineTo(0, ridgeH); shape.closePath();
      const geom = new THREE.ExtrudeGeometry(shape, { steps: 1, depth: thick, bevelEnabled: false });
      geom.translate(0, 0, -thick * 0.5);
      mapUVBand(geom, 0.50, 0.75);
      geom.computeVertexNormals();
      return geom;
    }

    function makeInstanced(geom, mat, maxCount, opts) {
      const safeCount = Math.max(1, maxCount);
      const mesh = new THREE.InstancedMesh(geom, mat, safeCount);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.count = maxCount;
      mesh.visible = maxCount > 0;
      mesh.castShadow = !opts || opts.castShadow !== false;
      mesh.receiveShadow = !opts || opts.receiveShadow !== false;
      mesh.frustumCulled = true;

      if (maxCount > 0) {
        const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
        const white = new THREE.Color(0xffffff);
        for (let i = 0; i < maxCount; i++) {
          mesh.setMatrixAt(i, zeroMat);
          mesh.setColorAt(i, white);
        }
      }
      return mesh;
    }

    // Une mallas estáticas opacas (calles, puentes, murallas, edificios, carteles) en una sola BufferGeometry
    // por (material, castShadow, receiveShadow), bajando ~270 llamadas de dibujo por pueblo a ~5.
    function compactarGruposEstaticos(grupos, excluidos) {
      const lotes = new Map();
      grupos.forEach(grp => {
        if (!grp) return;
        grp.updateMatrixWorld(true);
        grp.traverse(o => {
          if (!o.isMesh || excluidos.has(o) || o.children.length || !o.visible) return;
          if (!o.material || Array.isArray(o.material) || o.material.transparent) return;
          const g = o.geometry;
          if (!g || !g.attributes.position) return;
          const key = o.material.uuid + '|' + (o.castShadow ? 1 : 0) + '|' + (o.receiveShadow ? 1 : 0);
          if (!lotes.has(key)) lotes.set(key, { mat: o.material, cast: !!o.castShadow, recv: !!o.receiveShadow, items: [] });
          lotes.get(key).items.push(o);
        });
      });
      const mallas = [];
      const vTmp = new THREE.Vector3(), nMat = new THREE.Matrix3();
      lotes.forEach(lote => {
        let totalV = 0, totalI = 0;
        lote.items.forEach(o => {
          const g = o.geometry;
          if (!g.attributes.normal) g.computeVertexNormals();
          totalV += g.attributes.position.count;
          totalI += g.index ? g.index.count : g.attributes.position.count;
        });
        if (!totalV) return;
        const pos = new Float32Array(totalV * 3);
        const nrm = new Float32Array(totalV * 3);
        const uv = new Float32Array(totalV * 2);
        const idx = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
        let vOff = 0, iOff = 0;
        lote.items.forEach(o => {
          const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
          const cnt = P.count, mw = o.matrixWorld;
          nMat.getNormalMatrix(mw);
          for (let i = 0; i < cnt; i++) {
            const k = vOff + i;
            vTmp.fromBufferAttribute(P, i).applyMatrix4(mw);
            pos[k * 3] = vTmp.x; pos[k * 3 + 1] = vTmp.y; pos[k * 3 + 2] = vTmp.z;
            if (N) {
              vTmp.fromBufferAttribute(N, i).applyMatrix3(nMat).normalize();
              nrm[k * 3] = vTmp.x; nrm[k * 3 + 1] = vTmp.y; nrm[k * 3 + 2] = vTmp.z;
            }
            if (U) { uv[k * 2] = U.getX(i); uv[k * 2 + 1] = U.getY(i); }
          }
          if (g.index) {
            const I = g.index.array;
            for (let i = 0; i < I.length; i++) idx[iOff + i] = vOff + I[i];
            iOff += I.length;
          } else {
            for (let i = 0; i < cnt; i++) idx[iOff + i] = vOff + i;
            iOff += cnt;
          }
          vOff += cnt;
          if (!kitGeos.has(g) && !sharedTreeGeos.has(g) && g !== rockGeoCache) g.dispose();
          if (o.parent) o.parent.remove(o);
        });
        const merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        merged.setIndex(new THREE.BufferAttribute(idx, 1));
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, lote.mat);
        mesh.castShadow = lote.cast;
        mesh.receiveShadow = lote.recv;
        mallas.push(mesh);
      });
      return mallas;
    }

    // --- 6. MOTOR GENERADOR DE PUEBLOS LINEAGE 2 ---
    class LineageVillageWorld {
      constructor(scene, opts) {
        this.scene = scene;
        this.objects = [];
        this.colliders = [];
        this.animatedCrystals = [];
        this.waterMesh = null;
        this.cfg = null;
        this.riverWidth = 14.0;
        this.riverCauce = 9.0;
        this.riverBanco = 27.0;
        this.bridgeBounds = null; this.bridgeTopAt = null;
        this.sampleHousePos = new THREE.Vector3(-13, 2, 13);
        this.exitPaths = [];
        this.extraBridges = [];
        this.opts = opts || {};
        this.plazaLight = new THREE.PointLight('#38bdf8', kitState.levels.plaza, 55, 1.5);
        this.forgeLight = new THREE.PointLight('#f97316', kitState.levels.forge, 35, 1.5);
        kitState.instances.add(this);
      }

      // Reparte los árboles entre «cerca» y «lejos» según la distancia a la cámara (solo si el visor lo pide).
      // Se recalcula al moverse la cámara más de 1 m.
      updateTreeLod(camera) {
        if (!this.treeLod && !this._casasGLB) return;
        treeLodInv.copy(this.scene.matrixWorld).invert();
        treeLodCam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(treeLodInv);
        // Casas GLB: versión de cerca o de lejos según la distancia a la cámara
        if (this._casasGLB) this._casasGLB.actualizar(treeLodCam);
        if (!this.treeLod) return;
        const nivel = this.nivelArboles || 'cerca';
        if (this.treeLodPos && this.treeLodPos.distanceToSquared(treeLodCam) < 1 && this.treeLodNivel === nivel) return;
        this.treeLodPos = (this.treeLodPos || new THREE.Vector3()).copy(treeLodCam);
        this.treeLodNivel = nivel;
        this.treeLod.forEach(g => repartirArboles(g, treeLodCam.x, treeLodCam.z, nivel));
      }

      // Nivel de detalle de los árboles del pueblo ('cerca', 'silueta' o 'nada'); lo fija el visor según la distancia a la muralla
      setNivelArboles(nivel) {
        if (this.nivelArboles === nivel) return;
        this.nivelArboles = nivel;
        this.treeLodPos = null;   // se reparte en la próxima llamada a updateTreeLod
      }

      update(elapsed) {
        waterU.uTime.value = elapsed;
        for (let i = 0; i < this.animatedCrystals.length; i++) {
          const item = this.animatedCrystals[i];
          item.mesh.rotation.y = elapsed * 1.4 + item.phase;
          item.mesh.position.y = item.baseY + Math.sin(elapsed * 2.5 + item.phase) * 0.35;
        }
      }

      destroy() {
        this.clear();
        kitState.instances.delete(this);
      }

      clear() {
        this._genToken = (this._genToken || 0) + 1;
        this.extraBridges = [];
        this.hasForge = false;
        this.lightPoolMesh = null;
        this.lightPoolCount = 0;
        if (this.scene && !this.opts.noLights) {
          this.scene.remove(this.plazaLight);
          this.scene.remove(this.forgeLight);
        }
        this.objects.forEach(obj => {
          if (this.scene) this.scene.remove(obj);
          obj.traverse(c => {
            if (c.geometry && !kitGeos.has(c.geometry) && !sharedTreeGeos.has(c.geometry) && c.geometry !== rockGeoCache && !(c.geometry.userData && (c.geometry.userData.casasGLB || c.geometry.userData.puenteGLB))) {
              c.geometry.dispose();
            }
            if (c.isSprite && c.material) {
              if (c.material.map) c.material.map.dispose();
              c.material.dispose();
            }
          });
        });
        this.objects = [];
        this._casasGLB = null; this._fichaGLB = null;
        this.colliders = [];
        this.animatedCrystals = [];
        this.waterMesh = null;
        this.bridgeBounds = null; this.bridgeTopAt = null;
        this.exitPaths = [];
      }

      configurarRio(cfg) {
        const rp = riverParamsFor(cfg || this.cfg);
        this.riverWidth = rp.riverWidth;
        this.riverCauce = rp.riverCauce;
        this.riverBanco = rp.riverBanco;
        this.bridgeStyle = rp.style;
        return rp;
      }

      construirPuenteGLBEn(spec, cfg, rampGroup, roadWidth) {
        const matPared = getBridgeWallMaterial();
        const matCalzada = getBridgeRoadMaterial(cfg);
        const wRoad = roadWidth || (cfg && cfg.roadWidth) || 7.0;

        // Rampas de acceso en los extremos si el puente GLB se eleva sobre la orilla (ej. puente0 romano)
        if (rampGroup && spec.rampLen > 0) {
          this.construirTablero(rampGroup, spec.pA, spec.glbA, {
            ancho: wRoad + 0.3, hA: spec.hA, hB: spec.glbEndHA,
            arco: 0, grosor: 0.28, tramos: 2, mat: matCalzada, uvScale: 3.4
          });
          this.construirTablero(rampGroup, spec.pA, spec.glbA, {
            ancho: spec.outerHalfW * 2, hA: spec.hA, hB: spec.glbEndHA,
            arco: 0, grosor: 2.2, tramos: 2, mat: matPared, arriba: -0.22, uvScale: 3.0
          });
          this.construirTablero(rampGroup, spec.glbB, spec.pB, {
            ancho: wRoad + 0.3, hA: spec.glbEndHB, hB: spec.hB,
            arco: 0, grosor: 0.28, tramos: 2, mat: matCalzada, uvScale: 3.4
          });
          this.construirTablero(rampGroup, spec.glbB, spec.pB, {
            ancho: spec.outerHalfW * 2, hA: spec.glbEndHB, hB: spec.hB,
            arco: 0, grosor: 2.2, tramos: 2, mat: matPared, arriba: -0.22, uvScale: 3.0
          });
        }

        // Prolongaciones sumergidas bajo los pilares para que el apoyo llegue hasta el lecho del río
        if (rampGroup && spec.meta.pierLocalXs && spec.meta.pierLocalXs.length) {
          const footTopY = spec.posY + (spec.meta.baseY + 0.25) * spec.scaleY;
          const footBotY = spec.waterLevel - 6.4;
          const footH = footTopY - footBotY;
          if (footH > 0.2) {
            const matFoot = spec.id === 'puente3' ? matSignWood : matPared;
            spec.meta.pierLocalXs.forEach(lx => {
              const offsetWorld = lx * spec.scaleX;
              const px = spec.cx + spec.ux * offsetWorld;
              const pz = spec.cz + spec.uz * offsetWorld;
              const pW = Math.max(0.45, (spec.meta.pierWidthLocalX || 1.1) * spec.scaleX * 0.92);
              const pD = Math.max(0.8, (spec.meta.pierDepthLocalZ || 2.8) * spec.scaleZ * 0.92);
              const geo = new THREE.BoxGeometry(pW, footH, pD);
              if (matFoot !== matAtlas) tileBoxUV(geo, 2.8);
              const fMesh = new THREE.Mesh(geo, matFoot);
              fMesh.position.set(px, footBotY + footH * 0.5, pz);
              fMesh.rotation.y = spec.angY;
              fMesh.castShadow = fMesh.receiveShadow = true;
              rampGroup.add(fMesh);
            });
          }
        }

        const holder = new THREE.Group();
        holder.position.set(spec.cx, spec.posY, spec.cz);
        holder.rotation.order = 'YXZ';
        holder.rotation.y = spec.angY;
        holder.rotation.z = spec.pitch;
        holder.scale.set(spec.scaleX, spec.scaleY, spec.scaleZ);
        if (this.scene) this.scene.add(holder);
        this.objects.push(holder);

        const token = this._genToken;
        cargarPuenteGLB(spec.id, THREE).then(tmpl => {
          if (!tmpl || this._genToken !== token) return;
          const inst = tmpl.clone(true);
          inst.traverse(o => {
            if (o.isMesh) {
              o.castShadow = true;
              o.receiveShadow = true;
            }
          });
          holder.add(inst);
        });
        return holder;
      }

      getMainRoadX(z) {
        if (!this.cfg) return 0;
        if (this.cfg.trazado === 'manzanas' || this.cfg.trazado === 'adosadas') {
          const g = this.manzanaGeo;
          return g ? g.A * Math.sin(Math.PI * z / g.p) : 0;
        }
        const plazaDamp = Math.min(1.0, Math.abs(z) / 22.0);
        return Math.sin(z * 0.035) * this.cfg.curve * plazaDamp;
      }

      getRiverX(z) {
        if (!this.cfg) return 38;
        const baseOffset = 34 + (this.cfg.size - 2) * 8;
        return baseOffset + Math.sin(z * 0.04) * this.cfg.curve;
      }

      getTerrainHeight(x, z) {
        if (!this.cfg) return 0;
        const relief = (this.cfg && Number.isFinite(this.cfg.relief)) ? this.cfg.relief : 45;
        const reliefScale = (relief / 100) * 6.5;
        const rDist = Math.hypot(x, z);
        const plazaFlatten = Math.min(1.0, Math.max(0.0, (rDist - 16.0) / 18.0));

        let h = 0;
        // Con terrainBase (el visor) el suelo es el del mundo, con la plaza central plana
        if (this.terrainBase) {
          h = plazaFlatten * this.terrainBase(x, z);
        } else if (this.cfg.terrainType === 'plains') {
          h = (Math.sin(x * 0.025) * Math.cos(z * 0.025)) * reliefScale * 0.35 * plazaFlatten;
        } else if (this.cfg.terrainType === 'hills') {
          h = (Math.sin(x * 0.032) * Math.cos(z * 0.028) + Math.sin((x + z) * 0.018) * 0.7) * reliefScale * plazaFlatten;
        } else if (this.cfg.terrainType === 'highlands') {
          const rim = Math.max(0, (rDist - 65) * 0.12);
          h = ((Math.sin(x * 0.03) * Math.cos(z * 0.03)) * reliefScale * 0.6 + rim) * plazaFlatten;
        } else {
          const valleyRise = Math.max(0, (rDist - 45) * 0.075) * (relief / 60);
          h = (Math.sin(x * 0.028) * Math.cos(z * 0.028) * reliefScale * 0.55 + valleyRise) * plazaFlatten;
        }

        if (this.cfg.hasRiver) {
          const rx = this.getRiverX(z);
          const distRiver = Math.abs(x - rx);
          const dCauce = this.riverCauce || 9.0;
          const dBanco = this.riverBanco || (dCauce + 18.0);
          if (distRiver < dBanco) {
            let perfil;
            if (distRiver <= dCauce) {
              // Lecho cóncavo idéntico al exterior (-0.65 - 5.5 m en el centro)
              const fr = distRiver / dCauce;
              const lecho = -0.65 - 5.5 * (1 - 0.72 * fr * fr);
              perfil = Math.min(h, lecho);
            } else {
              // Ribera suave y continua desde cotaOrilla (-0.30) hasta el terreno exterior
              const u = Math.max(0, Math.min(1, (distRiver - dCauce) / (dBanco - dCauce)));
              const t = u * u * (3 - 2 * u);
              const cotaOrilla = -0.30;
              perfil = Math.min(h, cotaOrilla + (h - cotaOrilla) * t);
            }
            h = perfil;
          }
        }
        return Number.isFinite(h) ? h : 0;
      }

      // Casas de madera: cada una con su variante, sus maderas y su tejado reales, y su zócalo hundido;
      // las piezas se fusionan por material y textura para mantener pocas llamadas de dibujo. Requiere js/casa-madera.js.
      construirCasasMadera(maderas, HW, HD) {
        const C = window.CasaMaderaLib;
        if (!C || !maderas.length) return;
        const piezas = {};
        maderas.forEach((h, idx) => {
          const cosR = Math.cos(h.rot), sinR = Math.sin(h.rot);
          let yEsq = h.y;
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            const lx = sx * HW * h.wScale, lz = sz * HD * h.dScale;
            yEsq = Math.min(yEsq, this.getTerrainHeight(h.x + lx * cosR + lz * sinR, h.z - lx * sinR + lz * cosR));
          });
          const hash = hash01(h.x, h.z);
          const hash2 = hash01(h.z + idx * 0.37, h.x - idx * 0.71);
          const parts = C.partes(THREE, {
            variante: C.variante(hash01(h.z, h.x)),
            ancho: (h.adosadas && h.anchoSlot) ? h.anchoSlot : HW * 1.2 * h.wScale, fondo: HD * 1.2 * h.dScale,
            hundir: Math.max(0, h.y - yEsq + 0.2),
            semilla: Math.floor(hash * 1e6) + 1
          });
          const M = new THREE.Matrix4().compose(new THREE.Vector3(h.x, h.y, h.z),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.rot), new THREE.Vector3(1, 1, 1));
          const tv = C.varianteTextura ? C.varianteTextura(hash, hash2) : null;
          Object.keys(parts).forEach(k => {
            const tid = tv && (k === 'madera' ? tv.madera : k === 'tejas' ? tv.teja : k === 'oscura' ? tv.oscura : k === 'puerta' ? tv.puerta : k === 'troncos' ? tv.troncos : 'def');
            const clave = k + '|' + (tid || 'def');
            if (!piezas[clave]) piezas[clave] = { matKey: k, tv, list: [] };
            piezas[clave].list.push(parts[k].applyMatrix4(M));
          });
        });
        const matsDef = C.materiales(THREE);
        Object.keys(piezas).forEach(clave => {
          const lote = piezas[clave];
          const mats = lote.tv ? C.materiales(THREE, lote.tv) : matsDef;
          const malla = new THREE.Mesh(C.fundir(THREE, lote.list), mats[lote.matKey]);
          malla.castShadow = true; malla.receiveShadow = true;
          this.scene.add(malla);
          this.objects.push(malla);
        });
      }

      // Casas GLB (js/casas-glb.js): se cargan una vez y se instancian por variante de textura. Llegan cuando
      // termina la carga; si el pueblo se ha reconstruido entretanto, el resultado viejo se descarta.
      construirCasasGLB(glbs, HW, HD, cfg) {
        const L = window.CasasGLBLib;
        this._casasGLB = null;
        if (!L || !glbs.length) return;
        const ficha = this._fichaGLB = {};
        const casaVar = (cfg && cfg.casaVar) || 'alta';
        const modoCasas = (cfg && cfg.casas) || 'variada';
        const andaluz = modoCasas === 'andaluza' || (cfg && cfg.style === 'andaluz' && (modoCasas === 'variada' || modoCasas === 'glb'));
        const modelosUnicos = andaluz ? L.ANDALUZAS : (modoCasas === 'casa_entramado' || modoCasas === 'cabana') ? [modoCasas] : undefined;
        const adosadas = !!(cfg && cfg.trazado === 'adosadas');
        const casas = glbs.map(h => {
          // Apoyada en la esquina más baja del solar: en una ladera el lado alto queda enterrado, nunca en el aire
          const cosR = Math.cos(h.rot), sinR = Math.sin(h.rot);
          let y = h.y;
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            const lx = sx * HW * 0.6 * h.wScale, lz = sz * HD * 0.6 * h.dScale;
            y = Math.min(y, this.getTerrainHeight(h.x + lx * cosR + lz * sinR, h.z - lx * sinR + lz * cosR));
          });
          return { x: h.x, y: y - 0.05, z: h.z, rot: h.rot, modelo: h.modeloGLB, anchoSlot: h.anchoSlot };
        });
        L.cargar(THREE, undefined, modelosUnicos || L.BASICOS).then(() => {
          if (this._fichaGLB !== ficha) return;
          const r = L.construir(THREE, casas, {
            ancho: HW * 1.35,
            fondo: HD * 1.35,
            variantes: casaVar === 'libre' ? 12 : 10,
            casaVar,
            adosadas,
            modelos: modelosUnicos,
            semilla: (cfg && cfg.seed) || 1
          });
          this.scene.add(r.grupo);
          this.objects.push(r.grupo);
          this._casasGLB = r;
          return this.colocarPiezasGLB(r.casas, HW, HD, ficha);
        }).catch(err => console.warn('Casas GLB no disponibles:', err));
      }

      // Piezas sueltas junto a las casas GLB: barriles, leñera, tocón, banco y farol, según la casa
      colocarPiezasGLB(colocadas, HW, HD, ficha) {
        const L = window.CasasGLBLib;
        const piezas = [];
        colocadas.forEach(c => {
          const r = L.hash01(c.z * 1.31, c.x * 0.77);
          const e = c.matriz.elements;
          const rot = Math.atan2(e[8], e[10]);   // giro de la casa (eje Z local, con su azar incluido)
          const cos = Math.cos(rot), sin = Math.sin(rot);
          const poner = (nombre, lx, lz, giro = 0, escala = 1) => {
            const x = c.x + lx * cos + lz * sin, z = c.z - lx * sin + lz * cos;
            piezas.push({ nombre, x, y: this.getTerrainHeight(x, z), z, rot: rot + giro, escala });
          };
          const lado = r < 0.5 ? -1 : 1, ax = HW * 0.66, az = HD * 0.62;
          if (r < 0.7) poner('barril', lado * (ax + 0.2), az - 0.6, r * 6);
          if (r < 0.35) poner('barril', lado * (ax + 0.95), az - 0.9, r * 9);
          if (c.modelo === 'cabana') {
            if (r > 0.25) poner('lenera', -lado * (ax + 0.7), -az * 0.3, Math.PI / 2);
            if (r > 0.6) poner('tocon', -lado * (ax + 0.4), az * 0.5, r * 4);
          } else if (r > 0.45) {
            poner('banco', -lado * (ax + 0.5), az * 0.1, lado * Math.PI / 2);
          }
          if (r > 0.82) poner('farol', lado * (ax + 0.5), az + 1.0, 0, 0.8);
        });
        if (!piezas.length) return;
        return L.construirPiezas(THREE, piezas).then(grupo => {
          if (this._fichaGLB !== ficha) return;
          this.scene.add(grupo);
          this.objects.push(grupo);
        });
      }

      getWalkableHeight(x, z) {
        if (this.cfg && this.cfg.hasRiver && this.bridgeBounds) {
          const b = this.bridgeBounds;
          if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && this.bridgeTopAt) {
            return this.bridgeTopAt((x - b.minX) / (b.maxX - b.minX)) + 0.04;
          }
        }
        for (const br of this.extraBridges) {
          const dx = x - br.cx, dz = z - br.cz;
          const u = dx * br.ux + dz * br.uz;
          const v = -dx * br.uz + dz * br.ux;
          if (Math.abs(v) > br.hv) continue;
          const au = Math.abs(u);
          const s01 = Math.min(1, Math.max(0, (u + br.hu) / (2 * br.hu)));
          if (au <= br.hu) return br.topAt(s01) + 0.04;
          if (au <= br.hu + 3.0) {
            const borde = br.topAt(u > 0 ? 1 : 0) + 0.04;
            const ground = this.getTerrainHeight(x, z) + 0.035;
            const t = (au - br.hu) / 3.0;
            return borde + (ground - borde) * t;
          }
        }
        const ground = this.getTerrainHeight(x, z) + 0.035;
        const rDist = Math.hypot(x, z);
        if (rDist <= 18.0) {
          const plazaY = this.getTerrainHeight(0, 0);
          const plazaTop = plazaY + 0.048;
          if (rDist <= 15.5) {
            return plazaTop;
          } else {
            const t = (rDist - 15.5) / 2.5;
            return plazaTop * (1 - t) + ground * t;
          }
        }
        return ground;
      }

      isWaterHazard(x, z, radius) {
        for (const br of this.extraBridges) {
          const dx = x - br.cx, dz = z - br.cz;
          const u = dx * br.ux + dz * br.uz;
          const v = -dx * br.uz + dz * br.ux;
          if (Math.abs(u) <= br.hu && Math.abs(v) <= br.hv - radius) return false;
        }
        if (!this.cfg || !this.cfg.hasRiver) return false;
        if (this.bridgeBounds) {
          const b = this.bridgeBounds;
          if (x >= b.minX && x <= b.maxX && z >= b.minZ + radius && z <= b.maxZ - radius) {
            return false;
          }
        }
        const rx = this.getRiverX(z);
        return Math.abs(x - rx) < (this.riverWidth * 0.5 + radius);
      }

      // Calzada enrasada al nivel del suelo: subdividida transversalmente (segW = 4) con perfil abombado
      // suave y bordes prácticamente a cota cero (sin muros verticales laterales).
      buildConformingRoadMesh(puntos, width, yOffset = 0.034, matCalle = null, opts = {}) {
        const surfMat = matCalle || matAtlas;
        const usesTileTex = surfMat !== matAtlas;
        const points = [];
        for (let i = 0; i < puntos.length; i++) {
          if (i > 0) {
            const a = puntos[i - 1], b = puntos[i];
            const az = a.z !== undefined ? a.z : a.y;
            const bz = b.z !== undefined ? b.z : b.y;
            const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, bz - az)));
            for (let k = 1; k < n; k++) points.push({ x: a.x + (b.x - a.x) * k / n, z: az + (bz - az) * k / n });
          }
          const pz = puntos[i].z !== undefined ? puntos[i].z : puntos[i].y;
          points.push({ x: puntos[i].x, z: pz });
        }
        const segs = points.length - 1;
        const segW = 4;
        const cols = segW + 1;
        const positions = new Float32Array((segs + 1) * cols * 3);
        const uvs = new Float32Array((segs + 1) * cols * 2);
        const fades = new Float32Array((segs + 1) * cols);
        const indices = [];

        const cumLen = new Float32Array(segs + 1);
        for (let i = 1; i <= segs; i++) {
          cumLen[i] = cumLen[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
        }
        const totalLen = cumLen[segs] || 1;
        const fadeStart = !!(opts && opts.fadeStart);
        const fadeEnd = !!(opts && opts.fadeEnd);

        for (let i = 0; i <= segs; i++) {
          const p = points[i];
          const pPrev = points[Math.max(0, i - 1)];
          const pNext = points[Math.min(segs, i + 1)];
          const accLen = cumLen[i];

          let endAlpha = 1.0;
          if (fadeStart && accLen < 2.2) endAlpha = Math.min(endAlpha, Math.max(0, accLen / 2.2));
          if (fadeEnd && (totalLen - accLen) < 2.2) endAlpha = Math.min(endAlpha, Math.max(0, (totalLen - accLen) / 2.2));

          const tx = pNext.x - pPrev.x;
          const tz = pNext.z - pPrev.z;
          const len = Math.hypot(tx, tz) || 1;
          const nx = -tz / len;
          const nz = tx / len;

          const vTile = usesTileTex ? (accLen / Math.max(3.5, width)) : (0.25 + 0.25 * ((accLen * 0.2) % 1));

          for (let j = 0; j <= segW; j++) {
            const u = j / segW;
            const uSigned = u * 2 - 1;       // -1 (izquierda) .. +1 (derecha)
            const halfDist = -uSigned * (width * 0.5); // u=0 -> +width/2 (izq), u=1 -> -width/2 (der)
            const wx = p.x + nx * halfDist;
            const wz = p.z + nz * halfDist;
            const crown = Math.max(0, 1 - uSigned * uSigned);
            const elev = 0.004 + Math.max(0, yOffset - 0.004) * Math.pow(crown, 0.75);
            const wy = this.getTerrainHeight(wx, wz) + elev;

            const vIdx = i * cols + j;
            positions[vIdx * 3] = wx;
            positions[vIdx * 3 + 1] = wy;
            positions[vIdx * 3 + 2] = wz;
            uvs[vIdx * 2] = u;
            uvs[vIdx * 2 + 1] = vTile;
            fades[vIdx] = endAlpha;
          }

          if (i < segs) {
            for (let j = 0; j < segW; j++) {
              const a = i * cols + j;
              const b = a + 1;
              const c = (i + 1) * cols + j;
              const d = c + 1;
              indices.push(a, c, b, b, c, d);
            }
          }
        }

        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geom.setAttribute('aCalleFade', new THREE.BufferAttribute(fades, 1));
        geom.setIndex(indices);
        geom.computeVertexNormals();

        const grupo = new THREE.Group();
        const superficie = new THREE.Mesh(geom, surfMat);
        superficie.receiveShadow = true;
        superficie.userData.roadTopOffset = yOffset;
        grupo.add(superficie);
        grupo.userData.roadTopOffset = yOffset;
        return grupo;
      }

      // Integra el suelo del pueblo (terrainMesh standalone) eliminando micro-relieve bajo calles
      // y tiñendo los márgenes hacia grava/tierra compactada del estilo.
      integrarTerrenoConCalles(terrainMesh, streets, exitPaths, cfg, styleObj) {
        if (!terrainMesh || !terrainMesh.geometry || typeof indiceCalles2D !== 'function') return;
        const pos = terrainMesh.geometry.attributes && terrainMesh.geometry.attributes.position;
        const col = terrainMesh.geometry.attributes && terrainMesh.geometry.attributes.color;
        if (!pos || !col) return;
        const humAttr = terrainMesh.geometry.attributes.aHumedad;
        const idxCalles = indiceCalles2D(streets, exitPaths, (cfg && cfg.roadWidth) || 6);
        if (!idxCalles) return;

        const gravelHex = (styleObj && styleObj.curbHex) || '#7c7365';
        const colGravel = new THREE.Color('#7c7365').lerp(new THREE.Color(gravelHex), 0.35);
        const colVerge = new THREE.Color('#6b6355');
        const tmp = new THREE.Color();
        let modificado = false;

        for (let i = 0; i < pos.count; i++) {
          const vx = pos.getX(i), vz = pos.getZ(i);
          const hit = idxCalles.distInfo(vx, vz, 12);
          if (!hit || hit.dist > hit.halfW + 3.4) continue;
          const d = hit.dist, hw = hit.halfW;

          // Suprime bultos de micro-relieve suavemente bajo la calzada para evitar atravesar la malla enrasada
          const flatMargin = hw + 1.8;
          if (d < flatMargin) {
            const baseY = this.getTerrainHeight(vx, vz);
            const curY = pos.getY(i);
            const wFlat = 1 - Math.max(0, Math.min(1, d / flatMargin));
            const smoothFlat = wFlat * wFlat * (3 - 2 * wFlat);
            pos.setY(i, curY + (baseY - curY) * smoothFlat);
          }

          // Mezcla orgánica hacia grava bajo el camino y tierra pisada en el arcén
          const u = Math.max(0, Math.min(1, (d - hw * 0.65) / 3.4));
          const blend = (1 - u * u * (3 - 2 * u)) * 0.72;
          tmp.setRGB(col.getX(i), col.getY(i), col.getZ(i));
          const shoulderMix = u < 0.45 ? colGravel : colVerge;
          tmp.lerp(shoulderMix, blend);
          col.setXYZ(i, tmp.r, tmp.g, tmp.b);

          if (humAttr && d > hw * 0.85 && d < hw + 1.8) {
            humAttr.setX(i, Math.max(humAttr.getX(i), 0.18 * (1 - u)));
          }
          modificado = true;
        }
        if (modificado) {
          pos.needsUpdate = true;
          col.needsUpdate = true;
          if (humAttr) humAttr.needsUpdate = true;
          terrainMesh.geometry.computeVertexNormals();
        }
      }

      buildSpecialBuilding(type, x, z, rotY, group) {
        const y0 = this.getTerrainHeight(x, z);
        const bGroup = new THREE.Group();
        bGroup.position.set(x, y0, z);
        bGroup.rotation.y = rotY;

        const foundG = new THREE.BoxGeometry(10.5, 3.2, 11.5);
        mapUVBand(foundG, 0.25, 0.50);
        const foundM = new THREE.Mesh(foundG, matAtlas);
        foundM.position.y = -1.1;
        foundM.castShadow = foundM.receiveShadow = true;
        bGroup.add(foundM);

        if (type === 'temple') {
          const naveG = createDetailedWallGeometry(9.2, 7.2, 12.5);
          const naveM = new THREE.Mesh(naveG, matAtlas);
          naveM.position.y = 3.6; naveM.castShadow = naveM.receiveShadow = true;
          bGroup.add(naveM);

          const roofM = new THREE.Mesh(createRoofShellGeometry(9.2, 12.5, 3.4, 0.6, 0.6, 0.25), getStyleStaticRoofMaterial());
          roofM.position.y = 7.2; roofM.castShadow = true;
          bGroup.add(roofM);
          const roofTrimM = new THREE.Mesh(createRoofTrimGeometry(9.2, 12.5, 3.4, 0.6, 0.6, 0.25), matAtlas);
          roofTrimM.position.y = 7.2; roofTrimM.castShadow = true;
          bGroup.add(roofTrimM);

          [-3.2, -1.1, 1.1, 3.2].forEach(cx => {
            const colG = new THREE.CylinderGeometry(0.38, 0.46, 5.5, 12);
            mapUVBand(colG, 0.25, 0.50);
            const colM = new THREE.Mesh(colG, matAtlas);
            colM.position.set(cx, 2.75, 6.8); colM.castShadow = true;
            bGroup.add(colM);
          });

          const towG = new THREE.BoxGeometry(4.0, 15.5, 4.0);
          mapUVBand(towG, 0.25, 0.50);
          const towM = new THREE.Mesh(towG, matAtlas);
          towM.position.set(0, 7.75, -4.5); towM.castShadow = true;
          bGroup.add(towM);

          const spireG = new THREE.ConeGeometry(3.0, 5.5, 4);
          spireG.rotateY(Math.PI / 4); mapConeRoofUV(spireG, 4, 2);
          const spireM = new THREE.Mesh(spireG, getStyleStaticRoofMaterial());
          spireM.position.set(0, 18.25, -4.5); spireM.castShadow = true;
          bGroup.add(spireM);

          this.colliders.push({ type: 'box', minX: x - 5.5, maxX: x + 5.5, minZ: z - 6.8, maxZ: z + 7.2 });

        } else if (type === 'blacksmith') {
          const bodyG = createDetailedWallGeometry(6.5, 4.2, 7.5);
          const bodyM = new THREE.Mesh(bodyG, matAtlas);
          bodyM.position.set(-1.2, 2.1, 0); bodyM.castShadow = bodyM.receiveShadow = true;
          bGroup.add(bodyM);

          const roofM = new THREE.Mesh(createRoofShellGeometry(6.5, 7.5, 2.1, 0.5, 0.5, 0.2), getStyleStaticRoofMaterial());
          roofM.position.set(-1.2, 4.2, 0); roofM.castShadow = true;
          bGroup.add(roofM);
          const roofTrimM = new THREE.Mesh(createRoofTrimGeometry(6.5, 7.5, 2.1, 0.5, 0.5, 0.2), matAtlas);
          roofTrimM.position.set(-1.2, 4.2, 0); roofTrimM.castShadow = true;
          bGroup.add(roofTrimM);

          const furnaceG = new THREE.BoxGeometry(2.8, 7.5, 2.8);
          mapUVBand(furnaceG, 0.25, 0.50);
          const furnaceM = new THREE.Mesh(furnaceG, matAtlas);
          furnaceM.position.set(2.8, 3.75, -1.5); furnaceM.castShadow = true;
          bGroup.add(furnaceM);

          const coalsM = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 1.6), matGlassGlow);
          coalsM.position.set(2.8, 1.0, 0.2);
          bGroup.add(coalsM);

          const anvilM = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.5), matIron);
          anvilM.position.set(2.5, 0.4, 2.2); anvilM.castShadow = true;
          bGroup.add(anvilM);

          // Cuba de templado y armero con espadas junto a la fragua
          const tubM = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.48, 0.78, 10), matSignWood);
          tubM.position.set(1.1, 0.39, 2.3); tubM.castShadow = true;
          bGroup.add(tubM);
          const tubWater = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.08, 10), matWater);
          tubWater.position.set(1.1, 0.74, 2.3);
          bGroup.add(tubWater);
          const rackPostL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.14), matSignWood);
          rackPostL.position.set(3.5, 0.75, 1.5);
          const rackPostR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.14), matSignWood);
          rackPostR.position.set(3.5, 0.75, 2.9);
          const rackBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.55), matSignWood);
          rackBar.position.set(3.5, 1.32, 2.2);
          bGroup.add(rackPostL, rackPostR, rackBar);

          const worldForgePos = new THREE.Vector3(2.8, 2.5, 0.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).add(new THREE.Vector3(x, y0, z));
          this.forgeLight.position.copy(worldForgePos);
          this.hasForge = true;

          this.colliders.push({ type: 'box', minX: x - 4.8, maxX: x + 4.8, minZ: z - 4.5, maxZ: z + 4.5 });

        } else if (type === 'tavern') {
          const mainG = createDetailedWallGeometry(8.5, 6.0, 8.0);
          const mainM = new THREE.Mesh(mainG, matAtlas);
          mainM.position.y = 3.0; mainM.castShadow = mainM.receiveShadow = true;
          bGroup.add(mainM);

          const roofM = new THREE.Mesh(createRoofShellGeometry(8.5, 8.0, 2.5, 0.6, 0.6, 0.22), getStyleStaticRoofMaterial());
          roofM.position.y = 6.0; roofM.castShadow = true;
          bGroup.add(roofM);
          const roofTrimM = new THREE.Mesh(createRoofTrimGeometry(8.5, 8.0, 2.5, 0.6, 0.6, 0.22), matAtlas);
          roofTrimM.position.y = 6.0; roofTrimM.castShadow = true;
          bGroup.add(roofTrimM);

          const porchG = new THREE.BoxGeometry(8.2, 0.25, 2.6);
          mapUVBand(porchG, 0.0, 0.25);
          const porchM = new THREE.Mesh(porchG, matAtlas);
          porchM.position.set(0, 2.8, 5.0); porchM.castShadow = true;
          bGroup.add(porchM);

          const signM = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.12), matGlassGlow);
          signM.position.set(3.2, 3.8, 5.2);
          bGroup.add(signM);

          // Mesas exteriores de taberna bajo el porche con jarras
          [-2.1, 2.1].forEach(tx => {
            const tblTop = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.95), matSignWood);
            tblTop.position.set(tx, 0.78, 5.0); tblTop.castShadow = true;
            const legL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.74, 0.78), matSignWood);
            legL.position.set(tx - 0.68, 0.37, 5.0);
            const legR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.74, 0.78), matSignWood);
            legR.position.set(tx + 0.68, 0.37, 5.0);
            const bench = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.36), matSignWood);
            bench.position.set(tx, 0.44, 5.75);
            const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.22, 6), matIron);
            mug.position.set(tx + 0.35, 0.96, 4.92);
            bGroup.add(tblTop, legL, legR, bench, mug);
          });

          this.colliders.push({ type: 'box', minX: x - 4.8, maxX: x + 4.8, minZ: z - 4.5, maxZ: z + 5.6 });

        } else {
          const guildG = new THREE.CylinderGeometry(4.2, 4.6, 9.5, 8);
          mapUVBand(guildG, 0.25, 0.50);
          const guildM = new THREE.Mesh(guildG, matAtlas);
          guildM.position.y = 4.75; guildM.castShadow = guildM.receiveShadow = true;
          bGroup.add(guildM);

          const domeG = new THREE.ConeGeometry(4.8, 4.2, 8);
          mapConeRoofUV(domeG, 5, 2);
          const domeM = new THREE.Mesh(domeG, getStyleStaticRoofMaterial());
          domeM.position.y = 11.6; domeM.castShadow = true;
          bGroup.add(domeM);

          const orbM = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), matMagicCrystal);
          orbM.position.y = 14.8;
          bGroup.add(orbM);
          this.animatedCrystals.push({ mesh: orbM, baseY: 14.8, phase: x + z });

          this.colliders.push({ type: 'circle', x: x, z: z, r: 4.6 });
        }

        group.add(bGroup);
      }

      // --- SALIDAS HACIA LOS CAMINOS DEL MUNDO ---
      // cfg.exits = [{ angle (grados, atan2(z, x) en coordenadas locales del pueblo), gate, to }]
      // Cuando una salida coincide con un eje cardinal (N/S/E/O) de las calles del pueblo, continúa esa misma
      // calzada desde el final de la calle interna hasta el borde del terreno (evitando calles duplicadas).
      // Si es diagonal, sale como calle radial propia desde la plaza.
      buildExitPaths(cfg, townRadius, worldSize, wallAnchors) {
        const exits = Array.isArray(cfg.exits) ? cfg.exits : [];
        const half = worldSize / 2 - 1.5;
        const PLAZA_R = 16.0;
        const step = 3.5;
        const CARDINAL_ANG = { E: 0, S: Math.PI / 2, W: Math.PI, N: Math.PI * 1.5 };
        const claimed = new Set();

        const sampleSegment = (p0, p1) => {
          const pts = [];
          const n = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.z - p0.z) / step));
          for (let i = 0; i <= n; i++) {
            pts.push({ x: p0.x + (p1.x - p0.x) * i / n, z: p0.z + (p1.z - p0.z) * i / n });
          }
          return pts;
        };

        const sampleBezier = (p0, p1, p2, p3) => {
          const lenApprox = Math.hypot(p3.x - p0.x, p3.z - p0.z);
          const n = Math.max(2, Math.ceil(lenApprox / step));
          const pts = [];
          for (let i = 0; i <= n; i++) {
            const t = i / n, u = 1 - t;
            pts.push({
              x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
              z: u * u * u * p0.z + 3 * u * u * t * p1.z + 3 * u * t * t * p2.z + t * t * t * p3.z
            });
          }
          return pts;
        };

        return exits.map(ex => {
          const a = ((Number(ex.angle) || 0) % 360 + 360) % 360 * Math.PI / 180;
          const ca = Math.cos(a), sa = Math.sin(a);
          const tHalf = half / Math.max(Math.abs(ca), Math.abs(sa));
          const end = { x: ca * tHalf, z: sa * tHalf };

          let matchedKey = null;
          if (wallAnchors) {
            let bestDiff = 0.68; // ~39 grados máx para enlazarse con el eje cardinal
            ['E', 'S', 'W', 'N'].forEach(key => {
              if (claimed.has(key) || !wallAnchors[key]) return;
              let diff = Math.abs(a - CARDINAL_ANG[key]);
              if (diff > Math.PI) diff = Math.PI * 2 - diff;
              if (diff < bestDiff) { bestDiff = diff; matchedKey = key; }
            });
          }

          if (matchedKey) {
            claimed.add(matchedKey);
            const anc = wallAnchors[matchedKey];
            const points = [];
            if (Math.hypot(anc.gate.x - anc.inner.x, anc.gate.z - anc.inner.z) > 0.5) {
              sampleSegment(anc.inner, anc.gate).forEach(q => points.push(q));
            } else {
              points.push({ x: anc.gate.x, z: anc.gate.z });
            }
            const extL = Math.hypot(end.x - anc.gate.x, end.z - anc.gate.z);
            const p1 = { x: anc.gate.x + anc.dir.x * extL * 0.35, z: anc.gate.z + anc.dir.z * extL * 0.35 };
            const p2 = { x: end.x - ca * extL * 0.35, z: end.z - sa * extL * 0.35 };
            const outCurve = sampleBezier(anc.gate, p1, p2, end);
            for (let i = 1; i < outCurve.length; i++) points.push(outCurve[i]);
            return { exit: ex, angle: a, gate: ex.gate || matchedKey, cardinal: matchedKey, points, end };
          }

          const start = { x: ca * PLAZA_R, z: sa * PLAZA_R };
          return { exit: ex, angle: a, gate: ex.gate || null, cardinal: null, points: sampleSegment(start, end), end };
        });
      }

      // Parte cada salida en tramos de calle y añade puentes donde cruza el río.
      buildExitRoadPieces(cfg, paths, roadsGroup, matAtlas) {
        if (!paths.length) return [];
        const pieces = [];
        paths.forEach(path => {
          this.splitAtRiver(cfg, path.points, cfg.roadWidth, roadsGroup, matAtlas).forEach(pc => pieces.push(pc));
        });
        return pieces;
      }

      // Tablero de piedra entre A y B. Se parte en tramos que siguen la pendiente y, con arco, forman una joroba
      // suave: los extremos quedan a la altura de las orillas. Devuelve la altura de la superficie en s (0 a 1).
      construirTablero(grupo, A, B, o) {
        const dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz) || 1;
        const ux = dx / L, uz = dz / L;
        const Zv = new THREE.Vector3(-uz, 0, ux);           // horizontal, a lo ancho del tablero
        const ox = (o.lateral || 0) * Zv.x, oz = (o.lateral || 0) * Zv.z;
        const topAt = s => o.hA + (o.hB - o.hA) * s + o.arco * Math.sin(Math.PI * s) + (o.arriba || 0);
        for (let k = 0; k < o.tramos; k++) {
          const s0 = k / o.tramos, s1 = (k + 1) / o.tramos;
          const p0 = { x: A.x + dx * s0 + ox, z: A.z + dz * s0 + oz, y: topAt(s0) };
          const p1 = { x: A.x + dx * s1 + ox, z: A.z + dz * s1 + oz, y: topAt(s1) };
          const X = new THREE.Vector3(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
          const len = X.length();
          X.normalize();
          const Y = new THREE.Vector3().crossVectors(Zv, X).normalize();
          const geo = new THREE.BoxGeometry(len + 0.05, o.grosor, o.ancho);
          if (o.mat === matAtlas) mapUVBand(geo, 0.25, 0.50);
          else tileBoxUV(geo, o.uvScale || 3.2);
          const m = new THREE.Mesh(geo, o.mat);
          m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Zv));
          // La cara de arriba del bloque queda en la mitad del tramo
          m.position.set(
            (p0.x + p1.x) / 2 - Y.x * o.grosor / 2,
            (p0.y + p1.y) / 2 - Y.y * o.grosor / 2,
            (p0.z + p1.z) / 2 - Y.z * o.grosor / 2
          );
          m.castShadow = m.receiveShadow = true;
          grupo.add(m);
        }
        return topAt;
      }

      _colliderHitsPoint(c, x, z, padCircle, padBox) {
        if (c.type === 'circle') return Math.hypot(x - c.x, z - c.z) < c.r + padCircle;
        if (c.type === 'obb') {
          const dx = x - c.cx, dz = z - c.cz;
          const u = dx * c.ux + dz * c.uz;
          const v = -dx * c.uz + dz * c.ux;
          return Math.abs(u) < c.hu + padBox && Math.abs(v) < c.hv + padBox;
        }
        return x > c.minX - padBox && x < c.maxX + padBox && z > c.minZ - padBox && z < c.maxZ + padBox;
      }

      // Corta un camino donde cruza el río y pone un puente GLB en cada cruce secundario.
      // El cruce por el puente principal ya tiene tablero, así que solo se corta el camino.
      splitAtRiver(cfg, pts, width, roadsGroup, matAtlas) {
        const pieces = [];
        if (!cfg.hasRiver) {
          pieces.push(pts);
          return pieces;
        }
        const band = this.riverWidth * 0.65;
        const inBand = q => Math.abs(q.x - this.getRiverX(q.z)) < band;
        const mainHalfZ = this.bridgeBounds
          ? Math.max(Math.abs(this.bridgeBounds.minZ), Math.abs(this.bridgeBounds.maxZ)) + 2.5
          : (cfg.roadWidth * 0.55 + 1.5);
        const onMainBridge = q => Math.abs(q.z) < mainHalfZ;

        const inside = pts.map(inBand);
        // Suavizar huecos de 1-2 puntos fuera del cauce para no partir un único cruce en dos puentes
        for (let k = 1; k < inside.length - 1; k++) {
          if (!inside[k] && inside[k - 1] && inside[k + 1]) inside[k] = true;
        }
        let cur = [];
        for (let i = 0; i < pts.length; i++) {
          if (!inside[i]) { cur.push(pts[i]); continue; }
          if (cur.length > 1) pieces.push(cur);
          cur = [];
          // Inicio de un cruce: buscar su final
          if (i > 0 && !inside[i - 1]) {
            let j = i;
            while (j + 1 < pts.length && inside[j + 1]) j++;
            const a = pts[i - 1], b = pts[j + 1];
            if (!b) break;           // el cruce llega al final del terreno: no se puede cerrar
            const mid = pts[Math.floor((i + j) / 2)];
            const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
            const yaExistePuente = this.extraBridges.some(eb => Math.hypot(eb.cx - cx, eb.cz - cz) < 14);
            if (!onMainBridge(mid) && !yaExistePuente) {
              // Puente secundario GLB: alterna entre puente3 (madera con arcos) y puente0 (piedra romano)
              const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
              const ux = dx / L, uz = dz / L;
              const esMadera = (width < cfg.roadWidth * 0.85) || (Math.abs(Math.round(mid.z)) % 2 === 1);
              const bridgeId = esMadera ? 'puente3' : 'puente0';
              const hA = this.getTerrainHeight(a.x, a.z) + 0.04;
              const hB = this.getTerrainHeight(b.x, b.z) + 0.04;
              const spec = calcularPuenteGLB(bridgeId, a, b, hA, hB, width, { waterLevel: -0.65 });
              this.construirPuenteGLBEn(spec, cfg, roadsGroup, width);
              const vx = -uz, vz = ux;
              [-1, 1].forEach(side => {
                const off = side * (spec.halfWalkW + 0.38);
                this.colliders.push({
                  type: 'obb',
                  cx: spec.cx + vx * off,
                  cz: spec.cz + vz * off,
                  ux, uz,
                  hu: spec.L * 0.5,
                  hv: 0.42
                });
              });
              this.extraBridges.push({
                cx: spec.cx, cz: spec.cz,
                ux, uz,
                hu: spec.L * 0.5, hv: spec.halfWalkW,
                bridgeId, spec,
                topAt: spec.topAt
              });
            }
          }
        }
        if (cur.length > 1) pieces.push(cur);
        return pieces;
      }

      addExitSigns(group, paths) {
        const matWood = matSignWood;
        paths.forEach(p => {
          // Cartel junto al camino, poco después de salir de la muralla
          let idx = p.points.findIndex(q => Math.hypot(q.x, q.z) > this.townRadius + 34);
          if (idx < 1) idx = Math.min(p.points.length - 1, 2);
          const q = p.points[idx], q0 = p.points[idx - 1] || q;
          const dx = q.x - q0.x, dz = q.z - q0.z, len = Math.hypot(dx, dz) || 1;
          const side = this.cfg.roadWidth * 0.5 + 1.6;
          const sx = q.x - dz / len * side, sz = q.z + dx / len * side;
          const sy = this.getTerrainHeight(sx, sz);

          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.2, 8), matWood);
          post.position.set(sx, sy + 1.6, sz);
          post.castShadow = true;
          group.add(post);
          const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.6, 0.12), matWood);
          board.position.set(sx, sy + 2.7, sz);
          board.rotation.y = -Math.atan2(dz, dx);
          board.castShadow = true;
          group.add(board);

          const name = (p.exit.to || 'Camino').slice(0, 22);
          const c = document.createElement('canvas');
          c.width = 512; c.height = 112;
          const g = c.getContext('2d');
          g.fillStyle = 'rgba(41, 24, 10, 0.88)';
          g.fillRect(0, 0, 512, 112);
          g.strokeStyle = '#fbbf24'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 106);
          g.fillStyle = '#fef3c7'; g.font = 'bold 50px sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText('➜ ' + name, 256, 58);
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
          sprite.position.set(sx, sy + 4.4, sz);
          sprite.scale.set(6.4, 1.4, 1);
          group.add(sprite);
          this.colliders.push({ type: 'circle', x: sx, z: sz, r: 0.4 });
        });
      }

      // ¿Cabe un árbol puesto a mano en (x, z)? Lejos de casas, edificios, muros y calles.
      treeOk(x, z) {
        const blocked = this.colliders.some(c => this._colliderHitsPoint(c, x, z, 1.2, 1.2));
        if (blocked) return false;
        return !(this.editables.streets || []).some(st => {
          const half = st.width * 0.5 + 1.0;
          for (let i = 0; i < st.pts.length - 1; i++) {
            const a = st.pts[i], b = st.pts[i + 1];
            const vx = b.x - a.x, vz = b.z - a.z, len2 = vx * vx + vz * vz;
            const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / len2)) : 0;
            if (Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t)) < half) return true;
          }
          return false;
        });
      }

      // Malla de manzanas. La cuadrícula es recta en (u, v) y se lleva al mundo con W, que la ondula con una
      // senoide de periodo 2 pasos. La onda se anula en los cruces y en el perímetro, así que el anillo sigue cerrado.
      geometriaManzanas(cfg, townRadius) {
        const R = townRadius - 22;
        const m = Math.max(1, Math.round(R / 42));
        const p = R / m;
        const A = Math.min(cfg.curve * 0.7, p * 0.2);
        const k = Math.PI / p;
        const W = (u, v) => ({ x: u + A * Math.sin(k * v), z: v + A * Math.sin(k * u) });
        // Normal unitaria hacia fuera de la calle: eje 'u' (calle a lo largo de v) o eje 'v' (calle a lo largo de u)
        const normal = (u, v, eje, sgn) => {
          const e = 0.25, a = W(u, v);
          const tg = eje === 'u' ? W(u, v + e) : W(u + e, v);
          const cr = eje === 'u' ? W(u + e, v) : W(u, v + e);
          const tx = tg.x - a.x, tz = tg.z - a.z;
          let nx = -tz, nz = tx;
          if (nx * (cr.x - a.x) + nz * (cr.z - a.z) < 0) { nx = -nx; nz = -nz; }
          const len = Math.hypot(nx, nz) || 1;
          return { x: sgn * nx / len, z: sgn * nz / len };
        };
        // Punto a 'd' pasos hacia dentro de una manzana, sobre el lado 'lado' en el parámetro c
        const punto = (lado, c, d) => {
          const u = lado.eje === 'u' ? lado.f : c, v = lado.eje === 'u' ? c : lado.f;
          const base = W(u, v), n = normal(u, v, lado.eje, lado.sgn);
          return { x: base.x - n.x * d, z: base.z - n.z * d };
        };
        return { R, m, p, A, W, normal, punto };
      }

      // Manzanas con parcelas. Cada casa tiene su solar con verja, una entrada hacia la calle y la puerta mirando
      // a la calle. Solo los solares con casa llevan verja y solo algunas casas la llevan. Un solar sin casa queda
      // como jardín con un árbol. Los solares que no caben (río, muralla interior, edificios especiales) se saltan.
      parcelarManzanas(cfg, townRadius, ctx) {
        const { rng, edit, styleObj, houses, trees, fences, hedges, addStreet, especieFor } = ctx;
        const g = this.manzanaGeo;
        const adosadas = cfg.trazado === 'adosadas';
        const H = cfg.roadWidth * 0.5 + 1.0;   // del centro de la calle al borde de la manzana (en u y v)
        const FRENTE = adosadas ? 7.8 : 13.5, FONDO = adosadas ? 12.5 : 15.5, PUERTA = 4.8, TRAMO = 4.5, TRAMO_SETO = 2.6;
        const CASA_FONDO = adosadas ? 5.0 : 6.2; // distancia desde el frente del solar al centro de la casa
        const FRACCION_VALLADAS = 0.6;         // parte de las casas con verja
        const hasGardens = cfg.hasGardens !== false;

        // Trozos de hasta «paso» a lo largo de una polilínea
        const tramosDe = (pts, paso = TRAMO) => {
          const acc = [0];
          for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
          const L = acc[acc.length - 1];
          const n = Math.max(1, Math.ceil(L / paso));
          const en = s => {
            let i = 1;
            while (i < acc.length - 1 && acc[i] < s) i++;
            const t = (s - acc[i - 1]) / ((acc[i] - acc[i - 1]) || 1);
            return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t };
          };
          const out = [];
          for (let q = 0; q < n; q++) out.push({ a: en(q * L / n), b: en((q + 1) * L / n) });
          return out;
        };
        const vallar = (id, pts) => {
          tramosDe(pts, TRAMO).forEach((t, q) => {
            const fid = id + ':' + q;
            if (edit.removedFences.has(fid)) return;
            const x = (t.a.x + t.b.x) / 2, z = (t.a.z + t.b.z) / 2;
            // La valla baja hasta el punto más bajo bajo sus extremos y la parte alta queda a 1 m del centro
            const yTop = this.getTerrainHeight(x, z) + 1.0;
            const yBase = Math.min(this.getTerrainHeight(t.a.x, t.a.z), this.getTerrainHeight(t.b.x, t.b.z), yTop - 1.0) - 0.1;
            fences.push({ id: fid, x, y: yBase, z, rot: Math.atan2(-(t.b.z - t.a.z), t.b.x - t.a.x), len: Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z), alto: yTop - yBase });
          });
        };
        const setoPermitido = (px, pz) => {
          if (this.onExitCorridor(px, pz, cfg.roadWidth * 0.5 + 2.5)) return false;
          if (cfg.hasRiver && Math.abs(px - this.getRiverX(pz)) < (this.riverWidth || 14.0) * 1.05) return false;
          return !this.colliders.some(col => {
            if (col.wall) return false;
            if (col.type === 'circle') return Math.hypot(px - col.x, pz - col.z) < col.r + 1.4;
            return px > col.minX - 1.3 && px < col.maxX + 1.3 && pz > col.minZ - 1.3 && pz < col.maxZ + 1.3;
          });
        };
        const setar = (id, pts) => {
          if (!hedges) return;
          tramosDe(pts, TRAMO_SETO).forEach((t, q) => {
            const hid = id + ':' + q;
            if (edit.removedHedges.has(hid)) return;
            const x = (t.a.x + t.b.x) / 2, z = (t.a.z + t.b.z) / 2;
            if (!setoPermitido(x, z)) return;
            hedges.push({
              id: hid, x, y: this.getTerrainHeight(x, z), z,
              rot: Math.atan2(-(t.b.z - t.a.z), t.b.x - t.a.x),
              len: Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z)
            });
          });
        };
        // Muestrea fn(t) entre t0 y t1 cada 2 m
        const muestra = (fn, t0, t1) => {
          const n = Math.max(2, Math.ceil(Math.abs(t1 - t0) / 2));
          return Array.from({ length: n + 1 }, (_, i) => fn(t0 + (t1 - t0) * i / n));
        };

        for (let i = 0; i < 2 * g.m; i++) {
          for (let j = 0; j < 2 * g.m; j++) {
            const u0 = -g.R + i * g.p, u1 = u0 + g.p;
            const v0 = -g.R + j * g.p, v1 = v0 + g.p;
            const lados = [
              { id: 'n', eje: 'u', f: u1 - H, sgn: 1, ca: v0 + H, cb: v1 - H },
              { id: 's', eje: 'u', f: u0 + H, sgn: -1, ca: v0 + H, cb: v1 - H },
              { id: 'e', eje: 'v', f: v1 - H, sgn: 1, ca: u0 + H + FONDO, cb: u1 - H - FONDO },
              { id: 'w', eje: 'v', f: v0 + H, sgn: -1, ca: u0 + H + FONDO, cb: u1 - H - FONDO }
            ];
            lados.forEach(lado => {
              const L = lado.cb - lado.ca;
              const n = Math.floor(L / FRENTE);
              for (let k = 0; k < n; k++) {
                const w = L / n;
                const c0 = lado.ca + k * w, c1 = c0 + w, cm = (c0 + c1) / 2;
                const key = i + '.' + j + lado.id + k;
                const P = (c, d) => g.punto(lado, c, d);

                // Todos los azares se consumen igual, esté o no el solar ocupado
                const tieneAzar = rng.next() * 100 <= cfg.houseDensity;
                const tiene = adosadas ? (cfg.houseDensity > 0) : tieneAzar;
                const floors = rng.int(1, cfg.maxFloors);
                const tint = rng.pick(styleObj.wallTints);
                const chimney = rng.next() > 0.35;
                const balcony = floors >= 2 && rng.next() > 0.3;
                const wScale = rng.range(0.92, 1.15);
                const dScale = rng.range(0.92, 1.15);
                const conVALLA = rng.next() < FRACCION_VALLADAS;
                const conArbol = rng.next() * 100 <= cfg.treeDensity;
                const tScale = rng.range(0.9, 1.45);
                const tPine = rng.next() > 0.45;
                const tColor = rng.pick(styleObj.treeColors);

                const casa = P(cm, CASA_FONDO);
                if (!this.placementOk(casa.x, casa.z, null)) continue;
                const pf0 = P(c0, 0), pf1 = P(c1, 0);
                if (this.onExitCorridor(pf0.x, pf0.z, cfg.roadWidth * 0.5 + 2.5) || this.onExitCorridor(pf1.x, pf1.z, cfg.roadWidth * 0.5 + 2.5)) continue;
                const removed = edit.removedHouses.has(key);
                const moved = edit.movedHouses.get(key);
                const tieneCasa = tiene && !removed;

                const ponerSeto = (hid, cPos, dPos) => {
                  if (!hedges || edit.removedHedges.has(hid)) return;
                  const sp = P(cPos, dPos);
                  if (!setoPermitido(sp.x, sp.z)) return;
                  const pa = P(cPos - 0.5, dPos), pb = P(cPos + 0.5, dPos);
                  const rot = Math.atan2(-(pb.z - pa.z), pb.x - pa.x);
                  hedges.push({ id: hid, x: sp.x, y: this.getTerrainHeight(sp.x, sp.z), z: sp.z, rot });
                };
                const cercarSolar = (idPrefix, useSeto, margenPuerta) => {
                  const fn = useSeto ? setar : vallar;
                  if (cm - margenPuerta - c0 >= 1.4) fn(idPrefix + 'f1', muestra(c => P(c, -0.35), c0, cm - margenPuerta));
                  if (c1 - (cm + margenPuerta) >= 1.4) fn(idPrefix + 'f2', muestra(c => P(c, -0.35), cm + margenPuerta, c1));
                  fn(idPrefix + 'r', muestra(d => P(c1, d), -0.35, FONDO));
                  if (k === 0) fn(idPrefix + 'l', muestra(d => P(c0, d), -0.35, FONDO));
                  fn(idPrefix + 'b', muestra(c => P(c, FONDO), c1, c0));
                };
                const hrPlot = new PRNG((cfg.seed ^ hashStr('hp:' + key)) >>> 0);
                const useHedgeFence = hrPlot.next() < 0.45;
                const margenPuerta = Math.min(PUERTA / 2, w * 0.34);

                if (!adosadas && tieneCasa && cfg.hasFences && conVALLA && !moved && w >= 10.5) {
                  // Vallas integradas con setos: ~45 % cercado completo de seto y ~55 % valla de madera, con frente en la calle
                  cercarSolar(useHedgeFence ? 'hs' + key : key, useHedgeFence, margenPuerta);
                }

                if (tieneCasa) {
                  const px = moved ? moved.x : casa.x, pz = moved ? moved.z : casa.z;
                  const hy = this.getTerrainHeight(px, pz);
                  const n = g.normal(lado.eje === 'u' ? lado.f : cm, lado.eje === 'u' ? cm : lado.f, lado.eje, lado.sgn);
                  houses.push({
                    id: key, x: px, y: hy, z: pz, rot: Math.atan2(n.x, n.z),
                    wScale: Math.min(1.10, wScale), dScale: Math.min(1.10, dScale), floors, tint, chimney, balcony,
                    slotIdx: k, distCentro: Math.hypot(px, pz),
                    adosadas, anchoSlot: adosadas ? w : undefined
                  });
                  if (houses.length === 1) this.sampleHousePos.set(px, hy, pz);
                  this.colliders.push({ type: 'circle', house: true, id: key, x: px, z: pz, r: 4.5 });
                  const frente = P(cm, CASA_FONDO - 3.9);
                  addStreet('acceso-' + key, [frente, P(cm, -H)], 2.2, 0.030);
                  if (!adosadas && hasGardens && !moved && w >= 10.5) {
                    if (!cfg.hasFences || !conVALLA) {
                      if (cm - margenPuerta - c0 >= 2.8) ponerSeto('hj' + key + 'f1', (c0 + cm - margenPuerta) * 0.5, -0.35);
                      if (c1 - (cm + margenPuerta) >= 2.8) ponerSeto('hj' + key + 'f2', (cm + margenPuerta + c1) * 0.5, -0.35);
                    } else if (!useHedgeFence && hrPlot.next() <= 0.6) {
                      ponerSeto('hj' + key + 'j1', cm - 2.9, 1.8);
                      ponerSeto('hj' + key + 'j2', cm + 2.9, 1.8);
                    }
                  }
                } else {
                  if (!tiene && conArbol) {
                    const t = P(cm, FONDO - 3.5);
                    if (!edit.removedTrees.has('v' + key)) {
                      trees.push({ id: 'v' + key, x: t.x, y: this.getTerrainHeight(t.x, t.z), z: t.z, scale: tScale, isPine: tPine, color: tColor, especie: especieFor(tPine, t.x, t.z) });
                      this.colliders.push({ type: 'circle', x: t.x, z: t.z, r: 0.65 });
                    }
                  }
                  // Solares vacíos como jardines rodeados de setos continuos cuando está activo «Jardines»
                  if (!tiene && hasGardens && w >= 9.0) {
                    cercarSolar('hj' + key, true, Math.min(1.8, w * 0.25));
                    ponerSeto('hj' + key + 'in1', cm - 2.4, 3.0);
                    ponerSeto('hj' + key + 'in2', cm + 2.4, 3.0);
                  }
                }
              }
            });
          }
        }
      }

      // ¿Cabe una casa con su centro en (x, z)? Usa las mismas reglas que la generación.
      // ignoreId: la casa que se está moviendo no cuenta contra sí misma.
      placementOk(x, z, ignoreId) {
        const cfg = this.cfg;
        const r = Math.hypot(x, z);
        if (r > this.townRadius - 9 || r < 23) return false;
        if (this.enReserva(x, z, 6)) return false;
        if (cfg.hasRiver && Math.abs(x - this.getRiverX(z)) < this.riverWidth * 1.05) return false;
        if (this.onExitCorridor(x, z, cfg.roadWidth * 0.5 + 5)) return false;
        return !this.colliders.some(c => {
          if (c.wall || (c.house && c.id === ignoreId)) return false;
          const margen = (c.house && cfg.trazado === 'adosadas') ? 1.8 : 6.5;
          return this._colliderHitsPoint(c, x, z, margen, 5);
        });
      }

      // ¿(x, z) está en un solar reservado (cfg.reservas: [{ puntos: [{x, z}, …] }]) o a menos de «margen» de él?
      enReserva(x, z, margen) {
        const rs = this.cfg && this.cfg.reservas;
        if (!rs || !rs.length) return false;
        margen = margen || 0;
        return rs.some(r => {
          const P = r.puntos; let dentro = false, dmin = Infinity;
          for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
            const a = P[i], b = P[j];
            if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) dentro = !dentro;
            const vx = b.x - a.x, vz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1)));
            dmin = Math.min(dmin, Math.hypot(x - a.x - vx * t, z - a.z - vz * t));
          }
          return dentro || dmin < margen;
        });
      }

      onExitCorridor(x, z, r) {
        return (this.exitPaths || []).length > 0 && this.distToExitPaths(x, z) < r;
      }

      distToExitPaths(x, z) {
        let best = Infinity;
        (this.exitPaths || []).forEach(p => {
          for (let i = 1; i < p.points.length; i++) {
            const a = p.points[i - 1], b = p.points[i];
            const dx = b.x - a.x, dz = b.z - a.z;
            const l2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
            best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
          }
        });
        return best;
      }

      generate(cfg) {
        this.clear();
        if (!this.opts.noLights) {
          this.scene.add(this.plazaLight);
          this.scene.add(this.forgeLight);
        }
        this.cfg = cfg;
        this.configurarRio(cfg);
        const edit = indexEdits(cfg);
        this.editables = { houses: [], streets: [], walls: [], lamps: [] };
        this.terrainMesh = null;
        const rng = new PRNG(cfg.seed);
        const styleObj = ARCHITECTURAL_STYLES[cfg.style] || ARCHITECTURAL_STYLES.l2_fantasy;

        if (cfg.style !== styleKey) throw new Error('El kit es de estilo ' + styleKey + ', no de ' + cfg.style);
        this.plazaLight.color.setHex(styleObj.magicHex);

        const townRadius = 42 + cfg.size * 14;
        const manzanas = cfg.trazado === 'manzanas' || cfg.trazado === 'adosadas';
        const WORLD_SIZE = Math.max(240, (townRadius + 65) * 2);
        const RIVER_WIDTH = this.riverWidth;

        if (!this.opts.skipGround) {
        // 1. TERRENO 3D CONTINUO (cuadrícula densa con micro-relieve y humedad PBR en riberas/hondonadas)
        const terrainGeom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 128, 128);
        terrainGeom.rotateX(-Math.PI / 2);
        const tPos = terrainGeom.attributes.position;
        const tCols = new Float32Array(tPos.count * 3);
        const tHum = new Float32Array(tPos.count);

        const colG1 = new THREE.Color(styleObj.grass1);
        const colG2 = new THREE.Color(styleObj.grass2);
        const colBedDeep = new THREE.Color('#5a5146');
        const colRiverGravel = new THREE.Color('#7f7364');
        const colRiverSand = new THREE.Color('#b6a17c');
        const colPlaza = new THREE.Color(styleObj.curbHex);
        const colGrass = new THREE.Color();
        const colShore = new THREE.Color();
        const tmpCol = new THREE.Color();
        const dCauce = this.riverCauce || 9.0;
        const dBanco = this.riverBanco || (dCauce + 18.0);

        for (let i = 0; i < tPos.count; i++) {
          const vx = tPos.getX(i), vz = tPos.getZ(i);
          let vy = this.getTerrainHeight(vx, vz);

          const distCenter = Math.hypot(vx, vz);
          const dRio = cfg.hasRiver ? Math.abs(vx - this.getRiverX(vz)) : 9999;
          // Micro-relieve suave fuera de la plaza, las calles principales y el cauce
          const fueraPlaza = Math.max(0, Math.min(1, (distCenter - 19.0) / 8.0));
          const fueraEjes = Math.min(
            Math.max(0, Math.min(1, (Math.abs(vx) - 8.5) / 5.0)),
            Math.max(0, Math.min(1, (Math.abs(vz) - 8.5) / 5.0))
          );
          const fueraRio = cfg.hasRiver ? Math.max(0, Math.min(1, (dRio - dCauce * 1.1) / 5.5)) : 1.0;
          const microWave = (
            Math.sin(vx * 0.24 + 0.7) * Math.cos(vz * 0.21 - 0.4) * 0.65 +
            Math.sin((vx - vz) * 0.43) * 0.35
          );
          const micro = microWave * 0.048 * fueraPlaza * (0.25 + 0.75 * fueraEjes) * fueraRio;
          vy += micro;
          tPos.setY(i, vy);

          let hum = 0.0;
          if (distCenter >= 15.0 && distCenter <= 18.5) {
            hum = Math.max(hum, 0.22); // borde húmedo junto al bordillo de la plaza
          } else if (micro < -0.012) {
            hum = Math.max(hum, Math.min(0.68, (-micro - 0.012) / 0.036));
          }

          const n = (Math.sin(vx * 0.09) + Math.cos(vz * 0.09)) * 0.5 + 0.5;
          colGrass.lerpColors(colG1, colG2, n);
          if (distCenter < 15.5) {
            tmpCol.copy(colPlaza);
          } else if (cfg.hasRiver) {
            if (dRio <= dCauce) {
              tmpCol.lerpColors(colBedDeep, colRiverGravel, Math.min(1, dRio / dCauce));
              hum = 1.0;
            } else if (dRio < dBanco) {
              const ru = Math.max(0, Math.min(1, (dRio - dCauce) / (dBanco - dCauce)));
              const tRio = ru * ru * (3 - 2 * ru);
              colShore.lerpColors(colRiverGravel, colRiverSand, Math.min(1, ru * 2.2));
              tmpCol.lerpColors(colShore, colGrass, tRio);
              hum = Math.max(hum, Math.max(0, 1.0 - ru * 1.15));
            } else {
              tmpCol.copy(colGrass);
            }
          } else {
            tmpCol.copy(colGrass);
          }
          tHum[i] = hum;
          tCols[i * 3] = tmpCol.r;
          tCols[i * 3 + 1] = tmpCol.g;
          tCols[i * 3 + 2] = tmpCol.b;
        }
        terrainGeom.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
        terrainGeom.setAttribute('aHumedad', new THREE.BufferAttribute(tHum, 1));
        terrainGeom.computeVertexNormals();

        const MatTerrainPbr = THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial;
        const terrainMat = new MatTerrainPbr(Object.assign({
          vertexColors: true,
          roughness: 0.90,
          metalness: 0.02
        }, THREE.MeshPhysicalMaterial ? { clearcoat: 0.9, clearcoatRoughness: 0.10 } : {}));
        if (typeof terrainMat.onBeforeCompile === 'function') {
          terrainMat.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', '#include <common>\nattribute float aHumedad;\nvarying float vHumedadV;\nvarying vec3 vVWorld;')
              .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHumedadV = aHumedad;\nvVWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', [
                '#include <common>',
                'varying float vHumedadV;',
                'varying vec3 vVWorld;',
                'float vHash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
                'float vNoise2(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(vHash2(i), vHash2(i + vec2(1.0, 0.0)), u.x), mix(vHash2(i + vec2(0.0, 1.0)), vHash2(i + vec2(1.0, 1.0)), u.x), u.y); }'
              ].join('\n'))
              .replace('#include <color_fragment>', [
                '#include <color_fragment>',
                'float vN1 = vNoise2(vVWorld.xz * 0.45);',
                'float vN2 = vNoise2(vVWorld.xz * 0.19 + 4.3);',
                'float humV = clamp(vHumedadV, 0.0, 1.0);',
                'float charcoV = smoothstep(0.58, 0.86, humV * 0.80 + vN2 * 0.34);',
                'float microVarV = 0.91 + 0.16 * vN1;',
                'diffuseColor.rgb *= mix(microVarV, 0.72, clamp(humV * 0.62 + charcoV * 0.38, 0.0, 1.0));'
              ].join('\n'))
              .replace('#include <roughnessmap_fragment>', [
                '#include <roughnessmap_fragment>',
                'roughnessFactor = mix(roughnessFactor, mix(0.30, 0.10, charcoV), clamp(humV * 0.55 + charcoV * 0.88, 0.0, 1.0));'
              ].join('\n'))
              .replace('#include <normal_fragment_maps>', [
                '#include <normal_fragment_maps>',
                'normal = normalize(mix(normal, nonPerturbedNormal, charcoV * 0.82));'
              ].join('\n'))
              .replace('#include <lights_physical_fragment>', [
                '#include <lights_physical_fragment>',
                '#ifdef USE_CLEARCOAT',
                'material.clearcoat = clamp(charcoV * 0.90 + humV * 0.22, 0.0, 0.90);',
                'material.clearcoatRoughness = clamp(mix(0.34, 0.08, charcoV), 0.0525, 1.0);',
                '#endif'
              ].join('\n'));
          };
        }
        const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
        terrainMesh.receiveShadow = true;
        this.scene.add(terrainMesh);
        this.objects.push(terrainMesh);
        this.terrainMesh = terrainMesh;

        }

        // 2. RÍO Y PUENTE (principal texturizado con calle+pared o modelos GLB puente0/puente1/puente3)
        const lampsList = [];
        let bridgeGroup = null;
        if (cfg.hasRiver) {
          const waterHalfW = (RIVER_WIDTH + 6) * 0.5;
          const waterGeom = new THREE.PlaneGeometry(waterHalfW * 2, WORLD_SIZE, 24, 90);
          waterGeom.rotateX(-Math.PI / 2);
          const wPos = waterGeom.attributes.position;
          const wCols = new Float32Array(wPos.count * 3);
          for (let i = 0; i < wPos.count; i++) {
            const lxLocal = wPos.getX(i);
            const lz = wPos.getZ(i);
            const foamR = Math.min(1, Math.abs(lxLocal) / waterHalfW);
            wCols[i * 3] = foamR;
            wCols[i * 3 + 1] = 1.0;
            wCols[i * 3 + 2] = 0.0;
            wPos.setX(i, lxLocal + this.getRiverX(lz));
            wPos.setY(i, -0.65);
          }
          waterGeom.setAttribute('color', new THREE.BufferAttribute(wCols, 3));
          waterGeom.computeVertexNormals();
          this.waterMesh = new THREE.Mesh(waterGeom, matWater);
          this.scene.add(this.waterMesh);
          this.objects.push(this.waterMesh);

          const bridgeStyle = resolveBridgeStyle(cfg);
          const bx = this.getRiverX(0);
          const by = Math.max(0, this.getTerrainHeight(bx - RIVER_WIDTH, 0));
          const bSpan = RIVER_WIDTH + 8.0;
          const halfS = bSpan * 0.5 + 3.5;
          const pA = { x: bx - halfS, z: 0 }, pB = { x: bx + halfS, z: 0 };
          const hA = this.getTerrainHeight(pA.x, pA.z) + 0.04, hB = this.getTerrainHeight(pB.x, pB.z) + 0.04;

          bridgeGroup = new THREE.Group();
          if (bridgeStyle === 'principal') {
            const matPared = getBridgeWallMaterial();
            const matCalzada = getBridgeRoadMaterial(cfg);
            const arcoPuente = 1.45;
            const halfWalkW = cfg.roadWidth * 0.55;
            this.bridgeBounds = {
              centerX: bx,
              baseY: by,
              halfSpan: halfS,
              minX: pA.x,
              maxX: pB.x,
              minZ: -halfWalkW,
              maxZ: halfWalkW,
              style: 'principal'
            };
            const topAt = this.construirTablero(bridgeGroup, pA, pB, {
              ancho: cfg.roadWidth + 0.5, hA, hB, arco: arcoPuente, grosor: 0.28, tramos: 12, mat: matCalzada, uvScale: 3.4
            });
            // Cuerpo estructural y bóveda inferior de sillería con textura real de pared
            this.construirTablero(bridgeGroup, pA, pB, {
              ancho: cfg.roadWidth + 1.2, hA, hB, arco: arcoPuente, grosor: 1.05, tramos: 12, mat: matPared, arriba: -0.22, uvScale: 2.8
            });
            [-halfWalkW, halfWalkW].forEach(pz => {
              this.construirTablero(bridgeGroup, pA, pB, {
                ancho: 0.65, hA, hB, arco: arcoPuente, grosor: 1.15, tramos: 12, mat: matPared, lateral: pz, arriba: 1.1, uvScale: 2.8
              });
              const nPostes = 5;
              for (let pi = 0; pi < nPostes; pi++) {
                const s = pi / (nPostes - 1);
                const px = pA.x + (pB.x - pA.x) * s;
                const py = topAt(s);
                const wPost = (pi === 0 || pi === nPostes - 1 || pi === 2) ? 0.96 : 0.85;
                const hPost = (pi === 0 || pi === nPostes - 1 || pi === 2) ? 1.48 : 1.35;
                const postGeo = new THREE.BoxGeometry(wPost, hPost, wPost);
                tileBoxUV(postGeo, 2.6);
                const postM = new THREE.Mesh(postGeo, matPared);
                postM.position.set(px, py + hPost * 0.5 - 0.1, pz);
                postM.castShadow = postM.receiveShadow = true;
                bridgeGroup.add(postM);
                if (pi > 0 && pi < nPostes - 1) {
                  const pilarGeo = new THREE.BoxGeometry(1.15, 6.2, 1.15);
                  tileBoxUV(pilarGeo, 2.8);
                  const pilar = new THREE.Mesh(pilarGeo, matPared);
                  pilar.position.set(px, py - 3.1, pz * 0.88);
                  pilar.castShadow = pilar.receiveShadow = true;
                  bridgeGroup.add(pilar);
                }
              }
              this.colliders.push({ type: 'box', minX: this.bridgeBounds.minX, maxX: this.bridgeBounds.maxX, minZ: pz - 0.45, maxZ: pz + 0.45 });
            });
            this.bridgeTopAt = topAt;

            if (cfg.hasLamps) {
              const alturaFarola = x => topAt((x - pA.x) / (pB.x - pA.x)) + 1.35;
              lampsList.push(
                { x: bx - bSpan * 0.45, y: alturaFarola(bx - bSpan * 0.45), z: -halfWalkW, rot: 0, style: 0 },
                { x: bx + bSpan * 0.45, y: alturaFarola(bx + bSpan * 0.45), z: -halfWalkW, rot: 0, style: 0 },
                { x: bx - bSpan * 0.45, y: alturaFarola(bx - bSpan * 0.45), z:  halfWalkW, rot: Math.PI, style: 0 },
                { x: bx + bSpan * 0.45, y: alturaFarola(bx + bSpan * 0.45), z:  halfWalkW, rot: Math.PI, style: 0 }
              );
            }
          } else {
            const spec = calcularPuenteGLB(bridgeStyle, pA, pB, hA, hB, cfg.roadWidth, { waterLevel: -0.65 });
            this.bridgeBounds = {
              centerX: bx,
              baseY: by,
              halfSpan: halfS,
              minX: pA.x,
              maxX: pB.x,
              minZ: -spec.halfWalkW,
              maxZ: spec.halfWalkW,
              style: bridgeStyle,
              spec
            };
            this.construirPuenteGLBEn(spec, cfg, bridgeGroup, cfg.roadWidth);
            this.bridgeTopAt = spec.topAt;

            [-1, 1].forEach(side => {
              const pz = side * (spec.halfWalkW + 0.40);
              this.colliders.push({ type: 'box', minX: pA.x, maxX: pB.x, minZ: pz - 0.44, maxZ: pz + 0.44 });
            });
            if (bridgeStyle === 'puente1' && spec.meta.doorHalfW > 0) {
              const towHalfX = spec.meta.towerHalfX * spec.scaleX + 0.25;
              const doorZ = spec.meta.doorHalfW * spec.scaleZ;
              const outerZ = spec.outerHalfW + 0.45;
              [-1, 1].forEach(side => {
                const z0 = side * doorZ, z1 = side * outerZ;
                this.colliders.push({
                  type: 'box',
                  minX: spec.cx - towHalfX, maxX: spec.cx + towHalfX,
                  minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1)
                });
              });
            }
            if (cfg.hasLamps) {
              const lz = spec.outerHalfW + 0.45;
              const estL = bridgeStyle === 'puente3' ? 1 : 2;
              const ax = pA.x - 0.6, bxEnd = pB.x + 0.6;
              lampsList.push(
                { x: ax, y: this.getTerrainHeight(ax, -lz), z: -lz, rot: 0, style: estL },
                { x: bxEnd, y: this.getTerrainHeight(bxEnd, -lz), z: -lz, rot: 0, style: estL },
                { x: ax, y: this.getTerrainHeight(ax, lz), z: lz, rot: Math.PI, style: estL },
                { x: bxEnd, y: this.getTerrainHeight(bxEnd, lz), z: lz, rot: Math.PI, style: estL }
              );
            }
          }
        }

        // 3. SISTEMA DE CALLES CONECTADAS
        const roadsGroup = new THREE.Group();
        const roadExtent = townRadius + 28;
        const matCalle = materialCallePara(cfg);
        this.townRadius = townRadius;

        // Calle interna: se puede borrar o desplazar con las ediciones. Las salidas hacia el mundo no pasan por aquí.
        const pushRoad = (id, pts, width, yOffset, extra) => {
          this.editables.streets.push(Object.assign({ id: id, pts: pts, width: width }, extra || {}));
          const mesh = this.buildConformingRoadMesh(pts, width, yOffset, matCalle);
          roadsGroup.add(mesh);
          return mesh;
        };
        const addStreet = (id, pts, width, yOffset) => {
          if (edit.removedStreets.has(id)) return null;
          const off = edit.movedStreets.get(id);
          const final = off ? pts.map(p => ({ x: p.x + off.dx, z: p.z + off.dz })) : pts;
          return pushRoad(id, final, width, yOffset);
        };

        const ringZOffsets = [-28, 28];
        if (cfg.size >= 4) ringZOffsets.push(-52, 52);

        let wallAnchors = null;
        if (manzanas) {
          // Cuadrícula de calles en coordenadas (u, v) llevada al mundo con una onda suave (ver geometriaManzanas)
          const g = this.manzanaGeo = this.geometriaManzanas(cfg, townRadius);
          const anchoCalle = cfg.roadWidth * 0.9;
          const addCorte = (id, pts, width) => {
            if (edit.removedStreets.has(id)) return;
            const off = edit.movedStreets.get(id);
            const final = off ? pts.map(q => ({ x: q.x + off.dx, z: q.z + off.dz })) : pts;
            // la calle se corta en el borde de la plaza: no pasa por encima del adoquinado
            const RP = 15.4, dentro = q => Math.hypot(q.x, q.z) < RP || this.enReserva(q.x, q.z, 1.5);
            const corte = (a, b) => { // punto del segmento a-b sobre el borde de la plaza
              let t0 = 0, t1 = 1;
              for (let it = 0; it < 20; it++) { const tm = (t0 + t1) / 2, m = { x: a.x + (b.x - a.x) * tm, z: a.z + (b.z - a.z) * tm }; if (dentro(m) === dentro(a)) t0 = tm; else t1 = tm; }
              return { x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 };
            };
            const trozos = [[]];
            final.forEach((q, i) => {
              const prev = final[i - 1], tr = trozos[trozos.length - 1];
              if (dentro(q)) { if (prev && !dentro(prev)) { tr.push(corte(prev, q)); trozos.push([]); } }
              else { if (prev && dentro(prev)) tr.push(corte(prev, q)); tr.push(q); }
            });
            trozos.filter(t => t.length > 1).forEach(t => this.splitAtRiver(cfg, t, width, roadsGroup, matAtlas).forEach(pc => {
              if (pc.length > 1) pushRoad(id, pc, width, 0.034);
            }));
          };
          const n = Math.ceil(2 * g.R / 3.5);
          for (let k = -g.m; k <= g.m; k++) {
            const c = k * g.p;
            const norte = [], este = [];
            for (let i = 0; i <= n; i++) {
              const t = -g.R + 2 * g.R * i / n;
              norte.push(g.W(c, t));
              este.push(g.W(t, c));
            }
            addCorte('calle-n' + k, norte, anchoCalle);
            addCorte('calle-e' + k, este, anchoCalle);
          }
          wallAnchors = {
            N: { inner: g.W(0, -g.R), gate: { x: 0, z: -townRadius }, dir: { x: 0, z: -1 } },
            S: { inner: g.W(0, g.R),  gate: { x: 0, z:  townRadius }, dir: { x: 0, z:  1 } },
            W: { inner: g.W(-g.R, 0), gate: { x: -townRadius, z: 0 }, dir: { x: -1, z: 0 } },
            E: { inner: g.W(g.R, 0),  gate: { x:  townRadius, z: 0 }, dir: { x:  1, z: 0 } }
          };
          this.exitPaths = this.buildExitPaths(cfg, townRadius, WORLD_SIZE, wallAnchors);
        } else {
          const zCurveW = Math.sin(-townRadius * 0.04) * (cfg.curve * 0.35);
          wallAnchors = {
            N: { inner: { x: this.getMainRoadX(-townRadius), z: -townRadius }, gate: { x: this.getMainRoadX(-townRadius), z: -townRadius }, dir: { x: 0, z: -1 } },
            S: { inner: { x: this.getMainRoadX(townRadius),  z:  townRadius }, gate: { x: this.getMainRoadX(townRadius),  z:  townRadius }, dir: { x: 0, z:  1 } },
            W: { inner: { x: -townRadius, z: zCurveW },                        gate: { x: -townRadius, z: zCurveW },                        dir: { x: -1, z: 0 } },
            E: (!cfg.hasRiver || (this.bridgeBounds ? this.bridgeBounds.maxX : this.getRiverX(0) + RIVER_WIDTH * 0.65) < townRadius - 4)
              ? { inner: { x: townRadius, z: 0 }, gate: { x: townRadius, z: 0 }, dir: { x: 1, z: 0 } }
              : null
          };
          this.exitPaths = this.buildExitPaths(cfg, townRadius, WORLD_SIZE, wallAnchors);
          const hasCardinalExit = dir => this.exitPaths.some(p => p.cardinal === dir);

          const zStartMain = hasCardinalExit('N') ? -townRadius : -roadExtent;
          const zEndMain   = hasCardinalExit('S') ?  townRadius :  roadExtent;
          const mainRoadPts = [];
          for (let z = zStartMain; z <= zEndMain + 0.01; z += 3.5) {
            const zClamped = Math.min(z, zEndMain);
            mainRoadPts.push({ x: this.getMainRoadX(zClamped), z: zClamped });
          }
          addStreet('principal', mainRoadPts, cfg.roadWidth, 0.036);

          const eastWestPtsLeft = [];
          const xStartW = hasCardinalExit('W') ? -townRadius : -roadExtent;
          const bridgeStopX = cfg.hasRiver
            ? (this.bridgeBounds ? this.bridgeBounds.minX + 0.9 : (this.getRiverX(0) - RIVER_WIDTH * 0.65))
            : (hasCardinalExit('E') ? townRadius : roadExtent);
          for (let x = xStartW; x <= bridgeStopX + 0.01; x += 3.5) {
            const xc = Math.min(x, bridgeStopX);
            eastWestPtsLeft.push({ x: xc, z: Math.sin(xc * 0.04) * (cfg.curve * 0.35) * Math.min(1, Math.abs(xc) / 20) });
          }
          addStreet('este-oeste-izq', eastWestPtsLeft, cfg.roadWidth * 0.9, 0.034);

          if (cfg.hasRiver) {
            const eastWestPtsRight = [];
            const bridgeResumeX = this.bridgeBounds ? this.bridgeBounds.maxX - 0.9 : (this.getRiverX(0) + RIVER_WIDTH * 0.65);
            const xEndE = hasCardinalExit('E') ? townRadius : roadExtent;
            for (let x = bridgeResumeX; x <= xEndE + 0.01; x += 3.5) {
              eastWestPtsRight.push({ x: Math.min(x, xEndE), z: 0 });
            }
            if (eastWestPtsRight.length > 1) {
              addStreet('este-oeste-der', eastWestPtsRight, cfg.roadWidth * 0.9, 0.034);
            }
          }

          ringZOffsets.forEach(rz => {
            const secPts = [];
            const maxSecX = cfg.hasRiver ? Math.min(townRadius - 8, this.getRiverX(rz) - RIVER_WIDTH * 0.85) : (townRadius - 8);
            for (let x = -(townRadius - 8); x <= maxSecX; x += 4.0) {
              const curveZ = rz + Math.cos(x * 0.06) * (cfg.curve * 0.3);
              secPts.push({ x: x, z: curveZ });
            }
            if (secPts.length > 1) {
              addStreet('anillo:' + rz, secPts, cfg.roadWidth * 0.72, 0.031);
            }
          });
        }

        // 3b. SALIDAS HACIA LOS CAMINOS DEL MUNDO (cfg.exits) con la misma textura matCalle
        const exitPieces = this.buildExitRoadPieces(cfg, this.exitPaths, roadsGroup, matCalle);
        const anchoSalida = manzanas ? cfg.roadWidth * 0.9 : cfg.roadWidth * 0.92;
        exitPieces.forEach(pts => {
          const lastP = pts[pts.length - 1];
          const zLast = lastP ? (lastP.z !== undefined ? lastP.z : lastP.y) : 0;
          const enBordePueblo = lastP ? Math.hypot(lastP.x, zLast) > townRadius + 12 : false;
          roadsGroup.add(this.buildConformingRoadMesh(pts, anchoSalida, 0.034, matCalle, { fadeEnd: enBordePueblo }));
        });
        if (this.exitPaths.length) this.addExitSigns(roadsGroup, this.exitPaths);

        // 4. GRAN PLAZA CENTRAL CON MOSAICO RADIAL ENRASADA Y MONUMENTO / GATEKEEPER
        const plazaY = this.getTerrainHeight(0, 0);
        const plazaDiscG = new THREE.CylinderGeometry(15.5, 16.4, 0.10, 48);
        if (plazaDiscG.attributes && plazaDiscG.attributes.position && plazaDiscG.attributes.uv) {
          const pPos = plazaDiscG.attributes.position;
          const pNorm = plazaDiscG.attributes.normal;
          const pUv = plazaDiscG.attributes.uv;
          for (let vi = 0; vi < pPos.count; vi++) {
            if (pNorm && pNorm.getY(vi) > 0.5) {
              pUv.setXY(vi, 0.5 + pPos.getX(vi) / 31.6, 0.5 + pPos.getZ(vi) / 31.6);
            } else {
              pUv.setXY(vi, (Math.atan2(pPos.getZ(vi), pPos.getX(vi)) / (Math.PI * 2) + 0.5) * 8.0, pUv.getY(vi) * 0.15);
            }
          }
          pUv.needsUpdate = true;
        }
        const plazaDiscM = new THREE.Mesh(plazaDiscG, matPlaza.map ? matPlaza : matAtlas);
        plazaDiscM.position.set(0, plazaY - 0.005, 0);
        plazaDiscM.receiveShadow = true;
        roadsGroup.add(plazaDiscM);

        const monumentGroup = new THREE.Group();
        monumentGroup.position.set(0, plazaY + 0.045, 0);

        const basinG = new THREE.CylinderGeometry(3.4, 3.8, 0.85, 16);
        mapUVBand(basinG, 0.25, 0.50);
        const basinM = new THREE.Mesh(basinG, matAtlas);
        basinM.position.y = 0.42; basinM.castShadow = true;
        monumentGroup.add(basinM);

        const waterDisk = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 0.7, 16), matWater);
        waterDisk.position.y = 0.48;
        monumentGroup.add(waterDisk);

        const pedestalG = new THREE.CylinderGeometry(0.7, 1.1, 3.2, 8);
        mapUVBand(pedestalG, 0.25, 0.50);
        const pedestalM = new THREE.Mesh(pedestalG, matAtlas);
        pedestalM.position.y = 1.6; pedestalM.castShadow = true;
        monumentGroup.add(pedestalM);

        if (cfg.hasMagic) {
          const crystalG = new THREE.OctahedronGeometry(1.35, 0);
          const crystalM = new THREE.Mesh(crystalG, matMagicCrystal);
          crystalM.position.y = 4.5;
          monumentGroup.add(crystalM);
          this.animatedCrystals.push({ mesh: crystalM, baseY: 4.5, phase: 0 });
        }
        this.plazaLight.position.set(0, plazaY + 6.0, 0);
        this.colliders.push({ type: 'circle', x: 0, z: 0, r: 3.8 });
        roadsGroup.add(monumentGroup);

        // 5. MURALLAS FORTIFICADAS CON ALMENAS, TORRES, PUERTAS ENCAJADAS Y PUENTES COLGANTES
        let wallGroup = null;
        if (cfg.hasWalls) {
          wallGroup = new THREE.Group();
          const TWO_PI = Math.PI * 2;
          const normAng = a => ((a % TWO_PI) + TWO_PI) % TWO_PI;
          const angDist = (a, b) => {
            let d = Math.abs(normAng(a) - normAng(b));
            return d > Math.PI ? TWO_PI - d : d;
          };
          const cutIntervals = (intervals, oMinRaw, oMaxRaw) => {
            const cutSingle = (arr, c0, c1) => {
              const out = [];
              arr.forEach(([s0, s1]) => {
                if (c1 <= s0 || c0 >= s1) { out.push([s0, s1]); return; }
                if (c0 > s0) out.push([s0, Math.min(s1, c0)]);
                if (c1 < s1) out.push([Math.max(s0, c1), s1]);
              });
              return out;
            };
            const span = oMaxRaw - oMinRaw;
            if (span >= TWO_PI) return [];
            const c0 = normAng(oMinRaw), c1 = c0 + span;
            if (c1 <= TWO_PI) return cutSingle(intervals, c0, c1);
            return cutSingle(cutSingle(intervals, c0, TWO_PI), 0, c1 - TWO_PI);
          };

          // Detectar intersecciones reales de calles y caminos de salida con la circunferencia de la muralla
          const intersectCircle = (pts, rad, width) => {
            const hits = [];
            if (!pts || pts.length < 2) return hits;
            for (let k = 0; k < pts.length - 1; k++) {
              const p0 = pts[k], p1 = pts[k + 1];
              const r0 = Math.hypot(p0.x, p0.z), r1 = Math.hypot(p1.x, p1.z);
              if ((r0 - rad) * (r1 - rad) <= 0) {
                const denom = (r1 - r0);
                const t = Math.abs(denom) > 1e-5 ? Math.max(0, Math.min(1, (rad - r0) / denom)) : 0.5;
                let hx = p0.x + (p1.x - p0.x) * t;
                let hz = p0.z + (p1.z - p0.z) * t;
                const hl = Math.hypot(hx, hz) || 1;
                hx = hx / hl * rad;
                hz = hz / hl * rad;
                hits.push({ x: hx, z: hz, ang: normAng(Math.atan2(hz, hx)), width: width || cfg.roadWidth });
              }
            }
            return hits;
          };

          const wallGates = [];
          const pushGateCandidate = (h) => {
            if (cfg.hasRiver && Math.abs(h.x - this.getRiverX(h.z)) < RIVER_WIDTH * 0.85) return;
            if (wallGates.some(g => Math.hypot(g.x - h.x, g.z - h.z) < 14)) return;
            wallGates.push(h);
          };
          (this.editables.streets || []).forEach(st => {
            if (!st || (st.id && st.id.startsWith('acceso-'))) return;
            intersectCircle(st.pts, townRadius, st.width).forEach(pushGateCandidate);
          });
          (this.exitPaths || []).forEach(p => {
            intersectCircle(p.points, townRadius, cfg.roadWidth * 0.92).forEach(pushGateCandidate);
          });

          // Detectar exactamente dónde cruza el río la circunferencia de la muralla (Norte y Sur)
          const wallRiverCrossings = [];
          if (cfg.hasRiver) {
            [Math.PI * 1.5, Math.PI * 0.5].forEach(angMid0 => {
              let bestAng = angMid0, bestDiff = Infinity;
              for (let da = -0.85; da <= 0.85; da += 0.005) {
                const th = angMid0 + da;
                const rx = Math.cos(th) * townRadius, rz = Math.sin(th) * townRadius;
                const diff = Math.abs(rx - this.getRiverX(rz));
                if (diff < bestDiff) { bestDiff = diff; bestAng = th; }
              }
              if (bestDiff > 4.5) return;
              const bankHalf = RIVER_WIDTH * 0.78;
              let thL = bestAng, thR = bestAng;
              while (thL > bestAng - 0.65 && Math.abs(Math.cos(thL) * townRadius - this.getRiverX(Math.sin(thL) * townRadius)) < bankHalf) thL -= 0.005;
              while (thR < bestAng + 0.65 && Math.abs(Math.cos(thR) * townRadius - this.getRiverX(Math.sin(thR) * townRadius)) < bankHalf) thR += 0.005;
              const pA = { x: Math.cos(thL) * townRadius, z: Math.sin(thL) * townRadius, ang: normAng(thL) };
              const pB = { x: Math.cos(thR) * townRadius, z: Math.sin(thR) * townRadius, ang: normAng(thR) };
              if (Math.hypot(pB.x - pA.x, pB.z - pA.z) >= RIVER_WIDTH * 1.05) {
                wallRiverCrossings.push({ pA, pB, thMin: thL, thMax: thR });
              }
            });
          }

          // Intervalos de apertura en el perímetro (encajan al milímetro con pilares de puertas y torres de puente)
          const openingIntervals = [];
          wallGates.forEach(g => {
            g.halfClear = Math.max(4.4, g.width * 0.56);
            g.pillarW = 2.4;
            const dAng = (g.halfClear + 0.35) / townRadius;
            openingIntervals.push([g.ang - dAng, g.ang + dAng]);
          });
          wallRiverCrossings.forEach(rc => {
            const towerInset = 0.8 / townRadius;
            openingIntervals.push([rc.thMin + towerInset, rc.thMax - towerInset]);
          });

          const wallSegs = 36;
          for (let i = 0; i < wallSegs; i++) {
            // Tramo quitado a mano: no se dibuja ni su torre ni sus colisionadores
            if (edit.removedWalls.has(i)) continue;
            const a1 = (i / wallSegs) * TWO_PI;
            const a2 = ((i + 1) / wallSegs) * TWO_PI;

            // Puerta manual editada (solo si el tramo completo no está en un hueco)
            const fullMx = Math.cos((a1 + a2) * 0.5) * townRadius;
            const fullMz = Math.sin((a1 + a2) * 0.5) * townRadius;
            let pieces = [[a1, a2]];
            openingIntervals.forEach(([oMin, oMax]) => { pieces = cutIntervals(pieces, oMin, oMax); });
            if (!pieces.length) continue;

            this.editables.walls.push({ id: i, x: fullMx, z: fullMz });

            if (edit.gates.has(i) && pieces.length === 1 && Math.abs((pieces[0][1] - pieces[0][0]) - (a2 - a1)) < 0.005) {
              const wy = this.getTerrainHeight(fullMx, fullMz);
              const wallRot = -((a1 + a2) * 0.5) + Math.PI / 2;
              const tx = Math.sin((a1 + a2) * 0.5), tz = -Math.cos((a1 + a2) * 0.5);
              [-1, 1].forEach(sd => {
                const pG = new THREE.BoxGeometry(1.6, 8.5, 2.6);
                mapUVBand(pG, 0.25, 0.50);
                const pM = new THREE.Mesh(pG, matAtlas);
                pM.position.set(fullMx + tx * 3.2 * sd, wy + 4.25, fullMz + tz * 3.2 * sd);
                pM.rotation.y = wallRot;
                pM.castShadow = pM.receiveShadow = true;
                wallGroup.add(pM);
                this.colliders.push({ type: 'circle', x: fullMx + tx * 3.2 * sd, z: fullMz + tz * 3.2 * sd, r: 1.3 });
              });
              const lG = new THREE.BoxGeometry(8.0, 1.6, 2.6);
              mapUVBand(lG, 0.25, 0.50);
              const lM = new THREE.Mesh(lG, matAtlas);
              lM.position.set(fullMx, wy + 7.6, fullMz);
              lM.rotation.y = wallRot;
              lM.castShadow = true;
              wallGroup.add(lM);
              continue;
            }

            let towerPlacedForSeg = false;
            pieces.forEach(([sa, sb]) => {
              const segArc = sb - sa;
              if (segArc * townRadius < 0.7) return;
              const midA = (sa + sb) * 0.5;
              const mx = Math.cos(midA) * townRadius;
              const mz = Math.sin(midA) * townRadius;
              const wy = this.getTerrainHeight(mx, mz);
              const segLen = segArc * townRadius + 0.45;
              const wallRot = -midA + Math.PI / 2;

              // El tramo baja hasta el punto más bajo del terreno bajo sus dos extremos (en una ladera no queda en el aire)
              const dirX = Math.sin(midA), dirZ = -Math.cos(midA);
              const yExt = Math.min(
                this.getTerrainHeight(mx + dirX * segLen / 2, mz + dirZ * segLen / 2),
                this.getTerrainHeight(mx - dirX * segLen / 2, mz - dirZ * segLen / 2),
                wy
              );
              const wTop = wy + 6.95, wBase = yExt - 0.6;
              const esPalisade = !!styleObj.palisade;
              const tStyle = styleObj.towerStyle || 'round';

              if (esPalisade) {
                // Empalizada de troncos puntiagudos para asentamientos de frontera con muralla
                const palG = new THREE.Group();
                palG.position.set(mx, 0, mz);
                palG.rotation.y = wallRot;
                const nLogs = Math.max(2, Math.round(segLen / 1.1));
                const stepL = segLen / nLogs;
                for (let li = 0; li < nLogs; li++) {
                  const lx = -segLen * 0.5 + (li + 0.5) * stepL;
                  const logH = (wTop - wBase) - 0.6 + ((li % 3) * 0.25);
                  const logG = new THREE.CylinderGeometry(0.42, 0.48, logH, 6);
                  mapUVBand(logG, 0.0, 0.25);
                  const logM = new THREE.Mesh(logG, matAtlas);
                  logM.position.set(lx, wBase + logH * 0.5, 0);
                  logM.castShadow = logM.receiveShadow = true;
                  palG.add(logM);
                  const tipM = new THREE.Mesh(new THREE.ConeGeometry(0.43, 0.9, 6), matSignWood);
                  tipM.position.set(lx, wBase + logH + 0.45, 0);
                  tipM.castShadow = true;
                  palG.add(tipM);
                }
                [wy + 2.2, wy + 4.8].forEach(by => {
                  const braceM = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.36, 1.15), matSignWood);
                  braceM.position.set(0, by, 0);
                  braceM.castShadow = true;
                  palG.add(braceM);
                });
                wallGroup.add(palG);
              } else {
                const wG = new THREE.BoxGeometry(segLen, wTop - wBase, 2.4);
                mapUVBand(wG, 0.25, 0.50);
                const wM = new THREE.Mesh(wG, matAtlas);
                wM.position.set(mx, (wTop + wBase) / 2, mz);
                wM.rotation.y = wallRot;
                wM.castShadow = wM.receiveShadow = true;
                wallGroup.add(wM);

                // Almenas exteriores (merlones) y contrafuertes sobre el tramo de muralla
                if (segLen >= 2.2) {
                  const detailG = new THREE.Group();
                  detailG.position.set(mx, wy, mz);
                  detailG.rotation.y = wallRot;

                  // Cornisa superior saliente del adarve
                  const cornG = new THREE.BoxGeometry(segLen, 0.35, 2.75);
                  mapUVBand(cornG, 0.25, 0.50);
                  const cornM = new THREE.Mesh(cornG, matAtlas);
                  cornM.position.set(0, 6.95, 0);
                  cornM.castShadow = true;
                  detailG.add(cornM);

                  // Merlones (almenas) espaciados a lo largo de la muralla exterior
                  const nMerlons = Math.max(1, Math.floor(segLen / 2.2));
                  const mStep = segLen / nMerlons;
                  for (let mi = 0; mi < nMerlons; mi++) {
                    const mOffX = -segLen * 0.5 + (mi + 0.5) * mStep;
                    const mG = new THREE.BoxGeometry(Math.min(1.15, mStep * 0.56), 1.05, 0.72);
                    mapUVBand(mG, 0.25, 0.50);
                    const mMesh = new THREE.Mesh(mG, matAtlas);
                    mMesh.position.set(mOffX, 7.62, 0.92);
                    mMesh.castShadow = true;
                    detailG.add(mMesh);

                    // Remate triangular para estilos enano/fortificado o élfico
                    if (tStyle === 'square' || tStyle === 'spire') {
                      const capG = new THREE.BoxGeometry(Math.min(1.28, mStep * 0.62), 0.22, 0.84);
                      mapUVBand(capG, 0.75, 1.00);
                      const capM = new THREE.Mesh(capG, matAtlas);
                      capM.position.set(mOffX, 8.24, 0.92);
                      detailG.add(capM);
                    }
                  }

                  // Contrafuerte exterior central si el tramo es largo
                  if (segLen >= 5.2 && i % 2 === 1) {
                    const butH = (wTop - wBase) * 0.82;
                    const butG = new THREE.BoxGeometry(1.05, butH, 0.85);
                    mapUVBand(butG, 0.25, 0.50);
                    const butM = new THREE.Mesh(butG, matAtlas);
                    butM.position.set(0, (wTop + wBase) * 0.5 - wy - 0.5, 1.35);
                    butM.castShadow = butM.receiveShadow = true;
                    detailG.add(butM);
                  }
                  wallGroup.add(detailG);
                }
              }

              if (i % 3 === 0 && !towerPlacedForSeg && segArc * townRadius >= 3.0) {
                const nearGateOrBridge = wallGates.some(g => angDist(midA, g.ang) * townRadius < g.halfClear + g.pillarW + 2.8)
                  || wallRiverCrossings.some(rc => angDist(midA, rc.pA.ang) * townRadius < 4.5 || angDist(midA, rc.pB.ang) * townRadius < 4.5);
                if (!nearGateOrBridge) {
                  towerPlacedForSeg = true;
                  if (esPalisade) {
                    // Atalaya de madera de frontera
                    const tG = new THREE.BoxGeometry(4.4, 9.6, 4.4);
                    mapUVBand(tG, 0.0, 0.25);
                    const tM = new THREE.Mesh(tG, matAtlas);
                    tM.position.set(mx, wy + 4.4, mz);
                    tM.rotation.y = wallRot;
                    tM.castShadow = tM.receiveShadow = true;
                    wallGroup.add(tM);

                    const tRoofG = new THREE.ConeGeometry(3.5, 3.2, 4);
                    mapConeRoofUV(tRoofG, 4, 2);
                    const tRoofM = new THREE.Mesh(tRoofG, getStyleStaticRoofMaterial());
                    tRoofM.position.set(mx, wy + 10.7, mz);
                    tRoofM.rotation.y = wallRot + Math.PI * 0.25;
                    tRoofM.castShadow = true;
                    wallGroup.add(tRoofM);
                    this.colliders.push({ type: 'circle', x: mx, z: mz, r: 3.1 });
                  } else if (tStyle === 'square') {
                    // Bastión cuadrado almenado con brasero en la cima (enano / fortificado)
                    const bG = new THREE.BoxGeometry(5.5, 11.8, 5.5);
                    mapUVBand(bG, 0.25, 0.50);
                    const bM = new THREE.Mesh(bG, matAtlas);
                    bM.position.set(mx, wy + 5.2, mz);
                    bM.rotation.y = wallRot;
                    bM.castShadow = bM.receiveShadow = true;
                    wallGroup.add(bM);

                    const corG = new THREE.BoxGeometry(6.1, 0.7, 6.1);
                    mapUVBand(corG, 0.25, 0.50);
                    const corM = new THREE.Mesh(corG, matAtlas);
                    corM.position.set(mx, wy + 11.1, mz);
                    corM.rotation.y = wallRot;
                    corM.castShadow = true;
                    wallGroup.add(corM);

                    const topGroup = new THREE.Group();
                    topGroup.position.set(mx, wy + 11.85, mz);
                    topGroup.rotation.y = wallRot;
                    [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5], [0, 2.5], [0, -2.5], [2.5, 0], [-2.5, 0]].forEach(([ax, az]) => {
                      const alG = new THREE.BoxGeometry(1.05, 1.0, 1.05);
                      mapUVBand(alG, 0.25, 0.50);
                      const alM = new THREE.Mesh(alG, matAtlas);
                      alM.position.set(ax, 0, az);
                      alM.castShadow = true;
                      topGroup.add(alM);
                    });
                    const brazierBase = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.45, 0.9, 6), matIron);
                    brazierBase.position.y = 0.05;
                    topGroup.add(brazierBase);
                    const flameM = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), matGlassGlow);
                    flameM.position.y = 0.75;
                    topGroup.add(flameM);
                    wallGroup.add(topGroup);
                    this.colliders.push({ type: 'circle', x: mx, z: mz, r: 3.4 });
                  } else if (tStyle === 'spire') {
                    // Torre octogonal estilizada con aguja alta y cristal (L2 / élfico)
                    const tG = new THREE.CylinderGeometry(2.35, 2.85, 13.0, 8);
                    mapUVBand(tG, 0.25, 0.50);
                    const tM = new THREE.Mesh(tG, matAtlas);
                    tM.position.set(mx, wy + 5.8, mz);
                    tM.castShadow = tM.receiveShadow = true;
                    wallGroup.add(tM);

                    const ringG = new THREE.CylinderGeometry(2.85, 2.55, 0.85, 8);
                    mapUVBand(ringG, 0.25, 0.50);
                    const ringM = new THREE.Mesh(ringG, matAtlas);
                    ringM.position.set(mx, wy + 12.1, mz);
                    ringM.castShadow = true;
                    wallGroup.add(ringM);

                    const tRoofG = new THREE.ConeGeometry(3.05, 5.4, 8);
                    mapConeRoofUV(tRoofG, 4, 2);
                    const tRoofM = new THREE.Mesh(tRoofG, getStyleStaticRoofMaterial());
                    tRoofM.position.set(mx, wy + 15.1, mz);
                    tRoofM.castShadow = true;
                    wallGroup.add(tRoofM);

                    if (cfg.hasMagic) {
                      const finM = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), matMagicCrystal);
                      finM.position.set(mx, wy + 18.2, mz);
                      wallGroup.add(finM);
                    }
                    this.colliders.push({ type: 'circle', x: mx, z: mz, r: 3.0 });
                  } else {
                    // Torreón circular medieval con matacán saliente
                    const tG = new THREE.CylinderGeometry(2.7, 3.1, 11.5, 12);
                    mapUVBand(tG, 0.25, 0.50);
                    const tM = new THREE.Mesh(tG, matAtlas);
                    tM.position.set(mx, wy + 5.2, mz);
                    tM.castShadow = tM.receiveShadow = true;
                    wallGroup.add(tM);

                    const corbG = new THREE.CylinderGeometry(3.15, 2.8, 0.75, 12);
                    mapUVBand(corbG, 0.25, 0.50);
                    const corbM = new THREE.Mesh(corbG, matAtlas);
                    corbM.position.set(mx, wy + 10.75, mz);
                    corbM.castShadow = true;
                    wallGroup.add(corbM);

                    const tRoofG = new THREE.ConeGeometry(3.4, 3.8, 12);
                    mapConeRoofUV(tRoofG, 5, 2);
                    const tRoofM = new THREE.Mesh(tRoofG, getStyleStaticRoofMaterial());
                    tRoofM.position.set(mx, wy + 12.8, mz);
                    tRoofM.castShadow = true;
                    wallGroup.add(tRoofM);

                    this.colliders.push({ type: 'circle', x: mx, z: mz, r: 3.1 });
                  }
                }
              }

              const nCols = Math.max(2, Math.ceil(segLen / 2.4));
              for (let k = 0; k <= nCols; k++) {
                const t = (k / nCols - 0.5) * segLen;
                this.colliders.push({ type: 'circle', x: mx + Math.sin(midA) * t, z: mz - Math.cos(midA) * t, r: 1.3, wall: true });
              }
            });
          }

          // 5b. ARCOS CON PUERTA ENORME ABIERTA ENCAJADOS EXACTAMENTE EN LOS HUECOS DE LA MURALLA
          const construirArcoPuertaMuralla = (gate) => {
            const gx = gate.x, gz = gate.z, rotY = -gate.ang + Math.PI / 2;
            const gy = this.getTerrainHeight(gx, gz);
            const gGate = new THREE.Group();
            gGate.position.set(gx, gy, gz);
            gGate.rotation.y = rotY;
            const halfW = gate.halfClear;
            const pillarW = gate.pillarW;
            const pilH = 7.4;

            // Pilares de piedra que empalman directamente con los extremos del muro
            [-halfW - pillarW * 0.5, halfW + pillarW * 0.5].forEach(px => {
              const pG = new THREE.BoxGeometry(pillarW, pilH + 1.6, 3.1);
              mapUVBand(pG, 0.25, 0.50);
              const pM = new THREE.Mesh(pG, matAtlas);
              pM.position.set(px, (pilH - 1.2) / 2, 0);
              pM.castShadow = pM.receiveShadow = true;
              gGate.add(pM);

              const capG = new THREE.BoxGeometry(pillarW + 0.4, 0.75, 3.5);
              mapUVBand(capG, 0.25, 0.50);
              const capM = new THREE.Mesh(capG, matAtlas);
              capM.position.set(px, pilH + 0.4, 0);
              capM.castShadow = true;
              gGate.add(capM);

              const wp = new THREE.Vector3(px, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
              this.colliders.push({ type: 'circle', x: gx + wp.x, z: gz + wp.z, r: 1.5, wall: true });
            });

            // Arco de piedra segmentado sobre la calzada
            const archR = halfW + 0.45;
            const archSegs = 9;
            for (let s = 0; s < archSegs; s++) {
              const a = (s + 0.5) / archSegs * Math.PI;
              const ax = Math.cos(a) * archR;
              const ay = pilH - 1.3 + Math.sin(a) * (archR * 0.56);
              const vG = new THREE.BoxGeometry((Math.PI * archR) / archSegs + 0.35, 1.45, 2.9);
              mapUVBand(vG, 0.25, 0.50);
              const vM = new THREE.Mesh(vG, matAtlas);
              vM.position.set(ax, ay, 0);
              vM.rotation.z = a - Math.PI / 2;
              vM.castShadow = vM.receiveShadow = true;
              gGate.add(vM);
            }

            // Dintel superior ancho con todas las almenas apoyadas dentro del dintel
            const totalW = (halfW + pillarW) * 2;
            const lintelY = pilH + archR * 0.56 - 0.3;
            const lG = new THREE.BoxGeometry(totalW, 1.4, 3.0);
            mapUVBand(lG, 0.25, 0.50);
            const lM = new THREE.Mesh(lG, matAtlas);
            lM.position.set(0, lintelY, 0);
            lM.castShadow = true;
            gGate.add(lM);
            const alSpan = totalW * 0.5 - 0.8;
            for (let m = -3; m <= 3; m++) {
              const alG = new THREE.BoxGeometry(1.1, 1.0, 1.0);
              mapUVBand(alG, 0.25, 0.50);
              const alM = new THREE.Mesh(alG, matAtlas);
              alM.position.set((m / 3) * alSpan, lintelY + 1.15, 0.95);
              alM.castShadow = true;
              gGate.add(alM);
            }

            // Dos hojas de puerta enormes de madera con herrajes, abiertas hacia afuera dejando todo el paso libre
            const doorW = halfW - 0.15;
            const doorH = pilH - 0.5;
            [-1, 1].forEach(sd => {
              const pivot = new THREE.Group();
              pivot.position.set(sd * halfW, 0, 1.2);
              pivot.rotation.y = sd * (Math.PI * 0.40);
              const hoja = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.38), matSignWood);
              hoja.position.set(-sd * (doorW * 0.5), doorH * 0.5, 0);
              hoja.castShadow = hoja.receiveShadow = true;
              pivot.add(hoja);
              [1.2, doorH * 0.5, doorH - 1.1].forEach(hy => {
                const herraje = new THREE.Mesh(new THREE.BoxGeometry(doorW * 0.94, 0.26, 0.46), matIron);
                herraje.position.set(-sd * (doorW * 0.5), hy, 0);
                pivot.add(herraje);
              });
              gGate.add(pivot);
            });

            // Estandartes colgantes y braseros en lo alto de los pilares de la puerta
            [-halfW - pillarW * 0.5, halfW + pillarW * 0.5].forEach(px => {
              const barra = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.10, 0.10), matIron);
              barra.position.set(px, pilH - 0.8, 1.85);
              const tela = new THREE.Mesh(new THREE.BoxGeometry(0.76, 2.5, 0.08), matBanner);
              tela.position.set(px, pilH - 2.1, 1.85);
              tela.castShadow = true;
              const cuenco = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.28, 0.42, 8), matIron);
              cuenco.position.set(px, pilH + 0.98, 0);
              const brasa = new THREE.Mesh(new THREE.SphereGeometry(0.30, 8, 6), matGlassGlow);
              brasa.position.set(px, pilH + 1.18, 0);
              gGate.add(barra, tela, cuenco, brasa);
            });

            wallGroup.add(gGate);
          };
          wallGates.forEach(construirArcoPuertaMuralla);

          // 5c. PUENTES COLGANTES QUE UNEN Y CIERRAN AMBAS PARTES DE LA MURALLA SOBRE EL RÍO
          const construirPuenteColganteMuralla = (rc) => {
            const pA = rc.pA, pB = rc.pB;
            const dx = pB.x - pA.x, dz = pB.z - pA.z;
            const L = Math.hypot(dx, dz) || 1;
            const ux = dx / L, uz = dz / L;
            const angBridge = -Math.atan2(dz, dx);

            const yGroundA = this.getTerrainHeight(pA.x, pA.z);
            const yGroundB = this.getTerrainHeight(pB.x, pB.z);
            const yDeckA = yGroundA + 6.35;
            const yDeckB = yGroundB + 6.35;
            const yTowerTop = Math.max(yDeckA, yDeckB) + 3.6;
            const anchoP = 2.6; // igual al grosor de la muralla para continuar el adarve
            const tramos = 12;

            // Dos torres macizas en los extremos donde termina cada brazo de la muralla
            [
              { pt: pA, yg: yGroundA },
              { pt: pB, yg: yGroundB }
            ].forEach(({ pt, yg }) => {
              const base = yg - 1.4;
              const hTor = yTowerTop - base;
              const torG = new THREE.BoxGeometry(3.4, hTor, 3.4);
              mapUVBand(torG, 0.25, 0.50);
              const torM = new THREE.Mesh(torG, matAtlas);
              torM.position.set(pt.x, base + hTor * 0.5, pt.z);
              torM.rotation.y = angBridge;
              torM.castShadow = torM.receiveShadow = true;
              wallGroup.add(torM);

              [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]].forEach(([cx, cz]) => {
                const mG = new THREE.BoxGeometry(0.95, 1.0, 0.95);
                mapUVBand(mG, 0.25, 0.50);
                const mM = new THREE.Mesh(mG, matAtlas);
                const cRot = cx * Math.cos(angBridge) + cz * Math.sin(angBridge);
                const sRot = -cx * Math.sin(angBridge) + cz * Math.cos(angBridge);
                mM.position.set(pt.x + cRot, yTowerTop + 0.5, pt.z + sRot);
                mM.rotation.y = angBridge;
                mM.castShadow = true;
                wallGroup.add(mM);
              });
              this.colliders.push({ type: 'circle', x: pt.x, z: pt.z, r: 2.0, wall: true });
            });

            // Pasarela colgante a la altura de lo alto de la muralla conectando ambas torres
            this.construirTablero(wallGroup, pA, pB, {
              ancho: anchoP, hA: yDeckA, hB: yDeckB, arco: -0.65, grosor: 0.38, tramos, mat: matSignWood
            });

            // Cables principales en catenaria desde lo alto de ambas torres + péndolas verticales
            const Zx = -uz, Zz = ux;
            [-anchoP * 0.52, anchoP * 0.52].forEach(lat => {
              for (let k = 0; k < tramos; k++) {
                const t0 = k / tramos, t1 = (k + 1) / tramos;
                const yD0 = yDeckA + (yDeckB - yDeckA) * t0 - 0.65 * Math.sin(t0 * Math.PI);
                const yC0 = yTowerTop - 0.35 - 2.35 * Math.sin(t0 * Math.PI);
                const yC1 = yTowerTop - 0.35 - 2.35 * Math.sin(t1 * Math.PI);

                const x0 = pA.x + dx * t0 + Zx * lat, z0 = pA.z + dz * t0 + Zz * lat;
                const x1 = pA.x + dx * t1 + Zx * lat, z1 = pA.z + dz * t1 + Zz * lat;

                const segV = new THREE.Vector3(x1 - x0, yC1 - yC0, z1 - z0);
                const cab = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, segV.length(), 6), matIron);
                cab.position.set((x0 + x1) / 2, (yC0 + yC1) / 2, (z0 + z1) / 2);
                cab.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), segV.clone().normalize());
                wallGroup.add(cab);

                // Barandilla lateral del puente colgante
                const yD1 = yDeckA + (yDeckB - yDeckA) * t1 - 0.65 * Math.sin(t1 * Math.PI);
                const rV = new THREE.Vector3(x1 - x0, yD1 - yD0, z1 - z0);
                const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, rV.length(), 6), matSignWood);
                bar.position.set((x0 + x1) / 2, (yD0 + yD1) / 2 + 0.95, (z0 + z1) / 2);
                bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rV.clone().normalize());
                wallGroup.add(bar);

                if (k > 0) {
                  const pendH = Math.max(0.25, yC0 - yD0);
                  const pend = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, pendH, 5), matIron);
                  pend.position.set(x0, yD0 + pendH / 2, z0);
                  wallGroup.add(pend);
                }
              }
            });
          };
          wallRiverCrossings.forEach(construirPuenteColganteMuralla);
        }

        // 6. EDIFICIOS ESPECIALES
        const specialsGroup = new THREE.Group();
        const specialTypes = ['temple', 'blacksmith', 'tavern', 'guild'];
        const specialSpots = [
          { x: -19, z: -14, rot: Math.PI * 0.25 },
          { x:  19, z: -14, rot: -Math.PI * 0.25 },
          { x: -19, z:  14, rot: Math.PI * 0.75 },
          { x:  19, z:  14, rot: -Math.PI * 0.75 },
          { x: -24, z: -34, rot: Math.PI * 0.5 },
          { x:  22, z:  34, rot: -Math.PI * 0.5 },
          { x: -34, z:   8, rot: 0 },
          { x: -34, z:  -8, rot: Math.PI },
          { x:   0, z: -42, rot: 0 },
          { x:   0, z:  42, rot: Math.PI }
        ];

        let builtSpecials = 0;
        for (let i = 0; i < Math.min(cfg.specialCount, specialSpots.length); i++) {
          const sp = specialSpots[i];
          if (cfg.hasRiver && Math.abs(sp.x - this.getRiverX(sp.z)) < RIVER_WIDTH * 1.1) continue;
          if (this.onExitCorridor(sp.x, sp.z, 9)) continue;
          const bType = specialTypes[i % specialTypes.length];
          this.buildSpecialBuilding(bType, sp.x, sp.z, sp.rot, specialsGroup);
          builtSpecials++;

          const roadTargetX = Math.abs(sp.z) < 18 ? 0 : this.getMainRoadX(sp.z);
          const spurPts = [
            { x: sp.x, z: sp.z },
            { x: (sp.x + roadTargetX) * 0.5, z: sp.z * 0.7 },
            { x: roadTargetX, z: sp.z * 0.5 }
          ];
          addStreet('especial-' + i, spurPts, 3.4, 0.031);
        }

        // 7. VIVIENDAS CON ACCESOS Y ELEMENTOS DECORATIVOS
        const houses = [];
        const trees = [];
        const hedges = [];
        const fences = [];
        const rocks = [];
        const stalls = [];
        const barrels = [];

        // Puestos de mercado en la plaza: cfg.puestos (por defecto, sí salvo en los estilos con sinPuestos)
        const conPuestos = cfg.puestos != null ? !!cfg.puestos : !styleObj.sinPuestos;
        if (cfg.hasProps && conPuestos) {
          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2 + 0.4;
            const sx = Math.cos(ang) * 12.2;
            const sz = Math.sin(ang) * 12.2;
            const sy = this.getTerrainHeight(0, 0) + 0.045;
            stalls.push({ x: sx, y: sy, z: sz, rot: -ang + Math.PI / 2, color: i % 2 === 0 ? 0x8b5a2b : 0xa16207 });
            barrels.push({ x: sx + 1.6, y: sy, z: sz + 0.8 });
          }
        }

        const hasGardens = cfg.hasGardens !== false;
        // Coloca vallas o setos justo en frente de la casa (flanqueando el camino de entrada, nunca en los laterales)
        const addFrontEnclosure = (idPrefix, px, pz, hRot, rngLocal) => {
          const doorDirX = Math.sin(hRot), doorDirZ = Math.cos(hRot);
          const perpX = Math.cos(hRot), perpZ = -Math.sin(hRot);
          const frontDist = 5.0;
          const asHedge = rngLocal.next() < 0.45;
          if (cfg.hasFences) {
            const latDist = asHedge ? 2.5 : 3.4;
            [['a', -latDist], ['b', latDist]].forEach(([k, lat]) => {
              const fx = px + doorDirX * frontDist + perpX * lat;
              const fz = pz + doorDirZ * frontDist + perpZ * lat;
              if (this.onExitCorridor(fx, fz, cfg.roadWidth * 0.5 + 2.5)) return;
              if (cfg.hasRiver && Math.abs(fx - this.getRiverX(fz)) < RIVER_WIDTH * 1.05) return;
              const fy = this.getTerrainHeight(fx, fz);
              if (asHedge) {
                if (!edit.removedHedges.has(idPrefix + 'h' + k)) hedges.push({ id: idPrefix + 'h' + k, x: fx, y: fy, z: fz, rot: hRot });
              } else {
                if (!edit.removedFences.has(idPrefix + k)) fences.push({ id: idPrefix + k, x: fx, y: fy, z: fz, rot: hRot });
              }
            });
          }
          if (hasGardens && (!cfg.hasFences || !asHedge)) {
            const gDist = cfg.hasFences ? 3.5 : 4.8;
            [['ga', -2.6], ['gb', 2.6]].forEach(([k, lat]) => {
              const gx = px + doorDirX * gDist + perpX * lat;
              const gz = pz + doorDirZ * gDist + perpZ * lat;
              if (this.onExitCorridor(gx, gz, cfg.roadWidth * 0.5 + 2.5)) return;
              if (cfg.hasRiver && Math.abs(gx - this.getRiverX(gz)) < RIVER_WIDTH * 1.05) return;
              if (!edit.removedHedges.has(idPrefix + k)) hedges.push({ id: idPrefix + k, x: gx, y: this.getTerrainHeight(gx, gz), z: gz, rot: hRot });
            });
          }
        };

        if (manzanas) {
          this.parcelarManzanas(cfg, townRadius, { rng, edit, styleObj, houses, trees, fences, hedges, addStreet, especieFor });
        } else {
          const zLines = [];
          for (let z = -(townRadius - 12); z <= (townRadius - 12); z += 13.0) {
            if (Math.abs(z) < 8) continue;
            if (ringZOffsets.some(rz => Math.abs(z - rz) < 6.5)) continue;
            zLines.push(z);
          }

          zLines.forEach(lz => {
            const roadCenterX = this.getMainRoadX(lz);
            const xOffsets = [-32, -13, 13, 32];
            if (cfg.size >= 4) xOffsets.push(-48, 48);

            xOffsets.forEach(xOff => {
              const hx = roadCenterX + xOff + rng.range(-0.8, 0.8);
              const hz = lz + rng.range(-0.8, 0.8);

              if (Math.hypot(hx, hz) > townRadius - 9) return;
              if (Math.hypot(hx, hz) < 23) return;
              if (cfg.hasRiver && Math.abs(hx - this.getRiverX(hz)) < RIVER_WIDTH * 1.05) return;

              const hitsSpecial = this.colliders.some(c => {
                if (c.wall) return false;
                if (c.type === 'circle') return Math.hypot(hx - c.x, hz - c.z) < c.r + 6.5;
                return hx > c.minX - 5 && hx < c.maxX + 5 && hz > c.minZ - 5 && hz < c.maxZ + 5;
              });
              if (hitsSpecial) return;
              if (this.onExitCorridor(hx, hz, cfg.roadWidth * 0.5 + 5)) return;

              if (rng.next() * 100 <= cfg.houseDensity) {
                const floors = rng.int(1, cfg.maxFloors);
                const lookTowardRoad = xOff < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
                const hRot = lookTowardRoad + rng.range(-0.08, 0.08);
                // Ediciones: la casa puede estar borrada o movida. El azar se consume igual en ambos casos,
                // así el resto del pueblo no cambia.
                const slot = lz + ':' + xOff;
                const removed = edit.removedHouses.has(slot);
                const moved = edit.movedHouses.get(slot);
                const px = moved ? moved.x : hx, pz = moved ? moved.z : hz;
                const hy = this.getTerrainHeight(px, pz);

                const house = {
                  id: slot,
                  x: px, y: hy, z: pz,
                  rot: hRot,
                  wScale: rng.range(0.92, 1.15),
                  dScale: rng.range(0.92, 1.15),
                  floors: floors,
                  tint: rng.pick(styleObj.wallTints),
                  chimney: rng.next() > 0.35,
                  balcony: floors >= 2 && rng.next() > 0.3
                };

                const doorDirX = Math.sin(hRot);
                const doorDirZ = Math.cos(hRot);
                if (!removed) {
                  houses.push(house);

                  if (houses.length === 1) {
                    this.sampleHousePos.set(px, hy, pz);
                  }

                  this.colliders.push({
                    type: 'box', house: true, id: slot,
                    minX: px - 3.6, maxX: px + 3.6,
                    minZ: pz - 3.9, maxZ: pz + 3.9
                  });

                  const pathPts = [
                    { x: px + doorDirX * 3.5, z: pz + doorDirZ * 3.5 },
                    { x: px + doorDirX * 7.2, z: pz + doorDirZ * 7.2 }
                  ];
                  addStreet('acceso-' + slot, pathPts, 2.2, 0.030);
                }

                if (cfg.hasProps && rng.next() > 0.45 && !removed) {
                  barrels.push({ x: px + doorDirX * 3.8 + 1.5, y: this.getTerrainHeight(px + doorDirX * 3.8 + 1.5, pz), z: pz });
                }

                if (!removed) {
                  addFrontEnclosure(slot, px, pz, hRot, new PRNG((cfg.seed ^ hashStr('fe:' + slot)) >>> 0));
                }
              } else if (rng.next() * 100 <= cfg.treeDensity) {
                // El azar se consume igual aunque el árbol esté quitado, para no mover el resto del pueblo
                const tScale = rng.range(0.9, 1.45);
                const tPine = rng.next() > 0.45;
                const tColor = rng.pick(styleObj.treeColors);
                const tid = 'v' + lz + ':' + xOff;
                if (!edit.removedTrees.has(tid)) {
                  trees.push({ id: tid, x: hx, y: this.getTerrainHeight(hx, hz), z: hz, scale: tScale, isPine: tPine, color: tColor, especie: especieFor(tPine, hx, hz) });
                  this.colliders.push({ type: 'circle', x: hx, z: hz, r: 0.65 });
                }
              }

              if (hasGardens && rng.next() * 100 <= cfg.treeDensity * 0.75) {
                const hedgeX = hx + (xOff < 0 ? 4.5 : -4.5);
                const hid = 'h' + lz + ':' + xOff;
                if (!edit.removedHedges.has(hid)) hedges.push({ id: hid, x: hedgeX, y: this.getTerrainHeight(hedgeX, hz + 4.2), z: hz + 4.2, rot: 0 });
                const hid2 = 'hb' + lz + ':' + xOff;
                if (!edit.removedHedges.has(hid2)) hedges.push({ id: hid2, x: hedgeX, y: this.getTerrainHeight(hedgeX, hz - 4.2), z: hz - 4.2, rot: 0 });
              }
            });
          });
        }

        // 7b. CASAS AÑADIDAS A MANO: solo si cabe según las mismas reglas que las del pueblo
        edit.addedHouses.forEach(ad => {
          if (edit.removedHouses.has(ad.id)) return;
          const mv = edit.movedHouses.get(ad.id);
          const px = mv ? mv.x : ad.x, pz = mv ? mv.z : ad.z;
          if (!this.placementOk(px, pz, ad.id)) return;

          const ar = new PRNG((cfg.seed ^ hashStr(ad.id)) >>> 0);
          const floors = ar.int(1, cfg.maxFloors);
          const hRot = (px < this.getMainRoadX(pz) ? Math.PI * 0.5 : -Math.PI * 0.5) + ar.range(-0.08, 0.08);
          const hy = this.getTerrainHeight(px, pz);
          houses.push({
            id: ad.id,
            x: px, y: hy, z: pz,
            rot: hRot,
            wScale: ar.range(0.92, 1.15),
            dScale: ar.range(0.92, 1.15),
            floors: floors,
            tint: ar.pick(styleObj.wallTints),
            chimney: ar.next() > 0.35,
            balcony: floors >= 2 && ar.next() > 0.3
          });
          this.colliders.push({
            type: 'box', house: true, id: ad.id,
            minX: px - 3.6, maxX: px + 3.6,
            minZ: pz - 3.9, maxZ: pz + 3.9
          });

          const doorDirX = Math.sin(hRot);
          const doorDirZ = Math.cos(hRot);
          addStreet('acceso-' + ad.id, [
            { x: px + doorDirX * 3.5, z: pz + doorDirZ * 3.5 },
            { x: px + doorDirX * 7.2, z: pz + doorDirZ * 7.2 }
          ], 2.2, 0.030);
          addFrontEnclosure(ad.id, px, pz, hRot, ar);
        });
        this.editables.houses = houses.map(h => ({ id: h.id, x: h.x, z: h.z }));

        // 7c. CALLES DIBUJADAS A MANO: la forma sale de sus puntos de control (curva suave).
        // Donde cruzan el río se corta el camino y se pone un puente, como en las salidas.
        edit.addedStreets.forEach((us, id) => {
          if (edit.removedStreets.has(id) || us.pts.length < 2) return;
          const off = edit.movedStreets.get(id);
          const ctrl = us.pts.map(p => (off ? { x: p.x + off.dx, z: p.z + off.dz } : { x: p.x, z: p.z }));
          const width = PuebloEdits.widthFor(us.kind, cfg.roadWidth);
          const pts = PuebloEdits.curvePts(ctrl, 3.5);
          this.splitAtRiver(cfg, pts, width, roadsGroup, matAtlas).forEach(pc => {
            if (pc.length > 1) pushRoad(id, pc, width, 0.033, { user: true, kind: us.kind, ctrl: ctrl });
          });
        });

        // Enrasar el suelo standalone del pueblo con el trazado final de calles y salidas
        if (this.terrainMesh) {
          this.integrarTerrenoConCalles(this.terrainMesh, this.editables.streets, this.exitPaths, cfg, styleObj);
        }

        if (cfg.hasLamps) {
          const cercaDeCasa = (x, z) => houses.some(h => Math.hypot(h.x - x, h.z - z) < 5.6);
          const cercaDeFarola = (x, z) => lampsList.some(l => Math.hypot(l.x - x, l.z - z) < 10.5);
          const enRio = (x, z) => cfg.hasRiver && Math.abs(x - this.getRiverX(z)) < Math.max(RIVER_WIDTH * 0.72, (this.riverCauce || 9.0) + 1.5);
          const ponerFarolaCalle = (x, z, rot, style) => {
            if (enRio(x, z) || cercaDeCasa(x, z) || cercaDeFarola(x, z)) return;
            lampsList.push({ x, y: this.getTerrainHeight(x, z), z, rot, style });
          };
          if (!manzanas) {
            for (let lz = -(townRadius - 6); lz <= (townRadius - 6); lz += 16) {
              const rx = this.getMainRoadX(lz);
              const lx1 = rx - (cfg.roadWidth * 0.5 + 0.9);
              const lx2 = rx + (cfg.roadWidth * 0.5 + 0.9);
              const stMain = (Math.abs(Math.round(lz / 16)) % 2 === 0) ? 0 : 2;
              ponerFarolaCalle(lx1, lz, Math.PI * 0.5, stMain);
              ponerFarolaCalle(lx2, lz, -Math.PI * 0.5, stMain);
            }
          }
          // Farolas en todas las demás calles del pueblo con estilos variados
          this.editables.streets.forEach((st, sIdx) => {
            if (!st || !st.pts || st.pts.length < 2) return;
            if (st.id && st.id.startsWith('acceso-')) return;
            const anchoCalle = st.width || cfg.roadWidth;
            const distBorde = anchoCalle * 0.5 + 0.85;
            const estiloCalle = anchoCalle >= cfg.roadWidth * 0.9 ? (sIdx % 2 === 0 ? 0 : 2) : 1;
            let acum = 9; // empieza a ~9 m del cruce
            for (let i = 1; i < st.pts.length; i++) {
              const a = st.pts[i - 1], b = st.pts[i];
              const dx = b.x - a.x, dz = b.z - a.z, segL = Math.hypot(dx, dz);
              if (segL < 0.5) continue;
              const ux = dx / segL, uz = dz / segL;
              const nx = -uz, nz = ux;
              let d = 0;
              while (d < segL) {
                const falta = 19 - acum;
                if (d + falta <= segL) {
                  d += falta;
                  acum = 0;
                  const px = a.x + ux * d, pz = a.z + uz * d;
                  const lado = ((i + Math.round(d)) % 2 === 0) ? 1 : -1;
                  const fx = px + nx * distBorde * lado;
                  const fz = pz + nz * distBorde * lado;
                  const rot = Math.atan2(-nx * lado, -nz * lado);
                  ponerFarolaCalle(fx, fz, rot, estiloCalle);
                } else {
                  acum += (segL - d);
                  d = segL;
                }
              }
            }
          });
        }

        const forestTotal = Math.floor(130 * (cfg.treeDensity / 100));
        for (let i = 0; i < forestTotal; i++) {
          const ang = rng.range(0, Math.PI * 2);
          const dist = rng.range(townRadius + 5, WORLD_SIZE * 0.45);
          const tx = Math.cos(ang) * dist;
          const tz = Math.sin(ang) * dist;

          if (Math.abs(tx - this.getMainRoadX(tz)) < cfg.roadWidth) continue;
          if (Math.abs(tz) < cfg.roadWidth) continue;
          if (cfg.hasRiver && Math.abs(tx - this.getRiverX(tz)) < RIVER_WIDTH * 0.9) continue;

          // El azar se consume igual aunque el árbol esté quitado
          const fScale = rng.range(1.0, 1.8);
          const fPine = rng.next() > 0.35;
          const fColor = rng.pick(styleObj.treeColors);
          const fid = 'b' + i;
          if (!edit.removedTrees.has(fid)) {
            trees.push({ id: fid, x: tx, y: this.getTerrainHeight(tx, tz), z: tz, scale: fScale, isPine: fPine, color: fColor, especie: especieFor(fPine, tx, tz) });
            this.colliders.push({ type: 'circle', x: tx, z: tz, r: 0.7 });
          }

          if (i % 3 === 0) {
            const rx = tx + rng.range(-4, 4), rz = tz + rng.range(-4, 4);
            const rScale = rng.range(0.7, 1.8);
            const rColor = rng.pick([0x64748b, 0x475569, 0x94a3b8]);
            const rid = 'r' + i;
            if (!edit.removedRocks.has(rid)) rocks.push({ id: rid, x: rx, y: this.getTerrainHeight(rx, rz), z: rz, scale: rScale, color: rColor });
          }
        }

        if (cfg.hasRiver) {
          const dCauceRock = this.riverCauce || 9.0;
          for (let rz = -WORLD_SIZE * 0.44; rz <= WORLD_SIZE * 0.44; rz += 5.0) {
            if (Math.abs(rz) < 8) continue;
            const rx = this.getRiverX(rz);
            [-1, 1].forEach(s => {
              if (rng.next() > 0.35) {
                const rockX = rx + s * (dCauceRock + rng.range(-0.2, 2.5));
                rocks.push({
                  x: rockX, y: this.getTerrainHeight(rockX, rz), z: rz,
                  scale: rng.range(0.6, 1.4),
                  color: rng.pick([0x64748b, 0x475569, 0x94a3b8])
                });
              }
            });
          }
        }

        // Despejar árboles y rocas que caen sobre las salidas (sin alterar el resto del pueblo)
        if (this.exitPaths.length) {
          const clearR = cfg.roadWidth * 0.45 + 2.0;
          const onExit = (x, z) => this.distToExitPaths(x, z) < clearR;
          for (let i = trees.length - 1; i >= 0; i--) if (onExit(trees[i].x, trees[i].z)) trees.splice(i, 1);
          for (let i = fences.length - 1; i >= 0; i--) if (onExit(fences[i].x, fences[i].z)) fences.splice(i, 1);
          for (let i = hedges.length - 1; i >= 0; i--) if (onExit(hedges[i].x, hedges[i].z)) hedges.splice(i, 1);
          for (let i = barrels.length - 1; i >= 0; i--) if (onExit(barrels[i].x, barrels[i].z)) barrels.splice(i, 1);
          for (let i = rocks.length - 1; i >= 0; i--) if (onExit(rocks[i].x, rocks[i].z)) rocks.splice(i, 1);
          this.colliders = this.colliders.filter(c => !(c.type === 'circle' && c.r <= 0.7 && onExit(c.x, c.z)));
        }

        // Solares reservados (edificios del escenario, como una iglesia): fuera todo lo que caiga dentro
        if (cfg.reservas && cfg.reservas.length) {
          const fuera = (lista, m) => { for (let i = lista.length - 1; i >= 0; i--) if (this.enReserva(lista[i].x, lista[i].z, m)) lista.splice(i, 1); };
          fuera(houses, 4); fuera(trees, 2); fuera(fences, 1); fuera(hedges, 1); fuera(barrels, 1); fuera(rocks, 1); fuera(lampsList, 1.5);
          this.colliders = this.colliders.filter(c => !((c.type === 'circle' || c.house) && this.enReserva(c.x != null ? c.x : (c.minX + c.maxX) / 2, c.z != null ? c.z : (c.minZ + c.maxZ) / 2, 2)));
        }

        // Guijarros pequeños 3D apoyados en bordes de riberas, bordillo de plaza y base de murallas (con PRNG independiente)
        const edgePebbles = [];
        {
          const pebbleRng = new PRNG(((cfg.seed || 77420) ^ 0x9e3779b9) >>> 0);
          const clearRoadR = (cfg.roadWidth || 5.2) * 0.55 + 1.4;
          const pebbleColors = [0x64748b, 0x78716c, 0x57534e, 0x94a3b8];
          const pushPebble = (px, pz, scMin, scMax) => {
            if (Math.abs(px) < 4.5 && Math.abs(pz) > 12) return;
            if (Math.abs(pz) < 4.5) return;
            if (this.exitPaths.length && this.distToExitPaths(px, pz) < clearRoadR) return;
            const py = this.getTerrainHeight(px, pz);
            edgePebbles.push({
              x: px, y: py - 0.03, z: pz,
              scale: pebbleRng.range(scMin, scMax),
              rotY: pebbleRng.range(0, Math.PI * 2),
              tilt: pebbleRng.range(-0.22, 0.22),
              color: pebbleRng.pick(pebbleColors)
            });
          };
          if (cfg.hasRiver) {
            const dCaucePeb = this.riverCauce || 9.0;
            for (let rz = -WORLD_SIZE * 0.43; rz <= WORLD_SIZE * 0.43; rz += 2.6) {
              if (Math.abs(rz) < 9.5) continue;
              const rx = this.getRiverX(rz);
              [-1, 1].forEach(s => {
                if (pebbleRng.next() < 0.72) {
                  const px = rx + s * (dCaucePeb + pebbleRng.range(0.7, 4.2));
                  pushPebble(px, rz + pebbleRng.range(-0.9, 0.9), 0.16, 0.42);
                }
              });
            }
          }
          // Bordes del perímetro del pueblo (muralla/empalizada)
          for (let i = 0; i < 72; i++) {
            const ang = (i / 72) * Math.PI * 2 + pebbleRng.range(-0.04, 0.04);
            const r = townRadius + pebbleRng.range(-3.6, 1.4);
            const px = Math.cos(ang) * r, pz = Math.sin(ang) * r;
            if (cfg.hasRiver && Math.abs(px - this.getRiverX(pz)) < (this.riverCauce || 9.0) + 2.0) continue;
            pushPebble(px, pz, 0.18, 0.46);
          }
          // Contorno del bordillo de la plaza central
          for (let i = 0; i < 28; i++) {
            const ang = (i / 28) * Math.PI * 2 + pebbleRng.range(-0.06, 0.06);
            const r = pebbleRng.range(15.6, 16.9);
            const px = Math.cos(ang) * r, pz = Math.sin(ang) * r;
            pushPebble(px, pz, 0.13, 0.28);
          }
        }

        // 7c2. DECORACIÓN CULTURAL Y RIBEREÑA POR ESTILO DEL PUEBLO (compactada en specialsGroup)
        {
          const onExitDecor = (x, z) => this.exitPaths.length && this.distToExitPaths(x, z) < (cfg.roadWidth * 0.45 + 2.2);
          const diagAngs = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
          const dCauceDecor = this.riverCauce || 9.0;
          const waterSurfaceY = -0.65;

          // Bancas en los cuatro cuadrantes de la plaza mirando a la fuente
          diagAngs.forEach(ang => {
            const bx = Math.cos(ang) * 11.4, bz = Math.sin(ang) * 11.4;
            if (onExitDecor(bx, bz)) return;
            const by = this.getTerrainHeight(bx, bz);
            const gBanca = new THREE.Group();
            gBanca.position.set(bx, by, bz);
            gBanca.rotation.y = -ang + Math.PI * 0.5;
            const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.62), matSignWood);
            seat.position.y = 0.50; seat.castShadow = true;
            const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.48, 0.56), matAtlas);
            legL.position.set(-0.82, 0.24, 0);
            const legR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.48, 0.56), matAtlas);
            legR.position.set(0.82, 0.24, 0);
            gBanca.add(seat, legL, legR);
            specialsGroup.add(gBanca);
          });

          // Braseros de hierro encendidos en los bordes de la plaza
          if (styleKey === 'fortified' || styleKey === 'dwarven' || styleKey === 'l2_fantasy' || styleKey === 'european') {
            diagAngs.forEach(ang => {
              const bx = Math.cos(ang) * 14.3, bz = Math.sin(ang) * 14.3;
              if (onExitDecor(bx, bz)) return;
              const by = this.getTerrainHeight(bx, bz);
              const gBr = new THREE.Group();
              gBr.position.set(bx, by, bz);
              const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 0.45, 8), matIron);
              base.position.y = 0.22; base.castShadow = true;
              const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.26, 0.78, 8), matIron);
              stem.position.y = 0.82;
              const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.28, 0.36, 8), matIron);
              bowl.position.y = 1.32;
              const glow = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 6), matGlassGlow);
              glow.position.y = 1.46;
              gBr.add(base, stem, bowl, glow);
              specialsGroup.add(gBr);
            });
          }

          // Ánforas de terracota y cajas junto a los puestos del mercado
          if (styleKey === 'l2_fantasy' || styleKey === 'trade') {
            stalls.forEach((s, idx) => {
              if (idx % 2 !== 0) return;
              const ax = s.x + Math.cos(s.rot) * 1.45, az = s.z - Math.sin(s.rot) * 1.45;
              if (onExitDecor(ax, az)) return;
              const ay = this.getTerrainHeight(ax, az);
              const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.82, 8), matTerracotta);
              jar.position.set(ax, ay + 0.41, az); jar.castShadow = true;
              const jarNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.22, 8), matTerracotta);
              jarNeck.position.set(ax, ay + 0.90, az);
              specialsGroup.add(jar, jarNeck);
            });
          }

          // Pilas de troncos y tocones de leñador en estilo frontera / bosque
          if (styleKey === 'frontier' || styleKey === 'european') {
            let logsPlaced = 0;
            for (let i = 0; i < houses.length && logsPlaced < 6; i++) {
              const h = houses[i];
              const lx = h.x + Math.cos(h.rot) * 4.4, lz = h.z - Math.sin(h.rot) * 4.4;
              if (onExitDecor(lx, lz) || Math.hypot(lx, lz) < 20) continue;
              if (cfg.hasRiver && Math.abs(lx - this.getRiverX(lz)) < dCauceDecor + 5) continue;
              const ly = this.getTerrainHeight(lx, lz);
              const gLog = new THREE.Group();
              gLog.position.set(lx, ly, lz);
              gLog.rotation.y = h.rot;
              [-0.22, 0.22].forEach(ox => {
                const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.45, 7), matSignWood);
                tr.rotation.z = Math.PI * 0.5;
                tr.position.set(0, 0.18, ox);
                tr.castShadow = true;
                gLog.add(tr);
              });
              const trTop = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.42, 7), matSignWood);
              trTop.rotation.z = Math.PI * 0.5;
              trTop.position.set(0, 0.48, 0);
              gLog.add(trTop);
              specialsGroup.add(gLog);
              logsPlaced++;
            }
          }

          // Muelle de madera y barca amarrada junto al río en pueblos costeros/fluviales
          if (cfg.hasRiver && (styleKey === 'trade' || styleKey === 'elven' || (cfg.rio && cfg.rio.mar))) {
            const dockZ = 18;
            const riverCenterX = this.getRiverX(dockZ);
            const bankX = riverCenterX - dCauceDecor * 0.72;
            if (!onExitDecor(bankX, dockZ)) {
              const dockG = new THREE.Group();
              dockG.position.set(bankX, waterSurfaceY + 0.38, dockZ);
              const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.20, 2.4), matSignWood);
              deck.position.set(1.6, 0, 0); deck.castShadow = deck.receiveShadow = true;
              dockG.add(deck);
              [[-0.6, -0.9], [-0.6, 0.9], [3.9, -0.9], [3.9, 0.9]].forEach(([px, pz]) => {
                const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.4, 6), matSignWood);
                post.position.set(px, -0.5, pz);
                dockG.add(post);
              });
              const crateDock = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.65, 0.75), matSignWood);
              crateDock.position.set(0.2, 0.42, -0.55); crateDock.castShadow = true;
              dockG.add(crateDock);

              // Barquita amarrada junto al extremo del muelle
              const boatHull = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.48, 3.6), matSignWood);
              boatHull.position.set(5.1, -0.22, 0.6); boatHull.rotation.y = 0.12;
              boatHull.castShadow = true;
              const boatSeat = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.10, 0.42), matTerracotta);
              boatSeat.position.set(5.1, 0.04, 0.6); boatSeat.rotation.y = 0.12;
              dockG.add(boatHull, boatSeat);
              specialsGroup.add(dockG);
            }
          }

          // Farolillos y cristales élficos flotando sobre nenúfares en el río
          if (cfg.hasRiver && styleKey === 'elven') {
            [-48, -32, -16, 15, 29, 44].forEach((lz, i) => {
              const rx = this.getRiverX(lz) + ((i % 2 === 0 ? -1 : 1) * 2.4);
              const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 8), matFoliage);
              pad.position.set(rx, waterSurfaceY + 0.06, lz);
              specialsGroup.add(pad);
              const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), matMagicCrystal);
              orb.position.set(rx, waterSurfaceY + 0.55, lz);
              specialsGroup.add(orb);
              this.animatedCrystals.push({ mesh: orb, baseY: waterSurfaceY + 0.55, phase: i * 1.1 });
            });
          }
        }

        // 7d. COMPACTACIÓN DE MALLAS ESTÁTICAS (calles, puentes, murallas y edificios especiales)
        const excluidosEstaticos = new Set(this.animatedCrystals.map(c => c.mesh));
        compactarGruposEstaticos([bridgeGroup, roadsGroup, wallGroup, specialsGroup], excluidosEstaticos).forEach(m => {
          this.scene.add(m);
          this.objects.push(m);
        });
        [bridgeGroup, roadsGroup, wallGroup, specialsGroup].forEach(grp => {
          if (!grp) return;
          let tieneHijos = false;
          grp.traverse(o => { if (o !== grp && (o.isMesh || o.isSprite)) tieneHijos = true; });
          if (tieneHijos) { this.scene.add(grp); this.objects.push(grp); }
        });

        // 8. INSTANCED MESHES CON GEOMETRÍAS COMPUESTAS DE ALTA DEFINICIÓN (compartidas por kit)
        const HW = 6.2, HD = 7.4, FH = 2.8, PH = 2.4, RH = 1.95;

        if (!kitProto) {
          const pB = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
          const reg = g => { g.computeBoundingSphere(); kitGeos.add(g); return g; };
          const plinthG = new THREE.BoxGeometry(HW + 0.42, PH, HD + 0.42); mapUVBand(plinthG, 0.25, 0.50);
          const barrelG = new THREE.CylinderGeometry(0.38, 0.42, 0.95, 8); mapUVBand(barrelG, 0.0, 0.25); barrelG.translate(0, 0.48, 0);
          // 3 estilos de farolas: 0 = hierro clásico, 1 = madera rústica colgante, 2 = columna de piedra señorial
          const postG = new THREE.CylinderGeometry(0.09, 0.16, 4.0, 8); postG.translate(0, 2.0, 0);
          const armG = new THREE.BoxGeometry(0.1, 0.1, 0.85); armG.translate(0, 3.95, 0.42);
          const lanternG = new THREE.CylinderGeometry(0.22, 0.14, 0.45, 6); lanternG.translate(0, 3.75, 0.8);

          const postMaderaG = mergeGeometriesList([
            pB(0.22, 3.6, 0.22, 0, 1.8, 0),
            pB(0.32, 0.25, 0.32, 0, 0.12, 0)
          ]);
          const armMaderaG = mergeGeometriesList([
            pB(0.14, 0.14, 0.95, 0, 3.45, 0.42),
            pB(0.10, 0.45, 0.10, 0, 3.22, 0.28, 0.72)
          ]);
          const lanternMaderaG = new THREE.BoxGeometry(0.32, 0.42, 0.32); lanternMaderaG.translate(0, 3.16, 0.82);

          const postPiedraG = mergeGeometriesList([
            pB(0.42, 0.45, 0.42, 0, 0.22, 0),
            pB(0.28, 2.9, 0.28, 0, 1.85, 0),
            pB(0.46, 0.22, 0.46, 0, 3.4, 0)
          ]);
          mapUVBand(postPiedraG, 0.25, 0.50);
          const armPiedraG = mergeGeometriesList([
            pB(0.12, 0.28, 0.12, 0, 3.62, 0),
            pB(0.42, 0.08, 0.42, 0, 4.12, 0)
          ]);
          const lanternPiedraG = new THREE.CylinderGeometry(0.24, 0.20, 0.48, 8); lanternPiedraG.translate(0, 3.88, 0);

          const poolG = new THREE.PlaneGeometry(7.5, 7.5); poolG.rotateX(-Math.PI / 2);
          const createOrganicHedgeGeometry = () => {
            const parts = [];
            const tri = t => {
              const f = ((t % 2) + 2) % 2;
              return f <= 1 ? f : 2 - f;
            };
            // Volúmenes orgánicos opacos (sin cartas alfa que generen punteado con MSAA/GTAO)
            const addVolumetricCluster = (cx, cy, cz, rx, ry, rz, phase, wSeg, hSeg, amp = 1.0) => {
              const g = new THREE.SphereGeometry(1, wSeg, hSeg);
              const pos = g.attributes.position;
              const uv = g.attributes.uv;
              for (let i = 0; i < pos.count; i++) {
                const dx = pos.getX(i) * rx;
                const dy = pos.getY(i) * ry;
                const dz = pos.getZ(i) * rz;
                let wx = cx + dx;
                let wy = cy + dy;
                let wz = cz + dz;
                const n = 0.87
                  + (0.15 * amp) * Math.sin(wx * 4.4 + wz * 3.1 + phase) * Math.cos(wy * 5.1 + wx * 1.8)
                  + (0.08 * amp) * Math.sin(wz * 7.8 + wy * 6.3 - phase);
                wx = cx + dx * n;
                wy = cy + dy * n;
                wz = cz + dz * n;
                if (wy < 0.05) wy = 0.02 + Math.max(0, wy) * 0.25;
                pos.setXYZ(i, wx, wy, wz);
                // Muestrea únicamente el núcleo denso [0.22..0.78] evitando bordes claros/transparentes
                uv.setXY(i, 0.22 + 0.56 * tri(wx * 0.72 + wz * 0.42), 0.22 + 0.56 * tri(wy * 0.92 + wz * 0.48));
              }
              pos.needsUpdate = true;
              uv.needsUpdate = true;
              g.computeVertexNormals();
              parts.push(g);
            };
            // Núcleo de 5 masas arbustivas superpuestas e irregulares
            const lobes = [
              { x: -0.96, y: 0.41, z: -0.05, rx: 0.54, ry: 0.45, rz: 0.40, p: 0.4 },
              { x: -0.48, y: 0.47, z:  0.07, rx: 0.56, ry: 0.53, rz: 0.45, p: 1.7 },
              { x:  0.02, y: 0.50, z: -0.04, rx: 0.58, ry: 0.56, rz: 0.44, p: 2.9 },
              { x:  0.50, y: 0.45, z:  0.06, rx: 0.55, ry: 0.50, rz: 0.43, p: 4.1 },
              { x:  0.96, y: 0.40, z: -0.05, rx: 0.53, ry: 0.44, rz: 0.39, p: 5.3 }
            ];
            lobes.forEach(l => addVolumetricCluster(l.x, l.y, l.z, l.rx, l.ry, l.rz, l.p, 9, 6, 1.0));
            // Brotes secundarios asimétricos en cresta, caras laterales y extremos para silueta natural
            const buds = [
              [-0.86, 0.72,  0.10, 0.30, 0.25, 0.26, 0.9],
              [-0.36, 0.80, -0.10, 0.33, 0.27, 0.27, 2.2],
              [ 0.16, 0.82,  0.11, 0.32, 0.26, 0.28, 3.5],
              [ 0.68, 0.76, -0.08, 0.31, 0.25, 0.26, 4.8],
              [-0.70, 0.42,  0.34, 0.29, 0.27, 0.24, 1.3],
              [ 0.14, 0.44,  0.37, 0.31, 0.28, 0.25, 3.1],
              [ 0.82, 0.39,  0.32, 0.27, 0.25, 0.23, 5.1],
              [-0.62, 0.41, -0.34, 0.28, 0.26, 0.24, 2.7],
              [ 0.26, 0.45, -0.36, 0.30, 0.27, 0.25, 4.4],
              [-1.24, 0.34,  0.04, 0.28, 0.26, 0.27, 0.6],
              [ 1.24, 0.33, -0.04, 0.28, 0.25, 0.27, 5.9]
            ];
            buds.forEach(b => addVolumetricCluster(b[0], b[1], b[2], b[3], b[4], b[5], b[6], 6, 4, 1.15));

            const merged = mergeGeometriesList(parts);
            const mPos = merged.attributes.position;
            const colArr = new Float32Array(mPos.count * 3);
            for (let i = 0; i < mPos.count; i++) {
              const y = mPos.getY(i);
              const t = Math.max(0, Math.min(1, y / 1.02));
              const ao = 0.68 + 0.36 * t;
              colArr[i * 3] = ao;
              colArr[i * 3 + 1] = ao;
              colArr[i * 3 + 2] = ao * 0.96;
            }
            merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
            return merged;
          };
          const hedgeG = createOrganicHedgeGeometry();
          const fenceG = new THREE.BoxGeometry(4.5, 1.0, 0.16); mapUVBand(fenceG, 0.0, 0.25); fenceG.translate(0, 0.5, 0);
          kitProto = {
            plinthG: reg(plinthG),
            wallG: reg(createDetailedWallGeometry(HW, FH, HD)),
            roofShellG: reg(createRoofShellGeometry(HW, HD, RH, 0.58, 0.58, 0.22)),
            roofTrimG: reg(createRoofTrimGeometry(HW, HD, RH, 0.58, 0.58, 0.22)),
            gableG: reg(createGableGeometry(HW, RH, 0.28)),
            winGlassG: reg(new THREE.BoxGeometry(1.18, 1.42, 0.18)),
            winFrameG: reg(createDetailedWindowFrameGeometry()),
            doorG: reg(createDetailedDoorGeometry()),
            chimG: reg(createDetailedChimneyGeometry()),
            balcG: reg(new THREE.BoxGeometry(2.6, 0.95, 0.95)),
            stallG: reg(mergeGeometriesList([
              pB(2.0, 0.9, 0.7, 0, 0.45, 0),
              pB(2.2, 0.08, 0.8, 0, 0.94, 0),
              pB(0.12, 2.2, 0.12, -0.9, 1.1, -0.3),
              pB(0.12, 2.2, 0.12, 0.9, 1.1, -0.3),
              pB(0.12, 2.2, 0.12, -0.9, 1.1, 0.3),
              pB(0.12, 2.2, 0.12, 0.9, 1.1, 0.3),
              pB(2.6, 0.12, 1.1, 0, 2.45, -0.45, 0.55),
              pB(2.6, 0.12, 1.1, 0, 2.45, 0.45, -0.55),
              pB(0.5, 0.4, 0.5, 0.95, 0.2, -0.45),
              pB(0.45, 0.35, 0.45, -0.95, 0.18, 0.5)
            ])),
            barrelG: reg(barrelG),
            postG: reg(postG),
            armG: reg(armG),
            lanternG: reg(lanternG),
            postMaderaG: reg(postMaderaG),
            armMaderaG: reg(armMaderaG),
            lanternMaderaG: reg(lanternMaderaG),
            postPiedraG: reg(postPiedraG),
            armPiedraG: reg(armPiedraG),
            lanternPiedraG: reg(lanternPiedraG),
            poolG: reg(poolG),
            hedgeG: reg(hedgeG),
            fenceG: reg(fenceG)
          };
        }
        const { plinthG, wallG, roofShellG, roofTrimG, gableG, winGlassG, winFrameG, doorG, chimG, balcG, stallG, barrelG, postG, armG, lanternG, postMaderaG, armMaderaG, lanternMaderaG, postPiedraG, armPiedraG, lanternPiedraG, poolG, hedgeG, fenceG } = kitProto;

        // Reparto urbano con más sentido: cerca de la plaza predominan casas de piedra y GLB alternadas sin repetir
        // seguidas; hacia las afueras aumentan las cabañas de madera. También admite elegir un único modelo.
        const modoCasas = cfg.casas || 'variada';
        const casaVar = cfg.casaVar || 'alta';
        const conGLB = !!window.CasasGLBLib;
        const andaluz = modoCasas === 'andaluza' || (cfg.style === 'andaluz' && (modoCasas === 'variada' || modoCasas === 'glb'));
        houses.forEach((h, idx) => {
          const r = hash01(h.x, h.z);
          const r2 = hash01(h.z * 1.3 + 5, h.x * 0.7 - 3);
          const esCentro = (h.distCentro || Math.hypot(h.x, h.z)) < townRadius * 0.58;
          const par = (h.slotIdx != null ? h.slotIdx : idx) % 2 === 0;
          if (andaluz) {
            // Pueblo andaluz: cerca de la plaza más casas de dos plantas; hacia las afueras, rústicas y de una planta
            h.glb = conGLB;
            h.madera = false;
            const r3 = hash01(h.x * 0.61 + 13, h.z * 1.7 - 5);
            const dosPlantas = esCentro ? 0.38 : 0.1, rustica = esCentro ? 0.12 : 0.36;
            h.modeloGLB = r3 < dosPlantas ? 'casa_dos_plantas' : r3 < dosPlantas + rustica ? 'casa_rustica' : (r3 * 7 % 1 < 0.5 ? 'casa_andaluza_5v' : 'casa_andaluza_5v_b');
          } else if (modoCasas === 'casa_entramado' || modoCasas === 'cabana') {
            h.glb = conGLB;
            h.madera = false;
            h.modeloGLB = modoCasas;
          } else if (modoCasas === 'glb') {
            h.glb = conGLB;
            h.madera = false;
          } else if (modoCasas === 'madera') {
            h.glb = false;
            h.madera = true;
          } else if (modoCasas === 'mixta') {
            h.glb = false;
            h.madera = r < (esCentro ? 0.28 : 0.52);
          } else if (modoCasas === 'original') {
            h.glb = false;
            h.madera = false;
          } else {
            // 'variada': alterna casas de piedra, GLB y cabañas con coherencia centro/afueras
            h.glb = conGLB && (esCentro ? (par ? r < 0.72 : r < 0.35) : r < 0.38);
            h.madera = !h.glb && (esCentro ? r < 0.32 : r < 0.68);
          }
          // Variación extra de tamaño y orientación según el modo seleccionado
          if (h.adosadas) {
            if (h.anchoSlot) h.wScale = h.anchoSlot / HW;
          } else if (casaVar === 'libre') {
            h.wScale = 0.80 + 0.38 * r;
            h.dScale = 0.80 + 0.38 * r2;
            h.rot += Math.floor(r * 4) * (Math.PI * 0.5) + (r2 - 0.5) * 2 * (16 * Math.PI / 180);
          } else if (casaVar === 'alta') {
            h.rot += (r2 - 0.5) * 2 * (12 * Math.PI / 180);
          }
        });
        const casas = houses.filter(h => !h.madera && !h.glb);
        const maderas = houses.filter(h => h.madera);
        const glbs = houses.filter(h => h.glb);

        let totFloors = 0, totWins = 0, totChims = 0, totBalcs = 0;
        casas.forEach(h => {
          totFloors += h.floors;
          totWins += h.floors * 4;
          if (h.chimney) totChims++;
          if (h.balcony) totBalcs++;
        });

        const roofBatches = new Map();
        const houseRoofAssign = casas.map((h, idx) => {
          const pick = pickHouseRoof(h, idx);
          let list = roofBatches.get(pick.tex);
          if (!list) { list = []; roofBatches.set(pick.tex, list); }
          const slot = list.length;
          list.push(pick);
          return { tex: pick.tex, tint: pick.tint, slot };
        });
        const roofMeshesByTex = new Map();
        const roofMeshes = [];
        roofBatches.forEach((list, texId) => {
          const m = makeInstanced(roofShellG, getRoofMaterialById(texId), list.length);
          roofMeshesByTex.set(texId, m);
          roofMeshes.push(m);
        });

        const iPlinth = makeInstanced(plinthG, matAtlas, casas.length);
        const iWall = makeInstanced(wallG, matAtlas, totFloors);
        const iRoofTrim = makeInstanced(roofTrimG, matAtlas, casas.length);
        const iGable = makeInstanced(gableG, matAtlas, casas.length * 2);
        const iWinGlass = makeInstanced(winGlassG, matWindowGlass, totWins, { castShadow: false });
        const iWinFrame = makeInstanced(winFrameG, matAtlas, totWins);
        const iDoor = makeInstanced(doorG, matAtlas, casas.length);
        const iChim = makeInstanced(chimG, matAtlas, totChims);
        const iBalc = makeInstanced(balcG, matIron, totBalcs);

        const dMat = new THREE.Matrix4(), dPos = new THREE.Vector3(), dQuat = new THREE.Quaternion(), dScale = new THREE.Vector3(1, 1, 1);
        const cWhite = new THREE.Color(0xffffff), cTint = new THREE.Color(), cRoofTint = new THREE.Color();
        let pIdx = 0, wIdx = 0, rtIdx = 0, gIdx = 0, winIdx = 0, dIdx = 0, cIdx = 0, bIdx = 0;

        casas.forEach((h, hIdx) => {
          cTint.setHex(h.tint);
          const hQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.rot);
          const hBase = new THREE.Vector3(h.x, h.y, h.z);
          const qId = new THREE.Quaternion();
          const qBack = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

          const place = (mesh, idx, lx, ly, lz, lq, col = cWhite, sx = h.wScale, sy = 1, sz = h.dScale) => {
            dPos.set(lx * sx, ly, lz * sz).applyQuaternion(hQuat).add(hBase);
            dQuat.copy(hQuat).multiply(lq);
            dScale.set(sx, sy, sz);
            dMat.compose(dPos, dQuat, dScale);
            mesh.setMatrixAt(idx, dMat);
            mesh.setColorAt(idx, col);
          };

          // El zócalo baja hasta la esquina más baja del terreno (en una ladera no queda en el aire)
          const cosR = Math.cos(h.rot), sinR = Math.sin(h.rot);
          let yEsq = h.y;
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            const lx = sx * HW * h.wScale, lz = sz * HD * h.dScale;
            yEsq = Math.min(yEsq, this.getTerrainHeight(h.x + lx * cosR + lz * sinR, h.z - lx * sinR + lz * cosR));
          });
          const zBase = Math.min(-1.8, yEsq - h.y - 0.3), zTop = 0.6;
          place(iPlinth, pIdx++, 0, (zBase + zTop) / 2, 0, qId, cWhite, h.wScale, (zTop - zBase) / PH, h.dScale);

          const baseFloorY = 0.6;
          for (let f = 0; f < h.floors; f++) {
            const fy = baseFloorY + FH * 0.5 + f * FH;
            place(iWall, wIdx++, 0, fy, 0, qId, cTint);

            if (f === 0) {
              place(iDoor, dIdx++, 0, baseFloorY + 1.14, HD * 0.5 + 0.06, qId, cWhite, 1, 1, 1);
            } else if (f === 1 && h.balcony) {
              place(iBalc, bIdx++, 0, fy - 0.7, HD * 0.5 + 0.45, qId, cWhite, 1, 1, 1);
            }

            [-1.78, 1.78].forEach(wx => {
              // Delantera
              place(iWinGlass, winIdx, wx, fy + 0.08, HD * 0.5 + 0.04, qId, cWhite, 1, 1, 1);
              place(iWinFrame, winIdx, wx, fy + 0.08, HD * 0.5 + 0.04, qId, cWhite, 1, 1, 1);
              winIdx++;
              // Trasera
              place(iWinGlass, winIdx, wx, fy + 0.08, -HD * 0.5 - 0.04, qBack, cWhite, 1, 1, 1);
              place(iWinFrame, winIdx, wx, fy + 0.08, -HD * 0.5 - 0.04, qBack, cWhite, 1, 1, 1);
              winIdx++;
            });
          }

          const topY = baseFloorY + h.floors * FH;
          place(iGable, gIdx++, 0, topY, HD * 0.5 - 0.14, qId, cTint);
          place(iGable, gIdx++, 0, topY, -HD * 0.5 + 0.14, qBack, cTint);
          const rAssign = houseRoofAssign[hIdx];
          cRoofTint.set(rAssign.tint);
          place(roofMeshesByTex.get(rAssign.tex), rAssign.slot, 0, topY, 0, qId, cRoofTint);
          place(iRoofTrim, rtIdx++, 0, topY, 0, qId, cWhite);
          if (h.chimney) place(iChim, cIdx++, 1.6, topY + 1.15, 1.3, qId, cWhite, 1, 1, 1);
        });

        this.construirCasasMadera(maderas, HW, HD);
        this.construirCasasGLB(glbs, HW, HD, cfg);

        const iStall = makeInstanced(stallG, matCloth, stalls.length);
        const iBarrel = makeInstanced(barrelG, matAtlas, barrels.length, { castShadow: false });

        stalls.forEach((s, idx) => {
          const sy = Number.isFinite(s.y) ? s.y : 0;
          dPos.set(s.x, sy, s.z);
          dQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot);
          dScale.set(1, 1, 1);
          dMat.compose(dPos, dQuat, dScale);
          iStall.setMatrixAt(idx, dMat);
          iStall.setColorAt(idx, new THREE.Color(s.color));
        });

        // Puestos de mercado GLB personalizados en el anillo cerca de los gurús
        if (stalls.length > 0) {
          const puestosGrupo = new THREE.Group();
          puestosGrupo.name = 'PuestosMercadoGLB';
          this.scene.add(puestosGrupo);
          this.objects.push(puestosGrupo);

          stalls.forEach((s, idx) => {
            // Colisionador circular en el puesto aumentado un 20% (de 1.45 a 1.74)
            this.colliders.push({ type: 'circle', x: s.x, z: s.z, r: 1.74 });

            const ruta = MODELOS_PUESTOS[idx % MODELOS_PUESTOS.length];
            const instanciarClon = (proto) => {
              if (!proto) return;
              try {
                const clon = proto.clone(true);
                const bbox = new THREE.Box3().setFromObject(clon);
                const sz = new THREE.Vector3();
                bbox.getSize(sz);
                let escala = 1.0;
                if (sz.y > 0.05) {
                  escala = 2.70 / sz.y;
                  clon.scale.set(escala, escala, escala);
                }
                const scaledBbox = new THREE.Box3().setFromObject(clon);
                const yOffset = -scaledBbox.min.y;
                const sy = Number.isFinite(s.y) ? s.y : 0;
                clon.position.set(s.x, sy + yOffset, s.z);
                clon.rotation.y = s.rot;
                clon.traverse(child => {
                  if (child.isMesh) {
                    child.castShadow = true;
                    child.receiveShadow = true;
                  }
                });
                puestosGrupo.add(clon);
                // Cuando los puestos GLB se agregan, se ocultan los puestos procedurales antiguos
                if (iStall) iStall.visible = false;
              } catch (e) {
                console.warn('Error instanciando puesto GLB:', e);
              }
            };

            if (cachePuestosGLB[ruta]) {
              instanciarClon(cachePuestosGLB[ruta]);
            } else {
              cargarPuestoGLB(ruta, THREE).then(proto => {
                if (proto) instanciarClon(proto);
              }).catch(() => {});
            }
          });
        }

        barrels.forEach((b, idx) => {
          dPos.set(b.x, b.y, b.z);
          dQuat.identity();
          dScale.set(1, 1, 1);
          dMat.compose(dPos, dQuat, dScale);
          iBarrel.setMatrixAt(idx, dMat);
        });

        // Farolas: las de fábrica se numeran por orden (f0, f1…). Las quitadas no se dibujan; las nuevas se suman.
        lampsList.forEach((l, idx) => { l.id = 'f' + idx; if (l.style == null) l.style = idx % 3; });
        const lampsAll = lampsList
          .filter(l => !edit.removedLamps.has(l.id))
          .concat(edit.addedLamps.map((l, idx) => ({ id: l.id, x: l.x, y: this.getTerrainHeight(l.x, l.z), z: l.z, rot: 0, style: l.style != null ? l.style : idx % 3 })));
        this.editables.lamps = lampsAll.map(l => ({ id: l.id, x: l.x, z: l.z }));

        const lampDefs = [
          { post: postG, arm: armG, lantern: lanternG, matPost: matIron, matArm: matIron, poolOffZ: 0.8 },
          { post: postMaderaG, arm: armMaderaG, lantern: lanternMaderaG, matPost: matSignWood, matArm: matSignWood, poolOffZ: 0.8 },
          { post: postPiedraG, arm: armPiedraG, lantern: lanternPiedraG, matPost: matAtlas, matArm: matIron, poolOffZ: 0.0 }
        ];
        const lampsByStyle = [[], [], []];
        lampsAll.forEach(l => {
          const st = (l.style === 1 || l.style === 2) ? l.style : 0;
          lampsByStyle[st].push(l);
        });
        const iLightPool = makeInstanced(poolG, matLightPool, lampsAll.length, { castShadow: false, receiveShadow: false });
        this.lightPoolMesh = iLightPool;
        this.lightPoolCount = lampsAll.length;
        iLightPool.visible = lampsAll.length > 0 && matLightPool.opacity > 0.005;

        const lampMeshes = [];
        let poolIdx = 0;
        lampsByStyle.forEach((lista, st) => {
          if (!lista.length) return;
          const def = lampDefs[st];
          const iPost = makeInstanced(def.post, def.matPost, lista.length);
          const iArm = makeInstanced(def.arm, def.matArm, lista.length);
          const iLan = makeInstanced(def.lantern, matGlassGlow, lista.length, { castShadow: false });
          lampMeshes.push(iPost, iArm, iLan);
          lista.forEach((l, idx) => {
            dPos.set(l.x, l.y, l.z);
            dQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.rot);
            dScale.set(1, 1, 1);
            dMat.compose(dPos, dQuat, dScale);
            iPost.setMatrixAt(idx, dMat);
            iArm.setMatrixAt(idx, dMat);
            iLan.setMatrixAt(idx, dMat);

            const poolOffset = new THREE.Vector3(0, 0, def.poolOffZ).applyQuaternion(dQuat);
            dPos.set(l.x + poolOffset.x, l.y + 0.22, l.z + poolOffset.z);
            dMat.compose(dPos, new THREE.Quaternion(), dScale);
            iLightPool.setMatrixAt(poolIdx++, dMat);
          });
        });

        // Árboles y vallas puestos a mano (las salidas no los despejan)
        edit.addedTrees.forEach(at => {
          if (edit.removedTrees.has(at.id)) return;
          const isPine = at.especie === 'pino';
          trees.push({ id: at.id, x: at.x, y: this.getTerrainHeight(at.x, at.z), z: at.z, scale: 1.2, isPine: isPine, color: styleObj.treeColors[0], especie: isPine ? 'pino' : (at.especie || 'roble') });
          this.colliders.push({ type: 'circle', x: at.x, z: at.z, r: 0.7 });
        });
        // Una valla puesta a mano se parte en tramos de unos 4,5 m entre sus dos puntos
        edit.addedFences.forEach(af => {
          const dx = af.x2 - af.x1, dz = af.z2 - af.z1, L = Math.hypot(dx, dz);
          if (L < 1) return;
          const n = Math.max(1, Math.round(L / 4.5)), len = L / n;
          const rot = Math.atan2(-dz, dx);
          for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n;
            const px = af.x1 + dx * t, pz = af.z1 + dz * t;
            const id = af.id + '.' + k;
            if (edit.removedFences.has(id)) continue;
            fences.push({ id: id, x: px, y: this.getTerrainHeight(px, pz), z: pz, rot: rot, len: len });
          }
        });
        edit.addedRocks.forEach(ar => {
          if (edit.removedRocks.has(ar.id)) return;
          rocks.push({ id: ar.id, x: ar.x, y: this.getTerrainHeight(ar.x, ar.z), z: ar.z, scale: ar.escala || 1, color: 0x64748b });
        });
        edit.addedHedges.forEach(ah => {
          if (edit.removedHedges.has(ah.id)) return;
          hedges.push({ id: ah.id, x: ah.x, y: this.getTerrainHeight(ah.x, ah.z), z: ah.z, rot: ah.rot || 0 });
        });
        this.editables.rocks = rocks.map(r => ({ id: r.id, x: r.x, z: r.z }));
        this.editables.hedges = hedges.map(h => ({ id: h.id, x: h.x, z: h.z }));
        this.editables.trees = trees.map(t => ({ id: t.id, x: t.x, z: t.z }));
        this.editables.fences = fences.map(f => ({ id: f.id, x: f.x, z: f.z }));

        const rockG = rockGeometry();

        // Por especie, una malla de ramas y otra de hojas para el nivel «cerca» y otras dos para «lejos».
        // updateTreeLod reparte los árboles entre ambos según la distancia a la cámara.
        const porEspecie = {};
        trees.forEach((t, idx) => { (porEspecie[t.especie] = porEspecie[t.especie] || []).push({ t, idx }); });
        this.treeLod = [];
        Object.keys(porEspecie).forEach(esp => {
          const assetCerca = treeAsset(esp, 'cerca'), assetLejos = treeAsset(esp, 'lejos');
          if (!assetCerca || !assetLejos) return;
          const n = porEspecie[esp].length;
          const parte = (asset, sombra) => ({
            ramas: makeInstanced(asset.ramas.geo, asset.ramas.mat, n, { castShadow: sombra }),
            hojas: makeInstanced(asset.hojas.geo, asset.hojas.mat, n, { castShadow: sombra })
          });
          const sombraCerca = esp !== 'arbusto' && esp !== 'seto';
          const grupo = { cerca: parte(assetCerca, sombraCerca), lejos: parte(assetLejos, false), sil: makeInstanced(siluetaArbol(assetCerca), matSilueta, n, { castShadow: false }), arboles: [] };
          porEspecie[esp].forEach(({ t, idx }) => {
            const sc = t.scale * (TREE_SCALE[t.especie] || 1);
            dPos.set(t.x, t.y - 0.15, t.z);
            dQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), idx * 1.7);
            dScale.set(sc, sc, sc);
            grupo.arboles.push({ x: t.x, z: t.z, m: new THREE.Matrix4().compose(dPos, dQuat, dScale), color: new THREE.Color(t.color) });
          });
          repartirArboles(grupo, 0, null, 'cerca');
          this.treeLod.push(grupo);
        });
        // Cada pueblo elige aleatoriamente una textura mayoritaria de seto (~75%) y reparte el 25% restante entre las restantes
        const hedgeSeed = (Math.imul(cfg.seed || 77420, 2654435761) ^ 0x6b2f1a8d) >>> 0;
        const hedgeTownRng = new PRNG(hedgeSeed);
        const majorityHedgeTexIdx = hedgeTownRng.int(0, HEDGE_TEXTURES.length - 1);
        const hedgesByTex = Array.from({ length: HEDGE_TEXTURES.length }, () => []);
        hedges.forEach((h, idx) => {
          const hr = new PRNG((hedgeSeed ^ hashStr(h.id || ('idx:' + idx))) >>> 0);
          let texIdx = majorityHedgeTexIdx;
          if (hr.next() >= 0.75) {
            const alt = hr.int(0, HEDGE_TEXTURES.length - 2);
            texIdx = alt >= majorityHedgeTexIdx ? alt + 1 : alt;
          }
          hedgesByTex[texIdx].push({ h, hr });
        });

        const hedgeMeshes = [];
        const iFence = makeInstanced(fenceG, matAtlas, fences.length);
        const iRock = makeInstanced(rockG, matRock, rocks.length, { castShadow: false });
        const iEdgePebble = makeInstanced(edgePebbleGeometry(), matGuijarro, edgePebbles.length, { castShadow: false });

        const cVeg = new THREE.Color();
        dScale.set(1, 1, 1);
        hedgesByTex.forEach((list, texIdx) => {
          if (!list.length) return;
          const matHedge = getHedgeMaterialById(HEDGE_TEXTURES[texIdx].id);
          const mesh = makeInstanced(hedgeG, matHedge, list.length, { castShadow: false });
          list.forEach(({ h, hr }, idx) => {
            dPos.set(h.x, h.y, h.z);
            const rotJitter = h.len ? hr.range(-0.04, 0.04) : hr.range(-0.28, 0.28);
            dQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (h.rot || 0) + rotJitter);
            const sx = (h.len ? h.len / 2.6 : hr.range(0.80, 1.10)) * hr.range(0.97, 1.05);
            const sy = hr.range(0.84, 1.18);
            const sz = hr.range(0.88, 1.16);
            dScale.set(sx, sy, sz);
            dMat.compose(dPos, dQuat, dScale);
            mesh.setMatrixAt(idx, dMat);
            const shade = hr.range(0.86, 1.02);
            cVeg.setRGB(shade * hr.range(0.95, 1.02), shade, shade * hr.range(0.92, 1.0));
            mesh.setColorAt(idx, cVeg);
          });
          dScale.set(1, 1, 1);
          hedgeMeshes.push(mesh);
        });

        fences.forEach((f, idx) => {
          dPos.set(f.x, f.y, f.z);
          dQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.rot);
          dScale.set(f.len ? f.len / 4.5 : 1, f.alto || 1, 1);
          dMat.compose(dPos, dQuat, dScale);
          iFence.setMatrixAt(idx, dMat);
        });
        dScale.set(1, 1, 1);

        rocks.forEach((r, idx) => {
          dPos.set(r.x, r.y, r.z);
          dQuat.setFromAxisAngle(new THREE.Vector3(1, 1, 0).normalize(), idx);
          dScale.set(r.scale * 1.2, r.scale * 0.75, r.scale);
          dMat.compose(dPos, dQuat, dScale);
          iRock.setMatrixAt(idx, dMat);
          cVeg.setHex(r.color);
          iRock.setColorAt(idx, cVeg);
        });

        edgePebbles.forEach((p, idx) => {
          dPos.set(p.x, p.y, p.z);
          dQuat.setFromEuler(new THREE.Euler(p.tilt, p.rotY, p.tilt * 0.5));
          dScale.set(p.scale * 1.25, p.scale * 0.72, p.scale);
          dMat.compose(dPos, dQuat, dScale);
          iEdgePebble.setMatrixAt(idx, dMat);
          cVeg.setHex(p.color);
          iEdgePebble.setColorAt(idx, cVeg);
        });

        const esferaPueblo = new THREE.Sphere(new THREE.Vector3(0, 12, 0), WORLD_SIZE * 0.68);
        const allInstanced = [
          iPlinth, iWall, iRoofTrim, ...roofMeshes, iGable, iWinGlass, iWinFrame, iDoor, iChim, iBalc,
          iStall, iBarrel,
          ...lampMeshes, iLightPool,
          ...this.treeLod.reduce((acc, g) => acc.concat([g.cerca.ramas, g.cerca.hojas, g.lejos.ramas, g.lejos.hojas, g.sil]), []), ...hedgeMeshes, iFence, iRock, iEdgePebble
        ];

        allInstanced.forEach(m => {
          m.boundingSphere = esferaPueblo;
          if (m.count > 0) {
            m.instanceMatrix.needsUpdate = true;
            if (m.instanceColor) m.instanceColor.needsUpdate = true;
          }
          this.scene.add(m);
          this.objects.push(m);
        });

        setStat('st-houses', houses.length);
        setStat('st-specials', builtSpecials);
        setStat('st-trees', trees.length + hedges.length + rocks.length);
        setStat('st-cols', this.colliders.length);
      }
    }


    // Texturas y colores del estilo (solo si el kit tiene estilo)
    if (styleKey && ARCHITECTURAL_STYLES[styleKey]) {
      const tx = createAtlasAndRoadTextures(styleObj);
      matAtlas.map = tx.atlasTex;
      matAtlas.bumpMap = tx.bumpTex;
      matAtlas.needsUpdate = true;
      matRoad.map = tx.roadTex;
      matRoad.bumpMap = tx.roadBumpTex;
      matRoad.needsUpdate = true;
      matPlaza.map = tx.plazaTex;
      matPlaza.bumpMap = tx.plazaBumpTex;
      matPlaza.needsUpdate = true;
      matCurb.color.set(styleObj.curbHex);
      matMagicCrystal.emissive.setHex(styleObj.magicHex);
      matBanner.color.set(styleObj.roofHex || '#b91c1c');
    }

    return {
      styleKey: styleKey || null,
      styleObj,
      createVillage(scene, opts) { return new LineageVillageWorld(scene, opts || {}); },
      applyAtmosphere(preset) {
        this.setLevels(ATMOSPHERES[preset] || ATMOSPHERES.day);
      },
      // Niveles de luz de las farolas y el brillo de cristales y ventanas (admite valores intermedios)
      setLevels(a) {
        matGlassGlow.emissiveIntensity = a.glow;
        matWindowGlass.emissiveIntensity = a.window;
        matLightPool.opacity = a.pool;
        kitState.levels = { plaza: a.plaza, forge: a.forge };
        const poolVis = a.pool > 0.005;
        kitState.instances.forEach(v => {
          v.plazaLight.intensity = a.plaza;
          v.forgeLight.intensity = a.forge;
          if (v.lightPoolMesh) v.lightPoolMesh.visible = poolVis && v.lightPoolCount > 0;
        });
      },
      instanceCount() { return kitState.instances.size; },
      dispose() {
        [matAtlas.map, matAtlas.bumpMap, matRoad.map, matRoad.bumpMap, matPlaza.map, matPlaza.bumpMap, glowTex, leadedGlassTex, waterNormTex, waterDetTex].forEach(t => { if (t) t.dispose(); });
        streetTexCache.forEach(t => { if (t) t.dispose(); });
        streetTexCache.clear();
        streetMatCache.forEach(m => { if (m) m.dispose(); });
        streetMatCache.clear();
        hedgeTexCache.forEach(t => { if (t) t.dispose(); });
        hedgeTexCache.clear();
        hedgeMatCache.forEach(m => { if (m) m.dispose(); });
        hedgeMatCache.clear();
        roofTexCache.forEach(t => { if (t) t.dispose(); });
        roofTexCache.clear();
        roofMatCache.forEach(m => { if (m) m.dispose(); });
        roofMatCache.clear();
        stoneTexCache.forEach(t => { if (t) t.dispose(); });
        stoneTexCache.clear();
        stoneMatCache.forEach(m => { if (m) m.dispose(); });
        stoneMatCache.clear();
        kitGeos.forEach(g => g.dispose());
        kitGeos.clear();
        kitProto = null;
      }
    };
  }

  // Valor pseudoaleatorio estable (0..1) para una posición: decide la variante y el tipo de cada casa
  function hash01(x, z) {
    const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  // Traza en coordenadas locales del pueblo la ruta completa desde el borde de la plaza (r = 16.5 m)
  // por la calle interior y el eje exacto de la puerta de muralla hasta el camino exterior del mundo.
  function computeExitRouteLocal(cfg, roadId) {
    const exits = Array.isArray(cfg && cfg.exits) ? cfg.exits : [];
    if (!exits.length || !roadId) return [];

    const size = (cfg && cfg.size) || 3;
    const townRadius = 42 + size * 14;
    const WORLD_SIZE = Math.max(240, (townRadius + 65) * 2);
    const half = WORLD_SIZE / 2 - 1.5;
    const manzanas = cfg.trazado === 'manzanas' || cfg.trazado === 'adosadas';
    const curve = Number(cfg.curve) || 0;
    const rp = riverParamsFor(cfg);
    const riverWidth = rp.riverWidth;
    const getRiverX = z => 34 + (size - 2) * 8 + Math.sin(z * 0.04) * curve;
    const getMainRoadX = z => Math.sin(z * 0.035) * curve * Math.min(1.0, Math.abs(z) / 22.0);

    let gR = 0, pManz = 1, AM = 0, kManz = 0;
    const W = (u, v) => ({ x: u + AM * Math.sin(kManz * v), z: v + AM * Math.sin(kManz * u) });
    let wallAnchors = null;
    if (manzanas) {
      gR = townRadius - 22;
      const m = Math.max(1, Math.round(gR / 42));
      pManz = gR / m;
      AM = Math.min(curve * 0.7, pManz * 0.2);
      kManz = Math.PI / pManz;
      wallAnchors = {
        N: { inner: W(0, -gR), gate: { x: 0, z: -townRadius }, dir: { x: 0, z: -1 } },
        S: { inner: W(0, gR),  gate: { x: 0, z:  townRadius }, dir: { x: 0, z:  1 } },
        W: { inner: W(-gR, 0), gate: { x: -townRadius, z: 0 }, dir: { x: -1, z: 0 } },
        E: { inner: W(gR, 0),  gate: { x:  townRadius, z: 0 }, dir: { x:  1, z: 0 } }
      };
    } else {
      const zCurveW = Math.sin(-townRadius * 0.04) * (curve * 0.35);
      wallAnchors = {
        N: { inner: { x: getMainRoadX(-townRadius), z: -townRadius }, gate: { x: getMainRoadX(-townRadius), z: -townRadius }, dir: { x: 0, z: -1 } },
        S: { inner: { x: getMainRoadX(townRadius),  z:  townRadius }, gate: { x: getMainRoadX(townRadius),  z:  townRadius }, dir: { x: 0, z:  1 } },
        W: { inner: { x: -townRadius, z: zCurveW },                   gate: { x: -townRadius, z: zCurveW },                   dir: { x: -1, z: 0 } },
        E: (!cfg.hasRiver || (getRiverX(0) + riverWidth * 0.65) < townRadius - 4)
          ? { inner: { x: townRadius, z: 0 }, gate: { x: townRadius, z: 0 }, dir: { x: 1, z: 0 } }
          : null
      };
    }

    // Replicar el emparejamiento de buildExitPaths en el mismo orden de cfg.exits
    const CARDINAL_ANG = { E: 0, S: Math.PI / 2, W: Math.PI, N: Math.PI * 1.5 };
    const claimed = new Set();
    let targetEx = null, targetAng = 0, matchedKey = null;
    for (let ei = 0; ei < exits.length; ei++) {
      const ex = exits[ei];
      const a = ((Number(ex.angle) || 0) % 360 + 360) % 360 * Math.PI / 180;
      let mk = null;
      let bestDiff = 0.68;
      ['E', 'S', 'W', 'N'].forEach(key => {
        if (claimed.has(key) || !wallAnchors[key]) return;
        let diff = Math.abs(a - CARDINAL_ANG[key]);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff < bestDiff) { bestDiff = diff; mk = key; }
      });
      if (mk) claimed.add(mk);
      if (ex.roadId === roadId) {
        targetEx = ex;
        targetAng = a;
        matchedKey = mk;
        break;
      }
    }
    if (!targetEx) return [];

    const ca = Math.cos(targetAng), sa = Math.sin(targetAng);
    const tHalf = half / Math.max(Math.abs(ca), Math.abs(sa));
    const end = { x: ca * tHalf, z: sa * tHalf };
    const outer = { x: ca * (tHalf + 12), z: sa * (tHalf + 12) };
    const bx = getRiverX(0);
    const halfBr = (riverWidth + 8.0) * 0.5 + 3.5;

    const raw = [];
    if (matchedKey) {
      const anc = wallAnchors[matchedKey];
      const PLAZA_EDGE = 16.5;
      const innerLimit = manzanas ? gR : Math.max(PLAZA_EDGE + 4, townRadius - 6);
      const span = Math.max(0, innerLimit - PLAZA_EDGE);
      const nIn = Math.max(1, Math.ceil(span / 10));
      let bridgeDone = false;
      const pushBridge = () => {
        if (bridgeDone) return;
        bridgeDone = true;
        raw.push({ x: bx - halfBr - 2, z: 0, puerta: true });
        raw.push({ x: bx, z: 0, puerta: true });
        raw.push({ x: bx + halfBr + 2, z: 0, puerta: true });
      };

      for (let i = 0; i <= nIn; i++) {
        const s = PLAZA_EDGE + span * (i / nIn);
        if (manzanas) {
          if (matchedKey === 'N') raw.push(W(0, -s));
          else if (matchedKey === 'S') raw.push(W(0, s));
          else if (matchedKey === 'W') raw.push(W(-s, 0));
          else {
            if (cfg.hasRiver && s >= bx - halfBr - 3 && s <= bx + halfBr + 3) {
              pushBridge();
            } else {
              if (cfg.hasRiver && !bridgeDone && s > bx + halfBr + 3) pushBridge();
              raw.push(W(s, 0));
            }
          }
        } else {
          if (matchedKey === 'N') raw.push({ x: getMainRoadX(-s), z: -s });
          else if (matchedKey === 'S') raw.push({ x: getMainRoadX(s), z: s });
          else if (matchedKey === 'W') raw.push({ x: -s, z: Math.sin(-s * 0.04) * (curve * 0.35) * Math.min(1, s / 20) });
          else {
            if (cfg.hasRiver && s >= bx - halfBr - 3 && s <= bx + halfBr + 3) {
              pushBridge();
            } else {
              if (cfg.hasRiver && !bridgeDone && s > bx + halfBr + 3) pushBridge();
              const zz = (cfg.hasRiver && s > bx) ? 0 : Math.sin(s * 0.04) * (curve * 0.35) * Math.min(1, s / 20);
              raw.push({ x: s, z: zz });
            }
          }
        }
      }

      // Enfoque recto y cruce exacto de la puerta de muralla (evita pilares laterales)
      raw.push({ x: anc.gate.x - anc.dir.x * 6, z: anc.gate.z - anc.dir.z * 6, puerta: true });
      raw.push({ x: anc.gate.x, z: anc.gate.z, puerta: true });
      raw.push({ x: anc.gate.x + anc.dir.x * 6, z: anc.gate.z + anc.dir.z * 6, puerta: true });

      // Curva Bezier exterior idéntica a buildExitPaths hasta el borde del recinto (end)
      const extL = Math.hypot(end.x - anc.gate.x, end.z - anc.gate.z);
      const p1 = { x: anc.gate.x + anc.dir.x * extL * 0.35, z: anc.gate.z + anc.dir.z * extL * 0.35 };
      const p2 = { x: end.x - ca * extL * 0.35, z: end.z - sa * extL * 0.35 };
      const nBez = Math.max(2, Math.ceil(extL / 10));
      for (let i = 1; i <= nBez; i++) {
        const t = i / nBez, u = 1 - t;
        const qx = u * u * u * anc.gate.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * end.x;
        const qz = u * u * u * anc.gate.z + 3 * u * u * t * p1.z + 3 * u * t * t * p2.z + t * t * t * end.z;
        if (i < nBez && Math.hypot(qx - anc.gate.x, qz - anc.gate.z) < 6.5) continue;
        raw.push({ x: qx, z: qz });
      }
      raw.push(outer);
    } else {
      // Salida diagonal radial: muestreo cada ~14 m + puntos de puerta marcados
      const stops = [];
      for (let r = 16.5; r < tHalf - 1; r += 14) stops.push({ r, puerta: false });
      [Math.max(18, townRadius - 6), townRadius, townRadius + 6].forEach(gr => {
        if (gr < tHalf) stops.push({ r: gr, puerta: true });
      });
      stops.sort((a, b) => a.r - b.r);
      for (let i = 0; i < stops.length; i++) {
        const st = stops[i];
        const pt = { x: ca * st.r, z: sa * st.r };
        if (st.puerta) pt.puerta = true;
        raw.push(pt);
      }
      raw.push(end);
      raw.push(outer);
    }

    // Limpiar puntos muy próximos (< 3.5 m) manteniendo siempre las marcas de puerta y el punto final exterior
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const pt = raw[i];
      const isLast = i === raw.length - 1;
      if (!out.length) {
        out.push(pt);
        continue;
      }
      const prev = out[out.length - 1];
      const d = Math.hypot(pt.x - prev.x, pt.z - prev.z);
      if (d < 3.5) {
        if (isLast) {
          if (prev.puerta && !pt.puerta) pt.puerta = true;
          out[out.length - 1] = pt;
        } else if (pt.puerta && !prev.puerta) {
          out[out.length - 1] = pt;
        }
      } else {
        out.push(pt);
      }
    }
    return out;
  }

  // Índice espacial rápido de tramos de calle locales para consultar distancia y semiancho en O(1)
  function indiceCalles2D(streets, exitPaths, defaultW = 6.0) {
    const CELDA = 16;
    const mapa = new Map();
    const segs = [];
    const addPoly = (pts, halfW) => {
      if (!pts || pts.length < 2) return;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const az = a.z !== undefined ? a.z : a.y;
        const bz = b.z !== undefined ? b.z : b.y;
        const dx = b.x - a.x, dz = bz - az;
        const s = { ax: a.x, az, dx, dz, len2: dx * dx + dz * dz, halfW };
        segs.push(s);
        const pad = halfW + 14;
        const cx0 = Math.floor((Math.min(a.x, b.x) - pad) / CELDA), cx1 = Math.floor((Math.max(a.x, b.x) + pad) / CELDA);
        const cz0 = Math.floor((Math.min(az, bz) - pad) / CELDA), cz1 = Math.floor((Math.max(az, bz) + pad) / CELDA);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cz = cz0; cz <= cz1; cz++) {
            const k = (cx << 16) ^ (cz & 0xffff);
            let arr = mapa.get(k);
            if (!arr) { arr = []; mapa.set(k, arr); }
            arr.push(s);
          }
        }
      }
    };
    if (Array.isArray(streets)) {
      streets.forEach(st => {
        if (st && st.pts) addPoly(st.pts, (st.width || defaultW) * 0.5);
      });
    }
    if (Array.isArray(exitPaths)) {
      exitPaths.forEach(ep => {
        if (ep && ep.points) addPoly(ep.points, defaultW * 0.46);
      });
    }
    return {
      totalSegs: segs.length,
      distInfo(x, z, maxR = 14) {
        if (!segs.length) return null;
        const cx = Math.floor(x / CELDA), cz = Math.floor(z / CELDA);
        const arr = mapa.get((cx << 16) ^ (cz & 0xffff));
        if (!arr || !arr.length) return null;
        let bestD = Infinity, bestHw = defaultW * 0.5, bestMargin = Infinity;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          const t = s.len2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.len2)) : 0;
          const px = x - (s.ax + s.dx * t), pz = z - (s.az + s.dz * t);
          const d = Math.hypot(px, pz);
          if (d <= maxR && (d - s.halfW) < bestMargin) {
            bestMargin = d - s.halfW;
            bestD = d;
            bestHw = s.halfW;
          }
        }
        return bestMargin < Infinity ? { dist: bestD, halfW: bestHw } : null;
      }
    };
  }

  window.VillageLib = {
    PRNG,
    ARCHITECTURAL_STYLES,
    ATMOSPHERES,
    STREET_TEXTURES: [
      { id: 't01', label: 'Adoquín Río (T-01)', path: 'assets/texturas/suelo/t01.jpg' },
      { id: 't02', label: 'Loseta Cuadrada (T-02)', path: 'assets/texturas/suelo/t02.jpg' },
      { id: 't03', label: 'Tierra y Grava (T-03)', path: 'assets/texturas/suelo/t03.jpg' },
      { id: 't04', label: 'Sendero Rocoso (T-04)', path: 'assets/texturas/suelo/t04.jpg' },
      { id: 't05', label: 'Calzada con Musgo (T-05)', path: 'assets/texturas/suelo/t05.jpg' },
      { id: 't06', label: 'Empedrado Rústico (T-06)', path: 'assets/texturas/suelo/t06.jpg' },
      { id: 't07', label: 'Camino Polvoriento (T-07)', path: 'assets/texturas/suelo/t07.jpg' },
      { id: 't08', label: 'Calzada Antigua (T-08)', path: 'assets/texturas/suelo/t08.jpg' },
      { id: 't09', label: 'Lajas Grandes (T-09)', path: 'assets/texturas/suelo/t09.jpg' },
      { id: 't10', label: 'Piedra Rota (T-10)', path: 'assets/texturas/suelo/t10.jpg' }
    ],
    STONE_TEXTURES,
    STYLE_STONE_WALL_TEX,
    BRIDGE_GLBS,
    BRIDGE_STYLES,
    resolveBridgeStyle,
    riverParamsFor,
    calcularPuenteGLB,
    cargarPuenteGLB,
    preloadPuentesGLB,
    computeExitRouteLocal,
    indiceCalles2D,
    HEDGE_TEXTURES,
    ROOF_TEXTURES,
    STYLE_ROOF_VARIANTS,
    createKit,
    preloadPuestos: preloadPuestosGLB,
    cachePuestos: cachePuestosGLB
  };

  if (typeof window !== 'undefined') {
    setTimeout(() => {
      try { preloadPuestosGLB(window.THREE); } catch (e) {}
      try { preloadPuentesGLB(window.THREE); } catch (e) {}
    }, 25);
  }
})();
