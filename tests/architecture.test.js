import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Entity } from '../src/core/Entity.js';
import { EntityManager } from '../src/core/EntityManager.js';
import { ResourceManager } from '../src/core/ResourceManager.js';
import { WaveSurfaceEntity } from '../src/entities/WaveSurfaceEntity.js';
import { OrbitingBodyEntity } from '../src/entities/OrbitingBodyEntity.js';
import { OrbitPathEntity } from '../src/entities/OrbitPathEntity.js';

const coreDir = fileURLToPath(new URL('../src/core/', import.meta.url));
const coreFiles = readdirSync(coreDir).filter((f) => f.endsWith('.js'));
const read = (f) => readFileSync(coreDir + f, 'utf-8');

describe('Regras de arquitetura (protegem o desacoplamento)', () => {
  it('o núcleo não importa nada de entities/, scenes/, legacy/ ou da interface', () => {
    for (const file of coreFiles) {
      expect(read(file), file).not.toMatch(/from\s+['"]\.\.\/(entities|scenes|legacy|bench|ui)\//);
      expect(read(file), file).not.toMatch(/main\.js/);
    }
  });

  it('o núcleo não cita nenhum tipo concreto de entidade', () => {
    const concrete = ['OrbitingBody', 'WaveSurface', 'OrbitPath', 'planet', 'wave'];
    for (const file of coreFiles) {
      for (const name of concrete) expect(read(file), `${file} cita ${name}`).not.toContain(name);
    }
  });

  it('o núcleo não acessa o DOM da página (document.getElementById)', () => {
    for (const file of coreFiles) expect(read(file), file).not.toContain('document.');
  });
});

describe('Extensibilidade: tipos de entidade plugáveis', () => {
  it('WaveSurfaceEntity (desafio) funciona com o núcleo sem alterações', () => {
    const manager = new EntityManager(new THREE.Scene(), new ResourceManager());
    const wave = manager.add(new WaveSurfaceEntity('onda'));
    const pos = wave.object3D.geometry.attributes.position;
    const before = pos.getY(0);
    manager.update(0.016, 1.234);
    expect(pos.getY(0)).not.toBe(before);
    expect(wave.onInteract()).toMatch(/3\.0 Hz/);

    const spy = { geo: 0 };
    wave.object3D.geometry.dispose = () => { spy.geo++; };
    manager.remove('onda');
    expect(spy.geo).toBe(1); // recursos exclusivos liberados pelo núcleo
  });

  it('um tipo totalmente novo, definido só aqui no teste, também funciona', () => {
    // Prova de que qualquer pessoa pode criar um tipo sem abrir src/core/
    class PulsingCube extends Entity {
      onAttach(resources) {
        this.object3D = new THREE.Mesh(
          resources.getGeometry('cube', () => new THREE.BoxGeometry()),
          resources.getMaterial('cube-mat', () => new THREE.MeshBasicMaterial())
        );
      }
      update(_, t) { this.object3D.scale.setScalar(1 + Math.sin(t) * 0.5); }
    }
    const manager = new EntityManager(new THREE.Scene(), new ResourceManager());
    const cube = manager.add(new PulsingCube('cubo'));
    manager.update(0.016, Math.PI / 2);
    expect(cube.object3D.scale.x).toBeCloseTo(1.5);
  });

  it('OrbitingBodyEntity avança o ângulo proporcionalmente ao deltaTime e pausa no clique', () => {
    const manager = new EntityManager(new THREE.Scene(), new ResourceManager());
    const body = manager.add(new OrbitingBodyEntity('p', { name: 'P', distance: 5, speed: 2, angle: 0 }));
    manager.update(0.5, 0.5);
    expect(body.angle).toBeCloseTo(1);
    expect(body.object3D.position.x).toBeCloseTo(Math.cos(1) * 5);

    expect(body.onInteract()).toMatch(/PAUSADA/);
    manager.update(0.5, 1);
    expect(body.angle).toBeCloseTo(1); // pausado: não se move
  });

  it('a trajetória orbital é uma entidade clicável (corrige o TypeError do legado)', () => {
    const manager = new EntityManager(new THREE.Scene(), new ResourceManager());
    const path = manager.add(new OrbitPathEntity('orbita', { name: 'Órbita', distance: 5.5 }));
    expect(manager.resolveByObject3D(path.object3D)).toBe(path);
    expect(path.onInteract()).toMatch(/5\.5 UA/);
  });
});
