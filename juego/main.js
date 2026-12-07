// Rallys: elige escenario (de Mundos-) y coche (de Hacer coches), sal desde «inicio» y haz las vueltas pasando los
// controles en orden. El escenario se dibuja con el mismo código que el visor de Mundos- (vendor/mundos).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Grabadora, codificar, decodificar, Fantasma } from './fantasma.js';
import { versionEscenario, configOnline, mejorLocal, guardarLocal, clasificacion, fantasmaOnline, subirVuelta } from './clasificacion.js';
import { Escena3D } from '../vendor/mundos/js/escena-3d.js';
import { EscenaMoguer, resolverMoguerBase } from './moguer-escena.js';
import { Pista, SUPERFICIES } from './pista.js';
import { PistaMoguer } from './moguer-pista.js';
import { Coche, PARAMS_BASE } from './coche.js';
import { PREPARACIONES, admitePreparacion, datosPreparados, separarId } from './preparacion.js';
import { Obstaculos } from './obstaculos.js';
import { ObstaculosMoguer } from './moguer-obstaculos.js';
import { cargarCoche, colocarCoche } from './modelo-coche.js';
import { Cronometro, fmt, leerRecords } from './cronometro.js';
import { Camaras } from './camaras.js';
import { Controles } from './controles.js';
import { Sonido } from './sonido.js';
import { Particulas } from './particulas.js';
import { Marcas, anchoNeumatico } from './marcas.js';
import { Tiempo, TIEMPOS } from './tiempo.js';
import { registrarCircuitosRallys } from './circuitos.js';
import { Presas } from './presa.js';
import { LucesCoche, lucesAutomaticas, MODOS_LUCES } from './luces.js';
import { generarCoche, cocheDelCreador, abrirCreador, fotoCoche, semillaNueva, esSemillaMoto, barras } from './generador-coche.js';
import { Sala, codigoNuevo, normalizarCodigo, idNuevo } from './sala.js';
import { Rival, ESTADO, FASE, COLORES, ordenar } from './rivales.js';
import { ponerPegatinas } from './pegatinas.js';
import { Publico } from './publico.js';

const E = registrarCircuitosRallys(window.Escenario), A = window.Almacen; // (+ los circuitos de Rallys: dunas, islas, delta…)
const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;
const RAIZ = new URL('../', import.meta.url); // carpeta del juego (la página tiene <base> en vendor/mundos)
const url = r => new URL(r, RAIZ).href;
const params = new URLSearchParams(location.search);

// Preferencias
const prefs = { escenario: null, coche: 'retro', vueltas: 3, camara: 'persecucion', calidad: matchMedia('(pointer: coarse)').matches ? 'baja' : 'media', hora: '', sonido: true, tactil: null, garaje: [], piloto: '', rivales: {}, versiones: {} };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('rallys.prefs') || '{}')); } catch (e) { /* nada */ }
// Tu dorsal y el color de tus pegatinas (al azar la primera vez) y si hay público en la carretera
if (!(prefs.dorsal >= 1 && prefs.dorsal <= 99)) prefs.dorsal = 2 + Math.floor(Math.random() * 97);
if (!/^#[0-9a-f]{6}$/i.test(prefs.colorPegatinas || '')) prefs.colorPegatinas = ['#e8541e', '#1f6fd6', '#1e9e50', '#c0182b', '#7b3fd0', '#f0b400'][Math.floor(Math.random() * 6)];
if (prefs.publico === undefined) prefs.publico = true;
if (!PREPARACIONES[prefs.prep]) prefs.prep = 'wrc'; // preparación rally de los coches (preparacion.js)
if (!TIEMPOS[prefs.tiempo]) prefs.tiempo = 'seco'; // seco, lluvia o tormenta (tiempo.js)
if (!['altas', 'medias', 'no'].includes(prefs.ayudas)) prefs.ayudas = 'altas'; // ayudas a la conducción (coche.js, AYUDAS)
const guardarPrefs = () => { try { localStorage.setItem('rallys.prefs', JSON.stringify(prefs)); } catch (e) { /* nada */ } };
const esTactil = () => prefs.tactil != null ? prefs.tactil : matchMedia('(pointer: coarse)').matches;

function aviso(t, ms) {
  const d = document.createElement('div'); d.textContent = t; $('avisos').appendChild(d);
  setTimeout(() => d.remove(), ms || 4000);
}

// ---------------------------------------------------------------------------
// three.js
// ---------------------------------------------------------------------------
const lienzo = $('lienzo');
const renderer = new THREE.WebGLRenderer({ antialias: prefs.calidad !== 'baja', powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.type = THREE.PCFShadowMap;
lienzo.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camara = new THREE.PerspectiveCamera(62, 1, 0.3, 30000);
function redimensionar() {
  const r = lienzo.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camara.aspect = r.width / Math.max(1, r.height); camara.updateProjectionMatrix();
  if (particulas) particulas.setAlto(r.height);
}
new ResizeObserver(redimensionar).observe(lienzo);
function aplicarCalidad() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, prefs.calidad === 'alta' ? 2 : prefs.calidad === 'media' ? 1.5 : 1));
  renderer.shadowMap.enabled = prefs.calidad !== 'baja';
}
aplicarCalidad();

// ---------------------------------------------------------------------------
// Estado de la partida
// ---------------------------------------------------------------------------
let esc = null, escena = null, pista = null, obstaculos = null, coche = null, modelo = null, crono = null, camaras = null, particulas = null;
let datosCoche = null, fuenteEsc = null, modelosEsc = {}, escalaModelo = 1;
let estado = 'menu'; // menu · carga · cuenta · carrera · fin · libre
let pausado = false, tCuenta = 0, acumulado = 0;
const controles = new Controles($('tactil'));
controles._tactil($('botones-hud')); // 🎥 ↺ ⏸ de arriba, también con ratón
const sonido = new Sonido(); sonido.activo = prefs.sonido;
const PASO = 1 / 120;

// ---------------------------------------------------------------------------
// Menú
// ---------------------------------------------------------------------------
let indiceEsc = [], indiceCoches = [];
let elegidoEsc = null, elegidoCoche = null;

async function cargarIndices() {
  try { indiceEsc = await (await fetch(url('escenarios/indice.json'))).json(); } catch (e) { indiceEsc = []; }
  try { indiceCoches = await (await fetch(url('coches/indice.json'))).json(); } catch (e) { indiceCoches = []; }
  for (const c of indiceCoches) if (c.foto) c.foto = url(c.foto); // (rutas relativas a la carpeta del juego)
  // Coches generados con el creador de Hacer coches que se han quedado en el garaje (semilla, ficha y foto: el coche en
  // 3D se vuelve a construir con la semilla al correr)
  for (const g of prefs.garaje || []) if (g && g.semilla && g.ficha) indiceCoches.push(Object.assign(entradaGenerado(g.semilla, g.ficha, g.foto), { guardado: true }));
  // Circuitos aleatorios guardados (solo su tema y su semilla: el circuito se vuelve a generar igual)
  for (const id of prefs.circuitos || []) { const s = entradaAzar(id); if (s) indiceEsc.push(Object.assign(s, { guardado: true })); }
  // Escenarios guardados en el Creador (si el juego está publicado en el mismo sitio que Mundos-, comparten el almacén)
  let guardados = [];
  try { guardados = await Promise.race([A.listar(), new Promise(ok => setTimeout(() => ok([]), 1500))]); } catch (e) { guardados = []; }
  for (const g of guardados) indiceEsc.push({ id: 'almacen:' + g.id, nombre: g.nombre, desc: 'Guardado en el Creador de Escenarios · ' + (g.tam || '?') + ' m', icono: '💾', almacen: g.id });
}

// ---- Circuitos aleatorios (juego/circuitos.js): «azar:<tema>:<semilla>» ----
const MAX_CIRCUITOS = 8;
function entradaAzar(id) {
  const m = /^azar:([a-z]+):(\d+)$/.exec(id || ''); if (!m || !E.TEMAS_RALLYS[m[1]]) return null;
  const T = E.TEMAS_RALLYS[m[1]], semilla = +m[2];
  return { id, nombre: `${T.nombre} ${semilla}`, icono: T.icono, plantilla: 'rallys_' + m[1], semilla, azar: true,
    desc: `Circuito aleatorio · ${T.desc} (semilla ${semilla})` };
}
function circuitoAzar() {
  if (sala && !sala.soyAnfitrion) { aviso('En la sala, el circuito lo elige el anfitrión'); return; }
  const temas = Object.keys(E.TEMAS_RALLYS), tema = $('sel-tema-azar').value || temas[Math.floor(Math.random() * temas.length)];
  const s = entradaAzar(`azar:${tema}:${1 + Math.floor(Math.random() * 999998)}`);
  indiceEsc = indiceEsc.filter(x => !x.azar || x.guardado); // el nuevo sustituye al aleatorio sin guardar
  indiceEsc.push(s); elegidoEsc = s; prefs.escenario = s.id; guardarPrefs(); pintarMenu();
  aviso(`${s.icono} Nuevo circuito: ${s.nombre} (se construye al empezar: unos segundos)`, 3500);
}
function guardarCircuito(s) {
  s.guardado = true;
  prefs.circuitos = [...(prefs.circuitos || []).filter(x => x !== s.id), s.id];
  while (prefs.circuitos.length > MAX_CIRCUITOS) { const fuera = prefs.circuitos.shift(); if (fuera !== (elegidoEsc && elegidoEsc.id)) indiceEsc = indiceEsc.filter(x => x.id !== fuera); }
  guardarPrefs(); pintarMenu();
}
function quitarCircuito(s) {
  prefs.circuitos = (prefs.circuitos || []).filter(x => x !== s.id);
  indiceEsc = indiceEsc.filter(x => x !== s);
  if (elegidoEsc === s) { elegidoEsc = indiceEsc[0] || null; prefs.escenario = elegidoEsc && elegidoEsc.id; }
  guardarPrefs(); pintarMenu();
}

// ---- Coches generados al momento (juego/generador-coche.js) ----
const MAX_GENERADOS = 8;
let generando = null; // texto mientras se genera un coche
function entradaGenerado(semilla, f, foto) {
  const moto = esSemillaMoto(semilla);
  if (!f) return { id: 'gen:' + semilla, semilla, nombre: (moto ? 'Moto ' : 'Coche ') + semilla, desc: 'Generando…', icono: moto ? '🏍' : '🎲', datos: null, ficha: null, foto: '' };
  return { id: 'gen:' + semilla, semilla, nombre: f.nombre, desc: descGenerado(f),
    icono: moto ? '🏍' : '🎲', datos: f.datos, ficha: f, foto: foto || '' };
}
function descGenerado(f) {
  return f.moto ? `${f.tipo} · neumáticos ${f.neumaticos.toLowerCase()}` : `${f.tipo} · tracción ${f.traccion.toLowerCase()} · neumáticos ${f.neumaticos.toLowerCase()}`;
}
// ---- Preparación rally (preparacion.js): el coche del menú con el kit elegido ----
const variantes = new WeakMap();
function variante(c, kit) {
  kit = kit || prefs.prep;
  if (!c || kit === 'serie' || !PREPARACIONES[kit] || !admitePreparacion(c)) return c;
  let m = variantes.get(c); if (!m) variantes.set(c, m = {});
  if (!m[kit]) {
    const P = PREPARACIONES[kit];
    m[kit] = Object.assign({}, c, { id: c.id + '@' + kit, nombre: c.nombre + ' · ' + P.corto, base: c, kit, grupo: null, guardado: false,
      datos: c.datos ? datosPreparados(c.datos, kit, PARAMS_BASE) : null });
  }
  return m[kit];
}
// El coche con el que se corre: el elegido con su preparación
const cocheCarrera = () => variante(elegidoCoche);
// «retro@wrc», «gen:1234@safari», «gt4»… → la entrada (fija o generada) con su preparación
function cocheDeId(id) {
  const sep = separarId(id);
  const base = indiceCoches.find(x => x.id === sep.id) || (/^gen:\d+$/.test(sep.id || '') ? entradaGenerado(+sep.id.slice(4)) : null);
  return base ? (sep.kit ? variante(base, sep.kit) : base) : null;
}
// Genera el coche de esa semilla con el creador; se queda su grupo 3D para la carrera
async function construirGenerado(semilla) {
  const g = await generarCoche(semilla);
  const ficha = { nombre: g.nombre, datos: g.datos, tipo: g.tipo, neumaticos: g.neumaticos, traccion: g.traccion, color: g.color, barras: g.barras, moto: g.moto };
  let foto = '';
  try { foto = fotoCoche(g.grupo); } catch (e) { console.warn('Foto del coche', e); }
  return Object.assign(entradaGenerado(semilla, ficha, foto), { grupo: g.grupo });
}
async function nuevoGenerado(semilla, moto) {
  if (generando) return;
  if (typeof semilla === 'number') moto = esSemillaMoto(semilla);
  generando = `⏳ Generando ${moto ? 'una moto' : 'un coche'} con el creador de Hacer coches…`;
  pintarFicha();
  const t = setTimeout(() => { if (generando) { generando = '⏳ Abriendo el creador de coches (la primera vez tarda un poco)…'; pintarFicha(); } }, 1500);
  try {
    const c = await construirGenerado(typeof semilla === 'number' ? semilla : semillaNueva(moto));
    // el nuevo sustituye a los generados que no se han «guardado en el garaje»
    indiceCoches = indiceCoches.filter(x => !x.semilla || x.guardado);
    indiceCoches.push(c); elegidoCoche = c; prefs.coche = c.id; guardarPrefs();
  } catch (e) {
    console.error(e); aviso(`No se pudo generar ${moto ? 'la moto' : 'el coche'}: ` + e.message);
  } finally {
    clearTimeout(t); generando = null; pintarMenu();
  }
}
function guardarGenerado(c) {
  c.guardado = true;
  prefs.garaje = [...(prefs.garaje || []).filter(g => g.semilla !== c.semilla), { semilla: c.semilla, ficha: c.ficha, foto: c.foto }];
  while (prefs.garaje.length > MAX_GENERADOS) {
    const fuera = prefs.garaje.shift().semilla;
    if (fuera !== (elegidoCoche && elegidoCoche.semilla)) indiceCoches = indiceCoches.filter(x => x.semilla !== fuera);
  }
  guardarPrefs(); pintarMenu();
}
function quitarGenerado(c) {
  prefs.garaje = (prefs.garaje || []).filter(g => g.semilla !== c.semilla);
  indiceCoches = indiceCoches.filter(x => x !== c);
  if (elegidoCoche === c) { elegidoCoche = indiceCoches[0] || null; prefs.coche = elegidoCoche && elegidoCoche.id; }
  guardarPrefs(); pintarMenu();
}
function pintarFicha() {
  const d = $('ficha-coche'), c = elegidoCoche;
  $('btn-generar-coche').disabled = $('btn-generar-moto').disabled = !!generando;
  if (generando) { d.hidden = false; d.innerHTML = `<p class="generando">${generando}</p>`; return; }
  if (!c) { d.hidden = true; d.innerHTML = ''; return; }
  d.hidden = false;
  if (c.semilla && !c.ficha) { d.innerHTML = '<p class="generando">⏳ Generando…</p>'; return; }
  // preparación rally: la del menú, si el coche la admite
  const v = cocheCarrera(), admite = admitePreparacion(c);
  $('sel-prep').value = prefs.prep; $('sel-prep').disabled = !admite;
  $('nota-prep').textContent = !admite ? (c.datos && c.datos.moto) || (c.ficha && c.ficha.moto) ? 'Las motos van de serie' : 'Este va de serie' : v.kit ? 'Se monta con el creador al empezar (unos segundos)' : '';
  if (!c.ficha) { // coche fijo: solo las barras
    d.innerHTML = `<ul class="barras">${barras(v.datos || {}).map(b => `<li><span>${b.nombre}</span><i><s style="width:${b.valor * 10}%"></s></i><em>${b.texto}</em></li>`).join('')}</ul>`;
    return;
  }
  const f = c.ficha;
  d.innerHTML = `<div class="ficha-cabeza">${c.foto ? `<img src="${c.foto}" alt="">` : ''}<div><b>${esc_(c.nombre)}</b>
      <small>${esc_(descGenerado(f))}</small>
      <small class="semilla">Semilla ${c.semilla}</small></div></div>
    <ul class="barras">${(v.kit && v.datos ? barras(v.datos) : f.barras).map(b => `<li><span>${b.nombre}</span><i><s style="width:${b.valor * 10}%"></s></i><em>${b.texto}</em></li>`).join('')}</ul>
    <div class="fila-botones">
      <button data-f="otro">${f.moto ? '🏍 Generar otra' : '🎲 Generar otro'}</button>
      ${c.guardado ? '<button data-f="quitar">🗑 Quitar del garaje</button>' : '<button data-f="guardar">⭐ Guardar en el garaje</button>'}
    </div>`;
  d.querySelector('[data-f="otro"]').onclick = () => nuevoGenerado(undefined, !!f.moto);
  const g = d.querySelector('[data-f="guardar"]'); if (g) g.onclick = () => guardarGenerado(c);
  const q = d.querySelector('[data-f="quitar"]'); if (q) q.onclick = () => quitarGenerado(c);
}

function pintarMenu() {
  const recs = leerRecords();
  const le = $('lista-escenarios'); le.innerHTML = '';
  for (const s of indiceEsc) {
    const b = document.createElement('button'); b.className = 'tarjeta' + (elegidoEsc && elegidoEsc.id === s.id ? ' elegida' : '');
    const r = recs[s.id] && recs[s.id].vuelta;
    b.innerHTML = `<span class="icono">${s.icono || '🏞'}</span><b>${esc_(s.nombre)}</b><small>${esc_(s.desc || '')}</small>${r ? `<small>🏆 Mejor vuelta ${fmt(r.t)}</small>` : ''}` +
      (s.azar ? `<small class="acciones-azar">${s.guardado ? '<span data-a="quitar">🗑 Quitar</span>' : '<span data-a="guardar">⭐ Guardar</span>'}</small>` : '');
    if (s.azar) b.querySelectorAll('[data-a]').forEach(x => x.onclick = ev => { ev.stopPropagation(); (x.dataset.a === 'guardar' ? guardarCircuito : quitarCircuito)(s); });
    b.onclick = () => {
      if (sala && !sala.soyAnfitrion) { aviso('En la sala, el circuito lo elige el anfitrión'); return; }
      elegidoEsc = s; prefs.escenario = s.id; guardarPrefs(); pintarMenu();
    };
    le.appendChild(b);
  }
  const lc = $('lista-coches'); lc.innerHTML = '';
  for (const c of indiceCoches) {
    const b = document.createElement('button'); b.className = 'tarjeta' + (elegidoCoche && elegidoCoche.id === c.id ? ' elegida' : '');
    b.innerHTML = `${c.foto ? `<img class="foto" src="${c.foto}" alt="">` : `<span class="icono">${c.icono || '🚗'}</span>`}<b>${esc_(c.nombre)}</b><small>${esc_(c.desc || '')}</small><small>${c.datos ? Math.round(c.datos.potencia * 1.36) + ' CV · ' + c.datos.masa + ' kg' : ''}</small>`;
    b.onclick = () => { elegidoCoche = c; prefs.coche = c.id; guardarPrefs(); pintarMenu(); };
    lc.appendChild(b);
  }
  pintarFicha();
  pintarClasif();
  sincronizarYo();
  pintarGrupo();
  const r = elegidoEsc && recs[elegidoEsc.id];
  $('record-menu').textContent = r ? `🏆 ${elegidoEsc.nombre}: mejor vuelta ${r.vuelta ? fmt(r.vuelta.t) : '–'}${r['total' + prefs.vueltas] ? ' · mejor carrera a ' + prefs.vueltas + ' vueltas ' + fmt(r['total' + prefs.vueltas].t) : ''}` : '';
}
function esc_(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

$('sel-vueltas').value = String(prefs.vueltas); $('sel-camara').value = prefs.camara; $('sel-calidad').value = prefs.calidad; $('sel-hora').value = prefs.hora;
$('sel-vueltas').onchange = e => {
  if (sala && !sala.soyAnfitrion) { e.target.value = String(prefs.vueltas); aviso('En la sala, las vueltas las elige el anfitrión'); return; }
  prefs.vueltas = +e.target.value; guardarPrefs(); pintarMenu();
};
$('sel-camara').onchange = e => { prefs.camara = e.target.value; guardarPrefs(); };
$('sel-calidad').onchange = e => { prefs.calidad = e.target.value; guardarPrefs(); };
$('sel-hora').onchange = e => { prefs.hora = e.target.value; guardarPrefs(); };
$('sel-tiempo').value = prefs.tiempo;
$('sel-tiempo').onchange = e => {
  if (sala && !sala.soyAnfitrion) { e.target.value = prefs.tiempo; aviso('En la sala, el tiempo lo elige el anfitrión'); return; }
  prefs.tiempo = e.target.value; guardarPrefs(); pintarMenu();
};
$('sel-dorsal').value = String(prefs.dorsal);
$('sel-dorsal').onchange = e => { const v = Math.round(+e.target.value); if (v >= 1 && v <= 99) { prefs.dorsal = v; guardarPrefs(); sincronizarYo(); } else e.target.value = String(prefs.dorsal); };
$('sel-publico').checked = !!prefs.publico;
// Ayudas a la conducción: en el menú y en la pausa (se notan al momento, también en plena carrera)
for (const id of ['sel-ayudas', 'p-ayudas']) {
  $(id).value = prefs.ayudas;
  $(id).onchange = e => {
    prefs.ayudas = e.target.value; guardarPrefs();
    for (const o of ['sel-ayudas', 'p-ayudas']) $(o).value = prefs.ayudas;
    if (coche) coche.p.ayudas = prefs.ayudas;
  };
}
$('sel-publico').onchange = e => { prefs.publico = e.target.checked; guardarPrefs(); };
$('sel-prep').onchange = e => { prefs.prep = e.target.value; guardarPrefs(); pintarMenu(); };
$('sel-barra').checked = !!prefs.barraFocos;
$('sel-barra').onchange = e => { prefs.barraFocos = e.target.checked; guardarPrefs(); };
$('btn-circuito-azar').onclick = () => circuitoAzar();
$('btn-abrir-esc').onclick = () => $('fichero-esc').click();
$('fichero-esc').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const s = { id: 'archivo:' + f.name, nombre: f.name.replace(/\.(escenario\.)?json$/i, ''), desc: 'Archivo abierto', icono: '📄', texto: await f.text() };
  try { s.id = 'archivo:' + (JSON.parse(s.texto).id || f.name); } catch (er) { /* el error saldrá al cargar */ }
  indiceEsc.push(s); elegidoEsc = s; pintarMenu(); e.target.value = '';
};
$('btn-url-esc').onclick = () => {
  const u = prompt('Dirección del .escenario.json (exportado desde Mundos-):');
  if (!u) return;
  const s = { id: 'url:' + u, nombre: decodeURIComponent(u.split('/').pop() || u), desc: u, icono: '🔗', url: u };
  indiceEsc.push(s); elegidoEsc = s; pintarMenu();
};
$('btn-abrir-coche').onclick = () => $('fichero-coche').click();
$('btn-generar-coche').onclick = () => nuevoGenerado(undefined, false);
$('btn-generar-moto').onclick = () => nuevoGenerado(undefined, true);
$('fichero-coche').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const c = { id: 'archivo:' + f.name, nombre: f.name.replace(/\.glb$/i, ''), desc: 'Archivo .glb', icono: '📦', bytes: await f.arrayBuffer() };
  indiceCoches.push(c); elegidoCoche = c; pintarMenu(); e.target.value = '';
};
$('btn-correr').onclick = () => { sonido.iniciar(); empezarPartida(); };

// ---------------------------------------------------------------------------
// Carga del escenario y del coche
// ---------------------------------------------------------------------------
function b64ABuffer(b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k); return u.buffer; }

async function cargarEscenario(s) {
  let datos;
  if (s.tipo === 'moguer') {
    const r = await fetch(url(s.pista));
    if (!r.ok) throw new Error('No se pudo descargar el circuito de Moguer (' + r.status + ')');
    const D = await r.json();
    const moguerBase = await resolverMoguerBase(s.moguerBase, RAIZ);
    const N = D.eje.length;
    const puntos = D.eje.map(p => ({ x: p[0], z: p[1] }));
    const angSeg = i => {
      const a = D.eje[i], b = D.eje[(i + 1) % N];
      return Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
    };
    const iSal = D.salida || 0;
    const trSal = D.tramos[Math.min(iSal, D.tramos.length - 1)] || {};
    const elementos = [
      { id: 'moguer_inicio', tipo: 'inicio', x: D.eje[iSal][0], y: 0, z: D.eje[iSal][1], rotY: angSeg(iSal), props: {} },
      { id: 'moguer_meta', tipo: 'meta', x: D.eje[iSal][0], y: 0, z: D.eje[iSal][1], rotY: angSeg(iSal), props: { ancho: (trSal.ancho || 8) + 0.8 } },
      ...D.controles.map((idx, k) => {
        const p = D.eje[idx], tr = D.tramos[Math.min(idx, D.tramos.length - 1)] || {};
        return { id: 'moguer_cp_' + k, tipo: 'checkpoint', x: p[0], y: 0, z: p[1], rotY: angSeg(idx), props: { orden: k + 1, ancho: (tr.ancho || 8) + 0.8 } };
      }),
    ];
    return {
      escenario: {
        id: s.id,
        nombre: s.nombre,
        moguer: true,
        moguerBase,
        datos: D,
        terreno: { tam: 3000, agua: { activa: false } },
        ambiente: { hora: 12, niebla: 0.22, cielo: 'moguer' },
        caminos: [{ id: 'moguer', ancho: 7, cerrado: D.cerrado !== false, puntos, barreras: [] }],
        elementos,
      },
      modelos: {},
    };
  }
  if (s.plantilla) {
    const e = E.crear({ plantilla: s.plantilla, semilla: s.semilla, nombre: s.nombre });
    e.id = s.id; return { escenario: e, modelos: {} };
  }
  if (s.texto) datos = s.texto;
  else if (s.almacen) datos = await A.cargarEscenario(s.almacen);
  else {
    const r = await fetch(s.url || url(s.archivo));
    if (!r.ok) throw new Error('No se pudo descargar el escenario (' + r.status + ')');
    datos = await r.text();
  }
  const res = E.deserializar(datos);
  if (!s.almacen && !s.url && !s.texto) res.escenario.id = s.id;
  return res;
}

function textoCarga(t) { $('carga-texto').textContent = t; }

async function empezarPartida(enGrupo) {
  if (!elegidoEsc || !elegidoCoche) { aviso('Elige un escenario y un coche'); return; }
  modoGrupo = !!enGrupo; quitarRivales();
  estado = 'carga';
  $('menu').hidden = true; $('carga').hidden = false; $('resultados').hidden = true; $('pausa').hidden = true;
  try {
    if (fuenteEsc !== elegidoEsc || !esc) {
      textoCarga('Preparando el escenario…');
      await new Promise(r => setTimeout(r, 30));
      const res = await cargarEscenario(elegidoEsc);
      esc = res.escenario; modelosEsc = res.modelos || {}; fuenteEsc = elegidoEsc;
      if (!esc.caminos.some(c => !E.esRio(c) && c.puntos.length >= 2)) aviso('Este escenario no tiene caminos: se corre campo a través y sin controles.');
      await construirEscena();
    }
    aplicarTiempo();
    textoCarga('Cargando el coche…');
    await prepararCoche();
    await prepararPublico();
    versionEsc = versionEscenario(E, esc);
    if (prefs.versiones[fuenteEsc.id] !== versionEsc) { prefs.versiones[fuenteEsc.id] = versionEsc; guardarPrefs(); }
    if (modoGrupo) {
      quitarFantasma();
      sincronizarRivales();
      textoCarga('Preparando los coches de los demás pilotos…');
      await Promise.race([colaModelos, new Promise(r => setTimeout(r, 45000))]);
    } else {
      try { await prepararFantasma(); } catch (e) { console.warn(e); quitarFantasma(); aviso('No se pudo cargar el fantasma: ' + e.message, 5000); }
    }
    textoCarga('¡Listos!');
    nuevaCarrera();
  } catch (e) {
    console.error(e);
    if (modoGrupo) { modoGrupo = false; if (sala) sala.publicar({ fase: 'menu' }); }
    estado = 'menu'; $('carga').hidden = true; $('menu').hidden = false; pintarMenu();
    aviso('No se pudo empezar: ' + e.message, 7000);
  }
}

async function construirEscena() {
  if (escena && escena.dispose) escena.dispose();
  if (escena) { scene.clear(); }
  if (publico) { publico.quitar(); publico = null; claveP = null; }
  aplicarCalidad();
  if (esc.moguer) {
    textoCarga('Cargando calles, casas y fachadas de Moguer 3D…');
    escena = new EscenaMoguer({
      scene, renderer, calidad: prefs.calidad, moguerBase: esc.moguerBase,
      alAviso: t => setTimeout(() => aviso(t), 0),
      onArboles: lista => { if (obstaculos && obstaculos.agregarArboles) obstaculos.agregarArboles(lista); },
    });
    await escena.construir(esc);
    if (prefs.hora !== '') escena.setHora(+prefs.hora);
    escena.setNiebla(Math.min(esc.ambiente.niebla, 0.45));
    particulas = new Particulas(scene); redimensionar();
    pista = new PistaMoguer(esc, escena);
    marcas = new Marcas(scene, pista); tiempo = null; claveTiempo = null;
    presas = null;
    obstaculos = new ObstaculosMoguer(esc, pista);
    camaras = new Camaras(camara, pista);
    dibujarMapaBase();
    return;
  }
  escena = new Escena3D({
    scene, renderer, editor: false, calidad: prefs.calidad, arbolesRealistas: true, texturasSuelo: true, pueblosReales: true,
    etiquetas: false, mostrarAreas: false,
    alAviso: t => setTimeout(() => aviso(t), 0),
    cargarModeloLocal: async id => modelosEsc[id] ? b64ABuffer(modelosEsc[id]) : A.cargarModelo(id),
    alCargar: n => { if (n === 0) rehacerObstaculos(); },
    alCambiar: () => rehacerObstaculos()
  });
  escena.construir(esc);
  // Cielo de fotos 360° (sus nubes derivan despacio): la lluvia y los rayos de tiempo.js lo oscurecen e iluminan.
  // Solo se respeta «procedural»; el dinámico de Mundos-nuevos (el de su editor por defecto) no lo usa el juego.
  escena.setCielo(esc.ambiente.cielo === 'procedural' ? 'procedural' : 'foto');
  // la marca de «inicio» (poste, bandera y flecha) es para el editor: en el juego el coche sale de ahí
  for (const el of esc.elementos) if (el.tipo === 'inicio') { const g = escena.objetos.get(el.id); if (g) g.visible = false; }
  if (prefs.hora !== '') escena.setHora(+prefs.hora);
  escena.setNiebla(Math.min(esc.ambiente.niebla, 0.45));
  particulas = new Particulas(scene); redimensionar();
  pista = new Pista(E, esc);
  marcas = new Marcas(scene, pista); tiempo = null; claveTiempo = null;
  try { presas = new Presas(scene, escena, esc, pista); } catch (e) { console.warn('Presas', e); presas = null; }
  obstaculos = new Obstaculos(E, esc, pista);
  obstaculos.construir(escena, THREE);
  camaras = new Camaras(camara, pista);
  dibujarMapaBase();
}
// El tiempo (tiempo.js): la hora, la lluvia y sus charcos; se rehace si cambia algo en el menú
let tiempo = null, marcas = null, claveTiempo = null, presas = null;
function aplicarTiempo() {
  const clave = prefs.tiempo + '|' + prefs.hora;
  if (tiempo && clave === claveTiempo) return;
  claveTiempo = clave;
  if (tiempo) tiempo.quitar();
  escena.setHora(prefs.hora !== '' ? +prefs.hora : esc.ambiente.hora);
  tiempo = new Tiempo(scene, escena, prefs.tiempo, prefs.calidad);
  tiempo.encapotar();
  escena.setNiebla(tiempo.niebla(Math.min(esc.ambiente.niebla, 0.45)));
  pista.ponerLluvia(tiempo.lluvia);
  tiempo.dibujarCharcos(pista);
  tiempo.alTrueno = d => sonido.trueno(d);
  sonido.setLluvia(tiempo.lluvia);
  marcas.setLuz(0.25 + 0.75 * (escena._dia == null ? 1 : escena._dia) * (1 - 0.25 * tiempo.lluvia));
}
// El público (aldeanos de Armaduras-glb) en la meta, los controles y las curvas cerradas
let publico = null, claveP = null;
async function prepararPublico() {
  const clave = prefs.publico ? fuenteEsc.id + '|' + prefs.calidad : null;
  if (clave === claveP) return;
  if (publico) { publico.quitar(); publico = null; }
  claveP = clave;
  if (!clave) return;
  textoCarga('Llega el público…');
  if (!entornoCoche) entornoCoche = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  publico = new Publico({ pista, obstaculos, crono: new Cronometro(esc, pista, 1, '_publico'), scene, calidad: prefs.calidad, url: url('aldeanos/indice.json'), entorno: entornoCoche });
  try { await Promise.race([publico.construir(), new Promise(r => setTimeout(r, 30000))]); } catch (e) { console.warn('Público', e); }
}
let tRehacer = null;
function rehacerObstaculos() {
  clearTimeout(tRehacer);
  tRehacer = setTimeout(() => { if (obstaculos && escena) obstaculos.construir(escena, THREE); }, 300);
}

let entornoCoche = null, pegatinasCoche = '';
// Luces (luces.js): las de tu coche y en qué modo van (apagadas, cortas, largas: L, LB o 💡)
let lucesCoche = null, lucesModo = 'apagadas', barraCoche = null;
const NOMBRE_LUCES = { apagadas: '💡 Luces apagadas', cortas: '💡 Cortas', largas: '💡 Largas' };
function escalaCocheActual(c) {
  if (!esc || !esc.moguer) return 1;
  const esMoto = !!((c && c.datos && c.datos.moto) || (c && c.archivo && /moto_/i.test(c.archivo)) || (c && c.base && c.base.datos && c.base.datos.moto));
  return esMoto ? 1 : 0.78;
}
// El modelo 3D de un coche del menú (fijo, cargado de un .glb, o generado con su semilla)
async function modeloDe(c) {
  const escala = escalaCocheActual(c);
  if (c.kit) { // coche con preparación rally: se construye con el creador, con su kit
    textoCarga(`Preparando el coche (kit ${PREPARACIONES[c.kit].nombre}) con el creador de Hacer coches…`);
    try {
      let grupo;
      if (c.base.semilla) {
        const g = await generarCoche(c.base.semilla, c.kit);
        if (!c.datos) c.datos = datosPreparados(g.datos, c.kit, PARAMS_BASE);
        grupo = g.grupo;
      } else grupo = await cocheDelCreador(c.base.id, c.kit);
      return await cargarCoche(grupo, { escala });
    } catch (e) {
      console.warn('Preparación rally', e); aviso('No se pudo preparar el coche: va de serie (' + e.message + ')', 5000);
      return modeloDe(c.base);
    }
  }
  let fuente = c.bytes || (c.archivo && url(c.archivo));
  if (c.semilla) { // coche generado: su grupo 3D si está recién hecho; si no, se vuelve a construir con la semilla
    textoCarga('Construyendo el coche con el creador de Hacer coches…');
    if (!c.grupo) Object.assign(c, await construirGenerado(c.semilla));
    fuente = c.grupo; c.grupo = null; // cargarCoche lo reorganiza: la próxima vez se construye de nuevo
  }
  return cargarCoche(fuente, { girar180: c.girar180, escala });
}
// Reflejos para la pintura y el cromo: la escena no tiene mapa de entorno y, sin él, un metalizado sale casi negro
function ponerReflejos(objeto) {
  if (!entornoCoche) entornoCoche = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  objeto.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m && m.isMeshStandardMaterial && !m.envMap) { m.envMap = entornoCoche; m.envMapIntensity = (m.envMapIntensity || 1) * 0.75; m.needsUpdate = true; }
    }
  });
}
async function prepararCoche() {
  const escActual = escalaCocheActual(cocheCarrera());
  if (modelo && datosCoche === cocheCarrera() && escalaModelo === escActual && coche && coche.pista === pista && barraCoche === !!prefs.barraFocos) {
    if (pegatinasCoche !== prefs.dorsal + prefs.colorPegatinas) { // has cambiado de dorsal
      try { ponerPegatinas(modelo, { dorsal: prefs.dorsal, color: prefs.colorPegatinas }); } catch (e) { console.warn('Pegatinas', e); }
      pegatinasCoche = prefs.dorsal + prefs.colorPegatinas;
    }
    return;
  }
  if (modelo) scene.remove(modelo.objeto);
  const c = cocheCarrera();
  modelo = await modeloDe(c);
  escalaModelo = escalaCocheActual(c);
  ponerReflejos(modelo.objeto);
  try { ponerPegatinas(modelo, { dorsal: prefs.dorsal, color: prefs.colorPegatinas }); } catch (e) { console.warn('Pegatinas', e); }
  pegatinasCoche = prefs.dorsal + prefs.colorPegatinas;
  datosCoche = c;
  scene.add(modelo.objeto);
  coche = new Coche(pista, modelo.medidas, Object.assign({}, c.datos, { ayudas: prefs.ayudas }));
  coche.alCambiar = () => { };
  lucesCoche = new LucesCoche(modelo, { sombras: prefs.calidad !== 'baja', barra: !!prefs.barraFocos }); barraCoche = !!prefs.barraFocos;
}

// Salida: el elemento «inicio» (mirando a su rotY); si no hay, el principio del primer camino
function puntoSalida() {
  const ini = esc.elementos.find(e => e.tipo === 'inicio');
  if (ini) return { x: ini.x, z: ini.z, rumbo: (ini.rotY || 0) * DEG };
  const p = pista.caminos[0];
  if (p) { const q = pista.puntoEn(p, 2); return { x: q.x, z: q.z, rumbo: Math.atan2(q.dx, q.dz) }; }
  return { x: 0, z: 0, rumbo: 0 };
}

function nuevaCarrera() {
  const s = modoGrupo ? puestoParrilla() : puntoSalida();
  coche.reiniciar(s.x, s.z, s.rumbo);
  if (marcas) marcas.limpiar();
  // las luces, encendidas si hace falta (al anochecer, de noche o con lluvia); luego, con L
  lucesModo = lucesAutomaticas(escena._dia == null ? 1 : escena._dia, pista.lluvia);
  if (lucesCoche) lucesCoche.actualizar({ modo: lucesModo });
  $('h-luces').textContent = NOMBRE_LUCES[lucesModo]; $('h-luces').hidden = lucesModo === 'apagadas';
  crono = new Cronometro(esc, pista, prefs.vueltas, fuenteEsc.id);
  crono.coche = datosCoche.nombre;
  grabadora.reiniciar(); subida = null;
  camaras.usar(prefs.camara);
  colocarCoche(modelo, coche);
  // unos pasos parados para que la suspensión se asiente
  for (let k = 0; k < 120; k++) coche.paso(PASO, { gas: 0, freno: 0, giro: 0, manoFreno: true }, obstaculos);
  coche.atras = false; coche.marcha = 1;
  estado = 'cuenta'; tCuenta = 3.999; pausado = false; acumulado = 0;
  $('carga').hidden = true; $('hud').hidden = false; $('resultados').hidden = true; $('pausa').hidden = true;
  ponerTactil();
  mensaje('', ''); ultimoPitido = 4;
  if (modoGrupo) {
    const a = sala && sala.anfitrion;
    if (a && a.carrera === grupo.carrera && (a.fase === 'carrera' || a.fase === 'fin')) grupo.salida = grupo.carrera; // ya han salido
    if (grupo.salida !== grupo.carrera) { estado = 'espera'; mensaje('', 'Esperando a los demás pilotos…'); }
    try { camaras.actualizar(1 / 60, coche, modelo); renderer.compile(scene, camara); } catch (e) { console.warn(e); }
    if (sala) sala.publicar({ fase: estado === 'espera' ? 'listo' : 'carrera', carrera: grupo.carrera, total: null, mejor: null });
    comprobarSalida();
  }
  ponerModoGrupo();
  actualizarHUD(true);
}

function ponerTactil() { const t = esTactil(); $('tactil').hidden = !t || estado === 'menu'; document.body.classList.toggle('tactil', t); $('p-tactil').checked = t; }

function volverAPista() {
  const cerca = pista.masCercano(coche.x, coche.z);
  if (!cerca) { const s = puntoSalida(); coche.reiniciar(s.x, s.z, s.rumbo); return; }
  const q = pista.puntoEn(cerca.p, cerca.pr.d);
  const f = coche.adelante;
  const sentido = f.x * q.dx + f.z * q.dz >= 0 ? 1 : -1;
  coche.reiniciar(q.x, q.z, Math.atan2(q.dx * sentido, q.dz * sentido));
  camaras.iniciada = false;
  aviso('↺ De vuelta a la pista', 1500);
}

// ---------------------------------------------------------------------------
// Pausa, resultados
// ---------------------------------------------------------------------------
function pausar(v) {
  if (estado === 'menu' || estado === 'carga') return;
  pausado = v; $('pausa').hidden = !v; if (!modoGrupo) sonido.pausar(v);
}
$('p-seguir').onclick = () => pausar(false);
// Otra carrera en el mismo circuito: con el fantasma al día (tu nueva mejor vuelta, si la hay)
async function otraCarrera() {
  try { await prepararFantasma(); } catch (e) { console.warn(e); quitarFantasma(); }
  nuevaCarrera();
}
$('p-reiniciar').onclick = () => { pausar(false); otraCarrera(); };
$('p-menu').onclick = () => irAlMenu();
$('p-sonido').checked = prefs.sonido;
$('p-sonido').onchange = e => { prefs.sonido = e.target.checked; sonido.setActivo(prefs.sonido); guardarPrefs(); };
$('p-tactil').onchange = e => { prefs.tactil = e.target.checked; guardarPrefs(); ponerTactil(); };
$('r-repetir').onclick = () => otraCarrera();
$('r-menu').onclick = () => irAlMenu();
$('r-libre').onclick = () => { $('resultados').hidden = true; estado = 'libre'; };
function irAlMenu() {
  if (modoGrupo) { modoGrupo = false; quitarRivales(); if (sala) sala.publicar({ fase: 'menu' }); }
  ponerModoGrupo();
  pausado = false; sonido.pausar(true);
  estado = 'menu'; $('pausa').hidden = true; $('resultados').hidden = true; $('hud').hidden = true; $('tactil').hidden = true; $('menu').hidden = false;
  pintarMenu();
}
function mostrarResultados() {
  $('r-total').textContent = fmt(crono.t);
  const fin = crono.eventosFin || {};
  $('r-record').innerHTML = fin.record ? '<span class="mejor-t">🏆 ¡Récord!</span>' + (fin.delta != null ? ' (' + fmt(fin.delta, true) + ')' : '') : (crono.recordTotal != null ? 'Récord: ' + fmt(crono.recordTotal) : '');
  const ol = $('r-vueltas'); ol.innerHTML = '';
  const mejor = Math.min(...crono.tiemposVuelta);
  crono.tiemposVuelta.forEach(t => { const li = document.createElement('li'); li.textContent = fmt(t); if (t === mejor && crono.tiemposVuelta.length > 1) li.className = 'mejor'; ol.appendChild(li); });
  pintarSubida();
  pintarResultadosGrupo();
  $('resultados').hidden = false;
}

// ---------------------------------------------------------------------------
// Fantasmas y clasificación (juego/fantasma.js, juego/clasificacion.js)
// ---------------------------------------------------------------------------
const grabadora = new Grabadora();
let fantasma = null, rival = null, versionEsc = null, subida = null;
function quitarFantasma() { if (fantasma) fantasma.quitar(scene); fantasma = null; rival = null; claveFantasma = null; }
// El rival elegido para este circuito: 'mio' (tu mejor vuelta), una vuelta de la clasificación ({ id }) o ninguno
function rivalElegido(id) { const r = prefs.rivales[id]; return r === undefined ? 'mio' : r; }
let claveFantasma = null;
async function prepararFantasma() {
  const r = rivalElegido(fuenteEsc.id);
  const mio = r === 'mio' ? mejorLocal(fuenteEsc.id, versionEsc) : null;
  const clave = JSON.stringify([fuenteEsc.id, versionEsc, r, mio && mio.tiempo]);
  if (clave === claveFantasma && (fantasma || !mio)) return; // ya está (o no hay)
  quitarFantasma(); claveFantasma = clave;
  let texto = null, info = null;
  if (mio) { texto = mio.fantasma; info = mio; }
  else if (r && r.id) { textoCarga('Descargando el fantasma de ' + (r.piloto || 'otro piloto') + '…'); const f = await fantasmaOnline(r.id); if (f) { texto = f.fantasma; info = f; } }
  if (!texto) return;
  const f = await decodificar(texto);
  if (f.datos.version && f.datos.version !== versionEsc) return; // de otra versión del circuito
  // su coche, si lo tenemos (fijo o generado); si no, el tuyo
  const c = cocheDeId(f.datos.coche) || cocheCarrera();
  textoCarga('Preparando el fantasma…');
  let m;
  try { m = await modeloDe(c); } catch (e) { m = await modeloDe(elegidoCoche); }
  const cf = new Coche(pista, m.medidas, c.datos || {});
  fantasma = new Fantasma(THREE, scene, f, m, cf, colocarCoche);
  try { new LucesCoche(m, { focos: false }).actualizar({ modo: lucesAutomaticas(escena._dia == null ? 1 : escena._dia, pista.lluvia) }); } catch (e) { console.warn('Luces del fantasma', e); }
  rival = { piloto: info.piloto || f.datos.piloto || 'tú', tiempo: info.tiempo || f.duracion, parciales: f.datos.parciales || null };
}
// Una vuelta terminada: si es tu mejor en este circuito, se guarda con su fantasma y, con la clasificación online y
// tu nombre puesto, se sube
async function registrarVuelta(v, ev) {
  if (!versionEsc || v.muestras.length < 20) return;
  const reg = { escenario: fuenteEsc.id, version: versionEsc, piloto: prefs.piloto || '', coche: datosCoche.id, coche_nombre: datosCoche.nombre, tiempo: +ev.t.toFixed(3) };
  const ant = mejorLocal(reg.escenario, reg.version);
  if (ant && ant.tiempo <= reg.tiempo) return;
  try {
    reg.fantasma = await codificar(v, { piloto: reg.piloto, coche: reg.coche, coche_nombre: reg.coche_nombre, version: reg.version, parciales: ev.parciales || null });
  } catch (e) { console.warn(e); return; }
  guardarLocal(Object.assign({ fecha: new Date().toISOString() }, reg));
  if (!configOnline()) { subida = { estado: 'local', tiempo: reg.tiempo }; pintarSubida(); return; }
  if (!reg.piloto) { subida = { estado: 'sin-nombre', tiempo: reg.tiempo }; pintarSubida(); return; }
  subida = { estado: 'subiendo', tiempo: reg.tiempo }; pintarSubida();
  try {
    const id = await subirVuelta(reg);
    const lista = await clasificacion(reg.escenario, reg.version, 200);
    // tu puesto (si ya tenías una vuelta mejor subida desde otro sitio, el de esa: la clasificación es una por piloto)
    const mismo = f => f.piloto.trim().toLowerCase() === reg.piloto.trim().toLowerCase();
    let puesto = lista ? lista.findIndex(f => f.id === id || (mismo(f) && Math.abs(f.tiempo - reg.tiempo) < 0.002)) + 1 : 0;
    if (!puesto && lista) puesto = lista.findIndex(mismo) + 1;
    subida = { estado: 'subida', tiempo: reg.tiempo, puesto, de: lista ? lista.length : 0 };
    cacheClasif.delete(reg.escenario);
  } catch (e) { console.warn(e); subida = { estado: 'error', tiempo: reg.tiempo, error: e.message }; }
  pintarSubida();
}
function pintarSubida() {
  const d = $('r-online'); if (!d) return;
  const s = subida;
  d.innerHTML = !s ? (configOnline() ? '' : '<small>Clasificación online sin configurar (docs/ONLINE.md): tu mejor vuelta y su fantasma se guardan en este navegador.</small>')
    : s.estado === 'local' ? `👻 Nueva mejor vuelta (${fmt(s.tiempo)}): guardada con su fantasma en este navegador.`
    : s.estado === 'sin-nombre' ? `👻 Nueva mejor vuelta (${fmt(s.tiempo)}). Pon tu nombre de piloto en el menú para subirla a la clasificación.`
    : s.estado === 'subiendo' ? '📤 Subiendo tu mejor vuelta a la clasificación…'
    : s.estado === 'subida' ? `🌍 Mejor vuelta subida: <b>${s.puesto ? s.puesto + 'º' : ''}</b>${s.de ? ' de ' + s.de + ' pilotos' : ''} (${fmt(s.tiempo)})`
    : `⚠ No se pudo subir la vuelta: ${esc_(s.error || '')}`;
}

// Panel del menú: tu nombre, la clasificación del circuito elegido y el rival fantasma
const cacheClasif = new Map(); // id del escenario → { t, filas | error }
let pidiendo = null;
function pintarClasif() {
  const d = $('clasif'); if (!d || !elegidoEsc) return;
  const id = elegidoEsc.id, ver = prefs.versiones[id] || null;
  const mio = ver ? mejorLocal(id, ver) : null, online = configOnline();
  const r = rivalElegido(id);
  const c = cacheClasif.get(id);
  if (online && (!c || Date.now() - c.t > 60000) && pidiendo !== id) {
    pidiendo = id;
    // sin la versión del circuito (aún no se ha cargado nunca) se ven todas las vueltas
    clasificacion(id, ver, 15)
      .then(filas => cacheClasif.set(id, { t: Date.now(), filas: filas || [] }))
      .catch(e => cacheClasif.set(id, { t: Date.now(), error: e.message }))
      .finally(() => { pidiendo = null; if (elegidoEsc && elegidoEsc.id === id) pintarClasif(); });
  }
  const filas = c && c.filas ? c.filas : null;
  const yo = (prefs.piloto || '').trim().toLowerCase();
  d.innerHTML = `<div class="clasif-cab"><b>🏆 Clasificación · ${esc_(elegidoEsc.nombre)}</b>
      <label>Piloto <input id="nombre-piloto" maxlength="24" placeholder="tu nombre" value="${esc_(prefs.piloto || '')}"></label></div>
    <ol class="clasif-lista">
      <li class="${r === 'mio' ? 'rival' : ''}"><span>👤 Tu mejor vuelta</span><em>${mio ? fmt(mio.tiempo) + ' · ' + esc_(mio.coche_nombre || '') : 'aún no hay'}</em>
        ${mio ? `<button data-rival="mio" title="Correr contra tu mejor vuelta">${r === 'mio' ? '👻 rival' : '👻'}</button>` : ''}</li>
      ${!online ? '<li class="nota">Clasificación online sin configurar (docs/ONLINE.md).</li>'
        : c && c.error ? `<li class="nota">⚠ ${esc_(c.error)}</li>`
        : !filas ? '<li class="nota">Cargando la clasificación…</li>'
        : !filas.length ? '<li class="nota">Nadie ha subido una vuelta todavía. ¡Sé el primero!</li>'
        : filas.map((f, i) => `<li class="${r && r.id === f.id ? 'rival' : ''}${f.piloto.trim().toLowerCase() === yo ? ' yo' : ''}"><span>${i + 1}. ${esc_(f.piloto)}</span><em>${fmt(f.tiempo)} · ${esc_(f.coche_nombre || f.coche)}</em>
            <button data-rival="${f.id}" title="Correr contra su fantasma">${r && r.id === f.id ? '👻 rival' : '👻'}</button></li>`).join('')}
    </ol>
    <label class="fila-rival"><input type="checkbox" id="sin-rival" ${r === null ? 'checked' : ''}> Sin fantasma</label>`;
  $('nombre-piloto').onchange = e => { prefs.piloto = e.target.value.trim().slice(0, 24); guardarPrefs(); pintarClasif(); };
  $('sin-rival').onchange = e => { prefs.rivales[id] = e.target.checked ? null : 'mio'; guardarPrefs(); pintarClasif(); };
  for (const b of d.querySelectorAll('[data-rival]')) b.onclick = () => {
    const v = b.dataset.rival, f = filas && filas.find(x => String(x.id) === v);
    prefs.rivales[id] = v === 'mio' ? 'mio' : { id: f.id, piloto: f.piloto, tiempo: f.tiempo };
    guardarPrefs(); pintarClasif();
  };
}

// ---------------------------------------------------------------------------
// HUD y minimapa
// ---------------------------------------------------------------------------
let tMensaje = 0;
function mensaje(t, sub, dur, clase) {
  $('mensaje').textContent = t; $('submensaje').innerHTML = sub || '';
  $('submensaje').className = clase || '';
  $('mensaje').style.opacity = t ? 1 : 0; $('submensaje').style.opacity = sub ? 1 : 0;
  tMensaje = dur || 0;
}
let tHud = 0;
function actualizarHUD(forzar) {
  if (!forzar && (tHud += 1 / 60) < 0.06) return; tHud = 0;
  $('h-total').textContent = fmt(crono.t);
  $('h-vuelta').textContent = Math.min(crono.vuelta, crono.vueltas) + '/' + crono.vueltas;
  $('h-tvuelta').textContent = fmt(crono.tiempoVuelta);
  $('h-mejor').textContent = crono.mejorVuelta != null ? fmt(crono.mejorVuelta) : '–';
  $('h-control').textContent = crono.total ? (crono.siguiente < crono.total ? (crono.siguiente + 1) + '/' + crono.total : 'meta') : '–';
  const v = Math.hypot(coche.vx, coche.vz) * 3.6;
  $('h-vel').textContent = Math.round(v);
  $('h-marcha').textContent = coche.atras ? 'R' : coche.marcha;
  $('h-rpm').firstChild.style.width = Math.round((coche.rpm - coche.p.rpmRalenti) / (coche.p.rpmCorte - coche.p.rpmRalenti) * 100) + '%';
  const sup = supActual();
  const calle = pista.calleEn ? pista.calleEn(coche.x, coche.z) : '';
  $('h-superficie').textContent = (calle ? calle + ' · ' : '') + ((SUPERFICIES[sup] || {}).nombre || sup) + (pista.lluvia && (SUPERFICIES[sup] || {}).mojado ? ' mojado' : '');
  if (modoGrupo) pintarPuestos();
}
function supActual() {
  const cnt = {}; for (const w of coche.ruedas) cnt[w.sup] = (cnt[w.sup] || 0) + 1;
  return Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
}

let mapa = null;
function dibujarMapaBase() {
  const tam = 360, cv = document.createElement('canvas'); cv.width = cv.height = tam;
  const g = cv.getContext('2d');
  // encuadre: los caminos (o todo el terreno)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pista.caminos) for (const m of p.mu) { x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x); z0 = Math.min(z0, m.z); z1 = Math.max(z1, m.z); }
  if (!isFinite(x0)) { const h = esc.terreno.tam / 2; x0 = z0 = -h; x1 = z1 = h; }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, lado = Math.max(x1 - x0, z1 - z0) * 1.18 + 40;
  const aP = (x, z) => [(x - cx) / lado * tam + tam / 2, (z - cz) / lado * tam + tam / 2];
  g.lineCap = g.lineJoin = 'round';
  for (const l of pista.lagos) { const [px, pz] = aP(l.x, l.z); g.fillStyle = 'rgba(80,150,200,0.7)'; g.beginPath(); g.arc(px, pz, l.r / 1.35 / lado * tam, 0, 7); g.fill(); }
  for (const r of pista.rios) { g.strokeStyle = 'rgba(90,160,220,0.85)'; g.lineWidth = 3; g.beginPath(); r.mu.forEach((m, k) => { const [px, pz] = aP(m.x, m.z); k ? g.lineTo(px, pz) : g.moveTo(px, pz); }); g.stroke(); }
  for (const pu of pista.pueblos) { const [px, pz] = aP(pu.x, pu.z); g.fillStyle = 'rgba(240,230,210,0.35)'; const h = E.mitadTerrenoPueblo(pu.props.cfg) / lado * tam; g.fillRect(px - h * 0.6, pz - h * 0.6, h * 1.2, h * 1.2); }
  for (const p of pista.caminos) {
    for (const [col, w] of [['rgba(0,0,0,0.6)', 9], ['#e8dcc0', 5]]) {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath();
      p.mu.forEach((m, k) => { const [px, pz] = aP(m.x, m.z); k ? g.lineTo(px, pz) : g.moveTo(px, pz); });
      if (p.cerrado) g.closePath(); g.stroke();
    }
    for (const b of p.puentes) { const q = pista.puntoEn(p, b.d), [px, pz] = aP(q.x, q.z); g.fillStyle = '#b07a4a'; g.fillRect(px - 4, pz - 4, 8, 8); }
  }
  mapa = { cv, aP, tam };
}
let tMapa = 0;
function dibujarMinimapa(dt) {
  if ((tMapa += dt) < 0.08 || !mapa) return; tMapa = 0;
  const c = $('minimapa'), g = c.getContext('2d'), W = c.width;
  g.clearRect(0, 0, W, W);
  g.save(); g.beginPath(); g.arc(W / 2, W / 2, W / 2, 0, 7); g.clip();
  g.drawImage(mapa.cv, 0, 0, W, W);
  const k = W / mapa.tam;
  const P = (x, z) => { const [a, b] = mapa.aP(x, z); return [a * k, b * k]; };
  // controles (el siguiente, grande) y meta
  crono.controles.forEach((cp, i) => {
    const [px, pz] = P(cp.x, cp.z), sig = i === crono.siguiente;
    g.fillStyle = i < crono.siguiente ? 'rgba(60,207,110,0.9)' : sig ? '#ffb020' : 'rgba(255,255,255,0.7)';
    g.beginPath(); g.arc(px, pz, sig ? 6 : 3.5, 0, 7); g.fill();
    if (sig) { g.fillStyle = '#000'; g.font = 'bold 8px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), px, pz + 0.5); }
  });
  if (crono.meta) { const [px, pz] = P(crono.meta.x, crono.meta.z); g.fillStyle = crono.siguiente >= crono.total ? '#ffb020' : '#fff'; g.fillRect(px - 4, pz - 4, 8, 8); g.fillStyle = '#000'; g.fillRect(px - 4, pz - 4, 4, 4); g.fillRect(px, pz, 4, 4); }
  // los demás pilotos de la sala
  for (const r of grupo.rivales.values()) {
    if (!r.modelo.objeto.visible) continue;
    const [px, pz] = P(r.coche.x, r.coche.z);
    g.fillStyle = r.color; g.strokeStyle = '#000'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(px, pz, 4.5, 0, 7); g.fill(); g.stroke();
  }
  // coche
  const [cx, cz] = P(coche.x, coche.z);
  g.translate(cx, cz); g.rotate(-coche.rumbo + Math.PI);
  g.fillStyle = '#ff4030'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

// ---------------------------------------------------------------------------
// Bucle
// ---------------------------------------------------------------------------
let ultimo = performance.now(), ultimoPitido = 4, tPueblos = 0;
const mandoParado = { gas: 0, freno: 0, giro: 0, manoFreno: true };
function bucle(ahora) {
  requestAnimationFrame(bucle);
  const dt = Math.min(0.05, (ahora - ultimo) / 1000); ultimo = ahora;
  if (estado === 'menu' || estado === 'carga' || !coche || !escena) {
    if (escena && estado === 'menu') { // de fondo, el escenario girando despacio
      const t = ahora / 1000 * 0.05, s = puntoSalida();
      const yFondo = esc && esc.moguer ? pista.consultar(s.x, s.z).y : E.alturaEn(esc, s.x, s.z);
      camara.position.set(s.x + Math.cos(t) * 60, yFondo + 25, s.z + Math.sin(t) * 60);
      camara.lookAt(s.x, yFondo + 2, s.z);
      escena.actualizar(dt, camara); renderer.render(scene, camara);
    }
    return;
  }
  const mandoLeido = autopiloto ? pilotoAuto() : controles.leer(dt);
  for (const a of controles.sacarAcciones()) {
    if (a === 'pausa') pausar(!pausado);
    else if (a === 'pantalla') pantallaCompleta();
    else if (pausado) continue;
    else if (a === 'camara') { const c = camaras.siguiente(); prefs.camara = c.id; guardarPrefs(); aviso('🎥 ' + c.nombre, 1200); }
    else if (a === 'reiniciar' && estado !== 'cuenta' && estado !== 'espera') volverAPista();
    else if (a === 'luces') {
      lucesModo = MODOS_LUCES[(MODOS_LUCES.indexOf(lucesModo) + 1) % MODOS_LUCES.length];
      aviso(NOMBRE_LUCES[lucesModo], 1000); $('h-luces').textContent = NOMBRE_LUCES[lucesModo]; $('h-luces').hidden = lucesModo === 'apagadas';
    }
    else if (a === 'sonido') { prefs.sonido = !prefs.sonido; sonido.setActivo(prefs.sonido); $('p-sonido').checked = prefs.sonido; aviso(prefs.sonido ? '🔊 Sonido' : '🔇 Sin sonido', 1000); }
  }
  if (pausado && !modoGrupo) { renderer.render(scene, camara); return; }

  // Cuenta atrás
  if (estado === 'cuenta') {
    tCuenta -= dt;
    const n = Math.ceil(tCuenta);
    if (n !== ultimoPitido && n >= 1 && n <= 3) { ultimoPitido = n; mensaje(String(n), ''); sonido.pitido(440, 0.18); }
    if (tCuenta <= 0) { estado = 'carrera'; crono.empezar(); mensaje('¡YA!', '', 1); sonido.pitido(880, 0.45); }
  }
  // Física a paso fijo
  const mando = estado === 'cuenta' || estado === 'espera' ? Object.assign({}, mandoParado, { gas: mandoLeido.gas })
    : estado === 'fin' || pausado ? { gas: 0, freno: 0.4, giro: 0, manoFreno: false } : mandoLeido;
  acumulado += dt;
  let pasos = 0;
  while (acumulado >= PASO && pasos < 8) {
    const px = coche.x, pz = coche.z;
    coche.paso(PASO, mando, obstaculos);
    if (estado === 'carrera') crono.actualizar(PASO, px, pz, coche.x, coche.z);
    for (const ev of crono.eventos) evento(ev);
    crono.eventos.length = 0; // cada evento, una vez (tras la meta el cronómetro ya no los borra)
    if (estado === 'carrera') grabadora.paso(crono.t - crono.tVuelta0, coche);
    for (const im of coche.impactos) impacto(im);
    acumulado -= PASO; pasos++;
  }
  if (pasos === 8) acumulado = 0;
  if (coche.ahogado > 2.5) volverAPista();

  colocarCoche(modelo, coche);
  if (modoGrupo) { enviarEstadoGrupo(dt); const ahoraS = performance.now() / 1000; for (const r of grupo.rivales.values()) r.actualizar(ahoraS); }
  if (fantasma) fantasma.actualizar(estado === 'cuenta' ? 0 : estado === 'carrera' ? crono.t - crono.tVuelta0 : -1);
  if (camaraFija) { camara.position.set(...camaraFija.desde); camara.lookAt(...camaraFija.mira); } else camaras.actualizar(dt, coche, modelo);
  escena.actualizar(dt, camara);
  if (publico) { const cs = [coche]; for (const r of grupo.rivales.values()) if (r.modelo.objeto.visible) cs.push(r.coche); publico.actualizar(dt, camara, cs); }
  escena.setFoco(coche.x, coche.z, prefs.calidad === 'alta' ? 140 : 90);
  if ((tPueblos += dt) > 1) { tPueblos = 0; obstaculos.actualizarPueblos(escena); }
  emitirParticulas(dt);
  particulas.actualizar(dt);
  if (marcas) marcas.actualizar(dt, coche, anchoNeumatico(coche.m), pista.lluvia);
  if (lucesCoche) {
    // luz de freno: frenando hacia delante (en marcha atrás, el pedal de freno es el que acelera)
    const frenando = estado !== 'fin' && (coche.atras ? mandoLeido.gas > 0.1 : mandoLeido.freno > 0.1);
    lucesCoche.actualizar({ modo: lucesModo, freno: frenando, atras: coche.atras });
  }
  if (tiempo) tiempo.actualizar(dt, camara, lucesCoche ? lucesCoche.haces() : null);
  if (presas && presas.presas.length) { presas.actualizar(dt, escena._dia); sonido.setCascada(presas.ruido(camara.position.x, camara.position.y, camara.position.z)); }
  else sonido.setCascada(0);
  sonido.actualizar({ rpm: coche.rpm, gas: coche.gasActual || 0, velocidad: coche.velocidad, superficie: supActual(), enSuelo: coche.enSuelo, derrape: Math.max(...coche.ruedas.map(w => w.deslizando)), agua: coche.agua });
  if (tMensaje > 0) { tMensaje -= dt; if (tMensaje <= 0) mensaje('', ''); }
  actualizarHUD(); dibujarMinimapa(dt);
  renderer.render(scene, camara);
}

// Piloto automático (para pruebas y demostraciones): apunta a la pista unos metros por delante y frena antes de las curvas
let autopiloto = false, camaraFija = null; // camaraFija: { desde: [x,y,z], mira: [x,y,z] } (capturas)
let _autoAtasco = 0;
function pilotoAuto() {
  const p = pista.caminos[0];
  if (!p) return { gas: 0, freno: 0, giro: 0, manoFreno: false };
  const pr = pista.proyectar(p, coche.x, coche.z, 40) || pista.masCercano(coche.x, coche.z).pr;
  const v = coche.velocidad;
  const urbano = !!(esc && esc.moguer);
  const mira = urbano ? Math.max(4.5, Math.min(14, 4.5 + v * 0.42)) : (9 + v * 0.7);
  const q = pista.puntoEn(p, pr.d + mira);
  let dif = Math.atan2(q.x - coche.x, q.z - coche.z) - coche.rumbo;
  while (dif > Math.PI) dif -= 2 * Math.PI; while (dif < -Math.PI) dif += 2 * Math.PI;
  const a = pista.puntoEn(p, pr.d), b = pista.puntoEn(p, pr.d + (urbano ? 16 + v * 0.6 : 30 + v));
  const curva = Math.acos(Math.max(-1, Math.min(1, a.dx * b.dx + a.dz * b.dz)));
  const vObj = urbano ? Math.max(5.5, 24 - curva * 22) : Math.max(9, 30 - curva * 38);
  if (urbano) {
    if (v < 0.8 && Math.abs(dif) > 0.55) _autoAtasco = 36;
    if (_autoAtasco > 0) {
      _autoAtasco--;
      return { gas: 0, freno: 0.75, giro: Math.max(-1, Math.min(1, Math.sign(dif) * 0.9)), manoFreno: false, analogico: true };
    }
  }
  return { gas: v < vObj ? 1 : 0, freno: v > vObj + 3 ? 0.6 : 0, giro: Math.max(-1, Math.min(1, -dif * (urbano ? 2.6 : 2.2))), manoFreno: false, analogico: true };
}
// Avanza la carrera «seg» segundos de golpe (sin dibujar), con el piloto automático
function avanzar(seg) {
  if (estado === 'cuenta') { estado = 'carrera'; crono.empezar(); }
  const n = Math.round(seg / PASO);
  for (let k = 0; k < n; k++) {
    const px = coche.x, pz = coche.z;
    coche.paso(PASO, estado === 'fin' ? { gas: 0, freno: 0.4, giro: 0, manoFreno: false } : pilotoAuto(), obstaculos);
    if (marcas) marcas.actualizar(PASO, coche, anchoNeumatico(coche.m), pista.lluvia);
    if (estado === 'carrera') crono.actualizar(PASO, px, pz, coche.x, coche.z);
    for (const ev of crono.eventos) evento(ev);
    crono.eventos.length = 0; // cada evento, una vez (tras la meta el cronómetro ya no los borra)
    if (estado === 'carrera') grabadora.paso(crono.t - crono.tVuelta0, coche);
    if (k % 120 === 0) obstaculos.actualizarPueblos(escena);
  }
  camaras.iniciada = false;
}

function evento(ev) {
  if (ev.tipo === 'control') {
    const d = ev.delta;
    const pf = rival && rival.parciales ? rival.parciales[ev.n - 1] : null, df = pf != null ? ev.t - pf : null;
    mensaje('', `Control ${ev.n} · ${fmt(ev.t)}${d != null ? ` <span class="${d <= 0 ? 'mejor-t' : 'peor-t'}">${fmt(d, true)}</span>` : ''}` +
      (df != null ? ` · 👻 <span class="${df <= 0 ? 'mejor-t' : 'peor-t'}">${fmt(df, true)}</span>` : ''), 2.5);
    sonido.pitido(1200, 0.08);
  } else if (ev.tipo === 'vuelta') {
    registrarVuelta(grabadora.cerrar(ev.t), ev);
    const d = ev.delta;
    if (ev.n < crono.vueltas) mensaje(`Vuelta ${ev.n + 1}`, `${fmt(ev.t)}${ev.record ? ' <span class="mejor-t">🏆 mejor vuelta</span>' : d != null ? ` <span class="peor-t">${fmt(d, true)}</span>` : ''}`, 3);
    sonido.pitido(990, 0.25);
  } else if (ev.tipo === 'fin') {
    crono.eventosFin = ev;
    estado = 'fin';
    if (modoGrupo && sala) sala.publicar({ fase: 'fin', total: +ev.t.toFixed(3), mejor: +Math.min(...crono.tiemposVuelta).toFixed(3) });
    mensaje('¡META!', fmt(ev.t) + (ev.record ? ' <span class="mejor-t">🏆 ¡récord!</span>' : ''), 3);
    sonido.pitido(660, 0.6);
    setTimeout(() => { if (estado === 'fin') mostrarResultados(); }, 2200);
  }
}
let tGolpe = 0;
function impacto(im) {
  const ahora = performance.now();
  if (!im.blanda && ahora - tGolpe < 120 && im.v < 6) return;
  tGolpe = ahora;
  sonido.golpe(im.v, im.sonido);
  if (!im.blanda && im.v > 2) { camaras.sacudir(Math.min(0.5, im.v / 20)); controles.vibrar(Math.min(1, im.v / 12), 150); }
}

function emitirParticulas(dt) {
  const v = coche.velocidad;
  for (const w of coche.ruedas) {
    if (!w.contacto) continue;
    const sup = SUPERFICIES[w.sup];
    if (w.agua > 0.04 && v > 2) {
      // en los charcos, cortinas de agua a los lados, más grandes cuanto más rápido
      const n = Math.min(w.sup === 'charco' ? 10 : 6, v * dt * (w.sup === 'charco' ? 14 : 8) * Math.min(1, w.agua * 4));
      for (let k = 0; k < n; k++) particulas.emitir(w.x, w.y - coche.m.radio + 0.2, w.z, coche.vx * 0.3 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, coche.vz * 0.3 + (Math.random() - 0.5) * 4, '#e6f4fa', 0.9, 0.9);
      continue;
    }
    const lluvia = pista.lluvia;
    // con lluvia, el firme mojado levanta una nube de agua pulverizada detrás de cada rueda
    if (lluvia && sup && !sup.polvo && v > 7) {
      const n = (v - 7) * dt * 1.6 * lluvia * (prefs.calidad === 'baja' ? 0.5 : 1);
      let ent = Math.floor(n); if (Math.random() < n - ent) ent++;
      for (let k = 0; k < ent; k++) particulas.emitir(w.x, w.y - coche.m.radio + 0.25, w.z,
        coche.vx * 0.55 + (Math.random() - 0.5) * 2.5, 0.6 + Math.random() * 1.4, coche.vz * 0.55 + (Math.random() - 0.5) * 2.5, '#d3dbe2', 1.6 + Math.random(), 0.7 + Math.random() * 0.5);
      continue;
    }
    if (!sup || !sup.polvo) continue;
    // con lluvia, lo suelto no levanta polvo sino barro (menos y más pesado)
    const polvo = lluvia && w.sup !== 'nieve' ? '#4b3a2a' : sup.polvo, kLluvia = lluvia && w.sup !== 'nieve' ? 0.55 : 1;
    const fuerza = (w.del ? 0.25 : 1) * Math.min(1, v / 25) + w.deslizando * 1.5 + w.patinando;
    const n = fuerza * dt * 22 * (prefs.calidad === 'baja' ? 0.5 : 1) * kLluvia;
    let ent = Math.floor(n); if (Math.random() < n - ent) ent++;
    for (let k = 0; k < ent; k++) {
      particulas.emitir(w.x + (Math.random() - 0.5) * 0.4, w.y - coche.m.radio + 0.15, w.z + (Math.random() - 0.5) * 0.4,
        -coche.vx * 0.12 + (Math.random() - 0.5) * 1.5, 0.4 + Math.random() * 1.2, -coche.vz * 0.12 + (Math.random() - 0.5) * 1.5,
        polvo, 1.2 + Math.random() * 1.2, (1.4 + Math.random() * 1.2) * kLluvia);
    }
  }
}

// ---------------------------------------------------------------------------
// Carreras en grupo por internet (juego/sala.js, juego/rivales.js, docs/GRUPO.md)
// ---------------------------------------------------------------------------
let sala = null;        // la sala en la que estás (o null)
let modoGrupo = false;  // la carrera de ahora es la de la sala
const grupo = {
  carrera: null,        // id de la carrera de la sala que se está corriendo
  salida: null,         // id de la carrera a la que ya se ha dado la salida
  tCargar: 0,           // cuándo mandó cargar el anfitrión (para no esperar eternamente a alguien)
  esperados: new Set(), // quiénes estaban en la sala entonces (el anfitrión los espera en la salida)
  rivales: new Map(),   // id → Rival (su coche en la escena)
  cargando: new Set(),  // ids cuyo coche se está preparando
  ultimos: new Map(),   // id → último estado recibido (para el puesto, aunque su coche aún no esté)
  nombres: new Map(),   // id → nombre (para avisar cuando alguien se va)
  t0: performance.now(),
  uniendo: false, error: null, codigoPedido: ''
};
let colaModelos = Promise.resolve();
const porLlegada = (a, b) => (a.desde - b.desde) || (a.id < b.id ? -1 : 1);

function infoCoche(c) { return c ? { id: c.id, nombre: c.nombre, semilla: c.semilla || null } : null; }
function infoEsc(s) {
  if (!s) return null;
  const o = { id: s.id, nombre: s.nombre, icono: s.icono || '' };
  for (const k of ['tipo', 'pista', 'moguerBase', 'plantilla', 'semilla', 'archivo', 'url', 'desc']) if (s[k] != null) o[k] = s[k];
  return o;
}
// ¿Pueden cargar los demás este circuito? (los de la lista y los de una dirección web; un archivo tuyo, no)
const compartible = s => !!(s && (s.tipo === 'moguer' || s.plantilla || s.archivo || s.url));
// El coche de otro jugador: uno de la lista, el generado de su semilla o, si no se puede (un .glb suyo), uno fijo
function cocheDe(info) {
  const kit = info && separarId(info.id).kit;
  if (info && info.semilla) return variante(entradaGenerado(info.semilla), kit || 'serie');
  if (kit) { const v = cocheDeId(info.id); if (v) return v; }
  return (info && indiceCoches.find(c => c.id === info.id && (c.archivo || c.bytes == null) && !c.semilla)) || indiceCoches.find(c => c.archivo) || elegidoCoche;
}
function colorDe(id) {
  const ids = sala ? [...sala.pilotos.values()].sort(porLlegada).map(p => p.id) : [];
  return COLORES[Math.max(0, ids.indexOf(id)) % COLORES.length];
}

// Lo que publicas en la sala: nombre, coche y lo elegido en el menú (que vale si eres el anfitrión)
function sincronizarYo() {
  if (!sala) return;
  const c = { nombre: prefs.piloto || 'Piloto', coche: infoCoche(cocheCarrera()), conf: { esc: infoEsc(elegidoEsc), vueltas: prefs.vueltas, tiempo: prefs.tiempo }, dorsal: prefs.dorsal, colorPegatinas: prefs.colorPegatinas };
  if (JSON.stringify(c) !== JSON.stringify({ nombre: sala.yo.nombre, coche: sala.yo.coche, conf: sala.yo.conf, dorsal: sala.yo.dorsal, colorPegatinas: sala.yo.colorPegatinas })) sala.publicar(c);
}
// Si no eres el anfitrión: su circuito y sus vueltas. → ¿ha cambiado algo?
function aplicarConf(conf) {
  if (!conf || !conf.esc) return false;
  let cambio = false;
  if (!elegidoEsc || elegidoEsc.id !== conf.esc.id) {
    let s = indiceEsc.find(x => x.id === conf.esc.id);
    if (!s && compartible(conf.esc)) { s = Object.assign({}, conf.esc); indiceEsc.push(s); }
    if (s) { elegidoEsc = s; cambio = true; }
  }
  const v = +conf.vueltas;
  if (v >= 1 && v <= 20 && v !== prefs.vueltas) { prefs.vueltas = v; $('sel-vueltas').value = String(v); cambio = true; }
  if (TIEMPOS[conf.tiempo] && conf.tiempo !== prefs.tiempo) { prefs.tiempo = conf.tiempo; $('sel-tiempo').value = conf.tiempo; cambio = true; }
  return cambio;
}
function seguirAnfitrion() { return !!sala && !sala.soyAnfitrion && aplicarConf((sala.anfitrion || {}).conf); }

async function entrarSala(codigo) {
  const cfg = configOnline();
  if (!cfg) { aviso('Las carreras en grupo necesitan la clasificación online configurada (docs/ONLINE.md)'); return; }
  codigo = normalizarCodigo(codigo);
  if (codigo.length < 3) { aviso('Escribe el código de la sala (4 letras)'); return; }
  if (!prefs.piloto) { aviso('Pon antes tu nombre de piloto (arriba, en la clasificación)'); const n = $('nombre-piloto'); if (n) n.focus(); return; }
  if (sala) await salirSala(true);
  grupo.uniendo = true; grupo.error = null; grupo.codigoPedido = codigo; pintarGrupo();
  const s = new Sala(cfg, { id: idNuevo(), nombre: prefs.piloto, coche: infoCoche(cocheCarrera()), conf: { esc: infoEsc(elegidoEsc), vueltas: prefs.vueltas, tiempo: prefs.tiempo }, dorsal: prefs.dorsal, colorPegatinas: prefs.colorPegatinas, fase: 'menu', carrera: null },
    { directa: params.get('p2p') !== '0', depurar: params.has('depurar') });
  s.on('pilotos', alCambiarPilotos).on('mensaje', alMensaje).on('red', () => pintarGrupo())
    .on('estado', (id, v) => { grupo.ultimos.set(id, v); const r = grupo.rivales.get(id); if (r) r.recibir(v, performance.now() / 1000); })
    .on('sale', id => { const n = grupo.nombres.get(id); if (n) aviso('👋 ' + n + ' ha salido de la sala', 3000); grupo.ultimos.delete(id); });
  sala = s;
  try {
    await s.entrar(codigo);
    grupo.t0 = performance.now();
    const u = new URL(location.href); u.searchParams.set('sala', s.codigo); history.replaceState(null, '', u);
    aviso('👥 Estás en la sala ' + s.codigo, 2500);
  } catch (e) {
    console.warn(e); grupo.error = e.message; sala = null; s.salir();
  } finally { grupo.uniendo = false; pintarMenu(); }
}
async function salirSala(sinPintar) {
  const s = sala; if (!s) return;
  if (modoGrupo) irAlMenu();
  sala = null; quitarRivales(); grupo.carrera = null; grupo.salida = null; grupo.ultimos.clear();
  const u = new URL(location.href); u.searchParams.delete('sala'); history.replaceState(null, '', u);
  await s.salir();
  if (!sinPintar) pintarMenu();
}
addEventListener('pagehide', () => { if (sala) sala.salir(); });

function alCambiarPilotos(pilotos) {
  for (const p of pilotos.values()) grupo.nombres.set(p.id, p.nombre);
  if (estado === 'menu') { if (seguirAnfitrion()) pintarMenu(); else pintarGrupo(); }
  if (modoGrupo) {
    sincronizarRivales();
    // ¿salieron ya sin que te llegara la orden? (si llegaste tarde a la sala)
    const a = sala.anfitrion;
    if (estado === 'espera' && a && a.carrera === grupo.carrera && (a.fase === 'carrera' || a.fase === 'fin')) darSalida();
    comprobarSalida();
    if (!$('resultados').hidden) pintarResultadosGrupo();
  }
}
function alMensaje(tipo, d, de) {
  const a = sala && sala.anfitrion;
  if (!a || de !== a.id) return; // las órdenes, solo del anfitrión
  if (tipo === 'cargar') carreraGrupo(d);
  else if (tipo === 'salida' && d && d.carrera === grupo.carrera) darSalida();
}

// El anfitrión pulsa «Empezar»: todos cargan el circuito; cuando estén en la salida (o a los 90 s), cuenta atrás
function empezarGrupo() {
  if (!sala || !sala.soyAnfitrion) return;
  if (!compartible(elegidoEsc)) { aviso('Ese circuito es un archivo de tu ordenador y los demás no lo tienen: elige uno de la lista'); return; }
  const corriendo = [...sala.pilotos.values()].filter(p => p.id !== sala.yo.id && p.carrera && ['cargando', 'listo', 'carrera'].includes(p.fase));
  if (corriendo.length && !confirm('Hay pilotos que aún no han terminado la carrera anterior. ¿Empezar otra?')) return;
  const d = { carrera: idNuevo(), conf: { esc: infoEsc(elegidoEsc), vueltas: prefs.vueltas, tiempo: prefs.tiempo } };
  sala.enviar('cargar', d);
  carreraGrupo(d);
}
function carreraGrupo(d) {
  if (!d || !d.carrera || (modoGrupo && grupo.carrera === d.carrera) || estado === 'carga') return;
  if (!sala.soyAnfitrion) aplicarConf(d.conf);
  if (!elegidoCoche) { aviso('Elige un coche para correr'); return; }
  grupo.carrera = d.carrera; grupo.salida = null; grupo.tCargar = Date.now(); grupo.ultimos.clear();
  grupo.esperados = new Set(sala.pilotos.keys());
  pausado = false; $('pausa').hidden = true; $('resultados').hidden = true;
  sala.publicar({ fase: 'cargando', carrera: d.carrera, total: null, mejor: null });
  sonido.iniciar();
  aviso('🏁 ¡Carrera en grupo! ' + (elegidoEsc ? elegidoEsc.nombre : ''), 2500);
  empezarPartida(true);
}
function comprobarSalida() {
  if (!sala || !sala.soyAnfitrion || !modoGrupo || estado !== 'espera' || grupo.salida === grupo.carrera) return;
  // los que estaban en la sala cuando se mandó cargar: cada uno, o en la salida o ya se fue
  const todos = [...grupo.esperados].every(id => {
    const p = sala.pilotos.get(id);
    return !p || (p.carrera === grupo.carrera && p.fase !== 'cargando') || (p.carrera !== grupo.carrera && Date.now() - grupo.tCargar > 15000);
  });
  if (todos || Date.now() - grupo.tCargar > 90000) { sala.enviar('salida', { carrera: grupo.carrera }); darSalida(); }
}
setInterval(comprobarSalida, 1000);
function darSalida() {
  grupo.salida = grupo.carrera;
  if (modoGrupo && estado === 'espera') {
    estado = 'cuenta'; tCuenta = 3.999; ultimoPitido = 4; mensaje('', '');
    if (sala) sala.publicar({ fase: 'carrera' });
  }
}
// Tu sitio en la parrilla: de dos en dos, por orden de llegada a la sala
function puestoParrilla() {
  const s = puntoSalida();
  const ids = [...sala.pilotos.values()].filter(p => p.carrera === grupo.carrera || p.id === sala.yo.id).sort(porLlegada).map(p => p.id);
  const k = Math.max(0, ids.indexOf(sala.yo.id)), fila = Math.floor(k / 2), lado = ids.length === 1 ? 0 : (k % 2 ? 1 : -1);
  const fx = Math.sin(s.rumbo), fz = Math.cos(s.rumbo);
  return { x: s.x - fx * 8 * fila + fz * 1.9 * lado, z: s.z - fz * 8 * fila - fx * 1.9 * lado, rumbo: s.rumbo };
}

// Los coches de los demás: se preparan de uno en uno (los generados usan el creador, que es uno solo)
function sincronizarRivales() {
  if (!modoGrupo || !sala || !pista) { quitarRivales(); return; }
  for (const [id, r] of grupo.rivales) {
    const p = sala.pilotos.get(id);
    if (!p || p.carrera !== grupo.carrera) { r.quitar(); grupo.rivales.delete(id); }
  }
  for (const p of sala.pilotos.values()) {
    if (p.id === sala.yo.id || p.carrera !== grupo.carrera || grupo.rivales.has(p.id) || grupo.cargando.has(p.id)) continue;
    if (!['cargando', 'listo', 'carrera', 'fin'].includes(p.fase)) continue;
    grupo.cargando.add(p.id);
    const carrera = grupo.carrera, info = p.coche;
    colaModelos = colaModelos.then(async () => {
      try {
        if (!modoGrupo || grupo.carrera !== carrera) return;
        let c = cocheDe(info), m;
        try { m = await modeloDe(c); } catch (e) { console.warn('Coche de ' + p.nombre, e); c = indiceCoches.find(x => x.archivo) || elegidoCoche; m = await modeloDe(c); }
        if (!modoGrupo || grupo.carrera !== carrera || !sala || !sala.pilotos.has(p.id)) return;
        ponerReflejos(m.objeto);
        try { ponerPegatinas(m, { dorsal: p.dorsal || 1, color: p.colorPegatinas || colorDe(p.id) }); } catch (e) { console.warn('Pegatinas', e); }
        const r = new Rival(THREE, scene, { id: p.id, nombre: p.nombre || 'Piloto', color: colorDe(p.id), modelo: m, coche: new Coche(pista, m.medidas, c.datos || {}), colocar: colocarCoche });
        try { new LucesCoche(m, { focos: false }).actualizar({ modo: lucesAutomaticas(escena._dia == null ? 1 : escena._dia, pista.lluvia) }); } catch (e) { console.warn('Luces de ' + p.nombre, e); }
        grupo.rivales.set(p.id, r);
      } catch (e) { console.warn(e); } finally { grupo.cargando.delete(p.id); }
    });
  }
}
function quitarRivales() { for (const r of grupo.rivales.values()) r.quitar(); grupo.rivales.clear(); }

// Lo recorrido, para ordenar a los pilotos: vueltas y controles pasados y lo que falta por carretera al siguiente
function progreso() {
  if (!crono) return 0;
  if (crono.estado === 'fin') return 1e9;
  const g = crono.objetivo, p = pista.caminos[0];
  let falta = 0;
  if (g) {
    if (g.dRuta === undefined) { const pr = p && pista.proyectar(p, g.x, g.z, 60); g.dRuta = pr ? pr.d : null; }
    const pr = g.dRuta != null && pista.proyectar(p, coche.x, coche.z, 40);
    falta = pr ? (p.cerrado ? (((g.dRuta - pr.d) % p.total) + p.total) % p.total : Math.max(0, g.dRuta - pr.d)) : Math.hypot(g.x - coche.x, g.z - coche.z);
  }
  return ((crono.vuelta - 1) * (crono.total + 1) + crono.siguiente) * 100000 - Math.min(falta, 99999);
}
const vEstado = new Float32Array(ESTADO.n);
let tEnvio = 0;
function enviarEstadoGrupo(dt) {
  if (!sala || (tEnvio += dt) < 1 / 15) return;
  tEnvio = 0;
  const v = vEstado;
  v[ESTADO.t] = (performance.now() - grupo.t0) / 1000;
  v[ESTADO.x] = coche.x; v[ESTADO.y] = coche.y; v[ESTADO.z] = coche.z;
  v[ESTADO.rumbo] = coche.rumbo; v[ESTADO.cab] = coche.cab; v[ESTADO.bal] = coche.bal; v[ESTADO.giro] = coche.giro;
  v[ESTADO.vel] = coche.velocidad * 3.6; v[ESTADO.prog] = progreso(); v[ESTADO.vuelta] = crono.vuelta;
  v[ESTADO.fase] = FASE[estado] != null ? FASE[estado] : FASE.carrera;
  sala.enviarEstado(v);
}
// Clasificación de la carrera de ahora: [{ id, nombre, color, total, mejor, prog, fase, yo, retirado }]
function puestosGrupo() {
  if (!sala) return [];
  const lista = [];
  for (const p of sala.pilotos.values()) {
    if (p.carrera !== grupo.carrera) continue;
    const yo = p.id === sala.yo.id, u = grupo.ultimos.get(p.id);
    lista.push({ id: p.id, nombre: p.nombre || 'Piloto', color: colorDe(p.id), yo, fase: yo ? sala.yo.fase : p.fase,
      total: yo ? sala.yo.total : p.total, mejor: yo ? sala.yo.mejor : p.mejor,
      prog: yo ? progreso() : u ? u[ESTADO.prog] : -Infinity, vuelta: yo ? crono && crono.vuelta : u ? u[ESTADO.vuelta] : 1,
      retirado: !yo && p.fase === 'menu' && p.total == null });
  }
  const orden = ordenar(lista.filter(x => !x.retirado));
  return orden.concat(lista.filter(x => x.retirado));
}
function pintarPuestos() {
  const d = $('h-grupo'); if (!d) return;
  const ps = puestosGrupo(), k = ps.findIndex(x => x.yo);
  d.hidden = ps.length < 2 && !grupo.rivales.size;
  const t = $('hud-tiempos').getBoundingClientRect(); // justo debajo de los tiempos (su alto cambia con la pantalla)
  if (t.height) d.style.top = Math.round(t.bottom + 8) + 'px';
  d.innerHTML = `<div class="g-puesto">${k + 1}º<small>/${ps.length}</small></div>` +
    ps.map((x, i) => `<div class="${x.yo ? 'yo' : ''}${x.retirado ? ' fuera' : ''}"><i style="background:${x.color}"></i>${i + 1}. ${esc_(x.nombre)}${x.total != null ? ' 🏁' : x.retirado ? ' ✖' : ''}</div>`).join('');
}
function pintarResultadosGrupo() {
  const d = $('r-grupo'); if (!d) return;
  d.hidden = !modoGrupo;
  if (!modoGrupo) return;
  const ps = puestosGrupo();
  d.innerHTML = `<h3>👥 Carrera de la sala ${sala ? sala.codigo : ''}</h3><ol>` + ps.map(x => `<li class="${x.yo ? 'yo' : ''}">
      <i style="background:${x.color}"></i><span>${esc_(x.nombre)}</span>
      <em>${x.total != null ? fmt(x.total) + (x.mejor != null ? ' <small>(mejor vuelta ' + fmt(x.mejor) + ')</small>' : '') : x.retirado ? 'retirado' : 'en carrera… vuelta ' + Math.min(x.vuelta || 1, crono ? crono.vueltas : 1)}</em></li>`).join('') + '</ol>';
}
setInterval(() => { if (modoGrupo && !$('resultados').hidden) pintarResultadosGrupo(); }, 1000);
// Botones de la pausa y de los resultados, según sea una carrera en grupo o no
function ponerModoGrupo() {
  $('p-reiniciar').hidden = modoGrupo; $('r-repetir').hidden = modoGrupo;
  $('p-menu').textContent = modoGrupo ? '🚪 Dejar la carrera (volver a la sala)' : '☰ Cambiar escenario o coche';
  $('r-menu').textContent = modoGrupo ? '↩ Volver a la sala' : '☰ Menú';
  const h = $('h-grupo'); if (h) h.hidden = !modoGrupo;
  if (!modoGrupo) { const r = $('r-grupo'); if (r) r.hidden = true; }
}

// Panel del menú: crear o unirse a una sala; dentro, el código, los pilotos y el botón de empezar del anfitrión
const TEXTO_FASE = { menu: 'en la sala', cargando: 'cargando…', listo: 'en la salida', carrera: 'corriendo' };
const TEXTO_RED = { directa: '⚡', servidor: '☁', conectando: '…' };
function pintarGrupo() {
  const d = $('grupo'); if (!d) return;
  $('btn-correr').hidden = !!sala;
  if (!sala) {
    const online = configOnline();
    d.innerHTML = `<div class="grupo-cab"><b>👥 Carrera en grupo</b></div>
      <p class="nota">Corred a la vez por internet (de 2 a 8 pilotos): uno crea la sala y pasa el código o el enlace a los demás.</p>
      ${!online ? '<p class="nota">Necesita la clasificación online configurada (docs/ONLINE.md).</p>' : `
      <div class="grupo-entrar">
        <button id="g-crear" class="destacado" ${grupo.uniendo ? 'disabled' : ''}>➕ Crear sala</button>
        <span class="o">o</span>
        <input id="g-codigo" maxlength="8" placeholder="CÓDIGO" autocomplete="off" autocapitalize="characters" value="${esc_(grupo.codigoPedido || '')}">
        <button id="g-unirse" ${grupo.uniendo ? 'disabled' : ''}>Unirse</button>
      </div>
      ${grupo.uniendo ? '<p class="nota">Conectando con la sala…</p>' : ''}${grupo.error ? `<p class="nota error">⚠ ${esc_(grupo.error)}</p>` : ''}`}`;
    const c = $('g-crear'); if (c) c.onclick = () => entrarSala(codigoNuevo());
    const u = $('g-unirse'); if (u) u.onclick = () => entrarSala($('g-codigo').value);
    const i = $('g-codigo'); if (i) { i.oninput = () => { grupo.codigoPedido = normalizarCodigo(i.value); }; i.onkeydown = e => { if (e.key === 'Enter') entrarSala(i.value); }; }
    return;
  }
  const soy = sala.soyAnfitrion, anf = sala.anfitrion, ps = [...sala.pilotos.values()].sort(porLlegada);
  const conf = soy ? { esc: elegidoEsc, vueltas: prefs.vueltas } : (anf && anf.conf) || {};
  const enCarrera = ps.filter(p => p.carrera && ['cargando', 'listo', 'carrera'].includes(p.fase));
  d.innerHTML = `<div class="grupo-cab"><b>👥 Sala <span class="g-codigo">${sala.codigo}</span></b>
      <span><button id="g-copiar">🔗 Copiar enlace</button> <button id="g-salir">Salir</button></span></div>
    <p class="nota">Circuito: <b>${esc_(conf.esc ? conf.esc.nombre : '–')}</b> · ${conf.vueltas || '?'} ${conf.vueltas == 1 ? 'vuelta' : 'vueltas'} · ${TIEMPOS[conf.tiempo || 'seco'].nombre.toLowerCase()}${soy ? ' (lo eliges tú arriba)' : ' (lo elige ' + esc_(anf ? anf.nombre : 'el anfitrión') + ')'}</p>
    <ul class="g-pilotos">${ps.map(p => {
      const yo = p.id === sala.yo.id, red = yo ? '' : sala.red(p.id);
      const f = p.fase === 'fin' && p.total != null ? '🏁 ' + fmt(p.total) : TEXTO_FASE[p.fase] || '';
      return `<li class="${yo ? 'yo' : ''}"><i style="background:${colorDe(p.id)}"></i><span>${p === anf ? '👑 ' : ''}${esc_(p.nombre || 'Piloto')}${yo ? ' (tú)' : ''}</span>
        <small>${esc_(p.coche ? p.coche.nombre : '')}</small><em>${f}</em>${red ? `<span class="red" title="${red === 'directa' ? 'Conexión directa' : red === 'servidor' ? 'Sin conexión directa: por el servidor' : 'Conectando…'}">${TEXTO_RED[red]}</span>` : '<span></span>'}</li>`;
    }).join('')}</ul>
    ${soy ? `<button id="g-empezar" class="primario grande">🏁 Empezar la carrera${ps.length > 1 ? ' (' + ps.length + ' pilotos)' : ''}</button>
      ${ps.length < 2 ? '<p class="nota">Pasa el código <b>' + sala.codigo + '</b> o el enlace a tus amigos. Puedes empezar aunque estés solo.</p>' : ''}`
      : enCarrera.length ? '<p class="nota">Hay una carrera en marcha: entrarás en la siguiente.</p>'
      : `<p class="nota">Esperando a que ${esc_(anf ? anf.nombre : 'el anfitrión')} empiece la carrera. Mientras, elige tu coche.</p>`}`;
  $('g-copiar').onclick = async () => {
    const u = new URL(location.href); u.search = '?sala=' + sala.codigo;
    try { await navigator.clipboard.writeText(u.href); aviso('🔗 Enlace copiado: ' + u.href, 3000); } catch (e) { prompt('Copia el enlace de la sala:', u.href); }
  };
  $('g-salir').onclick = () => salirSala();
  const e = $('g-empezar'); if (e) e.onclick = () => empezarGrupo();
}

// Pantalla completa (botón ⛶ o tecla F). En iPhone no existe para páginas: se juega a pantalla completa añadiendo
// Rallys a la pantalla de inicio (manifest.webmanifest).
const esIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const enPantallaCompleta = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function pantallaCompleta(v) {
  const el = document.documentElement, dentro = enPantallaCompleta();
  if (v === undefined) v = !dentro;
  if (v && !dentro) {
    const f = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!f) { aviso(esIOS ? 'En iPhone: botón Compartir → «Añadir a pantalla de inicio», y abre Rallys desde ese icono: se juega a pantalla completa.' : 'Este navegador no permite la pantalla completa', 7000); return; }
    Promise.resolve(f.call(el, { navigationUI: 'hide' }))
      .then(() => { if (esTactil() && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); })
      .catch(e => aviso('No se pudo poner la pantalla completa: ' + e.message));
  } else if (!v && dentro) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
}
function pintarPantalla() {
  const d = enPantallaCompleta();
  for (const b of document.querySelectorAll('.btn-pantalla')) { b.textContent = d ? '🗗' : '⛶'; b.title = d ? 'Salir de la pantalla completa (F)' : 'Pantalla completa (F)'; }
  const m = $('btn-pantalla-menu'); if (m) m.textContent = d ? '🗗 Salir de la pantalla completa' : '⛶ Pantalla completa';
  const p = $('p-pantalla'); if (p) p.textContent = d ? '🗗 Salir de la pantalla completa' : '⛶ Pantalla completa';
}
document.addEventListener('fullscreenchange', pintarPantalla);
document.addEventListener('webkitfullscreenchange', pintarPantalla);
$('btn-pantalla-menu').onclick = () => pantallaCompleta();
$('p-pantalla').onclick = () => pantallaCompleta();
if (window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) { $('btn-pantalla-menu').hidden = true; $('p-pantalla').hidden = true; for (const b of document.querySelectorAll('.btn-pantalla')) b.hidden = true; }

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
(async () => {
  await cargarIndices();
  // ?escenario=azar:isla:1234 (o la preferencia guardada) → ese circuito aleatorio, aunque no esté guardado
  const pe0 = params.get('escenario') || prefs.escenario;
  if (/^azar:/.test(pe0 || '') && !indiceEsc.some(s => s.id === pe0)) { const s = entradaAzar(pe0); if (s) indiceEsc.push(s); }
  elegidoEsc = indiceEsc.find(s => s.id === pe0) || indiceEsc[0] || null;
  // ?coche=gen:12345 (o la preferencia guardada) → ese coche generado, aunque no esté en el garaje
  const sepC = separarId(params.get('coche') || prefs.coche); // ?coche=retro@wrc → el retro con el kit WRC
  if (sepC.kit) { prefs.prep = sepC.kit; }
  const pc = sepC.id;
  if (/^gen:\d+$/.test(pc || '') && !indiceCoches.some(c => c.id === pc)) { indiceCoches.push(entradaGenerado(+pc.slice(4))); setTimeout(() => nuevoGenerado(+pc.slice(4)), 50); }
  elegidoCoche = indiceCoches.find(c => c.id === sepC.id) || indiceCoches[0] || null;
  // ?escenario=<dirección de un .json> también vale
  const pe = params.get('escenario');
  if (pe && !indiceEsc.some(s => s.id === pe) && /\.json($|\?)/.test(pe)) { elegidoEsc = { id: 'url:' + pe, nombre: pe.split('/').pop(), desc: pe, icono: '🔗', url: pe }; indiceEsc.push(elegidoEsc); }
  if (params.get('vueltas')) prefs.vueltas = +params.get('vueltas');
  if (params.get('camara')) prefs.camara = params.get('camara');
  if (params.get('calidad')) prefs.calidad = params.get('calidad');
  if (PREPARACIONES[params.get('prep')]) prefs.prep = params.get('prep');
  if (params.has('hora')) { prefs.hora = params.get('hora'); $('sel-hora').value = prefs.hora; }
  if (TIEMPOS[params.get('tiempo')]) { prefs.tiempo = params.get('tiempo'); $('sel-tiempo').value = prefs.tiempo; }
  pintarMenu();
  requestAnimationFrame(bucle);
  if (params.has('jugar')) empezarPartida();
  else if (params.get('sala')) { grupo.codigoPedido = normalizarCodigo(params.get('sala')); if (prefs.piloto) entrarSala(grupo.codigoPedido); else { pintarGrupo(); aviso('Pon tu nombre de piloto y pulsa «Unirse» para entrar en la sala ' + grupo.codigoPedido, 6000); } }
})();

// Para las pruebas automáticas (Playwright) y para trastear desde la consola
window.__rallys = {
  get coche() { return coche; }, get crono() { return crono; }, get pista() { return pista; }, get obstaculos() { return obstaculos; },
  get escena() { return escena; }, get estado() { return estado; }, get camaras() { return camaras; }, controles, THREE,
  colocar(x, z, rumbo) { coche.reiniciar(x, z, rumbo); camaras.iniciada = false; },
  saltarCuenta() { tCuenta = 0.001; },
  // foto de un coche para su tarjeta (tools/exportar-coches-fijos.cjs la guarda junto al .glb)
  async foto(archivo) { const m = await cargarCoche(url(archivo)); return fotoCoche(m.objeto, 480, 266); },
  get publico() { return publico; }, set camaraFija(v) { camaraFija = v; }, get modelo() { return modelo; },
  get sala() { return sala; }, get grupo() { return grupo; }, get modoGrupo() { return modoGrupo; }, entrarSala, salirSala, empezarGrupo,
  get fantasma() { return fantasma; }, get marcas() { return marcas; }, get presas() { return presas; }, get luces() { return lucesCoche; }, set lucesModo(v) { lucesModo = v; }, get tiempo() { return tiempo; }, get rival() { return rival; }, get subida() { return subida; }, get versionEsc() { return versionEsc; },
  avanzar, set autopiloto(v) { autopiloto = v; }, get autopiloto() { return autopiloto; }
};
