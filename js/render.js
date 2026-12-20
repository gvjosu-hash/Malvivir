// Renderizado en Canvas 2D: estilo de dibujo animado clásico ("rubber hose", años 30)
// a todo color y con ambiente apocalíptico. Contorno de tinta grueso, extremidades de
// manguera, guantes blancos, ojos "de tarta", sombras con trama de puntos y grano de película.
// Todo son gráficos vectoriales generados por código: sin imágenes externas.
import { TAU, clamp, hash2 } from "./utils.js";
import { POOL_SQUASH } from "./world.js";
import { SAW_R } from "./config.js";
import { EVENTS } from "./events.js";

const INK = "#1e1a1d";
const PAPER = "#fff4dc";
const GLOVE = "#fffdf6";
const TILE = 150; // decoración del suelo
const ROAD_H = 1500; // separación entre carreteras horizontales
const ROAD_V = 1800; // separación entre carreteras verticales
const ROAD_W = 150;
const SPR_FRAMES = 12; // fotogramas por ciclo de animación de los zombis
const SPR_CYCLE = Math.PI * 4; // el ciclo cubre dos pasos (brazos y cabeza van a medio ritmo)
const SPR_BOX = [-36, -80, 86, 92]; // caja local del sprite: x, y, ancho, alto
const CHUNK = 600; // el suelo se pre-dibuja en bloques y se guarda en caché
const CHUNK_PAD = 6; // margen extra de cada bloque
const PLAYER_S = 1.24;
const ZS = 11.8; // radio de colisión -> escala visual de zombis
const BULLET_Z = 26; // altura de vuelo de las balas
const FONT = `"Arial Black", "Segoe UI Black", Impact, "Segoe UI", Roboto, sans-serif`;
// Hora del día según la oleada dentro de cada zona (10 oleadas):
// amanecer (1-2), día (3-4), tarde (5-7) y noche (8-10, el jefe llega de noche).
export const DAYTIME = [
  { id: "dawn", name: "AMANECER" },
  { id: "day", name: "MEDIODÍA" },
  { id: "dusk", name: "ATARDECER" },
  { id: "night", name: "ANOCHECER" },
];
export function daytimeForWave(wave) {
  const pos = (Math.max(1, wave) - 1) % 10;
  return pos < 2 ? 0 : pos < 4 ? 1 : pos < 7 ? 2 : 3;
}
const POW_WORDS = ["¡PAF!", "¡ZAS!", "¡PUM!", "¡CRAC!", "¡ÑAC!"];

// Paletas de personajes
const PLAYER_PAL = {
  coat: "#f4c430", skin: "#f6cfa3", hat: "#e8622c", hatDark: "#b9441c",
  scarf: "#d93a3a", shoe: "#6b3d26",
};
const ZPAL = {};
function zombiePal(z) {
  const key = z.type + (z.big ? "B" : "");
  if (!ZPAL[key]) {
    const d = z.def;
    ZPAL[key] = { skin: d.skin, shirt: d.shirt, pants: d.body, shoe: "#4a3a33", eye: z.big ? "#ff3d2e" : "#fff2a8" };
  }
  return ZPAL[key];
}
const FLASH_PAL = { skin: "#ffffff", shirt: "#ffffff", pants: "#ffffff", shoe: "#ffffff", eye: "#ffffff" };

/** Versión más oscura de un color #rrggbb (cacheada). */
const shadeCache = new Map();
function shade(c) {
  let v = shadeCache.get(c);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    const r = ((n >> 16) & 255) * 0.72, g = ((n >> 8) & 255) * 0.72, b = (n & 255) * 0.72;
    v = `rgb(${r | 0},${g | 0},${b | 0})`;
    shadeCache.set(c, v);
  }
  return v;
}

export class Renderer {
  constructor(canvas, input) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.input = input;
    this.props = [];
    this.sortList = [];
    this.t = 0;
    this.lightW = [1, 0, 0, 0]; // mezcla suave entre horas del día
    this.lastT = 0;
    this._buildPatterns();
    this.resize();
  }

  resize() {
    // En móviles la pantalla ya es muy densa: 1.5 se ve nítido y cuesta casi la mitad que 2
    this.dpr = Math.min(window.devicePixelRatio || 1, this.input.isTouch ? 1.5 : 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.zoom = clamp(Math.min(this.W, this.H) / 600, 0.8, 1.2);
    this.chunkScale = Math.min(this.zoom * this.dpr, 2);
    this.chunks = new Map();
    this.sprites = new Map();
    this.overlayKey = null;
  }

  viewSize() {
    return { w: this.W / this.zoom, h: this.H / this.zoom };
  }

  // ------------------------------------------------------------ recursos
  _buildPatterns() {
    const ctx = this.ctx;
    // Trama de puntos (sombras de cómic)
    const dots = document.createElement("canvas");
    dots.width = dots.height = 8;
    let g = dots.getContext("2d");
    g.fillStyle = INK;
    g.beginPath();
    g.arc(2, 2, 1.35, 0, TAU);
    g.arc(6, 6, 1.35, 0, TAU);
    g.fill();
    this.dotsCanvas = dots;
    this.dots = ctx.createPattern(dots, "repeat");

    // Trama fina para sombrear volúmenes
    const fine = document.createElement("canvas");
    fine.width = fine.height = 5;
    g = fine.getContext("2d");
    g.fillStyle = INK;
    g.beginPath();
    g.arc(1.2, 1.2, 0.85, 0, TAU);
    g.arc(3.7, 3.7, 0.85, 0, TAU);
    g.fill();
    this.fineDots = ctx.createPattern(fine, "repeat");

    // Grano de película (pantalla)
    const n = document.createElement("canvas");
    n.width = n.height = 192;
    g = n.getContext("2d");
    const img = g.createImageData(192, 192);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = v;
      img.data[i + 1] = v * 0.92;
      img.data[i + 2] = v * 0.8;
      img.data[i + 3] = Math.random() < 0.5 ? 40 : 0;
    }
    g.putImageData(img, 0, 0);
    this.grain = ctx.createPattern(n, "repeat");
  }

  /** Cielo de la zona + viñeta en una sola imagen (una pasada a pantalla completa en vez de dos). */
  _buildOverlay(b) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(this.W / 2));
    c.height = Math.max(1, Math.round(this.H / 2));
    const g = c.getContext("2d");
    const w = c.width, h = c.height;
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, b.sky[0]);
    sky.addColorStop(0.45, "rgba(0,0,0,0)");
    sky.addColorStop(1, b.sky[1]);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    const grd = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.56);
    grd.addColorStop(0, "rgba(40,20,10,0)");
    grd.addColorStop(0.7, "rgba(50,25,12,0.16)");
    grd.addColorStop(1, "rgba(30,12,8,0.62)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    this.vignette = c;
  }

  // ------------------------------------------------------------ helpers
  /** Rellena y contornea el trazado actual. */
  _ink(fill, lw = 3) {
    const ctx = this.ctx;
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  _ellipse(x, y, rx, ry, rot = 0) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
  }

  /** Sombra de cómic: elipse con trama de puntos. */
  _shadow(x, y, rx, ry, alpha = 1) {
    const ctx = this.ctx;
    const a0 = ctx.globalAlpha;
    // sombra dura desplazada + trama de puntos algo descuadrada, como en serigrafía
    ctx.globalAlpha = 0.2 * alpha;
    ctx.fillStyle = INK;
    this._ellipse(x + rx * 0.12, y + ry * 0.12, rx, ry);
    ctx.fill();
    ctx.globalAlpha = 0.55 * alpha;
    ctx.fillStyle = this.dots;
    this._ellipse(x + rx * 0.2, y + ry * 0.2, rx * 1.04, ry * 1.04);
    ctx.fill();
    ctx.globalAlpha = a0;
  }

  /** Sombreado con trama dentro del trazado actual. */
  _hatch(alpha = 0.35) {
    const ctx = this.ctx;
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * alpha;
    ctx.fillStyle = this.fineDots;
    ctx.fill();
    ctx.globalAlpha = a0;
  }

  /** Extremidad de manguera: trazo grueso y curvo. */
  _hose(x0, y0, cx, cy, x1, y1, w, color = INK) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.lineCap = "round";
    if (color !== INK) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = w + 3;
      ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke();
  }

  /** Guante blanco de dibujo animado. */
  _glove(x, y, r, color = GLOVE, a = 0) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    this._ellipse(r * 0.55, -r * 0.7, r * 0.42, r * 0.32, -0.6);
    this._ink(color, 1.8);
    this._ellipse(0, 0, r, r * 0.9);
    this._ink(color, 2);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(r * 0.2, -r * 0.2);
    ctx.lineTo(r * 0.75, -r * 0.1);
    ctx.moveTo(r * 0.2, r * 0.25);
    ctx.lineTo(r * 0.75, r * 0.3);
    ctx.stroke();
    ctx.restore();
  }

  /** Ojo "de tarta": óvalo negro con una cuña blanca recortada. */
  _pieEye(x, y, rx, ry, look = 0) {
    const ctx = this.ctx;
    this._ellipse(x, y, rx, ry);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(x + look * rx * 0.2, y - ry * 0.05);
    ctx.ellipse(x, y, rx * 0.9, ry * 0.9, 0, -Math.PI * 0.62 + look * 0.4, -Math.PI * 0.38 + look * 0.4);
    ctx.closePath();
    ctx.fill();
  }

  _xEye(x, y, r) {
    const ctx = this.ctx;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
  }

  /** Estrella de cómic (pico) centrada. */
  _burst(x, y, r0, r1, n, rot = 0) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = rot + (i / (n * 2)) * TAU;
      const r = i % 2 ? r0 : r1;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }

  _visible(e, v, pad) {
    return e.x > v.x0 - pad && e.x < v.x1 + pad && e.y > v.y0 - pad && e.y < v.y1 + pad * 1.6;
  }

  // ------------------------------------------------------------- frame
  render(game) {
    const { ctx, dpr, W, H, zoom } = this;
    const biome = game.world.biome;
    const camX = game.cam.x + game.shakeX;
    const camY = game.cam.y + game.shakeY - 18; // centrar un poco por encima de los pies
    const vw = W / zoom, vh = H / zoom;
    const view = { x0: camX - vw / 2, y0: camY - vh / 2, x1: camX + vw / 2, y1: camY + vh / 2 };
    const t = game.clock;
    this.t = t;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = biome.ground[0];
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // ---- Suelo
    this._drawGround(view, biome);
    const props = this.props;
    props.length = 0;
    game.world.inRect(view.x0 - 60, view.y0 - 60, view.x1 + 60, view.y1 + 140, props);
    for (const o of props) if (o.pool) this._drawPool(o, biome, t);
    this._drawDecals(game.decals, view);
    for (const o of props) if (o.tall) this._drawPropShadow(o);

    const playing = game.state !== "menu";
    const p = game.player;
    if (playing) {
      this._drawPuddles(game.puddles, t);
      this._drawTelegraphs(game, t);
      this._drawRange(game);
      this._drawOrbs(game.orbs, view);
      for (const z of game.zombies) if (this._visible(z, view, 80)) this._shadow(z.x, z.y + 1, z.r * 1.15, z.r * 0.45);
      if (p.alive) {
        this._shadow(p.x, p.y + 1, p.r * 1.25, p.r * 0.5);
        this._drawBuffAura(game, p, t);
      }
    }

    // ---- Objetos con volumen, ordenados por profundidad
    const list = this.sortList;
    list.length = 0;
    for (const o of props) if (o.tall) list.push({ k: o.y, t: 0, o });
    if (playing) {
      for (const z of game.zombies) if (this._visible(z, view, 120)) list.push({ k: z.y, t: 1, o: z });
      if (p.alive) list.push({ k: p.y, t: 2, o: p });
      for (const c of game.corpses) if (this._visible(c, view, 120)) list.push({ k: c.y - 2, t: 3, o: c });
      for (const c of game.crates) if (this._visible(c, view, 60)) list.push({ k: c.y, t: 4, o: c });
    }
    list.sort((a, b) => a.k - b.k);
    for (const it of list) {
      if (it.t === 0) this._drawProp(it.o, biome, t);
      else if (it.t === 1) this._drawZombie(it.o);
      else if (it.t === 2) this._drawPlayer(it.o, game, t);
      else if (it.t === 3) this._drawCorpse(it.o, t);
      else this._drawCrate(it.o, t);
    }

    if (playing) {
      if (p.alive) this._drawAmmo(p);
      if (p.alive && p.saws > 0) this._drawSaws(p, t);
      this._drawProjectiles(game.hazards, t);
      this._drawRings(game.rings);
      this._drawBullets(game.bullets);
      this._drawParticles(game.particles, view);
      this._drawPows(game.corpses, view);
      this._drawTarget(game);
      this._drawTexts(game.texts);
    }
    ctx.restore();

    // ---- Pantalla
    this._drawLighting(game, camX, camY, t);
    this._drawAmbient(biome, camX, camY, t);
    if (this.overlayKey !== biome.id) {
      this._buildOverlay(biome);
      this.overlayKey = biome.id;
    }
    ctx.drawImage(this.vignette, 0, 0, W, H);
    this._drawFilm(t, !this.input.isTouch);
    if (game.event === "fog" && game.state === "playing") this._drawFog(game, camX, camY);
    this._drawDamageOverlay(game);
    this._drawIris(game, camX, camY);
    if (game.state === "playing") {
      this._drawBossBar(game.boss);
      this._drawEventChip(game);
      this._drawOffscreenCrates(game, camX, camY);
    }
    if (game.state === "playing" && this.input.isTouch) this._drawJoystick();
    if (game.state === "playing") this._drawBanner(game.banner);
    this._drawOffscreenBrutes(game, camX, camY);
  }

  // ------------------------------------------------------------- suelo
  /** Dibuja el suelo visible a partir de bloques pre-renderizados. */
  _drawGround(v, b) {
    const ctx = this.ctx;
    const cx0 = Math.floor(v.x0 / CHUNK), cx1 = Math.floor(v.x1 / CHUNK);
    const cy0 = Math.floor(v.y0 / CHUNK), cy1 = Math.floor(v.y1 / CHUNK);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = this._chunk(b, cx, cy);
        const k = this.chunkScale;
        // Se recorta el margen del bloque para que no se vean costuras entre bloques
        ctx.drawImage(c, CHUNK_PAD * k, CHUNK_PAD * k, CHUNK * k, CHUNK * k, cx * CHUNK, cy * CHUNK, CHUNK, CHUNK);
      }
    }
  }

  _chunk(b, cx, cy) {
    const key = `${b.id}:${cx}:${cy}`;
    let c = this.chunks.get(key);
    if (c) return c;
    if (this.chunks.size > 24) this.chunks.delete(this.chunks.keys().next().value);
    const sc = this.chunkScale;
    c = document.createElement("canvas");
    c.width = c.height = Math.ceil((CHUNK + CHUNK_PAD * 2) * sc);
    const g = c.getContext("2d");
    g.scale(sc, sc);
    g.translate(-cx * CHUNK + CHUNK_PAD, -cy * CHUNK + CHUNK_PAD);
    g.lineJoin = "round";
    g.lineCap = "round";
    g.fillStyle = b.ground[0];
    g.fillRect(cx * CHUNK - CHUNK_PAD, cy * CHUNK - CHUNK_PAD, CHUNK + CHUNK_PAD * 2, CHUNK + CHUNK_PAD * 2);
    // Los ayudantes dibujan sobre this.ctx: se cambia temporalmente al bloque
    const main = this.ctx, dots = this.dots;
    this.ctx = g;
    this.dots = g.createPattern(this.dotsCanvas, "repeat");
    this._paintGround({ x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK }, b);
    this.ctx = main;
    this.dots = dots;
    this.chunks.set(key, c);
    return c;
  }

  _paintGround(v, b) {
    const ctx = this.ctx;
    const seed = b.id.length * 97 + b.id.charCodeAt(0);
    const tx0 = Math.floor(v.x0 / TILE) - 1, tx1 = Math.floor(v.x1 / TILE) + 1;
    const ty0 = Math.floor(v.y0 / TILE) - 1, ty1 = Math.floor(v.y1 / TILE) + 1;
    // Manchas grandes de color
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const h = (n) => hash2(tx, ty, seed + n);
        if (h(1) < 0.45) {
          ctx.fillStyle = b.ground[1 + (h(2) < 0.5 ? 0 : 1)];
          this._ellipse(tx * TILE + h(3) * TILE, ty * TILE + h(4) * TILE, 60 + h(5) * 70, 30 + h(6) * 34, h(7));
          ctx.fill();
        }
      }
    }
    this._drawRoads(v, b);
    // Detalles: grietas, piedrecitas, hierbajos, tramas y basura.
    // Van atenuados para que el suelo se lea "plano" y los personajes resalten encima.
    const DA = 0.58;
    ctx.globalAlpha = DA;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const h = (n) => hash2(tx, ty, seed + 20 + n);
        const x = tx * TILE, y = ty * TILE;
        if (h(0) < 0.5) this._crack(x + h(1) * TILE, y + h(2) * TILE, 26 + h(3) * 40, h(4) * TAU, b);
        if (h(5) < 0.7) {
          const n = 1 + Math.floor(h(6) * 3);
          for (let i = 0; i < n; i++) {
            const px = x + h(7 + i) * TILE, py = y + h(10 + i) * TILE, r = 2.5 + h(13 + i) * 4;
            this._ellipse(px, py, r, r * 0.7);
            this._ink(b.detail[i % 2], 1.6);
          }
        }
        if (h(16) < 0.45) this._weed(x + h(17) * TILE, y + h(18) * TILE, 0.8 + h(19) * 0.6, b, h(29) < 0.5 ? 0 : 1);
        if (h(20) < 0.22) {
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = this.dots;
          this._ellipse(x + h(21) * TILE, y + h(22) * TILE, 30 + h(23) * 30, 16 + h(24) * 14);
          ctx.fill();
          ctx.globalAlpha = DA;
        }
        if (h(25) < 0.1) {
          ctx.globalAlpha = 0.85;
          this._junk(x + h(26) * TILE, y + h(27) * TILE, h(28), b);
          ctx.globalAlpha = DA;
        }
      }
    }
    ctx.globalAlpha = 1;
    // Desaturar un poco todo el bloque (~15 %): el color vivo queda para lo que se puede tocar
    ctx.globalCompositeOperation = "saturation";
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = "#808080";
    ctx.fillRect(v.x0 - CHUNK_PAD, v.y0 - CHUNK_PAD, CHUNK + CHUNK_PAD * 2, CHUNK + CHUNK_PAD * 2);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  _roadStrip(x, y, w, h, b, vertical, v) {
    const ctx = this.ctx;
    ctx.fillStyle = b.road;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (vertical) {
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
      ctx.moveTo(x + w, y);
      ctx.lineTo(x + w, y + h);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + w, y + h);
    }
    ctx.stroke();
    if (b.roadLine) {
      ctx.strokeStyle = b.roadLine;
      ctx.lineWidth = 6;
      ctx.lineCap = "butt";
      ctx.setLineDash([46, 40]);
      ctx.beginPath();
      if (vertical) {
        ctx.lineDashOffset = -(y % 86);
        ctx.moveTo(x + w / 2, y - (y % 86));
        ctx.lineTo(x + w / 2, y + h);
      } else {
        ctx.moveTo(x - (x % 86), y + h / 2);
        ctx.lineTo(x + w, y + h / 2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      ctx.lineCap = "round";
    } else {
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = this.dots;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    void v;
  }

  _drawRoads(v, b) {
    const pad = 20;
    for (let k = Math.floor((v.y0 - ROAD_W) / ROAD_H); k <= Math.floor((v.y1 + ROAD_W) / ROAD_H); k++) {
      const y = k * ROAD_H + ROAD_H * 0.5;
      // empezar en un múltiplo del patrón para que las rayas no "bailen"
      const x0 = Math.floor((v.x0 - pad) / 86) * 86;
      this._roadStrip(x0, y - ROAD_W / 2, v.x1 - x0 + pad, ROAD_W, b, false, v);
    }
    for (let k = Math.floor((v.x0 - ROAD_W) / ROAD_V); k <= Math.floor((v.x1 + ROAD_W) / ROAD_V); k++) {
      const x = k * ROAD_V + ROAD_V * 0.5;
      const y0 = Math.floor((v.y0 - pad) / 86) * 86;
      this._roadStrip(x - ROAD_W / 2, y0, ROAD_W, v.y1 - y0 + pad + 60, b, true, v);
    }
  }

  _crack(x, y, len, a, b) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x, y);
    let px = x, py = y;
    for (let i = 1; i <= 4; i++) {
      const aa = a + (i % 2 ? 0.6 : -0.6);
      px += (Math.cos(aa) * len) / 4;
      py += ((Math.sin(aa) * len) / 4) * 0.7;
      ctx.lineTo(px, py);
    }
    ctx.moveTo(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.35);
    ctx.lineTo(x + Math.cos(a + 1.2) * len * 0.75, y + Math.sin(a + 1.2) * len * 0.5);
    if (b.id === "inferno") {
      ctx.strokeStyle = "rgba(255,110,30,0.35)";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = "#ffb347";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else {
      ctx.strokeStyle = b.crack;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }

  _weed(x, y, s, b, ci) {
    const ctx = this.ctx;
    const sway = ((x * 7) % 5) - 2;
    ctx.beginPath();
    ctx.moveTo(x - 5 * s, y);
    ctx.quadraticCurveTo(x - 7 * s, y - 8 * s, x - 9 * s + sway, y - 13 * s);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x, y - 10 * s, x + sway, y - 17 * s);
    ctx.moveTo(x + 5 * s, y);
    ctx.quadraticCurveTo(x + 7 * s, y - 8 * s, x + 10 * s + sway, y - 12 * s);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = b.weed[ci];
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  /** Basura del suelo según la zona: neumáticos, periódicos, huesos, calaveras. */
  _junk(x, y, r, b) {
    const ctx = this.ctx;
    if (b.id === "city") {
      if (r < 0.22) {
        // tapa de alcantarilla
        this._ellipse(x, y, 17, 11);
        this._ink("#5d5853", 2.4);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = -2; i <= 2; i++) {
          ctx.moveTo(x - 12 + Math.abs(i), y + i * 3.4);
          ctx.lineTo(x + 12 - Math.abs(i), y + i * 3.4);
        }
        ctx.stroke();
      } else if (r < 0.36) {
        this._tinCan(x, y, r * 20);
        this._tinCan(x + 13, y + 6, r * 31);
      } else if (r < 0.6) {
        this._ellipse(x, y, 13, 7);
        this._ink("#2b2628", 2.4);
        this._ellipse(x, y - 1, 5, 2.6);
        this._ink(b.road, 1.6);
      } else {
        ctx.beginPath();
        ctx.moveTo(x - 12, y - 4);
        ctx.lineTo(x + 9, y - 8);
        ctx.lineTo(x + 13, y + 4);
        ctx.lineTo(x - 8, y + 8);
        ctx.closePath();
        this._ink("#efe6cf", 2);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x - 6, y - 2);
        ctx.lineTo(x + 6, y - 4);
        ctx.moveTo(x - 5, y + 2);
        ctx.lineTo(x + 8, y);
        ctx.stroke();
      }
    } else if (b.id === "toxic") {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(r * 6);
      ctx.beginPath();
      ctx.rect(-8, -2.2, 16, 4.4);
      this._ink("#efe8d2", 2);
      for (const sx of [-9, 9]) {
        this._ellipse(sx, -2.4, 3, 2.6);
        this._ink("#efe8d2", 2);
        this._ellipse(sx, 2.4, 3, 2.6);
        this._ink("#efe8d2", 2);
      }
      ctx.restore();
    } else {
      this._ellipse(x, y - 4, 7, 6);
      this._ink("#e8dcc6", 2);
      ctx.fillStyle = INK;
      this._ellipse(x - 2.5, y - 4, 1.8, 2);
      ctx.fill();
      this._ellipse(x + 2.5, y - 4, 1.8, 2);
      ctx.fill();
    }
  }

  _drawDecals(decals, v) {
    const ctx = this.ctx;
    for (const d of decals) {
      if (!this._visible(d, v, 60)) continue;
      ctx.globalAlpha = d.alpha;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      for (const [bx, by, r] of d.blobs) {
        ctx.moveTo(d.x + bx + r, d.y + by * 0.7);
        ctx.ellipse(d.x + bx, d.y + by * 0.7, r, r * 0.7, 0, 0, TAU);
      }
      for (const [bx, by, r] of d.blobs) {
        ctx.moveTo(d.x + bx * 1.7 + r * 0.22, d.y + by * 1.2);
        ctx.arc(d.x + bx * 1.7, d.y + by * 1.2, r * 0.22, 0, TAU);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ----------------------------------------------------------- charcos
  _poolPath(o, rx, ry, t, sc = 1, dy = 0) {
    const ctx = this.ctx;
    const pts = 14;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * TAU;
      const w = (1 + (hash2(o.seed, i % pts, 11) - 0.5) * 0.22 + Math.sin(t * 2 + i) * 0.015) * sc;
      const x = o.x + Math.cos(a) * rx * w, y = o.y + dy + Math.sin(a) * ry * w;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  _drawPool(o, b, t) {
    const ctx = this.ctx;
    const P = b.pool;
    const rnd = (n) => hash2(o.seed, n, 13);
    const rx = o.r, ry = o.r * POOL_SQUASH;
    if (P.kind === "lava") {
      ctx.globalAlpha = 0.28 + Math.sin(t * 3 + o.seed) * 0.08;
      ctx.fillStyle = "#ff8a2a";
      this._ellipse(o.x, o.y, rx * 1.35, ry * 1.5);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    this._poolPath(o, rx, ry, t);
    this._ink(P.deep, 3.5);
    this._poolPath(o, rx, ry, t, 0.84, -2);
    ctx.fillStyle = P.fill;
    ctx.fill();
    // brillos
    ctx.strokeStyle = P.light;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(o.x - rx * 0.25, o.y - ry * 0.3, rx * 0.35, ry * 0.25, 0, Math.PI * 1.1, Math.PI * 1.7);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(o.x + rx * 0.2, o.y + ry * 0.25);
    ctx.lineTo(o.x + rx * 0.45, o.y + ry * 0.2);
    ctx.stroke();
    if (P.kind === "puddle") return;
    // burbujas (tóxico y lava)
    for (let i = 0; i < 3; i++) {
      const ph = (t * (0.6 + rnd(20 + i) * 0.5) + rnd(30 + i)) % 1;
      const bx = o.x + (rnd(40 + i) - 0.5) * rx * 1.1;
      const by = o.y + (rnd(50 + i) - 0.5) * ry * 0.9;
      if (ph < 0.85) {
        const br = (3 + rnd(60 + i) * 4) * (ph / 0.85);
        this._ellipse(bx, by, br, br * 0.85);
        this._ink(P.light, 1.6);
        ctx.fillStyle = "#ffffff";
        this._ellipse(bx - br * 0.35, by - br * 0.35, br * 0.25, br * 0.25);
        ctx.fill();
      } else {
        // ¡plop!
        const k = (ph - 0.85) / 0.15;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let j = 0; j < 4; j++) {
          const a = -Math.PI / 2 + (j - 1.5) * 0.6;
          ctx.moveTo(bx + Math.cos(a) * (4 + k * 6), by + Math.sin(a) * (4 + k * 6));
          ctx.lineTo(bx + Math.cos(a) * (7 + k * 9), by + Math.sin(a) * (7 + k * 9));
        }
        ctx.stroke();
      }
    }
  }

  // ------------------------------------------------------------- props
  _drawPropShadow(o) {
    const sx = o.type === "lamp" ? 14 : o.type === "car" ? o.r * 1.3 : o.r * 1.1;
    this._shadow(o.x + 4, o.y + 2, sx, sx * 0.38);
  }

  _drawProp(o, b, t) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(o.x, o.y);
    // Todo el decorado "baila" un poco, como en los dibujos de la época
    const beat = Math.sin(t * 5 + o.seed) * 0.025;
    ctx.scale(1 - beat * 0.5, 1 + beat);
    switch (o.type) {
      case "car": this._car(o, b, t); break;
      case "barrel": this._barrel(o, t, false); break;
      case "firebarrel": this._barrel(o, t, true); break;
      case "lamp": this._lamp(o, t); break;
      case "deadtree": this._deadtree(o, t); break;
      case "skullrock": this._skullrock(o, b); break;
      case "girder": this._girder(o); break;
      case "cone": this._cone(o); break;
      case "trashbag": this._trashbag(o, b); break;
      case "newsstand": this._newsstand(o, b); break;
      case "sign": this._shopSign(o, b, t); break;
      default: this._rubble(o, b);
    }
    ctx.restore();
  }

  _car(o, b, t) {
    const ctx = this.ctx;
    const r = o.r;
    const flip = o.rot < 0.5 ? 1 : -1;
    const col = b.car[Math.floor(o.color * b.car.length) % b.car.length];
    ctx.scale(flip, 1);
    const w = r * 1.15, h = r * 0.62;
    // ruedas
    for (const wx of [-w * 0.6, w * 0.6]) {
      this._ellipse(wx, -4, r * 0.24, r * 0.24);
      this._ink("#2b2628", 3);
      this._ellipse(wx, -4, r * 0.09, r * 0.09);
      this._ink("#8d8a86", 1.6);
    }
    // carrocería redondeada (coche antiguo)
    ctx.beginPath();
    ctx.moveTo(-w, -8);
    ctx.quadraticCurveTo(-w - 4, -h * 0.9, -w * 0.55, -h);
    ctx.quadraticCurveTo(-w * 0.35, -h * 1.85, w * 0.15, -h * 1.8);
    ctx.quadraticCurveTo(w * 0.45, -h * 1.75, w * 0.55, -h);
    ctx.quadraticCurveTo(w + 6, -h * 0.95, w, -8);
    ctx.closePath();
    this._ink(col, 3.2);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-w - 6, -h * 0.55, w * 2 + 12, h);
    this._hatch(0.3);
    ctx.fillStyle = "#8a4a2a";
    this._ellipse(-w * 0.55, -h * 0.65, r * 0.2, r * 0.12, 0.3);
    ctx.fill();
    this._ellipse(w * 0.4, -h * 0.4, r * 0.14, r * 0.09);
    ctx.fill();
    ctx.restore();
    // ventanillas rotas
    ctx.beginPath();
    ctx.moveTo(-w * 0.32, -h * 1.05);
    ctx.quadraticCurveTo(-w * 0.2, -h * 1.65, w * 0.1, -h * 1.62);
    ctx.lineTo(w * 0.12, -h * 1.05);
    ctx.closePath();
    this._ink("#bfe2ea", 2.4);
    ctx.beginPath();
    ctx.moveTo(w * 0.2, -h * 1.05);
    ctx.lineTo(w * 0.2, -h * 1.58);
    ctx.quadraticCurveTo(w * 0.42, -h * 1.5, w * 0.45, -h * 1.05);
    ctx.closePath();
    this._ink("#bfe2ea", 2.4);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-w * 0.1, -h * 1.5);
    ctx.lineTo(-w * 0.02, -h * 1.3);
    ctx.lineTo(-w * 0.15, -h * 1.2);
    ctx.stroke();
    // faro y parachoques
    this._ellipse(w * 0.9, -h * 0.75, 5, 6);
    this._ink("#fff3a8", 2);
    ctx.beginPath();
    ctx.moveTo(-w - 2, -10);
    ctx.lineTo(w + 3, -10);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // humo del motor
    if (o.color < 0.6) {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.45 + i / 3 + o.rot) % 1;
        const sx = w * 0.7 + Math.sin(ph * 6 + i) * 6 - ph * 10;
        const sy = -h * 1.05 - ph * 60;
        const sr = 6 + ph * 12;
        ctx.globalAlpha = 1 - ph;
        this._ellipse(sx, sy, sr, sr * 0.85);
        this._ink("#9a928a", 2.4);
        ctx.globalAlpha = 1;
      }
    }
  }

  /** Cono de tránsito (a veces volcado). */
  _cone(o) {
    const ctx = this.ctx;
    const r = o.r;
    if (o.rot < 0.35) {
      // tumbado
      ctx.save();
      ctx.rotate(o.rot < 0.17 ? -1.35 : 1.35);
      ctx.translate(r * 1.2 * (o.rot < 0.17 ? 1 : -1), -r * 0.2);
    }
    ctx.beginPath();
    ctx.rect(-r * 1.15, -r * 0.45, r * 2.3, r * 0.55);
    this._ink("#d9572e", 2.6);
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, -r * 0.45);
    ctx.lineTo(-r * 0.18, -r * 2.6);
    ctx.quadraticCurveTo(0, -r * 2.8, r * 0.18, -r * 2.6);
    ctx.lineTo(r * 0.75, -r * 0.45);
    ctx.closePath();
    this._ink("#f26a35", 2.8);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#fff4dc";
    ctx.fillRect(-r, -r * 1.75, r * 2, r * 0.42);
    ctx.beginPath();
    ctx.rect(0, -r * 2.8, r, r * 2.4);
    this._hatch(0.35);
    ctx.restore();
    if (o.rot < 0.35) ctx.restore();
  }

  /** Bolsa de basura negra atada, con una lata asomando. */
  _trashbag(o, b) {
    const ctx = this.ctx;
    const r = o.r;
    const lean = (o.rot - 0.5) * 0.3;
    ctx.save();
    ctx.rotate(lean);
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.2);
    ctx.bezierCurveTo(-r * 1.25, -r * 1.3, -r * 0.4, -r * 1.75, -r * 0.12, -r * 1.55);
    ctx.lineTo(0, -r * 1.85);
    ctx.lineTo(r * 0.14, -r * 1.55);
    ctx.bezierCurveTo(r * 0.5, -r * 1.75, r * 1.3, -r * 1.2, r, -r * 0.2);
    ctx.quadraticCurveTo(0, r * 0.25, -r, -r * 0.2);
    ctx.closePath();
    this._ink(b.id === "toxic" ? "#3f4a34" : "#3a3540", 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(0, -r * 2, r * 1.4, r * 2.2);
    this._hatch(0.4);
    ctx.restore();
    // brillo de plástico
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.6);
    ctx.quadraticCurveTo(-r * 0.62, -r * 1.05, -r * 0.35, -r * 1.25);
    ctx.stroke();
    // nudo
    ctx.beginPath();
    ctx.moveTo(-r * 0.12, -r * 1.55);
    ctx.quadraticCurveTo(-r * 0.45, -r * 2.15, -r * 0.05, -r * 2.05);
    ctx.moveTo(r * 0.12, -r * 1.55);
    ctx.quadraticCurveTo(r * 0.5, -r * 2.2, r * 0.1, -r * 2.05);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
    // lata tirada al lado
    if (o.color < 0.6) this._tinCan(r * 1.15, -2, o.color * 9);
  }

  /** Bote de lámina abollado (también se usa como basura del suelo). */
  _tinCan(x, y, rot) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.rect(-7, -4.5, 14, 9);
    this._ink("#b9bec4", 2);
    ctx.fillStyle = "#e2483d";
    ctx.fillRect(-3, -4.5, 6, 9);
    this._ellipse(7, 0, 2.6, 4.5);
    this._ink("#dde1e5", 1.8);
    ctx.restore();
  }

  /** Puesto de periódicos volcado: caja de lámina y periódicos esparcidos. */
  _newsstand(o, b) {
    const ctx = this.ctx;
    const r = o.r;
    const flip = o.rot < 0.5 ? 1 : -1;
    ctx.scale(flip, 1);
    // periódicos por el suelo
    for (let i = 0; i < 3; i++) {
      const px = -r * 0.9 + i * r * 0.75, py = 2 + (i % 2) * 5;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-0.4 + i * 0.5);
      ctx.beginPath();
      ctx.rect(-10, -6, 20, 12);
      this._ink("#efe6cf", 1.8);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-6, -2);
      ctx.lineTo(6, -2);
      ctx.moveTo(-6, 2);
      ctx.lineTo(3, 2);
      ctx.stroke();
      ctx.restore();
    }
    // caja tumbada (vista de lado, inclinada)
    ctx.save();
    ctx.rotate(-0.22);
    ctx.beginPath();
    ctx.rect(-r * 1.05, -r * 1.25, r * 2.1, r * 1.05);
    this._ink(b.id === "inferno" ? "#5a4a48" : "#2f7a6b", 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-r * 1.05, -r * 0.6, r * 2.1, r * 0.5);
    this._hatch(0.35);
    ctx.restore();
    // ventanilla y letrero
    ctx.beginPath();
    ctx.rect(-r * 0.75, -r * 1.05, r * 0.9, r * 0.6);
    this._ink("#bfe2ea", 2);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.95);
    ctx.lineTo(-r * 0.2, -r * 0.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(r * 0.25, -r * 1.05, r * 0.65, r * 0.28);
    this._ink("#ffd84a", 1.8);
    ctx.fillStyle = INK;
    ctx.font = `900 ${Math.round(r * 0.2)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("DIARIO", r * 0.575, -r * 0.9);
    // pata doblada
    ctx.beginPath();
    ctx.moveTo(r * 0.7, -r * 0.2);
    ctx.lineTo(r * 0.95, r * 0.15);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  /** Letrero roto de una "Tiendita" (guiño a la tienda del juego). */
  _shopSign(o, b, t) {
    const ctx = this.ctx;
    const r = o.r;
    // poste
    ctx.beginPath();
    ctx.rect(-3.5, -r * 2.6, 7, r * 2.6);
    this._ink("#7d7062", 2.4);
    const tilt = (o.rot - 0.5) * 0.5 + Math.sin(t * 2 + o.seed) * 0.04;
    ctx.save();
    ctx.translate(0, -r * 2.5);
    ctx.rotate(tilt);
    const w = r * 2.2, h = r * 0.95;
    // tablero partido: falta una esquina
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h);
    ctx.lineTo(w * 0.28, -h);
    ctx.lineTo(w * 0.36, -h * 0.55);
    ctx.lineTo(w * 0.5, -h * 0.42);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(-w / 2, 0);
    ctx.closePath();
    this._ink(b.id === "inferno" ? "#c9a46a" : "#f4c430", 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-w / 2, -h * 0.35, w, h * 0.4);
    this._hatch(0.3);
    ctx.restore();
    ctx.fillStyle = "#c4553a";
    ctx.font = `900 ${Math.round(r * 0.42)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TIENDI", -w * 0.07, -h * 0.5);
    // pedazo caído en el suelo con "TA"
    ctx.restore();
    ctx.save();
    ctx.translate(r * 1.2, -3);
    ctx.rotate(0.5);
    ctx.beginPath();
    ctx.moveTo(-9, -8);
    ctx.lineTo(9, -6);
    ctx.lineTo(7, 7);
    ctx.lineTo(-10, 5);
    ctx.closePath();
    this._ink(b.id === "inferno" ? "#c9a46a" : "#f4c430", 2.4);
    ctx.fillStyle = "#c4553a";
    ctx.font = `900 9px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TA", 0, 0);
    ctx.restore();
  }

  _rubble(o, b) {
    const ctx = this.ctx;
    const r = o.r;
    const rnd = (n) => hash2(o.seed, n, 5);
    // varilla de acero retorcida
    this._hose(-r * 0.2, -r * 0.4, -r * 0.1, -r * 1.2, r * 0.3, -r * 1.35, 2.2, "#a0553a");
    const n = 4;
    for (let i = 0; i < n; i++) {
      const cx = (rnd(i) - 0.5) * r * 1.1;
      const cy = -r * 0.25 - (i === n - 1 ? r * 0.35 : rnd(i + 10) * r * 0.2);
      const rr = r * (0.38 + rnd(i + 20) * 0.22);
      ctx.beginPath();
      const k = 6;
      for (let j = 0; j < k; j++) {
        const a = (j / k) * TAU + rnd(i * 7 + j) * 0.5;
        const d = rr * (0.8 + rnd(i * 9 + j + 40) * 0.3);
        const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d * 0.75;
        if (j) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      this._ink(b.rock[i % 2 ? 1 : 0], 3);
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.rect(cx - rr, cy, rr * 2, rr);
      this._hatch(0.28);
      ctx.restore();
      if (i === 1) {
        ctx.beginPath();
        ctx.rect(cx - rr * 0.3, cy - rr * 0.2, rr * 0.6, rr * 0.3);
        this._ink("#c0583f", 2);
      }
    }
  }

  _barrel(o, t, fire) {
    const ctx = this.ctx;
    const r = o.r;
    const hgt = r * 2.3;
    const toxic = !fire && o.color < 0.5;
    const col = fire ? "#5b4a48" : toxic ? "#e0b52c" : "#4f8a5e";
    ctx.beginPath();
    ctx.moveTo(-r, -2);
    ctx.quadraticCurveTo(-r * 1.15, -hgt * 0.5, -r, -hgt);
    ctx.lineTo(r, -hgt);
    ctx.quadraticCurveTo(r * 1.15, -hgt * 0.5, r, -2);
    ctx.quadraticCurveTo(0, r * 0.4, -r, -2);
    ctx.closePath();
    this._ink(col, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(r * 0.2, -hgt - 4, r, hgt + 10);
    this._hatch(0.32);
    ctx.restore();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    for (const k of [0.3, 0.7]) {
      ctx.moveTo(-r * 1.08, -hgt * k);
      ctx.quadraticCurveTo(0, -hgt * k + r * 0.35, r * 1.08, -hgt * k);
    }
    ctx.stroke();
    if (toxic) {
      // símbolo de peligro
      this._ellipse(0, -hgt * 0.5, r * 0.38, r * 0.38);
      this._ink(INK, 1);
      ctx.fillStyle = "#e0b52c";
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 3;
        ctx.moveTo(0, -hgt * 0.5);
        ctx.arc(0, -hgt * 0.5, r * 0.32, a - 0.45, a + 0.45);
        ctx.closePath();
      }
      ctx.fill();
    }
    // tapa
    this._ellipse(0, -hgt, r, r * 0.38);
    this._ink(fire ? "#2b2224" : col, 3);
    if (!fire) return;
    // llamas animadas
    const flame = (k, sc, c) => {
      ctx.beginPath();
      const w = r * 0.95 * sc;
      ctx.moveTo(-w, -hgt);
      for (let i = 0; i <= 4; i++) {
        const x = -w + (i / 4) * w * 2;
        const tip = -hgt - (r * (1.3 + (i % 2 ? 0.4 : 0.9)) + Math.sin(t * 14 + i * 2 + o.seed + k) * r * 0.35) * sc;
        ctx.quadraticCurveTo(x - w * 0.25, -hgt - r * 0.5 * sc, x, tip);
        ctx.quadraticCurveTo(x + w * 0.1, -hgt - r * 0.4 * sc, x + w * 0.25, -hgt - r * 0.2 * sc);
      }
      ctx.lineTo(w, -hgt);
      ctx.closePath();
      this._ink(c, 2.6);
    };
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#ffb03a";
    this._ellipse(0, -hgt - r, r * 2.4, r * 1.8);
    ctx.fill();
    ctx.globalAlpha = 1;
    flame(0, 1, "#f2602a");
    flame(1.3, 0.62, "#ffc93d");
    for (let i = 0; i < 2; i++) {
      const ph = (t * 1.2 + i * 0.5 + o.rot) % 1;
      ctx.fillStyle = "#ffd35a";
      const sr = 2.2 * (1 - ph) + 0.5;
      this._ellipse(Math.sin(ph * 9 + i) * r * 0.8, -hgt - r * 1.4 - ph * 50, sr, sr);
      ctx.fill();
    }
  }

  _lamp(o, t) {
    const ctx = this.ctx;
    const flip = o.rot < 0.5 ? 1 : -1;
    const on = Math.sin(t * 23 + o.seed) > -0.6 && Math.sin(t * 3.1 + o.seed) > -0.85;
    ctx.scale(flip, 1);
    this._ellipse(0, -3, 10, 5);
    this._ink("#3d3a45", 2.6);
    // poste doblado
    this._hose(0, -4, -4, -60, 18, -98, 5, "#4d4a58");
    ctx.save();
    ctx.translate(20, -98);
    ctx.rotate(0.35);
    if (on) {
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = "#ffe98a";
      ctx.beginPath();
      ctx.moveTo(-5, 12);
      ctx.lineTo(-30, 95);
      ctx.lineTo(34, 95);
      ctx.lineTo(5, 12);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(10, 0);
    ctx.lineTo(6, 10);
    ctx.lineTo(-6, 10);
    ctx.closePath();
    this._ink("#4d4a58", 2.6);
    this._ellipse(0, 11, 5, 3.5);
    this._ink(on ? "#fff3a8" : "#7a756a", 2);
    ctx.restore();
  }

  _deadtree(o, t) {
    const ctx = this.ctx;
    const flip = o.rot < 0.5 ? 1 : -1;
    ctx.scale(flip, 1);
    const sway = Math.sin(t * 1.6 + o.seed) * 3;
    const trunk = "#6e5a48";
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.quadraticCurveTo(-6, -30, -8 + sway * 0.3, -62);
    ctx.lineTo(4 + sway * 0.3, -64);
    ctx.quadraticCurveTo(6, -30, 13, 0);
    ctx.quadraticCurveTo(0, 5, -13, 0);
    ctx.closePath();
    this._ink(trunk, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(1, -70, 20, 80);
    this._hatch(0.3);
    ctx.restore();
    // ramas retorcidas
    this._hose(-4 + sway * 0.3, -50, -24, -60, -30 + sway, -82, 4.5, trunk);
    this._hose(sway * 0.3, -58, 16, -76, 28 + sway, -78, 4, trunk);
    this._hose(-2 + sway * 0.3, -62, -2, -84, 6 + sway, -96, 3.5, trunk);
    this._hose(-22 + sway, -70, -32, -70, -38 + sway, -64, 2.6, trunk);
    this._ellipse(-1, -30, 3.5, 5);
    ctx.fillStyle = INK;
    ctx.fill();
    if (o.color < 0.35) {
      // cuervo
      const bx = 28 + sway, by = -82;
      this._ellipse(bx, by - 5, 6, 5);
      this._ink("#2a2630", 2);
      this._ellipse(bx + 4, by - 11, 3.6, 3.4);
      this._ink("#2a2630", 2);
      ctx.fillStyle = "#f2c94c";
      ctx.beginPath();
      ctx.moveTo(bx + 7, by - 11);
      ctx.lineTo(bx + 12, by - 10);
      ctx.lineTo(bx + 7, by - 9);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      this._ellipse(bx + 4.6, by - 12, 1.1, 1.1);
      ctx.fill();
    }
  }

  _skullrock(o, b) {
    const ctx = this.ctx;
    const r = o.r;
    ctx.beginPath();
    ctx.moveTo(-r, -2);
    ctx.quadraticCurveTo(-r * 1.15, -r * 1.2, -r * 0.2, -r * 1.35);
    ctx.quadraticCurveTo(r * 0.9, -r * 1.4, r * 1.05, -r * 0.5);
    ctx.quadraticCurveTo(r * 1.1, 0, r * 0.6, 2);
    ctx.closePath();
    this._ink(b.rock[0], 3.2);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(r * 0.15, -r * 1.6, r, r * 1.7);
    this._hatch(0.3);
    ctx.restore();
    // cara de calavera tallada
    ctx.fillStyle = INK;
    this._ellipse(-r * 0.35, -r * 0.8, r * 0.2, r * 0.24);
    ctx.fill();
    this._ellipse(r * 0.25, -r * 0.8, r * 0.2, r * 0.24);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.05, -r * 0.58);
    ctx.lineTo(-r * 0.12, -r * 0.45);
    ctx.lineTo(r * 0.02, -r * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 0.3);
    ctx.lineTo(r * 0.35, -r * 0.3);
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(i * r * 0.14, -r * 0.38);
      ctx.lineTo(i * r * 0.14, -r * 0.22);
    }
    ctx.stroke();
    ctx.fillStyle = "#9bd94a";
    this._ellipse(-r * 0.6, -r * 1.15, r * 0.25, r * 0.1, -0.3);
    ctx.fill();
  }

  _girder(o) {
    const ctx = this.ctx;
    const r = o.r;
    const flip = o.rot < 0.5 ? 1 : -1;
    ctx.scale(flip, 1);
    const beam = (x0, y0, x1, y1, w, col) => {
      const a = Math.atan2(y1 - y0, x1 - x0);
      const len = Math.hypot(x1 - x0, y1 - y0);
      ctx.save();
      ctx.translate(x0, y0);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.rect(0, -w / 2, len, w);
      this._ink(col, 3);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(4, -w * 0.18);
      ctx.lineTo(len - 4, -w * 0.18);
      ctx.moveTo(4, w * 0.18);
      ctx.lineTo(len - 4, w * 0.18);
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      for (let x = 8; x < len - 4; x += 12) {
        ctx.moveTo(x + 1.4, 0);
        ctx.arc(x, 0, 1.4, 0, TAU);
      }
      ctx.fill();
      ctx.restore();
    };
    this._ellipse(0, -4, r * 0.95, r * 0.35);
    this._ink("#5e4a4a", 3);
    beam(-r * 0.7, -6, r * 0.2, -r * 2.1, 13, "#b5533c");
    beam(r * 0.6, -4, -r * 0.4, -r * 1.6, 12, "#8f4232");
    beam(-r * 0.9, -r * 0.6, r * 0.9, -r * 0.95, 11, "#c8693f");
  }

  // ---------------------------------------------------------- personajes
  /** Prepara el sistema local del personaje: pies en (0,0), arriba es -y, mira hacia +x. */
  _toonSetup(x, y, s, dir, o = {}) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    if (o.fall) {
      ctx.rotate(o.fallDir * o.fall * Math.PI * 0.47);
      ctx.translate(0, o.fall * 4 * s);
    }
    const sq = o.sq || 0;
    ctx.scale(dir * s * (1 - sq * 0.6), s * (1 + sq));
    if (o.lean) ctx.rotate(o.lean);
  }

  _drawPlayer(p, game, t) {
    const ctx = this.ctx;
    const moving = Math.hypot(p.vx, p.vy) > 25;
    const ph = p.walkPhase;
    const hop = moving ? Math.abs(Math.sin(ph)) * 3.5 : 0;
    const sq = moving ? Math.sin(ph * 2) * 0.05 : Math.sin(t * 3.2) * 0.025;
    const dir = Math.cos(p.aim) >= 0 ? 1 : -1;
    const blink = p.invuln > 0 && Math.floor(t * 18) % 2 === 0;
    if (blink) ctx.globalAlpha = 0.45;
    this._toonSetup(p.x, p.y - hop, PLAYER_S, dir, { sq, lean: moving ? 0.06 : 0 });
    this._toonBody({
      pal: PLAYER_PAL, kind: "player", ph, moving, t,
      aim: Math.atan2(Math.sin(p.aim), Math.cos(p.aim) * dir),
      recoil: p.recoil, muzzle: p.muzzle,
      reloading: p.reloadT > 0, fury: game.buffActive("fury"),
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /**
   * Zombis: se pre-dibujan como sprites por fotograma de animación (12 por ciclo, como los
   * dibujos animados "en dos") y se reutilizan; así caben muchos en pantalla sin perder fluidez.
   */
  _drawZombie(z) {
    const ctx = this.ctx;
    const s = z.r / ZS;
    const dir = Math.cos(z.angle) >= 0 ? 1 : -1;
    const run = z.type === "runner";
    const ph = z.phase;
    if (z.type === "boss") {
      // El jefe se dibuja en vectorial (es uno solo y muy grande)
      const busy = z.state !== "walk" && z.state !== "dash";
      const shake = busy ? Math.sin(this.t * 60) * 2 : 0;
      const sq = busy ? -0.06 : Math.sin(ph * 2) * 0.05;
      const bs = Math.min(s, 2.7); // tamaño visual contenido
      const flash = z.flash > 0 && Math.floor(this.t * 16) % 3 === 0;
      this._toonSetup(z.x + shake, z.y - Math.abs(Math.sin(ph)) * 4, bs, dir, { sq, lean: z.state === "dash" ? 0.2 : 0.05 });
      this._toonBody({ pal: flash ? FLASH_PAL : zombiePal(z), kind: "boss", ph, moving: z.state === "walk" || z.state === "dash", t: this.t });
      ctx.restore();
      return;
    }
    let hop = Math.abs(Math.sin(ph)) * (run ? 3 : 1.5) * s;
    let sq = Math.sin(ph * 2) * (z.type === "brute" ? 0.05 : 0.04);
    let flash = z.flash > 0;
    if (z.type === "bloater" && z.state === "fuse") {
      // se infla y parpadea antes de reventar
      const k = 1 - z.stateT / 0.7;
      sq = -0.15 * k;
      hop = 0;
      flash = flash || Math.floor(this.t * (8 + k * 16)) % 2 === 0;
      ctx.save();
      ctx.translate(z.x, z.y - z.r);
      ctx.scale(1 + k * 0.35, 1 + k * 0.35);
      ctx.translate(-z.x, -z.y + z.r);
    } else if (z.type === "spitter" && z.state === "spit") {
      sq = 0.12;
      hop = 0;
    } else if (z.type === "charger" && z.state === "aim") {
      sq = -0.08;
      hop = 0;
      flash = flash || Math.floor(this.t * 14) % 2 === 0;
    } else if (z.state === "stun") {
      hop = 0;
    }
    this._drawZombieSprite(z, s, dir, hop, sq, flash);
    if (z.type === "bloater" && z.state === "fuse") ctx.restore();
    if (z.state === "stun") {
      for (let i = 0; i < 3; i++) {
        const a = this.t * 5 + (i * TAU) / 3;
        this._burst(z.x + Math.cos(a) * 14, z.y - z.r * 3.6 + Math.sin(a) * 4, 2, 5, 5, a);
        this._ink("#ffd84a", 1.4);
      }
    }
  }

  _drawZombieSprite(z, s, dir, hop, sq, flash) {
    const ctx = this.ctx;
    const ph = z.phase;
    const frame = Math.floor((((ph % SPR_CYCLE) + SPR_CYCLE) % SPR_CYCLE) / SPR_CYCLE * SPR_FRAMES);
    const spr = this._zombieSprite(z, s, frame, flash);
    ctx.save();
    ctx.translate(z.x, z.y - hop);
    ctx.scale(dir * (1 - sq * 0.6), 1 + sq);
    ctx.drawImage(spr, SPR_BOX[0] * s, SPR_BOX[1] * s, SPR_BOX[2] * s, SPR_BOX[3] * s);
    ctx.restore();
  }

  _zombieSprite(z, s, frame, flash) {
    const key = `${z.type}|${z.big ? 1 : 0}|${Math.round(s * 20)}|${frame}|${flash ? 1 : 0}`;
    let c = this.sprites.get(key);
    if (c) return c;
    if (this.sprites.size > 400) this.sprites.clear();
    const sc = this.chunkScale * s;
    c = document.createElement("canvas");
    c.width = Math.ceil(SPR_BOX[2] * sc);
    c.height = Math.ceil(SPR_BOX[3] * sc);
    const g = c.getContext("2d");
    g.scale(sc, sc);
    g.translate(-SPR_BOX[0], -SPR_BOX[1]);
    g.lineJoin = "round";
    g.lineCap = "round";
    const main = this.ctx;
    this.ctx = g;
    const run = z.type === "runner";
    g.rotate(run ? 0.22 : z.type === "charger" ? 0.14 : z.type === "brute" || z.type === "bloater" ? 0.04 : 0.08);
    const ph = ((frame + 0.5) / SPR_FRAMES) * SPR_CYCLE;
    this._toonBody({ pal: flash ? FLASH_PAL : zombiePal(z), kind: z.type, ph, moving: true, t: 0, big: z.big });
    this.ctx = main;
    this.sprites.set(key, c);
    return c;
  }

  _corpseAlpha(c) {
    return c.keep ? 1 : c.t > 1.1 ? Math.max(0, 1 - (c.t - 1.1) / 0.6) : 1;
  }

  _drawCorpse(c, t) {
    const ctx = this.ctx;
    const k = Math.min(1, c.t / 0.32);
    const fall = 1 - (1 - k) * (1 - k) * (1 - k);
    const land = c.t > 0.32 && c.t < 0.55 ? Math.sin(((c.t - 0.32) / 0.23) * Math.PI) * 0.12 : 0;
    const a = this._corpseAlpha(c);
    const player = c.kind === "player";
    const s = player ? PLAYER_S : c.r / ZS;
    this._shadow(c.x + c.dir * c.r * 1.3 * fall, c.y + 1, c.r * 1.4, c.r * 0.5, a);
    ctx.globalAlpha = a;
    const dir = Math.cos(c.face) >= 0 ? 1 : -1;
    this._toonSetup(c.x, c.y, s, dir, { fall: fall * 0.98, fallDir: c.dir * dir, sq: -land });
    this._toonBody({
      pal: player ? PLAYER_PAL : zombiePal(c), kind: player ? "player" : c.type, ph: 0, moving: false,
      t, dead: true, big: c.big, aim: 0,
    });
    ctx.restore();
    // estrellitas de mareo sobre el jugador caído
    if (player && c.t > 0.5) {
      for (let i = 0; i < 3; i++) {
        const ang = t * 3 + (i * TAU) / 3;
        const sx = c.x + c.dir * 40 + Math.cos(ang) * 18;
        const sy = c.y - 14 + Math.sin(ang) * 6;
        this._burst(sx, sy, 2.5, 6, 5, t * 2);
        this._ink("#ffd84a", 1.6);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Cuerpo completo del personaje en coordenadas locales. */
  _toonBody(o) {
    const ctx = this.ctx;
    const P = o.pal;
    const kind = o.kind;
    // "brute" = cuerpo pesado (bruto, hinchado y jefe)
    const brute = kind === "brute" || kind === "bloater" || kind === "boss";
    const runner = kind === "runner";
    const player = kind === "player";
    const ph = o.ph;
    const stride = o.moving ? (runner ? 9 : brute ? 5 : player ? 7.5 : 4.5) : 0;
    const sw = Math.sin(ph);
    const hipY = brute ? -20 : -17;
    const legW = brute ? 6.5 : 4.6;
    const shoeR = brute ? 9 : 7.5;

    // ---------------- piernas de manguera y zapatones
    const leg = (side, back) => {
      const off = side * sw * stride;
      const lift = o.moving ? Math.max(0, -side * Math.cos(ph)) * (runner ? 6 : 3.5) : 0;
      const fx = off + (back ? -2 : 2);
      const fy = -4 - lift;
      const hx = back ? -3 : 3;
      this._hose(hx, hipY, hx + off * 0.2 + 4, (hipY + fy) / 2, fx, fy, legW);
      this._ellipse(fx + shoeR * 0.45, fy + 1, shoeR, shoeR * 0.58);
      this._ink(back ? shade(P.shoe) : P.shoe, 2.4);
      if (!back) {
        ctx.fillStyle = "rgba(255,255,255,0.5)";
        this._ellipse(fx + shoeR * 0.7, fy - 1.5, shoeR * 0.3, shoeR * 0.16);
        ctx.fill();
      }
    };
    leg(-1, true);

    // ---------------- brazo trasero (zombis)
    const shY = brute ? -36 : -31;
    const armSwing = o.dead ? 0 : Math.sin(ph * (runner ? 1 : 0.5) + 1) * (runner ? 7 : 2.5);
    const armW = brute ? 6 : 4.2;
    const gloveR = brute ? 7 : 4.6;
    const gloveCol = P === FLASH_PAL ? "#ffffff" : "#e9e2cf";
    if (!player) {
      if (runner && !o.dead) {
        this._hose(-2, shY, -10, shY + 8, -12 - armSwing, shY + 14, armW);
        this._glove(-12 - armSwing, shY + 14, gloveR, gloveCol, 0.4);
      } else {
        const hx = brute ? 22 : 20, hy = shY + (brute ? 8 : 3) + armSwing;
        this._hose(-1, shY + 1, hx * 0.5, shY + 6, hx - 3, hy - 2, armW);
        this._glove(hx - 3, hy - 2, gloveR, gloveCol, 0);
      }
    }

    leg(1, false);

    // ---------------- torso
    if (kind === "spitter") this._spitterSack(P);
    if (player) this._playerTorso(P, o.t);
    else if (kind === "bloater") this._bloaterTorso(P);
    else if (brute) this._bruteTorso(P);
    else this._zombieTorso(P, runner);
    if (kind === "boss") this._bossSpikes(P);

    // Si apunta hacia arriba, el arma va detrás de la cabeza
    const gunBehind = player && !o.dead && Math.sin(o.aim) < -0.45;
    if (gunBehind) this._gunArms(o);

    // ---------------- cabeza
    const headR = player ? 10.5 : brute ? 9 : runner ? 8.6 : 9.6;
    const headY = player ? -46 : brute ? -45 : -43;
    const headX = player ? 1 : brute ? 6 : 3;
    const tilt = o.dead ? 0.3 : !player ? Math.sin(ph * 0.5) * 0.14 + 0.12 : Math.sin(o.t * 3) * 0.03;
    ctx.save();
    ctx.translate(headX, headY);
    ctx.rotate(tilt);
    if (player) this._playerHead(P, headR, o);
    else {
      this._zombieHead(P, headR, o, brute, headX, headY);
      if (kind === "charger") this._bucketHelmet(headR);
      if (kind === "spitter") this._spitterCheeks(P, headR);
      if (kind === "boss") this._bossCrown(headR);
    }
    ctx.restore();

    // ---------------- brazos delanteros y arma
    if (player) {
      if (!gunBehind) this._gunArms(o);
    } else if (runner && !o.dead) {
      this._hose(2, shY, 10, shY + 6, 13 + armSwing, shY + 12, armW);
      this._glove(13 + armSwing, shY + 12, gloveR, gloveCol, -0.3);
    } else {
      const hx = brute ? 26 : 23, hy = shY + (brute ? 6 : 1) - armSwing;
      this._hose(3, shY + 1, hx * 0.55, shY + 9, hx, hy, armW);
      this._glove(hx, hy, gloveR * (brute ? 1.15 : 1), gloveCol, 0);
    }
  }

  /** Saco de ácido en la espalda del escupidor. */
  _spitterSack(P) {
    const ctx = this.ctx;
    this._ellipse(-9, -30, 9, 11, -0.3);
    this._ink("#9be33a", 2.6);
    ctx.fillStyle = "#d6ff8a";
    this._ellipse(-12, -34, 3, 2.4, -0.3);
    ctx.fill();
    ctx.fillStyle = INK;
    for (const [x, y] of [[-6, -26], [-10, -24]]) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, TAU);
      ctx.fill();
    }
    void P;
  }

  _spitterCheeks(P, R) {
    const ctx = this.ctx;
    // mejillas hinchadas y baba verde
    this._ellipse(R * 0.85, R * 0.35, R * 0.38, R * 0.32);
    this._ink(P.skin, 1.8);
    ctx.beginPath();
    ctx.moveTo(R * 0.55, R * 0.75);
    ctx.quadraticCurveTo(R * 0.6, R * 1.3, R * 0.45, R * 1.5);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = "#9be33a";
    ctx.stroke();
  }

  /** Cubo oxidado a modo de casco del embestidor. */
  _bucketHelmet(R) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(-R * 1.05, -R * 0.15);
    ctx.lineTo(-R * 0.8, -R * 1.35);
    ctx.lineTo(R * 0.85, -R * 1.35);
    ctx.lineTo(R * 1.1, -R * 0.15);
    ctx.closePath();
    this._ink("#9a9da6", 2.6);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-R * 0.95, -R * 0.55);
    ctx.lineTo(R * 1, -R * 0.55);
    ctx.stroke();
    ctx.fillStyle = "#b5603a";
    this._ellipse(-R * 0.3, -R * 0.95, R * 0.22, R * 0.14);
    ctx.fill();
  }

  /** Barriga enorme y llena de gas del hinchado. */
  _bloaterTorso(P) {
    const ctx = this.ctx;
    this._ellipse(2, -27, 19, 18);
    this._ink(P.shirt, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-18, -46, 12, 40);
    this._hatch(0.35);
    ctx.restore();
    // pústulas
    for (const [x, y, rr] of [[8, -34, 3.4], [12, -22, 2.6], [-3, -18, 2.2], [3, -40, 2]]) {
      this._ellipse(x, y, rr, rr);
      this._ink("#e7f08a", 1.6);
    }
    // ombligo cosido
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-2, -28);
    ctx.lineTo(6, -28);
    for (let i = 0; i < 3; i++) {
      ctx.moveTo(-1 + i * 3, -30);
      ctx.lineTo(-1 + i * 3, -26);
    }
    ctx.stroke();
  }

  _bossSpikes(P) {
    // pinchos de hueso en la espalda
    const ctx = this.ctx;
    for (const [x, y, a] of [[-12, -38, -2.4], [-15, -28, -2.8], [-13, -18, -3.1]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -3.5);
      ctx.lineTo(11, 0);
      ctx.lineTo(0, 3.5);
      ctx.closePath();
      this._ink("#efe6cf", 2);
      ctx.restore();
    }
    void P;
  }

  _bossCrown(R) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(-R * 0.8, -R * 0.9);
    ctx.lineTo(-R * 0.7, -R * 1.7);
    ctx.lineTo(-R * 0.3, -R * 1.15);
    ctx.lineTo(0, -R * 1.85);
    ctx.lineTo(R * 0.3, -R * 1.15);
    ctx.lineTo(R * 0.7, -R * 1.7);
    ctx.lineTo(R * 0.8, -R * 0.9);
    ctx.closePath();
    this._ink("#f2c94c", 2.2);
    ctx.fillStyle = "#e2483d";
    this._ellipse(0, -R * 1.1, R * 0.14, R * 0.14);
    ctx.fill();
  }

  _playerTorso(P, t) {
    const ctx = this.ctx;
    // chubasquero amarillo en forma de pera
    ctx.beginPath();
    ctx.moveTo(-11, -12);
    ctx.quadraticCurveTo(-14, -26, -7, -35);
    ctx.quadraticCurveTo(0, -39, 7, -35);
    ctx.quadraticCurveTo(14, -26, 11, -12);
    ctx.quadraticCurveTo(0, -9, -11, -12);
    ctx.closePath();
    this._ink(P.coat, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-16, -40, 10, 32);
    this._hatch(0.35);
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (const by of [-28, -22, -16]) {
      ctx.moveTo(5.4, by);
      ctx.arc(4, by, 1.4, 0, TAU);
    }
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6, -20);
    ctx.lineTo(-1, -20);
    ctx.stroke();
    // bufanda con la cola al viento
    const flap = Math.sin(t * 9) * 3;
    ctx.beginPath();
    ctx.moveTo(-3, -35);
    ctx.quadraticCurveTo(-12, -33 + flap, -19, -28 + flap * 1.4);
    ctx.lineTo(-17, -24 + flap * 1.4);
    ctx.quadraticCurveTo(-10, -29 + flap, -3, -31);
    ctx.closePath();
    this._ink(P.scarf, 2.2);
    this._ellipse(0, -35, 9, 3.6);
    this._ink(P.scarf, 2.4);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-4, -37);
    ctx.lineTo(-3, -33);
    ctx.moveTo(3, -37);
    ctx.lineTo(4, -33);
    ctx.stroke();
  }

  _bruteTorso(P) {
    const ctx = this.ctx;
    // barrigón con peto
    this._ellipse(2, -26, 17, 16);
    this._ink(P.shirt, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-16, -24, 36, 22);
    ctx.fillStyle = P.pants;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(-16, -44, 12, 44);
    this._hatch(0.35);
    ctx.restore();
    this._ellipse(2, -26, 17, 16);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = P.pants;
    ctx.beginPath();
    ctx.moveTo(-5, -24);
    ctx.lineTo(-7, -40);
    ctx.moveTo(9, -24);
    ctx.lineTo(11, -39);
    ctx.stroke();
    ctx.fillStyle = "#f2c94c";
    ctx.beginPath();
    ctx.arc(-5, -24, 2, 0, TAU);
    ctx.moveTo(11, -24);
    ctx.arc(9, -24, 2, 0, TAU);
    ctx.fill();
    // cicatriz cosida
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(6, -34);
    ctx.lineTo(13, -30);
    for (let i = 0; i < 3; i++) {
      ctx.moveTo(7 + i * 2.5, -35 + i * 1.6);
      ctx.lineTo(9 + i * 2.5, -31.5 + i * 1.6);
    }
    ctx.stroke();
  }

  _zombieTorso(P, runner) {
    const ctx = this.ctx;
    const w = runner ? 8 : 9.5;
    // camisa rota con dobladillo en zigzag
    ctx.beginPath();
    ctx.moveTo(-w, -14);
    ctx.quadraticCurveTo(-w - 2, -27, -6, -34);
    ctx.quadraticCurveTo(0, -37, 6, -34);
    ctx.quadraticCurveTo(w + 2, -27, w, -14);
    for (let i = 0; i <= 4; i++) {
      const x = w - ((i + 0.5) / 4.5) * w * 2;
      ctx.lineTo(x, i % 2 ? -14 : -10);
    }
    ctx.closePath();
    this._ink(P.shirt, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-14, -40, 8, 32);
    this._hatch(0.35);
    ctx.restore();
    ctx.fillStyle = P.skin;
    this._ellipse(3, -22, 2.6, 2);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK;
    ctx.stroke();
    if (runner) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-6, -27);
      ctx.lineTo(6, -27);
      ctx.stroke();
    }
  }

  _playerHead(P, R, o) {
    const ctx = this.ctx;
    this._ellipse(0, 0, R, R * 0.98);
    this._ink(P.skin, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-R - 2, -R - 2, R * 0.7, R * 2 + 4);
    this._hatch(0.3);
    ctx.restore();
    // gorro naranja con borde y pompón
    ctx.beginPath();
    ctx.moveTo(-R - 1, -2);
    ctx.quadraticCurveTo(-R, -R * 1.45, 1, -R * 1.35);
    ctx.quadraticCurveTo(R + 1, -R * 1.3, R + 1, -2);
    ctx.closePath();
    this._ink(P.hat, 3);
    ctx.beginPath();
    ctx.moveTo(-R - 2, -4.5);
    ctx.quadraticCurveTo(0, -1, R + 2, -4.5);
    ctx.lineTo(R + 2, 0.5);
    ctx.quadraticCurveTo(0, 4, -R - 2, 0.5);
    ctx.closePath();
    this._ink(P.hatDark, 2.4);
    this._ellipse(-4 + Math.sin(o.t * 6) * 1.5, -R * 1.45, 4, 4);
    this._ink("#fff1d6", 2.2);
    // ojos de tarta
    if (o.dead) {
      this._xEye(3, 4, 2.4);
      this._xEye(8.5, 4, 2.4);
    } else {
      this._pieEye(3.5, 4.2, 2.2, 3.4, 0.3);
      this._pieEye(8.8, 4, 2.2, 3.4, 0.3);
    }
    // nariz, mejilla y boca
    this._ellipse(11.5, 7.6, 2.4, 1.9);
    this._ink("#e98c6a", 1.6);
    ctx.fillStyle = "rgba(240,110,90,0.35)";
    this._ellipse(-1, 8.5, 2.6, 1.6);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (o.dead) {
      ctx.moveTo(4, 11);
      ctx.quadraticCurveTo(7, 9, 10, 11);
    } else {
      ctx.moveTo(3.5, 9.6);
      ctx.quadraticCurveTo(7, 12.6, 10, 10.2);
    }
    ctx.stroke();
  }

  _zombieHead(P, R, o, brute, headX, headY) {
    const ctx = this.ctx;
    // cuello
    ctx.lineCap = "round";
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(-headX * 0.5, -headY - (brute ? 38 : 34));
    ctx.lineTo(0, R * 0.6);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = P.skin;
    ctx.stroke();
    // cabeza ovalada, más ancha abajo
    ctx.beginPath();
    ctx.moveTo(-R, -2);
    ctx.quadraticCurveTo(-R, -R * 1.15, 0, -R * 1.1);
    ctx.quadraticCurveTo(R * 1.05, -R * 1.1, R, 0);
    ctx.quadraticCurveTo(R, R * 1.05, 0, R);
    ctx.quadraticCurveTo(-R * 1.05, R, -R, -2);
    ctx.closePath();
    this._ink(P.skin, 3);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(-R - 2, -R - 2, R * 0.7, R * 2 + 4);
    this._hatch(0.3);
    ctx.restore();
    // pelos sueltos y puntos de sutura
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-2, -R * 1.05);
    ctx.quadraticCurveTo(-4, -R * 1.6, 1, -R * 1.7);
    ctx.moveTo(2, -R * 1.08);
    ctx.quadraticCurveTo(5, -R * 1.5, 7, -R * 1.35);
    ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-R * 0.7, -R * 0.55);
    ctx.lineTo(R * 0.1, -R * 0.8);
    for (let i = 0; i < 3; i++) {
      const sx = -R * 0.55 + i * R * 0.26;
      const sy = -R * 0.6 - i * R * 0.08;
      ctx.moveTo(sx, sy - 2);
      ctx.lineTo(sx + 0.6, sy + 2);
    }
    ctx.stroke();
    // ojos caídos
    const ex1 = R * 0.2, ex2 = R * 0.72, ey = -R * 0.15;
    if (o.dead) {
      this._xEye(ex1, ey, 2.2);
      this._xEye(ex2, ey, 2.2);
    } else {
      for (const [ex, er] of [[ex1, 3], [ex2, 2.5]]) {
        this._ellipse(ex, ey, er, er * 1.15);
        this._ink(P.eye, 1.6);
        ctx.fillStyle = INK;
        this._ellipse(ex + er * 0.3, ey + er * 0.35, er * 0.42, er * 0.42);
        ctx.fill();
        // párpado pesado
        ctx.beginPath();
        ctx.ellipse(ex, ey, er + 0.4, er * 1.15 + 0.4, 0, Math.PI * 1.05, Math.PI * 1.95);
        ctx.closePath();
        ctx.fillStyle = P.skin === "#ffffff" ? "#ffffff" : shade(P.skin);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    // boca con dientes
    const my = R * 0.5;
    ctx.beginPath();
    ctx.moveTo(-R * 0.05, my);
    ctx.quadraticCurveTo(R * 0.45, my + (brute ? 4 : 2.5), R * 0.95, my - 1);
    ctx.lineTo(R * 0.85, my + 3);
    ctx.quadraticCurveTo(R * 0.4, my + 6, 0, my + 2);
    ctx.closePath();
    this._ink(INK, 1);
    ctx.fillStyle = "#fff6d8";
    ctx.beginPath();
    ctx.rect(R * 0.25, my, 2.2, 2.6);
    ctx.rect(R * 0.6, my + 0.4, 2, 2.2);
    ctx.fill();
    // oreja
    this._ellipse(-R * 0.55, 0, 2.4, 3.2);
    this._ink(P.skin, 1.8);
  }

  /** Brazos del jugador sujetando el rifle de chatarra hacia el objetivo. */
  _gunArms(o) {
    const ctx = this.ctx;
    const a = o.dead ? 0.5 : o.aim;
    const gx = 2, gy = -27;
    const rc = o.recoil || 0;
    const ca = Math.cos(a), sa = Math.sin(a);
    const at = (d) => [gx + ca * (d - rc), gy + sa * (d - rc) * 0.85];
    const [h1x, h1y] = at(4);
    const [h2x, h2y] = at(15);
    this._hose(-3, -31, -4 + (h1x + 3) * 0.3, (h1y - 31) / 2 + 6, h1x, h1y, 4.2);
    ctx.save();
    ctx.translate(gx, gy);
    ctx.scale(1, 0.85);
    ctx.rotate(a);
    ctx.translate(-rc, 0);
    // culata
    ctx.beginPath();
    ctx.moveTo(-9, -3);
    ctx.lineTo(4, -4);
    ctx.lineTo(4, 3);
    ctx.lineTo(-10, 5);
    ctx.closePath();
    this._ink("#8a5a34", 2.4);
    // cañón
    ctx.beginPath();
    ctx.rect(3, -4, 26, 6);
    this._ink(o.fury ? "#9b62e0" : "#7d8794", 2.4);
    ctx.beginPath();
    ctx.rect(27, -5, 5, 8);
    this._ink("#5a6270", 2.2);
    // cinta adhesiva
    ctx.beginPath();
    ctx.rect(12, -4.5, 4, 7);
    this._ink("#d9cfb2", 1.6);
    if (o.muzzle > 0) {
      this._burst(38, -1, 5, 13, 6, o.t * 30);
      this._ink("#ffe066", 2);
      this._burst(38, -1, 2.5, 6, 6, o.t * 30 + 0.3);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }
    ctx.restore();
    this._hose(4, -31, (h2x + 4) * 0.5, -22, h2x, h2y, 4.2);
    this._glove(h1x, h1y, 4.4, GLOVE, a);
    this._glove(h2x, h2y, 4.6, GLOVE, a);
    if (o.reloading) {
      // gotita de sudor
      ctx.beginPath();
      ctx.moveTo(-10, -60);
      ctx.quadraticCurveTo(-14, -54, -10, -52);
      ctx.quadraticCurveTo(-6, -54, -10, -60);
      this._ink("#8fd3ff", 1.4);
    }
  }

  /** Anillos de los refrescos activos alrededor del jugador. */
  _drawBuffAura(game, p, t) {
    const ctx = this.ctx;
    const b = game.buffs || {};
    let i = 0;
    const ring = (col) => {
      const k = i++;
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 7]);
      ctx.lineDashOffset = -t * 40 * (k % 2 ? -1 : 1);
      this._ellipse(p.x, p.y, 26 + k * 6, 11 + k * 3);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    };
    if (b.ammo > 0) ring("#e2483d");
    if (b.fury > 0) ring("#8e4fd6");
    if (b.heal > 0) ring("#3fb86b");
    if (b.speed > 0) {
      ring("#f39a2b");
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 30) {
        // líneas de velocidad
        const nx = -p.vx / sp, ny = -p.vy / sp;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let k = -1; k <= 1; k++) {
          const ox = -ny * k * 10, oy = nx * k * 8;
          const off = ((t * 9 + k + 2) % 1) * 6;
          ctx.moveTo(p.x + nx * (22 + off) + ox, p.y - 24 + ny * (22 + off) + oy);
          ctx.lineTo(p.x + nx * (40 + off) + ox, p.y - 24 + ny * (40 + off) + oy);
        }
        ctx.stroke();
      }
    }
    if (b.heal > 0) {
      const ph = (t * 1.3) % 1;
      ctx.globalAlpha = 1 - ph;
      const px = p.x + 18, py = p.y - 64 - ph * 18;
      ctx.beginPath();
      ctx.rect(px - 2.5, py - 7, 5, 14);
      ctx.rect(px - 7, py - 2.5, 14, 5);
      this._ink("#3fb86b", 1.6);
      ctx.globalAlpha = 1;
    }
  }

  // ----------------------------------------------- peligros y extras
  _drawPuddles(puddles, t) {
    const ctx = this.ctx;
    for (const pd of puddles) {
      const grow = Math.min(1, pd.t / 0.2);
      const fade = Math.min(1, (pd.life - pd.t) / 0.6);
      const r = pd.r * grow;
      ctx.globalAlpha = fade;
      if (pd.kind === "acid") {
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * TAU;
          const w = 1 + Math.sin(i * 2.3 + pd.x) * 0.12 + Math.sin(t * 3 + i) * 0.03;
          const x = pd.x + Math.cos(a) * r * w, y = pd.y + Math.sin(a) * r * 0.62 * w;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.closePath();
        this._ink("#7fd63a", 2.6);
        ctx.fillStyle = "#c9ff7a";
        this._ellipse(pd.x - r * 0.25, pd.y - r * 0.15, r * 0.3, r * 0.12);
        ctx.fill();
        const ph = (t * 1.5 + pd.x * 0.01) % 1;
        this._ellipse(pd.x + r * 0.3, pd.y + r * 0.05, 3 + ph * 4, (3 + ph * 4) * 0.8);
        this._ink("#c9ff7a", 1.4);
      } else {
        // fuego del molotov
        ctx.globalAlpha = fade * 0.35;
        ctx.fillStyle = "#ff8a2a";
        this._ellipse(pd.x, pd.y, r * 1.1, r * 0.66);
        ctx.fill();
        ctx.globalAlpha = fade;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + pd.x;
          const fx = pd.x + Math.cos(a) * r * 0.55, fy = pd.y + Math.sin(a) * r * 0.33;
          const h = (14 + Math.sin(t * 16 + i * 2) * 6) * grow;
          ctx.beginPath();
          ctx.moveTo(fx - 7, fy);
          ctx.quadraticCurveTo(fx - 6, fy - h * 0.6, fx, fy - h);
          ctx.quadraticCurveTo(fx + 6, fy - h * 0.6, fx + 7, fy);
          ctx.closePath();
          this._ink(i % 2 ? "#ffc93d" : "#f2602a", 2);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Avisos en el suelo: dónde caerá el ácido, las bombas o el golpe del jefe, y hacia dónde embisten. */
  _drawTelegraphs(game, t) {
    const ctx = this.ctx;
    for (const h of game.hazards) {
      if (h.kind === "molotov") continue;
      const k = Math.min(1, h.t / h.dur);
      const col = h.kind === "glob" ? "#7fd63a" : h.kind === "slam" ? "#c97a3a" : "#e2483d";
      const ry = h.r * 0.62;
      ctx.globalAlpha = 0.18 + k * 0.12;
      ctx.fillStyle = col;
      this._ellipse(h.x, h.y, h.r, ry);
      ctx.fill();
      ctx.globalAlpha = 0.45;
      this._ellipse(h.x, h.y, h.r * k, ry * k);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -t * 30;
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      this._ellipse(h.x, h.y, h.r, ry);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }
    // Trayectoria de las embestidas
    for (const z of game.zombies) {
      const aiming = (z.type === "charger" && z.state === "aim") || (z.type === "boss" && z.state === "charge");
      if (!aiming) continue;
      const len = z.type === "boss" ? 430 : 330;
      ctx.save();
      ctx.translate(z.x, z.y);
      ctx.rotate(z.dashA);
      ctx.globalAlpha = 0.25 + Math.abs(Math.sin(t * 12)) * 0.2;
      ctx.fillStyle = "#e2483d";
      ctx.beginPath();
      ctx.moveTo(0, -z.r);
      ctx.lineTo(len - 30, -z.r);
      ctx.lineTo(len - 30, -z.r - 12);
      ctx.lineTo(len, 0);
      ctx.lineTo(len - 30, z.r + 12);
      ctx.lineTo(len - 30, z.r);
      ctx.lineTo(0, z.r);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.setLineDash([12, 8]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  /** Lo que va por el aire: bolas de ácido, molotovs y bombas. */
  _drawProjectiles(hazards, t) {
    const ctx = this.ctx;
    for (const h of hazards) {
      const k = Math.min(1, h.t / h.dur);
      if (h.kind === "glob" || h.kind === "molotov") {
        const x = h.sx + (h.x - h.sx) * k;
        const y = h.sy + (h.y - h.sy) * k - Math.sin(k * Math.PI) * 130 - 20 * (1 - k);
        if (h.kind === "glob") {
          this._ellipse(x, y, 8, 7);
          this._ink("#9be33a", 2.4);
          ctx.fillStyle = "#e6ffb0";
          this._ellipse(x - 2.5, y - 2.5, 2.4, 2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(t * 14);
          ctx.beginPath();
          ctx.rect(-4, -9, 8, 13);
          this._ink("#6fa86a", 2);
          ctx.beginPath();
          ctx.rect(-2, -14, 4, 5);
          this._ink("#efe6cf", 1.6);
          this._burst(0, -16, 2, 5, 5, t * 20);
          this._ink("#ffc93d", 1.4);
          ctx.restore();
        }
      } else if (h.kind === "shell") {
        // bomba de dibujo animado cayendo
        const y = h.y - (1 - k) * 420;
        if (k < 0.15) continue;
        ctx.save();
        ctx.translate(h.x, y - 14);
        ctx.beginPath();
        ctx.moveTo(-5, -14);
        ctx.lineTo(-10, -26);
        ctx.lineTo(10, -26);
        ctx.lineTo(5, -14);
        ctx.closePath();
        this._ink("#5a6270", 2.2);
        this._ellipse(0, 0, 10, 15);
        this._ink("#3d4250", 2.6);
        ctx.fillStyle = "#ffffff";
        this._ellipse(-4, -5, 2.4, 4);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _drawRings(rings) {
    const ctx = this.ctx;
    for (const rg of rings) {
      const k = rg.t / rg.life;
      const r = rg.r * (0.3 + 0.7 * Math.sqrt(k));
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = 9 * (1 - k) + 2;
      ctx.strokeStyle = INK;
      this._ellipse(rg.x, rg.y, r, r * 0.62);
      ctx.stroke();
      ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.strokeStyle = rg.color;
      ctx.stroke();
      if (rg.pow && k < 0.8) {
        const pop = 0.7 + Math.min(1, k * 5) * 0.5;
        ctx.save();
        ctx.translate(rg.x, rg.y - 40);
        ctx.scale(pop, pop);
        this._burst(0, 0, 22, 38, 12, rg.x);
        this._ink("#ffd84a", 3);
        ctx.font = `900 18px ${FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 4;
        ctx.strokeText("¡BUM!", 0, 1);
        ctx.fillStyle = "#e2483d";
        ctx.fillText("¡BUM!", 0, 1);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }

  _drawSaws(p, t) {
    const ctx = this.ctx;
    for (let i = 0; i < p.saws; i++) {
      const a = t * 3.4 + (i / p.saws) * TAU;
      const x = p.x + Math.cos(a) * SAW_R, y = p.y + Math.sin(a) * SAW_R * 0.75 - 16;
      this._shadow(x, p.y + Math.sin(a) * SAW_R * 0.75 + 4, 11, 4, 0.7);
      this._burst(x, y, 9, 13, 10, t * 18);
      this._ink("#c7ccd6", 2.2);
      this._ellipse(x, y, 3.5, 3.5);
      this._ink("#e2483d", 1.6);
    }
  }

  _drawCrate(c, t) {
    const ctx = this.ctx;
    if (c.life < 4 && Math.floor(c.t * 8) % 2 === 0) return; // parpadea antes de desaparecer
    const bob = Math.abs(Math.sin(t * 4)) * 4;
    this._shadow(c.x, c.y + 2, 22, 8);
    // haz de luz para encontrarla
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = "#ffe98a";
    ctx.beginPath();
    ctx.moveTo(c.x - 16, c.y - 10);
    ctx.lineTo(c.x - 8, c.y - 150);
    ctx.lineTo(c.x + 8, c.y - 150);
    ctx.lineTo(c.x + 16, c.y - 10);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(c.x, c.y - bob);
    ctx.beginPath();
    ctx.rect(-18, -32, 36, 30);
    this._ink("#c8893f", 3);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -32);
    ctx.lineTo(18, -2);
    ctx.moveTo(18, -32);
    ctx.lineTo(-18, -2);
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(-8, -24, 16, 14);
    this._ink("#fff4dc", 2);
    ctx.fillStyle = "#e2483d";
    ctx.fillRect(-2, -22, 4, 10);
    ctx.fillRect(-6, -18.5, 12, 3);
    ctx.restore();
  }

  /** Filtro de luz según la hora del día (transición suave entre fases). */
  _drawLighting(game, camX, camY, t) {
    const ctx = this.ctx;
    const { W, H, zoom } = this;
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const target = daytimeForWave(game.wave);
    const w = this.lightW;
    for (let i = 0; i < 4; i++) {
      const goal = i === target ? 1 : 0;
      w[i] += (goal - w[i]) * Math.min(1, dt * 0.8);
    }
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    // amanecer: pálido y rosado
    if (w[0] > 0.01) {
      ctx.globalAlpha = w[0] * 0.32;
      ctx.fillStyle = "#f2d9e4";
      ctx.fillRect(0, 0, W, H);
    }
    // tarde: naranja cálido
    if (w[2] > 0.01) {
      ctx.globalAlpha = w[2] * 0.5;
      ctx.fillStyle = "#ffae6a";
      ctx.fillRect(0, 0, W, H);
    }
    // noche: morado azulado con un halo de luz alrededor del jugador
    if (w[3] > 0.01) {
      const p = game.player;
      const px = (p.x - camX) * zoom + W / 2;
      const py = (p.y - 18 - camY) * zoom + H / 2;
      const g = ctx.createRadialGradient(px, py, 70 * zoom, px, py, 360 * zoom);
      g.addColorStop(0, "#fff4dc");
      g.addColorStop(0.45, "#a99ad0");
      g.addColorStop(1, "#4a3d8a");
      ctx.globalAlpha = w[3] * 0.85;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    if (w[0] > 0.01) {
      // un velo claro encima para el tono "lavado" del amanecer
      ctx.globalAlpha = w[0] * 0.08;
      ctx.fillStyle = "#fff8ee";
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }

  _drawFog(game, camX, camY) {
    const ctx = this.ctx;
    const { W, H, zoom } = this;
    const p = game.player;
    const cx = (p.x - camX) * zoom + W / 2, cy = (p.y - 20 - camY) * zoom + H / 2;
    const g = ctx.createRadialGradient(cx, cy, 150 * zoom, cx, cy, 380 * zoom);
    g.addColorStop(0, "rgba(70,90,40,0)");
    g.addColorStop(0.6, "rgba(60,78,36,0.7)");
    g.addColorStop(1, "rgba(45,58,28,0.94)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  _drawBossBar(boss) {
    if (!boss || boss.dead) return;
    const ctx = this.ctx;
    const w = Math.min(this.W * 0.62, 460), h = 16;
    const x = (this.W - w) / 2, y = this.W < 600 ? 140 : 78;
    ctx.save();
    ctx.font = `900 15px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.lineJoin = "round";
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.strokeText(boss.name, this.W / 2, y - 4);
    ctx.fillStyle = "#ffd84a";
    ctx.fillText(boss.name, this.W / 2, y - 4);
    ctx.fillStyle = INK;
    ctx.fillRect(x + 3, y + 3, w, h);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    this._ink(PAPER, 3);
    ctx.fillStyle = "#e2483d";
    ctx.fillRect(x + 2, y + 2, (w - 4) * Math.max(0, boss.hp / boss.maxHp), h - 4);
    ctx.restore();
  }

  _drawEventChip(game) {
    const ev = game.event && EVENTS[game.event];
    if (!ev) return;
    const ctx = this.ctx;
    const y = (this.W < 600 ? 140 : 78) + (game.boss ? 34 : 0);
    ctx.save();
    ctx.font = `900 13px ${FONT}`;
    const w = ctx.measureText(ev.name).width + 24;
    const x = this.W / 2 - w / 2;
    ctx.fillStyle = INK;
    ctx.fillRect(x + 3, y + 3, w, 24);
    ctx.beginPath();
    ctx.rect(x, y, w, 24);
    this._ink(ev.color, 2.5);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.strokeText(ev.name, this.W / 2, y + 12.5);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(ev.name, this.W / 2, y + 12.5);
    ctx.restore();
  }

  _drawOffscreenCrates(game, camX, camY) {
    const ctx = this.ctx;
    const { W, H, zoom } = this;
    for (const c of game.crates) {
      const sx = (c.x - camX) * zoom + W / 2;
      const sy = (c.y - camY) * zoom + H / 2;
      if (sx > 0 && sx < W && sy > 0 && sy < H) continue;
      const a = Math.atan2(sy - H / 2, sx - W / 2);
      const m = 40;
      ctx.save();
      ctx.translate(clamp(sx, m, W - m), clamp(sy, m + 60, H - m));
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-8, -12);
      ctx.lineTo(-8, 12);
      ctx.closePath();
      this._ink("#ffd84a", 3);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------- efectos
  _drawAmmo(p) {
    const ctx = this.ctx;
    if (p.reloadT > 0) {
      const k = 1 - p.reloadT / p.reloadTime;
      this._ellipse(p.x, p.y, 25, 11);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = "#f2602a";
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 25, 11, 0, -Math.PI / 2, -Math.PI / 2 + k * TAU);
      ctx.stroke();
      return;
    }
    const w = 34, h = 5;
    const frac = p.ammo / p.magSize;
    ctx.beginPath();
    ctx.rect(p.x - w / 2, p.y + 10, w, h);
    this._ink(PAPER, 2.4);
    ctx.fillStyle = frac <= 0.2 ? "#e2483d" : "#f4c430";
    ctx.fillRect(p.x - w / 2 + 1, p.y + 11, (w - 2) * frac, h - 2);
  }

  _drawRange(game) {
    const p = game.player;
    if (!p.alive) return;
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(30,26,29,0.16)";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([3, 12]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.range, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** Cristales: gemas de dibujo animado que flotan y destellan. */
  _drawOrbs(orbs, v) {
    const ctx = this.ctx;
    for (const o of orbs) {
      if (!this._visible(o, v, 30)) continue;
      if (!o.magnet && o.life < 3 && Math.floor(o.t * 8) % 2 === 0) continue; // a punto de desaparecer
      const bob = Math.sin(o.t * 4) * 3;
      const r = o.r * 1.25;
      this._shadow(o.x, o.y + 2, r * 0.8, r * 0.3, 0.7);
      const y = o.y - 10 - bob;
      const big = o.value >= 5;
      ctx.beginPath();
      ctx.moveTo(o.x, y - r * 1.25);
      ctx.lineTo(o.x + r * 0.85, y - r * 0.2);
      ctx.lineTo(o.x, y + r);
      ctx.lineTo(o.x - r * 0.85, y - r * 0.2);
      ctx.closePath();
      this._ink(big ? "#ff6fb3" : "#3fd6c0", 2.2);
      ctx.fillStyle = big ? "#ffc2df" : "#c9fff3";
      ctx.beginPath();
      ctx.moveTo(o.x, y - r * 1.25);
      ctx.lineTo(o.x - r * 0.85, y - r * 0.2);
      ctx.lineTo(o.x - r * 0.1, y - r * 0.2);
      ctx.closePath();
      ctx.fill();
      if ((o.t * 1.7) % 3 < 0.35) {
        this._burst(o.x + r * 0.6, y - r * 0.9, 1.2, 5, 4, 0);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
    }
  }

  _drawBullets(bullets) {
    const ctx = this.ctx;
    for (const b of bullets) {
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const nx = b.vx / sp, ny = b.vy / sp;
      const len = b.fury ? 18 : 14;
      const y = b.y - BULLET_Z;
      // líneas de velocidad
      ctx.strokeStyle = "rgba(30,26,29,0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x - nx * len * 1.2 - ny * 4, y - ny * len * 1.2 + nx * 4);
      ctx.lineTo(b.x - nx * len * 2.6 - ny * 4, y - ny * len * 2.6 + nx * 4);
      ctx.moveTo(b.x - nx * len * 1.2 + ny * 4, y - ny * len * 1.2 - nx * 4);
      ctx.lineTo(b.x - nx * len * 2.2 + ny * 4, y - ny * len * 2.2 - nx * 4);
      ctx.stroke();
      ctx.save();
      ctx.translate(b.x, y);
      ctx.rotate(Math.atan2(ny, nx));
      ctx.beginPath();
      ctx.moveTo(-len, -3.5);
      ctx.lineTo(0, -3.5);
      ctx.quadraticCurveTo(6, 0, 0, 3.5);
      ctx.lineTo(-len, 3.5);
      ctx.closePath();
      this._ink(b.fury ? "#b77cff" : b.crit ? "#ffe066" : "#f7a531", 2.2);
      ctx.restore();
    }
  }

  _drawParticles(parts, v) {
    const ctx = this.ctx;
    for (const pt of parts) {
      if (!this._visible(pt, v, 40)) continue;
      const k = pt.life / pt.maxLife;
      const size = pt.shrink ? pt.size * (0.35 + 0.65 * k) : pt.size;
      const y = pt.y - (pt.z || 0);
      if (pt.puff) {
        // nubecita de humo de cómic: tres bolas con contorno que crecen y se desvanecen
        const r = pt.size * (1 + (1 - k) * 1.5);
        ctx.globalAlpha = Math.min(1, k * 1.6) * 0.9;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = pt.rot + (i * TAU) / 3;
          const bx = pt.x + Math.cos(a) * r * 0.55, by = y + Math.sin(a) * r * 0.45;
          ctx.moveTo(bx + r * 0.7, by);
          ctx.arc(bx, by, r * 0.7, 0, TAU);
        }
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = pt.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        continue;
      }
      if (pt.glow) {
        if (pt.size > 9) {
          // destello de muerte: estallido de cómic
          const r = pt.size * (1.6 - k * 0.6);
          this._burst(pt.x, y - 18, r * 0.55, r, 9, pt.rot);
          ctx.globalAlpha = Math.min(1, k * 2.5);
          this._ink("#fff1a8", 2.6);
          ctx.globalAlpha = 1;
        } else {
          this._burst(pt.x, y, size * 0.45, size * 1.4, 4, pt.rot);
          this._ink(pt.color, 1.4);
        }
        continue;
      }
      // salpicadura con contorno de tinta
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(pt.x, y, size + 1.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, y, size, 0, TAU);
      ctx.fill();
    }
  }

  /** Onomatopeyas de cómic al abatir zombis grandes (y algunos pequeños). */
  _drawPows(corpses, v) {
    const ctx = this.ctx;
    for (const c of corpses) {
      if (c.kind !== "zombie" || c.t > 0.55 || !this._visible(c, v, 60)) continue;
      const h = hash2(Math.round(c.x), Math.round(c.y), 3);
      if (!(c.type === "brute" || h < 0.28)) continue;
      const word = POW_WORDS[Math.floor(h * 97) % POW_WORDS.length];
      const k = c.t / 0.55;
      const pop = k < 0.2 ? 0.6 + k * 3 : 1.2 - (k - 0.2) * 0.25;
      const big = c.type === "brute" ? 1.4 : 1;
      ctx.save();
      ctx.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      ctx.translate(c.x + (h - 0.5) * 30, c.y - 58 * big);
      ctx.rotate((h - 0.5) * 0.5);
      ctx.scale(pop * big, pop * big);
      this._burst(0, 0, 17, 29, 11, h * 3);
      this._ink(h < 0.14 ? "#ffd84a" : "#ff8a3d", 3);
      ctx.font = `900 15px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.strokeText(word, 0, 1);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(word, 0, 1);
      ctx.restore();
    }
  }

  _drawTarget(game) {
    const p = game.player;
    const z = p.target;
    if (!z || z.dead || !p.alive || game.state !== "playing") return;
    const ctx = this.ctx;
    const t = game.clock;
    const s = Math.min(z.r / ZS, 2.7);
    const R = 14 * s + 9 + Math.sin(t * 9) * 2;
    ctx.save();
    ctx.translate(z.x, z.y - 26 * s);
    ctx.rotate(t * 1.6);
    ctx.lineCap = "round";
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? "#e2483d" : INK;
      ctx.lineWidth = pass ? 3 : 6.5;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0.25, Math.PI / 2 - 0.25);
      ctx.moveTo(Math.cos(Math.PI + 0.25) * R, Math.sin(Math.PI + 0.25) * R);
      ctx.arc(0, 0, R, Math.PI + 0.25, Math.PI * 1.5 - 0.25);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.moveTo(Math.cos(a) * (R - 5), Math.sin(a) * (R - 5));
        ctx.lineTo(Math.cos(a) * (R + 6), Math.sin(a) * (R + 6));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTexts(texts) {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const t of texts) {
      const k = t.life / t.maxLife;
      const pop = k > 0.85 ? 1 + (k - 0.85) * 3 : 1;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = `900 ${Math.round(t.size * pop)}px ${FONT}`;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.strokeText(t.text, t.x + 1.5, t.y - 32);
      ctx.strokeText(t.text, t.x, t.y - 34);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y - 34);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ pantalla
  /** Partículas de ambiente: ceniza, esporas o ascuas según la zona. */
  _drawAmbient(b, camX, camY, t) {
    const ctx = this.ctx;
    const { W, H } = this;
    const kind = b.ambient;
    const sc = Math.min(this.zoom * 1.2, 1.4);
    for (let i = 0; i < 42; i++) {
      const h1 = hash2(i, 1, 9), h2 = hash2(i, 2, 9), h3 = hash2(i, 3, 9);
      const depth = 0.4 + h3 * 0.8; // paralaje
      let x = h1 * (W + 80) - camX * depth * 0.6;
      let y = h2 * (H + 80) - camY * depth * 0.6;
      if (kind === "ash") {
        x += Math.sin(t * 0.8 + i) * 30 + t * 18;
        y += t * (22 + h3 * 30);
      } else if (kind === "spores") {
        x += Math.sin(t * 0.6 + i * 2) * 40;
        y -= t * (14 + h3 * 16);
      } else {
        x += Math.sin(t * 2 + i) * 16;
        y -= t * (50 + h3 * 70);
      }
      x = ((x % (W + 80)) + W + 80) % (W + 80) - 40;
      y = ((y % (H + 80)) + H + 80) % (H + 80) - 40;
      const r = (1.5 + h3 * 2.6) * sc;
      if (kind === "ash") {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * (1 + h1) + i);
        ctx.fillStyle = h1 < 0.5 ? "rgba(90,82,78,0.75)" : "rgba(220,214,204,0.8)";
        ctx.fillRect(-r, -r * 0.6, r * 2, r * 1.2);
        ctx.restore();
      } else if (kind === "spores") {
        ctx.fillStyle = "rgba(196,255,110,0.18)";
        ctx.beginPath();
        ctx.arc(x, y, r * 2.6, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#d6ff8a";
        ctx.beginPath();
        ctx.arc(x, y, r * 0.9, 0, TAU);
        ctx.fill();
      } else {
        const fl = 0.6 + Math.sin(t * 12 + i) * 0.4;
        ctx.fillStyle = `rgba(255,${(150 + h1 * 80) | 0},60,${fl.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.9, 0, TAU);
        ctx.fill();
      }
    }
  }

  /** Grano, parpadeo y rayas de película antigua. */
  _drawFilm(t, grain = true) {
    const ctx = this.ctx;
    const { W, H } = this;
    // El grano es una capa extra a pantalla completa: en móvil se omite (apenas se nota y calienta)
    if (grain) this._drawGrain(W, H);
    this._drawFlicker(t, W, H);
  }

  _drawGrain(W, H) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(-Math.floor(Math.random() * 192), -Math.floor(Math.random() * 192));
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = this.grain;
    ctx.fillRect(0, 0, W + 192, H + 192);
    ctx.restore();
  }

  _drawFlicker(t, W, H) {
    const ctx = this.ctx;
    const fl = Math.sin(t * 31) * Math.sin(t * 17.3);
    if (fl > 0.6) {
      ctx.fillStyle = `rgba(255,240,210,${((fl - 0.6) * 0.08).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    // raya de película ocasional y breve
    const sc = Math.floor(t * 6);
    if (hash2(sc, 0, 77) < 0.12) {
      const x = hash2(sc, 1, 77) * W + Math.sin(t * 60) * 4;
      const y0 = hash2(sc, 2, 77) * H * 0.6;
      ctx.strokeStyle = "rgba(40,30,25,0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x + 3, y0 + H * 0.4);
      ctx.stroke();
    }
  }

  _drawDamageOverlay(game) {
    const ctx = this.ctx;
    const p = game.player;
    let a = game.hurtFlash * 0.5;
    if (game.state !== "menu" && p.alive && p.hp / p.maxHp < 0.35) {
      a = Math.max(a, (0.22 + Math.sin(game.clock * 6) * 0.1) * (1 - p.hp / p.maxHp / 0.35));
    }
    if (game.state === "dying" || game.state === "over") a = Math.max(a, 0.4);
    if (a <= 0.01) return;
    ctx.globalAlpha = clamp(a, 0, 1);
    const g = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.25, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) / 2);
    g.addColorStop(0, "rgba(200,30,40,0)");
    g.addColorStop(1, "rgba(200,30,40,0.85)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.globalAlpha = 1;
  }

  /** Cierre de iris (como al final de los dibujos antiguos) al cambiar de zona. */
  _drawIris(game, camX, camY) {
    const a = game.fadeAlpha || 0;
    if (a <= 0.001) return;
    const ctx = this.ctx;
    const { W, H, zoom } = this;
    const p = game.player;
    const cx = (p.x - camX) * zoom + W / 2;
    const cy = (p.y - 30 - camY) * zoom + H / 2;
    const r = Math.max(0, (1 - a) * Math.hypot(W, H));
    ctx.fillStyle = "#120d0c";
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (r > 0.5) ctx.arc(cx, cy, r, 0, TAU, true);
    ctx.fill("evenodd");
    if (r > 0.5) {
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.stroke();
    }
  }

  _drawJoystick() {
    const ctx = this.ctx;
    const j = this.input.joy;
    const rest = this.input.restPosition(this.W, this.H);
    const bx = j.active ? j.baseX : rest.x;
    const by = j.active ? j.baseY : rest.y;
    const kx = j.active ? j.knobX : rest.x;
    const ky = j.active ? j.knobY : rest.y;
    const base = j.active ? 1 : 0.75;
    ctx.globalAlpha = base;
    // base de papel con sombra sólida
    ctx.fillStyle = "rgba(30,26,29,0.45)";
    ctx.beginPath();
    ctx.arc(bx + 4, by + 5, j.radius, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = base * 0.8;
    ctx.beginPath();
    ctx.arc(bx, by, j.radius, 0, TAU);
    this._ink(PAPER, 3.5);
    ctx.globalAlpha = base;
    ctx.fillStyle = INK;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const ax = bx + Math.cos(a) * (j.radius - 13);
      const ay = by + Math.sin(a) * (j.radius - 13);
      ctx.beginPath();
      ctx.moveTo(ax + Math.cos(a) * 7, ay + Math.sin(a) * 7);
      ctx.lineTo(ax + Math.cos(a + 2.2) * 6, ay + Math.sin(a + 2.2) * 6);
      ctx.lineTo(ax + Math.cos(a - 2.2) * 6, ay + Math.sin(a - 2.2) * 6);
      ctx.closePath();
      ctx.fill();
    }
    // pomo: bola roja brillante
    ctx.fillStyle = "rgba(30,26,29,0.5)";
    ctx.beginPath();
    ctx.arc(kx + 3, ky + 4, 28, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(kx, ky, 28, 0, TAU);
    this._ink("#e2483d", 3.5);
    ctx.fillStyle = "#ffffff";
    this._ellipse(kx - 9, ky - 10, 7, 4.5, -0.6);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  _drawBanner(b) {
    if (b.t <= 0) return;
    const ctx = this.ctx;
    const elapsed = b.max - b.t;
    const a = Math.min(1, elapsed * 4, b.t * 2.5);
    const scale = 1 + Math.max(0, 0.25 - elapsed) * 1.4;
    const size = clamp(this.W * 0.085, 28, 60) * scale;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(this.W / 2, this.H * 0.27);
    ctx.rotate(-0.03 + Math.sin(elapsed * 10) * 0.02 * Math.max(0, 1 - elapsed));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.font = `900 ${Math.round(size)}px ${FONT}`;
    const tw = ctx.measureText(b.text).width;
    if (tw > this.W * 0.92) {
      const f = (this.W * 0.92) / tw;
      ctx.scale(f, f);
    }
    // sombra sólida desplazada + contorno grueso
    ctx.lineWidth = 10;
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.strokeText(b.text, 4, 5);
    ctx.fillText(b.text, 4, 5);
    ctx.strokeText(b.text, 0, 0);
    ctx.fillStyle = "#ffd84a";
    ctx.fillText(b.text, 0, 0);
    if (b.sub) {
      const ss = Math.round(size * 0.34);
      ctx.font = `900 ${ss}px ${FONT}`;
      const sw = ctx.measureText(b.sub).width + ss * 1.4;
      const top = size * 0.52;
      ctx.fillStyle = INK;
      ctx.fillRect(-sw / 2 + 4, top + 4, sw, ss * 1.6);
      ctx.beginPath();
      ctx.rect(-sw / 2, top, sw, ss * 1.6);
      this._ink(PAPER, 3);
      ctx.fillStyle = INK;
      ctx.fillText(b.sub, 0, top + ss * 0.82);
    }
    ctx.restore();
  }

  /** Flechas en el borde que señalan brutos gigantes fuera de cámara. */
  _drawOffscreenBrutes(game, camX, camY) {
    if (game.state !== "playing") return;
    const ctx = this.ctx;
    const { W, H, zoom } = this;
    for (const z of game.zombies) {
      if (!z.big) continue;
      const sx = (z.x - camX) * zoom + W / 2;
      const sy = (z.y - camY) * zoom + H / 2;
      if (sx > 0 && sx < W && sy > 0 && sy < H) continue;
      const a = Math.atan2(sy - H / 2, sx - W / 2);
      const m = 34;
      const pulse = 1 + Math.sin(game.clock * 8) * 0.12;
      ctx.save();
      ctx.translate(clamp(sx, m, W - m), clamp(sy, m + 50, H - m));
      ctx.rotate(a);
      ctx.scale(pulse, pulse);
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.lineTo(-8, -13);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-8, 13);
      ctx.closePath();
      this._ink("#e2483d", 3);
      ctx.restore();
    }
  }
}
