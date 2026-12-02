/**
 * Unit tests for Settler Census, Specialist Reassignment & Construction Priority
 */

import { describe, it, expect } from '@jest/globals';
import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { UnitManager } from '../UnitManager';
import { ConstructionManager } from '../ConstructionManager';
import { WorkerAI } from '../WorkerAI';
import { Terrain, UnitKind, UnitState } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { computeSettlerCensus, convertSpecialistToSettler } from '../SettlerCensus';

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

describe('SettlerCensus & Construction Priority', () => {
  it('computes accurate role breakdown across civilian, specialist, and military units', () => {
    const um = new UnitManager();
    const mk = (kind: UnitKind, ownerId = 1) => {
      const u = um.spawnUnit(kind, 10, 10);
      u.ownerId = ownerId;
      return u;
    };

    // 2 Free Carriers
    mk(UnitKind.Settler);
    mk(UnitKind.Worker);
    // 1 Active Hauler
    const hauler = mk(UnitKind.Settler);
    hauler.carrying = { resource: ResourceType.Wood, amount: 1 };
    // 1 Digger & 1 Builder
    const digger = mk(UnitKind.Settler);
    digger.constructionRole = 'digger';
    const builder = mk(UnitKind.Settler);
    builder.constructionRole = 'builder';
    // 1 Workshop Worker
    const worker = mk(UnitKind.Settler);
    worker.assignedBuilding = 1;
    // Specialists & Donkey Cart
    mk(UnitKind.Pioneer);
    mk(UnitKind.Pioneer);
    mk(UnitKind.Geologist);
    mk(UnitKind.Thief);
    mk(UnitKind.Gardener);
    mk(UnitKind.DonkeyCart);
    // Military
    mk(UnitKind.Swordsman);
    mk(UnitKind.Bowman);
    mk(UnitKind.SquadLeader);
    mk(UnitKind.WarMachine);
    // Enemy unit (must be excluded)
    mk(UnitKind.Swordsman, 2);

    const census = computeSettlerCensus(um.getAliveUnits(), 1);
    expect(census.freeCarriers).toBe(2);
    expect(census.activeHaulers).toBe(1);
    expect(census.diggers).toBe(1);
    expect(census.builders).toBe(1);
    expect(census.workshopWorkers).toBe(1);
    expect(census.pioneers).toBe(2);
    expect(census.geologists).toBe(1);
    expect(census.thieves).toBe(1);
    expect(census.gardeners).toBe(1);
    expect(census.donkeyCarts).toBe(1);
    expect(census.swordsmen).toBe(1);
    expect(census.bowmen).toBe(1);
    expect(census.squadLeaders).toBe(1);
    expect(census.warMachines).toBe(1);
    expect(census.totalCivilian).toBe(12);
    expect(census.totalMilitary).toBe(4);
    expect(census.totalPopulation).toBe(16);
  });

  it('converts an idle Specialist back into a Free Settler Carrier', () => {
    const um = new UnitManager();
    const p1 = um.spawnUnit(UnitKind.Pioneer, 8, 8);
    p1.ownerId = 1;
    p1.state = UnitState.Moving;

    const p2 = um.spawnUnit(UnitKind.Pioneer, 9, 8);
    p2.ownerId = 1;
    p2.state = UnitState.Idle;

    const before = computeSettlerCensus(um.getAliveUnits(), 1);
    expect(before.pioneers).toBe(2);
    expect(before.freeCarriers).toBe(0);

    // Should prefer the idle Pioneer (p2)
    const res = convertSpecialistToSettler(um.getAliveUnits(), UnitKind.Pioneer, 1);
    expect(res.ok).toBe(true);
    expect(res.unitId).toBe(p2.id);
    expect(p2.kind).toBe(UnitKind.Settler);
    expect(p2.isIdle()).toBe(true);

    const after = computeSettlerCensus(um.getAliveUnits(), 1);
    expect(after.pioneers).toBe(1);
    expect(after.freeCarriers).toBe(1);

    // Fails cleanly when no Geologist exists
    const fail = convertSpecialistToSettler(um.getAliveUnits(), UnitKind.Geologist, 1);
    expect(fail.ok).toBe(false);
  });

  it('delivers scarce construction Planks to a High-Priority site before a normal site', () => {
    const map = createFlatGrassMap(26);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 30);
    economy.addResource(ResourceType.Stone, 30);

    const cm = new ConstructionManager();
    const um = new UnitManager();

    // Place site A first (normal priority) and site B second (High Priority)
    const siteA = economy.tryPlaceBuilding(BuildingType.SmallResidence, 10, 10, map, 1)!;
    siteA.constructionProgress = 0;
    cm.registerSite(siteA.index, siteA.kind, siteA.x, siteA.y, 1, map);

    const siteB = economy.tryPlaceBuilding(BuildingType.Barracks, 16, 10, map, 1)!;
    siteB.constructionProgress = 0;
    cm.registerSite(siteB.index, siteB.kind, siteB.x, siteB.y, 1, map);

    expect(cm.isSiteHighPriority(siteB.index)).toBe(false);
    expect(cm.toggleSitePriority(siteB.index)).toBe(true);
    expect(cm.isSiteHighPriority(siteB.index)).toBe(true);

    // Only 1 loose Plank available and 1 idle carrier equidistant between both sites
    economy.logistics.spawnItem(ResourceType.Planks, 13, 12);
    const carrier = um.spawnUnit(UnitKind.Settler, 13, 13);
    carrier.ownerId = 1;

    // Tick economy & construction manager so both sites register construction demands
    economy.tick(1.0);
    cm.tick(um, economy, map);

    const workerAI = new WorkerAI(economy, um, map);
    workerAI.logisticsTick();

    // Carrier must be dispatched to High-Priority site B (Barracks), not normal site A!
    expect(carrier.logisticsTargetBuildingIndex).toBe(siteB.index);
  });
});
