# Rallys

Prueba de rally usando como circuito el pueblo de **Moguer** (Huelva) recreado en
[Moguer-3d](https://github.com/narcimarquez-eng/Moguer-3d): un tramo cronometrado que sale
del casco histórico, baja a la ribera del Tinto y acaba subiendo a la ermita de Montemayor.

## El tramo

**Moguer — La Ribera — Ermita de Montemayor**, 7,86 km, de la cota 2,9 m a la 66,8 m.

| | |
|---|---|
| Salida | Plaza del Cabildo, por la calle Andalucía (losas) |
| km 2,7 | Paseo de la Ribera, marismas del Tinto (cota 2,9 m) |
| Meta | Ermita de Nuestra Señora de Montemayor (cota 66,8 m) |
| Firme | 4,45 km de asfalto · 3,23 km de tierra · 0,18 km de losas |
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
  que el tramo entero se puede rodar sin tocar nada. Lo hace en unos 9 minutos, a un ritmo
  muy prudente (frena en cada curva y se para en las dos de ángulo casi recto, de las que
  sale solo), así que hay margen de sobra para bajarlo.
- `window.__ir(metros)` salta a un punto del tramo, llevándose consigo el piloto automático
  y los controles pasados: sirve para sacar capturas y para rodar el tramo por mitades.

El agarre cambia con el firme (asfalto 100 %, adoquín 85 %, tierra 62 %, campo 42 %) y con
él la velocidad punta, la frenada y lo que derrapa el coche. Rozar una fachada no clava el
coche: rebota flojo y sigue arañando el muro.

## Cómo se hace la pista

`scripts/generar_pista.py` junta tres fuentes y escribe `pista/tramo.json` (3,9 MB),
`pista/fachadas.json` (6,8 MB) y `pista/orto.jpg`:

1. **Trazado**: el callejero completo de OpenStreetMap (`datos/osm_calles.json`, bajado de
   Overpass; el script lo baja solo si falta). Hace falta el de OSM y no el de Moguer-3d
   porque allí las calles van por zonas de 300 × 300 m y solo existen las casillas con al
   menos 5 casas: los caminos del campo salen cortados. El recorrido es el camino más corto
   por los tres puntos de paso, penalizando ×6 lo ya recorrido para que la vuelta desde la
   ribera no repita las mismas calles. Como OSM solo pone vértices donde la calle cambia de
   dirección (rectas de 40 m y curvas en ángulo), el eje se parte en trozos de 6 m y se
   redondean las esquinas.
2. **Ancho, centrado y firme**: el ancho de partida es el medido entre fachadas en
   Moguer-3d (por nombre de calle); si no lo hay, el de OSM o uno por tipo de vía. Pero el
   eje de OpenStreetMap no va por el medio de la calle —en la calle Andalucía llega a pasar
   por dentro de las huellas del Catastro—, así que en cada punto se corta la perpendicular
   con las fachadas, se busca el trozo libre y el eje se corre a su centro (como el `off`
   medido de Moguer-3d). La calzada se recorta luego a lo que de verdad queda libre a cada
   lado, y puede ser asimétrica. El tipo de vía de OSM da el firme y el agarre.
3. **Relieve y ortofoto**: el fondo de Moguer-3d (`demo/fondo.json`, malla de 10 m del MDT02
   y ortofoto PNOA de todo el término). El perfil del eje se suaviza y el terreno se hunde
   a la rasante de la carretera en una franja de 14 m, para que el firme no corte la malla.
4. **Casas y fachadas**: las partes de edificio del Catastro de las zonas de Moguer-3d por
   donde pasa el tramo (12.557 en el corredor), más las casas sueltas del campo. Cada casa
   que da a una calle lleva **la fachada reconstruida de Moguer-3d**:
   - las que no tienen foto aprovechable llevan la **fachada dibujada a partir del Catastro**
     (zócalo, puerta o ventana con reja abajo, balconera con balcón y barandilla arriba, una
     por cada 3,2 m y tantas plantas como diga el Catastro), con el color de la casa: 2.428
     paños;
   - las que sí tienen imagen llevan la **imagen de fachada de `detalle.json`** —la foto del
     Catastro enderezada, la rehecha en Python o la fachada simulada, según la calidad de la
     foto—, colocada con su `asp`, sus repeticiones y su perfil de alturas: 534 paños con 519
     imágenes (5,1 MB). Solo se traen las que se ven desde el tramo (a menos de 42 m).

   El resto de muros van con el color de pared y de zócalo sacado de la foto. Las fachadas
   son los muros con los que choca el coche.

```sh
python3 scripts/generar_pista.py          # espera Moguer-3d al lado; o MOGUER_3D=/ruta
```

Para cambiar el tramo, se editan los puntos de paso (`PASOS`) en el script, en UTM
ETRS89 huso 29N (EPSG:25829). No hace falta ninguna dependencia: solo Python.

## Lo que todavía no hay

- **Balcones, rejas y huecos en 3D**: Moguer-3d los saca de cada foto y los exporta en
  `elementos.glb` por zona. Aquí las fachadas son planas (la imagen ya trae los balcones
  pintados); traerse el GLB de las zonas del tramo es el siguiente paso.
- **Cornisas y aleros**: las fachadas acaban a hueso contra el cielo.
- Relieve de 2 m (el MDT02 completo está en Moguer-3d) en lugar de la malla de 10 m.
- Suspensión de verdad, daños, vueltas de campana, rivales y notas de tramo.

## Fuentes

- Calles: © colaboradores de OpenStreetMap, licencia ODbL.
- Casas y colores de fachada: Dirección General del Catastro, a través de Moguer-3d.
- Ortofoto PNOA y MDT02: © Instituto Geográfico Nacional de España (CNIG), licencia CC BY 4.0.
- three.js (`vendor/`), licencia MIT.
