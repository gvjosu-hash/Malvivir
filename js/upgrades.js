// Cartas de mejora que aparecen al subir de nivel.
import { shuffle } from "./utils.js";

const svg = (inner) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const UPGRADES = [
  {
    id: "damage",
    name: "Munición pesada",
    desc: "+25% de daño por bala.",
    color: "#ff6a3d",
    max: 8,
    icon: svg('<path d="M12 2c2 3 3 6 3 9v8H9v-8c0-3 1-6 3-9z"/><path d="M8 22h8"/>'),
    apply: (p) => { p.damage *= 1.25; },
  },
  {
    id: "rate",
    name: "Gatillo fácil",
    desc: "+18% de cadencia de disparo.",
    color: "#ffc93d",
    max: 8,
    icon: svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
    apply: (p) => { p.fireInterval *= 0.85; },
  },
  {
    id: "speed",
    name: "Zapatillas robadas",
    desc: "+12% de velocidad de movimiento.",
    color: "#7bd88f",
    max: 5,
    icon: svg('<path d="M3 17h13l4-3-5-1-3-5-4 2 2 3-7 1z"/><path d="M3 21h18"/>'),
    apply: (p) => { p.speed *= 1.12; },
  },
  {
    id: "maxhp",
    name: "Chaleco remendado",
    desc: "+25 de vida máxima y curas un 40%.",
    color: "#ff4a5a",
    max: 6,
    icon: svg('<path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z"/>'),
    apply: (p) => { p.maxHp += 25; p.heal(p.maxHp * 0.4); },
  },
  {
    id: "multishot",
    name: "Escopeta recortada",
    desc: "+1 proyectil por disparo, en abanico.",
    color: "#e07a2e",
    max: 5,
    icon: svg('<path d="M4 12h6"/><path d="M12 12l8-6M12 12h9M12 12l8 6"/>'),
    apply: (p) => { p.multishot += 1; },
  },
  {
    id: "pierce",
    name: "Balas perforantes",
    desc: "Las balas atraviesan +1 zombi.",
    color: "#b388ff",
    max: 5,
    icon: svg('<path d="M2 12h20"/><path d="M17 7l5 5-5 5"/><circle cx="8" cy="12" r="3"/>'),
    apply: (p) => { p.pierce += 1; },
  },
  {
    id: "range",
    name: "Mira telescópica",
    desc: "+18% de alcance y velocidad de bala.",
    color: "#5ec8ff",
    max: 5,
    icon: svg('<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
    apply: (p) => { p.range *= 1.18; p.bulletSpeed *= 1.18; },
  },
  {
    id: "magnet",
    name: "Imán de chatarra",
    desc: "+50% de radio para recoger experiencia.",
    color: "#49e0c3",
    max: 4,
    icon: svg('<path d="M6 3v8a6 6 0 0 0 12 0V3"/><path d="M6 7h4M14 7h4"/>'),
    apply: (p) => { p.pickupRadius *= 1.5; },
  },
  {
    id: "regen",
    name: "Adrenalina",
    desc: "Regeneras +1 de vida por segundo.",
    color: "#ff8fb1",
    max: 5,
    icon: svg('<path d="M3 12h4l2-5 4 10 2-5h6"/>'),
    apply: (p) => { p.regen += 1; },
  },
  {
    id: "crit",
    name: "Ojo de halcón",
    desc: "+10% de probabilidad de crítico (daño x2).",
    color: "#ffe066",
    max: 5,
    icon: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    apply: (p) => { p.crit += 0.1; },
  },
  {
    id: "saw",
    name: "Sierras orbitales",
    desc: "+1 sierra que gira a tu alrededor y corta a los zombis que se acercan.",
    color: "#c7ccd6",
    max: 4,
    icon: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2l2 4-2 1-2-1zM22 12l-4 2-1-2 1-2zM12 22l-2-4 2-1 2 1zM2 12l4-2 1 2-1 2z"/>'),
    apply: (p) => { p.saws += 1; },
  },
  {
    id: "molotov",
    name: "Cóctel molotov",
    desc: "Lanzas solo un molotov cada pocos segundos: deja fuego que quema a los zombis.",
    color: "#ff7a2e",
    max: 4,
    icon: svg('<path d="M10 2h4v4l2 3v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3z"/><path d="M12 13c-1 1.5-1 3 0 4 1-1 1-2.5 0-4z"/>'),
    apply: (p) => { p.molotov += 1; },
  },
  {
    id: "heal",
    name: "Lata de conservas",
    desc: "Recuperas toda tu vida.",
    color: "#c9b28a",
    max: Infinity,
    icon: svg('<rect x="5" y="6" width="14" height="14" rx="2"/><path d="M5 10h14M9 3h6"/>'),
    available: (p) => p.hp < p.maxHp * 0.7,
    apply: (p) => { p.heal(p.maxHp); },
  },
];

/** Devuelve `n` mejoras aleatorias disponibles para el jugador. */
export function rollUpgrades(player, n = 3) {
  const pool = UPGRADES.filter((u) => {
    const lvl = player.upgrades[u.id] || 0;
    if (lvl >= u.max) return false;
    if (u.available && !u.available(player)) return false;
    return true;
  });
  return shuffle(pool).slice(0, n);
}

export function applyUpgrade(player, upgrade) {
  upgrade.apply(player);
  player.upgrades[upgrade.id] = (player.upgrades[upgrade.id] || 0) + 1;
}
