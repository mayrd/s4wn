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
});
