import { SODAS, SODA_MAX, canSVG } from "./sodas.js";

// Tiendita del fin del mundo (se abre a mano al subir de nivel): dos monedas.
//  - Cristales: los orbes que recoges (también dan XP).
//  - Sangre: tu propia vida actual. Mejoras más potentes, pero entras herido a la siguiente oleada.

const svg = (inner) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const CURRENCY_ICON = {
  crystal: `<svg viewBox="0 0 24 24"><path d="M12 2l7 10-7 10-7-10z" fill="#49e0c3"/><path d="M12 2v20M5 12h14" stroke="#c8fff3" stroke-width="1" opacity=".7"/></svg>`,
  blood: `<svg viewBox="0 0 24 24"><path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13z" fill="#e0242b"/><path d="M9 15a3 3 0 0 0 3 3" stroke="#ff9a9a" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`,
};

export const SHOP_ITEMS = [
  // ---------------------------------------------------------- cristales
  {
    id: "c_damage",
    currency: "crystal",
    name: "Cañón reforzado",
    desc: "+15% de daño.",
    color: "#ff6a3d",
    base: 12,
    growth: 1.45,
    max: 10,
    icon: svg('<path d="M3 10h13v5H3z"/><path d="M16 11h5v3h-5M6 15v4h4v-4"/>'),
    apply: (p) => { p.damage *= 1.15; },
  },
  {
    id: "c_rate",
    currency: "crystal",
    name: "Mecanismo engrasado",
    desc: "+11% de cadencia de disparo.",
    color: "#ffc93d",
    base: 12,
    growth: 1.45,
    max: 10,
    icon: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'),
    apply: (p) => { p.fireInterval *= 0.9; },
  },
  {
    id: "c_mag",
    currency: "crystal",
    name: "Cargador ampliado",
    desc: "+5 balas por cargador.",
    color: "#c9b28a",
    base: 10,
    growth: 1.4,
    max: 8,
    icon: svg('<path d="M8 3h8l-1 18H9z"/><path d="M9 8h6M9 12h6M9 16h6"/>'),
    apply: (p) => { p.magSize += 5; },
  },
  {
    id: "c_reload",
    currency: "crystal",
    name: "Manos rápidas",
    desc: "-18% de tiempo de recarga.",
    color: "#5ec8ff",
    base: 10,
    growth: 1.4,
    max: 7,
    icon: svg('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 3v5h-5"/>'),
    apply: (p) => { p.reloadTime *= 0.82; },
  },
  {
    id: "c_range",
    currency: "crystal",
    name: "Mira de chatarra",
    desc: "+12% de alcance y velocidad de bala.",
    color: "#7bd88f",
    base: 10,
    growth: 1.5,
    max: 6,
    icon: svg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>'),
    apply: (p) => { p.range *= 1.12; p.bulletSpeed *= 1.12; },
  },
  {
    id: "c_medkit",
    currency: "crystal",
    name: "Botiquín",
    desc: "Curas 40 de vida.",
    color: "#ff8fb1",
    base: 8,
    growth: 1.2,
    max: Infinity,
    icon: svg('<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M12 10v6M9 13h6M9 6V4h6v2"/>'),
    available: (p) => p.hp < p.maxHp,
    apply: (p) => { p.heal(40); },
  },

  // -------------------------------------------------------------- sangre
  {
    id: "b_damage",
    currency: "blood",
    name: "Balas de sangre",
    desc: "+35% de daño. Tu sangre envenena el plomo.",
    color: "#e0242b",
    base: 25,
    max: 5,
    icon: svg('<path d="M12 3c-2 4-5 7-5 10a5 5 0 0 0 10 0c0-3-3-6-5-10z"/><path d="M4 21h16"/>'),
    apply: (p) => { p.damage *= 1.35; },
  },
  {
    id: "b_frenzy",
    currency: "blood",
    name: "Frenesí",
    desc: "+25% de cadencia y recarga un 15% más rápida.",
    color: "#ff4a5a",
    base: 25,
    max: 5,
    icon: svg('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
    apply: (p) => { p.fireInterval *= 0.8; p.reloadTime *= 0.85; },
  },
  {
    id: "b_spread",
    currency: "blood",
    name: "Pacto del abanico",
    desc: "+1 proyectil por disparo.",
    color: "#e07a2e",
    base: 35,
    max: 3,
    icon: svg('<path d="M4 12h5"/><path d="M11 12l9-7M11 12h10M11 12l9 7"/>'),
    apply: (p) => { p.multishot += 1; },
  },
  {
    id: "b_pierce",
    currency: "blood",
    name: "Venas abiertas",
    desc: "Las balas atraviesan +1 zombi.",
    color: "#b388ff",
    base: 30,
    max: 3,
    icon: svg('<path d="M2 12h20"/><path d="M17 7l5 5-5 5"/><path d="M7 8v8"/>'),
    apply: (p) => { p.pierce += 1; },
  },
  {
    id: "b_sell",
    currency: "blood",
    name: "Vender sangre",
    desc: "Cambia 20 de vida por cristales.",
    color: "#49e0c3",
    base: 20,
    scale: 0, // el precio no sube
    max: Infinity,
    icon: svg('<path d="M7 7h10l-1 13H8z"/><path d="M12 11v5M10 13h4"/><path d="M9 7V4h6v3"/>'),
    gain: (game) => 12 + game.wave * 2,
    apply: (p, game) => { game.crystals += 12 + game.wave * 2; },
  },

  // ----------------------------------------------------------- refrescos
  ...SODAS.map((soda) => ({
    id: "s_" + soda.id,
    soda: soda.id,
    currency: "crystal",
    name: soda.name,
    desc: soda.desc,
    color: soda.color,
    base: soda.price,
    growth: 1,
    max: Infinity,
    icon: canSVG(soda.color, soda.label),
    available: (p, game) => (game.sodas[soda.id] || 0) < SODA_MAX,
    apply: (p, game) => { game.addSoda(soda.id); },
  })),
];

/** Precio de un objeto según su nivel actual. */
export function itemCost(item, level) {
  if (item.currency === "crystal") return Math.round(item.base * Math.pow(item.growth, level));
  const scale = item.scale ?? 0.35;
  return Math.round(item.base * (1 + scale * level));
}

/** Estado de compra de un objeto para el jugador actual. */
export function itemState(game, item) {
  const p = game.player;
  const level = game.shopLevels[item.id] || 0;
  const cost = item.soda ? item.base : itemCost(item, level);
  const maxed = level >= item.max;
  const available = !item.available || item.available(p, game);
  // La sangre nunca puede matarte: debes quedarte con al menos 1 de vida
  const affordable = item.currency === "crystal" ? game.crystals >= cost : p.hp - cost >= 1;
  return { level, cost, maxed, available, affordable, canBuy: !maxed && available && affordable };
}
