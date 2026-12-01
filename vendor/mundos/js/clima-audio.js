// Sistema de Clima Dinámico (partículas GPU, relámpagos, estelas de polvo/agua) y Audio Ambiental/Superficie 100% procedural (Web Audio API).
// Sin archivos externos ni dependencias de red: listo para usar en el Editor, el Visor y cualquier juego futuro.
import * as THREE from 'three';

const CLIMA_PRESETS = {
  despejado:   { count: 0,    tam: 0.15, velY: 0,    velH: 0,   color: '#ffffff', opacidad: 0,    forma: 'suave',  rayo: false },
  lluvia:      { count: 2400, tam: 0.42, velY: -26,  velH: 4.5, color: '#cfe0ee', opacidad: 0.58, forma: 'gota',   rayo: false },
  tormenta:    { count: 3600, tam: 0.50, velY: -34,  velH: 9.5, color: '#d7e5f2', opacidad: 0.70, forma: 'gota',   rayo: true  },
  nieve:       { count: 2200, tam: 0.30, velY: -2.6, velH: 2.2, color: '#f5f9ff', opacidad: 0.85, forma: 'suave',  rayo: false },
  polvo:       { count: 1600, tam: 0.52, velY: -0.6, velH: 11,  color: '#d8be8f', opacidad: 0.42, forma: 'suave',  rayo: false },
  ceniza:      { count: 1800, tam: 0.28, velY: -1.4, velH: 3.4, color: '#ff9048', opacidad: 0.72, forma: 'suave',  rayo: false },
  luciernagas: { count: 900,  tam: 0.34, velY: 0.25, velH: 1.0, color: '#d9ff70', opacidad: 0.82, forma: 'suave',  rayo: false }
};

function crearTexturaParticula(forma) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  if (forma === 'gota') {
    const g = ctx.createLinearGradient(32, 2, 32, 62);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.75, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(28, 2, 8, 60);
  } else {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.65)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MAX_CLIMA = 3600;
const MAX_ESTELA = 260;
const CAJA_XZ = 68;
const CAJA_Y = 38;

export class SistemaClima {
  constructor(scene, opts) {
    opts = opts || {};
    this.scene = scene;
    this.alRelampago = opts.alRelampago || null;
    this.tipo = 'despejado';
    this.intensidad = 0.55;
    this.viento = 0.35;
    this.tiempo = 0;

    this._texSuave = crearTexturaParticula('suave');
    this._texGota = crearTexturaParticula('gota');

    // A) Partículas de clima alrededor de la cámara
    const pos = new Float32Array(MAX_CLIMA * 3);
    const col = new Float32Array(MAX_CLIMA * 3);
    this._semillas = new Float32Array(MAX_CLIMA * 3);
    for (let i = 0; i < MAX_CLIMA; i++) {
      pos[i * 3] = (Math.random() - 0.5) * CAJA_XZ;
      pos[i * 3 + 1] = Math.random() * CAJA_Y;
      pos[i * 3 + 2] = (Math.random() - 0.5) * CAJA_XZ;
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 1;
      this._semillas[i * 3] = Math.random() * Math.PI * 2;
      this._semillas[i * 3 + 1] = 0.65 + Math.random() * 0.7;
      this._semillas[i * 3 + 2] = Math.random();
    }
    this.geoClima = new THREE.BufferGeometry();
    this.geoClima.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geoClima.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geoClima.setDrawRange(0, 0);

    this.matClima = new THREE.PointsMaterial({
      size: 0.35,
      map: this._texSuave,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      sizeAttenuation: true
    });
    this.puntosClima = new THREE.Points(this.geoClima, this.matClima);
    this.puntosClima.frustumCulled = false;
    this.puntosClima.renderOrder = 6;
    this.puntosClima.visible = false;
    this.scene.add(this.puntosClima);

    // Luz de relámpago para tormentas
    this.luzRayo = new THREE.DirectionalLight('#d8eaff', 0);
    this.luzRayo.position.set(120, 260, -80);
    this.scene.add(this.luzRayo);
    this._proxRayo = 3.5;
    this._flashRayo = 0;

    // B) Pool de partículas de estela (polvo tras ruedas, salpicaduras en agua, aterrizajes)
    const ePos = new Float32Array(MAX_ESTELA * 3);
    const eCol = new Float32Array(MAX_ESTELA * 3);
    this._estelaVel = new Float32Array(MAX_ESTELA * 3);
    this._estelaVida = new Float32Array(MAX_ESTELA);
    this._estelaMax = new Float32Array(MAX_ESTELA);
    this._estelaIdx = 0;
    for (let i = 0; i < MAX_ESTELA; i++) ePos[i * 3 + 1] = -9999;

    this.geoEstela = new THREE.BufferGeometry();
    this.geoEstela.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    this.geoEstela.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
    this.matEstela = new THREE.PointsMaterial({
      size: 0.85,
      map: this._texSuave,
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      sizeAttenuation: true
    });
    this.puntosEstela = new THREE.Points(this.geoEstela, this.matEstela);
    this.puntosEstela.frustumCulled = false;
    this.puntosEstela.renderOrder = 5;
    this.scene.add(this.puntosEstela);

    this._colTmp = new THREE.Color();
    this._centroPrev = new THREE.Vector3();
    this._inicializado = false;
  }

  configurar(tipo, intensidad, viento) {
    this.tipo = CLIMA_PRESETS[tipo] ? tipo : 'despejado';
    if (typeof intensidad === 'number' && !isNaN(intensidad)) this.intensidad = THREE.MathUtils.clamp(intensidad, 0, 1);
    if (typeof viento === 'number' && !isNaN(viento)) this.viento = THREE.MathUtils.clamp(viento, 0, 1);

    const p = CLIMA_PRESETS[this.tipo];
    const activos = this.tipo === 'despejado' ? 0 : Math.min(MAX_CLIMA, Math.max(80, Math.round(p.count * (0.3 + 0.7 * this.intensidad))));
    this.geoClima.setDrawRange(0, activos);
    this.puntosClima.visible = activos > 0;
    this.matClima.map = p.forma === 'gota' ? this._texGota : this._texSuave;
    this.matClima.size = p.tam * (0.85 + 0.35 * this.intensidad);
    this.matClima.opacity = p.opacidad * (0.45 + 0.55 * this.intensidad);
    this.matClima.blending = (this.tipo === 'ceniza' || this.tipo === 'luciernagas') ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.matClima.needsUpdate = true;

    // Color por partícula (brasas en ceniza combinan gris oscuro y naranja encendido)
    const colAttr = this.geoClima.attributes.color;
    const base = this._colTmp.set(p.color);
    for (let i = 0; i < MAX_CLIMA; i++) {
      const s = this._semillas[i * 3 + 2];
      if (this.tipo === 'ceniza') {
        if (s > 0.72) colAttr.setXYZ(i, 1.0, 0.48 + s * 0.2, 0.14);
        else colAttr.setXYZ(i, 0.25 + s * 0.2, 0.23 + s * 0.18, 0.22 + s * 0.16);
      } else {
        const k = 0.8 + s * 0.25;
        colAttr.setXYZ(i, base.r * k, base.g * k, base.b * k);
      }
    }
    colAttr.needsUpdate = true;
    if (!p.rayo) { this.luzRayo.intensity = 0; this._flashRayo = 0; }
  }

  // Emite partículas de polvo o salpicadura en un punto del mundo (usado por vehículo/personaje)
  emitirEstela(x, y, z, colorHex, cantidad, velUp, dispersion) {
    const pos = this.geoEstela.attributes.position.array;
    const col = this.geoEstela.attributes.color.array;
    const c = this._colTmp.set(colorHex || '#c9b79c');
    const n = cantidad || 3;
    const sp = dispersion || 1.4;
    for (let k = 0; k < n; k++) {
      const i = this._estelaIdx;
      this._estelaIdx = (this._estelaIdx + 1) % MAX_ESTELA;
      pos[i * 3] = x + (Math.random() - 0.5) * 0.45;
      pos[i * 3 + 1] = y + 0.12 + Math.random() * 0.2;
      pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.45;
      this._estelaVel[i * 3] = (Math.random() - 0.5) * sp;
      this._estelaVel[i * 3 + 1] = (velUp || 1.6) * (0.6 + Math.random() * 0.7);
      this._estelaVel[i * 3 + 2] = (Math.random() - 0.5) * sp;
      this._estelaVida[i] = 0.55 + Math.random() * 0.45;
      this._estelaMax[i] = this._estelaVida[i];
      const v = 0.82 + Math.random() * 0.24;
      col[i * 3] = c.r * v; col[i * 3 + 1] = c.g * v; col[i * 3 + 2] = c.b * v;
    }
    this.geoEstela.attributes.position.needsUpdate = true;
    this.geoEstela.attributes.color.needsUpdate = true;
  }

  actualizar(dt, camara) {
    this.tiempo += dt;
    const p = CLIMA_PRESETS[this.tipo];

    // 1. Partículas de clima envueltas alrededor de la cámara
    if (this.puntosClima.visible && camara) {
      const cx = camara.position.x, cy = camara.position.y, cz = camara.position.z;
      if (!this._inicializado) { this._centroPrev.set(cx, cy, cz); this._inicializado = true; }
      const pos = this.geoClima.attributes.position.array;
      const count = this.geoClima.drawRange.count;
      const halfXZ = CAJA_XZ * 0.5;
      const halfY = CAJA_Y * 0.5;
      const vxBase = (p.velH * (0.4 + 1.3 * this.viento));
      const vzBase = vxBase * 0.35;
      const t = this.tiempo;

      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const fase = this._semillas[k];
        const velMul = this._semillas[k + 1];
        let x = pos[k], y = pos[k + 1], z = pos[k + 2];

        const oscil = (this.tipo === 'nieve' || this.tipo === 'ceniza' || this.tipo === 'luciernagas')
          ? Math.sin(t * 1.8 + fase) * 1.3 : 0;
        x += (vxBase + oscil) * velMul * dt;
        y += p.velY * velMul * dt;
        z += (vzBase + Math.cos(t * 1.4 + fase) * oscil * 0.5) * velMul * dt;

        // Envolver dentro de la caja centrada en la cámara
        let dx = x - cx;
        if (dx > halfXZ) x -= CAJA_XZ; else if (dx < -halfXZ) x += CAJA_XZ;
        else if (Math.abs(dx) > CAJA_XZ) x = cx + (Math.random() - 0.5) * CAJA_XZ;

        let dz = z - cz;
        if (dz > halfXZ) z -= CAJA_XZ; else if (dz < -halfXZ) z += CAJA_XZ;
        else if (Math.abs(dz) > CAJA_XZ) z = cz + (Math.random() - 0.5) * CAJA_XZ;

        let dy = y - (cy + 4);
        if (dy < -halfY) y += CAJA_Y; else if (dy > halfY) y -= CAJA_Y;
        else if (Math.abs(dy) > CAJA_Y) y = cy + 4 + (Math.random() - 0.5) * CAJA_Y;

        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      }
      this.geoClima.attributes.position.needsUpdate = true;

      // Relámpagos en tormenta
      if (p.rayo) {
        this._proxRayo -= dt * (0.5 + this.intensidad);
        if (this._proxRayo <= 0) {
          this._flashRayo = 1.0;
          this._proxRayo = 3.5 + Math.random() * 7.0;
          this.luzRayo.position.set(cx + (Math.random() - 0.5) * 400, cy + 250, cz + (Math.random() - 0.5) * 400);
          if (this.alRelampago) this.alRelampago(this.intensidad);
        }
        if (this._flashRayo > 0) {
          this._flashRayo = Math.max(0, this._flashRayo - dt * 4.8);
          const pulso = this._flashRayo > 0.55 ? 1 : (this._flashRayo > 0.35 ? 0.2 : this._flashRayo * 2);
          this.luzRayo.intensity = pulso * 5.2 * (0.5 + 0.5 * this.intensidad);
        } else {
          this.luzRayo.intensity = 0;
        }
      }
    }

    // 2. Actualizar pool de estelas de polvo/agua
    let hayEstela = false;
    const ePos = this.geoEstela.attributes.position.array;
    for (let i = 0; i < MAX_ESTELA; i++) {
      if (this._estelaVida[i] <= 0) continue;
      hayEstela = true;
      this._estelaVida[i] -= dt;
      const k = i * 3;
      if (this._estelaVida[i] <= 0) {
        ePos[k + 1] = -9999;
      } else {
        ePos[k] += this._estelaVel[k] * dt;
        ePos[k + 1] += this._estelaVel[k + 1] * dt;
        ePos[k + 2] += this._estelaVel[k + 2] * dt;
        this._estelaVel[k + 1] -= 2.4 * dt; // gravedad suave
      }
    }
    if (hayEstela) this.geoEstela.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.puntosClima, this.puntosEstela, this.luzRayo);
    this.geoClima.dispose(); this.matClima.dispose();
    this.geoEstela.dispose(); this.matEstela.dispose();
    this._texSuave.dispose(); this._texGota.dispose();
  }
}

// ---------------------------------------------------------------------------
// Audio ambiental y de superficies 100% procedural (Web Audio API)
// ---------------------------------------------------------------------------
export class AudioEntorno {
  constructor() {
    this.ctx = null;
    this.activo = false;
    this.volumen = 0.45;
    this._ruidoBuf = null;
    this._master = null;
    this._vientoGain = null;
    this._vientoFiltro = null;
    this._lluviaGain = null;
    this._motorOsc = null;
    this._motorOsc2 = null;
    this._motorGain = null;
    this._motorFiltro = null;
    this._clima = 'despejado';
    this._intensidad = 0.55;
    this._viento = 0.35;
  }

  _asegurar() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    try {
      const ctx = new AC();
      this.ctx = ctx;

      // Buffer de ruido rosa/blanco de 2 s reutilizable
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.14) * 0.9));
      }
      this._ruidoBuf = buf;

      this._master = ctx.createGain();
      this._master.gain.value = this.activo ? this.volumen : 0;
      this._master.connect(ctx.destination);

      // Capa de viento
      const sViento = ctx.createBufferSource();
      sViento.buffer = buf; sViento.loop = true;
      this._vientoFiltro = ctx.createBiquadFilter();
      this._vientoFiltro.type = 'bandpass';
      this._vientoFiltro.frequency.value = 260;
      this._vientoFiltro.Q.value = 1.4;
      this._vientoGain = ctx.createGain();
      this._vientoGain.gain.value = 0.08;
      sViento.connect(this._vientoFiltro).connect(this._vientoGain).connect(this._master);
      sViento.start();

      // Capa de lluvia
      const sLluvia = ctx.createBufferSource();
      sLluvia.buffer = buf; sLluvia.loop = true;
      const fLluvia = ctx.createBiquadFilter();
      fLluvia.type = 'highpass'; fLluvia.frequency.value = 1400;
      this._lluviaGain = ctx.createGain();
      this._lluviaGain.gain.value = 0;
      sLluvia.connect(fLluvia).connect(this._lluviaGain).connect(this._master);
      sLluvia.start();

      // Sintetizador ligero de motor (silenciado salvo en modo vehículo)
      this._motorOsc = ctx.createOscillator();
      this._motorOsc.type = 'sawtooth'; this._motorOsc.frequency.value = 48;
      this._motorOsc2 = ctx.createOscillator();
      this._motorOsc2.type = 'triangle'; this._motorOsc2.frequency.value = 96;
      this._motorFiltro = ctx.createBiquadFilter();
      this._motorFiltro.type = 'lowpass'; this._motorFiltro.frequency.value = 260;
      this._motorGain = ctx.createGain();
      this._motorGain.gain.value = 0;
      this._motorOsc.connect(this._motorFiltro);
      this._motorOsc2.connect(this._motorFiltro);
      this._motorFiltro.connect(this._motorGain).connect(this._master);
      this._motorOsc.start();
      this._motorOsc2.start();

      this._aplicarClima();
      return true;
    } catch (e) {
      return false;
    }
  }

  setActivo(v) {
    this.activo = !!v;
    if (this.activo) this._asegurar();
    if (this._master && this.ctx) {
      this._master.gain.setTargetAtTime(this.activo ? this.volumen : 0, this.ctx.currentTime, 0.12);
    }
    if (!this.activo) this.silenciarMotor();
    return this.activo;
  }

  setClima(tipo, intensidad, viento) {
    this._clima = tipo || 'despejado';
    if (typeof intensidad === 'number') this._intensidad = intensidad;
    if (typeof viento === 'number') this._viento = viento;
    this._aplicarClima();
  }

  _aplicarClima() {
    if (!this.ctx || !this._vientoGain) return;
    const t = this.ctx.currentTime;
    const esLluvia = this._clima === 'lluvia' || this._clima === 'tormenta';
    const boostViento = this._clima === 'tormenta' ? 0.55 : (this._clima === 'polvo' ? 0.45 : 0);
    const v = Math.min(1, this._viento + boostViento);
    this._vientoGain.gain.setTargetAtTime(0.05 + v * 0.24, t, 0.35);
    this._vientoFiltro.frequency.setTargetAtTime(190 + v * 360, t, 0.35);
    this._lluviaGain.gain.setTargetAtTime(esLluvia ? (0.09 + 0.28 * this._intensidad) : 0, t, 0.35);
  }

  reproducirTrueno(intensidad) {
    if (!this.activo || !this._asegurar()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._ruidoBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(140, t);
    f.frequency.exponentialRampToValueAtTime(38, t + 1.8);
    const g = ctx.createGain();
    const vol = 0.28 + 0.35 * (intensidad || 0.5);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.1);
    src.connect(f).connect(g).connect(this._master);
    src.start(t); src.stop(t + 2.2);
  }

  // Paso sintético diferenciado según el material real del terreno
  reproducirPaso(sonido, corriendo) {
    if (!this.activo || !this._asegurar()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._ruidoBuf;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();

    const cfg = {
      hierba:  { tipo: 'bandpass', freq: 900,  q: 1.2, dur: 0.09, vol: 0.14 },
      tierra:  { tipo: 'lowpass',  freq: 480,  q: 0.8, dur: 0.08, vol: 0.16 },
      grava:   { tipo: 'bandpass', freq: 1950, q: 1.0, dur: 0.10, vol: 0.18 },
      arena:   { tipo: 'bandpass', freq: 1400, q: 0.8, dur: 0.11, vol: 0.14 },
      nieve:   { tipo: 'bandpass', freq: 1650, q: 1.6, dur: 0.10, vol: 0.16 },
      asfalto: { tipo: 'highpass', freq: 320,  q: 0.7, dur: 0.05, vol: 0.15 },
      piedra:  { tipo: 'bandpass', freq: 620,  q: 1.5, dur: 0.06, vol: 0.17 },
      madera:  { tipo: 'bandpass', freq: 380,  q: 2.2, dur: 0.07, vol: 0.20 },
      barro:   { tipo: 'lowpass',  freq: 360,  q: 2.5, dur: 0.12, vol: 0.18 },
      agua:    { tipo: 'bandpass', freq: 1150, q: 0.9, dur: 0.16, vol: 0.24 }
    }[sonido] || { tipo: 'bandpass', freq: 800, q: 1, dur: 0.08, vol: 0.15 };

    f.type = cfg.tipo;
    f.frequency.value = cfg.freq * (0.9 + Math.random() * 0.2);
    f.Q.value = cfg.q;
    const vol = cfg.vol * (corriendo ? 1.35 : 0.95);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + cfg.dur);
    src.connect(f).connect(g).connect(this._master);
    src.start(t, Math.random() * 1.2, cfg.dur + 0.02);
  }

  actualizarMotor(velocidadMS, acelerando) {
    if (!this.activo || !this._motorGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    const spd = Math.abs(velocidadMS);
    const rpm = 44 + Math.min(185, spd * 4.4) + (acelerando ? 18 : 0);
    this._motorOsc.frequency.setTargetAtTime(rpm, t, 0.06);
    this._motorOsc2.frequency.setTargetAtTime(rpm * 1.98, t, 0.06);
    this._motorFiltro.frequency.setTargetAtTime(200 + spd * 24 + (acelerando ? 140 : 0), t, 0.08);
    this._motorGain.gain.setTargetAtTime(0.045 + Math.min(0.08, spd * 0.0022), t, 0.08);
  }

  silenciarMotor() {
    if (this._motorGain && this.ctx) {
      this._motorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  reproducirTrigger(etiqueta) {
    if (!this.activo || !this._asegurar()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    const base = etiqueta === 'peligro' || etiqueta === 'combate' ? 330 : 520;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, t + 0.16);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g).connect(this._master);
    osc.start(t); osc.stop(t + 0.26);
  }
}
