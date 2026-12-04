import { describe, it, expect } from 'vitest';
import { PROFILES, classifyHardware } from '../src/engine/quality/HardwareTier';
import { AdaptiveResolution } from '../src/engine/quality/AdaptiveResolution';

describe('Classificação de hardware (baseada em docs/REQUISITOS.md)', () => {
  it('máquina de referência (Ryzen 5 7520U, Radeon 610M, 8 GB) → recomendado', () => {
    const r = classifyHardware({
      webgl2: true, cores: 8, memoryGB: 8,
      gpu: 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001506) Direct3D11 vs_5_0 ps_5_0, D3D11)'
    });
    expect(r).toMatchObject({ supported: true, tier: 'recomendado' });
    expect(r.reasons.join(' ')).toContain('AMD Radeon');
  });

  it('sem WebGL 2 → não suportado', () => {
    expect(classifyHardware({ webgl2: false, cores: 16, memoryGB: 8, gpu: 'x' }).supported).toBe(false);
  });

  it('renderização por software → mínimo, mesmo com CPU forte', () => {
    const r = classifyHardware({ webgl2: true, cores: 16, memoryGB: 8, gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' });
    expect(r.tier).toBe('minimo');
  });

  it('4 threads ou 4 GB → mínimo; abaixo disso, avisa que está abaixo do mínimo', () => {
    expect(classifyHardware({ webgl2: true, cores: 4, memoryGB: 8, gpu: 'Intel HD Graphics 520' }).tier).toBe('minimo');
    const low = classifyHardware({ webgl2: true, cores: 2, memoryGB: 2, gpu: 'Intel HD Graphics' });
    expect(low.tier).toBe('minimo');
    expect(low.reasons.join(' ')).toMatch(/abaixo do mínimo/);
  });

  it('GPU dedicada + 8 threads → alto', () => {
    const r = classifyHardware({ webgl2: true, cores: 12, memoryGB: 8, gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)' });
    expect(r.tier).toBe('alto');
  });

  it('máquina de desenvolvimento (i5-11400, RTX 5060, 16 GB → Chrome informa 8) → alto', () => {
    const r = classifyHardware({
      webgl2: true, cores: 12, memoryGB: 8,
      gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 (0x00002D05) Direct3D11 vs_5_0 ps_5_0, D3D11)'
    });
    expect(r.tier).toBe('alto');
  });

  it('a qualidade visual cresce do mínimo ao alto, e o mínimo dispensa pós-processamento', () => {
    const { minimo, recomendado, alto } = PROFILES;
    expect(minimo.bloom).toBe('off');
    expect(minimo.msaaSamples).toBe(0);
    expect(alto.bloom).toBe('full');
    for (const k of ['noiseOctaves', 'sphereSegments', 'starCount', 'msaaSamples'] as const) {
      expect(minimo[k], k).toBeLessThanOrEqual(recomendado[k]);
      expect(recomendado[k], k).toBeLessThanOrEqual(alto[k]);
    }
  });

  it('Safari/Firefox sem deviceMemory ainda classificam', () => {
    expect(classifyHardware({ webgl2: true, cores: 8, gpu: 'Apple GPU' }).tier).toBe('recomendado');
  });
});

describe('Resolução adaptativa', () => {
  it('reduz após 1 s de quadros lentos e respeita o mínimo', () => {
    const a = new AdaptiveResolution(0.75, 1.5);
    let changes = 0;
    for (let i = 0; i < 400; i++) if (a.sample(40, 30)) changes++; // 25 FPS por 16 s
    expect(a.pixelRatio).toBe(0.75);
    expect(changes).toBe(3); // 1.5 → 1.25 → 1.0 → 0.75
  });

  it('volta a subir com folga sustentada (vsync 60 Hz e CPU baixa)', () => {
    const a = new AdaptiveResolution(0.75, 1.5, 0.75);
    for (let i = 0; i < 60 * 9; i++) a.sample(16.7, 3);
    expect(a.pixelRatio).toBe(1.25);
  });

  it('não oscila quando o desempenho está no limite', () => {
    const a = new AdaptiveResolution(0.75, 1.5, 1);
    for (let i = 0; i < 600; i++) a.sample(18, 9); // nem lento nem com folga
    expect(a.pixelRatio).toBe(1);
  });
});
