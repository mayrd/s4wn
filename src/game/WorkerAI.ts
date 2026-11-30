/**
 * S4WN Babylon.js/TypeScript - Worker AI
 *
 * AI logic for settler workers: assignment to buildings, resource gathering.
 * Fully migrated from engine/src/worker_ai.rs
 */

import { Economy, BuildingData, isFoodMine, MINE_FOODS } from './Economy';
import { UnitManager } from './UnitManager';
import { Map as GameMap } from './Map';
import { UnitKind, UnitState } from './types';
import { BuildingType, ResourceType, buildingInputs, requiresSettler } from '../economy/types';
import { Pathfinder } from './Pathfinder';
import { tickWorkerActivity, isFieldJobBuilding, WorkerVisualEvent } from './WorkerActivity';

export class WorkerAI {
  private economy: Economy;
  private unitManager: UnitManager;
  private map: GameMap;
  private visualEvents: WorkerVisualEvent[] = [];
  private tickCount = 0;

  constructor(economy: Economy, unitManager: UnitManager, map: GameMap) {
    this.economy = economy;
    this.unitManager = unitManager;
    this.map = map;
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

      // Case A: Moving to pick up an item
      if (unit.logisticsTargetItemId !== null) {
        const items = this.economy.logistics.getItems();
        const item = items.find(i => i.id === unit.logisticsTargetItemId);
        if (!item) {
          // Item got lost/removed, reset state
          unit.logisticsTargetItemId = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }

        const dist = Math.sqrt((unit.x - item.x) ** 2 + (unit.y - item.y) ** 2);
        if (dist < 1.5) {
          // Pick up item and immediately transition to delivery in Case B below
          this.economy.logistics.removeItem(item.id);
          unit.carrying = { resource: item.type, amount: 1 };
          unit.logisticsTargetItemId = null;
          unit.path = null;
        } else {
          // Continue moving/pathfinding to item
          if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
            const path = Pathfinder.findPath(
              this.map,
              { x: Math.floor(unit.x), y: Math.floor(unit.y) },
              { x: item.x, y: item.y }
            );
            if (path) {
              unit.moveAlong(path);
              unit.state = UnitState.Moving;
            }
          }
        }
      }

      // Case B: Carrying item to a building
      if (unit.carrying && unit.logisticsTargetBuildingIndex !== null) {
        const building = this.economy.getBuilding(unit.logisticsTargetBuildingIndex);
        if (!building) {
          // Building was destroyed, drop/discard the item
          unit.carrying = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }

        const dist = Math.sqrt((unit.x - building.x) ** 2 + (unit.y - building.y) ** 2);
        const arrivalDist =
          building.kind === BuildingType.Castle ||
          building.kind === BuildingType.Fortress ||
          building.kind === BuildingType.DarkFortress
            ? 2.4
            : 1.8;
        if (dist < arrivalDist) {
          // Deliver resource
          const res = unit.carrying.resource;
          building.inputBuffer[res as number] += unit.carrying.amount;
          unit.carrying = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
        } else {
          // Continue moving/pathfinding to building
          if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
            const path = Pathfinder.findPath(
              this.map,
              { x: Math.floor(unit.x), y: Math.floor(unit.y) },
              { x: building.x, y: building.y }
            );
            if (path) {
              unit.moveAlong(path);
              unit.state = UnitState.Moving;
            }
          }
        }
      }
    }

    // 2. Count in-flight deliveries per (buildingIndex, resourceType) so multiple idle carriers
    // never stampede a single 1-Wood Sawmill demand while starving constructions & other workshops.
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

    // 3. Assign idle carriers to unmatched, under-served demands belonging to the SAME owner
    const idleCarriers = this.unitManager.getAliveUnits().filter(
      u => (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
           u.assignedBuilding === null &&
           u.constructionRole === null &&
           u.logisticsTargetItemId === null &&
           u.logisticsTargetBuildingIndex === null &&
           u.carrying === null &&
           u.isIdle()
    );

    if (idleCarriers.length === 0) return;

    for (const carrier of idleCarriers) {
      const match = this.economy.logistics.matchDemand((d) => {
        const b = this.economy.getBuilding(d.buildingIndex);
        if (!b || b.ownerId !== carrier.ownerId) return false;
        const key = `${d.buildingIndex}:${d.type as number}`;
        const alreadyEnRoute = inFlightCounts.get(key) ?? 0;
        return alreadyEnRoute < d.amount;
      });
      if (!match) continue; // No matching demand for this faction

      const { demand, item } = match;
      // Reserve item so another carrier doesn't target it and record in-flight delivery immediately
      item.isReserved = true;
      bumpInFlight(demand.buildingIndex, demand.type as number);

      carrier.logisticsTargetItemId = item.id;
      carrier.logisticsTargetBuildingIndex = demand.buildingIndex;
      carrier.state = UnitState.Moving;

      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(carrier.x), y: Math.floor(carrier.y) },
        { x: item.x, y: item.y }
      );
      if (path) {
        carrier.moveAlong(path);
      }
    }
  }

  private processWorkerTasks(): void {
    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler) continue;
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
        const handled = tickWorkerActivity(
          unit,
          building,
          this.economy,
          this.map,
          this.visualEvents,
          this.tickCount,
        );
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
  }

  private handleDelivery(unit: any, building: BuildingData): void {
    const dist = Math.sqrt((unit.x - building.x) ** 2 + (unit.y - building.y) ** 2);
    if (dist < 1.5) {
      // Deliver resource
      const res = unit.carrying.resource;
      const amount = unit.carrying.amount;
      building.inputBuffer[res as number] += amount;
      unit.carrying = null;
      unit.state = UnitState.Idle;
    } else {
      // Move to building
      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: building.x, y: building.y }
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

      // Check if building has inputs available or is a raw producer
      if (isFoodMine(building.kind)) {
        const hasAnyFood = MINE_FOODS.some(
          f => this.economy.getResource(f) >= 1 || (building.inputBuffer[f as number] ?? 0) >= 1,
        );
        if (!hasAnyFood) continue;
      } else {
        const inputs = buildingInputs(building.kind);
        if (inputs.length > 0) {
          // Check if inputs are available in storage or already in building buffer
          const hasInputs = inputs.every(inp => {
            const disc = inp.resource as number;
            return (
              this.economy.getResourceByDiscriminant(disc) >= inp.amount ||
              (building.inputBuffer[disc] ?? 0) >= inp.amount
            );
          });
          if (!hasInputs) continue;
        }
      }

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
      if (building.constructionProgress >= 1.0 && isFieldJobBuilding(building.kind)) {
        continue;
      }

      // Move settler to building location
      const dist = Math.sqrt(
        (unit.x - building.x) ** 2 + (unit.y - building.y) ** 2
      );

      if (dist > 1.5) {
        const path = Pathfinder.findPath(
          this.map,
          { x: Math.floor(unit.x), y: Math.floor(unit.y) },
          { x: building.x, y: building.y }
        );
        if (path) {
          unit.moveAlong(path);
          unit.state = UnitState.Moving;
        }
      }
    }
  }
}