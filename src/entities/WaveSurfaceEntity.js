// @novo-tipo — arquivo NOVO; nenhum arquivo de src/core/ foi alterado para este tipo existir.
import * as THREE from 'three';
import { Entity } from '../core/Entity.js';

/**
 * DESAFIO ADICIONAL:
 * Novo tipo de entidade educacional (superfície de onda harmônica 3D)
 * adicionado ao sistema SEM NENHUMA MODIFICAÇÃO nos arquivos de src/core/.
 */
export class WaveSurfaceEntity extends Entity {
  constructor(id, name = 'Malha de Interferência Ondulatória') {
    super(id, name);
    this.amplitude = 1.2;
    this.frequency = 1.5;
    this.ownsExclusiveResources = true; // malha deformável própria -> o motor faz o dispose
  }

  onAttach() {
    const geometry = new THREE.PlaneGeometry(14, 14, 32, 32);
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      wireframe: true
    });

    this.object3D = new THREE.Mesh(geometry, material);
    this.object3D.position.y = -3.5;
  }

  update(_, elapsedTime) {
    const pos = this.object3D.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dist = Math.sqrt(x * x + z * z);
      pos.setY(i, Math.sin(dist * this.frequency - elapsedTime * 3) * this.amplitude);
    }
    pos.needsUpdate = true;
  }

  onInteract() {
    this.frequency = this.frequency === 1.5 ? 3.0 : 1.5;
    return `[${this.name}] Frequência alternada para ${this.frequency.toFixed(1)} Hz (entidade plugável, núcleo intacto).`;
  }
}
