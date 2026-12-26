import { BuildingType, RESOURCE_COUNT, ResourceType, buildingInputs, buildingOutputs, maxHp, maxSettlers } from '../../economy/types';
import type { BuildingData } from '../Economy';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import {
  MEDICINE_CONSUME_INTERVAL_TICKS,
  MEDICINE_HEAL_PER_BARREL,
  getMedicineChainResourcesForNation,
  getMedicineResourceForNation,
  getTowerMedicineStatus,
  registerTowerMedicineDemands,
  tickTowerMedicineHealing,
} from '../TowerMedicine';
import { Terrain, UnitKind } from '../types';

function makeFlatMap(w = 40, h = 40): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tile = map.get(x, y);
      if (tile) {
        tile.terrain = Terrain.Grass;
        tile.elevation = 0;
        tile.territory = 1;
      }
    }
  }
  return map;
}

function addCompleteBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId = 1,
): BuildingData {
  const hp = maxHp(kind);
  const b: BuildingData = {
    index: loop.economy.nextBuildingIndex++,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress: 1.0,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
    desiredSwordsmen: kind === BuildingType.GuardTower || kind === BuildingType.Fortress ? 1 : 0,
    desiredBowmen: 0,
  };
  loop.economy.buildings.push(b);
  return b;
}

function stationSoldier(
  loop: GameLoop,
  building: BuildingData,
  kind: UnitKind,
  rank = 0,
  hp?: number,
) {
  const u = loop.unitManager.spawnUnit(kind, building.x, building.y);
  u.ownerId = building.ownerId;
  u.rank = rank;
  u.hp = hp ?? u.getMaxHp();
  loop.economy.garrisonUnit(building.index, u.id);
  u.garrison(building.index);
  return u;
}

describe('Faction-Specific Medicine Chains & Tower/Fortress Healing', () => {
  test('maps each faction to its dedicated medicine resource and production chain', () => {
    expect(getMedicineResourceForNation('romans')).toBe(ResourceType.Wine);
    expect(getMedicineResourceForNation('vikings')).toBe(ResourceType.Mead);
    expect(getMedicineResourceForNation('mayans')).toBe(ResourceType.Tequila);

    expect(getMedicineChainResourcesForNation('romans')).toEqual([ResourceType.Wine]);
    expect(getMedicineChainResourcesForNation('vikings')).toEqual([ResourceType.Honey, ResourceType.Mead]);
    expect(getMedicineChainResourcesForNation('mayans')).toEqual([ResourceType.Agave, ResourceType.Tequila]);

    expect(buildingOutputs(BuildingType.Vineyard)).toEqual([{ resource: ResourceType.Wine, amount: 1 }]);
    expect(buildingOutputs(BuildingType.Apiary)).toEqual([{ resource: ResourceType.Honey, amount: 1 }]);
    expect(buildingOutputs(BuildingType.MeadMaker)).toEqual([{ resource: ResourceType.Mead, amount: 1 }]);
    expect(buildingOutputs(BuildingType.AgaveFarm)).toEqual([{ resource: ResourceType.Agave, amount: 1 }]);
    expect(buildingInputs(BuildingType.Distillery)).toEqual([
      { resource: ResourceType.Agave, amount: 1 },
      { resource: ResourceType.Water, amount: 1 },
    ]);
    expect(buildingOutputs(BuildingType.Distillery)).toEqual([{ resource: ResourceType.Tequila, amount: 1 }]);
  });

  test('never registers a medicine demand when all stationed soldiers are at full HP', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    loop.seatNations[1] = 'romans';
    const tower = addCompleteBuilding(loop, BuildingType.GuardTower, 16, 16, 1);
    stationSoldier(loop, tower, UnitKind.Swordsman, 0); // full HP

    registerTowerMedicineDemands(loop.economy, loop.unitManager, loop.seatNations);
    const wineDemands = loop.economy.logistics
      .getDemands()
      .filter((d) => d.buildingIndex === tower.index && d.type === ResourceType.Wine);
    expect(wineDemands).toHaveLength(0);
  });

  test('Roman Wine physical logistics loop: wounded GuardTower demands Wine, carrier delivers, +70 HP per barrel heals soldier', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.seatNations[1] = 'romans';

    const castle = addCompleteBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const tower = addCompleteBuilding(loop, BuildingType.GuardTower, 16, 10, 1);
    const wounded = stationSoldier(loop, tower, UnitKind.Swordsman, 0, 40); // missing 100 HP -> 2 barrels
    const carrier = loop.unitManager.spawnUnit(UnitKind.Settler, 12, 10);
    carrier.ownerId = 1;

    // Seed 2 Wine barrels into Roman Castle stockpile
    loop.economy.addResource(ResourceType.Wine, 2, 1);
    expect(castle.ownerId).toBe(1);

    const statusBefore = getTowerMedicineStatus(tower, loop.economy, loop.unitManager, 'romans');
    expect(statusBefore.resource).toBe(ResourceType.Wine);
    expect(statusBefore.woundedCount).toBe(1);
    expect(statusBefore.totalMissingHp).toBe(100);
    expect(statusBefore.barrelsNeeded).toBe(2);

    let healedEvents = 0;
    for (let t = 0; t < 240; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      healedEvents += loop.drainCombatVisualEvents().filter((e) => e.type === 'heal').length;
      if (wounded.hp >= wounded.getMaxHp()) break;
    }

    expect(MEDICINE_HEAL_PER_BARREL).toBe(70);
    expect(wounded.hp).toBe(wounded.getMaxHp());
    expect(healedEvents).toBeGreaterThanOrEqual(2);
    expect(tower.inputBuffer[ResourceType.Wine]).toBe(0);
    expect(loop.economy.getResource(ResourceType.Wine, 1)).toBe(0);

    // Once healthy, no further Wine demand is registered
    const statusAfter = getTowerMedicineStatus(tower, loop.economy, loop.unitManager, 'romans');
    expect(statusAfter.woundedCount).toBe(0);
    expect(statusAfter.barrelsNeeded).toBe(0);
  });

  test('spills leftover HP from a single barrel across multiple wounded soldiers and prioritizes lowest HP% then highest rank', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    loop.seatNations[1] = 'romans';

    const fort = addCompleteBuilding(loop, BuildingType.Fortress, 18, 18, 1);
    const recruitLowRatio = stationSoldier(loop, fort, UnitKind.Swordsman, 0, 70); // 50% (missing 70)
    const genHalf = stationSoldier(loop, fort, UnitKind.Swordsman, 4, 200);        // 50% (missing 200)
    // Both at exactly 50% HP -> higher rank (General) must receive healing first
    fort.inputBuffer[ResourceType.Wine] = 1;
    loop.economy.addResource(ResourceType.Wine, 1, 1);
    const events: Array<{ type: 'heal' | 'tower_capture' | 'raid_warning' | 'theft'; x: number; y: number; ownerId?: number }> = [];

    expect(tickTowerMedicineHealing(loop.economy, loop.unitManager, loop.seatNations, MEDICINE_CONSUME_INTERVAL_TICKS, events)).toBe(1);
    expect(genHalf.hp).toBe(270);
    expect(recruitLowRatio.hp).toBe(70);
    expect(events).toHaveLength(1);

    // Zero-waste spillover: 2 soldiers missing 30 HP + 35 HP = 65 HP <= 70 HP -> 1 barrel heals both to full
    const fort2 = addCompleteBuilding(loop, BuildingType.Fortress, 24, 18, 1);
    const s1 = stationSoldier(loop, fort2, UnitKind.Swordsman, 0, 110); // missing 30
    const s2 = stationSoldier(loop, fort2, UnitKind.Bowman, 0, 60);     // missing 35
    fort2.inputBuffer[ResourceType.Wine] = 1;
    loop.economy.addResource(ResourceType.Wine, 1, 1);

    expect(tickTowerMedicineHealing(loop.economy, loop.unitManager, loop.seatNations, MEDICINE_CONSUME_INTERVAL_TICKS * 2, events)).toBe(1);
    expect(s1.hp).toBe(s1.getMaxHp());
    expect(s2.hp).toBe(s2.getMaxHp());
  });

  test('Vikings heal with Mead (ignoring Wine) and Mayans heal with Tequila (ignoring Mead)', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    loop.seatNations[1] = 'vikings';
    loop.seatNations[2] = 'mayans';

    const vFort = addCompleteBuilding(loop, BuildingType.Fortress, 12, 12, 1);
    const vSoldier = stationSoldier(loop, vFort, UnitKind.Swordsman, 0, 60);
    vFort.inputBuffer[ResourceType.Wine] = 2; // wrong faction medicine!

    const mFort = addCompleteBuilding(loop, BuildingType.Fortress, 26, 26, 2);
    const mSoldier = stationSoldier(loop, mFort, UnitKind.Swordsman, 0, 60);
    mFort.inputBuffer[ResourceType.Mead] = 2; // wrong faction medicine!

    const events: Array<{ type: 'heal' | 'tower_capture' | 'raid_warning' | 'theft'; x: number; y: number; ownerId?: number }> = [];
    expect(tickTowerMedicineHealing(loop.economy, loop.unitManager, loop.seatNations, MEDICINE_CONSUME_INTERVAL_TICKS, events)).toBe(0);
    expect(vSoldier.hp).toBe(60);
    expect(mSoldier.hp).toBe(60);

    // Supply the authentic faction medicine barrels
    vFort.inputBuffer[ResourceType.Mead] = 1;
    loop.economy.addResource(ResourceType.Mead, 1, 1);
    mFort.inputBuffer[ResourceType.Tequila] = 1;
    loop.economy.addResource(ResourceType.Tequila, 1, 2);

    expect(tickTowerMedicineHealing(loop.economy, loop.unitManager, loop.seatNations, MEDICINE_CONSUME_INTERVAL_TICKS * 2, events)).toBe(2);
    expect(vSoldier.hp).toBe(130);
    expect(mSoldier.hp).toBe(130);
    expect(vFort.inputBuffer[ResourceType.Wine]).toBe(2);
    expect(mFort.inputBuffer[ResourceType.Mead]).toBe(2);
  });
});
