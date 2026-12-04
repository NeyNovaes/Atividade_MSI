import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { QualityProfile } from '../quality/HardwareTier';

/**
 * Cadeia HDR: a cena é desenhada num alvo de ponto flutuante (half float, com MSAA),
 * o bloom espalha só o que passa do limiar de brilho (estrela, lava, estrelas
 * brilhantes) e o OutputPass aplica o tone mapping ACES e a conversão para sRGB.
 *
 * Sem este passe (perfil mínimo), os próprios shaders aplicam o tone mapping.
 */
export class PostProcessing {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private readonly bloomScale: number;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    profile: QualityProfile
  ) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: profile.msaaSamples
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloomScale = profile.bloom === 'half' ? 0.5 : 1;
    // Limiar acima de 1: só o que é realmente emissivo (HDR) brilha
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x * this.bloomScale, size.y * this.bloomScale), 0.5, 0.45, 1.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.fixBloomSize();
  }

  setPixelRatio(ratio: number): void {
    this.composer.setPixelRatio(ratio);
    this.fixBloomSize();
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.bloom.dispose();
    this.composer.dispose();
  }

  /** O composer redimensiona todos os passes; o bloom em meia resolução precisa ser corrigido. */
  private fixBloomSize(): void {
    if (this.bloomScale === 1) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.bloom.setSize(Math.round(size.x * this.bloomScale), Math.round(size.y * this.bloomScale));
  }
}
