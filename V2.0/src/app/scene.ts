import type { EntityId } from '../engine';
import type { BodyParams, OrbitApi, Surface } from '../plugins/orbits/OrbitPlugin';

export const BASE_PLANETS = [
  { name: 'Planeta Azul', radius: 0.7, distance: 5.5, speed: 0.9, color: 0x38bdf8, angle: 0.8, surface: 'terran', seed: 3.7, tilt: 0.41 },
  { name: 'Planeta Vermelho', radius: 0.55, distance: 8.5, speed: 0.6, color: 0xc2593a, angle: 2.4, surface: 'rocky', seed: 11.2, tilt: 0.44 }
] as const satisfies readonly BodyParams[];

/** Mesma cena inicial da V1: estrela, dois planetas e suas trajetórias. */
export function buildSolarSystem(orbits: OrbitApi): EntityId[] {
  const ids = [orbits.spawnBody({ name: 'Estrela Central', radius: 1.8, distance: 0, speed: 0.2, color: 0xffd27a, angle: 0, emissive: true })];
  for (const p of BASE_PLANETS) {
    ids.push(orbits.spawnPath({ name: `Órbita do ${p.name}`, distance: p.distance }));
    ids.push(orbits.spawnBody({ ...p }));
  }
  return ids;
}

/**
 * Vitrine visual (só na aplicação; testes e benchmark usam a cena acima):
 * um gigante gasoso com anéis, um mundo de gelo e um mundo de lava.
 */
export function buildShowcase(orbits: OrbitApi): EntityId[] {
  const bodies: BodyParams[] = [
    { name: 'Gigante Gasoso', radius: 1.35, distance: 13.5, speed: 0.22, color: 0xc9a57a, angle: 4.1, surface: 'gas', seed: 5.3, tilt: 0.47,
      rings: { inner: 1.35, outer: 2.4, color: 0xd8c4a0 } },
    { name: 'Lua de Gelo', radius: 0.4, distance: 17.5, speed: 0.16, color: 0xb8d4e6, angle: 1.2, surface: 'ice', seed: 8.8, tilt: 0.1 },
    { name: 'Mundo de Lava', radius: 0.32, distance: 3.4, speed: 1.3, color: 0x4a2a20, angle: 5.5, surface: 'lava', seed: 2.2, tilt: 0.05 }
  ];
  const ids: EntityId[] = [];
  for (const b of bodies) {
    ids.push(orbits.spawnPath({ name: `Órbita do ${b.name}`, distance: b.distance }));
    ids.push(orbits.spawnBody(b));
  }
  return ids;
}

const SURFACES: readonly Surface[] = ['rocky', 'terran', 'gas', 'ice', 'lava'];
const EXO_TINTS: Record<Surface, readonly number[]> = {
  rocky: [0xa0644a, 0x8c7a66, 0xb8865a],
  terran: [0x38bdf8],
  gas: [0xc9a57a, 0x7fa6c9, 0xd9b38c, 0x9b8fc4],
  ice: [0xb8d4e6, 0xd6e4ea],
  lava: [0x4a2a20]
};

/** Exoplaneta com superfície sorteada (botão "Adicionar planeta orbital"). */
export function exoplanetParams(rng: () => number, index: number): BodyParams {
  const surface = SURFACES[Math.floor(rng() * SURFACES.length)];
  const tints = EXO_TINTS[surface];
  const gas = surface === 'gas';
  return {
    name: `Exoplaneta #${index}`,
    radius: gas ? 0.6 + rng() * 0.5 : 0.3 + rng() * 0.35,
    distance: 3 + rng() * 14,
    speed: 0.3 + rng() * 1.1,
    color: tints[Math.floor(rng() * tints.length)],
    yOffset: (rng() - 0.5) * 2,
    surface,
    seed: rng() * 100,
    tilt: (rng() - 0.5) * 0.9,
    rings: gas && rng() < 0.5 ? { inner: 1.3, outer: 1.9 + rng() * 0.6 } : undefined
  };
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

/** Tons reais de asteroides: carbonáceos (tipo C, escuros), silicatos (tipo S) e metálicos (tipo M). */
const PALETTE = [0x5b5550, 0x6e6358, 0x8a7d6c, 0x7a6a58, 0x9a948c];

/** Mesma distribuição de asteroides do benchmark da V1 (posições e tamanhos idênticos). */
export function asteroidParams(rng: () => number, index: number) {
  return {
    name: `Asteroide #${index}`,
    radius: 0.15 + rng() * 0.2,
    distance: 4 + rng() * 14,
    speed: 0.2 + rng() * 1.5,
    color: PALETTE[index % PALETTE.length],
    yOffset: (rng() - 0.5) * 4,
    angle: rng() * Math.PI * 2,
    surface: 'rock' as const,
    seed: index * 0.6180339 * 17
  };
}
