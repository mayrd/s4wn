/**
 * S4WN — Pure Housing System (Pixi/DOM-Free)
 *
 * Enforces the exact 1:1 housing-to-settler rule:
 *   "Man hat so viele Siedler wie man Wohnraum hat."
 *
 * - Castle provides 28 housing, Small Residence +10, Medium Residence +30, Large Residence +100.
 * - Completing a Residence immediately spawns free Settlers around its doorway up to housingCap.
 * - Losing a Residence (demolition or destruction) lowers housingCap and immediately trims excess
 *   non-combat civilians (lowest disruption first, dropping carried wares safely).
 * - Combat deaths free up a housing slot that is immediately refilled on the next sync tick.
 * - Owners with zero active housing buildings and AI controller owners are left untouched.
 */

import { BuildingType } from '../economy/types';
import { ConstructionManager } from './ConstructionManager';
import { BuildingData, Economy } from './Economy';
import { Map as GameMap } from './Map';
import { Pathfinder } from './Pathfinder';
import { Unit } from './Unit';
import { UnitManager } from './UnitManager';
import { UnitKind, UnitStance, UnitState } from './types';
import { resolveDoorwayDropTile } from './WorkerActivity';

export const CASTLE_HOUSING_CAPACITY = 28;
export const SMALL_RESIDENCE_HOUSING = 10;
export const MEDIUM_RESIDENCE_HOUSING = 30;
export const LARGE_RESIDENCE_HOUSING = 100;

export interface HousingSyncResult {
  spawned: number;
  removed: number;
}

/** Housing capacity contributed by a single completed building of `kind`. */
export function buildingHousingCapacity(kind: BuildingType): number {
  switch (kind) {
    case BuildingType.Castle:
      return CASTLE_HOUSING_CAPACITY;
    case BuildingType.SmallResidence:
      return SMALL_RESIDENCE_HOUSING;
    case BuildingType.MediumResidence:
      return MEDIUM_RESIDENCE_HOUSING;
    case BuildingType.LargeResidence:
      return LARGE_RESIDENCE_HOUSING;
    default:
      return 0;
  }
}

/** True if `kind` is one of the three Residence buildings. */
export function isResidenceBuilding(kind: BuildingType): boolean {
  return (
    kind === BuildingType.SmallResidence ||
    kind === BuildingType.MediumResidence ||
    kind === BuildingType.LargeResidence
  );
}

/** True if `kind` provides settlement housing capacity (Castle or Residence). */
export function isHousingBuilding(kind: BuildingType): boolean {
  return buildingHousingCapacity(kind) > 0;
}

/** True when a building is complete, standing, not pending destruction, and provides housing. */
export function isActiveHousingBuilding(b: BuildingData): boolean {
  return (
    b.constructionProgress >= 1.0 &&
    b.hp > 0 &&
    b.destructionTimer == null &&
    isHousingBuilding(b.kind)
  );
}

/** Total active housing capacity for `ownerId`. Falls back to CASTLE_HOUSING_CAPACITY for mocked arrays. */
export function computeOwnerHousingCap(
  buildings: readonly BuildingData[] | undefined,
  ownerId: number,
): number {
  if (!Array.isArray(buildings)) return CASTLE_HOUSING_CAPACITY;
  let total = 0;
  for (const b of buildings) {
    if (b.ownerId === ownerId && isActiveHousingBuilding(b)) {
      total += buildingHousingCapacity(b.kind);
    }
  }
  return total;
}

/**
 * Collect passable spawn tiles around a housing building's doorway in expanding rings
 * (preferring front-courtyard tiles `dy >= 0` first).
 */
export function collectHousingSpawnTiles(
  map: GameMap,
  homeX: number,
  homeY: number,
  neededCount: number,
): Array<{ x: number; y: number }> {
  if (typeof map?.get !== 'function') {
    return [{ x: Math.floor(homeX), y: Math.floor(homeY) }];
  }

  const bx = Math.floor(homeX);
  const by = Math.floor(homeY);
  const targetCount = Math.max(neededCount, 12);
  const doorTile = resolveDoorwayDropTile(map, homeX, homeY);

  const seen = new Set<string>();
  const tiles: Array<{ x: number; y: number }> = [];
  const pushUnique = (x: number, y: number): void => {
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    tiles.push({ x, y });
  };

  if (Pathfinder.isPassable(map, doorTile.x, doorTile.y)) {
    pushUnique(doorTile.x, doorTile.y);
  }

  for (let r = 1; r <= 4 && tiles.length < targetCount; r++) {
    const ring: Array<{ x: number; y: number; dist: number; front: number }> = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = bx + dx;
        const ny = by + dy;
        if (!Pathfinder.isPassable(map, nx, ny)) continue;
        ring.push({
          x: nx,
          y: ny,
          dist: Math.hypot(dx, dy),
          front: dy >= 0 ? 0 : 1,
        });
      }
    }
    ring.sort((a, b) => (a.front !== b.front ? a.front - b.front : a.dist - b.dist));
    for (const pt of ring) {
      pushUnique(pt.x, pt.y);
      if (tiles.length >= targetCount) break;
    }
  }

  return tiles.length > 0 ? tiles : [doorTile];
}

function getRemovalTier(u: Unit): number {
  const isBasicCivilian = u.kind === UnitKind.Settler || u.kind === UnitKind.Worker;
  if (!isBasicCivilian) return 5; // Specialists (Geologist, Thief, Gardener, DonkeyCart)

  if (
    u.state === UnitState.Idle &&
    u.path === null &&
    u.assignedBuilding === null &&
    u.constructionRole === null &&
    u.carrying === null &&
    u.logisticsTargetItemId === null &&
    u.logisticsTargetBuildingIndex === null
  ) {
    return 0; // Completely idle free settler
  }
  if (
    u.assignedBuilding === null &&
    u.constructionRole === null &&
    u.carrying === null &&
    u.logisticsTargetItemId === null
  ) {
    return 1; // Free non-carrying settler
  }
  if (u.assignedBuilding === null && u.constructionRole === null) {
    return 2; // Free hauling settler
  }
  if (u.constructionRole !== null) {
    return 3; // Construction digger or builder
  }
  return 4; // Assigned workshop worker
}

function spawnAtHome(
  unitManager: UnitManager,
  map: GameMap,
  home: BuildingData,
  ownerId: number,
  count: number,
): number {
  if (count <= 0) return 0;
  const tiles = collectHousingSpawnTiles(map, home.x, home.y, count);
  const maxX = typeof map?.width === 'number' ? Math.max(1, map.width - 2) : Number.MAX_SAFE_INTEGER;
  const maxY = typeof map?.height === 'number' ? Math.max(1, map.height - 2) : Number.MAX_SAFE_INTEGER;

  let spawned = 0;
  for (let i = 0; i < count; i++) {
    const base = tiles[i % tiles.length];
    let sx = base.x;
    let sy = base.y;
    if (i >= tiles.length) {
      const cycle = Math.floor(i / tiles.length);
      const jx = cycle % 2 === 1 ? 0.18 : -0.18;
      const jy = Math.floor(cycle / 2) % 2 === 0 ? 0.18 : -0.18;
      sx = Math.max(1, Math.min(maxX, base.x + jx));
      sy = Math.max(1, Math.min(maxY, base.y + jy));
    }
    const u = unitManager.spawnUnit(UnitKind.Settler, sx, sy);
    u.ownerId = ownerId;
    u.stance = UnitStance.Passive;
    spawned++;
  }
  home.doorOpenTimer = Math.max(home.doorOpenTimer ?? 0, 12);
  return spawned;
}

function releaseAndRemoveCivilian(
  u: Unit,
  economy: Economy,
  unitManager: UnitManager,
  constructionManager: ConstructionManager | null | undefined,
): void {
  if (u.carrying !== null) {
    const dropX = Math.round(u.x);
    const dropY = Math.round(u.y);
    for (let i = 0; i < u.carrying.amount; i++) {
      economy.logistics.spawnItem(u.carrying.resource, dropX, dropY);
    }
    u.carrying = null;
  }

  if (u.logisticsTargetItemId !== null && typeof economy.logistics?.getItems === 'function') {
    const item = economy.logistics.getItems().find((it) => it.id === u.logisticsTargetItemId);
    if (item) {
      item.isReserved = false;
    }
    u.logisticsTargetItemId = null;
  }
  u.logisticsTargetBuildingIndex = null;

  if (u.constructionRole !== null && u.constructionTargetSite !== null && constructionManager) {
    const site = constructionManager.sites.get(u.constructionTargetSite);
    if (site) {
      if (site.diggerAssigned === u.id) site.diggerAssigned = null;
      if (site.builderAssigned === u.id) site.builderAssigned = null;
    }
    u.constructionRole = null;
    u.constructionTargetSite = null;
  }

  if (u.assignedBuilding !== null) {
    const bld = economy.buildings.find((b) => b.index === u.assignedBuilding);
    if (bld) {
      const idx = bld.assignedSettlers.indexOf(u.id);
      if (idx !== -1) bld.assignedSettlers.splice(idx, 1);
      if (bld.assignedSettlers.length === 0) {
        bld.workerInside = false;
        bld.activelyProducing = false;
        bld.workerDriven = false;
      }
    }
    u.assignedBuilding = null;
  }

  const unitIdx = unitManager.units.findIndex((x) => x.id === u.id);
  if (unitIdx !== -1) {
    unitManager.units.splice(unitIdx, 1);
  }
}

/**
 * Synchronize every non-AI owner that has at least one active housing building so that
 * alive population equals total housing capacity 1:1.
 */
export function syncSettlementHousing(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  constructionManager: ConstructionManager | null | undefined,
  aiOwnerIds: ReadonlySet<number>,
  spawnedHousingBuildingIds: Set<number>,
): HousingSyncResult {
  if (
    !Array.isArray(economy?.buildings) ||
    typeof unitManager?.getAliveUnits !== 'function' ||
    typeof unitManager?.spawnUnit !== 'function'
  ) {
    return { spawned: 0, removed: 0 };
  }

  // Prune destroyed/demolished buildings from tracking set
  const activeIndices = new Set<number>();
  const housingByOwner = new Map<number, BuildingData[]>();

  for (const b of economy.buildings) {
    if (!isActiveHousingBuilding(b)) continue;
    activeIndices.add(b.index);
    if (b.ownerId <= 0 || aiOwnerIds.has(b.ownerId)) continue;
    let list = housingByOwner.get(b.ownerId);
    if (!list) {
      list = [];
      housingByOwner.set(b.ownerId, list);
    }
    list.push(b);
  }

  for (const id of Array.from(spawnedHousingBuildingIds)) {
    if (!activeIndices.has(id)) {
      spawnedHousingBuildingIds.delete(id);
    }
  }

  const owners = Array.from(housingByOwner.keys()).sort((a, b) => a - b);
  let totalSpawned = 0;
  let totalRemoved = 0;

  for (const ownerId of owners) {
    const housingBuildings = housingByOwner.get(ownerId)!;
    let housingCap = 0;
    for (const b of housingBuildings) {
      housingCap += buildingHousingCapacity(b.kind);
    }

    const aliveOwned = unitManager.getAliveUnits().filter((u) => u.ownerId === ownerId);
    const currentPop = aliveOwned.length;

    if (currentPop < housingCap) {
      let remaining = housingCap - currentPop;

      // 1. Spawn at newly completed residences first
      const newResidences = housingBuildings.filter(
        (b) => isResidenceBuilding(b.kind) && !spawnedHousingBuildingIds.has(b.index),
      );
      for (const home of newResidences) {
        if (remaining <= 0) break;
        const toSpawn = Math.min(remaining, buildingHousingCapacity(home.kind));
        totalSpawned += spawnAtHome(unitManager, map, home, ownerId, toSpawn);
        spawnedHousingBuildingIds.add(home.index);
        remaining -= toSpawn;
      }

      // 2. Distribute any remaining shortfall across completed residences, or castles if none exist
      if (remaining > 0) {
        const residences = housingBuildings.filter((b) => isResidenceBuilding(b.kind));
        const homes = residences.length > 0 ? residences : housingBuildings;
        const baseCount = Math.floor(remaining / homes.length);
        const extra = remaining % homes.length;
        for (let i = 0; i < homes.length; i++) {
          const share = baseCount + (i < extra ? 1 : 0);
          if (share <= 0) continue;
          totalSpawned += spawnAtHome(unitManager, map, homes[i], ownerId, share);
        }
      }
    } else if (currentPop > housingCap) {
      const excess = currentPop - housingCap;
      const candidates = aliveOwned
        .filter((u) => !u.canFight() && !u.isGarrisoned())
        .sort((a, b) => {
          const ta = getRemovalTier(a);
          const tb = getRemovalTier(b);
          if (ta !== tb) return ta - tb;
          return b.id - a.id;
        });

      const removeCount = Math.min(excess, candidates.length);
      for (let i = 0; i < removeCount; i++) {
        releaseAndRemoveCivilian(candidates[i], economy, unitManager, constructionManager);
        totalRemoved++;
      }
    }

    for (const b of housingBuildings) {
      spawnedHousingBuildingIds.add(b.index);
    }
  }

  return { spawned: totalSpawned, removed: totalRemoved };
}
