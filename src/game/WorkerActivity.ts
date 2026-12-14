/**
 * S4WN — Settlers-IV Worker & Workshop Activity Loop (Pure Simulation, Pixi/DOM-Free)
 *
 * Drives authentic door-to-workstation and field-harvest worker choreography:
 *   Workshops (Sawmill, Toolsmith, Weaponsmith, Smelter, Bakery, Butcher, Mill, Mines, etc.):
 *     1. Rest indoors with door closed (`inside`).
 *     2. Open door from inside (`opening_door_out`) -> step out through doorway (`exiting_door`) -> close door.
 *     3. Walk to courtyard input stack and pick up required input (`fetching_input`).
 *     4. Walk to outdoor workstation (Sawmill saw, Forge anvil, Bakery oven, Smelter furnace) OR carry input back inside (`walking_to_station`).
 *     5. Perform active production with matching tool (`working`, `activelyProducing = true`).
 *     6. Carry finished output to front stockpile (`carrying_output`) and place down (`depositing`, `'produce'` event).
 *     7. Walk to front door (`walking_to_door`), open door, walk inside (`entering_door`), and close door from inside (`closing_door_in`).
 *
 *   Outdoor Gatherers (Woodcutter, Stonecutter, Forester, Farm, Fisherman, Waterworks):
 *     1. Rest indoors -> open door -> step out -> close door.
 *     2. Walk to nearest reachable harvestable resource tile (so longer walks take longer total production time).
 *     3. Chop tree / quarry stone / reap grain / cast line (`working`).
 *     4. Carry harvested resource all the way back to front stockpile (`returning` -> `depositing`).
 *     5. Walk back through open door and close it from inside (`closing_door_in`).
 */

import { Economy, BuildingData, MINE_FOODS, isFoodMine, getMineFavoriteFood } from './Economy';
import { Unit } from './Unit';
import { Map as GameMap } from './Map';
import { Terrain, UnitState } from './types';
import { BuildingType, ResourceType, buildingOutputs, productionInterval, requiresSettler } from '../economy/types';
import { Pathfinder } from './Pathfinder';

export interface WorkerVisualEvent {
  type: 'tree_fall' | 'tree_plant' | 'work_chips' | 'produce';
  x: number;
  y: number;
  kind?: 'wood' | 'stone' | 'grain';
}

export interface BuildingWorkLayout {
  doorThreshold: { dx: number; dy: number };
  doorFront: { dx: number; dy: number };
  doorPx: { x: number; y: number; side: 'left' | 'right' };
  inputPile: { dx: number; dy: number };
  station: { dx: number; dy: number; aimDx: number; aimDy: number } | null;
  tool: 'axe' | 'pickaxe' | 'scythe' | 'rod' | 'hammer' | 'saw';
  chipKind: 'wood' | 'stone' | 'grain';
  workTicks: number;
  restTicks: number;
}

interface FieldJobSpec {
  tool: 'axe' | 'pickaxe' | 'scythe' | 'rod';
  resource: ResourceType | null;
  targetTerrain: Terrain;
  chipKind: 'wood' | 'stone' | 'grain';
  searchRadius: number;
  insideTicks: number;
  workTicks: number;
  plantsTree?: boolean;
}

const DOOR_ANIM_TICKS = 3;
const DEPOSIT_PAUSE_TICKS = 4;
const LOCAL_WALK_STEP = 0.11;

const FIELD_JOBS: Partial<Record<BuildingType, FieldJobSpec>> = {
  [BuildingType.Woodcutter]: {
    tool: 'axe',
    resource: ResourceType.Wood,
    targetTerrain: Terrain.Forest,
    chipKind: 'wood',
    searchRadius: 12,
    insideTicks: 8,
    workTicks: 22,
  },
  [BuildingType.Forester]: {
    tool: 'axe',
    resource: null,
    targetTerrain: Terrain.Grass,
    chipKind: 'wood',
    searchRadius: 10,
    insideTicks: 10,
    workTicks: 18,
    plantsTree: true,
  },
  [BuildingType.Stonecutter]: {
    tool: 'pickaxe',
    resource: ResourceType.Stone,
    targetTerrain: Terrain.Mountain,
    chipKind: 'stone',
    searchRadius: 12,
    insideTicks: 8,
    workTicks: 22,
  },
  [BuildingType.Farm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 8,
    workTicks: 18,
  },
  [BuildingType.TrojanFarm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 8,
    workTicks: 18,
  },
  [BuildingType.Vineyard]: {
    tool: 'scythe',
    resource: ResourceType.Wine,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 8,
    workTicks: 18,
  },
  [BuildingType.AgaveFarm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 8,
    workTicks: 18,
  },
  [BuildingType.MushroomFarm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 8,
    workTicks: 18,
  },
  [BuildingType.Fisherman]: {
    tool: 'rod',
    resource: ResourceType.Fish,
    targetTerrain: Terrain.Water,
    chipKind: 'grain',
    searchRadius: 10,
    insideTicks: 8,
    workTicks: 22,
  },
  [BuildingType.Waterworks]: {
    tool: 'rod',
    resource: ResourceType.Water,
    targetTerrain: Terrain.Water,
    chipKind: 'grain',
    searchRadius: 10,
    insideTicks: 8,
    workTicks: 18,
  },
};

export function isFieldJobBuilding(kind: BuildingType): boolean {
  return FIELD_JOBS[kind] !== undefined;
}

export function isWorkerActivityBuilding(kind: BuildingType): boolean {
  if (isFieldJobBuilding(kind)) return true;
  return requiresSettler(kind) && productionInterval(kind) > 0 && buildingOutputs(kind).length > 0;
}

/** Resolve sprite-aligned doorway, courtyard input stack, and workstation offsets per building type. */
export function getBuildingWorkLayout(kind: BuildingType): BuildingWorkLayout {
  switch (kind) {
    case BuildingType.Sawmill:
      return {
        doorThreshold: { dx: -0.34, dy: 0.44 },
        doorFront: { dx: -0.10, dy: 0.86 },
        doorPx: { x: -31, y: -4, side: 'left' },
        inputPile: { dx: -0.04, dy: 1.06 },
        station: { dx: 0.72, dy: -0.14, aimDx: 0.96, aimDy: -0.40 },
        tool: 'saw',
        chipKind: 'wood',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.Toolsmith:
      return {
        doorThreshold: { dx: 0.44, dy: -0.24 },
        doorFront: { dx: 0.78, dy: 0.04 },
        doorPx: { x: 24, y: -5, side: 'right' },
        inputPile: { dx: -0.18, dy: 0.96 },
        station: { dx: 0.34, dy: 0.48, aimDx: 0.15, aimDy: 0.15 },
        tool: 'hammer',
        chipKind: 'stone',
        workTicks: 18,
        restTicks: 8,
      };
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return {
        doorThreshold: { dx: -0.24, dy: 0.42 },
        doorFront: { dx: -0.08, dy: 0.82 },
        doorPx: { x: -21, y: -5, side: 'left' },
        inputPile: { dx: -0.18, dy: 1.04 },
        station: { dx: 0.48, dy: 0.34, aimDx: 0.35, aimDy: -0.05 },
        tool: 'hammer',
        chipKind: 'stone',
        workTicks: 18,
        restTicks: 8,
      };
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return {
        doorThreshold: { dx: -0.10, dy: 0.32 },
        doorFront: { dx: 0.04, dy: 0.74 },
        doorPx: { x: -12, y: -6, side: 'left' },
        inputPile: { dx: -0.14, dy: 1.04 },
        station: { dx: 0.38, dy: 0.36, aimDx: 0.20, aimDy: -0.05 },
        tool: 'hammer',
        chipKind: 'stone',
        workTicks: 18,
        restTicks: 8,
      };
    case BuildingType.Bakery:
      return {
        doorThreshold: { dx: -0.10, dy: 0.32 },
        doorFront: { dx: 0.02, dy: 0.76 },
        doorPx: { x: -12, y: -6, side: 'left' },
        inputPile: { dx: -0.16, dy: 1.04 },
        station: { dx: 0.56, dy: 0.24, aimDx: 0.70, aimDy: -0.08 },
        tool: 'hammer',
        chipKind: 'grain',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return {
        doorThreshold: { dx: -0.08, dy: 0.30 },
        doorFront: { dx: 0.02, dy: 0.74 },
        doorPx: { x: -10, y: -8, side: 'left' },
        inputPile: { dx: -0.18, dy: 1.02 },
        station: { dx: 0.08, dy: 0.72, aimDx: -0.15, aimDy: 0.35 },
        tool: 'axe',
        chipKind: 'wood',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.Woodcutter:
    case BuildingType.Forester:
      return {
        doorThreshold: { dx: -0.22, dy: 0.36 },
        doorFront: { dx: -0.12, dy: 0.80 },
        doorPx: { x: -19, y: -4, side: 'left' },
        inputPile: { dx: -0.16, dy: 1.02 },
        station: null,
        tool: 'axe',
        chipKind: 'wood',
        workTicks: FIELD_JOBS[kind]?.workTicks ?? 22,
        restTicks: FIELD_JOBS[kind]?.insideTicks ?? 8,
      };
    case BuildingType.Stonecutter:
      return {
        doorThreshold: { dx: -0.10, dy: 0.32 },
        doorFront: { dx: 0.02, dy: 0.76 },
        doorPx: { x: -12, y: -7, side: 'left' },
        inputPile: { dx: -0.16, dy: 1.02 },
        station: null,
        tool: 'pickaxe',
        chipKind: 'stone',
        workTicks: FIELD_JOBS[kind]?.workTicks ?? 22,
        restTicks: FIELD_JOBS[kind]?.insideTicks ?? 8,
      };
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.Vineyard:
    case BuildingType.AgaveFarm:
    case BuildingType.MushroomFarm:
      return {
        doorThreshold: { dx: 0.02, dy: 0.32 },
        doorFront: { dx: 0.14, dy: 0.76 },
        doorPx: { x: -2, y: -7, side: 'left' },
        inputPile: { dx: -0.16, dy: 1.02 },
        station: null,
        tool: 'scythe',
        chipKind: 'grain',
        workTicks: FIELD_JOBS[kind]?.workTicks ?? 18,
        restTicks: FIELD_JOBS[kind]?.insideTicks ?? 8,
      };
    case BuildingType.Fisherman:
    case BuildingType.Waterworks:
      return {
        doorThreshold: { dx: -0.10, dy: 0.34 },
        doorFront: { dx: 0.04, dy: 0.78 },
        doorPx: { x: -10, y: -5, side: 'left' },
        inputPile: { dx: -0.16, dy: 1.02 },
        station: null,
        tool: 'rod',
        chipKind: 'grain',
        workTicks: FIELD_JOBS[kind]?.workTicks ?? 22,
        restTicks: FIELD_JOBS[kind]?.insideTicks ?? 8,
      };
    default: {
      const mine = isFoodMine(kind);
      return {
        doorThreshold: { dx: -0.10, dy: 0.34 },
        doorFront: { dx: 0.04, dy: 0.76 },
        doorPx: { x: -12, y: -4, side: 'left' },
        inputPile: { dx: -0.16, dy: 1.02 },
        station: null,
        tool: mine ? 'pickaxe' : 'hammer',
        chipKind: mine ? 'stone' : 'grain',
        workTicks: 18,
        restTicks: 8,
      };
    }
  }
}

interface FieldWorkCandidate {
  standX: number;
  standY: number;
  aimX: number;
  aimY: number;
  dist: number;
}

function collectFieldWorkCandidates(
  map: GameMap,
  originX: number,
  originY: number,
  targetTerrain: Terrain,
  radius: number,
): FieldWorkCandidate[] {
  const candidates: FieldWorkCandidate[] = [];
  const minX = Math.max(1, Math.floor(originX) - radius);
  const maxX = Math.min(map.width - 2, Math.floor(originX) + radius);
  const minY = Math.max(1, Math.floor(originY) - radius);
  const maxY = Math.min(map.height - 2, Math.floor(originY) + radius);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dist = Math.hypot(x - originX, y - originY);
      if (dist < 1.1 || dist > radius) continue;
      const tile = map.get(x, y);
      if (!tile) continue;

      if (targetTerrain === Terrain.Water || targetTerrain === Terrain.Mountain) {
        if (!Pathfinder.isPassable(map, x, y)) continue;
        const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dx, dy] of dirs) {
          if (map.get(x + dx, y + dy)?.terrain === targetTerrain) {
            candidates.push({ standX: x, standY: y, aimX: x + dx, aimY: y + dy, dist });
            break;
          }
        }
      } else {
        if (tile.terrain === targetTerrain && Pathfinder.isPassable(map, x, y)) {
          candidates.push({ standX: x, standY: y, aimX: x, aimY: y, dist });
        }
      }
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  return candidates;
}

/** Find the nearest passable tile matching the target terrain (or adjacent to it for Water/Mountain). */
export function findFieldWorkTile(
  map: GameMap,
  originX: number,
  originY: number,
  targetTerrain: Terrain,
  radius: number,
  _seed: number,
): { x: number; y: number } | null {
  const candidates = collectFieldWorkCandidates(map, originX, originY, targetTerrain, radius);
  if (candidates.length === 0) return null;
  return { x: candidates[0].standX, y: candidates[0].standY };
}

function findNearestFieldWorkSite(
  map: GameMap,
  originX: number,
  originY: number,
  startX: number,
  startY: number,
  targetTerrain: Terrain,
  radius: number,
  avoidX: number | null,
  avoidY: number | null,
): FieldWorkCandidate | null {
  const candidates = collectFieldWorkCandidates(map, originX, originY, targetTerrain, radius);
  if (candidates.length === 0) return null;

  let firstReachable: FieldWorkCandidate | null = null;
  const maxChecks = Math.min(18, candidates.length);
  for (let i = 0; i < maxChecks; i++) {
    const c = candidates[i];
    const path = Pathfinder.findPath(map, { x: startX, y: startY }, { x: c.standX, y: c.standY });
    if (!path) continue;
    if (!firstReachable) {
      firstReachable = c;
      if (avoidX === null || avoidY === null || c.standX !== avoidX || c.standY !== avoidY) {
        return c;
      }
    } else if (c.dist <= firstReachable.dist + 1.25 && (c.standX !== avoidX || c.standY !== avoidY)) {
      return c;
    } else {
      return firstReachable;
    }
  }
  return firstReachable;
}

/**
 * Pick an integer passable doorway drop tile in front of (or adjacent to) a building
 * so output crates stay separated from the front doorway/input pile and are always
 * reachable by carriers — even when a Stonecutter is placed right next to Mountain/Water.
 */
export function resolveDoorwayDropTile(
  map: GameMap,
  buildingX: number,
  buildingY: number,
): { x: number; y: number } {
  const bx = Math.floor(buildingX);
  const by = Math.floor(buildingY);
  const offsets: Array<[number, number]> = [
    // Front-right courtyard output spot first (visually separated from left door/input stack)
    [1, 1],
    [0, 1],
    [1, 0],
    [1, 2],
    [0, 2],
    [-1, 2],
    [2, 1],
    // Radius 1 ring
    [-1, 0],
    [0, -1],
    [-1, 1],
    [1, -1],
    [-1, -1],
    // Radius 2 ring (clears 3x3 building footprints)
    [2, 0],
    [-2, 0],
    [0, -2],
    [-2, 1],
    [2, -1],
    [-2, -1],
    [1, -2],
    [-1, -2],
  ];
  for (const [dx, dy] of offsets) {
    const nx = bx + dx;
    const ny = by + dy;
    if (Pathfinder.isPassable(map, nx, ny)) {
      return { x: nx, y: ny };
    }
  }
  return { x: bx, y: by };
}

function stepTowardLocal(unit: Unit, targetX: number, targetY: number, step = LOCAL_WALK_STEP): boolean {
  unit.path = null;
  const dx = targetX - unit.x;
  const dy = targetY - unit.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= step + 0.01) {
    unit.x = targetX;
    unit.y = targetY;
    return true;
  }
  unit.x += (dx / dist) * step;
  unit.y += (dy / dist) * step;
  unit.state = UnitState.Moving;
  return false;
}

function setDoorOpenProgress(building: BuildingData, progress: number): void {
  const clamped = Math.max(0, Math.min(1, progress));
  building.doorOpenProgress = clamped;
  building.doorOpenTimer = clamped > 0.01 ? Math.ceil(clamped * 4) : 0;
}

function findPassableStartNear(map: GameMap, fx: number, fy: number, buildingX: number, buildingY: number): { x: number; y: number } {
  const rx = Math.round(fx);
  const ry = Math.round(fy);
  if (Pathfinder.isPassable(map, rx, ry)) {
    return { x: rx, y: ry };
  }
  return resolveDoorwayDropTile(map, buildingX, buildingY);
}

interface WorkshopPlan {
  inputs: Array<{ resource: ResourceType; amount: number }>;
  outputs: Array<{ resource: ResourceType; amount: number }>;
  primaryInput: ResourceType | null;
}

function inspectWorkshopInputs(building: BuildingData, economy: Economy): WorkshopPlan | null {
  const outputs = economy.getBuildingOutputs(building.kind);
  if (outputs.length === 0) return null;

  if (isFoodMine(building.kind)) {
    const fav = getMineFavoriteFood(building.kind);
    let chosenFood: ResourceType | null = null;
    let favoriteBonus = false;
    if ((building.inputBuffer[fav as number] ?? 0) >= 1) {
      chosenFood = fav;
      favoriteBonus = true;
    } else {
      const alt = MINE_FOODS.find((f) => (building.inputBuffer[f as number] ?? 0) >= 1);
      if (alt !== undefined) {
        chosenFood = alt;
      }
    }
    if (chosenFood === null) return null;
    return {
      inputs: [{ resource: chosenFood, amount: 1 }],
      outputs: outputs.map((o) => ({ resource: o.resource, amount: o.amount + (favoriteBonus ? 1 : 0) })),
      primaryInput: chosenFood,
    };
  }

  const reqInputs = economy.getBuildingInputs(building.kind);
  const hasAll = reqInputs.every((inp) => (building.inputBuffer[inp.resource as number] ?? 0) >= inp.amount);
  if (!hasAll) return null;
  return {
    inputs: reqInputs.map((i) => ({ resource: i.resource, amount: i.amount })),
    outputs: outputs.map((o) => ({ resource: o.resource, amount: o.amount })),
    primaryInput: reqInputs.length > 0 ? reqInputs[0].resource : null,
  };
}

function consumeWorkshopPlan(building: BuildingData, economy: Economy, plan: WorkshopPlan): void {
  for (const inp of plan.inputs) {
    const disc = inp.resource as number;
    building.inputBuffer[disc] = Math.max(0, (building.inputBuffer[disc] ?? 0) - inp.amount);
    if (building.ownerId === 1) {
      economy.resources[disc] = Math.max(0, (economy.resources[disc] ?? 0) - inp.amount);
    }
  }
}

function refundWorkshopInputs(unit: Unit, building: BuildingData, economy: Economy): void {
  if (!unit.pendingWorkshopInputs) return;
  for (const inp of unit.pendingWorkshopInputs) {
    const disc = inp.resource as number;
    building.inputBuffer[disc] = (building.inputBuffer[disc] ?? 0) + inp.amount;
    if (building.ownerId === 1) {
      economy.addResource(inp.resource, inp.amount);
    }
  }
  unit.pendingWorkshopInputs = null;
  unit.pendingWorkshopOutputs = null;
}

function depositProductionLoot(
  unit: Unit,
  building: BuildingData,
  economy: Economy,
  map: GameMap,
  events: WorkerVisualEvent[],
): boolean {
  const drop = resolveDoorwayDropTile(map, building.x, building.y);
  let deposited = false;

  if (unit.pendingWorkshopOutputs && unit.pendingWorkshopOutputs.length > 0) {
    for (const out of unit.pendingWorkshopOutputs) {
      const disc = out.resource as number;
      building.outputBuffer[disc] += out.amount;
      while (building.outputBuffer[disc] > 0) {
        const transferred = economy.addResource(out.resource, 1);
        if (transferred > 0) {
          building.outputBuffer[disc]--;
          economy.logistics.spawnItem(out.resource, drop.x, drop.y);
          deposited = true;
        } else {
          break;
        }
      }
    }
    unit.pendingWorkshopOutputs = null;
    unit.pendingWorkshopInputs = null;
    unit.carrying = null;
  } else if (unit.carrying) {
    const res = unit.carrying.resource;
    economy.addResource(res, unit.carrying.amount);
    economy.logistics.spawnItem(res, drop.x, drop.y);
    unit.carrying = null;
    deposited = true;
  }

  building.productionCounter = 0;
  building.productionProgress = 0;
  building.activelyProducing = false;

  if (deposited) {
    events.push({ type: 'produce', x: drop.x, y: drop.y });
  }
  return deposited;
}

/**
 * Advance one simulation tick of the Settlers-IV worker & workshop activity loop.
 * Returns true when this worker is fully driven by `WorkerActivity`.
 */
export function tickWorkerActivity(
  unit: Unit,
  building: BuildingData,
  economy: Economy,
  map: GameMap,
  events: WorkerVisualEvent[],
  _tickCounter: number,
): boolean {
  const job = FIELD_JOBS[building.kind];
  const isWorkshop = !job && economy.getRequiresSettler(building.kind) && economy.getBuildingOutputs(building.kind).length > 0;
  const isPaused = !building.isActive || Boolean(building.targetPaused);

  // Non-producing staffed buildings (Residence, StorageYard, Healer, Marketplace, etc.)
  if (!job && !isWorkshop) {
    building.workerDriven = false;
    building.activelyProducing = false;
    setDoorOpenProgress(building, 0);
    const dist = Math.hypot(unit.x - building.x, unit.y - building.y);
    if (dist <= 1.85) {
      unit.isInsideBuilding = true;
      unit.workPhase = 'inside';
      unit.workTool = null;
      unit.state = UnitState.Idle;
      building.workerInside = !isPaused;
      return true;
    }
    unit.isInsideBuilding = false;
    building.workerInside = false;
    return false;
  }

  building.workerDriven = true;
  building.productionCounter = 0;

  const layout = getBuildingWorkLayout(building.kind);
  const slotIdx = Math.max(0, building.assignedSettlers.indexOf(unit.id));
  const slotOffX = slotIdx * 0.14;
  const slotOffY = slotIdx * 0.10;
  const doorThresholdX = building.x + layout.doorThreshold.dx;
  const doorThresholdY = building.y + layout.doorThreshold.dy;
  const doorFrontX = building.x + layout.doorFront.dx;
  const doorFrontY = building.y + layout.doorFront.dy;
  const inputX = building.x + layout.inputPile.dx + slotOffX;
  const inputY = building.y + layout.inputPile.dy + slotOffY;
  const dropTile = resolveDoorwayDropTile(map, building.x, building.y);

  const outputs = economy.getBuildingOutputs(building.kind);
  const outputPileFull =
    outputs.length > 0 &&
    economy.logistics.getStackCountNear(building.x, building.y, 2.5) >= Economy.BUILDING_OUTPUT_LIMIT;

  const enterWorkshopStationOrIndoor = (): void => {
    if (layout.station !== null) {
      unit.workshopIndoorWork = false;
      unit.workPhase = 'walking_to_station';
      unit.workTargetX = building.x + layout.station.aimDx;
      unit.workTargetY = building.y + layout.station.aimDy;
    } else {
      unit.workshopIndoorWork = true;
      unit.workPhase = 'walking_to_station';
      unit.workTimer = DOOR_ANIM_TICKS;
      unit.workTargetX = doorFrontX;
      unit.workTargetY = doorFrontY;
    }
  };

  // ── Phase: Initial Arrival ('idle') ──────────────────────────────────────────
  if (unit.workPhase === 'idle') {
    if (building.assignedSettlers.length <= 1) {
      setDoorOpenProgress(building, 0);
      building.activelyProducing = false;
    }
    const dist = Math.hypot(unit.x - doorFrontX, unit.y - doorFrontY);
    if (dist <= 1.8) {
      unit.path = null;
      unit.carrying = null;
      unit.workTool = null;
      unit.workPhase = 'walking_to_door';
      unit.workTimer = DOOR_ANIM_TICKS;
    } else if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const startNode = findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        startNode,
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
    }
    return true;
  }

  // ── Phase: Resting Inside ('inside') ─────────────────────────────────────────
  if (unit.workPhase === 'inside') {
    unit.isInsideBuilding = true;
    unit.workTool = null;
    unit.carrying = null;
    unit.workshopIndoorWork = false;
    unit.state = UnitState.Idle;
    if (building.assignedSettlers.length <= 1) {
      building.activelyProducing = false;
      building.productionProgress = 0;
      setDoorOpenProgress(building, 0);
    }

    if (job) {
      if (isPaused || outputPileFull) {
        building.workerInside = false;
        return true;
      }
      building.workerInside = true;
      if (unit.workTimer > 0) {
        unit.workTimer--;
        return true;
      }
      const startTile = findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const site = findNearestFieldWorkSite(
        map,
        building.workCenterX ?? building.x,
        building.workCenterY ?? building.y,
        startTile.x,
        startTile.y,
        job.targetTerrain,
        job.searchRadius,
        unit.lastHarvestX,
        unit.lastHarvestY,
      );
      if (!site) {
        unit.workTimer = 12;
        return true;
      }
      unit.workStandX = site.standX;
      unit.workStandY = site.standY;
      unit.workTargetX = site.aimX;
      unit.workTargetY = site.aimY;
      building.workerInside = false;
      unit.workPhase = 'opening_door_out';
      unit.workTimer = DOOR_ANIM_TICKS;
      return true;
    }

    // Workshop readiness check
    const plan = inspectWorkshopInputs(building, economy);
    if (isPaused || outputPileFull || !plan) {
      building.workerInside = false;
      return true;
    }
    building.workerInside = true;
    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }
    building.workerInside = false;
    unit.workPhase = 'opening_door_out';
    unit.workTimer = DOOR_ANIM_TICKS;
    return true;
  }

  // ── Phase: Opening Door From Inside ('opening_door_out') ─────────────────────
  if (unit.workPhase === 'opening_door_out') {
    unit.isInsideBuilding = true;
    building.workerInside = false;
    unit.state = UnitState.Idle;

    if (isPaused && !unit.pendingWorkshopOutputs) {
      unit.workPhase = 'closing_door_in';
      unit.workTimer = Math.max(0, DOOR_ANIM_TICKS - unit.workTimer);
      return true;
    }

    if (unit.workTimer > 0) {
      unit.workTimer--;
      const p = (DOOR_ANIM_TICKS - unit.workTimer) / DOOR_ANIM_TICKS;
      setDoorOpenProgress(building, p);
      if (unit.workTimer > 0) return true;
    }

    // Step through doorway onto threshold holding tool or finished indoor output
    setDoorOpenProgress(building, 1);
    unit.isInsideBuilding = false;
    unit.x = doorThresholdX;
    unit.y = doorThresholdY;
    if (job) {
      unit.workTool = job.tool;
    } else if (unit.pendingWorkshopOutputs && unit.pendingWorkshopOutputs.length > 0) {
      unit.carrying = { resource: unit.pendingWorkshopOutputs[0].resource, amount: 1 };
    }
    unit.workPhase = 'exiting_door';
    return true;
  }

  // ── Phase: Stepping Out Through Open Doorway ('exiting_door') ────────────────
  if (unit.workPhase === 'exiting_door') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    setDoorOpenProgress(building, 1);

    const arrived = stepTowardLocal(unit, doorFrontX, doorFrontY);
    if (!arrived) return true;

    // Close door behind worker once clear outside
    setDoorOpenProgress(building, 0);

    if (job) {
      unit.workTool = job.tool;
      const sx = unit.workStandX ?? building.x;
      const sy = unit.workStandY ?? building.y;
      const startTile = findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const path = Pathfinder.findPath(map, startTile, { x: sx, y: sy });
      unit.workPhase = 'walking_to_site';
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      } else {
        // Target blocked before stepping out -> walk back in cleanly
        unit.workTool = null;
        unit.workPhase = 'walking_to_door';
        unit.workTimer = DOOR_ANIM_TICKS;
      }
      return true;
    }

    // Workshop branching: carrying indoor output out front, OR fetching outside inputs
    if (unit.pendingWorkshopOutputs && unit.pendingWorkshopOutputs.length > 0) {
      unit.workPhase = 'carrying_output';
      return true;
    }

    const reqInputs = economy.getBuildingInputs(building.kind);
    if (reqInputs.length > 0 || isFoodMine(building.kind)) {
      unit.workPhase = 'fetching_input';
      unit.workTimer = 2;
    } else {
      const plan = inspectWorkshopInputs(building, economy);
      unit.pendingWorkshopInputs = [];
      unit.pendingWorkshopOutputs = plan ? plan.outputs : outputs.map((o) => ({ ...o }));
      enterWorkshopStationOrIndoor();
    }
    return true;
  }

  // ── Phase: Workshop Worker Picks Up Input Outside ('fetching_input') ─────────
  if (unit.workPhase === 'fetching_input') {
    unit.isInsideBuilding = false;
    building.workerInside = false;

    if (isPaused) {
      unit.workPhase = 'walking_to_door';
      unit.workTimer = DOOR_ANIM_TICKS;
      return true;
    }

    const arrived = stepTowardLocal(unit, inputX, inputY);
    if (!arrived) return true;

    unit.state = UnitState.Idle;
    unit.workTargetX = inputX;
    unit.workTargetY = inputY;
    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    const plan = inspectWorkshopInputs(building, economy);
    if (!plan) {
      unit.workPhase = 'walking_to_door';
      unit.workTimer = DOOR_ANIM_TICKS;
      return true;
    }

    consumeWorkshopPlan(building, economy, plan);
    unit.pendingWorkshopInputs = plan.inputs;
    unit.pendingWorkshopOutputs = plan.outputs;
    if (plan.primaryInput !== null) {
      unit.carrying = { resource: plan.primaryInput, amount: 1 };
    }
    enterWorkshopStationOrIndoor();
    return true;
  }

  // ── Phase: Workshop Worker Walks To Station Or Back Inside ('walking_to_station') ──
  if (unit.workPhase === 'walking_to_station') {
    unit.isInsideBuilding = false;
    building.workerInside = false;

    if (isPaused) {
      refundWorkshopInputs(unit, building, economy);
      unit.carrying = null;
      unit.workshopIndoorWork = false;
      unit.workPhase = 'walking_to_door';
      unit.workTimer = DOOR_ANIM_TICKS;
      return true;
    }

    if (layout.station !== null && !unit.workshopIndoorWork) {
      const stX = building.x + layout.station.dx + slotOffX;
      const stY = building.y + layout.station.dy + slotOffY;
      const arrived = stepTowardLocal(unit, stX, stY);
      if (!arrived) return true;

      // Place input onto workstation and start working visibly with tool!
      unit.carrying = null;
      unit.workTool = layout.tool;
      unit.workTargetX = building.x + layout.station.aimDx;
      unit.workTargetY = building.y + layout.station.aimDy;
      unit.targetX = unit.workTargetX;
      unit.targetY = unit.workTargetY;
      unit.workPhase = 'working';
      unit.workTimer = layout.workTicks;
      unit.state = UnitState.Working;
      building.activelyProducing = true;
      return true;
    }

    // Enclosed indoor workshop (Mill / Mine): bring input back in through the open door
    const atFront = Math.hypot(unit.x - doorFrontX, unit.y - doorFrontY) <= 0.14;
    if (unit.workTimer === DOOR_ANIM_TICKS && !atFront) {
      stepTowardLocal(unit, doorFrontX, doorFrontY);
      return true;
    }

    if (unit.workTimer > 0) {
      unit.state = UnitState.Idle;
      unit.workTimer--;
      setDoorOpenProgress(building, (DOOR_ANIM_TICKS - unit.workTimer) / DOOR_ANIM_TICKS);
      if (unit.workTimer > 0) return true;
    }
    setDoorOpenProgress(building, 1);

    setDoorOpenProgress(building, 1);
    const insideDoor = stepTowardLocal(unit, doorThresholdX, doorThresholdY);
    if (!insideDoor) return true;

    // Enter building and close door while processing inside
    setDoorOpenProgress(building, 0);
    unit.isInsideBuilding = true;
    unit.carrying = null;
    unit.workPhase = 'working';
    unit.workTimer = layout.workTicks;
    unit.state = UnitState.Working;
    building.workerInside = true;
    building.activelyProducing = true;
    return true;
  }

  // ── Phase: Outdoor Field Gatherer Walking To Nearest Item ('walking_to_site') ──
  if (unit.workPhase === 'walking_to_site' && job) {
    unit.isInsideBuilding = false;
    building.workerInside = false;

    if (isPaused) {
      unit.workTool = null;
      unit.carrying = null;
      unit.path = null;
      unit.workPhase = 'returning';
      return true;
    }

    unit.workTool = job.tool;
    const sx = unit.workStandX ?? unit.workTargetX ?? building.x;
    const sy = unit.workStandY ?? unit.workTargetY ?? building.y;
    const dist = Math.hypot(unit.x - sx, unit.y - sy);

    if (dist <= 1.25) {
      unit.path = null;
      unit.state = UnitState.Working;
      unit.workPhase = 'working';
      unit.workTimer = job.workTicks;
      unit.targetX = unit.workTargetX ?? sx;
      unit.targetY = unit.workTargetY ?? sy;
      building.activelyProducing = true;
      return true;
    }

    if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: Math.floor(sx), y: Math.floor(sy) },
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      } else {
        // Target became unreachable — return cleanly without chopping empty grass
        unit.workTool = null;
        unit.workPhase = 'returning';
      }
    }
    return true;
  }

  // ── Phase: Active Production / Harvesting ('working') ────────────────────────
  if (unit.workPhase === 'working') {
    if (building.assignedSettlers.length <= 1) {
      setDoorOpenProgress(building, 0);
    }

    if (job) {
      unit.isInsideBuilding = false;
      building.workerInside = false;

      if (isPaused) {
        unit.workTool = null;
        unit.carrying = null;
        unit.workTimer = 0;
        unit.path = null;
        building.activelyProducing = false;
        building.productionProgress = 0;
        unit.workPhase = 'returning';
        return true;
      }

      unit.workTool = job.tool;
      unit.state = UnitState.Working;
      building.activelyProducing = true;
      building.productionProgress = Math.min(1, Math.max(0.05, 1 - unit.workTimer / Math.max(1, job.workTicks)));

      const tx = unit.workTargetX ?? unit.x;
      const ty = unit.workTargetY ?? unit.y;
      unit.targetX = tx;
      unit.targetY = ty;

      if (unit.workTimer > 0 && unit.workTimer % 7 === 0) {
        events.push({ type: 'work_chips', x: tx, y: ty, kind: job.chipKind });
      }
      if (unit.workTimer > 0) {
        unit.workTimer--;
        return true;
      }

      if (building.kind === BuildingType.Woodcutter) {
        events.push({ type: 'tree_fall', x: tx, y: ty });
        events.push({ type: 'tree_plant', x: tx + 0.4, y: ty + 0.4 });
      } else if (job.plantsTree) {
        events.push({ type: 'tree_plant', x: tx, y: ty });
      }

      unit.lastHarvestX = unit.workStandX ?? Math.round(tx);
      unit.lastHarvestY = unit.workStandY ?? Math.round(ty);
      unit.workTool = null;
      building.activelyProducing = false;
      building.productionProgress = 1;
      unit.carrying = job.resource !== null ? { resource: job.resource, amount: 1 } : null;
      unit.workPhase = 'returning';

      const goalNode = unit.carrying
        ? dropTile
        : findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        goalNode,
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
      return true;
    }

    // Workshop working phase (either outdoor workstation OR indoor Mill/Mine)
    if (isPaused) {
      refundWorkshopInputs(unit, building, economy);
      unit.workTool = null;
      unit.carrying = null;
      building.activelyProducing = false;
      building.productionProgress = 0;
      if (unit.workshopIndoorWork) {
        unit.workshopIndoorWork = false;
        unit.isInsideBuilding = true;
        building.workerInside = false;
        unit.state = UnitState.Idle;
        unit.workPhase = 'inside';
        unit.workTimer = layout.restTicks;
      } else {
        unit.workPhase = 'walking_to_door';
        unit.workTimer = DOOR_ANIM_TICKS;
      }
      return true;
    }

    building.activelyProducing = true;
    building.productionProgress = Math.min(1, Math.max(0.05, 1 - unit.workTimer / Math.max(1, layout.workTicks)));

    if (unit.workshopIndoorWork) {
      unit.isInsideBuilding = true;
      building.workerInside = true;
      unit.workTool = null;
      unit.state = UnitState.Working;
    } else {
      unit.isInsideBuilding = false;
      building.workerInside = false;
      unit.workTool = layout.tool;
      unit.state = UnitState.Working;
      const aimX = unit.workTargetX ?? building.x;
      const aimY = unit.workTargetY ?? building.y;
      unit.targetX = aimX;
      unit.targetY = aimY;
      if (unit.workTimer > 0 && unit.workTimer % 6 === 0) {
        events.push({ type: 'work_chips', x: aimX, y: aimY, kind: layout.chipKind });
      }
    }

    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    building.activelyProducing = false;
    building.productionProgress = 1;
    unit.workTool = null;

    if (unit.workshopIndoorWork) {
      unit.workshopIndoorWork = false;
      building.workerInside = false;
      unit.workPhase = 'opening_door_out';
      unit.workTimer = DOOR_ANIM_TICKS;
    } else {
      const outRes = unit.pendingWorkshopOutputs?.[0]?.resource;
      unit.carrying = outRes !== undefined ? { resource: outRes, amount: 1 } : null;
      unit.workPhase = 'carrying_output';
    }
    return true;
  }

  // ── Phase: Field Gatherer Returning With Harvest ('returning') ───────────────
  if (unit.workPhase === 'returning') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;

    const targetX = unit.carrying ? dropTile.x : doorFrontX;
    const targetY = unit.carrying ? dropTile.y : doorFrontY;
    const arriveDist = unit.carrying ? 1.15 : 1.25;
    const dist = Math.hypot(unit.x - targetX, unit.y - targetY);

    if (dist <= arriveDist) {
      unit.path = null;
      if (unit.carrying) {
        unit.state = UnitState.Idle;
        unit.workPhase = 'depositing';
        unit.workTimer = DEPOSIT_PAUSE_TICKS;
      } else {
        unit.workPhase = 'walking_to_door';
        unit.workTimer = DOOR_ANIM_TICKS;
      }
    } else if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const goalNode = unit.carrying
        ? dropTile
        : findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        goalNode,
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      } else if (unit.carrying) {
        unit.workPhase = 'depositing';
        unit.workTimer = DEPOSIT_PAUSE_TICKS;
      } else {
        unit.workPhase = 'walking_to_door';
        unit.workTimer = DOOR_ANIM_TICKS;
      }
    }
    return true;
  }

  // ── Phase: Workshop Worker Carrying Output Out Front ('carrying_output') ─────
  if (unit.workPhase === 'carrying_output') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;

    const arrived = stepTowardLocal(unit, dropTile.x, dropTile.y);
    if (!arrived) return true;

    unit.state = UnitState.Idle;
    unit.workPhase = 'depositing';
    unit.workTimer = DEPOSIT_PAUSE_TICKS;
    return true;
  }

  // ── Phase: Putting Output Down On Front Pile ('depositing') ──────────────────
  if (unit.workPhase === 'depositing') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;
    unit.state = UnitState.Idle;

    if (unit.carrying || (unit.pendingWorkshopOutputs && unit.pendingWorkshopOutputs.length > 0)) {
      depositProductionLoot(unit, building, economy, map, events);
    }

    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    unit.workPhase = 'walking_to_door';
    unit.workTimer = DOOR_ANIM_TICKS;
    return true;
  }

  // ── Phase: Walking Back To Door & Swinging It Open ('walking_to_door') ───────
  if (unit.workPhase === 'walking_to_door') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;

    const arrived = stepTowardLocal(unit, doorFrontX, doorFrontY);
    if (!arrived) {
      return true;
    }

    unit.state = UnitState.Idle;
    if (unit.workTimer > 0) {
      unit.workTimer--;
      setDoorOpenProgress(building, (DOOR_ANIM_TICKS - unit.workTimer) / DOOR_ANIM_TICKS);
      if (unit.workTimer > 0) return true;
    }

    setDoorOpenProgress(building, 1);
    unit.workPhase = 'entering_door';
    return true;
  }

  // ── Phase: Stepping Inside Through Open Doorway ('entering_door') ────────────
  if (unit.workPhase === 'entering_door') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    setDoorOpenProgress(building, 1);

    const arrived = stepTowardLocal(unit, doorThresholdX, doorThresholdY);
    if (!arrived) return true;

    unit.isInsideBuilding = true;
    unit.state = UnitState.Idle;
    unit.workPhase = 'closing_door_in';
    unit.workTimer = DOOR_ANIM_TICKS;
    return true;
  }

  // ── Phase: Closing Door From Inside ('closing_door_in') ──────────────────────
  if (unit.workPhase === 'closing_door_in') {
    unit.isInsideBuilding = true;
    unit.state = UnitState.Idle;

    if (unit.workTimer > 0) {
      unit.workTimer--;
      setDoorOpenProgress(building, unit.workTimer / DOOR_ANIM_TICKS);
      if (unit.workTimer > 0) {
        building.workerInside = false;
        return true;
      }
    }

    setDoorOpenProgress(building, 0);
    unit.workPhase = 'inside';
    unit.workTimer = layout.restTicks;
    const readyInside =
      !isPaused &&
      !outputPileFull &&
      (Boolean(job) || inspectWorkshopInputs(building, economy) !== null);
    building.workerInside = readyInside;
    return true;
  }

  // Safety reset for any unrecognized phase
  unit.workPhase = 'idle';
  return true;
}
