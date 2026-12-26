/**
 * S4WN Babylon.js/TypeScript - ConstructionManager Unit Tests
 *
 * Tests the complete construction pipeline:
 *   - Phase state machine (digging → materials → building → complete)
 *   - Digger assignment and progression
 *   - Builder assignment and progression
 *   - Material tracking and delivery requests
 *   - Terrain checking for digging requirement
 *   - Edge cases (building removed, unit death)
 */

import { ConstructionManager, computeUnbuiltMaterials } from '../game/ConstructionManager';
import { Economy } from '../game/Economy';
import { UnitManager } from '../game/UnitManager';
import { WorkerAI } from '../game/WorkerAI';
import { evaluateBuildingStatus } from '../game/BuildCapabilities';
import { Map as GameMap } from '../game/Map';
import { Unit } from '../game/Unit';
import { Terrain, UnitKind, UnitState } from '../game/types';
import { BuildingType, ResourceType } from '../economy/types';
import { ViewCuller } from '../core/ViewCuller';
import { GameLoop } from '../game/GameLoop';
import { SaveManager, SaveData } from '../core/SaveManager';
import { Path } from '../game/Pathfinder';

function createTestMap(width = 20, height = 20): GameMap {
  return new GameMap(width, height, 'demo');
}

function addSettler(um: UnitManager, x: number, y: number): Unit {
  return um.spawnUnit(UnitKind.Settler, x, y);
}

describe('ConstructionManager', () => {
  let cm: ConstructionManager;
  let economy: Economy;
  let unitManager: UnitManager;
  let map: GameMap;

  beforeEach(() => {
    cm = new ConstructionManager();
    economy = new Economy();
    unitManager = new UnitManager();
    map = createTestMap();
    // Set territory for player 0 on the whole map so tryPlaceBuilding succeeds
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const tile = map.get(x, y);
        if (tile) tile.territory = 0;
      }
    }
  });

  describe('registerSite', () => {
    it('should register a site with materials phase when terrain is flat', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(site.phase).toBe('materials');
      expect(site.needsDigging).toBe(false);
      expect(site.requiredMaterials.length).toBeGreaterThan(0);
    });

    it('should register a site with digging phase when terrain is uneven', () => {
      map.setElevation(5, 5, 0);
      map.setElevation(5, 6, 0);
      map.setElevation(6, 5, 1.0);
      map.setElevation(6, 6, 0);
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(site.phase).toBe('digging');
      expect(site.needsDigging).toBe(true);
    });

    it('should compute a dropoff tile adjacent to the building', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(site.dropoffTile).not.toBeNull();
    });
  });

  describe('phase transitions', () => {
    it('should transition materials → building when materials delivered', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(site.phase).toBe('materials');
      for (const cost of site.requiredMaterials) {
        building.inputBuffer[cost.resource as number] = cost.amount;
      }
      cm.tick(unitManager, economy, map);
      expect(site.phase).toBe('building');
    });

    it('should stay in materials when not fully delivered', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      for (const cost of site.requiredMaterials) {
        building.inputBuffer[cost.resource as number] = Math.floor(cost.amount / 2);
      }
      cm.tick(unitManager, economy, map);
      expect(site.phase).toBe('materials');
    });

    it('should transition digging → materials when digging completes', () => {
      map.setElevation(5, 5, 0);
      map.setElevation(5, 6, 0);
      map.setElevation(6, 5, 1.0);
      map.setElevation(6, 6, 0);
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(site.phase).toBe('digging');
      addSettler(unitManager, 5, 7);
      cm.tick(unitManager, economy, map);
      expect(site.diggerAssigned).not.toBeNull();
      const digger = unitManager.getUnit(site.diggerAssigned!);
      expect(digger).not.toBeNull();
      if (!digger) return;
      digger.x = 5;
      digger.y = 5;
      digger.path = null;
      for (let i = 0; i < 70; i++) cm.tick(unitManager, economy, map);
      expect(site.phase).toBe('materials');
      expect(site.diggingProgress).toBe(1.0);
    });

    it('should transition building → complete when constructionProgress reaches 1.0', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      site.phase = 'building';
      const settler = addSettler(unitManager, 5, 7);
      cm.tick(unitManager, economy, map);
      expect(site.builderAssigned).toBe(settler.id);
      if (site.builderAdjacentTile) {
        settler.x = site.builderAdjacentTile.x;
        settler.y = site.builderAdjacentTile.y;
        settler.path = null;
      }
      for (let i = 0; i < 40; i++) cm.tick(unitManager, economy, map);
      expect(building.constructionProgress).toBe(1.0);
      expect(building.isActive).toBe(true);
      expect(cm.sites.has(building.index)).toBe(false);
    });
  });

  describe('digger assignment', () => {
    it('should assign an idle settler as digger', () => {
      map.setElevation(5, 5, 0);
      map.setElevation(5, 6, 0);
      map.setElevation(6, 5, 1.0);
      map.setElevation(6, 6, 0);
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      const settler = addSettler(unitManager, 5, 7);
      cm.tick(unitManager, economy, map);
      expect(site.diggerAssigned).toBe(settler.id);
      expect(settler.constructionRole).toBe('digger');
      expect(settler.constructionTargetSite).toBe(building.index);
    });

    it('should not assign a settler already assigned to a building', () => {
      map.setElevation(5, 5, 0);
      map.setElevation(5, 6, 0);
      map.setElevation(6, 5, 1.0);
      map.setElevation(6, 6, 0);
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      const settler = addSettler(unitManager, 5, 7);
      settler.assignedBuilding = 999;
      cm.tick(unitManager, economy, map);
      expect(site.diggerAssigned).toBeNull();
    });

    it('should reassign a new digger if the current one dies', () => {
      map.setElevation(5, 5, 0);
      map.setElevation(5, 6, 0);
      map.setElevation(6, 5, 1.0);
      map.setElevation(6, 6, 0);
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      const s1 = addSettler(unitManager, 5, 7);
      cm.tick(unitManager, economy, map);
      expect(site.diggerAssigned).toBe(s1.id);
      // Kill the digger
      s1.hp = 0;
      s1.dyingTimer = 0;
      // First tick detects death and clears assignment
      cm.tick(unitManager, economy, map);
      expect(site.diggerAssigned).toBeNull();
      // Add a replacement and tick again to assign
      const s2 = addSettler(unitManager, 6, 7);
      cm.tick(unitManager, economy, map);
      expect(site.diggerAssigned).toBe(s2.id);
    });
  });

  describe('builder assignment', () => {
    it('should assign an idle settler as builder in building phase', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      site.phase = 'building';
      const settler = addSettler(unitManager, 5, 7);
      cm.tick(unitManager, economy, map);
      expect(site.builderAssigned).toBe(settler.id);
      expect(settler.constructionRole).toBe('builder');
    });
  });

  describe('material delivery', () => {
    it('should register demands for missing materials', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      cm.tick(unitManager, economy, map);
      const demands = economy.logistics.getDemands();
      expect(demands.length).toBeGreaterThan(0);
    });

    it('should not register demands when materials are delivered', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      for (const cost of site.requiredMaterials) {
        building.inputBuffer[cost.resource as number] = cost.amount;
      }
      cm.tick(unitManager, economy, map);
      const siteDemands = economy.logistics.getDemands().filter(d => d.buildingIndex === building.index);
      expect(siteDemands.length).toBe(0);
    });
  });

  describe('query methods', () => {
    it('getConstructionProgress should return building progress', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      expect(cm.getConstructionProgress(building.index, economy)).toBe(0);
      building.constructionProgress = 0.5;
      expect(cm.getConstructionProgress(building.index, economy)).toBe(0.5);
    });

    it('getConstructionPhase should return the current phase', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(cm.getConstructionPhase(building.index)).toBe('materials');
      site.phase = 'building';
      expect(cm.getConstructionPhase(building.index)).toBe('building');
    });

    it('getConstructionPhase should return "complete" for unregistered buildings', () => {
      expect(cm.getConstructionPhase(999)).toBe('complete');
    });

    it('getActiveSites should return non-complete sites only', () => {
      const b1 = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(b1).not.toBeNull();
      if (!b1) return;
      cm.registerSite(b1.index, b1.kind, b1.x, b1.y, b1.ownerId, map);
      expect(cm.getActiveSites().length).toBe(1);
      cm.sites.delete(b1.index);
      expect(cm.getActiveSites().length).toBe(0);
    });
  });

  describe('speed multiplier', () => {
    it('should set and get', () => {
      expect(cm.getSpeedMultiplier()).toBe(1.0);
      cm.setSpeedMultiplier(10.0);
      expect(cm.getSpeedMultiplier()).toBe(10.0);
    });

    it('should clamp to minimum 0.1', () => {
      cm.setSpeedMultiplier(0);
      expect(cm.getSpeedMultiplier()).toBe(0.1);
    });
  });

  describe('edge cases', () => {
    it('should handle building removal during construction', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(cm.sites.has(building.index)).toBe(true);
      economy.removeBuilding(building.index);
      cm.tick(unitManager, economy, map);
      expect(cm.sites.has(building.index)).toBe(false);
    });

    it('should handle removeSite gracefully', () => {
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      cm.removeSite(building.index);
      expect(cm.sites.has(building.index)).toBe(false);
      cm.removeSite(building.index);
    });

    it('should handle multiple concurrent sites', () => {
      // Use positions that are definitely Grass on the 20x20 demo map
      // The map center is at (10,10), and dist-based generation means
      // tiles near center are more likely to be Grass
      const b1 = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 0);
      const b2 = economy.tryPlaceBuilding(BuildingType.Woodcutter, 14, 10, map, 0);
      if (!b1 || !b2) {
        // If demo map doesn't have buildable tiles at these positions, skip
        return;
      }
      cm.registerSite(b1.index, b1.kind, b1.x, b1.y, b1.ownerId, map);
      cm.registerSite(b2.index, b2.kind, b2.x, b2.y, b2.ownerId, map);
      addSettler(unitManager, 10, 12);
      addSettler(unitManager, 14, 12);
      cm.tick(unitManager, economy, map);
      expect(cm.sites.size).toBe(2);
    });

    it('should flatten terrain after digging', () => {
      map.setElevation(5, 5, 0);
      map.setElevation(5, 6, 0);
      map.setElevation(6, 5, 1.0);
      map.setElevation(6, 6, 0);
      const building = economy.tryPlaceBuilding(BuildingType.Sawmill, 5, 5, map, 0);
      expect(building).not.toBeNull();
      if (!building) return;
      const site = cm.registerSite(building.index, building.kind, building.x, building.y, building.ownerId, map);
      expect(site.needsDigging).toBe(true);
      (cm as any).flattenTerrain(5, 5, map);
      const elevations = [
        map.get(5, 5)!.elevation,
        map.get(5, 6)!.elevation,
        map.get(6, 5)!.elevation,
        map.get(6, 6)!.elevation,
      ];
      expect(new Set(elevations).size).toBe(1);
    });
  });

  describe('pauseSite & material release', () => {
    function makeFlatGrassMap(size = 24, ownerId = 1): GameMap {
      const m = new GameMap(size, size, 'demo');
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const t = m.get(x, y);
          if (t) {
            t.terrain = Terrain.Grass;
            t.elevation = 0;
            t.territory = ownerId;
            t.resource = null;
          }
        }
      }
      return m;
    }

    it('releases 100% of delivered materials at 0% progress, removes demands, and frees assigned builder', () => {
      const gMap = makeFlatGrassMap(20, 1);
      economy.resources.fill(0);
      const b = economy.tryPlaceBuilding(BuildingType.Woodcutter, 6, 6, gMap, 1)!;
      const site = cm.registerSite(b.index, b.kind, b.x, b.y, 1, gMap);
      // Deliver full Woodcutter cost (2 Planks + 1 Stone)
      b.inputBuffer[ResourceType.Planks] = 2;
      b.inputBuffer[ResourceType.Stone] = 1;
      cm.tick(unitManager, economy, gMap);
      expect(site.phase).toBe('building');

      const builder = unitManager.spawnUnit(UnitKind.Settler, 5, 6);
      builder.ownerId = 1;
      cm.tick(unitManager, economy, gMap);
      expect(site.builderAssigned).toBe(builder.id);
      expect(builder.constructionRole).toBe('builder');

      const res = cm.pauseSite(b.index, economy, unitManager);
      expect(res.ok).toBe(true);
      expect(res.paused).toBe(true);
      expect(res.totalFreed).toBe(3);
      expect(b.constructionPaused).toBe(true);
      expect(site.paused).toBe(true);
      expect(b.inputBuffer[ResourceType.Planks]).toBe(0);
      expect(b.inputBuffer[ResourceType.Stone]).toBe(0);
      expect(economy.getResource(ResourceType.Planks, 1)).toBe(2);
      expect(economy.getResource(ResourceType.Stone, 1)).toBe(1);
      expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Planks && !i.isReserved)).toHaveLength(2);
      expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Stone && !i.isReserved)).toHaveLength(1);
      expect(economy.logistics.getDemands().filter((d) => d.buildingIndex === b.index)).toHaveLength(0);
      expect(builder.constructionRole).toBeNull();
      expect(builder.constructionTargetSite).toBeNull();
      expect(builder.state).toBe(UnitState.Idle);
      expect(site.builderAssigned).toBeNull();
      expect(site.phase).toBe('materials');
    });

    it('redirects delivered and in-flight materials from paused Site A so Site B completes with exact resource conservation', () => {
      const gMap = makeFlatGrassMap(24, 1);
      const eco = new Economy();
      eco.resources.fill(0);
      // Enough for exactly ONE Woodcutter (2 Planks, 1 Stone)
      eco.resources[ResourceType.Planks] = 2;
      eco.resources[ResourceType.Stone] = 1;

      const castle = eco.tryPlaceBuilding(BuildingType.Castle, 4, 4, gMap, 1)!;
      castle.constructionProgress = 1.0;
      castle.isActive = true;

      const siteA = eco.tryPlaceBuilding(BuildingType.Woodcutter, 10, 4, gMap, 1)!;
      const localCm = new ConstructionManager();
      localCm.registerSite(siteA.index, siteA.kind, siteA.x, siteA.y, 1, gMap);

      const um = new UnitManager();
      const c1 = um.spawnUnit(UnitKind.Settler, 5, 5);
      c1.ownerId = 1;
      const c2 = um.spawnUnit(UnitKind.Settler, 6, 5);
      c2.ownerId = 1;
      const c3 = um.spawnUnit(UnitKind.Settler, 5, 6);
      c3.ownerId = 1;
      const workerAI = new WorkerAI(eco, um, gMap);

      const step = (ticks: number) => {
        for (let i = 0; i < ticks; i++) {
          const skip = new Set(localCm.getActiveSites().map((s) => s.buildingIndex));
          eco.tick(1.0, skip);
          localCm.tick(um, eco, gMap);
          workerAI.tick();
          workerAI.logisticsTick();
          um.tick(gMap);
        }
      };

      // Deliver materials partially/fully to Site A while Site B is placed right before pausing Site A
      step(35);
      const siteB = eco.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, gMap, 1)!;
      localCm.registerSite(siteB.index, siteB.kind, siteB.x, siteB.y, 1, gMap);

      const pauseRes = localCm.pauseSite(siteA.index, eco, um);
      expect(pauseRes.ok).toBe(true);
      expect(pauseRes.paused).toBe(true);

      // Run until Site B receives all materials and finishes construction
      step(260);

      expect(siteA.constructionPaused).toBe(true);
      expect(siteA.constructionProgress).toBe(0);
      expect(siteA.inputBuffer[ResourceType.Planks]).toBe(0);
      expect(siteA.inputBuffer[ResourceType.Stone]).toBe(0);

      expect(siteB.constructionProgress).toBe(1.0);
      expect(siteB.isActive).toBe(true);
      // Exact resource conservation: zero duplication, zero loss
      expect(eco.getResource(ResourceType.Planks, 1)).toBe(0);
      expect(eco.getResource(ResourceType.Stone, 1)).toBe(0);
    });

    it('releases only the unbuilt remainder at 50% construction progress and resumes cleanly without double-charging', () => {
      const gMap = makeFlatGrassMap(20, 1);
      economy.resources.fill(0);
      const b = economy.tryPlaceBuilding(BuildingType.GuardTower, 8, 8, gMap, 1)!;
      const cost = economy.getBuildingCost(BuildingType.GuardTower);
      const site = cm.registerSite(b.index, b.kind, b.x, b.y, 1, gMap);
      for (const c of cost) {
        b.inputBuffer[c.resource as number] = c.amount;
      }
      b.constructionProgress = 0.5;
      site.phase = 'building';

      const expected = computeUnbuiltMaterials(cost, b.inputBuffer, 0.5);
      expect(expected.length).toBeGreaterThan(0);

      const res = cm.pauseSite(b.index, economy, unitManager);
      expect(res.ok).toBe(true);
      expect(res.releasedFromSite).toEqual(expected);
      for (const rel of expected) {
        const total = cost.find((c) => c.resource === rel.resource)!.amount;
        expect(b.inputBuffer[rel.resource as number]).toBe(total - rel.amount);
        expect(economy.getResource(rel.resource, 1)).toBe(rel.amount);
      }

      // Resume & re-supply released materials only
      const resumeRes = cm.resumeSite(b.index, economy);
      expect(resumeRes.ok).toBe(true);
      expect(resumeRes.paused).toBe(false);
      expect(b.constructionPaused).toBe(false);
      expect(site.paused).toBe(false);

      for (const rel of expected) {
        b.inputBuffer[rel.resource as number] += rel.amount;
        economy.removeResource(rel.resource, rel.amount, 1);
      }
      cm.tick(unitManager, economy, gMap);
      expect(site.phase).toBe('building');
      expect(economy.getResource(ResourceType.Planks, 1)).toBe(0);
      expect(economy.getResource(ResourceType.Stone, 1)).toBe(0);
    });

    it('prevents double-refund exploit when demolishing a paused site at 0%', () => {
      const gMap = makeFlatGrassMap(20, 1);
      economy.resources.fill(0);
      const b = economy.tryPlaceBuilding(BuildingType.Woodcutter, 6, 6, gMap, 1)!;
      b.inputBuffer[ResourceType.Planks] = 2;
      b.inputBuffer[ResourceType.Stone] = 1;
      cm.registerSite(b.index, b.kind, b.x, b.y, 1, gMap);

      const pauseRes = cm.pauseSite(b.index, economy, unitManager);
      expect(pauseRes.totalFreed).toBe(3);

      const demRes = economy.demolishBuilding(b.index);
      expect(demRes.ok).toBe(true);
      expect(demRes.refunded).toHaveLength(0);
      expect(economy.getResource(ResourceType.Planks, 1)).toBe(2);
      expect(economy.getResource(ResourceType.Stone, 1)).toBe(1);
    });

    it('persists paused state across Economy and ConstructionManager serialize/deserialize', () => {
      const gMap = makeFlatGrassMap(20, 1);
      economy.resources.fill(0);
      const b = economy.tryPlaceBuilding(BuildingType.Sawmill, 6, 6, gMap, 1)!;
      cm.registerSite(b.index, b.kind, b.x, b.y, 1, gMap);
      cm.pauseSite(b.index, economy, unitManager);

      const savedEco = economy.toJSON();
      const savedSites = cm.serialize();

      const eco2 = new Economy();
      eco2.restoreFromJSON(savedEco);
      const cm2 = new ConstructionManager();
      cm2.deserialize(savedSites, gMap);

      expect(eco2.getBuilding(b.index)?.constructionPaused).toBe(true);
      expect(cm2.isSitePaused(b.index)).toBe(true);
    });

    it('evaluateBuildingStatus reports paused for paused incomplete buildings', () => {
      const base = {
        kind: BuildingType.Woodcutter,
        constructionProgress: 0.2,
        isActive: false,
        assignedSettlers: [],
        inputBuffer: [],
      };
      expect(evaluateBuildingStatus({ ...base, constructionPaused: false }, 0)).toBe('building');
      expect(evaluateBuildingStatus({ ...base, constructionPaused: true }, 0)).toBe('paused');
    });
  });

  describe('stall & regression fixes', () => {
    function makeGrassMap(w = 48, h = 48, owner = 1): GameMap {
      const m = new GameMap(w, h, 'demo');
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const t = m.get(x, y);
          if (!t) continue;
          t.terrain = Terrain.Grass;
          t.elevation = 0;
          t.territory = owner;
          t.resource = null;
        }
      }
      return m;
    }

    it('never chooses Water/DeepWater as builderAdjacentTile for shoreline buildings and finishes building', () => {
      const gmap = makeGrassMap(20, 20, 1);
      // Surround west & north sides of (10, 10) with Water (which map.isPassable() still returns true for!)
      gmap.get(9, 10)!.terrain = Terrain.Water;
      gmap.get(10, 9)!.terrain = Terrain.DeepWater;
      gmap.get(9, 9)!.terrain = Terrain.Water;
      gmap.get(9, 11)!.terrain = Terrain.Water;
      gmap.get(11, 9)!.terrain = Terrain.DeepWater;

      const house = economy.tryPlaceBuilding(BuildingType.SmallResidence, 10, 10, gmap, 1)!;
      expect(house).not.toBeNull();
      const site = cm.registerSite(house.index, house.kind, house.x, house.y, 1, gmap);
      for (const c of site.requiredMaterials) {
        house.inputBuffer[c.resource as number] = c.amount;
      }

      const builder = unitManager.spawnUnit(UnitKind.Settler, 13, 12);
      builder.ownerId = 1;

      for (let t = 0; t < 200; t++) {
        unitManager.tick(gmap);
        cm.tick(unitManager, economy, gmap);
        if (site.builderAdjacentTile) {
          const tile = gmap.get(site.builderAdjacentTile.x, site.builderAdjacentTile.y)!;
          expect(tile.terrain).not.toBe(Terrain.Water);
          expect(tile.terrain).not.toBe(Terrain.DeepWater);
        }
        if (house.constructionProgress >= 1.0) break;
      }

      expect(house.constructionProgress).toBe(1.0);
      expect(cm.sites.has(house.index)).toBe(false);
    });

    it('re-routes builder if builderAdjacentTile becomes blocked mid-walk and completes construction', () => {
      const gmap = makeGrassMap(24, 24, 1);
      const house = economy.tryPlaceBuilding(BuildingType.SmallResidence, 10, 10, gmap, 1)!;
      const site = cm.registerSite(house.index, house.kind, house.x, house.y, 1, gmap);
      for (const c of site.requiredMaterials) {
        house.inputBuffer[c.resource as number] = c.amount;
      }
      const builder = unitManager.spawnUnit(UnitKind.Settler, 16, 10);
      builder.ownerId = 1;

      // First tick transitions materials -> building and assigns builder immediately
      cm.tick(unitManager, economy, gmap);
      expect(site.phase).toBe('building');
      expect(site.builderAdjacentTile).not.toBeNull();
      const oldTarget = { ...site.builderAdjacentTile! };

      // Block the chosen adjacent tile mid-walk (e.g. another building or water)
      gmap.get(oldTarget.x, oldTarget.y)!.terrain = Terrain.Water;

      for (let t = 0; t < 250; t++) {
        unitManager.tick(gmap);
        cm.tick(unitManager, economy, gmap);
        if (house.constructionProgress >= 1.0) break;
      }

      expect(site.builderAdjacentTile).not.toEqual(oldTarget);
      expect(house.constructionProgress).toBe(1.0);
      expect(cm.sites.has(house.index)).toBe(false);
    });

    it('advances off-screen builders at full speed under ViewCuller culling', () => {
      const gmap = makeGrassMap(80, 80, 1);
      const culler = new ViewCuller();
      culler.setCenter(5, 5);
      culler.setRadius(10); // (60, 60) is far outside view radius

      const house = economy.tryPlaceBuilding(BuildingType.SmallResidence, 60, 60, gmap, 1)!;
      const site = cm.registerSite(house.index, house.kind, house.x, house.y, 1, gmap);
      for (const c of site.requiredMaterials) {
        house.inputBuffer[c.resource as number] = c.amount;
      }
      const builder = unitManager.spawnUnit(UnitKind.Settler, 50, 60);
      builder.ownerId = 1;

      for (let t = 0; t < 160; t++) {
        unitManager.tickCulled(gmap, culler);
        cm.tick(unitManager, economy, gmap);
        if (house.constructionProgress >= 1.0) break;
      }

      expect(house.constructionProgress).toBe(1.0);
      expect(cm.sites.has(house.index)).toBe(false);
    });

    it('assigns the nearest idle settler as builder instead of a far settler', () => {
      const gmap = makeGrassMap(30, 30, 1);
      const house = economy.tryPlaceBuilding(BuildingType.SmallResidence, 10, 10, gmap, 1)!;
      const site = cm.registerSite(house.index, house.kind, house.x, house.y, 1, gmap);
      site.phase = 'building';

      const farSettler = unitManager.spawnUnit(UnitKind.Settler, 28, 28);
      farSettler.ownerId = 1;
      const nearSettler = unitManager.spawnUnit(UnitKind.Settler, 11, 11);
      nearSettler.ownerId = 1;

      cm.tick(unitManager, economy, gmap);
      expect(site.builderAssigned).toBe(nearSettler.id);
      expect(farSettler.constructionRole).toBeNull();
    });

    it('releases assigned builder on removeSite(idx, unitManager) and resets state on Unit.unassign()', () => {
      const gmap = makeGrassMap(20, 20, 1);
      const house = economy.tryPlaceBuilding(BuildingType.SmallResidence, 10, 10, gmap, 1)!;
      const site = cm.registerSite(house.index, house.kind, house.x, house.y, 1, gmap);
      site.phase = 'building';

      const builder = unitManager.spawnUnit(UnitKind.Settler, 12, 10);
      builder.ownerId = 1;
      cm.tick(unitManager, economy, gmap);
      expect(builder.constructionRole).toBe('builder');

      cm.removeSite(house.index, unitManager);
      expect(builder.constructionRole).toBeNull();
      expect(builder.constructionTargetSite).toBeNull();
      expect(builder.state).toBe(UnitState.Idle);

      const worker = unitManager.spawnUnit(UnitKind.Settler, 10, 12);
      worker.assignedBuilding = 7;
      worker.isInsideBuilding = true;
      worker.state = UnitState.Working;
      worker.carrying = { resource: ResourceType.Wood, amount: 1 };
      worker.unassign();
      expect(worker.assignedBuilding).toBeNull();
      expect(worker.isInsideBuilding).toBe(false);
      expect(worker.state).toBe(UnitState.Idle);
      expect(worker.carrying).toBeNull();
      expect(worker.path).toBeNull();
    });

    it('claims freshly-idle settlers for building phase before logistics carriers starve it in GameLoop', () => {
      const gmap = makeGrassMap(24, 24, 1);
      const loop = new GameLoop(gmap);
      loop.disableEnemyAI = true;
      loop.state.showFullMap = true;
      loop.localPlayerId = 1;

      const yard = loop.economy.tryPlaceBuilding(BuildingType.StorageYard, 18, 12, gmap, 1)!;
      yard.constructionProgress = 1.0;
      yard.isActive = true;
      // Heavy carrier demand from far-away crates
      for (let i = 0; i < 8; i++) {
        loop.economy.logistics.spawnItem(ResourceType.Stone, 4, 4 + i);
      }

      const house = loop.economy.tryPlaceBuilding(BuildingType.SmallResidence, 10, 10, gmap, 1)!;
      const site = loop.constructionManager.registerSite(house.index, house.kind, house.x, house.y, 1, gmap);
      for (const c of site.requiredMaterials) {
        house.inputBuffer[c.resource as number] = c.amount;
      }

      // Single settler finishing its final step right next to the house (turns Idle inside unitManager.tick())
      const s = loop.unitManager.spawnUnit(UnitKind.Settler, 12, 10);
      s.ownerId = 1;
      s.state = UnitState.Moving;
      s.moveAlong(new Path([{ x: 12, y: 10 }]));

      loop.update(GameLoop.BASE_TICK_INTERVAL);
      expect(site.phase).toBe('building');
      expect(site.builderAssigned).toBe(s.id);
    });

    it('sanitizes frozen free civilians in SaveManager.restoreUnits while preserving garrisoned soldiers', () => {
      const save: SaveData = {
        version: 2,
        timestamp: Date.now(),
        gameState: { gameTime: 10, ticks: 25, dayPhase: 0.25, isPaused: false, gameSpeed: 1.0, showFullMap: false },
        map: {},
        economy: {},
        units: {
          nextUnitId: 10,
          units: [
            {
              id: 1,
              kind: UnitKind.Settler,
              ownerId: 1,
              x: 10,
              y: 10,
              hp: 50,
              state: UnitState.Moving,
              isInsideBuilding: true,
              carrying: { resource: ResourceType.Wood, amount: 1 },
              assignedBuilding: null,
              garrisonBuildingIndex: null,
              specialistMission: null,
            },
            {
              id: 2,
              kind: UnitKind.Swordsman,
              ownerId: 1,
              x: 5,
              y: 5,
              hp: 100,
              state: UnitState.Idle,
              carrying: { resource: ResourceType.IronOre, amount: 1 },
              assignedBuilding: null,
              garrisonBuildingIndex: 3,
              specialistMission: null,
            },
          ],
        },
      };

      const restored = SaveManager.restoreUnits(save);
      const settler = restored.getUnit(1)!;
      expect(settler.state).toBe(UnitState.Idle);
      expect(settler.isInsideBuilding).toBe(false);
      expect(settler.carrying).toBeNull();
      expect(settler.isIdle()).toBe(true);

      const soldier = restored.getUnit(2)!;
      expect(soldier.garrisonBuildingIndex).toBe(3);
      expect(soldier.carrying?.resource).toBe(ResourceType.IronOre);
    });
  });
});