import * as THREE from 'three';
import { MapStore, rayPlaneY, type EntityId, type Plugin, type Simulation } from '../../engine';

const SIZE = 14;
const HEIGHT = -3.5;

interface WaveData {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

export interface WaveApi {
  spawn(): EntityId;
  /** Frequência atual da onda criada, ou null. */
  frequency(id: EntityId): number | null;
}

/**
 * Tipo novo (desafio): superfície de onda harmônica.
 * Criado SEM alterar nenhum arquivo de src/engine — é só mais um plugin.
 *
 * Diferença para a V1: lá a CPU recalculava os 1 089 vértices a cada quadro.
 * Aqui o deslocamento roda no vertex shader (GPU); a CPU só atualiza o tempo.
 */
export function WavePlugin(): Plugin<WaveApi> {
  let store: MapStore<WaveData> | null = null;

  return {
    name: 'wave',
    dispose() {
      if (!store) return;
      for (const [id] of [...store.entries()]) store.remove(id);
    },
    install(sim: Simulation): WaveApi {
      const waves = new MapStore<WaveData>('wave', ({ mesh }) => {
        sim.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      });
      store = waves;
      sim.world.registerStore(waves);

      sim.systems.add({
        name: 'wave-time',
        phase: 'frame',
        update() {
          for (const [, { mesh }] of waves.entries()) mesh.material.uniforms.uTime.value = sim.time;
        }
      });

      sim.kinds.register({
        name: 'wave',
        onInteract(id) {
          const w = waves.get(id);
          if (!w) return;
          const u = w.mesh.material.uniforms.uFrequency;
          u.value = u.value === 1.5 ? 3.0 : 1.5;
          return `[Malha de Interferência Ondulatória] Frequência alternada para ${u.value.toFixed(1)} Hz (plugin novo, núcleo intacto).`;
        }
      });

      sim.picking.register({
        name: 'wave',
        pick(ray) {
          for (const [id] of waves.entries()) {
            const t = rayPlaneY(ray, HEIGHT);
            if (t < 0) continue;
            const x = ray.origin.x + ray.direction.x * t;
            const z = ray.origin.z + ray.direction.z * t;
            if (Math.abs(x) <= SIZE / 2 && Math.abs(z) <= SIZE / 2) return { id, distance: t + 1 };
          }
          return null;
        }
      });

      return {
        spawn() {
          const id = sim.world.create('wave');
          const segments = sim.profile.tier === 'minimo' ? 32 : 64;
          const geometry = new THREE.PlaneGeometry(SIZE, SIZE, segments, segments);
          geometry.rotateX(-Math.PI / 2);
          const material = new THREE.ShaderMaterial({
            wireframe: true,
            uniforms: {
              uTime: { value: 0 },
              uFrequency: { value: 1.5 },
              uAmplitude: { value: 1.2 },
              uColor: { value: new THREE.Color(0x10b981) }
            },
            vertexShader: /* glsl */ `
              uniform float uTime, uFrequency, uAmplitude;
              varying float vHeight;
              void main() {
                vec3 p = position;
                p.y = sin(length(p.xz) * uFrequency - uTime * 3.0) * uAmplitude;
                vHeight = p.y / uAmplitude;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
              }`,
            fragmentShader: /* glsl */ `
              uniform vec3 uColor;
              varying float vHeight;
              void main() { gl_FragColor = vec4(uColor * (0.65 + 0.35 * vHeight), 1.0); }`
          });
          const mesh = new THREE.Mesh(geometry, material);
          mesh.position.y = HEIGHT;
          sim.scene.add(mesh);
          waves.add(id, { mesh });
          return id;
        },
        frequency: (id) => waves.get(id)?.mesh.material.uniforms.uFrequency.value ?? null
      };
    }
  };
}
