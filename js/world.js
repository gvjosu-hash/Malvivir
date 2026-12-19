// Mundo procedural infinito: obstáculos deterministas por celda, según la zona (bioma) actual.
import { hash2 } from "./utils.js";
import { BIOMES } from "./biomes.js";

export const CELL = 240;
export const POOL_SQUASH = 0.62; // alto/ancho de los charcos

/** Distancia² de un punto al segmento. */
function segDist2(ax, ay, bx, by, cx, cy) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + dx * t - cx, py = ay + dy * t - cy;
  return px * px + py * py;
}

/** Tamaño de colisión y si bloquea balas, por tipo de objeto. */
const KINDS = {
  car: { r: 44, tall: true },
  rubble: { r: 34, tall: true, vary: 14 },
  barrel: { r: 15, tall: true },
  firebarrel: { r: 15, tall: true },
  lamp: { r: 9, tall: true },
  deadtree: { r: 16, tall: true },
  skullrock: { r: 36, tall: true, vary: 10 },
  girder: { r: 38, tall: true },
  cone: { r: 11, tall: true },
  trashbag: { r: 17, tall: true, vary: 6 },
  newsstand: { r: 24, tall: true },
  sign: { r: 22, tall: true },
  puddle: { r: 52, tall: false, vary: 30, pool: true },
  pool: { r: 52, tall: false, vary: 34, pool: true },
};

export class World {
  /**
   * @param seed   semilla del mundo
   * @param biome  zona (de BIOMES)
   * @param cx,cy  punto que se deja despejado (donde está el jugador)
   */
  constructor(seed = Math.floor(Math.random() * 1e6), biome = BIOMES[0], cx = 0, cy = 0) {
    this.seed = seed;
    this.biome = biome;
    this.clearX = cx;
    this.clearY = cy;
    this.cache = new Map();
  }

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
    const s = this.seed;
    const h = (n) => hash2(cx, cy, s + n);
    if (h(0) > this.biome.density) return null;

    const x = cx * CELL + CELL / 2 + (h(1) - 0.5) * 70;
    const y = cy * CELL + CELL / 2 + (h(2) - 0.5) * 70;
    // Zona despejada alrededor del jugador
    if ((x - this.clearX) ** 2 + (y - this.clearY) ** 2 < 260 * 260) return null;

    let t = h(3);
    let type = "rubble";
    for (const [k, w] of Object.entries(this.biome.props)) {
      t -= w;
      if (t <= 0) { type = k; break; }
    }
    const def = KINDS[type];
    const r = def.r + (def.vary ? h(5) * def.vary : 0);
    return {
      type, x, y, r,
      tall: def.tall,
      pool: !!def.pool,
      seed: Math.floor(h(4) * 1e6),
      rot: h(6),
      color: h(7),
    };
  }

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
      // Los charcos son elípticos (más anchos que altos, como se dibujan)
      const ky = o.pool ? POOL_SQUASH : 1;
      const dx = e.x - o.x, dy = (e.y - o.y) / ky;
      const rr = o.r + r;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 0.001;
        e.x = o.x + (dx / d) * rr;
        e.y = o.y + (dy / d) * rr * ky;
      }
    });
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
    const cx0 = Math.floor((x0 - 120) / CELL), cx1 = Math.floor((x1 + 120) / CELL);
    const cy0 = Math.floor((y0 - 60) / CELL), cy1 = Math.floor((y1 + 200) / CELL);
    for (let j = cy0; j <= cy1; j++) {
      for (let i = cx0; i <= cx1; i++) {
        const o = this.cell(i, j);
        if (o) out.push(o);
      }
    }
    return out;
  }
}
