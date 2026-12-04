import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { SoAStore } from '../src/engine/SoAStore';
import { MapStore } from '../src/engine/MapStore';
import { Simulation } from '../src/engine/Simulation';
import { InstancedBatch } from '../src/engine/InstancedBatch';
import { raySphere, rayPlaneY } from '../src/engine/Picking';

describe('SoAStore — armazenamento orientado a dados', () => {
  it('adiciona, lê e remove com swap-remove mantendo os índices corretos', () => {
    const s = new SoAStore('t', ['a', 'b'] as const, 2);
    s.add(10, { a: 1, b: 2 });
    s.add(20, { a: 3, b: 4 });
    s.add(30, { a: 5, b: 6 }); // força crescimento da capacidade
    expect(s.count).toBe(3);

    expect(s.remove(10)).toBe(true); // o último (30) ocupa a vaga
    expect(s.count).toBe(2);
    expect(s.indexOf(30)).toBe(0);
    expect(s.get(30, 'b')).toBe(6);
    expect(s.get(20, 'a')).toBe(3);
    expect(s.has(10)).toBe(false);
    expect(s.remove(10)).toBe(false);
  });

  it('rejeita componente duplicado e acesso a entidade inexistente', () => {
    const s = new SoAStore('t', ['a'] as const);
    s.add(1, { a: 0 });
    expect(() => s.add(1, { a: 0 })).toThrow(/já possui/);
    expect(() => s.get(99, 'a')).toThrow(/não encontrada/);
  });

  it('suporta 100 000 entradas com remoções intercaladas', () => {
    const s = new SoAStore('t', ['v'] as const, 16);
    for (let i = 1; i <= 100_000; i++) s.add(i, { v: i });
    for (let i = 2; i <= 100_000; i += 2) s.remove(i);
    expect(s.count).toBe(50_000);
    for (let i = 1; i <= 100_000; i += 2) expect(s.get(i, 'v')).toBe(i);
  });
});

describe('World e Simulation', () => {
  it('destroy remove a entidade de todos os stores e avisa por evento', () => {
    const sim = new Simulation();
    const removed = vi.fn();
    const names = new MapStore<string>('names', removed);
    sim.world.registerStore(names);
    const onDestroyed = vi.fn();
    sim.events.on('entity:destroyed', onDestroyed);

    const id = sim.world.create('teste');
    sim.transforms.add(id, { x: 0, y: 0, z: 0, rotY: 0, scale: 1 });
    names.add(id, 'A');

    expect(sim.destroy(id)).toBe(true);
    expect(sim.transforms.has(id)).toBe(false);
    expect(names.has(id)).toBe(false);
    expect(removed).toHaveBeenCalledWith('A', id);
    expect(onDestroyed).toHaveBeenCalledWith({ id, kind: 'teste' });
    expect(sim.destroy(id)).toBe(false);
  });

  it('IDs nunca são reaproveitados', () => {
    const sim = new Simulation();
    const a = sim.world.create('x');
    sim.destroy(a);
    const b = sim.world.create('x');
    expect(b).not.toBe(a);
    expect(sim.world.isAlive(a)).toBe(false);
  });

  it('passo fixo: 0,25 s viram 16 passos de 1/64 s; travamentos longos são limitados', () => {
    const sim = new Simulation({ fixedStep: 1 / 64, maxStepsPerFrame: 1000 });
    const fixed = vi.fn();
    sim.systems.add({ name: 'f', phase: 'fixed', update: fixed });
    expect(sim.advance(0.25)).toBe(16);
    expect(fixed).toHaveBeenCalledTimes(16);
    expect(sim.time).toBeCloseTo(0.25);

    // 10 s de travamento contam no máximo 0,25 s
    expect(sim.advance(10)).toBe(16);
  });

  it('mesmo resultado com quadros de tamanhos diferentes (determinismo)', () => {
    const run = (frames: number[]) => {
      const sim = new Simulation({ maxStepsPerFrame: 1000 });
      let acc = 0;
      sim.systems.add({ name: 'f', phase: 'fixed', update: (dt) => (acc += dt * 3) });
      frames.forEach((f) => sim.advance(f));
      return acc;
    };
    expect(run([0.25, 0.25, 0.25, 0.25])).toBeCloseTo(run(Array(60).fill(1 / 60)), 6);
  });

  it('um sistema com erro é desligado e os demais continuam', () => {
    const sim = new Simulation({ fixedStep: 1 / 64 });
    const onError = vi.fn();
    sim.events.on('system:error', onError);
    const ok = vi.fn();
    sim.systems.add({ name: 'quebrado', phase: 'fixed', update: () => { throw new Error('falha simulada'); } });
    sim.systems.add({ name: 'ok', phase: 'fixed', update: ok });

    sim.advance(4 / 64); // 4 passos
    expect(onError).toHaveBeenCalledTimes(1);
    expect(sim.systems.get('quebrado')!.enabled).toBe(false);
    expect(ok).toHaveBeenCalledTimes(4);
  });

  it('plugin é instalado uma única vez e devolve a mesma API', () => {
    const sim = new Simulation();
    const install = vi.fn(() => ({ ok: true }));
    const plugin = { name: 'p', install };
    expect(sim.use(plugin)).toBe(sim.use(plugin));
    expect(install).toHaveBeenCalledTimes(1);
  });
});

describe('InstancedBatch — 1 draw call para N entidades', () => {
  it('mantém cores e IDs corretos após swap-remove e crescimento', () => {
    const scene = new THREE.Scene();
    const batch = new InstancedBatch('b', new THREE.SphereGeometry(), new THREE.MeshBasicMaterial(), scene, 2);
    batch.add(1, 0xff0000);
    batch.add(2, 0x00ff00);
    batch.add(3, 0x0000ff); // cresce para 4
    expect(scene.children).toHaveLength(1);
    expect(batch.mesh.count).toBe(3);

    batch.remove(1); // o 3 (azul) vai para a posição 0
    const c = new THREE.Color();
    batch.mesh.getColorAt(0, c);
    expect(c.getHex()).toBe(0x0000ff);
    expect(batch.ids[0]).toBe(3);
    expect(batch.mesh.count).toBe(2);
  });

  it('atributos extras e overlays seguem as instâncias após swap-remove e crescimento', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.SphereGeometry();
    const batch = new InstancedBatch('b', geometry, new THREE.MeshBasicMaterial(), scene, 2, [{ name: 'aSeed', size: 2 }]);
    const overlay = batch.addOverlay(new THREE.MeshBasicMaterial());
    batch.add(1, 0xffffff, { aSeed: [10, 11] });
    batch.add(2, 0xffffff, { aSeed: [20, 21] });
    batch.add(3, 0xffffff, { aSeed: [30, 31] }); // cresce para 4: overlay é recriado
    const current = scene.children.filter((c) => c !== batch.mesh)[0] as THREE.InstancedMesh;
    expect(current).not.toBe(overlay);
    expect(current.instanceMatrix).toBe(batch.mesh.instanceMatrix); // mesmo buffer, nada copiado
    expect(current.count).toBe(3);
    batch.remove(1);
    expect(batch.getAttribute(3, 'aSeed', 1)).toBe(31);
    expect(current.count).toBe(2);
    expect((geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute).count).toBe(4);
  });

  it('sync escreve posição, escala e rotação na matriz da instância', () => {
    const sim = new Simulation();
    const batch = new InstancedBatch('b', new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), sim.scene);
    const id = sim.world.create('x');
    sim.transforms.add(id, { x: 1, y: 2, z: 3, rotY: Math.PI / 2, scale: 2 });
    batch.add(id, 0xffffff);
    batch.sync(sim.transforms);

    const m = new THREE.Matrix4();
    batch.mesh.getMatrixAt(0, m);
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3();
    m.decompose(pos, quat, scale);
    expect(pos.toArray()).toEqual([1, 2, 3]);
    expect(scale.x).toBeCloseTo(2);
    expect(new THREE.Euler().setFromQuaternion(quat).y).toBeCloseTo(Math.PI / 2);
  });
});

describe('Picking analítico', () => {
  const ray = new THREE.Ray(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));

  it('raio × esfera: acerta, erra e ignora o que está atrás', () => {
    expect(raySphere(ray, 0, 0, 0, 1)).toBeCloseTo(9);
    expect(raySphere(ray, 5, 0, 0, 1)).toBe(-1);
    expect(raySphere(ray, 0, 0, 20, 1)).toBe(-1);
  });

  it('raio × plano horizontal', () => {
    const down = new THREE.Ray(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
    expect(rayPlaneY(down, 0)).toBeCloseTo(10);
    expect(rayPlaneY(ray, 0)).toBe(-1); // paralelo
  });
});
