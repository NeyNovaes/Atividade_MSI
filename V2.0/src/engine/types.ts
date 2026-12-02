/** Identificador de entidade. Nunca é reaproveitado, então um ID antigo não aponta para outra entidade. */
export type EntityId = number;

/** Tudo que guarda dados por entidade implementa este contrato, para o World limpar ao destruir. */
export interface ComponentStore {
  readonly name: string;
  has(id: EntityId): boolean;
  remove(id: EntityId): boolean;
}

/** Eventos publicados pelo motor. */
export interface EngineEvents {
  'entity:created': { id: EntityId; kind: string };
  'entity:destroyed': { id: EntityId; kind: string };
  'system:error': { system: string; error: unknown };
  interact: { id: EntityId; kind: string; message: string };
}
