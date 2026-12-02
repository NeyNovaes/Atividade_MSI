import type * as THREE from 'three';
import { Engine, PROFILES } from '../engine';
import { OrbitPlugin } from '../plugins/orbits/OrbitPlugin';
import { asteroidParams, buildSolarSystem } from '../app/scene';
// V1 (JavaScript, pasta acima) — usada só para comparação
import { Engine as EngineV1 } from '../../../src/core/Engine.js';
import { OrbitingBodyEntity } from '../../../src/entities/OrbitingBodyEntity.js';
import { buildSolarSystem as buildSolarSystemV1 } from '../../../src/scenes/solarSystem.js';

export interface BenchAdapter {
  label: string;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
  tick(): void;
  spawn(count: number): void;
  removeSpawned(count: number): void;
  spawnedCount(): number;
  destroy(): void;
}

export function createV1Adapter(container: HTMLElement, rng: () => number): BenchAdapter {
  const engine = new EngineV1(container);
  engine.renderer.setPixelRatio(1);
  buildSolarSystemV1(engine);
  const spawned: string[] = [];
  let n = 0;
  return {
    label: 'V1 (motor modular, 1 Mesh por entidade)',
    camera: engine.camera,
    renderer: engine.renderer,
    canvas: engine.renderer.domElement,
    tick: () => engine.tick(),
    spawn(count) {
      for (let i = 0; i < count; i++, n++) {
        const p = asteroidParams(rng, n);
        const id = `bench-${n}`;
        engine.registerEntity(new OrbitingBodyEntity(id, { ...p }));
        spawned.push(id);
      }
    },
    removeSpawned(count) {
      for (let i = 0; i < count && spawned.length; i++) engine.removeEntity(spawned.pop()!);
    },
    spawnedCount: () => spawned.length,
    destroy: () => engine.destroy()
  };
}

export function createV2Adapter(container: HTMLElement, rng: () => number): BenchAdapter {
  const engine = new Engine(container, { profile: PROFILES.recomendado, pixelRatio: 1, adaptive: false });
  const orbits = engine.use(OrbitPlugin());
  buildSolarSystem(orbits);
  const spawned: number[] = [];
  let n = 0;
  return {
    label: 'V2 (TypeScript, dados + instancing)',
    camera: engine.camera,
    renderer: engine.renderer,
    canvas: engine.renderer.domElement,
    tick: () => engine.step(1 / 60),
    spawn(count) {
      for (let i = 0; i < count; i++, n++) spawned.push(orbits.spawnBody(asteroidParams(rng, n)));
    },
    removeSpawned(count) {
      for (let i = 0; i < count && spawned.length; i++) engine.sim.destroy(spawned.pop()!);
    },
    spawnedCount: () => spawned.length,
    destroy: () => engine.destroy()
  };
}
