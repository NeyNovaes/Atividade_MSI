import * as THREE from 'three';
import { NOISE_GLSL, OUTPUT_GLSL, fbmGlsl, type Plugin, type Simulation } from '../../engine';

/** Plano galáctico (inclinado em relação ao plano das órbitas, como no céu real). */
const GALACTIC_NORMAL = new THREE.Vector3(0.25, 0.45, 1).normalize();
/** Direção do centro galáctico (no plano). */
const GALACTIC_CORE = new THREE.Vector3(1, -0.3, -0.12).projectOnPlane(GALACTIC_NORMAL).normalize();
const SKY_RADIUS = 900;

/** Cores de estrelas por temperatura (classes O/B → M), já em espaço linear, com pesos aproximados. */
const STAR_COLORS: ReadonlyArray<[number, number, number, number]> = [
  [0.62, 0.72, 1.0, 0.08],
  [0.8, 0.86, 1.0, 0.17],
  [1.0, 1.0, 1.0, 0.25],
  [1.0, 0.93, 0.78, 0.22],
  [1.0, 0.78, 0.55, 0.18],
  [1.0, 0.62, 0.42, 0.1]
];

/**
 * Projeção "no infinito": só a rotação da câmera afeta o céu, nunca a posição.
 * Assim o fundo não tem paralaxe e nunca é cortado pelo plano distante.
 */
const SKY_PROJECTION = /* glsl */ `
vec4 skyPosition(vec3 p) {
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0);
  return clip.xyww * vec4(1.0, 1.0, 0.99999, 1.0); // fica no fundo do buffer de profundidade
}
`;

/**
 * Céu de fundo: estrelas com magnitude e cor variáveis + faixa da Via Láctea.
 * 2 draw calls no total. Quantidade de estrelas e Via Láctea vêm do perfil.
 * Puramente decorativo: não cria entidades nem é clicável.
 */
export function StarfieldPlugin(): Plugin<{ count: number }> {
  const objects: THREE.Object3D[] = [];
  let scene: THREE.Scene | null = null;

  return {
    name: 'starfield',
    dispose() {
      if (!scene) return;
      for (const o of objects) {
        scene.remove(o);
        const m = o as THREE.Mesh;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      objects.length = 0;
    },
    install(sim: Simulation) {
      scene = sim.scene;
      const count = sim.profile.starCount;
      const uniforms = { uTime: { value: 0 }, uPixelRatio: { value: 1 } };

      // ---------- Estrelas ----------
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const sizes = new Float32Array(count);
      const phases = new Float32Array(count);
      const dir = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        const u = rnd() * 2 - 1;
        const theta = rnd() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        dir.set(s * Math.cos(theta), u, s * Math.sin(theta));
        // ~45% das estrelas se concentram perto do plano galáctico
        if (rnd() < 0.45) dir.addScaledVector(GALACTIC_NORMAL, -dir.dot(GALACTIC_NORMAL) * (0.75 + 0.25 * rnd())).normalize();
        positions.set([dir.x * SKY_RADIUS, dir.y * SKY_RADIUS, dir.z * SKY_RADIUS], i * 3);

        // Magnitude: muitas estrelas fracas, poucas muito brilhantes (lei de potência)
        const m = Math.pow(rnd(), 7);
        sizes[i] = 1.2 + m * 4.5;
        const intensity = 0.2 + Math.pow(rnd(), 2) * 0.6 + m * 3.5; // as mais brilhantes passam do limiar do bloom
        let pick = rnd();
        let c = STAR_COLORS[STAR_COLORS.length - 1];
        for (const entry of STAR_COLORS) {
          if ((pick -= entry[3]) <= 0) { c = entry; break; }
        }
        colors.set([c[0] * intensity, c[1] * intensity, c[2] * intensity], i * 3);
        phases[i] = rnd() * 100;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uPixelRatio;
          attribute vec3 aColor;
          attribute float aSize;
          attribute float aPhase;
          varying vec3 vColor;
          ${SKY_PROJECTION}
          void main() {
            float twinkle = 0.75 + 0.25 * sin(uTime * (1.5 + fract(aPhase) * 3.0) + aPhase);
            vColor = aColor * twinkle;
            gl_PointSize = aSize * uPixelRatio;
            gl_Position = skyPosition(position);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          void main() {
            vec2 c = gl_PointCoord * 2.0 - 1.0;
            float r2 = dot(c, c);
            if (r2 > 1.0) discard;               // recorta o quadrado do ponto
            float a = exp(-r2 * 7.0) * (1.0 - r2); // disco gaussiano suave, zerado na borda
            gl_FragColor = vec4(vColor * a, 1.0);
            ${OUTPUT_GLSL}
          }`,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
      });
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      points.renderOrder = -10;
      points.onBeforeRender = (renderer) => {
        uniforms.uPixelRatio.value = renderer.getPixelRatio();
      };
      sim.scene.add(points);
      objects.push(points);

      // ---------- Via Láctea (procedural) ----------
      if (sim.profile.milkyWay) {
        const sky = new THREE.Mesh(
          new THREE.SphereGeometry(SKY_RADIUS, 96, 48),
          new THREE.ShaderMaterial({
            uniforms: {
              uNormal: { value: GALACTIC_NORMAL },
              uCore: { value: GALACTIC_CORE },
              uNoiseOctaves: { value: sim.profile.noiseOctaves }
            },
            vertexShader: /* glsl */ `
              varying vec3 vDir;
              ${SKY_PROJECTION}
              void main() {
                vDir = normalize(position);
                gl_Position = skyPosition(position);
              }`,
            fragmentShader: /* glsl */ `
              uniform vec3 uNormal;
              uniform vec3 uCore;
              varying vec3 vDir;
              ${NOISE_GLSL}
              ${fbmGlsl(Math.min(sim.profile.noiseOctaves, 5))}
              void main() {
                vec3 d = normalize(vDir);
                float lat = dot(d, uNormal);
                float coreAng = acos(clamp(dot(normalize(d - uNormal * lat), uCore), -1.0, 1.0));
                float width = 0.12 + 0.1 * exp(-coreAng * coreAng * 1.5);
                float band = exp(-lat * lat / (width * width));
                float clouds = fbm(d * 4.0) * 0.5 + 0.5;
                float fine = fbm(d * 14.0 + 3.0) * 0.5 + 0.5;
                // faixas escuras de poeira, finas e perto do centro da faixa
                float dust = smoothstep(0.5, 0.78, fbm(d * vec3(9.0, 9.0, 9.0) + 7.0) * 0.5 + 0.5) * exp(-lat * lat / 0.0035);
                float bulge = exp(-coreAng * coreAng * 2.0) * exp(-lat * lat / 0.03);
                float I = band * (0.25 + 0.75 * clouds) * (0.6 + 0.4 * fine) * (1.0 - dust * 0.85);
                vec3 col = mix(vec3(0.7, 0.76, 1.0), vec3(1.0, 0.9, 0.78), clamp(bulge * 1.5 + 0.2, 0.0, 1.0));
                col *= I * 0.06 + bulge * 0.035;
                // nebulosas tênues espalhadas
                float neb = smoothstep(0.55, 0.85, fbm(d * 2.2 + 21.0) * 0.5 + 0.5) * 0.012;
                col += vec3(0.5, 0.2, 0.35) * neb * (0.4 + band);
                gl_FragColor = vec4(col, 1.0);
                ${OUTPUT_GLSL}
              }`,
            side: THREE.BackSide,
            depthWrite: false
          })
        );
        sky.frustumCulled = false;
        sky.renderOrder = -20;
        sim.scene.add(sky);
        objects.push(sky);
      }

      sim.systems.add({
        name: 'starfield-time',
        phase: 'frame',
        update(_dt, time) {
          uniforms.uTime.value = time;
        }
      });

      return { count };
    }
  };
}
