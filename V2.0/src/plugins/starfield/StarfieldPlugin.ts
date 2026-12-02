import * as THREE from 'three';
import type { Plugin, Simulation } from '../../engine';

/**
 * Céu estrelado de fundo: um único objeto Points (1 draw call).
 * A quantidade de estrelas vem do perfil de hardware (600 / 2 000 / 5 000).
 * Puramente decorativo: não cria entidades nem é clicável.
 */
export function StarfieldPlugin(): Plugin<{ count: number }> {
  let points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
  let scene: THREE.Scene | null = null;

  return {
    name: 'starfield',
    dispose() {
      if (!points || !scene) return;
      scene.remove(points);
      points.geometry.dispose();
      points.material.dispose();
    },
    install(sim: Simulation) {
      const count = sim.profile.starCount;
      const positions = new Float32Array(count * 3);
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < count; i++) {
        const u = rnd() * 2 - 1;
        const theta = rnd() * Math.PI * 2;
        const r = 90 + rnd() * 60;
        const s = Math.sqrt(1 - u * u);
        positions.set([r * s * Math.cos(theta), r * u, r * s * Math.sin(theta)], i * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.6, sizeAttenuation: true }));
      scene = sim.scene;
      sim.scene.add(points);
      return { count };
    }
  };
}
