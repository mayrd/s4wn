import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { computeSpatialMix, computeCameraBiomeWeights, SoundThrottle } from '../AudioEcology';

describe('AudioEcology', () => {
  test('computeSpatialMix attenuates with distance and pans left/right', () => {
    const center = computeSpatialMix(20, 20, 20, 20, 18);
    expect(center.gain).toBeGreaterThan(0.8);
    expect(center.pan).toBeCloseTo(0, 4);

    const right = computeSpatialMix(30, 20, 20, 20, 18);
    expect(right.gain).toBeGreaterThan(0);
    expect(right.gain).toBeLessThan(center.gain);
    expect(right.pan).toBeGreaterThan(0.2);

    const left = computeSpatialMix(10, 20, 20, 20, 18);
    expect(left.pan).toBeLessThan(-0.2);

    const far = computeSpatialMix(80, 80, 20, 20, 18);
    expect(far.gain).toBe(0);
  });

  test('computeCameraBiomeWeights reflects local forest, water, and waterfall proximity', () => {
    const map = new GameMap(32, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const tile = map.get(x, y);
        if (tile) {
          tile.terrain = x < 16 ? Terrain.Forest : Terrain.Water;
        }
      }
    }

    const forestCam = computeCameraBiomeWeights(map, 6, 16, []);
    expect(forestCam.forest).toBeGreaterThan(0.8);
    expect(forestCam.water).toBe(0);

    const shoreCam = computeCameraBiomeWeights(map, 16, 16, [{ x: 18, z: 16 }]);
    expect(shoreCam.forest).toBeGreaterThan(0.3);
    expect(shoreCam.water).toBeGreaterThan(0.3);
    expect(shoreCam.waterfall).toBeGreaterThan(0.7);
  });

  test('SoundThrottle enforces per-sound cooldown and global concurrency cap', () => {
    const throttle = new SoundThrottle(2);
    expect(throttle.tryAcquire('axe_chop', 1000, 150, 300)).toBe(true);
    // Blocked by cooldown
    expect(throttle.tryAcquire('axe_chop', 1080, 150, 300)).toBe(false);
    // Different sound allowed (2nd active voice)
    expect(throttle.tryAcquire('pickaxe_clink', 1100, 150, 300)).toBe(true);
    // 3rd concurrent voice blocked
    expect(throttle.tryAcquire('door_creak', 1120, 150, 300)).toBe(false);
    // Once earlier voices expire, allowed again
    expect(throttle.tryAcquire('axe_chop', 1500, 150, 300)).toBe(true);
  });
});
