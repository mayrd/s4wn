import {
  detectQualityTier,
  nextQualityTier,
  QUALITY_PRESETS,
} from '../GraphicsQuality';

describe('GraphicsQuality', () => {
  it('selects low tier for SwiftShader / software WebGL renderers', () => {
    expect(detectQualityTier('Google SwiftShader')).toBe('low');
    expect(detectQualityTier('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))')).toBe('low');
    expect(detectQualityTier('llvmpipe (LLVM 15.0.7)')).toBe('low');
    expect(QUALITY_PRESETS.low.shadowsEnabled).toBe(false);
    expect(QUALITY_PRESETS.low.bloomEnabled).toBe(false);
  });

  it('selects high tier for discrete desktop GPUs and medium for integrated/mobile', () => {
    expect(detectQualityTier('NVIDIA GeForce RTX 4080')).toBe('high');
    expect(detectQualityTier('AMD Radeon RX 7900 XT')).toBe('high');
    expect(detectQualityTier('Intel(R) Iris(R) Xe Graphics')).toBe('medium');
    expect(QUALITY_PRESETS.high.shadowsEnabled).toBe(true);
    expect(QUALITY_PRESETS.high.toneMappingEnabled).toBe(true);
  });

  it('cycles quality tiers cleanly', () => {
    expect(nextQualityTier('low')).toBe('medium');
    expect(nextQualityTier('medium')).toBe('high');
    expect(nextQualityTier('high')).toBe('low');
  });
});
