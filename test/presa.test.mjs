// Presas (juego/circuitos.js, presa-forma.js): la carretera cruza el valle por la coronación, plana y seca; a un lado,
// el embalse unos metros por debajo; al otro, el fondo de la garganta con su río, mucho más abajo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Pista } from '../juego/pista.js';
import { formaPresa } from '../juego/presa-forma.js';
import { registrarCircuitosRallys } from '../juego/circuitos.js';

const E = registrarCircuitosRallys(createRequire(import.meta.url)('../vendor/mundos/js/rally-disenado.js'));

test('Embalse del Pinar: coronación plana, embalse a un lado y río al fondo del otro', () => {
  const esc = E.crear({ plantilla: 'rallys_presa', semilla: 1 });
  assert.equal(esc.presas.length, 1);
  const F = formaPresa(esc.presas[0]), pi = new Pista(E, esc);
  const enCarretera = [-60, -30, 0, 30, 60].map(u => { const q = F.mundo(u, 0); return pi.consultar(q.x, q.z); });
  for (const q of enCarretera) { assert.ok(q.camino, 'la carretera va por la coronación'); assert.equal(q.agua, 0); assert.equal(q.tipo, 'asfalto'); }
  const ys = enCarretera.map(q => q.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.05, 'coronación plana');
  const arriba = pi.consultar(F.mundo(0, 60).x, F.mundo(0, 60).z), abajo = pi.consultar(F.mundo(F.cauce(150), -150).x, F.mundo(F.cauce(150), -150).z);
  assert.ok(arriba.agua > 15, `embalse hondo (${arriba.agua.toFixed(1)} m)`);
  assert.ok(F.nivel < ys[0] - 2 && F.nivel > ys[0] - 6, 'el agua, unos metros por debajo de la carretera');
  assert.ok(abajo.agua > 0.2 && abajo.agua < 2, `río al fondo (${abajo.agua.toFixed(2)} m)`);
  assert.ok(abajo.suelo < ys[0] - F.Dm + 2, `la garganta, ${(ys[0] - abajo.suelo).toFixed(0)} m más abajo`);
  // la presa, con sus muros de hormigón en la coronación
  const c = pi.caminos.find(x => x.cerrado).c;
  assert.ok(c.barreras.some(b => b.tipo === 'muro' && b.lado === 'ambos'));
});
