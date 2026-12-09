import { computeSiegeMotion, resolveWarMachineAssetKey } from '../UnitVisualMath';
import { ALL_NATIONS } from '../../app/AssetManifest';

describe('UnitVisualMath (War Machines & Siege Motion)', () => {
  it('maps every playable nation to a unique sculpted war machine key', () => {
    const keys = ALL_NATIONS.map((n) => resolveWarMachineAssetKey(n));
    expect(new Set(keys).size).toBe(5);
    expect(resolveWarMachineAssetKey('romans')).toBe('romans_catapult');
    expect(resolveWarMachineAssetKey('vikings')).toBe('vikings_ram');
    expect(resolveWarMachineAssetKey('mayans')).toBe('mayans_cannon');
    expect(resolveWarMachineAssetKey('trojans')).toBe('trojans_ballista');
    expect(resolveWarMachineAssetKey('dark')).toBe('dark_engine');
  });

  it('spins wheels while rolling and drives a launch arc during siege attacks', () => {
    const walkA = computeSiegeMotion('walk', 0.2, 1);
    const walkB = computeSiegeMotion('walk', 0.6, 1);
    expect(walkA.wheelSpinX).not.toBeCloseTo(walkB.wheelSpinX, 2);
    expect(walkA.bodyBounceY).toBeGreaterThanOrEqual(0);

    const idle = computeSiegeMotion('idle', 0.5, 1);
    expect(idle.wheelSpinX).toBe(0);

    // Attack cycle transitions from wind-up (<0) to forward launch (>0.4)
    const windup = computeSiegeMotion('attack', 0.1 / 1.65, 0);
    const launch = computeSiegeMotion('attack', 0.40 / 1.65, 0);
    expect(windup.armPitchX).toBeLessThan(0);
    expect(launch.armPitchX).toBeGreaterThan(0.4);
  });
});
