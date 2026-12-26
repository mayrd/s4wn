/**
 * S4WN Babylon.js/TypeScript - Construction Manager
 *
 * Manages the complete construction pipeline for buildings:
 *   Digging (terrain leveling) → Materials (carrier delivery) → Building (builder work) → Complete
 *
 * Each construction site goes through a phase state machine with dedicated
 * worker units (digger, carriers, builder) that pathfind to/from the site.
 */

import { BuildingType, ResourceType, CostItem, buildCost, buildTime } from '../economy/types';
import { BuildingData, Economy } from './Economy';
import { UnitManager } from './UnitManager';
import { UnitKind, UnitState } from './types';
import { Map as GameMap } from './Map';
import { Pathfinder } from './Pathfinder';
import { getBuildingFootprintRadius, isMineBuilding } from './BuildCapabilities';

// ── Constants ────────────────────────────────────────────────────────

/** Ticks for a digger to level uneven terrain. */
const DIG_TIME = 60;

/** Speed multiplier for tutorial fast-forward. */
const DEFAULT_SPEED_MULTIPLIER = 1.0;

/** Elevation change threshold (in height units) to require digging. */
const ELEVATION_THRESHOLD = 0.3;

/** Distance threshold for "arrived at site" checks. */
const ARRIVAL_DIST = 1.5;

// ── Types ────────────────────────────────────────────────────────────

export type ConstructionPhase = 'digging' | 'materials' | 'building' | 'complete';

export interface ConstructionSite {
  /** Index into Economy.buildings[] */
  buildingIndex: number;
  kind: BuildingType;
  x: number;
  y: number;
  ownerId: number;

  // Material tracking
  requiredMaterials: CostItem[];
  /** deliveredMaterials[resourceDiscriminant] = count delivered so far */
  deliveredMaterials: number[];

  // Digger phase
  needsDigging: boolean;
  diggerAssigned: number | null;   // Unit ID
  diggingProgress: number;         // 0.0 → 1.0

  // Builder phase
  builderAssigned: number | null;  // Unit ID
  builderAdjacentTile: { x: number; y: number } | null;

  // Drop-off point for material carriers
  dropoffTile: { x: number; y: number } | null;

  // Overall phase
  phase: ConstructionPhase;

  /** High-priority construction sites claim Diggers, Builders, and Planks/Stone first */
  highPriority?: boolean;
  /** True when the player paused construction (unused materials are released for other sites). */
  paused?: boolean;
}

export interface PauseConstructionResult {
  ok: boolean;
  paused: boolean;
  /** Delivered, not-yet-built-in materials physically released from the site. */
  releasedFromSite: CostItem[];
  /** Count of in-flight / reserved crates redirected away from this site. */
  releasedInFlight: number;
  /** Total material crates freed for other construction sites. */
  totalFreed: number;
}

/**
 * Pure helper computing delivered materials that have not yet been built into the structure.
 * At 0% progress, 100% of delivered crates are releasable. At partial progress (e.g. 50%),
 * only the unbuilt remainder is released so the already built-in share stays accounted for.
 */
export function computeUnbuiltMaterials(
  requiredMaterials: ReadonlyArray<CostItem>,
  inputBuffer: ReadonlyArray<number>,
  constructionProgress: number,
): CostItem[] {
  const progress = Math.max(0, Math.min(1, constructionProgress));
  const out: CostItem[] = [];
  for (const cost of requiredMaterials) {
    const delivered = Math.min(cost.amount, Math.max(0, inputBuffer[cost.resource as number] ?? 0));
    const builtIn = progress > 0 ? Math.min(delivered, Math.ceil(cost.amount * progress)) : 0;
    const releasable = Math.max(0, delivered - builtIn);
    if (releasable > 0) {
      out.push({ resource: cost.resource, amount: releasable });
    }
  }
  return out;
}

// ── ConstructionManager ──────────────────────────────────────────────

export class ConstructionManager {
  sites: Map<number, ConstructionSite> = new Map();
  private speedMultiplier: number = DEFAULT_SPEED_MULTIPLIER;

  // ── Public API ─────────────────────────────────────────────────────

  /**
   * Register a new construction site after a building is placed.
   * Checks terrain to determine if digging is needed.
   */
  registerSite(
    buildingIndex: number,
    kind: BuildingType,
    x: number,
    y: number,
    ownerId: number,
    map: GameMap
  ): ConstructionSite {
    const cost = buildCost(kind);
    const deliveredMaterials = new Array(29).fill(0);

    // Check if terrain is uneven within the building footprint
    const needsDigging = this.checkTerrainNeedsDigging(x, y, map);

    // Compute dropoff tile (nearest free adjacent tile, mountain fallback for mines)
    const allowMountain = this.siteAllowsMountain({ kind, x, y }, map);
    const dropoffTile = this.findDropoffTile(x, y, map, allowMountain);

    const site: ConstructionSite = {
      buildingIndex,
      kind,
      x,
      y,
      ownerId,
      requiredMaterials: cost,
      deliveredMaterials,
      needsDigging,
      diggerAssigned: null,
      diggingProgress: 0,
      builderAssigned: null,
      builderAdjacentTile: null,
      dropoffTile,
      phase: needsDigging ? 'digging' : 'materials',
      highPriority: false,
      paused: false,
    };

    this.sites.set(buildingIndex, site);
    return site;
  }

  /** Toggle high-priority flag on an active construction site. Returns new priority state. */
  toggleSitePriority(buildingIndex: number): boolean {
    const site = this.sites.get(buildingIndex);
    if (!site) return false;
    site.highPriority = !site.highPriority;
    return site.highPriority;
  }

  /** Check whether an active construction site is marked High Priority. */
  isSiteHighPriority(buildingIndex: number): boolean {
    return Boolean(this.sites.get(buildingIndex)?.highPriority);
  }

  /** Check whether an active construction site is currently paused. */
  isSitePaused(buildingIndex: number): boolean {
    return Boolean(this.sites.get(buildingIndex)?.paused);
  }

  /**
   * Pause an incomplete construction site, freeing assigned diggers/builders,
   * redirecting in-flight carriers, and releasing unbuilt delivered materials
   * back to the stockpile as physical crates for other sites.
   */
  pauseSite(
    buildingIndex: number,
    economy: Economy,
    unitManager: UnitManager,
  ): PauseConstructionResult {
    const building = economy.getBuilding(buildingIndex);
    const site = this.sites.get(buildingIndex);
    if (!building || building.constructionProgress >= 1.0) {
      return { ok: false, paused: false, releasedFromSite: [], releasedInFlight: 0, totalFreed: 0 };
    }
    if (site?.paused && building.constructionPaused) {
      return { ok: true, paused: true, releasedFromSite: [], releasedInFlight: 0, totalFreed: 0 };
    }

    building.constructionPaused = true;
    if (site) {
      site.paused = true;
    }

    economy.logistics.removeDemand(buildingIndex);

    if (site) {
      this.freeAssignedUnits(site, unitManager);
    }

    const releasedInFlight = this.releaseInFlightCarriers(buildingIndex, economy, unitManager);

    const required = site ? site.requiredMaterials : economy.getBuildingCost(building.kind);
    const releasedFromSite = computeUnbuiltMaterials(
      required,
      building.inputBuffer,
      building.constructionProgress,
    );
    const dropX = site?.dropoffTile ? site.dropoffTile.x : building.x;
    const dropY = site?.dropoffTile ? site.dropoffTile.y : building.y;

    for (const item of releasedFromSite) {
      const disc = item.resource as number;
      building.inputBuffer[disc] = Math.max(0, (building.inputBuffer[disc] ?? 0) - item.amount);
      if (site) {
        site.deliveredMaterials[disc] = building.inputBuffer[disc];
      }
      economy.addResource(item.resource, item.amount, building.ownerId);
      for (let i = 0; i < item.amount; i++) {
        if (!economy.logistics.spawnItem(item.resource, dropX, dropY)) {
          economy.logistics.spawnItem(item.resource, dropX, dropY, true);
        }
      }
    }

    if (releasedFromSite.length > 0) {
      // Ensure re-delivery deducts exact re-delivered crates cleanly (no double-charge/duplication).
      building.constructionDeferredPayment = true;
    }

    if (site && site.phase === 'building') {
      const missingAny = site.requiredMaterials.some(
        (cost) => (site.deliveredMaterials[cost.resource as number] || 0) < cost.amount,
      );
      if (missingAny) {
        site.phase = site.needsDigging && site.diggingProgress < 1.0 ? 'digging' : 'materials';
      }
    }

    const siteReleasedCount = releasedFromSite.reduce((sum, c) => sum + c.amount, 0);
    return {
      ok: true,
      paused: true,
      releasedFromSite,
      releasedInFlight,
      totalFreed: siteReleasedCount + releasedInFlight,
    };
  }

  /** Resume a previously paused incomplete construction site. */
  resumeSite(buildingIndex: number, economy: Economy): PauseConstructionResult {
    const building = economy.getBuilding(buildingIndex);
    const site = this.sites.get(buildingIndex);
    if (!building || building.constructionProgress >= 1.0) {
      return { ok: false, paused: false, releasedFromSite: [], releasedInFlight: 0, totalFreed: 0 };
    }

    building.constructionPaused = false;
    if (site) {
      site.paused = false;
      for (const cost of site.requiredMaterials) {
        const disc = cost.resource as number;
        site.deliveredMaterials[disc] = building.inputBuffer[disc] || 0;
      }
      if (site.needsDigging && site.diggingProgress < 1.0) {
        site.phase = 'digging';
      } else if (
        site.requiredMaterials.every(
          (cost) => (site.deliveredMaterials[cost.resource as number] || 0) >= cost.amount,
        )
      ) {
        site.phase = 'building';
      } else {
        site.phase = 'materials';
      }
    }

    return { ok: true, paused: false, releasedFromSite: [], releasedInFlight: 0, totalFreed: 0 };
  }

  /** Toggle pause/resume on an incomplete construction site. */
  toggleSitePause(
    buildingIndex: number,
    economy: Economy,
    unitManager: UnitManager,
  ): PauseConstructionResult {
    const building = economy.getBuilding(buildingIndex);
    const site = this.sites.get(buildingIndex);
    if (!building || building.constructionProgress >= 1.0) {
      return { ok: false, paused: false, releasedFromSite: [], releasedInFlight: 0, totalFreed: 0 };
    }
    const currentlyPaused = Boolean(site?.paused || building.constructionPaused);
    return currentlyPaused
      ? this.resumeSite(buildingIndex, economy)
      : this.pauseSite(buildingIndex, economy, unitManager);
  }

  /**
   * Remove a construction site (e.g., building destroyed or demolished during construction).
   */
  removeSite(buildingIndex: number, unitManager?: UnitManager, economy?: Economy): void {
    const site = this.sites.get(buildingIndex);
    if (!site) {
      if (unitManager) {
        for (const u of unitManager.getAliveUnits()) {
          if (u.constructionTargetSite === buildingIndex) {
            u.constructionRole = null;
            u.constructionTargetSite = null;
            u.path = null;
            u.state = UnitState.Idle;
          }
        }
      }
      return;
    }

    if (economy && unitManager) {
      this.releaseInFlightCarriers(buildingIndex, economy, unitManager);
    }
    // Free any assigned digger/builder
    this.freeAssignedUnits(site, unitManager);
    this.sites.delete(buildingIndex);
  }

  /**
   * Get construction progress for a building (0.0–1.0).
   * Falls back to Economy's constructionProgress if no site tracked.
   */
  getConstructionProgress(buildingIndex: number, economy: Economy): number {
    const building = economy.getBuilding(buildingIndex);
    if (!building) return 0;
    return building.constructionProgress;
  }

  /**
   * Get the current phase name for a building.
   */
  getConstructionPhase(buildingIndex: number): string {
    const site = this.sites.get(buildingIndex);
    if (!site) return 'complete';
    return site.phase;
  }

  /**
   * Set a speed multiplier (used by tutorial for fast-forward).
   */
  setSpeedMultiplier(mult: number): void {
    this.speedMultiplier = Math.max(0.1, mult);
  }

  /**
   * Get the speed multiplier.
   */
  getSpeedMultiplier(): number {
    return this.speedMultiplier;
  }

  /**
   * Get all active construction sites.
   */
  getActiveSites(): ConstructionSite[] {
    return Array.from(this.sites.values()).filter(s => s.phase !== 'complete');
  }

  // ── Main Tick ──────────────────────────────────────────────────────

  /**
   * Called each economy tick. Processes all active construction sites
   * through their phase state machine.
   */
  tick(unitManager: UnitManager, economy: Economy, map: GameMap): void {
    // Defensive cleanup: release any living unit orphaned with a stale construction role
    for (const u of unitManager.getAliveUnits()) {
      if (u.constructionRole === null) continue;
      if (u.constructionTargetSite === null || !this.sites.has(u.constructionTargetSite)) {
        u.constructionRole = null;
        u.constructionTargetSite = null;
        u.path = null;
        u.state = UnitState.Idle;
      }
    }

    const orderedSites = Array.from(this.sites.entries()).sort(
      ([, a], [, b]) => (b.highPriority ? 1 : 0) - (a.highPriority ? 1 : 0),
    );
    for (const [buildingIndex, site] of orderedSites) {
      const building = economy.getBuilding(buildingIndex);
      if (!building) {
        // Building was removed — clean up site and release assigned units/carriers
        this.removeSite(buildingIndex, unitManager, economy);
        continue;
      }

      if (site.paused || building.constructionPaused) {
        site.paused = true;
        building.constructionPaused = true;
        economy.logistics.removeDemand(buildingIndex);
        continue;
      }

      switch (site.phase) {
        case 'digging':
          this.processDiggingPhase(site, unitManager, map);
          break;
        case 'materials':
          this.processMaterialsPhase(site, economy, unitManager, map);
          break;
        case 'building':
          this.processBuildingPhase(site, economy, unitManager, map);
          break;
        case 'complete':
          // Already done — will be cleaned up on next tick
          break;
      }
    }
  }

  // ── Phase: Digging ─────────────────────────────────────────────────

  private processDiggingPhase(
    site: ConstructionSite,
    unitManager: UnitManager,
    map: GameMap
  ): void {
    // 1. Assign digger if not yet assigned
    if (site.diggerAssigned === null) {
      this.findAndAssignDigger(site, unitManager, map);
      return; // Wait for next tick to check arrival
    }

    // 2. Check if digger is still alive
    const digger = unitManager.getUnit(site.diggerAssigned);
    if (!digger || !digger.isAlive()) {
      // Digger died — reassign
      site.diggerAssigned = null;
      return;
    }

    // 3. Check if digger has arrived at site
    const allowMountain = this.siteAllowsMountain(site, map);
    const canClimb = allowMountain || Pathfinder.isMountainTile(map, digger.x, digger.y);
    const digArrivalDist = Math.max(ARRIVAL_DIST, getBuildingFootprintRadius(site.kind) > 0 ? 2.95 : 1.9);
    const dist = Math.sqrt(
      (digger.x - site.x) ** 2 + (digger.y - site.y) ** 2
    );

    if (dist > digArrivalDist) {
      // Still moving — ensure pathfinding
      if (!digger.path || digger.path.len() === 0 || digger.state !== UnitState.Moving) {
        const path = Pathfinder.findPath(
          map,
          { x: Math.floor(digger.x), y: Math.floor(digger.y) },
          { x: site.x, y: site.y },
          canClimb,
        );
        if (!path) {
          digger.constructionRole = null;
          digger.constructionTargetSite = null;
          digger.path = null;
          digger.state = UnitState.Idle;
          site.diggerAssigned = null;
          return;
        }
        if (path.len() <= 1 && dist <= 2.95) {
          // Already standing at the snapped r=2 doorway tile
        } else {
          digger.moveAlong(Pathfinder.trimStart(path, digger.x, digger.y));
          digger.state = UnitState.Moving;
          return;
        }
      } else {
        return;
      }
    }

    // 4. Digger arrived — start digging
    digger.state = UnitState.Working;
    digger.path = null;
    site.diggingProgress += (1.0 / DIG_TIME) * this.speedMultiplier;

    // 5. Digging complete
    if (site.diggingProgress >= 1.0) {
      site.diggingProgress = 1.0;
      site.needsDigging = false;

      // Flatten terrain at building footprint
      this.flattenTerrain(site.x, site.y, map);

      // Free digger
      digger.state = UnitState.Idle;
      digger.constructionRole = null;
      digger.constructionTargetSite = null;
      site.diggerAssigned = null;

      // Transition to materials phase
      site.phase = 'materials';
    }
  }

  // ── Phase: Materials ───────────────────────────────────────────────

  private processMaterialsPhase(
    site: ConstructionSite,
    economy: Economy,
    unitManager: UnitManager,
    map: GameMap
  ): void {
    const building = economy.getBuilding(site.buildingIndex);
    if (!building) return;

    // 1. Sync delivered materials from building's input buffer
    for (const cost of site.requiredMaterials) {
      const disc = cost.resource as number;
      const inBuffer = building.inputBuffer[disc] || 0;
      site.deliveredMaterials[disc] = inBuffer;
    }

    // 2. Check if all materials are delivered
    const allDelivered = site.requiredMaterials.every(cost => {
      const disc = cost.resource as number;
      return site.deliveredMaterials[disc] >= cost.amount;
    });

    if (allDelivered) {
      // Transition to building phase and claim a builder immediately on the same tick
      site.phase = 'building';
      this.processBuildingPhase(site, economy, unitManager, map);
      return;
    }

    // 3. Request carrier deliveries for missing materials
    this.requestMaterialDelivery(site, building, economy, unitManager);
  }

  // ── Phase: Building ────────────────────────────────────────────────

  private processBuildingPhase(
    site: ConstructionSite,
    economy: Economy,
    unitManager: UnitManager,
    map: GameMap
  ): void {
    const building = economy.getBuilding(site.buildingIndex);
    if (!building) return;

    // 1. Assign builder if not yet assigned
    if (site.builderAssigned === null) {
      this.findAndAssignBuilder(site, unitManager, map);
      return;
    }

    // 2. Check if builder is still alive
    const builder = unitManager.getUnit(site.builderAssigned);
    if (!builder || !builder.isAlive()) {
      site.builderAssigned = null;
      return;
    }

    const allowMountain = this.siteAllowsMountain(site, map);
    const canClimb = allowMountain || Pathfinder.isMountainTile(map, builder.x, builder.y);
    const builderStart = { x: Math.floor(builder.x), y: Math.floor(builder.y) };

    // 3. Validate or recompute builder's target adjacent tile
    let targetTile = site.builderAdjacentTile;
    if (!targetTile || !Pathfinder.isPassableFor(map, targetTile.x, targetTile.y, null, allowMountain)) {
      targetTile = this.findAdjacentTile(site.x, site.y, map, allowMountain, builderStart, canClimb);
      site.builderAdjacentTile = targetTile;
      builder.path = null;
      if (!targetTile) {
        builder.constructionRole = null;
        builder.constructionTargetSite = null;
        builder.state = UnitState.Idle;
        site.builderAssigned = null;
        return;
      }
    }

    // 4. Check if builder has arrived at adjacent tile
    const dist = Math.sqrt(
      (builder.x - targetTile.x) ** 2 + (builder.y - targetTile.y) ** 2
    );

    if (dist > ARRIVAL_DIST) {
      // Still moving — ensure pathfinding
      if (!builder.path || builder.path.len() === 0 || builder.state !== UnitState.Moving) {
        let path = Pathfinder.findPath(map, builderStart, targetTile, canClimb);
        if (!path) {
          const altTile = this.findAdjacentTile(site.x, site.y, map, allowMountain, builderStart, canClimb);
          if (altTile) {
            site.builderAdjacentTile = altTile;
            targetTile = altTile;
            const altDist = Math.hypot(builder.x - altTile.x, builder.y - altTile.y);
            if (altDist <= ARRIVAL_DIST) {
              // Already right next to the newly chosen valid tile
            } else {
              path = Pathfinder.findPath(map, builderStart, altTile, canClimb);
            }
          }
          if (!path && Math.hypot(builder.x - targetTile.x, builder.y - targetTile.y) > ARRIVAL_DIST) {
            builder.constructionRole = null;
            builder.constructionTargetSite = null;
            builder.path = null;
            builder.state = UnitState.Idle;
            site.builderAssigned = null;
            site.builderAdjacentTile = null;
            return;
          }
        }
        if (path) {
          if (path.len() <= 1 && Math.hypot(builder.x - targetTile.x, builder.y - targetTile.y) <= 2.95) {
            // Arrived at snapped doorway tile
          } else {
            builder.moveAlong(Pathfinder.trimStart(path, builder.x, builder.y));
            builder.state = UnitState.Moving;
            return;
          }
        }
      } else {
        return;
      }
    }

    // 5. Builder arrived — start building
    builder.state = UnitState.Working;
    builder.path = null;

    // Advance construction progress
    const bt = buildTime(site.kind);
    if (bt > 0) {
      building.constructionProgress += (1.0 / bt) * this.speedMultiplier;
    } else {
      building.constructionProgress = 1.0;
    }

    // 6. Construction complete
    if (building.constructionProgress >= 1.0) {
      building.constructionProgress = 1.0;
      building.isActive = true;
      for (const cost of site.requiredMaterials) {
        const disc = cost.resource as number;
        building.inputBuffer[disc] = Math.max(0, (building.inputBuffer[disc] || 0) - cost.amount);
      }

      // Free builder
      builder.state = UnitState.Idle;
      builder.constructionRole = null;
      builder.constructionTargetSite = null;
      site.builderAssigned = null;

      // Mark site as complete
      site.phase = 'complete';
      this.sites.delete(site.buildingIndex);
    }
  }

  // ── Digger Assignment ──────────────────────────────────────────────

  private findAndAssignDigger(
    site: ConstructionSite,
    unitManager: UnitManager,
    map: GameMap
  ): boolean {
    const candidates = unitManager.getAliveUnits()
      .filter(
        u => (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
             u.ownerId === site.ownerId &&
             u.isIdle() &&
             u.assignedBuilding === null &&
             u.constructionRole === null &&
             u.carrying === null &&
             u.logisticsTargetItemId === null &&
             u.logisticsTargetBuildingIndex === null
      )
      .sort(
        (a, b) =>
          ((a.x - site.x) ** 2 + (a.y - site.y) ** 2) -
          ((b.x - site.x) ** 2 + (b.y - site.y) ** 2),
      );

    if (candidates.length === 0) return false;

    const allowMountain = this.siteAllowsMountain(site, map);
    const digArrivalDist = Math.max(ARRIVAL_DIST, getBuildingFootprintRadius(site.kind) > 0 ? 2.95 : 1.9);

    for (const candidate of candidates) {
      const dist = Math.hypot(candidate.x - site.x, candidate.y - site.y);
      const canClimb = allowMountain || Pathfinder.isMountainTile(map, candidate.x, candidate.y);
      const path =
        dist <= digArrivalDist
          ? null
          : Pathfinder.findPath(
              map,
              { x: Math.floor(candidate.x), y: Math.floor(candidate.y) },
              { x: site.x, y: site.y },
              canClimb,
            );
      if (dist > digArrivalDist && !path) continue;

      candidate.constructionRole = 'digger';
      candidate.constructionTargetSite = site.buildingIndex;
      site.diggerAssigned = candidate.id;
      if (path) {
        candidate.moveAlong(Pathfinder.trimStart(path, candidate.x, candidate.y));
        candidate.state = UnitState.Moving;
      }
      return true;
    }

    return false;
  }

  // ── Builder Assignment ─────────────────────────────────────────────

  private findAndAssignBuilder(
    site: ConstructionSite,
    unitManager: UnitManager,
    map: GameMap
  ): boolean {
    const candidates = unitManager.getAliveUnits()
      .filter(
        u => (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
             u.ownerId === site.ownerId &&
             u.isIdle() &&
             u.assignedBuilding === null &&
             u.constructionRole === null &&
             u.carrying === null &&
             u.logisticsTargetItemId === null &&
             u.logisticsTargetBuildingIndex === null
      )
      .sort(
        (a, b) =>
          ((a.x - site.x) ** 2 + (a.y - site.y) ** 2) -
          ((b.x - site.x) ** 2 + (b.y - site.y) ** 2),
      );

    if (candidates.length === 0) return false;

    const allowMountain = this.siteAllowsMountain(site, map);

    for (const candidate of candidates) {
      const start = { x: Math.floor(candidate.x), y: Math.floor(candidate.y) };
      const canClimb = allowMountain || Pathfinder.isMountainTile(map, candidate.x, candidate.y);
      const adjTile = this.findAdjacentTile(site.x, site.y, map, allowMountain, start, canClimb);
      if (!adjTile) continue;

      const dist = Math.hypot(candidate.x - adjTile.x, candidate.y - adjTile.y);
      const path =
        dist <= ARRIVAL_DIST
          ? null
          : Pathfinder.findPath(map, start, adjTile, canClimb);
      if (dist > ARRIVAL_DIST && !path) continue;

      site.builderAdjacentTile = adjTile;
      candidate.constructionRole = 'builder';
      candidate.constructionTargetSite = site.buildingIndex;
      site.builderAssigned = candidate.id;
      if (path) {
        candidate.moveAlong(Pathfinder.trimStart(path, candidate.x, candidate.y));
        candidate.state = UnitState.Moving;
      }
      return true;
    }

    return false;
  }

  // ── Material Delivery ──────────────────────────────────────────────

  private requestMaterialDelivery(
    site: ConstructionSite,
    building: BuildingData,
    economy: Economy,
    unitManager: UnitManager,
  ): void {
    const itemTypeById = new Map<number, number>();
    for (const item of economy.logistics.getItems()) {
      itemTypeById.set(item.id, item.type as number);
    }

    for (const cost of site.requiredMaterials) {
      const disc = cost.resource as number;
      const delivered = site.deliveredMaterials[disc] || 0;
      const needed = cost.amount - delivered;

      if (needed > 0) {
        // Register a construction demand via LogisticsManager
        const dropX = site.dropoffTile ? site.dropoffTile.x : site.x;
        const dropY = site.dropoffTile ? site.dropoffTile.y : site.y;

        economy.logistics.registerDemand(
          site.buildingIndex,
          disc as ResourceType,
          needed,
          dropX,
          dropY,
          false,
          0,
          site.highPriority ? 8 : 6,
          true,
        );

        let carriedCount = 0;
        let enRouteToSite = 0;
        for (const u of unitManager.units) {
          if (u.hp <= 0 || u.ownerId !== site.ownerId || u.assignedBuilding !== null) continue;
          if (u.carrying && (u.carrying.resource as number) === disc) {
            carriedCount += u.carrying.amount;
            if (u.logisticsTargetBuildingIndex === site.buildingIndex) {
              enRouteToSite += u.carrying.amount;
            }
          } else if (
            u.logisticsTargetBuildingIndex === site.buildingIndex &&
            u.logisticsTargetItemId !== null &&
            itemTypeById.get(u.logisticsTargetItemId) === disc
          ) {
            enRouteToSite += 1;
          }
        }

        if (
          delivered + enRouteToSite < cost.amount &&
          typeof economy.dispatchStockpileForDemand === 'function'
        ) {
          economy.dispatchStockpileForDemand(
            disc as ResourceType,
            site.ownerId,
            dropX,
            dropY,
            true,
            !building.constructionDeferredPayment,
            carriedCount,
          );
        }
      }
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────

  private siteAllowsMountain(site: { kind: BuildingType; x: number; y: number }, map: GameMap): boolean {
    return isMineBuilding(site.kind) || Pathfinder.isMountainTile(map, site.x, site.y);
  }

  /**
   * Check if terrain at the building footprint needs leveling.
   * Returns true if elevation changes exceed the threshold.
   */
  private checkTerrainNeedsDigging(x: number, y: number, map: GameMap): boolean {
    // Check a 2x2 footprint for elevation variation
    const elevations: number[] = [];
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tile = map.get(x + dx, y + dy);
        if (tile) {
          elevations.push(tile.elevation || 0);
        }
      }
    }

    if (elevations.length === 0) return false;

    const min = Math.min(...elevations);
    const max = Math.max(...elevations);
    return (max - min) > ELEVATION_THRESHOLD;
  }

  /**
   * Flatten terrain at the building footprint after digging.
   */
  private flattenTerrain(x: number, y: number, map: GameMap): void {
    // Average elevation across the footprint
    let sum = 0;
    let count = 0;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tile = map.get(x + dx, y + dy);
        if (tile) {
          sum += tile.elevation || 0;
          count++;
        }
      }
    }

    const avgElevation = count > 0 ? sum / count : 0;

    // Set all tiles in footprint to average elevation
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tile = map.get(x + dx, y + dy);
        if (tile) {
          tile.elevation = avgElevation;
        }
      }
    }
  }

  /**
   * Collect candidate tiles in rings 1 and 2 around (x, y) strictly rejecting
   * Water/DeepWater/Snow/building blockers, prioritizing flat tiles before mountain tiles.
   */
  private collectAdjacentBuckets(
    x: number,
    y: number,
    map: GameMap,
    allowMountain: boolean,
  ): Array<Array<{ x: number; y: number }>> {
    const ring1Flat: Array<{ x: number; y: number }> = [];
    const ring1Mountain: Array<{ x: number; y: number }> = [];
    const ring2Flat: Array<{ x: number; y: number }> = [];
    const ring2Mountain: Array<{ x: number; y: number }> = [];

    for (let r = 1; r <= 2; r++) {
      const flatBucket = r === 1 ? ring1Flat : ring2Flat;
      const mountainBucket = r === 1 ? ring1Mountain : ring2Mountain;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = x + dx;
          const cy = y + dy;
          if (cx < 0 || cx >= map.width || cy < 0 || cy >= map.height) continue;
          if (Pathfinder.isPassableFor(map, cx, cy, null, false)) {
            flatBucket.push({ x: cx, y: cy });
          } else if (
            allowMountain &&
            Pathfinder.isMountainTile(map, cx, cy) &&
            Pathfinder.isPassableFor(map, cx, cy, null, true)
          ) {
            mountainBucket.push({ x: cx, y: cy });
          }
        }
      }
    }

    return allowMountain
      ? [ring1Flat, ring1Mountain, ring2Flat, ring2Mountain]
      : [ring1Flat, ring2Flat];
  }

  /**
   * Find the nearest free passable tile adjacent to the building for material drop-off.
   */
  private findDropoffTile(
    x: number,
    y: number,
    map: GameMap,
    allowMountain = false,
  ): { x: number; y: number } | null {
    const buckets = this.collectAdjacentBuckets(x, y, map, allowMountain);
    for (const bucket of buckets) {
      if (bucket.length > 0) return bucket[0];
    }

    // Fallback: return the building tile itself
    return { x, y };
  }

  /**
   * Find a free passable adjacent tile for the builder to stand on (optionally reachable from `from`).
   */
  private findAdjacentTile(
    x: number,
    y: number,
    map: GameMap,
    allowMountain = false,
    from?: { x: number; y: number },
    canClimb?: boolean,
  ): { x: number; y: number } | null {
    const buckets = this.collectAdjacentBuckets(x, y, map, allowMountain);
    const climb = canClimb ?? allowMountain;
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      if (!from) return bucket[0];
      const sorted = [...bucket].sort(
        (a, b) =>
          ((a.x - from.x) ** 2 + (a.y - from.y) ** 2) -
          ((b.x - from.x) ** 2 + (b.y - from.y) ** 2),
      );
      for (const c of sorted) {
        if (Math.hypot(c.x - from.x, c.y - from.y) <= ARRIVAL_DIST) {
          return c;
        }
        if (Pathfinder.findPath(map, from, c, climb)) {
          return c;
        }
      }
    }

    return null;
  }

  /**
   * Redirect in-flight carriers heading toward `buildingIndex` so reserved crates
   * and carried materials become immediately available to other sites.
   */
  private releaseInFlightCarriers(
    buildingIndex: number,
    economy: Economy,
    unitManager: UnitManager,
  ): number {
    let released = 0;
    const items = economy.logistics.getItems();
    for (const u of unitManager.units) {
      if (!u.isAlive() || u.logisticsTargetBuildingIndex !== buildingIndex) continue;
      if (u.carrying !== null) {
        const dx = Math.round(u.x);
        const dy = Math.round(u.y);
        if (!economy.logistics.spawnItem(u.carrying.resource, dx, dy)) {
          economy.logistics.spawnItem(u.carrying.resource, dx, dy, true);
        }
        released += u.carrying.amount;
        u.carrying = null;
        u.logisticsTargetBuildingIndex = null;
        u.logisticsTargetItemId = null;
        u.state = UnitState.Idle;
        u.path = null;
      } else if (u.logisticsTargetItemId !== null) {
        const item = items.find((it) => it.id === u.logisticsTargetItemId);
        if (item) {
          item.isReserved = false;
        }
        released += 1;
        u.logisticsTargetItemId = null;
        u.logisticsTargetBuildingIndex = null;
        u.state = UnitState.Idle;
        u.path = null;
      } else {
        u.logisticsTargetBuildingIndex = null;
        u.state = UnitState.Idle;
        u.path = null;
      }
    }
    return released;
  }

  /**
   * Free any units assigned to a construction site (digger/builder).
   */
  private freeAssignedUnits(site: ConstructionSite, unitManager?: UnitManager): void {
    if (unitManager) {
      const ids = new Set<number>();
      if (site.diggerAssigned !== null) ids.add(site.diggerAssigned);
      if (site.builderAssigned !== null) ids.add(site.builderAssigned);
      for (const id of ids) {
        const u = unitManager.getUnit(id);
        if (u && u.isAlive() && u.constructionTargetSite === site.buildingIndex) {
          u.constructionRole = null;
          u.constructionTargetSite = null;
          u.path = null;
          u.state = UnitState.Idle;
        }
      }
      for (const u of unitManager.getAliveUnits()) {
        if (u.constructionTargetSite === site.buildingIndex) {
          u.constructionRole = null;
          u.constructionTargetSite = null;
          u.path = null;
          u.state = UnitState.Idle;
        }
      }
    }
    site.diggerAssigned = null;
    site.builderAssigned = null;
  }

  serialize(): SerializedConstructionSite[] {
    const out: SerializedConstructionSite[] = [];
    for (const s of this.sites.values()) {
      if (s.phase === 'complete') continue;
      out.push({
        buildingIndex: s.buildingIndex,
        kind: s.kind,
        x: s.x,
        y: s.y,
        ownerId: s.ownerId,
        deliveredMaterials: [...s.deliveredMaterials],
        needsDigging: s.needsDigging,
        diggingProgress: s.diggingProgress,
        phase: s.phase,
        highPriority: Boolean(s.highPriority),
        paused: Boolean(s.paused),
      });
    }
    return out;
  }

  deserialize(data: SerializedConstructionSite[] | undefined, map: GameMap): void {
    this.sites.clear();
    if (!Array.isArray(data)) return;
    for (const raw of data) {
      if (!raw || typeof raw.buildingIndex !== 'number' || typeof raw.kind !== 'number') continue;
      const site = this.registerSite(
        raw.buildingIndex,
        raw.kind as BuildingType,
        Math.round(Number(raw.x) || 0),
        Math.round(Number(raw.y) || 0),
        Number(raw.ownerId) || 1,
        map,
      );
      if (Array.isArray(raw.deliveredMaterials)) {
        for (let i = 0; i < Math.min(site.deliveredMaterials.length, raw.deliveredMaterials.length); i++) {
          site.deliveredMaterials[i] = Math.max(0, Math.round(Number(raw.deliveredMaterials[i]) || 0));
        }
      }
      site.needsDigging = Boolean(raw.needsDigging);
      site.diggingProgress = Math.max(0, Math.min(1, Number(raw.diggingProgress) || 0));
      if (raw.phase === 'digging' || raw.phase === 'materials' || raw.phase === 'building') {
        site.phase = raw.phase;
      }
      site.highPriority = Boolean(raw.highPriority);
      site.paused = Boolean(raw.paused);
    }
  }
}

export interface SerializedConstructionSite {
  buildingIndex: number;
  kind: BuildingType;
  x: number;
  y: number;
  ownerId: number;
  deliveredMaterials: number[];
  needsDigging: boolean;
  diggingProgress: number;
  phase: ConstructionPhase;
  highPriority?: boolean;
  paused?: boolean;
}