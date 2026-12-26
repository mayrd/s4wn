import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { GameLoop } from '../GameLoop';
import { Pathfinder } from '../Pathfinder';
import { Terrain, UnitKind, UnitState } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { tickWorkerActivity, resolveDoorwayDropTile, computeBuildingProductionInfo } from '../WorkerActivity';
import { evaluateBuildingStatus } from '../BuildCapabilities';
import { UnitManager } from '../UnitManager';

function createFlatGrassMap(width = 24, height = 24, ownerId = 1): GameMap {
  const map = new GameMap(width, height, 'demo');
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = map.get(x, y);
      if (!tile) continue;
      tile.terrain = Terrain.Grass;
      tile.elevation = 0;
      tile.territory = ownerId;
      tile.resource = null;
    }
  }
  return map;
}

describe('Mountain mine logistics & pathfinding', () => {
  it('keeps default Pathfinder.findPath rejecting mountains and routing around them', () => {
    const map = createFlatGrassMap(20, 20);
    // Vertical mountain wall at x = 10 from y = 4..14
    for (let y = 4; y <= 14; y++) {
      map.get(10, y)!.terrain = Terrain.Mountain;
    }

    expect(map.isPassable(10, 9)).toBe(false);
    expect(Pathfinder.findPath(map, { x: 8, y: 9 }, { x: 10, y: 9 })).toBeUndefined();
    expect(Pathfinder.findPath(map, { x: 10, y: 9 }, { x: 8, y: 9 })).toBeUndefined();

    const detour = Pathfinder.findPath(map, { x: 8, y: 9 }, { x: 12, y: 9 });
    expect(detour).toBeDefined();
    for (const pt of detour!.getTiles()) {
      expect(map.get(pt.x, pt.y)!.terrain).not.toBe(Terrain.Mountain);
    }
  });

  it('completes deep mountain CoalMine construction, delivers food, mines coal, and hauls coal off mountain', () => {
    const map = createFlatGrassMap(24, 24, 1);
    // 5x5 mountain plateau covering x = 10..14, y = 10..14
    for (let y = 10; y <= 14; y++) {
      for (let x = 10; x <= 14; x++) {
        map.get(x, y)!.terrain = Terrain.Mountain;
      }
    }

    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    loop.state.showFullMap = true;
    loop.localPlayerId = 1;

    // Place completed Castle (food & building materials) and StorageYard on flat Grass
    const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 5, 12, map, 1)!;
    expect(castle).not.toBeNull();
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const yard = loop.economy.tryPlaceBuilding(BuildingType.StorageYard, 5, 18, map, 1)!;
    expect(yard).not.toBeNull();
    yard.constructionProgress = 1.0;
    yard.isActive = true;

    // Seed resources for construction, tools, and miner favorite food (Bread)
    loop.economy.resources[ResourceType.Planks] = 20;
    loop.economy.resources[ResourceType.Stone] = 20;
    loop.economy.resources[ResourceType.Tools] = 5;
    loop.economy.resources[ResourceType.Bread] = 10;
    loop.economy.resources[ResourceType.Coal] = 0;

    // Place CoalMine deep inside the 5x5 mountain plateau at (12, 12)
    const mine = loop.economy.tryPlaceBuilding(BuildingType.CoalMine, 12, 12, map, 1)!;
    expect(mine).not.toBeNull();
    loop.constructionManager.registerSite(mine.index, mine.kind, mine.x, mine.y, mine.ownerId, map);

    // Spawn 6 free settlers on flat Grass near the Castle
    for (let i = 0; i < 6; i++) {
      const u = loop.unitManager.spawnUnit(UnitKind.Settler, 6 + (i % 3), 13 + Math.floor(i / 3));
      u.ownerId = 1;
    }

    // Run simulation loop via real tick()
    let coalSpawnedOnMap = false;
    let coalDeliveredToYard = false;
    for (let t = 0; t < 1600; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (loop.economy.getResource(ResourceType.Coal) > 0) {
        coalSpawnedOnMap = true;
      }
      if ((yard.inputBuffer[ResourceType.Coal] ?? 0) > 0) {
        coalDeliveredToYard = true;
        break;
      }
    }

    expect(mine.constructionProgress).toBe(1.0);
    expect(mine.assignedSettlers.length).toBeGreaterThanOrEqual(1);
    expect(coalSpawnedOnMap).toBe(true);
    expect(coalDeliveredToYard).toBe(true);

    // Continue briefly so returning carrier finishes climbing down off the mountain
    for (let t = 0; t < 200; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    // Verify no unassigned idle settler/carrier/builder is stranded on a mountain tile
    const strandedIdle = loop.unitManager.getAliveUnits().filter((u) => {
      if (u.kind !== UnitKind.Settler && u.kind !== UnitKind.Worker) return false;
      if (u.assignedBuilding !== null || u.constructionRole !== null) return false;
      if (u.logisticsTargetItemId !== null || u.logisticsTargetBuildingIndex !== null || u.carrying !== null) return false;
      if (!u.isIdle()) return false;
      return Pathfinder.isMountainTile(map, u.x, u.y);
    });
    expect(strandedIdle.length).toBe(0);
  });

  it('does not cross-block two closely-spaced mountain mines on the 8-item output cap', () => {
    const map = createFlatGrassMap(20, 20, 1);
    for (let y = 8; y <= 14; y++) {
      for (let x = 8; x <= 14; x++) {
        map.get(x, y)!.terrain = Terrain.Mountain;
      }
    }

    const economy = new Economy();
    const um = new UnitManager();
    economy.resources[ResourceType.Bread] = 10;

    // Two mines spaced exactly 2 tiles apart: (10, 12) and (12, 12)
    const mineA = economy.tryPlaceBuilding(BuildingType.CoalMine, 10, 12, map, 1)!;
    const mineB = economy.tryPlaceBuilding(BuildingType.IronOreMine, 12, 12, map, 1)!;
    expect(mineA).not.toBeNull();
    expect(mineB).not.toBeNull();
    mineA.constructionProgress = 1.0;
    mineA.isActive = true;
    mineB.constructionProgress = 1.0;
    mineB.isActive = true;
    mineB.inputBuffer[ResourceType.Meat] = 2;

    const dropA = resolveDoorwayDropTile(map, mineA.x, mineA.y, true);
    const dropB = resolveDoorwayDropTile(map, mineB.x, mineB.y, true);
    expect(Math.hypot(dropA.x - dropB.x, dropA.y - dropB.y)).toBeGreaterThan(1.1);

    // Fill Mine A's drop tile with 8 Coal crates
    for (let i = 0; i < Economy.BUILDING_OUTPUT_LIMIT; i++) {
      economy.logistics.spawnItem(ResourceType.Coal, dropA.x, dropA.y);
    }

    // Staff Mine B right at its doorway in 'inside' phase ready to start
    const minerB = um.spawnUnit(UnitKind.Settler, dropB.x, dropB.y);
    minerB.ownerId = 1;
    minerB.assignedBuilding = mineB.index;
    minerB.workPhase = 'inside';
    minerB.workTimer = 0;
    mineB.assignedSettlers.push(minerB.id);

    const events: Array<any> = [];
    tickWorkerActivity(minerB, mineB, economy, map, events, 1, 'romans');
    // Mine B must NOT stall due to Mine A's 8 items — it should start opening its door!
    expect(minerB.workPhase).toBe('opening_door_out');

    // Also verify computeBuildingProductionInfo agrees Mine B has 0 stored outputs
    const statusB = evaluateBuildingStatus(mineB, 0, Economy.BUILDING_OUTPUT_LIMIT, 5);
    const infoB = computeBuildingProductionInfo(mineB, economy, map, um.units, statusB, 0.4);
    expect(infoB).not.toBeNull();
    expect(infoB!.outputTotalStored).toBe(0);
    expect(infoB!.activityState).toBe('producing');
    expect(minerB.state).toBe(UnitState.Idle);
  });
});
