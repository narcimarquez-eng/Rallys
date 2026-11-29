// Lluvia: menos agarre (se frena en más metros), charcos siempre en el mismo sitio de cada circuito, que frenan y
// tiran del coche hacia el lado que los pisa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Pista, agarreCon } from '../juego/pista.js';
import { Coche } from '../juego/coche.js';

const E = createRequire(import.meta.url)('../vendor/mundos/js/escenario-core.js');
const M = { ejeDel: 1.38, ejeTras: -1.3, batalla: 2.68, via: 1.7, radio: 0.36, largo: 4.1, ancho: 1.85, alto: 1.45, zCentro: 0.05, techo: 1.45 };
const dt = 1 / 120;
const plana = (lluvia, charco) => ({ lluvia, esc: { terreno: { tam: 1e5 } },
  consultar: (x, z) => charco && charco(x, z) ? { y: 0, tipo: 'charco', agua: 0.1, charco: { tipo: 'asfalto' } } : { y: 0, tipo: 'asfalto', agua: 0, charco: null } });

function frenada(lluvia) {
  const c = new Coche(plana(lluvia), M, { ayudas: 'altas' });
  c.reiniciar(0, 0, 0);
  while (c.velocidad < 100 / 3.6) c.paso(dt, { gas: 1, freno: 0, giro: 0 });
  const z0 = c.z;
  for (let k = 0; k < 120 * 15 && c.velocidad > 0.5; k++) c.paso(dt, { gas: 0, freno: 1, giro: 0 });
  return c.z - z0;
}

test('con lluvia se frena en más metros', () => {
  const seco = frenada(0), lluvia = frenada(0.65), tormenta = frenada(1);
  assert.ok(lluvia > seco * 1.1, `seco ${seco.toFixed(1)} m, lluvia ${lluvia.toFixed(1)} m`);
  assert.ok(tormenta > lluvia, `tormenta ${tormenta.toFixed(1)} m`);
});

test('el agarre mojado según la superficie', () => {
  assert.ok(agarreCon('asfalto', 1) < agarreCon('asfalto', 0));
  assert.ok(agarreCon('arena', 1) > agarreCon('arena', 0), 'la arena mojada agarra más');
  assert.equal(agarreCon('barro', 0), 0.48);
});

test('charcos: con lluvia, siempre los mismos en el mismo circuito, sobre el camino', () => {
  const esc = E.crear({ plantilla: 'rally', semilla: 4242 });
  const a = new Pista(E, esc), b = new Pista(E, esc);
  a.ponerLluvia(1); b.ponerLluvia(1);
  assert.ok(a.charcos.length > 10, `${a.charcos.length} charcos`);
  assert.deepEqual(a.charcos.map(c => [c.x, c.z]), b.charcos.map(c => [c.x, c.z]));
  const c = a.charcos[0], q = a.consultar(c.x, c.z);
  assert.equal(q.tipo, 'charco'); assert.ok(q.agua > 0.05 && q.camino);
  a.ponerLluvia(0.65); assert.ok(a.charcos.length < b.charcos.length, 'con menos lluvia, menos charcos');
  a.ponerLluvia(0); assert.equal(a.charcos.length, 0); assert.notEqual(a.consultar(c.x, c.z).tipo, 'charco');
});

test('un charco bajo el lado izquierdo frena y tira del coche hacia la izquierda', () => {
  // charco a la izquierda (x > 0) entre z = 40 y z = 46
  const c = new Coche(plana(1, (x, z) => x > 0 && z > 40 && z < 46), M, { ayudas: 'no' });
  c.reiniciar(0, 0, 0);
  while (c.z < 40) c.paso(dt, { gas: c.velocidad < 70 / 3.6 ? 1 : 0, freno: 0, giro: 0 });
  const v0 = c.velocidad;
  while (c.z < 46) c.paso(dt, { gas: 0, freno: 0, giro: 0 });
  assert.ok(c.velocidad < v0 - 0.5, `frena: ${(v0 * 3.6).toFixed(0)} → ${(c.velocidad * 3.6).toFixed(0)} km/h`);
  assert.ok(c.rumbo > 0.005, `gira a la izquierda (rumbo ${c.rumbo.toFixed(3)})`);
});
