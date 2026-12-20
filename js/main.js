// Punto de entrada: conecta juego, entrada, renderizado, audio y pantallas (DOM).
import { Game } from "./game.js";
import { Input } from "./input.js";
import { Renderer } from "./render.js";
import { Sfx } from "./audio.js";
import { Music } from "./music.js";
import { formatTime } from "./utils.js";
import { SHOP_ITEMS, CURRENCY_ICON, itemState } from "./shop.js";
import { SODAS, canSVG } from "./sodas.js";

const $ = (id) => document.getElementById(id);
const BEST_KEY = "malvivir.best";

const canvas = $("game");
const fireBtn = $("btn-fire");
const muteBtn = $("btn-mute");
const musicBtn = $("btn-music");

const sfx = new Sfx();
const music = new Music(sfx);
const input = new Input(canvas, fireBtn);
const renderer = new Renderer(canvas, input);
const game = new Game(sfx);
// Depuración: http://localhost:8000/?debug expone el juego en la consola (window.game)
if (new URLSearchParams(location.search).has("debug")) Object.assign(window, { game, renderer, music });

const screens = {
  start: $("screen-start"),
  levelup: $("screen-levelup"),
  shop: $("screen-shop"),
  over: $("screen-over"),
};

function showScreen(name) {
  for (const k in screens) screens[k].classList.toggle("hidden", k !== name);
}

function setPlayingUI(on) {
  $("hud").classList.toggle("hidden", !on);
  fireBtn.classList.toggle("hidden", !on);
  $("sodas").classList.toggle("hidden", !on);
}

function getBest() {
  try { return parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0; } catch { return 0; }
}

// ---------------------------------------------------------------- inicio
function renderControlsHelp() {
  const el = $("controls-help");
  el.innerHTML = input.isTouch
    ? `<div><b>MOVER</b>Arrastra en la mitad izquierda de la pantalla</div>
       <div><b>DISPARAR</b>Mantén el botón rojo. El arma apunta sola al zombi más cercano</div>
       <div><b>REFRESCOS</b>Cómpralos en la tiendita al subir de nivel y tócalos para beber</div>`
    : `<div><b>MOVER</b><kbd>WASD</kbd> o <kbd>↑↓←→</kbd></div>
       <div><b>DISPARAR</b>Mantén <kbd>Espacio</kbd> o <kbd>Clic</kbd>. Auto-apuntado al zombi más cercano</div>
       <div><b>REFRESCOS</b>Cómpralos en la tiendita al subir de nivel. Bébelos con <kbd>1</kbd>-<kbd>4</kbd></div>`;
  const best = getBest();
  $("best-start").textContent = best ? `Mejor puntuación: ${best}` : "";
}

let hintTimer = null;
function play() {
  sfx.unlock();
  sfx.click();
  showScreen(null);
  setPlayingUI(true);
  input.reset();
  input.enabled = true;
  game.start();
  hudCache = {};

  if (!input.isTouch) {
    const hint = $("pc-hint");
    hint.classList.remove("hidden", "fade");
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.add("fade"), 5000);
  }
}

$("btn-play").addEventListener("click", play);
$("btn-retry").addEventListener("click", play);

// ------------------------------------------------------------ subir nivel
let currentChoices = [];
function onLevelUp(choices, level) {
  // No se reinicia la entrada: si el jugador mantiene pulsado mover/disparar,
  // seguirá haciéndolo al cerrar la pantalla (los eventos de soltar siguen llegando).
  currentChoices = choices;
  $("lvl-sub").textContent = `Nivel ${level} — elige una mejora`;
  const cards = $("cards");
  cards.classList.remove("ready");
  cards.innerHTML = "";
  choices.forEach((u, i) => {
    const lvl = game.player.upgrades[u.id] || 0;
    const btn = document.createElement("button");
    btn.className = "card";
    btn.style.setProperty("--accent", u.color);
    const lvlText = u.max === Infinity ? "CONSUMIBLE" : lvl === 0 ? "NUEVA" : `NV ${lvl} → ${lvl + 1}`;
    btn.innerHTML = `
      <div class="ico">${u.icon}</div>
      <div class="txt">
        <div class="lvl">${lvlText}</div>
        <h3>${u.name}</h3>
        <p>${u.desc}</p>
      </div>
      <div class="key">[${i + 1}]</div>`;
    btn.addEventListener("click", () => pickUpgrade(i));
    cards.appendChild(btn);
  });
  updateShopButton();
  showScreen("levelup");
  // Pequeño retardo para evitar elegir una carta sin querer mientras se dispara
  setTimeout(() => cards.classList.add("ready"), 450);
}

function pickUpgrade(i) {
  const u = currentChoices[i];
  if (!u || game.state !== "levelup" || shopOpen || !$("cards").classList.contains("ready")) return;
  sfx.click();
  showScreen(null);
  currentChoices = [];
  game.chooseUpgrade(u); // puede volver a abrir la pantalla si hay más niveles pendientes
}

// ---------------------------------------------------------------- tiendita
$("wallet-crystal-ico").innerHTML = CURRENCY_ICON.crystal;
$("wallet-blood-ico").innerHTML = CURRENCY_ICON.blood;

// La tiendita se abre a mano desde la pantalla de subida de nivel (el juego sigue en pausa).
let shopOpen = false;
function updateShopButton() {
  $("shop-open-wallet").textContent = `${game.crystals} cristales`;
}

function openShop() {
  if (game.state !== "levelup" || shopOpen) return;
  sfx.click();
  shopOpen = true;
  $("shop-sub").textContent = `Oleada ${game.wave}. Gasta lo que tengas… o lo que eres.`;
  renderShop();
  showScreen("shop");
  $("hud").classList.add("hidden");
  $("screen-shop").scrollTop = 0;
}
$("btn-open-shop").addEventListener("click", openShop);

const LISTS = { crystal: "shop-crystal", blood: "shop-blood", soda: "shop-soda" };
const listOf = (item) => (item.soda ? "soda" : item.currency);

function renderShop() {
  const p = game.player;
  $("wallet-crystals").textContent = game.crystals;
  $("wallet-blood").textContent = `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`;
  for (const col in LISTS) {
    const list = $(LISTS[col]);
    list.innerHTML = "";
    for (const item of SHOP_ITEMS.filter((i) => listOf(i) === col)) {
      const cur = item.currency;
      const st = itemState(game, item);
      const btn = document.createElement("button");
      btn.className = "item" + (st.canBuy ? "" : " off") + (item.soda ? " soda" : "");
      btn.style.setProperty("--accent", item.color);
      const lvl = item.soda
        ? `<em>${game.sodas[item.soda] || 0}/3</em>`
        : item.max === Infinity ? "" : `<em>${st.level}/${item.max}</em>`;
      const desc = item.gain ? `Cambia ${st.cost} de vida por ${item.gain(game)} cristales.` : item.desc;
      const price = st.maxed
        ? `<span class="price max">MÁX</span>`
        : `<span class="price ${cur}"><i>${CURRENCY_ICON[cur]}</i>${st.cost}</span>`;
      btn.innerHTML = `<div class="ico">${item.icon}</div>
        <div class="txt"><h4>${item.name}${lvl}</h4><p>${desc}</p></div>${price}`;
      btn.addEventListener("click", () => buyItem(item));
      list.appendChild(btn);
    }
  }
}

function buyItem(item) {
  if (game.state !== "levelup" || !shopOpen) return;
  sfx.unlock();
  const ok = game.buy(item);
  renderShop();
  // Feedback visual sobre el objeto (re-renderizado) y la moneda
  const col = listOf(item);
  const list = $(LISTS[col]);
  const idx = SHOP_ITEMS.filter((i) => listOf(i) === col).indexOf(item);
  const el = list.children[idx];
  if (el) el.classList.add(ok ? "flash" : "deny");
  if (ok) {
    const coins = item.id === "b_sell" ? [".coin.blood", ".coin.crystal"] : [`.coin.${item.currency}`];
    for (const sel of coins) {
      const c = document.querySelector(sel);
      c.classList.remove("bump");
      void c.offsetWidth;
      c.classList.add("bump");
    }
  }
}

function closeShop() {
  if (!shopOpen) return;
  sfx.click();
  shopOpen = false;
  $("hud").classList.remove("hidden");
  updateShopButton();
  showScreen("levelup");
}
$("btn-shop-continue").addEventListener("click", closeShop);

// --------------------------------------------------------------- game over
function onGameOver(stats) {
  input.enabled = false;
  input.reset();
  setPlayingUI(false);
  $("pc-hint").classList.add("hidden");

  const prevBest = getBest();
  const isRecord = stats.score > prevBest;
  if (isRecord) { try { localStorage.setItem(BEST_KEY, String(stats.score)); } catch { /* sin almacenamiento */ } }

  $("sum-wave").textContent = stats.wave;
  $("sum-level").textContent = stats.level;
  $("sum-kills").textContent = stats.kills;
  $("sum-time").textContent = formatTime(stats.time);
  $("sum-score").textContent = stats.score;
  $("sum-crystals").textContent = stats.crystals;
  $("sum-blood").textContent = stats.blood;
  $("best-over").textContent = isRecord ? "¡NUEVO RÉCORD!" : `Mejor puntuación: ${prevBest}`;
  const quotes = [
    "Malvivir no es vivir… pero casi.",
    "Los muertos no descansan. Tú sí, un rato.",
    "Mañana será otro día peor.",
    "Te faltó munición. O piernas.",
  ];
  $("over-quote").textContent = quotes[Math.floor(Math.random() * quotes.length)];
  showScreen("over");
}

game.onLevelUp = onLevelUp;
game.onGameOver = onGameOver;

// --------------------------------------------------------------- refrescos
const sodaBtns = {};
for (const [i, soda] of SODAS.entries()) {
  const b = document.createElement("button");
  b.className = "soda-btn hidden";
  b.style.setProperty("--accent", soda.color);
  b.setAttribute("aria-label", `Beber ${soda.name}`);
  b.title = `${soda.name} (${i + 1}): ${soda.desc}`;
  b.innerHTML = `${canSVG(soda.color, soda.label)}<b class="count">0</b><span class="key">${i + 1}</span>`;
  // pointerdown: responde al instante sin interferir con el joystick ni el disparo
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    drinkSoda(soda.id);
  });
  b.addEventListener("click", (e) => e.preventDefault());
  $("sodas").appendChild(b);
  sodaBtns[soda.id] = b;
}

function drinkSoda(id) {
  sfx.unlock();
  if (game.useSoda(id)) {
    const b = sodaBtns[id];
    b.classList.remove("pop");
    void b.offsetWidth;
    b.classList.add("pop");
  }
}

function updateSodas() {
  for (const soda of SODAS) {
    const b = sodaBtns[soda.id];
    const n = game.sodas[soda.id] || 0;
    const t = game.buffs[soda.id] || 0;
    const visible = n > 0 || t > 0;
    const key = `soda-${soda.id}`;
    const state = `${visible}|${n}|${t > 0}`;
    if (hudCache[key] !== state) {
      hudCache[key] = state;
      b.classList.toggle("hidden", !visible);
      b.classList.toggle("active", t > 0);
      b.classList.toggle("empty", n === 0);
      b.querySelector(".count").textContent = n;
    }
    const left = t > 0 ? (t / soda.duration).toFixed(3) : "0";
    if (hudCache[key + "t"] !== left) {
      hudCache[key + "t"] = left;
      b.style.setProperty("--left", left);
    }
  }
}

// -------------------------------------------------------------------- HUD
let hudCache = {};
function setText(id, value) {
  if (hudCache[id] !== value) {
    hudCache[id] = value;
    $(id).textContent = value;
  }
}
function setWidth(id, frac) {
  const v = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
  if (hudCache[id] !== v) {
    hudCache[id] = v;
    $(id).style.width = v;
  }
}
function updateHud() {
  if (game.state === "menu") return;
  const p = game.player;
  setText("hud-level", String(game.level));
  setText("hud-hp-text", `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`);
  setWidth("hud-hp-fill", p.hp / p.maxHp);
  setWidth("hud-xp-fill", game.xp / game.xpNext);
  setText("hud-wave", String(game.wave));
  setText("hud-kills", String(game.kills));
  setText("hud-score", String(Math.floor(game.score)));
  setText("hud-crystals", String(game.crystals));
  updateSodas();

  // Munición y recarga en el botón de disparo
  const reloading = p.reloadT > 0;
  setText("ammo", reloading ? "RECARGANDO" : `${p.ammo} / ${p.magSize}`);
  const rl = reloading ? (1 - p.reloadT / p.reloadTime).toFixed(2) : "0";
  if (hudCache.rl !== rl) {
    hudCache.rl = rl;
    fireBtn.style.setProperty("--rl", rl);
  }
  if (hudCache.reloading !== reloading) {
    hudCache.reloading = reloading;
    fireBtn.classList.toggle("reloading", reloading);
  }
  const empty = !reloading && p.ammo <= Math.ceil(p.magSize * 0.2);
  if (hudCache.empty !== empty) {
    hudCache.empty = empty;
    fireBtn.classList.toggle("empty", empty);
  }
  const low = p.hp / p.maxHp < 0.3;
  if (hudCache.low !== low) {
    hudCache.low = low;
    document.querySelector(".bar.hp").classList.toggle("low", low);
  }
}

// ------------------------------------------------------------------ sonido
function syncMute() {
  muteBtn.classList.toggle("muted", sfx.muted);
  muteBtn.setAttribute("aria-label", sfx.muted ? "Activar sonido" : "Silenciar sonido");
}
muteBtn.addEventListener("click", () => {
  sfx.unlock();
  sfx.setMuted(!sfx.muted);
  syncMute();
  muteBtn.blur();
});
syncMute();

function syncMusic() {
  musicBtn.classList.toggle("muted", !music.enabled);
  musicBtn.setAttribute("aria-label", music.enabled ? "Quitar música" : "Poner música");
}
function toggleMusic() {
  sfx.unlock();
  music.setEnabled(!music.enabled);
  syncMusic();
}
musicBtn.addEventListener("click", () => {
  toggleMusic();
  musicBtn.blur();
});
syncMusic();

// La música del menú empieza con el primer toque o tecla (los navegadores no dejan sonar antes)
const firstGesture = () => {
  sfx.unlock();
  window.removeEventListener("pointerdown", firstGesture, true);
  window.removeEventListener("keydown", firstGesture, true);
};
window.addEventListener("pointerdown", firstGesture, true);
window.addEventListener("keydown", firstGesture, true);

// Silencio total al salir de la pestaña o de la app
document.addEventListener("visibilitychange", () => {
  if (!sfx.ctx) return;
  if (document.hidden) sfx.ctx.suspend();
  else sfx.ctx.resume();
});

// ----------------------------------------------------------------- teclado
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyN") toggleMusic();
  if (e.code === "KeyM") {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    syncMute();
  }
  const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3 }[e.code];
  if (game.state === "levelup" && !shopOpen) {
    if (n !== undefined && n < 3) pickUpgrade(n);
    if (e.code === "KeyT" || e.code === "KeyB") openShop();
  } else if (game.state === "playing" && n !== undefined && !e.repeat) {
    drinkSoda(SODAS[n].id);
  }
  if (e.code === "Enter" && (game.state === "menu" || game.state === "over")) play();
  if ((e.code === "Enter" || e.code === "Escape") && shopOpen) closeShop();
});

// ------------------------------------------------------------------- bucle
let staticDrawn = null; // estado ya dibujado mientras el juego está detenido
function resize() {
  staticDrawn = null;
  renderer.resize();
  game.view = renderer.viewSize();
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 150));
resize();

// Bucle principal limitado a ~60 fps: en pantallas de 120 Hz (p. ej. Galaxy S22) dibujar
// el doble de fotogramas no se nota en este juego, pero gasta batería y calienta el teléfono.
const FRAME_MS = 1000 / 60;
let last = performance.now();
let nextFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  // el menú de inicio va a 30 fps; la partida, a 60 (también en pantallas de 90 y 120 Hz)
  const gap = game.state === "menu" ? FRAME_MS * 2 : FRAME_MS;
  if (now < nextFrame - 1.5) return;
  nextFrame = now - nextFrame > gap ? now + gap : nextFrame + gap;
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  // En modo depuración, window.gameSpeed acelera la simulación (para pruebas)
  const steps = window.gameSpeed || 1;
  for (let i = 0; i < steps; i++) game.update(dt, input);
  // Con el juego detenido (subir de nivel, tienda, game over) la escena no cambia: se dibuja una vez
  const frozen = game.state === "levelup" || game.state === "over";
  if (!frozen || staticDrawn !== game.state) {
    renderer.render(game);
    staticDrawn = frozen ? game.state : null;
  }
  music.update(game);
  updateHud();
}

document.body.classList.toggle("touch", input.isTouch);
renderControlsHelp();
showScreen("start");
requestAnimationFrame(frame);
