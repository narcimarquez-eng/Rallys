# Rallys

Prueba de rally usando como circuito el pueblo de **Moguer** (Huelva) recreado en
[Moguer-3d](https://github.com/narcimarquez-eng/Moguer-3d): un tramo cronometrado que sale
del casco histórico, baja a la ribera del Tinto y acaba subiendo a la ermita de Montemayor.

## El tramo

**Moguer — La Ribera — Ermita de Montemayor**, 7,81 km, de la cota 2,9 m a la 66,8 m.

| | |
|---|---|
| Salida | Plaza del Cabildo, por la calle Andalucía (losas) |
| km 2,7 | Paseo de la Ribera, marismas del Tinto (cota 2,9 m) |
| Meta | Ermita de Nuestra Señora de Montemayor (cota 66,8 m) |
| Firme | 4,41 km de asfalto · 3,22 km de tierra · 0,18 km de losas |
| Anchos | 3,2 a 13 m, los medidos entre fachadas en el Catastro |

Son calles de verdad, con su nombre, su ancho y su rasante: un tramo urbano estrecho
tipo Montecarlo en el pueblo, y pista de tierra ancha en el campo.

## Jugar

Hace falta un servidor web (la página carga `pista/tramo.json` por `fetch`):

```sh
python3 -m http.server 8000
```

y abrir <http://localhost:8000/>.

- <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> o <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>: acelerar, frenar y girar.
- <kbd>espacio</kbd>: freno de mano (derrapa, sobre todo en tierra).
- <kbd>C</kbd>: cámara (persecución / aérea / capó) · <kbd>M</kbd>: mapa · <kbd>R</kbd>: reiniciar.
- El tiempo arranca al pisar el acelerador y se guarda el mejor en el navegador.
- Los controles van cada 450 m; el último es la meta.
- Hay 18 puertas de control: verde la salida, amarillas las intermedias, roja la meta.
- `index.html?auto=1` activa un piloto automático que sigue el eje: sirve para comprobar
  que el tramo entero se puede rodar sin tocar nada. Hace el tramo entero en unos 6:25,
  a un ritmo prudente (frena en cada curva), así que hay margen de sobra para bajarlo.

El agarre cambia con el firme (asfalto 100 %, adoquín 85 %, tierra 62 %, campo 42 %) y con
él la velocidad punta, la frenada y lo que derrapa el coche. Rozar una fachada no clava el
coche: rebota flojo y sigue arañando el muro.

## Cómo se hace la pista

`scripts/generar_pista.py` junta tres fuentes y escribe `pista/tramo.json` (1,4 MB) y
`pista/orto.jpg`:

1. **Trazado**: el callejero completo de OpenStreetMap (`datos/osm_calles.json`, bajado de
   Overpass; el script lo baja solo si falta). Hace falta el de OSM y no el de Moguer-3d
   porque allí las calles van por zonas de 300 × 300 m y solo existen las casillas con al
   menos 5 casas: los caminos del campo salen cortados. El recorrido es el camino más corto
   por los tres puntos de paso, penalizando ×6 lo ya recorrido para que la vuelta desde la
   ribera no repita las mismas calles. Como OSM solo pone vértices donde la calle cambia de
   dirección (rectas de 40 m y curvas en ángulo), el eje se parte en trozos de 6 m y se
   redondean las esquinas.
2. **Ancho y firme**: el ancho es el medido entre fachadas en Moguer-3d (por nombre de
   calle) y, si no lo hay, el de OSM o uno por tipo de vía. El tipo de vía de OSM da el
   firme y el agarre.
3. **Relieve y ortofoto**: el fondo de Moguer-3d (`demo/fondo.json`, malla de 10 m del MDT02
   y ortofoto PNOA de todo el término). El perfil del eje se suaviza y el terreno se hunde
   a la rasante de la carretera en una franja de 14 m, para que el firme no corte la malla.
4. **Casas**: las huellas del Catastro de las zonas de Moguer-3d por donde pasa el tramo,
   con el **color de pared y de zócalo sacado de su foto de fachada**, más las casas sueltas
   del campo. Se quitan las huellas que dejan menos de 1,75 m libres al eje (plazas
   peatonales, porches y vuelos del Catastro), que cerrarían el paso. Las fachadas son los
   muros con los que choca el coche.

```sh
python3 scripts/generar_pista.py          # espera Moguer-3d al lado; o MOGUER_3D=/ruta
```

Para cambiar el tramo, se editan los puntos de paso (`PASOS`) en el script, en UTM
ETRS89 huso 29N (EPSG:25829). No hace falta ninguna dependencia: solo Python.

## Lo que todavía no hay

- **Fachadas fotográficas**: Moguer-3d tiene 3.981 fotos de fachada del Catastro
  enderezadas, con balcones, rejas y huecos en 3D. Aquí las casas son prismas con el color
  de su foto; cargar las fotos de las zonas por las que pasa el coche es el siguiente paso.
- Relieve de 2 m (el MDT02 completo está en Moguer-3d) en lugar de la malla de 10 m.
- Suspensión de verdad, daños, vueltas de campana, rivales y notas de tramo.

## Fuentes

- Calles: © colaboradores de OpenStreetMap, licencia ODbL.
- Casas y colores de fachada: Dirección General del Catastro, a través de Moguer-3d.
- Ortofoto PNOA y MDT02: © Instituto Geográfico Nacional de España (CNIG), licencia CC BY 4.0.
- three.js (`vendor/`), licencia MIT.
