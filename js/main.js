// Punto de entrada: conecta juego, entrada, renderizado, audio y pantallas (DOM).
import { Game } from "./game.js";
import { Input } from "./input.js";
import { Renderer } from "./render.js";
import { Sfx } from "./audio.js";
import { formatTime } from "./utils.js";
import { SHOP_ITEMS, CURRENCY_ICON, itemState } from "./shop.js";

const $ = (id) => document.getElementById(id);
const BEST_KEY = "malvivir.best";

const canvas = $("game");
const fireBtn = $("btn-fire");
const muteBtn = $("btn-mute");

const sfx = new Sfx();
const input = new Input(canvas, fireBtn);
const renderer = new Renderer(canvas, input);
const game = new Game(sfx);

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
}

function getBest() {
  return parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0;
}

// ---------------------------------------------------------------- inicio
function renderControlsHelp() {
  const el = $("controls-help");
  el.innerHTML = input.isTouch
    ? `<div><b>MOVER</b>Arrastra en la mitad izquierda de la pantalla</div>
       <div><b>DISPARAR</b>Mantén el botón rojo. El arma apunta sola al zombi más cercano</div>`
    : `<div><b>MOVER</b><kbd>WASD</kbd> o <kbd>↑↓←→</kbd></div>
       <div><b>DISPARAR</b>Mantén <kbd>Espacio</kbd> o <kbd>Clic</kbd>. Auto-apuntado al zombi más cercano</div>`;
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
  showScreen("levelup");
  // Pequeño retardo para evitar elegir una carta sin querer mientras se dispara
  setTimeout(() => cards.classList.add("ready"), 450);
}

function pickUpgrade(i) {
  const u = currentChoices[i];
  if (!u || game.state !== "levelup" || !$("cards").classList.contains("ready")) return;
  sfx.click();
  showScreen(null);
  currentChoices = [];
  game.chooseUpgrade(u); // puede volver a abrir la pantalla si hay más niveles pendientes
}

// ---------------------------------------------------------------- tiendita
$("wallet-crystal-ico").innerHTML = CURRENCY_ICON.crystal;
$("wallet-blood-ico").innerHTML = CURRENCY_ICON.blood;

function onShop() {
  $("shop-sub").textContent = `Oleada ${game.wave} superada. Gasta lo que tengas… o lo que eres.`;
  renderShop();
  showScreen("shop");
  $("hud").classList.add("hidden");
  $("screen-shop").scrollTop = 0;
}

function renderShop() {
  const p = game.player;
  $("wallet-crystals").textContent = game.crystals;
  $("wallet-blood").textContent = `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`;
  for (const cur of ["crystal", "blood"]) {
    const list = $(cur === "crystal" ? "shop-crystal" : "shop-blood");
    list.innerHTML = "";
    for (const item of SHOP_ITEMS.filter((i) => i.currency === cur)) {
      const st = itemState(game, item);
      const btn = document.createElement("button");
      btn.className = "item" + (st.canBuy ? "" : " off");
      btn.style.setProperty("--accent", item.color);
      const lvl = item.max === Infinity ? "" : `<em>${st.level}/${item.max}</em>`;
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
  if (game.state !== "shop") return;
  sfx.unlock();
  const ok = game.buy(item);
  renderShop();
  // Feedback visual sobre el objeto (re-renderizado) y la moneda
  const list = $(item.currency === "crystal" ? "shop-crystal" : "shop-blood");
  const idx = SHOP_ITEMS.filter((i) => i.currency === item.currency).indexOf(item);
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
  if (game.state !== "shop") return;
  sfx.click();
  showScreen(null);
  $("hud").classList.remove("hidden");
  game.closeShop();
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
  if (isRecord) localStorage.setItem(BEST_KEY, String(stats.score));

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
game.onShop = onShop;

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

// ----------------------------------------------------------------- teclado
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyM") {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    syncMute();
  }
  if (game.state === "levelup") {
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
    if (n !== undefined) pickUpgrade(n);
  }
  if (e.code === "Enter" && (game.state === "menu" || game.state === "over")) play();
  if (e.code === "Enter" && game.state === "shop") closeShop();
});

// ------------------------------------------------------------------- bucle
function resize() {
  renderer.resize();
  game.view = renderer.viewSize();
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 150));
resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  game.update(dt, input);
  renderer.render(game);
  updateHud();
  requestAnimationFrame(frame);
}

renderControlsHelp();
showScreen("start");
requestAnimationFrame(frame);
