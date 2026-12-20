// Lógica principal: estado, oleadas, combate, experiencia y niveles.
import { PLAYER, MAX_ALIVE, SAW_R, waveConfig, xpForLevel, playerPower, expectedPower } from "./config.js";
import { EVENTS, BOSS_NAMES, rollEvent, applyEvent } from "./events.js";
import { Player, Zombie, Bullet, Orb, Particle, FloatingText, Decal } from "./entities.js";
import { rollUpgrades, applyUpgrade } from "./upgrades.js";
import { itemState } from "./shop.js";
import { World } from "./world.js";
import { BIOMES, biomeForWave } from "./biomes.js";
import { SODAS, SODA_MAX } from "./sodas.js";
import { TAU, clamp, damp, dist2, pickWeighted, rand, randInt } from "./utils.js";

// Frases al cambiar la hora del día (ver DAYTIME en render.js)
const TIME_LINES = { 2: "Sale el sol sobre las ruinas", 4: "Cae la tarde…", 7: "Anochece. No te alejes de la luz." };
const STAINS = ["#a8364a", "#6f8a3e", "#7b5a3c", "#8a3a52"];
const LIMITS = { particles: 360, texts: 50, decals: 110 };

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
    this.hazards = []; // ácido en vuelo, bombas, golpes del jefe, molotovs (con aviso en el suelo)
    this.puddles = []; // charcos de ácido (te dañan) y fuego (daña a los zombis)
    this.rings = []; // ondas expansivas (solo visual)
    this.crates = []; // cajas de suministros
    this.event = null; // evento de la oleada actual
    this.boss = null;
    this.bossPending = false;
    this.shellT = 0;
    this.crateT = 0;
    this.molotovT = 3;
    this.acidTick = 0;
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
      this._updateExtras(sdt);
      this._updateCrates(sdt);
    }

    this._updateZombies(sdt);
    this._updateBullets(sdt);
    this._updateHazards(sdt);
    this._updateOrbs(sdt);
    this._updateFx(sdt);
    this._updateCamera(dt);

    if (this.zoneFade) this._updateZoneFade(dt);
    if (this.state === "playing" && this.pendingLevels > 0) this._triggerLevelUp();
  }

  // --------------------------------------------------------------- oleadas
  startWave(n) {
    this.wave = n;
    const cfg = waveConfig(n);
    // Dificultad adaptativa: si tu poder de fuego supera lo esperado, los zombis aguantan más
    const ratio = playerPower(this.player) / expectedPower(n);
    // Margen: dejamos que el jugador se sienta fuerte, pero un "build roto" ya no trivializa las oleadas altas.
    const ramp = Math.min(1, Math.max(0, (n - 4) / 8));
    const excess = ratio / 1.6;
    if (excess > 1 && ramp > 0) cfg.hpMul *= Math.min(4, Math.pow(excess, 0.55 * ramp));
    this.event = rollEvent(n, this.lastEvent, cfg.boss);
    this.lastEvent = this.event;
    if (this.event) applyEvent(this.event, cfg);
    this.reward = cfg.reward || 1;
    this.waveCfg = cfg;
    this.bossPending = cfg.boss;
    this.shellT = 3;
    this.crateT = Math.random() < 0.5 ? rand(6, 16) : -1;
    if (this.event === "supplies") for (let i = 0; i < 3; i++) this._spawnCrate();
    this.toSpawn = this.waveCfg.count;
    this.bigToSpawn = this.waveCfg.extraBrutes;
    this.spawnTimer = 1.0;
    this.cleared = false;
    const ev = this.event && EVENTS[this.event];
    const sub = cfg.boss
      ? "¡Se acerca el jefe de la zona!"
      : ev ? `${ev.name}: ${ev.sub}`
      : this.bigToSpawn ? "¡Se acercan brutos gigantes!"
      : n % 10 === 1 ? `Zona ${this.zone + 1}: ${this.world.biome.name}`
      : TIME_LINES[(n - 1) % 10] || "";
    this._banner(`OLEADA ${n}`, sub, ev ? 3.2 : 2.6);
    this.sfx.waveStart();
  }

  _banner(text, sub, t) {
    this.banner = { text, sub, t, max: t };
  }

  _updateWaves(dt) {
    const cfg = this.waveCfg;
    const p = this.player;
    if (!this.cleared) {
      // Jefe de zona
      if (this.bossPending && cfg.count - this.toSpawn >= cfg.count * 0.35) this._spawnBoss();
      // Bombardeo: proyectiles que caen cerca de ti, con aviso
      if (this.event === "bombing") {
        this.shellT -= dt;
        if (this.shellT <= 0) {
          this.shellT = rand(0.8, 1.5);
          const a = Math.random() * TAU, rr = rand(0, 120);
          this.hazards.push({
            kind: "shell", x: p.x + p.vx * 0.7 + Math.cos(a) * rr, y: p.y + p.vy * 0.7 + Math.sin(a) * rr,
            t: 0, dur: 1.25, r: 85, dmgP: Math.round(18 * cfg.damageMul), dmgZ: 40 * cfg.hpMul,
          });
        }
      }
      // Caja de suministros ocasional
      if (this.crateT > 0) {
        this.crateT -= dt;
        if (this.crateT <= 0) this._spawnCrate();
      }
    }
    if (this.toSpawn > 0 || this.bigToSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.zombies.length < MAX_ALIVE) {
        const k = this._spawnGroup();
        this.spawnTimer = cfg.interval * rand(0.7, 1.3) * k;
      }
    } else if (this.zombies.length === 0 && !this.bossPending) {
      if (!this.cleared) {
        this.cleared = true;
        this.event = null;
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
      this.hazards.length = 0;
      this.puddles.length = 0;
      this.crates.length = 0;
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

  /** Genera un grupo de zombis. Devuelve un multiplicador para la espera hasta el siguiente. */
  _spawnGroup() {
    const cfg = this.waveCfg;
    if (cfg.ring && this.toSpawn > 4 && Math.random() < 0.4) {
      // Emboscada: un anillo completo alrededor del jugador
      const p = this.player;
      const n = Math.min(this.toSpawn, 8 + cfg.groupMax);
      const R = Math.hypot(this.view.w, this.view.h) / 2 + 30;
      const a0 = Math.random() * TAU;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * TAU;
        this._addZombie(new Zombie(pickWeighted(cfg.weights), p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, cfg));
        this.toSpawn--;
      }
      return 4;
    }
    const pos = this._edgePoint();
    if (this.bigToSpawn > 0 && this.toSpawn <= cfg.count * 0.6) {
      this._addZombie(new Zombie("brute", pos.x, pos.y, { ...cfg, big: true }));
      this.bigToSpawn--;
      return 1;
    }
    if (this.toSpawn <= 0) return 1;
    const type = pickWeighted(cfg.weights);
    let size = type === "brute" ? 1 : randInt(1, cfg.groupMax);
    if (type === "runner") size += 1;
    for (let i = 0; i < size && this.toSpawn > 0; i++) {
      this._addZombie(new Zombie(type, pos.x + rand(-45, 45), pos.y + rand(-45, 45), cfg));
      this.toSpawn--;
    }
    return 1;
  }

  _spawnBoss() {
    this.bossPending = false;
    const cfg = this.waveCfg;
    const pos = this._edgePoint();
    const z = new Zombie("boss", pos.x, pos.y, cfg);
    z.maxHp = z.hp = Math.round(z.def.hp * cfg.hpMul * (1 + this.zone * 0.25));
    z.name = BOSS_NAMES[this.zone % BOSS_NAMES.length];
    z.cd = 2.5;
    this._addZombie(z);
    this.boss = z;
    this._banner("¡JEFE!", z.name, 3);
    this.sfx.roar();
    this.addTrauma(0.6);
  }

  _spawnCrate() {
    const p = this.player;
    const a = Math.random() * TAU, d = rand(260, 470);
    const c = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, t: 0, life: 20, dead: false };
    this.world.resolve(c, 30);
    this.crates.push(c);
  }

  _addZombie(z) {
    this.world.resolve(z, z.r);
    this.zombies.push(z);
  }

  // --------------------------------------------------------------- combate
  _findTarget() {
    const p = this.player;
    const range = p.range * (this.event === "fog" ? 0.62 : 1);
    const r2 = range * range;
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
    this.addTrauma(0.03, 0.14);
    const sparks = p.fireInterval < 0.12 ? 1 : 3;
    for (let i = 0; i < sparks; i++) {
      const a = base + rand(-0.5, 0.5);
      const s = rand(120, 320);
      this._particle(mx, my, Math.cos(a) * s, Math.sin(a) * s, rand(0.06, 0.14), rand(2, 3.5), "#ffd27a", { glow: true, drag: 10 });
    }
    // nubecita de humo de tinta en la boca del cañón
    if (Math.random() < Math.min(0.7, p.fireInterval * 2.5) && this.particles.length < 260) {
      const a = base + rand(-0.4, 0.4);
      this._particle(mx + Math.cos(base) * 6, my + Math.sin(base) * 6, Math.cos(a) * 60 + p.vx * 0.5, Math.sin(a) * 60 - 25 + p.vy * 0.5,
        rand(0.35, 0.5), rand(4, 6.5), "#f3ead6", { puff: true, gravity: false, drag: 5, shrink: false, z: 22 });
    }
    this.sfx.shoot();
  }

  _hitZombie(z, b) {
    const sp = Math.hypot(b.vx, b.vy) || 1;
    this._damageZombie(z, b.damage * rand(0.9, 1.1) * (b.crit ? 2 : 1), b.vx / sp, b.vy / sp, b.crit ? 280 : 170, b.crit);
  }

  /** Daño genérico a un zombi (balas, sierras, explosiones, fuego). */
  _damageZombie(z, amount, nx, ny, kb = 170, crit = false, quiet = false) {
    if (z.dead) return;
    const dmg = Math.max(1, Math.round(amount));
    z.hp -= dmg;
    z.flash = 0.08;
    z.kx += (nx * kb) / z.mass;
    z.ky += (ny * kb) / z.mass;
    // con mucha cadencia, solo se muestran algunos números para no tapar la acción
    if (!quiet && (crit ? this.texts.length < 40 : this.texts.length < 14)) {
      this._text(z.x, z.y - z.r - 4, crit ? `${dmg}!` : `${dmg}`, crit ? "#ffe066" : "#ffffff", crit ? 22 : 15);
    }
    const splats = quiet ? 1 : this.particles.length > 220 ? 1 : this.particles.length > 120 ? 2 : 4;
    for (let i = 0; i < splats; i++) {
      const a = Math.atan2(ny, nx) + rand(-0.7, 0.7);
      const s = rand(80, 260);
      this._particle(z.x, z.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.45), rand(2, 4), i % 2 ? "#d23a4f" : "#5fb38c");
    }
    if (!quiet) this.sfx.hit();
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
    if (z.type === "bloater") {
      // Revienta: daña a todo lo que esté cerca (también a otros zombis: ¡reacciones en cadena!)
      this.hazards.push({
        kind: "boom", x: z.x, y: z.y, t: 0, dur: 0.12, r: 105,
        dmgP: Math.round(z.damage * 1.6), dmgZ: 45 * this.waveCfg.hpMul,
      });
    }
    if (z === this.boss) {
      this.boss = null;
      const bonus = Math.round(30 + this.wave * 3);
      this.crystals += bonus;
      this.totalCrystals += bonus;
      this._banner("¡JEFE DERROTADO!", `+${bonus} cristales`, 2.6);
      this.hitStop = 0.18;
      this.addTrauma(1);
      this.rings.push({ x: z.x, y: z.y, t: 0, life: 0.6, r: 260, color: "#ffd84a" });
    }

    let v = Math.round(z.xp * (this.reward || 1));
    while (v > 0) {
      const val = v >= 5 ? 5 : 1;
      this.orbs.push(new Orb(z.x + rand(-6, 6), z.y + rand(-6, 6), val));
      v -= val;
    }

    const big = z.type === "brute" || z.type === "boss";
    const n = big ? 34 : 16;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const s = rand(60, big ? 420 : 300);
      const bias = 140;
      const colors = ["#c8304a", "#ef6a6a", "#4fa07e", z.def.skin];
      this._particle(z.x, z.y, Math.cos(a) * s + nx * bias, Math.sin(a) * s + ny * bias, rand(0.3, 0.8), rand(2.5, big ? 7 : 5), colors[i % 4], { drag: 5 });
    }
    this._particle(z.x, z.y, 0, 0, 0.12, z.r * 1.2, "#ffb07a", { glow: true, shrink: true });
    // mancha de pintura/lodo que se desvanece despacio
    const stain = new Decal(z.x + nx * 8, z.y + ny * 8, z.r * 1.4, STAINS[(Math.random() * STAINS.length) | 0]);
    stain.life = 16;
    this.decals.push(stain);
    if (this.decals.length > LIMITS.decals) this.decals.shift();

    if (big) this.addTrauma(0.35);
    else this.addTrauma(0.05, 0.22);
    this.sfx.zombieDeath(big);
  }

  _damagePlayer(z, nx, ny) {
    const p = this.player;
    if (p.invuln > 0 || !p.alive) return;
    if (z.state === "dash") {
      // la embestida se frena al chocar contigo
      z.state = z.type === "boss" ? "walk" : "stun";
      z.stateT = 0.8;
    }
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

  /** Temblor de pantalla. `cap` limita lo que pueden sumar los eventos pequeños y frecuentes
   *  (disparos, bajas normales) para que con mucha cadencia la pantalla no tiemble sin parar. */
  addTrauma(v, cap = 1) {
    if (this.trauma >= cap) return;
    this.trauma = Math.min(cap, this.trauma + v);
  }

  // ------------------------------------------------- acciones de los zombis
  /** ¿Está el zombi en pantalla y con línea de visión hacia el jugador? */
  canSee(z) {
    const p = this.player;
    if (Math.abs(z.x - this.cam.x) > this.view.w / 2 || Math.abs(z.y - this.cam.y) > this.view.h / 2) return false;
    return !this.world.tallOnSegment(z.x, z.y, p.x, p.y, -2);
  }

  /** El escupidor lanza una bola de ácido a donde vas a estar. */
  spit(z) {
    const p = this.player;
    this.hazards.push({
      kind: "glob", sx: z.x, sy: z.y, x: p.x + p.vx * 0.55 + rand(-25, 25), y: p.y + p.vy * 0.55 + rand(-25, 25),
      t: 0, dur: 0.85, r: 44, dmgP: z.damage, acid: 4 * this.waveCfg.damageMul,
    });
    this.sfx.spit();
  }

  /** Aviso visual y sonoro de un ataque fuerte. */
  warn(x, y) {
    this._text(x, y - 40, "!", "#ffd84a", 30);
    this.sfx.warn();
  }

  killZombie(z) {
    this._killZombie(z, 0, 0);
  }

  /** Inteligencia del jefe. Devuelve el multiplicador de velocidad de este fotograma. */
  bossAI(z, dt, d, dx, dy) {
    if (z.state === "walk") {
      if (z.cd <= 0) {
        const enraged = z.hp < z.maxHp * 0.5;
        const opts = d < 230 ? ["slam", "slam", "vomit", "summon"] : ["vomit", "charge", "charge", "summon", "slam"];
        const atk = opts[Math.floor(Math.random() * opts.length)];
        z.state = atk;
        z.stateT = atk === "slam" ? 0.95 : atk === "charge" ? 0.9 : 0.6;
        z.cd = enraged ? rand(1.3, 2) : rand(2.2, 3.1);
        if (atk === "slam") {
          this.hazards.push({ kind: "slam", x: z.x, y: z.y, t: 0, dur: 0.95, r: 200, dmgP: Math.round(z.damage * 1.2) });
        }
        this.warn(z.x, z.y - z.r);
      }
      return 1;
    }
    z.stateT -= dt;
    switch (z.state) {
      case "charge":
        if (z.stateT > 0.3) z.dashA = Math.atan2(dy, dx);
        if (z.stateT <= 0) {
          z.state = "dash";
          z.stateT = 0.8;
          this.sfx.charge();
        }
        return 0;
      case "dash":
        if (z.stateT <= 0) z.state = "walk";
        return 540 / z.speed;
      case "vomit":
        if (z.stateT <= 0) {
          z.state = "walk";
          const p = this.player;
          for (let i = 0; i < 7; i++) {
            const a = Math.random() * TAU, rr = i === 0 ? 0 : rand(50, 170);
            this.hazards.push({
              kind: "glob", sx: z.x, sy: z.y - 30, x: p.x + p.vx * 0.5 + Math.cos(a) * rr, y: p.y + p.vy * 0.5 + Math.sin(a) * rr,
              t: 0, dur: rand(0.8, 1.2), r: 44, dmgP: Math.round(z.damage * 0.6), acid: 4 * this.waveCfg.damageMul,
            });
          }
          this.sfx.spit();
        }
        return 0;
      case "summon":
        if (z.stateT <= 0) {
          z.state = "walk";
          const n = 4 + this.zone;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * TAU;
            this._addZombie(new Zombie("runner", z.x + Math.cos(a) * (z.r + 30), z.y + Math.sin(a) * (z.r + 30), this.waveCfg));
          }
          this.rings.push({ x: z.x, y: z.y, t: 0, life: 0.4, r: z.r + 60, color: "#8fbf5a" });
          this.sfx.roar();
        }
        return 0;
      default:
        if (z.stateT <= 0) z.state = "walk";
        return 0;
    }
  }

  /** Daño al jugador que no viene de un contacto (ácido, explosiones...). */
  _hurtPlayer(amount, x, y, invuln = true, knock = 0) {
    const p = this.player;
    if (!p.alive || (invuln && p.invuln > 0)) return;
    const dmg = Math.max(1, Math.round(amount));
    p.hp -= dmg;
    if (invuln) p.invuln = PLAYER.invuln;
    this.hurtFlash = Math.max(this.hurtFlash, invuln ? 1 : 0.45);
    this.addTrauma(invuln ? 0.45 : 0.12);
    this.sfx.hurt();
    this._text(p.x, p.y - p.r - 8, `-${dmg}`, "#ff4a4a", invuln ? 20 : 15);
    if (knock) {
      const d = Math.hypot(p.x - x, p.y - y) || 1;
      p.vx += ((p.x - x) / d) * knock;
      p.vy += ((p.y - y) / d) * knock;
    }
    if (p.hp <= 0) this._die();
  }

  /** Explosión: daña al jugador y a los zombis dentro del radio. */
  _explode(x, y, r, dmgP, dmgZ, color = "#ff8a3d") {
    const p = this.player;
    if (dmgP > 0 && dist2(p.x, p.y, x, y) < (r + p.r) ** 2) this._hurtPlayer(dmgP, x, y, true, 260);
    if (dmgZ > 0) {
      for (const z of this.zombies) {
        if (z.dead || z === this.boss) continue;
        const dx = z.x - x, dy = z.y - y;
        if (dx * dx + dy * dy < (r + z.r) ** 2) {
          const d = Math.hypot(dx, dy) || 1;
          this._damageZombie(z, dmgZ, dx / d, dy / d, 420);
        }
      }
    }
    this.rings.push({ x, y, t: 0, life: 0.35, r, color, pow: true });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, sp = rand(80, 420);
      this._particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.3, 0.7), rand(3, 7), i % 3 ? color : "#3a3335", { drag: 4 });
    }
    const scorch = new Decal(x, y, r * 0.45, "#3a3335");
    scorch.alpha = scorch.base = 0.3;
    scorch.life = 20;
    this.decals.push(scorch);
    this.addTrauma(0.4);
    this.sfx.explosion();
  }

  _updateHazards(dt) {
    const p = this.player;
    for (const h of this.hazards) {
      h.t += dt;
      if (h.t < h.dur) continue;
      h.dead = true;
      switch (h.kind) {
        case "glob":
          if (dist2(p.x, p.y, h.x, h.y) < (h.r + p.r * 0.5) ** 2) this._hurtPlayer(h.dmgP, h.x, h.y);
          this.puddles.push({ kind: "acid", x: h.x, y: h.y, r: h.r, t: 0, life: 3.5, dps: h.acid });
          for (let i = 0; i < 10; i++) {
            const a = Math.random() * TAU, sp = rand(60, 200);
            this._particle(h.x, h.y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.3, 0.5), rand(2, 4), "#9be33a", { drag: 5 });
          }
          this.sfx.splat();
          break;
        case "shell":
        case "boom":
          this._explode(h.x, h.y, h.r, h.dmgP, h.dmgZ);
          break;
        case "slam":
          if (dist2(p.x, p.y, h.x, h.y) < (h.r + p.r) ** 2) this._hurtPlayer(h.dmgP, h.x, h.y, true, 380);
          this.rings.push({ x: h.x, y: h.y, t: 0, life: 0.45, r: h.r, color: "#c9b28a" });
          this.addTrauma(0.6);
          this.sfx.explosion();
          break;
        case "molotov":
          this.puddles.push({ kind: "fire", x: h.x, y: h.y, r: h.r, t: 0, life: h.life, dps: h.dps });
          this.sfx.splat();
          break;
      }
    }
    compact(this.hazards);

    // Charcos: el ácido te quema si estás dentro; el fuego quema a los zombis
    this.acidTick -= dt;
    const tick = this.acidTick <= 0;
    if (tick) this.acidTick = 0.4;
    for (const pd of this.puddles) {
      pd.t += dt;
      if (pd.t >= pd.life) pd.dead = true;
      if (pd.kind === "acid") {
        if (tick && p.alive && dist2(p.x, p.y, pd.x, pd.y) < (pd.r * 0.9) ** 2) this._hurtPlayer(pd.dps * 0.4, pd.x, pd.y, false);
      } else {
        for (const z of this.zombies) {
          if (!z.dead && dist2(z.x, z.y, pd.x, pd.y) < (pd.r + z.r * 0.5) ** 2) {
            this._damageZombie(z, pd.dps * dt, 0, 0, 0, false, true);
          }
        }
      }
    }
    compact(this.puddles);
    compact(this.zombies);

    for (const rg of this.rings) {
      rg.t += dt;
      if (rg.t >= rg.life) rg.dead = true;
    }
    compact(this.rings);
  }

  /** Armas extra de las mejoras: sierras orbitales y molotovs automáticos. */
  _updateExtras(dt) {
    const p = this.player;
    if (p.saws > 0) {
      const fury = this.buffActive("fury") ? 2 : 1;
      for (let i = 0; i < p.saws; i++) {
        const a = this.clock * 3.4 + (i / p.saws) * TAU;
        const bx = p.x + Math.cos(a) * SAW_R, by = p.y + Math.sin(a) * SAW_R * 0.75;
        for (const z of this.zombies) {
          if (z.dead || z.sawCd > 0) continue;
          const dx = z.x - bx, dy = z.y - by;
          if (dx * dx + dy * dy < (z.r + 13) ** 2) {
            z.sawCd = 0.3;
            const d = Math.hypot(z.x - p.x, z.y - p.y) || 1;
            this._damageZombie(z, p.damage * 0.85 * fury, (z.x - p.x) / d, (z.y - p.y) / d, 220);
            this._particle(bx, by, rand(-120, 120), rand(-120, 120), 0.15, 3, "#ffe066", { glow: true, drag: 8 });
          }
        }
      }
      compact(this.zombies);
    }
    if (p.molotov > 0) {
      this.molotovT -= dt;
      if (this.molotovT <= 0) {
        const r2 = p.range * p.range;
        const cands = this.zombies.filter((z) => !z.dead && dist2(z.x, z.y, p.x, p.y) < r2);
        if (cands.length) {
          const z = cands[Math.floor(Math.random() * cands.length)];
          const lv = p.molotov;
          this.hazards.push({
            kind: "molotov", sx: p.x, sy: p.y, x: z.x + z.vx * 0.5, y: z.y + z.vy * 0.5, t: 0, dur: 0.6,
            r: 52 + lv * 8, life: 2.4 + lv * 0.4, dps: p.damage * 1.4,
          });
          this.molotovT = Math.max(1.6, 5.4 - lv * 0.8);
        } else this.molotovT = 0.5;
      }
    }
  }

  _updateCrates(dt) {
    const p = this.player;
    for (const c of this.crates) {
      c.t += dt;
      c.life -= dt;
      if (c.life <= 0) c.dead = true;
      if (c.dead || !p.alive) continue;
      if (dist2(p.x, p.y, c.x, c.y) < (p.r + 26) ** 2) {
        c.dead = true;
        const cr = Math.round((6 + this.wave * 2) * (this.reward || 1));
        this.crystals += cr;
        this.totalCrystals += cr;
        let msg = `+${cr} cristales`;
        const roll = Math.random();
        if (roll < 0.4) {
          const opts = SODAS.filter((sd) => (this.sodas[sd.id] || 0) < SODA_MAX);
          if (opts.length) {
            const sd = opts[Math.floor(Math.random() * opts.length)];
            this.addSoda(sd.id);
            msg = `¡${sd.name}!`;
          }
        } else if (roll < 0.65 && p.hp < p.maxHp) {
          p.heal(p.maxHp * 0.3);
          msg = "+30% vida";
        }
        this._text(c.x, c.y - 30, msg, "#ffd84a", 20);
        this.rings.push({ x: c.x, y: c.y, t: 0, life: 0.35, r: 60, color: "#ffd84a" });
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * TAU;
          this._particle(c.x, c.y, Math.cos(a) * 240, Math.sin(a) * 240, 0.4, 4, "#ffd84a", { glow: true, drag: 5 });
        }
        this.sfx.crate();
      }
    }
    compact(this.crates);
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
      if (p.alive) z.update(dt, p, this);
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
      if (!o.dead && p.alive && d < p.r + o.r + 4) {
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
    for (const d of this.decals) {
      d.age += dt;
      if (d.age > d.life - 6) {
        d.alpha = d.base * Math.max(0, (d.life - d.age) / 6);
        if (d.age >= d.life) d.dead = true;
      }
    }
    compact(this.decals);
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
