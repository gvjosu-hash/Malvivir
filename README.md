# MALVIVIR

RPG de acción y supervivencia zombi 2D con vista aérea, para navegador. El estilo visual imita los dibujos animados de los años 30 ("rubber hose": extremidades de manguera, guantes blancos, ojos de tarta, contorno de tinta y grano de película), pero a todo color y en pleno apocalipsis. Todos los personajes son originales. Se juega con **solo 2 controles**: moverse y disparar (el arma apunta sola), más unos botones pequeños de refrescos que solo aparecen si llevas alguno.

## Cómo ejecutarlo

No requiere instalación ni compilación. Solo hace falta servir la carpeta por HTTP, porque los módulos ES no cargan desde `file://`.

```bash
# Opción A (Python 3)
python3 -m http.server 8000

# Opción B (Node.js)
npx serve -l 8000 .
```

Abre **http://localhost:8000** en el navegador.

Para probarlo en el móvil, conecta el teléfono a la misma red Wi-Fi y abre `http://<IP-de-tu-PC>:8000`.

## Música

Toda la música se genera en el momento con Web Audio (`js/music.js`): una pequeña banda de swing de dibujo animado antiguo, en tono menor. Tiene tuba, banjo, batería con escobillas y clarinete. La melodía tiene un estribillo fijo y una parte que se recompone en cada vuelta. Cambia según la situación:

- En el menú suena tranquila.
- En la partida se acelera y añade capas cuantos más zombis hay.
- Con el jefe se vuelve más rápida y amenazante.
- Al subir de nivel o en la tienda suena "tapada".
- Al morir suena un trombón triste.

Se quita con el botón de la nota musical o con la tecla <kbd>N</kbd>.

## APK de Android

Cada vez que se suben cambios del juego, GitHub Actions compila una APK (`.github/workflows/apk.yml`) y la publica en *Releases*. La última siempre está en:

https://github.com/gvjosu-hash/Malvivir/releases/latest/download/malvivir.apk

La APK es un envoltorio mínimo (`android/`) que muestra el juego a pantalla completa con un WebView, sin internet: los archivos van dentro. Está firmada con la clave de depuración, así que sirve para instalarla y probarla, pero no para subirla a la Play Store.

## Controles

| | Táctil | PC |
|---|---|---|
| Mover | Joystick flotante (arrastra en la mitad izquierda) | `WASD` / flechas |
| Disparar | Mantén el botón rojo (abajo a la derecha) | Mantén `Espacio` o clic |
| Elegir mejora | Toca una carta | Clic o teclas `1` `2` `3` |
| Tiendita | Botón «Tiendita del fin del mundo» al subir de nivel | Clic o tecla `T`; `Enter`/`Esc` = volver |
| Beber refresco | Toca la lata (sobre el botón de disparo) | Teclas `1` `2` `3` `4` |
| Silenciar | Botón de altavoz | Botón o tecla `M` |

## Arma y recarga

El arma tiene cargador (14 balas al empezar). Se recarga sola cuando se vacía o cuando dejas de disparar un momento. Verás la munición bajo el personaje y en el botón de disparo.

## Tiendita del fin del mundo (dos monedas)

Ya no se abre sola: al **subir de nivel**, la pantalla de mejoras tiene un botón para entrar. El juego sigue en pausa mientras compras, y con «Volver» regresas a elegir tu carta.

- **Cristales:** los orbes que recoges (dan XP y cristales a la vez) más un bono por oleada superada. Sirven para mejoras progresivas: daño, cadencia, cargador, velocidad de recarga, alcance y botiquín.
- **Sangre:** pagas con tu **vida actual**. Las mejoras son más potentes (balas de sangre, frenesí, +1 proyectil, perforación), pero empiezas la oleada herido. También puedes **vender sangre** a cambio de cristales. Nunca te deja por debajo de 1 de vida.

- **Refrescos:** se pagan con cristales y se guardan (máx. 3 de cada). Se beben durante la partida para obtener un efecto temporal:

| Refresco | Efecto |
|---|---|
| Plomo-Cola | Balas ilimitadas durante 10 s (sin recargar) |
| Turbo Naranja | Corres un 60 % más rápido durante 20 s |
| Fizz Furia | Daño x2 durante 12 s |
| Gaseosa de Hongo | Regeneras 6 de vida por segundo durante 10 s |

## Escenarios (cambian cada 10 oleadas)

El mundo es infinito y se genera por celdas a partir de una semilla distinta en cada partida. Cada 10 oleadas, un cierre de iris lleva al jugador a una zona nueva. Al acabar la tercera, el ciclo vuelve a empezar:

1. **Ciudad en Ruinas** (oleadas 1-10): coches oxidados humeantes, escombros, bidones, bidones en llamas, farolas parpadeantes y charcos. Cae ceniza.
2. **Páramo Tóxico** (11-20): árboles muertos con cuervos, rocas con calavera, bidones de residuos y charcas verdes burbujeantes. Flotan esporas.
3. **Zona Cero** (21-30): vigas retorcidas, escombros, fuego y lagos de lava con grietas incandescentes. Suben ascuas.

Los objetos altos bloquean el paso y las balas, y el auto-apuntado solo fija zombis que estén a la vista. Los charcos también cortan el paso, pero las balas pasan por encima.

## Hora del día

Dentro de cada zona la luz cambia con las oleadas: **amanecer** (1-2, pálido), **mediodía** (3-4), **atardecer** (5-7, naranja) y **anochecer** (8-10, morado, con un halo de luz alrededor del jugador; el jefe llega de noche). El suelo está algo desaturado y con los detalles suaves para que el jugador, los zombis, los cristales y las balas resalten.

## Zombis, jefes y eventos

Quedarse quieto disparando ya no es una estrategia: varios enemigos y peligros obligan a moverse.

- **Caminante, Corredor y Bruto:** los de siempre.
- **Escupidor** (desde la oleada 5): se mantiene a distancia y lanza ácido al punto donde *vas a estar*. Deja un charco que quema.
- **Hinchado** (desde la 7): se acerca, se infla parpadeando y **explota**. Hace daño también a otros zombis.
- **Embestidor** (desde la 9): apunta (verás una flecha roja) y carga en línea recta. Esquívalo y se queda aturdido.
- **Jefe** (oleadas 10, 20, 30…): tiene barra de vida y nombre, y alterna pisotón, vómito, invocación y embestida. Las zonas de impacto se marcan antes en el suelo. Se enfurece por debajo del 50 % de vida.
- **Eventos de oleada** (desde la 4, al azar): Bombardeo, Niebla tóxica, Luna de sangre, Estampida, Emboscada y Lluvia de suministros. Los más duros dan más recompensa.
- **Cajas de suministros:** aparecen lejos (una flecha amarilla indica dónde) y duran poco. Dan cristales y a veces un refresco o curación.
- **Los orbes caducan** a los 13 s: hay que ir a por ellos.
- **Dificultad adaptativa:** si tu poder de fuego supera con mucho lo esperado para la oleada, los zombis ganan algo más de vida.
- **Nuevas cartas:** *Sierras orbitales* (giran a tu alrededor) y *Cóctel molotov* (lanza fuego a los grupos).

## Estructura

```
index.html        Pantallas (inicio, subida de nivel, tiendita, game over), HUD y botones
css/style.css     Estilos y diseño responsive
js/main.js        Arranque, bucle principal y conexión con la interfaz (DOM)
js/game.js        Lógica: oleadas, combate, auto-apuntado, XP, niveles y game feel
js/entities.js    Jugador, zombis, balas, orbes, partículas, textos y manchas
js/config.js      Balance: estadísticas, tipos de zombi y escalado de oleadas
js/events.js      Eventos aleatorios de oleada y nombres de jefes
js/upgrades.js    Cartas de mejora al subir de nivel
js/shop.js        Objetos de la tiendita, precios y monedas
js/sodas.js       Refrescos (potenciadores temporales) y su icono de lata en SVG
js/biomes.js      Zonas del apocalipsis: paleta, objetos y ambiente de cada escenario
js/render.js      Renderizado en Canvas estilo dibujo animado: personajes, escenarios, efectos y pantalla
js/world.js       Generación procedural de obstáculos según la zona y colisiones
js/input.js       Joystick virtual, botón de disparo, teclado y ratón
js/audio.js       Efectos de sonido sintetizados con Web Audio API
js/utils.js       Funciones matemáticas
```

Para depurar, abre `http://localhost:8000/?debug`: el juego queda accesible en la consola como `window.game`.
