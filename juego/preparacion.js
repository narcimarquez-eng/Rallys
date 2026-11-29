// Preparación rally: los kits del creador de Hacer coches («Preparación Rally / WRC»), aplicados a un coche del menú.
// El coche preparado se construye con el creador (el puente pulsa el botón del kit, así que sale igual que allí) y
// sus datos para la física cambian según el kit. Un coche preparado se llama «<id>@<kit>» (p. ej. «retro@wrc» o
// «gen:1234@safari»): así viaja en las salas, los fantasmas y la clasificación.
// No depende de three.js (lo usan también las pruebas).

export const PREPARACIONES = {
  serie:  { nombre: 'De serie', corto: 'Serie' },
  wrc:    { nombre: 'WRC Asfalto', corto: 'WRC', boton: 'btnRallyWRC',
    datos: { potencia: 1.18, masa: 0.95, agarreFirme: 1.07, agarreSuelto: 1.03, frenada: 1.08 }, suma: { recorrido: 0.02 } },
  gravel: { nombre: 'Tierra / Grava', corto: 'Tierra', boton: 'btnRallyGravel',
    datos: { potencia: 1.12, masa: 0.96, agarreFirme: 0.96, agarreSuelto: 1.12 }, suma: { recorrido: 0.06, tope: 0.04 }, fija: { amortiguacion: 0.32 } },
  groupb: { nombre: 'Grupo B 80s', corto: 'Grupo B', boton: 'btnRallyGroupB',
    datos: { potencia: 1.4, masa: 0.9, agarreFirme: 1.02, agarreSuelto: 1.05 }, suma: { recorrido: 0.03 } },
  safari: { nombre: 'Raid / Safari', corto: 'Safari', boton: 'btnRallySafari',
    datos: { potencia: 1.08, masa: 1.06, agarreFirme: 0.95, agarreSuelto: 1.12 }, suma: { recorrido: 0.09, tope: 0.05, alturaCdg: 0.05 } }
};
// Coches fijos que no se preparan (motos aparte): no tienen sentido con un kit de rally
const SIN_PREPARACION = new Set(['heavy_truck', 'monster_truck']);

// ¿Admite preparación? c: entrada del menú (coche fijo del índice, que se llama como su diseño en el creador, o generado)
export function admitePreparacion(c) {
  if (!c || (c.datos && c.datos.moto) || (c.ficha && c.ficha.moto)) return false;
  if (c.semilla) return c.semilla < 1000000; // (las semillas de 1 000 000 en adelante son motos)
  return !!(c.archivo && /^coches\//.test(c.archivo) && !SIN_PREPARACION.has(c.id));
}

// Datos de la física con el kit (base: PARAMS_BASE de coche.js, para lo que el coche no trae)
export function datosPreparados(datos, kit, base) {
  const P = PREPARACIONES[kit];
  if (!P || !P.datos) return datos;
  const d = Object.assign({}, base || {}, datos || {}), out = Object.assign({}, datos || {});
  for (const [k, f] of Object.entries(P.datos)) out[k] = +(d[k] * f).toFixed(3);
  for (const [k, v] of Object.entries(P.suma || {})) out[k] = +((d[k] || 0) + v).toFixed(3);
  Object.assign(out, P.fija || {});
  out.masa = Math.round(out.masa / 5) * 5; out.potencia = Math.round(out.potencia);
  return out;
}

// «retro@wrc» → { id: 'retro', kit: 'wrc' }
export function separarId(id) {
  const m = /^(.*)@([a-z]+)$/.exec(id || '');
  return m && PREPARACIONES[m[2]] ? { id: m[1], kit: m[2] } : { id, kit: null };
}
