// Núcleo de los escenarios, sin interfaz ni three.js: funciona en el navegador (window.Escenario) y en Node (require).
// Un escenario es un lienzo: terreno por mapa de alturas, materiales pintados, agua, caminos (curvas) y
// elementos colocados (formas básicas, naturaleza, marcas de juego, modelos .glb, pueblos, zonas, mazmorras…).
// Unidades en metros. El terreno está centrado en el origen: x y z van de -tam/2 a tam/2.
(function (raiz) {
  'use strict';

  const FORMATO = 'escenario-3d';
  const VERSION = 1;
  const RPG_BASE = 'https://narcimarquez-eng.github.io/Creador-de-mundos-Rpg/';
  const FOTORREALISMO_DEFECTO = Object.freeze({
    ibl: true, pbr: true, geometria: true, atmosfera: true, post: true,
    csm: true, bloom: true, ssao: false,
    perfil: 'equilibrado', packPbr: 'auto', autoFps: false
  });
  function normalizarFotorrealismo(cfg) {
    if (typeof cfg === 'boolean') {
      return {
        ibl: cfg, pbr: cfg, geometria: cfg, atmosfera: cfg, post: cfg,
        csm: cfg, bloom: cfg, ssao: false,
        perfil: 'equilibrado', packPbr: 'auto', autoFps: false
      };
    }
    const s = cfg && typeof cfg === 'object' ? cfg : {};
    const perfil = ['movil', 'equilibrado', 'cinematografico'].includes(s.perfil) ? s.perfil : 'equilibrado';
    const packPbr = typeof s.packPbr === 'string' && s.packPbr ? s.packPbr : 'auto';
    return {
      ibl: s.ibl !== false, pbr: s.pbr !== false, geometria: s.geometria !== false, atmosfera: s.atmosfera !== false, post: s.post !== false,
      csm: s.csm !== false, bloom: s.bloom !== false, ssao: !!s.ssao,
      perfil, packPbr, autoFps: !!s.autoFps
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Utilidades: azar determinista, ruido, codificación
  // ---------------------------------------------------------------------------
  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function crearAzar(semilla) {
    const r = mulberry32(semilla);
    return {
      next: r,
      range: (a, b) => a + (b - a) * r(),
      int: (a, b) => Math.floor(a + (b - a + 1) * r()),
      pick: arr => arr[Math.floor(r() * arr.length)],
      chance: p => r() < p
    };
  }
  function hashTexto(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const suave = t => t * t * (3 - 2 * t);

  // Ruido de Perlin 2D con semilla
  function crearRuido(semilla) {
    const rng = mulberry32(semilla);
    const perm = new Uint8Array(256);
    for (let i = 0; i < 256; i++) perm[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    function grad(h, x, y) { const g = h & 7; return GX[g] * x + GY[g] * y; }
    function ruido(x, y) {
      const X = Math.floor(x), Y = Math.floor(y);
      const xf = x - X, yf = y - Y;
      const xi = X & 255, yi = Y & 255;
      const u = fade(xf), v = fade(yf);
      const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
      const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
      const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
      return lerp(x1, x2, v) * 1.414; // ~[-1, 1]
    }
    function fbm(x, y, oct, lac, gan) {
      let a = 1, f = 1, s = 0, n = 0;
      for (let o = 0; o < oct; o++) { s += a * ruido(x * f, y * f); n += a; a *= (gan || 0.5); f *= (lac || 2); }
      return s / n;
    }
    function crestas(x, y, oct) {
      let a = 1, f = 1, s = 0, n = 0, peso = 1;
      for (let o = 0; o < oct; o++) {
        let v = 1 - Math.abs(ruido(x * f, y * f));
        v *= v; v *= peso; peso = clamp(v * 2, 0, 1);
        s += a * v; n += a; a *= 0.5; f *= 2.05;
      }
      return s / n; // [0, 1]
    }
    return { ruido, fbm, crestas };
  }

  function bytesABase64(bytes) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    let s = '';
    const trozo = 0x8000;
    for (let i = 0; i < bytes.length; i += trozo) s += String.fromCharCode.apply(null, bytes.subarray(i, i + trozo));
    return btoa(s);
  }
  function base64ABytes(b64) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') { const b = Buffer.from(b64, 'base64'); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice(); }
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const f32ABase64 = a => bytesABase64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  const base64AF32 = b => { const u = base64ABytes(b); return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4).slice(); };

  // ---------------------------------------------------------------------------
  // 2. Materiales del suelo y biomas
  // ---------------------------------------------------------------------------
  // id 0 = automático (según altura, pendiente y bioma)
  const MATERIALES = [
    { id: 0, nombre: 'Automático', color: '#888888' },
    { id: 1, nombre: 'Hierba', color: '#5b8a39' },
    { id: 2, nombre: 'Hierba seca', color: '#9c9a52' },
    { id: 3, nombre: 'Tierra', color: '#7b5b3b' },
    { id: 4, nombre: 'Roca', color: '#7c7873' },
    { id: 5, nombre: 'Arena', color: '#d9c58d' },
    { id: 6, nombre: 'Nieve', color: '#eef2f6' },
    { id: 7, nombre: 'Asfalto', color: '#4a4b4f' },
    { id: 8, nombre: 'Barro', color: '#4f3c2b' },
    { id: 9, nombre: 'Grava', color: '#9d958b' },
    { id: 10, nombre: 'Musgo', color: '#3d5c2b' },
    { id: 11, nombre: 'Ceniza', color: '#34302e' },
    { id: 12, nombre: 'Hielo', color: '#b9d9ea' },
    { id: 13, nombre: 'Baldosa', color: '#b3a48e' },
    // Rocas con foto real (assets/rocas/, las mismas que las rocas 3D): paredes, riscos y cumbres
    { id: 14, nombre: 'Granito', color: '#8a8580', piedra: 'granito' },
    { id: 15, nombre: 'Caliza gris', color: '#a3a19c', piedra: 'gris' },
    { id: 16, nombre: 'Roca con musgo', color: '#6e7357', piedra: 'musgo' },
    { id: 17, nombre: 'Roca en estratos', color: '#9a8a76', piedra: 'estratos' },
    { id: 18, nombre: 'Arenisca ocre', color: '#b48a5e', piedra: 'ocre' },
    { id: 19, nombre: 'Pizarra oscura', color: '#4d4c4f', piedra: 'oscura' }
  ];
  // Roca de las paredes, riscos y laderas de roca: material de una piedra
  const MATERIAL_PIEDRA = { granito: 14, gris: 15, musgo: 16, estratos: 17, ocre: 18, oscura: 19 };
  const ROCAS_PARED = [['auto', 'Según el bioma'], ['mezcla', 'Mezcla de dos (según el bioma)'], ['granito', 'Granito con líquenes'], ['gris', 'Caliza gris'],
    ['musgo', 'Roca con musgo'], ['estratos', 'Roca en estratos'], ['ocre', 'Arenisca ocre'], ['oscura', 'Pizarra oscura'], ['roca', 'Roca genérica (la de antes)']];
  const BIOMAS = {
    templado: { nombre: 'Templado', rocas: ['granito', 'gris'],  bajo: 5, medio: 1, alto: 4, cima: 6, empinado: 4, agua: '#2f6f8f' },
    desierto: { nombre: 'Desierto', rocas: ['ocre', 'estratos'],  bajo: 5, medio: 5, alto: 2, cima: 4, empinado: 4, agua: '#2b8a8f', tintePared: [1.22, 0.86, 0.64] },
    tropical: { nombre: 'Tropical', rocas: ['musgo', 'oscura'],  bajo: 5, medio: 1, alto: 10, cima: 4, empinado: 4, agua: '#1f9fa8', tintePared: [1.05, 0.92, 0.82] },
    nevado: { nombre: 'Nevado', rocas: ['gris', 'granito'],  bajo: 9, medio: 6, alto: 6, cima: 12, empinado: 4, agua: '#3d6f86' },
    volcanico: { nombre: 'Volcánico', rocas: ['oscura', 'gris'],  bajo: 11, medio: 11, alto: 4, cima: 11, empinado: 4, agua: '#4a5a62', tintePared: [0.8, 0.74, 0.7] },
    otono: { nombre: 'Otoñal', rocas: ['estratos', 'musgo'],  bajo: 3, medio: 2, alto: 4, cima: 6, empinado: 4, agua: '#356b7d' }
  };

  // ---------------------------------------------------------------------------
  // 3. Tipos de elemento (registro ampliable)
  // ---------------------------------------------------------------------------
  // Cada tipo: id, nombre, icono, grupo, forma ('punto' o 'area'), props por defecto y campos que se editan en el panel.
  // Campo: { k: 'ruta.de.la.prop', n: 'Nombre', t: 'num'|'rango'|'color'|'bool'|'texto'|'sel'|'glb'|'modelo', min, max, paso, op: [[valor, texto]] }
  const TIPOS = {};
  const GRUPOS = [
    { id: 'basicos', nombre: 'Formas básicas' },
    { id: 'naturaleza', nombre: 'Naturaleza' },
    { id: 'juego', nombre: 'Marcas de juego' },
    { id: 'modelos', nombre: 'Modelos GLB' },
    { id: 'puentes', nombre: 'Puentes' },
    { id: 'rpg', nombre: 'RPG (pueblos, zonas, mazmorras)' }
  ];
  function registrarTipo(def) {
    if (!def || !def.id) throw new Error('Tipo sin id');
    TIPOS[def.id] = Object.assign({ forma: 'punto', grupo: 'basicos', props: {}, campos: [], icono: '•' }, def);
    return TIPOS[def.id];
  }
  const COLOR = (k, n) => ({ k, n: n || 'Color', t: 'color' });
  const NUM = (k, n, min, max, paso) => ({ k, n, t: 'num', min, max, paso: paso || 0.5 });
  // Foto de la biblioteca del Creador de Pueblos (assets/texturas: 'madera/t01', 'piedra/t03'…); '' = solo color
  const TEX = { k: 'textura', n: 'Textura', t: 'textura' };

  registrarTipo({ id: 'caja', nombre: 'Caja', icono: '📦', grupo: 'basicos', props: { ancho: 4, alto: 4, fondo: 4, color: '#ffffff', textura: 'madera/t01' },
    campos: [NUM('ancho', 'Ancho', 0.1, 500), NUM('alto', 'Alto', 0.1, 500), NUM('fondo', 'Fondo', 0.1, 500), TEX, COLOR('color', 'Color (tiñe la textura)')] });
  registrarTipo({ id: 'plataforma', nombre: 'Plataforma', icono: '▬', grupo: 'basicos', props: { ancho: 8, grosor: 1, fondo: 8, color: '#8c7a6b', borde: '#5fa04a' },
    campos: [NUM('ancho', 'Ancho', 0.5, 500), NUM('fondo', 'Fondo', 0.5, 500), NUM('grosor', 'Grosor', 0.1, 50, 0.1),
      { k: 'estilo', n: 'Estilo', t: 'sel', op: [['color', 'Caja de colores'], ['islote', 'Islote de roca con césped'], ['piedra', 'Piedra plana'], ['madera', 'Tablones de madera']] },
      { k: 'piedra', n: 'Piedra (islote y piedra)', t: 'sel', op: [['granito', 'Granito con líquenes'], ['gris', 'Caliza gris'], ['musgo', 'Con musgo'], ['estratos', 'En estratos'], ['ocre', 'Arenisca ocre'], ['oscura', 'Pizarra oscura']] },
      TEX, COLOR('color', 'Color'), COLOR('borde', 'Color de arriba')] });
  registrarTipo({ id: 'rampa', nombre: 'Rampa', icono: '◢', grupo: 'basicos', props: { ancho: 8, alto: 3, largo: 12, color: '#9a8f80' },
    campos: [NUM('ancho', 'Ancho', 0.5, 200), NUM('alto', 'Alto', 0.1, 100), NUM('largo', 'Largo', 0.5, 300), TEX, COLOR('color')] });
  registrarTipo({ id: 'cilindro', nombre: 'Cilindro', icono: '⬭', grupo: 'basicos', props: { radio: 2, alto: 6, color: '#a0a4a8' },
    campos: [NUM('radio', 'Radio', 0.1, 200), NUM('alto', 'Alto', 0.1, 500), TEX, COLOR('color')] });
  registrarTipo({ id: 'esfera', nombre: 'Esfera', icono: '⚪', grupo: 'basicos', props: { radio: 3, color: '#c9b37a' },
    campos: [NUM('radio', 'Radio', 0.1, 200), COLOR('color')] });
  registrarTipo({ id: 'muro', nombre: 'Muro', icono: '🧱', grupo: 'basicos', props: { largo: 20, alto: 4, grosor: 1.2, color: '#ffffff', textura: 'piedra/t01' },
    campos: [NUM('largo', 'Largo', 0.5, 500), NUM('alto', 'Alto', 0.1, 100), NUM('grosor', 'Grosor', 0.1, 20, 0.1), TEX, COLOR('color', 'Color (tiñe la textura)')] });

  // Árboles con modelo .glb (glb/arboles/, preparados con tools/preparar-arboles.mjs). alto: altura del modelo en m.
  // sencillo: especie dibujada por código que los sustituye si se desactivan los árboles realistas.
  const ARBOLES_GLB = {
    liquidambar: { nombre: 'Liquidámbar', archivo: 'glb/arboles/liquidambar.glb', alto: 17.7, sencillo: 'roble' },
    pinsapo: { nombre: 'Pinsapo', archivo: 'glb/arboles/pinsapo.glb', alto: 19.3, sencillo: 'abeto' },
    pino_pinonero: { nombre: 'Pino piñonero', archivo: 'glb/arboles/pino_pinonero.glb', alto: 13.7, sencillo: 'pino' },
    palmera_datilera: { nombre: 'Palmera datilera', archivo: 'glb/arboles/palmera_datilera.glb', alto: 13.6, sencillo: 'palmera' }
  };
  function registrarArbolGlb(id, def) { ARBOLES_GLB[id] = def; ESPECIES.splice(ESPECIES.length - 1, 0, [id, def.nombre + ' (modelo)']); }
  // Mezcla de especies de «mixto» según el bioma: realistas y, si están desactivadas, sencillas
  const MEZCLA_BIOMA = {
    templado: ['liquidambar', 'pinsapo', 'pino_pinonero'], desierto: ['palmera_datilera', 'cactus', 'seco'], tropical: ['palmera_datilera'],
    nevado: ['pinsapo', 'abeto'], volcanico: ['seco', 'pino_pinonero'], otono: ['liquidambar', 'abedul', 'seco']
  };
  const ESPECIES = Object.entries(ARBOLES_GLB).map(([k, v]) => [k, v.nombre + ' (modelo)'])
    .concat([['roble', 'Roble sencillo'], ['pino', 'Pino sencillo'], ['abeto', 'Abeto sencillo'], ['palmera', 'Palmera sencilla'], ['abedul', 'Abedul sencillo'], ['seco', 'Árbol seco'], ['cactus', 'Cactus'], ['mixto', 'Mezcla según el bioma']]);
  registrarTipo({ id: 'arbol', nombre: 'Árbol', icono: '🌳', grupo: 'naturaleza', props: { especie: 'liquidambar', alto: 0 },
    campos: [{ k: 'especie', n: 'Especie', t: 'sel', op: ESPECIES.filter(e => e[0] !== 'mixto') }, NUM('alto', 'Altura (m, 0 = la del modelo)', 0, 60)] });
  // Rocas: forma (js/rocas.js la hace por código) y foto de piedra (assets/rocas/). El color tiñe la foto (el gris la deja igual).
  const FORMAS_ROCA = [['variada', 'Variadas'], ['canto', 'Canto rodado'], ['losa', 'Losa'], ['bloque', 'Bloque fracturado'], ['aguja', 'Aguja'], ['partida', 'Roca partida']];
  const PIEDRAS = [['mezcla', 'Mezcla'], ['granito', 'Granito con líquenes'], ['gris', 'Caliza gris'], ['musgo', 'Con musgo'], ['estratos', 'En estratos'], ['ocre', 'Arenisca ocre'], ['oscura', 'Pizarra oscura']];
  registrarTipo({ id: 'roca', nombre: 'Roca', icono: '🪨', grupo: 'naturaleza', props: { tam: 3, color: '#7d7a74', forma: 'variada', piedra: 'mezcla' },
    campos: [NUM('tam', 'Tamaño', 0.2, 100), { k: 'forma', n: 'Forma', t: 'sel', op: FORMAS_ROCA }, { k: 'piedra', n: 'Piedra', t: 'sel', op: PIEDRAS }, COLOR('color', 'Tinte')] });
  registrarTipo({ id: 'bosque', nombre: 'Bosque (área)', icono: '🌲', grupo: 'naturaleza', forma: 'area', radioDefecto: 40,
    props: { radio: 40, especie: 'mixto', densidad: 6, tamano: 1, altoMin: 6, altoMax: 13, rocas: 0.15, holgura: 0, sotobosque: 'natural', densidadSoto: 0.6, semilla: 1 },
    campos: [NUM('radio', 'Radio', 5, 2000, 1), { k: 'especie', n: 'Especie', t: 'sel', op: ESPECIES }, NUM('densidad', 'Árboles cada 1000 m²', 0.2, 40, 0.2),
      NUM('tamano', 'Tamaño de los árboles con modelo (×)', 0.3, 3, 0.05),
      NUM('altoMin', 'Altura mínima (sencillos)', 1, 60), NUM('altoMax', 'Altura máxima (sencillos)', 1, 60), NUM('rocas', 'Rocas (proporción)', 0, 1, 0.05),
      NUM('holgura', 'Espacio libre junto a los caminos (m)', 0, 40, 0.5),
      // Sotobosque: lo que crece bajo los árboles (js/pradera.js). «Natural»: hierba de sombra, menos flores y una orla de hierba alta en el borde
      { k: 'sotobosque', n: 'Sotobosque', t: 'sel', op: [['natural', 'Natural (hierba de sombra y orla)'], ['hierba', 'Hierba'], ['hierbaAlta', 'Hierba alta'], ['flores', 'Flores'], ['prado', 'Como el prado de fuera'], ['nada', 'Suelo limpio']] },
      NUM('densidadSoto', 'Densidad del sotobosque', 0, 1, 0.05), NUM('semilla', 'Semilla', 1, 99999, 1)] });
  registrarTipo({ id: 'rocas', nombre: 'Pedregal (área)', icono: '⛰', grupo: 'naturaleza', forma: 'area', radioDefecto: 25,
    props: { radio: 25, cantidad: 30, tamMin: 0.6, tamMax: 4, color: '#7d7a74', forma: 'variada', piedra: 'mezcla', semilla: 1 },
    campos: [NUM('radio', 'Radio', 2, 1000, 1), NUM('cantidad', 'Cantidad', 1, 600, 1), NUM('tamMin', 'Tamaño mínimo', 0.1, 50, 0.1), NUM('tamMax', 'Tamaño máximo', 0.1, 80, 0.1),
      { k: 'forma', n: 'Formas', t: 'sel', op: FORMAS_ROCA }, { k: 'piedra', n: 'Piedra', t: 'sel', op: PIEDRAS }, COLOR('color', 'Tinte'), NUM('semilla', 'Semilla', 1, 99999, 1)] });
  registrarTipo({ id: 'riscos', nombre: 'Riscos (área)', icono: '🪨', grupo: 'naturaleza', forma: 'area', radioDefecto: 60,
    props: { radio: 60, cantidad: 12, altoMin: 6, altoMax: 22, piedra: 'auto', pendiente: true, semilla: 1 },
    campos: [NUM('radio', 'Radio', 5, 2000, 1), NUM('cantidad', 'Riscos', 1, 200, 1), NUM('altoMin', 'Altura mínima (m)', 1, 120, 0.5), NUM('altoMax', 'Altura máxima (m)', 1, 160, 0.5),
      { k: 'piedra', n: 'Piedra', t: 'sel', op: [['auto', 'La de las paredes del terreno']].concat(PIEDRAS.filter(q => q[0] !== 'mezcla')).concat([['mezcla', 'Mezcla']]) },
      { k: 'pendiente', n: 'En las laderas empinadas y cumbres', t: 'bool' }, NUM('semilla', 'Semilla', 1, 99999, 1)] });
  // Lámina de agua rectangular a una altura dada (pozas, ríos encajados en un cañón…): solo se ve donde el suelo queda por debajo
  registrarTipo({ id: 'agua', nombre: 'Lámina de agua', icono: '🌊', grupo: 'naturaleza', props: { ancho: 20, largo: 20, color: '#2f6f8f', corriente: 0 },
    campos: [NUM('ancho', 'Ancho', 1, 2000), NUM('largo', 'Largo', 1, 2000), COLOR('color', 'Color del agua'), NUM('corriente', 'Corriente (0 = quieta)', 0, 3, 0.1)] });
  registrarTipo({ id: 'lago', nombre: 'Lago (área)', icono: '💧', grupo: 'naturaleza', forma: 'area', radioDefecto: 30,
    props: { radio: 30, nivel: 0, color: '#2f6f8f', excavar: true, forma: 1 },
    campos: [NUM('radio', 'Radio', 3, 2000, 1), NUM('nivel', 'Altura del agua (sobre el suelo del centro)', -20, 20, 0.1), COLOR('color', 'Color del agua'),
      NUM('forma', 'Semilla de la forma de la orilla', 1, 99999, 1)] });

  // Puentes (.glb del Creador de Pueblos y del puerto de Riotinto/Odiel). Todos cruzan a lo largo de su eje X local.
  // vano: largo del modelo (m); calzada: ancho transitable; extremo / centro: altura del tablero en los extremos y en
  // el centro sobre su base; rampa: hace falta subir el camino hasta el tablero.
  const PUENTES = {
    romano: { nombre: 'Romano de dos arcos', archivo: 'glb/puente0.glb', vano: 16.07, calzada: 3.12, extremo: 3.63, centro: 4.1 },
    torreon: { nombre: 'Medieval con torreón', archivo: 'glb/puente1.glb', vano: 22, calzada: 2.72, extremo: 0.91, centro: 3.31 },
    madera: { nombre: 'Madera con arcos', archivo: 'glb/puente3.glb', vano: 11.49, calzada: 2.96, extremo: 1.18, centro: 2.0 },
    riotinto: { nombre: 'Muelle de Riotinto (Odiel)', archivo: 'glb/muelle_riotinto_odiel_juego_web.glb', vano: 16.2, calzada: 3.6, extremo: 2.26, centro: 2.26 },
    muelle: { nombre: 'Muelle recto de hierro', archivo: 'glb/muelle_recto_juego_web.glb', vano: 12.2, calzada: 3.6, extremo: 2.26, centro: 2.26 }
  };
  registrarTipo({ id: 'puente', nombre: 'Puente', icono: '🌉', grupo: 'puentes', props: { modelo: 'romano', largo: 0, ancho: 0, camino: '' },
    campos: [{ k: 'modelo', n: 'Modelo', t: 'sel', op: Object.entries(PUENTES).map(([k, v]) => [k, v.nombre]) },
      NUM('largo', 'Largo (m, 0 = el del modelo)', 0, 200, 0.5), NUM('ancho', 'Ancho de la calzada (m, 0 = el del modelo)', 0, 40, 0.5)] });

  // Casa sencilla de sólido exacto (paredes de foto y azotea plana o tejado a dos aguas): la usan los tejados del nivel
  // de plataformas, que el juego necesita para chocar. ancho: su X local; fondo: su Z local; alto: hasta el alero.
  // Con tejado 'dos_aguas', la cumbrera va a lo largo del ancho, a altoTejado m sobre el alero.
  registrarTipo({ id: 'casa', nombre: 'Casa (sólido)', icono: '🏠', grupo: 'basicos', props: { ancho: 6, fondo: 6, alto: 4, tejado: 'plano', altoTejado: 2, pared: 'piedra/t07', cubierta: 'tejados/t01' },
    campos: [NUM('ancho', 'Ancho', 1, 60, 0.1), NUM('fondo', 'Fondo', 1, 60, 0.1), NUM('alto', 'Alto (hasta el alero)', 0.5, 40, 0.1),
      { k: 'tejado', n: 'Tejado', t: 'sel', op: [['plano', 'Azotea plana'], ['dos_aguas', 'A dos aguas']] }, NUM('altoTejado', 'Alto del tejado (dos aguas)', 0.3, 12, 0.1)] });
  // Cascada: lámina de agua vertical de ancho × alto (de y a y + alto), que cae hacia su +z local, con espuma al pie
  registrarTipo({ id: 'cascada', nombre: 'Cascada', icono: '💦', grupo: 'naturaleza', props: { ancho: 4, alto: 8, color: '#2c6c7a' },
    campos: [NUM('ancho', 'Ancho', 0.5, 60, 0.1), NUM('alto', 'Alto', 0.5, 200, 0.1), COLOR('color', 'Color del agua')] });
  // ----- Elementos del juego de plataformas (los lee el juego tal cual; ver docs/FORMATO-ESCENARIO.md) -----
  // Trampolín: sólido elíptico de radio (o ancho × fondo) de la base a la base + alto; al pisarlo lanza hasta impulso m
  registrarTipo({ id: 'trampolin', nombre: 'Trampolín', icono: '🍄', grupo: 'juego', props: { radio: 1.4, alto: 0.6, impulso: 6, forma: 'seta' },
    campos: [NUM('radio', 'Radio', 0.3, 10, 0.1), NUM('alto', 'Alto', 0.1, 4, 0.1), NUM('impulso', 'Impulso (m que sube)', 1, 30, 0.1),
      { k: 'forma', n: 'Forma', t: 'sel', op: [['seta', 'Seta grande'], ['tronco', 'Tronco elástico']] }] });
  // Géiser: chorro de radio m que lanza hasta impulso m mientras está encendido: encendido si
  // ((t / periodo + fase) mod 1) · periodo < activo, con t en segundos desde el inicio de la partida
  registrarTipo({ id: 'geiser', nombre: 'Géiser', icono: '♨', grupo: 'juego', props: { radio: 1.4, impulso: 6, periodo: 4, activo: 2, fase: 0, agua: true },
    campos: [NUM('radio', 'Radio', 0.3, 10, 0.1), NUM('impulso', 'Impulso (m)', 1, 40, 0.1), NUM('periodo', 'Periodo (s)', 0.5, 60, 0.1),
      NUM('activo', 'Encendido (s por periodo)', 0.1, 60, 0.1), NUM('fase', 'Fase (0–1)', 0, 1, 0.01), { k: 'agua', n: 'De agua (si no, de vapor y lava)', t: 'bool' }] });
  // Zona donde se resbala: rectángulo girado rotY (ancho en X local, largo en Z local) o círculo (radio > 0)
  registrarTipo({ id: 'zona_deslizar', nombre: 'Zona resbaladiza', icono: '⛸', grupo: 'juego', props: { ancho: 8, largo: 30, radio: 0, superficie: 'hielo' },
    campos: [NUM('ancho', 'Ancho', 0.5, 200, 0.1), NUM('largo', 'Largo', 0.5, 400, 0.1), NUM('radio', 'Radio (0 = rectángulo)', 0, 200, 0.1),
      { k: 'superficie', n: 'Superficie', t: 'sel', op: [['hielo', 'Hielo'], ['arena', 'Arena'], ['barro', 'Barro'], ['hierba', 'Hierba']] }] });
  // Tirolina: poste de alto m en el elemento; el cable va de lo alto del poste a hasta {x, y, z} (siempre bajando)
  registrarTipo({ id: 'tirolina', nombre: 'Tirolina', icono: '🪝', grupo: 'juego', props: { alto: 4, hasta: { x: 0, y: 0, z: 0 } },
    campos: [NUM('alto', 'Alto del poste', 1, 30, 0.1), NUM('hasta.x', 'Llega a x', -10000, 10000, 0.1), NUM('hasta.y', 'Llega a y (altura)', -1000, 5000, 0.1), NUM('hasta.z', 'Llega a z', -10000, 10000, 0.1)] });
  // Viento: caja girada rotY (ancho × largo) o cilindro (radio > 0), de la base (alturaEn + y) a la base + alto; empuja en
  // direccion (unitaria) con fuerza m/s²
  registrarTipo({ id: 'viento', nombre: 'Viento', icono: '🌬', grupo: 'juego', props: { ancho: 8, largo: 20, radio: 0, alto: 10, direccion: [0, 1, 0], fuerza: 6 },
    campos: [NUM('ancho', 'Ancho', 0.5, 400, 0.1), NUM('largo', 'Largo', 0.5, 400, 0.1), NUM('radio', 'Radio (0 = caja)', 0, 200, 0.1), NUM('alto', 'Alto', 0.5, 200, 0.1), NUM('fuerza', 'Fuerza (m/s²)', 0, 60, 0.1)] });
  // Potenciador: al cogerlo da una habilidad durante duracion s
  registrarTipo({ id: 'potenciador', nombre: 'Potenciador', icono: '✨', grupo: 'juego', props: { tipo: 'velocidad', duracion: 15 },
    campos: [{ k: 'tipo', n: 'Tipo', t: 'sel', op: [['doble_salto', 'Doble salto (pluma)'], ['velocidad', 'Velocidad (botas)'], ['iman', 'Imán de monedas (brújula)'], ['planeador', 'Planeador (cometa)']] }, NUM('duracion', 'Duración (s)', 1, 600, 1)] });
  // Accesos a los tejados. Escalera de piedra adosada: como una rampa (ancho × largo, sube alto hacia +z local) con
  // peldaños. Escalera de mano: (x, z) al pie de la fachada; rotY: hacia donde mira (el lado desde el que se sube).
  // Andamio de madera: tablones de ancho × fondo a las alturas de niveles (m sobre el suelo), que se atraviesan desde abajo.
  registrarTipo({ id: 'escalera', nombre: 'Escalera de piedra', icono: '🪜', grupo: 'basicos', props: { ancho: 1.8, alto: 4, largo: 5.4, textura: 'piedra/t05' },
    campos: [NUM('ancho', 'Ancho', 0.5, 20, 0.1), NUM('alto', 'Alto', 0.3, 30, 0.1), NUM('largo', 'Largo', 0.5, 60, 0.1)] });
  registrarTipo({ id: 'escalera_mano', nombre: 'Escalera de mano', icono: '🪜', grupo: 'basicos', props: { ancho: 0.6, alto: 5 },
    campos: [NUM('ancho', 'Ancho', 0.3, 3, 0.05), NUM('alto', 'Alto', 0.5, 20, 0.1)] });
  // Entrada apilada a una casa (mundo pequeño): piezas que suben como peldaños (cajas, barriles, pacas, un carro con su toldo,
  // un porche, un pozo con tejadillo, un balcón…). props.piezas: [{ x, z (centro en el mundo), ancho, fondo (ejes del
  // elemento, girado rotY), alto (de la calle a lo alto de la pieza), aspecto }]
  registrarTipo({ id: 'apilado', nombre: 'Entrada apilada', icono: '📦', grupo: 'juego', props: { medio: 'cajas', piezas: [] }, campos: [] });
  registrarTipo({ id: 'andamio', nombre: 'Andamio', icono: '🏗', grupo: 'basicos', props: { ancho: 2.6, fondo: 1.6, niveles: [1.4, 2.8], grosor: 0.12 },
    campos: [NUM('ancho', 'Ancho', 0.5, 20, 0.1), NUM('fondo', 'Fondo', 0.5, 10, 0.1), NUM('grosor', 'Grosor de los tablones', 0.05, 1, 0.01)] });
  // Solar reservado (props.huella): el pueblo no pone allí casas, calles ni árboles. No se dibuja.
  registrarTipo({ id: 'solar', nombre: 'Solar reservado', icono: '▭', grupo: 'rpg', props: { huella: [10, 10] }, campos: [] });
  // Adorno (solo se ve; no es sólido): valla de madera, murete, ruina, carro, pozo, farol, tendedero, banderines, seta,
  // tronco caído, hito de piedras, cantos, huesos, fumarola (piedra volcánica que humea) o cactus. largo: para los que van
  // en línea (valla, murete, ruina, tendedero, banderines, tronco), a lo largo de su X local. detalle: 1 siempre, 2 solo
  // con calidad media o alta (en el móvil no se dibuja).
  const ADORNOS = [['valla', 'Valla de madera'], ['murete', 'Murete de piedra'], ['ruina', 'Ruina'], ['carro', 'Carro'], ['pozo', 'Pozo'], ['farol', 'Farol'],
    ['tendedero', 'Tendedero'], ['banderines', 'Banderines'], ['seta', 'Setas'], ['tronco', 'Tronco caído'], ['hito', 'Hito de piedras'], ['cantos', 'Cantos'],
    ['huesos', 'Huesos'], ['fumarola', 'Fumarola'], ['cactus', 'Cactus']];
  registrarTipo({ id: 'adorno', nombre: 'Adorno', icono: '🪵', grupo: 'naturaleza', props: { tipo: 'tronco', largo: 4, detalle: 1, semilla: 1 },
    campos: [{ k: 'tipo', n: 'Tipo', t: 'sel', op: ADORNOS }, NUM('largo', 'Largo', 0.5, 40, 0.1), NUM('detalle', 'Detalle (2 = no en el móvil)', 1, 2, 1)] });
  // Peligro del mundo pequeño (solo se dibuja; el juego hace la física con estadoPeligro): clase rodante, pinchos,
  // patrulla, pendulo o llamarada, con su aspecto según el bioma. Ver docs/FORMATO-ESCENARIO.md
  registrarTipo({ id: 'peligro', nombre: 'Peligro', icono: '⚠', grupo: 'juego', props: { clase: 'pinchos', aspecto: 'madera', ancho: 2, fondo: 1, alto: 0.6, radio: 0.6 },
    campos: [{ k: 'clase', n: 'Clase', t: 'sel', op: [['rodante', 'Rodante'], ['pinchos', 'Pinchos'], ['patrulla', 'Patrulla'], ['pendulo', 'Péndulo'], ['llamarada', 'Llamarada']] },
      NUM('ancho', 'Ancho', 0.2, 10, 0.1), NUM('fondo', 'Fondo', 0.2, 10, 0.1), NUM('radio', 'Radio', 0.1, 3, 0.05)] });
  registrarTipo({ id: 'gema', nombre: 'Gema', icono: '💎', grupo: 'juego', props: { orden: 1, color: '#3fb6c8', tam: 0.8 },
    campos: [NUM('orden', 'Orden', 1, 99, 1), COLOR('color'), NUM('tam', 'Tamaño', 0.2, 5, 0.1)] });
  registrarTipo({ id: 'inicio', nombre: 'Punto de inicio', icono: '🚩', grupo: 'juego', props: { color: '#2ecc71' }, campos: [COLOR('color')] });
  registrarTipo({ id: 'meta', nombre: 'Meta', icono: '🏁', grupo: 'juego', props: { ancho: 14, alto: 6 }, campos: [NUM('ancho', 'Ancho', 2, 80), NUM('alto', 'Alto', 2, 30)] });
  registrarTipo({ id: 'checkpoint', nombre: 'Punto de control', icono: '⛳', grupo: 'juego', props: { orden: 1, ancho: 12, alto: 5, color: '#3498db' },
    campos: [NUM('orden', 'Orden', 1, 999, 1), NUM('ancho', 'Ancho', 2, 80), NUM('alto', 'Alto', 2, 30), COLOR('color')] });
  registrarTipo({ id: 'moneda', nombre: 'Coleccionable', icono: '🪙', grupo: 'juego', props: { color: '#f1c40f', tam: 1 }, campos: [COLOR('color'), NUM('tam', 'Tamaño', 0.2, 10, 0.1)] });
  registrarTipo({ id: 'luz', nombre: 'Luz', icono: '💡', grupo: 'juego', props: { color: '#ffd38a', intensidad: 40, alcance: 30 },
    campos: [COLOR('color'), NUM('intensidad', 'Intensidad', 0, 2000, 1), NUM('alcance', 'Alcance (m)', 1, 300, 1)] });
  registrarTipo({ id: 'cartel', nombre: 'Cartel', icono: '🪧', grupo: 'juego', props: { texto: 'Cartel', color: '#8b5a2b' }, campos: [{ k: 'texto', n: 'Texto', t: 'texto' }, COLOR('color')] });
  registrarTipo({ id: 'camara', nombre: 'Punto de vista', icono: '🎥', grupo: 'juego', props: { altura: 12, inclinacion: -20 },
    campos: [NUM('altura', 'Altura de la cámara', 0, 500, 0.5), NUM('inclinacion', 'Inclinación (°)', -89, 45, 1)] });
  registrarTipo({ id: 'trigger', nombre: 'Volumen Trigger', icono: '⚡', grupo: 'juego',
    props: { forma: 'caja', ancho: 12, alto: 6, fondo: 12, radio: 8, etiqueta: 'evento', accion: '', unaVez: false, color: '#3fa7d6' },
    campos: [
      { k: 'forma', n: 'Forma del volumen', t: 'sel', op: [['caja', 'Caja (ancho × alto × fondo)'], ['esfera', 'Esfera (radio)'], ['cilindro', 'Cilindro (radio × alto)']] },
      NUM('ancho', 'Ancho (caja)', 1, 500, 0.5),
      NUM('alto', 'Alto (caja / cilindro)', 1, 200, 0.5),
      NUM('fondo', 'Fondo (caja)', 1, 500, 0.5),
      NUM('radio', 'Radio (esfera / cilindro)', 1, 500, 0.5),
      { k: 'etiqueta', n: 'Etiqueta / categoría', t: 'sel', op: [['evento', 'Evento genérico'], ['combate', 'Zona de combate / oleada'], ['dialogo', 'Diálogo / cinemática'], ['clima', 'Cambio de clima'], ['musica', 'Cambio de música'], ['teletransporte', 'Teletransporte / portal'], ['checkpoint', 'Punto de guardado'], ['peligro', 'Zona de peligro']] },
      { k: 'accion', n: 'Acción / metadatos (ej. clima:tormenta)', t: 'texto' },
      { k: 'unaVez', n: 'Disparar solo una vez', t: 'bool' },
      COLOR('color', 'Color del volumen')
    ] });

  registrarTipo({ id: 'glb', nombre: 'Modelo GLB', icono: '🧊', grupo: 'modelos', props: { modelo: '', alturaObjetivo: 0, sombras: true },
    campos: [{ k: 'modelo', n: 'Modelo', t: 'glb' }, NUM('alturaObjetivo', 'Ajustar a altura (m, 0 = original)', 0, 500, 0.1), { k: 'sombras', n: 'Sombras', t: 'bool' }] });

  const ESTILOS_PUEBLO = [['andaluz', 'Andaluz (casas encaladas)'], ['l2_fantasy', 'Fantasía (L2)'], ['european', 'Europeo'], ['fortified', 'Fortificado'], ['trade', 'Comercio'], ['dwarven', 'Enano'], ['elven', 'Élfico'], ['desert', 'Desierto'], ['nordic', 'Nórdico'], ['oriental', 'Oriental'], ['swamp', 'Pantano']];
  registrarTipo({ id: 'pueblo', nombre: 'Pueblo', icono: '🏘', grupo: 'rpg', forma: 'area', radioDefecto: 100,
    props: { radio: 100, nivel: 1, cfg: null, notas: '' },
    campos: [{ k: 'cfg.size', n: 'Tamaño (2 aldea – 5 ciudadela)', t: 'rango', min: 2, max: 5, paso: 1 }, { k: 'cfg.style', n: 'Estilo', t: 'sel', op: ESTILOS_PUEBLO },
      { k: 'cfg.casas', n: 'Casas', t: 'sel', op: [['variada', 'Las del estilo'], ['andaluza', 'Andaluzas encaladas'], ['glb', 'Entramado y cabaña'], ['original', 'Piedra y tejado'], ['madera', 'Madera'], ['mixta', 'Piedra y madera']] },
      { k: 'cfg.seed', n: 'Semilla', t: 'num', min: 1, max: 99999, paso: 1 }, { k: 'cfg.hasWalls', n: 'Murallas', t: 'bool' }, { k: 'cfg.hasRiver', n: 'Río', t: 'bool' },
      NUM('nivel', 'Nivel', 1, 99, 1), { k: 'notas', n: 'Notas', t: 'texto' }],
    accion: 'pueblo' });
  registrarTipo({ id: 'zona', nombre: 'Zona de combate', icono: '⚔', grupo: 'rpg', forma: 'area', radioDefecto: 60,
    props: { radio: 60, subtipo: 'caza', nivelMin: 1, nivelMax: 5, enemigos: [], semilla: 1 },
    campos: [NUM('radio', 'Radio', 5, 2000, 1), { k: 'subtipo', n: 'Tipo', t: 'sel', op: [['caza', 'Caza'], ['elite', 'Élite'], ['jefe', 'Jefe'], ['pvp', 'PvP'], ['segura', 'Segura'], ['arena', 'Arena / circuito']] },
      NUM('nivelMin', 'Nivel mínimo', 1, 99, 1), NUM('nivelMax', 'Nivel máximo', 1, 99, 1), NUM('semilla', 'Semilla de colocación', 1, 99999, 1)],
    accion: 'zona' });
  registrarTipo({ id: 'mazmorra', nombre: 'Mazmorra', icono: '🕳', grupo: 'rpg', props: { nivel: 10, dungeon: null },
    campos: [NUM('nivel', 'Nivel', 1, 99, 1)], accion: 'mazmorra' });
  registrarTipo({ id: 'enemigo', nombre: 'Enemigo', icono: '🐉', grupo: 'rpg', props: { modelo: '', alturaObjetivo: 2.4, nivel: 1 },
    campos: [{ k: 'modelo', n: 'Modelo', t: 'modelo', grupo: 'enemigos' }, NUM('alturaObjetivo', 'Altura (m)', 0.2, 60, 0.1), NUM('nivel', 'Nivel', 1, 99, 1)] });

  function leerRuta(obj, ruta) { return ruta.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
  function escribirRuta(obj, ruta, valor) {
    const ks = ruta.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = valor;
  }

  // Configuración del Creador de Pueblos (misma forma que defaultTownCfg de Creador-de-mundos-Rpg/js/world-core.js)
  function cfgPuebloPorDefecto(semilla, size) {
    const r = crearAzar(semilla || 1);
    const style = r.pick(['l2_fantasy', 'european', 'fortified', 'trade']);
    size = size || 3;
    return {
      style, terrainType: r.pick(['plains', 'valley', 'hills']), relief: r.int(20, 60), seed: r.int(1, 99999), size,
      houseDensity: r.int(65, 95), specialCount: clamp(size * 2 + r.int(-1, 1), 2, 10), maxFloors: r.int(2, 3), roadWidth: 7.0,
      trazado: 'manzanas', curve: Math.round(r.range(2, 9) * 2) / 2, treeDensity: r.int(55, 85),
      hasWalls: size >= 3, hasRiver: false, hasMagic: true, hasProps: true, hasLamps: true, hasFences: true, hasGardens: true,
      time: 'day', rotation: 0, exits: []
    };
  }
  function radioPueblo(size) { return 42 + size * 14 + 30; }

  // ---------------------------------------------------------------------------
  // 4. Escenario: creación, terreno y alturas
  // ---------------------------------------------------------------------------
  function nuevoId(esc, pref) { return (pref || 'e') + '_' + (esc.nextId++); }

  function crearVacio(opts) {
    opts = opts || {};
    const tam = clamp(Math.round(opts.tam || 1024), 64, 16384);
    const res = [65, 129, 257, 513].includes(opts.res) ? opts.res : 257;
    const ahora = new Date().toISOString();
    return {
      format: FORMATO, version: VERSION,
      id: opts.id || ('esc-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36)),
      nombre: opts.nombre || 'Escenario sin nombre',
      descripcion: opts.descripcion || '',
      plantilla: opts.plantilla || 'vacio',
      semilla: opts.semilla || 1,
      nextId: 1,
      creado: ahora, actualizado: ahora,
      terreno: {
        tam, res,
        bioma: opts.bioma || 'templado',
        gen: Object.assign({ tipo: 'plano', escala: 300, altura: 40, octavas: 5, base: 0, semilla: opts.semilla || 1 }, opts.gen || {}),
        alturas: new Float32Array(res * res),
        materiales: new Uint8Array(res * res),
        vegetacion: new Uint8Array(res * res), // hierba, trigo, flores… pintados (ver codVegetacion); 0 = automático
        hierbaAuto: 0.6,                        // densidad de la hierba automática sobre los suelos de hierba (0 = sin)
        agua: { activa: false, nivel: 0, color: null },
        bordes: 'cortado' // 'cortado' (se ve el borde) o 'infinito' (suelo que se extiende)
      },
      ambiente: {
        hora: 13, niebla: 0.35, nubes: 0.4, cielo: 'dinamico',
        clima: 'despejado', climaIntensidad: 0.55, viento: 0.35,
        fotorrealismo: normalizarFotorrealismo(opts.fotorrealismo)
      },
      caminos: [],
      elementos: [],
      enlaces: { rpgBase: RPG_BASE },
      glbs: {} // modelos importados: { id: { nombre, bytes(base64 solo al exportar con modelos) } }
    };
  }

  function paso(esc) { return esc.terreno.tam / (esc.terreno.res - 1); }
  function idx(esc, i, j) { return j * esc.terreno.res + i; }
  function xDe(esc, i) { return -esc.terreno.tam / 2 + i * paso(esc); }
  function aRejilla(esc, x, z) { const p = paso(esc), m = esc.terreno.tam / 2; return { gi: (x + m) / p, gj: (z + m) / p }; }
  function dentro(esc, x, z) { const m = esc.terreno.tam / 2; return x >= -m && x <= m && z >= -m && z <= m; }

  // Altura del terreno en un punto (interpolación bilineal)
  function alturaEn(esc, x, z) {
    const t = esc.terreno, r = t.res, h = t.alturas;
    const g = aRejilla(esc, x, z);
    const gi = clamp(g.gi, 0, r - 1.0001), gj = clamp(g.gj, 0, r - 1.0001);
    const i = Math.floor(gi), j = Math.floor(gj), fx = gi - i, fz = gj - j;
    const a = h[j * r + i], b = h[j * r + i + 1], c = h[(j + 1) * r + i], d = h[(j + 1) * r + i + 1];
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
  }
  // Altura del suelo visible: terreno o agua (lo que esté más alto)
  function sueloEn(esc, x, z) {
    const h = alturaEn(esc, x, z);
    const a = esc.terreno.agua;
    return a && a.activa ? Math.max(h, a.nivel) : h;
  }
  function pendienteIdx(esc, i, j) {
    const t = esc.terreno, r = t.res, h = t.alturas, p = paso(esc);
    const i0 = Math.max(0, i - 1), i1 = Math.min(r - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(r - 1, j + 1);
    const dx = (h[j * r + i1] - h[j * r + i0]) / ((i1 - i0) * p);
    const dz = (h[j1 * r + i] - h[j0 * r + i]) / ((j1 - j0) * p);
    return Math.hypot(dx, dz);
  }
  // Rango de alturas guardado (para los materiales automáticos punto a punto). Se olvida al cambiar el terreno.
  const cacheRango = new WeakMap();
  function rangoCache(esc) {
    let r = cacheRango.get(esc.terreno.alturas);
    if (!r) { r = rangoAlturas(esc); cacheRango.set(esc.terreno.alturas, r); }
    return r;
  }
  function olvidarRango(esc) { cacheRango.delete(esc.terreno.alturas); }
  function rangoAlturas(esc) {
    const h = esc.terreno.alturas;
    let mn = Infinity, mx = -Infinity;
    for (let k = 0; k < h.length; k++) { if (h[k] < mn) mn = h[k]; if (h[k] > mx) mx = h[k]; }
    return { min: mn, max: mx };
  }

  // Material automático según bioma, altura y pendiente
  function materialAuto(esc, i, j, rango) {
    const t = esc.terreno, b = BIOMAS[t.bioma] || BIOMAS.templado;
    const h = t.alturas[j * t.res + i];
    const s = pendienteIdx(esc, i, j);
    if (s > 0.85) return rocaPared(esc, i, j, b.empinado);
    const agua = t.agua && t.agua.activa ? t.agua.nivel : -Infinity;
    if (h < agua + 1.2) return b.bajo;
    const r = rango || rangoAlturas(esc);
    const base = Math.max(r.min, agua === -Infinity ? r.min : agua);
    const span = Math.max(1, r.max - base);
    const rel = (h - base) / span;
    if (t.cotaNieve != null ? h > t.cotaNieve : (rel > 0.82 && r.max - base > 40)) return b.cima === 4 ? rocaPared(esc, i, j, 4) : b.cima; // cotaNieve: altura fija (opcional)
    if (rel > 0.6 && s > 0.45) return b.alto === 4 ? rocaPared(esc, i, j, 4) : b.alto;
    return b.medio;
  }
  // Piedra de las paredes en (i, j) según terreno.rocaPared: 'auto' (la del bioma), 'mezcla' (dos del bioma por manchas
  // de ~150 m), una piedra concreta o 'roca' (la genérica de antes, material 4)
  const ruidoRocas = new Map();
  function piedraPared(esc, x, z) {
    const t = esc.terreno, b = BIOMAS[t.bioma] || BIOMAS.templado, modo = t.rocaPared || 'auto';
    if (modo === 'roca') return null;
    if (MATERIAL_PIEDRA[modo]) return modo;
    const par = b.rocas || ['granito', 'gris'];
    if (modo !== 'mezcla') return par[0];
    const sem = (t.gen && t.gen.semilla) || 1;
    let N = ruidoRocas.get(sem);
    if (!N) { N = crearRuido(sem * 131 + 7); ruidoRocas.set(sem, N); }
    return N.fbm(x / 150, z / 150, 2) > 0.05 ? par[1] : par[0];
  }
  function rocaPared(esc, i, j, porDefecto) {
    const pd = piedraPared(esc, xDe(esc, i), xDe(esc, j));
    return pd ? MATERIAL_PIEDRA[pd] : porDefecto;
  }

  function materialEn(esc, i, j, rango) {
    const m = esc.terreno.materiales[j * esc.terreno.res + i];
    return m || materialAuto(esc, i, j, rango);
  }

  // Genera las alturas a partir de los parámetros de esc.terreno.gen
  const TIPOS_TERRENO = [['plano', 'Plano'], ['colinas', 'Colinas'], ['montanas', 'Montañas'], ['isla', 'Isla'], ['archipielago', 'Archipiélago'],
    ['valle', 'Valle'], ['dunas', 'Dunas'], ['mesetas', 'Mesetas (escalones)'], ['canon', 'Cañón'], ['crater', 'Cráter / volcán'],
    ['canones', 'Cañones con repisas'], ['desfiladero', 'Desfiladeros entre montañas'], ['mesas', 'Mesas y agujas de roca'],
    ['acantilados', 'Costa de acantilados'], ['tepuis', 'Tepuis (mesetas gigantes)']];

  // ---------------------------------------------------------------------------
  // Relieve llamativo: cañones, desfiladeros, mesas, agujas, acantilados. Todo se mide en metros: el borde de una
  // forma es la curva donde un ruido vale un umbral, y la distancia a ella sale del valor y del gradiente del ruido,
  // así las paredes quedan verticales (unos pocos metros) sea cual sea la escala.
  // ---------------------------------------------------------------------------
  const suaveEntre = (a, b, x) => suave(clamp((x - a) / (b - a), 0, 1));
  function hash2(sem, i, j) {
    let h = (sem ^ Math.imul(i, 0x27D4EB2D) ^ Math.imul(j, 0x165667B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85EBCA6B); h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // Distancia (m) con signo a la curva f = umbral; positiva donde f > umbral
  function distanciaCurva(f, x, z, umbral) {
    const e = 2, v = f(x, z) - (umbral || 0);
    const gx = (f(x + e, z) - f(x - e, z)) / (2 * e), gz = (f(x, z + e) - f(x, z - e)) / (2 * e);
    return v / Math.max(1e-7, Math.hypot(gx, gz));
  }
  // Perfil de una pared en escalones: 0 en el fondo (t <= 0) y 1 arriba (t >= 1), con `n` repisas planas
  function perfilEscalones(t, n) {
    if (t <= 0) return 0; if (t >= 1) return 1;
    let s = 0;
    for (let k = 0; k < n; k++) { const c = (k + 0.5) / n; s += suaveEntre(c - 0.18 / n, c + 0.18 / n, t) / n; }
    return s;
  }
  // Cañón: cauce = ceros de un ruido deformado. Devuelve metros a restar (0..1 de profundidad) en (x, z)
  function crearCanones(N, escala, opts) {
    const o = Object.assign({ ancho: 60, repisas: 3, sinuoso: 0.35 }, opts || {});
    const campo = (x, z) => {
      const wx = x + N.ruido(x / (escala * 0.6) + 5.2, z / (escala * 0.6) - 1.3) * escala * o.sinuoso;
      const wz = z + N.ruido(x / (escala * 0.6) - 7.7, z / (escala * 0.6) + 3.1) * escala * o.sinuoso;
      return N.fbm(wx / escala, wz / escala, 2);
    };
    return function profundidad(x, z) {
      const v = campo(x, z);
      if (Math.abs(v) > 0.25) return 0;
      const d = Math.abs(distanciaCurva(campo, x, z, 0));
      const ancho = o.ancho * (0.75 + 0.5 * (N.ruido(x / (escala * 0.5) + 11, z / (escala * 0.5) - 4) * 0.5 + 0.5));
      if (d >= ancho) return 0;
      const t = d / ancho;
      return 1 - perfilEscalones((t - 0.12) / 0.88, o.repisas);   // fondo plano en el 12 % central
    };
  }
  // Mesas: terrazas de paredes verticales donde un ruido supera varios umbrales (devuelve 0..1, nº de pisos)
  function crearMesas(N, escala, pisos, umbral0) {
    const campo = (x, z) => N.fbm(x / escala + 31.7, z / escala - 12.9, 3);
    return function altura(x, z) {
      const v = campo(x, z);
      if (v < umbral0 - 0.05) return 0;
      const e = 2;
      const g = Math.max(1e-7, Math.hypot((campo(x + e, z) - campo(x - e, z)) / (2 * e), (campo(x, z + e) - campo(x, z - e)) / (2 * e)));
      let s = 0;
      for (let k = 0; k < pisos; k++) {
        const d = (v - (umbral0 + k * 0.13)) / g;           // metros hacia dentro del piso k
        s += 0.88 * suaveEntre(-2.5, 2.5, d) + 0.12 * suaveEntre(-30, -2, d);   // pared y talud de derrubios
      }
      return s / pisos;
    };
  }
  // Agujas de roca: columnas sueltas, como mucho una por celda. Devuelve la altura de la aguja (m) en (x, z)
  function crearAgujas(semilla, celda, prob, radio, alto) {
    return function aguja(x, z, peso) {
      const i = Math.floor(x / celda), j = Math.floor(z / celda);
      if (hash2(semilla, i, j) > prob * (peso == null ? 1 : peso)) return 0;
      const r = radio * (0.7 + 0.6 * hash2(semilla + 1, i, j));
      const px = (i + 0.2 + 0.6 * hash2(semilla + 2, i, j)) * celda, pz = (j + 0.2 + 0.6 * hash2(semilla + 3, i, j)) * celda;
      const d = Math.hypot(x - px, z - pz);
      if (d > r * 2.2) return 0;
      const H = alto * (0.6 + 0.8 * hash2(semilla + 4, i, j));
      return H * (0.86 * (1 - suaveEntre(r * 0.8, r, d)) + 0.14 * (1 - suaveEntre(r, r * 2.2, d)));
    };
  }

  function formasRelieve(g, N, H, m) {
    const E = Math.max(10, g.escala || 300), sem = ((g.semilla || 1) * 2654435761) >>> 0;
    const cosas = {
      canon: crearCanones(N, E * 1.1, { ancho: clamp(E * 0.16, 18, 220), repisas: 3 }),
      garganta: crearCanones(N, E * 1.3, { ancho: clamp(E * 0.05, 8, 60), repisas: 1, sinuoso: 0.5 }),
      mesa: crearMesas(N, E * 0.55, 3, 0.05),
      tepui: crearMesas(N, E * 0.9, 1, 0.12),
      aguja: crearAgujas(sem, clamp(E * 0.3, 40, 400), 0.3, clamp(E * 0.025, 5, 30), H * 0.55),
      farallon: crearAgujas(sem + 7, clamp(E * 0.2, 30, 300), 0.35, clamp(E * 0.02, 5, 22), H * 0.9)
    };
    cosas.costa = (x, z) => {
      const esc1 = 1 / E, f = (a, b) => N.fbm(a * esc1 * 0.8 + 3.3, b * esc1 * 0.8 - 7.1, clamp(g.octavas || 5, 1, 8)) + 0.12 - Math.pow(Math.hypot(a, b) / m, 3) * 0.55;
      return distanciaCurva(f, x, z, 0);
    };
    return cosas;
  }

  function generarTerreno(esc, gen) {
    const t = esc.terreno;
    if (gen) t.gen = Object.assign({}, t.gen, gen);
    const g = t.gen, r = t.res, m = t.tam / 2;
    const N = crearRuido((g.semilla || 1) * 7919 + 13);
    const esc1 = 1 / Math.max(10, g.escala || 300);
    const H = g.altura == null ? 40 : g.altura, oct = clamp(g.octavas || 5, 1, 8), base = g.base || 0;
    const formas = formasRelieve(g, N, H, m);
    for (let j = 0; j < r; j++) {
      for (let i = 0; i < r; i++) {
        const x = -m + i * t.tam / (r - 1), z = -m + j * t.tam / (r - 1);
        const nx = x * esc1, nz = z * esc1;
        const d = Math.hypot(x, z) / m; // 0 centro, 1 borde
        let h = 0;
        switch (g.tipo) {
          case 'plano': h = N.fbm(nx * 2, nz * 2, 3) * 0.3; break;
          case 'colinas': h = (N.fbm(nx, nz, oct) * 0.5 + 0.5) * H; break;
          case 'montanas': { const c = N.crestas(nx, nz, oct); h = Math.pow(c, 1.6) * H + N.fbm(nx * 3, nz * 3, 3) * H * 0.05; break; }
          case 'isla': { const f = N.fbm(nx, nz, oct) * 0.45 + 0.55 - Math.pow(d, 2.2) * 1.1; h = f * H; break; }
          case 'archipielago': { const f = N.fbm(nx * 1.6, nz * 1.6, oct) * 0.9 + 0.12 - Math.pow(d, 3) * 0.8; h = f * H; break; }
          case 'valle': { const v = Math.abs(x + N.fbm(nz * 0.7, 3.1, 3) * m * 0.25) / m; h = (Math.pow(v, 1.4) * 0.9 + N.fbm(nx, nz, oct) * 0.18) * H; break; }
          case 'dunas': { const w = N.fbm(nx * 0.6, nz * 0.6, 2) * 3; h = (Math.abs(Math.sin(nx * 9 + w + nz * 2.5)) * 0.55 + N.fbm(nx * 1.5, nz * 1.5, oct) * 0.45) * H * 0.5; break; }
          case 'mesetas': { const f = (N.fbm(nx, nz, oct) * 0.5 + 0.5) * H; const st = Math.max(2, H / 6); const k = Math.floor(f / st); const fr = (f - k * st) / st; h = (k + suave(clamp((fr - 0.75) * 4, 0, 1))) * st; break; }
          case 'canon': { const c = 1 - Math.abs(N.fbm(nx * 0.8, nz * 0.8, 3)); const v = Math.pow(c, 10); h = (1 - v) * H + N.fbm(nx * 4, nz * 4, 3) * H * 0.04; break; }
          case 'canones': {
            // Altiplano suave cortado por una red de cañones con repisas, y alguna aguja en el fondo
            const alti = (0.82 + N.fbm(nx * 0.7, nz * 0.7, oct) * 0.18) * H;
            const p = formas.canon(x, z);
            h = alti - p * Math.min(H * 0.85, alti - H * 0.04) + formas.aguja(x, z, p > 0.92 ? 1 : 0) + N.fbm(nx * 6, nz * 6, 2) * H * 0.012;
            break;
          }
          case 'desfiladero': {
            // Montañas de crestas con gargantas estrechas y verticales que las atraviesan
            const c = N.crestas(nx, nz, oct);
            const monte = (0.35 + Math.pow(c, 1.4) * 0.65) * H;
            const p = formas.garganta(x, z);
            h = monte - p * Math.max(0, monte - H * 0.08);
            break;
          }
          case 'mesas': {
            const llano = (N.fbm(nx * 1.3, nz * 1.3, oct) * 0.5 + 0.5) * H * 0.12;
            h = llano + formas.mesa(x, z) * H + formas.aguja(x, z, 1);
            break;
          }
          case 'tepuis': {
            const llano = (N.fbm(nx, nz, oct) * 0.5 + 0.5) * H * 0.1;
            const t = formas.tepui(x, z);
            h = llano + t * H + (t > 0.98 ? N.fbm(nx * 5, nz * 5, 3) * H * 0.03 : 0);
            break;
          }
          case 'acantilados': {
            // Tierra que cae en vertical al mar (nivel 0): la costa es la curva c = 0 de un ruido
            const c = N.fbm(nx * 0.8 + 3.3, nz * 0.8 - 7.1, oct) + 0.12 - Math.pow(d, 3) * 0.55;
            if (c > -0.03) {
              const dm = formas.costa(x, z);                // metros tierra adentro desde el borde
              const alto = H * (0.55 + 0.45 * (N.ruido(nx * 1.7 + 9, nz * 1.7) * 0.5 + 0.5));
              const tierra = alto * (0.9 * suaveEntre(-1.5, 2.5, dm) + 0.1 * suaveEntre(-12, 0, dm)) + Math.max(0, c) * H * 0.6;
              h = dm < -12 ? -H * 0.12 : tierra - (1 - suaveEntre(-12, -1.5, dm)) * H * 0.12;
            } else h = -H * 0.12 + c * H * 0.3;
            h += formas.farallon(x, z, c < 0 ? suaveEntre(-0.14, -0.04, c) : 0);   // farallones solo cerca de la costa
            break;
          }
          case 'crater': { const anillo = Math.exp(-Math.pow((d - 0.18) / 0.09, 2)); const cono = Math.max(0, 1 - d * 1.6); h = (cono * 0.75 + anillo * 0.35 - (d < 0.18 ? (0.18 - d) * 2.4 : 0)) * H + N.fbm(nx * 2, nz * 2, oct) * H * 0.08; break; }
          default: h = 0;
        }
        t.alturas[j * r + i] = h + base;
      }
    }
    if (g.riscos > 0) ponerRiscos(esc, N, g.riscos);
    return esc;
  }

  // Riscos en las laderas altas y empinadas: bandas de roca con paredes verticales (escalones de la ladera) y
  // peñascos que asoman. riscos: 0–1. Solo donde ya hay pendiente y altura, así los valles y llanos no cambian.
  // Riscos en las laderas de un escenario ya hecho (los circuitos diseñados los ponen después de modelar el relieve)
  function riscosEnLaderas(esc, fuerza, semilla) {
    ponerRiscos(esc, crearRuido((semilla || (esc.terreno.gen && esc.terreno.gen.semilla) || 1) * 7919 + 13), fuerza);
  }
  function ponerRiscos(esc, N, fuerza) {
    const t = esc.terreno, r = t.res, h = t.alturas, p = paso(esc), m = t.tam / 2;
    const orig = h.slice();
    const rg = rangoAlturas(esc), agua = t.agua && t.agua.activa ? t.agua.nivel : rg.min;
    const span = Math.max(1, rg.max - Math.max(rg.min, agua));
    const escalon = clamp(span * 0.06, 4, 30);                // alto de cada banda de roca
    const L = clamp(escalon * 3, 12, 90);                      // tamaño de los peñascos
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i, h0 = orig[k];
      const dx = (orig[k + 1] - orig[k - 1]) / (2 * p), dz = (orig[k + r] - orig[k - r]) / (2 * p);
      const s = Math.hypot(dx, dz);
      const rel = (h0 - Math.max(rg.min, agua)) / span;
      const x = -m + i * p, z = -m + j * p;
      // dónde hay riscos: laderas de más de ~25° en la mitad alta, con manchas para que no sea todo igual
      const mancha = suaveEntre(-0.15, 0.2, N.fbm(x / (L * 6) + 40.3, z / (L * 6) - 17.1, 2));
      const w = fuerza * suaveEntre(0.35, 0.75, s) * suaveEntre(0.25, 0.55, rel) * mancha;
      if (w <= 0.001) continue;
      // escalones: la ladera se rompe en rellanos y paredes (desplazados con ruido para que no sean curvas de nivel)
      const hd = h0 + N.ruido(x / (L * 1.7) + 7.7, z / (L * 1.7)) * escalon * 0.6;
      const kk = Math.floor(hd / escalon), fr = hd / escalon - kk;
      const escal = (kk + suaveEntre(0.68, 0.9, fr)) * escalon - (hd - h0);
      // peñascos: crestas de un ruido que asoman como bloques de borde vivo
      const c = 1 - Math.abs(N.ruido(x / L - 3.1, z / L + 9.4));
      const pena = suaveEntre(0.78, 0.86, c) * escalon * 0.9 + suaveEntre(0.9, 0.97, c) * escalon * 0.6;
      h[k] = lerp(h0, escal, Math.min(1, w * 1.2)) + pena * w;
    }
    olvidarRango(esc);
  }

  // ---------------------------------------------------------------------------
  // 5. Pinceles (esculpir y pintar). Devuelven la región cambiada en índices de rejilla.
  // ---------------------------------------------------------------------------
  function regionPincel(esc, x, z, radio) {
    const r = esc.terreno.res, p = paso(esc), g = aRejilla(esc, x, z), rr = radio / p;
    return { i0: clamp(Math.floor(g.gi - rr), 0, r - 1), i1: clamp(Math.ceil(g.gi + rr), 0, r - 1), j0: clamp(Math.floor(g.gj - rr), 0, r - 1), j1: clamp(Math.ceil(g.gj + rr), 0, r - 1) };
  }
  function caida(d, radio) { if (d >= radio) return 0; return 0.5 * (Math.cos(Math.PI * d / radio) + 1); }

  // op: { modo: 'subir'|'bajar'|'suavizar'|'aplanar'|'ruido'|'nivel'|'meseta'|'canon'|'terrazas', x, z, radio,
  //       fuerza (m por aplicación o 0–1), objetivo (altura donde empieza el trazo), alto (m de la meseta o del cañón),
  //       repisas (escalones de las paredes del cañón), escalon (m de cada terraza) }
  function esculpir(esc, op) {
    const t = esc.terreno, r = t.res, h = t.alturas, p = paso(esc);
    const reg = regionPincel(esc, op.x, op.z, op.radio);
    const f0 = op.fuerza == null ? 1 : op.fuerza;
    const N = op.modo === 'ruido' ? crearRuido(op.semilla || 99) : null;
    const orig = op.modo === 'suavizar' ? h.slice() : null;
    for (let j = reg.j0; j <= reg.j1; j++) {
      for (let i = reg.i0; i <= reg.i1; i++) {
        const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p;
        const w = caida(Math.hypot(x - op.x, z - op.z), op.radio);
        if (w <= 0) continue;
        const k = j * r + i;
        switch (op.modo) {
          case 'subir': h[k] += f0 * w; break;
          case 'bajar': h[k] -= f0 * w; break;
          case 'suavizar': {
            let s = 0, n = 0;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
              const ii = i + di, jj = j + dj;
              if (ii < 0 || jj < 0 || ii >= r || jj >= r) continue;
              s += orig[jj * r + ii]; n++;
            }
            h[k] = lerp(orig[k], s / n, clamp(f0, 0, 1) * w);
            break;
          }
          case 'aplanar': case 'nivel': h[k] = lerp(h[k], op.objetivo, clamp(f0, 0, 1) * w); break;
          case 'ruido': h[k] += N.ruido(x * 0.08, z * 0.08) * f0 * w; break;
          case 'meseta': {
            // Sube hasta objetivo + alto con una pared vertical en el borde del pincel
            const d = Math.hypot(x - op.x, z - op.z), borde = Math.max(p * 1.2, op.radio * 0.12);
            const meta = op.objetivo + (op.alto == null ? 15 : op.alto);
            const pared = 1 - suaveEntre(op.radio - borde, op.radio, d);
            if (meta > h[k]) h[k] = lerp(h[k], meta, pared * clamp(f0 * 3, 0, 1));
            break;
          }
          case 'canon': {
            // Excava hasta objetivo − profundidad, con fondo plano y paredes en escalones
            const d = Math.hypot(x - op.x, z - op.z);
            const prof = op.alto == null ? 15 : op.alto;
            const t = d / op.radio;
            const fondo = op.objetivo - prof * (1 - perfilEscalones((t - 0.3) / 0.7, op.repisas || 2));
            if (fondo < h[k]) h[k] = lerp(h[k], fondo, clamp(f0 * 3, 0, 1));
            break;
          }
          case 'terrazas': {
            const st = Math.max(0.5, op.escalon || 6);
            const kk = Math.floor(h[k] / st), fr = h[k] / st - kk;
            const meta = (kk + suaveEntre(0.72, 0.95, fr)) * st;
            h[k] = lerp(h[k], meta, clamp(f0, 0, 1) * w);
            break;
          }
        }
      }
    }
    return reg;
  }

  // Pinta material (0 = volver a automático). Borde con algo de mezcla para que no quede recortado.
  function pintar(esc, op) {
    const t = esc.terreno, r = t.res, p = paso(esc);
    const reg = regionPincel(esc, op.x, op.z, op.radio);
    const rnd = mulberry32(Math.floor((op.x * 31 + op.z * 17) * 100) ^ 0x9e3779b9);
    for (let j = reg.j0; j <= reg.j1; j++) {
      for (let i = reg.i0; i <= reg.i1; i++) {
        const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p;
        const w = caida(Math.hypot(x - op.x, z - op.z), op.radio);
        if (w <= 0) continue;
        if (w > 0.45 || rnd() < w * 2) t.materiales[j * r + i] = op.material | 0;
      }
    }
    return reg;
  }

  // Allana un área circular hacia una altura (por defecto la media del centro), con transición suave en el borde.
  function allanarArea(esc, x, z, radio, objetivo, margen) {
    const t = esc.terreno, r = t.res, p = paso(esc);
    margen = margen == null ? Math.max(6, radio * 0.35) : margen;
    if (objetivo == null) {
      let s = 0, n = 0;
      for (let a = 0; a < 16; a++) { const ang = a / 16 * Math.PI * 2; s += alturaEn(esc, x + Math.cos(ang) * radio * 0.5, z + Math.sin(ang) * radio * 0.5); n++; }
      s += alturaEn(esc, x, z) * 4; n += 4;
      objetivo = s / n;
    }
    const reg = regionPincel(esc, x, z, radio + margen);
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const d = Math.hypot(-t.tam / 2 + i * p - x, -t.tam / 2 + j * p - z);
      if (d > radio + margen) continue;
      const w = d <= radio ? 1 : suave(1 - (d - radio) / margen);
      const k = j * r + i;
      t.alturas[k] = lerp(t.alturas[k], objetivo, w);
    }
    return { region: reg, altura: objetivo };
  }

  // ---------------------------------------------------------------------------
  // 5b. Vegetación baja: hierba, trigo, flores, hierba alta y bambú (se dibuja con js/pradera.js)
  // ---------------------------------------------------------------------------
  // Cada punto de la rejilla guarda un byte: 0 = automático (hierba según el suelo), 255 = nada (borrado a mano),
  // 1–250 = tipo pintado (0..4) y densidad: 1 + tipo·50 + (densidad − 1), con densidad 1–50;
  // 251–254 = juncos pintados con 4 niveles de densidad (25%, 50%, 75%, 100%) manteniendo compatibilidad total.
  const PRADERA = [['hierba', 'Hierba'], ['trigo', 'Trigo'], ['flores', 'Flores'], ['hierbaAlta', 'Hierba alta'], ['bambu', 'Bambú'], ['juncos', 'Juncos']];
  const VEG_NADA = 255;
  function codVegetacion(tipo, densidad) {
    const t = typeof tipo === 'number' ? tipo : PRADERA.findIndex(p => p[0] === tipo);
    if (t < 0) return 0;
    if (t === 5) return 251 + (clamp(Math.round(densidad * 4), 1, 4) - 1);
    return 1 + t * 50 + (clamp(Math.round(densidad * 50), 1, 50) - 1);
  }
  function decodVegetacion(v) {
    if (v === 0) return null;
    if (v === VEG_NADA) return { tipo: null, d: 0 };
    if (v >= 251) return { tipo: 'juncos', d: (v - 250) / 4 };
    v -= 1;
    return { tipo: PRADERA[Math.floor(v / 50)][0], d: (v % 50 + 1) / 50 };
  }
  const SUELOS_CON_HIERBA = { 1: 1, 2: 0.8, 10: 0.7 }; // hierba, hierba seca, musgo → cuánta hierba automática
  const ruidosVeg = new WeakMap();
  // Qué crece en un punto: { tipo, d (0–1), tinte (material del suelo) } o null
  function vegetacionEn(esc, x, z) {
    const t = esc.terreno, r = t.res;
    if (!dentro(esc, x, z)) return null;
    const g = aRejilla(esc, x, z), i = Math.round(g.gi), j = Math.round(g.gj), k = j * r + i;
    const mat = t.materiales[k] || 0;
    const pint = t.vegetacion ? decodVegetacion(t.vegetacion[k]) : null;
    const agua = t.agua && t.agua.activa ? t.agua.nivel : -Infinity;
    if (pint) {
      if (!pint.tipo) return null;
      const minAgua = pint.tipo === 'juncos' ? -0.35 : 0.2;
      if (alturaEn(esc, x, z) < agua + minAgua) return null;
      return { tipo: pint.tipo, d: pint.d, suelo: mat || materialAuto(esc, i, j, rangoCache(esc)), pintado: true };
    }
    if (!(t.hierbaAuto > 0)) return null;
    const suelo = mat || materialAuto(esc, i, j, rangoCache(esc));
    const f = SUELOS_CON_HIERBA[suelo];
    if (!f) return null;
    if (pendienteIdx(esc, i, j) > 0.75) return null;
    if (alturaEn(esc, x, z) < agua + 0.4) return null;
    let N = ruidosVeg.get(t);
    if (!N || N.semilla !== t.gen.semilla) { N = crearRuido((t.gen.semilla || 1) * 13 + 5); N.semilla = t.gen.semilla; ruidosVeg.set(t, N); }
    const manchas = N.fbm(x / 45, z / 45, 3) * 0.5 + 0.5;               // claros y zonas tupidas
    const prado = N.ruido(x / 90 + 40, z / 90 - 17);                   // praderas con flores
    const alta = N.ruido(x / 70 - 9, z / 70 + 23);                     // matorral de hierba alta
    const d = clamp(t.hierbaAuto * f * (0.35 + manchas * 0.9), 0, 1);
    const tipo = prado > 0.5 ? 'flores' : alta > 0.5 && suelo !== 2 ? 'hierbaAlta' : 'hierba';
    return { tipo, d: tipo === 'hierbaAlta' ? d * 0.7 : d, suelo };
  }
  // op: { x, z, radio, tipo: 'hierba'|'trigo'|'flores'|'hierbaAlta'|'bambu'|'auto'|'nada', densidad (0–1) }
  function pintarVegetacion(esc, op) {
    const t = esc.terreno, r = t.res, p = paso(esc);
    if (!t.vegetacion) t.vegetacion = new Uint8Array(r * r);
    const reg = regionPincel(esc, op.x, op.z, op.radio);
    const rnd = mulberry32(Math.floor((op.x * 29 + op.z * 13) * 100) ^ 0x51ed27);
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const w = caida(Math.hypot(-t.tam / 2 + i * p - op.x, -t.tam / 2 + j * p - op.z), op.radio);
      if (w <= 0) continue;
      if (!(w > 0.45 || rnd() < w * 2)) continue;
      const k = j * r + i;
      if (op.tipo === 'auto') t.vegetacion[k] = 0;
      else if (op.tipo === 'nada') t.vegetacion[k] = VEG_NADA;
      else t.vegetacion[k] = codVegetacion(op.tipo, (op.densidad == null ? 0.7 : op.densidad) * Math.min(1, 0.4 + w));
    }
    return reg;
  }

  // ---------------------------------------------------------------------------
  // 6. Caminos y pistas (curvas Catmull-Rom por puntos de control)
  // ---------------------------------------------------------------------------
  const TIPOS_CAMINO = [['tierra', 'Tierra', 3], ['grava', 'Grava', 9], ['asfalto', 'Asfalto (carretera)', 7], ['piedra', 'Empedrado', 13], ['arena', 'Arena', 5], ['barro', 'Barro', 8], ['nieve', 'Nieve pisada', 6], ['adoquin', 'Adoquín', 13], ['riachuelo', 'Riachuelo (agua)', 8]];
  // El riachuelo es el último tipo: no es una superficie de camino, es agua que corre en el sentido de los puntos
  const esRio = c => c && c.tipo === 'riachuelo';
  function profundidadRio(c) { return c.profundidad || clamp(c.ancho * 0.22, 0.5, 2); }

  function crearCamino(esc, opts) {
    opts = opts || {};
    const c = {
      id: nuevoId(esc, 'c'), nombre: opts.nombre || ('Camino ' + (esc.caminos.length + 1)),
      tipo: opts.tipo || 'tierra', ancho: opts.ancho || 6, cerrado: !!opts.cerrado,
      bordes: opts.bordes == null ? (opts.tipo === 'asfalto') : !!opts.bordes, // líneas blancas en los bordes
      puntos: (opts.puntos || []).map(p => ({ x: p.x, z: p.z })),
      tramos: (opts.tramos || []).map(t => Object.assign({}, t)),     // superficie distinta por tramos: [{ desde, hasta, tipo }]
      barreras: (opts.barreras || []).map(b => Object.assign({}, b))  // vallas y barreras: [{ tipo, lado, desde, hasta, separacion }]
    };
    esc.caminos.push(c);
    return c;
  }

  // Vallas y barreras que se ponen a los lados de un camino. paso: metros entre piezas. alto: m.
  const TIPOS_BARRERA = [
    ['cinta', 'Cinta de balizar', { paso: 4, alto: 1.0 }],
    ['valla_madera', 'Valla de madera', { paso: 2.5, alto: 1.1 }],
    ['guardarrail', 'Guardarraíl', { paso: 2, alto: 0.75 }],
    ['neumaticos', 'Muro de neumáticos', { paso: 0.75, alto: 0.75 }],
    ['muro', 'Muro de hormigón', { paso: 2, alto: 0.9 }],
    ['balas_paja', 'Balas de paja', { paso: 1.3, alto: 0.6 }],
    ['conos', 'Conos', { paso: 3, alto: 0.5 }],
    ['valla_publi', 'Vallas publicitarias', { paso: 3, alto: 1.2 }],
    ['seto', 'Seto', { paso: 2, alto: 1.3 }],
    ['muro_piedra', 'Muro de piedra', { paso: 2, alto: 1.0 }]
  ];
  const LADOS = [['ambos', 'Los dos lados'], ['izq', 'Izquierda'], ['der', 'Derecha']];
  function largoCamino(camino, muestras) { const mu = muestras || muestrearCamino(camino, 2); return mu.length ? mu[mu.length - 1].d : 0; }
  // ¿Está la distancia d (m desde el inicio) dentro del tramo [desde, hasta]? En un circuito el tramo puede dar la vuelta.
  function enTramo(t, d, cerrado) {
    if (t.hasta >= t.desde) return d >= t.desde && d <= t.hasta;
    return cerrado && (d >= t.desde || d <= t.hasta);
  }
  // Superficie del camino a d metros del inicio (el último tramo que la cubre manda)
  function superficieEn(camino, d) {
    const ts = camino.tramos || [];
    for (let k = ts.length - 1; k >= 0; k--) if (enTramo(ts[k], d, camino.cerrado)) return ts[k].tipo;
    return camino.tipo;
  }
  // Punto del camino más cercano a (x, z): { d, dist, lado (+1 izquierda, −1 derecha según el sentido), x, z }
  function proyectarEnCamino(camino, x, z, muestras) {
    const mu = muestras || muestrearCamino(camino, 1.5);
    let best = null;
    for (let k = 0; k + 1 < mu.length; k++) {
      const a = mu[k], b = mu[k + 1];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1);
      const px = a.x + dx * t, pz = a.z + dz * t, dist = Math.hypot(x - px, z - pz);
      if (!best || dist < best.dist) best = { d: a.d + (b.d - a.d) * t, dist, lado: (dx * (z - a.z) - dz * (x - a.x)) > 0 ? 1 : -1, x: px, z: pz };
    }
    return best;
  }
  // Camino que pisa un punto (para el juego: agarre, ruido, polvo): { camino, d, tipo, lateral } o null
  const cacheMuestras = new WeakMap();
  function caminoEn(esc, x, z) {
    let mejor = null;
    for (const c of esc.caminos) {
      if (c.puntos.length < 2) continue;
      let mu = cacheMuestras.get(c);
      const firma = JSON.stringify(c.puntos) + c.cerrado;
      if (!mu || mu.firma !== firma) { mu = muestrearCamino(c, 1.5); mu.firma = firma; cacheMuestras.set(c, mu); }
      const p = proyectarEnCamino(c, x, z, mu);
      if (p && p.dist <= c.ancho / 2 && (!mejor || p.dist < mejor.lateral)) mejor = { camino: c, d: p.d, tipo: superficieEn(c, p.d), lateral: p.dist };
    }
    return mejor;
  }

  // Muestrea la curva cada ~paso metros: [{ x, z, d (distancia acumulada) }]
  function muestrearCamino(camino, pasoM) {
    const P = camino.puntos;
    pasoM = pasoM || 2;
    if (P.length < 2) return P.map(p => ({ x: p.x, z: p.z, d: 0 }));
    const n = P.length, cerr = camino.cerrado && n >= 3;
    const get = k => cerr ? P[(k + n) % n] : P[clamp(k, 0, n - 1)];
    const segs = cerr ? n : n - 1;
    const out = [];
    let dAcum = 0, prev = null;
    for (let s = 0; s < segs; s++) {
      const p0 = get(s - 1), p1 = get(s), p2 = get(s + 1), p3 = get(s + 2);
      const largo = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const pasos = Math.max(1, Math.ceil(largo / pasoM));
      for (let q = 0; q < pasos; q++) {
        const t = q / pasos, t2 = t * t, t3 = t2 * t;
        const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        const pt = { x: cr(p0.x, p1.x, p2.x, p3.x), z: cr(p0.z, p1.z, p2.z, p3.z) };
        if (prev) dAcum += Math.hypot(pt.x - prev.x, pt.z - prev.z);
        pt.d = dAcum; out.push(pt); prev = pt;
      }
    }
    const ult = cerr ? P[0] : P[n - 1];
    dAcum += Math.hypot(ult.x - prev.x, ult.z - prev.z);
    out.push({ x: ult.x, z: ult.z, d: dAcum });
    return out;
  }

  // Alturas suavizadas a lo largo del camino (la rasante): media móvil de la altura del terreno
  function rasante(esc, muestras, ventana, cerrado) {
    const n = muestras.length;
    const base = muestras.map(m => alturaEn(esc, m.x, m.z));
    const w = ventana || 6, out = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      let s = 0, c = 0;
      for (let q = -w; q <= w; q++) {
        let kk = k + q;
        if (cerrado) kk = (kk + n) % n; else if (kk < 0 || kk >= n) continue;
        s += base[kk]; c++;
      }
      out[k] = s / c;
    }
    if (esc.terreno.agua && esc.terreno.agua.activa) for (let k = 0; k < n; k++) out[k] = Math.max(out[k], esc.terreno.agua.nivel + 0.4);
    return out;
  }

  // Ajusta el terreno al camino: lo allana a lo ancho con su rasante y suaviza los taludes.
  // opts: { margen (m de talud), ventana (muestras de la media móvil de la rasante), pintar,
  //         perfil(d, y) → y: retoca la rasante a d metros del inicio (cambios de rasante, saltos, terraplenes…),
  //         respetar(d) → true: deja el terreno como está ahí (p. ej. bajo un puente, donde pasa el río) }
  function ajustarTerrenoACamino(esc, camino, opts) {
    opts = opts || {};
    const mu = muestrearCamino(camino, Math.max(1, paso(esc) * 0.75));
    if (mu.length < 2) return null;
    const ras = rasante(esc, mu, opts.ventana || Math.round(10 / Math.max(1, paso(esc) * 0.75)), camino.cerrado);
    if (opts.perfil && !esRio(camino)) for (let k = 0; k < ras.length; k++) ras[k] = opts.perfil(mu[k].d, ras[k]);
    const t = esc.terreno, r = t.res, p = paso(esc);
    const rio = esRio(camino), prof = rio ? profundidadRio(camino) : 0;
    let margenK = null;
    if (rio) { // el agua solo baja: rasante que nunca sube en el sentido del río; el cauce se excava por debajo
      const orig = Float32Array.from(ras);
      for (let k = 1; k < ras.length; k++) ras[k] = Math.min(ras[k], ras[k - 1]);
      // donde atraviesa una loma corta más hondo: allí las laderas son más anchas (un valle, no una zanja)
      margenK = new Float32Array(ras.length);
      for (let k = 0; k < ras.length; k++) { margenK[k] = Math.max(4, camino.ancho * 1.2) + (orig[k] - ras[k]) * 4; ras[k] -= prof; }
    }
    const medio = camino.ancho / 2 + (rio ? 0.3 : 0.6);
    let margen = opts.margen == null ? Math.max(4, camino.ancho * 0.8) : opts.margen;
    if (margenK) margen = Math.min(80, Math.max(...margenK));
    const celda = 8, cubos = new Map();
    mu.forEach((m, k) => { const key = Math.floor(m.x / celda) + ',' + Math.floor(m.z / celda); if (!cubos.has(key)) cubos.set(key, []); cubos.get(key).push(k); });
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const m of mu) { minX = Math.min(minX, m.x); maxX = Math.max(maxX, m.x); minZ = Math.min(minZ, m.z); maxZ = Math.max(maxZ, m.z); }
    const lim = medio + margen;
    const g0 = aRejilla(esc, minX - lim, minZ - lim), g1 = aRejilla(esc, maxX + lim, maxZ + lim);
    const reg = { i0: clamp(Math.floor(g0.gi), 0, r - 1), i1: clamp(Math.ceil(g1.gi), 0, r - 1), j0: clamp(Math.floor(g0.gj), 0, r - 1), j1: clamp(Math.ceil(g1.gj), 0, r - 1) };
    const alcance = Math.ceil(lim / celda);
    const nuevas = t.alturas.slice();
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p;
      const cx = Math.floor(x / celda), cz = Math.floor(z / celda);
      let best = Infinity, bk = -1;
      for (let a = -alcance; a <= alcance; a++) for (let b = -alcance; b <= alcance; b++) {
        const l = cubos.get((cx + a) + ',' + (cz + b));
        if (!l) continue;
        for (const k of l) { const d = Math.hypot(mu[k].x - x, mu[k].z - z); if (d < best) { best = d; bk = k; } }
      }
      if (bk < 0 || best > lim) continue;
      const mk = margenK ? Math.min(80, margenK[bk]) : margen;
      if (best > medio + mk) continue;
      if (opts.respetar && opts.respetar(mu[bk].d)) continue;
      const w = best <= medio ? 1 : suave(1 - (best - medio) / mk);
      const k = j * r + i;
      if (rio) {
        // cauce redondeado: más hondo en el centro; solo excava, nunca levanta
        const fondo = ras[bk] + prof * 0.45 * Math.min(1, best / medio) ** 2;
        nuevas[k] = Math.min(t.alturas[k], lerp(t.alturas[k], fondo, w));
        if (opts.pintar !== false && best <= medio + 1 && !t.materiales[k]) t.materiales[k] = best <= medio * 0.7 ? 9 : 8;
        continue;
      }
      // Si hay varios caminos cerca, nos quedamos con el cambio de mayor peso
      nuevas[k] = lerp(t.alturas[k], ras[bk], w);
      if (opts.pintar && best <= camino.ancho / 2) t.materiales[k] = materialCamino(camino, mu[bk].d);
    }
    t.alturas.set(nuevas);
    return reg;
  }
  // Altura del agua a lo largo de un riachuelo (por muestra): fondo suavizado, que nunca sube, + 60 % de la hondura
  function nivelesRio(esc, camino, muestras) {
    const mu = muestras || muestrearCamino(camino, 1.5);
    const ras = rasante(esc, mu, 4, false);
    for (let k = 1; k < ras.length; k++) ras[k] = Math.min(ras[k], ras[k - 1]);
    const prof = profundidadRio(camino);
    return ras.map(v => v + prof * 0.6);
  }
  function materialCamino(c, d) { const tipo = d == null ? c.tipo : superficieEn(c, d); const t = TIPOS_CAMINO.find(x => x[0] === tipo); return t ? t[2] : 3; }
  function distanciaACamino(camino, x, z, muestras) {
    const mu = muestras || muestrearCamino(camino, 3);
    let best = Infinity;
    for (const m of mu) { const d = Math.hypot(m.x - x, m.z - z); if (d < best) best = d; }
    return best;
  }

  // ---------------------------------------------------------------------------
  // 7. Elementos
  // ---------------------------------------------------------------------------
  function copiaProfunda(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  function crearElemento(esc, tipo, x, z, props) {
    const def = TIPOS[tipo];
    if (!def) throw new Error('Tipo de elemento desconocido: ' + tipo);
    const el = {
      id: nuevoId(esc, tipo.slice(0, 3)), tipo,
      nombre: (props && props.nombre) || def.nombre,
      x: +x || 0, y: 0, z: +z || 0, rotY: 0, escala: 1,
      props: Object.assign(copiaProfunda(def.props), copiaProfunda(props || {}))
    };
    delete el.props.nombre;
    if (tipo === 'pueblo') {
      if (!el.props.cfg) el.props.cfg = cfgPuebloPorDefecto(hashTexto(el.id + esc.semilla), 3);
      if (!props || props.radio == null) el.props.radio = radioPueblo(el.props.cfg.size);
    }
    if (tipo === 'mazmorra' && !el.props.dungeon) el.props.dungeon = { id: el.id, name: el.nombre, nivel: el.props.nivel };
    if (def.forma === 'area' && el.props.semilla === 1) el.props.semilla = 1 + (hashTexto(el.id + esc.id) % 99998);
    esc.elementos.push(el);
    return el;
  }
  function buscarElemento(esc, id) { return esc.elementos.find(e => e.id === id) || null; }
  function buscarCamino(esc, id) { return esc.caminos.find(c => c.id === id) || null; }
  function quitar(esc, id) {
    const a = esc.elementos.length, b = esc.caminos.length;
    esc.elementos = esc.elementos.filter(e => e.id !== id);
    esc.caminos = esc.caminos.filter(c => c.id !== id);
    return a !== esc.elementos.length || b !== esc.caminos.length;
  }
  function duplicarElemento(esc, id) {
    const e = buscarElemento(esc, id);
    if (!e) return null;
    const n = copiaProfunda(e);
    n.id = nuevoId(esc, e.tipo.slice(0, 3));
    n.x += 6; n.z += 6;
    esc.elementos.push(n);
    return n;
  }
  function radioElemento(el) {
    const p = el.props || {};
    if (p.radio) return p.radio * (el.escala || 1);
    switch (el.tipo) {
      case 'caja': case 'plataforma': return Math.hypot(p.ancho || 4, p.fondo || 4) / 2 * (el.escala || 1);
      case 'rampa': return Math.hypot(p.ancho || 8, p.largo || 12) / 2 * (el.escala || 1);
      case 'muro': return (p.largo || 20) / 2 * (el.escala || 1);
      case 'roca': return (p.tam || 3) * (el.escala || 1);
      case 'meta': case 'checkpoint': return (p.ancho || 12) / 2;
      default: return 3 * (el.escala || 1);
    }
  }

  // --- Lagos: vaso de orilla irregular excavado en el terreno ---
  function excavarLago(esc, el) {
    const t = esc.terreno, r = t.res, p = paso(esc), R = el.props.radio;
    const N = crearRuido((el.props.forma || 1) * 977 + 3);
    const rr = a => R * (0.78 + 0.34 * (N.fbm(Math.cos(a) * 1.4 + 5, Math.sin(a) * 1.4 + 5, 3) * 0.5 + 0.5));
    // nivel del agua: un poco por debajo del suelo más bajo de la orilla, para que no se salga
    let minOrilla = Infinity, suma = 0;
    for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2, x = el.x + Math.cos(a) * rr(a), z = el.z + Math.sin(a) * rr(a); const h = alturaEn(esc, x, z); minOrilla = Math.min(minOrilla, h); suma += h; }
    const W = Math.max(minOrilla, suma / 32 - 2) - 0.35;
    const prof = clamp(R * 0.07, 1.2, 6);
    const reg = regionPincel(esc, el.x, el.z, R * 2);
    const rios = esc.caminos.filter(c => esRio(c) && c.puntos.length >= 2).map(c => ({ c, mu: muestrearCamino(c, 3) }));
    const enRio = (x, z) => rios.some(o => distanciaACamino(o.c, x, z, o.mu) < o.c.ancho * 1.2);
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p, dx = x - el.x, dz = z - el.z;
      const dd = Math.hypot(dx, dz), tt = dd / rr(Math.atan2(dz, dx));
      const enDisco = dd < R * 1.4; // hasta donde se dibuja el agua del lago
      if (tt > 1.75 && !enDisco) continue;
      const k = j * r + i, h = t.alturas[k];
      if (tt < 1) {
        // vaso: hondo en el centro y subiendo suave hasta la orilla (justo por debajo del agua)
        t.alturas[k] = Math.min(h, W - 0.15 - prof * Math.pow(1 - tt * tt, 0.8));
      } else if (tt < 1.35) {
        // orilla: del nivel del agua al terreno, en suave
        const orilla = lerp(W + 0.08, h, suave((tt - 1) / 0.35));
        t.alturas[k] = h > W + 0.08 ? Math.min(h, orilla) : (enRio(x, z) ? h : W + 0.08); // reborde que contiene el agua, salvo donde entra un río
      } else if (h < W + 0.1 && !enRio(x, z)) {
        // más reborde donde el terreno baja por fuera (entero mientras quede dentro del disco de agua)
        t.alturas[k] = lerp(W + 0.1, h, enDisco ? 0 : suave(clamp((tt - 1.35) / 0.4, 0, 1)));
      }
      if (!t.materiales[k] && tt > 0.75 && tt < 1.15) t.materiales[k] = 5; // arena en la orilla
      else if (!t.materiales[k] && tt <= 0.75) t.materiales[k] = 8;      // barro en el fondo
    }
    el.props.nivel = Math.round((W - alturaEn(esc, el.x, el.z)) * 100) / 100;
    return reg;
  }

  // --- Puentes sobre caminos ---
  // Cruces de caminos con riachuelos: [{ camino, rio, d (m en el camino), x, z, dx, dz (dirección del camino) }]
  function crucesCaminoRio(esc) {
    const out = [];
    const rios = esc.caminos.filter(c => esRio(c) && c.puntos.length >= 2);
    for (const c of esc.caminos) {
      if (esRio(c) || c.puntos.length < 2) continue;
      const mc = muestrearCamino(c, 2);
      for (const rio of rios) {
        const mr = muestrearCamino(rio, 2);
        for (let a = 0; a + 1 < mc.length; a++) for (let b = 0; b + 1 < mr.length; b++) {
          const p = mc[a], q = mc[a + 1], u = mr[b], v = mr[b + 1];
          const d1x = q.x - p.x, d1z = q.z - p.z, d2x = v.x - u.x, d2z = v.z - u.z;
          const den = d1x * d2z - d1z * d2x;
          if (Math.abs(den) < 1e-9) continue;
          const s1 = ((u.x - p.x) * d2z - (u.z - p.z) * d2x) / den, s2 = ((u.x - p.x) * d1z - (u.z - p.z) * d1x) / den;
          if (s1 < 0 || s1 > 1 || s2 < 0 || s2 > 1) continue;
          const l = Math.hypot(d1x, d1z) || 1;
          const x = p.x + d1x * s1, z = p.z + d1z * s1;
          if (out.some(o => o.camino === c && o.rio === rio && Math.hypot(o.x - x, o.z - z) < 5)) continue; // el mismo cruce en el borde de dos tramos
          out.push({ camino: c, rio, d: p.d + (q.d - p.d) * s1, x, z, dx: d1x / l, dz: d1z / l });
        }
      }
    }
    return out;
  }
  // Coloca un puente en el camino más cercano: centrado, a lo largo de él, ancho como el camino y largo para cubrir el
  // cauce; la base a la altura de las orillas. Devuelve el camino o null.
  function ajustarPuenteACamino(esc, el, rioAncho) {
    let best = null;
    for (const c of esc.caminos) {
      if (esRio(c) || c.puntos.length < 2) continue;
      const pr = proyectarEnCamino(c, el.x, el.z);
      if (pr && pr.dist < Math.max(12, c.ancho) && (!best || pr.dist < best.pr.dist)) best = { c, pr };
    }
    if (!best) return null;
    const { c, pr } = best, def = PUENTES[el.props.modelo] || PUENTES.romano;
    const mu = muestrearCamino(c, 1);
    let k = mu.findIndex(m => m.d >= pr.d); if (k < 1) k = 1;
    const dx = mu[k].x - mu[k - 1].x, dz = mu[k].z - mu[k - 1].z, l = Math.hypot(dx, dz) || 1;
    el.x = Math.round(pr.x * 10) / 10; el.z = Math.round(pr.z * 10) / 10;
    el.rotY = Math.round(Math.atan2(-dz / l, dx / l) * 1800 / Math.PI) / 10;
    el.props.camino = c.id;
    if (!el.props.ancho) el.props.ancho = Math.max(def.calzada, c.ancho + 1);
    if (!el.props.largo) el.props.largo = Math.max(def.vano, (rioAncho || 5) * 2.2 + 8);
    const L = el.props.largo / 2;
    const hA = alturaEn(esc, el.x - dx / l * L, el.z - dz / l * L), hB = alturaEn(esc, el.x + dx / l * L, el.z + dz / l * L);
    el.y = Math.round((Math.max(hA, hB) - 0.2 - alturaEn(esc, el.x, el.z)) * 100) / 100;
    return c;
  }
  // Pone un puente en cada cruce de camino y riachuelo que no lo tenga. modelos: lista de modelos a repartir;
  // vados: cuántos cruces (los primeros de cada camino) se dejan como vado. Devuelve los puentes nuevos.
  function ponerPuentes(esc, opts) {
    opts = opts || {};
    const modelos = opts.modelos || ['romano'];
    const nuevos = [];
    let n = 0;
    const cruces = crucesCaminoRio(esc).sort((a, b) => a.camino === b.camino ? a.d - b.d : 0);
    const vistos = new Map();
    for (const cr of cruces) {
      const ya = esc.elementos.some(e => e.tipo === 'puente' && Math.hypot(e.x - cr.x, e.z - cr.z) < 15);
      const iC = (vistos.get(cr.camino.id) || 0); vistos.set(cr.camino.id, iC + 1);
      if (ya || iC < (opts.vados || 0)) continue;
      const el = crearElemento(esc, 'puente', cr.x, cr.z, { modelo: modelos[n++ % modelos.length], nombre: 'Puente ' + (esc.elementos.filter(e => e.tipo === 'puente').length + 1) });
      ajustarPuenteACamino(esc, el, cr.rio.ancho);
      nuevos.push(el);
    }
    return nuevos;
  }
  // Tramos de un camino que van por un puente: [{ d0, d1, alto (altura del tablero en los extremos), rampa, arco }]
  function puentesDeCamino(esc, c) {
    const out = [];
    for (const el of esc.elementos) {
      if (el.tipo !== 'puente' || el.props.camino !== c.id) continue;
      const def = PUENTES[el.props.modelo] || PUENTES.romano;
      const pr = proyectarEnCamino(c, el.x, el.z);
      if (!pr || pr.dist > c.ancho) continue;
      const L = (el.props.largo || def.vano) / 2;
      out.push({
        d0: pr.d - L, d1: pr.d + L,
        alto: alturaEn(esc, el.x, el.z) + (el.y || 0) + def.extremo,
        arco: Math.max(0, def.centro - def.extremo),
        rampa: Math.max(4, def.extremo * 3)
      });
    }
    return out;
  }

  // Terraplenes de los puentes de un camino: sube el terreno del camino antes y después de cada puente hasta la altura
  // del tablero, con una pendiente suave (como mucho «pendiente», 7 % por defecto). Sin ellos el camino tiene que subir
  // al tablero en unos pocos metros (una rampa de salto). El terreno bajo el puente (el cauce) no se toca.
  // opts: los de ajustarTerrenoACamino (su perfil y respetar se combinan con los de los puentes). Sin puentes: null.
  function terraplenesPuentes(esc, c, opts) {
    opts = opts || {};
    const pu = puentesDeCamino(esc, c);
    if (!pu.length) return null;
    const mu = muestrearCamino(c, 2), total = mu[mu.length - 1].d;
    const pend = opts.pendiente || 0.07;
    const largos = pu.map(b => {
      const sube = d => { const q = puntoEnD(mu, d, c.cerrado); return Math.max(0, b.alto - alturaEn(esc, q.x, q.z)); };
      return { b, antes: clamp(sube(b.d0 - 6) / pend, 12, 90), despues: clamp(sube(b.d1 + 6) / pend, 12, 90) };
    });
    const dist = (d, a) => { let x = d - a; if (c.cerrado) x = ((x % total) + total * 1.5) % total - total / 2; return x; };
    const perfil = (d, y) => {
      if (opts.perfil) y = opts.perfil(d, y);
      for (const { b, antes, despues } of largos) {
        const r0 = dist(d, b.d0), r1 = dist(d, b.d1);
        let f = 0;
        if (r0 < 0 && r0 > -antes) f = suave(1 + r0 / antes);
        else if (r1 > 0 && r1 < despues) f = suave(1 - r1 / despues);
        else if (r0 >= 0 && r1 <= 0) f = 1;
        if (f > 0) y = Math.max(y, lerp(y, b.alto - 0.1, f));
      }
      return y;
    };
    const respetar = d => (opts.respetar && opts.respetar(d)) || largos.some(({ b }) => dist(d, b.d0) > -1.5 && dist(d, b.d1) < 1.5);
    return ajustarTerrenoACamino(esc, c, Object.assign({}, opts, { perfil, respetar }));
  }
  function puntoEnD(mu, d, cerrado) {
    const total = mu[mu.length - 1].d;
    if (cerrado) d = ((d % total) + total) % total; else d = clamp(d, 0, total);
    let a = 0, b = mu.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (mu[m].d < d) a = m; else b = m; }
    const t = (d - mu[a].d) / Math.max(1e-6, mu[b].d - mu[a].d);
    return { x: lerp(mu[a].x, mu[b].x, t), z: lerp(mu[a].z, mu[b].z, t) };
  }

  // Nivel del agua en (x, z) combinando mar/plano global, lagos y riachuelos (-Infinity si está seco)
  const cacheNivelesRio = new WeakMap();
  function aguaEn(esc, x, z) {
    let nivel = -Infinity;
    const ag = esc.terreno.agua;
    if (ag && ag.activa) nivel = Math.max(nivel, ag.nivel);
    for (const el of esc.elementos || []) {
      if (el.tipo !== 'lago') continue;
      const r = (el.props && el.props.radio || 30) * 1.25;
      if (Math.hypot(x - el.x, z - el.z) <= r) {
        nivel = Math.max(nivel, alturaEn(esc, el.x, el.z) + (el.props && el.props.nivel || 0) + 0.05);
      }
    }
    for (const c of esc.caminos || []) {
      if (!esRio(c) || !c.puntos || c.puntos.length < 2) continue;
      let cache = cacheNivelesRio.get(c);
      const firma = JSON.stringify(c.puntos) + c.ancho;
      if (!cache || cache.firma !== firma) {
        const mu = muestrearCamino(c, 2);
        cache = { firma, mu, niv: nivelesRio(esc, c, mu) };
        cacheNivelesRio.set(c, cache);
      }
      const pr = proyectarEnCamino(c, x, z, cache.mu);
      if (pr && pr.dist <= c.ancho * 0.72) {
        let best = 0, bestD = Infinity;
        for (let k = 0; k < cache.mu.length; k++) {
          const dd = Math.abs(cache.mu[k].d - pr.d);
          if (dd < bestD) { bestD = dd; best = k; }
        }
        nivel = Math.max(nivel, cache.niv[best]);
      }
    }
    return nivel;
  }

  // Altura real de conducción en (x, z), teniendo en cuenta la rasante de puentes y rampas
  function alturaCalzadaEn(esc, x, z) {
    const yTerreno = alturaEn(esc, x, z);
    const hit = caminoEn(esc, x, z);
    if (!hit || esRio(hit.camino)) {
      return { y: yTerreno, enPuente: false, superficie: null, camino: null, d: 0 };
    }
    const puentes = puentesDeCamino(esc, hit.camino);
    let y = yTerreno, enPuente = false;
    if (puentes.length) {
      let mejor = null;
      for (const b of puentes) {
        const fuera = hit.d < b.d0 ? b.d0 - hit.d : hit.d > b.d1 ? hit.d - b.d1 : 0;
        if (fuera > b.rampa) continue;
        const t = 1 - fuera / b.rampa;
        const f = t * t * (3 - 2 * t);
        if (!mejor || f > mejor.f) {
          const extra = (fuera === 0 && b.d1 > b.d0) ? Math.sin(Math.PI * clamp((hit.d - b.d0) / (b.d1 - b.d0), 0, 1)) * (b.arco || 0) : 0;
          mejor = { alto: b.alto + extra, f, fuera };
        }
      }
      if (mejor) {
        const yTab = lerp(yTerreno, mejor.alto + 0.08, mejor.f);
        if (yTab > y) y = yTab;
        if (mejor.fuera === 0) enPuente = true;
      }
    }
    return { y, enPuente, superficie: enPuente ? 'piedra' : hit.tipo, camino: hit.camino, d: hit.d };
  }

  // --- Salidas del pueblo y caminos del escenario ---
  // El Creador de Pueblos hace cada salida como una calle recta desde la plaza hasta el borde de su terreno (un
  // cuadrado de lado max(240, (42 + 14·size + 65)·2) m), girado cfg.rotation grados. Ángulos locales con atan2(z, x).
  function mitadTerrenoPueblo(cfg) { return Math.max(240, (42 + 14 * ((cfg && cfg.size) || 3) + 65) * 2) / 2; }
  function puntoSalidaPueblo(el, angulo) {
    const cfg = el.props.cfg || {}, r = (cfg.rotation || 0) * Math.PI / 180, a = angulo * Math.PI / 180, h = mitadTerrenoPueblo(cfg);
    // la calle de salida llega hasta el borde del cuadrado: en diagonal, más lejos
    const lado = h / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    const lx = Math.cos(a) * lado, lz = Math.sin(a) * lado;
    return { x: el.x + lx * Math.cos(r) - lz * Math.sin(r), z: el.z + lx * Math.sin(r) + lz * Math.cos(r) };
  }
  function anguloLocalPueblo(el, x, z) {
    const r = ((el.props.cfg && el.props.cfg.rotation) || 0) * Math.PI / 180, dx = x - el.x, dz = z - el.z;
    const lx = dx * Math.cos(r) + dz * Math.sin(r), lz = -dx * Math.sin(r) + dz * Math.cos(r);
    return Math.round((((Math.atan2(lz, lx) * 180 / Math.PI) % 360 + 360) % 360) * 10) / 10;
  }
  // ¿Está (x, z) dentro del cuadrado de terreno del pueblo (donde mandan sus calles)?
  function dentroTerrenoPueblo(el, x, z, margen) {
    const cfg = el.props.cfg; if (!cfg) return false;
    const r = (cfg.rotation || 0) * Math.PI / 180, dx = x - el.x, dz = z - el.z;
    const lx = dx * Math.cos(r) + dz * Math.sin(r), lz = -dx * Math.sin(r) + dz * Math.cos(r);
    const h = mitadTerrenoPueblo(cfg) - (margen || 0);
    return Math.abs(lx) < h && Math.abs(lz) < h;
  }
  // Un camino que pasa por el pueblo: entra por una salida, rodea la plaza y sale por otra. Pone esas dos salidas al
  // pueblo y cambia los puntos del camino que quedaban dentro por el recorrido por sus calles. Devuelve true si lo hace.
  function atravesarPueblo(esc, el, c) {
    const cfg = el.props.cfg; if (!cfg || c.puntos.length < 2) return false;
    const mu = muestrearCamino(c, 2), n = mu.length;
    let k0 = 0;
    mu.forEach((m, k) => { if (Math.hypot(m.x - el.x, m.z - el.z) < Math.hypot(mu[k0].x - el.x, mu[k0].z - el.z)) k0 = k; });
    if (!dentroTerrenoPueblo(el, mu[k0].x, mu[k0].z)) return false;
    let a = k0, b = k0;
    while (a > 0 && dentroTerrenoPueblo(el, mu[a].x, mu[a].z)) a--;
    while (b < n - 1 && dentroTerrenoPueblo(el, mu[b].x, mu[b].z)) b++;
    if (dentroTerrenoPueblo(el, mu[a].x, mu[a].z) || dentroTerrenoPueblo(el, mu[b].x, mu[b].z)) return false; // pasa por la salida: no
    const angA = anguloLocalPueblo(el, mu[a].x, mu[a].z), angB = anguloLocalPueblo(el, mu[b].x, mu[b].z);
    cfg.exits = [{ angle: angA, gate: null, to: c.nombre, roadId: c.id }, { angle: angB, gate: null, to: c.nombre, roadId: c.id }];
    // recorrido por dentro: borde → calle de salida → alrededor de la plaza (radio 11 m) → calle de salida → borde
    const r = (cfg.rotation || 0) * Math.PI / 180;
    const polar = (angDeg, dist) => { const t = angDeg * Math.PI / 180, lx = Math.cos(t) * dist, lz = Math.sin(t) * dist; return { x: el.x + lx * Math.cos(r) - lz * Math.sin(r), z: el.z + lx * Math.sin(r) + lz * Math.cos(r) }; };
    let delta = ((angB - angA + 540) % 360) - 180;
    const dentro = [puntoSalidaPueblo(el, angA), polar(angA, 30), polar(angA, 13)];
    const pasos = Math.max(2, Math.ceil(Math.abs(delta) / 45));
    for (let k = 1; k < pasos; k++) dentro.push(polar(angA + delta * k / pasos, 11));
    dentro.push(polar(angB, 13), polar(angB, 30), puntoSalidaPueblo(el, angB));
    const dA = mu[a].d, dB = mu[b].d;
    const dP = c.puntos.map(p => proyectarEnCamino(c, p.x, p.z, mu).d);
    const antes = c.puntos.filter((p, i) => dP[i] <= dA), despues = c.puntos.filter((p, i) => dP[i] >= dB);
    const red = p => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
    c.puntos = antes.concat(dentro.map(red), despues);
    return true;
  }

  // Une los caminos que llegan al pueblo con sus salidas. desdeSalidas = true: los caminos van a las salidas que ya
  // tiene el pueblo (las elegidas en el Creador de Pueblos); si no, se crean salidas donde llegan los caminos.
  // Devuelve cuántos caminos se han conectado.
  function conectarCaminosPueblo(esc, el, opts) {
    opts = opts || {};
    const cfg = el.props.cfg; if (!cfg) return 0;
    const h = mitadTerrenoPueblo(cfg), dentroT = p => { const a = anguloLocalPueblo(el, p.x, p.z) * Math.PI / 180; const lado = h / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return Math.hypot(p.x - el.x, p.z - el.z) < lado * 0.995; };
    const usarSalidas = opts.desdeSalidas && Array.isArray(cfg.exits) && cfg.exits.length;
    const nuevas = [];
    let n = 0;
    for (const c of esc.caminos) {
      if (esRio(c) || c.puntos.length < 2) continue;
      for (const fin of [0, 1]) {
        const pts = fin ? c.puntos.slice().reverse() : c.puntos.slice();
        if (!dentroT(pts[0])) continue;
        const j = pts.findIndex(p => !dentroT(p));
        if (j < 0) continue; // el camino está entero dentro del pueblo
        const fuera = pts[j];
        let q, ang;
        if (usarSalidas) {
          let best = null;
          for (const e of cfg.exits) { const pq = puntoSalidaPueblo(el, e.angle); const d = Math.hypot(pq.x - fuera.x, pq.z - fuera.z); if (!best || d < best.d) best = { d, pq, e }; }
          q = best.pq; ang = best.e.angle; best.e.roadId = c.id; best.e.to = c.nombre;
        } else {
          // dirección por la que llega el camino: del centro al primer punto de fuera
          ang = anguloLocalPueblo(el, fuera.x, fuera.z);
          q = puntoSalidaPueblo(el, ang);
          nuevas.push({ angle: ang, gate: null, to: c.nombre, roadId: c.id });
        }
        const resto = pts.slice(j);
        const nuevo = [{ x: Math.round(q.x * 10) / 10, z: Math.round(q.z * 10) / 10 }].concat(resto);
        c.puntos = fin ? nuevo.reverse() : nuevo;
        n++;
      }
    }
    if (!usarSalidas && nuevas.length) cfg.exits = nuevas;
    return n;
  }

  // Coloca un pueblo: allana su terreno. Devuelve la región cambiada.
  function prepararPueblo(esc, el) {
    if (el.tipo !== 'pueblo') return null;
    const cfg = el.props.cfg || (el.props.cfg = cfgPuebloPorDefecto(1, 3));
    el.props.radio = el.props.radio || radioPueblo(cfg.size);
    return allanarArea(esc, el.x, el.z, el.props.radio * 0.9).region;
  }

  // ---------------------------------------------------------------------------
  // 8. Plantillas
  // ---------------------------------------------------------------------------
  const PLANTILLAS = {};
  function registrarPlantilla(def) { PLANTILLAS[def.id] = def; return def; }

  function buscarSitio(esc, rng, filtro, intentos) {
    const m = esc.terreno.tam / 2;
    for (let k = 0; k < (intentos || 200); k++) {
      const x = rng.range(-m * 0.85, m * 0.85), z = rng.range(-m * 0.85, m * 0.85);
      if (filtro(x, z)) return { x, z };
    }
    return null;
  }
  function sobreAgua(esc, x, z, margen) { const a = esc.terreno.agua; return !a.activa || alturaEn(esc, x, z) > a.nivel + (margen || 0); }

  registrarPlantilla({ id: 'vacio', nombre: 'Lienzo vacío', icono: '⬜', desc: 'Suelo plano de hierba. Empieza desde cero.',
    aplicar(esc) { generarTerreno(esc, { tipo: 'plano', altura: 0 }); } });

  registrarPlantilla({ id: 'rpg', nombre: 'Mundo RPG', icono: '🏰', desc: 'Isla grande con montañas, pueblos unidos por caminos, zonas de combate, bosques y una mazmorra.',
    tam: 2048,
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 2, color: null };
      generarTerreno(esc, { tipo: 'isla', escala: 520, altura: 110, octavas: 6 });
      const pueblos = [];
      for (let k = 0; k < 4; k++) {
        const s = buscarSitio(esc, rng, (x, z) => {
          const h = alturaEn(esc, x, z);
          return h > 8 && h < 45 && pueblos.every(p => Math.hypot(p.x - x, p.z - z) > esc.terreno.tam * 0.22) && pendienteIdx(esc, Math.round(aRejilla(esc, x, z).gi), Math.round(aRejilla(esc, x, z).gj)) < 0.25;
        }, 600) || buscarSitio(esc, rng, (x, z) => sobreAgua(esc, x, z, 6), 400);
        if (!s) continue;
        const el = crearElemento(esc, 'pueblo', s.x, s.z, { nombre: ['Valdris', 'Lorrin', 'Ostmark', 'Elarion', 'Brennhal'][k], nivel: 1 + k * 5,
          cfg: cfgPuebloPorDefecto(rng.int(1, 99999), k === 0 ? 4 : rng.int(2, 3)) });
        el.props.radio = radioPueblo(el.props.cfg.size);
        prepararPueblo(esc, el);
        pueblos.push(el);
      }
      // Caminos entre pueblos seguidos y una mazmorra al final
      for (let k = 0; k + 1 < pueblos.length; k++) {
        const a = pueblos[k], b = pueblos[k + 1];
        const mx = (a.x + b.x) / 2 + rng.range(-80, 80), mz = (a.z + b.z) / 2 + rng.range(-80, 80);
        const c = crearCamino(esc, { tipo: 'tierra', ancho: 6, puntos: [{ x: a.x, z: a.z }, { x: mx, z: mz }, { x: b.x, z: b.z }], nombre: a.nombre + ' – ' + b.nombre });
        ajustarTerrenoACamino(esc, c);
        const z = crearElemento(esc, 'zona', mx + rng.range(-40, 40), mz + rng.range(-40, 40), { nombre: 'Zona ' + (k + 1), nivelMin: 1 + k * 5, nivelMax: 5 + k * 5, radio: 70,
          subtipo: k === pueblos.length - 2 ? 'jefe' : 'caza' });
        void z;
      }
      for (const p of pueblos) { prepararPueblo(esc, p); conectarCaminosPueblo(esc, p); }
      const alto = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > 55, 800);
      if (alto) crearElemento(esc, 'mazmorra', alto.x, alto.z, { nombre: 'Cripta de la montaña', nivel: 20 });
      for (let k = 0; k < 10; k++) {
        const s = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 6 && h < 50 && pueblos.every(p => Math.hypot(p.x - x, p.z - z) > p.props.radio + 60); });
        if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(40, 110), densidad: rng.range(3, 8) });
      }
      if (pueblos[0]) crearElemento(esc, 'inicio', pueblos[0].x + pueblos[0].props.radio * 0.3, pueblos[0].z);
    } });

  registrarPlantilla({ id: 'rally', nombre: 'Circuito de rally', icono: '🏎', desc: 'Colinas con un circuito de grava y asfalto que cruza un pueblo andaluz con su iglesia, barreras, riachuelos con puentes y un vado, lagos y bosques.',
    tam: 1536, bioma: 'templado',
    aplicar(esc, rng) {
      generarTerreno(esc, { tipo: 'colinas', escala: 380, altura: 45, octavas: 5 });
      const R = esc.terreno.tam * 0.3, n = 14, pts = [];
      const N = crearRuido(rng.int(1, 1e6));
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2;
        const rr = R * (0.72 + 0.45 * (N.ruido(Math.cos(a) * 1.3, Math.sin(a) * 1.3) * 0.5 + 0.5));
        pts.push({ x: Math.cos(a) * rr * 1.15, z: Math.sin(a) * rr * 0.85 });
      }
      const c = crearCamino(esc, { tipo: 'grava', ancho: 11, cerrado: true, puntos: pts, nombre: 'Circuito' });
      ajustarTerrenoACamino(esc, c, { margen: 12 });
      const m = esc.terreno.tam / 2;
      // Pueblo blanco andaluz EN la pista: el circuito entra por una salida, rodea la plaza y sale por la otra
      const cfgP = cfgPuebloPorDefecto(rng.int(1, 99999), 5); // grande: muchas casas
      Object.assign(cfgP, { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas', houseDensity: 100, maxFloors: 2, puestos: false, hasWalls: false, hasRiver: false, hasMagic: false, specialCount: 0, treeDensity: 35, relief: 0, rotation: 0 });
      const hP = mitadTerrenoPueblo(cfgP);
      let mu0 = muestrearCamino(c, 2);
      const total0 = mu0[mu0.length - 1].d;
      // el tramo más recto entre el 30 % y el 75 % de la vuelta (lejos de la salida)
      let mejor = null;
      for (const q of mu0) {
        if (q.d < total0 * 0.3 || q.d > total0 * 0.75) continue;
        const k = mu0.indexOf(q), A = mu0[Math.max(0, k - 40)], B = mu0[Math.min(mu0.length - 1, k + 40)];
        const recta = Math.hypot(B.x - A.x, B.z - A.z) / Math.max(1, B.d - A.d);
        if (!mejor || recta > mejor.recta) mejor = { q, recta };
      }
      const pueblo = crearElemento(esc, 'pueblo', Math.round(mejor.q.x), Math.round(mejor.q.z), { nombre: 'Villarrally', nivel: 1, cfg: cfgP });
      atravesarPueblo(esc, pueblo, c);
      prepararPueblo(esc, pueblo);
      ajustarTerrenoACamino(esc, c, { margen: 12 });
      prepararPueblo(esc, pueblo);
      // Iglesia de la Granada (Moguer): torre de 48 m, en el centro, junto a la plaza y con la fachada mirando a ella.
      // Ocupa un solar de 81 × 64 m (props.huella): el pueblo no pone casas, calles ni árboles ahí.
      const cfgPu = pueblo.props.cfg; // el elemento guarda su propia copia
      const HUELLA = [81, 64], dIg = 16.4 + 4 + HUELLA[1] / 2;
      const muP = muestrearCamino(c, 3).filter(q => Math.hypot(q.x - pueblo.x, q.z - pueblo.z) < hP);
      let ig = null;
      for (let k = 0; k < 24; k++) { // el lado de la plaza más lejos de la pista
        const a = k / 24 * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a);
        const cx = pueblo.x + ux * dIg, cz = pueblo.z + uz * dIg;
        let holgura = Infinity; // distancia de la pista al rectángulo del solar
        for (const q of muP) {
          const dx = q.x - cx, dz = q.z - cz, a1 = Math.abs(dx * ux + dz * uz) - HUELLA[1] / 2, a2 = Math.abs(-dx * uz + dz * ux) - HUELLA[0] / 2;
          holgura = Math.min(holgura, Math.hypot(Math.max(a1, 0), Math.max(a2, 0)) + Math.min(Math.max(a1, a2), 0));
        }
        if (!ig || holgura > ig.holgura) ig = { x: cx, z: cz, ux, uz, holgura };
      }
      allanarArea(esc, ig.x, ig.z, Math.hypot(HUELLA[0], HUELLA[1]) / 2 + 2, alturaEn(esc, pueblo.x, pueblo.z), 14);
      const iglesia = crearElemento(esc, 'glb', Math.round(ig.x), Math.round(ig.z), { nombre: 'Iglesia de Ntra. Sra. de la Granada (Moguer)', modelo: 'glb/edificios/iglesia_granada_moguer.glb', alturaObjetivo: 48, huella: HUELLA });
      iglesia.rotY = Math.round(Math.atan2(-ig.ux, -ig.uz) * 180 / Math.PI); // la fachada (+z del modelo) mira a la plaza
      // Lo que va a lo largo de la vuelta, con la pista ya pasando por el pueblo
      const mu = muestrearCamino(c, 2), total = mu[mu.length - 1].d;
      const enD = d => { let k = 0; while (k < mu.length - 1 && mu[k].d < d) k++; const a = mu[Math.max(0, k - 1)], b = mu[Math.min(mu.length - 1, k + 1)]; return { x: mu[k].x, z: mu[k].z, rot: Math.atan2(b.x - a.x, b.z - a.z) * 180 / Math.PI }; };
      const s0 = enD(4);
      const meta = crearElemento(esc, 'meta', s0.x, s0.z, { ancho: 16 }); meta.rotY = s0.rot;
      const ini = crearElemento(esc, 'inicio', enD(total - 14).x, enD(total - 14).z); ini.rotY = s0.rot;
      const enPueblo = d => { const p = enD(d); return dentroTerrenoPueblo(pueblo, p.x, p.z, -20); };
      for (let k = 1; k <= 5; k++) { let d = total * k / 6; while (enPueblo(d) && d < total - 30) d += 20; const p = enD(d); const cp = crearElemento(esc, 'checkpoint', p.x, p.z, { orden: k, ancho: 15, nombre: 'Control ' + k }); cp.rotY = p.rot; }
      // Superficie mixta: un tramo de asfalto y un charco de barro (fuera del pueblo)
      let r1 = Math.round(total * 0.12), r2 = Math.round(total * 0.27);
      c.tramos.push({ desde: r1, hasta: r2, tipo: 'asfalto' }, { desde: Math.round(total * 0.86), hasta: Math.round(total * 0.89), tipo: 'barro' });
      // Barreras: neumáticos en la salida, guardarraíl en el asfalto, cinta para el público y paja en dos controles
      // (dentro del pueblo no se ponen: allí mandan sus calles)
      const red = v => Math.round(v);
      c.barreras.push(
        { tipo: 'neumaticos', lado: 'ambos', desde: red(total - 40), hasta: 40, separacion: 1.2 },
        { tipo: 'guardarrail', lado: 'ambos', desde: r1, hasta: r2, separacion: 0.8 },
        { tipo: 'cinta', lado: 'ambos', desde: 45, hasta: r1 - 5, separacion: 5 },
        { tipo: 'cinta', lado: 'ambos', desde: r2 + 5, hasta: red(total - 45), separacion: 5 },
        { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 2 / 6 - 18), hasta: red(total * 2 / 6 + 18), separacion: 1.5 },
        { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 5 / 6 - 18), hasta: red(total * 5 / 6 + 18), separacion: 1.5 },
        { tipo: 'valla_publi', lado: 'izq', desde: 12, hasta: 36, separacion: 3 });
      const cercaIglesia = (x, z) => Math.hypot(x - ig.x, z - ig.z) < 70;
      // Riachuelo de un lado a otro del mapa, lejos del pueblo: cruza la pista por dos vados
      const N2 = crearRuido(rng.int(1, 1e6));
      const zR = pueblo.z > 0 ? -m * 0.5 : m * 0.5, rpts = [];
      for (let k = 0; k <= 10; k++) {
        const x = -m * 0.97 + k * m * 0.194;
        rpts.push({ x, z: zR + N2.ruido(k * 0.6, 3.3) * m * 0.12 });
      }
      if (alturaEn(esc, rpts[0].x, rpts[0].z) < alturaEn(esc, rpts[rpts.length - 1].x, rpts[rpts.length - 1].z)) rpts.reverse(); // nace en el lado alto
      const rio = crearCamino(esc, { tipo: 'riachuelo', ancho: 5, nombre: 'Riachuelo', puntos: rpts });
      ajustarTerrenoACamino(esc, rio);
      // Lagos de tres tamaños, y un segundo riachuelo que baja desde lo alto hasta el más grande
      const lagos = [];
      for (const R of [70, 40, 22]) {
        const s2 = buscarSitio(esc, rng, (x, z) => Math.abs(x) < m - R * 1.6 && Math.abs(z) < m - R * 1.6 && distanciaACamino(c, x, z, mu) > R * 1.5 + 20 &&
          Math.hypot(x - pueblo.x, z - pueblo.z) > hP + R * 1.5 && !cercaIglesia(x, z) && distanciaACamino(rio, x, z) > R * 1.5 + 10 && lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.8), 1500);
        if (!s2) continue;
        const lago = crearElemento(esc, 'lago', s2.x, s2.z, { radio: R, nombre: R > 50 ? 'Lago grande' : R > 30 ? 'Lago' : 'Charca', forma: rng.int(1, 99999) });
        excavarLago(esc, lago);
        lagos.push(lago);
      }
      let rio2 = null;
      if (lagos[0]) {
        const L = lagos[0];
        let alto = null;
        for (let k = 0; k < 300; k++) {
          const a = rng.next() * Math.PI * 2, d = rng.range(m * 0.45, m * 0.8), x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d;
          if (Math.abs(x) > m * 0.95 || Math.abs(z) > m * 0.95 || Math.hypot(x - pueblo.x, z - pueblo.z) < hP + 30) continue;
          const h = alturaEn(esc, x, z);
          if (!alto || h > alto.h) alto = { x, z, h };
        }
        if (alto) {
          const pts2 = [];
          for (let k = 0; k <= 6; k++) {
            const f = k / 6, x = alto.x + (L.x - alto.x) * f, z = alto.z + (L.z - alto.z) * f;
            const off = k > 0 && k < 6 ? N2.ruido(k * 0.8, 9.1) * 60 : 0, dx = L.x - alto.x, dz = L.z - alto.z, dl = Math.hypot(dx, dz) || 1;
            pts2.push({ x: x - dz / dl * off, z: z + dx / dl * off });
          }
          rio2 = crearCamino(esc, { tipo: 'riachuelo', ancho: 3.5, nombre: 'Arroyo del lago', puntos: pts2 });
          ajustarTerrenoACamino(esc, rio2);
          excavarLago(esc, L); // que el arroyo desemboque en el lago
        }
      }
      // Puentes donde los caminos cruzan los riachuelos (el muelle de Riotinto el primero); un cruce de la pista queda como vado
      const puentes = ponerPuentes(esc, { modelos: ['riotinto', 'romano', 'madera', 'torreon', 'muelle'] });
      const dePista = puentes.filter(pu => pu.props.camino === c.id);
      if (dePista.length > 1) quitar(esc, dePista[dePista.length - 1].id);
      const libre = (x, z) => distanciaACamino(c, x, z, mu) > 45 && Math.hypot(x - pueblo.x, z - pueblo.z) > hP + 25 && !cercaIglesia(x, z) && distanciaACamino(rio, x, z) > 15 &&
        (!rio2 || distanciaACamino(rio2, x, z) > 12) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.4 + 10);
      for (let k = 0; k < 14; k++) {
        const s = buscarSitio(esc, rng, libre);
        if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(30, 80), densidad: rng.range(4, 10), especie: rng.pick(['pinsapo', 'pino_pinonero', 'mixto']) });
      }
      for (let k = 0; k < 8; k++) {
        const s = buscarSitio(esc, rng, (x, z) => { const d = distanciaACamino(c, x, z, mu); return d > 12 && d < 30 && Math.hypot(x - pueblo.x, z - pueblo.z) > hP && !cercaIglesia(x, z); });
        if (s) crearElemento(esc, 'rocas', s.x, s.z, { radio: 10, cantidad: 8, tamMax: 2.5 });
      }
    } });

  // Generador compartido para variantes temáticas de rally pensadas para jugabilidad y calidad visual
  function construirCircuitoRally(esc, rng, cfg) {
    if (cfg.agua) esc.terreno.agua = Object.assign({ activa: true, nivel: 0, color: null }, cfg.agua);
    if (cfg.bordes) esc.terreno.bordes = cfg.bordes;
    if (cfg.ambiente) Object.assign(esc.ambiente, cfg.ambiente);
    generarTerreno(esc, cfg.terreno);

    const m = esc.terreno.tam / 2;
    const R = esc.terreno.tam * (cfg.radioFactor || 0.30);
    const n = cfg.nPuntos || 16;
    const N = crearRuido(rng.int(1, 1e6));
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2;
      const onda = N.ruido(Math.cos(a) * (cfg.frecForma || 1.4), Math.sin(a) * (cfg.frecForma || 1.4)) * 0.5 + 0.5;
      const rr = R * (0.68 + (cfg.amplitudForma || 0.46) * onda);
      let x = Math.cos(a) * rr * (cfg.xFactor || 1.12);
      let z = Math.sin(a) * rr * (cfg.zFactor || 0.88);
      if (cfg.elevMinima != null && alturaEn(esc, x, z) < cfg.elevMinima) {
        // En islas/costa, asegura tierra firme antes de trazar la pista
        allanarArea(esc, x, z, 28, cfg.elevMinima + 1.4, 34);
      }
      pts.push({ x, z });
    }

    const c = crearCamino(esc, {
      tipo: cfg.tipoCamino || 'grava',
      ancho: cfg.ancho || 11,
      cerrado: true,
      bordes: Boolean(cfg.bordesCamino),
      puntos: pts,
      nombre: cfg.nombreCamino || 'Circuito'
    });
    if (cfg.elevMinima != null) {
      for (const p of muestrearCamino(c, 16)) {
        if (alturaEn(esc, p.x, p.z) < cfg.elevMinima) {
          allanarArea(esc, p.x, p.z, 20, cfg.elevMinima + 0.9, 26);
        }
      }
    }
    ajustarTerrenoACamino(esc, c, { margen: cfg.margen || 13 });

    // Pueblo opcional en el tramo más recto entre 30% y 72%
    let pueblo = null, hP = 0;
    if (cfg.pueblo) {
      const cfgP = cfgPuebloPorDefecto(rng.int(1, 99999), cfg.pueblo.size || 4);
      Object.assign(cfgP, {
        style: cfg.pueblo.style || 'european',
        casas: cfg.pueblo.casas || 'glb',
        trazado: cfg.pueblo.trazado || 'variado',
        houseDensity: 90, maxFloors: 2, puestos: false, hasWalls: false, hasRiver: false, hasMagic: false, specialCount: 0,
        treeDensity: cfg.pueblo.treeDensity ?? 30, relief: 0, rotation: 0
      });
      hP = mitadTerrenoPueblo(cfgP);
      const mu0 = muestrearCamino(c, 2), total0 = mu0[mu0.length - 1].d;
      let mejor = null;
      for (let k = 0; k < mu0.length; k++) {
        const q = mu0[k];
        if (q.d < total0 * 0.30 || q.d > total0 * 0.72) continue;
        const A = mu0[Math.max(0, k - 36)], B = mu0[Math.min(mu0.length - 1, k + 36)];
        const recta = Math.hypot(B.x - A.x, B.z - A.z) / Math.max(1, B.d - A.d);
        if (!mejor || recta > mejor.recta) mejor = { q, recta };
      }
      if (mejor) {
        pueblo = crearElemento(esc, 'pueblo', Math.round(mejor.q.x), Math.round(mejor.q.z), { nombre: cfg.pueblo.nombre || 'Aldea', nivel: 1, cfg: cfgP });
        atravesarPueblo(esc, pueblo, c);
        prepararPueblo(esc, pueblo);
        ajustarTerrenoACamino(esc, c, { margen: cfg.margen || 13 });
        prepararPueblo(esc, pueblo);
      }
    }

    const mu = muestrearCamino(c, 2), total = mu[mu.length - 1].d;
    const enD = d => {
      let k = 0; while (k < mu.length - 1 && mu[k].d < d) k++;
      const a = mu[Math.max(0, k - 1)], b = mu[Math.min(mu.length - 1, k + 1)];
      return { x: mu[k].x, z: mu[k].z, rot: Math.atan2(b.x - a.x, b.z - a.z) * 180 / Math.PI };
    };
    const s0 = enD(4);
    crearElemento(esc, 'meta', s0.x, s0.z, { ancho: 16 }).rotY = s0.rot;
    const pIni = enD(total - 14);
    crearElemento(esc, 'inicio', pIni.x, pIni.z).rotY = s0.rot;

    const enPueblo = d => {
      if (!pueblo) return false;
      const p = enD(d);
      return dentroTerrenoPueblo(pueblo, p.x, p.z, -20);
    };
    for (let k = 1; k <= 5; k++) {
      let d = total * k / 6;
      while (enPueblo(d) && d < total - 35) d += 22;
      const p = enD(d);
      crearElemento(esc, 'checkpoint', p.x, p.z, { orden: k, ancho: 15, nombre: 'Control ' + k }).rotY = p.rot;
    }

    const red = v => Math.round(v);
    for (const tr of (cfg.tramos || [])) {
      const d0 = red(total * tr.desdeF), d1 = red(total * tr.hastaF);
      c.tramos.push({ desde: d0, hasta: d1, tipo: tr.tipo });
      if (tr.barrera) {
        c.barreras.push({ tipo: tr.barrera, lado: 'ambos', desde: d0, hasta: d1, separacion: 0.9 });
      }
    }
    c.barreras.push(
      { tipo: cfg.barreraSalida || 'neumaticos', lado: 'ambos', desde: red(total - 38), hasta: 38, separacion: 1.2 },
      { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 2 / 6 - 16), hasta: red(total * 2 / 6 + 16), separacion: 1.4 },
      { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 5 / 6 - 16), hasta: red(total * 5 / 6 + 16), separacion: 1.4 },
      { tipo: 'valla_publi', lado: 'izq', desde: 12, hasta: 34, separacion: 3 }
    );
    if (cfg.barreraLateral) {
      c.barreras.push({ tipo: cfg.barreraLateral, lado: 'ambos', desde: 44, hasta: red(total - 44), separacion: 3.8 });
    }

    // Riachuelo(s) cruzando la pista en un sector alejado del pueblo (para garantizar puente + vado)
    let rio = null, rio2 = null;
    if (cfg.rioDesdeCentro) {
      // En islas: nacen en el interior alto y bajan hacia el mar cruzando el circuito costero
      let pico = { x: 0, z: 0, h: alturaEn(esc, 0, 0) };
      for (let k = 0; k < 40; k++) {
        const a = k / 40 * Math.PI * 2, x = Math.cos(a) * R * 0.35, z = Math.sin(a) * R * 0.35;
        const h = alturaEn(esc, x, z);
        if (h > pico.h) pico = { x, z, h };
      }
      const pCruces = [enD(total * 0.18), enD(total * 0.82)];
      const hacerBrazo = (dest, anchoB, nombreB) => {
        const dx = dest.x - pico.x, dz = dest.z - pico.z, dl = Math.hypot(dx, dz) || 1;
        const ux = dx / dl, uz = dz / dl;
        const bpts = [];
        for (let k = 0; k <= 6; k++) {
          const dist = (dl * 1.45) * (k / 6);
          bpts.push({ x: clamp(pico.x + ux * dist, -m * 0.94, m * 0.94), z: clamp(pico.z + uz * dist, -m * 0.94, m * 0.94) });
        }
        const rB = crearCamino(esc, { tipo: 'riachuelo', ancho: anchoB, profundidad: cfg.profundidadRio || 0.7, nombre: nombreB, puntos: bpts });
        ajustarTerrenoACamino(esc, rB);
        return rB;
      };
      rio = hacerBrazo(pCruces[0], cfg.anchoRio || 5.0, 'Río de la Isla');
      rio2 = hacerBrazo(pCruces[1], 4.2, 'Arroyo de la Playa');
    } else {
      const refRio = enD(total * 0.19);
      const zR = pueblo ? (pueblo.z > 0 ? -m * 0.28 : m * 0.28) : refRio.z;
      const N2 = crearRuido(rng.int(1, 1e6));
      const rpts = [];
      for (let k = 0; k <= 10; k++) {
        const x = -m * 0.94 + k * m * 0.188;
        let z = zR + N2.ruido(k * 0.55, 4.7) * m * 0.14;
        if (pueblo && Math.hypot(x - pueblo.x, z - pueblo.z) < hP + 28) {
          z += (z >= pueblo.z ? 1 : -1) * (hP + 32);
        }
        rpts.push({ x, z: clamp(z, -m * 0.92, m * 0.92) });
      }
      if (alturaEn(esc, rpts[0].x, rpts[0].z) < alturaEn(esc, rpts[rpts.length - 1].x, rpts[rpts.length - 1].z)) rpts.reverse();
      rio = crearCamino(esc, { tipo: 'riachuelo', ancho: cfg.anchoRio || 5.5, profundidad: cfg.profundidadRio || undefined, nombre: 'Riachuelo', puntos: rpts });
      ajustarTerrenoACamino(esc, rio);
    }

    // Lagos evitando la pista, el pueblo y el riachuelo
    const lagos = [];
    for (const R of (cfg.radiosLago || [58, 32])) {
      const s2 = buscarSitio(esc, rng, (x, z) =>
        Math.abs(x) < m - R * 1.6 && Math.abs(z) < m - R * 1.6 &&
        distanciaACamino(c, x, z, mu) > R * 1.45 + 22 &&
        (!pueblo || Math.hypot(x - pueblo.x, z - pueblo.z) > hP + R * 1.45) &&
        (!rio || distanciaACamino(rio, x, z) > R * 1.45 + 12) &&
        (!rio2 || distanciaACamino(rio2, x, z) > R * 1.45 + 12) &&
        (!cfg.agua || alturaEn(esc, x, z) > (cfg.agua.nivel || 0) + 3) &&
        lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.7), 1200);
      if (!s2) continue;
      const lago = crearElemento(esc, 'lago', s2.x, s2.z, { radio: R, nombre: R > 45 ? 'Lago grande' : 'Lago', forma: rng.int(1, 99999) });
      excavarLago(esc, lago);
      lagos.push(lago);
    }

    // Poner puentes dejando el primer cruce como vado natural (si hay >= 2 cruces)
    const cruces = crucesCaminoRio(esc).filter(cr => cr.camino.id === c.id);
    const modelosP = cfg.puentes || ['romano', 'madera', 'riotinto'];
    if (cruces.length >= 2) {
      ponerPuentes(esc, { modelos: modelosP, vados: 1 });
    } else if (cruces.length === 1) {
      ponerPuentes(esc, { modelos: modelosP, vados: 0 });
    }

    // Bosques y rocas adaptados al bioma
    const libre = (x, z) =>
      distanciaACamino(c, x, z, mu) > 42 &&
      (!pueblo || Math.hypot(x - pueblo.x, z - pueblo.z) > hP + 24) &&
      (!rio || distanciaACamino(rio, x, z) > 14) &&
      (!rio2 || distanciaACamino(rio2, x, z) > 14) &&
      (!cfg.agua || alturaEn(esc, x, z) > (cfg.agua.nivel || 0) + 1.5) &&
      lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.4 + 10);

    for (let k = 0; k < (cfg.numBosques || 14); k++) {
      const s = buscarSitio(esc, rng, libre);
      if (s) {
        crearElemento(esc, 'bosque', s.x, s.z, {
          radio: rng.int(28, 78),
          densidad: rng.range(cfg.densidadBosque?.[0] || 4, cfg.densidadBosque?.[1] || 9),
          especie: rng.pick(cfg.especies || ['mixto'])
        });
      }
    }
    for (let k = 0; k < (cfg.numRocas || 9); k++) {
      const s = buscarSitio(esc, rng, (x, z) => {
        const d = distanciaACamino(c, x, z, mu);
        return d > 13 && d < 34 && (!pueblo || Math.hypot(x - pueblo.x, z - pueblo.z) > hP) && (!cfg.agua || alturaEn(esc, x, z) > (cfg.agua.nivel || 0) + 1);
      });
      if (s) {
        crearElemento(esc, 'rocas', s.x, s.z, {
          radio: 11,
          cantidad: cfg.cantRocas || 8,
          tamMin: cfg.tamRoca?.[0] || 0.8,
          tamMax: cfg.tamRoca?.[1] || 2.8,
          piedra: cfg.piedra || 'mezcla',
          forma: cfg.formaRoca || 'variada'
        });
      }
    }
  }

  registrarPlantilla({ id: 'rally_sierra', nombre: 'Rally Sierra Nevada', icono: '❄️',
    desc: 'Puerto alpino nevado con asfalto, tramos de nieve y grava, aldea nórdica, puentes y vado helado.',
    tam: 1536, bioma: 'nevado',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'colinas', escala: 360, altura: 52, octavas: 5 },
        ambiente: { hora: 9.1, niebla: 0.24, nubes: 0.45 },
        tipoCamino: 'asfalto', ancho: 11, bordesCamino: true,
        tramos: [
          { desdeF: 0.14, hastaF: 0.30, tipo: 'nieve', barrera: 'guardarrail' },
          { desdeF: 0.72, hastaF: 0.84, tipo: 'grava' }
        ],
        barreraLateral: 'guardarrail',
        pueblo: { nombre: 'Puerto Blanco', style: 'nordic', casas: 'glb', size: 4, treeDensity: 25 },
        puentes: ['romano', 'madera'],
        especies: ['pinsapo', 'abeto'],
        densidadBosque: [5, 10],
        piedra: 'gris'
      });
    } });

  registrarPlantilla({ id: 'rally_desierto', nombre: 'Rally del Desierto', icono: '🏜',
    desc: 'Dunas y cañones al atardecer con pista rápida de arena y tierra, oasis, poblado y formaciones de roca ocre.',
    tam: 1536, bioma: 'desierto',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'dunas', escala: 350, altura: 34, octavas: 5 },
        ambiente: { hora: 17.0, niebla: 0.22, nubes: 0.24 },
        tipoCamino: 'arena', ancho: 12,
        amplitudForma: 0.50,
        tramos: [
          { desdeF: 0.15, hastaF: 0.32, tipo: 'tierra', barrera: 'balas_paja' },
          { desdeF: 0.76, hastaF: 0.88, tipo: 'grava' }
        ],
        barreraLateral: 'cinta',
        pueblo: { nombre: 'Oasis Sur', style: 'desert', casas: 'original', size: 4, treeDensity: 20 },
        puentes: ['madera', 'romano'],
        radiosLago: [62, 28],
        especies: ['palmera_datilera', 'cactus'],
        densidadBosque: [1.5, 4],
        numBosques: 12,
        piedra: 'ocre', formaRoca: 'aguja', tamRoca: [1.4, 4.2], cantRocas: 9
      });
    } });

  registrarPlantilla({ id: 'rally_otono', nombre: 'Rally Bosque de Otoño', icono: '🍂',
    desc: 'Tarde dorada entre hayedos y liquidámbares con asfalto rápido, zonas profundas de barro, aldea y puentes.',
    tam: 1536, bioma: 'otono',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'colinas', escala: 390, altura: 42, octavas: 5 },
        ambiente: { hora: 16.3, niebla: 0.28, nubes: 0.48 },
        tipoCamino: 'grava', ancho: 11,
        tramos: [
          { desdeF: 0.11, hastaF: 0.28, tipo: 'asfalto', barrera: 'guardarrail' },
          { desdeF: 0.40, hastaF: 0.46, tipo: 'barro' },
          { desdeF: 0.82, hastaF: 0.89, tipo: 'barro' }
        ],
        barreraLateral: 'valla_madera',
        pueblo: { nombre: 'Valdorado', style: 'european', casas: 'glb', size: 4, treeDensity: 32 },
        puentes: ['romano', 'madera', 'torreon'],
        especies: ['liquidambar', 'mixto'],
        densidadBosque: [6, 11], numBosques: 16,
        piedra: 'musgo'
      });
    } });

  registrarPlantilla({ id: 'rally_costa', nombre: 'Rally Costa Tropical', icono: '🏝',
    desc: 'Circuito isleño rodeando el mar con asfalto costero, playa de arena, puentes de hierro y palmeras.',
    tam: 1536, bioma: 'tropical',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'isla', escala: 390, altura: 40, octavas: 5, base: -4 },
        agua: { activa: true, nivel: 0, color: '#1f9fa8' },
        bordes: 'infinito',
        ambiente: { hora: 11.2, niebla: 0.16, nubes: 0.34 },
        tipoCamino: 'asfalto', ancho: 11, bordesCamino: true,
        radioFactor: 0.25, amplitudForma: 0.28, elevMinima: 4.8, profundidadRio: 0.75, rioDesdeCentro: true,
        tramos: [
          { desdeF: 0.16, hastaF: 0.28, tipo: 'arena' },
          { desdeF: 0.74, hastaF: 0.86, tipo: 'grava', barrera: 'guardarrail' }
        ],
        barreraLateral: 'guardarrail',
        pueblo: { nombre: 'Puerto Palma', style: 'andaluz', casas: 'andaluza', size: 3, treeDensity: 30 },
        puentes: ['riotinto', 'muelle'],
        radiosLago: [38],
        especies: ['palmera_datilera', 'liquidambar'],
        densidadBosque: [4, 8],
        piedra: 'granito'
      });
    } });

  // ---------------------------------------------------------------------------
  // Nivel de plataformas integrado en el terreno: una ruta que sube del valle a una cumbre por una cresta con
  // caídas a los lados (no se puede rodear un obstáculo por abajo). Los obstáculos están tallados en el relieve
  // (escalones, grietas, paredes, pilares de roca) y las plataformas puras sirven para llegar a otra parte del
  // terreno: cruzar un abismo o subir por una pared. Medidas pensadas para un salto de SALTO.largo m en horizontal
  // y SALTO.alto m de subida (el juego puede ajustar su física a esto).
  const SALTO = { largo: 5, alto: 2.4 };
  // Envolvente del salto (la parábola): un salto que además sube u metros llega menos lejos. Alcance horizontal de
  // borde a borde: SALTO.alcance(u) = largo · (1 − perdida · max(0, u) / alto); 0 si u > alto (no se llega).
  // Con 5 m y 2,4 m: 5 m en llano o bajando, 4,27 m subiendo 1 m, 3,25 m subiendo 2,4 m. No enumerables: así
  // esc.juego.salto sigue siendo { largo, alto } en los niveles de siempre.
  Object.defineProperties(SALTO, {
    perdida: { value: 0.35 },
    alcance: { value: subida => subida > SALTO.alto + 1e-9 ? 0 : SALTO.largo * (1 - SALTO.perdida * Math.max(0, subida) / SALTO.alto) }
  });
  // Habilidades del jugador (medidas del juego). Nadar, siempre (3,5 m/s; se sale por orillas de ≤ 0,6 m).
  //   salto_largo (siempre): corriendo y agachado, 8 m de largo con 1,2 m de subida como mucho
  //   salto_pared: chimeneas de 2,6–4 m de ancho, de cualquier altura (rebotando de pared a pared)
  //   deslizar: toboganes y laderas de arena o hielo
  //   doble_salto: 4,2 m de alto y 7,5 m de largo
  //   planeador: desde h m por encima del aterrizaje, 5 + 2,5·h m de alcance (como mucho 30)
  // Cada salto con subida u cabe en la envolvente de su habilidad: largo · (1 − perdida · max(0, u) / alto) si u ≤ alto.
  const HABILIDADES = {
    nadar: { velocidad: 3.5, orilla: 0.6 },
    salto_largo: { largo: 8, alto: 1.2 },
    salto_pared: { anchoMin: 2.6, anchoMax: 4 },
    deslizar: {},
    doble_salto: { largo: 7.5, alto: 4.2 },
    planeador: { base: 5, porMetro: 2.5, max: 30 }
  };
  const ORDEN_HABILIDADES = ['salto_largo', 'salto_pared', 'deslizar', 'doble_salto', 'planeador'];
  // las de cada mundo (lo que el juego pasa por defecto): prado, otoño, desierto, nevado, volcánico
  const HABILIDADES_MUNDO = { templado: ['salto_largo'], tropical: ['salto_largo'], otono: ['salto_largo', 'salto_pared'], desierto: ['salto_largo', 'salto_pared', 'deslizar'],
    nevado: ['salto_largo', 'salto_pared', 'deslizar', 'doble_salto'], volcanico: ['salto_largo', 'salto_pared', 'deslizar', 'doble_salto', 'planeador'] };
  const envolvente = (largo, alto, u, d) => u <= alto + 1e-9 && d <= largo * (1 - SALTO.perdida * Math.max(0, u) / alto) + 1e-6;
  // ¿Qué hace falta para este salto? null: el salto normal; si no, la primera habilidad (en el orden de los mundos) con la
  // que cabe, o 'imposible'
  function requiereSalto(j) {
    if (j.tipo === 'pared') return 'salto_pared';
    if (j.tipo === 'acceso') return null; // rampa, escalera o andamio: se sube andando o trepando
    if (j.tipo === 'andamio') return j.subida < SALTO.alto ? null : 'imposible';
    if (j.tipo === 'apilado') return j.subida <= SALTO.alto - 0.3 && j.distancia <= 0.6 ? null : 'imposible';
    if (j.tipo === 'tobogan') return 'deslizar';
    if (j.tipo === 'nado') return j.orilla <= HABILIDADES.nadar.orilla + 1e-6 ? null : 'imposible';
    if (j.tipo === 'tirolina') { const pd = -j.subida / Math.max(0.01, j.distancia); return pd >= 0.08 - 1e-6 && pd <= 0.2 + 1e-6 ? null : 'imposible'; }
    if (j.tipo === 'escalon' && !j.impulso) { if (j.subida < SALTO.alto) return null; return j.subida <= HABILIDADES.doble_salto.alto ? 'doble_salto' : 'imposible'; }
    if (j.impulso) return envolvente(SALTO.largo, j.impulso, j.subida, j.distancia) ? null : 'imposible';
    if (envolvente(SALTO.largo, SALTO.alto, j.subida, j.distancia)) return null;
    if (envolvente(HABILIDADES.salto_largo.largo, HABILIDADES.salto_largo.alto, j.subida, j.distancia)) return 'salto_largo';
    if (envolvente(HABILIDADES.doble_salto.largo, HABILIDADES.doble_salto.alto, j.subida, j.distancia)) return 'doble_salto';
    const H = HABILIDADES.planeador;
    if (j.subida <= 0 && j.distancia <= Math.min(H.max, H.base + H.porMetro * -j.subida) + 1e-6) return 'planeador';
    return 'imposible';
  }
  // Aspecto del nivel según el bioma: suelos pintados (ladera, senda, lecho), piedra de las paredes, hierba automática,
  // árboles, agua (o lava), pueblo, cima y ambiente. El templado es el de siempre (null = no se toca nada).
  const PALETAS_PLATAFORMAS = {
    templado: { gema: '#3fb6c8', ladera: 1, senda: 3, lecho: 9, roca: 'mezcla', hierba: null, especies: ['pinsapo', 'liquidambar', 'mixto', 'pino_pinonero'], densidad: [2, 4.5],
      rio: '#2c6c7a', poza: '#2f6f8f', lago: null, pueblos: null, ambiente: null, islote: null },
    otono: { gema: '#d98a2b', ladera: 2, senda: 3, lecho: 9, roca: 'mezcla', hierba: 0.55, especies: ['liquidambar', 'liquidambar', 'mixto', 'abedul'], densidad: [2.5, 5],
      rio: '#356b7d', poza: '#3a6a74', lago: '#356b7d', pueblos: ['european', 'nordic'], ambiente: { hora: 16.8, niebla: 0.45, nubes: 0.55 }, islote: 2 },
    desierto: { gema: '#b8323a', ladera: 5, senda: 9, lecho: 5, roca: 'mezcla', hierba: 0, especies: ['palmera_datilera', 'palmera_datilera', 'cactus', 'seco'], densidad: [0.6, 1.6],
      rio: '#2b8a8f', poza: '#2f9a96', lago: '#2b8a8f', pueblos: ['desert', 'andaluz'], ambiente: { hora: 12.5, niebla: 0.12, nubes: 0.08 }, islote: 5, soto: 'nada' },
    nevado: { gema: '#7fc8f0', ladera: 6, senda: 9, lecho: 9, roca: 'mezcla', hierba: 0.04, especies: ['pinsapo', 'pinsapo', 'abeto', 'mixto'], densidad: [2, 4],
      rio: '#3d6f86', poza: '#4d8199', lago: '#5d8ea6', pueblos: ['nordic', 'dwarven'], ambiente: { hora: 11, niebla: 0.55, nubes: 0.7 }, islote: 6, nieve: true, soto: 'nada' },
    volcanico: { gema: '#8a3fd0', ladera: 11, senda: 9, lecho: 11, roca: 'oscura', hierba: 0, especies: ['seco', 'seco', 'pino_pinonero'], densidad: [0.8, 2],
      rio: '#ff5a1f', poza: '#ff6a1a', lago: '#ff5a1f', lava: true, pueblos: ['dwarven', 'fortified'], ambiente: { hora: 16.6, niebla: 0.5, nubes: 0.7 }, islote: 11, soto: 'nada' },
    tropical: { gema: '#2fae6a', ladera: 1, senda: 3, lecho: 5, roca: 'mezcla', hierba: 0.9, especies: ['palmera_datilera', 'palmera_datilera', 'mixto'], densidad: [2, 4.5],
      rio: '#1f9fa8', poza: '#23a3a0', lago: '#1f9fa8', pueblos: ['swamp', 'oriental'], ambiente: { hora: 14, niebla: 0.3, nubes: 0.5 }, islote: null }
  };
  const BIOMAS_PLATAFORMAS = ['templado', 'otono', 'desierto', 'nevado', 'volcanico', 'tropical'];
  const paletaPlataformas = bioma => PALETAS_PLATAFORMAS[bioma] || PALETAS_PLATAFORMAS.templado;
  // Tramos: cada uno devuelve su largo y, una vez colocado, su perfil (altura, hueco) y sus elementos.
  function tramosPlataformas(rng) {
    const T = [];
    const llano = (largo, opts) => T.push(Object.assign({ tipo: 'llano', largo }, opts || {}));
    const rampa = (largo, sube) => T.push({ tipo: 'rampa', largo, sube });
    const escalones = (n) => { const alto = rng.range(1.5, 2.1), huella = rng.range(5.5, 7.5); T.push({ tipo: 'escalones', largo: n * huella + 2, n, alto, huella }); };
    const grieta = () => T.push({ tipo: 'grieta', largo: rng.range(3.4, 4.6) });
    const abismo = (n, sube) => { // plataformas flotantes sobre un tajo
      const pl = [];
      let s = 0, y = 0;
      for (let k = 0; k < n; k++) {
        const hueco = rng.range(3.2, 4.3), tam = rng.pick([4, 4.5, 5, 6]);
        s += hueco + tam / 2;
        y += sube / n + rng.range(-0.4, 0.4);
        pl.push({ s, lat: (k % 2 ? 1 : -1) * rng.range(0.5, 3), y, tam });
        s += tam / 2;
      }
      s += rng.range(3.2, 4.2);
      T.push({ tipo: 'abismo', largo: s, pl, sube });
    };
    const muro = () => { const alto = rng.range(9, 13), n = Math.ceil(alto / 2.1); T.push({ tipo: 'muro', largo: 16, alto, n }); };
    // Río al fondo de un cañón que corta la cresta: se cruza saltando por pilares de roca que salen del agua
    const rio = (n, sube) => {
      const pi = [];
      let s = 0, rPrev = 0;
      for (let k = 0; k < n; k++) { const r = rng.range(1.9, 2.5); s += rPrev + r + rng.range(2.4, 3.3); rPrev = r; pi.push({ s, r, lat: rng.range(-3, 3), y: (k + 1) * sube / n + rng.range(-0.4, 0.4) }); }
      s += rPrev + rng.range(2.6, 3.4);
      T.push({ tipo: 'rio', largo: s, pi, sube });
    };
    // Poza encajada entre paredes, a la altura de la ruta: se cruza por piedras (caer al agua es caer)
    const lago = (n) => {
      const pd = [];
      let s = 0;
      for (let k = 0; k < n; k++) { const tam = rng.range(2.4, 3.4); s += rng.range(2.4, 3.3) + tam / 2; pd.push({ s, tam, lat: (k % 2 ? 1 : -1) * rng.range(0.5, 3), y: rng.range(-0.3, 0.6) }); s += tam / 2; }
      s += rng.range(2.4, 3.2);
      T.push({ tipo: 'lago', largo: s, pd });
    };
    const pilares = (n, sube) => {
      const pi = [];
      let s = 0;
      let rPrev = 0;
      for (let k = 0; k < n; k++) { // de borde a borde, 2,4–3,4 m (el primero, desde el borde del tajo)
        const r = rng.range(2.1, 2.7); s += rPrev + r + rng.range(2.4, 3.4); rPrev = r;
        pi.push({ s, r, lat: rng.range(-2.5, 2.5), y: (k + 1) * sube / n + rng.range(-0.6, 0.6) });
      }
      s += rPrev;
      s += rng.range(4, 5);
      T.push({ tipo: 'pilares', largo: s, pi, sube });
    };
    // Recorrido: un comienzo fácil, bloques intermedios en orden variado y una subida final a la cumbre
    llano(26, { inicio: true });
    escalones(3); llano(10); grieta(); llano(12, { control: true });
    // el agua es habitual: cada nivel cruza un río y una poza (y a veces otro río en lugar de una grieta)
    const bloques = [
      () => { rampa(38, 8); abismo(5, 3); llano(14, { control: true }); },
      () => { pilares(6, 3); escalones(3); llano(10, { control: true }); },
      () => { muro(); llano(14, { control: true }); },
      () => { if (rng.next() < 0.5) grieta(); else rio(3, 1); rampa(32, 9); llano(8); grieta(); llano(12, { control: true }); },
      () => { rio(rng.int(4, 6), 2); llano(12, { control: true }); },
      () => { lago(rng.int(4, 6)); escalones(2); llano(12, { control: true }); }
    ];
    // siempre el río y la poza (los dos últimos); de los otros cuatro, tres al azar; y todo en orden variado
    const otros = bloques.slice(0, 4);
    otros.splice(rng.int(0, 3), 1);
    const elegidos = otros.concat(bloques.slice(4));
    for (let k = elegidos.length - 1; k > 0; k--) { const j = rng.int(0, k); [elegidos[k], elegidos[j]] = [elegidos[j], elegidos[k]]; }
    elegidos.forEach(b => b());
    abismo(6, 6); escalones(4); rampa(20, 4);
    llano(34, { cumbre: true });
    return T;
  }

  // Tramos graduados por dificultad d (0–1): de un nivel corto y amable (d = 0: huecos de ~2,5 m, plataformas y
  // piedras grandes, un solo bloque de agua) a uno largo y exigente (d = 1: seis bloques, huecos cerca del alcance).
  // Los huecos se miden de borde a borde en el plano (con el desplazamiento lateral de cada pieza) y nunca pasan de la
  // envolvente del salto (SALTO.alcance) menos un margen, así la comprobación estricta pasa a la primera casi siempre.
  function tramosGraduados(rng, d, ANCHO, mundo, bioma, habs, peligros) {
    const L = (a, b) => a + (b - a) * d, T = [], M = mundo ? 1.0 : 0.8; // (en el lazo la ruta va en todas las direcciones: bordes más escalonados)
    const alc = u => Math.max(1.5, SALTO.alcance(u) - M);
    const hueco = u => Math.min(rng.range(L(2.1, 3.5), L(2.8, 4.6)), alc(u));
    const latMax = L(0.8, 3), subeMax = SALTO.alto - 0.5;
    const sube1 = (y, yPrev) => Math.max(yPrev - 1.2, Math.min(yPrev + subeMax, y));
    const llano = (largo, o) => T.push(Object.assign({ tipo: 'llano', largo: largo * L(0.85, 0.8) }, o || {}));
    const rampa = (largo, sube) => T.push({ tipo: 'rampa', largo, sube });
    const escalones = n => { const alto = rng.range(L(1.0, 1.6), L(1.5, 2.15)), huella = rng.range(L(6.5, 5.5), L(8, 7)); T.push({ tipo: 'escalones', largo: n * huella + 2, n, alto, huella }); };
    // los tajos se tallan con el suelo hasta ~1 m dentro de cada lado (BORDE): el hueco real es ~0,9 m menor por lado
    const BORDE = 0.85;
    const grieta = () => T.push({ tipo: 'grieta', largo: hueco(0) + 2 * BORDE });
    // islotes y piedras se dibujan redondos: para el hueco cuentan como círculos de radio 0,95 · tam/2
    const RP = 0.95;
    const cajas = (n, yDe, tamMin, tamMax, latLim, yFin) => {
      const pl = [];
      let prev = null, y = 0;
      for (let k = 0; k < n; k++) {
        const tam = rng.range(tamMin, tamMax), t2 = tam / 2, rr = t2 * RP;
        const yN = yDe(k, y);
        let lat = (k % 2 ? 1 : -1) * rng.range(0.2, Math.min(latMax, latLim - t2));
        const g = hueco(yN - y);
        let s;
        if (!prev) s = BORDE + g + rr;
        else {
          const cc = prev.tam / 2 * RP + rr + g;
          if (Math.abs(lat - prev.lat) > cc * 0.7) lat = prev.lat + Math.sign(lat - prev.lat) * cc * 0.7;
          s = prev.s + Math.sqrt(cc * cc - (lat - prev.lat) ** 2);
        }
        prev = { s, lat, y: yN, tam };
        pl.push(prev); y = yN;
      }
      return { pl, largo: prev.s + prev.tam / 2 * RP + hueco(yFin - y) + BORDE };
    };
    const abismo = (n, sube) => {
      const yR = L(0.15, 0.45), c = cajas(n, (k, y) => sube1((k + 1) * sube / (n + 0.5) + rng.range(-yR, yR), y), L(5.5, 3.8), L(7, 5), ANCHO, sube);
      T.push({ tipo: 'abismo', largo: c.largo, pl: c.pl, sube }); };
    const lago = n => { const c = cajas(n, () => rng.range(-0.3, L(0.2, 0.6)), L(3.4, 2.3), L(4.4, 3.0), ANCHO - 1.6, 0); T.push({ tipo: 'lago', largo: c.largo, pd: c.pl }); };
    // pilares (círculos): la distancia de centros es r1 + r2 + hueco, con la diferencia lateral dentro
    const circulos = (n, sube, rMin, rMax, yRuido) => {
      const pi = [];
      let prev = null, y = 0;
      for (let k = 0; k < n; k++) {
        const r = rng.range(rMin, rMax);
        const yN = sube1((k + 1) * sube / (n + 0.5) + rng.range(-yRuido, yRuido), y);
        let lat = rng.range(-latMax, latMax) * 0.85;
        const g = hueco(yN - y);
        let s;
        if (!prev) s = BORDE + g + r;
        else {
          const cc = prev.r + r + g;
          if (Math.abs(lat - prev.lat) > cc * 0.7) lat = prev.lat + Math.sign(lat - prev.lat) * cc * 0.7;
          s = prev.s + Math.sqrt(cc * cc - (lat - prev.lat) ** 2);
        }
        prev = { s, r, lat, y: yN };
        pi.push(prev); y = yN;
      }
      return { pi, largo: prev.s + prev.r + hueco(sube - y) + BORDE };
    };
    const pilares = (n, sube) => { const c = circulos(n, sube, L(2.6, 1.7), L(3.1, 2.3), L(0.2, 0.6)); T.push({ tipo: 'pilares', largo: c.largo, pi: c.pi, sube }); };
    const rio = (n, sube) => { const c = circulos(Math.max(2, n), sube, L(2.4, 1.7), L(2.9, 2.2), L(0.15, 0.4)); T.push({ tipo: 'rio', largo: c.largo, pi: c.pi, sube }); };
    // pared con repisas en zigzag: subida de cada repisa ≤ ~2,1 m y hueco lateral entre ellas dentro de la envolvente
    const muro = () => {
      // las repisas de una misma columna quedan una encima de otra: con 2,0–2,1 m por repisa y tablero de 0,4 m hay
      // ≥ 3,6 m libres entre ellas (no se da con la cabeza al saltar a la de al lado)
      const n = Math.round(L(3, 6)), sub = rng.range(2.0, 2.1), alto = (n + 0.5) * sub;
      const repTam = L(3.8, 3.0), gH = Math.min(rng.range(L(0.6, 1.8), L(1.4, 3.0)), alc(sub));
      T.push({ tipo: 'muro', largo: 16, alto, n, repTam, repLat: (gH + repTam) / 2, repGrosor: 0.4 });
    };
    // Tejados (mundo pequeño): la salida está en la calle, junto al pueblo, y para subir a lo alto hay que saltar de
    // tejado en tejado (azoteas planas). Las casas son elementos 'casa' (sólidos exactos en esc.juego.solidos); al final
    // de la calle, un muro de roca con la altura del último tejado más una subida.
    // La primera casa es de verdad (3,6–4,4 m) y se sube por un acceso: rampa, escalera de piedra adosada, escalera de
    // mano o andamio de madera (según la semilla); las demás, cada una 1,7–1,95 m más alta.
    const tejados = () => {
      const n = Math.round(L(3, 5)), sub = rng.range(1.7, L(1.8, 1.95)), H1 = rng.range(3.6, 4.4), casas = [];
      // la entrada cambia con la semilla: rampa, escalera de piedra, escalera de mano, andamio o piezas apiladas que suben
      // como peldaños (cajas y barriles, un carro con toldo, un porche, pacas de paja, el muro de un huerto con escalones,
      // un pozo con tejadillo, un balcón); las apiladas, de frente, por el costado o en la esquina de la casa
      const MEDIOS = ['rampa', 'escalera', 'escalera_mano', 'andamio', 'cajas', 'carro', 'porche', 'pacas', 'huerto', 'pozo', 'balcon'];
      const medio = MEDIOS[rng.int(0, MEDIOS.length - 1)];
      let pila = null, lado = 'frente', signo = rng.next() < 0.5 ? 1 : -1;
      if (MEDIOS.indexOf(medio) >= 4) {
        lado = ['frente', 'costado', 'esquina'][rng.int(0, 2)];
        const n = Math.max(2, Math.ceil(H1 / 1.55) - 1), fin = (k, a, b) => k === n - 1 ? b : k === n - 2 ? a : null;
        const ASPECTO = {
          cajas: k => k % 2 ? 'barril' : 'caja', pacas: () => 'paca', carro: k => fin(k, 'carro', 'toldo') || 'caja', porche: k => fin(k, 'barril', 'tejadillo') || 'caja',
          huerto: k => k === n - 1 ? 'muro' : 'peldano', pozo: k => fin(k, 'brocal', 'tejadillo') || 'caja', balcon: k => k === n - 1 ? 'balcon' : k % 2 ? 'barril' : 'caja'
        }[medio];
        pila = [];
        for (let k = 0; k < n; k++) {
          const asp = ASPECTO(k), ancho = asp === 'carro' || asp === 'toldo' ? rng.range(1.7, 2.1) : asp === 'balcon' || asp === 'tejadillo' || asp === 'muro' ? rng.range(2.2, 2.8) : rng.range(1.3, 1.7);
          pila.push({ alto: Math.round(H1 * (k + 1) / (n + 1) * 100) / 100, ancho: Math.round(ancho * 100) / 100, fondo: Math.round((asp === 'carro' || asp === 'toldo' ? rng.range(1.8, 2.2) : rng.range(1.2, 1.6)) * 100) / 100, aspecto: asp });
        }
      }
      const fondoPila = pila ? pila.reduce((a, q) => a + q.fondo, 0) : 0;
      const largoAcc = pila ? (lado === 'costado' ? 1 : fondoPila + 0.4) : medio === 'rampa' ? H1 * 2.2 : medio === 'escalera' ? H1 * 1.35 : medio === 'andamio' ? 1.6 : 0.5;
      let s = 6 + largoAcc, prev = null;
      for (let k = 0; k < n; k++) {
        const fondo = rng.range(L(6.5, 4.8), L(7.5, 5.8)), ancho = rng.range(5.2, 6.6); // fondo: a lo largo de la ruta
        const lat = k === 0 ? 0 : (k % 2 ? 1 : -1) * rng.range(0, Math.max(0, Math.min(1.5, ANCHO - ancho / 2 - 1.5)));
        s += prev ? prev.fondo / 2 + hueco(sub) + fondo / 2 : fondo / 2;
        prev = { s, lat, fondo, ancho, alto: H1 + k * sub };
        casas.push(prev);
      }
      const sPared = prev.s + prev.fondo / 2 + hueco(sub) + BORDE;
      // de costado, las piezas van de lado (entre la casa y el borde de la calle): si no caben, de frente
      if (pila && lado === 'costado' && pila.reduce((a, q) => a + q.ancho, 0) + casas[0].ancho / 2 + 0.6 > ANCHO - 0.8) lado = 'esquina';
      T.push({ tipo: 'tejados', largo: sPared + 6, casas, sPared, sube: H1 + n * sub, acceso: { medio, lado, signo, pila, alto: H1, largo: largoAcc, s: casas[0].s - casas[0].fondo / 2 - largoAcc / 2 } });
    };
    // ----- Tramos del mundo pequeño (bloque 2): no piden habilidades -----
    // Plataformas móviles de vaivén a lo largo de la ruta, todas con el mismo periodo y en contrafase: cuando una está
    // en su punto más adelantado, la siguiente está en el más atrasado (y ahí el hueco es g)
    const moviles = n => {
      const P = rng.range(L(5.5, 4), L(6.5, 4.6)), amp = rng.range(L(1, 1.8), L(1.6, 2.6)), pl = [];
      let prev = null, y = 0;
      for (let k = 0; k < n; k++) {
        const tam = rng.range(L(5, 4), L(6, 4.6)), rr = tam / 2 * RP, yN = sube1(y + rng.range(-0.2, L(0.4, 0.8)), y), g = hueco(yN - y);
        const sC = prev ? prev.s + prev.tam / 2 * RP + 2 * amp + g + rr : BORDE + g + amp + rr;
        prev = { s: sC, lat: rng.range(-0.5, 0.5), y: yN, tam, fase: k % 2 ? 0.5 : 0 };
        pl.push(prev); y = yN;
      }
      T.push({ tipo: 'moviles', largo: prev.s + prev.tam / 2 * RP + amp + hueco(0) + BORDE, pl, sube: y, periodo: P, amp });
    };
    // Trampolín (o géiser) al pie de un muro de roca que no se sube saltando: lanza hasta impulso m
    const lanzador = (tipo) => {
      const rise = rng.range(L(3.2, 4.4), L(4, 5.6)), I = rise + rng.range(L(1.8, 1.2), L(2.2, 1.5));
      const r = tipo === 'geiser' ? rng.range(L(1.6, 1.1), L(1.9, 1.3)) : rng.range(L(1.5, 1.1), L(1.8, 1.3)), alto = tipo === 'geiser' ? 0 : 0.6;
      const g = Math.min(rng.range(L(0.6, 1.2), L(1.2, 2.2)), SALTO.largo * (1 - SALTO.perdida * (rise - alto) / I) - M);
      const sPared = 8 + 2 * r + g + BORDE;
      const extra = tipo === 'geiser' ? { periodo: Math.round(rng.range(L(4.5, 3.5), L(5.5, 4)) * 10) / 10, activo: Math.round(rng.range(L(2.6, 1.5), L(3, 1.8)) * 10) / 10, fase: Math.round(rng.next() * 100) / 100 } : {};
      T.push({ tipo, largo: sPared + 6, sPared, sube: rise, lanz: Object.assign({ s: sPared - BORDE - g - r, r, alto, impulso: Math.round(I * 10) / 10 }, extra) });
    };
    // Tirolina: un tajo largo que solo se cruza colgado del cable (8–20 % de pendiente); la ruta baja un poco
    const tirolina = () => {
      const D = rng.range(L(20, 28), L(28, 40)), pend = rng.range(0.1, 0.16), alto = 4, colgar = 3, Dc = D + 3;
      T.push({ tipo: 'tirolina', largo: D, baja: pend * Dc - (alto - colgar), alto, colgar });
    };
    // Nado: un remanso entre paredes que se cruza nadando, con orillas a 0,5 m sobre el agua
    const nado = () => T.push({ tipo: 'nado', largo: rng.range(L(14, 22), L(22, 34)) });
    const ctrl = () => llano(12, { control: true });
    // Paso estrecho (mundo pequeño): 7–10 m con 2,6–3,2 m de suelo y nada que pisar a los lados: «puente» de roca sobre el
    // vacío, «pasillo» entre dos paredes o «cornisa» (pared a un lado y vacío al otro). Ahí van los peligros que no se
    // rodean (pinchos, llamaradas, péndulos y lo que rueda; este, en un paso que sube)
    const paso = (variante, sube) => T.push({ tipo: 'paso', largo: rng.range(7, 10), variante, anchoPaso: Math.round(rng.range(3.0, 3.6) * 100) / 100, sube: sube || 0, lado: rng.next() < 0.5 ? 1 : -1 });
    // ----- Tramos que piden habilidad (bloque 3) -----
    const grietaLarga = () => { const g = Math.min(rng.range(L(5.4, 5.9), L(5.9, 6.4)), HABILIDADES.salto_largo.largo - 1.6); T.push({ tipo: 'grieta', largo: g + 2 * BORDE, requiere: 'salto_largo' }); };
    const grietaDoble = () => {
      const rise = rng.range(1, 1.8), Hd = HABILIDADES.doble_salto;
      const g = Math.min(rng.range(L(5.6, 6.2), L(6.2, 6.8)), Hd.largo * (1 - SALTO.perdida * rise / Hd.alto) - M);
      T.push({ tipo: 'grieta', largo: g + 2 * BORDE, sube: rise, requiere: 'doble_salto' });
    };
    // chimenea: un tajo vertical de ~3,75 m entre dos paredes de roca, de 8–16 m, que solo se sube rebotando
    const chimenea = () => { const Lc = rng.range(4, 6); T.push({ tipo: 'chimenea', largo: Lc + 4, Lc, w: rng.range(4.05, 4.15), sube: rng.range(L(8, 11), L(11, 16)), requiere: 'salto_pared' }); };
    // tobogán: canaleta de 25–32° y 30–60 m de bajada con suelo que resbala (la ruta baja)
    const tobogan = () => { const largo = rng.range(L(30, 40), L(40, 60)), ang = rng.range(25, 32) * Math.PI / 180; T.push({ tipo: 'tobogan', largo, baja: largo * Math.tan(ang), angulo: ang, requiere: 'deslizar' }); };
    // escalón de 3–3,9 m: con el doble salto
    const escalonAlto = () => T.push({ tipo: 'escalon_alto', largo: 10, sPared: 4, sube: rng.range(3, L(3.4, 3.9)), requiere: 'doble_salto' });
    // planeo: desde lo alto de un cortado de 6–12 m, un tajo de 10–22 m (la ruta baja)
    const planeo = () => {
      const hD = rng.range(L(6, 8), L(8, 12)), Hp = HABILIDADES.planeador;
      const D = Math.min(rng.range(L(10, 14), L(14, 22)), Hp.base + Hp.porMetro * hD - M - 1);
      T.push({ tipo: 'planeo', largo: D + 2 * BORDE, baja: hD, requiere: 'planeador' });
    };
    const deHabilidad = {
      salto_largo: [() => { llano(10); grietaLarga(); ctrl(); }],
      salto_pared: [() => { chimenea(); ctrl(); }],
      // (antes del tobogán y del planeo, una rampa que sube lo que luego se baja: la ruta no vuelve a ras del valle, donde
      // los tajos se podrían rodear)
      deslizar: [() => { tobogan(); const tb = T.pop(); rampa(Math.max(30, tb.baja / 0.45), tb.baja); T.push(tb); llano(14, { control: true }); }],
      doble_salto: [() => { escalonAlto(); ctrl(); }, () => { llano(8); grietaDoble(); ctrl(); }],
      planeador: [() => { planeo(); const pl = T.pop(); rampa(Math.max(30, pl.baja / 0.3), pl.baja); T.push(pl); ctrl(); }]
    };
    const delMundo = {
      trampolin: () => { lanzador('trampolin'); ctrl(); },
      moviles: () => { rampa(20, L(2, 4)); moviles(Math.round(L(2, 4))); ctrl(); },
      caen: () => { abismo(Math.round(L(3, 5)), L(1, 2.5)); T[T.length - 1].cae = Math.round(L(1.5, 0.7) * 10) / 10; ctrl(); },
      nado: () => { nado(); ctrl(); },
      tirolina: () => { rampa(26, L(5, 8)); tirolina(); ctrl(); },
      geiser: () => { lanzador('geiser'); ctrl(); }
    };
    // lo que estrena cada mundo (y lo que repite de los anteriores)
    const ORDEN = { templado: 0, tropical: 0, otono: 1, desierto: 2, nevado: 3, volcanico: 4 };
    const ESTRENA = [['trampolin', 'moviles'], ['caen', 'nado'], ['tirolina', 'nado'], ['trampolin', 'tirolina'], ['geiser', 'moviles']];
    // Recorrido
    const R = Math.round, dBase = d;
    if (mundo) {
      // mundo pequeño: tras los tejados, un primer bloque fácil (más suave que el resto) elegido por la semilla
      llano(18, { inicio: true }); tejados(); llano(12, { control: true });
      d = dBase * 0.6;
      const corto = () => llano(rng.range(7, 10));
      const comienzos = [
        () => { escalones(d < 0.35 ? 2 : 3); corto(); grieta(); },
        () => { grieta(); corto(); escalones(2); },
        () => { rampa(rng.range(20, 28), L(2, 4)); corto(); pilares(R(rng.range(2, 3.4)), L(0.5, 1.5)); },
        () => { abismo(R(rng.range(2, 3.4)), L(0.5, 1.5)); corto(); escalones(2); },
        () => { rio(2, 0.5); corto(); escalones(2); },
        () => { escalones(2); corto(); rampa(rng.range(18, 24), L(2, 3)); corto(); grieta(); },
        () => { rampa(16, 2); moviles(2); },
        () => { grieta(); corto(); rampa(rng.range(20, 26), L(2, 4)); corto(); abismo(2, 1); },
        () => { lago(3); corto(); rampa(rng.range(16, 22), L(1.5, 3)); }
      ];
      comienzos[rng.int(0, comienzos.length - 1)]();
      llano(12, { control: true });
    } else {
      llano(26, { inicio: true });
      escalones(d < 0.35 ? 2 : 3); llano(10); grieta(); llano(12, { control: true });
    }
    const bloques = [
      () => { rampa(38, L(4, 8)); abismo(R(L(3, 5)), L(1.5, 3)); llano(14, { control: true }); },
      () => { pilares(R(L(3, 6)), L(1, 3)); escalones(R(L(2, 3))); llano(10, { control: true }); },
      () => { muro(); llano(14, { control: true }); },
      () => { if (rng.next() < 0.5) grieta(); else rio(3, 1); rampa(32, L(5, 9)); llano(8); grieta(); llano(12, { control: true }); }
    ];
    const agua = [() => { rio(R(L(3, 6)), L(1, 2)); llano(12, { control: true }); }, () => { lago(R(L(3, 6))); escalones(2); llano(12, { control: true }); }];
    // número de bloques: 1 (solo un bloque de agua) con d = 0 … 6 (todos) con d = 1
    const nB = 1 + R(d * 5);
    let elegidos;
    if (mundo) {
      // mundo pequeño: lo que estrena el mundo, algo de lo de antes y de los bloques de siempre (según la dificultad) y agua
      const w = ORDEN[bioma] != null ? ORDEN[bioma] : 0, nuevos = ESTRENA[w].map(k => delMundo[k]);
      const repes = [...new Set(ESTRENA.slice(0, w).flat())].filter(k => !ESTRENA[w].includes(k)).map(k => delMundo[k]);
      const otros = repes.concat(bloques, [
        () => { escalones(R(L(2, 3))); llano(8); pilares(R(L(3, 5)), L(1, 2.5)); llano(12, { control: true }); },
        () => { grieta(); llano(8); abismo(R(L(2, 4)), L(0.5, 2)); llano(12, { control: true }); }
      ]);
      const nOtros = Math.max(0, nB - 2);
      while (otros.length > nOtros) otros.splice(rng.int(0, otros.length - 1), 1);
      const aguaM = bioma === 'volcanico' ? agua : agua; // (la lava es «agua» que no se nada)
      elegidos = nuevos.concat(otros, nB >= 3 ? aguaM : [aguaM[rng.int(0, 1)]]);
      // habilidades: la más nueva del mundo, siempre (todos sus tramos); de las de antes, alguna según la dificultad
      const hs = ORDEN_HABILIDADES.filter(h => (habs || []).includes(h));
      if (hs.length) {
        elegidos.push(...deHabilidad[hs[hs.length - 1]]);
        for (const h of hs.slice(0, -1)) if (rng.next() < 0.35 + d * 0.5) { const op = deHabilidad[h]; elegidos.push(op[rng.int(0, op.length - 1)]); }
      }
    } else if (nB === 1) elegidos = [agua[rng.int(0, 1)]];
    else {
      const otros = bloques.slice();
      while (otros.length > nB - 2) otros.splice(rng.int(0, otros.length - 1), 1);
      elegidos = otros.concat(agua);
    }
    if (mundo) {
      // pasos estrechos para los peligros que no se rodean (tantos como ~60 % de los peligros del nivel, hasta 4)
      const clasesP = (Array.isArray(peligros) ? peligros : clasesPeligroMundo(bioma)).filter(c => c !== 'patrulla' && CLASES_PELIGRO.includes(c));
      const cuantos = dBase < 0.15 ? 0 : Math.round(1 + (dBase - 0.15) / 0.85 * 8);
      const nPasos = clasesP.length && cuantos ? Math.min(4, Math.max(1, Math.round(cuantos * 0.6))) : 0;
      for (let k = 0; k < nPasos; k++) {
        const conRodante = clasesP.includes('rodante') && (k === 0 ? clasesP[clasesP.length - 1] === 'rodante' : clasesP.length === 1 || rng.next() < 0.3);
        const variante = ['puente', 'pasillo', 'cornisa'][rng.int(0, 2)];
        elegidos.push(() => { llano(6); paso(variante, conRodante ? L(2, 3.5) : 0); llano(6); });
      }
    }
    for (let k = elegidos.length - 1; k > 0; k--) { const j = rng.int(0, k); [elegidos[k], elegidos[j]] = [elegidos[j], elegidos[k]]; }
    if (!mundo) {
      elegidos.forEach(b => b());
      abismo(R(L(3, 5)), L(2, 5)); escalones(R(L(2, 4))); rampa(20, L(2, 4));
      llano(34, { cumbre: true });
      return T;
    }
    // mundo pequeño: la dificultad crece a lo largo de la ruta (del 75 % al 100 % de la del nivel) y acaba en un gran
    // final elegido por la semilla entre los que permiten las habilidades del mundo
    elegidos.forEach((b, k) => { d = dBase * (0.75 + 0.25 * k / Math.max(1, elegidos.length - 1)); b(); });
    d = dBase;
    const corto = () => llano(rng.range(6, 9));
    const tiene = h => (habs || []).includes(h);
    const finales = [
      () => { if (rng.next() < 0.5) { rampa(rng.range(16, 24), L(2, 4)); corto(); } abismo(R(L(3, 5)), L(2, 5)); corto(); escalones(R(L(2, 4))); },
      () => { rampa(rng.range(18, 28), L(2, 4)); corto(); escalones(2); corto(); muro(); },
      () => { escalones(2); corto(); pilares(R(L(4, 7)), L(3, 6)); },
      () => { rampa(rng.range(16, 24), L(2, 4)); corto(); moviles(R(L(3, 5))); corto(); escalones(2); },
      () => { for (let k = 0, n = R(rng.range(3, 4.4)); k < n; k++) { if (k) llano(rng.range(5, 7)); escalones(R(L(2, 3))); } },
      () => { lanzador(bioma === 'volcanico' || bioma === 'desierto' ? 'geiser' : 'trampolin'); corto(); escalones(R(L(2, 3))); },
      () => { rampa(26, L(5, 8)); tirolina(); corto(); escalones(R(L(2, 4))); },
      () => { grieta(); corto(); rampa(rng.range(20, 30), L(3, 6)); corto(); abismo(R(L(2, 4)), L(1, 3)); }
    ];
    if (tiene('salto_pared')) finales.push(() => { escalones(2); corto(); chimenea(); });
    if (tiene('planeador')) finales.push(() => { planeo(); const pl = T.pop(); rampa(Math.max(30, pl.baja / 0.3), pl.baja); T.push(pl); corto(); escalones(R(L(2, 3))); });
    if (tiene('doble_salto')) finales.push(() => { rampa(rng.range(18, 24), L(2, 4)); corto(); escalonAlto(); corto(); escalones(2); });
    if (tiene('salto_largo')) finales.push(() => { escalones(2); corto(); grietaLarga(); corto(); rampa(rng.range(16, 22), L(2, 4)); });
    const fin = rng.int(0, finales.length - 1);
    finales[fin]();
    // la cumbre: meseta ancha, pico estrecho o mirador sobre el valle
    const forma = ['meseta', 'pico', 'mirador'][rng.int(0, 2)];
    const cumbre = { meseta: [rng.range(32, 40), ANCHO + 5], pico: [rng.range(16, 20), ANCHO + 1], mirador: [rng.range(24, 30), ANCHO + 3] }[forma];
    T.push({ tipo: 'llano', largo: cumbre[0], cumbre: true, forma, anchoCumbre: cumbre[1], final: fin });
    return T;
  }

  function nivelPlataformas(esc, rng, opts) {
    opts = opts || {};
    const t = esc.terreno, Tm = t.tam, r = t.res, p = paso(esc);
    // dificultad: null = el nivel de siempre (tramosPlataformas, sin tocar nada); 0–1 = tramos graduados
    // mundo: el «mundo pequeño» (ruta en lazo alrededor de una montaña, salida junto al pueblo, tejados y gemas);
    // pide dificultad (sin ella, 0,5)
    const mundo = !!opts.mundo;
    const dif = opts.dificultad == null || isNaN(+opts.dificultad) ? (mundo ? 0.5 : null) : clamp(+opts.dificultad, 0, 1);
    const pal = paletaPlataformas(t.bioma);
    // habilidades (solo en el mundo pequeño): las que se pidan o, si no, las del mundo del bioma
    const habs = mundo ? (Array.isArray(opts.habilidades) ? opts.habilidades.slice() : (HABILIDADES_MUNDO[t.bioma] || HABILIDADES_MUNDO.templado).slice()) : [];
    const ANCHO = opts.ancho || (dif == null ? 9 : lerp(11, 6.5, dif)); // media anchura de la parte transitable
    const tramos = dif == null ? tramosPlataformas(rng) : tramosGraduados(rng, dif, ANCHO, mundo, t.bioma, habs, opts.peligros);
    let total = 0;
    for (const tr of tramos) { tr.s0 = total; total += tr.largo; tr.s1 = total; }
    // 1. Eje de la ruta: serpentea de una esquina a la contraria sin salirse del terreno
    const lim = Tm * 0.42, eje = [];
    const trazar = () => {
      eje.length = 0;
      let x = -Tm * 0.34, z = -Tm * 0.3, a = Math.atan2(Tm * 0.6, Tm * 0.68) + rng.range(-0.2, 0.2);
      const fase = rng.range(0, 6.28), amp = rng.range(0.35, 0.6);
      for (let s = 0; s <= total; s += 1) {
        const rumbo = a + Math.sin(s / 70 + fase) * amp;
        let dx = Math.cos(rumbo), dz = Math.sin(rumbo);
        // cerca del borde, gira hacia dentro
        if (Math.abs(x) > lim * 0.9 || Math.abs(z) > lim * 0.9) { const l = Math.hypot(x, z) || 1; dx = dx * 0.6 - x / l * 0.4; dz = dz * 0.6 - z / l * 0.4; const n = Math.hypot(dx, dz); dx /= n; dz /= n; a = Math.atan2(dz, dx) - Math.sin(s / 70 + fase) * amp; }
        eje.push({ s, x, z, tx: dx, tz: dz });
        x += dx; z += dz;
      }
    };
    // ¿el eje se sale o pasa cerca de sí mismo? (la misma regla que comprobarNivelPlataformas, con 10 m de margen)
    const ejeMalo = () => eje.some(q => Math.abs(q.x) > Tm / 2 - 2 || Math.abs(q.z) > Tm / 2 - 2)
      || eje.some((q, i) => i % 4 === 0 && eje.some((q2, j) => j >= i + 60 && j % 4 === 0 && Math.hypot(q.x - q2.x, q.z - q2.z) < 50));
    // Mundo pequeño: espiral alrededor de un centro desplazado a una esquina (en la contraria queda sitio para el pueblo,
    // junto a la salida). El radio baja de ~165 m a ~100 m: siempre se ve el valle, la montaña del centro y el pueblo.
    let centro = null, radioFinal = 0;
    const trazarEspiral = anillo => {
      eje.length = 0;
      const sg = rng.next() < 0.5 ? 1 : -1, th0 = Math.PI / 4 + rng.range(-0.25, 0.25);
      centro = { x: -Tm * 0.085 + rng.range(-8, 8), z: -Tm * 0.085 + rng.range(-8, 8) };
      const r0 = rng.range(155, 172), r1 = anillo ? r0 - rng.range(18, 30) : rng.range(95, 112);
      radioFinal = r1;
      let th = th0;
      for (let s = 0; s <= total; s += 1) {
        const rr = r0 - (r0 - r1) * s / total, dr = -(r0 - r1) / total;
        const cx = Math.cos(th), sz = Math.sin(th);
        let dx = dr * cx - sg * sz, dz = dr * sz + sg * cx; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
        eje.push({ s, x: centro.x + rr * cx, z: centro.z + rr * sz, tx: dx, tz: dz });
        th += sg / rr;
      }
    };
    // Mundo pequeño: la forma del nivel, por semilla (siempre la misma para cada semilla aunque el nivel se rehaga), o la de
    // opts.forma: espiral alrededor de una montaña; anillo alrededor de un lago; valle de punta a punta; zigzag por una
    // ladera con lazos; cresta en arco largo; terrazas (espiral cuadrada alrededor de una meseta)
    const forma = !mundo ? null : FORMAS_NIVEL.includes(opts.forma) ? opts.forma
      : FORMAS_NIVEL[crearAzar(((t.gen && t.gen.semilla) || 1) * 7919 + 13).int(0, FORMAS_NIVEL.length - 1)];
    const empuja = (x, z, a) => { eje.push({ s: eje.length, x, z, tx: Math.cos(a), tz: Math.sin(a) }); };
    // valle: de una esquina hacia la contraria, serpenteando (como el nivel de siempre, con la salida más adentro)
    const trazarValle = () => {
      centro = null;
      const piezas = []; let sg = rng.next() < 0.5 ? 1 : -1;
      for (let k = 0; k < 20; k++) { piezas.push([rng.range(12, 35), sg * rng.range(1.2, 1.7), rng.range(60, 85)]); sg = -sg; }
      // (la primera curva, a medias: el rumbo medio queda en la diagonal)
      piezas[0][1] /= 2;
      porPiezas(0, 0, rng.next() * Math.PI * 2, piezas, 0.05);
      centrar();
    };
    // tramos rectos y giros en curva (a: rumbo; cada pieza: [largo recto, giro en rad, radio del giro]); el resto, recto
    const porPiezas = (x, z, a, piezas, ondula) => {
      eje.length = 0;
      const fase = rng.range(0, 6.28);
      let k = 0, resto = piezas.length ? piezas[0][0] : Infinity, enGiro = false, giroResto = 0;
      for (let s = 0; s <= total; s += 1) {
        const ond = ondula ? Math.sin(s / 23 + fase) * ondula : 0;
        empuja(x, z, a + ond);
        if (k < piezas.length && !enGiro && resto <= 0) { enGiro = true; giroResto = Math.abs(piezas[k][1]) * piezas[k][2]; }
        if (enGiro) { a += Math.sign(piezas[k][1]) / piezas[k][2]; giroResto -= 1; if (giroResto <= 0) { enGiro = false; k++; resto = k < piezas.length ? piezas[k][0] : Infinity; } }
        else resto -= 1;
        x += Math.cos(a + ond); z += Math.sin(a + ond);
      }
      eje.forEach((q, i) => { const b = eje[Math.min(eje.length - 1, i + 1)], c = eje[Math.max(0, i - 1)], l = Math.hypot(b.x - c.x, b.z - c.z) || 1; q.tx = (b.x - c.x) / l; q.tz = (b.z - c.z) / l; });
    };
    // lleva la forma al centro del mapa (con un poco de juego): así cabe aunque sea larga
    const centrar = () => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of eje) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
      // que toda la ruta quepa y, dentro de eso, que la salida quede a ≥ 150 m del borde (detrás va el pueblo)
      const mover = (a0, a1, sa) => {
        const lo = -(Tm / 2 - 30) - a0, hi = (Tm / 2 - 30) - a1, slo = -(Tm / 2 - 150) - sa, shi = (Tm / 2 - 150) - sa;
        if (lo > hi) return -(a0 + a1) / 2;
        const l = Math.max(lo, slo), h = Math.min(hi, shi);
        return l <= h ? rng.range(l, h) : (slo > hi ? hi : lo);
      };
      const dx = mover(x0, x1, eje[0].x), dz = mover(z0, z1, eje[0].z);
      for (const q of eje) { q.x += dx; q.z += dz; }
      if (centro) { centro.x += dx; centro.z += dz; }
    };
    // zigzag: tramos largos de lado a lado de una ladera, separados ~68 m, unidos por lazos de 180°
    const trazarZigzag = () => {
      centro = null;
      const R = 34, n = Math.max(2, Math.ceil(total / (300 + Math.PI * R))), Lg = Math.max(110, total / n - Math.PI * R);
      const au = rng.next() * Math.PI * 2, ux = Math.cos(au), uz = Math.sin(au), sg = rng.next() < 0.5 ? 1 : -1, vx = -uz * sg, vz = ux * sg;
      const piezas = []; for (let k = 0; k < n; k++) piezas.push([Lg, (k % 2 ? -1 : 1) * sg * Math.PI, R]);
      const ancho = Lg, fondo = (n - 1) * 2 * R;
      porPiezas(-ux * ancho / 2 - vx * fondo / 2, -uz * ancho / 2 - vz * fondo / 2, au, piezas, 0.12);
      centrar();
    };
    // cresta: un arco largo (radio 200–300 m) que cambia de sentido una vez
    const trazarCresta = () => {
      centro = null;
      const a0 = rng.next() * Math.PI * 2, sg = rng.next() < 0.5 ? 1 : -1, R1 = rng.range(150, 220), R2 = rng.range(150, 220);
      const r1 = rng.range(10, 30), g = Math.min(2.2, (total * 0.48 - r1) / R1);
      porPiezas(0, 0, a0, [[r1, sg * g, R1], [rng.range(5, 20), -sg * Math.min(2.4, (total * 0.5) / R2), R2]], 0.06);
      centrar();
    };
    // terrazas: espiral cuadrada (tramos rectos y esquinas de 90°) hacia una meseta en el centro
    const trazarTerrazas = () => {
      const sg = rng.next() < 0.5 ? 1 : -1, L1 = rng.range(250, 300), paso = 64, Rc = 20, piezas = [];
      let L = L1;
      for (let k = 0; k < 9 && L > 70; k++) { piezas.push([L - 2 * Rc, sg * Math.PI / 2, Rc]); if (k % 2 === 1) L -= paso; }
      const a0 = rng.next() * Math.PI * 2;
      // el centro del cuadrado de fuera, cerca del centro del mapa
      const cx = rng.range(-25, 25), cz = rng.range(-25, 25), ux = Math.cos(a0), uz = Math.sin(a0), vx = -uz * sg, vz = ux * sg;
      centro = { x: cx, z: cz };
      porPiezas(cx - ux * L1 / 2 - vx * L1 / 2, cz - uz * L1 / 2 - vz * L1 / 2, a0, piezas, 0.02);
    };
    const TRAZOS = { espiral: trazarEspiral, lago: () => { trazarEspiral(true); }, valle: trazarValle, zigzag: trazarZigzag, cresta: trazarCresta, terrazas: trazarTerrazas };
    const trazo = mundo ? TRAZOS[forma] : trazar;
    trazo();
    // en los niveles graduados se vuelve a trazar aquí (es barato) en lugar de rehacer el nivel entero
    // (en el mundo pequeño, además, la salida a ≥ 140 m de los bordes: detrás va el pueblo)
    const salidaMala = () => mundo && (Math.abs(eje[0].x) > Tm / 2 - 140 || Math.abs(eje[0].z) > Tm / 2 - 140);
    if (dif != null) for (let k = 0; k < 60 && (ejeMalo() || salidaMala()); k++) trazo();
    // la montaña grande (y en el anillo, el lago del centro): en la espiral, en su centro; en las demás formas, el sitio más
    // apartado de la ruta cerca de su final (en las terrazas, el centro de la espiral cuadrada: una meseta)
    let lagoCentro = null;
    if (mundo) {
      const dMin = (x, z) => { let m = Infinity; for (let i = 0; i < eje.length; i += 3) m = Math.min(m, Math.hypot(eje[i].x - x, eje[i].z - z)); return m; };
      if (forma === 'lago') { lagoCentro = { x: centro.x, z: centro.z, radio: Math.max(35, Math.round(dMin(centro.x, centro.z) - ANCHO - 48)) }; centro = null; }
      if (forma !== 'espiral' && forma !== 'terrazas') {
        const fin = eje[eje.length - 1];
        let mejor = null;
        for (let x = -Tm / 2 + 70; x <= Tm / 2 - 70; x += 16) for (let z = -Tm / 2 + 70; z <= Tm / 2 - 70; z += 16) {
          if (lagoCentro && Math.hypot(x - lagoCentro.x, z - lagoCentro.z) < lagoCentro.radio + 60) continue;
          const dm = dMin(x, z); if (dm < ANCHO + 60) continue;
          const v = Math.min(dm, 140) - Math.hypot(x - fin.x, z - fin.z) * 0.35;
          if (!mejor || v > mejor.v) mejor = { x, z, v, dm };
        }
        centro = mejor ? { x: mejor.x, z: mejor.z } : { x: fin.x + fin.tx * 90, z: fin.z + fin.tz * 90 };
      }
      radioFinal = Math.min(mundo && forma === 'espiral' ? radioFinal : Infinity, dMin(centro.x, centro.z));
    }
    const en = s => eje[Math.max(0, Math.min(eje.length - 1, Math.round(s)))];
    // posición en el mundo de (s, lat). El nivel de siempre redondea s al metro; el graduado interpola (los huecos
    // que se piden son los que salen)
    const aMundo = dif == null ? (s, lat) => { const q = en(s); return { x: q.x - q.tz * lat, z: q.z + q.tx * lat }; }
      : (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    // 2. Alturas del recorrido (absolutas): empieza un poco por encima del valle
    const base = t.alturas.slice();
    const baseEn = (xx, zz) => alturaEn(esc, xx, zz);
    // la salida, ya en lo alto de una meseta: cortados a los lados desde el principio (en el mundo pequeño, a ras de suelo,
    // en la calle junto al pueblo: los tejados la suben)
    let H = baseEn(eje[0].x, eje[0].z) + (mundo ? 0.3 : 12);
    for (const tr of tramos) {
      tr.h0 = H;
      if (tr.tipo === 'rampa' || tr.tipo === 'paso') H += tr.sube;
      else if (tr.tipo === 'escalones') H += tr.n * tr.alto;
      else if (tr.tipo === 'abismo' || tr.tipo === 'pilares' || tr.tipo === 'rio') H += tr.sube;
      else if (tr.tipo === 'muro') H += tr.alto;
      else if (tr.tipo === 'tejados' || tr.tipo === 'moviles' || tr.tipo === 'trampolin' || tr.tipo === 'geiser') H += tr.sube;
      else if (tr.tipo === 'tirolina' || tr.tipo === 'tobogan' || tr.tipo === 'planeo') H -= tr.baja;
      else if (tr.tipo === 'chimenea' || tr.tipo === 'escalon_alto' || (tr.tipo === 'grieta' && tr.sube)) H += tr.sube;
      tr.h1 = H;
    }
    const Nv = crearRuido(rng.int(1, 99999));
    const busca = s => { let lo = 0, hi = tramos.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tramos[m].s0 <= s) lo = m; else hi = m - 1; } return tramos[lo]; };
    // perfil(s, lat) → { h, hueco, ancho }
    const perfil = (s, lat) => {
      const tr = busca(Math.max(0, Math.min(total - 0.001, s))), u = s - tr.s0;
      switch (tr.tipo) {
        case 'rampa': return { h: tr.h0 + tr.sube * suave(u / tr.largo) };
        case 'paso': { // suelo estrecho; a los lados, vacío (como un pilar en un tajo) o pared de 5 m
          const h = tr.h0 + tr.sube * Math.min(1, Math.max(0, u / tr.largo));
          // (el suelo se talla 1,6 m más ancho por cada lado: al interpolar la rejilla, girada respecto de la ruta, el borde se
          // suaviza hasta 1,8 m; así lo de anchoPaso queda llano)
          if (Math.abs(lat) < tr.anchoPaso / 2 + BORDE_PASO) return tr.variante === 'puente' ? { h, pilar: true } : { h };
          const pared = tr.variante === 'pasillo' || (tr.variante === 'cornisa' && Math.sign(lat) === tr.lado);
          return pared ? { h: h + 5, pared: true } : { h, hueco: true };
        }
        case 'escalones': { const k = Math.min(tr.n, Math.max(0, Math.floor((u - 1) / tr.huella) + 1)); return { h: tr.h0 + k * tr.alto }; }
        // en los bordes del tajo el suelo llega hasta el último punto de la rejilla (si no, al interpolar entre
        // puntos el hueco saldría una celda más ancho por cada lado)
        case 'trampolin': case 'geiser': case 'escalon_alto': return { h: u > tr.sPared - p * 0.8 ? tr.h1 : tr.h0 };
        case 'chimenea': // el fondo entre las dos paredes, a h0; las paredes y lo de arriba, a h1
          return u < tr.Lc && Math.abs(lat) < tr.w / 2 ? { h: tr.h0 } : u < tr.Lc ? { h: tr.h1, pared: true } : { h: tr.h1 };
        case 'tobogan': // canaleta: bajada recta y bordes algo más altos
          return { h: tr.h0 - tr.baja * Math.min(1, Math.max(0, u / tr.largo)) + (Math.abs(lat) > ANCHO * 0.6 ? 1 : 0) };
        case 'nado': {
          // remanso: agua entre dos paredes altas; orillas a 0,5 m sobre el agua
          if (u < p * 0.8 || u > tr.largo - p * 0.8) return { h: u < tr.largo / 2 ? tr.h0 : tr.h1 };
          return Math.abs(lat) < ANCHO - 1 ? { h: tr.h0 - 3.5, charca: true } : { h: tr.h0 + 5, pared: true };
        }
        case 'grieta': case 'abismo': case 'moviles': case 'tirolina': case 'planeo': return u < p * 0.8 ? { h: tr.h0 } : u > tr.largo - p * 0.8 ? { h: tr.h1 } : { h: tr.h0, hueco: true };
        case 'muro': return { h: u < tr.largo - 2 + Nv.ruido(lat / 6, tr.s0) * 0.8 ? tr.h0 : tr.h1 };
        case 'tejados': return { h: u > tr.sPared - p * 0.8 ? tr.h1 : tr.h0 }; // calle y, al fondo, el muro de roca
        case 'lago': {
          // poza: fondo bajo el agua entre dos paredes altas que no se pueden saltar
          if (u < p * 0.8 || u > tr.largo - p * 0.8) return { h: u < tr.largo / 2 ? tr.h0 : tr.h1 };
          const dl = Math.abs(lat);
          if (dl < ANCHO - 1) return { h: tr.h0 - 4.5, charca: true };
          return { h: tr.h0 + 5, pared: true };
        }
        case 'rio':
        case 'pilares': {
          for (const pi of tr.pi) if (Math.hypot(u - pi.s, lat - pi.lat) < pi.r + p * 0.4) return { h: tr.h0 + pi.y, pilar: true };
          return u < p * 0.8 ? { h: tr.h0 } : u > tr.largo - p * 0.8 ? { h: tr.h1 } : { h: tr.h0, hueco: true };
        }
        default: return { h: tr.h0, ancho: tr.cumbre ? (tr.anchoCumbre || ANCHO + 5) : undefined };
      }
    };
    // altura de la ruta suavizada (para la forma del macizo: sin escalones ni huecos)
    const hSuave = new Float32Array(eje.length);
    { const crudo = eje.map(q => perfil(q.s, 0).h); for (let i = 0; i < eje.length; i++) { let a2 = 0, n2 = 0; for (let d = -18; d <= 18; d++) { const v = crudo[Math.max(0, Math.min(eje.length - 1, i + d))]; a2 += v; n2++; } hSuave[i] = a2 / n2; } }
    // 3. Tallar el terreno: cada punto toma el perfil del punto del eje más cercano
    // para cada punto de la rejilla, el punto del eje más cercano (se recorre cada punto del eje y su entorno)
    const ALC = 175, mejorD = new Float32Array(r * r).fill(Infinity), mejorI = new Int32Array(r * r).fill(-1);
    // Macizo: la ruta va por el borde de una montaña que baja al valle. Es la envolvente (el máximo) de unos conos suaves
    // bajo cada punto de la ruta: continuo aunque la ruta serpentee. Bajo la ruta queda un cortado de 10–22 m (no se
    // sube andando desde abajo) y luego una ladera tendida (≤ ~25°) que se funde con el valle.
    const macizo = base.slice();
    // (en los niveles graduados, 4 m más: los tajos de cadenas largas tampoco se rodean por el macizo)
    const corteEn = dif == null ? qi => 10 + (Nv.ruido(eje[qi].s / 40, 11) * 0.5 + 0.5) * 12 : qi => (forma === 'cresta' ? 24 : 14) + (Nv.ruido(eje[qi].s / 40, 11) * 0.5 + 0.5) * 12;
    const rad = Math.ceil(ALC / p), m0 = Tm / 2;
    eje.forEach((q, qi) => {
      const ci = Math.round((q.x + m0) / p), cj = Math.round((q.z + m0) / p);
      const cono = qi % 2 === 0, hq = hSuave[qi] - corteEn(qi), bq = alturaEn(esc, q.x, q.z);
      const alc = Math.max(60, (hq - bq) * 2.3) + (Nv.ruido(q.s / 60, 21) * 0.5 + 0.5) * 30;
      for (let j = Math.max(0, cj - rad); j <= Math.min(r - 1, cj + rad); j++) for (let i = Math.max(0, ci - rad); i <= Math.min(r - 1, ci + rad); i++) {
        const k = j * r + i, d = (-m0 + i * p - q.x) ** 2 + (-m0 + j * p - q.z) ** 2;
        if (d < mejorD[k]) { mejorD[k] = d; mejorI[k] = qi; }
        if (cono && hq > base[k]) { const v = lerp(hq, base[k], suaveEntre(0, alc, Math.sqrt(d) - ANCHO - 6)); if (v > macizo[k]) macizo[k] = v; }
      }
    });
    // Mundo pequeño: entre dos vueltas de la espiral, la ladera de la vuelta de dentro (más alta) no debe asomar por encima
    // de la de fuera (sería un atajo cuesta arriba): cada punto, como mucho a la altura bajo su punto de la ruta más cercano
    if (mundo) for (let k = 0; k < r * r; k++) {
      const qi = mejorI[k];
      if (qi < 0 || mejorD[k] > (ANCHO + 60) * (ANCHO + 60)) continue;
      macizo[k] = Math.min(macizo[k], Math.max(base[k], hSuave[qi] - corteEn(qi)));
    }
    const sendero = new Set();
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const wx = -Tm / 2 + i * p, wz = -Tm / 2 + j * p;
      const best = mejorI[j * r + i] >= 0 ? eje[mejorI[j * r + i]] : null, bd = mejorD[j * r + i];
      if (!best || bd > ALC * ALC) continue;
      const k = j * r + i, b = base[k];
      // posición a lo largo (s) y de lado (lat), proyectando sobre la tangente del punto más cercano
      const s = best.s + ((wx - best.x) * best.tx + (wz - best.z) * best.tz);
      const lat = -(wx - best.x) * best.tz + (wz - best.z) * best.tx;
      // más allá de los extremos de la ruta, la distancia cuenta como si fuera de lado (el macizo la rodea igual)
      const fuera = Math.max(0, -s, s - total), dl = Math.hypot(lat, fuera);
      const pf = perfil(Math.max(0, Math.min(total - 0.01, s)), lat), ancho = (pf.ancho || ANCHO) + Nv.ruido(s / 25, lat / 40 + 3) * 1.5;
      const mz = macizo[k], caida = Math.max(0, pf.h - mz), margen = 2.5 + caida * (0.22 + (Nv.ruido(s / 18, lat) * 0.5 + 0.5) * 0.25);
      if (pf.hueco || pf.pilar) {
        if (pf.pilar) { t.alturas[k] = pf.h; continue; }
        // tajo: un barranco que corta el macizo de lado a lado, con el fondo bien por debajo de la ruta
        const fondo = Math.min(b, pf.h - 14) - 4;
        const lado = ancho + margen + 10;
        t.alturas[k] = dl < lado ? lerp(fondo, mz, suaveEntre(lado - 8, lado, dl)) : mz;
        if (dl < lado - 6 && busca(Math.max(0, Math.min(total - 0.01, s))).tipo === 'rio') t.materiales[k] = pal.lecho; // lecho del río: grava (o el del bioma), sin hierba
        continue;
      }
      const anchoEf = pf.pared || pf.charca ? ANCHO + 2.5 : ancho; // las paredes de la poza, enteras hasta el borde
      const w = suaveEntre(anchoEf, anchoEf + margen, dl);
      t.alturas[k] = lerp(pf.h, mz, w);
      if (dl < 1.4 && !pf.ancho && !pf.charca) sendero.add(k);
      if (pf.charca) t.materiales[k] = pal.lecho;
    }
    // los bordes de los tajos, rectos: el punto cuyo eje cae en el tajo pero está pegado a suelo transitable no se suaviza
    // 4. Suelo: senda de tierra por el centro, roca en las paredes (lo hace el material automático por pendiente)
    // las laderas del macizo, de hierba (la roca, solo en las paredes: el material automático la pone por pendiente)
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i;
      if (mejorI[k] < 0 || t.materiales[k] || Math.abs(t.alturas[k] - base[k]) < 0.5) continue;
      if (pendienteIdx(esc, i, j) < 0.8) t.materiales[k] = pal.ladera;
    }
    for (const k of sendero) { // la senda, solo donde se pisa (no por las paredes ni los bordes de los tajos)
      const i = k % r, j = (k - i) / r, h = t.alturas[k];
      const empinado = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a2, b2]) => { const ii = i + a2, jj = j + b2; return ii >= 0 && jj >= 0 && ii < r && jj < r && Math.abs(t.alturas[jj * r + ii] - h) > p * 0.9; });
      if (!empinado) t.materiales[k] = pal.senda;
    }
    // el suelo de los toboganes: hielo en la nieve, arena en el desierto, barro en los demás (sin hierba)
    const SUP_TOBOGAN = { nevado: ['hielo', 12], desierto: ['arena', 5] }[t.bioma] || ['barro', 8];
    for (const tr of tramos) if (tr.tipo === 'tobogan') {
      tr.superficie = SUP_TOBOGAN[0];
      for (let u = 0; u <= tr.largo; u += 0.5) for (let lat = -ANCHO * 0.6; lat <= ANCHO * 0.6; lat += 0.5) {
        const q = aMundo(tr.s0 + u, lat), g = aRejilla(esc, q.x, q.z), i = Math.round(g.gi), j = Math.round(g.gj);
        if (i >= 0 && j >= 0 && i < r && j < r) t.materiales[j * r + i] = SUP_TOBOGAN[1];
      }
    }
    t.rocaPared = t.rocaPared || pal.roca;
    // 5. Elementos: salida, controles, plataformas, repisas, monedas, meta y un punto de vista
    const rotEn = s => { const q = en(s); return Math.round(Math.atan2(q.tx, q.tz) * 180 / Math.PI); };
    const ponerY = (el, hAbs) => { el.y = Math.max(0, hAbs - alturaEn(esc, el.x, el.z)); return el; };
    const moneda = (s, lat, hAbs) => { const q = aMundo(s, lat); return ponerY(crearElemento(esc, 'moneda', q.x, q.z), hAbs + 1.6); };
    const plataforma = (s, lat, hAbs, tam, props) => {
      const q = aMundo(s, lat);
      const el = crearElemento(esc, 'plataforma', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, Object.assign({ ancho: tam, fondo: tam, grosor: 1.2, color: '#8c7a6b', borde: '#7bc96f', textura: 'piedra/t02' }, props || {}));
      el.rotY = rotEn(s);
      return ponerY(el, hAbs - 1.2); // la cara de arriba, a la altura hAbs
    };
    let nControl = 0;
    const plataformas = [];
    for (const tr of tramos) {
      if (tr.inicio) { const q = en(tr.s0 + 4); const el = crearElemento(esc, 'inicio', q.x, q.z); el.rotY = rotEn(tr.s0 + 4); }
      if (tr.control) { const q = en(tr.s0 + tr.largo / 2); const el = crearElemento(esc, 'checkpoint', q.x, q.z, { orden: ++nControl, ancho: ANCHO * 2 - 2, alto: 5, nombre: 'Control ' + nControl }); el.rotY = rotEn(tr.s0 + tr.largo / 2); }
      if (tr.tipo === 'grieta') moneda(tr.s0 + tr.largo / 2, 0, tr.h0 + 1);
      if (tr.tipo === 'abismo') {
        tr.pl.forEach((pl, k) => {
          const q0 = aMundo(tr.s0 + pl.s, pl.lat);
          const el = plataforma(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y, pl.tam, Object.assign({ estilo: 'islote', piedra: piedraPared(esc, q0.x, q0.z) || 'granito', textura: '', grosor: 1.2 }, pal.islote ? { suelo: pal.islote } : {}, tr.cae ? { cae: tr.cae } : {}));
          plataformas.push({ el, h: tr.h0 + pl.y, tam: pl.tam, s: tr.s0 + pl.s, lat: pl.lat, tramo: tr });
          if (k % 2 === 1) moneda(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y);
        });
      }
      if (tr.tipo === 'pilares' || tr.tipo === 'rio') tr.pi.forEach((pi, k) => { if (k % 2 === 0) moneda(tr.s0 + pi.s, pi.lat, tr.h0 + pi.y); });
      if (tr.tipo === 'rio' || tr.tipo === 'lago') {
        // la lámina de agua: en el río, al fondo del cañón y a lo largo de él; en la poza, entre sus paredes
        const sm = tr.s0 + tr.largo / 2, q = en(sm);
        let nivelAgua, ancho, largo;
        if (tr.tipo === 'rio') {
          let fondo = Infinity;
          for (let u = 2; u < tr.largo - 2; u += 1) for (const lat of [-4, 0, 4]) { const qq = aMundo(tr.s0 + u, lat); if (!tr.pi.some(pi => Math.hypot(u - pi.s, lat - pi.lat) < pi.r + 1.5)) fondo = Math.min(fondo, alturaEn(esc, qq.x, qq.z)); }
          nivelAgua = fondo + 1.6; largo = tr.largo + 2; ancho = (ANCHO + 30) * 2;
        } else { nivelAgua = tr.h0 - 0.9; largo = tr.largo; ancho = (ANCHO - 1) * 2 + 3; } // ancho: de lado; largo: a lo largo de la ruta (bordes metidos en la roca)
        const ag = crearElemento(esc, 'agua', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, Object.assign({ ancho: Math.round(ancho * 10) / 10, largo: Math.round(largo * 10) / 10, color: tr.tipo === 'rio' ? pal.rio : pal.poza, corriente: tr.tipo === 'rio' ? (pal.lava ? 0.25 : 1) : 0,
          nombre: pal.lava ? (tr.tipo === 'rio' ? 'Río de lava' : 'Charca de lava') : tr.tipo === 'rio' ? 'Río del cañón' : 'Poza' }, pal.lava ? { lava: true } : {}, mundo ? { nadable: false } : {}));
        ag.rotY = rotEn(sm); ag.y = nivelAgua - alturaEn(esc, ag.x, ag.z); tr.nivelAgua = nivelAgua; // (puede ser negativa: el centro cae en un pilar)
      }
      if (tr.tipo === 'lago') {
        tr.pd.forEach((pd, k) => {
          const q0 = aMundo(tr.s0 + pd.s, pd.lat);
          const el = plataforma(tr.s0 + pd.s, pd.lat, tr.h0 + pd.y, pd.tam, { estilo: 'piedra', piedra: piedraPared(esc, q0.x, q0.z) || 'gris', textura: '', grosor: 1.6 });
          plataformas.push({ el, h: tr.h0 + pd.y, tam: pd.tam, s: tr.s0 + pd.s, lat: pd.lat, tramo: tr });
          if (k % 2 === 0) moneda(tr.s0 + pd.s, pd.lat, tr.h0 + pd.y);
        });
      }
      if (tr.tipo === 'moviles') {
        // plataformas de vaivén a lo largo de la ruta (props.movimiento; la posición del elemento es el centro)
        tr.pl.forEach((pl, k) => {
          const q0 = aMundo(tr.s0 + pl.s, pl.lat), qq = en(tr.s0 + pl.s);
          const el = plataforma(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y, pl.tam, Object.assign({ estilo: 'islote', piedra: piedraPared(esc, q0.x, q0.z) || 'granito', textura: '', grosor: 1.2,
            movimiento: { tipo: 'vaiven', eje: [Math.round(qq.tx * 1000) / 1000, 0, Math.round(qq.tz * 1000) / 1000], amplitud: Math.round(tr.amp * 100) / 100, periodo: Math.round(tr.periodo * 100) / 100, fase: pl.fase } }, pal.islote ? { suelo: pal.islote } : {}));
          plataformas.push({ el, h: tr.h0 + pl.y, tam: pl.tam, s: tr.s0 + pl.s, lat: pl.lat, tramo: tr });
          if (k % 2 === 1) moneda(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y);
        });
      }
      if (tr.tipo === 'trampolin' || tr.tipo === 'geiser') {
        const L2 = tr.lanz, q = aMundo(tr.s0 + L2.s, 0);
        const forma = { otono: 'seta', templado: 'seta', tropical: 'seta' }[t.bioma] || 'tronco';
        tr.lanzEl = crearElemento(esc, tr.tipo, Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, tr.tipo === 'geiser'
          ? { radio: Math.round(L2.r * 100) / 100, impulso: L2.impulso, periodo: L2.periodo, activo: L2.activo, fase: L2.fase, agua: !pal.lava }
          : { radio: Math.round(L2.r * 100) / 100, alto: L2.alto, impulso: L2.impulso, forma });
        tr.lanzEl.rotY = rotEn(tr.s0 + L2.s);
        moneda(tr.s0 + tr.sPared + 2, 0, tr.h1);
      }
      if (tr.tipo === 'tirolina') {
        // poste en el borde de este lado (a la derecha del camino) y el cable hasta el otro lado, más bajo
        const a = aMundo(tr.s0 - 1.5, 2), b = aMundo(tr.s1 + 1.5, 2);
        const el = crearElemento(esc, 'tirolina', Math.round(a.x * 10) / 10, Math.round(a.z * 10) / 10, { alto: tr.alto,
          hasta: { x: Math.round(b.x * 100) / 100, y: Math.round((tr.h1 + tr.colgar) * 100) / 100, z: Math.round(b.z * 100) / 100 } });
        el.rotY = rotEn(tr.s0); el.y = Math.max(0, tr.h0 - alturaEn(esc, el.x, el.z));
        tr.tirEl = el;
      }
      if (tr.tipo === 'tobogan') {
        const sm = tr.s0 + tr.largo / 2, q = en(sm);
        const z = crearElemento(esc, 'zona_deslizar', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: Math.round(ANCHO * 1.2 * 10) / 10, largo: Math.round(tr.largo * 10) / 10, superficie: tr.superficie, nombre: 'Tobogán' });
        z.rotY = rotEn(sm); z.y = Math.max(0, (tr.h0 + tr.h1) / 2 - alturaEn(esc, z.x, z.z));
        moneda(sm, 0, (tr.h0 + tr.h1) / 2);
      }
      if (tr.tipo === 'chimenea' || tr.tipo === 'escalon_alto' || tr.tipo === 'planeo') moneda(tr.s1 + 2, 0, tr.h1);
      if (tr.tipo === 'nado') {
        const sm = tr.s0 + tr.largo / 2, q = en(sm);
        const ag = crearElemento(esc, 'agua', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: Math.round(((ANCHO - 1) * 2 + 3) * 10) / 10, largo: Math.round(tr.largo * 10) / 10,
          color: pal.poza, corriente: 0.2, nadable: true, nombre: 'Remanso' });
        ag.rotY = rotEn(sm); tr.nivelAgua = tr.h0 - 0.5; ag.y = tr.nivelAgua - alturaEn(esc, ag.x, ag.z);
        moneda(sm, 0, tr.nivelAgua);
      }
      if (tr.tipo === 'tejados') {
        // casas de azotea plana, de la más baja (un cobertizo) a la más alta: sus tejados son las plataformas
        const pared = { templado: 'piedra/t07', otono: 'piedra/t01', desierto: 'piedra/t04', nevado: 'piedra/t03', volcanico: 'piedra/t06', tropical: 'piedra/t07' }[t.bioma] || 'piedra/t07';
        tr.casasEls = tr.casas.map((c, k) => {
          const q = aMundo(tr.s0 + c.s, c.lat);
          const el = crearElemento(esc, 'casa', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10,
            { ancho: Math.round(c.ancho * 100) / 100, fondo: Math.round(c.fondo * 100) / 100, alto: Math.round(c.alto * 100) / 100, tejado: 'plano', pared, nombre: k ? 'Casa' : 'Cobertizo' });
          el.rotY = rotEn(tr.s0 + c.s);
          if (k % 2) moneda(tr.s0 + c.s, c.lat, tr.h0 + c.alto);
          return el;
        });
        // el acceso a la primera casa, contra su fachada de la calle (la que mira a la salida)
        const ac = tr.acceso, qa = aMundo(tr.s0 + ac.s, 0), rot = rotEn(tr.s0 + ac.s), redo = v => Math.round(v * 100) / 100;
        const MADERA = 'madera/t08', PIEDRA = { templado: 'piedra/t05', otono: 'piedra/t01', desierto: 'piedra/t04', nevado: 'piedra/t03', volcanico: 'piedra/t06', tropical: 'piedra/t05' }[t.bioma] || 'piedra/t05';
        if (ac.pila) {
          // piezas apiladas: la más alta pegada a la casa; de frente (o en la esquina) en fila hacia la salida, de costado en
          // fila hacia el borde de la calle
          const c0 = tr.casas[0], piezas = [];
          let acum = 0;
          for (let k = ac.pila.length - 1; k >= 0; k--) {
            const q = ac.pila[k];
            let sP, lP;
            if (ac.lado === 'costado') { lP = ac.signo * (c0.ancho / 2 + acum + q.ancho / 2); sP = c0.s - c0.fondo / 2 + 0.2 + q.fondo / 2; acum += q.ancho; }
            else { sP = c0.s - c0.fondo / 2 - acum - q.fondo / 2; lP = ac.lado === 'esquina' ? ac.signo * (c0.ancho / 2 - q.ancho / 2 + 0.15) : 0; acum += q.fondo; }
            const w = aMundo(tr.s0 + sP, lP);
            piezas.unshift(Object.assign({ x: redo(w.x), z: redo(w.z), s: sP, lat: lP }, q));
          }
          const cx = piezas.reduce((a, q) => a + q.x, 0) / piezas.length, cz = piezas.reduce((a, q) => a + q.z, 0) / piezas.length;
          tr.accesoEl = crearElemento(esc, 'apilado', redo(cx), redo(cz), { medio: ac.medio, lado: ac.lado, piezas: piezas.map(q => ({ x: q.x, z: q.z, ancho: q.ancho, fondo: q.fondo, alto: q.alto, aspecto: q.aspecto })), nombre: 'Entrada' });
          tr.accesoEl.rotY = rot;
          ac.piezas = piezas;
          tr.accesoEl.props.huella = [Math.round(ac.lado === 'costado' ? acum * 2 + 2 : 6), Math.round(ac.lado === 'costado' ? 6 : acum + 3)];
        } else if (ac.medio === 'rampa') tr.accesoEl = crearElemento(esc, 'rampa', redo(qa.x), redo(qa.z), { ancho: 2.4, alto: redo(ac.alto), largo: redo(ac.largo), color: '#ffffff', textura: MADERA, nombre: 'Rampa' });
        else if (ac.medio === 'escalera') tr.accesoEl = crearElemento(esc, 'escalera', redo(qa.x), redo(qa.z), { ancho: 1.8, alto: redo(ac.alto), largo: redo(ac.largo), textura: PIEDRA });
        else if (ac.medio === 'escalera_mano') {
          const qm = aMundo(tr.s0 + ac.s + ac.largo / 2 - 0.15, 0); // al pie de la fachada
          tr.accesoEl = crearElemento(esc, 'escalera_mano', redo(qm.x), redo(qm.z), { ancho: 0.6, alto: redo(ac.alto + 0.9) });
        } else {
          const m = Math.max(1, Math.ceil(ac.alto / 1.9) - 1), niveles = [];
          for (let i = 1; i <= m; i++) niveles.push(redo(ac.alto * i / (m + 1)));
          tr.accesoEl = crearElemento(esc, 'andamio', redo(qa.x), redo(qa.z), { ancho: 2.6, fondo: redo(ac.largo), niveles, grosor: 0.12 });
        }
        if (!ac.pila) {
          tr.accesoEl.rotY = ac.medio === 'escalera_mano' ? (rot + 180) % 360 : rot; // la escalera de mano mira al que sube
          tr.accesoEl.props.huella = [6, Math.round(ac.largo + 3)];
        }
        moneda(tr.s0 + tr.sPared + 2, 0, tr.h1);
      }
      if (tr.tipo === 'muro') {
        // repisas pegadas a la pared, en zigzag, para subir a lo alto (plataformas puras para llegar a otra parte del terreno)
        const sPared = tr.s0 + tr.largo - 2;
        const repLat = tr.repLat || 3.2, repTam = tr.repTam || 3.2;
        tr.repEls = [];
        for (let k = 0; k < tr.n; k++) {
          const hk = tr.h0 + (k + 1) * tr.alto / (tr.n + 0.5);
          const lat = (k % 2 ? 1 : -1) * repLat;
          tr.repEls.push(plataforma(tr.repTam ? sPared - 0.3 - repTam / 2 : sPared - 1.9, lat, hk, repTam, { estilo: 'madera', grosor: tr.repGrosor || 0.8, color: '#7a6a58', borde: '#9c8f7c', textura: 'madera/t01' }));
          (tr.repisas = tr.repisas || []).push(hk);
        }
        moneda(sPared + 3, 0, tr.h1);
      }
      if (tr.cumbre) { // (en el mundo pequeño, en el último punto de la ruta)
        const sMeta = mundo ? eje[eje.length - 1].s : tr.s0 + tr.largo * 0.6, q = en(sMeta);
        const meta = crearElemento(esc, 'meta', q.x, q.z, { ancho: ANCHO * 2, alto: 6 }); meta.rotY = rotEn(sMeta);
        tr.sMeta = sMeta;
        tr.meta = meta;
      }
    }
    // Viento (mundo pequeño, no hace falta para pasar): corrientes que suben sobre los tajos en el desierto y en las
    // cumbres; ráfagas de lado en la nieve. Y un potenciador por fase, del tipo de su mundo.
    if (mundo) {
      const ruido = rng.next();
      let rafagas = 0;
      for (const tr of tramos) {
        if (t.bioma === 'desierto' && (tr.tipo === 'abismo' || tr.tipo === 'moviles')) {
          const sm = tr.s0 + tr.largo / 2, q = en(sm), base = tr.h0 - 8;
          const v = crearElemento(esc, 'viento', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: 8, largo: Math.round(tr.largo * 10) / 10, alto: 14, direccion: [0, 1, 0], fuerza: 7, nombre: 'Corriente que sube' });
          v.rotY = rotEn(sm); v.y = Math.max(0, base - alturaEn(esc, v.x, v.z));
        }
        if (t.bioma === 'nevado' && tr.tipo === 'llano' && !tr.inicio && tr.largo > 9 && rafagas < 2 && rng.next() < 0.6) {
          rafagas++;
          const sm = tr.s0 + tr.largo / 2, q = en(sm), lado = (ruido < 0.5 ? 1 : -1);
          const v = crearElemento(esc, 'viento', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: Math.round(ANCHO * 2), largo: Math.round(tr.largo * 10) / 10, alto: 6,
            direccion: [Math.round(-q.tz * lado * 1000) / 1000, 0, Math.round(q.tx * lado * 1000) / 1000], fuerza: 3, nombre: 'Ráfaga' });
          v.rotY = rotEn(sm);
        }
      }
      const tipoPot = { templado: 'velocidad', tropical: 'velocidad', otono: 'iman', desierto: 'velocidad', nevado: 'doble_salto', volcanico: 'planeador' }[t.bioma] || 'velocidad';
      const llanos = tramos.filter(tr => tr.tipo === 'llano' && !tr.inicio && !tr.cumbre && !tr.control);
      const lp = llanos.length ? llanos[rng.int(0, llanos.length - 1)] : null;
      if (lp) { const q = aMundo(lp.s0 + lp.largo / 2, ANCHO * 0.4); ponerY(crearElemento(esc, 'potenciador', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { tipo: tipoPot, duracion: 15 }), lp.h0 + 1.2); }
    }
    // Gemas (mundo pequeño): tres, cada una en un ramal fuera de la ruta: desde el borde de un llano (o de la cumbre)
    // salen hacia fuera 2–3 islotes sobre el cortado y la gema está en el último. Se mide el borde real del terreno.
    const gemas = [];
    if (mundo) {
      const L = (a, b) => a + (b - a) * dif, RP = 0.95, M = 0.8;
      const hueco = u => Math.min(rng.range(L(2.0, 3.0), L(2.6, 4.0)), Math.max(1.5, SALTO.alcance(u) - M));
      const bordeLat = (sm, lado) => { // distancia lateral al borde del suelo (la mayor en ±1,5 m)
        let e = 0;
        for (const ds of [-1.5, 0, 1.5]) { const hh = perfil(sm + ds, 0).h; let l = 0; while (l < 25) { const q = aMundo(sm + ds, lado * (l + 0.05)); if (alturaEn(esc, q.x, q.z) < hh - 0.3) break; l += 0.05; } e = Math.max(e, l); }
        return e;
      };
      // los ramales salen de llanos, rampas o del peldaño de una escalera, a más de 15 m de la meta y de cada punto de
      // control (pasar el arco acaba la fase o la marca) y a más de 20 m unos de otros
      const marcas = tramos.filter(tr => tr.control).map(tr => tr.s0 + tr.largo / 2).concat(tramos.filter(tr => tr.sMeta != null).map(tr => tr.sMeta));
      const cand = tramos.filter(tr => (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones') && !tr.inicio && tr.largo >= 8);
      for (let k = cand.length - 1; k > 0; k--) { const j = rng.int(0, k); [cand[k], cand[j]] = [cand[j], cand[k]]; }
      for (const tr of cand) {
        if (gemas.length >= 3) break;
        const sitios = [];
        for (let u = tr.s0 + 3; u <= tr.s1 - 3; u += 1) if (marcas.every(sc => Math.abs(sc - u) > 16) && gemas.every(g => Math.abs(g.s - u) > 20)
          && (tr.tipo !== 'escalones' || perfil(u - 2.5, 0).h === perfil(u + 2.5, 0).h)) sitios.push(u);
        if (!sitios.length) continue;
        const sm = sitios[rng.int(0, sitios.length - 1)], h = perfil(sm, 0).h;
        for (const lado of rng.next() < 0.5 ? [1, -1] : [-1, 1]) {
          const e = bordeLat(sm, lado);
          if (e >= 24) continue;
          const nP = 2 + Math.round(dif), pls = [];
          let cursor = e, y = h, ok = true;
          for (let k = 0; k < nP && ok; k++) {
            const tam = rng.range(L(4.6, 3.4), L(5.6, 4.3)), rr = tam / 2 * RP, top = h + rng.range(-0.2, L(0.4, 0.9));
            const lat = cursor + hueco(top - y) + rr;
            const q = aMundo(sm, lado * lat);
            // el islote cuelga ~2,5 m: el suelo de debajo, más bajo; y lejos de las otras vueltas de la ruta
            if (alturaEn(esc, q.x, q.z) > top - 3 || lat > 34) ok = false;
            if (eje.some(qq => Math.abs(qq.s - sm) > 35 && Math.hypot(qq.x - q.x, qq.z - q.z) < 30)) ok = false;
            pls.push({ lat, top, tam }); cursor = lat + rr; y = top;
          }
          if (!ok) continue;
          const els = pls.map(pl => {
            const q0 = aMundo(sm, lado * pl.lat);
            return { el: plataforma(sm, lado * pl.lat, pl.top, pl.tam, Object.assign({ estilo: 'islote', piedra: piedraPared(esc, q0.x, q0.z) || 'granito', textura: '', grosor: 1.2 }, pal.islote ? { suelo: pal.islote } : {})), top: pl.top };
          });
          const ult = pls[pls.length - 1], qg = aMundo(sm, lado * ult.lat);
          const gema = ponerY(crearElemento(esc, 'gema', Math.round(qg.x * 10) / 10, Math.round(qg.z * 10) / 10, { orden: gemas.length + 1, color: pal.gema || '#3fb6c8', nombre: 'Gema ' + (gemas.length + 1) }), ult.top + 1.1);
          gemas.push({ tramo: tr, s: sm, lado, h, plats: els, gema });
          break;
        }
      }
    }
    // punto de vista: en el valle, mirando la cumbre
    const fin = en(total - 10), mitad = en(total * 0.5);
    const v = crearElemento(esc, 'camara', Math.round(mitad.x - mitad.tz * 70), Math.round(mitad.z + mitad.tx * 70), { altura: 40, inclinacion: -15 });
    v.rotY = Math.round(Math.atan2(fin.x - v.x, fin.z - v.z) * 180 / Math.PI);
    return { eje, tramos, total, plataformas, salto: SALTO, ancho: ANCHO, distRuta: mejorD, ejeCercano: mejorI, dificultad: dif, perfil, mundo, centro, radioFinal, gemas, habilidades: habs, forma, lagoCentro };
  }

  // ---------------------------------------------------------------------------
  // Saltos obligatorios del nivel, medidos de verdad en el plano XZ: de borde a borde entre el suelo del terreno
  // (el borde se busca en la rejilla, a lo ancho de la parte transitable), las plataformas (cajas giradas) y los
  // pilares (círculos). Devuelve [{ tipo, desde: {x, y, z}, hasta: {x, y, z}, distancia, subida, tramo }].
  // tipo: grieta, abismo, pilares, rio, poza, muro o escalon (los escalones se suben con distancia 0).
  function saltosPlataformas(esc, n) {
    const { eje, tramos, plataformas } = n, out = [];
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    const suelo = (s, lat) => { const q = aM(s, lat); return alturaEn(esc, q.x, q.z); };
    // borde del suelo a la altura h al empezar (lado 0) o al acabar (lado 1) un tramo: el último punto con suelo, a
    // menos de W del eje (ANCHO/2: sobre la parte que se pisa, nunca en un lateral ni detrás de una pared)
    const borde = (tr, lado, h, W) => {
      W = W == null ? n.ancho / 2 : W;
      const pts = [], s0 = lado ? tr.s1 + 2.5 : tr.s0 - 2.5, ds = lado ? -0.05 : 0.05;
      for (let lat = -W; lat <= W + 1e-6; lat += 0.5) {
        if (suelo(s0, lat) < h - 0.3) continue;
        let s = s0, k = 0;
        while (k < 100 && suelo(s + ds, lat) >= h - 0.3) { s += ds; k++; }
        if (k < 100) pts.push(aM(s, lat));
      }
      if (!pts.length) pts.push(aM(lado ? tr.s1 : tr.s0, 0)); // (no debería: sin borde, el punto del eje)
      return { pts, r: 0, y: h };
    };
    // forma de la cara de arriba de una plataforma: 'islote' y 'piedra' se dibujan como elipses (semiejes ancho/2 y
    // fondo/2, con un borde que varía ±5 %): se miden como elipses de 0,95 × los semiejes (polígono de 32 lados inscrito).
    // 'madera' y sin estilo: cajas giradas.
    const caja = el => {
      const sh = cajaQuieta(el);
      if (el.props.movimiento) sh.mov = el.props.movimiento;
      return sh;
    };
    const cajaQuieta = el => {
      const p = el.props, a = (el.rotY || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), w = p.ancho / 2, f = p.fondo / 2;
      const loc = p.estilo === 'islote' || p.estilo === 'piedra'
        ? Array.from({ length: 32 }, (_, k) => { const t = k / 32 * Math.PI * 2; return [Math.cos(t) * w * 0.95, Math.sin(t) * f * 0.95]; })
        : [[-w, -f], [w, -f], [w, f], [-w, f]];
      return { poli: loc.map(([x, z]) => ({ x: el.x + x * c + z * sn, z: el.z - x * sn + z * c })), r: 0,
        y: alturaEn(esc, el.x, el.z) + el.y + (el.tipo === 'casa' ? p.alto : p.grosor) };
    };
    const circulo = (tr, pi) => ({ pts: [aM(tr.s0 + pi.s, pi.lat)], r: pi.r, y: tr.h0 + pi.y });
    // distancia de un punto a un segmento y a un polígono convexo (0 si está dentro)
    const aSeg = (p, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1, u = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1), q = { x: a.x + dx * u, z: a.z + dz * u }; return { d: Math.hypot(p.x - q.x, p.z - q.z), q }; };
    const aPoli = (p, poli) => {
      let pos = false, neg = false, mejor = { d: Infinity, q: p };
      for (let i = 0; i < poli.length; i++) {
        const a = poli[i], b = poli[(i + 1) % poli.length], cr = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
        if (cr > 0) pos = true; else if (cr < 0) neg = true; // dentro: del mismo lado de todas las aristas (en cualquier sentido de giro)
        const r = aSeg(p, a, b); if (r.d < mejor.d) mejor = r;
      }
      return !(pos && neg) ? { d: 0, q: p } : mejor;
    };
    // distancia entre dos formas: { pts | poli, r } → { d, a, b } (puntos más cercanos de cada una)
    const dist = (A, B) => {
      let m = { d: Infinity, a: null, b: null };
      const prueba = (d, a, b) => { if (d < m.d) m = { d, a, b }; };
      if (A.pts && B.pts) { for (const a of A.pts) for (const b of B.pts) prueba(Math.hypot(a.x - b.x, a.z - b.z), a, b); }
      else if (A.pts) { for (const a of A.pts) { const r = aPoli(a, B.poli); prueba(r.d, a, r.q); } }
      else if (B.pts) { for (const b of B.pts) { const r = aPoli(b, A.poli); prueba(r.d, r.q, b); } }
      else {
        for (const a of A.poli) { const r = aPoli(a, B.poli); prueba(r.d, a, r.q); }
        for (const b of B.poli) { const r = aPoli(b, A.poli); prueba(r.d, r.q, b); }
      }
      // los círculos: se recorta el radio por la línea que une los dos puntos
      const l = Math.hypot(m.b.x - m.a.x, m.b.z - m.a.z) || 1, ux = (m.b.x - m.a.x) / l, uz = (m.b.z - m.a.z) / l;
      return { d: Math.max(0, m.d - A.r - B.r), a: { x: m.a.x + ux * A.r, z: m.a.z + uz * A.r }, b: { x: m.b.x - ux * B.r, z: m.b.z - uz * B.r } };
    };
    const r2 = v => Math.round(v * 100) / 100;
    // posición de una forma móvil en el instante t (props.movimiento: vaivén o circular, ver docs)
    const mover = (S, t) => {
      const mv = S.mov; if (!mv) return S;
      const w = 2 * Math.PI * (t / mv.periodo + (mv.fase || 0));
      const off = mv.tipo === 'circular' ? [mv.amplitud * Math.cos(w), 0, mv.amplitud * Math.sin(w)] : (mv.eje || [1, 0, 0]).map(c => c * mv.amplitud * Math.sin(w));
      const tr = q => ({ x: q.x + off[0], z: q.z + off[2] });
      return { pts: S.pts && S.pts.map(tr), poli: S.poli && S.poli.map(tr), r: S.r, y: S.y + off[1] };
    };
    const salto = (tipo, tr, A, B, extra) => {
      let m, ya = A.y, yb = B.y, momento = null, periodo = null;
      if (A.mov || B.mov) { // se espera al mejor momento: el más cerca (mismo periodo en el tramo)
        periodo = (A.mov || B.mov).periodo;
        for (let k = 0; k < 48; k++) {
          const tt = k / 48 * periodo, a2 = mover(A, tt), b2 = mover(B, tt), d2 = dist(a2, b2);
          if (!m || d2.d < m.d - 1e-9) { m = d2; ya = a2.y; yb = b2.y; momento = tt; }
        }
      } else m = dist(A, B);
      const o = { tipo, desde: { x: r2(m.a.x), y: r2(ya), z: r2(m.a.z) }, hasta: { x: r2(m.b.x), y: r2(yb), z: r2(m.b.z) }, distancia: r2(m.d), subida: r2(yb - ya), tramo: tramos.indexOf(tr) };
      if (momento != null) { o.momento = r2(momento); o.periodo = r2(periodo); }
      out.push(Object.assign(o, extra || {}));
    };
    const cadena = (tipo, tr, formas) => { for (let k = 1; k < formas.length; k++) salto(tipo, tr, formas[k - 1], formas[k]); };
    for (const tr of tramos) {
      if (tr.tipo === 'escalones') {
        for (let k = 1; k <= tr.n; k++) {
          const u = 1 + (k - 1) * tr.huella, a = aM(tr.s0 + u, 0); // al pie del escalón: sube sin avanzar
          out.push({ tipo: 'escalon', desde: { x: r2(a.x), y: r2(tr.h0 + (k - 1) * tr.alto), z: r2(a.z) }, hasta: { x: r2(a.x), y: r2(tr.h0 + k * tr.alto), z: r2(a.z) }, distancia: 0, subida: r2(tr.alto), tramo: tramos.indexOf(tr) });
        }
      }
      if (tr.tipo === 'grieta') cadena('grieta', tr, [borde(tr, 0, tr.h0, 1.5), borde(tr, 1, tr.h1, 1.5)]); // por el eje (franja de ±1,5 m)
      if (tr.tipo === 'abismo' || tr.tipo === 'lago') {
        const pls = plataformas.filter(q => q.tramo === tr).sort((a, b) => a.s - b.s).map(q => caja(q.el));
        cadena(tr.tipo === 'lago' ? 'poza' : 'abismo', tr, [borde(tr, 0, tr.h0)].concat(pls, [borde(tr, 1, tr.h1)]));
      }
      if (tr.tipo === 'pilares' || tr.tipo === 'rio') cadena(tr.tipo, tr, [borde(tr, 0, tr.h0)].concat(tr.pi.map(pi => circulo(tr, pi)), [borde(tr, 1, tr.h1)]));
      if (tr.tipo === 'moviles') {
        const pls = plataformas.filter(q => q.tramo === tr).sort((a, b) => a.s - b.s).map(q => caja(q.el));
        cadena('moviles', tr, [borde(tr, 0, tr.h0)].concat(pls, [borde(tr, 1, tr.h1)]));
      }
      if ((tr.tipo === 'trampolin' || tr.tipo === 'geiser') && tr.lanzEl) {
        // al lanzador (subiendo su alto, sin avanzar) y del lanzador a lo alto del muro con su impulso
        const e = tr.lanzEl, p = e.props, base = alturaEn(esc, e.x, e.z) + e.y, sup = { pts: [{ x: e.x, z: e.z }], r: p.radio, y: base + (p.alto || 0) };
        salto(tr.tipo, tr, { pts: [{ x: e.x, z: e.z }], r: 0, y: tr.h0 }, sup);
        const extra = { impulso: p.impulso };
        if (tr.tipo === 'geiser') extra.geiser = { periodo: p.periodo, activo: p.activo, fase: p.fase };
        salto(tr.tipo, tr, sup, borde({ s0: tr.s0, s1: tr.s0 + tr.sPared }, 1, tr.h1), extra);
      }
      if (tr.tipo === 'tirolina' && tr.tirEl) {
        const e = tr.tirEl, y0 = alturaEn(esc, e.x, e.z) + e.y + e.props.alto, h = e.props.hasta;
        out.push({ tipo: 'tirolina', desde: { x: r2(e.x), y: r2(y0), z: r2(e.z) }, hasta: { x: r2(h.x), y: r2(h.y), z: r2(h.z) }, distancia: r2(Math.hypot(h.x - e.x, h.z - e.z)), subida: r2(h.y - y0), tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'nado') salto('nado', tr, borde(tr, 0, tr.h0), borde(tr, 1, tr.h1), { orilla: r2(tr.h1 - tr.nivelAgua) });
      if (tr.tipo === 'planeo') cadena('planeo', tr, [borde(tr, 0, tr.h0), borde(tr, 1, tr.h1)]);
      if (tr.tipo === 'escalon_alto') {
        const a = aM(tr.s0 + tr.sPared, 0);
        out.push({ tipo: 'escalon', desde: { x: r2(a.x), y: r2(tr.h0), z: r2(a.z) }, hasta: { x: r2(a.x), y: r2(tr.h1), z: r2(a.z) }, distancia: 0, subida: r2(tr.h1 - tr.h0), tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'tobogan') {
        const a = aM(tr.s0 + 0.5, 0), b = aM(tr.s1 - 0.5, 0);
        out.push({ tipo: 'tobogan', desde: { x: r2(a.x), y: r2(tr.h0), z: r2(a.z) }, hasta: { x: r2(b.x), y: r2(tr.h1), z: r2(b.z) }, distancia: r2(Math.hypot(b.x - a.x, b.z - a.z)), subida: r2(tr.h1 - tr.h0), superficie: tr.superficie, tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'chimenea') {
        // las dos caras, medidas en el terreno (donde el suelo sube más de 1 m sobre el fondo), a media altura del tajo
        const um = tr.s0 + tr.Lc / 2, lado = sg => { let l = 0; while (l < 6 && suelo(um, sg * (l + 0.05)) < tr.h0 + 1) l += 0.05; return l; };
        const li = lado(-1), ld = lado(1), cara = lat => { const a = aM(tr.s0 + 0.3, lat), b = aM(tr.s0 + tr.Lc - 0.3, lat); return { a: { x: r2(a.x), z: r2(a.z) }, b: { x: r2(b.x), z: r2(b.z) } }; };
        const de = aM(um, (ld - li) / 2), ha = aM(tr.s0 + tr.Lc + 1, 0);
        out.push({ tipo: 'pared', desde: { x: r2(de.x), y: r2(tr.h0), z: r2(de.z) }, hasta: { x: r2(ha.x), y: r2(tr.h1), z: r2(ha.z) }, distancia: r2(Math.hypot(ha.x - de.x, ha.z - de.z)),
          subida: r2(tr.h1 - tr.h0), ancho: r2(li + ld), caras: [cara(-li), cara(ld)], tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'tejados' && tr.casasEls) { // de la calle a la primera azotea por su acceso, de tejado en tejado y al muro
        const e0 = tr.casasEls[0], ac = tr.acceso, ae = tr.accesoEl, y1 = tr.h0 + ac.alto;
        let pie = aM(tr.s0 + ac.s - ac.largo / 2 - 0.6, 0);
        if (ac.piezas) { // de la calle a la primera pieza, de pieza en pieza (pegadas: sin hueco) y de la última a la azotea
          // (desde y hasta: los bordes por donde se pasa; las piezas se tocan, así que de una a otra la distancia es 0)
          const p0 = ac.piezas[0], costado = ac.lado === 'costado', sg = Math.sign(p0.lat) || 1;
          const borde = (q, fuera) => costado ? aM(tr.s0 + q.s, q.lat + (fuera ? 1 : -1) * sg * q.ancho / 2) : aM(tr.s0 + q.s + (fuera ? -1 : 1) * q.fondo / 2, q.lat);
          const b0 = borde(p0, true), off = costado ? aM(tr.s0 + p0.s, p0.lat + sg * (p0.ancho / 2 + 0.6)) : aM(tr.s0 + p0.s - p0.fondo / 2 - 0.6, p0.lat);
          pie = off;
          const pasos = [[off, tr.h0, b0, p0.alto]];
          ac.piezas.forEach((q, k) => { const sig = ac.piezas[k + 1], b = borde(q, false); pasos.push([b, q.alto, b, sig ? sig.alto : ac.alto]); });
          pasos.forEach(([d, yd, h, yh], k) => {
            const y0 = k === 0 ? tr.h0 : tr.h0 + yd;
            out.push({ tipo: 'apilado', medio: ac.medio, desde: { x: r2(d.x), y: r2(y0), z: r2(d.z) }, hasta: { x: r2(h.x), y: r2(tr.h0 + yh), z: r2(h.z) },
              distancia: r2(Math.hypot(h.x - d.x, h.z - d.z)), subida: r2(tr.h0 + yh - y0), tramo: tramos.indexOf(tr) });
          });
        }
        if (ac.medio === 'andamio' && ae) { // cada tablón, como un escalón (sin avanzar)
          let y = tr.h0;
          for (const nv of ae.props.niveles.concat([ac.alto])) {
            out.push({ tipo: 'andamio', desde: { x: r2(ae.x), y: r2(y), z: r2(ae.z) }, hasta: { x: r2(ae.x), y: r2(tr.h0 + nv), z: r2(ae.z) }, distancia: 0, subida: r2(tr.h0 + nv - y), tramo: tramos.indexOf(tr) });
            y = tr.h0 + nv;
          }
        }
        out.push({ tipo: 'acceso', medio: ac.medio, lado: ac.lado || 'frente', desde: { x: r2(pie.x), y: r2(tr.h0), z: r2(pie.z) }, hasta: { x: r2(e0.x), y: r2(y1), z: r2(e0.z) },
          distancia: r2(Math.hypot(e0.x - pie.x, e0.z - pie.z)), subida: r2(ac.alto), tramo: tramos.indexOf(tr) });
        cadena('tejados', tr, tr.casasEls.map(caja).concat([borde({ s0: tr.s0, s1: tr.s0 + tr.sPared }, 1, tr.h1)]));
      }
      if (tr.tipo === 'muro' && tr.repEls && tr.repEls.length) {
        const reps = tr.repEls.map(caja), e0 = tr.repEls[0];
        cadena('muro', tr, [{ pts: [{ x: e0.x, z: e0.z }], r: 0, y: tr.h0 }].concat(reps, [borde(tr, 1, tr.h1)]));
      }
    }
    // ramales de las gemas: del borde lateral del llano a los islotes (out.gemas: una lista de saltos por gema)
    const fin = out.length;
    out.gemas = (n.gemas || []).map(g => {
      const pts = [];
      for (let ds = -1.5; ds <= 1.5; ds += 0.5) {
        const hh = n.perfil ? n.perfil(g.s + ds, 0).h : g.h;
        let l = 0; while (l < 25 && suelo(g.s + ds, g.lado * (l + 0.05)) >= hh - 0.3) l += 0.05;
        pts.push(aM(g.s + ds, g.lado * l));
      }
      cadena('gema', g.tramo, [{ pts, r: 0, y: g.h }].concat(g.plats.map(p => caja(p.el))));
      return out.splice(fin);
    });
    // lo que hace falta para cada salto (si no basta con el salto normal): requiere = habilidad
    for (const j of out.concat(...out.gemas)) { const rq = requiereSalto(j); if (rq) j.requiere = rq; }
    return out;
  }
  // ¿Cabe el salto en la parábola? (subida ≤ SALTO.alto y distancia ≤ SALTO.alcance(subida))
  // Con impulso (trampolín, géiser) la envolvente es la misma con alto = impulso. La tirolina, si baja con pendiente de
  // 8–20 %. El nado, si la orilla de salida está a ≤ 0,6 m sobre el agua.
  // Con habilidades (lista), también si cabe con alguna de ellas (y la chimenea, si su ancho está entre 2,6 y 4 m).
  const saltoCabe = (j, habilidades) => {
    const r = requiereSalto(j);
    if (r === null) return true;
    if (r === 'imposible' || !habilidades || !habilidades.includes(r)) {
      // otra habilidad de las que hay, más «cara», también puede valer (p. ej. el doble salto para un salto largo)
      if (r === 'imposible' || !habilidades) return false;
      const H = HABILIDADES;
      if (habilidades.includes('doble_salto') && envolvente(H.doble_salto.largo, H.doble_salto.alto, j.subida, j.distancia) && j.tipo !== 'pared' && j.tipo !== 'tobogan') return true;
      if (habilidades.includes('planeador') && j.subida <= 0 && j.distancia <= Math.min(H.planeador.max, H.planeador.base + H.planeador.porMetro * -j.subida) && j.tipo !== 'pared' && j.tipo !== 'tobogan') return true;
      return false;
    }
    if (r === 'salto_pared') return j.ancho >= HABILIDADES.salto_pared.anchoMin - 1e-6 && j.ancho <= HABILIDADES.salto_pared.anchoMax + 1e-6;
    return true;
  };

  // Datos de la ruta para el juego (un bot que recorra el nivel, pruebas de física): el eje cada metro con la altura
  // del suelo transitable (null donde no hay suelo: tajos, agua), los saltos obligatorios y los tramos. En cm.
  function rutaJuegoPlataformas(esc, n, saltos) {
    const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
    const ruta = n.eje.map(q => {
      const h = alturaEn(esc, q.x, q.z), pf = n.perfil(Math.min(n.total - 0.001, q.s), 0);
      return { s: q.s, x: r2(q.x), z: r2(q.z), y: !pf.charca && Math.abs(h - pf.h) < 0.75 ? r2(h) : null, tx: r3(q.tx), tz: r3(q.tz) };
    });
    const nombre = { lago: 'poza' };
    const tramos = n.tramos.map(tr => Object.assign({ tipo: nombre[tr.tipo] || tr.tipo, s0: r2(tr.s0), s1: r2(tr.s1), h0: r2(tr.h0), h1: r2(tr.h1) }, tr.forma ? { cumbre: tr.forma } : {}, tr.tipo === 'paso' ? { paso: tr.variante, anchoPaso: tr.anchoPaso } : {}));
    saltos = saltos || saltosPlataformas(esc, n);
    const limpio = j => { const o = Object.assign({}, j); delete o.tramo; return o; };
    const out = { ruta, saltos: saltos.map(limpio), tramos };
    if (n.mundo) {
      // sólidos para chocar: las casas (caja girada rotY; a dos aguas, con la cumbrera a lo largo del ancho)
      out.solidos = esc.elementos.filter(e => e.tipo === 'casa').map(e => {
        const p = e.props, abajo = alturaEn(esc, e.x, e.z) + e.y - 0.5, alero = alturaEn(esc, e.x, e.z) + e.y + p.alto;
        return Object.assign({ id: e.id, x: r2(e.x), z: r2(e.z), rotY: e.rotY || 0, ancho: r2(p.ancho), fondo: r2(p.fondo), abajo: r2(abajo) },
          p.tejado === 'dos_aguas' ? { arriba: r2(alero + p.altoTejado), alero: r2(alero), forma: 'dos_aguas' } : { arriba: r2(alero), forma: 'caja' });
      });
      // los accesos de los tejados: rampa y escalera de piedra, como rampa (sube a lo largo del fondo hacia +z local);
      // los tablones del andamio, cajas que se atraviesan desde abajo
      for (const e of esc.elementos) {
        const p = e.props, b = alturaEn(esc, e.x, e.z) + e.y;
        if (e.tipo === 'rampa' || e.tipo === 'escalera') out.solidos.push({ id: e.id, x: r2(e.x), z: r2(e.z), rotY: e.rotY || 0, ancho: r2(p.ancho), fondo: r2(p.largo), abajo: r2(b), arriba: r2(b + p.alto), forma: 'rampa' });
        if (e.tipo === 'apilado') p.piezas.forEach((q, k) => { const fino = q.aspecto === 'toldo' || q.aspecto === 'tejadillo' || q.aspecto === 'balcon';
          out.solidos.push(Object.assign({ id: e.id + ':' + k, x: q.x, z: q.z, rotY: e.rotY || 0, ancho: q.ancho, fondo: q.fondo, abajo: r2(fino ? b + q.alto - 0.2 : alturaEn(esc, q.x, q.z) + e.y - 0.3), arriba: r2(b + q.alto), forma: 'caja' }, fino ? { atravesable: true } : {})); });
        if (e.tipo === 'andamio') p.niveles.forEach((nv, k) => out.solidos.push({ id: e.id + ':' + k, x: r2(e.x), z: r2(e.z), rotY: e.rotY || 0, ancho: r2(p.ancho), fondo: r2(p.fondo), abajo: r2(b + nv - p.grosor), arriba: r2(b + nv), forma: 'caja', atravesable: true }));
      }
      // gemas: dónde están y cómo se llega desde la ruta (el punto del eje del que sale el ramal y sus saltos)
      out.gemas = n.gemas.map((g, k) => {
        const q = n.eje[Math.round(g.s)], el = g.gema;
        return { id: el.id, orden: el.props.orden, x: r2(el.x), y: r2(alturaEn(esc, el.x, el.z) + el.y), z: r2(el.z),
          desde: { s: Math.round(g.s), x: r2(q.x), y: r2(g.h), z: r2(q.z) }, saltos: (saltos.gemas[k] || []).map(limpio) };
      });
    }
    return out;
  }

  // ¿Se puede pasar el nivel? Devuelve la lista de problemas (vacía = jugable). Mismas reglas que test/plataformas.test.js:
  // dentro del terreno; sin escalones de más de un salto al caminar; grietas de 2 m a un salto largo; cadenas de
  // plataformas y repisas a menos de un salto; tajos hondos que no se pueden rodear; la ruta no pasa cerca de sí misma.
  // opts.estricto: además, cada salto obligatorio medido de verdad (saltosPlataformas: borde a borde en el plano XZ,
  // con el desplazamiento lateral) tiene que caber en la envolvente del salto (SALTO.alcance). Es lo que se usa con
  // dificultad; sin ella el nivel de siempre se comprueba como antes (si no, cambiarían niveles ya publicados).
  function comprobarNivelPlataformas(esc, n, opts) {
    opts = opts || {};
    const { eje, tramos, salto, plataformas } = n, mal = [];
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    const suelo = (s, lat) => { const q = aM(s, lat); return alturaEn(esc, q.x, q.z); };
    if (eje.some(q => !dentro(esc, q.x, q.z))) mal.push('la ruta se sale del terreno');
    for (let i = 0; i < eje.length; i += 4) for (let j = i + 60; j < eje.length; j += 4) if (Math.hypot(eje[i].x - eje[j].x, eje[i].z - eje[j].z) < 40) { mal.push('la ruta pasa cerca de sí misma'); i = eje.length; break; }
    for (const tr of tramos) {
      // (mundo pequeño) el decorado no debe haber movido el suelo de los llanos y rampas: el terreno sigue el perfil
      if (n.mundo && (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'paso')) for (let s = tr.s0 + 1; s < tr.s1 - 1; s += 1) {
        if (Math.abs(suelo(s, 0) - n.perfil(s, 0).h) > 0.5) { mal.push(tr.tipo + ': el terreno no sigue la ruta (s = ' + Math.round(s) + ')'); break; }
      }
      if (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones' || tr.tipo === 'paso') {
        let prev = suelo(tr.s0 + 1, 0);
        for (let s = tr.s0 + 1.5; s < tr.s1 - 1; s += 0.5) { const h = suelo(s, 0); if (h - prev >= salto.alto) { mal.push(tr.tipo + ': escalón demasiado alto'); break; } prev = h; }
      }
      if (tr.tipo === 'grieta' || tr.tipo === 'abismo' || tr.tipo === 'rio' || tr.tipo === 'moviles' || tr.tipo === 'tirolina' || tr.tipo === 'planeo') {
        const sm = tr.tipo === 'rio' ? tr.s0 + (tr.pi[0].s + tr.pi[1].s) / 2 : (tr.s0 + tr.s1) / 2;
        const libre = lat => tr.tipo !== 'rio' || !tr.pi.some(pi => Math.hypot(sm - tr.s0 - pi.s, lat - pi.lat) < pi.r + 1.5);
        // (en el mundo pequeño, lo que ya es otra vuelta de la espiral no cuenta: es otra parte de la ruta, con su cortado)
        const otraVuelta = lat => { if (!n.mundo) return false; const q = aM(sm, lat), g = aRejilla(esc, q.x, q.z), r = esc.terreno.res, i = n.ejeCercano[Math.round(g.gj) * r + Math.round(g.gi)]; return i >= 0 && Math.abs(eje[i].s - sm) > 30; };
        if ([0, -14, 14, -25, 25, -40, 40].some(lat => libre(lat) && !otraVuelta(lat) && suelo(sm, lat) >= tr.h0 - 6)) mal.push(tr.tipo + ': se puede rodear o no es hondo');
      }
      if (tr.tipo === 'lago' && !opts.estricto) {
        let sP = tr.s0, hP = tr.h0;
        for (const pd of tr.pd) {
          if (tr.s0 + pd.s - pd.tam / 2 - sP > salto.largo || tr.h0 + pd.y - hP > salto.alto) mal.push('poza: piedra fuera de alcance');
          sP = tr.s0 + pd.s + pd.tam / 2; hP = tr.h0 + pd.y;
        }
        if (tr.s1 - sP > salto.largo || tr.h1 - hP > salto.alto) mal.push('poza: la otra orilla fuera de alcance');
      }
      if (tr.tipo === 'lago' || tr.tipo === 'nado') {
        const sm = (tr.s0 + tr.s1) / 2;
        if ([-1, 1].some(sg => suelo(sm, sg * (n.ancho + 0.5)) < tr.h0 + 3)) mal.push('poza: se puede rodear por las paredes');
        if (suelo(sm, 0) > tr.h0 - 2) mal.push('poza: poco honda');
      }
      // (con opts.estricto, los huecos y alcances se miden de verdad más abajo: estas medidas a lo largo de s no valen)
      if (tr.tipo === 'grieta' && !opts.estricto) {
        let hueco = 0;
        for (let s = tr.s0 - 3; s < tr.s1 + 3; s += 0.1) if (suelo(s, 0) < tr.h0 - 0.6) hueco += 0.1;
        if (hueco > salto.largo || hueco < 2) mal.push('grieta de ' + hueco.toFixed(1) + ' m');
      }
      if (tr.tipo === 'abismo' && !opts.estricto) {
        let sP = tr.s0, hP = tr.h0;
        for (const pl of plataformas.filter(q => q.tramo === tr).sort((a, b) => a.s - b.s)) {
          if (pl.s - pl.tam / 2 - sP > salto.largo || pl.h - hP > salto.alto) mal.push('abismo: plataforma fuera de alcance');
          sP = pl.s + pl.tam / 2; hP = pl.h;
        }
        if (tr.s1 - sP > salto.largo || tr.h1 - hP > salto.alto) mal.push('abismo: el otro borde fuera de alcance');
      }
      if ((tr.tipo === 'pilares' || tr.tipo === 'rio') && !opts.estricto) {
        let sP = tr.s0, hP = tr.h0;
        for (const pi of tr.pi) {
          if (tr.s0 + pi.s - pi.r - sP > salto.largo || tr.h0 + pi.y - hP > salto.alto) mal.push('pilares: pilar fuera de alcance');
          sP = tr.s0 + pi.s + pi.r; hP = tr.h0 + pi.y;
        }
        if (tr.s1 - sP > salto.largo || tr.h1 - hP > salto.alto) mal.push('pilares: el otro borde fuera de alcance');
      }
      if (tr.tipo === 'muro' && tr.repisas) {
        let h = tr.h0;
        for (const hr of tr.repisas) { if (hr - h > salto.alto) mal.push('muro: repisa fuera de alcance'); h = hr; }
        if (tr.h1 - h > salto.alto) mal.push('muro: lo alto fuera de alcance');
        if (suelo(tr.s1 + 1, 0) - suelo(tr.s1 - 6, 0) < (opts.estricto ? Math.min(8, tr.alto * 0.75) : 8)) mal.push('muro: la pared se sube andando');
      }
    }
    if (opts.estricto) {
      const saltos = opts.saltos || saltosPlataformas(esc, n);
      for (const j of saltos) if (j.tipo === 'grieta' && j.distancia < 1.5) mal.push('grieta: demasiado estrecha');
      for (const lista of saltos.gemas || []) for (const j of lista) if (!saltoCabe(j, n.habilidades)) mal.push(`gema: salto de ${j.distancia.toFixed(2)} m subiendo ${j.subida.toFixed(2)} m`);
      if (n.mundo && (n.gemas || []).length < 3) mal.push('faltan gemas');
      for (const j of saltos) if (!saltoCabe(j, n.habilidades)) mal.push(`${j.tipo}${j.requiere ? ' (' + j.requiere + ')' : ''}: salto de ${j.distancia.toFixed(2)} m subiendo ${j.subida.toFixed(2)} m (alcance ${SALTO.alcance(j.subida).toFixed(2)} m)`);
    }
    return [...new Set(mal)];
  }

  registrarPlantilla({ id: 'plataformas', nombre: 'Plataformas en el terreno', icono: '🍄', fijo: { tam: 640, res: 513 }, bioma: 'templado',
    desc: 'Nivel de plataformas por el propio terreno: del valle a la cumbre por una cresta, con escalones, grietas que saltar, pilares de roca, una pared con repisas y abismos que se cruzan con plataformas flotantes. Cada semilla da un nivel comprobado: se puede pasar con el salto previsto.',
    // opts (de Escenario.crear): dificultad (0–1; null = la de siempre), estricto (por defecto, sí con dificultad).
    // El bioma es el del escenario (opts.bioma); con 'templado' y sin dificultad sale el mismo nivel de siempre.
    aplicar(esc, rng, opts) {
      opts = opts || {};
      const mundo = !!opts.mundo;
      const dif = opts.dificultad == null || isNaN(+opts.dificultad) ? (mundo ? 0.5 : null) : clamp(+opts.dificultad, 0, 1);
      const estricto = opts.estricto != null ? !!opts.estricto : dif != null;
      const bioma = esc.terreno.bioma, pal = paletaPlataformas(bioma), clasico = !PALETAS_PLATAFORMAS[bioma] || bioma === 'templado';
      // Se genera y se comprueba; si algo no se puede pasar, se rehace con otra variante (misma semilla, mismo resultado siempre)
      let nivel = null, problemas = [], intento = 0, saltos = null;
      for (; intento < (estricto ? 12 : 8); intento++) {
        esc.elementos = []; esc.caminos = []; esc.terreno.materiales.fill(0);
        // (en el mundo pequeño, el valle más llano: la ruta va siempre por encima y las montañas las pone el decorado)
        generarTerreno(esc, { tipo: 'colinas', escala: 260, altura: mundo ? 4 : 10, octavas: 4 });
        nivel = nivelPlataformas(esc, rng, { dificultad: dif, mundo, habilidades: opts.habilidades, peligros: opts.peligros, forma: opts.forma });
        if (mundo) decorarMundo(esc, rng, nivel);       // montaña del centro, pueblo junto a la salida y decorado cerca
        else decorarValle(esc, rng, nivel);             // montañas, lagos, río y pueblo (lejos de la ruta)
        saltos = saltosPlataformas(esc, nivel);
        problemas = comprobarNivelPlataformas(esc, nivel, { estricto, saltos });
        if (!problemas.length) break;
      }
      const cumbre = nivel.tramos[nivel.tramos.length - 1].h1;
      if (clasico) {
        esc.terreno.hierbaAuto = esc.terreno.hierbaAuto || 0.8;
        esc.terreno.cotaNieve = 100000; // la cumbre, de hierba (no es alta montaña)
      } else {
        esc.terreno.hierbaAuto = pal.hierba;
        // en el nevado la nieve ya está pintada en la cumbre y las laderas; por encima de la cumbre del nivel (los
        // picos de las montañas del borde) sale la cima del bioma (hielo). En los demás, sin cima de nieve.
        esc.terreno.cotaNieve = pal.nieve ? Math.round(cumbre + 8) : 100000;
        if (pal.ambiente) Object.assign(esc.ambiente, pal.ambiente);
      }
      // lo que el juego necesita saber del nivel
      esc.juego = { tipo: 'plataformas', salto: Object.assign({}, SALTO), jugable: !problemas.length, intentos: intento + 1, problemas,
        recorrido: Math.round(nivel.total), desnivel: Math.round(cumbre - nivel.tramos[0].h0) };
      if (estricto) { esc.juego.salto.perdida = SALTO.perdida; esc.juego.estricto = true; }
      if (dif != null) esc.juego.dificultad = dif;
      if (!clasico) esc.juego.bioma = bioma;
      if (mundo) { esc.juego.mundo = true; esc.juego.forma = nivel.forma; esc.juego.habilidades = nivel.habilidades.slice(); esc.ambiente.niebla = Math.min(0.75, (esc.ambiente.niebla || 0.35) + 0.1); }
      Object.assign(esc.juego, rutaJuegoPlataformas(esc, nivel, saltos));
      // peligros y enemigos (mundo pequeño): se ponen con su propio azar sobre el nivel ya comprobado (no lo cambian)
      if (mundo) esc.juego.peligros = colocarPeligros(esc, nivel, saltos, { dificultad: dif, peligros: opts.peligros });
    } });

  // Mundo de plataformas: la misma plantilla con mundo: true (lo que usa el juego): salida en el pueblo y subida por los
  // tejados, forma del nivel por semilla (espiral, lago, valle, zigzag, cresta, terrazas), gemas, habilidades del mundo,
  // pasos estrechos con peligros y un gran final. opts: bioma, dificultad (por defecto 0,5), forma, habilidades, peligros
  registrarPlantilla({ id: 'mundo-plataformas', nombre: 'Mundo de plataformas', icono: '🏘', fijo: { tam: 640, res: 513 }, bioma: 'templado',
    desc: 'Una fase del juego de plataformas: sales del pueblo saltando de tejado en tejado y subes hasta la cumbre. La forma del nivel cambia con la semilla (espiral, lago, valle, zigzag, cresta o terrazas), con gemas escondidas, habilidades del mundo, enemigos y peligros en pasos estrechos. Cada semilla da un nivel comprobado.',
    aplicar(esc, rng, opts) { return PLANTILLAS.plataformas.aplicar(esc, rng, Object.assign({}, opts, { mundo: true })); } });

  // ----- Peligros y enemigos del mundo pequeño -----
  // Cada mundo estrena una clase (como las habilidades): prado patrulla, otoño + rodante, desierto + pinchos,
  // nieve + péndulo, volcán + llamarada.
  const CLASES_PELIGRO = ['patrulla', 'rodante', 'pinchos', 'pendulo', 'llamarada'];
  const FORMAS_NIVEL = ['espiral', 'lago', 'valle', 'zigzag', 'cresta', 'terrazas'];
  const ORDEN_MUNDO = { templado: 0, tropical: 0, otono: 1, desierto: 2, nevado: 3, volcanico: 4 };
  const ASPECTO_PELIGRO = {
    patrulla: { templado: 'escarabajo', tropical: 'escarabajo', otono: 'erizo', desierto: 'escorpion', nevado: 'escarabajo_hielo', volcanico: 'salamandra' },
    rodante: { templado: 'roca', tropical: 'roca', otono: 'castana', desierto: 'rodadora', nevado: 'bola_nieve', volcanico: 'roca_lava' },
    pinchos: { templado: 'madera', tropical: 'madera', otono: 'madera', desierto: 'cactus', nevado: 'hielo', volcanico: 'obsidiana' },
    pendulo: { templado: 'tronco', tropical: 'tronco', otono: 'tronco', desierto: 'tronco', nevado: 'tronco_helado', volcanico: 'hacha' },
    llamarada: { volcanico: 'fuego' }
  };
  const clasesPeligroMundo = bioma => CLASES_PELIGRO.slice(0, (ORDEN_MUNDO[bioma] != null ? ORDEN_MUNDO[bioma] : 0) + 1).filter(c => c !== 'llamarada' || bioma === 'volcanico');
  const frac = v => v - Math.floor(v);

  // Estado de un peligro en el instante t (s desde el inicio de la partida): función pura, la misma que usa el juego.
  // Devuelve { visible, activo, x, y, z, giro } (y = altura del centro; activo = hace daño; giro = ángulo de rodar o de balanceo)
  function estadoPeligro(el, t) {
    const p = el.props;
    if (p.clase === 'patrulla') {
      const mv = p.movimiento, w = 2 * Math.PI * (t / mv.periodo + (mv.fase || 0)), k = mv.amplitud * Math.sin(w);
      return { visible: true, activo: true, x: el.x + mv.eje[0] * k, y: p.suelo + mv.eje[1] * k + p.alto / 2, z: el.z + mv.eje[2] * k, giro: Math.cos(w) >= 0 ? 0 : Math.PI };
    }
    if (p.clase === 'rodante') {
      const d = p.vel * frac(t / p.periodo + (p.fase || 0)) * p.periodo;
      if (d > p.largo) return { visible: false, activo: false, x: p.puntos[0].x, y: p.puntos[0].y + p.radio, z: p.puntos[0].z, giro: 0 };
      let a = d;
      for (let k = 0; k < p.puntos.length - 1; k++) {
        const A = p.puntos[k], B = p.puntos[k + 1], L = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
        if (a <= L || k === p.puntos.length - 2) { const f = L > 0 ? Math.min(1, a / L) : 0; return { visible: true, activo: true, x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f + p.radio, z: A.z + (B.z - A.z) * f, giro: d / p.radio }; }
        a -= L;
      }
    }
    if (p.clase === 'pendulo') {
      const th = p.amplitud * Math.sin(2 * Math.PI * (t / p.periodo + (p.fase || 0)));
      return { visible: true, activo: true, x: p.pivote.x + p.plano[0] * p.largo * Math.sin(th), y: p.pivote.y - p.largo * Math.cos(th), z: p.pivote.z + p.plano[2] * p.largo * Math.sin(th), giro: th };
    }
    // pinchos y llamarada: fijos, activos todo el tiempo o según su ciclo
    const c = p.ciclo, activo = !c || frac(t / c.periodo + (c.fase || 0)) < c.fuera;
    return { visible: true, activo, x: el.x, y: p.suelo, z: el.z, giro: 0 };
  }

  // ¿Se puede evitar cada peligro? Huecos de tiempo de ≥ 1,2 s, tamaños que se saltan o un lado libre para rodear,
  // a ≥ 5 m de los bordes de los saltos obligatorios (y de los de las gemas) y a ≥ 10 m unos de otros.
  const HUECO_PELIGRO = 1.2, MARGEN_PELIGRO = 5, BORDE_PASO = 1.6;
  function comprobarPeligros(esc, lista, saltos) {
    const mal = [], ext = [];
    for (const j of (saltos || []).concat(...((saltos && saltos.gemas) || []))) ext.push(j.desde, j.hasta);
    const lejosSaltos = (x, z) => ext.every(q => Math.hypot(q.x - x, q.z - z) >= MARGEN_PELIGRO);
    const els = lista.map(pe => esc.elementos.find(e => e.id === pe.id));
    els.forEach((el, k) => {
      const p = el.props, nom = p.clase + ' ' + (k + 1);
      if (p.ciclo && (1 - p.ciclo.fuera) * p.ciclo.periodo < HUECO_PELIGRO - 1e-6) mal.push(nom + ': hueco de tiempo corto');
      const zona = p.clase === 'rodante' ? p.puntos : p.clase === 'patrulla' ? [p.a, p.b] : p.clase === 'pendulo' ? [p.pivote] : [{ x: el.x, z: el.z }];
      if (!zona.every(q => lejosSaltos(q.x, q.z))) mal.push(nom + ': junto a un salto');
      if (p.clase === 'patrulla' && (p.radio > 0.9 || p.alto > 1.2)) mal.push(nom + ': demasiado grande para saltarlo');
      if (p.clase === 'rodante' && (p.radio > 0.6 || p.periodo - p.largo / p.vel < HUECO_PELIGRO - 1e-6)) mal.push(nom + ': rueda sin hueco');
      if (p.clase === 'pinchos' && !p.ciclo && (p.fondo > 1.6 || p.alto > 1.2)) mal.push(nom + ': fijos y no se saltan');
      // los que no son patrullas, en un paso estrecho: a los lados, a anchoPaso/2 + 2…6 m, nada que pisar (vacío o pared de
      // más de 2,5 m sobre o bajo el suelo del paso)
      if (p.clase !== 'patrulla') {
        if (!p.paso) mal.push(nom + ': no está en un paso estrecho');
        else {
          const c = p.clase === 'rodante' ? p.puntos[Math.floor(p.puntos.length / 2)] : p.clase === 'pendulo' ? { x: p.pivote.x, z: p.pivote.z } : { x: el.x, z: el.z };
          const suelo = alturaEn(esc, c.x, c.z), nx = -p.paso.tz, nz = p.paso.tx;
          lados: for (const lado of [-1, 1]) for (let k = 2; k <= 6; k += 0.5) {
            const dd = p.paso.ancho / 2 + k, h = alturaEn(esc, c.x + nx * dd * lado, c.z + nz * dd * lado);
            if (Math.abs(h - suelo) < 2.5) { mal.push(nom + ': se puede rodear (a ' + k + ' m del borde del paso)'); break lados; }
          }
        }
      }
      if (p.clase === 'pendulo') { // hueco más largo en que la cabeza no cruza el centro del camino
        let libre = 0, mejor = 0;
        for (let i = 0; i < 2 * p.periodo / 0.02; i++) { const e = estadoPeligro(el, i * 0.02), lat = Math.hypot(e.x - p.pivote.x, e.z - p.pivote.z); if (lat > p.radio + 0.5) { libre += 0.02; mejor = Math.max(mejor, libre); } else libre = 0; }
        if (mejor < HUECO_PELIGRO) mal.push(nom + ': el péndulo no deja paso');
      }
    });
    for (let a = 0; a < lista.length; a++) for (let b = a + 1; b < lista.length; b++) if (Math.abs(lista[a].s - lista[b].s) < 10) mal.push('peligros ' + (a + 1) + ' y ' + (b + 1) + ' demasiado juntos');
    return mal;
  }

  function colocarPeligros(esc, n, saltos, o) {
    const d = o.dificultad == null ? 0.5 : o.dificultad, bioma = esc.terreno.bioma;
    const clases = (Array.isArray(o.peligros) ? o.peligros : clasesPeligroMundo(bioma)).filter(c => CLASES_PELIGRO.includes(c));
    const cuantos = d < 0.15 ? 0 : Math.round(1 + (d - 0.15) / 0.85 * 8);
    if (!cuantos || !clases.length) return [];
    const rng = crearAzar(hashTexto(String(esc.terreno.gen.semilla || 1) + ':peligros:' + bioma));
    const eje = n.eje, r2 = v => Math.round(v * 100) / 100;
    const en = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; const x = q.x + q.tx * f - q.tz * lat, z = q.z + q.tz * f + q.tx * lat; return { x: r2(x), y: r2(alturaEn(esc, x, z)), z: r2(z) }; };
    const ext = [];
    for (const j of saltos.concat(...(saltos.gemas || []))) ext.push(j.desde, j.hasta);
    // lo que no se puede tapar: salida, controles, meta, potenciadores, lanzadores, accesos y casas
    const OCUPA = ['inicio', 'checkpoint', 'meta', 'potenciador', 'trampolin', 'geiser', 'rampa', 'escalera', 'escalera_mano', 'andamio', 'apilado', 'casa', 'viento', 'gema'];
    const ocupados = esc.elementos.filter(e => OCUPA.includes(e.tipo));
    const libre = (x, z, m) => ext.every(q => Math.hypot(q.x - x, q.z - z) >= MARGEN_PELIGRO + (m || 0)) && ocupados.every(e => Math.hypot(e.x - x, e.z - z) >= 6 + (m || 0));
    const huecos = n.tramos.filter(tr => (tr.tipo === 'llano' || tr.tipo === 'rampa') && !tr.inicio && tr.s1 - tr.s0 >= 10);
    const ancho = s => n.perfil(Math.min(n.total - 0.01, s), 0).ancho || n.ancho;
    // Los que no se rodean (pinchos, llamaradas, péndulos, lo que rueda) van en los pasos estrechos, uno en cada uno (la
    // clase que estrena el mundo, primero); las patrullas, en los llanos y rampas anchos, hasta completar la cuenta
    const nueva = clases[clases.length - 1], pasos = n.tramos.filter(tr => tr.tipo === 'paso');
    const enPaso = tr => { const v = []; for (const c of clases) { if (c === 'patrulla') continue; if (c === 'rodante' ? tr.sube > 1 : tr.sube <= 1 && (c !== 'pendulo' || tr.variante !== 'puente')) v.push(c); } return v; };
    const infoPaso = (tr, s) => { const q = eje[Math.round(s)]; return { variante: tr.variante, ancho: tr.anchoPaso, tx: r2(q.tx), tz: r2(q.tz) }; };
    const aspectoDe = clase => (ASPECTO_PELIGRO[clase] || {})[bioma] || Object.values(ASPECTO_PELIGRO[clase])[0];
    for (let vuelta = 0; vuelta < 30; vuelta++) {
      esc.elementos = esc.elementos.filter(e => e.tipo !== 'peligro');
      const lista = [];
      let estrenada = false;
      for (const tr of pasos) {
        if (lista.length >= cuantos) break;
        const v = enPaso(tr); if (!v.length) continue;
        const clase = !estrenada && v.includes(nueva) ? nueva : v[rng.int(0, v.length - 1)];
        if (clase === nueva) estrenada = true;
        const s = (tr.s0 + tr.s1) / 2, W = tr.anchoPaso, aspecto = aspectoDe(clase), paso = infoPaso(tr, s);
        let el = null;
        if (clase === 'pinchos') { // de lado a lado del paso: se saltan (fondo ≤ 1,4 m) o se espera a que se escondan
          const q = en(s, 0), periodo = rng.range(2.4, 3.6), fijo = rng.next() < 0.4;
          el = crearElemento(esc, 'peligro', q.x, q.z, Object.assign({ clase, aspecto, ancho: r2(W + 2 * BORDE_PASO), fondo: r2(rng.range(0.8, 1.4)), alto: 0.6, suelo: q.y, anchoRuta: r2(W), paso },
            fijo ? {} : { ciclo: { periodo: r2(periodo), fuera: r2(Math.min(rng.range(0.35, 0.55), 1 - 1.4 / periodo)), fase: r2(rng.next()) } }));
          el.rotY = Math.round(Math.atan2(paso.tx, paso.tz) * 180 / Math.PI);
        } else if (clase === 'llamarada') { // tapa todo el paso: hay que esperar a que se apague
          const q = en(s, 0), periodo = rng.range(3, 4.5);
          el = crearElemento(esc, 'peligro', q.x, q.z, { clase, aspecto, radio: r2(W / 2 + BORDE_PASO), alto: r2(rng.range(3, 5)), suelo: q.y, paso,
            ciclo: { periodo: r2(periodo), fuera: r2(Math.min(rng.range(0.3, 0.45), 1 - 1.5 / periodo)), fase: r2(rng.next()) } });
        } else if (clase === 'pendulo') { // colgado de una viga que sale de la pared
          const q = en(s, 0), qq = eje[Math.round(s)], largo = rng.range(4, 4.6), periodo = rng.range(2.8, 4 - d * 0.6), lado = tr.variante === 'cornisa' ? tr.lado : 1;
          el = crearElemento(esc, 'peligro', q.x, q.z, { clase, aspecto, pivote: { x: q.x, y: r2(q.y + 1 + largo), z: q.z }, largo: r2(largo), amplitud: r2(rng.range(0.8, 1.15)),
            periodo: r2(periodo), fase: r2(rng.next()), plano: [r2(-qq.tz * lado), 0, r2(qq.tx * lado)], radio: 0.55, suelo: q.y, poste: r2(W / 2 + BORDE_PASO + 1.5), paso });
        } else if (clase === 'rodante') { // un tronco de lado a lado que baja por el paso: se salta
          const sA = tr.s1 - 1, sB = tr.s0 + 1, puntos = [en(sA, 0), en((sA + sB) / 2, 0), en(sB, 0)];
          const largo = Math.hypot(puntos[1].x - puntos[0].x, puntos[1].y - puntos[0].y, puntos[1].z - puntos[0].z) + Math.hypot(puntos[2].x - puntos[1].x, puntos[2].y - puntos[1].y, puntos[2].z - puntos[1].z);
          const vel = rng.range(2.5, 3 + d * 1.5), periodo = largo / vel + rng.range(1.6, 3.2 - d);
          el = crearElemento(esc, 'peligro', puntos[0].x, puntos[0].z, { clase, aspecto: bioma === 'nevado' ? 'tronco_helado' : bioma === 'volcanico' ? 'tronco_ardiente' : 'tronco', puntos, largo: r2(largo), radio: 0.45, ancho: r2(W + 2 * BORDE_PASO),
            vel: r2(vel), periodo: r2(periodo), fase: r2(rng.next()), suelo: puntos[0].y, paso });
        }
        if (!el) continue;
        if (comprobarPeligros(esc, [{ id: el.id, s }], saltos).length) { esc.elementos.pop(); continue; }
        lista.push({ s, el, tramo: tr });
      }
      // patrullas, en los llanos y rampas anchos
      if (clases.includes('patrulla')) for (let intentos = 0; lista.length < cuantos && intentos < cuantos * 40; intentos++) {
        const tr = huecos[rng.int(0, huecos.length - 1)], M = 4, clase = 'patrulla';
        if (!tr) break;
        const s = rng.range(tr.s0 + M, tr.s1 - M);
        if (lista.some(pe => Math.abs(pe.s - s) < 10)) continue;
        const A = ancho(s), aspecto = aspectoDe(clase);
        const L = rng.range(1.5, Math.max(1.6, Math.min(5, (tr.s1 - tr.s0) / 2 - M))), lat = rng.range(-A * 0.4, A * 0.4);
        const s0 = Math.max(tr.s0 + M, s - L), s1 = Math.min(tr.s1 - M, s + L);
        const a = en(s0, lat), b = en(s1, lat);
        if (!libre(a.x, a.z) || !libre(b.x, b.z)) continue;
        const c = en((s0 + s1) / 2, lat), dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, dl = Math.hypot(dx, dy, dz) || 1, amp = dl / 2, vel = rng.range(1.2, 1.2 + d * 1.2);
        const radio = r2(rng.range(0.45, 0.7)), alto = r2(rng.range(0.6, 1.0));
        const el = crearElemento(esc, 'peligro', c.x, c.z, { clase, aspecto, a, b, vel: r2(vel), radio, alto, suelo: r2((a.y + b.y) / 2),
          fase: r2(rng.next()), movimiento: { tipo: 'vaiven', eje: [r2(dx / dl), r2(dy / dl), r2(dz / dl)], amplitud: r2(amp), periodo: r2(2 * Math.PI * amp / vel), fase: 0 } });
        el.props.movimiento.fase = el.props.fase;
        if (comprobarPeligros(esc, [{ id: el.id, s }], saltos).length) { esc.elementos.pop(); continue; }
        lista.push({ s, el, tramo: tr });
      }
      lista.sort((a, b) => a.s - b.s);
      const out = lista.map(({ s, el }) => Object.assign({ id: el.id, clase: el.props.clase, s: Math.round(s * 10) / 10, x: el.x, y: el.props.suelo, z: el.z }, JSON.parse(JSON.stringify(el.props))));
      const pr = comprobarPeligros(esc, out, saltos);
      if (!pr.length) return out;
    }
    esc.elementos = esc.elementos.filter(e => e.tipo !== 'peligro'); // (no ha salido una colocación válida: sin peligros)
    return [];
  }

  // Alrededores del nivel de plataformas, siempre lejos de la ruta (a más de ~150 m: no abren atajos):
  // montañas en los bordes del mapa, dos lagos, un río que baja de las montañas al lago grande, un pueblo y bosques.
  function decorarValle(esc, rng, nivel) {
    const t = esc.terreno, r = t.res, p = paso(esc), m = t.tam / 2, pal = paletaPlataformas(t.bioma);
    const dR = (x, z) => { const g = aRejilla(esc, x, z), i = Math.max(0, Math.min(r - 1, Math.round(g.gi))), j = Math.max(0, Math.min(r - 1, Math.round(g.gj))); const d = nivel.distRuta[j * r + i]; return d === Infinity ? 999 : Math.sqrt(d); };
    // 1. Montañas en los bordes (crestas con ruido), que crecen hacia fuera
    const N = crearRuido(rng.int(1, 99999));
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const k = j * r + i, x = -m + i * p, z = -m + j * p;
      const d = nivel.distRuta[k] === Infinity ? 999 : Math.sqrt(nivel.distRuta[k]);
      const f = suaveEntre(0.5, 1.0, Math.max(Math.abs(x), Math.abs(z)) / m) * suaveEntre(150, 200, d);
      if (f <= 0) continue;
      const cresta = 1 - Math.abs(N.ruido(x / 170, z / 170));
      t.alturas[k] += f * f * (30 + cresta * cresta * 55 + N.fbm(x / 70, z / 70, 3) * 12);
    }
    olvidarRango(esc);
    // en las montañas, hierba donde la pendiente lo permite (la roca queda en lo empinado y en las cumbres)
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i;
      if (t.materiales[k] || nivel.distRuta[k] < 150 * 150) continue;
      const pe = pendienteIdx(esc, i, j), h = t.alturas[k];
      if (pe < 0.55 - Math.max(0, h - 60) * 0.008) t.materiales[k] = pal.ladera;
    }
    const bajo = (x, z) => alturaEn(esc, x, z) < 14;
    const dentroM = (x, z, R) => Math.abs(x) < m - R && Math.abs(z) < m - R;
    // 2. Pueblo pequeño en el valle (andaluz o europeo)
    const pueblos = [];
    const sP = buscarSitio(esc, rng, (x, z) => dentroM(x, z, 110) && dR(x, z) > 215 && bajo(x, z) && llano(esc, x, z, 30), 1500);
    if (sP) {
      const cfg = cfgPuebloPorDefecto(rng.int(1, 99999), 2);
      if (pal.pueblos) { // el estilo del bioma
        const st = rng.pick(pal.pueblos);
        Object.assign(cfg, st === 'andaluz' ? { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas' } : { style: st }, { hasWalls: false, hasMagic: false });
      } else if (rng.next() < 0.5) Object.assign(cfg, { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas', hasWalls: false, hasMagic: false });
      else Object.assign(cfg, { hasWalls: false, hasMagic: false });
      const pu = crearElemento(esc, 'pueblo', Math.round(sP.x), Math.round(sP.z), { nombre: rng.pick(['Valdehondo', 'Peñaclara', 'Riofrío', 'Villarriscos', 'Fuenteroca']), nivel: 1, cfg });
      prepararPueblo(esc, pu);
      pueblos.push(pu);
    }
    const lejosPueblo = (x, z, d) => pueblos.every(pu => Math.hypot(pu.x - x, pu.z - z) > pu.props.radio + d);
    // 3. Dos lagos en lo bajo del valle
    const lagos = [];
    for (const R of [rng.int(38, 50), rng.int(20, 28)]) {
      const sl = buscarSitio(esc, rng, (x, z) => dentroM(x, z, R * 1.6) && dR(x, z) > R * 1.4 + 160 && bajo(x, z) && lejosPueblo(x, z, R * 1.5 + 10)
        && lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.8), 1500);
      if (!sl) continue;
      const L = crearElemento(esc, 'lago', sl.x, sl.z, Object.assign({ radio: R, nombre: pal.lava ? 'Lago de lava' : R > 35 ? 'Lago del valle' : 'Charca', forma: rng.int(1, 99999) },
        pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, L);
      lagos.push(L);
    }
    // 4. Río que baja de las montañas del borde hasta el lago grande
    if (lagos[0] && !pal.lava) { // (en el volcánico no hay río de agua)
      const L = lagos[0];
      for (let intento = 0; intento < 40; intento++) {
        const a = rng.next() * Math.PI * 2, d = rng.range(m * 0.5, m * 0.9);
        const ox = Math.max(-m * 0.95, Math.min(m * 0.95, L.x + Math.cos(a) * d)), oz = Math.max(-m * 0.95, Math.min(m * 0.95, L.z + Math.sin(a) * d));
        if (alturaEn(esc, ox, oz) < alturaEn(esc, L.x, L.z) + 25) continue;
        const pts = [];
        for (let k = 0; k <= 7; k++) {
          const f = k / 7, x = ox + (L.x - ox) * f, z = oz + (L.z - oz) * f, dl = Math.hypot(L.x - ox, L.z - oz) || 1;
          const off = k > 0 && k < 7 ? N.ruido(k * 0.7, 5.3) * 40 : 0;
          pts.push({ x: x - (L.z - oz) / dl * off, z: z + (L.x - ox) / dl * off });
        }
        if (!pts.every(q => dR(q.x, q.z) > 170 && lejosPueblo(q.x, q.z, 15))) continue;
        const rio = crearCamino(esc, { tipo: 'riachuelo', ancho: 4.5, nombre: 'Río de la sierra', puntos: pts });
        ajustarTerrenoACamino(esc, rio);
        excavarLago(esc, L);
        break;
      }
    }
    // 5. Bosques y pedregales en el valle y al pie de las montañas
    const suave2 = (x, z) => { const g = aRejilla(esc, x, z); return pendienteIdx(esc, Math.round(g.gi), Math.round(g.gj)) < 0.35; };
    bosquesDonde(esc, rng, 10, (x, z) => dR(x, z) > 80 && suave2(x, z) && alturaEn(esc, x, z) < 40 && lejosPueblo(x, z, 25) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.5 + 20), g => Object.assign({ radio: g.int(25, 55), especie: g.pick(pal.especies), densidad: g.range(pal.densidad[0], pal.densidad[1]) }, pal.soto ? { sotobosque: pal.soto } : {}));
    for (let k = 0; k < 4; k++) { const s2 = buscarSitio(esc, rng, (x, z) => dR(x, z) > 50 && lejosPueblo(x, z, 20), 300); if (s2) crearElemento(esc, 'rocas', s2.x, s2.z, { radio: rng.int(10, 20), cantidad: rng.int(8, 16), tamMin: 0.8, tamMax: 3.5, semilla: rng.int(1, 9999) }); }
  }

  // Alrededores del mundo pequeño: todo cerca y a la vista (el juego devuelve al último control al caer, así que el
  // decorado ya no tiene que estar lejos de la ruta para no abrir atajos). Nada sobre la parte que se pisa: lo que se
  // pone, con su borde a más de ANCHO + 3 m del eje y siempre más bajo que la ruta de al lado.
  function decorarMundo(esc, rng, nivel) {
    const t = esc.terreno, r = t.res, p = paso(esc), m = t.tam / 2, pal = paletaPlataformas(t.bioma), A = nivel.ancho;
    const idxDe = (x, z) => { const g = aRejilla(esc, x, z); return Math.max(0, Math.min(r - 1, Math.round(g.gj))) * r + Math.max(0, Math.min(r - 1, Math.round(g.gi))); };
    const dR = (x, z) => { const d = nivel.distRuta[idxDe(x, z)]; return d === Infinity ? 999 : Math.sqrt(d); };
    // altura de la ruta más cercana (lo que se ponga cerca tiene que quedar por debajo)
    const hRuta = (x, z) => { const i = nivel.ejeCercano[idxDe(x, z)]; return i < 0 ? -Infinity : nivel.perfil(Math.min(nivel.total - 0.01, nivel.eje[i].s), 0).h; };
    const debajo = (x, z, d) => alturaEn(esc, x, z) < hRuta(x, z) - (d || 2.5);
    const dentroM = (x, z, R) => Math.abs(x) < m - R && Math.abs(z) < m - R;
    const C = nivel.centro, cumbre = nivel.tramos[nivel.tramos.length - 1].h1, q0 = nivel.eje[0], h0 = nivel.tramos[0].h0;
    const N = crearRuido(rng.int(1, 99999));
    // 1. El pueblo es el principio del camino: la salida está en una calle junto a la plaza y la calle de los tejados sale
    // de ella. El pueblo se orienta con la calle (cfg.rotation) y una de sus salidas (cfg.exits) va por ella; la ruta
    // dentro de su terreno queda reservada (props.huella de la salida, las casas, el acceso y solares a lo largo), así
    // que sus casas y árboles quedan a los lados, entre las de los tejados. Se allana a la altura de la calle, sin tocar
    // la ruta (el muro del final de la calle y lo que sigue quedan como están).
    const pueblos = [];
    const ESTILO_CASA = { andaluz: ['piedra/t07', 'tejados/t01'], european: ['piedra/t02', 'tejados/t08'], nordic: ['madera/t06', 'tejados/t02'], dwarven: ['piedra/t06', 'tejados/t10'],
      desert: ['piedra/t04', 'tejados/t09'], fortified: ['piedra/t04', 'tejados/t02'], trade: ['piedra/t02', 'tejados/t01'], swamp: ['madera/t04', 'tejados/t07'],
      oriental: ['piedra/t07', 'tejados/t03'], l2_fantasy: ['piedra/t01', 'tejados/t04'], elven: ['piedra/t09', 'tejados/t04'] };
    {
      const ux = q0.x - C.x, uz = q0.z - C.z, ul = Math.hypot(ux, uz) || 1, tr1 = nivel.tramos[1];
      // (de tamaño 2; si no cabe, por ejemplo en las formas alargadas que llenan el mapa, más pequeño)
      for (const tam of [2, 1, 0, -1]) { if (pueblos.length) break; const size = Math.max(0, tam), laxo = tam < 0, R = radioPueblo(size); // (-1: el pequeño, más cerca del borde y de la ruta)
      // candidatos: detrás de la salida (la calle sale de la plaza), girando hacia fuera del lazo si no cabe
      // (si detrás no cabe, p. ej. con la salida cerca del borde del mapa, alrededor de la salida, por los dos lados)
      for (let k = 0; k < 104 && !pueblos.length; k++) {
        const phi = k < 40 ? (k % 8) / 7 * Math.PI / 2 : ((k - 40) % 16 - 7.5) / 7.5 * Math.PI * 0.95, D = k < 40 ? 26 + Math.floor(k / 8) * 6 : 30 + Math.floor((k - 40) / 16) * 8;
        const dx = -q0.tx * Math.cos(phi) + ux / ul * Math.sin(phi), dz = -q0.tz * Math.cos(phi) + uz / ul * Math.sin(phi);
        const x = q0.x + dx * D, z = q0.z + dz * D;
        if (!dentroM(x, z, R * (laxo ? 0.35 : 0.8))) continue;
        if (nivel.eje.some(q => q.s > tr1.s1 + 25 && Math.hypot(q.x - x, q.z - z) < (size === 2 && !laxo ? R + 6 : laxo ? R * 0.6 + 6 : R * 0.8 + 6))) continue;
        const cfg = cfgPuebloPorDefecto(rng.int(1, 99999), size);
        const st = pal.pueblos ? rng.pick(pal.pueblos) : rng.pick(['andaluz', 'european']);
        Object.assign(cfg, st === 'andaluz' ? { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas' } : { style: st }, { hasWalls: false, hasMagic: false, treeDensity: 40,
          rotation: Math.round(Math.atan2(q0.tz, q0.tx) * 180 / Math.PI) }); // ejes del pueblo a lo largo de la calle de los tejados
        const pu = crearElemento(esc, 'pueblo', Math.round(x), Math.round(z), { nombre: rng.pick(['Valdehondo', 'Peñaclara', 'Riofrío', 'Villarriscos', 'Fuenteroca']), nivel: 1, cfg, radio: R });
        pu.props.cfg.exits = [{ angle: anguloLocalPueblo(pu, q0.x + q0.tx * 30, q0.z + q0.tz * 30) }];
        pueblos.push(pu);
        // allanado a la altura de la calle, salvo la ruta
        const Ra = R * 0.75, mg = 10, hc = h0 - 0.3;
        for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
          const k2 = j * r + i, x2 = -m + i * p, z2 = -m + j * p, dd = Math.hypot(x2 - pu.x, z2 - pu.z);
          if (dd > Ra + mg || nivel.distRuta[k2] < (A + 3) * (A + 3)) continue;
          t.alturas[k2] = lerp(hc, t.alturas[k2], suaveEntre(Ra, Ra + mg, dd));
        }
        olvidarRango(esc);
      }
      }
      // las casas de los tejados, del estilo del pueblo
      const est = pueblos.length ? ESTILO_CASA[pueblos[0].props.cfg.style] : null;
      for (const e of esc.elementos) if (e.tipo === 'casa') {
        if (est) { e.props.pared = est[0]; e.props.cubierta = est[1]; }
        e.props.huella = [Math.round(A * 2 + 4), Math.round(e.props.fondo + 7)];
      }
      const ini = esc.elementos.find(e => e.tipo === 'inicio');
      if (ini) ini.props.huella = [Math.round(A * 2 + 4), 26];
      // solares a lo largo de la ruta dentro del terreno del pueblo (para que sus calles y casas no la pisen)
      if (pueblos.length) for (let sS = 0; sS < nivel.total; sS += 10) {
        const q = nivel.eje[Math.round(sS)];
        if (!dentroTerrenoPueblo(pueblos[0], q.x, q.z, -20)) continue;
        const so = crearElemento(esc, 'solar', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { huella: [Math.round(A * 2 + 6), 12], nombre: 'Calle del camino' });
        so.rotY = Math.round(Math.atan2(q.tx, q.tz) * 180 / Math.PI);
      }
    }
    const lejosPueblo = (x, z, d) => pueblos.every(pu => Math.hypot(pu.x - x, pu.z - z) > pu.props.radio + d);
    // 2. La montaña del centro del lazo, alta y de roca (su cima, «la cumbre» que se ve de lejos), a más de 40 m de la
    // ruta; y montañas en los bordes del mapa, cerca y altas, que cierran el valle
    const Rm = Math.max(30, nivel.radioFinal - A - 40), pico = cumbre + rng.range(35, 55);
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const k = j * r + i, x = -m + i * p, z = -m + j * p;
      const d = nivel.distRuta[k] === Infinity ? 999 : Math.sqrt(nivel.distRuta[k]);
      const rho = Math.hypot(x - C.x, z - C.z);
      if (rho < Rm) {
        const cresta = 1 + N.fbm(x / 35, z / 35, 3) * 0.18, u = Math.min(1, rho * cresta / Rm);
        let v = lerp(pico, t.alturas[k], Math.pow(u, 0.75)) + (1 - u) * N.crestas(x / 25, z / 25, 3) * 6;
        if (nivel.forma === 'terrazas') v = Math.min(v, cumbre + 10 + N.ruido(x / 40, z / 40) * 2); // meseta: cima llana
        const w = suaveEntre(40, 55, d);
        if (v > t.alturas[k]) t.alturas[k] = lerp(t.alturas[k], v, w);
      }
      const dP = pueblos.length ? Math.hypot(x - pueblos[0].x, z - pueblos[0].z) - pueblos[0].props.radio : 999;
      const f = suaveEntre(0.42, 0.92, Math.max(Math.abs(x), Math.abs(z)) / m) * suaveEntre(45, 80, d) * suaveEntre(15, 70, dP);
      if (f > 0) { const cr = 1 - Math.abs(N.ruido(x / 150, z / 150)); t.alturas[k] += f * Math.sqrt(f) * (40 + cr * cr * 75 + N.fbm(x / 60, z / 60, 3) * 16); }
    }
    olvidarRango(esc);
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i;
      if (t.materiales[k] || nivel.distRuta[k] < (A + 12) * (A + 12)) continue;
      const pe = pendienteIdx(esc, i, j), h = t.alturas[k];
      if (pe < 0.55 - Math.max(0, h - 60) * 0.008) t.materiales[k] = pal.ladera;
    }
    crearElemento(esc, 'riscos', Math.round(C.x), Math.round(C.z), { radio: Math.round(Rm * 0.8), cantidad: 10, altoMin: 5, altoMax: 16, piedra: 'auto', pendiente: true, semilla: rng.int(1, 99999), nombre: 'Riscos de la cumbre' });
    // 3. Lagos cerca de la ruta, en lo bajo (en el anillo, primero el lago grande del centro)
    const lagos = [];
    if (nivel.lagoCentro) {
      // (sin tocar el pueblo: si queda dentro del anillo, el lago se encoge; si queda muy pequeño, no se pone)
      const LC = nivel.lagoCentro, radioL = Math.min(LC.radio, ...pueblos.map(pu => Math.hypot(pu.x - LC.x, pu.z - LC.z) - pu.props.radio - 10));
      if (radioL >= 25) {
      const L = crearElemento(esc, 'lago', Math.round(LC.x), Math.round(LC.z), Object.assign({ radio: Math.round(radioL), nombre: pal.lava ? 'Mar de lava' : 'Lago grande', forma: rng.int(1, 99999) },
        pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, L);
      lagos.push(L);
      }
    }
    for (const R of [rng.int(20, 30), rng.int(12, 18)]) {
      const sl = buscarSitio(esc, rng, (x, z) => dentroM(x, z, R * 1.6) && dR(x, z) > R * 1.3 + A + 10 && dR(x, z) < R * 1.3 + A + 70 && debajo(x, z, 6)
        && lejosPueblo(x, z, R * 1.4 + 8) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.8) && Math.hypot(x - C.x, z - C.z) > Rm + R, 1500);
      if (!sl) continue;
      const L = crearElemento(esc, 'lago', sl.x, sl.z, Object.assign({ radio: R, nombre: pal.lava ? 'Lago de lava' : R > 22 ? 'Lago' : 'Charca', forma: rng.int(1, 99999) },
        pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, L);
      lagos.push(L);
    }
    // 4. Cascada en la montaña del centro: un salto de roca en su ladera, un arroyo que llega desde arriba y una poza al
    // pie (todo dentro del lazo; en el volcán, de lava)
    {
      const a = rng.next() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const rc = Rm * 0.62, alto = rng.range(7, 11), ancho = rng.range(3, 4.5);
      const xc = C.x + ca * rc, zc = C.z + sa * rc;
      // el salto: lo que queda por fuera del borde de la cascada, alto metros más bajo (pared vertical)
      for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
        const x = -m + i * p, z = -m + j * p, lr = (x - C.x) * ca + (z - C.z) * sa, lt = -(x - C.x) * sa + (z - C.z) * ca;
        if (lr < rc || lr > rc + 22 || Math.abs(lt) > ancho + 9) continue;
        const k = j * r + i;
        if (nivel.distRuta[k] < (A + 25) * (A + 25)) continue; // (fuera de la espiral la montaña puede quedar cerca de la ruta)
        const w = suaveEntre(ancho + 9, ancho + 3, Math.abs(lt)) * suaveEntre(rc + 22, rc + 14, lr);
        t.alturas[k] -= alto * w;
      }
      olvidarRango(esc);
      const hTop = alturaEn(esc, xc - ca * 0.8, zc - sa * 0.8), hPie = alturaEn(esc, xc + ca * 2.5, zc + sa * 2.5);
      const RP = 7, xp = C.x + ca * (rc + 2 + RP), zp = C.z + sa * (rc + 2 + RP);
      const poza = crearElemento(esc, 'lago', Math.round(xp), Math.round(zp), Object.assign({ radio: RP, nombre: pal.lava ? 'Poza de lava' : 'Poza de la cascada', forma: rng.int(1, 99999) }, pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, poza);
      const cas = crearElemento(esc, 'cascada', Math.round(xc * 10) / 10, Math.round(zc * 10) / 10, Object.assign({ alto: Math.round((hTop - hPie + 1) * 10) / 10, ancho: Math.round(ancho * 10) / 10, color: pal.lava ? pal.lago : (pal.rio || '#2c6c7a'), nombre: 'Cascada' }, pal.lava ? { lava: true } : {}));
      cas.rotY = Math.round(Math.atan2(ca, sa) * 180 / Math.PI); // mira hacia fuera (su +z local)
      cas.y = Math.max(0, hPie - 0.5 - alturaEn(esc, cas.x, cas.z));
      if (!pal.lava) {
        const pts = []; for (let k = 0; k <= 4; k++) { const rr = rc * (0.35 + k * 0.16); pts.push({ x: C.x + ca * rr + N.ruido(k, 3) * 4 * -sa, z: C.z + sa * rr + N.ruido(k, 3) * 4 * ca }); }
        pts[pts.length - 1] = { x: xc - ca * 0.5, z: zc - sa * 0.5 };
        crearCamino(esc, { tipo: 'riachuelo', ancho: ancho * 0.8, profundidad: 0.6, nombre: 'Arroyo de la cumbre', puntos: pts });
      }
    }
    // 5. Un arroyo que baja de las montañas del borde al lago grande (en el volcán no: es de lava, sin río)
    if (lagos[0] && !pal.lava) {
      const L = lagos[0];
      for (let intento = 0; intento < 40; intento++) {
        const a = rng.next() * Math.PI * 2, d = rng.range(m * 0.4, m * 0.8);
        const ox = Math.max(-m * 0.95, Math.min(m * 0.95, L.x + Math.cos(a) * d)), oz = Math.max(-m * 0.95, Math.min(m * 0.95, L.z + Math.sin(a) * d));
        if (alturaEn(esc, ox, oz) < alturaEn(esc, L.x, L.z) + 15) continue;
        const pts = [];
        for (let k = 0; k <= 7; k++) { const f = k / 7; pts.push({ x: ox + (L.x - ox) * f, z: oz + (L.z - oz) * f }); }
        if (!pts.every(q => dR(q.x, q.z) > A + 18 && lejosPueblo(q.x, q.z, 10))) continue;
        // (al cruzar una loma el cauce se ensancha mucho: si llega a tocar la ruta o su cortado, se deshace y se prueba otro)
        const antes = t.alturas.slice();
        const rio = crearCamino(esc, { tipo: 'riachuelo', ancho: 4, nombre: 'Arroyo', puntos: pts });
        ajustarTerrenoACamino(esc, rio);
        excavarLago(esc, L);
        const cerca = (A + 14) * (A + 14);
        let toca = false;
        for (let k = 0; k < antes.length && !toca; k++) if (nivel.distRuta[k] < cerca && Math.abs(t.alturas[k] - antes[k]) > 0.05) toca = true;
        if (!toca) break;
        t.alturas.set(antes); esc.caminos = esc.caminos.filter(c => c !== rio); olvidarRango(esc);
      }
    }
    const libre = (x, z, R) => lejosPueblo(x, z, R + 6) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.4 + R + 4) && Math.hypot(x - C.x, z - C.z) > Rm * 0.5 + R;
    const llanito = (x, z, lim) => { const g = aRejilla(esc, x, z); return pendienteIdx(esc, Math.round(g.gi), Math.round(g.gj)) < (lim || 0.5); };
    // 6. Caminos de tierra del pueblo a los lagos (por el valle, sin cruzar la ruta)
    if (pueblos.length && !pal.lava) {
      const pu = pueblos[0];
      for (const L of lagos) {
        const ang = anguloLocalPueblo(pu, L.x, L.z), sal = puntoSalidaPueblo(pu, ang);
        const pts = [];
        for (let k = 0; k <= 5; k++) { const f = k / 5, ox = N.ruido(k * 0.9, 7) * 14 * Math.sin(f * Math.PI); pts.push({ x: sal.x + (L.x - sal.x) * f * 0.85 + ox, z: sal.z + (L.z - sal.z) * f * 0.85 - ox }); }
        if (!pts.every(q => dR(q.x, q.z) > A + 8 && dentroM(q.x, q.z, 4))) continue;
        pu.props.cfg.exits.push({ angle: ang });
        crearCamino(esc, { tipo: 'tierra', ancho: 3, nombre: 'Camino del ' + (L.props.nombre || 'lago').toLowerCase(), puntos: pts });
      }
    }
    // 7. Huertos con muros de piedra y prados de trigo o flores en el valle
    const MURO = { templado: 'piedra/t05', otono: 'piedra/t01', desierto: 'piedra/t04', nevado: 'piedra/t03', volcanico: 'piedra/t06', tropical: 'piedra/t05' }[t.bioma] || 'piedra/t05';
    const cultivo = pal.hierba === 0 ? null : t.bioma === 'nevado' ? null : 'trigo';
    for (let k = 0; k < 4; k++) {
      const an = rng.range(14, 24), fo = rng.range(10, 18), R = Math.hypot(an, fo) / 2;
      const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + R + 6 && d < 120 && debajo(x, z, 3) && llanito(x, z, 0.25) && libre(x, z, R)
        && [[an / 2, fo / 2], [-an / 2, fo / 2], [an / 2, -fo / 2], [-an / 2, -fo / 2]].every(([a2, b2]) => llanito(x + a2, z + b2, 0.3)); }, 500);
      if (!s2) continue;
      if (cultivo) for (let u = -an / 2 + 2; u <= an / 2 - 2; u += 3) for (let v = -fo / 2 + 2; v <= fo / 2 - 2; v += 3) pintarVegetacion(esc, { x: s2.x + u, z: s2.z + v, radio: 2.4, tipo: k % 2 ? 'flores' : cultivo, densidad: 0.85 });
      // muro en tres lados (la entrada, abierta)
      for (const [mx, mz, largo, rot] of [[0, -fo / 2, an, 0], [0, fo / 2, an, 0], [-an / 2, 0, fo, 90]]) {
        const mu = crearElemento(esc, 'muro', Math.round((s2.x + mx) * 10) / 10, Math.round((s2.z + mz) * 10) / 10, { largo: Math.round(largo * 10) / 10, alto: 1.1, grosor: 0.55, textura: MURO, nombre: 'Muro del huerto' });
        mu.rotY = rot;
      }
    }
    if (pal.hierba !== 0) for (let k = 0; k < 10; k++) {
      const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + 30 && debajo(x, z, 3) && llanito(x, z, 0.35) && libre(x, z, 20); }, 300);
      if (s2) for (let q = 0; q < 6; q++) pintarVegetacion(esc, { x: s2.x + rng.range(-12, 12), z: s2.z + rng.range(-12, 12), radio: rng.range(5, 9), tipo: rng.pick(['flores', 'hierbaAlta', cultivo || 'flores']), densidad: rng.range(0.55, 0.9) });
    }
    // 8. Árboles, matorrales, pedregales y riscos a 10–60 m de la ruta (su borde, a más de ANCHO + 3 m), por debajo de ella
    const props = Object.assign({}, pal.soto ? { sotobosque: pal.soto } : {});
    bosquesDonde(esc, rng, 14, (x, z) => { const d = dR(x, z); return d > A + 16 && d < 66 && debajo(x, z) && llanito(x, z) && libre(x, z, 12); },
      g => Object.assign({ radio: g.int(7, 13), especie: g.pick(pal.especies), densidad: g.range(pal.densidad[0] * 1.5, pal.densidad[1] * 1.5), holgura: 2 }, props));
    bosquesDonde(esc, rng, 10, (x, z) => { const d = dR(x, z); return d > A + 10 && d < 44 && debajo(x, z) && libre(x, z, 6); },
      g => Object.assign({ radio: g.int(4, 7), especie: g.pick(pal.especies), densidad: g.range(6, 12), tamano: 0.45, altoMin: 1.5, altoMax: 3, nombre: 'Matorral' }, props));
    for (let k = 0; k < 6; k++) { const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + 13 && d < 50 && debajo(x, z) && libre(x, z, 8); }, 400); if (s2) crearElemento(esc, 'rocas', s2.x, s2.z, { radio: rng.int(5, 10), cantidad: rng.int(6, 12), tamMin: 0.6, tamMax: 2.8, semilla: rng.int(1, 9999) }); }
    for (let k = 0; k < 3; k++) { const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + 25 && d < 70 && debajo(x, z, 4) && libre(x, z, 20); }, 400); if (s2) crearElemento(esc, 'riscos', s2.x, s2.z, { radio: rng.int(14, 22), cantidad: rng.int(2, 4), altoMin: 3, altoMax: 9, piedra: 'auto', pendiente: true, semilla: rng.int(1, 99999) }); }
    // 9. Vida junto a la ruta, en el pueblo, el valle y las cumbres (adornos, que solo se ven), según el bioma
    adornarMundo(esc, rng, nivel, { dR, debajo, libre, llanito, pueblos, lagos, C, Rm, pal });
    // y bosques en manchas por todo el valle, hasta el pie de las montañas
    bosquesDonde(esc, rng, 12, (x, z) => dR(x, z) > 60 && llanito(x, z) && libre(x, z, 25), g => Object.assign({ radio: g.int(18, 40), especie: g.pick(pal.especies), densidad: g.range(pal.densidad[0], pal.densidad[1] * 1.3) }, props));
  }

  // Adornos del mundo pequeño (elemento 'adorno', no son sólidos): nada sobre la parte que se pisa (a más de ANCHO + 2 m del
  // eje, o fuera de la ruta) ni más alto que la ruta de al lado
  function adornarMundo(esc, rng, nivel, h) {
    const { dR, debajo, libre, llanito, pueblos, lagos, C, Rm, pal } = h, A = nivel.ancho, eje = nivel.eje, bioma = esc.terreno.bioma;
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat, rot: Math.round(Math.atan2(q.tx, q.tz) * 180 / Math.PI) }; };
    const pon = (tipo, x, z, rot, props) => { const e = crearElemento(esc, 'adorno', Math.round(x * 10) / 10, Math.round(z * 10) / 10, Object.assign({ tipo, semilla: rng.int(1, 99999) }, props || {})); e.rotY = ((rot || 0) % 360 + 360) % 360; return e; };
    const enPueblo = (x, z) => pueblos.some(pu => dentroTerrenoPueblo(pu, x, z));
    // a) Junto a la ruta, en los llanos y rampas (no en el pueblo): a un lado o al otro, fuera de lo que se pisa
    const PORBIOMA = { desierto: ['cantos', 'huesos', 'cactus', 'cantos', 'murete'], volcanico: ['cantos', 'fumarola', 'cantos', 'hito', 'fumarola'],
      nevado: ['cantos', 'tronco', 'hito', 'cantos', 'valla'], otono: ['seta', 'tronco', 'cantos', 'valla', 'seta'] }[bioma] || ['cantos', 'seta', 'tronco', 'valla', 'cantos', 'murete'];
    for (const tr of nivel.tramos) {
      if (!(tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones') || tr.inicio) continue;
      for (let u = tr.s0 + 3; u < tr.s1 - 2; u += rng.range(9, 16)) {
        const lado = rng.next() < 0.5 ? 1 : -1, lat = lado * (A + rng.range(2.2, 3.5)), q = aM(u, lat);
        if (enPueblo(q.x, q.z) || !debajo(q.x, q.z, 0.3)) continue;
        const tipo = tr.cumbre && rng.next() < 0.5 ? 'hito' : rng.pick(PORBIOMA);
        pon(tipo, q.x, q.z, q.rot + (tipo === 'valla' || tipo === 'murete' || tipo === 'tronco' ? 90 : rng.int(0, 359)), { largo: Math.round(rng.range(3, 6) * 10) / 10, detalle: tipo === 'cantos' ? 2 : 1 });
      }
    }
    // en el mirador, una valla de madera a los lados de la cumbre
    const cima = nivel.tramos[nivel.tramos.length - 1];
    if (cima.forma === 'mirador') for (const lado of [-1, 1]) for (let u = cima.s0 + 4; u < cima.s1 - 4; u += 6) {
      const q = aM(u, lado * (cima.anchoCumbre + 0.6));
      if (debajo(q.x, q.z, 0.5)) pon('valla', q.x, q.z, q.rot + 90, { largo: 5.6, detalle: 1 });
    }
    // b) En el pueblo, junto a la calle de los tejados: faroles a los dos lados, tendederos y banderines entre ellos, un
    // pozo y un carro cerca de la plaza
    if (pueblos.length) {
      const pu = pueblos[0], casas = esc.elementos.filter(e => e.tipo === 'casa');
      const tejados = nivel.tramos.find(tr => tr.tipo === 'tejados');
      if (tejados) for (let u = tejados.s0 - 10; u < tejados.s1 - 2; u += 9) {
        if (u < 0) continue;
        for (const lado of [-1, 1]) { const q = aM(u, lado * (A + 1.6)); if (enPueblo(q.x, q.z)) pon('farol', q.x, q.z, q.rot, { detalle: 1 }); }
        if (rng.next() < 0.5) { const q = aM(u + 4.5, (rng.next() < 0.5 ? 1 : -1) * (A + 2.2)); if (enPueblo(q.x, q.z)) pon(rng.next() < 0.5 ? 'tendedero' : 'banderines', q.x, q.z, q.rot, { largo: 5, detalle: 2 }); }
      }
      for (const tipo of ['pozo', 'carro', 'carro']) {
        const s2 = buscarSitio(esc, rng, (x, z) => { const d = Math.hypot(x - pu.x, z - pu.z); return d > 22 && d < 55 && dR(x, z) > A + 6 && casas.every(c => Math.hypot(c.x - x, c.z - z) > 8); }, 200);
        if (s2) pon(tipo, s2.x, s2.z, rng.int(0, 359), { detalle: tipo === 'pozo' ? 1 : 2 });
      }
    }
    // c) En el valle: ruinas, cercas de madera, troncos y setas al borde de los bosques; hitos en la montaña del centro
    for (let k = 0; k < 4; k++) {
      const s2 = buscarSitio(esc, rng, (x, z) => dR(x, z) > A + 25 && llanito(x, z, 0.3) && libre(x, z, 8) && !enPueblo(x, z), 300);
      if (!s2) continue;
      const tipo = k < 2 ? 'ruina' : bioma === 'desierto' ? 'murete' : 'valla', rot = rng.int(0, 179);
      pon(tipo, s2.x, s2.z, rot, { largo: Math.round(rng.range(5, 10) * 10) / 10 });
      if (tipo === 'ruina') pon('ruina', s2.x + Math.cos(rot * Math.PI / 180) * 3, s2.z - Math.sin(rot * Math.PI / 180) * 3, rot + 90, { largo: Math.round(rng.range(3, 6) * 10) / 10, detalle: 2 });
    }
    let nBorde = 0;
    for (const b of esc.elementos.filter(e => e.tipo === 'bosque' && e.props.radio < 30)) {
      for (let k = 0; k < 2 && nBorde < 22; k++) {
        const a = rng.next() * Math.PI * 2, x = b.x + Math.cos(a) * b.props.radio * 1.05, z = b.z + Math.sin(a) * b.props.radio * 1.05;
        if (dR(x, z) < A + 4 || !debajo(x, z, 0.5)) continue;
        const tipo = bioma === 'desierto' ? 'huesos' : bioma === 'volcanico' ? 'fumarola' : rng.pick(['tronco', 'seta', 'seta']);
        pon(tipo, x, z, rng.int(0, 359), { largo: Math.round(rng.range(3, 5) * 10) / 10, detalle: 2 }); nBorde++;
      }
    }
    for (let k = 0; k < 3; k++) { const a = rng.next() * Math.PI * 2, rr = Rm * rng.range(0.1, 0.35); pon('hito', C.x + Math.cos(a) * rr, C.z + Math.sin(a) * rr, rng.int(0, 359), { detalle: 1 }); }
    // d) Lo de cada bioma por el valle: cactus y huesos en el desierto, fumarolas en el volcán
    if (bioma === 'desierto' || bioma === 'volcanico') for (let k = 0; k < 14; k++) {
      const s2 = buscarSitio(esc, rng, (x, z) => dR(x, z) > A + 8 && libre(x, z, 3) && !enPueblo(x, z) && debajo(x, z, 1), 200);
      if (s2) pon(bioma === 'desierto' ? (k % 3 ? 'cactus' : 'huesos') : (k % 2 ? 'fumarola' : 'cantos'), s2.x, s2.z, rng.int(0, 359), { detalle: k % 2 ? 2 : 1 });
    }
    // e) Matorrales en flor por el valle (bosquecillos bajos con sotobosque de flores; no en el desierto ni la lava)
    if (bioma !== 'desierto' && bioma !== 'volcanico') bosquesDonde(esc, rng, 8, (x, z) => { const d = dR(x, z); return d > A + 9 && d < 50 && debajo(x, z) && libre(x, z, 5) && !enPueblo(x, z); },
      g => ({ radio: g.int(3, 5), especie: g.pick(pal.especies), densidad: g.range(8, 14), tamano: 0.35, altoMin: 1, altoMax: 2.2, sotobosque: bioma === 'nevado' ? 'nada' : 'flores', densidadSoto: 0.9, nombre: 'Arbustos en flor' }));
  }

  registrarPlantilla({ id: 'plataformas_lago', nombre: 'Plataformas flotantes', icono: '🍄', desc: 'Lago con una cadena de plataformas flotantes que suben hasta la meta (solo plataformas).',
    tam: 512, bioma: 'tropical',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 0, color: null };
      generarTerreno(esc, { tipo: 'archipielago', escala: 160, altura: 14, octavas: 4, base: -3 });
      allanarArea(esc, -150, 0, 30, 4);
      crearElemento(esc, 'inicio', -150, 0).rotY = 90;
      let x = -120, z = 0, y = 4, dir = 0;
      const colores = ['#c0392b', '#e67e22', '#8e44ad', '#16a085', '#2980b9'];
      for (let k = 0; k < 22; k++) {
        dir += rng.range(-0.6, 0.6);
        x += Math.cos(dir) * rng.range(9, 14); z += Math.sin(dir) * rng.range(9, 14);
        y += rng.range(0.5, 2.6);
        const suelo = alturaEn(esc, x, z);
        const p = crearElemento(esc, 'plataforma', x, z, { ancho: rng.pick([5, 6, 8]), fondo: rng.pick([5, 6, 8]), grosor: 1.2, borde: rng.pick(['#5fa04a', '#7bc96f', '#e9d8a6']), color: colores[k % colores.length] });
        p.y = Math.max(1, y - Math.max(0, suelo));
        if (k % 3 === 1) { const m = crearElemento(esc, 'moneda', x, z); m.y = p.y + 2; }
      }
      const meta = crearElemento(esc, 'meta', x + 8, z, { ancho: 8, alto: 5 });
      const pf = crearElemento(esc, 'plataforma', x + 8, z, { ancho: 12, fondo: 12, grosor: 1.5, color: '#f1c40f', borde: '#ffffff' });
      pf.y = Math.max(1, y - Math.max(0, alturaEn(esc, x + 8, z)));
      meta.y = pf.y; meta.rotY = 90;
      for (let k = 0; k < 6; k++) { const s = buscarSitio(esc, rng, (xx, zz) => alturaEn(esc, xx, zz) > 1.5); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: 18, especie: 'palmera_datilera', densidad: 5 }); }
    } });

  registrarPlantilla({ id: 'islas', nombre: 'Archipiélago', icono: '🏝', desc: 'Islas tropicales con playas y palmeras.', tam: 2048, bioma: 'tropical',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 0, color: null };
      generarTerreno(esc, { tipo: 'archipielago', escala: 420, altura: 60, octavas: 6, base: -6 });
      for (let k = 0; k < 16; k++) { const s = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 3 && h < 30; }); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(20, 60), especie: 'palmera_datilera', densidad: rng.range(2, 6) }); }
    } });

  registrarPlantilla({ id: 'montanas', nombre: 'Cordillera', icono: '🏔', desc: 'Montañas escarpadas con cumbres nevadas y un valle.', tam: 4096, bioma: 'templado',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 8, color: null };
      esc.terreno.rocaPared = 'mezcla';
      generarTerreno(esc, { tipo: 'montanas', escala: 1100, altura: 420, octavas: 7, riscos: 0.8 });
      ponerRiscosEnCumbres(esc, rng, 10, 160, 10, 45);
      for (let k = 0; k < 18; k++) { const s = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 12 && h < 150; }); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(60, 160), especie: rng.pick(['pinsapo', 'pino_pinonero']), densidad: rng.range(1.5, 4) }); }
    } });

  registrarPlantilla({ id: 'desierto', nombre: 'Desierto', icono: '🏜', desc: 'Dunas, mesetas rocosas y un oasis.', tam: 2048, bioma: 'desierto',
    aplicar(esc, rng) {
      generarTerreno(esc, { tipo: 'dunas', escala: 500, altura: 50, octavas: 5 });
      const oasis = buscarSitio(esc, rng, () => true);
      if (oasis) { crearElemento(esc, 'lago', oasis.x, oasis.z, { radio: 35, color: '#2b8a8f' }); crearElemento(esc, 'bosque', oasis.x, oasis.z, { radio: 60, especie: 'palmera_datilera', densidad: 2 }); }
      for (let k = 0; k < 12; k++) { const s = buscarSitio(esc, rng, () => true); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(30, 80), especie: 'cactus', densidad: 0.6, rocas: 0.4 }); }
    } });

  registrarPlantilla({ id: 'volcan', nombre: 'Volcán', icono: '🌋', desc: 'Isla volcánica con cráter, ceniza y roca.', tam: 2048, bioma: 'volcanico',
    aplicar(esc) {
      esc.terreno.agua = { activa: true, nivel: 3, color: null };
      generarTerreno(esc, { tipo: 'crater', escala: 300, altura: 260, octavas: 5 });
    } });

  // Relieve llamativo: cañones, acantilados, desfiladeros, mesas y tepuis. Piden detalle alto (513², resMin) para que
  // las paredes queden verticales: con menos puntos serían laderas. El diálogo «Nuevo» lo propone al elegirlas.
  // Áreas de riscos en las laderas altas y empinadas (los peñascos 3D eligen dentro los sitios más empinados)
  function ponerRiscosEnCumbres(esc, rng, n, radio, altoMin, altoMax) {
    const r = rangoAlturas(esc), corte = r.min + (r.max - r.min) * 0.5;
    const puestos = [];
    for (let k = 0; k < n; k++) {
      const s = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > corte && sobreAgua(esc, x, z, 3)
        && puestos.every(p => Math.hypot(p.x - x, p.z - z) > radio * 1.5), 400);
      if (!s) continue;
      puestos.push(s);
      crearElemento(esc, 'riscos', s.x, s.z, { radio, cantidad: Math.round(radio / 12), altoMin, altoMax, piedra: 'auto', pendiente: true, semilla: rng.int(1, 99999) });
    }
  }
  function bosquesDonde(esc, rng, n, filtro, props) {
    for (let k = 0; k < n; k++) { const s = buscarSitio(esc, rng, filtro, 300); if (s) crearElemento(esc, 'bosque', s.x, s.z, props(rng)); }
  }
  function llano(esc, x, z, r) {
    const h0 = alturaEn(esc, x, z);
    return [[r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => Math.abs(alturaEn(esc, x + a, z + b) - h0) < r * 0.25);
  }
  registrarPlantilla({ id: 'gran_canon', nombre: 'Gran Cañón', icono: '🏜', resMin: 513, tam: 2048, bioma: 'desierto',
    desc: 'Altiplano desértico cortado por cañones de paredes en escalones, con agujas de roca en el fondo.',
    aplicar(esc, rng) {
      esc.terreno.cotaNieve = 100000;   // las cimas son del mismo suelo que el llano (no roca ni nieve)
      generarTerreno(esc, { tipo: 'canones', escala: 650, altura: 120, octavas: 5 });
      const r = rangoAlturas(esc);
      bosquesDonde(esc, rng, 10, (x, z) => alturaEn(esc, x, z) > r.max - 30 && llano(esc, x, z, 20), g => ({ radio: g.int(30, 70), especie: 'cactus', densidad: 0.5, rocas: 0.5 }));
      bosquesDonde(esc, rng, 6, (x, z) => alturaEn(esc, x, z) < r.min + 15 && llano(esc, x, z, 10), g => ({ radio: g.int(15, 30), especie: 'palmera_datilera', densidad: 1.2 }));
      const v = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > r.max - 25 && llano(esc, x, z, 15), 400);
      if (v) crearElemento(esc, 'camara', v.x, v.z, {});
    } });
  registrarPlantilla({ id: 'costa_acantilados', nombre: 'Costa de acantilados', icono: '🌊', resMin: 513, tam: 2048, bioma: 'templado',
    desc: 'Tierra que cae en vertical al mar, calas al pie de las paredes y farallones de roca en el agua.',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 0, color: null };
      generarTerreno(esc, { tipo: 'acantilados', escala: 520, altura: 70, octavas: 5 });
      bosquesDonde(esc, rng, 14, (x, z) => alturaEn(esc, x, z) > 30 && llano(esc, x, z, 25), g => ({ radio: g.int(40, 110), especie: g.pick(['pino_pinonero', 'pinsapo']), densidad: g.range(1.2, 3) }));
      const v = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 25 && [[30, 0], [-30, 0], [0, 30], [0, -30]].some(([a, b]) => alturaEn(esc, x + a, z + b) < 0); }, 2000);
      if (v) crearElemento(esc, 'camara', v.x, v.z, {});
    } });
  registrarPlantilla({ id: 'desfiladeros', nombre: 'Desfiladeros', icono: '⛰', resMin: 513, tam: 2048, bioma: 'templado',
    desc: 'Montañas con crestas cortadas por gargantas estrechas y profundas de paredes verticales.',
    aplicar(esc, rng) {
      esc.terreno.rocaPared = 'mezcla';
      generarTerreno(esc, { tipo: 'desfiladero', escala: 700, altura: 240, octavas: 6, riscos: 0.7 });
      ponerRiscosEnCumbres(esc, rng, 8, 90, 6, 26);
      const r = rangoAlturas(esc);
      bosquesDonde(esc, rng, 16, (x, z) => alturaEn(esc, x, z) < r.min + (r.max - r.min) * 0.45 && llano(esc, x, z, 20), g => ({ radio: g.int(40, 120), especie: g.pick(['pinsapo', 'liquidambar']), densidad: g.range(1.5, 3.5) }));
    } });
  registrarPlantilla({ id: 'valle_mesas', nombre: 'Valle de las mesas', icono: '🗿', resMin: 513, tam: 2048, bioma: 'desierto',
    desc: 'Llanura roja con mesas de paredes verticales en terrazas y agujas de roca sueltas.',
    aplicar(esc, rng) {
      esc.terreno.cotaNieve = 100000;   // las cimas son del mismo suelo que el llano (no roca ni nieve)
      generarTerreno(esc, { tipo: 'mesas', escala: 600, altura: 70, octavas: 5 });
      bosquesDonde(esc, rng, 12, (x, z) => alturaEn(esc, x, z) < 12 && llano(esc, x, z, 15), g => ({ radio: g.int(30, 80), especie: 'cactus', densidad: 0.5, rocas: 0.6 }));
    } });
  registrarPlantilla({ id: 'tepuis', nombre: 'Tepuis', icono: '🗻', resMin: 513, tam: 4096, bioma: 'tropical',
    desc: 'Selva con mesetas gigantes de paredes verticales de cientos de metros.',
    aplicar(esc, rng) {
      esc.terreno.cotaNieve = 100000;   // las cimas son del mismo suelo que el llano (no roca ni nieve)
      generarTerreno(esc, { tipo: 'tepuis', escala: 1200, altura: 320, octavas: 5 });
      bosquesDonde(esc, rng, 24, (x, z) => alturaEn(esc, x, z) < 40 && llano(esc, x, z, 25), g => ({ radio: g.int(60, 160), especie: 'palmera_datilera', densidad: g.range(1.5, 3.5) }));
    } });

  // Crea un escenario a partir de una plantilla
  function crear(opts) {
    opts = opts || {};
    const pl = PLANTILLAS[opts.plantilla || 'vacio'] || PLANTILLAS.vacio;
    const semilla = opts.semilla || Math.floor(Math.random() * 99999) + 1;
    // pl.fijo: tamaño y detalle que la plantilla necesita sí o sí (el nivel de plataformas: sus saltos se miden en la rejilla)
    if (pl.fijo) opts = Object.assign({}, opts, pl.fijo);
    const res = opts.res || pl.resMin;   // pl.resMin: detalle que la plantilla pide si no se elige otro
    const esc = crearVacio(Object.assign({}, opts, { res, semilla, tam: opts.tam || pl.tam || 1024, bioma: opts.bioma || pl.bioma || 'templado', plantilla: pl.id }));
    esc.terreno.gen.semilla = semilla;
    pl.aplicar(esc, crearAzar(semilla * 31 + 7), opts);
    if (opts.nombre) esc.nombre = opts.nombre; else esc.nombre = pl.disenado ? pl.nombre : pl.nombre + ' ' + semilla; // los diseñados no dependen de la semilla
    return esc;
  }

  // ---------------------------------------------------------------------------
  // 9. Guardado: a objeto JSON y de vuelta
  // ---------------------------------------------------------------------------
  function serializar(esc, opts) {
    opts = opts || {};
    const o = Object.assign({}, esc);
    o.terreno = Object.assign({}, esc.terreno, { alturas: f32ABase64(esc.terreno.alturas), materiales: bytesABase64(esc.terreno.materiales),
      vegetacion: esc.terreno.vegetacion ? bytesABase64(esc.terreno.vegetacion) : undefined });
    o.caminos = copiaProfunda(esc.caminos);
    o.elementos = copiaProfunda(esc.elementos);
    o.glbs = {};
    for (const [k, v] of Object.entries(esc.glbs || {})) {
      o.glbs[k] = { nombre: v.nombre, tam: v.tam || 0 };
      if (opts.modelos && opts.modelos[k]) o.glbs[k].bytes = opts.modelos[k];
    }
    o.actualizado = new Date().toISOString();
    return o;
  }

  function deserializar(o) {
    if (typeof o === 'string') o = JSON.parse(o);
    if (!o || o.format !== FORMATO) throw new Error('No es un archivo de escenario (format = "' + FORMATO + '")');
    if ((o.version | 0) > VERSION) throw new Error('El escenario es de una versión más nueva (' + o.version + ')');
    const esc = crearVacio({ tam: o.terreno.tam, res: o.terreno.res, id: o.id });
    Object.assign(esc, copiaProfunda(Object.assign({}, o, { terreno: undefined, glbs: undefined })));
    const t = o.terreno;
    Object.assign(esc.terreno, copiaProfunda(Object.assign({}, t, { alturas: undefined, materiales: undefined, vegetacion: undefined })));
    const n = t.res * t.res;
    esc.terreno.alturas = typeof t.alturas === 'string' ? base64AF32(t.alturas) : new Float32Array(t.alturas || n);
    esc.terreno.materiales = typeof t.materiales === 'string' ? base64ABytes(t.materiales) : new Uint8Array(t.materiales || n);
    esc.terreno.vegetacion = typeof t.vegetacion === 'string' ? base64ABytes(t.vegetacion) : new Uint8Array(n);
    if (esc.terreno.alturas.length !== n || esc.terreno.materiales.length !== n || esc.terreno.vegetacion.length !== n) throw new Error('El terreno no tiene el tamaño esperado');
    esc.terreno.agua = Object.assign({ activa: false, nivel: 0, color: null }, t.agua || {});
    esc.ambiente = Object.assign(crearVacio().ambiente, o.ambiente || {});
    esc.ambiente.fotorrealismo = normalizarFotorrealismo(o.ambiente && o.ambiente.fotorrealismo);
    esc.enlaces = Object.assign({ rpgBase: RPG_BASE }, o.enlaces || {});
    esc.caminos = (o.caminos || []).map(c => Object.assign({ tramos: [], barreras: [] }, c)); esc.elementos = o.elementos || [];
    esc.glbs = {};
    const modelos = {};
    for (const [k, v] of Object.entries(o.glbs || {})) { esc.glbs[k] = { nombre: v.nombre, tam: v.tam || 0 }; if (v.bytes) modelos[k] = v.bytes; }
    // nextId seguro aunque el archivo venga editado a mano
    let max = esc.nextId | 0;
    for (const e of esc.elementos.concat(esc.caminos)) { const m = /_(\d+)$/.exec(e.id || ''); if (m) max = Math.max(max, +m[1] + 1); }
    esc.nextId = max;
    return { escenario: esc, modelos };
  }

  // Cambia la resolución o el tamaño del terreno remuestreando alturas y materiales
  function remuestrear(esc, res, tam) {
    const t = esc.terreno;
    tam = tam || t.tam; res = res || t.res;
    const viejo = { terreno: { tam: t.tam, res: t.res, alturas: t.alturas, materiales: t.materiales } };
    const nh = new Float32Array(res * res), nm = new Uint8Array(res * res), nv = new Uint8Array(res * res);
    const vv = t.vegetacion || new Uint8Array(t.res * t.res);
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const x = -tam / 2 + i * tam / (res - 1), z = -tam / 2 + j * tam / (res - 1);
      if (dentro(viejo, x, z)) {
        nh[j * res + i] = alturaEn(viejo, x, z);
        const g = aRejilla(viejo, x, z);
        nm[j * res + i] = t.materiales[Math.round(g.gj) * t.res + Math.round(g.gi)];
        nv[j * res + i] = vv[Math.round(g.gj) * t.res + Math.round(g.gi)];
      } else nh[j * res + i] = alturaEn(viejo, x, z);
    }
    t.tam = tam; t.res = res; t.alturas = nh; t.materiales = nm; t.vegetacion = nv;
    return esc;
  }

  const CLIMAS = [
    ['despejado', 'Despejado'],
    ['lluvia', 'Lluvia'],
    ['tormenta', 'Tormenta eléctrica'],
    ['nieve', 'Nieve'],
    ['polvo', 'Polvo / arena'],
    ['ceniza', 'Ceniza volcánica'],
    ['luciernagas', 'Polen / luciérnagas']
  ];

  const API = {
    FORMATO, VERSION, RPG_BASE, CLIMAS, nivelPlataformas, decorarMundo, comprobarNivelPlataformas, estadoPeligro, comprobarPeligros, CLASES_PELIGRO, saltosPlataformas, rutaJuegoPlataformas, saltoCabe, requiereSalto, HABILIDADES, HABILIDADES_MUNDO, SALTO, BIOMAS_PLATAFORMAS, PALETAS_PLATAFORMAS, MATERIALES, MATERIAL_PIEDRA, ROCAS_PARED, piedraPared, riscosEnLaderas, perfilEscalones, BIOMAS, TIPOS, GRUPOS, PLANTILLAS, TIPOS_TERRENO, TIPOS_CAMINO, ESPECIES, ESTILOS_PUEBLO, ARBOLES_GLB, MEZCLA_BIOMA, registrarArbolGlb,
    mulberry32, crearAzar, crearRuido, hashTexto, clamp, lerp,
    registrarTipo, registrarPlantilla, leerRuta, escribirRuta, cfgPuebloPorDefecto, radioPueblo,
    crearVacio, crear, generarTerreno, paso, idx, xDe, aRejilla, dentro, alturaEn, sueloEn, pendienteIdx, rangoAlturas, rangoCache, olvidarRango,
    materialAuto, materialEn, esculpir, pintar, allanarArea, caida,
    PRADERA, VEG_NADA, codVegetacion, decodVegetacion, vegetacionEn, pintarVegetacion,
    TIPOS_BARRERA, LADOS, largoCamino, enTramo, superficieEn, proyectarEnCamino, caminoEn,
    crearCamino, muestrearCamino, rasante, ajustarTerrenoACamino, materialCamino, distanciaACamino,
    dentroTerrenoPueblo, atravesarPueblo,
    PUENTES, excavarLago, crucesCaminoRio, ajustarPuenteACamino, ponerPuentes, puentesDeCamino, terraplenesPuentes, puntoEnD, aguaEn, alturaCalzadaEn,
    esRio, profundidadRio, nivelesRio, mitadTerrenoPueblo, puntoSalidaPueblo, anguloLocalPueblo, conectarCaminosPueblo,
    crearElemento, buscarElemento, buscarCamino, quitar, duplicarElemento, radioElemento, prepararPueblo, copiaProfunda,
    FOTORREALISMO_DEFECTO, normalizarFotorrealismo,
    serializar, deserializar, remuestrear, bytesABase64, base64ABytes
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else raiz.Escenario = API;
})(typeof window !== 'undefined' ? window : globalThis);
