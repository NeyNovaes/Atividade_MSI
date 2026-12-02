import * as THREE from 'three';
import { Entity } from '../core/Entity.js';

/**
 * Entidade educacional: corpo celeste em órbita circular.
 * Estrelas, planetas e asteroides são o MESMO tipo com parâmetros diferentes —
 * na versão legada eram três funções quase idênticas (código duplicado).
 */
export class OrbitingBodyEntity extends Entity {
  constructor(id, { name, radius = 0.6, distance = 5, speed = 1, color = 0x38bdf8, yOffset = 0, angle }) {
    super(id, name);
    this.radius = radius;
    this.distance = distance;
    this.speed = speed;
    this.color = color;
    this.yOffset = yOffset;
    this.angle = angle ?? Math.random() * Math.PI * 2;
    this.paused = false;
  }

  onAttach(resources) {
    // Uma esfera unitária para TODOS os corpos; o tamanho vem da escala
    const geometry = resources.getGeometry('sphere-unit', () => new THREE.SphereGeometry(1, 24, 24));
    const material = resources.getMaterial(`standard-${this.color}`, () =>
      new THREE.MeshStandardMaterial({ color: this.color, roughness: 0.4, metalness: 0.2 })
    );

    this.object3D = new THREE.Mesh(geometry, material);
    this.object3D.scale.setScalar(this.radius);
    this._syncPosition();
  }

  _syncPosition() {
    this.object3D.position.set(
      Math.cos(this.angle) * this.distance,
      this.yOffset,
      Math.sin(this.angle) * this.distance
    );
  }

  update(deltaTime) {
    if (this.paused) return;
    this.angle += this.speed * deltaTime;
    this.object3D.rotation.y += 1.5 * deltaTime;
    this._syncPosition();
  }

  onInteract() {
    this.paused = !this.paused;
    const status = this.paused ? 'PAUSADA' : 'EM ÓRBITA';
    return `[${this.name}] Órbita ${status} | Raio orbital: ${this.distance.toFixed(1)} UA | Velocidade: ${this.speed.toFixed(2)} rad/s`;
  }
}
