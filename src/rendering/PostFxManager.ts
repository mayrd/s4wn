/**
 * S4WN v2 — GPU-Tiered Cinematic Post-Processing & Real Shadows (AAA Phase A)
 *
 * - Low (SwiftShader / CI / low-end): zero post-FX passes, zero shadow passes
 * - Medium / High (Desktop GPUs):
 *   - DefaultRenderingPipeline: ACES Filmic tone mapping, soft Bloom, FXAA
 *   - CascadedShadowGenerator: real directional sun shadows on buildings & units
 */

import {
  Scene,
  Camera,
  DirectionalLight,
  DefaultRenderingPipeline,
  CascadedShadowGenerator,
  ImageProcessingConfiguration,
  AbstractMesh,
  Engine,
} from '@babylonjs/core';
import { QualityTier, QUALITY_PRESETS, detectQualityTier } from '../game/GraphicsQuality';

export function queryWebGlRenderer(engine: Engine): string | null {
  try {
    const gl = (engine as unknown as { _gl?: WebGLRenderingContext })._gl;
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    }
    return String(gl.getParameter(gl.RENDERER) ?? '');
  } catch {
    return null;
  }
}

export class PostFxManager {
  private pipeline: DefaultRenderingPipeline | null = null;
  private shadowGen: CascadedShadowGenerator | null = null;
  private casters = new Set<AbstractMesh>();
  private tier: QualityTier = 'low';

  constructor(
    private scene: Scene,
    private camera: Camera,
    private sunLight: DirectionalLight,
    engine: Engine,
  ) {
    this.tier = detectQualityTier(queryWebGlRenderer(engine));
    this.applyTier(this.tier);
  }

  getTier(): QualityTier {
    return this.tier;
  }

  setTier(tier: QualityTier): void {
    if (tier === this.tier && (tier === 'low' ? !this.pipeline : !!this.pipeline)) return;
    this.applyTier(tier);
  }

  registerShadowCaster(mesh: AbstractMesh): void {
    this.casters.add(mesh);
    if (this.shadowGen) {
      try {
        this.shadowGen.addShadowCaster(mesh, false);
      } catch {
        // Ignore disposed or incompatible meshes
      }
    }
  }

  private applyTier(tier: QualityTier): void {
    this.tier = tier;
    this.disposeEffects();

    const preset = QUALITY_PRESETS[tier];

    if (preset.toneMappingEnabled || preset.bloomEnabled || preset.fxaaEnabled) {
      try {
        const pipe = new DefaultRenderingPipeline('s4wn-postfx', false, this.scene, [this.camera]);
        pipe.fxaaEnabled = preset.fxaaEnabled;
        pipe.bloomEnabled = preset.bloomEnabled;
        pipe.bloomWeight = preset.bloomWeight;
        pipe.bloomThreshold = 0.84;
        pipe.bloomKernel = 48;
        pipe.imageProcessingEnabled = true;
        pipe.imageProcessing.toneMappingEnabled = preset.toneMappingEnabled;
        pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
        pipe.imageProcessing.exposure = preset.exposure;
        pipe.imageProcessing.contrast = preset.contrast;
        this.pipeline = pipe;
      } catch {
        this.pipeline = null;
      }
    }

    if (preset.shadowsEnabled && preset.shadowMapSize > 0) {
      try {
        const csm = new CascadedShadowGenerator(preset.shadowMapSize, this.sunLight);
        csm.numCascades = tier === 'high' ? 3 : 2;
        csm.stabilizeCascades = true;
        csm.shadowMaxZ = 75;
        csm.darkness = 0.35;
        csm.bias = 0.004;
        for (const m of this.casters) {
          if (!m.isDisposed()) {
            csm.addShadowCaster(m, false);
          }
        }
        this.shadowGen = csm;
      } catch {
        this.shadowGen = null;
      }
    }
  }

  private disposeEffects(): void {
    if (this.pipeline) {
      this.pipeline.dispose();
      this.pipeline = null;
    }
    if (this.shadowGen) {
      this.shadowGen.dispose();
      this.shadowGen = null;
    }
  }

  dispose(): void {
    this.disposeEffects();
    this.casters.clear();
  }
}
