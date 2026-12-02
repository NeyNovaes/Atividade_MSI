import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { Entity } from '../src/core/Entity.js';
import { EntityManager } from '../src/core/EntityManager.js';
import { ResourceManager } from '../src/core/ResourceManager.js';

class MockEducationalEntity extends Entity {
  constructor(id) {
    super(id, 'Entidade de Teste');
    this.updates = 0;
    this.detached = false;
  }
  onAttach(resources) {
    const geo = resources.getGeometry('box', () => new THREE.BoxGeometry(1, 1, 1));
    const mat = resources.getMaterial('basic', () => new THREE.MeshBasicMaterial());
    this.object3D = new THREE.Mesh(geo, mat);
  }
  update(dt) {
    this.updates += dt;
  }
  onDetach() {
    this.detached = true;
  }
}

function createManager() {
  const scene = new THREE.Scene();
  const resources = new ResourceManager();
  return { scene, resources, manager: new EntityManager(scene, resources) };
}

describe('EntityManager — ciclo de vida das entidades', () => {
  it('registra, atualiza via deltaTime e remove entidades de forma independente', () => {
    const { scene, manager } = createManager();
    const e1 = new MockEducationalEntity('e1');
    const e2 = new MockEducationalEntity('e2');

    manager.add(e1);
    manager.add(e2);
    expect(manager.count).toBe(2);
    expect(scene.children.length).toBe(2);

    manager.update(0.5, 0.5);
    expect(e1.updates).toBe(0.5);
    expect(e2.updates).toBe(0.5);

    manager.remove('e1');
    expect(manager.count).toBe(1);
    expect(e1.detached).toBe(true);
    expect(scene.children.length).toBe(1);
  });

  it('rejeita ID duplicado sem alterar a cena', () => {
    const { scene, manager } = createManager();
    manager.add(new MockEducationalEntity('dup'));
    expect(() => manager.add(new MockEducationalEntity('dup'))).toThrow(/já está registrada/);
    expect(manager.count).toBe(1);
    expect(scene.children.length).toBe(1);
  });

  it('retorna false ao remover um ID inexistente', () => {
    const { manager } = createManager();
    expect(manager.remove('nao-existe')).toBe(false);
  });

  it('exige ID e exige implementação de onAttach', () => {
    expect(() => new Entity()).toThrow(/identificador/);
    const { manager } = createManager();
    expect(() => manager.add(new Entity('sem-onAttach'))).toThrow(/onAttach/);
  });

  it('resolve a entidade a partir de um objeto filho (clique em parte do modelo)', () => {
    const { manager } = createManager();
    class GroupEntity extends Entity {
      onAttach() {
        this.child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        this.object3D = new THREE.Group();
        this.object3D.add(this.child);
      }
    }
    const entity = manager.add(new GroupEntity('grupo'));
    expect(manager.resolveByObject3D(entity.child)).toBe(entity);
    expect(manager.resolveByObject3D(new THREE.Object3D())).toBeNull();
  });

  it('clear() remove todas as entidades e chama onDetach de cada uma', () => {
    const { scene, manager } = createManager();
    const list = ['a', 'b', 'c'].map((id) => manager.add(new MockEducationalEntity(id)));
    manager.clear();
    expect(manager.count).toBe(0);
    expect(scene.children.length).toBe(0);
    expect(list.every((e) => e.detached)).toBe(true);
  });
});

describe('Gestão de recursos de GPU', () => {
  it('compartilha instâncias de geometria e material via ResourceManager', () => {
    const resources = new ResourceManager();
    const factory = vi.fn(() => new THREE.SphereGeometry(1));

    const g1 = resources.getGeometry('shared-sphere', factory);
    const g2 = resources.getGeometry('shared-sphere', factory);

    expect(g1).toBe(g2);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('1000 entidades iguais usam 1 geometria e 1 material', () => {
    const { manager, resources } = createManager();
    for (let i = 0; i < 1000; i++) manager.add(new MockEducationalEntity(`m${i}`));
    expect(resources.stats).toEqual({ geometries: 1, materials: 1 });
  });

  it('não libera recursos compartilhados ao remover uma entidade', () => {
    const { manager, resources } = createManager();
    manager.add(new MockEducationalEntity('x'));
    const geo = resources.getGeometry('box', () => null);
    const spy = vi.spyOn(geo, 'dispose');
    manager.remove('x');
    expect(spy).not.toHaveBeenCalled();
  });

  it('libera recursos exclusivos (ownsExclusiveResources) ao remover', () => {
    const { manager } = createManager();
    class ExclusiveEntity extends Entity {
      constructor(id) { super(id); this.ownsExclusiveResources = true; }
      onAttach() { this.object3D = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); }
    }
    const e = manager.add(new ExclusiveEntity('ex'));
    const geoSpy = vi.spyOn(e.object3D.geometry, 'dispose');
    const matSpy = vi.spyOn(e.object3D.material, 'dispose');
    manager.remove('ex');
    expect(geoSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
  });

  it('falha de forma clara se uma fábrica não retornar recurso', () => {
    const resources = new ResourceManager();
    expect(() => resources.getMaterial('vazio', () => undefined)).toThrow(/não retornou/);
  });
});

describe('Robustez do ciclo de execução', () => {
  it('isola uma entidade com erro: ela é desativada e as demais continuam', () => {
    const { manager } = createManager();
    class Broken extends MockEducationalEntity {
      update() { throw new Error('falha simulada'); }
    }
    const ok = manager.add(new MockEducationalEntity('ok'));
    const broken = manager.add(new Broken('quebrada'));
    const onError = vi.fn();
    manager.onEntityError = onError;

    expect(() => manager.update(0.1, 0.1)).not.toThrow();
    manager.update(0.1, 0.2);

    expect(broken.active).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1); // desativada: não é chamada de novo
    expect(manager.errors).toEqual([{ id: 'quebrada', message: 'falha simulada' }]);
    expect(ok.updates).toBeCloseTo(0.2);
  });

  it('permite remover uma entidade durante o próprio update', () => {
    const { manager } = createManager();
    class SelfRemoving extends MockEducationalEntity {
      update() { manager.remove(this.id); }
    }
    manager.add(new SelfRemoving('temp'));
    const other = manager.add(new MockEducationalEntity('outra'));
    manager.update(0.1, 0.1);
    expect(manager.has('temp')).toBe(false);
    expect(other.updates).toBeCloseTo(0.1);
  });
});
