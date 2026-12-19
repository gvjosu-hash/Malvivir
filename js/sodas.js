// Refrescos: se compran en la Tiendita del fin del mundo y se beben durante la partida
// para obtener potenciadores temporales.

export const SODA_MAX = 3; // latas máximas de cada tipo

export const SODAS = [
  {
    id: "ammo",
    name: "Plomo-Cola",
    desc: "Balas ilimitadas durante 10 s (sin recargar).",
    color: "#e2483d",
    label: "∞",
    duration: 10,
    price: 14,
  },
  {
    id: "speed",
    name: "Turbo Naranja",
    desc: "Corres un 60% más rápido durante 20 s.",
    color: "#f39a2b",
    label: "»",
    duration: 20,
    price: 10,
  },
  {
    id: "fury",
    name: "Fizz Furia",
    desc: "Daño x2 durante 12 s.",
    color: "#8e4fd6",
    label: "x2",
    duration: 12,
    price: 18,
  },
  {
    id: "heal",
    name: "Gaseosa de Hongo",
    desc: "Regeneras 6 de vida por segundo durante 10 s.",
    color: "#3fb86b",
    label: "+",
    duration: 10,
    price: 12,
  },
];

/** Lata de refresco en SVG (sin archivos externos). */
export function canSVG(color, label = "") {
  return `<svg viewBox="0 0 40 56">
    <rect x="7" y="6" width="26" height="46" rx="6" fill="${color}" stroke="#1e1a1d" stroke-width="3"/>
    <rect x="7" y="18" width="26" height="18" fill="#fff4dc" stroke="#1e1a1d" stroke-width="2.5"/>
    <path d="M11 9 q9 -6 18 0" fill="none" stroke="#1e1a1d" stroke-width="3" stroke-linecap="round"/>
    <rect x="11" y="10" width="4" height="38" rx="2" fill="#ffffff" opacity=".45"/>
    <text x="20" y="32" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="12" fill="#1e1a1d">${label}</text>
  </svg>`;
}
