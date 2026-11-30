import {
  clampCameraXZ,
  computeKeyboardPan,
  computeScreenDragPan,
  getCameraGroundBasis,
} from '../CameraMath';

describe('CameraMath', () => {
  test('ground basis vectors are orthonormal for any alpha', () => {
    for (const alpha of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const { fx, fz, rx, rz } = getCameraGroundBasis(alpha);
      expect(Math.hypot(fx, fz)).toBeCloseTo(1, 5);
      expect(Math.hypot(rx, rz)).toBeCloseTo(1, 5);
      expect(fx * rx + fz * rz).toBeCloseTo(0, 5);
    }
  });

  test('when looking toward +Z (alpha = -PI/2), forward is +Z and right is +X', () => {
    const { fx, fz, rx, rz } = getCameraGroundBasis(-Math.PI / 2);
    expect(fx).toBeCloseTo(0, 5);
    expect(fz).toBeCloseTo(1, 5);
    expect(rx).toBeCloseTo(1, 5);
    expect(rz).toBeCloseTo(0, 5);
  });

  test('right-mouse drag moves camera target away from map center', () => {
    const next = computeScreenDragPan(32, 32, -Math.PI / 2, 36, 100, 50, 64, 64);
    // Dragging mouse right (+100) pulls ground right -> camera target shifts -X
    expect(next.x).toBeLessThan(32);
    // Dragging mouse down (+50) pulls ground down -> camera target shifts +Z (forward)
    expect(next.z).toBeGreaterThan(32);
  });

  test('right-mouse drag scales proportionally with zoom radius', () => {
    const near = computeScreenDragPan(32, 32, -Math.PI / 2, 12, 100, 0, 64, 64);
    const far = computeScreenDragPan(32, 32, -Math.PI / 2, 60, 100, 0, 64, 64);
    expect(Math.abs(far.x - 32)).toBeGreaterThan(Math.abs(near.x - 32) * 4);
  });

  test('clamps camera target strictly inside map bounds', () => {
    const clampedLow = clampCameraXZ(-50, -50, 64, 64);
    expect(clampedLow).toEqual({ x: 4, z: 4 });

    const clampedHigh = clampCameraXZ(200, 200, 64, 64);
    expect(clampedHigh).toEqual({ x: 59, z: 59 });
  });

  test('keyboard pan moves along forward and right axes', () => {
    const forward = computeKeyboardPan(32, 32, -Math.PI / 2, 1, 0, 5, 64, 64);
    expect(forward.x).toBeCloseTo(32, 5);
    expect(forward.z).toBeCloseTo(37, 5);

    const right = computeKeyboardPan(32, 32, -Math.PI / 2, 0, 1, 5, 64, 64);
    expect(right.x).toBeCloseTo(37, 5);
    expect(right.z).toBeCloseTo(32, 5);
  });

  test('computePinchZoomRadius zooms in on spread, zooms out on pinch, and clamps bounds', async () => {
    const { computePinchZoomRadius, computeTwoFingerDelta } = await import('../CameraMath');
    // Spreading fingers apart (100px -> 125px) zooms IN (smaller radius)
    expect(computePinchZoomRadius(40, 100, 125)).toBeCloseTo(32, 3);
    // Pinching together (125px -> 100px) zooms OUT (larger radius)
    expect(computePinchZoomRadius(40, 125, 100)).toBeCloseTo(50, 3);
    // Clamps to min/max bounds
    expect(computePinchZoomRadius(7, 100, 200, 6, 85)).toBe(6);
    expect(computePinchZoomRadius(80, 200, 100, 6, 85)).toBe(85);
    // Zero-distance guard
    expect(computePinchZoomRadius(30, 0, 100)).toBe(30);

    const delta = computeTwoFingerDelta(
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 120, y: 110 },
      { x: 240, y: 110 },
    );
    expect(delta.dx).toBeCloseTo(30, 5);
    expect(delta.dy).toBeCloseTo(10, 5);
    expect(delta.prevDist).toBeCloseTo(100, 5);
    expect(delta.curDist).toBeCloseTo(120, 5);
  });
});

