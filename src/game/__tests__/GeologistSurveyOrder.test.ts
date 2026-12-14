import { Map as GameMap } from '../Map';
import { Terrain, UnitKind, UnitState } from '../types';
import { GeologistSystem } from '../GeologistSystem';
import { GameLoop } from '../GameLoop';

describe('GeologistSystem & Mountain Exploration', () => {
  test('findNearestUnsurveyedTarget prefers nearest undiscovered mineral vein and returns a walkable tile', () => {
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

  test('geologist climbs up onto a mountain massif and explores every single mountain terrain tile', () => {
    const map = new GameMap(20, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        map.get(x, y)!.terrain = Terrain.Grass;
        map.get(x, y)!.elevation = 1;
      }
    }
    // Build a 3x3 mountain massif with an elevated snow peak in the center (9 total mountain/snow tiles)
    const mountainCoords: Array<[number, number]> = [];
    for (let y = 8; y <= 10; y++) {
      for (let x = 8; x <= 10; x++) {
        map.get(x, y)!.terrain = x === 9 && y === 9 ? Terrain.Snow : Terrain.Mountain;
        map.get(x, y)!.elevation = x === 9 && y === 9 ? 6 : 4;
        mountainCoords.push([x, y]);
      }
    }

    const loop = new GameLoop(map);
    const geo = loop.unitManager.spawnUnit(UnitKind.Geologist, 6, 9);
    geo.ownerId = 1;

    // Order the Geologist to the foot/edge of the mountain (7, 9); they should climb up & survey all 9 mountain tiles
    expect(loop.unitManager.moveUnitTo(geo.id, 7, 9, map)).toBe(true);

    let stoodOnMountain = false;
    for (let t = 0; t < 450; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      const tile = map.get(Math.round(geo.x), Math.round(geo.y));
      if (tile && (tile.terrain === Terrain.Mountain || tile.terrain === Terrain.Snow)) {
        stoodOnMountain = true;
      }
      if (mountainCoords.every(([x, y]) => loop.geologist.isTileSurveyed(x, y)) && geo.state === UnitState.Idle) {
        break;
      }
    }

    expect(stoodOnMountain).toBe(true);
    for (const [x, y] of mountainCoords) {
      expect(loop.geologist.isTileSurveyed(x, y)).toBe(true);
    }
    expect(loop.geologist.getSurveyedTileCount()).toBe(mountainCoords.length);
    // All veins seeded on the massif must now be discovered
    for (const v of loop.geologist.getAllVeins()) {
      expect(v.discovered).toBe(true);
    }
    expect(geo.state).toBe(UnitState.Idle);

    // Serialization preserves surveyed mountain tiles
    const saved = loop.geologist.serialize();
    const restored = new GeologistSystem(map);
    restored.deserialize(saved);
    expect(restored.getSurveyedTileCount()).toBe(mountainCoords.length);
    for (const [x, y] of mountainCoords) {
      expect(restored.isTileSurveyed(x, y)).toBe(true);
    }
  });

  test('findNextUnsurveyedMountainTile respects reservedKeys so multiple geologists split up across a mountain', () => {
    const map = new GameMap(16, 16);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        map.get(x, y)!.terrain = Terrain.Grass;
      }
    }
    map.get(7, 7)!.terrain = Terrain.Mountain;
    map.get(8, 7)!.terrain = Terrain.Mountain;

    const sys = new GeologistSystem(map);
    const first = sys.findNextUnsurveyedMountainTile(map, 6, 7, 6);
    expect(first).toEqual({ x: 7, y: 7 });

    const reserved = new Set<string>([`${first!.x},${first!.y}`]);
    const second = sys.findNextUnsurveyedMountainTile(map, 6, 7, 6, reserved);
    expect(second).toEqual({ x: 8, y: 7 });
  });
});
