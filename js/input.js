// Entrada: joystick virtual (táctil) + botón de disparo, teclado y ratón.
import { clamp } from "./utils.js";

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export class Input {
  constructor(canvas, fireBtn) {
    this.canvas = canvas;
    this.fireBtn = fireBtn;
    this.keys = new Set();
    this.fireKey = false;
    this.fireMouse = false;
    this.fireTouch = new Set(); // ids de punteros sobre el botón
    this.enabled = false;
    this.isTouch = window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;

    // Joystick flotante
    this.joy = {
      active: false,
      id: null,
      radius: 62,
      baseX: 0, baseY: 0,
      knobX: 0, knobY: 0,
      vx: 0, vy: 0,
    };

    this._bind();
  }

  /** Posición de reposo del joystick (abajo a la izquierda). */
  restPosition(w, h) {
    const r = this.joy.radius;
    return { x: Math.max(r + 34, w * 0.16), y: h - r - 44 };
  }

  _bind() {
    const c = this.canvas;

    c.addEventListener("pointerdown", (e) => {
      if (!this.enabled) return;
      if (e.pointerType === "mouse") {
        if (e.button === 0) this.fireMouse = true;
        return;
      }
      // Táctil / lápiz: mitad izquierda = joystick flotante
      if (!this.joy.active && e.clientX < window.innerWidth * 0.6) {
        e.preventDefault();
        const j = this.joy;
        j.active = true;
        j.id = e.pointerId;
        j.baseX = j.knobX = e.clientX;
        j.baseY = j.knobY = e.clientY;
        j.vx = j.vy = 0;
        try { c.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
      }
    });

    c.addEventListener("pointermove", (e) => {
      const j = this.joy;
      if (!j.active || e.pointerId !== j.id) return;
      let dx = e.clientX - j.baseX;
      let dy = e.clientY - j.baseY;
      const d = Math.hypot(dx, dy);
      if (d > j.radius) {
        // El joystick "persigue" al dedo si se aleja mucho
        const over = d - j.radius;
        j.baseX += (dx / d) * over;
        j.baseY += (dy / d) * over;
        dx = e.clientX - j.baseX;
        dy = e.clientY - j.baseY;
      }
      j.knobX = j.baseX + dx;
      j.knobY = j.baseY + dy;
      const m = Math.hypot(dx, dy) / j.radius;
      const dead = 0.12;
      if (m < dead) { j.vx = j.vy = 0; return; }
      const scaled = clamp((m - dead) / (1 - dead), 0, 1);
      const len = Math.hypot(dx, dy) || 1;
      j.vx = (dx / len) * scaled;
      j.vy = (dy / len) * scaled;
    });

    const endJoy = (e) => {
      if (this.joy.active && e.pointerId === this.joy.id) this._resetJoy();
    };
    c.addEventListener("pointerup", endJoy);
    c.addEventListener("pointercancel", endJoy);
    window.addEventListener("pointerup", (e) => {
      if (e.pointerType === "mouse" && e.button === 0) this.fireMouse = false;
    });

    // Botón de disparo
    const fb = this.fireBtn;
    fb.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.fireTouch.add(e.pointerId);
      try { fb.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
      fb.classList.add("active");
    });
    const endFire = (e) => {
      this.fireTouch.delete(e.pointerId);
      if (this.fireTouch.size === 0) fb.classList.remove("active");
    };
    fb.addEventListener("pointerup", endFire);
    fb.addEventListener("pointercancel", endFire);
    fb.addEventListener("lostpointercapture", endFire);

    // Teclado
    window.addEventListener("keydown", (e) => {
      if (MOVE_KEYS[e.code]) { this.keys.add(e.code); e.preventDefault(); }
      if (e.code === "Space") { this.fireKey = true; e.preventDefault(); }
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      if (e.code === "Space") this.fireKey = false;
    });

    // Evitar menús contextuales y estados "pegados" al perder el foco
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("blur", () => this.reset());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.reset(); });
  }

  _resetJoy() {
    const j = this.joy;
    j.active = false;
    j.id = null;
    j.vx = j.vy = 0;
  }

  reset() {
    this.keys.clear();
    this.fireKey = false;
    this.fireMouse = false;
    this.fireTouch.clear();
    this.fireBtn.classList.remove("active");
    this._resetJoy();
  }

  /** Vector de movimiento con magnitud 0..1 */
  getMove() {
    let x = 0, y = 0;
    for (const k of this.keys) {
      const v = MOVE_KEYS[k];
      if (v) { x += v[0]; y += v[1]; }
    }
    if (x || y) {
      const l = Math.hypot(x, y);
      return { x: x / l, y: y / l };
    }
    return { x: this.joy.vx, y: this.joy.vy };
  }

  isFiring() {
    return this.fireKey || this.fireMouse || this.fireTouch.size > 0;
  }
}
