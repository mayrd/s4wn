import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { RoadNetwork } from '../RoadNetwork';
import { EconomyDistribution } from '../EconomyDistribution';
import { GeologistSystem } from '../GeologistSystem';

describe('Settlement Systems (Roads, Distribution, Geologist)', () => {
  test('RoadNetwork wears dirt footpaths and builds stone roads with speed bonuses', () => {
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
    expect(roads.getSpeedMultiplier(5, 5)).toBe(1.0);

    for (let i = 0; i < 12; i++) {
      roads.recordFootstep(5, 5);
    }
    expect(roads.getWear(5, 5)).toBeGreaterThanOrEqual(0.45);
    expect(roads.getSpeedMultiplier(5, 5)).toBe(1.1);

    expect(roads.buildStoneRoad(6, 5, map, 1)).toBe(true);
    expect(roads.hasStoneRoad(6, 5)).toBe(true);
    expect(roads.getSpeedMultiplier(6, 5)).toBe(1.25);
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

  test('UnitManager moves units faster on Stone Roads than on plain grass', () => {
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
    for (let x = 2; x <= 10; x++) roads.buildStoneRoad(x, 4, map, 1);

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
});
