import * as THREE from 'three';
import { EventBus } from './EventBus';
import { KindRegistry } from './Kinds';
import { PickingService } from './Picking';
import { SoAStore } from './SoAStore';
import { SystemRegistry } from './Systems';
import { World } from './World';
import { TRANSFORM_FIELDS, type TransformStore } from './InstancedBatch';
import { PROFILES, type QualityProfile } from './quality/HardwareTier';
import type { EngineEvents, EntityId } from './types';

/**
 * Extensão do motor. `install` recebe a simulação e devolve a API do plugin.
 * Um tipo novo de entidade é um plugin novo: nenhum arquivo de src/engine muda.
 */
export interface Plugin<Api = void> {
  readonly name: string;
  install(sim: Simulation): Api;
  dispose?(): void;
}

export interface SimulationOptions {
  /** Passo fixo da simulação em segundos (padrão 1/60, a taxa da maioria das telas). */
  fixedStep?: number;
  /** Máximo de passos por quadro, para não "espiralar" após travamentos. */
  maxStepsPerFrame?: number;
  profile?: QualityProfile;
}

/**
 * Núcleo SEM navegador: mundo, sistemas, tipos, picking e cena.
 * Roda inteiro no Node — é o que os testes automatizados exercitam.
 */
export class Simulation {
  readonly events = new EventBus<EngineEvents>();
  readonly world = new World(this.events);
  readonly systems = new SystemRegistry(this.events);
  readonly kinds = new KindRegistry();
  readonly picking = new PickingService();
  readonly scene = new THREE.Scene();
  readonly transforms: TransformStore = new SoAStore('transform', TRANSFORM_FIELDS, 1024);
  readonly profile: QualityProfile;
  readonly fixedStep: number;
  readonly maxStepsPerFrame: number;

  time = 0;
  private accumulator = 0;
  private readonly plugins = new Map<string, { plugin: Plugin<unknown>; api: unknown }>();

  constructor(options: SimulationOptions = {}) {
    this.fixedStep = options.fixedStep ?? 1 / 60;
    this.maxStepsPerFrame = options.maxStepsPerFrame ?? 12;
    this.profile = options.profile ?? PROFILES.recomendado;
    this.world.registerStore(this.transforms);
  }

  /** Instala um plugin (uma única vez) e devolve sua API. */
  use<Api>(plugin: Plugin<Api>): Api {
    const existing = this.plugins.get(plugin.name);
    if (existing) return existing.api as Api;
    const api = plugin.install(this);
    this.plugins.set(plugin.name, { plugin: plugin as Plugin<unknown>, api });
    return api;
  }

  hasPlugin(name: string): boolean {
    return this.plugins.has(name);
  }

  /**
   * Avança o tempo real `realDt` (s): roda os sistemas "fixed" em passos iguais e
   * depois os sistemas "frame" uma vez. Retorna quantos passos fixos rodaram.
   */
  advance(realDt: number): number {
    this.accumulator += Math.min(Math.max(realDt, 0), 0.25);
    let steps = 0;
    while (this.accumulator >= this.fixedStep && steps < this.maxStepsPerFrame) {
      this.systems.run('fixed', this.fixedStep, this.time);
      this.time += this.fixedStep;
      this.accumulator -= this.fixedStep;
      steps++;
    }
    if (steps === this.maxStepsPerFrame) this.accumulator = 0; // descarta atraso acumulado
    this.systems.run('frame', realDt, this.time);
    return steps;
  }

  /** Executa a interação do tipo da entidade e publica o resultado. */
  interact(id: EntityId): string | null {
    const kind = this.world.kindOf(id);
    if (kind === undefined) return null;
    const message = this.kinds.get(kind)?.onInteract?.(id) || `${kind} #${id}`;
    this.events.emit('interact', { id, kind, message });
    return message;
  }

  destroy(id: EntityId): boolean {
    return this.world.destroy(id);
  }

  dispose(): void {
    for (const id of [...this.world.entities()]) this.world.destroy(id);
    for (const { plugin } of [...this.plugins.values()].reverse()) plugin.dispose?.();
    this.plugins.clear();
  }
}
