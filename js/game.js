// Lógica principal: estado, oleadas, combate, experiencia y niveles.
import { PLAYER, MAX_ALIVE, waveConfig, xpForLevel } from "./config.js";
import { Player, Zombie, Bullet, Orb, Particle, FloatingText, Decal } from "./entities.js";
import { rollUpgrades, applyUpgrade } from "./upgrades.js";
import { itemState } from "./shop.js";
import { World } from "./world.js";
import { BIOMES, biomeForWave } from "./biomes.js";
import { SODAS, SODA_MAX } from "./sodas.js";
import { TAU, clamp, damp, dist2, pickWeighted, rand, randInt } from "./utils.js";

const LIMITS = { particles: 520, texts: 70, decals: 140 };

/** Elimina en sitio los elementos con `dead === true`. */
function compact(arr) {
  let j = 0;
  for (let i = 0; i < arr.length; i++) if (!arr[i].dead) arr[j++] = arr[i];
  arr.length = j;
}

/** Distancia² de un punto (cx,cy) al segmento (ax,ay)-(bx,by). */
function segDist2(ax, ay, bx, by, cx, cy) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return dist2(ax + dx * t, ay + dy * t, cx, cy);
}

export class Game {
  constructor(sfx) {
    this.sfx = sfx;
    this.onLevelUp = null; // (choices, level) => void
    this.onGameOver = null; // (stats) => void
    this.view = { w: 800, h: 600 };
    this.reset();
    this.state = "menu";
  }

  reset() {
    this.player = new Player();
    this.zone = 0;
    this.world = new World(undefined, BIOMES[0]);
    this.zoneFade = null; // transición entre zonas
    this.sodas = {}; // refrescos en el inventario: id -> latas
    this.buffs = {}; // efectos activos: id -> segundos restantes
    this.zombies = [];
    this.bullets = [];
    this.orbs = [];
    this.particles = [];
    this.texts = [];
    this.decals = [];
    this.corpses = []; // zombis cayendo al morir
    this.hitStop = 0;
    this.cam = { x: 0, y: 0 };
    this.trauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.time = 0; // tiempo sobrevivido
    this.clock = 0; // reloj para animaciones
    this.wave = 0;
    this.waveCfg = null;
    this.toSpawn = 0;
    this.bigToSpawn = 0;
    this.spawnTimer = 0;
    this.cleared = false;
    this.intermission = 0;
    this.crystals = 0; // moneda 1: cristales recogidos
    this.totalCrystals = 0;
    this.bloodSpent = 0; // moneda 2: vida gastada en la tienda
    this.shopLevels = {};
    this.kills = 0;
    this.score = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNext = xpForLevel(1);
    this.pendingLevels = 0;
    this.banner = { text: "", sub: "", t: 0, max: 1 };
    this.hurtFlash = 0;
    this.deathTimer = 0;
    this.pickupStreak = 0;
    this.streakTimer = 0;
  }

  start() {
    this.reset();
    this.state = "playing";
    this.startWave(1);
  }

  get stats() {
    return {
      wave: this.wave,
      level: this.level,
      kills: this.kills,
      score: Math.floor(this.score),
      time: this.time,
      crystals: this.totalCrystals,
      blood: Math.round(this.bloodSpent),
    };
  }

  // ------------------------------------------------------------------ bucle
  update(dt, input) {
    this.clock += dt;

    if (this.state === "menu") {
      this.cam.x += 26 * dt;
      this.cam.y += 11 * dt;
      return;
    }
    if (this.state === "levelup" || this.state === "over") {
      this._updateFx(dt * 0.15);
      return;
    }

    if (this.hitStop > 0) {
      // Congelar un instante para dar contundencia a los golpes grandes
      this.hitStop -= dt;
      this._updateFx(dt * 0.05);
      return;
    }

    let sdt = dt;
    if (this.state === "dying") {
      sdt = dt * 0.3;
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) {
        this.state = "over";
        if (this.onGameOver) this.onGameOver(this.stats);
        return;
      }
    } else {
      this.time += dt;
    }

    const p = this.player;
    if (this.state === "playing") {
      this._updateBuffs(sdt);
      p.target = this._findTarget();
      p.update(sdt, input.getMove());
      this.world.resolve(p, p.r);
      this._updateWeapon(sdt, input.isFiring());
      this._updateWaves(sdt);
    }

    this._updateZombies(sdt);
    this._updateBullets(sdt);
    this._updateOrbs(sdt);
    this._updateFx(sdt);
    this._updateCamera(dt);

    if (this.zoneFade) this._updateZoneFade(dt);
    if (this.state === "playing" && this.pendingLevels > 0) this._triggerLevelUp();
  }

  // --------------------------------------------------------------- oleadas
  startWave(n) {
    this.wave = n;
    this.waveCfg = waveConfig(n);
    this.toSpawn = this.waveCfg.count;
    this.bigToSpawn = this.waveCfg.extraBrutes;
    this.spawnTimer = 1.0;
    this.cleared = false;
    const sub = this.bigToSpawn
      ? "¡Se acercan brutos gigantes!"
      : n % 10 === 1 ? `Zona ${this.zone + 1}: ${this.world.biome.name}` : "";
    this._banner(`OLEADA ${n}`, sub, 2.6);
    this.sfx.waveStart();
  }

  _banner(text, sub, t) {
    this.banner = { text, sub, t, max: t };
  }

  _updateWaves(dt) {
    const cfg = this.waveCfg;
    if (this.toSpawn > 0 || this.bigToSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.zombies.length < MAX_ALIVE) {
        this._spawnGroup();
        this.spawnTimer = cfg.interval * rand(0.7, 1.3);
      }
    } else if (this.zombies.length === 0) {
      if (!this.cleared) {
        this.cleared = true;
        this.intermission = 3;
        const bonus = this.wave * 100;
        const crystalBonus = 5 + this.wave * 2;
        this.score += bonus;
        this.crystals += crystalBonus;
        this.totalCrystals += crystalBonus;
        this._banner(`OLEADA ${this.wave} SUPERADA`, `+${bonus} puntos · +${crystalBonus} cristales`, 2.4);
        // Aspirar toda la XP que quede en el suelo
        for (const o of this.orbs) o.magnet = true;
        // Cada 10 oleadas: nueva zona
        const next = biomeForWave(this.wave + 1);
        if (next.zone !== this.zone) {
          this.intermission = 5.4;
          this.zoneFade = { t: -1.6, dur: 2.2, swapped: false, zone: next.zone, biome: next.biome };
        }
      } else {
        this.intermission -= dt;
        if (this.intermission <= 0) this.startWave(this.wave + 1);
      }
    }
  }

  // ----------------------------------------------------------------- arma
  _updateWeapon(dt, firing) {
    const p = this.player;
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        p.reloadT = 0;
        p.ammo = p.magSize;
        this.sfx.reloadDone();
      }
    }
    const unlimited = this.buffActive("ammo");
    if (unlimited) {
      p.reloadT = 0;
      p.ammo = p.magSize;
    }
    if (firing) {
      p.idleT = 0;
      if (p.fireCd <= 0 && p.reloadT <= 0 && p.ammo > 0) {
        this._fire();
        if (!unlimited) p.ammo--;
        p.fireCd += p.fireInterval;
        if (p.fireCd < 0) p.fireCd = 0;
        if (p.ammo <= 0) this._startReload();
      }
    } else {
      if (p.fireCd < 0) p.fireCd = 0;
      p.idleT += dt;
      // Recarga táctica automática al dejar de disparar
      if (p.idleT > PLAYER.autoReloadIdle && p.ammo < p.magSize && p.reloadT <= 0) this._startReload();
    }
  }

  _startReload() {
    const p = this.player;
    if (p.reloadT > 0) return;
    p.reloadT = p.reloadTime;
    this.sfx.reload();
  }

  // ---------------------------------------------------------------- zonas
  _updateZoneFade(dt) {
    const f = this.zoneFade;
    f.t += dt;
    if (!f.swapped && f.t >= f.dur * 0.5) {
      f.swapped = true;
      const p = this.player;
      // Recoger lo que quede en el suelo antes de cambiar de escenario
      for (const o of this.orbs) {
        this._addXp(o.value);
        this.crystals += o.value;
        this.totalCrystals += o.value;
      }
      this.orbs.length = 0;
      this.decals.length = 0;
      this.corpses.length = 0;
      this.zone = f.zone;
      this.world = new World(undefined, f.biome, p.x, p.y);
      this._banner(`ZONA ${f.zone + 1}: ${f.biome.name.toUpperCase()}`, f.biome.sub, 3.2);
      this.sfx.waveStart();
    }
    if (f.t >= f.dur) this.zoneFade = null;
  }

  /** Opacidad del fundido a negro de la transición de zona (0..1). */
  get fadeAlpha() {
    const f = this.zoneFade;
    if (!f) return 0;
    const k = Math.max(0, f.t) / f.dur;
    return k < 0.5 ? k * 2 : (1 - k) * 2;
  }

  // ------------------------------------------------------------- refrescos
  /** Bebe un refresco del inventario. Devuelve true si se bebió. */
  useSoda(id) {
    const soda = SODAS.find((s) => s.id === id);
    if (!soda || this.state !== "playing" || !(this.sodas[id] > 0)) {
      this.sfx.fail();
      return false;
    }
    this.sodas[id]--;
    this.buffs[id] = soda.duration;
    const p = this.player;
    this.sfx.drink();
    this._text(p.x, p.y - 40, `¡${soda.name}!`, soda.color, 18);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      this._particle(p.x, p.y, Math.cos(a) * 200, Math.sin(a) * 120, 0.5, 4, soda.color, { glow: true, drag: 5 });
    }
    if (id === "ammo") {
      p.reloadT = 0;
      p.ammo = p.magSize;
    }
    return true;
  }

  buffActive(id) {
    return (this.buffs[id] || 0) > 0;
  }

  _updateBuffs(dt) {
    const p = this.player;
    for (const id in this.buffs) {
      if (this.buffs[id] > 0) {
        this.buffs[id] -= dt;
        if (this.buffs[id] <= 0) {
          this.buffs[id] = 0;
          this.sfx.buffEnd();
        }
      }
    }
    p.speedMul = this.buffActive("speed") ? 1.6 : 1;
    if (this.buffActive("heal")) p.heal(6 * dt);
  }

  /** Comprar un refresco (lo usa la tienda). */
  addSoda(id) {
    this.sodas[id] = Math.min(SODA_MAX, (this.sodas[id] || 0) + 1);
  }

  /** Intenta comprar un objeto de la tienda. Devuelve true si se compró. */
  buy(item) {
    const st = itemState(this, item);
    if (!st.canBuy) {
      this.sfx.fail();
      return false;
    }
    const p = this.player;
    if (item.currency === "crystal") {
      this.crystals -= st.cost;
      this.sfx.buy();
    } else {
      p.hp -= st.cost;
      this.bloodSpent += st.cost;
      this.hurtFlash = 0.7;
      this.addTrauma(0.25);
      this.sfx.bloodBuy();
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * TAU;
        const s = rand(60, 220);
        this._particle(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.3, 0.6), rand(2, 4), "#d23a4f");
      }
      this.decals.push(new Decal(p.x, p.y, 16, "#b8304a"));
    }
    item.apply(p, this);
    this.shopLevels[item.id] = st.level + 1;
    p.ammo = p.magSize; // en la tienda el cargador siempre está lleno
    p.reloadT = 0;
    return true;
  }

  _edgePoint() {
    const p = this.player;
    const hw = this.view.w / 2 + 70;
    const hh = this.view.h / 2 + 70;
    if (Math.random() < hw / (hw + hh)) {
      return { x: p.x + rand(-hw, hw), y: p.y + (Math.random() < 0.5 ? -hh : hh) };
    }
    return { x: p.x + (Math.random() < 0.5 ? -hw : hw), y: p.y + rand(-hh, hh) };
  }

  _spawnGroup() {
    const cfg = this.waveCfg;
    const pos = this._edgePoint();
    if (this.bigToSpawn > 0 && this.toSpawn <= cfg.count * 0.6) {
      this._addZombie(new Zombie("brute", pos.x, pos.y, { ...cfg, big: true }));
      this.bigToSpawn--;
      return;
    }
    if (this.toSpawn <= 0) return;
    const type = pickWeighted(cfg.weights);
    let size = type === "brute" ? 1 : randInt(1, cfg.groupMax);
    if (type === "runner") size += 1;
    for (let i = 0; i < size && this.toSpawn > 0; i++) {
      this._addZombie(new Zombie(type, pos.x + rand(-45, 45), pos.y + rand(-45, 45), cfg));
      this.toSpawn--;
    }
  }

  _addZombie(z) {
    this.world.resolve(z, z.r);
    this.zombies.push(z);
  }

  // --------------------------------------------------------------- combate
  _findTarget() {
    const p = this.player;
    const r2 = p.range * p.range;
    let best = null;
    let bd = Infinity;
    // Solo zombis visibles (con un pequeño margen) y dentro del alcance
    const hw = this.view.w / 2 + 10, hh = this.view.h / 2 + 10;
    const visible = (z) => Math.abs(z.x - this.cam.x) < hw && Math.abs(z.y - this.cam.y) < hh;
    // Y con línea de visión (las rocas y bloques tapan)
    const los = (z) => !this.world.tallOnSegment(p.x, p.y, z.x, z.y, -2);
    const cands = [];
    for (const z of this.zombies) {
      const d = dist2(p.x, p.y, z.x, z.y);
      if (d < r2 && visible(z)) cands.push([d, z]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    for (const [d, z] of cands) {
      if (los(z)) { bd = d; best = z; break; }
    }
    // Histéresis: mantener el objetivo actual si sigue siendo razonable
    const cur = p.target;
    if (cur && !cur.dead && best && cur !== best) {
      const cd = dist2(p.x, p.y, cur.x, cur.y);
      if (cd < r2 && cd < bd * 1.35 && visible(cur) && los(cur)) return cur;
    }
    return best;
  }

  _fire() {
    const p = this.player;
    let base = p.aim;
    const t = p.target;
    if (t) {
      // Apuntado predictivo sencillo
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      const tt = d / p.bulletSpeed;
      base = Math.atan2(t.y + (t.vy || 0) * tt - p.y, t.x + (t.vx || 0) * tt - p.x);
    }
    const n = p.multishot;
    const spread = n > 1 ? Math.min(0.15 * (n - 1), 0.85) : 0;
    const mx = p.x + Math.cos(base) * (p.r + 14);
    const my = p.y + Math.sin(base) * (p.r + 14);
    for (let i = 0; i < n; i++) {
      const a = base + (n > 1 ? -spread / 2 + (spread * i) / (n - 1) : 0) + rand(-0.03, 0.03);
      const fury = this.buffActive("fury");
      const b = new Bullet(mx, my, a, p.bulletSpeed * rand(0.97, 1.03), p.damage * (fury ? 2 : 1), p.pierce, p.range);
      b.fury = fury;
      b.crit = Math.random() < p.crit;
      this.bullets.push(b);
    }
    p.muzzle = 0.05;
    p.recoil = 5;
    this.addTrauma(0.05 + 0.015 * n);
    for (let i = 0; i < 3; i++) {
      const a = base + rand(-0.5, 0.5);
      const s = rand(120, 320);
      this._particle(mx, my, Math.cos(a) * s, Math.sin(a) * s, rand(0.06, 0.14), rand(2, 3.5), "#ffd27a", { glow: true, drag: 10 });
    }
    this.sfx.shoot();
  }

  _hitZombie(z, b) {
    const dmg = Math.max(1, Math.round(b.damage * rand(0.9, 1.1) * (b.crit ? 2 : 1)));
    z.hp -= dmg;
    z.flash = 0.08;
    const sp = Math.hypot(b.vx, b.vy) || 1;
    const nx = b.vx / sp, ny = b.vy / sp;
    const kb = (b.crit ? 280 : 170) / z.mass;
    z.kx += nx * kb;
    z.ky += ny * kb;
    this._text(z.x, z.y - z.r - 4, b.crit ? `${dmg}!` : `${dmg}`, b.crit ? "#ffe066" : "#ffffff", b.crit ? 22 : 15);
    for (let i = 0; i < 4; i++) {
      const a = Math.atan2(ny, nx) + rand(-0.7, 0.7);
      const s = rand(80, 260);
      this._particle(z.x, z.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.45), rand(2, 4), i % 2 ? "#d23a4f" : "#5fb38c");
    }
    this.sfx.hit();
    if (z.hp <= 0) this._killZombie(z, nx, ny);
  }

  _killZombie(z, nx = 0, ny = 0) {
    if (z.dead) return;
    z.dead = true;
    this.corpses.push({
      kind: "zombie", type: z.type, def: z.def, x: z.x, y: z.y, r: z.r, face: z.angle,
      dir: nx >= 0 ? 1 : -1, vx: nx * 90, vy: ny * 60, t: 0, big: z.big,
    });
    if (this.corpses.length > 40) this.corpses.shift();
    if (z.type === "brute") this.hitStop = 0.06;
    this.kills++;
    this.score += z.score * (1 + (this.wave - 1) * 0.1);

    let v = z.xp;
    while (v > 0) {
      const val = v >= 5 ? 5 : 1;
      this.orbs.push(new Orb(z.x + rand(-6, 6), z.y + rand(-6, 6), val));
      v -= val;
    }

    const big = z.type === "brute";
    const n = big ? 34 : 16;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const s = rand(60, big ? 420 : 300);
      const bias = 140;
      const colors = ["#c8304a", "#ef6a6a", "#4fa07e", z.def.skin];
      this._particle(z.x, z.y, Math.cos(a) * s + nx * bias, Math.sin(a) * s + ny * bias, rand(0.3, 0.8), rand(2.5, big ? 7 : 5), colors[i % 4], { drag: 5 });
    }
    this._particle(z.x, z.y, 0, 0, 0.12, z.r * 1.2, "#ffb07a", { glow: true, shrink: true });
    this.decals.push(new Decal(z.x + nx * 8, z.y + ny * 8, z.r * 1.4, Math.random() < 0.5 ? "#c23a50" : "#4f9f80"));
    if (this.decals.length > LIMITS.decals) this.decals.shift();

    this.addTrauma(big ? 0.35 : 0.06);
    this.sfx.zombieDeath(big);
  }

  _damagePlayer(z, nx, ny) {
    const p = this.player;
    if (p.invuln > 0 || !p.alive) return;
    p.hp -= z.damage;
    p.invuln = PLAYER.invuln;
    this.hurtFlash = 1;
    this.addTrauma(0.5);
    this.sfx.hurt();
    this._text(p.x, p.y - p.r - 8, `-${z.damage}`, "#ff4a4a", 20);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU;
      const s = rand(80, 260);
      this._particle(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.25, 0.5), rand(2, 4), "#d23a4f");
    }
    // Empujar al zombi y un poco al jugador
    z.kx -= nx * 420 / z.mass;
    z.ky -= ny * 420 / z.mass;
    p.vx += nx * 160;
    p.vy += ny * 160;
    if (p.hp <= 0) this._die();
  }

  _die() {
    const p = this.player;
    this.corpses.push({ kind: "player", x: p.x, y: p.y, r: p.r, face: p.aim, dir: Math.cos(p.aim) >= 0 ? -1 : 1, vx: 0, vy: 0, t: 0, keep: true });
    p.hp = 0;
    p.alive = false;
    p.target = null;
    this.state = "dying";
    this.deathTimer = 1.5;
    this.trauma = 1;
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * TAU;
      const s = rand(80, 520);
      this._particle(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.5, 1.4), rand(3, 7), i % 3 ? "#c8304a" : "#f2b632", { drag: 3 });
    }
    this.decals.push(new Decal(p.x, p.y, 34, "#b8304a"));
    this.sfx.gameOver();
  }

  addTrauma(v) {
    this.trauma = Math.min(1, this.trauma + v);
  }

  // ------------------------------------------------------------ experiencia
  _addXp(v) {
    this.xp += v;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = xpForLevel(this.level);
      this.pendingLevels++;
    }
  }

  _triggerLevelUp() {
    this.pendingLevels--;
    const choices = rollUpgrades(this.player, 3);
    this.sfx.levelUp();
    if (choices.length === 0) {
      this.player.heal(this.player.maxHp * 0.3);
      return;
    }
    this.state = "levelup";
    if (this.onLevelUp) this.onLevelUp(choices, this.level - this.pendingLevels);
  }

  chooseUpgrade(upgrade) {
    const p = this.player;
    applyUpgrade(p, upgrade);
    this._text(p.x, p.y - p.r - 14, upgrade.name, "#ffffff", 17);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU;
      this._particle(p.x, p.y, Math.cos(a) * 260, Math.sin(a) * 260, 0.5, 4, upgrade.color, { glow: true, drag: 5 });
    }
    p.invuln = Math.max(p.invuln, 1.0); // respiro tras elegir
    this.state = "playing";
    if (this.pendingLevels > 0) this._triggerLevelUp();
  }

  // ----------------------------------------------------------- actualizar
  _updateZombies(dt) {
    const p = this.player;
    const zs = this.zombies;
    const far2 = Math.pow(Math.max(this.view.w, this.view.h) * 1.4 + 200, 2);

    for (const z of zs) {
      const ox = z.x, oy = z.y;
      if (p.alive) z.update(dt, p);
      else { z.kx *= 0.9; z.ky *= 0.9; z.flash -= dt; }
      z.vx = (z.x - ox) / (dt || 1);
      z.vy = (z.y - oy) / (dt || 1);

      // Recolocar zombis que se quedan muy lejos
      if (dist2(z.x, z.y, p.x, p.y) > far2) {
        const e = this._edgePoint();
        z.x = e.x;
        z.y = e.y;
      }
    }

    // Separación entre zombis (evita que se amontonen en un punto)
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const rr = a.r + b.r;
        if (dx > rr || dx < -rr || dy > rr || dy < -rr) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const overlap = (rr - d) * 0.5;
        const nx = dx / d, ny = dy / d;
        const tm = a.mass + b.mass;
        a.x -= nx * overlap * (b.mass / tm) * 2;
        a.y -= ny * overlap * (b.mass / tm) * 2;
        b.x += nx * overlap * (a.mass / tm) * 2;
        b.y += ny * overlap * (a.mass / tm) * 2;
      }
    }

    // Obstáculos del escenario
    for (const z of zs) this.world.resolve(z, z.r);

    // Contacto con el jugador
    if (!p.alive) return;
    for (const z of zs) {
      const dx = z.x - p.x, dy = z.y - p.y;
      const rr = z.r + p.r;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 1;
        const nx = dx / d, ny = dy / d;
        if (d2 < (rr - 3) * (rr - 3)) this._damagePlayer(z, nx, ny);
        if (!p.alive) return;
        z.x = p.x + nx * rr;
        z.y = p.y + ny * rr;
      }
    }
  }

  _updateBullets(dt) {
    const zs = this.zombies;
    for (const b of this.bullets) {
      b.update(dt);
      if (!b.dead && this.world.tallOnSegment(b.px, b.py, b.x, b.y, b.r)) {
        b.dead = true;
        for (let i = 0; i < 4; i++) {
          const a = Math.atan2(-b.vy, -b.vx) + rand(-0.9, 0.9);
          const s = rand(60, 200);
          this._particle(b.x, b.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.4), rand(2, 4), "#e9dccb", { drag: 6 });
        }
        continue;
      }
      if (b.dead) continue;
      for (const z of zs) {
        if (z.dead || b.hit.has(z)) continue;
        const rr = z.r + b.r;
        if (segDist2(b.px, b.py, b.x, b.y, z.x, z.y) < rr * rr) {
          b.hit.add(z);
          this._hitZombie(z, b);
          if (b.pierce > 0) {
            b.pierce--;
            b.damage *= 0.85;
          } else {
            b.dead = true;
            break;
          }
        }
      }
    }
    compact(this.bullets);
    compact(this.zombies);
  }

  _updateOrbs(dt) {
    const p = this.player;
    this.streakTimer -= dt;
    if (this.streakTimer <= 0) this.pickupStreak = 0;
    for (const o of this.orbs) {
      const d = o.update(dt, p);
      if (p.alive && d < p.r + o.r + 4) {
        o.dead = true;
        this._addXp(o.value);
        this.crystals += o.value;
        this.totalCrystals += o.value;
        this.pickupStreak++;
        this.streakTimer = 0.8;
        this.sfx.pickup(this.pickupStreak);
        this._particle(o.x, o.y, 0, 0, 0.15, o.r * 2.4, o.value >= 5 ? "#ffd84a" : "#49e0c3", { glow: true, shrink: true });
      }
    }
    compact(this.orbs);
  }

  _updateFx(dt) {
    for (const c of this.corpses) {
      c.t += dt;
      const k = Math.max(0, 1 - c.t * 3);
      c.x += c.vx * k * dt;
      c.y += c.vy * k * dt;
      if (!c.keep && c.t > 1.7) c.dead = true;
    }
    compact(this.corpses);
    for (const pt of this.particles) pt.update(dt);
    compact(this.particles);
    for (const t of this.texts) t.update(dt);
    compact(this.texts);
    this.banner.t -= dt;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const s = this.trauma * this.trauma * 16;
    this.shakeX = rand(-1, 1) * s;
    this.shakeY = rand(-1, 1) * s;
  }

  _updateCamera(dt) {
    const p = this.player;
    const k = damp(7, dt);
    this.cam.x += (p.x + p.vx * 0.18 - this.cam.x) * k;
    this.cam.y += (p.y + p.vy * 0.18 - this.cam.y) * k;
  }

  _particle(x, y, vx, vy, life, size, color, opts) {
    if (this.particles.length >= LIMITS.particles) this.particles.shift();
    this.particles.push(new Particle(x, y, vx, vy, life, size, color, opts));
  }

  _text(x, y, text, color, size) {
    if (this.texts.length >= LIMITS.texts) this.texts.shift();
    this.texts.push(new FloatingText(x, y, text, color, size));
  }
}
