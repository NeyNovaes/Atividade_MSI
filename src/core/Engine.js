import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ResourceManager } from './ResourceManager.js';
import { EntityManager } from './EntityManager.js';

/**
 * Núcleo de execução: coordena renderer, câmera, entrada (raycasting) e loop.
 * Não conhece nenhuma entidade específica do domínio — só o contrato Entity.
 *
 * A camada de interface conversa apenas com os métodos públicos desta classe;
 * nunca acessa entityManager ou resources diretamente (baixo acoplamento).
 */
export class Engine {
  constructor(container, { onInteractCallback, onStatsCallback, onErrorCallback } = {}) {
    this.container = container;
    this.onInteractCallback = onInteractCallback;
    this.onStatsCallback = onStatsCallback;
    this.onErrorCallback = onErrorCallback;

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
    this.entityManager.onEntityError = (entity, error) => {
      console.error(`[Engine] Entidade "${entity.id}" desativada após erro:`, error);
      if (this.onErrorCallback) this.onErrorCallback(entity, error);
    };

    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.isRunning = false;
    this._rafId = null;

    this._frameCount = 0;
    this._lastFpsUpdate = 0;
    this._currentFps = 0;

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

      // Objetos que não pertencem a uma entidade (luzes, auxiliares) são ignorados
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

  // ---------- API pública ----------

  registerEntity(entity) {
    return this.entityManager.add(entity);
  }

  removeEntity(id) {
    return this.entityManager.remove(id);
  }

  hasEntity(id) {
    return this.entityManager.has(id);
  }

  getEntityIds() {
    return this.entityManager.getAllIds();
  }

  get entityCount() {
    return this.entityManager.count;
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.clock.start();
    this._rafId = requestAnimationFrame(this._loop);
  }

  stop() {
    this.isRunning = false;
    if (this._rafId !== null) cancelAnimationFrame(this._rafId);
    this._rafId = null;
  }

  /**
   * Executa UM quadro: lógica -> controles -> renderização -> telemetria.
   * Público para que o benchmark possa medir quadro a quadro.
   */
  tick() {
    const deltaTime = Math.min(this.clock.getDelta(), 0.1); // evita "saltos" após aba inativa
    const elapsedTime = this.clock.elapsedTime;

    this.entityManager.update(deltaTime, elapsedTime);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this._updateTelemetry(elapsedTime);
  }

  _loop = () => {
    if (!this.isRunning) return;
    this._rafId = requestAnimationFrame(this._loop);
    this.tick();
  };

  _updateTelemetry(elapsedTime) {
    this._frameCount++;
    const window_ = elapsedTime - this._lastFpsUpdate;
    if (window_ >= 0.5) {
      this._currentFps = Math.round(this._frameCount / window_);
      this._frameCount = 0;
      this._lastFpsUpdate = elapsedTime;

      if (this.onStatsCallback) {
        this.onStatsCallback({
          fps: this._currentFps,
          entities: this.entityManager.count,
          drawCalls: this.renderer.info.render.calls,
          geometries: this.renderer.info.memory.geometries
        });
      }
    }
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
    this.entityManager.clear(); // libera recursos exclusivos de cada entidade
    this.controls.dispose();
    this.resources.disposeAll(); // libera o cache compartilhado
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
