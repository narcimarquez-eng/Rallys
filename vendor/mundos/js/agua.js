// Agua: riachuelos, mar y lagos. Lo que la hace parecer agua y no una lámina:
//   - refleja el cielo (mapa de entorno sacado del propio cielo, con Fresnel: más reflejo cuanto más rasante se mira)
//   - color según la hondura: clara y transparente en la orilla, oscura en el centro (atributo aProf por vértice)
//   - espuma en la orilla y ondas de dos capas de normales que se mueven a distinta velocidad (y río abajo)
//   - brillos del sol (rugosidad muy baja)
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const E = window.Escenario;
const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r; // MUNDOS_BASE: carpeta de esta copia (p. ej. 'vendor/mundos/')
let normales = null;
function texNormales() {
  if (!normales) {
    normales = new THREE.TextureLoader().load(rutaMundos('assets/agua/waternormals.jpg'));
    normales.wrapS = normales.wrapT = THREE.RepeatWrapping;
  }
  return normales;
}

const MAPA_N = THREE.ShaderChunk.normal_fragment_maps.replace(
  'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
  `vec3 n1 = texture2D( normalMap, vNormalMapUv + uFlujo * uTiempoAgua * 0.11 ).xyz * 2.0 - 1.0;
   vec3 n2 = texture2D( normalMap, vNormalMapUv * 2.7 + vec2(0.37, 0.11) + uFlujo.yx * uTiempoAgua * 0.05 + uFlujo * uTiempoAgua * 0.21 ).xyz * 2.0 - 1.0;
   vec3 mapN = normalize( vec3( n1.xy + n2.xy * 0.6, n1.z * n2.z ) );`);

// opts: { colorSomero, colorHondo, flujo: [x, y] (dirección de las ondas en uv; los ríos, río abajo) }
export function materialAgua(opts) {
  opts = opts || {};
  const m = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.04, metalness: 0.0, transparent: true, depthWrite: false,
    normalMap: texNormales(), normalScale: new THREE.Vector2(0.4, 0.4), envMapIntensity: 0.32
  });
  const u = {
    uTiempoAgua: opts.tiempo || { value: 0 },
    uFlujo: { value: new THREE.Vector2(...(opts.flujo || [0.6, -0.8])) },
    uSomero: { value: new THREE.Color(opts.colorSomero || '#6fa7a0') },
    uHondo: { value: new THREE.Color(opts.colorHondo || '#123c4a') },
    uHondura: { value: opts.hondura || 2.0 }, // metros a partir de los cuales el agua ya es «honda»
    uDirSol: { value: new THREE.Vector3(0.3, 0.8, 0.3) }, uColorSol: { value: new THREE.Color('#fff4e0') } // la escena los pone con la hora
  };
  m.userData.u = u;
  const baja = opts.calidad === 'baja';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    if (!baja) sh.defines = Object.assign(sh.defines || {}, { AGUA_DETALLE: 1 });
    sh.vertexShader = 'attribute float aProf;\nattribute float aOrilla;\nvarying float vProf;\nvarying float vOrilla;\nvarying vec3 vPosAgua;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vProf = aProf; vOrilla = aOrilla;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vPosAgua = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform float uTiempoAgua; uniform vec2 uFlujo; uniform vec3 uSomero; uniform vec3 uHondo; uniform float uHondura;
      uniform vec3 uDirSol, uColorSol;
      varying float vProf; varying float vOrilla; varying vec3 vPosAgua;
      float ruidoAgua(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
    ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float h = max(vProf, 0.0);
          float fondo = smoothstep(0.0, uHondura, h);
          diffuseColor.rgb = mix(uSomero, uHondo, fondo);
          // lo muy hondo, aún más oscuro (la luz se apaga con la profundidad)
          diffuseColor.rgb *= mix(1.0, 0.55, smoothstep(uHondura, uHondura * 4.0, h));
          diffuseColor.a = mix(0.45, 0.93, smoothstep(0.0, uHondura * 0.5, h));
          // espuma fina y translúcida: hilos (las crestas de un ruido que se mueve con el agua) que se rompen a trozos
          vec2 q = vPosAgua.xz * 1.9 + uFlujo * uTiempoAgua * 0.5;
          float hilo = 1.0 - smoothstep(0.0, 0.07, abs(ruidoAgua(q) - 0.5));
          hilo *= smoothstep(0.35, 0.7, ruidoAgua(vPosAgua.xz * 0.9 - uFlujo * uTiempoAgua * 0.35)); // se rompe
          // en el filo de la orilla (los primeros centímetros de hondura)
          float banda = 1.0 - smoothstep(0.0, 0.1, h);
          #ifdef AGUA_DETALLE
          // franja de 0,3–1 m junto a la orilla, los pilares y las piedras (vOrilla: metros hasta tierra seca); nada más allá de 1,5 m
          float ancho = 0.3 + 0.7 * ruidoAgua(vPosAgua.xz * 0.6 + 7.3);
          banda = max(banda, (1.0 - smoothstep(ancho * 0.5, ancho, vOrilla)) * step(vOrilla, 1.5));
          hilo = max(hilo, 0.35 * (1.0 - smoothstep(0.0, 0.25, vOrilla))); // pegado a la piedra, una línea casi continua
          #endif
          float esp = banda * hilo;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.92), esp * 0.45);
          diffuseColor.a = max(diffuseColor.a, esp * 0.5);
          diffuseColor.a *= smoothstep(-0.3, 0.02, vProf); // donde la malla queda fuera del agua (hondura negativa), desaparece
        }`)
      .replace('#include <normal_fragment_maps>', MAPA_N)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #ifdef AGUA_DETALLE
        {
          // destello del sol: reflejo muy concentrado de su dirección (dorado a la hora dorada, con su color)
          vec3 V = normalize(vViewPosition), L = normalize(mat3(viewMatrix) * uDirSol); // V: hacia la cámara
          float rs = max(dot(reflect(-L, normal), V), 0.0), arriba = step(0.0, uDirSol.y);
          totalEmissiveRadiance += uColorSol * pow(rs, 320.0) * 3.5 * arriba;
          // a contraluz con el sol bajo, el agua refleja el cielo cálido que rodea al sol (más cuanto más rasante)
          float fres = pow(1.0 - max(dot(normal, V), 0.0), 3.0);
          float bajo = 1.0 - smoothstep(0.08, 0.45, uDirSol.y);
          totalEmissiveRadiance += uColorSol * vec3(1.0, 0.82, 0.6) * pow(rs, 6.0) * mix(0.25, 1.0, fres) * 0.55 * bajo * arriba;
        }
        #endif`);
  };
  m.customProgramCacheKey = () => 'agua-v5' + (baja ? 'b' : '');
  return m;
}

// Atributo aProf (hondura en m) para una geometría de agua ya colocada: nivel del agua − terreno, por vértice.
// aMundo(x, z) convierte las coordenadas del vértice al mundo (por defecto, las mismas).
export function ponerHondura(geo, esc, nivel, aMundo) {
  const p = geo.attributes.position, prof = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const w = aMundo ? aMundo(p.getX(i), p.getZ(i)) : { x: p.getX(i), z: p.getZ(i) };
    const n = typeof nivel === 'function' ? nivel(i) : nivel;
    prof[i] = E.dentro(esc, w.x, w.z) ? n - E.alturaEn(esc, w.x, w.z) : 30;
  }
  geo.setAttribute('aProf', new THREE.BufferAttribute(prof, 1));
  // aOrilla: metros hasta la tierra seca más cercana (0 fuera del agua, 2 si no hay a menos de 2 m): ahí va la espuma de orillas, pilares y piedras
  const ori = new Float32Array(p.count), DIST = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
  for (let i = 0; i < p.count; i++) {
    if (prof[i] <= 0) { ori[i] = 0; continue; }
    const w = aMundo ? aMundo(p.getX(i), p.getZ(i)) : { x: p.getX(i), z: p.getZ(i) }, n = typeof nivel === 'function' ? nivel(i) : nivel;
    let o = 2;
    for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6;
      for (const d of DIST) { if (d >= o) break; const x = w.x + Math.cos(a) * d, z = w.z + Math.sin(a) * d; if (E.dentro(esc, x, z) && E.alturaEn(esc, x, z) > n) { o = d; break; } } }
    ori[i] = o;
  }
  geo.setAttribute('aOrilla', new THREE.BufferAttribute(ori, 1));
  return geo;
}

// Reflejo del cielo: una copia del cielo convertida en mapa de entorno (se rehace al cambiar la hora)
export class EntornoAgua {
  constructor(renderer) {
    this.r = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.escena = new THREE.Scene();
    this.cielo = new Sky(); this.cielo.scale.setScalar(50);
    this.escena.add(this.cielo);
    this.textura = null;
    this.ultima = null;
  }
  // cieloEscena: el Sky de la escena (se copian sus valores); fondo: color si es de noche
  // domoCielo (opcional): CieloDinamico o CieloFoto; si se da, los reflejos del agua y el IBL usan ese cielo
  actualizar(cieloEscena, fondo, forzar, domoCielo) {
    const u = this.cielo.material.uniforms, v = cieloEscena.material.uniforms;
    const firmaDomo = domoCielo
      ? 'd:' + (domoCielo.firma || '') + (domoCielo.uniforms && domoCielo.uniforms.uPesos ? domoCielo.uniforms.uPesos.value.toArray().map(x => x.toFixed(2)).join() : '')
      : '';
    const firma = v.sunPosition.value.toArray().map(x => x.toFixed(2)).join() + (cieloEscena.visible ? 1 : 0) + firmaDomo;
    if (!forzar && firma === this.ultima) return this.textura;
    this.ultima = firma;
    for (const k of Object.keys(u)) if (v[k] && v[k].value != null) { if (v[k].value.copy) u[k].value.copy(v[k].value); else u[k].value = v[k].value; }
    if (domoCielo) {
      if (!this.domo) {
        this.domo = domoCielo.copia();
        this.escena.add(this.domo);
      } else if (this.domo.material !== domoCielo.malla.material) {
        this.domo.material = domoCielo.malla.material;
      }
      this.domo.visible = true;
    } else if (this.domo) {
      this.domo.visible = false;
    }
    this.cielo.visible = !domoCielo && cieloEscena.visible;
    this.escena.background = fondo ? fondo.clone() : null;
    const rt = this.pmrem.fromScene(this.escena, 0, 0.1, 1000);
    if (this.rtViejo) this.rtViejo.dispose();
    this.rtViejo = rt;
    this.textura = rt.texture;
    return this.textura;
  }
}

// Lava (props.lava en las láminas de agua y los lagos del bioma volcánico): opaca, brilla sola y se mueve despacio.
// Para el juego es igual que el agua: caer es caer.
export function materialLava(opts) {
  opts = opts || {};
  const m = new THREE.MeshStandardMaterial({ color: '#2a0d05', roughness: 0.75, metalness: 0, emissive: new THREE.Color(opts.color || '#ff5a1f'), emissiveIntensity: 1.6,
    normalMap: texNormales(), normalScale: new THREE.Vector2(0.9, 0.9) });
  const u = { uTiempoAgua: opts.tiempo || { value: 0 }, uFlujo: { value: new THREE.Vector2(...(opts.flujo || [0.2, -0.3])) } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'varying vec3 vPosLava;\n' + sh.vertexShader
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vPosLava = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform float uTiempoAgua; uniform vec2 uFlujo; varying vec3 vPosLava;
      float ruidoLava(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
    ` + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec2 q = vPosLava.xz * 0.18 + uFlujo * uTiempoAgua * 0.05;
          float n = ruidoLava(q) * 0.6 + ruidoLava(q * 2.7 + 3.1) * 0.4;
          totalEmissiveRadiance *= mix(0.25, 1.3, smoothstep(0.35, 0.75, n)); // costra oscura y vetas al rojo
        }`);
  };
  m.customProgramCacheKey = () => 'lava-v1';
  return m;
}
