/**
 * S4WN v2 — Anno 1800 GPU-Tiered Post-Processing, SSAO2 & Soft Sun Shadows
 *
 * - Low (SwiftShader / CI / low-end): zero post-FX passes, zero shadow passes, zero SSAO
 * - Medium (Integrated / mid GPUs):
 *   - DefaultRenderingPipeline: ACES Filmic tone mapping, warm Mediterranean ColorCurves, soft Bloom, FXAA
 *   - Soft PCF ShadowGenerator (1024px) casting onto buildings, units & SplatTerrainRenderer
 * - High (Desktop GPUs):
 *   - DefaultRenderingPipeline: ACES + ColorCurves + soft Vignette + Bloom + FXAA
 *   - SSAO2RenderingPipeline: crisp screen-space contact ambient occlusion in courtyards & eaves
 *   - Camera-following 2048px PCF ShadowGenerator casting soft sun shadows across terrain & buildings
 */

import {
  Scene,
  Camera,
  DirectionalLight,
  DefaultRenderingPipeline,
  SSAO2RenderingPipeline,
  ShadowGenerator,
  RenderTargetTexture,
  Matrix,
  Vector3,
  Color4,
  ColorCurves,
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
  private ssao: SSAO2RenderingPipeline | null = null;
  private shadowGen: ShadowGenerator | null = null;
  private casters = new Set<AbstractMesh>();
  private tier: QualityTier = 'low';
  private shadowMapSize = 0;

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

  getShadowMap(): RenderTargetTexture | null {
    return this.shadowGen?.getShadowMap() ?? null;
  }

  getShadowTransformMatrix(): Matrix | null {
    if (!this.shadowGen) return null;
    try {
      return this.shadowGen.getTransformMatrix();
    } catch {
      return null;
    }
  }

  getShadowMapSize(): number {
    return this.shadowMapSize;
  }

  getShadowDepthValues(): { x: number; y: number } {
    const minZ = this.sunLight.getDepthMinZ(this.camera);
    const maxZ = this.sunLight.getDepthMaxZ(this.camera);
    return { x: -minZ, y: Math.max(0.001, maxZ - minZ) };
  }

  isShadowFloat(): boolean {
    const sm = this.shadowGen?.getShadowMap();
    const internal = sm?.getInternalTexture();
    if (!internal) return false;
    return internal.type !== Engine.TEXTURETYPE_UNSIGNED_BYTE;
  }

  /** Keep the directional shadow frustum centered above the player's current camera focus. */
  updateShadowFocus(focusX: number, focusZ: number): void {
    if (!this.shadowGen) return;
    const dir = this.sunLight.direction;
    const len = dir.length() || 1;
    // Snap shadow camera anchor to 0.5-unit increments to eliminate shadow-edge shimmer during pans
    const sx = Math.round(focusX * 2) * 0.5;
    const sz = Math.round(focusZ * 2) * 0.5;
    const dist = 48;
    this.sunLight.position.set(
      sx - (dir.x / len) * dist,
      -(dir.y / len) * dist,
      sz - (dir.z / len) * dist,
    );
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
        pipe.bloomKernel = 52;
        pipe.imageProcessingEnabled = true;
        pipe.imageProcessing.toneMappingEnabled = preset.toneMappingEnabled;
        pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
        pipe.imageProcessing.exposure = preset.exposure;
        pipe.imageProcessing.contrast = preset.contrast;

        // Anno 1800 warm sunlit highlights + cool sky-tinted crevices color grading
        const curves = new ColorCurves();
        curves.globalSaturation = 10;
        curves.highlightsHue = 38;
        curves.highlightsDensity = 16;
        curves.shadowsHue = 216;
        curves.shadowsDensity = 12;
        pipe.imageProcessing.colorCurvesEnabled = true;
        pipe.imageProcessing.colorCurves = curves;

        if (tier === 'high') {
          pipe.imageProcessing.vignetteEnabled = true;
          pipe.imageProcessing.vignetteWeight = 1.15;
          pipe.imageProcessing.vignetteStretch = 0.45;
          pipe.imageProcessing.vignetteColor = new Color4(0.06, 0.08, 0.12, 0.0);
        }
        this.pipeline = pipe;
      } catch {
        this.pipeline = null;
      }
    }

    // Crisp SSAO2 contact shadows in courtyards, roof eaves & building bases ('high' desktop GPUs only)
    if (tier === 'high') {
      try {
        const ssao = new SSAO2RenderingPipeline(
          's4wn-ssao2',
          this.scene,
          { ssaoRatio: 0.5, blurRatio: 0.5 },
          [this.camera],
          false,
        );
        ssao.radius = 1.65;
        ssao.totalStrength = 0.72;
        ssao.samples = 16;
        ssao.expensiveBlur = true;
        ssao.maxZ = 95;
        this.ssao = ssao;
      } catch {
        this.ssao = null;
      }
    }

    if (preset.shadowsEnabled && preset.shadowMapSize > 0) {
      try {
        this.shadowMapSize = preset.shadowMapSize;
        this.sunLight.autoCalcShadowZBounds = false;
        this.sunLight.shadowMinZ = 4;
        this.sunLight.shadowMaxZ = 120;
        this.sunLight.shadowOrthoScale = 0.16;
        this.sunLight.position = new Vector3(40, 46, 40);

        const sg = new ShadowGenerator(preset.shadowMapSize, this.sunLight);
        // Poisson sampling writes a standard sampler2D depth texture compatible with both
        // Babylon PBR buildings AND SplatTerrainRenderer's custom shader!
        sg.usePoissonSampling = true;
        sg.darkness = 0.34;
        sg.bias = 0.0018;
        sg.normalBias = 0.015;
        for (const m of this.casters) {
          if (!m.isDisposed()) {
            sg.addShadowCaster(m, false);
          }
        }
        this.shadowGen = sg;
      } catch {
        this.shadowGen = null;
        this.shadowMapSize = 0;
      }
    }
  }

  private disposeEffects(): void {
    if (this.ssao) {
      try {
        this.ssao.dispose();
      } catch {
        // Ignore
      }
      this.ssao = null;
    }
    if (this.pipeline) {
      this.pipeline.dispose();
      this.pipeline = null;
    }
    if (this.shadowGen) {
      this.shadowGen.dispose();
      this.shadowGen = null;
      this.shadowMapSize = 0;
    }
  }

  dispose(): void {
    this.disposeEffects();
    this.casters.clear();
  }
}
