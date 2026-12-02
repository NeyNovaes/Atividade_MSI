import type { EntityId } from '../engine';
import type { OrbitApi } from '../plugins/orbits/OrbitPlugin';

export const BASE_PLANETS = [
  { name: 'Planeta Azul', radius: 0.7, distance: 5.5, speed: 0.9, color: 0x38bdf8, angle: 0.8 },
  { name: 'Planeta Vermelho', radius: 0.55, distance: 8.5, speed: 0.6, color: 0xf87171, angle: 2.4 }
] as const;

/** Mesma cena inicial da V1: estrela, dois planetas e suas trajetórias. */
export function buildSolarSystem(orbits: OrbitApi): EntityId[] {
  const ids = [orbits.spawnBody({ name: 'Estrela Central', radius: 1.8, distance: 0, speed: 0.2, color: 0xfacc15, angle: 0, emissive: true })];
  for (const p of BASE_PLANETS) {
    ids.push(orbits.spawnPath({ name: `Órbita do ${p.name}`, distance: p.distance }));
    ids.push(orbits.spawnBody({ ...p }));
  }
  return ids;
}

/** Gerador pseudoaleatório com semente (mulberry32): mesma semente, mesma cena. */
export function createRng(seed = 42): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTE = [0xa855f7, 0x34d399, 0xfbbf24, 0x60a5fa, 0xf472b6];

/** Mesma distribuição de asteroides do benchmark da V1. */
export function asteroidParams(rng: () => number, index: number) {
  return {
    name: `Asteroide #${index}`,
    radius: 0.15 + rng() * 0.2,
    distance: 4 + rng() * 14,
    speed: 0.2 + rng() * 1.5,
    color: PALETTE[index % PALETTE.length],
    yOffset: (rng() - 0.5) * 4,
    angle: rng() * Math.PI * 2
  };
}
