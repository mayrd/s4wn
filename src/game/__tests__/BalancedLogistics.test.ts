import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import { ConstructionManager } from '../ConstructionManager';
import { Unit } from '../Unit';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { tickWorkerActivity, WorkerVisualEvent } from '../WorkerActivity';

function createFlatGrassMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y);
      if (tile) {
        tile.terrain = Terrain.Grass;
        tile.elevation = 1;
        tile.territory = 1;
      }
    }
  }
  return map;
}

describe('Paused Production & Balanced Settler Logistics', () => {
  test('pausing Woodcutter stops chopping & producing Wood (both from inside and mid-trip)', () => {
    const map = createFlatGrassMap(24);
    for (let y = 8; y <= 14; y++) {
      for (let x = 14; x <= 18; x++) {
        map.setTerrain(x, y, Terrain.Forest);
      }
    }

    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1)!;
    hut.constructionProgress = 1.0;
    hut.isActive = false; // PAUSED!

    const unit = new Unit(1, UnitKind.Settler, 10, 11.2);
    unit.ownerId = 1;
    unit.assignTo(hut.index);
    hut.assignedSettlers.push(unit.id);

    const woodBefore = economy.getResource(ResourceType.Wood);
    const events: WorkerVisualEvent[] = [];

    for (let t = 0; t < 180; t++) {
      tickWorkerActivity(unit, hut, economy, map, events, t);
    }

    expect(unit.workPhase).toBe('inside');
    expect(hut.workerInside).toBe(false); // Window light OFF while paused
    expect(events.length).toBe(0);
    expect(economy.getResource(ResourceType.Wood)).toBe(woodBefore);
    expect(economy.logistics.getItems().filter(i => i.type === ResourceType.Wood)).toHaveLength(0);

    // Also verify aborting mid-chop when paused: worker returns empty-handed without spawning Wood
    hut.isActive = true;
    unit.workPhase = 'working';
    unit.workTimer = 10;
    unit.workTargetX = 15;
    unit.workTargetY = 10;
    hut.isActive = false;
    tickWorkerActivity(unit, hut, economy, map, events, 200);
    expect(unit.workPhase).toBe('returning');
    expect(unit.carrying).toBeNull();
    expect(unit.workTool).toBeNull();
  });

  test('carriers do not stampede 1-Wood Sawmill demand and prioritize Construction Sites & other workshops', () => {
    const map = createFlatGrassMap(30);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 30);
    economy.addResource(ResourceType.Stone, 30);
    economy.addResource(ResourceType.Wood, 10);

    // 1. Completed Sawmill needing 1 Wood (high Goods Distribution priority = 4)
    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 8, 8, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    sawmill.assignedSettlers.push(999);

    // 2. Completed Bakery needing 1 Flour + 1 Water (priority = 3)
    const bakery = economy.tryPlaceBuilding(BuildingType.Bakery, 14, 8, map, 1)!;
    bakery.constructionProgress = 1.0;
    bakery.isActive = true;
    bakery.assignedSettlers.push(998);

    // 3. Under-construction Stonecutter needing 2 Planks + 1 Stone (registered via ConstructionManager)
    const siteBuilding = economy.tryPlaceBuilding(BuildingType.Stonecutter, 12, 14, map, 1)!;
    siteBuilding.constructionProgress = 0;
    const cm = new ConstructionManager();
    const site = cm.registerSite(siteBuilding.index, siteBuilding.kind, siteBuilding.x, siteBuilding.y, 1, map);
    site.needsDigging = false;
    site.phase = 'materials';

    // Spawn loose world items: 5 Wood logs, 2 Planks, 1 Stone, 1 Flour
    for (let i = 0; i < 5; i++) {
      economy.logistics.spawnItem(ResourceType.Wood, 6, 8);
    }
    economy.logistics.spawnItem(ResourceType.Planks, 10, 12);
    economy.logistics.spawnItem(ResourceType.Planks, 10, 12);
    economy.logistics.spawnItem(ResourceType.Stone, 10, 13);
    economy.logistics.spawnItem(ResourceType.Flour, 15, 10);

    // Create 6 idle player carriers
    const um = new UnitManager();
    const carriers: Unit[] = [];
    for (let i = 0; i < 6; i++) {
      const c = um.spawnUnit(UnitKind.Settler, 10 + i, 10);
      c.ownerId = 1;
      carriers.push(c);
    }

    // Run 1 tick: Economy registers Sawmill(prio 4, needs 2 Wood) + Bakery(prio 3, needs 1 Flour); ConstructionManager registers Stonecutter(isConstruction=true)
    const skip = new Set(cm.sites.keys());
    economy.tick(1.0, skip, (r, b) => (r === ResourceType.Wood && b === BuildingType.Sawmill ? 4 : 3));
    cm.tick(um, economy, map);

    const workerAI = new WorkerAI(economy, um, map);
    workerAI.logisticsTick();

    // Count carrier assignments by destination building
    const toConstruction = carriers.filter(c => c.logisticsTargetBuildingIndex === siteBuilding.index);
    const toSawmill = carriers.filter(c => c.logisticsTargetBuildingIndex === sawmill.index);
    const toBakery = carriers.filter(c => c.logisticsTargetBuildingIndex === bakery.index);

    // Construction site (2 Planks + 1 Stone = 3 items) gets 3 carriers FIRST!
    expect(toConstruction.length).toBe(3);
    // Sawmill needs 2 Wood -> at most 2 carriers sent (NEVER stampedes all 6 carriers!)
    expect(toSawmill.length).toBe(2);
    // Remaining 6th carrier serves Bakery (Flour) instead of over-delivering Wood to Sawmill!
    expect(toBakery.length).toBe(1);
  });

  test('Wood goes to Sawmill BEFORE StorageYard, then surplus Wood flows to StorageYard', () => {
    const map = createFlatGrassMap(30);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 30);
    economy.addResource(ResourceType.Stone, 30);

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    sawmill.assignedSettlers.push(501);

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 18, 10, map, 1)!;
    yard.constructionProgress = 1.0;
    yard.isActive = true;

    // 4 loose Wood logs outside a Woodcutter at (6, 10)
    for (let i = 0; i < 4; i++) {
      economy.logistics.spawnItem(ResourceType.Wood, 6, 10);
    }

    const um = new UnitManager();
    const carriers: Unit[] = [];
    for (let i = 0; i < 4; i++) {
      const c = um.spawnUnit(UnitKind.Settler, 7, 11 + i);
      c.ownerId = 1;
      carriers.push(c);
    }

    economy.tick(1.0);
    const workerAI = new WorkerAI(economy, um, map);
    workerAI.logisticsTick();

    const toSawmill = carriers.filter(c => c.logisticsTargetBuildingIndex === sawmill.index);
    const toYard = carriers.filter(c => c.logisticsTargetBuildingIndex === yard.index);

    // Sawmill (Tier 2, 2-cycle buffer) gets 2 Wood FIRST; StorageYard (Tier 3) gets the remaining 2 surplus Wood
    expect(toSawmill.length).toBe(2);
    expect(toYard.length).toBe(2);
  });

  test('newly built Sawmill with 0 Wood in global stockpile still staffs a worker and registers Wood demand', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    economy.addResource(ResourceType.Tools, 2);

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;

    expect(economy.getResource(ResourceType.Wood)).toBe(0);

    const um = new UnitManager();
    const s = um.spawnUnit(UnitKind.Settler, 10, 12);
    s.ownerId = 1;

    economy.tick(1.0);
    // Demand is registered immediately even before the worker is assigned
    expect(
      economy.logistics.getDemands().some(
        d => d.buildingIndex === sawmill.index && d.type === ResourceType.Wood,
      ),
    ).toBe(true);

    const workerAI = new WorkerAI(economy, um, map);
    workerAI.tick();
    expect(sawmill.assignedSettlers).toContain(s.id);
  });

  test('carrier delivers Wood to footprint-blocked Sawmill and immediately returns to Idle free-settler pool', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 14, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    sawmill.assignedSettlers.push(777);

    // Block building footprint around (14, 10) just like live 3D game does (3x3 footprint)
    map.syncBuildingBlockers([{ x: 14, y: 10, hp: 100, radius: 1 }]);

    economy.logistics.spawnItem(ResourceType.Wood, 8, 10);

    const um = new UnitManager();
    const carrier = um.spawnUnit(UnitKind.Settler, 8, 11);
    carrier.ownerId = 1;

    const workerAI = new WorkerAI(economy, um, map);

    // Run simulation ticks until carrier walks to Wood, picks up, delivers to Sawmill doorway, and returns to Idle
    for (let t = 0; t < 160; t++) {
      economy.tick(1.0);
      um.tick(map);
      workerAI.logisticsTick();
      if (sawmill.inputBuffer[ResourceType.Wood] >= 1) break;
    }

    expect(sawmill.inputBuffer[ResourceType.Wood]).toBeGreaterThanOrEqual(1);
    // Carrier is immediately unassigned & back in the free-settler pool
    expect(carrier.assignedBuilding).toBeNull();
    expect(carrier.carrying).toBeNull();
    expect(carrier.logisticsTargetItemId).toBeNull();
    expect(carrier.logisticsTargetBuildingIndex).toBeNull();
    expect(carrier.isIdle()).toBe(true);
  });

  test('unreachable Wood item does not lock reservation or strand carrier', () => {
    const map = createFlatGrassMap(20);
    // Surround (16, 16) with impassable Water
    for (let y = 14; y <= 18; y++) {
      for (let x = 14; x <= 18; x++) {
        if (x === 16 && y === 16) continue;
        map.setTerrain(x, y, Terrain.Water);
      }
    }

    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);
    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 6, 6, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    sawmill.assignedSettlers.push(888);

    const item = economy.logistics.spawnItem(ResourceType.Wood, 16, 16)!;
    const um = new UnitManager();
    const carrier = um.spawnUnit(UnitKind.Settler, 6, 8);
    carrier.ownerId = 1;

    economy.tick(1.0);
    const workerAI = new WorkerAI(economy, um, map);
    workerAI.logisticsTick();

    expect(item.isReserved).toBe(false);
    expect(carrier.isIdle()).toBe(true);
    expect(carrier.logisticsTargetItemId).toBeNull();
  });

  test('carrier picks up Stone deposited by Stonecutter (even next to Mountain) and delivers it to StorageYard', () => {
    const map = createFlatGrassMap(30);
    // Place an impassable Mountain right in front (south) of the Stonecutter doorway
    map.setTerrain(8, 11, Terrain.Mountain);
    map.setTerrain(8, 12, Terrain.Mountain);

    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 30);
    economy.addResource(ResourceType.Stone, 30);

    const stonecutter = economy.tryPlaceBuilding(BuildingType.Stonecutter, 8, 10, map, 1)!;
    stonecutter.constructionProgress = 1.0;
    stonecutter.isActive = true;

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 20, 10, map, 1)!;
    yard.constructionProgress = 1.0;
    yard.isActive = true;

    map.syncBuildingBlockers([
      { x: 8, y: 10, hp: 100, radius: 1 },
      { x: 20, y: 10, hp: 100, radius: 1 },
    ]);

    const um = new UnitManager();
    const mason = um.spawnUnit(UnitKind.Settler, 8, 10);
    mason.ownerId = 1;
    mason.assignedBuilding = stonecutter.index;
    mason.workPhase = 'depositing';
    mason.workTimer = 0;
    mason.carrying = { resource: ResourceType.Stone, amount: 1 };
    stonecutter.assignedSettlers.push(mason.id);

    // Trigger Stonecutter deposit through real WorkerActivity loop, then pause passive timer
    const events: WorkerVisualEvent[] = [];
    tickWorkerActivity(mason, stonecutter, economy, map, events, 1);
    stonecutter.isActive = false;

    const dropped = economy.logistics.getItems().filter(i => i.type === ResourceType.Stone);
    expect(dropped.length).toBe(1);
    expect(Number.isInteger(dropped[0].x)).toBe(true);
    expect(Number.isInteger(dropped[0].y)).toBe(true);
    expect(map.isPassable(dropped[0].x, dropped[0].y)).toBe(true);

    // Spawn a free carrier far away near the StorageYard
    const carrier = um.spawnUnit(UnitKind.Settler, 20, 12);
    carrier.ownerId = 1;

    const workerAI = new WorkerAI(economy, um, map);
    for (let t = 0; t < 300; t++) {
      economy.tick(1.0);
      um.tick(map);
      workerAI.logisticsTick();
      if (yard.inputBuffer[ResourceType.Stone] >= 1) break;
    }

    expect(yard.inputBuffer[ResourceType.Stone]).toBeGreaterThanOrEqual(1);
    expect(carrier.carrying).toBeNull();
    expect(carrier.isIdle()).toBe(true);
  });

  test('carrier still picks up legacy fractional-coordinate Stone items (e.g. y = 10.25)', () => {
    const map = createFlatGrassMap(26);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 18, 10, map, 1)!;
    yard.constructionProgress = 1.0;
    yard.isActive = true;

    // Simulate a legacy save item with fractional doorY
    economy.logistics.spawnItem(ResourceType.Stone, 8, 10.25);

    const um = new UnitManager();
    const carrier = um.spawnUnit(UnitKind.Settler, 18, 12);
    carrier.ownerId = 1;

    const workerAI = new WorkerAI(economy, um, map);
    for (let t = 0; t < 260; t++) {
      economy.tick(1.0);
      um.tick(map);
      workerAI.logisticsTick();
      if (yard.inputBuffer[ResourceType.Stone] >= 1) break;
    }

    expect(yard.inputBuffer[ResourceType.Stone]).toBeGreaterThanOrEqual(1);
    expect(carrier.isIdle()).toBe(true);
  });
});


