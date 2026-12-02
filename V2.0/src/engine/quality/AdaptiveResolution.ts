/**
 * Resolução adaptativa: se os quadros começam a atrasar, reduz a densidade de
 * pixels; quando sobra folga, volta a aumentar.
 *
 * Lição da V1: no modo headless os números eram otimistas porque o custo de
 * GPU ficava de fora. Por isso aqui a decisão usa o INTERVALO REAL entre quadros
 * (intervalo do rAF), que inclui a espera pela GPU, e não só o tempo de CPU.
 */
export interface AdaptiveOptions {
  /** Intervalo acima disto conta como quadro lento (≈ abaixo de 50 FPS). */
  slowMs?: number;
  /** Intervalo abaixo disto E CPU abaixo de fastCpuMs contam como folga. */
  fastMs?: number;
  fastCpuMs?: number;
  /** Segundos seguidos de lentidão para reduzir. */
  downAfter?: number;
  /** Segundos seguidos de folga para aumentar. */
  upAfter?: number;
  step?: number;
}

export class AdaptiveResolution {
  pixelRatio: number;
  private slowTime = 0;
  private fastTime = 0;
  private readonly o: Required<AdaptiveOptions>;

  constructor(
    readonly min: number,
    readonly max: number,
    start = max,
    options: AdaptiveOptions = {}
  ) {
    this.pixelRatio = clamp(start, min, max);
    this.o = { slowMs: 20, fastMs: 17.5, fastCpuMs: 6, downAfter: 1, upAfter: 4, step: 0.25, ...options };
  }

  /** Registra um quadro. Retorna true se a densidade de pixels mudou. */
  sample(intervalMs: number, cpuMs: number): boolean {
    const seconds = intervalMs / 1000;
    if (intervalMs > this.o.slowMs) {
      this.slowTime += seconds;
      this.fastTime = 0;
    } else if (intervalMs <= this.o.fastMs && cpuMs <= this.o.fastCpuMs) {
      this.fastTime += seconds;
      this.slowTime = 0;
    } else {
      this.slowTime = 0;
      this.fastTime = 0;
    }

    if (this.slowTime >= this.o.downAfter && this.pixelRatio > this.min) {
      this.pixelRatio = clamp(this.pixelRatio - this.o.step, this.min, this.max);
      this.slowTime = 0;
      return true;
    }
    if (this.fastTime >= this.o.upAfter && this.pixelRatio < this.max) {
      this.pixelRatio = clamp(this.pixelRatio + this.o.step, this.min, this.max);
      this.fastTime = 0;
      return true;
    }
    return false;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
