import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { GeologistSystem } from '../GeologistSystem';

describe('GeologistSystem.findNearestUnsurveyedTarget', () => {
  test('prefers nearest undiscovered mineral vein and returns a walkable tile', () => {
    const map = new GameMap(24, 24);
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) {
        map.get(x, y)!.terrain = Terrain.Grass;
        map.get(x, y)!.elevation = 1;
      }
    }
    // Create a small mountain cluster around (12, 12)
    for (let y = 10; y <= 14; y++) {
      for (let x = 10; x <= 14; x++) {
        map.get(x, y)!.terrain = Terrain.Mountain;
        map.get(x, y)!.elevation = 5;
      }
    }

    const geo = new GeologistSystem(map);
    const target = geo.findNearestUnsurveyedTarget(map, 6, 6, 30);
    expect(target).not.toBeNull();
    expect(map.isPassable(target!.x, target!.y)).toBe(true);
    // Target should be near the mountain cluster
    expect(Math.hypot(target!.x - 12, target!.y - 12)).toBeLessThanOrEqual(4.5);

    // After surveying around (12, 12), fallback still finds nearest mountain edge
    geo.surveyAround(12, 12, 6);
    const fallback = geo.findNearestUnsurveyedTarget(map, 6, 6, 30);
    expect(fallback).not.toBeNull();
    expect(fallback!.vein).toBeUndefined();
    expect(map.isPassable(fallback!.x, fallback!.y)).toBe(true);
  });
});
