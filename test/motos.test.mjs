// Motos: se inclinan hacia dentro de la curva (lo que pide la fuerza centrífuga), van derechas en recta y la
// inclinación no mueve sus ruedas (las cuatro de la física siguen apoyadas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Coche } from '../juego/coche.js';

const COCHES = JSON.parse(fs.readFileSync(new URL('../coches/indice.json', import.meta.url), 'utf8'));
const MOTOS = COCHES.filter(c => c.datos.moto);
const MM = { ejeDel: 0.75, ejeTras: -0.75, batalla: 1.5, via: 0.5, radio: 0.34, largo: 2.2, ancho: 0.85, alto: 1.4, zCentro: 0, techo: 1.4, moto: true };
const dt = 1 / 120;
const plana = { esc: { terreno: { tam: 1e5 } }, consultar: () => ({ y: 0, suelo: 0, tipo: 'asfalto', agua: 0, camino: null }) };

test('hay cinco motos en el índice, con sus datos', () => {
  assert.equal(MOTOS.length, 5);
  for (const m of MOTOS) assert.ok(m.datos.masa < 500 && m.datos.reparto === 0, m.id);
});

for (const m of MOTOS) {
  test(`${m.id}: derecha en recta, inclinada hacia dentro en curva`, () => {
    const c = new Coche(plana, MM, Object.assign({}, m.datos, { ayudas: 'altas' }));
    c.reiniciar(0, 0, 0);
    for (let k = 0; k < 120 * 30 && c.velocidad < 50 / 3.6; k++) c.paso(dt, { gas: 1, freno: 0, giro: 0 });
    assert.ok(Math.abs(c.bal) < 0.02, `en recta, inclinada ${c.bal}`);
    // curva a la izquierda (giro −1) a velocidad constante
    for (let k = 0; k < 120 * 3; k++) c.paso(dt, { gas: c.velocidad < 50 / 3.6 ? 0.5 : 0, freno: 0, giro: -1, analogico: true });
    assert.ok(c.r > 0.1, `gira a la izquierda (r = ${c.r})`);
    const esperada = -Math.atan(c.velocidad * c.r / 9.81);
    assert.ok(c.bal < -0.15, `se inclina a la izquierda (bal = ${c.bal.toFixed(2)})`);
    assert.ok(Math.abs(c.bal - esperada) < 0.16, `inclinación ${c.bal.toFixed(2)} y la de equilibrio ${esperada.toFixed(2)}`);
    for (const w of c.ruedas) assert.ok(w.contacto, 'las ruedas siguen en el suelo');
    // y a la derecha, al revés
    for (let k = 0; k < 120 * 3; k++) c.paso(dt, { gas: c.velocidad < 50 / 3.6 ? 0.5 : 0, freno: 0, giro: 1, analogico: true });
    assert.ok(c.bal > 0.15, `se inclina a la derecha (bal = ${c.bal.toFixed(2)})`);
  });
}
