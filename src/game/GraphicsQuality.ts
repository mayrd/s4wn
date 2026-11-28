/**
 * S4WN v2 — Pure-Logic Graphics Quality Tier System (AAA Phase A)
 *
 * Auto-detects software WebGL (SwiftShader / llvmpipe / CI) -> 'low' so
 * headless tests & low-end devices stay fast, while desktop GPUs get full
 * ACES Filmic tone mapping, Bloom, FXAA, and Cascaded Shadow Maps.
 */

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityPreset {
  tier: QualityTier;
  label: string;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  bloomEnabled: boolean;
  bloomWeight: number;
  fxaaEnabled: boolean;
  toneMappingEnabled: boolean;
  exposure: number;
  contrast: number;
}

export const QUALITY_ORDER: readonly QualityTier[] = ['low', 'medium', 'high'];

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  low: {
    tier: 'low',
    label: 'Low (Fast)',
    shadowsEnabled: false,
    shadowMapSize: 0,
    bloomEnabled: false,
    bloomWeight: 0,
    fxaaEnabled: false,
    toneMappingEnabled: false,
    exposure: 1.0,
    contrast: 1.0,
  },
  medium: {
    tier: 'medium',
    label: 'Medium (Balanced)',
    shadowsEnabled: true,
    shadowMapSize: 512,
    bloomEnabled: true,
    bloomWeight: 0.14,
    fxaaEnabled: true,
    toneMappingEnabled: true,
    exposure: 1.06,
    contrast: 1.08,
  },
  high: {
    tier: 'high',
    label: 'High (AAA)',
    shadowsEnabled: true,
    shadowMapSize: 1024,
    bloomEnabled: true,
    bloomWeight: 0.20,
    fxaaEnabled: true,
    toneMappingEnabled: true,
    exposure: 1.10,
    contrast: 1.12,
  },
};

const SOFTWARE_GPU_PATTERN = /(swiftshader|llvmpipe|software|mesa offscreen|basic render)/i;
const INTEGRATED_OR_MOBILE_PATTERN = /(intel|mali|adreno|powervr|apple gpu)/i;

export function detectQualityTier(rendererString?: string | null): QualityTier {
  if (!rendererString) return 'medium';
  if (SOFTWARE_GPU_PATTERN.test(rendererString)) return 'low';
  if (INTEGRATED_OR_MOBILE_PATTERN.test(rendererString)) return 'medium';
  return 'high';
}

export function nextQualityTier(current: QualityTier): QualityTier {
  const idx = QUALITY_ORDER.indexOf(current);
  return QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length];
}
