// Entidades del juego: jugador, zombis, balas, orbes, partículas y textos.
import { PLAYER, ZOMBIE_TYPES } from "./config.js";
import { TAU, damp, lerpAngle, rand } from "./utils.js";

export class Player {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.r = PLAYER.radius;
    this.maxHp = PLAYER.maxHp;
    this.hp = this.maxHp;
    this.speed = PLAYER.speed;
    this.damage = PLAYER.damage;
    this.fireInterval = PLAYER.fireInterval;
    this.bulletSpeed = PLAYER.bulletSpeed;
    this.range = PLAYER.range;
    this.pickupRadius = PLAYER.pickupRadius;
    this.multishot = 1;
    this.pierce = 0;
    this.crit = 0.05;
    this.regen = 0;
    this.magSize = PLAYER.magSize;
    this.ammo = this.magSize;
    this.reloadTime = PLAYER.reloadTime;
    this.reloadT = 0; // > 0 mientras recarga
    this.idleT = 0; // tiempo sin disparar
    this.upgrades = {};

    this.fireCd = 0;
    this.invuln = 0;
    this.aim = -Math.PI / 2; // ángulo del arma
    this.facing = -Math.PI / 2;
    this.muzzle = 0; // destello del cañón
    this.recoil = 0;
    this.walkPhase = 0;
    this.target = null;
    this.alive = true;
  }

  heal(amount) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  update(dt, move) {
    const spd = this.speed * (this.speedMul || 1);
    const tx = move.x * spd;
    const ty = move.y * spd;
    const k = damp(14, dt);
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const sp = Math.hypot(this.vx, this.vy);
    if (sp > 10) {
      this.facing = Math.atan2(this.vy, this.vx);
      this.walkPhase += sp * dt * 0.06;
    }
    const desired = this.target ? Math.atan2(this.target.y - this.y, this.target.x - this.x) : this.facing;
    this.aim = lerpAngle(this.aim, desired, damp(22, dt));

    if (this.regen > 0 && this.hp < this.maxHp) this.heal(this.regen * dt);
    this.fireCd -= dt;
    this.invuln -= dt;
    this.muzzle -= dt;
    this.recoil *= 1 - damp(18, dt);
  }
}

export class Zombie {
  constructor(type, x, y, wave) {
    const t = ZOMBIE_TYPES[type];
    this.type = type;
    this.def = t;
    this.x = x;
    this.y = y;
    this.r = t.radius * (wave.big ? 1.35 : 1);
    this.maxHp = Math.round(t.hp * wave.hpMul * (wave.big ? 3 : 1));
    this.hp = this.maxHp;
    this.speed = t.speed * wave.speedMul * rand(0.88, 1.12);
    this.damage = Math.round(t.damage * wave.damageMul * (wave.big ? 1.5 : 1));
    this.mass = t.mass * (wave.big ? 2.5 : 1);
    this.xp = t.xp * (wave.big ? 4 : 1);
    this.score = t.score * (wave.big ? 5 : 1);
    this.big = !!wave.big;
    this.kx = 0; // retroceso
    this.ky = 0;
    this.angle = 0;
    this.flash = 0;
    this.phase = Math.random() * TAU;
    this.dead = false;
  }

  update(dt, player) {
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy) || 1;
    let ax = dx / d;
    let ay = dy / d;
    this.phase += dt * (this.type === "runner" ? 14 : 5);
    if (this.type === "walker") {
      // Tambaleo característico
      const w = Math.sin(this.phase * 0.6) * 0.45;
      const c = Math.cos(w), s = Math.sin(w);
      [ax, ay] = [ax * c - ay * s, ax * s + ay * c];
    }
    this.x += (ax * this.speed + this.kx) * dt;
    this.y += (ay * this.speed + this.ky) * dt;
    const kd = 1 - damp(9, dt);
    this.kx *= kd;
    this.ky *= kd;
    this.angle = lerpAngle(this.angle, Math.atan2(dy, dx), damp(8, dt));
    this.flash -= dt;
  }
}

export class Bullet {
  constructor(x, y, angle, speed, damage, pierce, range) {
    this.x = x;
    this.y = y;
    this.px = x;
    this.py = y;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.damage = damage;
    this.pierce = pierce;
    this.life = (range * 1.35) / speed;
    this.r = 4;
    this.hit = new Set();
    this.dead = false;
  }

  update(dt) {
    this.px = this.x;
    this.py = this.y;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
}

export class Orb {
  constructor(x, y, value) {
    this.x = x;
    this.y = y;
    const a = Math.random() * TAU;
    const s = rand(60, 160);
    this.vx = Math.cos(a) * s;
    this.vy = Math.sin(a) * s;
    this.value = value;
    this.r = value >= 5 ? 8 : value >= 3 ? 6.5 : 5;
    this.t = Math.random() * 10;
    this.magnet = false;
    this.dead = false;
  }

  update(dt, player) {
    this.t += dt;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy) || 1;
    if (this.magnet || d < player.pickupRadius) {
      this.magnet = true;
      const pull = 900 + (1 - Math.min(d / player.pickupRadius, 1)) * 900;
      this.vx += (dx / d) * pull * dt;
      this.vy += (dy / d) * pull * dt;
      this.vx *= 1 - damp(4, dt);
      this.vy *= 1 - damp(4, dt);
      // Si está lejos (p. ej. aspirado al acabar la oleada), volar rápido hacia el jugador
      if (d > player.pickupRadius) {
        const sp = Math.max(Math.hypot(this.vx, this.vy), 650);
        this.vx = (dx / d) * sp;
        this.vy = (dy / d) * sp;
      }
    } else {
      this.vx *= 1 - damp(5, dt);
      this.vy *= 1 - damp(5, dt);
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    return d;
  }
}

export class Particle {
  constructor(x, y, vx, vy, life, size, color, opts = {}) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.life = life;
    this.maxLife = life;
    this.size = size;
    this.color = color;
    this.drag = opts.drag ?? 4;
    this.glow = !!opts.glow;
    this.shrink = opts.shrink ?? true;
    this.rot = Math.random() * TAU;
    this.vr = rand(-12, 12);
    // Altura sobre el suelo: las esquirlas saltan, caen y rebotan
    this.gravity = opts.gravity ?? !this.glow;
    this.z = opts.z ?? 14;
    this.vz = this.gravity ? (opts.vz ?? rand(60, 260)) : 0;
    this.dead = false;
  }

  update(dt) {
    this.rot += this.vr * dt;
    if (this.gravity) {
      this.vz -= 760 * dt;
      this.z += this.vz * dt;
      if (this.z < 0) {
        this.z = 0;
        this.vz *= -0.32;
        this.vx *= 0.55;
        this.vy *= 0.55;
        this.vr *= 0.5;
      }
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const k = 1 - damp(this.drag, dt);
    this.vx *= k;
    this.vy *= k;
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
}

export class FloatingText {
  constructor(x, y, text, color, size = 16) {
    this.x = x + rand(-6, 6);
    this.y = y;
    this.text = text;
    this.color = color;
    this.size = size;
    this.life = 0.8;
    this.maxLife = 0.8;
    this.vy = -70;
    this.dead = false;
  }

  update(dt) {
    this.y += this.vy * dt;
    this.vy *= 1 - damp(3, dt);
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
}

/** Mancha de sangre persistente sobre el suelo. */
export class Decal {
  constructor(x, y, size, color) {
    this.x = x;
    this.y = y;
    this.color = color;
    this.blobs = [];
    const n = 4 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const d = Math.random() * size * 0.9;
      this.blobs.push([Math.cos(a) * d, Math.sin(a) * d, size * rand(0.25, 0.6)]);
    }
    this.alpha = 0.55;
  }
}
