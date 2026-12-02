import * as THREE from 'three';
import {
  InstancedBatch, MapStore, SoAStore, raySphere, rayPlaneY,
  type EntityId, type PickHit, type Plugin, type Simulation
} from '../../engine';

const TAU = Math.PI * 2;

export interface BodyParams {
  name?: string;
  radius: number;
  distance: number;
  speed: number;
  color: number;
  yOffset?: number;
  angle?: number;
  /** Corpo que emite luz própria (estrela): vai para o lote emissivo. */
  emissive?: boolean;
}

export interface PathParams {
  name?: string;
  distance: number;
  yOffset?: number;
  color?: number;
}

export interface OrbitApi {
  spawnBody(params: BodyParams): EntityId;
  spawnPath(params: PathParams): EntityId;
  isPaused(id: EntityId): boolean;
  readonly bodyCount: number;
  /** Lotes instanciados (cada um = 1 draw call). */
  readonly batches: readonly InstancedBatch[];
}

type OrbitField = 'angle' | 'distance' | 'speed' | 'yOffset' | 'spin' | 'paused';
type PathField = 'distance' | 'y';

/**
 * Corpos celestes em órbita circular e suas trajetórias.
 * Todos os corpos comuns ficam em UM InstancedBatch (1 draw call); estrelas
 * ficam num segundo lote com material emissivo.
 */
export function OrbitPlugin(): Plugin<OrbitApi> {
  let cleanup: (() => void) | null = null;

  return {
    name: 'orbits',
    dispose: () => cleanup?.(),
    install(sim: Simulation): OrbitApi {
      const { world, transforms } = sim;
      const seg = sim.profile.sphereSegments;

      const orbit = new SoAStore<OrbitField>('orbit', ['angle', 'distance', 'speed', 'yOffset', 'spin', 'paused'], 1024);
      const names = new MapStore<string>('orbit-name');
      const bodies = new InstancedBatch(
        'orbit-bodies',
        new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.75))),
        new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 }),
        sim.scene
      );
      const stars = new InstancedBatch(
        'orbit-stars',
        new THREE.SphereGeometry(1, seg + 8, seg),
        new THREE.MeshBasicMaterial({ toneMapped: false }),
        sim.scene,
        8
      );

      // Trajetórias: uma geometria de círculo unitário compartilhada, escalada por linha
      const ringGeometry = new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 128 }, (_, i) => new THREE.Vector3(Math.cos((i / 128) * TAU), 0, Math.sin((i / 128) * TAU)))
      );
      const ringMaterial = new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.6 });
      const paths = new SoAStore<PathField>('orbit-path', ['distance', 'y'], 16);
      const pathLines = new MapStore<THREE.LineLoop>('orbit-path-line', (line) => {
        sim.scene.remove(line);
        if (line.material !== ringMaterial) (line.material as THREE.Material).dispose(); // cor exclusiva
      });

      for (const store of [orbit, names, bodies, stars, paths, pathLines]) world.registerStore(store);

      // ---------- Sistemas ----------
      sim.systems.add({
        name: 'orbit-motion',
        phase: 'fixed',
        update(dt) {
          const o = orbit.fields;
          const t = transforms.fields;
          for (let i = 0; i < orbit.count; i++) {
            if (o.paused[i]) continue;
            let a = o.angle[i] + o.speed[i] * dt;
            if (a > TAU) a -= TAU;
            o.angle[i] = a;
            const ti = transforms.indexOf(orbit.ids[i]);
            if (ti < 0) continue;
            t.x[ti] = Math.cos(a) * o.distance[i];
            t.y[ti] = o.yOffset[i];
            t.z[ti] = Math.sin(a) * o.distance[i];
            let r = t.rotY[ti] + o.spin[i] * dt;
            if (r > TAU) r -= TAU;
            t.rotY[ti] = r;
          }
        }
      });
      sim.systems.add({
        name: 'orbit-render-sync',
        phase: 'frame',
        update() {
          bodies.sync(transforms);
          stars.sync(transforms);
        }
      });

      // ---------- Tipos e interação ----------
      sim.kinds.register({
        name: 'celestial',
        onInteract(id) {
          const i = orbit.indexOf(id);
          if (i < 0) return;
          const paused = orbit.fields.paused[i] ? 0 : 1;
          orbit.fields.paused[i] = paused;
          return `[${names.get(id) ?? `Corpo #${id}`}] Órbita ${paused ? 'PAUSADA' : 'EM ÓRBITA'} | Raio orbital: ${orbit.fields.distance[i].toFixed(1)} UA | Velocidade: ${orbit.fields.speed[i].toFixed(2)} rad/s`;
        }
      });
      sim.kinds.register({
        name: 'orbit-path',
        onInteract(id) {
          return `[${names.get(id) ?? 'Trajetória'}] Raio da trajetória: ${paths.get(id, 'distance').toFixed(1)} UA.`;
        }
      });

      // ---------- Seleção por clique (analítica) ----------
      const pickBatch = (batch: InstancedBatch) => (ray: THREE.Ray): PickHit | null => {
        const t = transforms.fields;
        let best: PickHit | null = null;
        for (let s = 0; s < batch.count; s++) {
          const id = batch.ids[s];
          const ti = transforms.indexOf(id);
          if (ti < 0) continue;
          const d = raySphere(ray, t.x[ti], t.y[ti], t.z[ti], t.scale[ti]);
          if (d >= 0 && (!best || d < best.distance)) best = { id, distance: d };
        }
        return best;
      };
      sim.picking.register({ name: 'orbit-bodies', pick: pickBatch(bodies) });
      sim.picking.register({ name: 'orbit-stars', pick: pickBatch(stars) });
      sim.picking.register({
        name: 'orbit-paths',
        pick(ray) {
          let best: PickHit | null = null;
          const p = paths.fields;
          for (let i = 0; i < paths.count; i++) {
            const t = rayPlaneY(ray, p.y[i]);
            if (t < 0) continue;
            const x = ray.origin.x + ray.direction.x * t;
            const z = ray.origin.z + ray.direction.z * t;
            const tolerance = Math.max(0.15, t * 0.012); // ~mesma largura na tela, perto ou longe
            if (Math.abs(Math.hypot(x, z) - p.distance[i]) > tolerance) continue;
            // Corpos têm prioridade: a trajetória fica um pouco "atrás"
            const hit = { id: paths.ids[i], distance: t + 0.5 };
            if (!best || hit.distance < best.distance) best = hit;
          }
          return best;
        }
      });

      cleanup = () => {
        bodies.dispose();
        stars.dispose();
        ringGeometry.dispose();
        ringMaterial.dispose();
      };

      return {
        spawnBody(b) {
          const id = world.create('celestial');
          const angle = b.angle ?? Math.random() * TAU;
          const y = b.yOffset ?? 0;
          transforms.add(id, { x: Math.cos(angle) * b.distance, y, z: Math.sin(angle) * b.distance, rotY: 0, scale: b.radius });
          orbit.add(id, { angle, distance: b.distance, speed: b.speed, yOffset: y, spin: 1.5, paused: 0 });
          (b.emissive ? stars : bodies).add(id, b.color);
          if (b.name) names.add(id, b.name);
          return id;
        },
        spawnPath(p) {
          const id = world.create('orbit-path');
          const y = p.yOffset ?? 0;
          paths.add(id, { distance: p.distance, y });
          const line = new THREE.LineLoop(ringGeometry, p.color ? new THREE.LineBasicMaterial({ color: p.color }) : ringMaterial);
          line.scale.setScalar(p.distance);
          line.position.y = y;
          sim.scene.add(line);
          pathLines.add(id, line);
          names.add(id, p.name ?? 'Trajetória orbital');
          return id;
        },
        isPaused: (id) => orbit.indexOf(id) >= 0 && orbit.fields.paused[orbit.indexOf(id)] === 1,
        get bodyCount() {
          return orbit.count;
        },
        batches: [bodies, stars]
      };
    }
  };
}
