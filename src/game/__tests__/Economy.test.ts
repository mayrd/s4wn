/**
 * TypeScript tests for Economy module
 *
 * Covers resource management, building placement, production tick,
 * damage/destruction, and save/load round-trip.
 */

import { Economy } from '../Economy';
import { evaluateBuildingStatus } from '../BuildCapabilities';
import { ConstructionManager } from '../ConstructionManager';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import { Map as GameMap } from '../Map';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';

/** Build a deterministic, fully-grass (buildable) map owned by player 1. */
function makeBuildableMap(w: number, h: number, ownerId: number = 1): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      map.setTerrain(x, y, Terrain.Grass);
    }
  }
  map.updateTerritory(ownerId, [{ x: Math.floor(w / 2), y: Math.floor(h / 2), radius: w }]);
  return map;
}

describe('Economy — resource management', () => {
  test('starts with initial Planks=20, Stone=10', () => {
    const economy = new Economy();
    expect(economy.getResource(ResourceType.Planks)).toBe(20);
    expect(economy.getResource(ResourceType.Stone)).toBe(10);
    expect(economy.getResource(ResourceType.Gold)).toBe(0);
  });

  test('addResource increases resource up to storage capacity', () => {
    const economy = new Economy();
    const added = economy.addResource(ResourceType.Gold, 50);
    expect(added).toBe(50);
    expect(economy.getResource(ResourceType.Gold)).toBe(50);
  });

  test('addResource clamps at storageCapacity', () => {
    const economy = new Economy();
    economy.storageCapacity = 100;
    economy.addResource(ResourceType.Gold, 90);
    const added = economy.addResource(ResourceType.Gold, 50);
    expect(added).toBe(10); // only 10 more room
    expect(economy.getResource(ResourceType.Gold)).toBe(100);
  });

  test('removeResource succeeds when sufficient and fails when not', () => {
    const economy = new Economy();
    expect(economy.removeResource(ResourceType.Planks, 5)).toBe(true);
    expect(economy.getResource(ResourceType.Planks)).toBe(15);
    expect(economy.removeResource(ResourceType.Planks, 1000)).toBe(false);
    expect(economy.getResource(ResourceType.Planks)).toBe(15); // unchanged
  });

  test('canAfford / spendResources', () => {
    const economy = new Economy();
    const cost = [{ resource: ResourceType.Planks, amount: 10 }, { resource: ResourceType.Stone, amount: 5 }];
    expect(economy.canAfford(cost)).toBe(true);
    expect(economy.spendResources(cost)).toBe(true);
    expect(economy.getResource(ResourceType.Planks)).toBe(10);
    expect(economy.getResource(ResourceType.Stone)).toBe(5);
  });

  test('spendResources fails and does not partially deduct if unaffordable', () => {
    const economy = new Economy();
    const cost = [{ resource: ResourceType.Planks, amount: 5 }, { resource: ResourceType.Gold, amount: 100 }];
    expect(economy.spendResources(cost)).toBe(false);
    // Planks should remain untouched since canAfford check happens first
    expect(economy.getResource(ResourceType.Planks)).toBe(20);
  });

  test('getResourceCounts returns a defensive copy', () => {
    const economy = new Economy();
    const counts = economy.getResourceCounts();
    counts[ResourceType.Planks] = 999;
    expect(economy.getResource(ResourceType.Planks)).toBe(20);
  });
});

describe('Economy — building placement', () => {
  test('tryPlaceBuilding succeeds on buildable, owned, empty tile with sufficient resources', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const building = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1);
    expect(building).not.toBeNull();
    expect(building!.kind).toBe(BuildingType.Woodcutter);
    expect(building!.x).toBe(5);
    expect(building!.y).toBe(5);
    expect(building!.constructionProgress).toBe(0);
    expect(economy.buildings.length).toBe(1);
  });

  test('tryPlaceBuilding defers cost deduction until carriers deliver materials', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    // Woodcutter costs 2 Planks + 1 Stone — not deducted up front under Settlers IV rules
    const building = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1);
    expect(building).not.toBeNull();
    expect(building!.constructionDeferredPayment).toBe(true);
    expect(economy.getResource(ResourceType.Planks)).toBe(20);
    expect(economy.getResource(ResourceType.Stone)).toBe(10);
  });

  test('tryPlaceBuilding succeeds even when construction resources are missing', () => {
    const economy = new Economy();
    economy.resources.fill(0);
    const map = makeBuildableMap(10, 10, 1);
    // Observatory costs 25 Stone + 10 Gold -- player has 0 of everything, yet site can still be placed
    const building = economy.tryPlaceBuilding(BuildingType.Observatory, 5, 5, map, 1);
    expect(building).not.toBeNull();
    expect(building!.constructionProgress).toBe(0);
    expect(building!.constructionDeferredPayment).toBe(true);
    expect(economy.buildings.length).toBe(1);
  });

  test('tryPlaceBuilding fails on unbuildable (water) tile', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    map.setTerrain(5, 5, Terrain.Water);
    const building = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1);
    expect(building).toBeNull();
  });

  test('tryPlaceBuilding fails when tile is not owned by ownerId', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 2); // owned by player 2
    const building = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1);
    expect(building).toBeNull();
  });

  test('tryPlaceBuilding fails on collision with existing building', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1);
    const second = economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1);
    expect(second).toBeNull();
    expect(economy.buildings.length).toBe(1);
  });

  test('building index increments for successive buildings', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const b1 = economy.tryPlaceBuilding(BuildingType.Woodcutter, 1, 1, map, 1);
    const b2 = economy.tryPlaceBuilding(BuildingType.Woodcutter, 6, 1, map, 1);
    expect(b2!.index).toBeGreaterThan(b1!.index);
  });

  test('tryPlaceBuilding enforces tighter isotropic walkable corridors', () => {
    const economy = new Economy();
    const map = makeBuildableMap(14, 14, 1);
    const first = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1);
    expect(first).not.toBeNull();

    // Too close: adjacent, diagonal (1,1), or 2 tiles away (< 2.3)
    expect(economy.tryPlaceBuilding(BuildingType.Woodcutter, 6, 5, map, 1)).toBeNull();
    expect(economy.tryPlaceBuilding(BuildingType.Woodcutter, 6, 6, map, 1)).toBeNull();
    expect(economy.tryPlaceBuilding(BuildingType.Woodcutter, 7, 5, map, 1)).toBeNull();

    // Clean walkable corridor (Small+Small at dx=3 or diagonal (2,2)) succeeds
    expect(economy.tryPlaceBuilding(BuildingType.Woodcutter, 8, 5, map, 1)).not.toBeNull();
    expect(economy.tryPlaceBuilding(BuildingType.Woodcutter, 8, 8, map, 1)).not.toBeNull();

    const castleEco = new Economy();
    expect(castleEco.tryPlaceBuilding(BuildingType.Castle, 5, 5, map, 1)).not.toBeNull();
    expect(castleEco.tryPlaceBuilding(BuildingType.Woodcutter, 8, 5, map, 1)).toBeNull();
    expect(castleEco.tryPlaceBuilding(BuildingType.Woodcutter, 9, 5, map, 1)).not.toBeNull();
  });

  test('getBuilding / getBuildingAt / getBuildingsByKind', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const b = economy.tryPlaceBuilding(BuildingType.Farm, 3, 3, map, 1)!;
    expect(economy.getBuilding(b.index)).toBe(b);
    expect(economy.getBuildingAt(3, 3)).toBe(b);
    expect(economy.getBuildingAt(0, 0)).toBeUndefined();
    expect(economy.getBuildingsByKind(BuildingType.Farm)).toEqual([b]);
  });

  test('removeBuilding removes it from the list', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const b = economy.tryPlaceBuilding(BuildingType.Farm, 3, 3, map, 1)!;
    expect(economy.removeBuilding(b.index)).toBe(true);
    expect(economy.buildings.length).toBe(0);
    expect(economy.removeBuilding(9999)).toBe(false);
  });
});

describe('Economy — production tick', () => {
  test('construction progresses toward completion and marks isActive', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    // Farm buildTime = 20 ticks
    const building = economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1)!;
    expect(building.constructionProgress).toBe(0);

    for (let i = 0; i < 20; i++) {
      economy.tick(1.0);
    }

    expect(building.constructionProgress).toBe(1.0);
    expect(building.isActive).toBe(true);
  });

  test('getCompleteBuildings only returns fully constructed buildings', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1);
    expect(economy.getCompleteBuildings().length).toBe(0);
    for (let i = 0; i < 20; i++) economy.tick(1.0);
    expect(economy.getCompleteBuildings().length).toBe(1);
  });

  test('getRecentConstructionCompletions reports completions for that tick only', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1);
    for (let i = 0; i < 19; i++) economy.tick(1.0);
    expect(economy.getRecentConstructionCompletions()).toBe(0);
    economy.tick(1.0); // completes on this tick
    expect(economy.getRecentConstructionCompletions()).toBe(1);
    economy.tick(1.0); // no longer completing
    expect(economy.getRecentConstructionCompletions()).toBe(0);
  });

  test('Castle has 0 buildTime and is immediately active', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    // Castle costs 8 Planks + 7 Stone, within starting resources (20P + 10S)
    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 5, 5, map, 1)!;
    economy.tick(1.0);
    expect(castle.constructionProgress).toBe(1.0);
    expect(castle.isActive).toBe(true);
  });

  test('production requires assigned settler for settler-requiring buildings', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const woodcutter = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1)!;
    // Complete construction (buildTime not defined for Woodcutter => defaults 0 via buildTime())
    // Woodcutter buildTime returns 20 per src/economy/types.ts default within Farm/Fisherman/Woodcutter list
    for (let i = 0; i < 20; i++) economy.tick(1.0);
    expect(woodcutter.constructionProgress).toBe(1.0);

    const woodBefore = economy.getResource(ResourceType.Wood);
    // Woodcutter production interval = 15 ticks, requires settler; without settler, no production
    for (let i = 0; i < 20; i++) economy.tick(1.0);
    expect(economy.getResource(ResourceType.Wood)).toBe(woodBefore);
  });

  test('production with assigned settler produces resources with no inputs (raw producer)', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const woodcutter = economy.tryPlaceBuilding(BuildingType.Woodcutter, 5, 5, map, 1)!;
    for (let i = 0; i < 20; i++) economy.tick(1.0); // finish construction
    woodcutter.assignedSettlers.push(1); // fake settler assignment

    const woodBefore = economy.getResource(ResourceType.Wood);
    // Woodcutter interval is 15 ticks, output 2 wood, no inputs required
    for (let i = 0; i < 15; i++) economy.tick(1.0);
    expect(economy.getResource(ResourceType.Wood)).toBeGreaterThan(woodBefore);
  });

  test('production with inputs is gated on available inputBuffer', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    // Sawmill requires 2 Wood input -> produces 1 Planks; needs settler
    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 1)!;
    for (let i = 0; i < 32; i++) economy.tick(1.0); // buildTime for Sawmill = 30
    expect(sawmill.constructionProgress).toBeCloseTo(1.0);
    sawmill.assignedSettlers.push(1);

    // No inputBuffer stocked -> no planks produced even after interval elapses
    const planksBefore = economy.getResource(ResourceType.Planks);
    for (let i = 0; i < 20; i++) economy.tick(1.0);
    expect(economy.getResource(ResourceType.Planks)).toBe(planksBefore); // unchanged

    // Stock the input buffer directly (simulating delivered wood) and tick again
    sawmill.inputBuffer[ResourceType.Wood] = 10;
    for (let i = 0; i < 20; i++) economy.tick(1.0);
    expect(economy.getResource(ResourceType.Planks)).toBeGreaterThan(planksBefore);
  });
});

describe('Economy — damage & destruction', () => {
  test('damageBuilding reduces hp and triggers destruction at 0 hp', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const building = economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1)!;
    const initialHp = building.hp;
    const justDestroyed = economy.damageBuilding(building.index, 10);
    expect(justDestroyed).toBe(false);
    expect(building.hp).toBe(initialHp - 10);

    const destroyed = economy.damageBuilding(building.index, initialHp);
    expect(destroyed).toBe(true);
    expect(building.hp).toBe(0);
    expect(building.destructionTimer).toBe(5.0);
  });

  test('damageBuilding on unknown index returns false', () => {
    const economy = new Economy();
    expect(economy.damageBuilding(9999, 10)).toBe(false);
  });

  test('destruction sequence removes the building after timer elapses', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const building = economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1)!;
    economy.damageBuilding(building.index, building.hp); // destroy -> timer 5.0

    // tick reduces destructionTimer by 0.1 * speedMult per tick; 5.0 / 0.1 = 50 ticks
    for (let i = 0; i < 75; i++) {
      economy.tick(1.0);
    }
    expect(economy.getBuilding(building.index)).toBeUndefined();
  });

  test('getDestructionProgress returns null before destruction and a number during', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const building = economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1)!;
    expect(economy.getDestructionProgress(building.index)).toBeNull();
    economy.damageBuilding(building.index, building.hp);
    expect(economy.getDestructionProgress(building.index)).toBe(0);
  });
});

describe('Economy — building summary', () => {
  test('getBuildingSummary reflects building state', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const building = economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1)!;
    const summary = economy.getBuildingSummary();
    expect(summary.length).toBe(1);
    expect(summary[0].index).toBe(building.index);
    expect(summary[0].complete).toBe(false);
    expect(summary[0].ownerId).toBe(1);
  });
});

describe('Economy — save/load round-trip', () => {
  test('toJSON/restoreFromJSON preserves resources and buildings', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    economy.tryPlaceBuilding(BuildingType.Farm, 5, 5, map, 1);
    economy.addResource(ResourceType.Gold, 42);

    const json = economy.toJSON();

    const restored = new Economy();
    restored.restoreFromJSON(json);

    expect(restored.getResource(ResourceType.Gold)).toBe(42);
    expect(restored.buildings.length).toBe(1);
    expect(restored.buildings[0].kind).toBe(BuildingType.Farm);
    expect(restored.buildings[0].x).toBe(5);
    expect(restored.buildings[0].y).toBe(5);
  });
});

describe('Economy — StorageYard capacity', () => {
  test('base storage capacity is 50 without StorageYards', () => {
    const economy = new Economy();
    expect(economy.storageCapacity).toBe(50);
  });

  test('StorageYard increases capacity to 100 after tick', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    // StorageYard builds instantly (buildTime=0 in types.ts)
    economy.tryPlaceBuilding(BuildingType.StorageYard, 3, 3, map, 1)!;
    economy.tick(1.0); // triggers recalculation
    expect(economy.storageCapacity).toBe(Economy.BASE_STORAGE + Economy.STORAGE_PER_YARD);
  });

  test('multiple StorageYards stack capacity', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    economy.tryPlaceBuilding(BuildingType.StorageYard, 3, 3, map, 1)!;
    economy.tryPlaceBuilding(BuildingType.StorageYard, 8, 3, map, 1)!;
    economy.tick(1.0);
    expect(economy.storageCapacity).toBe(Economy.BASE_STORAGE + 2 * Economy.STORAGE_PER_YARD);
  });

  test('addResource respects dynamic capacity from StorageYards', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    // One StorageYard → cap = 50 + 50 = 100
    economy.tryPlaceBuilding(BuildingType.StorageYard, 3, 3, map, 1)!;
    economy.tick(1.0);

    economy.addResource(ResourceType.Gold, 90);
    const added = economy.addResource(ResourceType.Gold, 20);
    expect(added).toBe(10); // 100 - 90 = 10 room
    expect(economy.getResource(ResourceType.Gold)).toBe(100);
  });

  test('StorageYard inventory reports all 20 resources and per-resource allow/block filters logistics demands', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 3, 3, map, 1)!;
    yard.inputBuffer[ResourceType.Wood] = 7;
    yard.inputBuffer[ResourceType.Stone] = 3;

    const inv = economy.getStorageInventory(yard.index);
    expect(inv).toHaveLength(23);
    expect(inv.find(i => i.resource === ResourceType.Wood)).toEqual({
      resource: ResourceType.Wood,
      stored: 7,
      allowed: true,
    });
    expect(inv.find(i => i.resource === ResourceType.Stone)?.stored).toBe(3);

    // Tick registers demands for all 23 allowed resources
    economy.tick(1.0);
    expect(
      economy.logistics.getDemands().some(d => d.buildingIndex === yard.index && d.type === ResourceType.Wood),
    ).toBe(true);

    // Blocking Wood removes pending demand immediately and prevents re-registration on tick
    expect(economy.toggleStorageResourceAllowed(yard.index, ResourceType.Wood)).toBe(false);
    expect(
      economy.logistics.getDemands().some(d => d.buildingIndex === yard.index && d.type === ResourceType.Wood),
    ).toBe(false);
    economy.tick(1.0);
    expect(
      economy.logistics.getDemands().some(d => d.buildingIndex === yard.index && d.type === ResourceType.Wood),
    ).toBe(false);
    expect(
      economy.logistics.getDemands().some(d => d.buildingIndex === yard.index && d.type === ResourceType.Stone),
    ).toBe(true);

    // Block All / Allow All controls
    economy.setAllStorageResourcesAllowed(yard.index, false);
    economy.tick(1.0);
    expect(economy.logistics.getDemands().filter(d => d.buildingIndex === yard.index)).toHaveLength(0);

    economy.setAllStorageResourcesAllowed(yard.index, true);
    economy.tick(1.0);
    expect(economy.logistics.getDemands().filter(d => d.buildingIndex === yard.index)).toHaveLength(23);

    // Save/load preserves storageAllowed settings
    economy.setStorageResourceAllowed(yard.index, ResourceType.Coal, false);
    const saved = economy.toJSON();
    const restored = new Economy();
    restored.restoreFromJSON(saved);
    expect(restored.isStorageResourceAllowed(yard.index, ResourceType.Coal)).toBe(false);
    expect(restored.isStorageResourceAllowed(yard.index, ResourceType.Wood)).toBe(true);
  });

  test('Ranch turns Grain+Water into Livestock and Butcher stalls without Livestock before producing Meat', () => {
    const economy = new Economy();
    economy.resources[ResourceType.Livestock] = 0;
    economy.resources[ResourceType.Meat] = 0;
    const map = makeBuildableMap(14, 14, 1);
    const ranch = economy.tryPlaceBuilding(BuildingType.SheepRanch, 3, 3, map, 1)!;
    const butcher = economy.tryPlaceBuilding(BuildingType.Butcher, 7, 3, map, 1)!;
    ranch.constructionProgress = 1.0;
    ranch.isActive = true;
    ranch.assignedSettlers = [1];
    butcher.constructionProgress = 1.0;
    butcher.isActive = true;
    butcher.assignedSettlers = [2];

    // Without Livestock, Butcher must report no_inputs and never emit Meat
    expect(evaluateBuildingStatus(butcher, 0)).toBe('no_inputs');
    for (let i = 0; i < 30; i++) economy.tick(1.0);
    expect(butcher.productionCounter).toBe(0);
    expect(economy.getResource(ResourceType.Meat)).toBe(0);
    expect(
      economy.logistics.getDemands().some(d => d.buildingIndex === butcher.index && d.type === ResourceType.Livestock),
    ).toBe(true);

    // Feed Ranch Grain + Water -> transfers 1 Livestock to stockpile and spawns 1 crate
    ranch.inputBuffer[ResourceType.Grain] = 1;
    ranch.inputBuffer[ResourceType.Water] = 1;
    for (let i = 0; i < 25; i++) economy.tick(1.0);
    expect(economy.getResource(ResourceType.Livestock)).toBe(1);
    expect(economy.logistics.getItems().filter(i => i.type === ResourceType.Livestock)).toHaveLength(1);

    // Deliver Livestock to Butcher -> consumes 1 Livestock, transfers 2 Meat and spawns 2 crates
    butcher.inputBuffer[ResourceType.Livestock] = 1;
    for (let i = 0; i < 30; i++) economy.tick(1.0);
    expect(economy.getResource(ResourceType.Meat)).toBe(2);
    expect(economy.logistics.getItems().filter(i => i.type === ResourceType.Meat)).toHaveLength(2);
  });

  test('Sawmill does not advance productionCounter or productionProgress without required Wood input', () => {
    const economy = new Economy();
    const map = makeBuildableMap(10, 10, 1);
    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 4, 4, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    sawmill.assignedSettlers = [1];
    sawmill.inputBuffer[ResourceType.Wood] = 0;

    // Tick several times without Wood: progress must stay 0 while still demanding Wood
    for (let i = 0; i < 10; i++) {
      economy.tick(1.0);
    }
    expect(sawmill.productionCounter).toBe(0);
    expect(sawmill.productionProgress).toBe(0);
    expect(
      economy.logistics.getDemands().some(d => d.buildingIndex === sawmill.index && d.type === ResourceType.Wood),
    ).toBe(true);

    // Partial input (1/2 Wood) must also keep production at 0
    sawmill.inputBuffer[ResourceType.Wood] = 1;
    economy.tick(1.0);
    expect(sawmill.productionCounter).toBe(0);
    expect(sawmill.productionProgress).toBe(0);

    // Once all required Wood (2/2) arrives, production advances normally
    sawmill.inputBuffer[ResourceType.Wood] = 2;
    economy.tick(1.0);
    expect(sawmill.productionCounter).toBe(1);
    expect(sawmill.productionProgress).toBeGreaterThan(0);
  });
});

describe('Economy — deferred-material construction (Settlers IV)', () => {
  test('dispatchStockpileForDemand never spawns crates beyond actual stockpile across ground, buildings, and carriers', () => {
    const economy = new Economy();
    economy.resources.fill(0);
    economy.resources[ResourceType.Planks] = 2;
    const map = makeBuildableMap(20, 20, 1);
    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 4, 4, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    // 0 crates at Stone -> must NOT dispatch a free crate
    expect(economy.dispatchStockpileForDemand(ResourceType.Stone, 1, 10, 10, true, false, 0)).toBe(false);
    expect(economy.logistics.getItems()).toHaveLength(0);

    // 2 Planks in stockpile, 0 on ground, 0 carried -> dispatches 1st Plank
    expect(economy.dispatchStockpileForDemand(ResourceType.Planks, 1, 10, 10, true, false, 0)).toBe(true);
    expect(economy.logistics.getItems()).toHaveLength(1);

    // Mark 1st Plank as reserved (carrier walking to pick it up); 2nd Plank still available
    economy.logistics.getItems()[0].isReserved = true;
    expect(economy.dispatchStockpileForDemand(ResourceType.Planks, 1, 10, 10, true, false, 0)).toBe(true);
    expect(economy.logistics.getItems()).toHaveLength(2);

    // Mark 2nd Plank as reserved -> 2 on ground == 2 in stockpile -> must NOT spawn a 3rd free Plank
    economy.logistics.getItems()[1].isReserved = true;
    expect(economy.dispatchStockpileForDemand(ResourceType.Planks, 1, 10, 10, true, false, 0)).toBe(false);
    expect(economy.logistics.getItems()).toHaveLength(2);

    // If 1 Plank was picked up by a carrier (ground=1, carried=1, stock=2) -> still 0 virtual available
    economy.logistics.removeItem(economy.logistics.getItems()[0].id);
    expect(economy.dispatchStockpileForDemand(ResourceType.Planks, 1, 10, 10, true, false, 1)).toBe(false);
  });

  test('deferred construction site accepts available crates, waits for missing ones, and finishes once produced', () => {
    const map = makeBuildableMap(20, 20, 1);
    const economy = new Economy();
    economy.resources.fill(0);
    // Woodcutter needs 2 Planks + 1 Stone; start with ONLY 1 Plank and 0 Stone
    economy.resources[ResourceType.Planks] = 1;
    economy.resources[ResourceType.Stone] = 0;

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 4, 4, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 4, map, 1)!;
    expect(hut).not.toBeNull();
    expect(hut.constructionDeferredPayment).toBe(true);

    const cm = new ConstructionManager();
    cm.registerSite(hut.index, BuildingType.Woodcutter, hut.x, hut.y, 1, map);

    const um = new UnitManager();
    // Spawn 2 carriers near Castle
    const c1 = um.spawnUnit(UnitKind.Settler, 5, 4);
    c1.ownerId = 1;
    const c2 = um.spawnUnit(UnitKind.Settler, 6, 4);
    c2.ownerId = 1;
    const workerAI = new WorkerAI(economy, um, map);

    const stepAll = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        const activeIndices = new Set(cm.getActiveSites().map(s => s.buildingIndex));
        economy.tick(1.0, activeIndices);
        cm.tick(um, economy, map);
        workerAI.tick();
        workerAI.logisticsTick();
        um.tick(map);
      }
    };

    // Run simulation while player only has 1 Plank and 0 Stone
    stepAll(80);

    // Exactly 1 Plank should have been delivered & deducted; site waits in 'materials' phase
    expect(hut.inputBuffer[ResourceType.Planks]).toBe(1);
    expect(hut.inputBuffer[ResourceType.Stone]).toBe(0);
    expect(economy.getResource(ResourceType.Planks, 1)).toBe(0);
    expect(economy.getResource(ResourceType.Stone, 1)).toBe(0);
    expect(cm.getActiveSites().find(s => s.buildingIndex === hut.index)?.phase).toBe('materials');

    // Now workshops produce the missing 1 Plank and 1 Stone on the map
    economy.addResource(ResourceType.Planks, 1, 1);
    economy.logistics.spawnItem(ResourceType.Planks, 6, 6);
    economy.addResource(ResourceType.Stone, 1, 1);
    economy.logistics.spawnItem(ResourceType.Stone, 6, 7);

    // Carriers deliver the remaining crates and a builder constructs the Woodcutter
    stepAll(200);

    expect(hut.constructionProgress).toBe(1.0);
    expect(hut.isActive).toBe(true);
    expect(economy.getResource(ResourceType.Planks, 1)).toBe(0);
    expect(economy.getResource(ResourceType.Stone, 1)).toBe(0);
  });

  test('demolishing an unpaid deferred site refunds 0, while a partially delivered site refunds exact delivered crates', () => {
    const map = makeBuildableMap(20, 20, 1);
    const economy = new Economy();
    economy.resources.fill(0);

    // Empty unpaid blueprint -> 0 refund (no resource duplication exploit)
    const emptySite = economy.tryPlaceBuilding(BuildingType.Sawmill, 4, 4, map, 1)!;
    const emptyRes = economy.demolishBuilding(emptySite.index);
    expect(emptyRes.ok).toBe(true);
    expect(emptyRes.refunded).toHaveLength(0);
    expect(economy.getResource(ResourceType.Planks, 1)).toBe(0);
    expect(economy.logistics.getItems()).toHaveLength(0);

    // Partially delivered site (1 Plank delivered & previously deducted on delivery) -> refunds 1 Plank
    const partialSite = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    partialSite.inputBuffer[ResourceType.Planks] = 1;
    const partialRes = economy.demolishBuilding(partialSite.index);
    expect(partialRes.ok).toBe(true);
    expect(partialRes.refunded).toEqual([{ resource: ResourceType.Planks, amount: 1 }]);
    expect(economy.getResource(ResourceType.Planks, 1)).toBe(1);
    expect(economy.logistics.getItems().filter(i => i.type === ResourceType.Planks)).toHaveLength(1);
  });

  test('save/load preserves constructionDeferredPayment flag on incomplete buildings', () => {
    const map = makeBuildableMap(12, 12, 1);
    const economy = new Economy();
    economy.resources.fill(0);
    const site = economy.tryPlaceBuilding(BuildingType.Bakery, 5, 5, map, 1)!;
    expect(site.constructionDeferredPayment).toBe(true);

    const saved = economy.toJSON();
    const restored = new Economy();
    restored.restoreFromJSON(saved);
    const restoredSite = restored.getBuilding(site.index);
    expect(restoredSite?.constructionDeferredPayment).toBe(true);
  });

  test('completed StorageYard consumes construction materials so inventory starts at 0 and tracks real stored stock', () => {
    const map = makeBuildableMap(20, 20, 1);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        map.get(x, y)!.elevation = 0;
      }
    }
    const economy = new Economy();
    economy.resources.fill(0);
    economy.addResource(ResourceType.Planks, 10);
    economy.addResource(ResourceType.Stone, 10);

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 6, 6, map, 1)!;
    const cm = new ConstructionManager();
    const um = new UnitManager();
    cm.registerSite(yard.index, yard.kind, yard.x, yard.y, 1, map);

    // Spawn builder and deliver exact required construction materials (4 Planks, 1 Stone)
    const builder = um.spawnUnit(UnitKind.Settler, 6, 7);
    builder.ownerId = 1;
    yard.inputBuffer[ResourceType.Planks] = 4;
    yard.inputBuffer[ResourceType.Stone] = 1;

    for (let i = 0; i < 60; i++) {
      cm.tick(um, economy, map);
      if (yard.constructionProgress >= 1.0) break;
    }
    expect(yard.constructionProgress).toBe(1.0);
    expect(yard.isActive).toBe(true);

    // Build materials were consumed — freshly built StorageYard must show 0 stored for all 23 goods
    const freshInv = economy.getStorageInventory(yard.index);
    expect(freshInv).toHaveLength(23);
    expect(freshInv.every(e => e.stored === 0 && e.allowed)).toBe(true);

    // Subsequent deliveries appear accurately and decrement when dispatched
    yard.inputBuffer[ResourceType.Wood] = 6;
    yard.inputBuffer[ResourceType.Coal] = 4;
    const stockedInv = economy.getStorageInventory(yard.index);
    expect(stockedInv.find(e => e.resource === ResourceType.Wood)?.stored).toBe(6);
    expect(stockedInv.find(e => e.resource === ResourceType.Coal)?.stored).toBe(4);

    expect(economy.dispatchStockpileForDemand(ResourceType.Coal, 1, 10, 10)).toBe(true);
    expect(economy.getStorageInventory(yard.index).find(e => e.resource === ResourceType.Coal)?.stored).toBe(3);
  });
});

