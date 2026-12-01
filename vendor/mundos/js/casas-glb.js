/*
 * casas-glb.js — Casas GLB del pueblo con variantes y versión lejana. Expone window.CasasGLBLib.
 *
 * Modelos (glb/pueblo/, los genera tools/preparar-casas-glb.mjs):
 *   casa_entramado   casa de entramado con fachada pintada; se cambian el tejado y la piedra
 *   cabana           cabaña de troncos; se cambian el tejado, la madera y el zócalo de piedra
 *   casa_andaluza_5v, casa_andaluza_5v_b, casa_rustica, casa_dos_plantas   familia «andaluza» (pueblo andaluz):
 *                    color del encalado, flores, buganvillas, macetas y forja, y la casa en espejo
 * Cada uno tiene su *_lejos.glb (≈ 10–30 % de los triángulos y texturas de 128 px).
 *
 * Para que un pueblo no parezca copiado y pegado:
 *   - cada casa lleva un giro (±7°) y un tamaño (±8 %, algo distinto en ancho y fondo) propios;
 *   - variantes de textura: la misma casa con otro tejado, otra madera u otra piedra de assets/texturas/
 *     (3 casas × 3 tejados = 9 casas distintas). Las casas de la misma variante se dibujan juntas (InstancedMesh),
 *     así un pueblo entero cuesta pocas llamadas de dibujo;
 *   - versión lejana: actualizar(posiciónCámara) pasa cada casa a su versión de pocos triángulos según la distancia.
 * Piezas sueltas (fuente, banco, barril, leñera, farol…): construirPiezas() las coloca por calles y plazas.
 *
 * Requiere THREE (global) y que la página tenga el importmap de three (para cargar GLTFLoader).
 */
(function (root) {
  'use strict';

  const BASE = 'glb/pueblo/';
const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r; // MUNDOS_BASE: carpeta de esta copia (p. ej. 'vendor/mundos/')

  // Catálogo de texturas (assets/texturas/<grupo>/tNN.jpg) con el número de la hoja de referencia
  const TEXTURAS = {
    tejados: { t01: 'Teja árabe roja', t02: 'Pizarra', t03: 'Tablillas de madera', t04: 'Teja con musgo', t05: 'Chapa ondulada',
      t06: 'Tejas de asfalto', t07: 'Paja', t08: 'Teja plana', t09: 'Escamas de barro', t10: 'Losas de piedra con liquen' },
    madera: { t01: 'Tablón con nudos', t02: 'Troncos (testas)', t03: 'Tablón gris', t04: 'Tablón con musgo', t05: 'Viga oscura',
      t06: 'Pino', t07: 'Tablón claro', t08: 'Tronco con corteza', t09: 'Tablón tallado', t10: 'Tablón quemado' },
    suelo: { t01: 'Cantos rodados', t02: 'Adoquín', t03: 'Tierra con grava', t04: 'Rocas y musgo', t05: 'Adoquín con hierba',
      t06: 'Cantos grandes', t07: 'Tierra con piedras', t08: 'Senda empedrada', t09: 'Lajas', t10: 'Rocas sueltas' },
    agua: { t01: 'Piscina', t02: 'Mar profundo', t03: 'Agua sobre cantos', t04: 'Oleaje', t05: 'Lluvia', t06: 'Charca con algas',
      t07: 'Rápidos', t08: 'Orilla de arena', t09: 'Hielo', t10: 'Agua oscura' },
    piedra: { t01: 'Mampostería', t02: 'Sillar claro', t03: 'Pizarra apilada', t04: 'Arenisca', t05: 'Cantos', t06: 'Sillar oscuro',
      t07: 'Encalado', t08: 'Granito', t09: 'Travertino', t10: 'Piedra y ladrillo' }
  };

  // Qué materiales de cada modelo se pueden cambiar y por qué texturas (las que encajan con su forma)
  const MODELOS = {
    casa_entramado: {
      huella: [7.4, 8.0],
      cambiables: {
        // El tejado original está pintado en el atlas; las variantes usan sus UV planas (uv1, una teja cada 2,5 m)
        tejado: { grupo: 'tejados', opciones: ['t01', 't02', 't03', 't04', 't06', 't07', 't08', 't09', 't10'], repetir: 1, canal: 1 },
        madera: { grupo: 'madera', opciones: ['t01', 't03', 't05', 't06', 't07', 't09', 't10'], repetir: 1, tinte: [0.68, 0.63, 0.58] },
        piedra: { grupo: 'piedra', opciones: ['t01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10'], repetir: 1 },
        fachada: { soloTinte: true, tintes: [[1.0, 0.98, 0.94], [0.97, 0.90, 0.77], [0.87, 0.91, 0.95], [0.95, 0.85, 0.80], [0.87, 0.93, 0.86], [0.91, 0.87, 0.81], [0.85, 0.87, 0.91], [0.96, 0.93, 0.82]] }
      }
    },
    cabana: {
      huella: [8.7, 8.1],
      cambiables: {
        tejado: { grupo: 'tejados', opciones: ['t01', 't02', 't03', 't04', 't06', 't07', 't08', 't09', 't10'], repetir: 1 },
        tejado_musgo: { igualA: 'tejado', tinte: [0.75, 0.85, 0.65] },
        madera_troncos: { grupo: 'madera', opciones: ['t01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10'], repetir: 1 },
        madera_tablas: { igualA: 'madera_troncos' },
        piedra: { grupo: 'piedra', opciones: ['t01', 't02', 't03', 't04', 't05', 't06', 't07', 't08', 't09', 't10'], repetir: 1 }
      }
    },

    // --- Pueblo andaluz (modelos-fuente/casas/, preparados con tools/preparar-casas.mjs) ---
    // Casas con fachada de foto. La variedad sale de: el color del encalado (solo se tiñe lo blanco de las paredes,
    // no las tejas ni la madera), las flores, las buganvillas y las macetas, y de dibujar la casa en espejo.
    casa_andaluza_5v: { familia: 'andaluza', espejo: true, huella: [8.2, 6.4], cambiables: { CA5_Foto: 'encalado', CA5_Plantas: 'plantas' } },
    casa_andaluza_5v_b: { familia: 'andaluza', espejo: true, huella: [8.2, 6.4], cambiables: { CA5B_Foto: 'encalado', CA5B_Plantas: 'plantas' } },
    casa_rustica: { familia: 'andaluza', espejo: true, huella: [9.4, 8.6], cambiables: { CR_Foto: 'encalado', CR_FlorMaceta: 'flores', CR_Maceta: 'macetas', CR_BuganvillaFoto: 'buganvilla', CR_Hojas: 'plantas' } },
    casa_dos_plantas: { familia: 'andaluza', espejo: true, huella: [12.2, 12.2], cambiables: { CD_Foto: 'encalado', CD_Flores: 'flores', CD_Maceta: 'macetas', CD_Forja: 'forja', CD_PlantasFoto: 'plantas', CD_Hojas: 'plantas' } }
  };
  // Papeles comunes de la familia andaluza: tintes (multiplican el color del material)
  const PAPELES_ANDALUCES = {
    // encalado: solo afecta a lo blanco de la fachada (ver materialVariante)
    encalado: { soloTinte: true, encalado: true, tintes: [[1, 1, 1], [1, 1, 1], [1, 0.99, 0.95], [1, 0.9, 0.62], [1, 0.82, 0.5], [0.93, 0.96, 1.0], [1, 0.88, 0.84], [0.97, 0.97, 0.88], [1, 0.95, 0.8], [0.88, 0.93, 0.98]] },
    // flores, macetas y forja: color absoluto (geranios rojos, rosas, blancos, morados, naranjas; macetas de barro o azules)
    flores: { soloTinte: true, absoluto: true, tintes: [[0.8, 0.05, 0.08], [0.9, 0.35, 0.6], [0.92, 0.9, 0.9], [0.45, 0.12, 0.7], [0.95, 0.45, 0.05], [0.75, 0.05, 0.4]] },
    buganvilla: { soloTinte: true, tintes: [[1, 1, 1], [1.25, 0.6, 0.75], [1.3, 0.55, 0.45], [0.95, 0.75, 1.2], [1.2, 1.0, 1.0]] },
    macetas: { soloTinte: true, absoluto: true, tintes: [[0.5, 0.2, 0.09], [0.45, 0.17, 0.08], [0.07, 0.2, 0.62], [0.78, 0.7, 0.56], [0.1, 0.32, 0.72]] },
    plantas: { soloTinte: true, tintes: [[1, 1, 1], [0.9, 1.05, 0.85], [1.05, 1.0, 0.85], [0.85, 0.95, 0.9]] },
    forja: { soloTinte: true, absoluto: true, tintes: [[0.02, 0.02, 0.022], [0.03, 0.12, 0.07], [0.02, 0.02, 0.022], [0.15, 0.04, 0.03]] }
  };
  Object.values(MODELOS).forEach(def => {
    Object.entries(def.cambiables).forEach(([k, v]) => { if (typeof v === 'string') def.cambiables[k] = PAPELES_ANDALUCES[v]; });
  });
  const ANDALUZAS = Object.keys(MODELOS).filter(k => MODELOS[k].familia === 'andaluza');
  const BASICOS = Object.keys(MODELOS).filter(k => !MODELOS[k].familia);

  const PIEZAS = ['fuente', 'banco', 'barril', 'lenera', 'tocon', 'farol', 'jardinera', 'jardinera_arbol', 'valla', 'muro_patio', 'pino'];

  // Azar estable por posición
  function hash01(a, b) {
    let h = Math.imul(Math.round(a * 13) | 0, 374761393) ^ Math.imul(Math.round(b * 17) | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  }

  let cargador = null;
  async function gltf(url) {
    if (!cargador) {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      cargador = new GLTFLoader();
    }
    return cargador.loadAsync(rutaMundos(url));
  }

  // Prototipo: lista de { geometria, material, nombre } en coordenadas del modelo (todas las mallas aplanadas)
  function aplanar(THREE, escena, rehacerNormales) {
    const out = [];
    escena.updateMatrixWorld(true);
    escena.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (rehacerNormales || !g.attributes.normal) {
        g.computeVertexNormals();
        if (o.material) o.material.flatShading = false;
      }
      if (o.material && o.material.isMeshStandardMaterial) {
        const m = o.material;
        if (m.metalness > 0.15) m.metalness = 0.08;
        m.roughness = Math.min(0.78, Math.max(0.42, m.roughness || 0.68));
        m.envMapIntensity = 1.25;
        if (m.color && (m.color.r + m.color.g + m.color.b) < 1.2) {
          m.color.setRGB(Math.min(1, m.color.r * 1.35 + 0.04), Math.min(1, m.color.g * 1.35 + 0.035), Math.min(1, m.color.b * 1.35 + 0.03));
        }
      }
      g.userData.casasGLB = true;   // compartida entre pueblos: el pueblo no la libera al reconstruirse
      g.computeBoundingSphere();
      out.push({ geometria: g, material: o.material, nombre: (o.material && o.material.name) || '' });
    });
    return out;
  }

  // Copia en espejo (x → −x) de un prototipo: se invierte el orden de los triángulos para que sigan mirando fuera
  function espejar(THREE, lista) {
    return lista.map(p => {
      const g = p.geometria.clone();
      g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
      if (g.index) {
        const a = g.index.array;
        for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
        g.index.needsUpdate = true;
      } else {
        for (const at of Object.values(g.attributes)) {
          const k = at.itemSize, arr = at.array;
          for (let i = 0; i < at.count; i += 3) for (let c = 0; c < k; c++) { const t = arr[(i + 1) * k + c]; arr[(i + 1) * k + c] = arr[(i + 2) * k + c]; arr[(i + 2) * k + c] = t; }
          at.needsUpdate = true;
        }
      }
      g.userData.casasGLB = true; g.computeBoundingSphere();
      return { geometria: g, material: p.material, nombre: p.nombre };
    });
  }

  const protos = {};
  const promesas = {};
  // Carga los modelos pedidos (por defecto los de siempre: entramado y cabaña)
  function cargar(THREE, base = BASE, claves = BASICOS) {
    return Promise.all(claves.filter(c => MODELOS[c]).map(clave => {
      if (!promesas[clave]) {
        promesas[clave] = Promise.all([gltf(base + clave + '.glb'), gltf(base + clave + '_lejos.glb')]).then(([cerca, lejos]) => {
          const p = { cerca: aplanar(THREE, cerca.scene, false), lejos: aplanar(THREE, lejos.scene, true) };
          if (MODELOS[clave].espejo) { p.cercaEspejo = espejar(THREE, p.cerca); p.lejosEspejo = espejar(THREE, p.lejos); }
          protos[clave] = p;
        }).catch(err => { delete promesas[clave]; throw err; });
      }
      return promesas[clave];
    })).then(() => protos);
  }

  const texCache = new Map();
  const pendientes = new Map();   // foto aún cargando → texturas que la comparten y deben subirse al llegar
  function textura(THREE, grupo, id) {
    const clave = grupo + '/' + id;
    if (!texCache.has(clave)) {
      pendientes.set(clave, []);
      const t = new THREE.TextureLoader().load(rutaMundos('assets/texturas/' + clave + '.jpg'), () => {
        (pendientes.get(clave) || []).forEach(d => { d.needsUpdate = true; });
        pendientes.delete(clave);
      });
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.flipY = false;   // mismo sentido de UV que las texturas de glTF
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      texCache.set(clave, t);
    }
    return texCache.get(clave);
  }

  // Material de una variante: copia del original con la textura cambiada (misma transformación de UV)
  const matCache = new Map();
  function materialVariante(THREE, mat, cambio, claveVar) {
    if (!cambio) return mat;
    const clave = mat.uuid + '|' + claveVar;
    if (matCache.has(clave)) return matCache.get(clave);
    const m = mat.clone();
    if (cambio.soloTinte && cambio.encalado) {
      // Encalado de color: tiñe solo lo claro y poco saturado (la cal de las paredes), no tejas, madera ni rejas
      const ti = cambio.tinte || [1, 1, 1];
      const u = { uTinteCal: { value: new THREE.Color(ti[0], ti[1], ti[2]) } };
      m.onBeforeCompile = sh => {
        sh.uniforms.uTinteCal = u.uTinteCal;
        sh.fragmentShader = 'uniform vec3 uTinteCal;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          {
            vec3 cc = diffuseColor.rgb;
            float l = dot(cc, vec3(0.299, 0.587, 0.114));
            float sat = max(cc.r, max(cc.g, cc.b)) - min(cc.r, min(cc.g, cc.b));
            float cal = smoothstep(0.22, 0.5, l) * (1.0 - smoothstep(0.06, 0.18, sat));
            diffuseColor.rgb = mix(cc, cc * uTinteCal, cal);
          }`);
      };
      m.customProgramCacheKey = () => 'encalado';
      matCache.set(clave, m);
      return m;
    }
    if (cambio.soloTinte) {
      const ti = cambio.tinte || [1, 1, 1];
      if (cambio.absoluto) m.color.setRGB(ti[0], ti[1], ti[2]);
      else m.color.setRGB(Math.min(1, m.color.r * ti[0]), Math.min(1, m.color.g * ti[1]), Math.min(1, m.color.b * ti[2]));
      if (m.map) m.color.setRGB(Math.min(2, ti[0]), Math.min(2, ti[1]), Math.min(2, ti[2])); // con foto: el tinte va sobre la foto
      matCache.set(clave, m);
      return m;
    }
    const base = textura(THREE, cambio.grupo, cambio.id);
    // Sin clone(): clonar marca la textura para subir antes de que llegue la foto
    const t = new THREE.Texture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    if (cambio.canal) {
      t.channel = cambio.canal;            // UV propias para la textura nueva (p. ej. el tejado pintado del atlas)
      t.repeat.set(cambio.repetir || 1, cambio.repetir || 1);
    } else if (mat.map) {
      t.offset.copy(mat.map.offset); t.repeat.copy(mat.map.repeat).multiplyScalar(cambio.repetir || 1);
      t.rotation = mat.map.rotation; t.center.copy(mat.map.center);
    }
    t.source = base.source;   // comparte la foto: se sube a la GPU cuando termina de cargar
    const clave2 = cambio.grupo + '/' + cambio.id;
    if (pendientes.has(clave2)) pendientes.get(clave2).push(t); else t.needsUpdate = true;
    m.map = t;
    // Las fotos ya traen su color: sin el oscurecido que llevaba la textura original
    const ti = cambio.tinte || [1, 1, 1];
    m.color.setRGB(Math.min(1, ti[0] * 1.08), Math.min(1, ti[1] * 1.08), Math.min(1, ti[2] * 1.08));
    if (m.isMeshStandardMaterial) {
      if (m.metalness > 0.15) m.metalness = 0.08;
      m.roughness = Math.min(0.78, Math.max(0.42, m.roughness || 0.68));
      m.envMapIntensity = 1.25;
    }
    matCache.set(clave, m);
    return m;
  }

  function barajar(arr, r) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  // Variantes de un modelo: baraja cada ranura (tejado, madera, piedra, fachada) sin repetir las mismas 2 texturas
  function variantes(clave, cuantas, semilla) {
    const def = MODELOS[clave], r = rng(semilla + clave.length * 977);
    const barajas = {};
    Object.entries(def.cambiables).forEach(([papel, c]) => {
      if (c.igualA) return;
      if (c.soloTinte && Array.isArray(c.tintes)) barajas[papel] = barajar(c.tintes, r);
      else if (Array.isArray(c.opciones)) barajas[papel] = barajar(c.opciones, r);
    });
    const lista = [{ id: 'original', cambios: {} }];
    for (let v = 1; v < cuantas; v++) {
      const cambios = {};
      Object.entries(def.cambiables).forEach(([papel, c]) => {
        if (c.igualA) return;
        const b = barajas[papel];
        if (!b || !b.length) return;
        if (c.soloTinte) {
          cambios[papel] = { soloTinte: true, encalado: !!c.encalado, absoluto: !!c.absoluto, tinte: b[(v - 1) % b.length] };
        } else {
          cambios[papel] = { grupo: c.grupo, id: b[(v - 1) % b.length], repetir: c.repetir, canal: c.canal, tinte: c.tinte };
        }
      });
      Object.entries(def.cambiables).forEach(([papel, c]) => {
        if (c.igualA && cambios[c.igualA]) cambios[papel] = Object.assign({}, cambios[c.igualA], { canal: c.canal }, c.tinte ? { tinte: c.tinte } : {});
      });
      lista.push({
        id: Object.values(cambios).map(c => c.soloTinte ? ('f' + Math.round(c.tinte[0] * 100) + Math.round(c.tinte[1] * 100)) : (c.grupo[0] + c.id)).join('-'),
        cambios
      });
    }
    return lista;
  }

  /**
   * Construye las casas. casas: [{ x, y, z, rot, modelo?, semilla? }] (coordenadas del grupo donde se añade).
   * opts: { ancho, fondo } huella del solar (la casa se escala para caber), variantes (por modelo, 10 por defecto),
   *       semilla, distanciaLejos (m, 70 por defecto), modelos (lista de modelos a repartir), casaVar ('alta'|'libre'|'alineada').
   * Devuelve { grupo, actualizar(posCamaraLocal), casas } — llamar a actualizar para el cambio cerca/lejos.
   */
  function construir(THREE, casas, opts = {}) {
    const grupo = new THREE.Group();
    grupo.name = 'CasasGLB';
    const modoVar = opts.casaVar || 'alta';
    const nVar = Math.max(1, opts.variantes || (modoVar === 'libre' ? 12 : 10));
    const modelos = (opts.modelos || BASICOS).filter(m => protos[m]);
    if (!modelos.length) return { grupo, actualizar() {}, casas: [] };
    const dLejos = opts.distanciaLejos || 70;
    const lotes = [];   // { proto, mallasCerca, mallasLejos, casas: [{ matriz, x, z, lejos }] }
    const porLote = new Map();
    const colocadas = casas.map(c => {
      const h = hash01(c.x, c.z), h2 = hash01(c.z + 3.1, c.x - 7.7), h3 = hash01(c.x * 0.7 + 11, c.z * 1.3);
      const h4 = hash01(c.z * 1.7 + 2, c.x + 5), h5 = hash01(c.x * 2.3 - 4, c.z * 0.9 + 9);
      const modelo = c.modelo && protos[c.modelo] ? c.modelo : modelos[Math.floor(h * modelos.length) % modelos.length];
      const variante = Math.floor(h2 * nVar);
      // Tamaño y altura variados dentro de la huella del solar
      const [hw, hd] = MODELOS[modelo].huella;
      const base = Math.min((opts.ancho || hw) / hw, (opts.fondo || hd) / hd);
      let sx, sz, sy, giro;
      if (opts.adosadas) {
        const anchoObjetivo = c.anchoSlot || opts.ancho || hw;
        sx = anchoObjetivo / hw;
        sz = base * (0.94 + 0.12 * h4);
        sy = ((sx + sz) * 0.5) * (0.95 + 0.14 * h5);
        giro = c.rot || 0;
      } else if (modoVar === 'alineada') {
        sx = base * (0.90 + 0.18 * h3);
        sz = base * (0.90 + 0.18 * h4);
        sy = ((sx + sz) * 0.5) * (0.94 + 0.12 * h5);
        giro = (c.rot || 0) + (h5 - 0.5) * 2 * (3 * Math.PI / 180);
      } else if (modoVar === 'libre') {
        sx = base * (0.78 + 0.36 * h3);
        sz = base * (0.78 + 0.36 * h4);
        sy = ((sx + sz) * 0.5) * (0.84 + 0.34 * h5);
        const cuarto = Math.floor(h * 4) * (Math.PI * 0.5);
        giro = (c.rot || 0) + cuarto + (h5 - 0.5) * 2 * (16 * Math.PI / 180);
      } else {
        sx = base * (0.82 + 0.30 * h3);
        sz = base * (0.82 + 0.30 * h4);
        sy = ((sx + sz) * 0.5) * (0.88 + 0.26 * h5);
        giro = (c.rot || 0) + (h5 - 0.5) * 2 * (15 * Math.PI / 180);
      }
      const m = new THREE.Matrix4().compose(new THREE.Vector3(c.x, c.y, c.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), giro), new THREE.Vector3(sx, sy, sz));
      const espejo = !!MODELOS[modelo].espejo && hash01(c.x * 1.9 + 7, c.z * 0.37 - 2) < 0.5;
      const clave = modelo + '#' + variante + (espejo ? '#e' : '');
      if (!porLote.has(clave)) {
        const vars = variantes(modelo, nVar, opts.semilla || 1);
        porLote.set(clave, { modelo, espejo, variante: vars[variante % vars.length], casas: [] });
      }
      const info = { matriz: m, x: c.x, z: c.z, lejos: false, modelo, variante };
      porLote.get(clave).casas.push(info);
      return info;
    });

    porLote.forEach(lote => {
      const crear = (lista, sombra) => lista.map(p => {
        const cambio = lote.variante.cambios[p.nombre];
        const mat = materialVariante(THREE, p.material, cambio, lote.variante.id);
        const im = new THREE.InstancedMesh(p.geometria, mat, lote.casas.length);
        im.castShadow = sombra; im.receiveShadow = true;
        im.count = 0;
        grupo.add(im);
        return im;
      });
      const pr = protos[lote.modelo];
      lote.cerca = crear(lote.espejo ? pr.cercaEspejo : pr.cerca, true);
      lote.lejos = crear(lote.espejo ? pr.lejosEspejo : pr.lejos, false);
      lotes.push(lote);
    });

    // Reparte las casas de cada lote entre la versión de cerca y la de lejos
    function repartir() {
      lotes.forEach(lote => {
        let nc = 0, nl = 0;
        lote.casas.forEach(c => {
          if (c.lejos) { lote.lejos.forEach(im => im.setMatrixAt(nl, c.matriz)); nl++; }
          else { lote.cerca.forEach(im => im.setMatrixAt(nc, c.matriz)); nc++; }
        });
        const fijar = (lista, n) => lista.forEach(im => {
          im.count = n; im.visible = n > 0;
          im.instanceMatrix.needsUpdate = true;
          if (n > 0) im.computeBoundingSphere();
        });
        fijar(lote.cerca, nc); fijar(lote.lejos, nl);
      });
    }
    repartir();

    // posCam en coordenadas del grupo; con 10 m de margen para que no parpadee en el límite
    function actualizar(posCam) {
      if (!posCam) return;
      let cambio = false;
      colocadas.forEach(c => {
        const d = Math.hypot(c.x - posCam.x, c.z - posCam.z);
        const lejos = c.lejos ? d > dLejos - 10 : d > dLejos + 10;
        if (lejos !== c.lejos) { c.lejos = lejos; cambio = true; }
      });
      if (cambio) repartir();
    }

    return { grupo, actualizar, casas: colocadas, lotes };
  }

  // Piezas sueltas: cada una se carga una vez y se instancia. piezas: [{ nombre, x, y, z, rot, escala }]
  const protosPieza = {};
  async function cargarPieza(THREE, nombre, base = BASE) {
    if (!protosPieza[nombre]) protosPieza[nombre] = gltf(base + 'piezas/' + nombre + '.glb').then(g => aplanar(THREE, g.scene, false));
    return protosPieza[nombre];
  }
  async function construirPiezas(THREE, piezas, base = BASE) {
    const grupo = new THREE.Group();
    grupo.name = 'PiezasGLB';
    const porNombre = new Map();
    piezas.forEach(p => { if (!porNombre.has(p.nombre)) porNombre.set(p.nombre, []); porNombre.get(p.nombre).push(p); });
    await Promise.all([...porNombre.entries()].map(async ([nombre, lista]) => {
      const proto = await cargarPieza(THREE, nombre, base);
      proto.forEach(pr => {
        const im = new THREE.InstancedMesh(pr.geometria, pr.material, lista.length);
        lista.forEach((p, i) => {
          const s = p.escala || 1;
          im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot || 0), new THREE.Vector3(s, s, s)));
        });
        im.castShadow = true; im.receiveShadow = true;
        im.computeBoundingSphere();
        grupo.add(im);
      });
    }));
    return grupo;
  }

  const CasasGLBLib = { BASE, TEXTURAS, MODELOS, ANDALUZAS, BASICOS, PIEZAS, cargar, construir, cargarPieza, construirPiezas, variantes, textura, hash01 };
  if (typeof module !== 'undefined' && module.exports) module.exports = CasasGLBLib;
  if (root) root.CasasGLBLib = CasasGLBLib;
})(typeof window !== 'undefined' ? window : globalThis);
