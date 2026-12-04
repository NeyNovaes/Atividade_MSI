import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Simulation, type Plugin } from './Simulation';
import { AdaptiveResolution } from './quality/AdaptiveResolution';
import { PROFILES, type QualityProfile } from './quality/HardwareTier';
import { PostProcessing } from './render/PostProcessing';
import type { EntityId } from './types';

export interface EngineStats {
  fps: number;
  /** Intervalo médio entre quadros (inclui espera pela GPU). */
  frameMs: number;
  /** Tempo médio de CPU do quadro (simulação + envio à GPU). */
  cpuMs: number;
  entities: number;
  drawCalls: number;
  triangles: number;
  pixelRatio: number;
  tier: string;
}

export interface EngineOptions {
  profile?: QualityProfile;
  /** Resolução adaptativa (padrão: ligada). */
  adaptive?: boolean;
  /** Força uma densidade de pixels fixa (ex.: benchmark). */
  pixelRatio?: number;
  onStats?(stats: EngineStats): void;
  onInteract?(message: string, id: EntityId): void;
  onError?(message: string): void;
}

/**
 * Camada de navegador: WebGL, câmera, controles, entrada e loop.
 * Toda a lógica fica na Simulation; o Engine só a alimenta e desenha.
 */
export class Engine {
  readonly sim: Simulation;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly profile: QualityProfile;
  /** Cadeia HDR (bloom + tone mapping); null no perfil mínimo. */
  readonly post: PostProcessing | null;
  private readonly adaptive: AdaptiveResolution | null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private rafId: number | null = null;
  private lastFrame = 0;
  private statWindow = { frames: 0, interval: 0, cpu: 0, start: 0 };
  private pointerStart: { x: number; y: number } | null = null;
  private readonly cleanup: Array<() => void> = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly options: EngineOptions = {}
  ) {
    this.profile = options.profile ?? PROFILES.recomendado;
    this.sim = new Simulation({ profile: this.profile });

    const usePost = this.profile.bloom !== 'off';
    // Com pós-processamento o MSAA fica no alvo HDR; o canvas não precisa do próprio
    this.renderer = new THREE.WebGLRenderer({ antialias: this.profile.antialias && !usePost, powerPreference: 'high-performance' });
    const startRatio = options.pixelRatio ?? Math.min(window.devicePixelRatio, this.profile.maxPixelRatio);
    this.renderer.setPixelRatio(startRatio);
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.profile.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 1);
    // Vários passes por quadro: zera a contagem de draw calls manualmente, uma vez por quadro
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.adaptive =
      options.adaptive === false || options.pixelRatio !== undefined
        ? null
        : new AdaptiveResolution(this.profile.minPixelRatio, Math.min(window.devicePixelRatio, this.profile.maxPixelRatio), startRatio);

    this.camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.05, 2000);
    this.camera.position.set(0, 9, 24);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 400;

    // Espaço é preto. A iluminação é responsabilidade dos plugins (quem cria a fonte de luz)
    this.sim.scene.background = null;
    this.post = usePost ? new PostProcessing(this.renderer, this.sim.scene, this.camera, this.profile) : null;

    this.sim.events.on('system:error', ({ system, error }) => {
      const message = `Sistema "${system}" desativado após erro: ${error instanceof Error ? error.message : String(error)}`;
      console.error('[Engine]', message, error);
      this.options.onError?.(message);
    });

    this.bindInput();
  }

  use<Api>(plugin: Plugin<Api>): Api {
    return this.sim.use(plugin);
  }

  /**
   * Compila os shaders da cena sem travar a página (KHR_parallel_shader_compile).
   * Sem isso, a primeira visita (sem cache de shaders do navegador) congela a aba por
   * vários segundos no primeiro quadro. Compila a variante certa: com pós-processamento,
   * os materiais desenham no alvo HDR (sem tone mapping), não no canvas.
   */
  async warmUp(maxWaitMs = 60_000): Promise<void> {
    this.renderer.setRenderTarget(this.post ? this.post.composer.readBuffer : null);
    const materials = this.renderer.compile(this.sim.scene, this.camera);
    this.renderer.setRenderTarget(null);
    const programs = [...materials]
      .map((m) => (this.renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram)
      .filter((p): p is { isReady(): boolean } => !!p);
    const gl = this.renderer.getContext();
    const t0 = performance.now();
    // O compileAsync do Three.js r170 só consulta o estado; sem um flush por consulta o
    // navegador não envia o link à GPU enquanto nenhum quadro é desenhado, e a espera não termina
    while (programs.some((p) => !p.isReady()) && performance.now() - t0 < maxWaitMs) {
      gl.flush();
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastFrame = performance.now();
    this.statWindow.start = this.lastFrame;
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  /** Um quadro completo a partir do timestamp do requestAnimationFrame. */
  frame(now: number): void {
    const interval = now - this.lastFrame;
    this.lastFrame = now;
    const t0 = performance.now();
    this.step(interval / 1000);
    const cpu = performance.now() - t0;

    if (this.adaptive?.sample(interval, cpu)) {
      this.renderer.setPixelRatio(this.adaptive.pixelRatio);
      this.post?.setPixelRatio(this.adaptive.pixelRatio);
    }
    this.collectStats(now, interval, cpu);
  }

  /** Avança a simulação `dt` segundos e desenha. Público para o benchmark. */
  step(dt: number): void {
    this.sim.advance(dt);
    this.controls.update();
    this.renderer.info.reset();
    if (this.post) this.post.render();
    else this.renderer.render(this.sim.scene, this.camera);
  }

  /** Seleciona a entidade sob o ponto da tela e executa sua interação. */
  pickAt(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.sim.picking.pick(this.raycaster.ray);
    if (!hit) return null;
    const message = this.sim.interact(hit.id);
    if (message) this.options.onInteract?.(message, hit.id);
    return message;
  }

  destroy(): void {
    this.stop();
    this.cleanup.forEach((fn) => fn());
    this.sim.dispose();
    this.post?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private bindInput(): void {
    const el = this.renderer.domElement;
    const down = (e: PointerEvent) => (this.pointerStart = { x: e.clientX, y: e.clientY });
    // Só conta como clique se o ponteiro quase não se moveu (arrastar gira a câmera)
    const up = (e: PointerEvent) => {
      const s = this.pointerStart;
      this.pointerStart = null;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) this.pickAt(e.clientX, e.clientY);
    };
    const resize = () => {
      this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
      this.post?.setSize(this.container.clientWidth, this.container.clientHeight);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    window.addEventListener('resize', resize);
    this.cleanup.push(
      () => el.removeEventListener('pointerdown', down),
      () => el.removeEventListener('pointerup', up),
      () => window.removeEventListener('resize', resize)
    );
  }

  private collectStats(now: number, interval: number, cpu: number): void {
    const w = this.statWindow;
    w.frames++;
    w.interval += interval;
    w.cpu += cpu;
    if (now - w.start < 500 || !this.options.onStats) return;
    const info = this.renderer.info.render;
    this.options.onStats({
      fps: Math.round((w.frames * 1000) / (now - w.start)),
      frameMs: +(w.interval / w.frames).toFixed(1),
      cpuMs: +(w.cpu / w.frames).toFixed(2),
      entities: this.sim.world.count,
      drawCalls: info.calls,
      triangles: info.triangles,
      pixelRatio: this.renderer.getPixelRatio(),
      tier: this.profile.tier
    });
    w.frames = 0;
    w.interval = 0;
    w.cpu = 0;
    w.start = now;
  }
}
