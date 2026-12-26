/**
 * S4WN Babylon.js/TypeScript - Worker AI
 *
 * AI logic for settler workers: assignment to buildings, resource gathering.
 * Fully migrated from engine/src/worker_ai.rs
 */

import { Economy, BuildingData } from './Economy';
import { UnitManager } from './UnitManager';
import { Map as GameMap } from './Map';
import { UnitKind, UnitState } from './types';
import { BuildingType, ResourceType, buildingInputs, requiresSettler } from '../economy/types';
import { Pathfinder } from './Pathfinder';
import { isMineBuilding } from './BuildCapabilities';
import {
  tickWorkerActivity,
  isWorkerActivityBuilding,
  WorkerVisualEvent,
  BuildingSpriteNation,
} from './WorkerActivity';

export class WorkerAI {
  private economy: Economy;
  private unitManager: UnitManager;
  private map: GameMap;
  private nationResolver: (ownerId: number) => BuildingSpriteNation;
  private visualEvents: WorkerVisualEvent[] = [];
  private tickCount = 0;

  constructor(
    economy: Economy,
    unitManager: UnitManager,
    map: GameMap,
    nationResolver: (ownerId: number) => BuildingSpriteNation = () => 'romans',
  ) {
    this.economy = economy;
    this.unitManager = unitManager;
    this.map = map;
    this.nationResolver = nationResolver;
  }

  /** Drain pending visual events (falling trees, chop chips) for the 3D renderer. */
  drainVisualEvents(): WorkerVisualEvent[] {
    if (this.visualEvents.length === 0) return [];
    const out = this.visualEvents;
    this.visualEvents = [];
    return out;
  }

  tick(): void {
    this.tickCount++;
    // Assign idle settlers to buildings that need them
    this.assignIdleSettlers();

    // Handle gathering, field worker loops, and delivery
    this.processWorkerTasks();

    // Move settlers to their assigned buildings (initial assignment for non-field buildings)
    this.moveSettlersToBuildings();
  }

  logisticsTick(): void {
    // 1. Process active carriers (either moving to pick up an item or moving to deliver it)
    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler && unit.kind !== UnitKind.Worker) continue;
      // Skip units assigned to a building or active construction role (digger/builder)
      if (unit.assignedBuilding !== null || unit.constructionRole !== null) continue;

      // Self-heal frozen free civilians left in a non-Idle state without a path or active job
      if (
        unit.logisticsTargetItemId === null &&
        unit.logisticsTargetBuildingIndex === null &&
        unit.carrying === null &&
        unit.actionCueTimer === 0 &&
        (!unit.path || unit.path.isEmpty()) &&
        unit.state !== UnitState.Idle
      ) {
        unit.path = null;
        unit.state = UnitState.Idle;
      }

      // Case A: Moving to pick up an item
      if (unit.logisticsTargetItemId !== null) {
        const targetB =
          unit.logisticsTargetBuildingIndex !== null
            ? this.economy.getBuilding(unit.logisticsTargetBuildingIndex)
            : undefined;
        if (targetB && targetB.constructionProgress < 1.0 && targetB.constructionPaused) {
          const reservedItem = this.economy.logistics.getItems().find(i => i.id === unit.logisticsTargetItemId);
          if (reservedItem) reservedItem.isReserved = false;
          unit.logisticsTargetItemId = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }
        const items = this.economy.logistics.getItems();
        const item = items.find(i => i.id === unit.logisticsTargetItemId);
        if (!item) {
          // Item got lost/removed, reset state and return carrier to free-settler pool
          unit.logisticsTargetItemId = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }

        const ix = Math.round(item.x);
        const iy = Math.round(item.y);
        const allowMountain =
          Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
          Pathfinder.isMountainTile(this.map, item.x, item.y);
        const dist = Math.hypot(unit.x - item.x, unit.y - item.y);
        // Walk right up beside unblocked ground items before bending down to lift them;
        // keep r=2 fallback when the item sits inside a blocked building tile or impassable edge.
        const pickupDist =
          this.map.isBlockedByBuilding(ix, iy) || !Pathfinder.isPassableFor(this.map, ix, iy, null, allowMountain)
            ? 2.95
            : 0.5;
        if (dist <= pickupDist) {
          // Pick up item and trigger smooth crouch-and-lift choreography before striding away
          this.economy.logistics.removeItem(item.id);
          unit.carrying = { resource: item.type, amount: 1 };
          unit.logisticsTargetItemId = null;
          unit.path = null;
          unit.startActionCue('pick_up', 3, item.type, item.x, item.y);
        } else {
          // Continue moving/pathfinding to item
          if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
            const path = Pathfinder.findPath(
              this.map,
              { x: Math.floor(unit.x), y: Math.floor(unit.y) },
              { x: ix, y: iy },
              allowMountain,
            );
            if (path) {
              unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y));
              unit.state = UnitState.Moving;
            } else {
              // Unreachable item: release reservation and immediately return carrier to Idle pool
              item.isReserved = false;
              unit.logisticsTargetItemId = null;
              unit.logisticsTargetBuildingIndex = null;
              unit.state = UnitState.Idle;
              unit.path = null;
              continue;
            }
          }
        }
      }

      // Case B: Carrying item to a building
      if (unit.carrying && unit.logisticsTargetBuildingIndex !== null) {
        const building = this.economy.getBuilding(unit.logisticsTargetBuildingIndex);
        if (
          !building ||
          building.hp <= 0 ||
          (building.constructionProgress < 1.0 && building.constructionPaused)
        ) {
          // Building destroyed or construction paused: drop carried good unreserved and free carrier
          const dx = Math.round(unit.x);
          const dy = Math.round(unit.y);
          if (!this.economy.logistics.spawnItem(unit.carrying.resource, dx, dy)) {
            this.economy.logistics.spawnItem(unit.carrying.resource, dx, dy, true);
          }
          unit.carrying = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }

        const dist = Math.hypot(unit.x - building.x, unit.y - building.y);
        // Pathfinder snaps blocked building centers up to r=2 (hypot(2,2) = 2.83)
        const arrivalDist =
          building.kind === BuildingType.Castle ||
          building.kind === BuildingType.Fortress ||
          building.kind === BuildingType.DarkFortress
            ? 3.4
            : 2.95;
        if (dist <= arrivalDist) {
          // Deliver resource and play bend-down put-down animation before heading off
          const res = unit.carrying.resource;
          const amount = unit.carrying.amount;
          building.inputBuffer[res as number] += amount;
          if (building.constructionProgress < 1.0 && building.constructionDeferredPayment) {
            this.economy.removeResource(res, amount, building.ownerId);
          }
          unit.carrying = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          unit.startActionCue('put_down', 3, res, building.x, building.y);
        } else {
          // Continue moving/pathfinding to building
          if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
            const allowMountain =
              Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
              isMineBuilding(building.kind) ||
              Pathfinder.isMountainTile(this.map, building.x, building.y);
            const path = Pathfinder.findPath(
              this.map,
              { x: Math.floor(unit.x), y: Math.floor(unit.y) },
              { x: Math.floor(building.x), y: Math.floor(building.y) },
              allowMountain,
            );
            if (path) {
              unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y));
              unit.state = UnitState.Moving;
            } else {
              // Building unreachable: drop item at current tile and free carrier
              this.economy.logistics.spawnItem(
                unit.carrying.resource,
                Math.floor(unit.x),
                Math.floor(unit.y),
              );
              unit.carrying = null;
              unit.logisticsTargetBuildingIndex = null;
              unit.state = UnitState.Idle;
              unit.path = null;
            }
          }
        }
      }
    }

    // 2. Count in-flight deliveries per (buildingIndex, resourceType) so multiple idle carriers
    // never stampede a single demand while starving constructions & other workshops.
    const allItems = this.economy.logistics.getItems();
    const itemTypeById = new Map<number, number>();
    for (const it of allItems) {
      itemTypeById.set(it.id, it.type as number);
    }

    const inFlightCounts = new Map<string, number>();
    const bumpInFlight = (buildingIndex: number, res: number) => {
      const key = `${buildingIndex}:${res}`;
      inFlightCounts.set(key, (inFlightCounts.get(key) ?? 0) + 1);
    };

    for (const u of this.unitManager.getAliveUnits()) {
      if (u.logisticsTargetBuildingIndex === null) continue;
      if (u.carrying) {
        bumpInFlight(u.logisticsTargetBuildingIndex, u.carrying.resource as number);
      } else if (u.logisticsTargetItemId !== null) {
        const res = itemTypeById.get(u.logisticsTargetItemId);
        if (res !== undefined) {
          bumpInFlight(u.logisticsTargetBuildingIndex, res);
        }
      }
    }

    // 3. Assign idle carriers (nearest to each item) to unmatched, under-served demands
    const idleCarriers = this.unitManager.getAliveUnits().filter(
      u => (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
           u.assignedBuilding === null &&
           u.constructionRole === null &&
           u.logisticsTargetItemId === null &&
           u.logisticsTargetBuildingIndex === null &&
           u.carrying === null &&
           u.actionCueTimer === 0 &&
           u.isIdle()
    );

    if (idleCarriers.length === 0) return;

    const owners = Array.from(new Set(idleCarriers.map(c => c.ownerId)));
    for (const ownerId of owners) {
      const pool = idleCarriers.filter(c => c.ownerId === ownerId);
      let safety = pool.length * 2;
      while (pool.length > 0 && safety-- > 0) {
        const match = this.economy.logistics.matchDemand((d) => {
          const b = this.economy.getBuilding(d.buildingIndex);
          if (!b || b.ownerId !== ownerId) return false;
          if (b.constructionProgress < 1.0 && b.constructionPaused) return false;
          const key = `${d.buildingIndex}:${d.type as number}`;
          const alreadyEnRoute = inFlightCounts.get(key) ?? 0;
          return alreadyEnRoute < d.amount;
        }, (item) => {
          // Carriers only fetch crates lying on their own nation's land — never walk
          // across the map to haul wares out of a rival's castle stockpile.
          const tile = this.map.get(Math.floor(item.x), Math.floor(item.y));
          return !tile || tile.territory === ownerId;
        });
        if (!match) break;

        const { demand, item } = match;

        // Pick the closest idle carrier to the item
        let bestIdx = 0;
        let bestDistSq = Infinity;
        for (let i = 0; i < pool.length; i++) {
          const c = pool[i];
          const dSq = (c.x - item.x) ** 2 + (c.y - item.y) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
        const carrier = pool[bestIdx];

        const ix = Math.round(item.x);
        const iy = Math.round(item.y);
        const allowMountain =
          Pathfinder.isMountainTile(this.map, carrier.x, carrier.y) ||
          Pathfinder.isMountainTile(this.map, item.x, item.y);
        const distToItem = Math.sqrt(bestDistSq);
        const pickupDist =
          this.map.isBlockedByBuilding(ix, iy) || !Pathfinder.isPassableFor(this.map, ix, iy, null, allowMountain)
            ? 2.95
            : 0.5;
        const path =
          distToItem <= pickupDist
            ? null
            : Pathfinder.findPath(
                this.map,
                { x: Math.floor(carrier.x), y: Math.floor(carrier.y) },
                { x: ix, y: iy },
                allowMountain,
              );

        if (distToItem > pickupDist && !path) {
          // Item is unreachable from this carrier — skip without locking the item or carrier
          pool.splice(bestIdx, 1);
          continue;
        }

        // Reserve item and dispatch nearest carrier
        pool.splice(bestIdx, 1);
        item.isReserved = true;
        bumpInFlight(demand.buildingIndex, demand.type as number);

        carrier.logisticsTargetItemId = item.id;
        carrier.logisticsTargetBuildingIndex = demand.buildingIndex;
        carrier.state = UnitState.Moving;
        if (path) {
          carrier.moveAlong(Pathfinder.trimStart(path, carrier.x, carrier.y));
        }
      }
    }
  }

  private processWorkerTasks(): void {
    const multiBuildings = new Set<BuildingData>();
    const workingBuildings = new Set<number>();
    const litBuildings = new Set<number>();
    const maxDoorByBuilding = new Map<number, number>();

    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler && unit.kind !== UnitKind.Worker) continue;
      if (unit.assignedBuilding === null) continue;

      const building = this.economy.getBuilding(unit.assignedBuilding);
      if (!building) {
        unit.isInsideBuilding = false;
        unit.workPhase = 'idle';
        unit.workTool = null;
        unit.unassign();
        continue;
      }

      if (building.constructionProgress >= 1.0) {
        const isMulti = building.assignedSettlers.length > 1;
        if (isMulti) {
          multiBuildings.add(building);
          building.workerInside = false;
        }
        const handled = tickWorkerActivity(
          unit,
          building,
          this.economy,
          this.map,
          this.visualEvents,
          this.tickCount,
          this.nationResolver(building.ownerId),
        );
        if (isMulti) {
          if (unit.workPhase === 'working') workingBuildings.add(building.index);
          if (building.workerInside) litBuildings.add(building.index);
          maxDoorByBuilding.set(
            building.index,
            Math.max(maxDoorByBuilding.get(building.index) ?? 0, building.doorOpenProgress ?? 0),
          );
        }
        if (handled) continue;
      }

      if (unit.carrying) {
        // Deliver to building
        this.handleDelivery(unit, building);
      } else if (building.isActive && !building.targetPaused) {
        // Gather for building only while active
        this.handleGathering(unit, building);
      }
    }

    for (const b of multiBuildings) {
      b.activelyProducing = workingBuildings.has(b.index);
      b.workerInside = litBuildings.has(b.index);
      const dp = maxDoorByBuilding.get(b.index) ?? 0;
      b.doorOpenProgress = dp;
      b.doorOpenTimer = dp > 0.01 ? Math.ceil(dp * 4) : 0;
    }
  }

  private handleDelivery(unit: any, building: BuildingData): void {
    const dist = Math.sqrt((unit.x - building.x) ** 2 + (unit.y - building.y) ** 2);
    if (dist < 1.5) {
      // Deliver resource
      const res = unit.carrying.resource;
      const amount = unit.carrying.amount;
      building.inputBuffer[res as number] += amount;
      if (building.constructionProgress < 1.0 && building.constructionDeferredPayment) {
        this.economy.removeResource(res, amount, building.ownerId);
      }
      unit.carrying = null;
      unit.state = UnitState.Idle;
    } else {
      // Move to building
      const allowMountain =
        Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
        isMineBuilding(building.kind) ||
        Pathfinder.isMountainTile(this.map, building.x, building.y);
      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: building.x, y: building.y },
        allowMountain,
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
    }
  }

  private handleGathering(unit: any, building: BuildingData): void {
    const inputs = buildingInputs(building.kind);
    if (inputs.length === 0) return;

    // Find first needed input that isn't full in buffer
    const needed = inputs.find(inp => building.inputBuffer[inp.resource as number] < 10);
    if (!needed) return;

    const resourcePos = this.findNearestResource(needed.resource, unit.x, unit.y);
    if (!resourcePos) return;

    const dist = Math.sqrt((unit.x - resourcePos.x) ** 2 + (unit.y - resourcePos.y) ** 2);
    if (dist < 1.5) {
      // Gather resource
      unit.carrying = { resource: needed.resource, amount: 1 };
      unit.state = UnitState.Idle;
    } else {
      // Move to resource
      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        resourcePos
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
    }
  }

  private findNearestResource(resource: any, startX: number, startY: number): { x: number, y: number } | null {
    let nearest: { x: number, y: number } | null = null;
    let minDist = Infinity;

    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const tile = this.map.get(x, y);
        if (tile && tile.resource === resource) {
          const d = Math.sqrt((x - startX) ** 2 + (y - startY) ** 2);
          if (d < minDist) {
            minDist = d;
            nearest = { x, y };
          }
        }
      }
    }
    return nearest;
  }

  private assignIdleSettlers(): void {
    const idleSettlers = this.unitManager.getAliveUnits().filter(
      u => u.kind === UnitKind.Settler &&
           u.isIdle() &&
           u.assignedBuilding === null &&
           u.constructionRole === null &&
           u.carrying === null &&
           u.logisticsTargetItemId === null &&
           u.logisticsTargetBuildingIndex === null
    );

    if (idleSettlers.length === 0) return;

    // Find buildings belonging to the SAME owner that need settlers
    for (const settler of idleSettlers) {
      const building = this.findBuildingNeedingSettler(settler.ownerId);
      if (building) {
        // Settlers IV rule: assigning a workshop worker consumes 1 generic Tool
        if (settler.ownerId === 1) {
          if (!this.economy.removeResource(ResourceType.Tools, 1)) {
            continue;
          }
        }
        building.assignedSettlers.push(settler.id);
        settler.assignTo(building.index);
      }
    }
  }

  private findBuildingNeedingSettler(ownerId: number): BuildingData | undefined {
    for (const building of this.economy.getCompleteBuildings()) {
      if (building.ownerId !== ownerId) continue;
      if (!building.isActive) continue;
      if (!requiresSettler(building.kind)) continue;
      if (building.assignedSettlers.length >= building.maxSettlers) continue;
      if (building.destructionTimer !== null) continue;

      // For Player 1, skip if no Tool is available to equip the worker
      if (ownerId === 1 && this.economy.getResource(ResourceType.Tools) < 1) {
        return undefined;
      }

      // Authentic Settlers IV rule: completed workshops staff immediately once a Tool
      // is available, then wait inside for carriers to deliver input materials.
      return building;
    }
    return undefined;
  }

  private moveSettlersToBuildings(): void {
    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler) continue;
      if (unit.assignedBuilding === null) continue;
      if (unit.state === UnitState.Moving) continue;

      const building = this.economy.getBuilding(unit.assignedBuilding);
      if (!building) {
        unit.unassign();
        continue;
      }
      if (building.constructionProgress >= 1.0 && isWorkerActivityBuilding(building.kind)) {
        continue;
      }

      // Move settler to building location
      const dist = Math.sqrt(
        (unit.x - building.x) ** 2 + (unit.y - building.y) ** 2
      );

      if (dist > 1.5) {
        const allowMountain =
          Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
          isMineBuilding(building.kind) ||
          Pathfinder.isMountainTile(this.map, building.x, building.y);
        const path = Pathfinder.findPath(
          this.map,
          { x: Math.floor(unit.x), y: Math.floor(unit.y) },
          { x: building.x, y: building.y },
          allowMountain,
        );
        if (path) {
          unit.moveAlong(path);
          unit.state = UnitState.Moving;
        }
      }
    }
  }
}