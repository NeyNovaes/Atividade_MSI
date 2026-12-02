import type { EventBus } from './EventBus';
import type { EngineEvents } from './types';

/**
 * fixed: roda em passo fixo (simulação determinística, testável).
 * frame: roda uma vez por quadro desenhado (sincronizar GPU, animações visuais).
 */
export type Phase = 'fixed' | 'frame';

export interface System {
  readonly name: string;
  readonly phase: Phase;
  enabled?: boolean;
  update(dt: number, time: number): void;
}

/**
 * Executa os sistemas na ordem em que foram registrados.
 * Isolamento de falhas: um sistema que lança erro é desligado e o resto continua.
 */
export class SystemRegistry {
  private readonly list: System[] = [];

  constructor(private readonly events: EventBus<EngineEvents>) {}

  add(system: System): System {
    if (this.list.some((s) => s.name === system.name)) {
      throw new Error(`Já existe um sistema chamado "${system.name}".`);
    }
    system.enabled ??= true;
    this.list.push(system);
    return system;
  }

  get(name: string): System | undefined {
    return this.list.find((s) => s.name === name);
  }

  run(phase: Phase, dt: number, time: number): void {
    for (const system of this.list) {
      if (system.phase !== phase || system.enabled === false) continue;
      try {
        system.update(dt, time);
      } catch (error) {
        system.enabled = false;
        this.events.emit('system:error', { system: system.name, error });
      }
    }
  }

  get names(): string[] {
    return this.list.map((s) => s.name);
  }
}
