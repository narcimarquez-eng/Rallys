# Rallys en Godot 4.8

Versión de Rallys para **Android y PC**, aparte del juego web. Tres tramos cerrados, el **Puerto del Pinsapar**
(5,3 km de sierra: tierra y grava, horquillas) y el **Cañón Rojo** (6,3 km de desierto entre mesetas, más rápido) y **Moguer**
(5,0 km por las calles de verdad del pueblo, con Costa Rica y Fuentes enteras: losas, adoquín y asfalto entre casas encaladas), con **18 coches
de rally y raid** esculpidos en Blender, del WRC al camión.

## Abrirlo
Con [Godot 4.8](https://godotengine.org/download) (la versión normal, sin .NET): **Importar** → `godot/project.godot` → **F5**.
La primera vez tarda un poco, mientras importa las texturas.

| | Teclado | Mando | Móvil |
|---|---|---|---|
| Acelerar / frenar y marcha atrás | W ↑ / S ↓ | RT / LT | GAS / FRENO |
| Girar | A D ← → | stick izquierdo o cruceta | ◀ ▶ |
| Freno de mano | Espacio | A o B | MANO |
| Cámara (persecución · capó · cabina) | C | Y | CÁM |
| Volver a la pista | R | X | ↺ |
| Pausa · sonido · pantalla completa | Esc / P · M · F | Start | II |

En el menú: coche (◀ ▶), tramo, vueltas (1, 3 o 5), ayudas (altas, medias o no), gráficos (medios, por defecto en móvil; altos, en PC) y una
demostración con el piloto automático. Hay un récord por tramo y coche, con sus parciales, guardado en el dispositivo.

## Cómo está hecho
- `guiones/coche.gd`: la física. Suspensión por rayos en cada rueda, neumáticos con caída de agarre y círculo de
  fricción, cambio automático y ayudas. Usa los datos y los agarres por superficie del juego web.
- `guiones/hierba.gd` y `sombreadores/hierba.gdshader`: hierba de briznas sueltas (sin láminas) en tres alfombras que siguen a la
  cámara; el sombreador las apoya en el terreno, las quita de la carretera, las mece y las tumba bajo el coche.
- `guiones/circuito.gd`: arco, banderolas, señales, vallas, conos y paja. Todo menos el arco se cae si el coche lo toca y vuelve a su
  sitio al empezar otra carrera. Los modelos salen de `python herramientas/blender/circuito.py recursos/circuito`.
- `guiones/tramo.gd`: terreno, choques, vegetación. `sombreadores/terreno.gdshader` levanta el terreno con el
  mapa de alturas y pinta la carretera según la distancia a su eje.
- `guiones/vida.gd`: público, rebaños, rapaces, perdices y flores. Nadie lleva esqueleto: `herramientas/vida/hornear.mjs` deja cada
  movimiento en una textura de huesos y `sombreadores/vida.gdshader` lo aplica en el vértice, así que cientos de figuras cuestan
  pocas llamadas de dibujo. El público se anima y se aparta en el sombreador; los rebaños los mueve el guion.
- `guiones/tiempo.gd`: despejado, atardecer, lluvia y niebla (cielo, sol, faros, suelo mojado y agarre). La lluvia tiene su propio récord.
- `guiones/principal.gd`: carrera, menús y ambiente. `marcador.gd`, `tactil.gd`, `camara.gd`, `efectos.gd`, `sonido.gd`
  y `piloto.gd`, lo que dicen sus nombres.
- `herramientas/` (Godot no la importa), lo que genera los recursos:
  - `generar_tramo.py pinsapar|canon`: el tramo entero. **Para otra pista**, añade ahí su trazado y su relieve, y en `PISTAS`
    (`guiones/tramo.gd`) su nombre, suelos, plantas, rocas y fauna.
  - `moguer/`: el tramo de Moguer. `generar.py` saca calles, relieve y 2.600 parcelas del proyecto Moguer-3d (Catastro, OpenStreetMap e IGN)
    y levanta las fachadas en relieve con `fachadas.py`; `casas.py` describe **una a una, mirando su foto, 673 casas:
    todas las que dan al recorrido y tienen foto propia en Moguer-3d**. Las demás (y los costados que la foto no enseña)
    toman del Catastro la planta, las alturas y el color, y el reparto de huecos es verosímil, no el real. Para describir más, añade líneas ahí;
    `retratos.tscn` las retrata de frente para compararlas. Luego `a_mallas.gd` las convierte en mallas y `comprime.py` las comprime.
  - `texturas.py`: baja las texturas y el cielo de Poly Haven y los empaqueta.
  - `blender/`: los coches. `coches_rally.py` define cada uno (cotas, faros, alerones, decoración), `taller.py` pone lo común
    (ruedas de tacos, jaula, baquets, faros auxiliares, barro, sombra de contacto) y `car_bodies.py` es el escultor de chapa
    de Hacer coches. Para rehacer uno (unos 10 s; pide `pip install bpy pillow numpy`):
    `python herramientas/blender/coches_rally.py recursos/coches rally_wrc`. Cómo se conduce cada uno (masa, potencia,
    tracción, suspensión, agarre) está en `recursos/coches/fichas.json`.
  - `preparar_modelos.mjs`: aligera los árboles y las plantas (con gltf-transform).
  - `sonidos.py`: sintetiza los sonidos.
  - `vida/`: `hornear.mjs` (personas, animales y flores) y `atlas.py` (sus fotos). Pide los repositorios de los créditos.
  - `../musica/*.music.js`: las dos canciones, para [Walzer](https://github.com/DominikScholz/walzer).
  - `guiones/hacer_fotos.tscn` (se abre con Godot) hace las fotos de los árboles lejanos.

## Pruebas
```bash
# una vuelta con el piloto automático (falla si hay que recolocarlo); --ayudas=altas|medias|no, --coche=gt4, --tiempo=lluvia, --tramo=canon
godot --headless --path . --fixed-fps 60 --audio-driver Dummy -- --media --prueba --ayudas=no
# menú, mandos táctiles, vuelco, pausa, controles y récord
godot --headless --path . --fixed-fps 60 --audio-driver Dummy --script herramientas/prueba_mandos.gd
godot --headless --path . --fixed-fps 60 --audio-driver Dummy --script herramientas/prueba_derribos.gd
godot --headless --path . --fixed-fps 60 --script herramientas/prueba_vida.gd   # nadie en la pista; los rebaños huyen a tiempo
godot --headless --path . --fixed-fps 60 --audio-driver Dummy --script herramientas/prueba_tiempo.gd
```
Las cuatro últimas admiten también `-- --tramo=canon`. Rendijas en el terreno (necesita pantalla): `--resolution 480x270 res://herramientas/prueba_huecos.tscn -- canon media`. Para Moguer: `--script herramientas/prueba_moguer.gd` (calzada sin huecos ni paredes; gente con los pies en la acera, que se aparta sin atravesar casas; vallas en su sitio).

## Exportar
`export_presets.cfg` trae **Android** (arm64, sin las texturas de 2K ni el cielo 4K) , **Windows** y **Web**. Hacen falta las
plantillas de exportación de Godot 4.8 y, para Android, el SDK y una clave de firma.

### Página web (artefacto)
```bash
godot --headless --path . --export-release Web salida/web/index.html && python3 herramientas/empaquetar_web.py
```
Deja en `salida/artefacto/` la página (`web/artefacto.html`) con todo comprimido: al empezar baja unos 72 MB (motor, tramo, WRC y
las texturas de PC o de móvil) y los otros 17 coches y los otros dos tramos llegan de fondo.

## Créditos
Suelos, cielo (*Kloofendal 48d Partly Cloudy*), rocas, helechos, arbustos y todo lo del Cañón Rojo (árboles carcaj, peñascos y suelos): [Poly Haven](https://polyhaven.com), CC0.
Moguer: © Dirección General del Catastro (plantas, alturas y colores); © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL (calles); MDT02 © Instituto Geográfico Nacional, CC BY 4.0 (relieve). Suelos, revocos, tejas y naranjo: Poly Haven, CC0. Iglesia: Moguer-3d. Los rótulos de las tiendas son inventados.
Coches: esculpidos con las herramientas de Hacer coches. Árboles: Mundos-.
Cielos de lluvia (*Kloppenheim 07*), atardecer (*Belfast Sunset*) y niebla (*Overcast Soil*): Poly Haven, CC0.
Público: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) vía rocketbox-threejs. Animales: animaJS. Flores: WeedsJS.
Música propia hecha con Walzer (batería de uzu-drumkit, Unlicense). Los cuatro son MIT; sus avisos están en `recursos/licencias.txt`.
