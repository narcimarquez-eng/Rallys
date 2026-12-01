// Circuitos de Rallys con agua: dunas con uadis y oasis, islas separadas por canales que se cruzan vadeando, y el
// delta de un río con brazos y marismas. Y el modo aleatorio: cada tema con una semilla da un circuito nuevo.
//
// Se hacen con el constructor de circuitos de Mundos- (js/rally-disenado.js: construirCircuito), que ya sabe trazar
// una vuelta con curvas de transición, modelar el relieve, excavar los ríos y bajar la carretera a los vados (30 cm de
// agua, con rampas suaves). Aquí solo se «diseña» cada circuito a partir de la semilla: el trazado (un polígono
// estrellado con curvas de radios variados, alguna horquilla y algún entrante), los ríos que lo cruzan (casi siempre
// por vados), los lagos (lejos de la carretera, para que no la inunden), el relieve del tema, los tramos de superficie,
// los saltos, los bosques y, a veces, un pueblo.
//
// Las plantillas son «rallys_<tema>» y la semilla elige el circuito: la misma semilla da siempre el mismo (también en
// las carreras en grupo, que pasan la plantilla y la semilla). Se llama con el núcleo de Mundos- ya ampliado con
// rally-disenado.js (window.Escenario en el navegador; el require de Node en las pruebas).
import { Pista } from './pista.js';
import { formaPresa } from './presa-forma.js';

// Agua más honda que esto en la carretera: el circuito se descarta (a 0,85 m el coche se ahoga)
const AGUA_MAX = 0.45;

export function registrarCircuitosRallys(E) {
  if (!E || !E.construirCircuito || E.TEMAS_RALLYS) return E;

  const TEMAS = {
    dunas: { nombre: 'Dunas', icono: '🐪', bioma: 'desierto', desc: 'Dunas con saltos, uadis que se cruzan vadeando y oasis con palmeras.' },
    isla: { nombre: 'Islas', icono: '🏝', bioma: 'tropical', desc: 'Islas tropicales separadas por canales de agua que se cruzan por vados, con playas y lagunas.' },
    delta: { nombre: 'Delta', icono: '🦩', bioma: 'templado', desc: 'El delta de un río junto al mar: brazos que se vadean, marismas, barro y arrozales.' },
    colinas: { nombre: 'Colinas', icono: '⛰', bioma: 'templado', desc: 'Colinas con arroyos, bosques, lagos y algún pueblo.' },
    presa: { nombre: 'Embalse', icono: '🏞', bioma: 'templado', desc: 'Monte con un embalse: la pista cruza el valle por encima de la presa de hormigón, con el agua a un lado y el salto al otro.' }
  };

  // ---- ayudas ----
  function azar(semilla) { const r = E.mulberry32(semilla >>> 0); return { f: r, entre: (a, b) => a + (b - a) * r(), ent: (a, b) => Math.floor(a + (b - a + 1) * r()), uno: l => l[Math.floor(r() * l.length)], si: p => r() < p }; }
  const dentro = (p, m) => ({ x: Math.max(-m, Math.min(m, p.x)), z: Math.max(-m, Math.min(m, p.z)) });
  function distPolilinea(pts, x, z) {
    let best = Infinity;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length], vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / L2));
      best = Math.min(best, Math.hypot(x - a.x - vx * u, z - a.z - vz * u));
    }
    return best;
  }

  // Trazado: polígono estrellado alrededor del centro (así nunca se cruza consigo mismo), con radios de curva variados
  function trazado(R, A) {
    const n = A.vertices ? R.ent(A.vertices[0], A.vertices[1]) : R.ent(9, 13), vert = [], R0 = R.entre(440, 560) * A.escala, gir0 = R.entre(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = gir0 + (i + R.entre(-0.28, 0.28)) / n * Math.PI * 2;
      let rr = R0 * R.entre(0.72, 1.12);
      if (R.si(0.22)) rr *= 0.62; // un entrante: curvas enlazadas hacia dentro
      const r = A.radioMax ? R.entre(35, A.radioMax) : R.si(0.16) ? R.entre(20, 28) : R.si(0.4) ? R.entre(40, 70) : R.entre(80, 160);
      vert.push({ x: Math.round(Math.cos(a) * rr * 1.12), z: Math.round(Math.sin(a) * rr * 0.9), r: Math.round(r) });
    }
    return vert;
  }
  // Un río que atraviesa el mapa por una línea con meandros (cruza la vuelta normalmente dos veces)
  function rio(R, m, ancho, ofsMax, alcance) {
    const ang = R.entre(0, Math.PI), dx = Math.cos(ang), dz = Math.sin(ang), ofs = R.entre(-ofsMax, ofsMax);
    const amp = R.entre(30, 80), fase = R.entre(0, 6), puntos = [];
    const L = (alcance || 1.25) * m;
    for (let s = -L; s <= L + 1; s += L / 6) {
      const w = Math.sin(s / 170 + fase) * amp;
      puntos.push(dentro({ x: Math.round(dx * s - dz * (ofs + w)), z: Math.round(dz * s + dx * (ofs + w)) }, m - 8));
    }
    return { puntos, ancho, dx, dz, ofs };
  }

  // El diseño de un circuito del tema con esa semilla (el formato de construirCircuito)
  function disenar(tema, semilla) {
    const T = TEMAS[tema] || TEMAS.colinas;
    const R = azar(E.hashTexto(tema) ^ Math.imul(semilla >>> 0, 2654435761));
    const tam = 1536, m = tam / 2;
    // (la presa necesita una recta larga: menos vértices y curvas más cerradas)
    const A = tema === 'presa' ? { escala: 1, vertices: [6, 8], radioMax: 90 } : { escala: tema === 'isla' ? 0.92 : 1 };
    const vertices = trazado(R, A);
    const ruta = E.trazarRuta({ vertices, transicion: 20 });
    const vuelta = ruta.puntos;
    const lejos = (x, z, d) => distPolilinea(vuelta, x, z) > d;
    const sitio = (d, margen) => { for (let k = 0; k < 80; k++) { const x = R.entre(-m + margen, m - margen), z = R.entre(-m + margen, m - margen); if (lejos(x, z, d)) return { x: Math.round(x), z: Math.round(z) }; } return null; };
    const D = {
      id: 'rallys_' + tema, nombre: T.nombre, tam, res: 513, bioma: T.bioma, cotaNieve: 9999, semilla: 1 + (semilla % 9973),
      ruta: { transicion: 20, vertices },
      ambiente: { hora: R.uno([10, 11.5, 13, 15.5, 16.8]), niebla: R.entre(0.15, 0.3), nubes: R.entre(0.15, 0.45) },
      controles: [0.16, 0.34, 0.52, 0.7, 0.87],
      barreras: { cerrada: 'neumaticos', rapida: 'balas_paja', caida: 'guardarrail', salida: 'neumaticos', publi: 'valla_publi' },
      publico: [R.entre(0.05, 0.12), R.entre(0.45, 0.6)],
      rasante: [], tramos: [], rios: [], lagos: [], bosques: [], pueblos: [], rocas: []
    };
    // saltos y cambios de rasante
    for (let k = 0, n = R.ent(1, 3); k < n; k++) D.rasante.push({ en: R.entre(0.05, 0.95), alto: R.entre(1.4, 2.6), largo: R.entre(26, 44) });
    const tramos = (tipos, n) => { const cortes = []; for (let k = 0; k < n; k++) cortes.push(R.entre(0.05, 0.95)); cortes.sort();
      for (let k = 0; k + 1 < cortes.length; k += 2) D.tramos.push({ desde: cortes[k], hasta: Math.min(cortes[k + 1], cortes[k] + 0.3), tipo: R.uno(tipos) }); };
    const cruces = (puente) => { const l = []; for (let k = 0; k < 6; k++) l.push(puente && R.si(0.25) ? puente : 'vado'); return l; };
    const lagos = (n, rMin, rMax, nombre) => { for (let k = 0; k < n; k++) { const r = R.entre(rMin, rMax), s = sitio(r * 1.45 + 45, r + 30); if (s) D.lagos.push({ x: s.x, z: s.z, radio: Math.round(r), nombre, forma: R.ent(1, 30) }); } };
    const bosques = (n, especies, rMin, rMax, dens) => { for (let k = 0; k < n; k++) { const r = R.entre(rMin, rMax), s = sitio(16, 40); if (s) D.bosques.push({ x: s.x, z: s.z, radio: Math.round(r), especie: R.uno(especies), densidad: dens, holgura: 6, rocas: 0.15 }); } };

    if (tema === 'dunas') {
      D.desc = 'Dunas con saltos, uadis con agua que se cruzan vadeando y un oasis con palmeras.';
      D.hierbaAuto = 0.1;
      // Rizado de arena de fondo (el erg de verdad, los cordones de dunas, se añade al final) y una rasante suavizada:
      // la pista ondula y, a los lados, la arena sube por encima del coche
      D.relieve = { base: { tipo: 'dunas', escala: R.entre(150, 230), altura: R.entre(6, 10) * 1.4, octavas: 4 }, formas: [] };
      D.camino = { tipo: 'arena', ancho: 11, suavizado: 50, margen: 16 };
      tramos(['tierra', 'grava', 'tierra'], 4);
      for (let k = 0, n = R.ent(1, 2); k < n; k++) {
        const r = rio(R, m, R.entre(8, 12), 220);
        D.relieve.formas.push({ tipo: 'vaguada', puntos: r.puntos, ancho: 70, hondo: 4 });
        D.rios.push({ nombre: k ? 'Uadi del Este' : 'Uadi Ziz', ancho: r.ancho, puntos: r.puntos, cruces: cruces(null) });
      }
      for (let k = 0; k < 2; k++) D.rasante.push({ en: R.entre(0.05, 0.95), alto: R.entre(2, 2.8), largo: R.entre(34, 46) }); // las dunas: saltos
      lagos(R.ent(1, 2), 40, 70, 'Oasis');
      for (const l of D.lagos) D.bosques.push({ x: l.x, z: l.z, radio: Math.round(l.radio * 1.6), especie: 'palmera_datilera', densidad: 5, holgura: 6, rocas: 0 });
      bosques(3, ['cactus', 'seco'], 90, 150, 1.2);
      D.barreras.rapida = 'neumaticos'; D.barreras.caida = 'muro';
      if (R.si(0.6)) D.pueblos.push({ en: R.entre(0.3, 0.8), nombre: 'Ksar ' + R.uno(['Erg', 'Tafilalt', 'Merzouga', 'Rissani']), size: 2, style: 'desert', casas: 'original', trazado: 'variado', acceso: 'tierra', arboles: 15, semilla: R.ent(1, 99999) });
      // El erg (con su propio azar, para que el resto del circuito de cada semilla —trazado, uadis, oasis, ksar— no
      // cambie): cordones de dunas, crestas largas y onduladas de 8–18 m, en paralelo y perpendiculares al viento, que
      // se cortan donde pasa la pista (corre por los pasillos entre dunas y las cruza por collados); y unas megadunas de
      // 20–36 m lejos de ella. El agua (uadis, oasis) se excava después.
      const RD = azar(E.hashTexto('erg') ^ Math.imul(semilla >>> 0, 2654435761));
      const viento = RD.entre(0, Math.PI), vx = Math.cos(viento), vz = Math.sin(viento), sep = RD.entre(95, 130);
      // ni sobre la pista, ni en los oasis, ni en el lecho de los uadis (el agua no sube: cortaría cada duna con un valle
      // ancho, que además es lento de excavar)
      const cerca = (pts, x, z, d) => { for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k + 1], vx = b.x - a.x, vz = b.z - a.z,
        u = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1))); if (Math.hypot(x - a.x - vx * u, z - a.z - vz * u) < d) return true; } return false; };
      const libre = (x, z) => lejos(x, z, 34) && !D.lagos.some(l => Math.hypot(l.x - x, l.z - z) < l.radio + 40) && !D.rios.some(r => cerca(r.puntos, x, z, 75));
      for (let o = -m * 1.4 + RD.entre(0, sep); o < m * 1.4; o += sep * RD.entre(0.85, 1.15)) {
        const fase = RD.entre(0, 6), onda = RD.entre(140, 260), amp = RD.entre(15, 35);
        let tramo = [];
        // cada trozo de cordón, como una cadena de lomas alargadas que se solapan (una «cresta» por trozo, con su campo de
        // distancias, haría el terreno diez veces más lento de generar); el solape deja la cresta un poco ondulada
        const cerrar = () => {
          if (tramo.length >= 3) {
            const alto = RD.entre(8, 18), ancho = RD.entre(34, 48);
            for (let k = 0; k + 1 < tramo.length; k++) {
              const a = tramo[k], b = tramo[k + 1], L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
              D.relieve.formas.push({ tipo: 'colina', x: Math.round((a.x + b.x) / 2), z: Math.round((a.z + b.z) / 2), rx: 55, rz: Math.round(ancho),
                giro: Math.round(Math.atan2(-(b.z - a.z) / L, (b.x - a.x) / L) * 180 / Math.PI), alto: Math.round(alto * RD.entre(0.8, 1.05) * 10) / 10 });
            }
          }
          tramo = [];
        };
        for (let s2 = -m * 1.4; s2 <= m * 1.4; s2 += 55) { // a lo largo del cordón (perpendicular al viento)
          const w = o + Math.sin(s2 / onda * Math.PI * 2 + fase) * amp;
          const x = Math.round(-vz * s2 + vx * w), z = Math.round(vx * s2 + vz * w);
          if (Math.abs(x) > m + 40 || Math.abs(z) > m + 40) { cerrar(); continue; }
          if (!libre(x, z)) { cerrar(); continue; }
          tramo.push({ x, z });
          if (tramo.length > 4 && RD.si(0.2)) cerrar(); // cordones a trozos: dunas de distinto alto
        }
        cerrar();
      }
      for (let k = 0, n = RD.ent(3, 5); k < n; k++) {
        const rx = RD.entre(180, 280), rz = rx * RD.entre(0.4, 0.6);
        for (let t = 0; t < 80; t++) {
          const x = RD.entre(-m + 80, m - 80), z = RD.entre(-m + 80, m - 80);
          if (!lejos(x, z, rx * 0.75 + 30) || !libre(x, z) || D.rios.some(r => cerca(r.puntos, x, z, rx * 0.8 + 40))) continue;
          D.relieve.formas.push({ tipo: 'colina', x: Math.round(x), z: Math.round(z), rx: Math.round(rx), rz: Math.round(rz), giro: Math.round(viento * 180 / Math.PI + 90), alto: Math.round(RD.entre(20, 36)) });
          break;
        }
      }
    } else if (tema === 'isla') {
      D.desc = 'Islas tropicales: la carretera salta de una a otra vadeando los canales de agua, entre playas, palmeras y lagunas.';
      D.agua = { activa: true, nivel: 0, color: '#1c9cb4' }; D.bordes = 'infinito';
      D.relieve = { base: { tipo: 'colinas', escala: 240, altura: 8, octavas: 5, base: -7 }, minimo: 1.6, formas: [
        { tipo: 'meseta', x: 0, z: 0, rx: 760, rz: 640, radio: 680, alto: 13, borde: 170 },
        { tipo: 'colina', x: R.entre(-200, 200), z: R.entre(-150, 150), radio: R.entre(160, 260), alto: R.entre(14, 26) }
      ] };
      D.camino = { tipo: 'tierra', ancho: 10, suavizado: 36, margen: 14 };
      tramos(['arena', 'grava', 'arena'], 4);
      // los canales: brazos de mar anchos y poco hondos que parten la isla en varias
      for (let k = 0; k < 2; k++) {
        const r = rio(R, m, R.entre(10, 13), 200, 0.85);
        // el canal ya viene cavado casi hasta el nivel del mar (si no, el agua, que solo baja, tendría que excavar la isla)
        D.relieve.formas.push({ tipo: 'vaguada', puntos: r.puntos, ancho: 85, hondo: 13 });
        D.rios.push({ nombre: 'Canal ' + (k + 1), ancho: r.ancho, profundidad: 1.1, puntos: r.puntos, cruces: cruces(null) });
      }
      lagos(R.ent(1, 2), 35, 60, 'Laguna');
      bosques(5, ['palmera_datilera', 'mixto', 'palmera_datilera'], 70, 140, 4);
      D.barreras.caida = 'neumaticos'; D.barreras.rapida = 'balas_paja';
      D.arcenes = 5; // arena en los arcenes
    } else if (tema === 'delta') {
      D.desc = 'El delta de un río junto al mar: brazos de agua que se vadean, marismas, barro y arrozales.';
      D.agua = { activa: true, nivel: 0, color: '#3a7f8c' }; D.bordes = 'infinito';
      const haciaMar = R.entre(0, 360);
      D.relieve = { base: { tipo: 'colinas', escala: 300, altura: 3, octavas: 4, base: 2.5 }, minimo: 1.2, formas: [
        { tipo: 'inclinar', hacia: haciaMar, pendiente: 0.006 }
      ] };
      D.camino = { tipo: 'tierra', ancho: 10, suavizado: 40, margen: 16 };
      tramos(['barro', 'grava', 'barro', 'tierra'], 6);
      // los brazos del río, más o menos paralelos, hacia el mar
      const base = rio(R, m, 12, 0);
      for (let k = 0, n = R.ent(3, 4); k < n; k++) {
        const ofs = (k - (n - 1) / 2) * R.entre(170, 230), puntos = base.puntos.map((p, i) => dentro({ x: Math.round(p.x - base.dz * ofs + Math.sin(i * 1.7 + k) * 25), z: Math.round(p.z + base.dx * ofs + Math.cos(i * 1.3 + k) * 25) }, m - 8));
        D.rios.push({ nombre: 'Brazo ' + ['Mayor', 'del Norte', 'Viejo', 'de la Marisma'][k], ancho: Math.round(R.entre(9, 15)), profundidad: 0.9, puntos, cruces: cruces('madera') });
      }
      lagos(R.ent(2, 3), 35, 65, 'Marisma');
      bosques(4, ['mixto', 'liquidambar', 'roble'], 60, 120, 4);
      D.suelos = []; // arrozales y marismas: barro alrededor
      for (let k = 0; k < 4; k++) { const s = sitio(30, 60); if (s) D.suelos.push({ x: s.x, z: s.z, radio: Math.round(R.entre(60, 120)), material: 8 }); }
      if (R.si(0.7)) D.pueblos.push({ en: R.entre(0.25, 0.85), nombre: R.uno(['Deltebre', 'La Marisma', 'Sant Jaume', 'Las Salinas']), size: 2, style: 'european', casas: 'glb', trazado: 'variado', acceso: 'tierra', arboles: 30, semilla: R.ent(1, 99999) });
    } else if (tema === 'presa') {
      D.desc = 'Monte con un embalse: la pista cruza el valle por la coronación de una presa de hormigón, con el embalse a un lado y, al otro, el salto de agua del aliviadero y el río al fondo de la garganta.';
      D.relieve = { base: { tipo: 'colinas', escala: R.entre(260, 340), altura: R.entre(14, 22), octavas: 5 }, formas: [] };
      D.camino = { tipo: R.uno(['grava', 'tierra']), ancho: 10, suavizado: 40, margen: 16 };
      tramos(['asfalto', 'tierra', 'grava'], 4);
      D.presa = { Dm: Math.round(R.entre(28, 38)), S: Math.round(R.entre(150, 190)), bajada: R.entre(1.5, 3.2) };
      bosques(7, ['pino_pinonero', 'pinsapo', 'mixto', 'roble'], 70, 150, 5);
      D.ambiente.hora = R.uno([10, 12, 16.5, 17.4]);
    } else { // colinas
      D.desc = 'Colinas con arroyos que se cruzan por vados y puentes, lagos y bosques.';
      D.relieve = { base: { tipo: 'colinas', escala: R.entre(220, 320), altura: R.entre(10, 22), octavas: 5 }, formas: [] };
      D.camino = { tipo: R.uno(['grava', 'tierra', 'grava']), ancho: 10, suavizado: 40, margen: 16 };
      tramos(['asfalto', 'tierra', 'barro', 'grava'], 4);
      for (let k = 0, n = R.ent(1, 2); k < n; k++) {
        const r = rio(R, m, R.entre(6, 10), 250);
        D.relieve.formas.push({ tipo: 'vaguada', puntos: r.puntos, ancho: 80, hondo: 6 });
        D.rios.push({ nombre: k ? 'Arroyo Chico' : 'Río ' + R.uno(['Tajuña', 'Alberche', 'Jalón', 'Cinca']), ancho: r.ancho, puntos: r.puntos, cruces: cruces(R.uno(['romano', 'madera'])) });
      }
      lagos(R.ent(0, 2), 40, 80, 'Lago');
      bosques(6, ['mixto', 'pino_pinonero', 'pinsapo', 'roble'], 70, 150, 5);
      if (R.si(0.6)) D.pueblos.push({ en: R.entre(0.2, 0.85), nombre: R.uno(['Villanueva', 'Torrealta', 'Valdepinos', 'Fuenteseca']), size: 2, style: 'european', casas: 'glb', trazado: 'variado', acceso: 'tierra', arboles: 30, semilla: R.ent(1, 99999) });
    }
    return D;
  }

  // Plantillas «rallys_<tema>»: la semilla del escenario elige el circuito. Si un diseño no cierra bien (raro), se
  // prueba con la semilla siguiente (también es determinista).
  const DISENOS = {};
  for (const tema of Object.keys(TEMAS)) {
    const T = TEMAS[tema];
    E.registrarPlantilla({ id: 'rallys_' + tema, nombre: 'Rally ' + T.nombre + ' (al azar)', icono: T.icono, desc: T.desc, tam: 1536, bioma: T.bioma, disenado: true,
      aplicar(esc, rng) {
        let s = esc.semilla >>> 0, ultimo = null;
        for (let intento = 0; intento < 8; intento++, s = (s + 7919) >>> 0) {
          try {
            const D = disenar(tema, s);
            if (esc.terreno.res !== D.res) { esc.terreno.res = D.res; const n = D.res * D.res; esc.terreno.alturas = new Float32Array(n); esc.terreno.materiales = new Uint8Array(n); esc.terreno.vegetacion = new Uint8Array(n); }
            esc.elementos.length = 0; esc.caminos.length = 0;
            const r = E.construirCircuito(esc, D, rng);
            esc.presas = [];
            if (D.presa && !ponerPresa(esc, D)) { ultimo = new Error('No cabe la presa'); continue; }
            // ¿se puede correr? el agua de los vados, hasta media rueda; si no, la semilla siguiente
            const pi = new Pista(E, esc), p = pi.caminos.find(x => x.cerrado);
            let agua = 0, pasos = 0, dentro = false;
            const mojado = [];
            for (const pr of esc.presas) { const q = pi.proyectar(p, pr.cx, pr.cz, 30); if (q) for (let d = q.d - pr.S / 2 - 60; d <= q.d + pr.S / 2 + 60; d += 10) mojado.push(((d % p.total) + p.total) % p.total); } // (ni la salida en la presa)
            for (let d = 0; p && d < p.total; d += 3) { const q = pi.puntoEn(p, d), a = pi.consultar(q.x, q.z).agua; agua = Math.max(agua, a); if (a > 0.05 && !dentro) pasos++; dentro = a > 0.05; if (a > 0.03) mojado.push(d); }
            if (!p || agua > AGUA_MAX) { ultimo = new Error(`Agua de ${agua.toFixed(2)} m en la carretera`); continue; }
            if (!salidaEnSeco(esc, pi, p, mojado)) { ultimo = new Error('No hay sitio seco para la salida'); continue; }
            DISENOS[esc.id] = { tema, semilla: s, largo: r.largo, avisos: r.avisos, agua, pasos };
            esc.descripcion = D.desc;
            return;
          } catch (e) { ultimo = e; }
        }
        throw ultimo;
      } });
  }

  // La presa: en el tramo más recto de la vuelta (que lo sea en ±S/2 + 60 m), con el embalse hacia dentro del mapa
  // y el río hacia fuera; el valle no puede tocar el resto de la pista ni los bosques. Se excava el terreno, la
  // coronación queda plana (la carretera encima, en asfalto y con pretiles de hormigón) y se guarda en esc.presas.
  function ponerPresa(esc, D) {
    const c = esc.caminos.find(x => x.cerrado), T = esc.terreno;
    const mu = E.muestrearCamino(c, 5), L = mu[mu.length - 1].d, n = mu.length;
    const { Dm, S } = D.presa, ancho = c.ancho, wC = ancho / 2 + 3, medio = S / 2 + 60;
    const at = d => E.puntoEnD(mu, ((d % L) + L) % L, true);
    const candidatos = [];
    for (let d = 260; d < L - 260; d += 20) {
      const a = at(d - 5), b = at(d + 5), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
      const P = at(d);
      let desvio = 0; // cuánto se aparta la carretera de la recta en ±medio
      for (let o = -medio; o <= medio; o += 10) { const q = at(d + o); desvio = Math.max(desvio, Math.abs((q.x - P.x) * -tz + (q.z - P.z) * tx)); }
      if (desvio < 3.5) candidatos.push({ d, P, tx, tz, desvio });
    }
    candidatos.sort((a, b) => a.desvio - b.desvio);
    for (const k of candidatos) {
      // embalse hacia el centro del mapa (el río sale hacia el borde)
      let { tx, tz } = k;
      if (-tz * -k.P.x + tx * -k.P.z < 0) { tx = -tx; tz = -tz; }
      const yC = Math.max(...[-S / 2, -S / 4, 0, S / 4, S / 2].map(o => { const q = at(k.d + o); return E.alturaEn(esc, q.x, q.z); })) + 0.5;
      const pr = { cx: k.P.x, cz: k.P.z, tx, tz, S, Dm, wC, yC, ancho, nivel: yC - D.presa.bajada - 1, vaso: 340, talud: 0.75 };
      const F = formaPresa(pr);
      // el resto de la vuelta, lejos del valle; y los bosques, fuera
      const choca = mu.some(m => { let dd = Math.abs(m.d - k.d); dd = Math.min(dd, L - dd); return dd > medio + 20 && Math.abs(F.local(m.x, m.z).v) > pr.wC + 6 && F.dentro(m.x, m.z, 28); }); // (la propia carretera que sigue por la recta no cuenta)
      if (choca) continue;
      // fuera del mapa no puede quedar el vaso
      const m = T.tam / 2 - 20, ve = F.mundo(0, wC + 300);
      if (Math.abs(ve.x) > m || Math.abs(ve.z) > m) continue;
      esc.elementos = esc.elementos.filter(e => !(e.tipo === 'bosque' && F.dentro(e.x, e.z, (e.props && e.props.radio || 60) + 10)) && !(e.tipo === 'lago' && F.dentro(e.x, e.z, 80)));
      tallarPresa(esc, F, pr);
      // carretera: asfalto y muros de hormigón en la coronación (y nada más de barreras ahí)
      const dc = E.proyectarEnCamino(c, pr.cx, pr.cz, mu).d, d0 = dc - S / 2 - 18, d1 = dc + S / 2 + 18;
      const fuera = b => b.hasta < d0 || b.desde > d1;
      c.barreras = c.barreras.filter(fuera);
      c.barreras.push({ tipo: 'muro', lado: 'ambos', desde: Math.round(d0), hasta: Math.round(d1), separacion: 0.3 });
      c.tramos = c.tramos.filter(fuera);
      c.tramos.push({ desde: Math.round(dc - S / 2 - 40), hasta: Math.round(dc + S / 2 + 40), tipo: 'asfalto' });
      pr.d = dc;
      esc.presas.push(pr);
      E.olvidarRango(esc);
      return true;
    }
    return false;
  }
  // El terreno: la coronación plana a yC (con rampas de 45 m a cada lado), el vaso y la garganta excavados, y la
  // franja que deja el agua al bajar (tierra sin hierba) alrededor del embalse.
  function tallarPresa(esc, F, pr) {
    const T = esc.terreno, r = T.res, paso = E.paso(esc), m = T.tam / 2;
    const S = pr.S, nada = E.VEG_NADA != null ? E.VEG_NADA : 0;
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const x = -m + i * paso, z = -m + j * paso, { u, v } = F.local(x, z);
      if (Math.abs(u) > S / 2 + 900 || Math.abs(v) > 1000) continue;
      const k = j * r + i;
      let h = T.alturas[k];
      // coronación y sus rampas
      if (Math.abs(v) <= pr.wC + 5 && Math.abs(u) <= S / 2 + 50) {
        const f = 1 - Math.max(0, Math.min(1, (Math.abs(u) - S / 2 - 5) / 45));
        h = h + (pr.yC - h) * (f * f * (3 - 2 * f));
      }
      const p = F.profundidad(u, v);
      if (p > 0) h = Math.min(h, pr.yC - p);
      T.alturas[k] = h;
      // orilla del embalse: la franja que el agua deja al bajar (y el fondo), sin hierba
      if (v > pr.wC && F.agua(x, z, h - 0.01) > 0 || (v > pr.wC && F.dentro(x, z, 0) && h < pr.nivel + 2.5)) { T.materiales[k] = 3; if (T.vegetacion) T.vegetacion[k] = nada; }
      // fondo del valle aguas abajo: piedra y grava
      if (v < -pr.wC && p > 2) { T.materiales[k] = p > pr.Dm * 0.92 ? 9 : 4; if (T.vegetacion) T.vegetacion[k] = nada; }
    }
  }

  // La salida y la meta, en seco: si hay agua cerca de donde las puso el constructor (al principio de la vuelta), se
  // llevan al tramo más recto que tenga 100 m secos antes y 70 después, y los controles se renumeran desde ahí.
  function salidaEnSeco(esc, pi, p, mojado) {
    const L = p.total, dist = (a, b) => { const x = Math.abs(a - b) % L; return Math.min(x, L - x); };
    const seco = (d, antes, despues) => !mojado.some(w => { const x = ((w - d) % L + L) % L; return x < despues || x > L - antes; });
    const meta = esc.elementos.find(e => e.tipo === 'meta'), ini = esc.elementos.find(e => e.tipo === 'inicio');
    if (!meta || !ini) return true;
    const dMeta = pi.proyectar(p, meta.x, meta.z, 30);
    if (dMeta && seco(dMeta.d, 100, 70)) return true;
    const rumbo = d => { const q = pi.puntoEn(p, d); return Math.atan2(q.dx, q.dz); };
    let mejor = null;
    for (let d = 0; d < L; d += 10) {
      if (!seco(d, 100, 70)) continue;
      let giro = Math.abs(rumbo(d + 25) - rumbo(d - 25)); if (giro > Math.PI) giro = 2 * Math.PI - giro;
      const ctl = esc.elementos.filter(e => e.tipo === 'checkpoint').some(e => { const q = pi.proyectar(p, e.x, e.z, 30); return q && dist(q.d, d) < 80; });
      const coste = giro + (ctl ? 1 : 0);
      if (!mejor || coste < mejor.coste) mejor = { d, coste };
    }
    if (!mejor) return false;
    const corr = meta.rotY - rumbo(dMeta ? dMeta.d : 30) * 180 / Math.PI; // (el giro de la puerta respecto al rumbo)
    const poner = (el, d) => { const q = pi.puntoEn(p, d); el.x = Math.round(q.x * 100) / 100; el.z = Math.round(q.z * 100) / 100; el.rotY = Math.round(rumbo(d) * 180 / Math.PI + corr); };
    poner(meta, mejor.d); poner(ini, mejor.d - 18);
    // controles: en el orden en que se encuentran desde la nueva meta
    const cps = esc.elementos.filter(e => e.tipo === 'checkpoint').map(e => { const q = pi.proyectar(p, e.x, e.z, 30); return { e, d: q ? ((q.d - mejor.d) % L + L) % L : 0 }; }).sort((a, b) => a.d - b.d);
    cps.forEach((c, i) => { c.e.props.orden = i + 1; c.e.props.nombre = 'Control ' + (i + 1); });
    return true;
  }

  Object.assign(E, { TEMAS_RALLYS: TEMAS, disenarCircuitoRallys: disenar, DISENOS_RALLYS: DISENOS });
  return E;
}
