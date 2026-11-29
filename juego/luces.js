// Luces del coche: faros (cortas y largas), focos de rally, pilotos, luz de freno y de marcha atrás.
//
// Los faros y los pilotos del creador de Hacer coches se reconocen por su material, que brilla (emissive): blanco o
// azulado delante, rojo detrás. Los nombres de las piezas cambian de un modelo a otro, así que se buscan por el color
// y el sitio. Si un .glb no los trae, se ponen en las esquinas del morro y de la cola.
//
// Las luces de three.js se crean siempre y se «apagan» con intensidad 0: si cambiara el número de luces de la escena,
// three.js recompilaría todos los materiales (un tirón en plena carrera).
//  · Faros: dos focos (SpotLight) en el morro (uno en las motos). Cortas: haz abierto, hacia el suelo, unos 70 m.
//    Largas: haz más estrecho y alto, unos 170 m.
//  · Focos de rally (los que trae el coche, p. ej. el WRC o el buggy, o la barra del techo que se le puede poner): un
//    foco ancho y largo más, encendido con las largas.
//  · Pilotos: el material rojo brilla más con las luces y mucho más al frenar, y una luz roja tenue en el suelo.
//    Marcha atrás: una luz blanca detrás.
//  · Halos: un resplandor en cada faro, para ver los coches de los demás (y el fantasma) en la oscuridad.
import * as THREE from 'three';

export const MODOS_LUCES = ['apagadas', 'cortas', 'largas'];

let texHalo = null;
function halo() {
  if (texHalo) return texHalo;
  const t = 64, cv = document.createElement('canvas'); cv.width = cv.height = t;
  const g = cv.getContext('2d'), r = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, 'rgba(255,248,230,0.75)'); r.addColorStop(0.5, 'rgba(255,240,210,0.18)'); r.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = r; g.fillRect(0, 0, t, t);
  texHalo = new THREE.CanvasTexture(cv); texHalo.colorSpace = THREE.SRGBColorSpace;
  return texHalo;
}

function esInterior(o) {
  for (let p = o; p; p = p.parent) if (/^(Interior|Cabin)$|Dash|Screen|Console|Seat|Pedal|charge/i.test(p.name || '')) return true;
  return false;
}

export class LucesCoche {
  // modelo: lo que devuelve cargarCoche (modelo-coche.js). opciones: { focos (luz real: true para el tuyo; false para
  // los de los demás, solo brillo y halos), sombras, barra (poner una barra de focos en el techo si no trae focos) }
  constructor(modelo, opciones) {
    opciones = opciones || {};
    this.modelo = modelo; this.focosReales = opciones.focos !== false;
    const cuerpo = modelo.carroceria, M = modelo.medidas;
    const frente = M.zCentro + M.largo / 2, cola = M.zCentro - M.largo / 2;
    // con el coche en el origen y sin inclinar (como lo deja cargarCoche)
    const obj = modelo.objeto, guardado = { p: obj.position.clone(), q: obj.quaternion.clone(), cq: cuerpo.quaternion.clone(), cp: cuerpo.position.clone() };
    obj.position.set(0, 0, 0); obj.quaternion.identity(); cuerpo.position.set(0, 0, 0); cuerpo.quaternion.identity();
    obj.updateMatrixWorld(true);
    const delante = [], detras = [], pods = [];
    const caja = new THREE.Box3(), c = new THREE.Vector3();
    cuerpo.traverse(o => {
      if (!o.isMesh || !o.visible || o.userData.pegatina || /^Piloto/.test(o.name)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const m = mats.find(x => x && x.emissive && x.emissiveIntensity * Math.max(x.emissive.r, x.emissive.g, x.emissive.b) > 0.25);
      let nombreFoco = false;
      for (let p = o; p && p !== cuerpo; p = p.parent) if (/RallyLamp|RoofLightBar|LightPod|FogLight/i.test(p.name || '')) { nombreFoco = true; break; }
      if (!m && !nombreFoco) return;
      if (esInterior(o)) return;
      caja.setFromObject(o); caja.getCenter(c);
      if (nombreFoco) { pods.push(c.clone()); if (!m) return; }
      const e = m.emissive, rojo = e.r > 0.45 && e.g < e.r * 0.45 && e.b < e.r * 0.45;
      if (rojo && c.z < M.zCentro) detras.push({ o, c: c.clone() });
      else if (!rojo && c.z > M.zCentro + M.largo * 0.18) delante.push({ o, c: c.clone() });
    });
    // Materiales propios (para encenderlos sin tocar los de otros coches que los compartan)
    const propio = list => list.map(({ o, c }) => {
      o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      return { o, c, mats: ms.filter(m => m.emissive).map(m => ({ m, base: m.emissiveIntensity })) };
    });
    this.faros = propio(delante); this.pilotos = propio(detras);
    // Dónde van los focos: la media de lo que brilla delante a cada lado (las motos, uno en el centro)
    const lado = (lista, s) => { const l = lista.filter(f => M.moto ? true : Math.sign(f.c.x) === s && Math.abs(f.c.x) > 0.12); if (!l.length) return null;
      const v = l.reduce((a, f) => a.add(f.c), new THREE.Vector3()).multiplyScalar(1 / l.length); v.z = Math.max(...l.map(f => f.c.z)); return v; };
    const ojoY = Math.max(M.radio * 1.4, M.alto * 0.42);
    let posFaros = M.moto ? [lado(this.faros, 1)] : [lado(this.faros, 1), lado(this.faros, -1)];
    if (posFaros.some(p => !p)) posFaros = M.moto ? [new THREE.Vector3(0, M.alto * 0.62, frente - 0.15)]
      : [1, -1].map(s => new THREE.Vector3(s * M.ancho * 0.34, ojoY, frente - 0.12));
    this.posFaros = posFaros;
    // Focos de rally: los que trae (las capas del foco de rally y la barra del techo, delante del centro) o la barra
    let posPods = pods.filter(p => p.z > M.zCentro - 0.4);
    if (!posPods.length && opciones.barra && !M.moto) posPods = [this._barra(cuerpo, modelo)];
    this.posPods = posPods.length ? posPods.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / posPods.length) : null;
    const rojoAtras = detras.length ? detras.reduce((a, f) => a.add(f.c), new THREE.Vector3()).multiplyScalar(1 / detras.length) : new THREE.Vector3(0, ojoY, cola + 0.1);

    // Luces reales (solo el coche propio)
    this.focos = []; this.objetos = [];
    if (this.focosReales) {
      posFaros.forEach((p, k) => {
        const f = new THREE.SpotLight(0xfff3df, 0, 70, 0.5, 0.45, 1.6);
        f.position.set(p.x, p.y, Math.max(p.z, frente - 0.05) + 0.12); // un poco por delante del paragolpes: que la chapa no tape el haz
        f.target.position.set(p.x * 1.4, p.y - 2, p.z + 30);
        if (opciones.sombras && k === 0) { f.castShadow = true; f.shadow.mapSize.set(1024, 1024); f.shadow.camera.near = 0.3; f.shadow.bias = -0.0005; f.shadow.normalBias = 0.05; }
        cuerpo.add(f, f.target); this.focos.push(f); this.objetos.push(f, f.target);
      });
      if (this.posPods) {
        const p = this.posPods, f = new THREE.SpotLight(0xf4f6ff, 0, 200, 0.78, 0.6, 1.4);
        f.position.set(p.x, p.y, p.z + 0.2); f.target.position.set(0, p.y - 3, p.z + 60);
        cuerpo.add(f, f.target); this.foco = f; this.objetos.push(f, f.target);
      }
      this.luzPiloto = new THREE.PointLight(0xff1a0a, 0, 7, 2); this.luzPiloto.position.set(0, rojoAtras.y, cola - 0.35);
      this.luzAtras = new THREE.PointLight(0xffffff, 0, 14, 2); this.luzAtras.position.set(0, rojoAtras.y, cola - 0.4);
      cuerpo.add(this.luzPiloto, this.luzAtras); this.objetos.push(this.luzPiloto, this.luzAtras);
    }
    // Halos
    this.halos = [];
    const matHalo = new THREE.SpriteMaterial({ map: halo(), color: 0xfff4e0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: true });
    for (const p of posFaros) {
      const s = new THREE.Sprite(matHalo); s.position.set(p.x, p.y, Math.max(p.z, frente - 0.05) + 0.05); s.scale.setScalar(M.moto ? 0.7 : 0.9);
      s.renderOrder = 5; s.userData.pegatina = true; cuerpo.add(s); this.halos.push(s); this.objetos.push(s);
    }
    this.matHalo = matHalo;
    const matHaloR = new THREE.SpriteMaterial({ map: halo(), color: 0xff2a10, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: true });
    const atras = M.moto ? [rojoAtras] : [1, -1].map(s => { const l = this.pilotos.filter(f => Math.sign(f.c.x) === s); return l.length ? l.reduce((a, f) => a.add(f.c), new THREE.Vector3()).multiplyScalar(1 / l.length) : new THREE.Vector3(s * M.ancho * 0.36, rojoAtras.y, cola + 0.05); });
    for (const p of atras) { const s = new THREE.Sprite(matHaloR); s.position.set(p.x, p.y, Math.min(p.z, cola + 0.1) - 0.04); s.scale.setScalar(0.55); s.renderOrder = 5; cuerpo.add(s); this.halos.push(s); this.objetos.push(s); }
    this.matHaloR = matHaloR;

    obj.position.copy(guardado.p); obj.quaternion.copy(guardado.q); cuerpo.position.copy(guardado.cp); cuerpo.quaternion.copy(guardado.cq);
    obj.updateMatrixWorld(true);
    this.modo = 'apagadas'; this.freno = false; this.atras = false;
    this.actualizar({ modo: 'apagadas' });
  }

  // Barra de 4 focos en el techo, sobre el parabrisas
  _barra(cuerpo, modelo) {
    const M = modelo.medidas, z = (modelo.ojos ? modelo.ojos.z : M.zCentro) + 0.32, y = M.techo + 0.07, ancho = Math.min(1.2, M.ancho * 0.62);
    const g = new THREE.Group(); g.name = 'BarraFocos';
    const negro = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.5 });
    const cristal = new THREE.MeshStandardMaterial({ color: 0xdfe8f0, emissive: 0xfff6e8, emissiveIntensity: 0.2, roughness: 0.1 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(ancho, 0.05, 0.07), negro); base.position.set(0, y - 0.04, z - 0.03); g.add(base);
    for (let k = 0; k < 4; k++) {
      const x = (k - 1.5) * ancho / 4;
      const cuerpoFoco = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.1, 18).rotateX(Math.PI / 2), negro); cuerpoFoco.position.set(x, y + 0.04, z); g.add(cuerpoFoco);
      const lente = new THREE.Mesh(new THREE.CircleGeometry(0.075, 18), cristal); lente.position.set(x, y + 0.04, z + 0.051); g.add(lente);
      for (const s of [-1, 1]) { const pata = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.03), negro); pata.position.set(x + s * 0.05, y - 0.01, z - 0.02); g.add(pata); }
    }
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.userData.pegatina = true; } });
    cuerpo.add(g);
    this.lentesBarra = cristal; this.objetos = this.objetos || [];
    return new THREE.Vector3(0, y + 0.04, z + 0.06);
  }

  // estado: { modo ('apagadas' | 'cortas' | 'largas'), freno (bool), atras (bool) }
  actualizar(estado) {
    const modo = estado.modo || this.modo, on = modo !== 'apagadas', largas = modo === 'largas';
    this.modo = modo; this.freno = !!estado.freno; this.atras = !!estado.atras;
    for (const f of this.faros) for (const { m, base } of f.mats) m.emissiveIntensity = base * (on ? (largas ? 2.2 : 1.6) : 0.3);
    for (const f of this.pilotos) for (const { m, base } of f.mats) m.emissiveIntensity = base * (this.freno ? 3 : on ? 1.2 : 0.35);
    if (this.lentesBarra) this.lentesBarra.emissiveIntensity = largas ? 6 : 0.2;
    this.matHalo.opacity = on ? (largas ? 0.95 : 0.7) : 0;
    this.matHaloR.opacity = this.freno ? 0.9 : on ? 0.4 : 0;
    if (!this.focosReales) return;
    for (const f of this.focos) {
      // cortas: hacia el suelo a unos 25 m; largas: casi horizontales, más lejos y más estrechas
      f.intensity = on ? (largas ? 900 : 480) : 0;
      f.distance = largas ? 170 : 75; f.angle = largas ? 0.4 : 0.52; f.penumbra = largas ? 0.35 : 0.5;
      const p = f.position;
      f.target.position.set(p.x * (largas ? 1.1 : 1.5), p.y - (largas ? 1.2 : 2.4), p.z + (largas ? 60 : 28));
    }
    if (this.foco) this.foco.intensity = largas ? 1100 : 0;
    this.luzPiloto.intensity = this.freno ? 4 : on ? 1.2 : 0;
    this.luzAtras.intensity = this.atras ? 6 : 0;
  }

  // Los haces encendidos, en el mundo (para que brillen las gotas de lluvia dentro): { pos, dir, cos, alcance }
  haces() {
    if (!this.focosReales || this.modo === 'apagadas') return [];
    const out = [];
    for (const f of [...this.focos, this.foco]) {
      if (!f || !f.intensity) continue;
      const pos = f.getWorldPosition(new THREE.Vector3()), dir = f.target.getWorldPosition(new THREE.Vector3()).sub(pos).normalize();
      out.push({ pos, dir, cos: Math.cos(f.angle * 1.15), alcance: f.distance * 0.6 });
    }
    return out;
  }

  quitar() { for (const o of this.objetos) o.parent && o.parent.remove(o); for (const f of this.focos) f.dispose && f.dispose(); }
}

// ¿Hace falta llevar las luces? (al anochecer, de noche o con lluvia)
export function lucesAutomaticas(dia, lluvia) {
  if (dia < 0.4) return 'cortas';
  return dia < 0.88 || lluvia > 0 ? 'cortas' : 'apagadas';
}
