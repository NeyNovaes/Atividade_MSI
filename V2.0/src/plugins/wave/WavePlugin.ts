import * as THREE from 'three';
import { MapStore, OUTPUT_GLSL, rayPlaneY, type EntityId, type Plugin, type Simulation } from '../../engine';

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
 * V2.1: superfície iluminada (normal analítica) em vez de wireframe.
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
          const segments = sim.profile.tier === 'minimo' ? 48 : sim.profile.tier === 'alto' ? 192 : 96;
          const geometry = new THREE.PlaneGeometry(SIZE, SIZE, segments, segments);
          geometry.rotateX(-Math.PI / 2);
          const material = new THREE.ShaderMaterial({
            uniforms: {
              uTime: { value: 0 },
              uFrequency: { value: 1.5 },
              uAmplitude: { value: 1.2 },
              uColor: { value: new THREE.Color(0x10b981) },
              uGrid: { value: 28 },
              uLightPos: { value: new THREE.Vector3(0, 0, 0) }
            },
            // Superfície sombreada (V2.1): normal analítica (derivada do seno), Fresnel,
            // brilho especular, grade antisserrilhada e cristas emissivas (HDR → bloom)
            vertexShader: /* glsl */ `
              uniform float uTime, uFrequency, uAmplitude;
              varying float vHeight;
              varying vec3 vWorld;
              varying vec3 vNormal;
              varying vec2 vUv;
              void main() {
                vec3 p = position;
                float r = max(length(p.xz), 1e-4);
                float phase = r * uFrequency - uTime * 3.0;
                p.y = sin(phase) * uAmplitude;
                float dhdr = cos(phase) * uFrequency * uAmplitude;
                vec2 grad = dhdr * p.xz / r;
                vNormal = normalize(mat3(modelMatrix) * vec3(-grad.x, 1.0, -grad.y));
                vHeight = p.y / uAmplitude;
                vUv = uv;
                vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
                gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
              }`,
            fragmentShader: /* glsl */ `
              uniform vec3 uColor;
              uniform float uGrid;
              uniform vec3 uLightPos;
              varying float vHeight;
              varying vec3 vWorld;
              varying vec3 vNormal;
              varying vec2 vUv;
              void main() {
                vec3 N = normalize(vNormal);
                vec3 V = normalize(cameraPosition - vWorld);
                if (dot(N, V) < 0.0) N = -N;               // visível dos dois lados
                vec3 L = normalize(uLightPos - vWorld);
                vec3 H = normalize(L + V);
                float diff = max(dot(N, L), 0.0);
                float spec = pow(max(dot(N, H), 0.0), 80.0) * 2.0;
                float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
                // grade de linhas finas com largura constante na tela
                vec2 g = abs(fract(vUv * uGrid - 0.5) - 0.5) / fwidth(vUv * uGrid);
                float line = 1.0 - min(min(g.x, g.y), 1.0);
                vec3 base = uColor * 0.06 + uColor * 0.5 * diff;
                vec3 col = base + vec3(1.0) * spec * 0.6 + uColor * fres * 0.6;
                col += uColor * line * (0.5 + 0.5 * vHeight) * 0.9;
                col += uColor * smoothstep(0.75, 1.0, vHeight) * 2.2;   // cristas brilhantes
                float edge = smoothstep(0.0, 0.04, min(min(vUv.x, vUv.y), min(1.0 - vUv.x, 1.0 - vUv.y)));
                gl_FragColor = vec4(col, (0.75 + 0.25 * fres) * edge);
                ${OUTPUT_GLSL}
              }`,
            side: THREE.DoubleSide,
            transparent: true,
            depthWrite: false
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
