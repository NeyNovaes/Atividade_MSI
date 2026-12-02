import { OrbitingBodyEntity } from '../entities/OrbitingBodyEntity.js';
import { OrbitPathEntity } from '../entities/OrbitPathEntity.js';

/**
 * Cena inicial do protótipo. Fica num módulo próprio para ser reutilizada
 * pela página principal e pelo benchmark, sem copiar e colar.
 * Os ângulos iniciais são fixos para que a cena seja igual em toda execução.
 */
export const BASE_PLANETS = [
  { id: 'planet-terra', name: 'Planeta Azul', radius: 0.7, distance: 5.5, speed: 0.9, color: 0x38bdf8, angle: 0.8 },
  { id: 'planet-marte', name: 'Planeta Vermelho', radius: 0.55, distance: 8.5, speed: 0.6, color: 0xf87171, angle: 2.4 }
];

export function buildSolarSystem(engine) {
  engine.registerEntity(
    new OrbitingBodyEntity('star-core', {
      name: 'Estrela Central',
      radius: 1.8,
      distance: 0,
      speed: 0.2,
      color: 0xfacc15,
      angle: 0
    })
  );

  for (const { id, ...params } of BASE_PLANETS) {
    engine.registerEntity(
      new OrbitPathEntity(`${id}-orbit`, { name: `Órbita do ${params.name}`, distance: params.distance })
    );
    engine.registerEntity(new OrbitingBodyEntity(id, params));
  }
}
