/**
 * Perfis de qualidade derivados de docs/REQUISITOS.md (V1).
 * A V2 detecta o hardware e escolhe o perfil, em vez de exigir que o usuário saiba.
 */
export type TierName = 'minimo' | 'recomendado' | 'alto';

export interface QualityProfile {
  readonly tier: TierName;
  readonly maxPixelRatio: number;
  readonly minPixelRatio: number;
  readonly antialias: boolean;
  /** Segmentos da esfera compartilhada (menos triângulos em GPU fraca). */
  readonly sphereSegments: number;
  readonly starCount: number;
}

export const PROFILES: Readonly<Record<TierName, QualityProfile>> = {
  minimo: { tier: 'minimo', maxPixelRatio: 1, minPixelRatio: 0.6, antialias: false, sphereSegments: 12, starCount: 600 },
  recomendado: { tier: 'recomendado', maxPixelRatio: 1.5, minPixelRatio: 0.75, antialias: true, sphereSegments: 20, starCount: 2000 },
  alto: { tier: 'alto', maxPixelRatio: 2, minPixelRatio: 1, antialias: true, sphereSegments: 32, starCount: 5000 }
};

export interface HardwareInfo {
  webgl2: boolean;
  /** navigator.hardwareConcurrency (threads lógicas) */
  cores: number;
  /** navigator.deviceMemory em GB (só Chrome/Edge; limitado a 8) */
  memoryGB?: number;
  /** Nome do renderizador WebGL (WEBGL_debug_renderer_info) */
  gpu: string;
}

export interface TierResult {
  supported: boolean;
  tier: TierName;
  reasons: string[];
}

const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i;
const DEDICATED_GPU = /nvidia|geforce|quadro|rtx|gtx|radeon rx|radeon pro|arc\(tm\) a|intel arc|apple m\d (pro|max|ultra)/i;

/** Função pura: recebe as informações e decide o perfil (testada em tests/quality.test.ts). */
export function classifyHardware(info: HardwareInfo): TierResult {
  const reasons: string[] = [];

  if (!info.webgl2) {
    return {
      supported: false,
      tier: 'minimo',
      reasons: ['Navegador sem WebGL 2, requisito obrigatório (Three.js r163+). Ative a aceleração de hardware ou atualize o navegador.']
    };
  }

  if (SOFTWARE_GPU.test(info.gpu)) {
    reasons.push(`Renderização por software (${info.gpu}): aceleração de hardware desligada.`);
    return { supported: true, tier: 'minimo', reasons };
  }

  if (info.cores < 4) reasons.push(`${info.cores} threads de CPU: abaixo do mínimo (4).`);
  if (info.memoryGB !== undefined && info.memoryGB < 4) reasons.push(`${info.memoryGB} GB de RAM: abaixo do mínimo (4 GB).`);
  if (reasons.length) return { supported: true, tier: 'minimo', reasons };

  if (info.cores <= 4 || (info.memoryGB !== undefined && info.memoryGB < 8)) {
    reasons.push(`${info.cores} threads${info.memoryGB !== undefined ? `, ${info.memoryGB} GB` : ''}: faixa do requisito mínimo.`);
    return { supported: true, tier: 'minimo', reasons };
  }

  if (DEDICATED_GPU.test(info.gpu) && info.cores >= 8) {
    reasons.push(`GPU dedicada (${shortGpu(info.gpu)}) e ${info.cores} threads.`);
    return { supported: true, tier: 'alto', reasons };
  }

  reasons.push(`${info.cores} threads${info.memoryGB !== undefined ? `, ${info.memoryGB} GB` : ''}, GPU ${shortGpu(info.gpu)}: faixa recomendada.`);
  return { supported: true, tier: 'recomendado', reasons };
}

function shortGpu(gpu: string): string {
  const m = gpu.match(/ANGLE \([^,]*,\s*([^(,]+)/);
  return (m ? m[1] : gpu).trim();
}

/** Lê as informações do navegador (só roda no browser). */
export function probeHardware(): HardwareInfo {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  let gpu = 'desconhecida';
  if (gl) {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return { webgl2: !!gl, cores: nav.hardwareConcurrency || 2, memoryGB: nav.deviceMemory, gpu };
}
