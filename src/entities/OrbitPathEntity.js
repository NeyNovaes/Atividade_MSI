import * as THREE from 'three';
import { Entity } from '../core/Entity.js';

/**
 * Trajetória orbital desenhada como uma linha circular.
 * Na versão legada, clicar numa trajetória gerava TypeError, porque a linha
 * não estava cadastrada na lista de objetos. Aqui ela é uma entidade como
 * qualquer outra, então o clique é tratado de forma consistente.
 */
export class OrbitPathEntity extends Entity {
  constructor(id, { name = 'Trajetória orbital', distance = 5, color = 0x475569, yOffset = 0 } = {}) {
    super(id, name);
    this.distance = distance;
    this.color = color;
    this.yOffset = yOffset;
  }

  onAttach(resources) {
    const geometry = resources.getGeometry('orbit-ring-unit', () => {
      const points = [];
      const segments = 128;
      for (let i = 0; i < segments; i++) {
        const t = (i / segments) * Math.PI * 2;
        points.push(new THREE.Vector3(Math.cos(t), 0, Math.sin(t)));
      }
      return new THREE.BufferGeometry().setFromPoints(points);
    });
    const material = resources.getMaterial(`line-${this.color}`, () =>
      new THREE.LineBasicMaterial({ color: this.color, transparent: true, opacity: 0.6 })
    );

    this.object3D = new THREE.LineLoop(geometry, material);
    this.object3D.scale.setScalar(this.distance);
    this.object3D.position.y = this.yOffset;
  }

  onInteract() {
    return `[${this.name}] Raio da trajetória: ${this.distance.toFixed(1)} UA.`;
  }
}
