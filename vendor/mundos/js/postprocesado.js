// Pipeline de postprocesado real (EffectComposer: SSAO + UnrealBloom + OutputPass + Color Grading / Vignette)
// + comparador interactivo en pantalla dividida (Sin Realismo vs Fotorrealista) en tiempo real.
// Reutilizable por el Editor, el Visor, el Creador de Pueblos y cualquier juego basado en Escena3D.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

let _softwareGlCache = null;
export function detectarSoftwareWebGL() {
  if (_softwareGlCache !== null) return _softwareGlCache;
  try {
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl');
    if (!gl) { _softwareGlCache = true; return true; }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    _softwareGlCache = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch (e) {
    _softwareGlCache = false;
  }
  return _softwareGlCache;
}

// Shader ligero de Color Grading cinematográfico + Vignette sutil (se aplica tras OutputPass en espacio sRGB)
const GradacionVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.22 },
    uContraste: { value: 1.04 },
    uSaturacion: { value: 1.06 },
    uCalidez: { value: 0.02 } // positivo en atardecer, ligeramente negativo de noche
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uVignette, uContraste, uSaturacion, uCalidez;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      // Contraste suave en curva S alrededor de gris medio
      col = (col - 0.5) * uContraste + 0.5;
      // Saturación equilibrada (luma Rec.709)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturacion);
      // Split-toning sutil: sombras ligeramente frías, luces cálidas según hora del día
      vec3 tinteSombras = vec3(0.97, 0.99, 1.03);
      vec3 tinteLuces = vec3(1.0 + uCalidez * 1.4, 1.0 + uCalidez * 0.4, 1.0 - uCalidez * 1.1);
      col *= mix(tinteSombras, tinteLuces, smoothstep(0.18, 0.82, luma));
      // Vignette delicado en bordes
      vec2 p = vUv - 0.5;
      float vig = 1.0 - dot(p, p) * 1.65 * uVignette;
      col *= clamp(vig, 0.65, 1.0);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
    }`
};

export class PipelinePostprocesado {
  constructor(renderer, scene, camara, opts) {
    this.renderer = renderer;
    this.scene = scene;
    this.camara = camara;
    this.o = Object.assign({
      activo: true,
      bloom: true,
      ssao: false,
      vignette: true
    }, opts || {});

    this.softwareGl = detectarSoftwareWebGL();
    this.composer = null;
    this.renderPass = null;
    this.ssaoPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.gradePass = null;
    this._ancho = 0;
    this._alto = 0;
    this._pr = 0;
    this._falloComposer = false;

    if (!this.softwareGl) this._inicializar();
  }

  _inicializar() {
    try {
      const size = new THREE.Vector2();
      this.renderer.getSize(size);
      const w = Math.max(2, Math.floor(size.x));
      const h = Math.max(2, Math.floor(size.y));

      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);

      this.renderPass = new RenderPass(this.scene, this.camara);
      this.composer.addPass(this.renderPass);

      // SSAO en espacio de pantalla (esquinas de edificios, calles, rocas y vegetación)
      this.ssaoPass = new SSAOPass(this.scene, this.camara, w, h);
      this.ssaoPass.kernelRadius = 11;
      this.ssaoPass.minDistance = 0.0035;
      this.ssaoPass.maxDistance = 0.075;
      this.ssaoPass.enabled = !!this.o.ssao;
      this.composer.addPass(this.ssaoPass);

      // Bloom sutil para farolas, destellos del agua, cristales y horizonte en hora dorada
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2))),
        0.26, // strength suave (no quema la escena de día)
        0.45, // radius
        0.88  // threshold
      );
      this.bloomPass.enabled = !!this.o.bloom;
      this.composer.addPass(this.bloomPass);

      // OutputPass aplica ACESFilmicToneMapping y conversión a SRGBColorSpace correctamente en Three.js r155+
      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);

      // Color grading y vignette cinematográfico muy limpio
      this.gradePass = new ShaderPass(GradacionVignetteShader);
      this.gradePass.enabled = !!this.o.vignette;
      this.composer.addPass(this.gradePass);

      this._ancho = w;
      this._alto = h;
      this._pr = this.renderer.getPixelRatio();
    } catch (err) {
      console.warn('EffectComposer no disponible, se usa render directo:', err);
      this._falloComposer = true;
      this.composer = null;
    }
  }

  configurar(params) {
    if (!params) return;
    if (params.activo !== undefined) this.o.activo = !!params.activo;
    if (params.bloom !== undefined) this.o.bloom = !!params.bloom;
    if (params.ssao !== undefined) this.o.ssao = !!params.ssao;
    if (params.vignette !== undefined) this.o.vignette = !!params.vignette;

    if (this.ssaoPass) this.ssaoPass.enabled = this.o.activo && this.o.ssao;
    if (this.bloomPass) {
      this.bloomPass.enabled = this.o.activo && this.o.bloom;
      if (params.bloomFuerza != null) this.bloomPass.strength = params.bloomFuerza;
      if (params.bloomUmbral != null) this.bloomPass.threshold = params.bloomUmbral;
    }
    if (this.gradePass) {
      this.gradePass.enabled = this.o.activo && this.o.vignette;
      if (params.calidez != null) this.gradePass.uniforms.uCalidez.value = params.calidez;
      if (params.vignetteFuerza != null) this.gradePass.uniforms.uVignette.value = params.vignetteFuerza;
    }
  }

  actualizarAtmosfera(dia, ocaso) {
    const d = dia == null ? 1 : dia;
    const oc = ocaso == null ? 0 : ocaso;
    if (this.bloomPass) {
      // De noche y al atardecer el bloom resalta suavemente farolas, agua y sol bajo
      this.bloomPass.strength = 0.22 + 0.16 * oc + 0.18 * (1 - d);
      this.bloomPass.threshold = 0.90 - 0.14 * (1 - d) - 0.08 * oc;
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uCalidez.value = 0.015 + 0.055 * oc - 0.03 * (1 - d);
      this.gradePass.uniforms.uVignette.value = 0.18 + 0.10 * (1 - d) + 0.05 * oc;
    }
  }

  sincronizarTamano(camara) {
    if (camara && camara !== this.camara) {
      this.camara = camara;
      if (this.renderPass) this.renderPass.camera = camara;
      if (this.ssaoPass) this.ssaoPass.camera = camara;
    }
    if (!this.composer) return;
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const w = Math.max(2, Math.floor(size.x));
    const h = Math.max(2, Math.floor(size.y));
    const pr = this.renderer.getPixelRatio();
    if (w !== this._ancho || h !== this._alto || pr !== this._pr) {
      this._ancho = w;
      this._alto = h;
      this._pr = pr;
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      if (this.bloomPass) this.bloomPass.resolution.set(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
      if (this.ssaoPass) this.ssaoPass.setSize(w, h);
    }
  }

  usaComposer() {
    return !!(this.composer && !this._falloComposer && !this.softwareGl && this.o.activo && (this.o.bloom || this.o.ssao || this.o.vignette));
  }

  render(camara) {
    const cam = camara || this.camara;
    if (!cam) return;
    this.sincronizarTamano(cam);
    if (this.usaComposer()) {
      try {
        this.composer.render();
        return;
      } catch (e) {
        console.warn('Error en EffectComposer, volviendo a render directo:', e);
        this._falloComposer = true;
      }
    }
    this.renderer.render(this.scene, cam);
  }

  // Render en pantalla dividida:
  // Derecha (split..1) = Fotorrealista (con EffectComposer); Izquierda (0..split) = Sin Realismo (scissor en vivo)
  renderDividido(camara, split01, aplicarSinRealismo, restaurarRealismo) {
    const cam = camara || this.camara;
    if (!cam) return;
    const frac = THREE.MathUtils.clamp(split01 == null ? 0.5 : split01, 0.02, 0.98);
    // 1) Pasada fotorrealista completa (para que Bloom / SSAO / OutputPass no tengan cortes en el framebuffer)
    this.render(cam);

    // 2) Pasada Sin Realismo recortada con scissor sobre la mitad izquierda
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const w = Math.max(2, Math.floor(size.x));
    const h = Math.max(2, Math.floor(size.y));
    const sx = Math.max(1, Math.floor(w * frac));

    if (aplicarSinRealismo) aplicarSinRealismo();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setScissorTest(true);
    this.renderer.setScissor(0, 0, sx, h);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, cam);
    this.renderer.setScissorTest(false);
    this.renderer.autoClear = prevAutoClear;
    if (restaurarRealismo) restaurarRealismo();
  }

  dispose() {
    if (this.ssaoPass && this.ssaoPass.dispose) this.ssaoPass.dispose();
    if (this.bloomPass && this.bloomPass.dispose) this.bloomPass.dispose();
    if (this.composer && this.composer.dispose) this.composer.dispose();
    this.composer = null;
  }
}

// ---------------------------------------------------------------------------
// Overlay arrastrable de pantalla dividida (Antes / Después) para Editor, Visor y Pueblos
// ---------------------------------------------------------------------------
export function crearOverlayComparador(contenedor, alCambiar) {
  const capa = document.createElement('div');
  capa.className = 'comparador-split';
  capa.hidden = true;
  Object.assign(capa.style, {
    position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '11', overflow: 'hidden', userSelect: 'none'
  });

  const linea = document.createElement('div');
  Object.assign(linea.style, {
    position: 'absolute', top: '0', bottom: '0', left: '50%', width: '2px',
    background: 'rgba(255,255,255,0.9)', boxShadow: '0 0 12px rgba(0,0,0,0.75)',
    transform: 'translateX(-1px)', pointerEvents: 'auto', cursor: 'ew-resize'
  });

  const asa = document.createElement('div');
  asa.textContent = '◀ ▶';
  Object.assign(asa.style, {
    position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
    padding: '7px 11px', borderRadius: '999px', background: 'rgba(15, 23, 42, 0.92)',
    color: '#f8fafc', border: '1px solid rgba(255,255,255,0.45)', fontSize: '12px', fontWeight: '700',
    whiteSpace: 'nowrap', boxShadow: '0 4px 16px rgba(0,0,0,0.65)', touchAction: 'none', cursor: 'ew-resize'
  });
  linea.appendChild(asa);

  const etiIzq = document.createElement('div');
  etiIzq.textContent = '⬜ Sin Realismo';
  Object.assign(etiIzq.style, {
    position: 'absolute', top: '12px', left: '12px', padding: '5px 10px', borderRadius: '6px',
    background: 'rgba(15, 23, 42, 0.82)', color: '#e2e8f0', border: '1px solid rgba(255,255,255,0.2)',
    fontSize: '12px', fontWeight: '600'
  });

  const etiDer = document.createElement('div');
  etiDer.textContent = '✨ Fotorrealista';
  Object.assign(etiDer.style, {
    position: 'absolute', top: '12px', right: '12px', padding: '5px 10px', borderRadius: '6px',
    background: 'rgba(15, 23, 42, 0.82)', color: '#fde68a', border: '1px solid rgba(250,204,21,0.45)',
    fontSize: '12px', fontWeight: '600'
  });

  capa.append(linea, etiIzq, etiDer);
  const pos = getComputedStyle(contenedor).position;
  if (pos === 'static') contenedor.style.position = 'relative';
  contenedor.appendChild(capa);

  let activo = false;
  let split = 0.5;
  let arrastreId = null;

  const moverA = clientX => {
    const r = contenedor.getBoundingClientRect();
    split = THREE.MathUtils.clamp((clientX - r.left) / Math.max(1, r.width), 0.04, 0.96);
    linea.style.left = (split * 100).toFixed(2) + '%';
    if (alCambiar) alCambiar(activo, split);
  };

  linea.addEventListener('pointerdown', e => {
    arrastreId = e.pointerId;
    linea.setPointerCapture(e.pointerId);
    e.stopPropagation();
    moverA(e.clientX);
  });
  linea.addEventListener('pointermove', e => {
    if (e.pointerId !== arrastreId) return;
    e.stopPropagation();
    moverA(e.clientX);
  });
  const fin = e => { if (e.pointerId === arrastreId) arrastreId = null; };
  linea.addEventListener('pointerup', fin);
  linea.addEventListener('pointercancel', fin);

  return {
    get activo() { return activo; },
    get split() { return split; },
    setActivo(v) {
      activo = !!v;
      capa.hidden = !activo;
      if (alCambiar) alCambiar(activo, split);
    },
    setSplit(s) {
      split = THREE.MathUtils.clamp(s, 0.04, 0.96);
      linea.style.left = (split * 100).toFixed(2) + '%';
      if (alCambiar) alCambiar(activo, split);
    },
    dispose() { capa.remove(); }
  };
}
