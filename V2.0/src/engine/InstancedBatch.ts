import * as THREE from 'three';
import type { SoAStore } from './SoAStore';
import type { ComponentStore, EntityId } from './types';

export type TransformField = 'x' | 'y' | 'z' | 'rotY' | 'scale';
export type TransformStore = SoAStore<TransformField>;
export const TRANSFORM_FIELDS: readonly TransformField[] = ['x', 'y', 'z', 'rotY', 'scale'];

/**
 * Lote de entidades desenhadas com UMA chamada de desenho (THREE.InstancedMesh).
 *
 * Este é o ganho principal da V2: na V1 cada entidade era um Mesh = 1 draw call,
 * e o benchmark mostrou que esse era o limite restante. Aqui N entidades que
 * compartilham geometria e material viram 1 draw call; a cor varia por instância.
 */
export class InstancedBatch implements ComponentStore {
  mesh: THREE.InstancedMesh;
  ids: Int32Array;
  private _count = 0;
  private capacity: number;
  private readonly index = new Map<EntityId, number>();
  private readonly tmpColor = new THREE.Color();

  constructor(
    readonly name: string,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly parent: THREE.Object3D,
    initialCapacity = 1024
  ) {
    this.capacity = initialCapacity;
    this.ids = new Int32Array(initialCapacity);
    this.mesh = this.createMesh(initialCapacity);
    parent.add(this.mesh);
  }

  get count(): number {
    return this._count;
  }

  has(id: EntityId): boolean {
    return this.index.has(id);
  }

  add(id: EntityId, color: THREE.ColorRepresentation): void {
    if (this.index.has(id)) throw new Error(`[${this.name}] entidade ${id} já está no lote.`);
    if (this._count === this.capacity) this.grow();
    const slot = this._count++;
    this.ids[slot] = id;
    this.index.set(id, slot);
    this.mesh.setColorAt(slot, this.tmpColor.set(color));
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.count = this._count;
  }

  remove(id: EntityId): boolean {
    const slot = this.index.get(id);
    if (slot === undefined) return false;
    const last = this._count - 1;
    if (slot !== last) {
      const moved = this.ids[last];
      this.ids[slot] = moved;
      this.index.set(moved, slot);
      const colors = this.mesh.instanceColor!.array as Float32Array;
      colors.copyWithin(slot * 3, last * 3, last * 3 + 3);
      this.mesh.instanceColor!.needsUpdate = true;
    }
    this.index.delete(id);
    this._count--;
    this.mesh.count = this._count;
    return true;
  }

  /** Copia posição/rotação/escala das entidades para a matriz de cada instância. */
  sync(transforms: TransformStore): void {
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const f = transforms.fields;
    for (let s = 0; s < this._count; s++) {
      const ti = transforms.indexOf(this.ids[s]);
      if (ti < 0) continue;
      const sc = f.scale[ti];
      const c = Math.cos(f.rotY[ti]) * sc;
      const sn = Math.sin(f.rotY[ti]) * sc;
      const o = s * 16;
      // Matriz coluna-maior: rotação em Y × escala uniforme + translação
      m[o] = c; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = sc; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
      m[o + 12] = f.x[ti]; m[o + 13] = f.y[ti]; m[o + 14] = f.z[ti]; m[o + 15] = 1;
    }
    const attr = this.mesh.instanceMatrix;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, Math.max(1, this._count) * 16); // envia à GPU só a parte usada
    attr.needsUpdate = true;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }

  private createMesh(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    // As instâncias se movem; o volume calculado uma vez ficaria desatualizado
    mesh.frustumCulled = false;
    mesh.count = this._count;
    mesh.name = this.name;
    return mesh;
  }

  /** Dobra a capacidade: cria uma InstancedMesh maior e copia os dados. */
  private grow(): void {
    const capacity = this.capacity * 2;
    const next = this.createMesh(capacity);
    (next.instanceMatrix.array as Float32Array).set(this.mesh.instanceMatrix.array as Float32Array);
    (next.instanceColor!.array as Float32Array).set(this.mesh.instanceColor!.array as Float32Array);
    const ids = new Int32Array(capacity);
    ids.set(this.ids);
    this.ids = ids;
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = next;
    this.parent.add(next);
    this.capacity = capacity;
  }
}
