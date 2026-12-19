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
  spitter: {
    name: "Escupidor",
    radius: 15,
    speed: 64,
    hp: 24,
    damage: 8,
    xp: 2,
    score: 25,
    mass: 0.9,
    body: "#5b4636",
    skin: "#b5d95a",
    shirt: "#d9a93b",
  },
  bloater: {
    name: "Hinchado",
    radius: 24,
    speed: 42,
    hp: 60,
    damage: 12,
    xp: 3,
    score: 35,
    mass: 2.2,
    body: "#4a5a3a",
    skin: "#c9d977",
    shirt: "#a5bd5c",
  },
  charger: {
    name: "Embestidor",
    radius: 18,
    speed: 72,
    hp: 55,
    damage: 22,
    xp: 3,
    score: 40,
    mass: 2.5,
    body: "#3a3450",
    skin: "#9cc7a0",
    shirt: "#c4553a",
  },
  boss: {
    name: "Jefe",
    radius: 50,
    speed: 50,
    hp: 1100,
    damage: 30,
    xp: 40,
    score: 1500,
    mass: 40,
    body: "#3a2a40",
    skin: "#8fb38a",
    shirt: "#7a3a4a",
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
  if (n >= 5) weights.spitter = Math.min(0.03 + 0.012 * n, 0.24);
  if (n >= 7) weights.bloater = Math.min(0.04 + 0.01 * n, 0.2);
  if (n >= 9) weights.charger = Math.min(0.04 + 0.01 * n, 0.2);
  const boss = n % 10 === 0;
  return {
    count: Math.round((8 + n * 5 + Math.floor(n * n * 0.25)) * (boss ? 0.55 : 1)),
    interval: Math.max(0.2, 1.05 - n * 0.06),
    groupMax: Math.min(1 + Math.floor(n / 2), 7),
    weights,
    // La vida crece de forma exponencial suave (antes era lineal y el jugador la superaba de sobra)
    hpMul: (1 + 0.16 * (n - 1)) * Math.pow(1.06, Math.max(0, n - 6)),
    speedMul: 1 + Math.min(0.025 * (n - 1), 0.4),
    damageMul: 1 + 0.08 * (n - 1),
    extraBrutes: !boss && n % 5 === 0 ? Math.floor(n / 5) + 1 : 0, // mini-jefes en las oleadas 5, 15, 25...
    boss, // jefe al final de cada zona (oleadas 10, 20, 30...)
  };
}

/** Poder de fuego aproximado del jugador respecto al inicial (para ajustar la dificultad). */
export function playerPower(p) {
  return (
    (p.damage / PLAYER.damage) *
    (PLAYER.fireInterval / p.fireInterval) *
    Math.pow(p.multishot, 0.8) *
    (1 + 0.35 * p.pierce) *
    (1 + p.crit)
  );
}

/** Poder "esperado" en cada oleada; si el jugador lo supera, los zombis aguantan más. */
export function expectedPower(n) {
  return Math.pow(1.12, n - 1);
}

export const MAX_ALIVE = 140;
export const SAW_R = 68; // radio de giro de las sierras orbitales

export function xpForLevel(level) {
  return Math.floor(6 + level * 4 + level * level * 0.9);
}
