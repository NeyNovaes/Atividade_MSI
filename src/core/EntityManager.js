/**
 * Gerencia o ciclo de vida das entidades: registro, atualização e remoção.
 * Não conhece WebGL, câmera nem DOM — por isso roda em testes unitários no Node.
 */
export class EntityManager {
  constructor(scene, resourceManager) {
    this.scene = scene;
    this.resourceManager = resourceManager;
    this.entities = new Map();
    this.meshToEntity = new WeakMap();
    /** Erros capturados durante update(); a entidade com falha é desativada. */
    this.errors = [];
    /** @type {((entity: object, error: Error) => void) | null} */
    this.onEntityError = null;
  }

  add(entity) {
    if (this.entities.has(entity.id)) {
      throw new Error(`Entidade com ID "${entity.id}" já está registrada.`);
    }

    entity.onAttach(this.resourceManager);

    if (entity.object3D) {
      this.scene.add(entity.object3D);
      // traverse inclui o próprio objeto raiz e todos os filhos
      entity.object3D.traverse((child) => {
        this.meshToEntity.set(child, entity);
      });
    }

    this.entities.set(entity.id, entity);
    return entity;
  }

  remove(id) {
    const entity = this.entities.get(id);
    if (!entity) return false;

    entity.onDetach();

    if (entity.object3D) {
      this.scene.remove(entity.object3D);
      // Só libera o que é exclusivo; recursos compartilhados ficam no cache
      if (entity.ownsExclusiveResources) {
        disposeObject3D(entity.object3D);
      }
    }

    this.entities.delete(id);
    return true;
  }

  /** Remove todas as entidades, respeitando o descarte de cada uma. */
  clear() {
    for (const id of Array.from(this.entities.keys())) {
      this.remove(id);
    }
  }

  update(deltaTime, elapsedTime) {
    for (const entity of this.entities.values()) {
      if (!entity.active) continue;
      try {
        entity.update(deltaTime, elapsedTime);
      } catch (error) {
        // Isolamento de falhas: uma entidade defeituosa não derruba o loop inteiro
        entity.active = false;
        this.errors.push({ id: entity.id, message: error.message });
        if (this.onEntityError) this.onEntityError(entity, error);
      }
    }
  }

  has(id) {
    return this.entities.has(id);
  }

  resolveByObject3D(object3D) {
    return this.meshToEntity.get(object3D) || null;
  }

  get count() {
    return this.entities.size;
  }

  getAllIds() {
    return Array.from(this.entities.keys());
  }
}

function disposeObject3D(root) {
  root.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((m) => m.dispose());
    }
  });
}
