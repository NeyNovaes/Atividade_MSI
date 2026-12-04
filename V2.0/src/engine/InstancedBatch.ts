import * as THREE from 'three';
import type { SoAStore } from './SoAStore';
import type { ComponentStore, EntityId } from './types';

export type TransformField = 'x' | 'y' | 'z' | 'rotY' | 'scale';
export type TransformStore = SoAStore<TransformField>;
export const TRANSFORM_FIELDS: readonly TransformField[] = ['x', 'y', 'z', 'rotY', 'scale'];

/** Atributo extra por instância (ex.: semente de ruído, tipo de superfície). */
export interface InstanceAttributeSpec {
  readonly name: string;
  /** Componentes por instância: 1 a 4. */
  readonly size: number;
}

interface Overlay {
  material: THREE.Material;
  renderOrder: number;
  mesh: THREE.InstancedMesh;
}

/**
 * Lote de entidades desenhadas com UMA chamada de desenho (THREE.InstancedMesh).
 *
 * Este é o ganho principal da V2: na V1 cada entidade era um Mesh = 1 draw call,
 * e o benchmark mostrou que esse era o limite restante. Aqui N entidades que
 * compartilham geometria e material viram 1 draw call; a cor varia por instância.
 *
 * V2.1 (qualidade gráfica):
 * - atributos extras por instância, para shaders procedurais (cada instância com
 *   aparência própria, ainda em 1 draw call);
 * - "overlays": passes extras (ex.: halo aditivo) que reaproveitam a MESMA matriz,
 *   cor e atributos da GPU. Cada overlay custa +1 draw call, não importa N.
 */
export class InstancedBatch implements ComponentStore {
  mesh: THREE.InstancedMesh;
  ids: Int32Array;
  private _count = 0;
  private capacity: number;
  private readonly index = new Map<EntityId, number>();
  private readonly tmpColor = new THREE.Color();
  private readonly attrs = new Map<string, THREE.InstancedBufferAttribute>();
  private readonly overlays: Overlay[] = [];

  constructor(
    readonly name: string,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly parent: THREE.Object3D,
    initialCapacity = 1024,
    attributes: readonly InstanceAttributeSpec[] = []
  ) {
    this.capacity = initialCapacity;
    this.ids = new Int32Array(initialCapacity);
    for (const spec of attributes) {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(initialCapacity * spec.size), spec.size);
      this.attrs.set(spec.name, attr);
      geometry.setAttribute(spec.name, attr);
    }
    this.mesh = this.createMesh(initialCapacity, material);
    parent.add(this.mesh);
  }

  get count(): number {
    return this._count;
  }

  has(id: EntityId): boolean {
    return this.index.has(id);
  }

  add(id: EntityId, color: THREE.ColorRepresentation, values?: Readonly<Record<string, ArrayLike<number>>>): void {
    if (this.index.has(id)) throw new Error(`[${this.name}] entidade ${id} já está no lote.`);
    if (this._count === this.capacity) this.grow();
    const slot = this._count++;
    this.ids[slot] = id;
    this.index.set(id, slot);
    this.mesh.setColorAt(slot, this.tmpColor.set(color));
    this.mesh.instanceColor!.needsUpdate = true;
    for (const [name, attr] of this.attrs) {
      const v = values?.[name];
      const arr = attr.array as Float32Array;
      for (let c = 0; c < attr.itemSize; c++) arr[slot * attr.itemSize + c] = v ? v[c] ?? 0 : 0;
      attr.needsUpdate = true;
    }
    this.setCount(this._count);
  }

  /** Altera um atributo extra de uma instância. */
  setAttribute(id: EntityId, name: string, value: ArrayLike<number>): void {
    const slot = this.index.get(id);
    const attr = this.attrs.get(name);
    if (slot === undefined || !attr) return;
    const arr = attr.array as Float32Array;
    for (let c = 0; c < attr.itemSize; c++) arr[slot * attr.itemSize + c] = value[c] ?? 0;
    attr.needsUpdate = true;
  }

  /** Lê um componente de um atributo extra (para testes e ferramentas). */
  getAttribute(id: EntityId, name: string, component = 0): number | undefined {
    const slot = this.index.get(id);
    const attr = this.attrs.get(name);
    if (slot === undefined || !attr) return undefined;
    return (attr.array as Float32Array)[slot * attr.itemSize + component];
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
      for (const attr of this.attrs.values()) {
        const s = attr.itemSize;
        (attr.array as Float32Array).copyWithin(slot * s, last * s, last * s + s);
        attr.needsUpdate = true;
      }
    }
    this.index.delete(id);
    this._count--;
    this.setCount(this._count);
    return true;
  }

  /**
   * Passe extra sobre as mesmas instâncias (mesma geometria, matrizes, cores e
   * atributos), com outro material. Ex.: halo aditivo. +1 draw call.
   */
  addOverlay(material: THREE.Material, renderOrder = 0): THREE.InstancedMesh {
    const mesh = this.createOverlayMesh(material, renderOrder);
    this.overlays.push({ material, renderOrder, mesh });
    this.parent.add(mesh);
    return mesh;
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
    for (const o of this.overlays) {
      this.parent.remove(o.mesh);
      o.mesh.dispose();
      o.material.dispose();
    }
    this.overlays.length = 0;
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }

  private setCount(n: number): void {
    this.mesh.count = n;
    for (const o of this.overlays) o.mesh.count = n;
  }

  private createMesh(capacity: number, material: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    // As instâncias se movem; o volume calculado uma vez ficaria desatualizado
    mesh.frustumCulled = false;
    mesh.count = this._count;
    mesh.name = this.name;
    return mesh;
  }

  /** Overlay compartilha os buffers da GPU do lote principal (nada é copiado). */
  private createOverlayMesh(material: THREE.Material, renderOrder: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, material, 0);
    mesh.instanceMatrix = this.mesh.instanceMatrix;
    mesh.instanceColor = this.mesh.instanceColor;
    mesh.frustumCulled = false;
    mesh.count = this._count;
    mesh.renderOrder = renderOrder;
    mesh.name = `${this.name}:overlay`;
    return mesh;
  }

  /** Dobra a capacidade: cria uma InstancedMesh maior e copia os dados. */
  private grow(): void {
    const capacity = this.capacity * 2;
    // Libera na GPU os buffers antigos da geometria antes de trocar os atributos
    // (senão os atributos substituídos ficariam presos na memória de vídeo)
    if (this.attrs.size) this.geometry.dispose();
    for (const [name, old] of this.attrs) {
      const next = new THREE.InstancedBufferAttribute(new Float32Array(capacity * old.itemSize), old.itemSize);
      (next.array as Float32Array).set(old.array as Float32Array);
      this.attrs.set(name, next);
      this.geometry.setAttribute(name, next);
    }
    const next = this.createMesh(capacity, this.material);
    (next.instanceMatrix.array as Float32Array).set(this.mesh.instanceMatrix.array as Float32Array);
    (next.instanceColor!.array as Float32Array).set(this.mesh.instanceColor!.array as Float32Array);
    const ids = new Int32Array(capacity);
    ids.set(this.ids);
    this.ids = ids;
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = next;
    this.parent.add(next);
    for (const o of this.overlays) {
      this.parent.remove(o.mesh);
      o.mesh.dispose();
      o.mesh = this.createOverlayMesh(o.material, o.renderOrder);
      this.parent.add(o.mesh);
    }
    this.capacity = capacity;
  }
}
