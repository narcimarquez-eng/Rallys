// SDK del Mundo: capa unificada de consultas físicas/espaciales, colisionadores y volúmenes Trigger.
// Diseñado como contrato reutilizable entre el Creador de Escenarios y cualquier juego futuro (RPG, Rally, Plataformas, FPS, RTS).
// Funciona con cualquier instancia de Escenario (window.Escenario) y opcionalmente sincroniza con Escena3D.

const DEG = Math.PI / 180;

// Propiedades físicas y acústicas por material del terreno (id 0..19) y superficies de camino
export const FISICA_MATERIAL = {
  1:  { clave: 'hierba',      nombre: 'Hierba',           grip: 0.78, rodadura: 0.22, sonido: 'hierba',  polvo: '#7a8a4e' },
  2:  { clave: 'hierba_seca', nombre: 'Hierba seca',      grip: 0.74, rodadura: 0.20, sonido: 'hierba',  polvo: '#a59a62' },
  3:  { clave: 'tierra',      nombre: 'Tierra',           grip: 0.72, rodadura: 0.24, sonido: 'tierra',  polvo: '#8f6f4c' },
  4:  { clave: 'roca',        nombre: 'Roca',             grip: 0.90, rodadura: 0.10, sonido: 'piedra',  polvo: '#8b8782' },
  5:  { clave: 'arena',       nombre: 'Arena',            grip: 0.56, rodadura: 0.36, sonido: 'arena',   polvo: '#d9c48d' },
  6:  { clave: 'nieve',       nombre: 'Nieve',            grip: 0.48, rodadura: 0.34, sonido: 'nieve',   polvo: '#eef4fa' },
  7:  { clave: 'asfalto',     nombre: 'Asfalto',          grip: 1.05, rodadura: 0.06, sonido: 'asfalto', polvo: '#6e7075' },
  8:  { clave: 'barro',       nombre: 'Barro',            grip: 0.42, rodadura: 0.44, sonido: 'barro',   polvo: '#5a4431' },
  9:  { clave: 'grava',       nombre: 'Grava',            grip: 0.68, rodadura: 0.22, sonido: 'grava',   polvo: '#aba296' },
  10: { clave: 'musgo',       nombre: 'Musgo',            grip: 0.72, rodadura: 0.26, sonido: 'hierba',  polvo: '#526e3a' },
  11: { clave: 'ceniza',      nombre: 'Ceniza',           grip: 0.60, rodadura: 0.30, sonido: 'arena',   polvo: '#4c4744' },
  12: { clave: 'hielo',       nombre: 'Hielo',            grip: 0.24, rodadura: 0.05, sonido: 'nieve',   polvo: '#d8eef9' },
  13: { clave: 'baldosa',     nombre: 'Baldosa / piedra', grip: 0.96, rodadura: 0.08, sonido: 'piedra',  polvo: '#b8aa95' },
  14: { clave: 'granito',     nombre: 'Granito',          grip: 0.92, rodadura: 0.09, sonido: 'piedra',  polvo: '#8f8b86' },
  15: { clave: 'caliza',      nombre: 'Caliza',           grip: 0.90, rodadura: 0.09, sonido: 'piedra',  polvo: '#a8a6a0' },
  16: { clave: 'roca_musgo',  nombre: 'Roca con musgo',   grip: 0.78, rodadura: 0.14, sonido: 'piedra',  polvo: '#6e7357' },
  17: { clave: 'estratos',    nombre: 'Roca en estratos', grip: 0.88, rodadura: 0.10, sonido: 'piedra',  polvo: '#9a8a76' },
  18: { clave: 'arenisca',    nombre: 'Arenisca',         grip: 0.86, rodadura: 0.12, sonido: 'piedra',  polvo: '#b48a5e' },
  19: { clave: 'pizarra',     nombre: 'Pizarra',          grip: 0.90, rodadura: 0.09, sonido: 'piedra',  polvo: '#5c5b60' }
};

export const FISICA_CAMINO = {
  asfalto:   FISICA_MATERIAL[7],
  grava:     FISICA_MATERIAL[9],
  tierra:    FISICA_MATERIAL[3],
  arena:     FISICA_MATERIAL[5],
  nieve:     FISICA_MATERIAL[6],
  barro:     FISICA_MATERIAL[8],
  adoquin:   FISICA_MATERIAL[13],
  piedra:    FISICA_MATERIAL[13],
  hielo:     FISICA_MATERIAL[12],
  madera:    { clave: 'madera', nombre: 'Madera', grip: 0.88, rodadura: 0.10, sonido: 'madera', polvo: '#9e7d57' },
  agua:      { clave: 'agua',   nombre: 'Agua',   grip: 0.40, rodadura: 0.55, sonido: 'agua',   polvo: '#cfe8f5' }
};

const CELDA_HASH = 24;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// Proyecta un punto del mundo (x, z) al espacio local de una caja orientada alrededor de Y
function aLocalXZ(x, z, cx, cz, cos, sin) {
  const dx = x - cx, dz = z - cz;
  return { lx: dx * cos - dz * sin, lz: dx * sin + dz * cos };
}
function aMundoXZ(lx, lz, cos, sin) {
  return { x: lx * cos + lz * sin, z: -lx * sin + lz * cos };
}

export class MundoSDK {
  /**
   * @param {object} esc - Escenario deserializado de window.Escenario
   * @param {object} [opts] - { escena3D, core }
   */
  constructor(esc, opts) {
    opts = opts || {};
    this.E = opts.core || (typeof window !== 'undefined' ? window.Escenario : null);
    this.esc = esc;
    this.escena3D = opts.escena3D || null;
    this.colisionadores = [];
    this.triggers = [];
    this._celdas = new Map();
    this._estadoTriggers = new Map(); // entidadId -> Set<triggerId>
    this._disparadosUnaVez = new Set();
    this._oyentes = new Set();
    this._pueblosRegistrados = 0;
    if (esc) this.reconstruir();
  }

  usar(esc, escena3D) {
    this.esc = esc;
    if (escena3D !== undefined) this.escena3D = escena3D;
    this._estadoTriggers.clear();
    this._disparadosUnaVez.clear();
    this.reconstruir();
    return this;
  }

  // Suscripción a eventos de trigger: fn({ fase: 'enter'|'stay'|'exit', entidadId, trigger, pos })
  alEvento(fn) {
    this._oyentes.add(fn);
    return () => this._oyentes.delete(fn);
  }

  reiniciarTriggers(entidadId) {
    if (entidadId) this._estadoTriggers.delete(entidadId);
    else {
      this._estadoTriggers.clear();
      this._disparadosUnaVez.clear();
    }
  }

  // -------------------------------------------------------------------------
  // 1. Índice espacial unificado de colisionadores y volúmenes Trigger
  // -------------------------------------------------------------------------
  reconstruir() {
    this.colisionadores = [];
    this.triggers = [];
    this._celdas.clear();
    this._pueblosRegistrados = 0;
    const esc = this.esc, E = this.E;
    if (!esc || !E) return;

    // A) Sólidos precalculados por plantillas (p. ej. plataformas)
    if (esc.juego && Array.isArray(esc.juego.solidos)) {
      for (let i = 0; i < esc.juego.solidos.length; i++) {
        const s = esc.juego.solidos[i];
        if (!s || s.tipo === 'terreno') continue;
        const ang = (s.rotY || 0) * DEG;
        if (s.radio > 0) {
          this._agregarColisionador({
            id: 'sol_' + i, origen: 'juego', forma: 'cilindro',
            x: s.x, z: s.z, yMin: s.yMin ?? s.base ?? -10, yMax: s.yMax ?? s.top ?? 2,
            radio: s.radio, transitable: true, superficie: s.superficie || 'piedra'
          });
        } else if (s.ancho > 0 && s.fondo > 0) {
          this._agregarColisionador({
            id: 'sol_' + i, origen: 'juego', forma: 'obb',
            x: s.x, z: s.z, yMin: s.yMin ?? s.base ?? -10, yMax: s.yMax ?? s.top ?? 2,
            hx: s.ancho / 2, hz: s.fondo / 2,
            cos: Math.cos(ang), sin: Math.sin(ang), rotY: ang,
            transitable: true, superficie: s.superficie || 'piedra'
          });
        }
      }
    }

    // B) Elementos del escenario → colisionadores y triggers
    for (const el of esc.elementos || []) {
      const p = el.props || {};
      const s = el.escala || 1;
      const baseY = E.alturaEn(esc, el.x, el.z) + (el.y || 0);
      const ang = (el.rotY || 0) * DEG;
      const cos = Math.cos(ang), sin = Math.sin(ang);

      switch (el.tipo) {
        case 'caja':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 4) * s,
            hx: (p.ancho || 4) * s * 0.5, hz: (p.fondo || 4) * s * 0.5,
            cos, sin, rotY: ang, transitable: true, superficie: 'madera'
          });
          break;
        case 'plataforma':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.grosor || 1) * s,
            hx: (p.ancho || 8) * s * 0.5, hz: (p.fondo || 8) * s * 0.5,
            cos, sin, rotY: ang, transitable: true, superficie: p.estilo === 'madera' ? 'madera' : 'piedra'
          });
          break;
        case 'muro':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 0.3, yMax: baseY + (p.alto || 4) * s,
            hx: (p.largo || 20) * s * 0.5, hz: (p.grosor || 1.2) * s * 0.5,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          break;
        case 'casa':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 0.5, yMax: baseY + (p.alto || 4) * s,
            hx: (p.ancho || 6) * s * 0.5, hz: (p.fondo || 6) * s * 0.5,
            cos, sin, rotY: ang, transitable: p.tejado !== 'dos_aguas', superficie: 'piedra'
          });
          break;
        case 'rampa':
        case 'escalera':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'rampa',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 3) * s,
            hx: (p.ancho || 8) * s * 0.5, hz: (p.largo || 12) * s * 0.5,
            alto: (p.alto || 3) * s,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          break;
        case 'cilindro':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 6) * s,
            radio: (p.radio || 2) * s, transitable: true, superficie: 'piedra'
          });
          break;
        case 'esfera':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.radio || 3) * 2 * s,
            radio: (p.radio || 3) * s, transitable: false, superficie: 'piedra'
          });
          break;
        case 'arbol': {
          const alto = (p.alto || 12) * s;
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + alto * 0.65,
            radio: clamp(alto * 0.045, 0.35, 1.4), transitable: false, superficie: 'madera'
          });
          break;
        }
        case 'roca':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY - 0.5, yMax: baseY + (p.tam || 3) * 0.85 * s,
            radio: (p.tam || 3) * 0.72 * s, transitable: true, superficie: 'piedra'
          });
          break;
        case 'trampolin':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 0.6) * s,
            radio: (p.radio || 1.4) * s, transitable: true, impulso: p.impulso || 6, superficie: 'madera'
          });
          break;
        case 'andamio':
          for (const h of p.niveles || [1.4, 2.8]) {
            this._agregarColisionador({
              id: el.id + '_n' + h, tipo: el.tipo, forma: 'obb',
              x: el.x, z: el.z, yMin: baseY + h - (p.grosor || 0.12), yMax: baseY + h,
              hx: (p.ancho || 2.6) * s * 0.5, hz: (p.fondo || 1.6) * s * 0.5,
              cos, sin, rotY: ang, transitable: true, plataformaUnaVia: true, superficie: 'madera'
            });
          }
          break;
        case 'trigger':
          this.triggers.push({
            id: el.id, nombre: el.nombre || 'Trigger', tipo: 'trigger',
            etiqueta: p.etiqueta || 'evento', accion: p.accion || '', unaVez: !!p.unaVez,
            color: p.color || '#3fa7d6',
            forma: p.forma || 'caja',
            x: el.x, y: baseY, z: el.z,
            hx: (p.ancho || 12) * s * 0.5,
            alto: (p.alto || 6) * s,
            hz: (p.fondo || 12) * s * 0.5,
            radio: (p.radio || 8) * s,
            cos, sin, rotY: ang, elemento: el
          });
          break;
        case 'meta':
        case 'checkpoint':
          this.triggers.push({
            id: el.id, nombre: el.nombre || (el.tipo === 'meta' ? 'Meta' : 'Checkpoint ' + (p.orden || '')),
            tipo: el.tipo, etiqueta: el.tipo, accion: p.orden != null ? 'orden:' + p.orden : '',
            unaVez: false, color: p.color || '#2ecc71',
            forma: 'caja', x: el.x, y: baseY, z: el.z,
            hx: (p.ancho || 12) * 0.5, alto: (p.alto || 5) + 2, hz: 2.2,
            cos, sin, rotY: ang, elemento: el
          });
          break;
        case 'zona':
        case 'pueblo':
          this.triggers.push({
            id: el.id, nombre: el.nombre || (el.tipo === 'pueblo' ? 'Pueblo' : 'Zona'),
            tipo: el.tipo, etiqueta: el.tipo === 'pueblo' ? 'pueblo' : (p.subtipo || 'zona'),
            accion: el.tipo === 'pueblo' ? 'pueblo' : ('nivel:' + (p.nivelMin || 1) + '-' + (p.nivelMax || 5)),
            unaVez: false, color: el.tipo === 'pueblo' ? '#f5c542' : '#e74c3c',
            forma: 'cilindro', x: el.x, y: baseY - 20, z: el.z,
            radio: p.radio || 60, alto: 120,
            cos: 1, sin: 0, rotY: 0, elemento: el
          });
          break;
        case 'viento':
          this.triggers.push({
            id: el.id, nombre: el.nombre || 'Viento', tipo: 'viento',
            etiqueta: 'viento', accion: '', unaVez: false, color: '#a8d8f0',
            forma: p.radio > 0 ? 'cilindro' : 'caja',
            x: el.x, y: baseY, z: el.z,
            hx: (p.ancho || 8) * 0.5, alto: p.alto || 10, hz: (p.largo || 20) * 0.5,
            radio: p.radio || 0, cos, sin, rotY: ang,
            fuerza: p.fuerza || 6, direccion: p.direccion || [0, 1, 0], elemento: el
          });
          break;
      }
    }

    this.sincronizarPueblosVivos();
  }

  // Añade colisionadores de casas/edificios cuando el generador de pueblos los construye cerca de la cámara
  sincronizarPueblosVivos() {
    if (!this.escena3D || !this.escena3D.pueblosVivos) return;
    const count = this.escena3D.pueblosVivos.size;
    if (count === this._pueblosRegistrados) return;
    this._pueblosRegistrados = count;
    // Evita duplicados limpiando colisionadores previos de pueblos
    if (this.colisionadores.some(c => c.origen === 'pueblo')) {
      const base = this.colisionadores.filter(c => c.origen !== 'pueblo');
      this.colisionadores = [];
      this._celdas.clear();
      for (const c of base) this._agregarColisionador(c);
    }
    for (const [id, pv] of this.escena3D.pueblosVivos.entries()) {
      const cols = pv && (pv.colliders || (pv.data && pv.data.colliders));
      if (!Array.isArray(cols)) continue;
      for (let i = 0; i < cols.length; i++) {
        const b = cols[i];
        if (!b) continue;
        const x = b.x ?? ((b.minX + b.maxX) / 2);
        const z = b.z ?? ((b.minZ + b.maxZ) / 2);
        const hx = b.hx ?? (b.w ? b.w / 2 : (b.maxX - b.minX) / 2);
        const hz = b.hz ?? (b.d ? b.d / 2 : (b.maxZ - b.minZ) / 2);
        if (!isFinite(x) || !isFinite(z) || !(hx > 0.2) || !(hz > 0.2)) continue;
        const baseY = this.E.alturaEn(this.esc, x, z);
        const ang = b.rotY || b.rot || 0;
        this._agregarColisionador({
          id: id + '_c' + i, origen: 'pueblo', tipo: 'edificio', forma: 'obb',
          x, z, yMin: baseY - 1, yMax: baseY + (b.h || b.alto || 7),
          hx, hz, cos: Math.cos(ang), sin: Math.sin(ang), rotY: ang,
          transitable: false, superficie: 'piedra'
        });
      }
    }
  }

  _agregarColisionador(c) {
    this.colisionadores.push(c);
    const r = c.forma === 'cilindro' ? c.radio : Math.hypot(c.hx || 0, c.hz || 0);
    c._rBroad = r;
    const x0 = Math.floor((c.x - r) / CELDA_HASH), x1 = Math.floor((c.x + r) / CELDA_HASH);
    const z0 = Math.floor((c.z - r) / CELDA_HASH), z1 = Math.floor((c.z + r) / CELDA_HASH);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = gx + ',' + gz;
        let lista = this._celdas.get(k);
        if (!lista) { lista = []; this._celdas.set(k, lista); }
        lista.push(c);
      }
    }
  }

  colisionadoresCerca(x, z, radio) {
    const x0 = Math.floor((x - radio) / CELDA_HASH), x1 = Math.floor((x + radio) / CELDA_HASH);
    const z0 = Math.floor((z - radio) / CELDA_HASH), z1 = Math.floor((z + radio) / CELDA_HASH);
    const res = [];
    const vistos = new Set();
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const lista = this._celdas.get(gx + ',' + gz);
        if (!lista) continue;
        for (let i = 0; i < lista.length; i++) {
          const c = lista[i];
          if (vistos.has(c)) continue;
          vistos.add(c);
          const dMax = c._rBroad + radio;
          const dx = x - c.x, dz = z - c.z;
          if (dx * dx + dz * dz <= dMax * dMax) res.push(c);
        }
      }
    }
    return res;
  }

  // -------------------------------------------------------------------------
  // 2. Consulta completa de punto (terreno, calzada, agua, pendiente, agarre)
  // -------------------------------------------------------------------------
  consultarPunto(x, z) {
    const esc = this.esc, E = this.E;
    const hT = E.alturaEn(esc, x, z);
    const calz = E.alturaCalzadaEn(esc, x, z);
    const altura = Math.max(hT, calz.y);

    // Normal del terreno / calzada por diferencias finitas
    const eps = 0.6;
    const hx1 = E.alturaEn(esc, x + eps, z), hx0 = E.alturaEn(esc, x - eps, z);
    const hz1 = E.alturaEn(esc, x, z + eps), hz0 = E.alturaEn(esc, x, z - eps);
    const gx = (hx1 - hx0) / (2 * eps), gz = (hz1 - hz0) / (2 * eps);
    const inv = 1 / Math.hypot(gx, 1, gz);
    const normal = { x: -gx * inv, y: inv, z: -gz * inv };
    const pendiente = Math.hypot(gx, gz);

    // Agua
    const nivelAgua = E.aguaEn(esc, x, z);
    const profundidadAgua = nivelAgua > -1e8 ? Math.max(0, nivelAgua - altura) : 0;
    const enAgua = profundidadAgua > 0.08 && !calz.enPuente;

    // Superficie física (prioridad: agua > puente/camino > material pintado/auto del terreno)
    let idMaterial = 1;
    let fisica;
    if (enAgua) {
      fisica = FISICA_CAMINO.agua;
    } else if (calz.superficie) {
      fisica = FISICA_CAMINO[calz.superficie] || FISICA_MATERIAL[3];
    } else {
      const g = E.aRejilla(esc, x, z);
      idMaterial = E.materialEn(esc, Math.round(g.gi), Math.round(g.gj), E.rangoCache(esc));
      fisica = FISICA_MATERIAL[idMaterial] || FISICA_MATERIAL[1];
    }

    // Influencia del clima sobre el agarre (lluvia/tormenta reduce agarre en asfalto/roca)
    const clima = esc.ambiente && esc.ambiente.clima;
    const modGrip = (clima === 'lluvia' || clima === 'tormenta') ? 0.85 : (clima === 'nieve' ? 0.78 : 1);

    return {
      x, z,
      alturaTerreno: hT,
      alturaCalzada: calz.y,
      altura,
      normal,
      pendiente,
      pendienteGrados: Math.atan(pendiente) * 180 / Math.PI,
      superficie: fisica.clave,
      nombreSuperficie: fisica.nombre,
      idMaterial,
      grip: Math.max(0.18, fisica.grip * modGrip),
      rodadura: fisica.rodadura,
      sonido: fisica.sonido,
      colorPolvo: fisica.polvo,
      enCamino: !!calz.camino,
      enPuente: !!calz.enPuente,
      nivelAgua,
      enAgua,
      profundidadAgua,
      bioma: esc.terreno.bioma
    };
  }

  // Altura transitable más alta bajo un cuerpo (terreno + puentes + plataformas + casas + rampas)
  alturaSueloBajo(x, yPies, z, radio, pasoAlto) {
    const info = this.consultarPunto(x, z);
    let yMax = info.altura;
    let soporte = null;
    const tol = pasoAlto == null ? 0.85 : pasoAlto;
    const r = radio || 0.4;
    const cerca = this.colisionadoresCerca(x, z, r + 0.5);

    for (let i = 0; i < cerca.length; i++) {
      const c = cerca[i];
      if (!c.transitable) continue;
      if (c.forma === 'cilindro') {
        const d = Math.hypot(x - c.x, z - c.z);
        if (d <= c.radio + r * 0.6 && c.yMax <= yPies + tol && c.yMax > yMax) {
          yMax = c.yMax;
          soporte = c;
        }
      } else if (c.forma === 'obb') {
        const { lx, lz } = aLocalXZ(x, z, c.x, c.z, c.cos, c.sin);
        if (Math.abs(lx) <= c.hx + r * 0.5 && Math.abs(lz) <= c.hz + r * 0.5) {
          if (c.yMax <= yPies + tol && c.yMax > yMax) {
            yMax = c.yMax;
            soporte = c;
          }
        }
      } else if (c.forma === 'rampa') {
        const { lx, lz } = aLocalXZ(x, z, c.x, c.z, c.cos, c.sin);
        if (Math.abs(lx) <= c.hx + r * 0.5 && Math.abs(lz) <= c.hz + r * 0.5) {
          const frac = clamp((lz + c.hz) / Math.max(0.01, c.hz * 2), 0, 1);
          const yR = c.yMin + frac * c.alto;
          if (yR <= yPies + tol + 0.4 && yR > yMax) {
            yMax = yR;
            soporte = c;
          }
        }
      }
    }

    if (soporte && soporte.superficie && FISICA_CAMINO[soporte.superficie]) {
      const f = FISICA_CAMINO[soporte.superficie];
      info.superficie = f.clave;
      info.nombreSuperficie = f.nombre;
      info.grip = f.grip;
      info.rodadura = f.rodadura;
      info.sonido = f.sonido;
      info.colorPolvo = f.polvo;
      info.enAgua = false;
      info.profundidadAgua = 0;
    }
    info.altura = yMax;
    info.soporte = soporte;
    return info;
  }

  // -------------------------------------------------------------------------
  // 3. Resolución de colisiones para cápsula / vehículo
  // -------------------------------------------------------------------------
  resolverCapsula(pos, vel, opts) {
    this.sincronizarPueblosVivos();
    opts = opts || {};
    const radio = opts.radio || 0.45;
    const alto = opts.alto || 1.75;
    const pasoAlto = opts.pasoAlto ?? 0.65;
    const esc = this.esc;

    // Límites del mundo con margen de 2 m
    const lim = esc.terreno.tam * 0.5 - 2;
    if (pos.x < -lim) { pos.x = -lim; if (vel && vel.x < 0) vel.x = 0; }
    if (pos.x > lim)  { pos.x = lim;  if (vel && vel.x > 0) vel.x = 0; }
    if (pos.z < -lim) { pos.z = -lim; if (vel && vel.z < 0) vel.z = 0; }
    if (pos.z > lim)  { pos.z = lim;  if (vel && vel.z > 0) vel.z = 0; }

    // Empuje horizontal contra obstáculos sólidos (muros, casas, árboles, rocas)
    let choco = false;
    const cerca = this.colisionadoresCerca(pos.x, pos.z, radio + 0.5);
    for (let i = 0; i < cerca.length; i++) {
      const c = cerca[i];
      if (c.plataformaUnaVia || c.forma === 'rampa') continue;
      // Si estamos por encima de la parte superior o por debajo de la base, no bloquea horizontalmente
      if (pos.y >= c.yMax - pasoAlto || pos.y + alto <= c.yMin) continue;

      if (c.forma === 'cilindro') {
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const minD = c.radio + radio;
        if (d < minD) {
          const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
          const pen = minD - d;
          pos.x += nx * pen;
          pos.z += nz * pen;
          if (vel) {
            const vn = vel.x * nx + vel.z * nz;
            if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }
          }
          choco = true;
        }
      } else if (c.forma === 'obb') {
        const { lx, lz } = aLocalXZ(pos.x, pos.z, c.x, c.z, c.cos, c.sin);
        const cx = clamp(lx, -c.hx, c.hx), cz = clamp(lz, -c.hz, c.hz);
        let dlx = lx - cx, dlz = lz - cz;
        const d2 = dlx * dlx + dlz * dlz;
        if (d2 < radio * radio) {
          let pen, nlx, nlz;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            pen = radio - d;
            nlx = dlx / d; nlz = dlz / d;
          } else {
            // Centro dentro de la caja: expulsar por la cara más cercana
            const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
            if (ox < oz) { nlx = lx >= 0 ? 1 : -1; nlz = 0; pen = ox + radio; }
            else { nlx = 0; nlz = lz >= 0 ? 1 : -1; pen = oz + radio; }
          }
          const n = aMundoXZ(nlx, nlz, c.cos, c.sin);
          pos.x += n.x * pen;
          pos.z += n.z * pen;
          if (vel) {
            const vn = vel.x * n.x + vel.z * n.z;
            if (vn < 0) { vel.x -= n.x * vn; vel.z -= n.z * vn; }
          }
          choco = true;
        }
      }
    }

    // Suelo y soporte vertical
    const suelo = this.alturaSueloBajo(pos.x, pos.y, pos.z, radio, pasoAlto);
    let enSuelo = false;
    if (pos.y <= suelo.altura + 0.04) {
      if (!vel || vel.y <= 0.1) {
        pos.y = suelo.altura;
        if (vel && vel.y < 0) vel.y = 0;
        enSuelo = true;
      }
    }
    return { enSuelo, choco, suelo, impulso: (enSuelo && suelo.soporte && suelo.soporte.impulso) || 0 };
  }

  // -------------------------------------------------------------------------
  // 4. Raycast unificado (terreno + colisionadores)
  // -------------------------------------------------------------------------
  raycast(origen, dir, maxDist) {
    const esc = this.esc, E = this.E;
    if (!esc || !E) return null;
    maxDist = maxDist || 250;
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const dx = dir.x / len, dy = dir.y / len, dz = dir.z / len;

    let mejor = null;

    // A) Marcha sobre el heightmap
    const paso = Math.max(0.4, E.paso(esc) * 0.45);
    let tPrev = 0;
    for (let t = paso; t <= maxDist; t += paso * (1 + t / 180)) {
      const x = origen.x + dx * t, y = origen.y + dy * t, z = origen.z + dz * t;
      if (!E.dentro(esc, x, z)) { tPrev = t; continue; }
      const h = E.alturaEn(esc, x, z);
      if (y <= h) {
        let a = tPrev, b = t;
        for (let k = 0; k < 14; k++) {
          const m = (a + b) * 0.5;
          if (origen.y + dy * m > E.alturaEn(esc, origen.x + dx * m, origen.z + dz * m)) a = m; else b = m;
        }
        const tt = (a + b) * 0.5;
        const px = origen.x + dx * tt, py = origen.y + dy * tt, pz = origen.z + dz * tt;
        const info = this.consultarPunto(px, pz);
        mejor = { distancia: tt, punto: { x: px, y: py, z: pz }, normal: info.normal, tipo: 'terreno', superficie: info.superficie, elementoId: null };
        break;
      }
      tPrev = t;
    }

    // B) Intersección analítica con colisionadores cercanos a la caja del rayo
    const limT = mejor ? mejor.distancia : maxDist;
    const cx = origen.x + dx * limT * 0.5, cz = origen.z + dz * limT * 0.5;
    const cerca = this.colisionadoresCerca(cx, cz, limT * 0.55 + 4);
    for (let i = 0; i < cerca.length; i++) {
      const c = cerca[i];
      const hit = this._rayoColisionador(origen, dx, dy, dz, limT, c);
      if (hit && (!mejor || hit.distancia < mejor.distancia)) mejor = hit;
    }
    return mejor;
  }

  _rayoColisionador(o, dx, dy, dz, maxT, c) {
    if (c.forma === 'cilindro') {
      const ox = o.x - c.x, oz = o.z - c.z;
      const a = dx * dx + dz * dz;
      if (a < 1e-8) return null;
      const b = 2 * (ox * dx + oz * dz);
      const cc = ox * ox + oz * oz - c.radio * c.radio;
      const disc = b * b - 4 * a * cc;
      if (disc < 0) return null;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0.01 || t > maxT) return null;
      const y = o.y + dy * t;
      if (y < c.yMin || y > c.yMax) return null;
      const px = o.x + dx * t, pz = o.z + dz * t;
      const nx = (px - c.x) / c.radio, nz = (pz - c.z) / c.radio;
      return { distancia: t, punto: { x: px, y, z: pz }, normal: { x: nx, y: 0, z: nz }, tipo: c.tipo || 'solido', superficie: c.superficie || 'piedra', elementoId: c.id };
    }
    if (c.forma === 'obb' || c.forma === 'rampa') {
      const lo = aLocalXZ(o.x, o.z, c.x, c.z, c.cos, c.sin);
      const ld = aLocalXZ(dx, dz, 0, 0, c.cos, c.sin);
      const min = [-c.hx, c.yMin, -c.hz], max = [c.hx, c.yMax, c.hz];
      const orig = [lo.lx, o.y, lo.lz], dir = [ld.lx, dy, ld.lz];
      let tmin = 0.01, tmax = maxT, eje = -1, signo = 1;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(dir[k]) < 1e-8) {
          if (orig[k] < min[k] || orig[k] > max[k]) return null;
        } else {
          let t1 = (min[k] - orig[k]) / dir[k], t2 = (max[k] - orig[k]) / dir[k];
          let s = -1;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
          if (t1 > tmin) { tmin = t1; eje = k; signo = s; }
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) return null;
        }
      }
      if (eje < 0) return null;
      const nLoc = [eje === 0 ? signo : 0, eje === 1 ? signo : 0, eje === 2 ? signo : 0];
      const nW = aMundoXZ(nLoc[0], nLoc[2], c.cos, c.sin);
      return {
        distancia: tmin,
        punto: { x: o.x + dx * tmin, y: o.y + dy * tmin, z: o.z + dz * tmin },
        normal: { x: nW.x, y: nLoc[1], z: nW.z },
        tipo: c.tipo || 'solido',
        superficie: c.superficie || 'piedra',
        elementoId: c.id
      };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // 5. Motor de Volúmenes Trigger (onEnter / onStay / onExit)
  // -------------------------------------------------------------------------
  puntoEnTrigger(t, pos, radio) {
    const r = radio || 0.4;
    if (t.forma === 'esfera') {
      const cy = t.y + t.radio;
      const d = Math.hypot(pos.x - t.x, pos.y - cy, pos.z - t.z);
      return d <= t.radio + r;
    }
    if (t.forma === 'cilindro') {
      if (pos.y < t.y - r || pos.y > t.y + t.alto + r) return false;
      return Math.hypot(pos.x - t.x, pos.z - t.z) <= t.radio + r;
    }
    // caja orientada
    if (pos.y < t.y - r || pos.y > t.y + t.alto + r) return false;
    const { lx, lz } = aLocalXZ(pos.x, pos.z, t.x, t.z, t.cos, t.sin);
    return Math.abs(lx) <= t.hx + r && Math.abs(lz) <= t.hz + r;
  }

  actualizarTriggers(entidadId, pos, radio) {
    let previos = this._estadoTriggers.get(entidadId);
    if (!previos) { previos = new Set(); this._estadoTriggers.set(entidadId, previos); }

    const entrados = [], activos = [], salidos = [];
    const ahora = new Set();

    for (let i = 0; i < this.triggers.length; i++) {
      const t = this.triggers[i];
      if (t.unaVez && this._disparadosUnaVez.has(t.id) && !previos.has(t.id)) continue;
      if (this.puntoEnTrigger(t, pos, radio)) {
        ahora.add(t.id);
        activos.push(t);
        if (!previos.has(t.id)) {
          entrados.push(t);
          if (t.unaVez) this._disparadosUnaVez.add(t.id);
          this._emitir({ fase: 'enter', entidadId, trigger: t, pos });
        } else {
          this._emitir({ fase: 'stay', entidadId, trigger: t, pos });
        }
      }
    }

    for (const id of previos) {
      if (!ahora.has(id)) {
        const t = this.triggers.find(x => x.id === id);
        if (t) {
          salidos.push(t);
          this._emitir({ fase: 'exit', entidadId, trigger: t, pos });
        }
      }
    }

    this._estadoTriggers.set(entidadId, ahora);
    return { entrados, activos, salidos };
  }

  _emitir(ev) {
    for (const fn of this._oyentes) {
      try { fn(ev); } catch (e) { console.warn('Error en oyente MundoSDK:', e); }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Visualización opcional de colisionadores (para depurar en Editor / Prueba)
  // -------------------------------------------------------------------------
  crearMallaDebug(THREE) {
    this.sincronizarPueblosVivos();
    const g = new THREE.Group();
    g.name = 'sdk-debug-colisionadores';
    const matSolido = new THREE.MeshBasicMaterial({ color: '#00e5ff', wireframe: true, transparent: true, opacity: 0.45 });
    const matPueblo = new THREE.MeshBasicMaterial({ color: '#ffae42', wireframe: true, transparent: true, opacity: 0.45 });
    for (const c of this.colisionadores) {
      const alto = Math.max(0.3, c.yMax - c.yMin);
      const m = c.origen === 'pueblo' ? matPueblo : matSolido;
      let mesh;
      if (c.forma === 'cilindro') {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(c.radio, c.radio, alto, 12), m);
      } else {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(c.hx * 2, alto, c.hz * 2), m);
        mesh.rotation.y = c.rotY || 0;
      }
      mesh.position.set(c.x, c.yMin + alto * 0.5, c.z);
      g.add(mesh);
    }
    return g;
  }
}
