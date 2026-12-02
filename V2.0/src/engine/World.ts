import type { EventBus } from './EventBus';
import type { ComponentStore, EngineEvents, EntityId } from './types';

/**
 * Registro de entidades. Uma entidade é só um número com um "tipo" (kind);
 * os dados ficam nos ComponentStores registrados aqui.
 */
export class World {
  private nextId = 1;
  private readonly kinds = new Map<EntityId, string>();
  private readonly stores: ComponentStore[] = [];

  constructor(private readonly events: EventBus<EngineEvents>) {}

  registerStore(store: ComponentStore): void {
    if (this.stores.some((s) => s.name === store.name)) {
      throw new Error(`Já existe um store chamado "${store.name}".`);
    }
    this.stores.push(store);
  }

  create(kind: string): EntityId {
    const id = this.nextId++;
    this.kinds.set(id, kind);
    this.events.emit('entity:created', { id, kind });
    return id;
  }

  /** Remove a entidade de TODOS os stores — nenhum plugin precisa lembrar de limpar. */
  destroy(id: EntityId): boolean {
    const kind = this.kinds.get(id);
    if (kind === undefined) return false;
    for (const store of this.stores) {
      if (store.has(id)) store.remove(id);
    }
    this.kinds.delete(id);
    this.events.emit('entity:destroyed', { id, kind });
    return true;
  }

  isAlive(id: EntityId): boolean {
    return this.kinds.has(id);
  }

  kindOf(id: EntityId): string | undefined {
    return this.kinds.get(id);
  }

  get count(): number {
    return this.kinds.size;
  }

  /** Entidades vivas, na ordem de criação. */
  entities(): IterableIterator<EntityId> {
    return this.kinds.keys();
  }
}
