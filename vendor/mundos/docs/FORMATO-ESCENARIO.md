# Formato `.escenario.json` (versión 1)

Lo produce el Creador de Escenarios (exportar, o el guardado del navegador) y lo leen el visor y los juegos.
Unidades en **metros**. Ejes como en three.js: `x` y `z` en el suelo, `y` hacia arriba. El terreno está centrado en el origen.

```jsonc
{
  "format": "escenario-3d",       // siempre así
  "version": 1,
  "id": "esc-…", "nombre": "Circuito del valle", "descripcion": "",
  "plantilla": "rally",           // de qué plantilla salió (informativo)
  "semilla": 4242,
  "nextId": 31,                   // contador para ids nuevos
  "creado": "…", "actualizado": "…",
  "terreno": { … },
  "ambiente": { "hora": 13, "niebla": 0.35, "nubes": 0.4, "cielo": "foto" },   // cielo: "foto" (fotos 360°; "auto" igual) o "procedural"
  "caminos": [ /* Camino */ ],
  "elementos": [ /* Elemento */ ],
  "enlaces": { "rpgBase": "https://narcimarquez-eng.github.io/Creador-de-mundos-Rpg/" },
  "glbs": { "m1a2b3": { "nombre": "torre", "tam": 123456, "bytes": "…base64 (solo si se exporta con modelos)…" } }
}
```

## Terreno
| Campo | Descripción |
|---|---|
| `tam` | Lado del terreno en metros. Va de `-tam/2` a `tam/2` en `x` y en `z`. |
| `res` | Puntos por lado de la rejilla (65, 129, 257 o 513). Distancia entre puntos: `tam / (res − 1)`. |
| `alturas` | `Float32Array` de `res × res` en **base64** (little-endian). Índice `j·res + i`; el punto `(i, j)` está en `x = −tam/2 + i·paso`, `z = −tam/2 + j·paso`. |
| `materiales` | `Uint8Array` de `res × res` en base64: material pintado en cada punto (0 = automático). Ver la tabla. |
| `vegetacion` | `Uint8Array` de `res × res` en base64 (opcional): vegetación baja pintada. 0 = automática, 255 = nada, 1–250 = `1 + tipo·50 + (densidad − 1)` con `tipo` 0 hierba, 1 trigo, 2 flores, 3 hierba alta, 4 bambú y `densidad` 1–50 (÷ 50). `Escenario.vegetacionEn(esc, x, z)` da lo que crece en un punto. |
| `hierbaAuto` | Densidad (0–1) de la hierba automática sobre los suelos de hierba, hierba seca y musgo. 0 = sin hierba automática. |
| `bioma` | `templado`, `desierto`, `tropical`, `nevado`, `volcanico` u `otono`: decide los materiales automáticos y el color del agua. |
| `rocaPared` | Roca de las paredes, riscos y cumbres de roca: `auto` (la del bioma, por defecto), `mezcla`, `granito`, `gris`, `musgo`, `estratos`, `ocre`, `oscura` o `roca` (la genérica). Materiales 14–19 = esas piedras. |
| `gen` | Parámetros con los que se generó: `{ tipo, escala, altura, octavas, base, semilla, riscos }` (`riscos`: 0–1, riscos en las laderas altas). `tipo`: `plano`, `colinas`, `montanas`, `isla`, `archipielago`, `valle`, `dunas`, `mesetas`, `canon`, `crater`, y de relieve llamativo `canones`, `desfiladero`, `mesas`, `acantilados`, `tepuis`. |
| `agua` | `{ activa, nivel, color }`: plano de agua a esa altura (`color` null = el del bioma). |
| `bordes` | `cortado` (bloque) o `infinito` (en el visor el agua llega al horizonte y no se dibuja el borde). |
| `cotaNieve` | Opcional: altura (m) a partir de la que el material automático es la «cima» del bioma (nieve en el templado). Sin ella, la cima es el 18 % más alto del terreno si hay más de 40 m de desnivel. |

Materiales: 0 automático · 1 hierba · 2 hierba seca · 3 tierra · 4 roca · 5 arena · 6 nieve · 7 asfalto · 8 barro · 9 grava · 10 musgo · 11 ceniza · 12 hielo · 13 baldosa.

Altura en un punto cualquiera: interpolación bilineal (`Escenario.alturaEn`).

## Camino
```jsonc
{ "id": "c_1", "nombre": "Circuito", "tipo": "grava", "ancho": 11, "cerrado": true, "bordes": false,
  "puntos": [ { "x": -120, "z": 40 }, … ],
  "tramos": [ { "desde": 700, "hasta": 1100, "tipo": "asfalto" } ],
  "barreras": [ { "tipo": "guardarrail", "lado": "ambos", "desde": 700, "hasta": 1100, "separacion": 0.8 } ] }
```
Además, opcionales (los archivos de antes se cargan con listas vacías):
- `tramos: [{ desde, hasta, tipo }]`: superficie distinta entre dos distancias (m desde el inicio). Si se solapan, manda el último. En un circuito (`cerrado`) un tramo con `hasta < desde` pasa por la salida.
- `barreras: [{ tipo, lado, desde, hasta, separacion }]`: `tipo` = `cinta`, `valla_madera`, `guardarrail`, `neumaticos`, `muro`, `balas_paja`, `conos` o `valla_publi`; `lado` = `ambos`, `izq` o `der` (izquierda según el sentido del camino); `separacion` = metros desde el borde del camino.

Con `tipo: "riachuelo"` el camino es agua: corre del primer punto al último, `profundidad` (opcional, m) es la hondura del cauce (por defecto 22 % del ancho, entre 0,5 y 2 m).

Los puntos son de control: la línea real es una curva Catmull-Rom que pasa por ellos (`Escenario.muestrearCamino(c, paso)` → `[{ x, z, d }]`, `d` = metros desde el inicio). `cerrado` une el último con el primero (circuito). `tipo`: `tierra`, `grava`, `asfalto`, `piedra`, `arena`, `barro`, `nieve`. `bordes`: líneas blancas a los lados.

## Elemento
```jsonc
{ "id": "pue_3", "tipo": "pueblo", "nombre": "Valdris",
  "x": 120, "z": -340,     // posición en el suelo
  "y": 0,                  // metros por encima del terreno en (x, z)
  "rotY": 90,              // giro en grados; con 0 el elemento mira hacia +z
  "escala": 1,             // no se usa en las áreas (usan props.radio)
  "props": { … } }         // depende del tipo
```

| Tipo | Forma | `props` |
|---|---|---|
| `caja` | punto | `ancho, alto, fondo, color` |
| `plataforma` | punto | `ancho, fondo, grosor, color, borde` (color de la cara de arriba). Opcionales: `movimiento` y `cae` (ver «Plataformas que se mueven o caen»), `estilo` (`islote`, `piedra`, `madera`; sin él, caja de colores), `piedra` (foto de roca de los islotes y piedras), `suelo` (islote: id de material de la capa de arriba, p. ej. 2 hierba seca, 5 arena, 6 nieve, 11 ceniza; sin él, césped), `textura` |
| `rampa` | punto | `ancho, alto, largo, color` (sube hacia +z) |
| `cilindro`, `esfera` | punto | `radio, (alto), color` |
| `muro` | punto | `largo, alto, grosor, color` (a lo largo de x) |
| `arbol` | punto | `especie`: con modelo (`liquidambar`, `pinsapo`, `pino_pinonero`, `palmera_datilera`) o sencilla (`roble`, `pino`, `abeto`, `palmera`, `abedul`, `seco`, `cactus`); `alto` en m (0 = la del modelo) |
| `roca` | punto | `tam, color` |
| `bosque` | área | `radio, especie` (o `mixto`: mezcla según el bioma), `densidad` (árboles cada 1000 m²), `tamano` (× la altura de los árboles con modelo), `altoMin, altoMax` (árboles sencillos), `rocas, semilla`, `holgura` (m libres de más junto a los caminos) |
| `rocas` | área | `radio, cantidad, tamMin, tamMax, color, semilla` |
| `lago` | área | `radio, nivel` (altura del agua sobre el suelo del centro), `color`, `forma` (semilla de la orilla irregular; `Escenario.excavarLago` hace el vaso), `lava` (opcional: `true` = lava) |
| `agua` | punto | Lámina rectangular a la altura del elemento: `ancho` (de lado), `largo` (a lo largo de su Z local, `rotY`), `color`, `corriente` (0 = quieta; arrastra), `lava` (opcional: `true` = lava; para el juego, igual que el agua: caer es caer), `nadable` (opcional: `true` = se cruza nadando; la lava nunca; en el mundo pequeño siempre viene) |
| `puente` | punto | `modelo` (`romano`, `torreon`, `madera`, `riotinto`, `muelle`), `largo` y `ancho` (m; 0 = los del modelo), `camino` (id del camino que cruza). Cruza a lo largo de su X local (`rotY`); `Escenario.puentesDeCamino` da los tramos del camino que van por él. |
| `casa` | punto | Casa de sólido exacto: `ancho` (X local), `fondo` (Z local), `alto` (del suelo al alero o a la azotea), `tejado` (`plano`: azotea; `dos_aguas`: cumbrera a lo largo del ancho, `altoTejado` m sobre el alero), `pared` y `cubierta` (fotos de la biblioteca, p. ej. `piedra/t07`, `tejados/t01`). Las paredes bajan 0,5 m bajo el suelo. Lo que se dibuja de más (cornisa, contraventanas, macetas) sobresale menos de 0,3 m y queda por debajo de la azotea. En el mundo pequeño llevan `huella` (solar reservado: el pueblo no pone casas, calles ni árboles), igual que la salida. |
| `cascada` | punto | Lámina de agua vertical de `ancho` × `alto` (de la base del elemento hacia arriba) que cae hacia su +Z local; `color`, `lava` (opcional). Solo se ve: para el juego, el agua es la poza (`lago`) de su pie. |
| `trampolin` | punto | Sólido elíptico de `radio` (o `ancho` × `fondo`), de la base (`alturaEn + y`) a la base + `alto`. Al pisarlo lanza hasta `impulso` m. `forma`: `seta` o `tronco` (solo el dibujo). |
| `geiser` | punto | Chorro de `radio` m que lanza hasta `impulso` m mientras está encendido: **encendido si `((t / periodo + fase) mod 1) · periodo < activo`**, con `t` en segundos desde el inicio de la partida. `agua`: de agua (si no, vapor y lava). |
| `zona_deslizar` | punto | Rectángulo girado `rotY` (`ancho` en X local, `largo` en Z local) o círculo (`radio` > 0) donde se resbala; `superficie`: `hielo`, `arena`, `barro` o `hierba`. No se dibuja (el suelo ya tiene su material). |
| `tirolina` | punto | Poste de `alto` m en el elemento; el cable va de lo alto del poste (`alturaEn + y + alto`) a `hasta: { x, y, z }` (mundo), siempre bajando (8–20 %). |
| `viento` | punto | Caja girada `rotY` (`ancho` × `largo`) o cilindro (`radio` > 0), de la base (`alturaEn + y`) a la base + `alto`; empuja en `direccion` (unitaria) con `fuerza` m/s². |
| `potenciador` | punto | `tipo` (`doble_salto`: pluma, `velocidad`: botas, `iman`: brújula, `planeador`: cometa) y `duracion` (s). Flota a `y` m. |
| `escalera` | punto | Escalera de piedra adosada: `ancho` × `largo`, sube `alto` hacia su +Z local (como `rampa`), con peldaños; `textura`. Para chocar, una rampa. |
| `escalera_mano` | punto | `ancho, alto`. (x, z) = pie de la fachada; `rotY` = hacia donde mira (el lado desde el que se sube). Se trepa empujando hacia ella y se pasa arriba al llegar. |
| `apilado` | punto | Entrada apilada a una casa: `medio`, `lado` y `piezas: [{ x, z (centro, en el mundo), ancho, fondo (ejes del elemento, girado rotY), alto (de la calle a lo alto), aspecto }]` con `aspecto` `caja`, `barril`, `paca`, `carro`, `toldo`, `tejadillo`, `brocal`, `muro`, `peldano` o `balcon`. Se pisa lo alto de cada pieza. |
| `andamio` | punto | `ancho × fondo` girado `rotY`; tablones de `grosor` a las alturas `niveles` (m sobre el suelo, separados ≤ 2 m), que se atraviesan desde abajo. |
| `solar` | punto | Solar reservado (`huella`): el pueblo no pone allí casas, calles ni árboles. No se dibuja. |
| `gema` | punto | `orden, color, tam`. Coleccionable de los desvíos del mundo pequeño (a `y` m sobre el suelo, como la moneda). |
| `peligro` | punto | Peligro o enemigo del mundo pequeño: `clase` (`rodante`, `pinchos`, `patrulla`, `pendulo`, `llamarada`), `aspecto` (según el bioma) y los datos de su clase; ver «Peligros y enemigos». Solo se dibuja: el juego hace el choque con `Escenario.estadoPeligro`. |
| `adorno` | punto | Decoración que solo se ve (sin sólido ni colisión): `tipo` (`valla`, `murete`, `ruina`, `carro`, `pozo`, `farol`, `tendedero`, `banderines`, `seta`, `tronco`, `hito`, `cantos`, `huesos`, `fumarola`, `cactus`), `largo` (m, para vallas, muretes, ruinas, cuerdas y troncos), `detalle` (1 siempre; 2 no se dibuja en calidad baja) y `semilla`. La plantilla de plataformas en el mundo pequeño los pone fuera de la parte pisable. |
| `inicio` | punto | `color`. Salida del jugador, mirando a `rotY`. |
| `meta` | punto | `ancho, alto`. Arco de meta. |
| `checkpoint` | punto | `orden, ancho, alto, color` |
| `moneda` | punto | `color, tam`. Coleccionable. |
| `luz` | punto | `color, intensidad, alcance` |
| `cartel` | punto | `texto, color` |
| `camara` | punto | `altura, inclinacion`. Punto de vista para el visor (dirección = `rotY`). |
| `glb` | punto | `modelo`, `alturaObjetivo` (0 = tamaño original), `sombras`, `huella` (opcional, `[ancho, fondo]` en m: dentro de un pueblo, solar libre de casas y calles) |
| `enemigo` | punto | `modelo, alturaObjetivo, nivel` |
| `pueblo` | área | `radio, nivel, notas, cfg` — `cfg` es **la configuración del Creador de Pueblos** (la misma que `town.cfg` del Creador de Mundos: `style, terrainType, seed, size, houseDensity, …, rotation, exits, edits`). `cfg.exits[].angle` son las salidas (grados locales, `atan2(z, x)`); `Escenario.puntoSalidaPueblo(el, angulo)` da el punto del borde donde enlaza el camino. |
| `zona` | área | `radio, subtipo` (caza, elite, jefe, pvp, segura, arena), `nivelMin, nivelMax, semilla, enemigos: [{ modelo, cantidad, alto }]` |
| `mazmorra` | punto | `nivel, dungeon` — `dungeon` es la configuración del Creador de Mazmorras. |

### Plataformas que se mueven o caen
`props.movimiento = { tipo, eje, amplitud, periodo, fase }`: la posición del elemento (`x, y, z`) es el centro del
movimiento. En el instante `t` (s), con `w = 2π · (t / periodo + fase)`:
- `vaiven`: centro + `eje` · `amplitud` · sen(w) (`eje` = `[dx, dy, dz]` unitario, en el mundo; `[0, 1, 0]` = ascensor).
- `circular`: centro + (`amplitud` · cos(w), 0, `amplitud` · sen(w)) (círculo horizontal).

`props.cae = s`: al pisarla cae a los `s` segundos y vuelve a su sitio a los 4 s.

### Peligros y enemigos
Elementos `peligro` (solo con `mundo: true`). Su estado en el instante `t` (s desde el inicio de la partida, el mismo reloj
que las plataformas móviles) lo da `Escenario.estadoPeligro(el, t)` → `{ visible, activo, x, y, z, giro }`, función pura que
usan el dibujo y el juego. `frac(v) = v − ⌊v⌋`. `props.suelo` es la altura del suelo (m) en la posición del elemento.
- **`patrulla`** (bicho que va y viene): `a`, `b` (`{x, y, z}` sobre el suelo), `vel` (m/s), `radio`, `alto`, `fase` y
  `movimiento = { tipo: 'vaiven', eje, amplitud, periodo, fase }` con la fórmula de las plataformas: la posición del elemento es
  el centro de `a`–`b` y, con `w = 2π · (t / periodo + fase)`, el bicho está en centro + `eje` · `amplitud` · sen(w)
  (`eje` unitario en 3D, sigue la cuesta; `periodo = 2π · amplitud / vel`). `y` es el centro del cuerpo
  (`suelo + eje.y · amplitud · sen(w) + alto / 2`); `giro` = 0 si va hacia `b` (cos(w) ≥ 0) y π si vuelve. Radio ≤ 0,7 m y
  alto ≤ 1 m: se salta por encima o se rodea; si se le cae encima, rebota y el juego lo quita (por `id`).
- **`rodante`** (roca, castaña, rodadora, bola de nieve, roca de lava): `puntos` (`[{x, y, z}]`, sobre el suelo, de arriba abajo de
  una rampa), `largo` (m del recorrido), `radio` (≤ 0,6), `vel`, `periodo`, `fase`. Con `d = vel · frac(t / periodo + fase) · periodo`:
  si `d > largo`, no está (`visible: false`); si no, el centro está a `d` m de `puntos[0]` por la polilínea, `radio` m por encima;
  `giro = d / radio` (lo que ha rodado). `periodo ≥ largo / vel + 1,2`: entre una y la siguiente hay al menos 1,2 s libres.
- **`pinchos`**: `ancho` (X local), `fondo` (Z local, a lo largo de la ruta), `alto` (0,6), `rotY` del elemento, `anchoRuta` y,
  si salen y se esconden, `ciclo = { periodo, fuera, fase }`: activos si `frac(t / periodo + fase) < fuera` (sin `ciclo`, siempre).
  Fijos solo si se saltan (fondo ≤ 1,6 m) o se rodean (ancho ≤ 90 % de la media anchura del camino).
- **`pendulo`** (tronco u hacha): `pivote` (`{x, y, z}`), `largo`, `amplitud` (rad), `periodo`, `fase`, `plano` (`[dx, 0, dz]`
  unitario, de lado a lado del camino), `radio` de la cabeza y `poste` (m del pivote al poste). Con
  `θ = amplitud · sen(2π · (t / periodo + fase))`, la cabeza está en `pivote + plano · largo · sen θ − (0, largo · cos θ, 0)`; `giro = θ`.
- **`llamarada`** (solo volcánico): `radio`, `alto` (del chorro), `ciclo` como los pinchos: quema mientras está activa (cilindro
  de `radio` y `alto` desde el suelo).

Las patrullas van en llanos o rampas anchos. Los demás (pinchos, llamaradas, péndulos y lo que rueda), en un **paso estrecho**
(tramo `paso`, uno por paso), donde no se pueden rodear: `props.paso = { variante, ancho, tx, tz }` (tangente de la ruta). Los
pinchos y la llamarada tapan todo el paso (`ancho` = `anchoPaso` + 3,2 m; `radio` = `anchoPaso` / 2 + 1,6 m): se saltan los
pinchos o se espera a que se escondan o se apague. Lo que rueda en un paso es un tronco de lado a lado (`props.ancho`, cilindro
de `radio` 0,45 m con el eje de lado a lado de la ruta) que baja por un paso que sube: se salta. El péndulo cuelga de una viga
que sale de la pared (no en los puentes). A los dos lados del paso, a `anchoPaso` / 2 + 2…6 m, no hay nada que pisar: vacío
o pared de más de 2,5 m sobre o bajo el suelo del paso. Todos están a ≥ 5 m de los dos bordes de cada salto obligatorio (y de los de las gemas), a ≥ 6 m de la
salida, los controles, la meta, los potenciadores, lanzadores y accesos, y a ≥ 10 m unos de otros. Los ciclos dejan ≥ 1,2 s
libres; el péndulo deja ≥ 1,2 s seguidos con la cabeza fuera del centro del camino. `Escenario.comprobarPeligros(esc, lista,
saltos)` lo comprueba (lista vacía = bien).

Opciones de la escena 3D que tocan a esto: `detalleTerreno` (`'completo'` por defecto o `'adaptativo'`: terreno por trozos con
detalle según la distancia a la cámara; ver el README). El reloj `t` de los dibujos (plataformas, géiseres) es la opción `tiempo()` de la escena 3D (`new Escena3D({ …, tiempo: () => segundos })`;
el juego da el suyo) o, si no, los segundos desde que se abrió la escena.

### Modelos (`props.modelo`)
- `rpg:<ruta>`: archivo del Creador RPG, relativo a `enlaces.rpgBase` (p. ej. `rpg:glb/cabanas/cabana_5_redonda.glb`).
- `local:<id>`: modelo importado; sus datos están en el navegador y, si se exportó con modelos, en `glbs[id].bytes`.
- Una dirección `https://…` a un `.glb`.

Al dibujarlo se centra en `x`/`z`, se apoya en el suelo y, si `alturaObjetivo > 0`, se escala a esa altura.

## Añadir un tipo de elemento
```js
// En escenario-core.js (o en un script propio cargado después)
Escenario.registrarTipo({
  id: 'portal', nombre: 'Portal', icono: '🌀', grupo: 'juego', forma: 'punto',
  props: { destino: '', color: '#8e44ad' },
  campos: [{ k: 'destino', n: 'Destino', t: 'texto' }, { k: 'color', n: 'Color', t: 'color' }]
});
// En escena-3d.js: cómo se ve (devuelve un Object3D con la base en y = 0)
registrarDibujo('portal', (el, ctx) => { … });
```
Aparece solo en la paleta de **➕ Colocar** y en el panel de propiedades. Tipos de campo: `num`, `rango`, `color`, `bool`, `texto`, `sel` (con `op: [[valor, texto]]`), `glb` y `modelo`.

## Conexión con el Creador de Pueblos y el Creador de Mazmorras
El editor abre `<rpgBase>/creador-de-pueblos.html#mundo=<json>` con
`{ sessionId: "esc:<id del escenario>", townId, name, cfg, volver, claveRetorno: "escenarios.retornoPueblo" }`
(o `creador-de-mazmorras.html` con `dungeonId, dungeon` y `escenarios.retornoMazmorra`).
Al pulsar «Guardar y volver», el creador escribe `{ sessionId, townId, cfg }` (o `{ sessionId, dungeonId, dungeon }`) en
`localStorage[claveRetorno]` y vuelve a `volver` si es del mismo sitio. El editor lo aplica al arrancar.

## `juego` (opcional)
Datos para el juego que genera una plantilla. El nivel de plataformas en el terreno guarda
`{ tipo: 'plataformas', salto: { largo: 5, alto: 2.4 }, jugable, intentos, problemas, recorrido, desnivel, ruta, saltos, tramos }`:
el salto para el que está medido el nivel y si ha pasado la comprobación (`Escenario.comprobarNivelPlataformas`).
Con `Escenario.crear({ plantilla: 'plataformas', semilla, bioma, dificultad, estricto })` se añaden `dificultad` (si se pidió),
`bioma` (si no es el templado), `estricto: true` y `salto.perdida` (la envolvente, ver abajo) si se usó la comprobación estricta.

Todas las medidas en metros, redondeadas a cm (las direcciones, a milésimas).

**`ruta`**: el eje del recorrido muestreado cada metro, de la salida a la cumbre.
```jsonc
{ "s": 37,              // metros desde la salida (el índice en la lista)
  "x": -200.88, "z": -159,
  "y": 22.95,           // altura del suelo transitable en el eje; null donde no hay (tajos, agua, el hueco entre pilares)
  "tx": 0.484, "tz": 0.875 }   // dirección de avance (unitaria). La izquierda es (−tz, tx)
```

**`saltos`**: cada salto obligatorio, en orden, medido en el plano XZ real (de borde a borde, con el desplazamiento lateral
de plataformas y pilares).
```jsonc
{ "tipo": "poza",       // grieta, abismo, pilares, rio, poza, muro, escalon, tejados, moviles, trampolin, geiser, tirolina, nado, pared, tobogan o planeo
  "desde": { "x": -182.79, "y": 22.95, "z": -134.96 },   // punto de despegue (en el borde) y su altura
  "hasta": { "x": -180.8, "y": 23.67, "z": -132.22 },    // punto de llegada más cercano (la primera piedra) y su altura
  "distancia": 3.38,    // horizontal, de borde a borde (= |hasta − desde| en XZ)
  "subida": 0.72 }      // hasta.y − desde.y (negativa si se baja)
```
El despegue y la llegada en el suelo del terreno están siempre sobre la parte que se pisa, a menos de `ANCHO/2` del eje
(en las grietas, a menos de 1,5 m del eje). Los escalones (`escalon`) se suben sin avanzar: `distancia` 0 y `desde`/`hasta` en el mismo punto, al pie del escalón. En la
pared (`muro`), el primer salto es del suelo a la primera repisa (distancia 0) y el último, de la última repisa a lo alto.
Forma de cada plataforma al medir (la cara de arriba, en `alturaEn + y + grosor`), según `props.estilo`:
`islote` y `piedra` se dibujan **redondas** (elipse de semiejes `ancho/2` y `fondo/2`, girada `rotY`, con el borde
variando ±5 %) y se miden como elipses de 0,95 × esos semiejes; `madera` y sin estilo, como **cajas** `ancho × fondo`
giradas `rotY`. Los pilares son círculos de radio `r` tallados en el terreno.

**Mundo pequeño** (`Escenario.crear({ …, mundo: true })`): además `mundo: true`, `solidos` y `gemas`, y hay saltos de tipo
`tejados` (de la calle al primer tejado, sin avanzar; de tejado en tejado; del último al muro de roca del final de la calle).

**`solidos`**: las casas y los accesos a la primera, para chocar. Caja girada `rotY` (grados, como los elementos) centrada en `x, z`, de `ancho` (X local) ×
`fondo` (Z local), de `abajo` a `arriba` (alturas absolutas). `forma`: `caja` (azotea plana: `arriba` es la azotea) o
`dos_aguas` (`alero`: altura de las paredes; `arriba`: la cumbrera, a lo largo del ancho, en el centro del fondo).
```jsonc
{ "id": "cas_2", "x": 65.2, "z": 46, "rotY": 146, "ancho": 5.52, "fondo": 6.56, "abajo": 2.14, "arriba": 4.48, "forma": "caja" }
```
Además, `forma: "rampa"` (la rampa y la escalera de piedra del acceso: sube de `abajo` a `arriba` a lo largo del `fondo`, hacia
+Z local) y, para cada tablón del andamio, `forma: "caja"` con `atravesable: true` (se atraviesa desde abajo; `id` = id del
andamio + `:` + número de tablón).

**El tramo `tejados` es el propio pueblo**: la salida está en una calle junto a la plaza, el pueblo se orienta con la calle
(`cfg.rotation`), una de sus salidas va por ella y la ruta dentro de su terreno queda reservada (`huella` de la salida, las
casas, el acceso y elementos `solar`), así que las casas del pueblo quedan a los lados, entre las de los tejados, que llevan su
estilo (paredes y tejas). La primera casa (3,6–4,4 m) se sube por un acceso que cambia con la semilla: rampa, escalera de
piedra, escalera de mano, andamio o piezas apiladas (elemento `apilado`: `cajas` y barriles, `carro` con toldo, `porche`,
`pacas` de paja, `huerto` (peldaños y muro), `pozo` con tejadillo o `balcon`), estas de frente, por el `costado` o en la
`esquina` de la casa. En `saltos`, con piezas apiladas, primero cada peldaño como `{ tipo: 'apilado', medio, desde, hasta,
distancia (de la calle a la primera, 0,6 m; entre piezas, 0: se tocan), subida ≤ 2,1 }` (de la calle a la primera pieza, de
pieza en pieza y de la última a la azotea); con andamio, cada tablón como `{ tipo: 'andamio', distancia: 0, subida ≤ 2 }`. Luego
`{ tipo: 'acceso', medio, lado: 'frente'|'costado'|'esquina', desde (el pie, en la calle), hasta (encima de la primera azotea),
distancia, subida }`. Cada pieza apilada es un sólido `{ id: '<id>:<k>', forma: 'caja', … }` (el toldo, el tejadillo y el balcón,
finos y `atravesable` desde abajo). Después, de tejado en tejado y del último al muro de roca.

**`gemas`**: tres por nivel, fuera de la ruta. `desde` es el punto del eje (`s`, en la lista `ruta`) del que sale el ramal, a la
altura del suelo; `saltos` (tipo `gema`, mismo formato) va del borde lateral del suelo a los islotes, y la gema está sobre el último.
Los ramales salen a más de 15 m (a lo largo de la ruta) de la meta y de cada punto de control. En el mundo pequeño la meta está
en el último punto de `ruta`.
```jsonc
{ "id": "gem_51", "orden": 1, "x": 58.5, "y": 13.2, "z": -2.9,
  "desde": { "s": 68, "x": 85.8, "y": 11.87, "z": 6.05 },
  "saltos": [{ "tipo": "gema", "desde": { … }, "hasta": { … }, "distancia": 3.06, "subida": 0.01 }, …] }
```

**Saltos del mundo pequeño con elementos** (campos de más en cada salto):
- `moviles` (plataformas de vaivén): `momento` y `periodo` (s): el salto se mide en el instante en que las dos piezas
  están más cerca (`t mod periodo = momento`, con el reloj de la partida). En un tramo todas tienen el mismo periodo.
- `trampolin` / `geiser`: primero se sube al lanzador (distancia 0) y después se salta a lo alto del muro con `impulso`
  (m); el del géiser lleva además `geiser: { periodo, activo, fase }`.
- `tirolina`: `desde` es lo alto del poste y `hasta` el final del cable; `distancia` horizontal, `subida` negativa.
- `nado`: de una orilla a otra nadando; `orilla` = altura de la orilla de salida sobre el agua (≤ 0,6 m).

Se comprueban con `Escenario.saltoCabe`: con impulso, la envolvente con `alto = impulso`
(`largo · (1 − perdida · max(0, subida) / impulso)`); la tirolina, si baja con pendiente de 8–20 %; el nado, si `orilla ≤ 0,6`.

**Habilidades** (`Escenario.crear({ …, mundo: true, habilidades: [...] })`; sin la lista, las del mundo del bioma:
`Escenario.HABILIDADES_MUNDO`). El nivel solo pone obstáculos que se pasan con ellas y `esc.juego.habilidades` dice cuáles
son. Cada salto que no se pasa con el salto normal lleva `requiere` (la habilidad); `Escenario.requiereSalto(salto)` lo
calcula y `Escenario.saltoCabe(salto, habilidades)` dice si cabe. Medidas (`Escenario.HABILIDADES`), con la envolvente
`largo · (1 − perdida · max(0, subida) / alto)` si `subida ≤ alto`:

| Habilidad | Medida | Saltos |
|---|---|---|
| (salto normal) | largo 5, alto 2,4 | todos los demás |
| nadar (siempre) | 3,5 m/s; sale por orillas de ≤ 0,6 m | `nado` |
| `salto_largo` | largo 8, alto 1,2 | grietas de 5,4–6,4 m |
| `salto_pared` | chimeneas de 2,6–4 m de ancho, cualquier altura | `pared` |
| `deslizar` | toboganes y laderas de arena o hielo | `tobogan` |
| `doble_salto` | largo 7,5, alto 4,2 | escalones de 3–3,9 m (`escalon`), grietas de 5,6–6,8 m subiendo 1–1,8 m |
| `planeador` | desde h m sobre el aterrizaje, 5 + 2,5·h m (máx. 30) | `planeo` (tajo de 10–22 m bajando 6–12 m) |

Mundos (`HABILIDADES_MUNDO`): `templado` (prado) `['salto_largo']`; `otono` + `salto_pared`; `desierto` + `deslizar`; `nevado`
+ `doble_salto`; `volcanico` + `planeador`. Cada mundo estrena la última y repite alguna de las anteriores.

Saltos con habilidad: `pared` (chimenea) lleva `ancho` (medido en el terreno) y `caras: [{ a: {x, z}, b: {x, z} }, …]` (las
dos paredes, de abajo a arriba entre `desde.y` y `hasta.y`); `tobogan` va de lo alto a lo bajo de la canaleta (`subida`
negativa) con su `superficie` (`hielo` en la nieve, `arena` en el desierto, `barro` en los demás), que es además un
elemento `zona_deslizar`.

**`peligros`** (mundo pequeño): la lista de los peligros en el orden de la ruta, `{ id, clase, s, x, y, z, …props }` (`s`, m
por la ruta; `y`, el suelo; con todos los datos de su clase, ver «Peligros y enemigos»). Ninguno con `dificultad < 0,15`;
luego crecen con ella (hasta 9 con 1, según el sitio andable que haya). Cada mundo estrena una clase, como las habilidades: prado
`patrulla`; otoño, + `rodante`; desierto, + `pinchos`; nieve, + `pendulo`; volcán, + `llamarada`. Con la opción
`peligros: [clases]` de `Escenario.crear` se eligen a mano (`[]`, ninguno). Se ponen con su propio azar sobre el nivel ya
comprobado: la ruta, los saltos y el decorado son los mismos con peligros que sin ellos.

Plantilla **`mundo-plataformas`** («Mundo de plataformas»): la de plataformas con `mundo: true` (mismo nivel para la misma semilla y opciones).

**`forma`** (mundo pequeño): la forma del nivel, elegida por la semilla (siempre la misma para cada semilla) o con la opción
`forma` de `Escenario.crear`: `espiral` (sube en espiral alrededor de una montaña), `lago` (anillo alrededor de un lago grande),
`valle` (serpentea de un lado a otro del valle), `zigzag` (lazos de 180° por una ladera), `cresta` (una S larga por el filo,
con cortados más hondos) o `terrazas` (espiral cuadrada, de tramos rectos y esquinas, alrededor de una meseta). La montaña
grande va en el centro de la espiral o de las terrazas; en las demás, en el sitio más apartado de la ruta cerca de su final.

Tramo **`paso`** (mundo pequeño): 7–10 m con `anchoPaso` (3–3,6 m) de suelo llano y, a los lados, `paso: 'puente'` (vacío
a los dos lados), `'pasillo'` (paredes de 5 m) o `'cornisa'` (pared a un lado y vacío al otro). Se anda como un llano (o una
rampa, si sube) y lleva un peligro que no se rodea. Hay pasos (hasta 4) en los mundos que tienen peligros además de las patrullas.

**`tramos`**: los trozos del recorrido, en orden: `{ tipo, s0, s1, h0, h1 }` (de `s0` a `s1` m de la ruta; altura del suelo
al entrar y al salir). En el mundo pequeño, el último (la cumbre) lleva además `cumbre`: `meseta`, `pico` o `mirador`. `tipo`: `llano`, `rampa`, `escalones`, `grieta`, `abismo`, `pilares`, `rio`, `poza`, `muro` o, en el mundo pequeño, `tejados`
(calle con casas de azotea y, al fondo, un muro de roca a la altura `h1`), `moviles`, `trampolin`, `geiser` (lanzador al pie
de un muro que no se sube saltando), `tirolina` (tajo largo, la ruta baja), `nado` (remanso entre paredes), `chimenea`,
`tobogan` (la ruta baja), `escalon_alto` y `planeo` (la ruta baja).
Por ejemplo `{ "tipo": "poza", "s0": 66.54, "s1": 104.27, "h0": 22.95, "h1": 22.95 }`. (Ejemplos de la semilla 7, nevado, dificultad 0,5.)

**Envolvente del salto** (`Escenario.SALTO`): `largo` 5 m en horizontal, `alto` 2,4 m de subida y `perdida` 0,35. Un salto
que sube `u` m llega a `SALTO.alcance(u) = largo · (1 − perdida · max(0, u) / alto)` (0 si `u > alto`).
`Escenario.saltoCabe(salto)` dice si un salto de la lista cabe. Con la comprobación estricta, todos caben.
