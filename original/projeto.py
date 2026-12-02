import os
import subprocess
import json
from pathlib import Path

PROJECT_NAME = "edu3d-engine-prototype"

FILES = {
    "package.json": json.dumps({
        "name": PROJECT_NAME,
        "private": True,
        "version": "1.0.0",
        "type": "module",
        "scripts": {
            "dev": "vite",
            "build": "vite build",
            "test": "vitest run"
        },
        "dependencies": {
            "three": "^0.170.0"
        },
        "devDependencies": {
            "vite": "^6.0.0",
            "vitest": "^2.1.0"
        }
    }, indent=2),

    "index.html": """<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Edu3D Engine - Protótipo Arquitetural</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, sans-serif; overflow: hidden; background: #0f172a; color: #f8fafc; }
    #canvas-container { width: 100vw; height: 100vh; display: block; }
    #hud {
      position: fixed; top: 16px; left: 16px; z-index: 10;
      background: rgba(15, 23, 42, 0.85); backdrop-filter: blur(8px);
      border: 1px solid #334155; border-radius: 10px; padding: 16px;
      width: 320px; box-shadow: 0 10px 25px rgba(0,0,0,0.4);
    }
    h1 { font-size: 1rem; margin-bottom: 8px; color: #38bdf8; }
    .metrics { font-size: 0.82rem; color: #cbd5e1; margin-bottom: 12px; line-height: 1.5; }
    .controls { display: flex; flex-direction: column; gap: 8px; }
    button {
      background: #1e293b; color: #f8fafc; border: 1px solid #475569;
      padding: 8px 12px; border-radius: 6px; cursor: pointer; font-size: 0.82rem;
      text-align: left; transition: background 0.15s;
    }
    button:hover { background: #334155; border-color: #38bdf8; }
    button.danger:hover { border-color: #f87171; color: #fecaca; }
    #inspector {
      margin-top: 12px; padding-top: 10px; border-top: 1px solid #334155;
      font-size: 0.8rem; color: #94a3b8; min-height: 44px;
    }
  </style>
</head>
<body>
  <div id="hud">
    <h1>Edu3D Micro-Engine</h1>
    <div class="metrics" id="metrics">FPS: -- | Entidades: 0 | Draw Calls: 0</div>
    <div class="controls">
      <button id="btn-add-planet">+ Adicionar Planeta Orbital (Reuso Cache)</button>
      <button id="btn-add-batch">+ Stress Test (+200 Entidades)</button>
      <button id="btn-add-wave">+ [Desafio] Adicionar Malha Ondulatória</button>
      <button id="btn-remove-last" class="danger">- Remover Última Entidade (Dispose)</button>
    </div>
    <div id="inspector">Clique em qualquer objeto 3D para inspecionar sua lógica isolada.</div>
  </div>
  <div id="canvas-container"></div>
  <script type="module" src="/src/main.js"></script>
</body>
</html>
""",

    "src/core/Entity.js": """/**
 * Contrato base para qualquer objeto educacional gerenciado pelo motor.
 * Isola o estado e o comportamento da infraestrutura de renderização.
 */
export class Entity {
  constructor(id, name = 'Entidade 3D') {
    if (!id) throw new Error('Toda entidade requer um identificador único.');
    this.id = id;
    this.name = name;
    this.object3D = null;
    this.active = true;
    this.metadata = {};
  }

  /**
   * Chamado uma vez quando a entidade é registrada no motor.
   * @param {import('./ResourceManager.js').ResourceManager} resources
   */
  onAttach(resources) {
    throw new Error(`Entidade "${this.name}" deve implementar onAttach(resources).`);
  }

  /**
   * Ciclo de atualização lógico independente de framerate.
   * @param {number} deltaTime Tempo decorrido em segundos
   * @param {number} elapsedTime Tempo total decorrido em segundos
   */
  update(deltaTime, elapsedTime) {}

  /**
   * Callback executado quando o usuário interage (clique/raycast) com a entidade.
   * @returns {string} Mensagem ou estado pedagógico para a UI
   */
  onInteract() {
    return `${this.name} inspecionada.`;
  }

  /**
   * Hook de limpeza chamado antes da remoção definitiva da cena.
   */
  onDetach() {}
}
""",

    "src/core/ResourceManager.js": """import * as THREE from 'three';

/**
 * Gerenciador central de recursos GPU (Geometrias e Materiais).
 * Evita duplicação de código e reduz draw calls / consumo de VRAM.
 */
export class ResourceManager {
  constructor() {
    this.geometries = new Map();
    this.materials = new Map();
  }

  getGeometry(key, factoryFn) {
    if (!this.geometries.has(key)) {
      this.geometries.set(key, factoryFn());
    }
    return this.geometries.get(key);
  }

  getMaterial(key, factoryFn) {
    if (!this.materials.has(key)) {
      this.materials.set(key, factoryFn());
    }
    return this.materials.get(key);
  }

  disposeAll() {
    this.geometries.forEach((geo) => geo.dispose());
    this.materials.forEach((mat) => mat.dispose());
    this.geometries.clear();
    this.materials.clear();
  }
}
""",

    "src/core/EntityManager.js": """/**
 * Gerencia o ciclo de vida, registro, remoção e atualização das entidades.
 * Desacoplado do loop WebGL para permitir testes unitários puros.
 */
export class EntityManager {
  constructor(scene, resourceManager) {
    this.scene = scene;
    this.resourceManager = resourceManager;
    this.entities = new Map();
    this.meshToEntity = new WeakMap();
  }

  add(entity) {
    if (this.entities.has(entity.id)) {
      throw new Error(`Entidade com ID "${entity.id}" já está registrada.`);
    }

    entity.onAttach(this.resourceManager);

    if (entity.object3D) {
      this.scene.add(entity.object3D);
      this.meshToEntity.set(entity.object3D, entity);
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
      // Descarte seguro de recursos exclusivos (não cacheados)
      if (entity.ownsExclusiveResources) {
        entity.object3D.traverse((child) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) {
            Array.isArray(child.material)
              ? child.material.forEach((m) => m.dispose())
              : child.material.dispose();
          }
        });
      }
    }

    this.entities.delete(id);
    return true;
  }

  update(deltaTime, elapsedTime) {
    for (const entity of this.entities.values()) {
      if (entity.active) {
        entity.update(deltaTime, elapsedTime);
      }
    }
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
""",

    "src/core/Engine.js": """import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ResourceManager } from './ResourceManager.js';
import { EntityManager } from './EntityManager.js';

/**
 * Núcleo de execução: coordena Renderer, Câmera, Input (Raycasting) e Loop.
 * Não possui conhecimento sobre nenhuma entidade específica do domínio.
 */
export class Engine {
  constructor(container, { onInteractCallback, onStatsCallback } = {}) {
    this.container = container;
    this.onInteractCallback = onInteractCallback;
    this.onStatsCallback = onStatsCallback;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f172a);

    this.camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / container.clientHeight,
      0.1,
      1000
    );
    this.camera.position.set(0, 12, 22);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;

    this.resources = new ResourceManager();
    this.entityManager = new EntityManager(this.scene, this.resources);

    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.isRunning = false;

    this._frameCount = 0;
    this._lastFpsUpdate = 0;
    this._currentFps = 60;

    this._setupLights();
    this._bindEvents();
  }

  _setupLights() {
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    const directional = new THREE.DirectionalLight(0xffffff, 1.4);
    directional.position.set(10, 20, 15);
    this.scene.add(ambient, directional);
  }

  _bindEvents() {
    this._onResize = () => {
      if (!this.container) return;
      this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    };

    this._onPointerDown = (event) => {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const intersects = this.raycaster.intersectObjects(this.scene.children, true);

      for (const hit of intersects) {
        const entity = this.entityManager.resolveByObject3D(hit.object);
        if (entity) {
          const feedback = entity.onInteract();
          if (this.onInteractCallback) this.onInteractCallback(feedback, entity);
          break;
        }
      }
    };

    window.addEventListener('resize', this._onResize);
    this.renderer.domElement.addEventListener('pointerdown', this._onPointerDown);
  }

  registerEntity(entity) {
    return this.entityManager.add(entity);
  }

  removeEntity(id) {
    return this.entityManager.remove(id);
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.clock.start();
    this._loop();
  }

  _loop = () => {
    if (!this.isRunning) return;
    requestAnimationFrame(this._loop);

    const deltaTime = Math.min(this.clock.getDelta(), 0.1);
    const elapsedTime = this.clock.getElapsedTime();

    this.entityManager.update(deltaTime, elapsedTime);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this._updateTelemetry(elapsedTime);
  };

  _updateTelemetry(elapsedTime) {
    this._frameCount++;
    if (elapsedTime - this._lastFpsUpdate >= 0.5) {
      this._currentFps = Math.round(this._frameCount / (elapsedTime - this._lastFpsUpdate));
      this._frameCount = 0;
      this._lastFpsUpdate = elapsedTime;

      if (this.onStatsCallback) {
        this.onStatsCallback({
          fps: this._currentFps,
          entities: this.entityManager.count,
          drawCalls: this.renderer.info.render.calls
        });
      }
    }
  }

  destroy() {
    this.isRunning = false;
    window.removeEventListener('resize', this._onResize);
    this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
    this.resources.disposeAll();
    this.renderer.dispose();
  }
}
""",

    "src/entities/OrbitingBodyEntity.js": """import * as THREE from 'three';
import { Entity } from '../core/Entity.js';

/**
 * Entidade educacional: Corpo Celeste em Órbita.
 * Reutiliza geometria e materiais via ResourceManager para alta escalabilidade.
 */
export class OrbitingBodyEntity extends Entity {
  constructor(id, { name, radius = 0.6, distance = 5, speed = 1, color = 0x38bdf8, yOffset = 0 }) {
    super(id, name);
    this.radius = radius;
    this.distance = distance;
    this.speed = speed;
    this.color = color;
    this.yOffset = yOffset;
    this.angle = Math.random() * Math.PI * 2;
    this.paused = false;
  }

  onAttach(resources) {
    const geometry = resources.getGeometry('sphere-unit', () => new THREE.SphereGeometry(1, 24, 24));
    const material = resources.getMaterial(`phong-${this.color}`, () =>
      new THREE.MeshStandardMaterial({ color: this.color, roughness: 0.4, metalness: 0.2 })
    );

    this.object3D = new THREE.Mesh(geometry, material);
    this.object3D.scale.setScalar(this.radius);
    this._syncPosition();
  }

  _syncPosition() {
    this.object3D.position.set(
      Math.cos(this.angle) * this.distance,
      this.yOffset,
      Math.sin(this.angle) * this.distance
    );
  }

  update(deltaTime) {
    if (this.paused) return;
    this.angle += this.speed * deltaTime;
    this.object3D.rotation.y += 1.5 * deltaTime;
    this._syncPosition();
  }

  onInteract() {
    this.paused = !this.paused;
    const status = this.paused ? 'PAUSADA' : 'EM ÓRBITA';
    return `[${this.name}] Órbita ${status} | Raio orbital: ${this.distance.toFixed(1)} UA | Velocidade: ${this.speed.toFixed(2)} rad/s`;
  }
}
""",

    "src/entities/WaveSurfaceEntity.js": """import * as THREE from 'three';
import { Entity } from '../core/Entity.js';

/**
 * DESAFIO ADICIONAL:
 * Novo tipo de entidade educacional (Superfície de Onda Harmônica 3D)
 * adicionada ao sistema SEM NENHUMA MODIFICAÇÃO nos arquivos de src/core/.
 */
export class WaveSurfaceEntity extends Entity {
  constructor(id, name = 'Malha de Interferência Ondulatória') {
    super(id, name);
    this.amplitude = 1.2;
    this.frequency = 1.5;
    this.ownsExclusiveResources = true; // Possui malha deformável própria
  }

  onAttach() {
    const geometry = new THREE.PlaneGeometry(14, 14, 32, 32);
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      wireframe: true
    });

    this.object3D = new THREE.Mesh(geometry, material);
    this.object3D.position.y = -3.5;
  }

  update(_, elapsedTime) {
    const pos = this.object3D.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dist = Math.sqrt(x * x + z * z);
      const y = Math.sin(dist * this.frequency - elapsedTime * 3) * this.amplitude;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
  }

  onInteract() {
    this.frequency = this.frequency === 1.5 ? 3.0 : 1.5;
    return `[${this.name}] Frequência alternada para ${this.frequency.toFixed(1)} Hz (Entidade plugável sem alterar o núcleo).`;
  }
}
""",

    "src/main.js": """import { Engine } from './core/Engine.js';
import { OrbitingBodyEntity } from './entities/OrbitingBodyEntity.js';
import { WaveSurfaceEntity } from './entities/WaveSurfaceEntity.js';

const container = document.getElementById('canvas-container');
const metricsEl = document.getElementById('metrics');
const inspectorEl = document.getElementById('inspector');

const engine = new Engine(container, {
  onInteractCallback: (message) => {
    inspectorEl.textContent = message;
  },
  onStatsCallback: ({ fps, entities, drawCalls }) => {
    metricsEl.textContent = `FPS: ${fps} | Entidades: ${entities} | Draw Calls: ${drawCalls}`;
  }
});

// Cena educacional inicial: Sistema Orbital Simplificado
engine.registerEntity(
  new OrbitingBodyEntity('star-core', {
    name: 'Estrela Central',
    radius: 1.8,
    distance: 0,
    speed: 0.2,
    color: 0xfacc15
  })
);

engine.registerEntity(
  new OrbitingBodyEntity('planet-terra', {
    name: 'Planeta Azul',
    radius: 0.7,
    distance: 5.5,
    speed: 0.9,
    color: 0x38bdf8
  })
);

engine.registerEntity(
  new OrbitingBodyEntity('planet-marte', {
    name: 'Planeta Vermelho',
    radius: 0.55,
    distance: 8.5,
    speed: 0.6,
    color: 0xf87171
  })
);

engine.start();

// Controles da Interface
let counter = 1;
const palette = [0xa855f7, 0x34d399, 0xfbbf24, 0x60a5fa, 0xf472b6];

document.getElementById('btn-add-planet').addEventListener('click', () => {
  const color = palette[counter % palette.length];
  engine.registerEntity(
    new OrbitingBodyEntity(`planet-dyn-${counter}`, {
      name: `Exoplaneta #${counter}`,
      radius: 0.35 + Math.random() * 0.4,
      distance: 3 + Math.random() * 11,
      speed: 0.4 + Math.random() * 1.4,
      color,
      yOffset: (Math.random() - 0.5) * 2
    })
  );
  counter++;
});

document.getElementById('btn-add-batch').addEventListener('click', () => {
  for (let i = 0; i < 200; i++) {
    const color = palette[i % palette.length];
    engine.registerEntity(
      new OrbitingBodyEntity(`asteroid-${counter++}`, {
        name: `Asteroide #${counter}`,
        radius: 0.15 + Math.random() * 0.2,
        distance: 4 + Math.random() * 14,
        speed: 0.2 + Math.random() * 1.5,
        color,
        yOffset: (Math.random() - 0.5) * 4
      })
    );
  }
});

document.getElementById('btn-add-wave').addEventListener('click', () => {
  const waveId = 'wave-surface-demo';
  if (!engine.entityManager.entities.has(waveId)) {
    engine.registerEntity(new WaveSurfaceEntity(waveId));
    inspectorEl.textContent = 'Entidade WaveSurfaceEntity acoplada dinamicamente ao motor!';
  }
});

document.getElementById('btn-remove-last').addEventListener('click', () => {
  const ids = engine.entityManager.getAllIds();
  if (ids.length > 1) {
    const lastId = ids[ids.length - 1];
    engine.removeEntity(lastId);
    inspectorEl.textContent = `Entidade "${lastId}" removida e recursos liberados.`;
  }
});
""",

    "tests/engine.test.js": """import { describe, it, expect, vi } from 'vitest';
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

describe('Núcleo Edu3D - Testes Automatizados de Manutenção Preventiva', () => {
  it('deve registrar, atualizar via deltaTime e remover entidades de forma independente', () => {
    const scene = new THREE.Scene();
    const resources = new ResourceManager();
    const manager = new EntityManager(scene, resources);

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

  it('deve compartilhar instâncias de geometria e material via ResourceManager', () => {
    const resources = new ResourceManager();
    const factory = vi.fn(() => new THREE.SphereGeometry(1));

    const g1 = resources.getGeometry('shared-sphere', factory);
    const g2 = resources.getGeometry('shared-sphere', factory);

    expect(g1).toBe(g2);
    expect(factory).toHaveBeenCalledTimes(1);
  });
});
"""
}

def scaffold():
    root = Path(PROJECT_NAME)
    print(f" Criando estrutura do projeto em ./{PROJECT_NAME}...")

    for rel_path, content in FILES.items():
        file_path = root / rel_path
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_text(content.strip() + "\n", encoding="utf-8")
        print(f"  [OK] {rel_path}")

    print("\n Instalando dependências via npm...")
    subprocess.run(["npm", "install"], cwd=root, check=True, shell=(os.name == "nt"))

    print("\n Executando suíte de testes automatizados (Vitest)...")
    subprocess.run(["npm", "test"], cwd=root, check=True, shell=(os.name == "nt"))

    print(f"\n Pronto! Para iniciar o protótipo interativo, execute:")
    print(f"   cd {PROJECT_NAME} && npm run dev")

if __name__ == "__main__":
    scaffold()