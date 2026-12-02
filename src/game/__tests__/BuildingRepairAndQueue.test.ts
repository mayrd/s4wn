/**
 * Unit tests for Building Repair and Barracks Training Queue
 */

import { describe, it, expect } from '@jest/globals';
import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { Terrain, UnitKind } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { computeRepairCost, executeBuildingRepair } from '../BuildingRepair';
import { MAX_TRAINING_QUEUE, TrainingQueueManager } from '../TrainingQueue';

function createFlatGrassMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
      map.setElevation(x, y, 2);
      const t = map.get(x, y);
      if (t) t.territory = 1;
    }
  }
  return map;
}

describe('BuildingRepair & TrainingQueue', () => {
  it('computes proportional repair cost and restores damaged player building HP', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);

    const tower = economy.tryPlaceBuilding(BuildingType.GuardTower, 10, 10, map, 1)!;
    tower.constructionProgress = 1.0;

    // Undamaged building has empty repair cost and cannot be repaired
    expect(computeRepairCost(tower)).toEqual([]);
    expect(executeBuildingRepair(economy, tower.index, 1).ok).toBe(false);

    // Damage tower to 50% HP
    tower.hp = Math.floor(tower.maxHp * 0.5);
    const cost = computeRepairCost(tower);
    expect(cost.length).toBeGreaterThan(0);

    const planksBefore = economy.getResource(ResourceType.Planks);
    const res = executeBuildingRepair(economy, tower.index, 1);
    expect(res.ok).toBe(true);
    expect(res.healed).toBe(tower.maxHp - Math.floor(tower.maxHp * 0.5));
    expect(tower.hp).toBe(tower.maxHp);
    expect(economy.getResource(ResourceType.Planks)).toBeLessThan(planksBefore);
  });

  it('rejects repair on enemy buildings or when resources are insufficient', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20);
    economy.addResource(ResourceType.Stone, 20);

    map.get(12, 12)!.territory = 2;
    const enemyTower = economy.tryPlaceBuilding(BuildingType.GuardTower, 12, 12, map, 2)!;
    enemyTower.constructionProgress = 1.0;
    enemyTower.hp = 10;
    expect(executeBuildingRepair(economy, enemyTower.index, 1).ok).toBe(false);

    const ownTower = economy.tryPlaceBuilding(BuildingType.GuardTower, 8, 8, map, 1)!;
    ownTower.constructionProgress = 1.0;
    ownTower.hp = 10;
    economy.resources[ResourceType.Planks] = 0;
    economy.resources[ResourceType.Stone] = 0;
    expect(executeBuildingRepair(economy, ownTower.index, 1).ok).toBe(false);
    expect(ownTower.hp).toBe(10);
  });

  it('manages Barracks TrainingQueue FIFO order, max cap, cancel, stall-without-pop, and serialization', () => {
    const tq = new TrainingQueueManager();
    for (let i = 0; i < MAX_TRAINING_QUEUE; i++) {
      expect(tq.enqueue(i % 2 === 0 ? UnitKind.Swordsman : UnitKind.Bowman).ok).toBe(true);
    }
    expect(tq.enqueue(UnitKind.SquadLeader).ok).toBe(false);
    expect(tq.size()).toBe(MAX_TRAINING_QUEUE);

    // Cancel index 1 (first Bowman)
    expect(tq.cancelAt(1)).toBe(true);
    expect(tq.size()).toBe(MAX_TRAINING_QUEUE - 1);

    // Stall without popping when recruitment fails
    const stalled = tq.tryProcessNext(() => ({ ok: false }));
    expect(stalled.trained).toBe(false);
    expect(tq.size()).toBe(MAX_TRAINING_QUEUE - 1);

    // Pop head on successful recruitment
    const trained = tq.tryProcessNext(() => ({ ok: true }));
    expect(trained.trained).toBe(true);
    expect(trained.kind).toBe(UnitKind.Swordsman);
    expect(tq.size()).toBe(MAX_TRAINING_QUEUE - 2);

    // Serialize & deserialize round-trip
    const saved = tq.serialize();
    const restored = new TrainingQueueManager();
    restored.deserialize(saved);
    expect(restored.getQueue()).toEqual(tq.getQueue());
  });
});
