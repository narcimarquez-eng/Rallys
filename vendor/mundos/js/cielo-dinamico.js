// Cielo dinámico físico y volumétrico para Escena3D y Creador de Pueblos:
// - Dispersión atmosférica Rayleigh + Mie acoplada al bioma y al color del horizonte
// - Disco solar HDR con corona (interactúa con UnrealBloomPass y ACESFilmic)
// - 2 capas de nubes animadas en tiempo real (cúmulos con iluminación direccional + cirros altos)
// - Noche viva con estrellas centelleantes en esfera 3D, Vía Láctea sutil y luna con halo
// Compatible con WebGL2 (GLSL ES 3.00) y con EntornoAgua (PMREM + reflejos del agua).
import * as THREE from 'three';

const PALETAS_BIOMA = {
  templado: {
    cenitDia: '#1f5ea8',
    horizonteDia: '#a8cbe8',
    cenitOcaso: '#202b58',
    horizonteOcaso: '#f28c4b',
    cenitNoche: '#050a18',
    horizonteNoche: '#111d36',
    tinteNube: '#ffffff'
  },
  mediterraneo: {
    cenitDia: '#1658b2',
    horizonteDia: '#b5d6ee',
    cenitOcaso: '#262b5c',
    horizonteOcaso: '#f5954e',
    cenitNoche: '#050b1a',
    horizonteNoche: '#13223e',
    tinteNube: '#fffdf8'
  },
  desierto: {
    cenitDia: '#2965a6',
    horizonteDia: '#e6cfa8',
    cenitOcaso: '#36274a',
    horizonteOcaso: '#f58442',
    cenitNoche: '#070a16',
    horizonteNoche: '#1d1c2e',
    tinteNube: '#fff3df'
  },
  nevado: {
    cenitDia: '#2c629c',
    horizonteDia: '#cfe0ee',
    cenitOcaso: '#252e54',
    horizonteOcaso: '#e89b82',
    cenitNoche: '#060c1c',
    horizonteNoche: '#152540',
    tinteNube: '#f5f9ff'
  },
  otono: {
    cenitDia: '#2d6196',
    horizonteDia: '#d4c8b4',
    cenitOcaso: '#2b2448',
    horizonteOcaso: '#ee8145',
    cenitNoche: '#060a16',
    horizonteNoche: '#171f33',
    tinteNube: '#fff6eb'
  },
  volcanico: {
    cenitDia: '#393740',
    horizonteDia: '#8a6b5c',
    cenitOcaso: '#291a24',
    horizonteOcaso: '#d95830',
    cenitNoche: '#0b080d',
    horizonteNoche: '#281719',
    tinteNube: '#d4c1b6'
  }
};

const VS = /* glsl */`
  varying highp vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + position * 100.0, 1.0);
    gl_Position = p.xyww;
  }`;

const FS = /* glsl */`
  precision highp float;

  uniform float uTiempo;
  uniform float uDia;
  uniform float uOcaso;
  uniform float uNubes;
  uniform float uNiebla;
  uniform float uBrillo;
  uniform float uRealismo;
  uniform vec3 uDirSol;
  uniform vec3 uColorSol;
  uniform vec3 uHorizonte;
  uniform vec3 uCenitDia;
  uniform vec3 uHorizonteDia;
  uniform vec3 uCenitOcaso;
  uniform vec3 uHorizonteOcaso;
  uniform vec3 uCenitNoche;
  uniform vec3 uHorizonteNoche;
  uniform vec3 uTinteNube;

  varying highp vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float hash31(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p, p.yxz + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float ruido2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // FBM rotado para nubes esponjosas sin artefactos de rejilla
  float fbmNube(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * ruido2(p);
      p = rot * p * 2.04 + vec2(17.3, 9.2);
      a *= 0.5;
    }
    return v;
  }

  float fbmCirro(vec2 p) {
    float v = 0.0;
    float a = 0.55;
    mat2 rot = mat2(0.86, -0.50, 0.50, 0.86);
    for (int i = 0; i < 4; i++) {
      v += a * ruido2(p);
      p = rot * p * 2.18 + vec2(5.1, 13.7);
      a *= 0.48;
    }
    return v;
  }

  // Densidad de cúmulos en un punto del plano celeste
  float densidadCumulo(vec2 uv, float cobertura, float t) {
    vec2 viento = vec2(t * 0.011, t * 0.0045);
    vec2 q = uv + viento;
    // Domain warp suave para siluetas orgánicas
    vec2 warp = vec2(
      fbmNube(q * 0.55 + vec2(2.4, 1.7)),
      fbmNube(q * 0.55 + vec2(7.1, 4.3))
    );
    float base = fbmNube(q + (warp - 0.5) * 0.85);
    float detalle = ruido2(q * 4.2 - viento * 1.6);
    float n = base * 0.82 + detalle * 0.18;
    float umbral = mix(0.76, 0.28, clamp(cobertura, 0.0, 1.0));
    return smoothstep(umbral, umbral + 0.34, n);
  }

  // Cielo estrellado 3D en celda cúbica proyectada (sin costuras ni estiramiento en los polos)
  vec3 estrellasYLactea(vec3 d, float t, float noche) {
    if (noche <= 0.01 || d.y < -0.02) return vec3(0.0);
    vec3 res = vec3(0.0);

    // 2 capas de estrellas (brillantes + tenues)
    vec3 g1 = floor(d * 175.0);
    float h1 = hash31(g1);
    if (h1 > 0.992) {
      vec3 centro = normalize(g1 + 0.5 + (vec3(hash31(g1 + 1.1), hash31(g1 + 2.3), hash31(g1 + 3.7)) - 0.5) * 0.6);
      float dist = length(d - centro) * 175.0;
      float punto = smoothstep(0.42, 0.0, dist);
      float parpadeo = 0.72 + 0.28 * sin(t * (1.8 + fract(h1 * 73.1) * 3.4) + h1 * 120.0);
      vec3 tempCol = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.90, 0.75), fract(h1 * 41.7));
      res += tempCol * punto * parpadeo * 1.45;
    }

    vec3 g2 = floor(d * 310.0);
    float h2 = hash31(g2 + 19.3);
    if (h2 > 0.9945) {
      vec3 centro = normalize(g2 + 0.5);
      float dist = length(d - centro) * 310.0;
      float punto = smoothstep(0.45, 0.0, dist);
      float parpadeo = 0.8 + 0.2 * sin(t * 2.1 + h2 * 80.0);
      res += vec3(0.82, 0.88, 1.0) * punto * parpadeo * 0.65;
    }

    // Banda suave de Vía Láctea inclinada
    vec3 ejeGal = normalize(vec3(0.42, 0.68, -0.60));
    float distPlano = abs(dot(d, ejeGal));
    float banda = exp(-distPlano * distPlano * 22.0);
    float polvo = fbmCirro(d.xz / (d.y + 0.45) * 2.2 + vec2(3.1, 1.4));
    res += vec3(0.10, 0.14, 0.24) * banda * smoothstep(0.28, 0.78, polvo) * 0.65;

    float sobreHoriz = smoothstep(0.0, 0.22, d.y);
    return res * noche * sobreHoriz;
  }

  void main() {
    vec3 d = normalize(vDir);
    vec3 sol = normalize(uDirSol);
    float cosSol = dot(d, sol);

    // En modo Sin Realismo (lado izquierdo del comparador dividido): degradado simple limpio
    if (uRealismo < 0.5) {
      vec3 plano = mix(uHorizonte, uCenitDia * (0.25 + 0.75 * uDia), smoothstep(0.0, 0.75, max(d.y, 0.0)));
      gl_FragColor = vec4(plano, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    float noche = clamp(1.0 - uDia, 0.0, 1.0);
    float oro = clamp(uOcaso, 0.0, 1.0);
    float elev = max(d.y, 0.0);

    // 1. Gradiente atmosférico físico (Rayleigh): cenit -> horizonte según hora y bioma
    vec3 cenit = mix(uCenitNoche, uCenitDia, uDia);
    cenit = mix(cenit, uCenitOcaso, oro * 0.85);
    vec3 horiz = mix(uHorizonteNoche, uHorizonteDia, uDia);
    horiz = mix(horiz, uHorizonteOcaso, oro * 0.92);

    float curvaRayleigh = pow(1.0 - elev, 2.35);
    vec3 cielo = mix(cenit, horiz, curvaRayleigh);

    // Cinturón cálido de horizonte en amanecer/atardecer (arrebol direccional + Belt of Venus opuesto)
    if (oro > 0.01) {
      float franja = exp(-pow(elev * 5.8, 1.6));
      float haciaSol = smoothstep(-0.3, 0.95, cosSol);
      vec3 arrebol = mix(vec3(0.55, 0.34, 0.56), vec3(1.15, 0.46, 0.16), haciaSol);
      cielo += arrebol * franja * oro * 0.48;
    }

    // 2. Dispersión Mie (halo solar) + Disco solar HDR (activa Bloom suavemente)
    float solArriba = smoothstep(-0.08, 0.06, sol.y);
    if (solArriba > 0.001) {
      float mieAmplio = pow(max(cosSol, 0.0), 6.0) * (0.22 + 0.48 * oro);
      float mieCorona = pow(max(cosSol, 0.0), 64.0) * (0.55 + 0.65 * oro);
      float disco = smoothstep(0.99905, 0.99972, cosSol);
      vec3 colHalo = mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.52, 0.22), oro);
      cielo += colHalo * (mieAmplio + mieCorona) * solArriba * (0.35 + 0.65 * uDia);
      // Disco solar HDR (luminancia > 2.0 para que UnrealBloomPass dibuje un halo natural)
      cielo += uColorSol * disco * (3.2 + 1.6 * oro) * solArriba * smoothstep(-0.02, 0.04, d.y);
    }

    // 3. Cielo nocturno: estrellas centelleantes, Vía Láctea y Luna con halo
    if (noche > 0.01) {
      cielo += estrellasYLactea(d, uTiempo, noche) * (1.0 - clamp(uNubes * 0.75, 0.0, 0.75));
      vec3 dirLuna = normalize(vec3(-sol.x * 0.8 + 0.25, max(0.32, -sol.y * 0.75 + 0.38), -sol.z * 0.8 - 0.18));
      float cosLuna = dot(d, dirLuna);
      float haloLuna = pow(max(cosLuna, 0.0), 28.0) * 0.28 + pow(max(cosLuna, 0.0), 6.0) * 0.08;
      float discoLuna = smoothstep(0.99925, 0.99968, cosLuna);
      float crater = 0.82 + 0.18 * ruido2(d.xz * 95.0 + d.y * 40.0);
      cielo += vec3(0.68, 0.78, 0.96) * haloLuna * noche * smoothstep(-0.02, 0.1, d.y);
      cielo += vec3(1.35, 1.42, 1.55) * crater * discoLuna * noche * smoothstep(0.0, 0.05, d.y);
    }

    // 4. Nubes animadas en 2 capas (solo por encima del horizonte, con perspectiva realista)
    if (uNubes > 0.01 && d.y > 0.005) {
      float persp = 1.0 / (d.y + 0.16);
      vec2 uvCielo = d.xz * persp;
      float atenHoriz = smoothstep(0.015, 0.22, d.y);

      // Capa A: Cirros altos translúcidos (se mueven más despacio)
      vec2 uvCirro = uvCielo * vec2(0.55, 1.05) + vec2(uTiempo * 0.0042, -uTiempo * 0.0018);
      float cirro = fbmCirro(uvCirro);
      float mCirro = smoothstep(mix(0.76, 0.42, uNubes), 0.92, cirro) * atenHoriz * 0.42;
      vec3 colCirro = mix(vec3(0.14, 0.19, 0.30), vec3(0.98, 0.99, 1.0), uDia);
      colCirro = mix(colCirro, vec3(1.15, 0.68, 0.42), oro * (0.55 + 0.45 * max(cosSol, 0.0)));
      colCirro *= uTinteNube;
      cielo = mix(cielo, colCirro, mCirro);

      // Capa B: Cúmulos volumétricos con iluminación direccional y borde plateado (silver-lining)
      vec2 uvCum = uvCielo * 0.72;
      float dens = densidadCumulo(uvCum, uNubes, uTiempo);
      if (dens > 0.005) {
        // Paso direccional hacia el sol en el plano de las nubes para auto-sombreado realista
        vec2 pasoSol = normalize(sol.xz + vec2(0.0001)) * 0.14;
        float densSol = densidadCumulo(uvCum + pasoSol, uNubes, uTiempo);
        float luzDir = clamp(1.0 - (densSol - dens) * 1.45, 0.18, 1.0);
        // Dispersión frontal (Henyey-Greenstein simplificado): bordes iluminados cerca del sol
        float silverLining = pow(max(cosSol, 0.0), 7.0) * (1.0 - dens * 0.68) * (0.55 + 0.75 * oro) * solArriba;

        vec3 nubeLuz = mix(vec3(0.18, 0.23, 0.34), vec3(1.02, 1.01, 0.99), uDia);
        nubeLuz = mix(nubeLuz, vec3(1.22, 0.66, 0.34), oro * 0.92);
        vec3 nubeSombra = mix(vec3(0.06, 0.09, 0.16), vec3(0.46, 0.54, 0.66), uDia);
        nubeSombra = mix(nubeSombra, vec3(0.32, 0.24, 0.36), oro * 0.85);

        vec3 colCum = mix(nubeSombra, nubeLuz, smoothstep(0.15, 0.95, luzDir));
        colCum += mix(vec3(1.0, 0.96, 0.86), vec3(1.25, 0.64, 0.28), oro) * silverLining * (0.4 + 0.6 * uDia);
        colCum *= uTinteNube;

        // Las nubes cercanas al horizonte toman el color atmosférico (perspectiva aérea)
        colCum = mix(horiz, colCum, 0.35 + 0.65 * atenHoriz);
        float alphaCum = clamp(dens * atenHoriz * 0.94, 0.0, 0.95);
        cielo = mix(cielo, colCum, alphaCum);
      }
    }

    // Escalado de radiancia HDR del cielo/nubes según la exposición de la escena
    cielo *= uBrillo;

    // 5. Fusión exacta con la niebla del horizonte (sin costura con el terreno lejano)
    float bruma = mix(0.18, 0.55, clamp(uNiebla, 0.0, 1.0));
    float mezclaHoriz = smoothstep(-0.02, 0.14 + bruma * 0.18, d.y);
    cielo = mix(uHorizonte, cielo, mix(0.15, 1.0, mezclaHoriz));
    cielo = mix(uHorizonte, cielo, smoothstep(-0.06, 0.01, d.y));

    gl_FragColor = vec4(max(cielo, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class CieloDinamico {
  constructor(opts) {
    const pal = PALETAS_BIOMA.templado;
    this.uniforms = {
      uTiempo: { value: 0 },
      uDia: { value: 1 },
      uOcaso: { value: 0 },
      uNubes: { value: 0.45 },
      uNiebla: { value: 0.35 },
      uBrillo: { value: (opts && opts.brillo != null) ? opts.brillo : 2.1 },
      uRealismo: { value: 1 },
      uDirSol: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
      uColorSol: { value: new THREE.Color('#fff4e0') },
      uHorizonte: { value: new THREE.Color('#bcd3e6') },
      uCenitDia: { value: new THREE.Color(pal.cenitDia) },
      uHorizonteDia: { value: new THREE.Color(pal.horizonteDia) },
      uCenitOcaso: { value: new THREE.Color(pal.cenitOcaso) },
      uHorizonteOcaso: { value: new THREE.Color(pal.horizonteOcaso) },
      uCenitNoche: { value: new THREE.Color(pal.cenitNoche) },
      uHorizonteNoche: { value: new THREE.Color(pal.horizonteNoche) },
      uTinteNube: { value: new THREE.Color(pal.tinteNube) }
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VS,
      fragmentShader: FS,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: true
    });

    this.malla = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.malla.frustumCulled = false;
    this.malla.renderOrder = -1000;
    this.malla.name = 'cielo-dinamico';
    this.bioma = 'templado';
    this.firma = 'dinamico';
  }

  ajustar(opts) {
    if (!opts) return;
    const u = this.uniforms;
    if (opts.dia != null) u.uDia.value = THREE.MathUtils.clamp(opts.dia, 0, 1);
    if (opts.ocaso != null) u.uOcaso.value = THREE.MathUtils.clamp(opts.ocaso, 0, 1);
    if (opts.nubes != null) u.uNubes.value = THREE.MathUtils.clamp(opts.nubes, 0, 1);
    if (opts.niebla != null) u.uNiebla.value = THREE.MathUtils.clamp(opts.niebla, 0, 1);
    if (opts.brillo != null) u.uBrillo.value = opts.brillo;
    if (opts.realismo != null) u.uRealismo.value = opts.realismo ? 1 : 0;
    if (opts.dirSol) u.uDirSol.value.copy(opts.dirSol).normalize();
    if (opts.colorSol) u.uColorSol.value.copy(opts.colorSol);
    if (opts.horizonte) u.uHorizonte.value.copy(opts.horizonte);
    if (opts.bioma && opts.bioma !== this.bioma) {
      this.bioma = opts.bioma;
      const pal = PALETAS_BIOMA[opts.bioma] || PALETAS_BIOMA.templado;
      u.uCenitDia.value.set(pal.cenitDia);
      u.uHorizonteDia.value.set(pal.horizonteDia);
      u.uCenitOcaso.value.set(pal.cenitOcaso);
      u.uHorizonteOcaso.value.set(pal.horizonteOcaso);
      u.uCenitNoche.value.set(pal.cenitNoche);
      u.uHorizonteNoche.value.set(pal.horizonteNoche);
      u.uTinteNube.value.set(pal.tinteNube);
    }
    this.firma = [
      'din',
      this.bioma,
      u.uDia.value.toFixed(2),
      u.uOcaso.value.toFixed(2),
      u.uNubes.value.toFixed(2),
      u.uDirSol.value.x.toFixed(2),
      u.uDirSol.value.y.toFixed(2)
    ].join(':');
  }

  actualizar(tiempo) {
    this.uniforms.uTiempo.value = tiempo;
  }

  // Copia para reflejos del agua e IBL PMREM (comparte el material y los uniforms)
  copia() {
    const m = new THREE.Mesh(this.malla.geometry, this.malla.material);
    m.frustumCulled = false;
    return m;
  }
}
