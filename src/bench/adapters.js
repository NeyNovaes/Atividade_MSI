import { Engine } from '../core/Engine.js';
import { OrbitingBodyEntity } from '../entities/OrbitingBodyEntity.js';
import { buildSolarSystem } from '../scenes/solarSystem.js';
import { iniciarAppLegado } from '../legacy/legacy-app.js';
import { asteroidParams } from './workload.js';

/**
 * Adaptadores: dão às duas versões a mesma interface para o benchmark.
 * O loop automático fica desligado; o benchmark chama tick() a cada quadro.
 */

export function createRefactoredAdapter(container, rng) {
  const engine = new Engine(container);
  buildSolarSystem(engine);
  const spawned = [];
  let n = 0;

  return {
    label: 'Depois (motor modular)',
    camera: engine.camera,
    renderer: engine.renderer,
    canvas: engine.renderer.domElement,
    tick: () => engine.tick(),
    spawn(count) {
      for (let i = 0; i < count; i++) {
        const id = `bench-${n}`;
        engine.registerEntity(new OrbitingBodyEntity(id, { name: `Asteroide #${n}`, ...asteroidParams(rng, n) }));
        spawned.push(id);
        n++;
      }
    },
    removeSpawned(count) {
      for (let i = 0; i < count && spawned.length; i++) engine.removeEntity(spawned.pop());
    },
    spawnedCount: () => spawned.length,
    destroy: () => engine.destroy()
  };
}

export function createLegacyAdapter(container, rng) {
  const app = iniciarAppLegado(container, { loopAutomatico: false });
  let spawnedCount = 0;
  let n = 0;

  return {
    label: 'Antes (legado monolítico)',
    camera: app.camera,
    renderer: app.renderer,
    canvas: app.renderer.domElement,
    tick: () => app.quadro(),
    spawn(count) {
      for (let i = 0; i < count; i++) {
        const p = asteroidParams(rng, n);
        app.criarAsteroide(`Asteroide #${n}`, p.radius, p.distance, p.speed, p.color, p.yOffset, p.angle);
        spawnedCount++;
        n++;
      }
    },
    removeSpawned(count) {
      for (let i = 0; i < count && spawnedCount > 0; i++) {
        app.removerUltimo();
        spawnedCount--;
      }
    },
    spawnedCount: () => spawnedCount,
    // O legado não tem rotina de encerramento; o benchmark faz a limpeza mínima por fora
    destroy() {
      app.parar();
      app.renderer.dispose();
      app.renderer.forceContextLoss();
      app.renderer.domElement.remove();
    }
  };
}
