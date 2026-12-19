// Zonas del apocalipsis. El escenario cambia cada 10 oleadas (y vuelve a empezar tras la última).

export const BIOMES = [
  {
    id: "city",
    name: "Ciudad en Ruinas",
    sub: "Lo que queda de la gran urbe",
    ground: ["#c9b79a", "#c4b194", "#cebda0"],
    road: "#6f6a66",
    roadLine: "#f2c94c",
    crack: "rgba(60,45,35,0.55)",
    detail: ["#8d7f6d", "#a29482"],
    weed: ["#7f9a3c", "#a3b84a"],
    props: { car: 0.24, rubble: 0.17, barrel: 0.08, firebarrel: 0.08, lamp: 0.08, puddle: 0.08, cone: 0.09, trashbag: 0.1, newsstand: 0.05, sign: 0.03 },
    pool: { kind: "puddle", fill: "#5d7f86", light: "#8fb3b5", deep: "#3d5a61" },
    rock: ["#a89a88", "#7d7062"],
    car: ["#c4593e", "#4f7a8c", "#d4a23c", "#6f8a4a"],
    ambient: "ash",
    sky: ["rgba(255,150,70,0.20)", "rgba(110,60,40,0.18)"],
    density: 0.5,
  },
  {
    id: "toxic",
    name: "Páramo Tóxico",
    sub: "No bebas el agua. Ni la respires.",
    ground: ["#b5b06a", "#aea964", "#bbb672"],
    road: "#8c7f5a",
    roadLine: null,
    crack: "rgba(70,60,30,0.5)",
    detail: ["#7d7744", "#968f55"],
    weed: ["#5f7a2a", "#8a9a34"],
    props: { deadtree: 0.28, skullrock: 0.22, barrel: 0.2, pool: 0.22, trashbag: 0.08 },
    pool: { kind: "toxic", fill: "#7be34a", light: "#c9ff7a", deep: "#3f9a2a" },
    rock: ["#a7a08a", "#77705c"],
    car: ["#8a6a4a"],
    ambient: "spores",
    sky: ["rgba(180,255,90,0.16)", "rgba(60,80,20,0.2)"],
    density: 0.5,
  },
  {
    id: "inferno",
    name: "Zona Cero",
    sub: "Aquí cayó la primera bomba",
    ground: ["#7a4b45", "#744640", "#81514a"],
    road: "#4a3436",
    roadLine: null,
    crack: "rgba(255,120,40,0.75)",
    detail: ["#5a3533", "#93605a"],
    weed: ["#3e2a28", "#5a3a34"],
    props: { girder: 0.24, rubble: 0.25, firebarrel: 0.15, pool: 0.28, newsstand: 0.05, sign: 0.03 },
    pool: { kind: "lava", fill: "#ff7a1f", light: "#ffd34a", deep: "#c2351a" },
    rock: ["#5e4a4a", "#3d2f31"],
    car: ["#3d3434"],
    ambient: "embers",
    sky: ["rgba(255,90,40,0.22)", "rgba(80,10,20,0.28)"],
    density: 0.52,
  },
];

export function biomeForWave(wave) {
  const zone = Math.floor((Math.max(1, wave) - 1) / 10);
  return { zone, biome: BIOMES[zone % BIOMES.length] };
}
