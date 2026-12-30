// Saca los coches de Hacer coches con su propio exportador a Godot («🎮 Para Godot»), sin tocar nada a mano.
//   node herramientas/exportar_coches.cjs <carpeta de Hacer-coches-> [coche1,coche2…]
// Por cada coche deja en recursos/coches/<id>/ la carrocería, las ruedas y una foto; las medidas van a medidas.json.
// Necesita Playwright con Chromium.
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const RAIZ = path.resolve(process.argv[2]), SALIDA = path.join(__dirname, '../recursos/coches');
const COCHES = (process.argv[3] || Object.keys(JSON.parse(fs.readFileSync(path.join(SALIDA, 'fichas.json')))).join(',')).split(',');
const HTML = 'Parametric Car 3D Studio (2).html';

const GANCHO = `
window.__rallys = async key => {
  applyPresetCar(key); dirty = false; buildCar(); dirty = false; settleReveal();
  const made = await buildGodotFiles();
  car.updateMatrixWorld(true);
  const P = derive(PRESETS[CONFIG.model]), hubs = [], at = o => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  let volante = null, carcasas = [];
  car.traverse(o => {
    if (/^Wheel_/.test(o.name)) hubs.push(o);
    if (/^SteeringWheel/.test(o.name)) volante = volante || at(o);
  });
  const enRueda = o => { for (; o; o = o.parent) if (hubs.includes(o)) return true; return false; };
  car.traverse(o => { if (o.isMesh && o.visible && !enRueda(o)) carcasas.push(o); });
  const caja = new THREE.Box3(); carcasas.forEach(o => caja.expandByObject(o));
  const suelo = Math.min(...hubs.map(h => new THREE.Box3().setFromObject(h).min.y));
  const rayo = new THREE.Raycaster(), alto = z => { let y = 0; for (const x of [-0.45, 0, 0.45]) { rayo.set(new THREE.Vector3(x, 9, z), new THREE.Vector3(0, -1, 0)); const h = rayo.intersectObjects(carcasas, false)[0]; if (h) y = Math.max(y, h.point.y); } return y - suelo; };
  const perfil = []; for (let z = caja.min.z; z <= caja.max.z; z += 0.1) perfil.push([z, alto(z)]);
  const tscn = made.files.find(f => f.name.endsWith('/coche.tscn')).data, visual = {};
  const ids = Object.fromEntries([...tscn.matchAll(/ext_resource type="PackedScene" path="([^"]+)" id="(\\d+)"/g)].map(m => [m[2], m[1]]));
  for (const m of tscn.matchAll(/parent="Rueda_(\\w+)" instance=ExtResource\\("(\\d+)"\\)/g)) visual[m[1]] = ids[m[2]];
  const n = v => +v.toFixed(3), b64 = d => { let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return btoa(s); };
  return {
    medidas: { ruedas: hubs.map(h => { const p = at(h), tag = h.name.slice(6); return { id: tag, x: n(p.x), y: n(p.y - suelo), z: n(p.z), caida: n(h.rotation.z), malla: visual[tag].replace('.glb', '') }; }),
      min: [n(caja.min.x), n(caja.min.y - suelo), n(caja.min.z)], max: [n(caja.max.x), n(caja.max.y - suelo), n(caja.max.z)],
      cintura: n(P.beltY), techo: n(P.roofY), ancho: n(P.halfW * 2), cabina: [n(P.cabinRearZ), n(P.cabinFrontZ)], volante: volante && [n(volante.x), n(volante.y - suelo), n(volante.z)],
      perfil: perfil.map(p => p.map(n)), cv: made.spec.cv, kg: made.spec.kg },
    archivos: made.files.filter(f => f.name.endsWith('.glb') && !f.name.includes('/rival_')).map(f => [f.name.split('/').pop(), b64(f.data)]),
  };
};
window.__listo = true;
`;

(async () => {
  let html = fs.readFileSync(path.join(RAIZ, HTML), 'utf8');
  const fin = "$('splash').remove();"; if (!html.includes(fin)) throw new Error('Ha cambiado el final de la app: revisa el gancho');
  html = html.replace(/function renderFrame\(\)\{/, 'function renderFrame(){ return;').replace(fin, () => GANCHO + fin);
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(html); }
    const f = path.join(RAIZ, path.normalize(u)); if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', { '.js': 'text/javascript', '.wasm': 'application/wasm' }[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r);
  }).listen(0, '127.0.0.1');
  await new Promise(ok => srv.on('listening', ok));
  const nav = await chromium.launch(), p = await nav.newPage({ viewport: { width: 320, height: 240 } });
  p.on('pageerror', e => console.log('error en la app:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction('window.__listo', null, { timeout: 60000 });
  let fallos = 0;
  for (const id of COCHES) try {
    const t = Date.now(), { medidas, archivos } = await p.evaluate(k => window.__rallys(k), id), dir = path.join(SALIDA, id);
    fs.mkdirSync(dir, { recursive: true }); let kb = 0;
    for (const [nom, d] of archivos) { const b = Buffer.from(d, 'base64'); kb += b.length / 1024; fs.writeFileSync(path.join(dir, nom), b); }
    fs.writeFileSync(path.join(dir, 'medidas.json'), JSON.stringify(medidas));
    console.log(id.padEnd(16), `${Math.round(kb)} KB  ruedas=${medidas.ruedas.length} r=${medidas.ruedas[0].y} mallas=${archivos.length} volante=${medidas.volante}  ${medidas.cv} cv ${medidas.kg} kg  ${Date.now() - t} ms`);
  } catch (e) { fallos++; console.log('FALLO', id, e.message.split('\n')[0]); }
  await nav.close(); srv.close(); process.exit(fallos ? 1 : 0);
})();
