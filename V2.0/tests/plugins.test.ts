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
    const meshesBefore = instancedMeshes(sim.scene).length;
    for (let i = 0; i < 10_000; i++) orbits.spawnBody(asteroidParams(rng, i));
    expect(orbits.bodyCount).toBe(10_000);
    const [rocks, planets] = orbits.batches;
    expect(rocks.count).toBe(10_000);
    expect(planets.count).toBe(0);
    // A quantidade de objetos de desenho não depende de quantas entidades existem
    expect(instancedMeshes(sim.scene)).toHaveLength(meshesBefore);
    // Cada rocha tem semente própria → forma própria, no mesmo lote
    expect(rocks.getAttribute(rocks.ids[0], 'aRock')).not.toBe(rocks.getAttribute(rocks.ids[1], 'aRock'));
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
    const ids = Array.from({ length: 100 }, (_, i) => orbits.spawnBody({ radius: 0.2, distance: 4 + i * 0.1, speed: 1, color: 0x888888, surface: 'rock' }));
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

describe('OrbitPlugin — qualidade gráfica (V2.1)', () => {
  it('cada superfície vai para o lote certo, com tipo, semente e inclinação por instância', () => {
    const { sim, orbits } = setup();
    const [rocks, planets, stars] = orbits.batches;
    const sun = orbits.spawnBody({ radius: 1.8, distance: 0, speed: 0, color: 0xffd27a, emissive: true });
    const earth = orbits.spawnBody({ radius: 0.7, distance: 5, speed: 1, color: 0x38bdf8, surface: 'terran', seed: 3, tilt: 0.41 });
    const gas = orbits.spawnBody({ radius: 1.2, distance: 9, speed: 1, color: 0xc9a57a, surface: 'gas', seed: 5 });
    expect(stars.has(sun)).toBe(true);
    expect(planets.count).toBe(2);
    expect(rocks.count).toBe(0);
    expect(planets.getAttribute(earth, 'aBody', 0)).toBe(1); // terrestre
    expect(planets.getAttribute(earth, 'aBody', 1)).toBe(3); // semente
    expect(planets.getAttribute(earth, 'aBody', 3)).toBeCloseTo(0.41);
    expect(planets.getAttribute(earth, 'aExtra', 2)).toBeGreaterThan(0); // nuvens
    expect(planets.getAttribute(gas, 'aBody', 0)).toBe(2); // gasoso

    // swap-remove mantém os atributos certos com o id certo
    sim.destroy(earth);
    expect(planets.getAttribute(gas, 'aBody', 0)).toBe(2);
    expect(planets.getAttribute(gas, 'aBody', 1)).toBe(5);
  });

  it('a estrela vira a fonte de luz e os maiores corpos projetam sombra (eclipses)', () => {
    const { sim, orbits } = setup();
    orbits.spawnBody({ radius: 1.8, distance: 0, speed: 0, color: 0xffd27a, emissive: true, angle: 0 });
    orbits.spawnBody({ radius: 0.7, distance: 5, speed: 0, color: 0x38bdf8, surface: 'terran', angle: 0 });
    sim.advance(1 / 64);
    const mat = orbits.batches[1].mesh.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uLightRadius.value).toBeCloseTo(1.8);
    expect(mat.uniforms.uOccluderCount.value).toBe(1);
    expect(mat.uniforms.uOccluders.value[0].w).toBeCloseTo(0.7);
  });

  it('anéis acompanham o corpo e são liberados ao destruí-lo', () => {
    const { sim, orbits } = setup();
    const id = orbits.spawnBody({ radius: 1, distance: 10, speed: 1, color: 0xc9a57a, surface: 'gas', rings: { inner: 1.3, outer: 2.2 }, angle: 0 });
    sim.advance(0.5);
    const ring = sim.scene.children.find((c) => (c as THREE.Mesh).geometry?.type === 'RingGeometry') as THREE.Mesh;
    expect(ring).toBeDefined();
    expect(ring.position.x).toBeCloseTo(sim.transforms.get(id, 'x'), 5);
    let disposed = 0;
    ring.geometry.addEventListener('dispose', () => disposed++);
    sim.destroy(id);
    expect(disposed).toBe(1);
    expect(sim.scene.children).not.toContain(ring);
  });

  it('perfil mínimo não cria overlays de atmosfera/coroa; perfil alto cria', () => {
    const meshes = (tier: keyof typeof PROFILES) => {
      const sim = new Simulation({ profile: PROFILES[tier] });
      sim.use(OrbitPlugin());
      return instancedMeshes(sim.scene).length;
    };
    expect(meshes('minimo')).toBe(3); // rochas, planetas, estrelas
    expect(meshes('alto')).toBe(5); // + atmosfera + coroa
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

  it('Via Láctea só nos perfis que a pedem, e tudo é liberado no dispose', () => {
    const sim = new Simulation({ profile: PROFILES.alto });
    const plugin = StarfieldPlugin();
    sim.use(plugin);
    expect(sim.scene.children).toHaveLength(2); // estrelas + Via Láctea
    const min = new Simulation({ profile: PROFILES.minimo });
    min.use(StarfieldPlugin());
    expect(min.scene.children).toHaveLength(1);
    plugin.dispose!();
    expect(sim.scene.children).toHaveLength(0);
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
