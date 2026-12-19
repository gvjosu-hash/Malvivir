// Mundo procedural infinito: obstáculos deterministas por celda (rocas, bloques, columnas, estanques).
import { hash2 } from "./utils.js";

export const CELL = 256;

/** Distancia² de un punto al segmento. */
function segDist2(ax, ay, bx, by, cx, cy) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + dx * t - cx, py = ay + dy * t - cy;
  return px * px + py * py;
}

export class World {
  constructor(seed = Math.floor(Math.random() * 1e6)) {
    this.seed = seed;
    this.cache = new Map();
  }

  /** Obstáculo de una celda (o null). Determinista para la semilla. */
  cell(cx, cy) {
    const key = (cx + 32768) * 65536 + (cy + 32768);
    let c = this.cache.get(key);
    if (c === undefined) {
      if (this.cache.size > 6000) this.cache.clear();
      c = this._generate(cx, cy);
      this.cache.set(key, c);
    }
    return c;
  }

  _generate(cx, cy) {
    // Zona despejada alrededor del punto de inicio
    if (cx >= -1 && cx <= 0 && cy >= -1 && cy <= 0) return null;
    const s = this.seed;
    const h = (n) => hash2(cx, cy, s + n);
    if (h(0) > 0.56) return null;

    const x = cx * CELL + CELL / 2 + (h(1) - 0.5) * 70;
    const y = cy * CELL + CELL / 2 + (h(2) - 0.5) * 70;
    const t = h(3);
    const seed = Math.floor(h(4) * 1e6);

    if (t < 0.42) {
      const r = 32 + h(5) * 26;
      return { type: "rock", x, y, r: r * 0.86, size: r, height: 45 + h(6) * 70, tall: true, seed };
    }
    if (t < 0.62) {
      const w = 64 + h(5) * 34, d = 50 + h(6) * 26;
      return {
        type: "block", x, y, w, d,
        r: Math.hypot(w, d) * 0.45,
        height: 70 + h(7) * 90,
        deco: h(8) < 0.5 ? "rings" : "slits",
        tall: true, seed,
      };
    }
    if (t < 0.75) {
      return { type: "pillar", x, y, r: 24, height: 85 + h(5) * 45, tall: true, seed };
    }
    const r = 58 + h(5) * 52;
    return { type: "pool", x, y, r: r * 0.86, size: r, tall: false, seed };
  }

  /** Recorre los obstáculos de las celdas vecinas a (x,y). */
  forNear(x, y, fn) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const o = this.cell(i, j);
        if (o) fn(o);
      }
    }
  }

  /** Empuja un círculo fuera de los obstáculos. */
  resolve(e, r) {
    this.forNear(e.x, e.y, (o) => {
      const dx = e.x - o.x, dy = e.y - o.y;
      const rr = o.r + r;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 0.001;
        e.x = o.x + (dx / d) * rr;
        e.y = o.y + (dy / d) * rr;
      }
    });
  }

  /** ¿Choca un círculo con algún obstáculo? */
  overlaps(x, y, r) {
    let hit = false;
    this.forNear(x, y, (o) => {
      if (!hit && (x - o.x) ** 2 + (y - o.y) ** 2 < (o.r + r) ** 2) hit = true;
    });
    return hit;
  }

  /** Primer obstáculo alto que corta el segmento (para balas y línea de visión). */
  tallOnSegment(ax, ay, bx, by, pad = 0) {
    const x0 = Math.floor((Math.min(ax, bx) - 80) / CELL), x1 = Math.floor((Math.max(ax, bx) + 80) / CELL);
    const y0 = Math.floor((Math.min(ay, by) - 80) / CELL), y1 = Math.floor((Math.max(ay, by) + 80) / CELL);
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const o = this.cell(i, j);
        if (o && o.tall && segDist2(ax, ay, bx, by, o.x, o.y) < (o.r + pad) ** 2) return o;
      }
    }
    return null;
  }

  /** Obstáculos dentro de un rectángulo (para dibujar). */
  inRect(x0, y0, x1, y1, out) {
    const cx0 = Math.floor((x0 - 160) / CELL), cx1 = Math.floor((x1 + 160) / CELL);
    const cy0 = Math.floor((y0 - 100) / CELL), cy1 = Math.floor((y1 + 260) / CELL);
    for (let j = cy0; j <= cy1; j++) {
      for (let i = cx0; i <= cx1; i++) {
        const o = this.cell(i, j);
        if (o) out.push(o);
      }
    }
    return out;
  }
}
