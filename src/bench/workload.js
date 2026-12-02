/**
 * Carga de trabalho idêntica para as duas versões.
 * Gerador pseudoaleatório com semente (mulberry32): mesma semente -> mesmos
 * asteroides, então "antes" e "depois" são medidos com a mesma cena.
 */
export function createRng(seed = 42) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTE = [0xa855f7, 0x34d399, 0xfbbf24, 0x60a5fa, 0xf472b6];

export function asteroidParams(rng, index) {
  return {
    radius: 0.15 + rng() * 0.2,
    distance: 4 + rng() * 14,
    speed: 0.2 + rng() * 1.5,
    color: PALETTE[index % PALETTE.length],
    yOffset: (rng() - 0.5) * 4,
    angle: rng() * Math.PI * 2
  };
}
