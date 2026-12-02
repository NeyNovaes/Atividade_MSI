import type { EntityId } from './types';

/** Comportamento de um tipo de entidade diante da interação do usuário. */
export interface KindDefinition {
  readonly name: string;
  onInteract?(id: EntityId): string | void;
}

export class KindRegistry {
  private readonly kinds = new Map<string, KindDefinition>();

  register(def: KindDefinition): void {
    if (this.kinds.has(def.name)) throw new Error(`Tipo "${def.name}" já registrado.`);
    this.kinds.set(def.name, def);
  }

  get(name: string): KindDefinition | undefined {
    return this.kinds.get(name);
  }

  get names(): string[] {
    return [...this.kinds.keys()];
  }
}
