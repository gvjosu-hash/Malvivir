# MALVIVIR

RPG de acción y supervivencia zombi 2D con vista aérea (3/4), para navegador, con estilo visual low-poly en tonos pastel. Se juega con **solo 2 controles**: moverse y disparar (el arma apunta sola).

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

## Controles

| | Táctil | PC |
|---|---|---|
| Mover | Joystick flotante (arrastra en la mitad izquierda) | `WASD` / flechas |
| Disparar | Mantén el botón rojo (abajo a la derecha) | Mantén `Espacio` o clic |
| Elegir mejora | Toca una carta | Clic o teclas `1` `2` `3` |
| Tiendita | Toca un objeto para comprarlo | Clic; `Enter` = siguiente oleada |
| Silenciar | Botón de altavoz | Botón o tecla `M` |

## Arma y recarga

El arma tiene cargador (14 balas al empezar). Se recarga sola cuando se vacía o cuando dejas de disparar un momento. Verás la munición bajo el personaje y en el botón de disparo.

## Tiendita (dos monedas)

Se abre automáticamente al superar cada oleada.

- **Cristales:** los orbes que recoges (dan XP y cristales a la vez) más un bono por oleada superada. Sirven para mejoras progresivas: daño, cadencia, cargador, velocidad de recarga, alcance y botiquín.
- **Sangre:** pagas con tu **vida actual**. Las mejoras son más potentes (balas de sangre, frenesí, +1 proyectil, perforación), pero empiezas la oleada herido. También puedes **vender sangre** a cambio de cristales. Nunca te deja por debajo de 1 de vida.

## Escenario

El mundo es infinito y se genera por celdas a partir de una semilla distinta en cada partida. Tiene rocas facetadas, bloques de piedra, columnas y estanques de agua turquesa. Todos son obstáculos. Las rocas, los bloques y las columnas también paran las balas, y el auto-apuntado solo fija zombis que estén a la vista.

## Estructura

```
index.html        Pantallas (inicio, subida de nivel, game over), HUD y botones
css/style.css     Estilos y diseño responsive
js/main.js        Arranque, bucle principal y conexión con la interfaz (DOM)
js/game.js        Lógica: oleadas, combate, auto-apuntado, XP, niveles y game feel
js/entities.js    Jugador, zombis, balas, orbes, partículas, textos y manchas
js/config.js      Balance: estadísticas, tipos de zombi y escalado de oleadas
js/upgrades.js    Cartas de mejora al subir de nivel
js/shop.js        Objetos de la tiendita, precios y monedas
js/render.js      Renderizado low-poly en Canvas: proyección 3/4, caras sombreadas, personajes y efectos
js/world.js       Generación procedural de obstáculos y colisiones con el escenario
js/input.js       Joystick virtual, botón de disparo, teclado y ratón
js/audio.js       Efectos de sonido sintetizados con Web Audio API
js/utils.js       Funciones matemáticas
```
