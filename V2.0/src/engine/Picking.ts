import type { Ray } from 'three';
import type { EntityId } from './types';

export interface PickHit {
  id: EntityId;
  distance: number;
}

/** Cada plugin sabe testar a geometria das suas entidades contra um raio. */
export interface PickProvider {
  readonly name: string;
  pick(ray: Ray): PickHit | null;
}

/**
 * Seleção por clique com testes ANALÍTICOS (raio × esfera, raio × anel, raio × plano).
 *
 * Por que não o Raycaster do Three.js: com instancing ele testaria cada triângulo
 * de cada instância (10 000 esferas × 1 152 triângulos). O teste analítico usa só
 * centro e raio: O(n) com poucas multiplicações, e roda no Node para testes.
 */
export class PickingService {
  private readonly providers: PickProvider[] = [];

  register(provider: PickProvider): void {
    this.providers.push(provider);
  }

  pick(ray: Ray): PickHit | null {
    let best: PickHit | null = null;
    for (const provider of this.providers) {
      const hit = provider.pick(ray);
      if (hit && (!best || hit.distance < best.distance)) best = hit;
    }
    return best;
  }
}

/** Distância ao longo do raio até a esfera, ou -1. `ray.direction` deve estar normalizado. */
export function raySphere(ray: Ray, cx: number, cy: number, cz: number, r: number): number {
  const o = ray.origin;
  const d = ray.direction;
  const lx = cx - o.x;
  const ly = cy - o.y;
  const lz = cz - o.z;
  const tca = lx * d.x + ly * d.y + lz * d.z;
  if (tca < 0) return -1;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return -1;
  return tca - Math.sqrt(r2 - d2);
}

/** Distância ao longo do raio até o plano horizontal y = h, ou -1. */
export function rayPlaneY(ray: Ray, h: number): number {
  const dy = ray.direction.y;
  if (Math.abs(dy) < 1e-6) return -1;
  const t = (h - ray.origin.y) / dy;
  return t > 0 ? t : -1;
}
