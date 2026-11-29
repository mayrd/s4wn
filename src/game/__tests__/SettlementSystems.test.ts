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

  test('Geologist recruitment requires 1 Tool and Pioneer expands border slowly & steadily', () => {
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

    // Pioneer slow autonomous expansion: find a border tile owned by player 1 adjacent to neutral tile
    let borderX = 0;
    let borderY = 0;
    let neutralX = 0;
    let neutralY = 0;
    outer: for (let y = 2; y < 46; y++) {
      for (let x = 2; x < 46; x++) {
        const t = loop.map.get(x, y);
        const nt = loop.map.get(x + 1, y);
        if (
          t &&
          nt &&
          t.territory === 1 &&
          nt.territory === 0 &&
          nt.terrain !== Terrain.Water &&
          nt.terrain !== Terrain.DeepWater
        ) {
          borderX = x;
          borderY = y;
          neutralX = x + 1;
          neutralY = y;
          break outer;
        }
      }
    }
    expect(borderX).toBeGreaterThan(0);

    const pioneer = loop.unitManager.spawnUnit(UnitKind.Pioneer, borderX, borderY, 1);
    pioneer.ownerId = 1;
    pioneer.isExpandingBorder = true;
    pioneer.expandTimer = 0;

    // After 10 ticks: still digging slowly, not claimed yet
    for (let i = 0; i < 10; i++) loop.tick();
    expect(loop.map.get(neutralX, neutralY)?.territory).toBe(0);

    // After 40 more ticks (total 50 >= 45): claimed!
    for (let i = 0; i < 40; i++) loop.tick();
    expect(loop.map.get(neutralX, neutralY)?.territory).toBe(1);
  });
});

