// Exporta a coches/<diseño>.glb los diseños que trae el creador realista de Hacer coches (vendor/hacer-coches,
// copiado con tools/actualizar-hacer-coches.sh), en su versión ligera (gltfpack).
//
// Uso (no hace falta servir el juego: el propio script le da a Chromium los archivos de esta carpeta):
//   node tools/exportar-coches-fijos.cjs                  # todos (coches, camiones y motos)
//   node tools/exportar-coches-fijos.cjs tucson moto_rally   # solo esos
//   node tools/exportar-coches-fijos.cjs --fotos moto_rally  # solo la foto (con el .glb que ya hay)
// Necesita Playwright (con su Chromium). Los datos de cada vehículo para la física están en coches/indice.json.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..'), BASE = 'http://rallys.local';
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
async function servir(contexto) {
  await contexto.route(BASE + '/**', r => {
    let p = decodeURIComponent(new URL(r.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(RAIZ, p);
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' } });
  });
}

(async () => {
  const navegador = await chromium.launch();
  const contexto = await navegador.newContext({ viewport: { width: 640, height: 480 } });
  await servir(contexto);
  const pagina = await contexto.newPage();
  await pagina.goto(BASE + '/vendor/hacer-coches/creador.html');
  await pagina.waitForFunction(() => window.__rallys, null, { timeout: 180000 });
  const presets = await pagina.evaluate(() => window.__rallys.presets);
  const args = process.argv.slice(2), soloFotos = args.includes('--fotos'), nombres = args.filter(a => a !== '--fotos');
  const elegidos = nombres.length ? nombres : Object.keys(presets);
  for (const clave of soloFotos ? [] : elegidos) {
    const b64 = await pagina.evaluate(async clave => {
      const r = await window.__rallys.coche({ preset: clave, glb: true, ligero: true });
      let s = ''; for (let i = 0; i < r.bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, r.bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, clave);
    const destino = path.join(__dirname, '..', 'coches', clave + '.glb');
    fs.writeFileSync(destino, Buffer.from(b64, 'base64'));
    console.log(`${clave} (${presets[clave].nombre}) → coches/${clave}.glb, ${(fs.statSync(destino).size / 1e6).toFixed(1)} MB`);
  }
  // Fotos para las tarjetas del menú, hechas con el propio juego (coches/<diseño>.jpg)
  await pagina.goto(BASE + '/');
  await pagina.waitForFunction(() => window.__rallys && window.__rallys.foto, null, { timeout: 60000 });
  for (const clave of elegidos) {
    const datos = await pagina.evaluate(archivo => window.__rallys.foto(archivo), `coches/${clave}.glb`);
    fs.writeFileSync(path.join(__dirname, '..', 'coches', clave + '.jpg'), Buffer.from(datos.split(',')[1], 'base64'));
    console.log(`foto → coches/${clave}.jpg`);
  }
  await navegador.close();
})();
