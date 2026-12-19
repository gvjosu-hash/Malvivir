// Parámetros de balance del juego.

export const PLAYER = {
  radius: 15,
  speed: 205,
  maxHp: 100,
  damage: 12,
  fireInterval: 0.3, // segundos entre disparos
  bulletSpeed: 760,
  range: 400, // alcance del auto-apuntado
  pickupRadius: 95, // radio del imán de XP
  invuln: 0.85, // invulnerabilidad tras recibir daño
  magSize: 14, // balas por cargador
  reloadTime: 1.15, // segundos de recarga
  autoReloadIdle: 1.1, // recarga táctica si dejas de disparar este tiempo
};

export const ZOMBIE_TYPES = {
  walker: {
    name: "Caminante",
    radius: 16,
    speed: 58,
    hp: 30,
    damage: 10,
    xp: 1,
    score: 10,
    mass: 1,
    body: "#4f5680", // pantalón
    skin: "#97c79a",
    shirt: "#7a7fb0", // camisa
  },
  runner: {
    name: "Corredor",
    radius: 12,
    speed: 138,
    hp: 13,
    damage: 7,
    xp: 1,
    score: 15,
    mass: 0.6,
    body: "#3f4a63",
    skin: "#b8d68c",
    shirt: "#e0675e",
  },
  brute: {
    name: "Bruto",
    radius: 30,
    speed: 40,
    hp: 170,
    damage: 25,
    xp: 6,
    score: 60,
    mass: 4,
    body: "#3b3656",
    skin: "#86b3a2",
    shirt: "#66558a",
  },
};

/** Composición y escalado de cada oleada. */
export function waveConfig(n) {
  const weights = { walker: 1 };
  if (n >= 2) weights.runner = Math.min(0.2 + 0.07 * n, 0.65);
  if (n >= 3) weights.brute = Math.min(0.04 + 0.025 * n, 0.28);
  return {
    count: 8 + n * 5 + Math.floor(n * n * 0.25),
    interval: Math.max(0.22, 1.05 - n * 0.06),
    groupMax: Math.min(1 + Math.floor(n / 2), 6),
    weights,
    hpMul: 1 + 0.16 * (n - 1),
    speedMul: 1 + Math.min(0.025 * (n - 1), 0.35),
    damageMul: 1 + 0.07 * (n - 1),
    extraBrutes: n % 5 === 0 ? Math.floor(n / 5) + 1 : 0, // mini-jefes cada 5 oleadas
  };
}

export const MAX_ALIVE = 130;

export function xpForLevel(level) {
  return Math.floor(6 + level * 4 + level * level * 0.9);
}
