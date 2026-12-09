import { computeExplorerCameraFraming, matchArticulatedJointKey } from '../ExplorerMath';

describe('ExplorerMath (Canonical Joint Matching & Auto-Framing)', () => {
  it('matches both canonical Blender 4.0 J_* joints and legacy joint names', () => {
    expect(matchArticulatedJointKey('J_HipL')).toBe('leg_l');
    expect(matchArticulatedJointKey('unit-4-J_HipR')).toBe('leg_r');
    expect(matchArticulatedJointKey('J_ShoulderL')).toBe('arm_l');
    expect(matchArticulatedJointKey('J_ShoulderR.001')).toBe('arm_r');
    expect(matchArticulatedJointKey('J_Torso')).toBe('torso');
    expect(matchArticulatedJointKey('J_Head')).toBe('head');

    // Legacy fallback names
    expect(matchArticulatedJointKey('leg_l')).toBe('leg_l');
    expect(matchArticulatedJointKey('arm_r')).toBe('arm_r');
    expect(matchArticulatedJointKey('Castle_Roof')).toBeNull();
  });

  it('frames tiny resources closely and tall Castles wide enough to avoid roof clipping', () => {
    const bread = computeExplorerCameraFraming(0, 0.35, 0.22, 0.22, false);
    const swordsman = computeExplorerCameraFraming(0, 1.55, 0.35, 0.32, false);
    const castleDemo = computeExplorerCameraFraming(-0.46, 4.4, 2.3, 2.3, true);

    expect(bread.radius).toBeGreaterThanOrEqual(2.2);
    expect(bread.radius).toBeLessThan(3.0);
    expect(swordsman.radius).toBeGreaterThan(bread.radius);
    expect(swordsman.radius).toBeLessThan(4.0);
    expect(castleDemo.radius).toBeGreaterThanOrEqual(10.0);
    expect(castleDemo.targetY).toBeGreaterThan(1.5);
  });
});
