import type { ComponentStore, EntityId } from './types';

/**
 * Armazenamento "Structure of Arrays": cada campo numérico é um Float32Array contínuo.
 *
 * Por que: na V1 cada entidade era um objeto JS espalhado pela memória. Aqui os
 * sistemas percorrem arrays contíguos (amigável ao cache da CPU) e não criam
 * objetos por quadro (nada para o coletor de lixo limpar).
 *
 * Remoção em O(1) por "swap-remove": o último elemento ocupa a vaga do removido.
 * Busca id → posição em O(1) por "sparse set": um Int32Array indexado pelo próprio id
 * (os ids são inteiros crescentes), bem mais rápido que um Map no laço quente.
 * Atenção: crescer a capacidade troca os arrays — sistemas devem ler `fields`
 * a cada execução, nunca guardar a referência.
 */
export class SoAStore<K extends string> implements ComponentStore {
  fields: Record<K, Float32Array>;
  ids: Int32Array;
  private _count = 0;
  private capacity: number;
  private sparse = new Int32Array(256).fill(-1);

  constructor(
    readonly name: string,
    readonly keys: readonly K[],
    initialCapacity = 256
  ) {
    this.capacity = Math.max(1, initialCapacity);
    this.ids = new Int32Array(this.capacity);
    this.fields = {} as Record<K, Float32Array>;
    for (const k of keys) this.fields[k] = new Float32Array(this.capacity);
  }

  get count(): number {
    return this._count;
  }

  has(id: EntityId): boolean {
    return this.indexOf(id) >= 0;
  }

  /** Posição densa da entidade, ou -1. */
  indexOf(id: EntityId): number {
    return id >= 0 && id < this.sparse.length ? this.sparse[id] : -1;
  }

  add(id: EntityId, values: Readonly<Record<K, number>>): number {
    if (this.has(id)) throw new Error(`[${this.name}] entidade ${id} já possui este componente.`);
    if (this._count === this.capacity) this.grow();
    const i = this._count++;
    this.ids[i] = id;
    for (const k of this.keys) this.fields[k][i] = values[k];
    this.setSparse(id, i);
    return i;
  }

  get(id: EntityId, key: K): number {
    const i = this.indexOf(id);
    if (i < 0) throw new Error(`[${this.name}] entidade ${id} não encontrada.`);
    return this.fields[key][i];
  }

  set(id: EntityId, key: K, value: number): void {
    const i = this.indexOf(id);
    if (i < 0) throw new Error(`[${this.name}] entidade ${id} não encontrada.`);
    this.fields[key][i] = value;
  }

  remove(id: EntityId): boolean {
    const i = this.indexOf(id);
    if (i < 0) return false;
    const last = this._count - 1;
    if (i !== last) {
      for (const k of this.keys) this.fields[k][i] = this.fields[k][last];
      const moved = this.ids[last];
      this.ids[i] = moved;
      this.sparse[moved] = i;
    }
    this.sparse[id] = -1;
    this._count--;
    return true;
  }

  private setSparse(id: EntityId, i: number): void {
    if (!Number.isInteger(id) || id < 0) throw new Error(`[${this.name}] id inválido: ${id}`);
    if (id >= this.sparse.length) {
      let len = this.sparse.length;
      while (len <= id) len *= 2;
      const next = new Int32Array(len).fill(-1);
      next.set(this.sparse);
      this.sparse = next;
    }
    this.sparse[id] = i;
  }

  private grow(): void {
    const capacity = this.capacity * 2;
    const ids = new Int32Array(capacity);
    ids.set(this.ids);
    this.ids = ids;
    for (const k of this.keys) {
      const next = new Float32Array(capacity);
      next.set(this.fields[k]);
      this.fields[k] = next;
    }
    this.capacity = capacity;
  }
}
