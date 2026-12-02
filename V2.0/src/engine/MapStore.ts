import type { ComponentStore, EntityId } from './types';

/**
 * Armazenamento de dados "frios" (lidos raramente: nomes, malhas exclusivas).
 * `onRemove` permite liberar recursos quando a entidade é destruída.
 */
export class MapStore<T> implements ComponentStore {
  private readonly map = new Map<EntityId, T>();

  constructor(
    readonly name: string,
    private readonly onRemove?: (value: T, id: EntityId) => void
  ) {}

  add(id: EntityId, value: T): void {
    if (this.map.has(id)) throw new Error(`[${this.name}] entidade ${id} já possui este componente.`);
    this.map.set(id, value);
  }

  get(id: EntityId): T | undefined {
    return this.map.get(id);
  }

  has(id: EntityId): boolean {
    return this.map.has(id);
  }

  get size(): number {
    return this.map.size;
  }

  entries(): IterableIterator<[EntityId, T]> {
    return this.map.entries();
  }

  remove(id: EntityId): boolean {
    const value = this.map.get(id);
    if (value === undefined) return false;
    this.map.delete(id);
    this.onRemove?.(value, id);
    return true;
  }
}
