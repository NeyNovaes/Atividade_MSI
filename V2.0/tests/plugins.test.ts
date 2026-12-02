import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Simulation } from '../src/engine/Simulation';
import { PROFILES } from '../src/engine/quality/HardwareTier';
import { OrbitPlugin } from '../src/plugins/orbits/OrbitPlugin';
import { WavePlugin } from '../src/plugins/wave/WavePlugin';
import { StarfieldPlugin } from '../src/plugins/starfield/StarfieldPlugin';
import { buildSolarSystem, asteroidParams, createRng } from '../src/app/scene';

function setup() {
  const sim = new Simulation({ fixedStep: 1 / 64, maxStepsPerFrame: 1000 });
  const orbits = sim.use(OrbitPlugin());
  return { sim, orbits };
}

const instancedMeshes = (scene: THREE.Scene) => scene.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh);

describe('OrbitPlugin', () => {
  it('10 000 asteroides ficam em 1 lote instanciado (1 draw call)', () => {
    const { sim, orbits } = setup();
    const rng = createRng(1);
    for (let i = 0; i < 10_000; i++) orbits.spawnBody(asteroidParams(rng, i));
    expect(orbits.bodyCount).toBe(10_000);
    expect(orbits.batches[0].count).toBe(10_000);
    // 2 lotes no total (corpos + estrelas), não importa quantas entidades
    expect(instancedMeshes(sim.scene)).toHaveLength(2);
  });

  it('move os corpos proporcionalmente ao tempo e pausa no clique', () => {
    const { sim, orbits } = setup();
    const id = orbits.spawnBody({ radius: 1, distance: 5, speed: 2, color: 0xffffff, angle: 0 });
    sim.advance(0.25);
    sim.advance(0.25);
    const x = sim.transforms.get(id, 'x');
    expect(x).toBeCloseTo(Math.cos(1) * 5, 3);

    expect(sim.interact(id)).toMatch(/PAUSADA/);
    expect(orbits.isPaused(id)).toBe(true);
    sim.advance(0.5);
    expect(sim.transforms.get(id, 'x')).toBeCloseTo(x, 5);
  });

  it('destruir libera a vaga do lote e todos os componentes', () => {
    const { sim, orbits } = setup();
    const ids = Array.from({ length: 100 }, (_, i) => orbits.spawnBody({ radius: 0.2, distance: 4 + i * 0.1, speed: 1, color: 0x888888 }));
    ids.slice(0, 60).forEach((id) => sim.destroy(id));
    expect(orbits.bodyCount).toBe(40);
    expect(orbits.batches[0].count).toBe(40);
    expect(sim.transforms.count).toBe(40);
    expect(sim.world.count).toBe(40);
  });

  it('clique: acerta o planeta, a trajetória e prefere o corpo à trajetória', () => {
    const { sim, orbits } = setup();
    const [star, path1, planet1] = buildSolarSystem(orbits);
    sim.advance(0); // sincroniza
    const from = (x: number, z: number) => new THREE.Ray(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0));

    expect(sim.picking.pick(from(0, 0))!.id).toBe(star);
    const px = sim.transforms.get(planet1, 'x');
    const pz = sim.transforms.get(planet1, 'z');
    expect(sim.picking.pick(from(px, pz))!.id).toBe(planet1); // planeta está sobre a própria trajetória
    // ponto da trajetória longe do planeta
    const a = Math.atan2(pz, px) + Math.PI;
    expect(sim.picking.pick(from(Math.cos(a) * 5.5, Math.sin(a) * 5.5))!.id).toBe(path1);
    expect(sim.interact(path1)).toMatch(/5\.5 UA/);
    expect(sim.picking.pick(from(30, 30))).toBeNull();
  });
});

describe('WavePlugin (desafio: tipo novo sem alterar o motor)', () => {
  it('cria, alterna frequência no clique e libera a GPU ao destruir', () => {
    const { sim } = setup();
    const wave = sim.use(WavePlugin());
    const id = wave.spawn();
    expect(wave.frequency(id)).toBe(1.5);

    const hit = sim.picking.pick(new THREE.Ray(new THREE.Vector3(3, 10, 3), new THREE.Vector3(0, -1, 0)));
    expect(hit!.id).toBe(id);
    expect(sim.interact(id)).toMatch(/3\.0 Hz/);

    const mesh = sim.scene.children.find((c) => (c as THREE.Mesh).isMesh && !(c as THREE.InstancedMesh).isInstancedMesh) as THREE.Mesh;
    let disposed = 0;
    mesh.geometry.addEventListener('dispose', () => disposed++);
    sim.destroy(id);
    expect(disposed).toBe(1);
    expect(sim.scene.children).not.toContain(mesh);
  });
});

describe('StarfieldPlugin', () => {
  it('a quantidade de estrelas segue o perfil de hardware', () => {
    const count = (tier: keyof typeof PROFILES) => new Simulation({ profile: PROFILES[tier] }).use(StarfieldPlugin()).count;
    expect(count('minimo')).toBeLessThan(count('recomendado'));
    expect(count('recomendado')).toBeLessThan(count('alto'));
  });
});

describe('Regras de arquitetura', () => {
  const engineDir = fileURLToPath(new URL('../src/engine/', import.meta.url));
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  const sources = files(engineDir).filter((f) => f.endsWith('.ts')).map((f) => [f, readFileSync(f, 'utf-8')] as const);

  it('o motor não importa plugins, app nem bench', () => {
    for (const [file, src] of sources) expect(src, file).not.toMatch(/from\s+['"][./]*\/?(plugins|app|bench)\//);
  });

  it('o motor não cita nenhum tipo concreto de entidade', () => {
    for (const [file, src] of sources) {
      for (const word of ['celestial', 'orbit-', 'orbitplugin', 'wave', 'asteroid', 'planet']) {
        expect(src.toLowerCase(), `${file} cita ${word}`).not.toContain(word);
      }
    }
  });

  it('apenas Engine.ts e probeHardware usam APIs do navegador (o resto roda no Node)', () => {
    for (const [file, src] of sources) {
      if (file.endsWith('Engine.ts') || file.endsWith('HardwareTier.ts')) continue;
      expect(src, file).not.toMatch(/\b(document|window|requestAnimationFrame)\b/);
    }
  });
});
