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

## Dos maneras de jugarlo

| | `rally.html` | `index.html` |
|---|---|---|
| Quién dibuja Moguer | **el visor de Moguer-3d, entero y sin tocar** | un visor propio, con una copia del tramo |
| Hace falta | el repositorio de Moguer-3d al lado (344 MB) | nada más que esta carpeta (13 MB) |
| Se ve | el pueblo completo: aceras, suelos, iglesia, arbolado, fachadas en HD | solo lo que hay a 42 m del tramo |
| Sirve para | jugar de verdad | móvil, artefacto, cualquier sitio |

### `rally.html` — el rally dentro de Moguer-3d

Esta es la buena. No copia nada: carga el `demo/index.html` de Moguer-3d tal cual
y le mete dentro el coche, las puertas de control y el cronómetro. El pueblo, el
terreno, las calles, las fachadas, los balcones, las aceras y el arbolado son los
suyos, con su luz y su carga de zonas por HD según dónde estés.

Hace falta servir los dos repositorios bajo la misma raíz:

```sh
cd ..                      # la carpeta que tiene Rallys/ y Moguer-3d/ al lado
python3 -m http.server 8000
```

y abrir <http://localhost:8000/Rallys/rally.html>. Si Moguer-3d está en otro
sitio, se le dice: `rally.html?visor=/donde/este/demo/index.html`.

Por dentro no hay iframe ni copia: **la página del rally es el visor**. Se trae su
`index.html`, se le pone un `<base>` a su carpeta para que sigan valiendo todas sus
rutas y su `importmap`, y se vuelcan en esta misma página su cabecera, su cuerpo y
sus scripts, en orden. Encima va el HUD del rally y al final `rally/motor.js`, que
así corre en la misma página que él: mismo `three`, misma escena, misma cámara. El
coche se mete en su escena y la cámara se le toma prestada enganchándose al
`updateMatrixWorld` de la suya, que three llama justo antes de dibujar (parchear el
prototipo del renderer no vale: en three el `render` es propio de la instancia). El
visor se queda en modo «a pie», que es el que carga las zonas según dónde estés, y
el coche lo va arrastrando. De mis datos solo usa `pista/visor.json` (0,4 MB): el
eje, el firme, los controles y los muros de los golpes.

### `index.html` — el visor propio

Hace falta un servidor web (la página carga `pista/tramo.json` por `fetch`):

```sh
python3 -m http.server 8000
```

y abrir <http://localhost:8000/>. Este se basta solo, y es el que se puede abrir
en el móvil o publicar suelto, pero el pueblo que dibuja es una reconstrucción
parcial: solo lo que se ve desde el tramo, y sin aceras ni iglesia.

- <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> o <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>: acelerar, frenar y girar.
- <kbd>espacio</kbd>: freno de mano (derrapa, sobre todo en tierra).
- <kbd>C</kbd>: cámara (persecución / aérea / capó) · <kbd>M</kbd>: mapa · <kbd>R</kbd>: reiniciar.
- En móvil y tableta salen mandos en pantalla: volante abajo a la izquierda, acelerador y
  freno abajo a la derecha, freno de mano encima, y cámara, mapa y reiniciar arriba.
- El tiempo arranca al pisar el acelerador y se guarda el mejor en el navegador.
- Los controles van cada 450 m; el último es la meta.
- Hay 18 puertas de control: verde la salida, amarillas las intermedias, roja la meta.
- `index.html?auto=1` activa un piloto automático que sigue el eje: sirve para comprobar
  que el tramo entero se puede rodar sin tocar nada. Lo hace en unos 9 minutos, a un ritmo
  muy prudente (frena en cada curva y se para en las dos de ángulo casi recto, de las que
  sale solo), así que hay margen de sobra para bajarlo.
- `window.__ir(metros)` salta a un punto del tramo, llevándose consigo el piloto automático
  y los controles pasados: sirve para sacar capturas y para rodar el tramo por mitades.

La luz va como en el visor de Moguer-3d: tono ACES filmic, cielo y rebote de suelo,
sol con sombras suaves (apagadas en móvil) y niebla a 650–2.800 m.

El agarre cambia con el firme (asfalto 100 %, adoquín 85 %, tierra 62 %, campo 42 %) y con
él la velocidad punta, la frenada y lo que derrapa el coche. Rozar una fachada no clava el
coche: rebota flojo y sigue arañando el muro.

## Cómo se hace la pista

`scripts/generar_pista.py` junta tres fuentes y escribe `pista/tramo.json` (3,9 MB),
`pista/fachadas.json` (6,8 MB), `pista/terreno.bin`, `pista/elementos.bin` y
`pista/orto.jpg`:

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
3. **Relieve y ortofoto**: el **MDT02 de 2 m** de Moguer-3d (`datos/mdt02_moguer.tif`, un
   GeoTIFF float32 en tiles con deflate y predictor 3, que `scripts/mdt02.py` lee sin más
   dependencias), remuestreado a una malla de 5 m, con la ortofoto PNOA de `demo/fondo.json`
   encima. Al norte de N 4129700, que es donde acaba el recorte del MDT02, se sigue con la
   malla de 10 m del fondo. El perfil del eje se suaviza y el terreno se hunde a la rasante
   de la carretera en una franja de 14 m, para que el firme no corte la malla.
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
5. **Balcones, rejas y cornisas**: el `elementos.glb` de cada zona de Moguer-3d (la malla
   que él saca de cada foto), dentro de `detalle.json`. El generador lo descomprime, lee el
   GLB a mano (un solo `geometry_0` de triángulos con `POSITION` y `COLOR_0`), se queda con
   los triángulos que se ven desde el tramo y ata cada uno a la casa que tiene la fachada
   más cerca, para bajarlo lo mismo que a ella: el terreno del corredor está rebajado a la
   rasante y si no se quedarían flotando. Lo que no tiene casa a menos de 2 m es de una
   huella que se ha quitado por pisar el eje y se descarta. Salen 116.288 triángulos, en
   `pista/elementos.bin`.
6. **Arbolado**: el `naturaleza.json` de Moguer-3d (23.374 árboles y 41.297 arbustos
   inventariados en el término). Se cogen los que están a menos de 120 m del eje y fuera de
   la calzada, con su especie, su escala y su giro: 1.408 árboles (naranjos, palmeras, pinos
   y olivos) y 2.603 arbustos, puestos a la cota de la pista y dibujados con `InstancedMesh`.

```sh
python3 scripts/generar_pista.py          # espera Moguer-3d al lado; o MOGUER_3D=/ruta
```

Y `scripts/pista_visor.py` saca de ahí `pista/visor.json`, que es lo único que
necesita `rally.html`: el eje, el firme, los controles y los muros, ya en el marco
del visor continuo de Moguer-3d (`X = E − 691697`, `Z = −(N − 4127550)`).

Para cambiar el tramo, se editan los puntos de paso (`PASOS`) en el script, en UTM
ETRS89 huso 29N (EPSG:25829). No hace falta ninguna dependencia: solo Python.

## Lo que todavía no hay

En `rally.html` no falta nada del pueblo, porque lo pone Moguer-3d. Lo que falta es
del coche: suspensión de verdad, daños, vueltas de campana, rivales y notas de tramo.

En `index.html`, que dibuja su propia copia, sí faltan:

- La iglesia (`iglesia.json`): el modelo de Nuestra Señora de la Granada.
- De `naturaleza.json` solo se usan árboles y arbustos; faltan el herbazal, los arroyos y
  las láminas de agua.
- Las aceras y los suelos (`suelos.json`).
- Las fotos de fachada borrosas se usan tal cual. Moguer-3d sabe rehacerlas en Python y
  simularlas; aquí se coge la que trae `detalle.json` y ya.

## Fuentes

- Calles: © colaboradores de OpenStreetMap, licencia ODbL.
- Casas y colores de fachada: Dirección General del Catastro, a través de Moguer-3d.
- Ortofoto PNOA y MDT02: © Instituto Geográfico Nacional de España (CNIG), licencia CC BY 4.0.
- three.js (`vendor/`), licencia MIT.
