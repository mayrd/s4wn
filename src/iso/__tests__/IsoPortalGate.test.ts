import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  PORTAL_FLAME_FRAMES,
  PORTAL_GATE_LAYOUT,
  PORTAL_GATE_SPRITE,
  PORTAL_RUNE_FRAMES,
  PORTAL_VORTEX_FRAMES,
  computePortalGateAnimation,
  resolvePortalGateState,
} from '../IsoPortalGate';

describe('IsoPortalGate — Settlers II portal animations & atlas integrity', () => {
  test('resolvePortalGateState distinguishes neutral, enemy, and captured gates', () => {
    expect(resolvePortalGateState(0, false, 1)).toBe('neutral');
    expect(resolvePortalGateState(2, false, 1)).toBe('enemy');
    expect(resolvePortalGateState(1, false, 1)).toBe('captured');
    expect(resolvePortalGateState(2, true, 1)).toBe('captured');
  });

  test('computePortalGateAnimation applies correct palettes, dimming, beam, and motes per state', () => {
    const neutral = computePortalGateAnimation(0.5, 0, false, 1, true);
    expect(neutral.state).toBe('neutral');
    expect(neutral.outerColor).toBe(0x38d9f5);
    expect(neutral.beamAlpha).toBe(0);
    expect(neutral.dimAlpha).toBe(1.0);
    expect(neutral.motes.length).toBe(4);

    const enemy = computePortalGateAnimation(0.5, 2, false, 1, true);
    expect(enemy.state).toBe('enemy');
    expect(enemy.outerColor).toBe(0xff5a4a);
    expect(enemy.beamAlpha).toBe(0);

    const captured = computePortalGateAnimation(0.5, 1, true, 1, true);
    expect(captured.state).toBe('captured');
    expect(captured.outerColor).toBe(0xffd859);
    expect(captured.beamAlpha).toBeGreaterThan(0);
    expect(captured.motes.length).toBe(6);

    const fogged = computePortalGateAnimation(0.5, 0, false, 1, false);
    expect(fogged.dimAlpha).toBeLessThan(0.8);
    expect(fogged.vortexAlpha).toBeLessThan(neutral.vortexAlpha);
    expect(fogged.motes).toHaveLength(0);
  });

  test('cycles through all vortex, rune, and staggered brazier flame animation frames with smooth crossfade blends', () => {
    const vortexKeys = new Set<string>();
    const runeKeys = new Set<string>();
    const flameLeftKeys = new Set<string>();
    const flameRightKeys = new Set<string>();
    let sawNonTrivialVortexBlend = false;
    let sawNonTrivialRuneBlend = false;
    let sawNonTrivialFlameBlend = false;

    for (let i = 0; i < 40; i++) {
      const anim = computePortalGateAnimation(i * 0.09, 0, false, 1, true);
      vortexKeys.add(anim.vortexKey);
      runeKeys.add(anim.runeKey);
      flameLeftKeys.add(anim.flameKeyLeft);
      flameRightKeys.add(anim.flameKeyRight);
      expect(anim.flameKeyLeft).not.toBe(anim.flameKeyRight);
      expect(anim.vortexNextKey).not.toBe(anim.vortexKey);
      expect(anim.runeNextKey).not.toBe(anim.runeKey);
      expect(anim.flameNextKeyLeft).not.toBe(anim.flameKeyLeft);
      expect(anim.vortexBlend).toBeGreaterThanOrEqual(0);
      expect(anim.vortexBlend).toBeLessThanOrEqual(1);
      expect(anim.runeBlend).toBeGreaterThanOrEqual(0);
      expect(anim.runeBlend).toBeLessThanOrEqual(1);
      expect(anim.flameBlend).toBeGreaterThanOrEqual(0);
      expect(anim.flameBlend).toBeLessThanOrEqual(1);
      if (anim.vortexBlend > 0.05 && anim.vortexBlend < 0.95) sawNonTrivialVortexBlend = true;
      if (anim.runeBlend > 0.05 && anim.runeBlend < 0.95) sawNonTrivialRuneBlend = true;
      if (anim.flameBlend > 0.05 && anim.flameBlend < 0.95) sawNonTrivialFlameBlend = true;
    }

    expect(vortexKeys.size).toBe(PORTAL_VORTEX_FRAMES);
    expect(runeKeys.size).toBe(PORTAL_RUNE_FRAMES);
    expect(flameLeftKeys.size).toBe(PORTAL_FLAME_FRAMES);
    expect(flameRightKeys.size).toBe(PORTAL_FLAME_FRAMES);
    expect(sawNonTrivialVortexBlend).toBe(true);
    expect(sawNonTrivialRuneBlend).toBe(true);
    expect(sawNonTrivialFlameBlend).toBe(true);
  });

  test('buildings_atlas.json contains portal_gate and every animation frame with valid dimensions', () => {
    const atlasPath = path.resolve(process.cwd(), 'assets/sprites/buildings_atlas.json');
    const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8')) as {
      frames: Record<string, { frame: { w: number; h: number } }>;
    };

    const gate = atlas.frames[PORTAL_GATE_SPRITE];
    expect(gate).toBeDefined();
    expect(gate.frame.w).toBeGreaterThan(200);
    expect(gate.frame.h).toBeGreaterThan(200);

    for (let f = 0; f < PORTAL_VORTEX_FRAMES; f++) {
      const entry = atlas.frames[`portal_vortex_${f}`];
      expect(entry).toBeDefined();
      expect(entry.frame.w).toBeGreaterThan(0);
      expect(entry.frame.h).toBeGreaterThan(0);
    }
    for (let f = 0; f < PORTAL_RUNE_FRAMES; f++) {
      const entry = atlas.frames[`portal_runes_${f}`];
      expect(entry).toBeDefined();
      expect(entry.frame.w).toBeGreaterThan(0);
      expect(entry.frame.h).toBeGreaterThan(0);
    }
    for (let f = 0; f < PORTAL_FLAME_FRAMES; f++) {
      const entry = atlas.frames[`portal_flame_${f}`];
      expect(entry).toBeDefined();
      expect(entry.frame.w).toBeGreaterThan(0);
      expect(entry.frame.h).toBeGreaterThan(0);
    }

    expect(PORTAL_GATE_LAYOUT.hitBounds.halfW).toBeGreaterThan(30);
    expect(PORTAL_GATE_LAYOUT.hitBounds.topY).toBeLessThan(-70);
    expect(PORTAL_GATE_LAYOUT.brazierOffsets).toHaveLength(2);
  });
});
