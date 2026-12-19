// Renderizado low-poly en Canvas 2D con vista 3/4 (suelo visto desde arriba, volúmenes extruidos).
// Estilo: facetas planas, paleta pastel (piedra clara, rocas salmón, agua turquesa) y sombras suaves.
import { TAU, clamp, hash2 } from "./utils.js";

// ---------------------------------------------------------------- proyección
const K = 0.12; // desplazamiento horizontal por unidad de altura
const VIEW_RAW = [-K, 1, 1]; // dirección hacia el observador
const LIGHT = norm3([-0.55, -0.45, 0.7]); // luz desde arriba a la izquierda
const TILE = 128;
const PLAYER_S = 1.25; // escala visual del jugador
const ZS = 12.5; // radio de colisión -> escala visual de zombis
const BULLET_Z = 23 * PLAYER_S; // altura de vuelo de las balas

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const VIEW = norm3(VIEW_RAW);
const proj = (p) => [p[0] + K * p[2], p[1] - p[2]];

// -------------------------------------------------------------------- color
const hexCache = new Map();
function hex(c) {
  let v = hexCache.get(c);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    hexCache.set(c, v);
  }
  return v;
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (a) => `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})`;
const shadeCache = new Map();
/** f > 0 aclara hacia blanco, f < 0 oscurece. */
function shade(c, f) {
  const key = c + f;
  let v = shadeCache.get(key);
  if (!v) {
    v = rgb(f >= 0 ? mix(hex(c), [255, 255, 255], f) : mix(hex(c), [20, 24, 34], -f));
    shadeCache.set(key, v);
  }
  return v;
}

export const PAL = {
  ground: ["#f0dfc9", "#ecdac3", "#f2e3cf", "#eedcc6"],
  walk: "#dccdb6",
  walkInset: "#d2c2aa",
  stone: ["#f6f6f0", "#8f9c98"],
  rock: ["#ffd6bd", "#c25f4f"],
  sphere: ["#b9f5ec", "#2e9f97"],
  water: ["#47d6c9", "#3bcabe", "#55dfd2", "#33bdb2"],
  waterDeep: "#1f8e8b",
  bank: "#d6c9b3",
  shadow: "rgba(45,70,85,0.17)",
  ink: "#2c3140",
};

// ---------------------------------------------------- caras 3D -> gráficos
/**
 * Convierte caras 3D en polígonos 2D sombreados (con eliminación de caras traseras
 * y orden por profundidad). Se calcula una vez por objeto y se cachea.
 */
function facesToGfx(faces, center, colors, seed = 0) {
  const L = hex(colors[0]), D = hex(colors[1]);
  const out = [];
  faces.forEach((f, idx) => {
    const a = f[0], b = f[1], c = f[2];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = norm3([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    const fc = [0, 0, 0];
    for (const p of f) { fc[0] += p[0] / f.length; fc[1] += p[1] / f.length; fc[2] += p[2] / f.length; }
    if (dot3(n, [fc[0] - center[0], fc[1] - center[1], fc[2] - center[2]]) < 0) n = [-n[0], -n[1], -n[2]];
    if (dot3(n, VIEW) <= 0.01) return;
    let br = 0.32 + 0.68 * (0.5 * dot3(n, LIGHT) + 0.5);
    br += (hash2(idx, seed, 7) - 0.5) * 0.07;
    const path = new Path2D();
    f.forEach((p, i) => {
      const s = proj(p);
      if (i) path.lineTo(s[0], s[1]);
      else path.moveTo(s[0], s[1]);
    });
    path.closePath();
    out.push({ path, fill: rgb(mix(D, L, clamp(br, 0, 1))), depth: dot3(fc, VIEW_RAW) });
  });
  out.sort((p, q) => p.depth - q.depth);
  return out;
}

function boxFaces(x0, y0, x1, y1, z0, z1) {
  const b = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]];
  const t = b.map((p) => [p[0], p[1], z1]);
  return [
    [t[0], t[1], t[2], t[3]],
    [b[0], b[1], t[1], t[0]],
    [b[3], b[2], t[2], t[3]],
    [b[0], b[3], t[3], t[0]],
    [b[1], b[2], t[2], t[1]],
  ];
}

function prismFaces(cx, cy, r, n, z0, z1, rot = 0) {
  const ring = (z) => Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * TAU;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
  });
  const b = ring(z0), t = ring(z1);
  const faces = [t];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([b[i], b[j], t[j], t[i]]);
  }
  return faces;
}

function sphereFaces(cx, cy, cz, r, seg = 8) {
  const lats = [-Math.PI / 2, -Math.PI / 5, Math.PI / 5, Math.PI / 2];
  const pt = (lat, lon) => [cx + Math.cos(lat) * Math.cos(lon) * r, cy + Math.cos(lat) * Math.sin(lon) * r, cz + Math.sin(lat) * r];
  const faces = [];
  for (let l = 0; l < lats.length - 1; l++) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU + l * 0.4, a1 = ((i + 1) / seg) * TAU + l * 0.4;
      const p00 = pt(lats[l], a0), p01 = pt(lats[l], a1), p10 = pt(lats[l + 1], a0), p11 = pt(lats[l + 1], a1);
      if (l === 0) faces.push([p00, p11, p10]);
      else if (l === lats.length - 2) faces.push([p00, p01, p10]);
      else { faces.push([p00, p01, p11]); faces.push([p00, p11, p10]); }
    }
  }
  return faces;
}

// ------------------------------------------------------- paletas personajes
function humanPalette(skin, top, pants, hair, eye) {
  return {
    skinL: shade(skin, 0.08), skinD: shade(skin, -0.16),
    topL: shade(top, 0.1), topD: shade(top, -0.18), topM: shade(top, -0.06),
    topHi: shade(top, 0.26), topDD: shade(top, -0.3),
    pantsL: pants, pantsD: shade(pants, -0.22),
    hairL: hair, hairD: shade(hair, -0.25),
    eye, foot: shade(pants, -0.45),
  };
}
const FLASH = humanPalette("#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff");
const PLAYER_PAL = humanPalette("#f3c9a4", "#f2b632", "#3f4a63", "#4a3a35", "#2c3140");
const ZOMBIE_PAL = {};
function zombiePal(z) {
  let p = ZOMBIE_PAL[z.type];
  if (!p) {
    const d = z.def;
    const eye = z.type === "runner" ? "#ff4a3d" : z.type === "brute" ? "#ffb347" : "#f4ff8a";
    const hair = z.type === "walker" ? "#7d6a5c" : z.type === "runner" ? "#5b5670" : shade(d.skin, -0.1);
    p = ZOMBIE_PAL[z.type] = humanPalette(d.skin, d.shirt, d.body, hair, eye);
  }
  return p;
}

// ===================================================================
export class Renderer {
  constructor(canvas, input) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.input = input;
    this.props = [];
    this.sortList = [];
    this._buildGrain();
    this._buildCloud();
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.zoom = clamp(Math.min(this.W, this.H) / 620, 0.72, 1.2);
    this._buildVignette();
  }

  viewSize() {
    return { w: this.W / this.zoom, h: this.H / this.zoom };
  }

  _buildVignette() {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(this.W / 2));
    c.height = Math.max(1, Math.round(this.H / 2));
    const g = c.getContext("2d");
    const r = Math.hypot(c.width, c.height) / 2;
    // Luz cálida desde arriba a la izquierda
    const sun = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
    sun.addColorStop(0, "rgba(255,236,200,0.30)");
    sun.addColorStop(0.5, "rgba(255,236,200,0.08)");
    sun.addColorStop(1, "rgba(255,236,200,0)");
    g.fillStyle = sun;
    g.fillRect(0, 0, c.width, c.height);
    // Sombra fría hacia abajo a la derecha
    const cool = g.createRadialGradient(c.width, c.height, 0, c.width, c.height, r * 0.9);
    cool.addColorStop(0, "rgba(30,90,110,0.10)");
    cool.addColorStop(1, "rgba(30,90,110,0)");
    g.fillStyle = cool;
    g.fillRect(0, 0, c.width, c.height);
    const grad = g.createRadialGradient(c.width / 2, c.height / 2, r * 0.5, c.width / 2, c.height / 2, r);
    grad.addColorStop(0, "rgba(30,60,70,0)");
    grad.addColorStop(1, "rgba(40,60,70,0.2)");
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    this.vignette = c;
  }

  /** Textura de grano para el suelo (rompe lo plano de las superficies). */
  _buildGrain() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * 256, y = Math.random() * 256, r = 20 + Math.random() * 50;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() < 0.5;
      gr.addColorStop(0, dark ? "rgba(150,110,80,0.05)" : "rgba(255,255,255,0.1)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      // repetir en los bordes para que el patrón encaje sin costuras
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
        g.save();
        g.translate(ox, oy);
        g.fillRect(x - r, y - r, r * 2, r * 2);
        g.restore();
      }
    }
    for (let i = 0; i < 2600; i++) {
      const light = Math.random() < 0.45;
      g.fillStyle = light ? `rgba(255,255,255,${0.14 + Math.random() * 0.2})` : `rgba(150,110,80,${0.04 + Math.random() * 0.07})`;
      const s = Math.random() < 0.85 ? 1 : 2;
      g.fillRect(Math.random() * 256, Math.random() * 256, s, s);
    }
    this.grain = this.ctx.createPattern(c, "repeat");
  }

  /** Sprite de sombra de nube (manchas suaves superpuestas). */
  _buildCloud() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const blobs = [[128, 128, 90], [80, 140, 60], [176, 120, 70], [130, 90, 60], [110, 170, 55], [170, 160, 50]];
    for (const [x, y, r] of blobs) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(40,100,120,0.5)");
      gr.addColorStop(0.6, "rgba(40,100,120,0.25)");
      gr.addColorStop(1, "rgba(40,100,120,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
    }
    this.cloud = c;
  }

  /** Sombras de nubes que cruzan el escenario con el viento. */
  _drawClouds(v, t) {
    const ctx = this.ctx;
    const C = 950, sx = t * 24, sy = t * 9;
    const cx0 = Math.floor((v.x0 - sx - 700) / C), cx1 = Math.floor((v.x1 - sx + 700) / C);
    const cy0 = Math.floor((v.y0 - sy - 700) / C), cy1 = Math.floor((v.y1 - sy + 700) / C);
    ctx.globalAlpha = 0.07;
    for (let j = cy0; j <= cy1; j++) {
      for (let i = cx0; i <= cx1; i++) {
        if (hash2(i, j, 501) > 0.55) continue;
        const size = 650 + hash2(i, j, 502) * 500;
        const x = i * C + C / 2 + (hash2(i, j, 503) - 0.5) * 400 + sx;
        const y = j * C + C / 2 + (hash2(i, j, 504) - 0.5) * 400 + sy;
        ctx.drawImage(this.cloud, x - size / 2, y - size * 0.35, size, size * 0.7);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Motas de polvo flotando en el aire. */
  _drawMotes(v, t) {
    const ctx = this.ctx;
    const w = v.x1 - v.x0, h = v.y1 - v.y0;
    for (let i = 0; i < 34; i++) {
      const spd = 6 + hash2(i, 1, 600) * 14;
      const x = v.x0 + this._mod(hash2(i, 2, 600) * w + t * spd + Math.sin(t * 0.8 + i) * 12, w);
      const y = v.y0 + this._mod(hash2(i, 3, 600) * h - t * spd * 0.5, h);
      const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.7));
      const s = 1.5 + hash2(i, 4, 600) * 2.2;
      ctx.fillStyle = `rgba(255,252,240,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.7, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s * 0.7, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // ===================================================================
  render(game) {
    const { ctx, dpr, W, H, zoom } = this;
    const camX = game.cam.x + game.shakeX;
    const camY = game.cam.y + game.shakeY - 18; // centrar un poco por encima de los pies
    const vw = W / zoom, vh = H / zoom;
    const view = { x0: camX - vw / 2, y0: camY - vh / 2, x1: camX + vw / 2, y1: camY + vh / 2 };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PAL.ground[0];
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    ctx.lineJoin = "round";

    // ---- Capa de suelo
    this.clock = game.clock;
    this._drawGround(view, game.clock);
    ctx.fillStyle = this.grain;
    ctx.fillRect(view.x0 - 20, view.y0 - 20, vw + 40, vh + 80);
    const props = this.props;
    props.length = 0;
    game.world.inRect(view.x0, view.y0, view.x1, view.y1, props);
    for (const o of props) if (o.type === "pool") this._drawPool(o, game.clock);
    this._drawDecals(game.decals, view);
    for (const o of props) if (o.tall) this._drawPropShadow(o);

    const playing = game.state !== "menu";
    if (playing) {
      this._drawRange(game);
      this._drawOrbs(game.orbs, view);
      for (const z of game.zombies) if (this._visible(z, view, 80)) this._drawShadow(z.x, z.y, z.r * 1.15);
      if (game.player.alive) this._drawShadow(game.player.x, game.player.y, game.player.r * 1.2);
      for (const c of game.corpses) if (this._visible(c, view, 80)) this._drawShadow(c.x + c.dir * c.r * 1.2 * Math.min(1, c.t * 3), c.y, c.r * 1.3, this._corpseAlpha(c));
    }

    // ---- Objetos con volumen, ordenados por profundidad
    const list = this.sortList;
    list.length = 0;
    for (const o of props) if (o.tall) list.push({ k: o.y, t: 0, o });
    if (playing) {
      for (const z of game.zombies) if (this._visible(z, view, 120)) list.push({ k: z.y, t: 1, o: z });
      if (game.player.alive) list.push({ k: game.player.y, t: 2, o: game.player });
      for (const c of game.corpses) if (this._visible(c, view, 120)) list.push({ k: c.y - 2, t: 3, o: c });
    }
    list.sort((a, b) => a.k - b.k);
    for (const it of list) {
      if (it.t === 0) this._drawProp(it.o);
      else if (it.t === 1) this._drawZombie(it.o, game.clock);
      else if (it.t === 2) this._drawPlayer(it.o, game.clock);
      else this._drawCorpse(it.o);
    }
    this._drawClouds(view, game.clock);

    if (playing) {
      if (game.player.alive) this._drawAmmo(game.player);
      this._drawBullets(game.bullets);
      this._drawParticles(game.particles, view);
      this._drawTarget(game);
      this._drawTexts(game.texts);
    }
    this._drawMotes(view, game.clock);
    ctx.restore();

    // ---- Pantalla
    ctx.drawImage(this.vignette, 0, 0, W, H);
    this._drawDamageOverlay(game);
    if (game.state === "playing" && this.input.isTouch) this._drawJoystick();
    if (game.state === "playing") this._drawBanner(game.banner);
    this._drawOffscreenBrutes(game, camX, camY);
  }

  _visible(e, v, pad) {
    return e.x > v.x0 - pad && e.x < v.x1 + pad && e.y > v.y0 - pad && e.y < v.y1 + pad * 1.6;
  }

  // ------------------------------------------------------------- suelo
  _mod(a, n) {
    return ((a % n) + n) % n;
  }

  _drawGround(v) {
    const ctx = this.ctx;
    const tx0 = Math.floor(v.x0 / TILE) - 1, tx1 = Math.floor(v.x1 / TILE) + 1;
    const ty0 = Math.floor(v.y0 / TILE) - 1, ty1 = Math.floor(v.y1 / TILE) + 2;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const x = tx * TILE, y = ty * TILE;
        const walk = this._mod(ty, 12) === 0 || this._mod(tx, 14) === 0;
        if (walk) this._drawWalkTile(x, y, tx, ty);
        else this._drawFloorTile(x, y, tx, ty);
      }
    }
  }

  /** Baldosa de suelo partida en triángulos de tonos distintos (suelo low-poly). */
  _drawFloorTile(x, y, tx, ty) {
    const ctx = this.ctx;
    const c0 = PAL.ground[Math.floor(hash2(tx, ty, 3) * 4)];
    const flip = hash2(tx, ty, 4) < 0.5;
    const T = TILE + 0.8;
    ctx.fillStyle = c0;
    ctx.fillRect(x, y, T, T);
    ctx.fillStyle = shade(c0, hash2(tx, ty, 5) < 0.5 ? -0.02 : 0.025);
    ctx.beginPath();
    if (flip) { ctx.moveTo(x, y); ctx.lineTo(x + T, y); ctx.lineTo(x, y + T); }
    else { ctx.moveTo(x + T, y); ctx.lineTo(x + T, y + T); ctx.lineTo(x, y); }
    ctx.closePath();
    ctx.fill();

    const h = hash2(tx, ty, 1);
    if (h < 0.05) {
      // Relieve de anillos concéntricos grabado en la piedra
      const cx = x + TILE / 2, cy = y + TILE / 2;
      ctx.strokeStyle = "rgba(140,125,105,0.16)";
      ctx.lineWidth = 2;
      for (let r = 10; r <= 34; r += 8) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
      }
    } else if (h < 0.4) {
      // Guijarros salmón
      const n = 1 + Math.floor(hash2(tx, ty, 9) * 3);
      for (let i = 0; i < n; i++) {
        const px = x + 15 + hash2(tx, ty, 10 + i) * (TILE - 30);
        const py = y + 15 + hash2(tx, ty, 20 + i) * (TILE - 30);
        const s = 4 + hash2(tx, ty, 30 + i) * 5;
        ctx.fillStyle = PAL.shadow;
        ctx.beginPath();
        ctx.ellipse(px + 2, py + 2, s, s * 0.6, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#f2b49c";
        ctx.beginPath();
        ctx.moveTo(px - s, py);
        ctx.lineTo(px - s * 0.2, py - s * 0.9);
        ctx.lineTo(px + s, py - s * 0.2);
        ctx.lineTo(px + s * 0.4, py + s * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#d98a74";
        ctx.beginPath();
        ctx.moveTo(px + s, py - s * 0.2);
        ctx.lineTo(px + s * 0.4, py + s * 0.5);
        ctx.lineTo(px - s * 0.2, py + s * 0.2);
        ctx.closePath();
        ctx.fill();
      }
    } else if (h < 0.55) {
      // Matas de hierba turquesa
      const px = x + 20 + hash2(tx, ty, 40) * (TILE - 40);
      const py = y + 20 + hash2(tx, ty, 41) * (TILE - 40);
      for (let i = 0; i < 5; i++) {
        const ox = (i - 2) * 4;
        const hgt = 8 + ((i * 7) % 5) * 1.6;
        ctx.fillStyle = i % 2 ? "#5bbfa4" : "#7fd3b8";
        ctx.beginPath();
        ctx.moveTo(px + ox - 2.5, py);
        ctx.lineTo(px + ox + 2.5, py);
        ctx.lineTo(px + ox + (i - 2) * 1.2 + Math.sin(this.clock * 2.2 + px * 0.05 + i) * 2.2, py - hgt);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  /** Pasarela de losas oscuras con biselado. */
  _drawWalkTile(x, y) {
    const ctx = this.ctx;
    ctx.fillStyle = PAL.walk;
    ctx.fillRect(x, y, TILE + 0.8, TILE + 0.8);
    const m = 6, s = TILE / 2;
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        const sx = x + i * s + m, sy = y + j * s + m, w = s - m * 2;
        ctx.fillStyle = PAL.walkInset;
        ctx.fillRect(sx, sy, w, w);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(sx, sy, w, 2);
        ctx.fillRect(sx, sy, 2, w);
        ctx.fillStyle = "rgba(60,70,80,0.18)";
        ctx.fillRect(sx, sy + w - 2, w, 2);
        ctx.fillRect(sx + w - 2, sy, 2, w);
      }
    }
  }

  _drawDecals(decals, v) {
    const ctx = this.ctx;
    for (const d of decals) {
      if (!this._visible(d, v, 60)) continue;
      ctx.globalAlpha = d.alpha;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      d.blobs.forEach(([bx, by, r], i) => {
        const a = i * 2.1;
        const cx = d.x + bx, cy = d.y + by * 0.75;
        ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.75);
        ctx.lineTo(cx + Math.cos(a + 2.1) * r, cy + Math.sin(a + 2.1) * r * 0.75);
        ctx.lineTo(cx + Math.cos(a + 4.2) * r, cy + Math.sin(a + 4.2) * r * 0.75);
        ctx.closePath();
      });
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // --------------------------------------------------------- estanques
  _buildPool(o) {
    const n = 11;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + hash2(o.seed, i, 1) * 0.3;
      const r = o.size * (0.82 + hash2(o.seed, i, 2) * 0.3);
      pts.push([o.x + Math.cos(a) * r, o.y + Math.sin(a) * r * 0.78]);
    }
    const path = (scale, dy = 0) => {
      const p = new Path2D();
      pts.forEach(([x, y], i) => {
        const px = o.x + (x - o.x) * scale, py = o.y + (y - o.y) * scale + dy;
        if (i) p.lineTo(px, py);
        else p.moveTo(px, py);
      });
      p.closePath();
      return p;
    };
    const tris = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const m = [(pts[i][0] + pts[j][0]) / 2, (pts[i][1] + pts[j][1]) / 2];
      const inner = [o.x + (m[0] - o.x) * 0.45, o.y + (m[1] - o.y) * 0.45 + 6];
      tris.push({ p: [pts[i], pts[j], inner], c: PAL.water[i % 4] });
      tris.push({ p: [pts[i], inner, [o.x, o.y + 6]], c: PAL.water[(i + 2) % 4] });
    }
    const streaks = [];
    for (let i = 0; i < 4; i++) {
      const sx = o.x + (hash2(o.seed, i, 5) - 0.5) * o.size * 1.0;
      const sy = o.y + (hash2(o.seed, i, 6) - 0.5) * o.size * 0.7;
      const l = 12 + hash2(o.seed, i, 7) * 20;
      streaks.push([sx, sy, l]);
    }
    const spray = [];
    for (let i = 0; i < 26; i++) {
      const k = Math.floor(hash2(o.seed, i, 8) * n);
      const t = hash2(o.seed, i, 9);
      const a = pts[k], b = pts[(k + 1) % n];
      spray.push([a[0] + (b[0] - a[0]) * t + (hash2(o.seed, i, 10) - 0.5) * 10, a[1] + (b[1] - a[1]) * t + (hash2(o.seed, i, 11) - 0.5) * 8, 1 + hash2(o.seed, i, 12) * 2]);
    }
    o._gfx = { bank: path(1.1), water: path(1), tris, streaks, spray };
  }

  _drawPool(o, t) {
    if (!o._gfx) this._buildPool(o);
    const ctx = this.ctx;
    const g = o._gfx;
    ctx.fillStyle = PAL.bank;
    ctx.fill(g.bank);
    ctx.fillStyle = PAL.waterDeep;
    ctx.fill(g.water);
    ctx.save();
    ctx.clip(g.water);
    for (const tr of g.tris) {
      ctx.fillStyle = tr.c;
      ctx.beginPath();
      ctx.moveTo(tr.p[0][0], tr.p[0][1] + 7);
      ctx.lineTo(tr.p[1][0], tr.p[1][1] + 7);
      ctx.lineTo(tr.p[2][0], tr.p[2][1]);
      ctx.closePath();
      ctx.fill();
    }
    // Reflejos blancos facetados que se desplazan lentamente
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    for (const [sx, sy, l] of g.streaks) {
      const ox = Math.sin(t * 0.7 + sx) * 6;
      ctx.beginPath();
      ctx.moveTo(sx + ox - l, sy);
      ctx.lineTo(sx + ox + l, sy - 2);
      ctx.lineTo(sx + ox + l * 0.2, sy + 3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 3;
    ctx.stroke(g.water);
    // Ondas que se expanden
    ctx.save();
    ctx.clip(g.water);
    for (let k = 0; k < 2; k++) {
      const ph = (t * 0.35 + k * 0.5 + (o.seed % 100) / 100) % 1;
      const rx = o.x + Math.cos(o.seed + k * 2) * o.size * 0.3;
      const ry = o.y + Math.sin(o.seed + k * 2) * o.size * 0.2;
      ctx.strokeStyle = `rgba(255,255,255,${(0.5 * (1 - ph)).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(rx, ry, 6 + ph * 40, (6 + ph * 40) * 0.55, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    for (const [x, y, r] of g.spray) ctx.fillRect(x, y, r, r);
  }

  // ------------------------------------------------------------ objetos
  _buildProp(o) {
    const parts = [];
    const rnd = (i) => hash2(o.seed, i, 99);
    if (o.type === "rock") {
      const n = 7 + Math.floor(rnd(0) * 3);
      const R = o.size, H = o.height, rot = rnd(1) * TAU;
      const base = [], mid = [], top = [];
      for (let i = 0; i < n; i++) {
        const a = rot + (i / n) * TAU + (rnd(10 + i) - 0.5) * 0.45;
        const rb = R * (0.85 + rnd(20 + i) * 0.3);
        base.push([o.x + Math.cos(a) * rb, o.y + Math.sin(a) * rb * 0.8, 0]);
        const rm = rb * (0.75 + rnd(30 + i) * 0.15);
        mid.push([o.x + Math.cos(a + 0.18) * rm, o.y + Math.sin(a + 0.18) * rm * 0.8, H * (0.42 + rnd(40 + i) * 0.22)]);
        const rt = rb * (0.32 + rnd(50 + i) * 0.2);
        top.push([o.x + Math.cos(a + 0.34) * rt, o.y + Math.sin(a + 0.34) * rt * 0.8, H * (0.82 + rnd(60 + i) * 0.14)]);
      }
      const apex = [o.x + (rnd(2) - 0.5) * R * 0.3, o.y + (rnd(3) - 0.5) * R * 0.2, H];
      const faces = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        faces.push([base[i], base[j], mid[j]], [base[i], mid[j], mid[i]]);
        faces.push([mid[i], mid[j], top[j]], [mid[i], top[j], top[i]]);
        faces.push([top[i], top[j], apex]);
      }
      parts.push(...facesToGfx(faces, [o.x, o.y, H * 0.4], PAL.rock, o.seed));
    } else if (o.type === "block") {
      const x0 = o.x - o.w / 2, x1 = o.x + o.w / 2, y0 = o.y - o.d / 2, y1 = o.y + o.d / 2;
      const H = o.height;
      parts.push(...facesToGfx(boxFaces(x0, y0, x1, y1, 0, H), [o.x, o.y, H / 2], PAL.stone, o.seed));
      // Losa superior biselada
      const m = 7;
      parts.push(...facesToGfx(boxFaces(x0 + m, y0 + m, x1 - m, y1 - m, H, H + 4), [o.x, o.y, H + 2], ["#ffffff", "#a9b4b0"], o.seed + 1));
      o._face = { x0, y1, w: o.w, h: H };
    } else if (o.type === "pillar") {
      const H = o.height;
      const colTop = H - 30;
      parts.push(...facesToGfx(boxFaces(o.x - 22, o.y - 18, o.x + 22, o.y + 18, 0, 16), [o.x, o.y, 8], PAL.stone, o.seed));
      parts.push(...facesToGfx(prismFaces(o.x, o.y, 11, 8, 16, colTop, 0.2), [o.x, o.y, (16 + colTop) / 2], PAL.stone, o.seed + 2));
      parts.push(...facesToGfx(boxFaces(o.x - 17, o.y - 14, o.x + 17, o.y + 14, colTop, colTop + 8), [o.x, o.y, colTop + 4], PAL.stone, o.seed + 3));
      parts.push(...facesToGfx(sphereFaces(o.x, o.y, colTop + 8 + 17, 18), [o.x, o.y, colTop + 25], PAL.sphere, o.seed + 4));
    }
    o._gfx = parts;
  }

  _drawPropShadow(o) {
    const ctx = this.ctx;
    // Oclusión en la base
    ctx.fillStyle = "rgba(40,55,70,0.16)";
    ctx.beginPath();
    if (o.type === "block") ctx.ellipse(o.x, o.y + o.d * 0.35, o.w * 0.62, o.d * 0.35, 0, 0, TAU);
    else ctx.ellipse(o.x + 2, o.y + 2, (o.type === "pillar" ? 28 : o.size) * 1.05, (o.type === "pillar" ? 20 : o.size * 0.62), 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PAL.shadow;
    if (o.type === "block") {
      const x0 = o.x - o.w / 2, x1 = o.x + o.w / 2, y0 = o.y - o.d / 2, y1 = o.y + o.d / 2;
      const ox = o.height * 0.42, oy = o.height * 0.3;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1 + ox, y0 + oy);
      ctx.lineTo(x1 + ox, y1 + oy);
      ctx.lineTo(x0 + ox, y1 + oy);
      ctx.lineTo(x0, y1);
      ctx.closePath();
      ctx.fill();
    } else {
      const r = o.type === "pillar" ? 26 : o.size;
      const hgt = o.height;
      ctx.beginPath();
      ctx.ellipse(o.x + hgt * 0.22, o.y + hgt * 0.14, r + hgt * 0.22, r * 0.72 + hgt * 0.08, 0.35, 0, TAU);
      ctx.fill();
    }
  }

  _drawProp(o) {
    if (!o._gfx) this._buildProp(o);
    const ctx = this.ctx;
    ctx.lineWidth = 0.8;
    for (const f of o._gfx) {
      ctx.fillStyle = f.fill;
      ctx.strokeStyle = f.fill; // oculta las juntas entre facetas
      ctx.fill(f.path);
      ctx.stroke(f.path);
    }
    if (o.type === "block") this._drawBlockDeco(o);
  }

  /** Relieves sobre la cara frontal de los bloques (anillos o ventanas ranuradas). */
  _drawBlockDeco(o) {
    const ctx = this.ctx;
    const f = o._face;
    ctx.save();
    ctx.transform(1, 0, K, -1, f.x0, f.y1); // (u, v) en la cara -> pantalla
    if (o.deco === "rings") {
      const cx = f.w / 2, cy = f.h * 0.55, r = Math.min(f.w, f.h) * 0.3;
      ctx.strokeStyle = "rgba(90,105,105,0.35)";
      ctx.lineWidth = 2;
      for (let k = 1; k <= 4; k++) {
        ctx.beginPath();
        ctx.arc(cx, cy, (r * k) / 4, 0, TAU);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = "rgba(55,65,75,0.55)";
      const sx = f.w * 0.2, sw = Math.max(10, f.w * 0.14);
      for (let v = f.h * 0.18; v < f.h * 0.82; v += 8) ctx.fillRect(sx, v, sw, 4);
      ctx.fillStyle = "rgba(55,65,75,0.35)";
      ctx.fillRect(f.w * 0.62, f.h * 0.15, f.w * 0.22, f.h * 0.42);
    }
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.fillRect(0, f.h - 5, f.w, 3);
    ctx.restore();
  }

  // ---------------------------------------------------------- personajes
  _drawShadow(x, y, r, alpha = 1) {
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(45,70,85,0.16)";
    ctx.beginPath();
    ctx.ellipse(x + 5, y + 2, r * 1.3, r * 0.55, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(35,50,65,0.28)";
    ctx.beginPath();
    ctx.ellipse(x + 1, y, r * 0.75, r * 0.3, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  _corpseAlpha(c) {
    return c.keep ? 1 : c.t > 1.1 ? Math.max(0, 1 - (c.t - 1.1) / 0.6) : 1;
  }

  /** Cuerpo cayendo al suelo y desvaneciéndose. */
  _drawCorpse(c) {
    const ctx = this.ctx;
    const k = Math.min(1, c.t / 0.32);
    const fall = 1 - (1 - k) * (1 - k) * (1 - k); // aceleración hacia el suelo
    const land = c.t > 0.32 && c.t < 0.5 ? Math.sin(((c.t - 0.32) / 0.18) * Math.PI) * 0.08 : 0;
    ctx.globalAlpha = this._corpseAlpha(c);
    const player = c.kind === "player";
    this._drawHumanoid(c.x, c.y, player ? PLAYER_S : c.r / ZS, {
      pal: player ? PLAYER_PAL : zombiePal(c),
      face: c.face,
      phase: 0,
      moving: false,
      mode: player ? "gun" : "reach",
      aim: c.face,
      wide: c.type === "brute" ? 1.35 : c.type === "runner" ? 0.85 : 1,
      hunch: c.type === "brute" ? 4 : 0,
      fall: fall * 0.92,
      fallDir: c.dir,
      sq: land,
    });
    ctx.globalAlpha = 1;
  }

  /**
   * Humanoide low-poly visto en 3/4. Unidades: 1 = jugador (~46 px de alto).
   * o: { pal, face, phase, moving, mode: "gun"|"reach", aim, wide, hunch, swing }
   */
  _drawHumanoid(x, y, s, o) {
    const ctx = this.ctx;
    const C = o.pal;
    const fx = Math.cos(o.face), fy = Math.sin(o.face);
    const back = fy < -0.35;
    const w = o.wide || 1;
    const hunch = o.hunch || 0;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // Animación: caída, rebote al andar, inclinación y aplastamiento (pivote en los pies)
    if (o.fall) ctx.rotate(o.fallDir * o.fall * Math.PI * 0.5);
    if (o.bob) ctx.translate(0, -o.bob);
    if (o.lean) ctx.transform(1, 0, -o.lean, 1, 0, 0);
    if (o.sq) ctx.scale(1 + o.sq, 1 - o.sq);

    // Piernas
    const sw = o.moving ? Math.sin(o.phase) : 0;
    const leg = (lx, k, col) => {
      const lift = Math.max(0, k) * 2.6;
      const fxo = k * 2.2;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(lx - 3.4, -16);
      ctx.lineTo(lx + 3.4, -16);
      ctx.lineTo(lx + fxo + 2.9, -lift);
      ctx.lineTo(lx + fxo - 2.9, -lift);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = C.foot;
      ctx.fillRect(lx + fxo - 3.3 + fx * 1, -lift - 2.4, 6.6, 3);
    };
    leg(-3.4 * w, sw, C.pantsL);
    leg(3.4 * w, -sw, C.pantsD);

    const shY = -31 + hunch;
    const headX = fx * 1.4 + hunch * 0.35 * fx;
    const headY = -38.5 + hunch * 1.4 + (o.headBob || 0);

    const arms = () => (o.mode === "gun" ? this._gunArms(C, o, shY) : this._reachArms(C, o, shY, w));
    if (back) arms();

    // Torso (mitad iluminada / mitad en sombra)
    const hw = 7.2 * w, sw2 = 9.6 * w;
    ctx.fillStyle = C.topL;
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(-hw, -15);
    ctx.lineTo(-sw2, shY);
    ctx.lineTo(0, shY - 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.topD;
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(hw, -15);
    ctx.lineTo(sw2, shY);
    ctx.lineTo(0, shY - 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.topM;
    ctx.beginPath();
    ctx.moveTo(-hw, -15);
    ctx.lineTo(hw, -15);
    ctx.lineTo(fx * 2, -21);
    ctx.closePath();
    ctx.fill();
    // Faceta de pecho iluminada y hombro en sombra
    ctx.fillStyle = C.topHi;
    ctx.beginPath();
    ctx.moveTo(-sw2 + 1, shY + 0.5);
    ctx.lineTo(fx * 2 - 1, shY - 0.5);
    ctx.lineTo(-hw * 0.4 + fx, -22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.topDD;
    ctx.beginPath();
    ctx.moveTo(sw2, shY);
    ctx.lineTo(hw, -15);
    ctx.lineTo(hw * 0.55, -15);
    ctx.lineTo(sw2 * 0.7, shY + 2);
    ctx.closePath();
    ctx.fill();
    // Borde iluminado (luz desde la izquierda)
    ctx.strokeStyle = "rgba(255,250,235,0.55)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-hw, -15.5);
    ctx.lineTo(-sw2, shY);
    ctx.stroke();
    if (o.backpack && back) {
      ctx.fillStyle = "#e2745a";
      ctx.fillRect(-5, shY + 2, 10, 11);
      ctx.fillStyle = "#c0573f";
      ctx.fillRect(0, shY + 2, 5, 11);
    }

    // Cabeza octogonal facetada
    const R = 7.6;
    const oct = (i) => [headX + Math.cos((i / 8) * TAU + TAU / 16) * R, headY + Math.sin((i / 8) * TAU + TAU / 16) * R];
    const half = (from, to, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(headX, headY - R);
      for (let i = from; i <= to; i++) { const p = oct(i % 8); ctx.lineTo(p[0], p[1]); }
      ctx.lineTo(headX, headY + R);
      ctx.closePath();
      ctx.fill();
    };
    if (back) {
      half(2, 6, C.hairL);
      half(-2, 2, C.hairD);
    } else {
      half(2, 6, C.skinL);
      half(-2, 2, C.skinD);
      // Pelo / gorro en la parte superior
      ctx.fillStyle = C.hairL;
      ctx.beginPath();
      ctx.moveTo(headX - R, headY - 1);
      ctx.lineTo(headX - R * 0.7, headY - R * 0.8);
      ctx.lineTo(headX, headY - R - 1.2);
      ctx.lineTo(headX + R * 0.7, headY - R * 0.8);
      ctx.lineTo(headX + R, headY - 1);
      ctx.lineTo(headX + fx * 3, headY - 3.2);
      ctx.closePath();
      ctx.fill();
      // Ojos
      ctx.fillStyle = C.eye;
      const ex = headX + fx * 2.4;
      ctx.fillRect(ex - 3.6, headY + 0.4, 2.2, 2.2);
      ctx.fillRect(ex + 1.4, headY + 0.4, 2.2, 2.2);
    }

    if (!back) arms();
    ctx.restore();
  }

  _gunArms(C, o, shY) {
    const ctx = this.ctx;
    const ax = Math.cos(o.aim), ay = Math.sin(o.aim);
    const gx = ax * 4, gy = -23 + ay * 3;
    const tipX = gx + ax * 17, tipY = gy + ay * 13;
    // Arma
    ctx.lineCap = "round";
    ctx.strokeStyle = "#353b49";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(gx - ax * 3, gy - ay * 2);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.strokeStyle = "#6c7486";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(gx, gy - 1);
    ctx.lineTo(tipX - ax * 2, tipY - ay * 2 - 1);
    ctx.stroke();
    // Brazos
    ctx.strokeStyle = C.topD;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-6.5, shY + 2);
    ctx.lineTo(gx + ax * 2, gy + 1);
    ctx.moveTo(6.5, shY + 2);
    ctx.lineTo(gx + ax * 8, gy + ay * 5 + 1);
    ctx.stroke();
    ctx.fillStyle = C.skinL;
    ctx.beginPath();
    ctx.arc(gx + ax * 2, gy + 1, 2, 0, TAU);
    ctx.arc(gx + ax * 8, gy + ay * 5 + 1, 2, 0, TAU);
    ctx.fill();
    ctx.lineCap = "butt";
    this._tip = [tipX, tipY];
  }

  _reachArms(C, o, shY, w) {
    const ctx = this.ctx;
    const ax = Math.cos(o.face), ay = Math.sin(o.face);
    const px = -ay, py = ax;
    const reach = 13;
    ctx.lineCap = "round";
    ctx.lineWidth = 4.6;
    for (const side of [-1, 1]) {
      const sx = side * 8 * w, sy = shY + 2;
      const swing = Math.sin(o.phase + (side > 0 ? 0 : Math.PI)) * (o.swing || 1.5);
      const hx = sx + ax * reach + px * swing, hy = sy + ay * reach * 0.6 + 4 + py * swing;
      ctx.strokeStyle = side < 0 ? C.skinL : C.skinD;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(hx, hy);
      ctx.stroke();
    }
    ctx.lineCap = "butt";
  }

  _drawZombie(z, t) {
    const ctx = this.ctx;
    const s = z.r / ZS;
    const opts = {
      pal: z.flash > 0 ? FLASH : zombiePal(z),
      face: z.angle,
      phase: z.phase,
      moving: true,
      mode: "reach",
      wide: z.type === "brute" ? 1.35 : z.type === "runner" ? 0.85 : 1,
      hunch: z.type === "brute" ? 4 : z.type === "walker" ? 2 : 1,
      swing: z.type === "runner" ? 3 : 1.5,
    };
    // Rebote, tambaleo e inclinación según tipo; retroceso y "pop" al recibir un disparo
    const fx = Math.cos(z.angle);
    const step = Math.abs(Math.sin(z.phase));
    if (z.type === "runner") {
      opts.bob = step * 2.4;
      opts.lean = fx * 0.28;
    } else if (z.type === "brute") {
      opts.bob = step * 1.2;
      opts.lean = fx * 0.08 + Math.sin(z.phase * 0.5) * 0.05;
      opts.sq = -step * 0.035 + 0.02;
    } else {
      opts.bob = step * 1.4;
      opts.lean = fx * 0.1 + Math.sin(z.phase * 0.6) * 0.12;
      opts.headBob = Math.sin(z.phase * 1.2) * 0.8;
    }
    opts.lean -= clamp((z.kx || 0) / 500, -0.35, 0.35);
    if (z.flash > 0) opts.sq = (opts.sq || 0) + 0.1 * (z.flash / 0.08);
    if (z.big) {
      ctx.strokeStyle = `rgba(230,80,70,${0.55 + Math.sin(t * 6) * 0.2})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(z.x, z.y, z.r + 8, (z.r + 8) * 0.45, 0, 0, TAU);
      ctx.stroke();
    }
    this._drawHumanoid(z.x, z.y, s, opts);

    if (z.hp < z.maxHp) {
      const w = Math.max(24, z.r * 1.8);
      const frac = clamp(z.hp / z.maxHp, 0, 1);
      const y = z.y - 50 * s;
      ctx.fillStyle = "rgba(44,49,64,0.7)";
      ctx.fillRect(z.x - w / 2 - 1, y - 1, w + 2, 6);
      ctx.fillStyle = frac > 0.5 ? "#ff6b5a" : "#ffb347";
      ctx.fillRect(z.x - w / 2, y, w * frac, 4);
    }
  }

  _drawPlayer(p, t) {
    const ctx = this.ctx;
    const blink = p.invuln > 0 && Math.floor(t * 18) % 2 === 0;
    ctx.globalAlpha = blink ? 0.4 : 1;
    const moving = Math.hypot(p.vx, p.vy) > 15;
    // Retroceso visual del disparo
    const rx = -Math.cos(p.aim) * p.recoil * 0.6, ry = -Math.sin(p.aim) * p.recoil * 0.4;
    this._drawHumanoid(p.x + rx, p.y + ry, PLAYER_S, {
      pal: PLAYER_PAL,
      face: p.aim,
      phase: p.walkPhase,
      moving,
      mode: "gun",
      aim: p.aim,
      backpack: true,
      bob: moving ? Math.abs(Math.sin(p.walkPhase)) * 1.8 : 0,
      headBob: moving ? Math.sin(p.walkPhase * 2) * 0.4 : Math.sin(t * 2.4) * 0.3,
      lean: clamp(p.vx / p.speed, -1, 1) * 0.14,
      sq: (moving ? 0 : Math.sin(t * 2.4) * 0.012) + p.recoil * 0.008,
    });
    if (p.muzzle > 0 && this._tip) {
      const tx = p.x + rx + this._tip[0] * PLAYER_S, ty = p.y + ry + this._tip[1] * PLAYER_S;
      const a = p.aim;
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,210,110,0.95)";
      ctx.beginPath();
      ctx.moveTo(tx + Math.cos(a) * 14, ty + Math.sin(a) * 14);
      ctx.lineTo(tx + Math.cos(a + 1.6) * 5, ty + Math.sin(a + 1.6) * 5);
      ctx.lineTo(tx + Math.cos(a - 1.6) * 5, ty + Math.sin(a - 1.6) * 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,170,80,0.4)";
      ctx.beginPath();
      ctx.arc(tx, ty, 9, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.globalAlpha = 1;
  }

  /** Barra de munición o anillo de recarga a los pies del jugador. */
  _drawAmmo(p) {
    const ctx = this.ctx;
    if (p.reloadT > 0) {
      const k = 1 - p.reloadT / p.reloadTime;
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(44,49,64,0.35)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 24, 11, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = "#f2b632";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 24, 11, 0, -Math.PI / 2, -Math.PI / 2 + k * TAU);
      ctx.stroke();
      ctx.lineCap = "butt";
      return;
    }
    const w = 32, h = 4;
    const frac = p.ammo / p.magSize;
    ctx.fillStyle = "rgba(44,49,64,0.55)";
    ctx.fillRect(p.x - w / 2 - 1, p.y + 9, w + 2, h + 2);
    ctx.fillStyle = frac <= 0.2 ? "#ff5a4a" : "#f2b632";
    ctx.fillRect(p.x - w / 2, p.y + 10, w * frac, h);
  }

  // ------------------------------------------------------------- efectos
  _drawRange(game) {
    const p = game.player;
    if (!p.alive) return;
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(60,80,100,0.13)";
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 14]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.range, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(47,193,181,0.16)";
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.pickupRadius, 0, TAU);
    ctx.stroke();
  }

  /** Cristales: gemas facetadas flotando con su sombra. */
  _drawOrbs(orbs, v) {
    const ctx = this.ctx;
    for (const o of orbs) {
      if (!this._visible(o, v, 30)) continue;
      const big = o.value >= 5;
      const r = o.r * 1.15;
      const z = 9 + Math.sin(o.t * 4) * 2.5;
      ctx.fillStyle = "rgba(45,70,85,0.18)";
      ctx.beginPath();
      ctx.ellipse(o.x, o.y, r * 0.9, r * 0.4, 0, 0, TAU);
      ctx.fill();
      const x = o.x, y = o.y - z;
      const c = big ? ["#fff3b8", "#ffd04a", "#e3a72a", "#a8731a"] : ["#c4fff6", "#55e2d1", "#25b3a6", "#167e77"];
      ctx.fillStyle = big ? "rgba(255,210,80,0.22)" : "rgba(70,230,210,0.2)";
      ctx.beginPath();
      ctx.arc(x, y, r * 2.2, 0, TAU);
      ctx.fill();
      const T = [x, y - r * 1.45], Rr = [x + r, y - r * 0.1], B = [x, y + r * 1.2], Ll = [x - r, y - r * 0.1], M = [x - r * 0.15, y - r * 0.25];
      const tri = (a, b, cc, col) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(cc[0], cc[1]);
        ctx.closePath();
        ctx.fill();
      };
      tri(T, Ll, M, c[0]);
      tri(T, Rr, M, c[1]);
      tri(Ll, B, M, c[2]);
      tri(Rr, B, M, c[3]);
    }
  }

  _drawBullets(bullets) {
    const ctx = this.ctx;
    const Z = BULLET_Z;
    ctx.lineCap = "round";
    for (const b of bullets) {
      const tx = b.x - b.vx * 0.03, ty = b.y - b.vy * 0.03;
      ctx.strokeStyle = "rgba(45,70,85,0.15)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = b.crit ? "#ff4a3d" : "#ff8a3d";
      ctx.lineWidth = b.crit ? 4.5 : 3.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty - Z);
      ctx.lineTo(b.x, b.y - Z);
      ctx.stroke();
      ctx.fillStyle = "#fffaf0";
      ctx.beginPath();
      ctx.arc(b.x, b.y - Z, b.crit ? 3.4 : 2.6, 0, TAU);
      ctx.fill();
    }
    ctx.lineCap = "butt";
  }

  /** Partículas como esquirlas triangulares que giran. */
  _drawParticles(parts, v) {
    const ctx = this.ctx;
    for (const pt of parts) {
      if (!this._visible(pt, v, 20)) continue;
      const k = pt.life / pt.maxLife;
      const s = pt.shrink ? pt.size * k : pt.size;
      const y = pt.y - pt.z;
      if (pt.gravity && pt.z > 2) {
        ctx.globalAlpha = 0.18 * k;
        ctx.fillStyle = "#2d4655";
        ctx.fillRect(pt.x - s * 0.4, pt.y - s * 0.2, s * 0.8, s * 0.4);
      }
      if (pt.glow) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = k;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, y, s, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
      } else {
        ctx.globalAlpha = Math.min(1, k * 1.6);
        ctx.fillStyle = pt.color;
        const r = s * 0.8, a = pt.rot;
        ctx.beginPath();
        ctx.moveTo(pt.x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.lineTo(pt.x + Math.cos(a + 2.3) * r, y + Math.sin(a + 2.3) * r);
        ctx.lineTo(pt.x + Math.cos(a + 4.1) * r, y + Math.sin(a + 4.1) * r);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawTarget(game) {
    const p = game.player;
    const z = p.target;
    if (!z || z.dead || !p.alive || game.state !== "playing") return;
    const ctx = this.ctx;
    const t = game.clock;
    const s = z.r / ZS;
    const cx = z.x, cy = z.y - 24 * s;

    ctx.strokeStyle = "rgba(230,70,60,0.3)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(p.aim) * 28, p.y - BULLET_Z + Math.sin(p.aim) * 20);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    const R = 13 * s + 8 + Math.sin(t * 8) * 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 1.8);
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? "#ff4a3d" : "rgba(255,255,255,0.9)";
      ctx.lineWidth = pass ? 2.5 : 5;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(R, -R * 0.45);
        ctx.lineTo(R, -R);
        ctx.lineTo(R * 0.55, -R);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawTexts(texts) {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const t of texts) {
      const k = t.life / t.maxLife;
      const pop = k > 0.85 ? 1 + (k - 0.85) * 3 : 1;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = `900 ${Math.round(t.size * pop)}px "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = 4;
      ctx.strokeText(t.text, t.x, t.y - 34);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y - 34);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ pantalla
  _drawDamageOverlay(game) {
    const ctx = this.ctx;
    const p = game.player;
    let a = game.hurtFlash * 0.5;
    if (game.state !== "menu" && p.alive && p.hp / p.maxHp < 0.35) {
      a = Math.max(a, (0.22 + Math.sin(game.clock * 6) * 0.1) * (1 - p.hp / p.maxHp / 0.35));
    }
    if (game.state === "dying" || game.state === "over") a = Math.max(a, 0.45);
    if (a <= 0.01) return;
    ctx.globalAlpha = clamp(a, 0, 1);
    const g = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.25, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) / 2);
    g.addColorStop(0, "rgba(220,40,50,0)");
    g.addColorStop(1, "rgba(220,40,50,0.85)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.globalAlpha = 1;
  }

  _drawJoystick() {
    const ctx = this.ctx;
    const j = this.input.joy;
    const rest = this.input.restPosition(this.W, this.H);
    const bx = j.active ? j.baseX : rest.x;
    const by = j.active ? j.baseY : rest.y;
    const kx = j.active ? j.knobX : rest.x;
    const ky = j.active ? j.knobY : rest.y;
    ctx.globalAlpha = j.active ? 1 : 0.7;

    ctx.fillStyle = "rgba(255,250,240,0.4)";
    ctx.strokeStyle = "rgba(44,49,64,0.3)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, j.radius, 0, TAU);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "rgba(44,49,64,0.35)";
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const ax = bx + Math.cos(a) * (j.radius - 12);
      const ay = by + Math.sin(a) * (j.radius - 12);
      ctx.beginPath();
      ctx.moveTo(ax + Math.cos(a) * 6, ay + Math.sin(a) * 6);
      ctx.lineTo(ax + Math.cos(a + 2.2) * 6, ay + Math.sin(a + 2.2) * 6);
      ctx.lineTo(ax + Math.cos(a - 2.2) * 6, ay + Math.sin(a - 2.2) * 6);
      ctx.closePath();
      ctx.fill();
    }

    // Pomo facetado
    const r = 28;
    const pts = Array.from({ length: 8 }, (_, i) => [kx + Math.cos((i / 8) * TAU + TAU / 16) * r, ky + Math.sin((i / 8) * TAU + TAU / 16) * r]);
    const cols = ["#f7a48c", "#e8836b", "#d06a53", "#c25f4f", "#d06a53", "#f08f76", "#ffb59e", "#ffc3ae"];
    for (let i = 0; i < 8; i++) {
      const a = pts[i], b = pts[(i + 1) % 8];
      ctx.fillStyle = cols[i];
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.lineTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawBanner(b) {
    if (b.t <= 0) return;
    const ctx = this.ctx;
    const elapsed = b.max - b.t;
    const a = Math.min(1, elapsed * 4, b.t * 2.5);
    const scale = 1 + Math.max(0, 0.25 - elapsed) * 1.2;
    const size = clamp(this.W * 0.09, 30, 64) * scale;
    const y = this.H * 0.28;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.font = `900 ${Math.round(size)}px "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.lineWidth = 9;
    ctx.strokeStyle = PAL.ink;
    ctx.strokeText(b.text, this.W / 2, y);
    ctx.fillStyle = "#ffcf5a";
    ctx.fillText(b.text, this.W / 2, y);
    if (b.sub) {
      ctx.font = `800 ${Math.round(size * 0.34)}px "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeText(b.sub, this.W / 2, y + size * 0.72);
      ctx.fillStyle = "#fffaf2";
      ctx.fillText(b.sub, this.W / 2, y + size * 0.72);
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
      ctx.save();
      ctx.translate(clamp(sx, m, W - m), clamp(sy, m + 50, H - m));
      ctx.rotate(a);
      ctx.fillStyle = `rgba(240,90,70,${0.7 + Math.sin(game.clock * 8) * 0.25})`;
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-8, -11);
      ctx.lineTo(-8, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}
