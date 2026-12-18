# MALVIVIR

RPG de acción y supervivencia zombi 2D con vista aérea, para navegador. Se juega con **solo 2 controles**: moverse y disparar (el arma apunta sola).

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
| Silenciar | Botón de altavoz | Botón o tecla `M` |

## Estructura

```
index.html        Pantallas (inicio, subida de nivel, game over), HUD y botones
css/style.css     Estilos y diseño responsive
js/main.js        Arranque, bucle principal y conexión con la interfaz (DOM)
js/game.js        Lógica: oleadas, combate, auto-apuntado, XP, niveles y game feel
js/entities.js    Jugador, zombis, balas, orbes, partículas, textos y manchas
js/config.js      Balance: estadísticas, tipos de zombi y escalado de oleadas
js/upgrades.js    Cartas de mejora
js/render.js      Renderizado vectorial en Canvas (escenario, entidades, joystick)
js/input.js       Joystick virtual, botón de disparo, teclado y ratón
js/audio.js       Efectos de sonido sintetizados con Web Audio API
js/utils.js       Funciones matemáticas
```
