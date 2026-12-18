// Renderizado vectorial en Canvas 2D: suelo, entidades, efectos y joystick.
import { TAU, clamp, hash2 } from "./utils.js";

const TILE = 128;
const DIRT = ["#2a241f", "#2b2520", "#29231e", "#2c2621", "#28231e"];
const ASPHALT = "#1c1b1c";

export class Renderer {
  constructor(canvas, input) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.input = input;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    // Zoom de mundo: en pantallas pequeñas se ve algo más de mapa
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
    const grad = g.createRadialGradient(c.width / 2, c.height / 2, r * 0.35, c.width / 2, c.height / 2, r);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.75)");
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    this.vignette = c;
  }

  // ===================================================================
  render(game) {
    const { ctx, dpr, W, H, zoom } = this;
    const camX = game.cam.x + game.shakeX;
    const camY = game.cam.y + game.shakeY;
    const vw = W / zoom, vh = H / zoom;
    const view = { x0: camX - vw / 2, y0: camY - vh / 2, x1: camX + vw / 2, y1: camY + vh / 2 };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = DIRT[0];
    ctx.fillRect(0, 0, W, H);

    // ---- Mundo
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    this._drawGround(view);
    this._drawDecals(game.decals, view);

    if (game.state !== "menu") {
      this._drawRange(game);
      this._drawOrbs(game.orbs, game.clock, view);
      for (const z of game.zombies) if (this._visible(z, view, 60)) this._drawZombie(z);
      if (game.player.alive) {
        this._drawPlayer(game.player, game.clock);
        this._drawAmmo(game.player);
      }
      this._drawBullets(game.bullets);
      this._drawParticles(game.particles, view);
      this._drawTarget(game);
      this._drawTexts(game.texts);
    }
    ctx.restore();

    // ---- Pantalla
    ctx.drawImage(this.vignette, 0, 0, W, H);
    this._drawDamageOverlay(game);
    if (game.state === "playing" && this.input.isTouch) this._drawJoystick();
    if (game.state === "playing" || game.state === "levelup") this._drawBanner(game.banner);
    this._drawOffscreenBrutes(game, camX, camY);
    if (game.state === "menu") {
      ctx.fillStyle = "rgba(10,7,6,0.35)";
      ctx.fillRect(0, 0, W, H);
    }
  }

  _visible(e, v, pad) {
    return e.x > v.x0 - pad && e.x < v.x1 + pad && e.y > v.y0 - pad && e.y < v.y1 + pad;
  }

  // ------------------------------------------------------------ escenario
  _drawGround(v) {
    const ctx = this.ctx;
    const tx0 = Math.floor(v.x0 / TILE) - 1, tx1 = Math.floor(v.x1 / TILE) + 1;
    const ty0 = Math.floor(v.y0 / TILE) - 1, ty1 = Math.floor(v.y1 / TILE) + 1;

    // Base
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const x = tx * TILE, y = ty * TILE;
        const road = this._isRoad(tx, ty);
        ctx.fillStyle = road ? ASPHALT : DIRT[Math.floor(hash2(tx, ty, 3) * DIRT.length)];
        ctx.fillRect(x, y, TILE + 0.6, TILE + 0.6);
      }
    }

    // Detalles
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const x = tx * TILE, y = ty * TILE;
        const rowRoad = this._mod(ty, 9) === 0;
        const colRoad = this._mod(tx, 11) === 0;
        if (rowRoad || colRoad) this._drawRoad(x, y, rowRoad, colRoad, tx, ty);
        else this._drawDirtDetail(x, y, tx, ty);
        this._drawProp(x, y, tx, ty, rowRoad || colRoad);
      }
    }
  }

  _mod(a, n) {
    return ((a % n) + n) % n;
  }

  _isRoad(tx, ty) {
    return this._mod(ty, 9) === 0 || this._mod(tx, 11) === 0;
  }

  _drawRoad(x, y, row, col, tx, ty) {
    const ctx = this.ctx;
    ctx.fillStyle = "#3a332c";
    if (row && !col) {
      ctx.fillRect(x, y, TILE, 5);
      ctx.fillRect(x, y + TILE - 5, TILE, 5);
      ctx.fillStyle = "rgba(196,160,70,0.35)";
      ctx.fillRect(x + 20, y + TILE / 2 - 3, 52, 6);
    } else if (col && !row) {
      ctx.fillRect(x, y, 5, TILE);
      ctx.fillRect(x + TILE - 5, y, 5, TILE);
      ctx.fillStyle = "rgba(196,160,70,0.35)";
      ctx.fillRect(x + TILE / 2 - 3, y + 20, 6, 52);
    } else {
      // Cruce: paso de cebra desgastado
      ctx.fillStyle = "rgba(200,190,170,0.12)";
      for (let i = 0; i < 5; i++) ctx.fillRect(x + 12 + i * 22, y + 6, 12, 22);
    }
    // Grietas en el asfalto
    if (hash2(tx, ty, 11) < 0.5) {
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      const sx = x + hash2(tx, ty, 12) * TILE, sy = y + hash2(tx, ty, 13) * TILE;
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 20 - hash2(tx, ty, 14) * 40, sy + 25);
      ctx.lineTo(sx + 30 - hash2(tx, ty, 15) * 60, sy + 50);
      ctx.stroke();
    }
  }

  _drawDirtDetail(x, y, tx, ty) {
    const ctx = this.ctx;
    const h = hash2(tx, ty, 1);
    if (h < 0.4) {
      ctx.strokeStyle = "rgba(10,8,6,0.55)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let px = x + hash2(tx, ty, 21) * TILE, py = y + hash2(tx, ty, 22) * TILE;
      ctx.moveTo(px, py);
      for (let i = 0; i < 4; i++) {
        px += (hash2(tx, ty, 30 + i) - 0.5) * 50;
        py += (hash2(tx, ty, 40 + i) - 0.5) * 50;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    if (hash2(tx, ty, 2) < 0.35) {
      ctx.fillStyle = "rgba(0,0,0,0.16)";
      ctx.beginPath();
      ctx.ellipse(x + hash2(tx, ty, 5) * TILE, y + hash2(tx, ty, 6) * TILE, 18 + hash2(tx, ty, 7) * 30, 10 + hash2(tx, ty, 8) * 18, hash2(tx, ty, 9) * 3, 0, TAU);
      ctx.fill();
    }
    const debris = Math.floor(hash2(tx, ty, 50) * 6);
    ctx.fillStyle = "#463b31";
    for (let i = 0; i < debris; i++) {
      const s = 2 + hash2(tx, ty, 60 + i) * 4;
      ctx.fillRect(x + hash2(tx, ty, 70 + i) * TILE, y + hash2(tx, ty, 80 + i) * TILE, s, s * 0.7);
    }
  }

  _drawProp(x, y, tx, ty, road) {
    const ctx = this.ctx;
    const h = hash2(tx, ty, 7);
    const cx = x + 30 + hash2(tx, ty, 90) * (TILE - 60);
    const cy = y + 30 + hash2(tx, ty, 91) * (TILE - 60);
    const rot = hash2(tx, ty, 92) * TAU;

    if (h < (road ? 0.09 : 0.025)) {
      // Coche calcinado
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(road ? (this._mod(ty, 9) === 0 ? 0 : Math.PI / 2) + (hash2(tx, ty, 93) - 0.5) * 0.6 : rot);
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      this._roundRect(-42, -19, 88, 42, 9);
      ctx.fill();
      ctx.fillStyle = hash2(tx, ty, 94) < 0.5 ? "#5e3220" : "#3d3f42";
      this._roundRect(-44, -21, 88, 42, 9);
      ctx.fill();
      ctx.fillStyle = "#121416";
      this._roundRect(-22, -16, 46, 32, 5);
      ctx.fill();
      ctx.fillStyle = "#2a2522";
      this._roundRect(-14, -14, 28, 28, 3);
      ctx.fill();
      ctx.fillStyle = "#8a4a22";
      ctx.beginPath();
      ctx.arc(-34, -10, 4, 0, TAU);
      ctx.arc(30, 12, 5, 0, TAU);
      ctx.fill();
      ctx.restore();
    } else if (h < 0.06) {
      // Bidones oxidados
      const n = 1 + Math.floor(hash2(tx, ty, 95) * 3);
      for (let i = 0; i < n; i++) {
        const bx = cx + i * 20 - 10, by = cy + (i % 2) * 12;
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.arc(bx + 3, by + 4, 11, 0, TAU);
        ctx.fill();
        ctx.fillStyle = i % 2 ? "#7a3d1c" : "#4f5a34";
        ctx.beginPath();
        ctx.arc(bx, by, 11, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.5)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, 6, 0, TAU);
        ctx.stroke();
      }
    } else if (h < 0.08) {
      // Caja de madera
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(-12, -10, 26, 26);
      ctx.fillStyle = "#5a4630";
      ctx.fillRect(-14, -14, 26, 26);
      ctx.strokeStyle = "#3b2d1e";
      ctx.lineWidth = 2;
      ctx.strokeRect(-14, -14, 26, 26);
      ctx.beginPath();
      ctx.moveTo(-14, -14);
      ctx.lineTo(12, 12);
      ctx.stroke();
      ctx.restore();
    } else if (h < 0.1) {
      // Neumático
      ctx.strokeStyle = "#141313";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, TAU);
      ctx.stroke();
    } else if (!road && h < 0.16) {
      // Hierba seca
      ctx.strokeStyle = "#4a5530";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i - 2.5) * 0.3;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12);
      }
      ctx.stroke();
    }
  }

  _roundRect(x, y, w, h, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  _drawDecals(decals, v) {
    const ctx = this.ctx;
    for (const d of decals) {
      if (!this._visible(d, v, 60)) continue;
      ctx.globalAlpha = d.alpha;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      for (const [bx, by, r] of d.blobs) {
        ctx.moveTo(d.x + bx + r, d.y + by);
        ctx.arc(d.x + bx, d.y + by, r, 0, TAU);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------- entidades
  _drawRange(game) {
    const p = game.player;
    if (!p.alive) return;
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(255,200,150,0.06)";
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 14]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.range, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    // Radio del imán
    ctx.strokeStyle = "rgba(73,224,195,0.05)";
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.pickupRadius, 0, TAU);
    ctx.stroke();
  }

  _drawOrbs(orbs, t, v) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = "lighter";
    for (const o of orbs) {
      if (!this._visible(o, v, 20)) continue;
      const big = o.value >= 5;
      const bob = Math.sin(o.t * 5) * 1.5;
      ctx.fillStyle = big ? "rgba(255,200,60,0.18)" : "rgba(73,224,195,0.16)";
      ctx.beginPath();
      ctx.arc(o.x, o.y + bob, o.r * 2.6, 0, TAU);
      ctx.fill();
      ctx.fillStyle = big ? "#ffd84a" : "#49e0c3";
      ctx.beginPath();
      ctx.moveTo(o.x, o.y + bob - o.r * 1.3);
      ctx.lineTo(o.x + o.r * 0.85, o.y + bob);
      ctx.lineTo(o.x, o.y + bob + o.r * 1.3);
      ctx.lineTo(o.x - o.r * 0.85, o.y + bob);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillRect(o.x - 1, o.y + bob - o.r * 0.6, 2, o.r * 0.6);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  _drawZombie(z) {
    const ctx = this.ctx;
    const r = z.r;
    const d = z.def;
    const flash = z.flash > 0;

    // Sombra
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(z.x + 3, z.y + 5, r * 0.95, r * 0.8, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.rotate(z.angle);

    const skin = flash ? "#ffffff" : d.skin;
    const shirt = flash ? "#ffffff" : d.shirt;
    const body = flash ? "#ffffff" : d.body;
    const swing = Math.sin(z.phase) * r * (z.type === "runner" ? 0.35 : 0.15);

    // Brazos extendidos
    ctx.fillStyle = skin;
    const armW = r * (z.type === "brute" ? 0.42 : 0.3);
    const armL = r * (z.type === "runner" ? 0.9 : 1.15);
    ctx.fillRect(r * 0.05, -r * 0.72 - armW / 2, armL + swing, armW);
    ctx.fillRect(r * 0.05, r * 0.72 - armW / 2, armL - swing, armW);

    // Torso
    ctx.fillStyle = shirt;
    ctx.beginPath();
    ctx.ellipse(-r * 0.08, 0, r * 0.6, r * (z.type === "runner" ? 0.82 : 0.95), 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(-r * 0.2, 0, r * 0.32, r * 0.6, 0, 0, TAU);
    ctx.fill();

    if (z.type === "brute") {
      // Hombreras / costuras
      ctx.strokeStyle = flash ? "#fff" : "#1b1820";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, -r * 0.5);
      ctx.lineTo(-r * 0.05, -r * 0.35);
      ctx.moveTo(-r * 0.4, r * 0.5);
      ctx.lineTo(-r * 0.05, r * 0.35);
      ctx.stroke();
    }

    // Cabeza
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(r * 0.18, 0, r * 0.46, 0, TAU);
    ctx.fill();
    if (!flash) {
      ctx.fillStyle = "rgba(40,20,15,0.55)";
      ctx.beginPath();
      ctx.arc(r * 0.05, -r * 0.08, r * 0.28, 0, TAU);
      ctx.fill();
      // Ojos brillantes
      ctx.fillStyle = z.type === "runner" ? "#ff5a3d" : "#e8ff7a";
      ctx.fillRect(r * 0.45, -r * 0.2, r * 0.12, r * 0.1);
      ctx.fillRect(r * 0.45, r * 0.1, r * 0.12, r * 0.1);
    }
    ctx.restore();

    if (z.big) {
      ctx.strokeStyle = "rgba(255,70,50,0.6)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(z.x, z.y, r + 6, 0, TAU);
      ctx.stroke();
    }

    if (z.hp < z.maxHp) {
      const w = Math.max(22, r * 1.8);
      const frac = clamp(z.hp / z.maxHp, 0, 1);
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(z.x - w / 2 - 1, z.y - r - 12, w + 2, 6);
      ctx.fillStyle = frac > 0.5 ? "#e0402d" : "#ff7a2d";
      ctx.fillRect(z.x - w / 2, z.y - r - 11, w * frac, 4);
    }
  }

  _drawPlayer(p, t) {
    const ctx = this.ctx;
    const blink = p.invuln > 0 && Math.floor(t * 18) % 2 === 0;

    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.ellipse(p.x + 3, p.y + 5, 15, 12, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = blink ? 0.35 : 1;
    ctx.translate(p.x, p.y);

    // Pies (siguen la dirección de movimiento)
    ctx.save();
    ctx.rotate(p.facing);
    const step = Math.sin(p.walkPhase) * 6;
    ctx.fillStyle = "#1d1a17";
    ctx.beginPath();
    ctx.ellipse(step, -6, 6, 4, 0, 0, TAU);
    ctx.ellipse(-step, 6, 6, 4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.rotate(p.aim);
    ctx.translate(-p.recoil, 0);

    // Mochila
    ctx.fillStyle = "#5b4632";
    this._roundRect(-17, -9, 10, 18, 3);
    ctx.fill();

    // Arma
    ctx.fillStyle = "#1a1a1c";
    ctx.fillRect(4, 1, 26, 6);
    ctx.fillStyle = "#3b3b40";
    ctx.fillRect(4, 1, 26, 2);
    ctx.fillStyle = "#5a3a22";
    ctx.fillRect(0, 1, 8, 7);

    // Torso
    ctx.fillStyle = "#3e5566";
    ctx.beginPath();
    ctx.ellipse(-2, 0, 10, 14, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#2f4250";
    ctx.beginPath();
    ctx.ellipse(-4, 0, 5, 10, 0, 0, TAU);
    ctx.fill();

    // Manos
    ctx.fillStyle = "#d8a77a";
    ctx.beginPath();
    ctx.arc(10, 5, 3.5, 0, TAU);
    ctx.arc(20, 4, 3.5, 0, TAU);
    ctx.fill();

    // Cabeza + gorro
    ctx.fillStyle = "#d8a77a";
    ctx.beginPath();
    ctx.arc(1, 0, 7.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#d9622b";
    ctx.beginPath();
    ctx.arc(-1, 0, 7, Math.PI * 0.5, Math.PI * 1.5);
    ctx.fill();
    ctx.fillRect(-1, -7, 3, 14);

    // Destello del disparo
    if (p.muzzle > 0) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,210,120,0.9)";
      ctx.beginPath();
      ctx.moveTo(30, 4);
      ctx.lineTo(44, -2);
      ctx.lineTo(40, 4);
      ctx.lineTo(46, 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,180,80,0.35)";
      ctx.beginPath();
      ctx.arc(34, 4, 10, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
  }

  /** Anillo de recarga y pips de munición bajo el jugador. */
  _drawAmmo(p) {
    const ctx = this.ctx;
    if (p.reloadT > 0) {
      const k = 1 - p.reloadT / p.reloadTime;
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 26, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = "#ffcf8a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 26, -Math.PI / 2, -Math.PI / 2 + k * TAU);
      ctx.stroke();
      ctx.lineCap = "butt";
      return;
    }
    // Barra de munición
    const w = 34, h = 4;
    const frac = p.ammo / p.magSize;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(p.x - w / 2 - 1, p.y + 24, w + 2, h + 2);
    ctx.fillStyle = frac <= 0.2 ? "#ff5a4a" : "#ffcf8a";
    ctx.fillRect(p.x - w / 2, p.y + 25, w * frac, h);
  }

  _drawBullets(bullets) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const b of bullets) {
      const tx = b.x - b.vx * 0.028, ty = b.y - b.vy * 0.028;
      ctx.strokeStyle = b.crit ? "rgba(255,120,60,0.75)" : "rgba(255,220,140,0.6)";
      ctx.lineWidth = b.crit ? 4 : 3;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.fillStyle = "#fffbe8";
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.crit ? 3.5 : 2.6, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  _drawParticles(parts, v) {
    const ctx = this.ctx;
    for (const pt of parts) {
      if (!this._visible(pt, v, 20)) continue;
      const k = pt.life / pt.maxLife;
      const s = pt.shrink ? pt.size * k : pt.size;
      if (pt.glow) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = k;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, s, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
      } else {
        ctx.globalAlpha = Math.min(1, k * 1.5);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - s / 2, pt.y - s / 2, s, s);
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

    // Línea de mira sutil
    ctx.strokeStyle = "rgba(255,80,60,0.18)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(p.aim) * 30, p.y + Math.sin(p.aim) * 30);
    ctx.lineTo(z.x, z.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Mirilla con esquinas giratorias
    const R = z.r + 9 + Math.sin(t * 8) * 2;
    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.rotate(t * 1.8);
    ctx.strokeStyle = "rgba(255,74,61,0.9)";
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(R, -R * 0.45);
      ctx.lineTo(R, -R);
      ctx.lineTo(R * 0.55, -R);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "rgba(255,74,61,0.9)";
    ctx.beginPath();
    ctx.arc(z.x, z.y, 2, 0, TAU);
    ctx.fill();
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
      ctx.font = `900 ${Math.round(t.size * pop)}px "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.lineWidth = 4;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  // -------------------------------------------------------------- pantalla
  _drawDamageOverlay(game) {
    const ctx = this.ctx;
    const p = game.player;
    let a = game.hurtFlash * 0.55;
    if (game.state !== "menu" && p.alive && p.hp / p.maxHp < 0.35) {
      a = Math.max(a, (0.25 + Math.sin(game.clock * 6) * 0.12) * (1 - p.hp / p.maxHp / 0.35));
    }
    if (game.state === "dying" || game.state === "over") a = Math.max(a, 0.5);
    if (a <= 0.01) return;
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.globalCompositeOperation = "source-over";
    const g = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.25, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) / 2);
    g.addColorStop(0, "rgba(160,0,0,0)");
    g.addColorStop(1, "rgba(170,10,10,0.9)");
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
    const alpha = j.active ? 1 : 0.55;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(20,15,12,0.35)";
    ctx.strokeStyle = "rgba(255,220,190,0.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, j.radius, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // Flechas guía
    ctx.fillStyle = "rgba(255,220,190,0.3)";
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

    const g = ctx.createRadialGradient(kx - 6, ky - 8, 4, kx, ky, 30);
    g.addColorStop(0, "rgba(240,150,90,0.95)");
    g.addColorStop(1, "rgba(160,60,25,0.85)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(kx, ky, 28, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,210,170,0.6)";
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  _drawBanner(b) {
    if (b.t <= 0) return;
    const ctx = this.ctx;
    const elapsed = b.max - b.t;
    const a = Math.min(1, elapsed * 4, b.t * 2.5);
    const scale = 1 + Math.max(0, 0.25 - elapsed) * 1.2;
    const size = clamp(this.W * 0.09, 30, 64) * scale;
    const y = this.H * 0.3;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.font = `900 ${Math.round(size)}px "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.lineWidth = 8;
    ctx.strokeStyle = "rgba(20,8,4,0.9)";
    ctx.strokeText(b.text, this.W / 2, y);
    ctx.fillStyle = "#e07a2e";
    ctx.fillText(b.text, this.W / 2, y);
    if (b.sub) {
      ctx.font = `700 ${Math.round(size * 0.34)}px "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeText(b.sub, this.W / 2, y + size * 0.72);
      ctx.fillStyle = "#e9dfcc";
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
      const ex = clamp(sx, m, W - m);
      const ey = clamp(sy, m + 50, H - m);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(a);
      ctx.fillStyle = `rgba(255,70,50,${0.6 + Math.sin(game.clock * 8) * 0.3})`;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -10);
      ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}
