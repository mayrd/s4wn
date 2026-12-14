import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import {
  FOOTPATH_WEAR_THRESHOLD,
  PACKED_ROAD_WEAR_THRESHOLD,
  ROAD_BIT_E,
  ROAD_BIT_N,
  ROAD_BIT_S,
  ROAD_BIT_W,
  RoadNetwork,
  computeRoadConnections,
} from '../RoadNetwork';
import { Pathfinder } from '../Pathfinder';
import { EconomyDistribution } from '../EconomyDistribution';
import { GeologistSystem } from '../GeologistSystem';

describe('Settlement Systems (Roads, Distribution, Geologist)', () => {
  test('RoadNetwork wears dirt footpaths, upgrades heavy traffic to packed roads, ignores water, decays & guides Pathfinder', () => {
    const map = new GameMap(16, 16);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const t = map.get(x, y);
        if (t) {
          t.terrain = Terrain.Grass;
          t.territory = 1;
        }
      }
    }
    map.setTerrain(0, 0, Terrain.Water);

    const roads = new RoadNetwork(16, 16);
    expect(roads.getSpeedMultiplier(5, 5)).toBe(1.0);

    // Water & building-blocked tiles never accrue footpath wear
    roads.recordFootstep(0, 0, 0.5, map);
    expect(roads.getWear(0, 0)).toBe(0);

    for (let i = 0; i < 11; i++) {
      roads.recordFootstep(5, 5, 0.045, map);
    }
    expect(roads.getWear(5, 5)).toBeGreaterThanOrEqual(FOOTPATH_WEAR_THRESHOLD);
    expect(roads.hasWornRoad(5, 5)).toBe(true);
    expect(roads.isMainRoad(5, 5)).toBe(false);
    expect(roads.getSpeedMultiplier(5, 5)).toBe(1.1);

    // Heavy repeated traffic packs the path into a main thoroughfare (+25% speed)
    for (let i = 0; i < 12; i++) {
      roads.recordFootstep(5, 5, 0.045, map);
    }
    expect(roads.getWear(5, 5)).toBeGreaterThanOrEqual(PACKED_ROAD_WEAR_THRESHOLD);
    expect(roads.isMainRoad(5, 5)).toBe(true);
    expect(roads.getSpeedMultiplier(5, 5)).toBe(1.25);

    // Build a worn lane along y=7 so Pathfinder detours onto it instead of direct untrampled grass along y=6
    map.roadSpeedResolver = (x, y) => roads.getPathPreferenceMultiplier(x, y);
    for (let x = 3; x <= 11; x++) {
      roads.recordFootstep(x, 7, 1.0, map);
    }
    const guidedPath = Pathfinder.findPath(map, { x: 2, y: 6 }, { x: 12, y: 6 });
    expect(guidedPath).toBeDefined();
    const tilesOnRoad = guidedPath!.getTiles().filter((pt) => pt.y === 7).length;
    expect(tilesOnRoad).toBeGreaterThanOrEqual(5);

    // Unused trail decays back to grass over time
    for (let t = 0; t < 350; t++) {
      roads.decayUnused(0.004);
    }
    expect(roads.getWear(5, 5)).toBeLessThan(FOOTPATH_WEAR_THRESHOLD);
    expect(roads.getSpeedMultiplier(5, 5)).toBe(1.0);
  });

  test('EconomyDistribution clamps and stores per-building priority weights', () => {
    const dist = new EconomyDistribution();
    expect(dist.getPriority(ResourceType.Coal, BuildingType.IronSmelter)).toBe(4);
    dist.setPriority(ResourceType.Coal, BuildingType.IronSmelter, 5);
    expect(dist.getPriority(ResourceType.Coal, BuildingType.IronSmelter)).toBe(5);
    dist.setPriority(ResourceType.Coal, BuildingType.IronSmelter, 99);
    expect(dist.getPriority(ResourceType.Coal, BuildingType.IronSmelter)).toBe(5);
    dist.setPriority(ResourceType.Coal, BuildingType.IronSmelter, -2);
    expect(dist.getPriority(ResourceType.Coal, BuildingType.IronSmelter)).toBe(1);
  });

  test('GeologistSystem discovers mountain veins and grants mine bonus', () => {
    const map = new GameMap(20, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        const t = map.get(x, y);
        if (t) {
          t.terrain = Terrain.Mountain;
        }
      }
    }

    const geo = new GeologistSystem(map);
    expect(geo.getAllVeins().length).toBeGreaterThan(0);
    expect(geo.getDiscoveredVeins().length).toBe(0);

    const found = geo.surveyAround(10, 10, 10);
    expect(found.length).toBeGreaterThan(0);
    expect(geo.getDiscoveredVeins().length).toBe(found.length);

    const first = found[0];
    expect(geo.getMineBonusMultiplier(BuildingType.Mine, first.x, first.y)).toBe(1.5);
  });

  test('UnitManager moves units faster on Worn Main Roads than on plain grass', () => {
    const { UnitManager } = require('../UnitManager');
    const { UnitKind } = require('../types');
    const map = new GameMap(16, 16);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const t = map.get(x, y);
        if (t) {
          t.terrain = Terrain.Grass;
          t.territory = 1;
        }
      }
    }
    const roads = new RoadNetwork(16, 16);
    for (let x = 2; x <= 10; x++) roads.recordFootstep(x, 4, 1.0, map);

    const um = new UnitManager();
    const uRoad = um.spawnUnit(UnitKind.Settler, 2, 4, 1);
    const uGrass = um.spawnUnit(UnitKind.Settler, 2, 8, 1);
    um.moveUnitTo(uRoad.id, 10, 4, map);
    um.moveUnitTo(uGrass.id, 10, 8, map);

    for (let i = 0; i < 30; i++) {
      um.tick(map, (x: number, y: number) => roads.getSpeedMultiplier(x, y));
    }
    expect(uRoad.x).toBeGreaterThan(uGrass.x + 0.35);
  });

  test('Economy enforces 8-item building output limit and does not register Castle as a resource sink', () => {
    const { Economy } = require('../Economy');
    const map = new GameMap(20, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        const t = map.get(x, y);
        if (t) {
          t.terrain = Terrain.Grass;
          t.territory = 1;
        }
      }
    }
    const eco = new Economy();
    eco.resources[ResourceType.Planks] = 50;
    eco.resources[ResourceType.Stone] = 50;
    const castle = eco.tryPlaceBuilding(BuildingType.Castle, 5, 5, map, 1)!;
    const wood = eco.tryPlaceBuilding(BuildingType.Woodcutter, 12, 12, map, 1)!;
    const castleIdx = castle.index;
    castle.constructionProgress = 1.0;
    wood.constructionProgress = 1.0;
    wood.isActive = true;
    wood.assignedSettlers = [1];

    // Spawn 8 wood logs at the Woodcutter's output pile
    for (let i = 0; i < Economy.BUILDING_OUTPUT_LIMIT; i++) {
      eco.logistics.spawnItem(ResourceType.Wood, wood.x, wood.y, true);
    }
    const startWood = eco.getResource(ResourceType.Wood);
    for (let i = 0; i < 40; i++) {
      eco.tick(1.0);
    }
    // Production stays paused while 8 items sit at output pile
    expect(eco.getResource(ResourceType.Wood)).toBe(startWood);
    // Castle must NOT register demands for Wood
    const castleDemands = eco.logistics.getDemands().filter((d: any) => d.buildingIndex === castleIdx);
    expect(castleDemands.length).toBe(0);
  });

  test('Geologist recruitment requires 1 Tool and no Pioneers exist', () => {
    const { createRomanSkirmish, recruitPlayerUnit } = require('../SkirmishSetup');
    const { UnitKind } = require('../types');
    const loop = createRomanSkirmish({ width: 48, height: 48, nation: 'romans' });

    // Geologist requires 1 Tool
    loop.economy.resources[ResourceType.Tools] = 0;
    expect(recruitPlayerUnit(loop, UnitKind.Geologist).ok).toBe(false);
    loop.economy.resources[ResourceType.Tools] = 2;
    const res = recruitPlayerUnit(loop, UnitKind.Geologist);
    expect(res.ok).toBe(true);
    expect(loop.economy.resources[ResourceType.Tools]).toBe(1);

    // Pioneers were removed from the game: none are spawned at match start.
    expect(loop.unitManager.units.some((u: any) => u.kind === UnitKind.Pioneer)).toBe(false);
  });

  test('computeRoadConnections produces accurate 16-state cardinal masks and clean diagonal-only bridges', () => {
    const active = new Set<string>(['5,5']);
    const has = (x: number, y: number) => active.has(`${x},${y}`);

    expect(computeRoadConnections(has, 5, 5)).toEqual({ cardinalMask: 0, diagonals: [] });

    // Straight N+S
    active.add('5,4');
    active.add('5,6');
    expect(computeRoadConnections(has, 5, 5).cardinalMask).toBe(ROAD_BIT_N | ROAD_BIT_S);

    // Straight E+W
    active.clear();
    active.add('5,5');
    active.add('4,5');
    active.add('6,5');
    expect(computeRoadConnections(has, 5, 5).cardinalMask).toBe(ROAD_BIT_E | ROAD_BIT_W);

    // 90-degree N+E bend (mask 3)
    active.clear();
    active.add('5,5');
    active.add('5,4');
    active.add('6,5');
    expect(computeRoadConnections(has, 5, 5)).toEqual({ cardinalMask: ROAD_BIT_N | ROAD_BIT_E, diagonals: [] });

    // Crossroads (mask 15)
    active.add('5,6');
    active.add('4,5');
    expect(computeRoadConnections(has, 5, 5).cardinalMask).toBe(15);

    // Diagonal-only neighbor SE emits ['se'], then disappears once shared E cardinal neighbor joins
    active.clear();
    active.add('5,5');
    active.add('6,6');
    expect(computeRoadConnections(has, 5, 5)).toEqual({ cardinalMask: 0, diagonals: ['se'] });

    active.add('6,5');
    expect(computeRoadConnections(has, 5, 5)).toEqual({ cardinalMask: ROAD_BIT_E, diagonals: [] });
  });
});
