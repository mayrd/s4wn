import { Map as GameMap } from '../Map';
import { Terrain, UnitKind, UnitState } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { GeologistSystem, mineKindForMineral } from '../GeologistSystem';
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

  test('findDiscoveredVeinNear ignores undiscovered veins and returns nearest discovered vein within radius', () => {
    const map = new GameMap(20, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        map.get(x, y)!.terrain = Terrain.Grass;
      }
    }
    const sys = new GeologistSystem(map);
    sys.deserialize({
      veins: [
        { x: 10, y: 10, resource: ResourceType.Gold, richness: 3, remaining: 60, maxAmount: 60, discovered: false },
        { x: 12, y: 10, resource: ResourceType.Coal, richness: 2, remaining: 40, maxAmount: 40, discovered: true },
        { x: 14, y: 10, resource: ResourceType.IronOre, richness: 1, remaining: 20, maxAmount: 20, discovered: true },
      ],
    });

    // Undiscovered gold vein at (10, 10) must never be inspectable
    expect(sys.getDiscoveredVeinAt(10, 10)).toBeNull();
    expect(sys.findDiscoveredVeinNear(10, 10, 1.5)).toBeNull();

    // Discovered coal vein at (12, 10) is returned when tapped directly or nearby
    const nearCoal = sys.findDiscoveredVeinNear(11.4, 10.2, 1.8);
    expect(nearCoal?.resource).toBe(ResourceType.Coal);
    expect(nearCoal?.remaining).toBe(40);
    expect(nearCoal?.maxAmount).toBe(40);

    // Midpoint (13, 10) between (12, 10) and (14, 10) resolves deterministically to lower x (12, 10)
    const tie = sys.findDiscoveredVeinNear(13, 10, 1.8);
    expect(tie).toMatchObject({ x: 12, y: 10, resource: ResourceType.Coal });

    // Outside maxDist returns null
    expect(sys.findDiscoveredVeinNear(3, 3, 1.8)).toBeNull();

    // Live extraction decrements remaining ore returned by getDiscoveredVeinAt
    sys.extractFromMine(BuildingType.CoalMine, 12, 10, 15);
    const live = sys.getDiscoveredVeinAt(12, 10);
    expect(live).toMatchObject({ resource: ResourceType.Coal, remaining: 25, maxAmount: 40 });
  });

  test('mineKindForMineral maps every mountain mineral to its dedicated mine building', () => {
    expect(mineKindForMineral(ResourceType.Coal)).toBe(BuildingType.CoalMine);
    expect(mineKindForMineral(ResourceType.IronOre)).toBe(BuildingType.IronOreMine);
    expect(mineKindForMineral(ResourceType.Gold)).toBe(BuildingType.GoldMine);
    expect(mineKindForMineral(ResourceType.Sulfur)).toBe(BuildingType.SulfurMine);
  });

  test('procedural mountain seeding favors Coal (>= 40%) and spawns zero Sulfur veins', () => {
    const map = new GameMap(48, 48);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        map.get(x, y)!.terrain = Terrain.Mountain;
      }
    }
    const sys = new GeologistSystem(map);
    const veins = sys.getAllVeins();
    expect(veins.length).toBeGreaterThan(100);
    const coalCount = veins.filter((v) => v.resource === ResourceType.Coal).length;
    const ironCount = veins.filter((v) => v.resource === ResourceType.IronOre).length;
    const goldCount = veins.filter((v) => v.resource === ResourceType.Gold).length;
    const sulfurCount = veins.filter((v) => v.resource === ResourceType.Sulfur).length;

    expect(sulfurCount).toBe(0);
    expect(coalCount / veins.length).toBeGreaterThanOrEqual(0.4);
    expect(ironCount).toBeGreaterThan(0);
    expect(goldCount).toBeGreaterThan(0);
  });

  test('createCouchMatch guarantees at least 2 Coal, 1 Iron Ore, and 1 Gold vein on each seat ridge', () => {
    const { createCouchMatch, getSeatAnchors } = require('../CouchMatchSetup');
    const loop = createCouchMatch({
      width: 72,
      height: 72,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'normal' },
      ],
      localPlayerId: 1,
    });
    const anchors = getSeatAnchors(72, 72);
    const cx = 36;
    const cy = 36;
    const allVeins = loop.geologist.getAllVeins();
    expect(allVeins.filter((v: { resource: ResourceType }) => v.resource === ResourceType.Sulfur)).toHaveLength(0);

    for (const pid of [1, 2] as const) {
      const a = anchors[pid];
      const mx = a.x + (a.x < cx ? 10 : -10);
      const my = a.y + (a.y < cy ? -3 : 3);
      const near = allVeins.filter((v: { x: number; y: number }) => Math.hypot(v.x - mx, v.y - my) <= 3);
      expect(near.filter((v: { resource: ResourceType }) => v.resource === ResourceType.Coal).length).toBeGreaterThanOrEqual(2);
      expect(near.filter((v: { resource: ResourceType }) => v.resource === ResourceType.IronOre).length).toBeGreaterThanOrEqual(1);
      expect(near.filter((v: { resource: ResourceType }) => v.resource === ResourceType.Gold).length).toBeGreaterThanOrEqual(1);
    }
  });
});
