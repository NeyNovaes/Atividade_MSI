import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import {
  InstancedBatch, MapStore, SoAStore, raySphere, rayPlaneY, MAX_OCCLUDERS,
  type EntityId, type PickHit, type Plugin, type Simulation
} from '../../engine';
import {
  SURFACE_CODES, atmosphereFragment, atmosphereVertex, coronaFragment, coronaVertex, planetFragment, planetVertex,
  ringFragment, ringVertex, rockFragment, rockVertex, starFragment, starVertex, type Surface
} from './shaders';

export type { Surface } from './shaders';

const TAU = Math.PI * 2;

export interface RingParams {
  /** Raio interno e externo, em raios do corpo. */
  inner: number;
  outer: number;
  color?: number;
}

export interface BodyParams {
  name?: string;
  radius: number;
  distance: number;
  speed: number;
  color: number;
  yOffset?: number;
  angle?: number;
  /** Corpo que emite luz própria (estrela): vai para o lote emissivo e ilumina a cena. */
  emissive?: boolean;
  /** Aparência da superfície. `rock` = rocha irregular (asteroides). Padrão: `rocky`. */
  surface?: Surface | 'rock';
  /** Semente do ruído procedural (padrão: aleatória). */
  seed?: number;
  /** Inclinação do eixo de rotação, em radianos. */
  tilt?: number;
  /** Intensidade da atmosfera (0 = sem). Padrão depende da superfície. */
  atmosphere?: number;
  /** Cobertura de nuvens (só superfície terrestre), 0 a 1. */
  clouds?: number;
  rings?: RingParams;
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
  /** Lotes instanciados: [rochas, planetas, estrelas]. Cada um = 1 draw call (+ overlays). */
  readonly batches: readonly InstancedBatch[];
}

type OrbitField = 'angle' | 'distance' | 'speed' | 'yOffset' | 'spin' | 'paused';
type PathField = 'distance' | 'y';

const DEFAULT_ATMOSPHERE: Record<Surface, number> = { rocky: 0.35, terran: 1, gas: 0.6, ice: 0.25, lava: 0.5 };

interface RingData {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>;
  tilt: number;
}

/**
 * Corpos celestes em órbita circular e suas trajetórias.
 *
 * Três lotes instanciados (cada um 1 draw call, para qualquer quantidade):
 * - rochas: asteroides com forma irregular gerada no vertex shader;
 * - planetas: superfícies procedurais (rochoso, terrestre, gasoso, gelo, lava),
 *   + overlay de atmosfera;
 * - estrelas: superfície animada em HDR, + overlay de coroa. A primeira estrela é a
 *   fonte de luz da cena (com sombras analíticas de eclipse).
 */
export function OrbitPlugin(): Plugin<OrbitApi> {
  let cleanup: (() => void) | null = null;

  return {
    name: 'orbits',
    dispose: () => cleanup?.(),
    install(sim: Simulation): OrbitApi {
      const { world, transforms, profile } = sim;
      const seg = profile.sphereSegments;
      const eclipseDefines: Record<string, string> = profile.eclipses ? { USE_ECLIPSES: '' } : {};

      // Uniforms de iluminação COMPARTILHADOS por todos os materiais (atualizados 1× por quadro)
      const lighting = {
        uTime: { value: 0 },
        uLightPos: { value: new THREE.Vector3() },
        uLightRadius: { value: 1 },
        uLightColor: { value: new THREE.Color(1.0, 0.95, 0.88).multiplyScalar(2.2) },
        uOccluders: { value: Array.from({ length: MAX_OCCLUDERS }, () => new THREE.Vector4()) },
        uOccluderCount: { value: 0 },
        uNoiseOctaves: { value: profile.noiseOctaves }
      };

      const orbit = new SoAStore<OrbitField>('orbit', ['angle', 'distance', 'speed', 'yOffset', 'spin', 'paused'], 1024);
      const names = new MapStore<string>('orbit-name');

      const rocks = new InstancedBatch(
        'orbit-rocks',
        new THREE.IcosahedronGeometry(1, profile.rockDetail),
        new THREE.ShaderMaterial({
          uniforms: lighting,
          defines: eclipseDefines,
          vertexShader: rockVertex,
          fragmentShader: rockFragment(profile.noiseOctaves)
        }),
        sim.scene,
        1024,
        [{ name: 'aRock', size: 2 }]
      );

      const planets = new InstancedBatch(
        'orbit-planets',
        new THREE.SphereGeometry(1, seg, Math.max(12, Math.round(seg * 0.75))),
        new THREE.ShaderMaterial({
          uniforms: lighting,
          defines: eclipseDefines,
          vertexShader: planetVertex,
          fragmentShader: planetFragment(profile.noiseOctaves)
        }),
        sim.scene,
        64,
        [{ name: 'aBody', size: 4 }, { name: 'aExtra', size: 4 }]
      );

      const stars = new InstancedBatch(
        'orbit-stars',
        new THREE.SphereGeometry(1, Math.max(32, seg), Math.max(24, Math.round(seg * 0.75))),
        new THREE.ShaderMaterial({
          uniforms: { uTime: lighting.uTime, uIntensity: { value: 3.2 }, uNoiseOctaves: lighting.uNoiseOctaves },
          vertexShader: starVertex,
          fragmentShader: starFragment(profile.noiseOctaves)
        }),
        sim.scene,
        8
      );

      if (profile.atmospheres) {
        planets.addOverlay(
          new THREE.ShaderMaterial({
            uniforms: { uLightColor: lighting.uLightColor, uLightPos: lighting.uLightPos, uThickness: { value: 0.07 } },
            vertexShader: atmosphereVertex,
            fragmentShader: atmosphereFragment,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false
          }),
          2
        );
        stars.addOverlay(
          new THREE.ShaderMaterial({
            uniforms: { uTime: lighting.uTime, uScale: { value: 4 }, uIntensity: { value: 0.55 } },
            vertexShader: coronaVertex,
            fragmentShader: coronaFragment,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false
          }),
          3
        );
      }

      // Anéis: poucos, um Mesh por corpo anelado, acompanham o corpo a cada quadro
      const rings = new MapStore<RingData>('orbit-ring', ({ mesh }) => {
        sim.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      });

      // Trajetórias: uma geometria de círculo unitário compartilhada, escalada por linha
      const RING_POINTS = 256;
      const circle = Array.from({ length: RING_POINTS + 1 }, (_, i) => {
        const a = (i / RING_POINTS) * TAU;
        return [Math.cos(a), 0, Math.sin(a)];
      });
      const loopGeometry = new THREE.BufferGeometry().setFromPoints(circle.slice(0, RING_POINTS).map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const smoothGeometry = new LineGeometry().setPositions(circle.flat());
      const makePathMaterial = (color: number): THREE.Material =>
        profile.smoothLines
          ? new LineMaterial({ color, linewidth: 1.2, transparent: true, opacity: 0.28, depthWrite: false })
          : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6 });
      const pathMaterial = makePathMaterial(0x475569);
      const paths = new SoAStore<PathField>('orbit-path', ['distance', 'y'], 16);
      const pathLines = new MapStore<THREE.Object3D>('orbit-path-line', (line) => {
        sim.scene.remove(line);
        const material = (line as THREE.Mesh).material as THREE.Material;
        if (material !== pathMaterial) material.dispose(); // cor exclusiva
      });

      for (const store of [orbit, names, rocks, planets, stars, rings, paths, pathLines]) world.registerStore(store);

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

      const occluderRadius = new Float32Array(MAX_OCCLUDERS);
      sim.systems.add({
        name: 'orbit-render-sync',
        phase: 'frame',
        update(_dt, time) {
          rocks.sync(transforms);
          planets.sync(transforms);
          stars.sync(transforms);
          const t = transforms.fields;
          lighting.uTime.value = time;

          // Fonte de luz = primeira estrela
          const si = stars.count ? transforms.indexOf(stars.ids[0]) : -1;
          if (si >= 0) {
            lighting.uLightPos.value.set(t.x[si], t.y[si], t.z[si]);
            lighting.uLightRadius.value = t.scale[si];
          }

          // Quem projeta sombra: os MAX_OCCLUDERS maiores corpos do lote de planetas
          let n = 0;
          const occ = lighting.uOccluders.value;
          for (let s = 0; s < planets.count; s++) {
            const ti = transforms.indexOf(planets.ids[s]);
            if (ti < 0) continue;
            const r = t.scale[ti];
            let k = n < MAX_OCCLUDERS ? n++ : -1;
            if (k < 0) {
              // substitui o menor, se este for maior
              let min = 0;
              for (let j = 1; j < MAX_OCCLUDERS; j++) if (occluderRadius[j] < occluderRadius[min]) min = j;
              if (r <= occluderRadius[min]) continue;
              k = min;
            }
            occ[k].set(t.x[ti], t.y[ti], t.z[ti], r);
            occluderRadius[k] = r;
          }
          lighting.uOccluderCount.value = n;

          for (const [id, ring] of rings.entries()) {
            const ti = transforms.indexOf(id);
            if (ti < 0) continue;
            ring.mesh.position.set(t.x[ti], t.y[ti], t.z[ti]);
            ring.mesh.scale.setScalar(t.scale[ti]);
            ring.mesh.material.uniforms.uCenter.value.copy(ring.mesh.position);
            ring.mesh.material.uniforms.uRadius.value = t.scale[ti];
          }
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
      sim.picking.register({ name: 'orbit-rocks', pick: pickBatch(rocks) });
      sim.picking.register({ name: 'orbit-planets', pick: pickBatch(planets) });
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
        for (const [id] of [...rings.entries()]) rings.remove(id);
        rocks.dispose();
        planets.dispose();
        stars.dispose();
        loopGeometry.dispose();
        smoothGeometry.dispose();
        pathMaterial.dispose();
      };

      return {
        spawnBody(b) {
          const id = world.create('celestial');
          const angle = b.angle ?? Math.random() * TAU;
          const y = b.yOffset ?? 0;
          const seed = b.seed ?? Math.random() * 100;
          transforms.add(id, { x: Math.cos(angle) * b.distance, y, z: Math.sin(angle) * b.distance, rotY: 0, scale: b.radius });
          const isRock = !b.emissive && b.surface === 'rock';
          orbit.add(id, { angle, distance: b.distance, speed: b.speed, yOffset: y, spin: isRock ? 1.5 : 0.25, paused: 0 });

          if (b.emissive) {
            stars.add(id, b.color);
          } else if (isRock) {
            rocks.add(id, b.color, { aRock: [seed, 0.15 + ((seed * 7.31) % 1) * 0.45] });
          } else {
            const surface: Surface = b.surface && b.surface !== 'rock' ? b.surface : 'rocky';
            const tilt = b.tilt ?? 0.4;
            const r = b.rings;
            planets.add(id, b.color, {
              aBody: [SURFACE_CODES[surface], seed, b.atmosphere ?? DEFAULT_ATMOSPHERE[surface], tilt],
              aExtra: [r?.inner ?? 0, r?.outer ?? 0, b.clouds ?? (surface === 'terran' ? 0.75 : 0), 0]
            });
            if (r) {
              const geometry = new THREE.RingGeometry(r.inner, r.outer, 192, 1);
              geometry.rotateX(-Math.PI / 2);
              const material = new THREE.ShaderMaterial({
                uniforms: {
                  uLightPos: lighting.uLightPos,
                  uLightColor: lighting.uLightColor,
                  uCenter: { value: new THREE.Vector3() },
                  uRadius: { value: b.radius },
                  uInner: { value: r.inner },
                  uOuter: { value: r.outer },
                  uSeed: { value: seed },
                  uTint: { value: new THREE.Color(r.color ?? 0xcbb89a) }
                },
                vertexShader: ringVertex,
                fragmentShader: ringFragment,
                side: THREE.DoubleSide,
                transparent: true,
                depthWrite: false
              });
              const mesh = new THREE.Mesh(geometry, material);
              mesh.rotation.z = tilt;
              mesh.renderOrder = 1;
              mesh.frustumCulled = false;
              sim.scene.add(mesh);
              rings.add(id, { mesh, tilt });
            }
          }
          if (b.name) names.add(id, b.name);
          return id;
        },
        spawnPath(p) {
          const id = world.create('orbit-path');
          const y = p.yOffset ?? 0;
          paths.add(id, { distance: p.distance, y });
          const material = p.color ? makePathMaterial(p.color) : pathMaterial;
          const line: THREE.Object3D = profile.smoothLines
            ? new Line2(smoothGeometry, material as LineMaterial)
            : new THREE.LineLoop(loopGeometry, material);
          line.scale.setScalar(p.distance);
          line.position.y = y;
          line.renderOrder = 1;
          sim.scene.add(line);
          pathLines.add(id, line);
          names.add(id, p.name ?? 'Trajetória orbital');
          return id;
        },
        isPaused: (id) => orbit.indexOf(id) >= 0 && orbit.fields.paused[orbit.indexOf(id)] === 1,
        get bodyCount() {
          return orbit.count;
        },
        batches: [rocks, planets, stars]
      };
    }
  };
}
