// Eventos de oleada: cambian las reglas de una oleada para que ninguna se juegue igual.
import { pickWeighted } from "./utils.js";

export const EVENTS = {
  bombing: {
    name: "BOMBARDEO",
    sub: "¡Caen bombas! No te quedes quieto",
    color: "#e2483d",
  },
  fog: {
    name: "NIEBLA TÓXICA",
    sub: "Ves y apuntas menos lejos · +40% recompensas",
    color: "#8fbf5a",
  },
  bloodmoon: {
    name: "LUNA DE SANGRE",
    sub: "Zombis más rápidos · +60% recompensas",
    color: "#d4283a",
  },
  stampede: {
    name: "ESTAMPIDA",
    sub: "Una marea de corredores",
    color: "#f2802e",
  },
  ambush: {
    name: "EMBOSCADA",
    sub: "Te rodean por todas partes",
    color: "#8e4fd6",
  },
  supplies: {
    name: "LLUVIA DE SUMINISTROS",
    sub: "Busca las cajas antes de que desaparezcan",
    color: "#2bb8a6",
  },
};

/** Elige el evento de la oleada `n` (o null). Nunca repite el anterior ni coincide con un jefe. */
export function rollEvent(n, prev, boss) {
  if (n < 4 || boss || Math.random() > 0.62) return null;
  const w = { bombing: 1, fog: 0.8, bloodmoon: 0.8, stampede: 0.9, ambush: 0.9, supplies: 0.7 };
  if (n < 6) delete w.bombing;
  if (prev) delete w[prev];
  return pickWeighted(w);
}

/** Aplica el efecto del evento a la configuración de la oleada. */
export function applyEvent(id, cfg) {
  switch (id) {
    case "bloodmoon":
      cfg.speedMul *= 1.25;
      cfg.reward = 1.6;
      break;
    case "fog":
      cfg.reward = 1.4;
      break;
    case "stampede":
      cfg.weights = { runner: 1, walker: 0.15, charger: cfg.weights.charger ? 0.12 : 0 };
      cfg.count = Math.round(cfg.count * 1.35);
      cfg.groupMax += 2;
      cfg.interval *= 0.85;
      break;
    case "ambush":
      cfg.ring = true;
      break;
  }
  return cfg;
}

export const BOSS_NAMES = ["EL ALCALDE PODRIDO", "LA MADRE TÓXICA", "EL CHAMUSCADO"];
