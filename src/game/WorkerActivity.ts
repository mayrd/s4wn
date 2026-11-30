/**
 * S4WN v2 — Settlers-IV Worker Activity Loop (Pure Simulation, Babylon-Free)
 *
 * Drives the iconic living-settlement worker routine for assigned workers:
 *   1. INSIDE building (window lights ON, worker hidden indoors)
 *   2. Door opens -> lights go OFF -> worker steps out holding their tool (axe, pickaxe, scythe, rod)
 *   3. Walks to a nearby field site (e.g. Forest tree for Woodcutter, Mountain rock for Stonecutter)
 *   4. Performs visible work animation (chopping tree with wood chips / mining / harvesting)
 *   5. Triggers falling tree event (for Woodcutter), picks up the 3D resource, carries it back
 *   6. Sets the resource down on the front output stockpile of the hut, opens door, walks back inside
 *   7. Window lights turn back ON -> loop!
 *
 * Indoor craft buildings (Sawmill, Bakery, Mill, Smelter, Weaponsmith, Toolsmith, etc.)
 * also keep their worker indoors with glowing windows while working, stepping out briefly
 * to drop off finished goods.
 */

import { Economy, BuildingData } from './Economy';
import { Unit } from './Unit';
import { Map as GameMap } from './Map';
import { Terrain, UnitState } from './types';
import { BuildingType, ResourceType, buildingInputs } from '../economy/types';
import { Pathfinder } from './Pathfinder';

export interface WorkerVisualEvent {
  type: 'tree_fall' | 'tree_plant' | 'work_chips';
  x: number;
  y: number;
  kind?: 'wood' | 'stone' | 'grain';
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

const FIELD_JOBS: Partial<Record<BuildingType, FieldJobSpec>> = {
  [BuildingType.Woodcutter]: {
    tool: 'axe',
    resource: ResourceType.Wood,
    targetTerrain: Terrain.Forest,
    chipKind: 'wood',
    searchRadius: 12,
    insideTicks: 22,
    workTicks: 28,
  },
  [BuildingType.Forester]: {
    tool: 'axe',
    resource: null,
    targetTerrain: Terrain.Grass,
    chipKind: 'wood',
    searchRadius: 10,
    insideTicks: 24,
    workTicks: 18,
    plantsTree: true,
  },
  [BuildingType.Stonecutter]: {
    tool: 'pickaxe',
    resource: ResourceType.Stone,
    targetTerrain: Terrain.Mountain,
    chipKind: 'stone',
    searchRadius: 12,
    insideTicks: 22,
    workTicks: 28,
  },
  [BuildingType.Farm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 20,
    workTicks: 24,
  },
  [BuildingType.TrojanFarm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 20,
    workTicks: 24,
  },
  [BuildingType.Vineyard]: {
    tool: 'scythe',
    resource: ResourceType.Wine,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 22,
    workTicks: 22,
  },
  [BuildingType.AgaveFarm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 22,
    workTicks: 22,
  },
  [BuildingType.MushroomFarm]: {
    tool: 'scythe',
    resource: ResourceType.Grain,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 22,
    workTicks: 22,
  },
  [BuildingType.Fisherman]: {
    tool: 'rod',
    resource: ResourceType.Fish,
    targetTerrain: Terrain.Water,
    chipKind: 'grain',
    searchRadius: 10,
    insideTicks: 20,
    workTicks: 26,
  },
  [BuildingType.Waterworks]: {
    tool: 'rod',
    resource: ResourceType.Water,
    targetTerrain: Terrain.Water,
    chipKind: 'grain',
    searchRadius: 10,
    insideTicks: 20,
    workTicks: 20,
  },
};

export function isFieldJobBuilding(kind: BuildingType): boolean {
  return FIELD_JOBS[kind] !== undefined;
}

/** Find a nearby passable tile matching the target terrain (or adjacent to it for Water/Mountain). */
export function findFieldWorkTile(
  map: GameMap,
  originX: number,
  originY: number,
  targetTerrain: Terrain,
  radius: number,
  seed: number,
): { x: number; y: number } | null {
  const candidates: Array<{ x: number; y: number; dist: number }> = [];
  const minX = Math.max(1, Math.floor(originX) - radius);
  const maxX = Math.min(map.width - 2, Math.floor(originX) + radius);
  const minY = Math.max(1, Math.floor(originY) - radius);
  const maxY = Math.min(map.height - 2, Math.floor(originY) + radius);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dist = Math.hypot(x - originX, y - originY);
      if (dist < 2.2 || dist > radius) continue;
      const tile = map.get(x, y);
      if (!tile) continue;

      if (targetTerrain === Terrain.Water || targetTerrain === Terrain.Mountain) {
        // Stand on a passable tile adjacent to water/mountain
        if (!map.isPassable(x, y)) continue;
        const adj =
          map.get(x + 1, y)?.terrain === targetTerrain ||
          map.get(x - 1, y)?.terrain === targetTerrain ||
          map.get(x, y + 1)?.terrain === targetTerrain ||
          map.get(x, y - 1)?.terrain === targetTerrain;
        if (adj) candidates.push({ x, y, dist });
      } else {
        if (tile.terrain === targetTerrain && map.isPassable(x, y)) {
          candidates.push({ x, y, dist });
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  const poolSize = Math.min(6, candidates.length);
  const pick = candidates[Math.abs(seed) % poolSize];
  return { x: pick.x, y: pick.y };
}

/**
 * Pick an integer passable doorway tile in front of (or adjacent to) a building
 * so dropped resources are always reachable by carriers — even when a Stonecutter
 * is placed right next to an impassable Mountain tile.
 */
export function resolveDoorwayDropTile(
  map: GameMap,
  buildingX: number,
  buildingY: number,
): { x: number; y: number } {
  const bx = Math.floor(buildingX);
  const by = Math.floor(buildingY);
  const offsets: Array<[number, number]> = [
    // Preferred front doorway tiles first
    [0, 1],
    [0, 2],
    [1, 2],
    [-1, 2],
    // Radius 1 ring
    [1, 0],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
    // Radius 2 ring (clears 3x3 building footprints)
    [2, 0],
    [-2, 0],
    [0, -2],
    [2, 1],
    [-2, 1],
    [2, -1],
    [-2, -1],
    [1, -2],
    [-1, -2],
  ];
  for (const [dx, dy] of offsets) {
    const nx = bx + dx;
    const ny = by + dy;
    if (map.isPassable(nx, ny)) {
      return { x: nx, y: ny };
    }
  }
  return { x: bx, y: by };
}

/**
 * Advance one simulation tick of the Settlers-IV worker activity loop for an assigned worker.
 * Returns true if this worker is handled by the field/indoor activity loop.
 */
export function tickWorkerActivity(
  unit: Unit,
  building: BuildingData,
  economy: Economy,
  map: GameMap,
  events: WorkerVisualEvent[],
  tickCounter: number,
): boolean {
  // Decay door-open animation timer
  if (building.doorOpenTimer && building.doorOpenTimer > 0) {
    building.doorOpenTimer = Math.max(0, building.doorOpenTimer - 1);
  }

  const job = FIELD_JOBS[building.kind];

  // Front doorway / output stockpile position in front of the hut
  const doorX = building.x;
  const doorY = Math.min(map.height - 2, building.y + 1.25);

  const isPaused = !building.isActive || Boolean(building.targetPaused);

  // ── Non-field indoor craft buildings (Sawmill, Mill, Bakery, Smelters, Smiths, etc.) ──
  if (!job) {
    const dist = Math.hypot(unit.x - building.x, unit.y - building.y);
    const reqInputs = buildingInputs(building.kind);
    const hasRequiredInputs =
      reqInputs.length === 0 ||
      reqInputs.every((inp) => (building.inputBuffer[inp.resource as number] ?? 0) >= inp.amount);
    if (isPaused || !hasRequiredInputs) {
      unit.isInsideBuilding = dist <= 1.85;
      building.workerInside = false; // Window light OFF while paused or waiting for inputs
      unit.workPhase = dist <= 1.85 ? 'inside' : 'idle';
      unit.workTool = null;
      unit.state = UnitState.Idle;
      return true;
    }

    if (unit.workPhase === 'depositing') {
      // Brief step-out to front doorway to place finished goods, then re-enter
      unit.isInsideBuilding = false;
      building.workerInside = false;
      unit.x = doorX;
      unit.y = doorY;
      unit.state = UnitState.Working;
      if (unit.workTimer > 0) {
        unit.workTimer--;
        return true;
      }
      unit.isInsideBuilding = true;
      building.workerInside = true;
      building.doorOpenTimer = 8;
      unit.workPhase = 'inside';
      return true;
    }

    if (dist <= 1.85) {
      unit.isInsideBuilding = true;
      unit.workPhase = 'inside';
      unit.workTool = null;
      unit.state = UnitState.Working;
      building.workerInside = true;

      // Whenever an indoor workshop just finished a production cycle, briefly step out the door!
      if (building.isActive && building.productionCounter === 1) {
        unit.isInsideBuilding = false;
        building.workerInside = false;
        building.doorOpenTimer = 10;
        unit.workPhase = 'depositing';
        unit.workTimer = 9;
        unit.workTool = 'hammer';
        unit.x = doorX;
        unit.y = doorY;
      }
    } else {
      unit.isInsideBuilding = false;
      building.workerInside = false;
    }
    return false;
  }

  // ── Field Gatherer Loop (Woodcutter, Stonecutter, Farm, Fisherman) ─────
  // Keep Economy's passive timer reset while the assigned field worker drives physical harvesting
  // so Woodcutters/Stonecutters produce 1 resource per real trip instead of double-producing.
  building.productionCounter = 0;

  const outputPileFull =
    job.resource !== null &&
    economy.logistics.getStackCountNear(building.x, building.y, 2.5) >= Economy.BUILDING_OUTPUT_LIMIT;

  // Phase 0: Initial arrival at hut -> enter hut & turn window light ON
  if (unit.workPhase === 'idle') {
    const dist = Math.hypot(unit.x - doorX, unit.y - doorY);
    if (dist <= 1.8) {
      unit.isInsideBuilding = true;
      unit.workPhase = 'inside';
      unit.workTimer = job.insideTicks;
      unit.workTool = null;
      unit.carrying = null;
      unit.path = null;
      unit.state = UnitState.Idle;
      building.workerInside = !isPaused;
      building.doorOpenTimer = 8;
    } else if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: Math.floor(doorX), y: Math.floor(doorY) },
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
    }
    return true;
  }

  // Phase 1: Inside the hut — warm window light shines out while active!
  if (unit.workPhase === 'inside') {
    unit.isInsideBuilding = true;
    unit.workTool = null;
    unit.state = UnitState.Idle;

    if (isPaused || outputPileFull) {
      // Respect Pause / Target Cap / 8-item Output Full: wait indoors with light OFF
      building.workerInside = false;
      return true;
    }

    building.workerInside = true;

    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    // Find a nearby tree / rock / crop / shore tile around the building's work-area flag
    const site = findFieldWorkTile(
      map,
      building.workCenterX ?? building.x,
      building.workCenterY ?? building.y,
      job.targetTerrain,
      job.searchRadius,
      tickCounter + unit.id * 7,
    );
    if (!site) {
      // Wait a bit before checking again
      unit.workTimer = 15;
      return true;
    }

    // Light goes OFF, door opens, worker steps outside holding their tool!
    building.workerInside = false;
    building.doorOpenTimer = 10;
    unit.isInsideBuilding = false;
    unit.x = doorX;
    unit.y = doorY;
    unit.workTool = job.tool;
    unit.workTargetX = site.x;
    unit.workTargetY = site.y;
    unit.workPhase = 'walking_to_site';

    const path = Pathfinder.findPath(
      map,
      { x: Math.floor(unit.x), y: Math.floor(unit.y) },
      site,
    );
    if (path) {
      unit.moveAlong(path);
      unit.state = UnitState.Moving;
    }
    return true;
  }

  // Phase 2: Walking out to the forest / quarry / field with tool in hand
  if (unit.workPhase === 'walking_to_site') {
    unit.isInsideBuilding = false;
    building.workerInside = false;

    if (isPaused) {
      // Abort work trip immediately when paused -> walk home empty-handed
      unit.workTool = null;
      unit.carrying = null;
      unit.path = null;
      unit.workPhase = 'returning';
      return true;
    }

    unit.workTool = job.tool;

    const tx = unit.workTargetX ?? building.x;
    const ty = unit.workTargetY ?? building.y;
    const dist = Math.hypot(unit.x - tx, unit.y - ty);

    if (dist <= 1.35) {
      unit.path = null;
      unit.state = UnitState.Working;
      unit.workPhase = 'working';
      unit.workTimer = job.workTicks;
      // Face the target work tile
      unit.targetX = tx;
      unit.targetY = ty;
    } else if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: tx, y: ty },
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      } else {
        // Fallback: start working here if path is blocked
        unit.state = UnitState.Working;
        unit.workPhase = 'working';
        unit.workTimer = job.workTicks;
      }
    }
    return true;
  }

  // Phase 3: Chopping tree / chipping stone / harvesting grain / fishing!
  if (unit.workPhase === 'working') {
    unit.isInsideBuilding = false;
    building.workerInside = false;

    if (isPaused) {
      // Abort chopping immediately when paused -> return empty-handed without producing
      unit.workTool = null;
      unit.carrying = null;
      unit.workTimer = 0;
      unit.path = null;
      unit.workPhase = 'returning';
      return true;
    }

    unit.workTool = job.tool;
    unit.state = UnitState.Working;

    const tx = unit.workTargetX ?? unit.x;
    const ty = unit.workTargetY ?? unit.y;

    // Periodic flying wood-chips / stone sparks on axe/pickaxe strikes
    if (unit.workTimer > 0 && unit.workTimer % 7 === 0) {
      events.push({ type: 'work_chips', x: tx, y: ty, kind: job.chipKind });
    }

    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    // Woodcutter fells mature trees AND immediately plants a fresh sapling to sustain the forest
    if (building.kind === BuildingType.Woodcutter) {
      events.push({ type: 'tree_fall', x: tx, y: ty });
      events.push({ type: 'tree_plant', x: tx + 0.4, y: ty + 0.4 });
    } else if (job.plantsTree) {
      events.push({ type: 'tree_plant', x: tx, y: ty });
    }

    unit.workTool = null;
    unit.carrying = job.resource !== null ? { resource: job.resource, amount: 1 } : null;
    unit.workPhase = 'returning';

    const path = Pathfinder.findPath(
      map,
      { x: Math.floor(unit.x), y: Math.floor(unit.y) },
      { x: Math.floor(doorX), y: Math.floor(doorY) },
    );
    if (path) {
      unit.moveAlong(path);
      unit.state = UnitState.Moving;
    }
    return true;
  }

  // Phase 4: Carrying the gathered 3D resource back to the hut's front output stock
  if (unit.workPhase === 'returning') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;

    const dist = Math.hypot(unit.x - doorX, unit.y - doorY);
    if (dist <= 1.35) {
      unit.path = null;
      unit.state = UnitState.Idle;
      unit.workPhase = 'depositing';
      unit.workTimer = 6;
    } else if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const path = Pathfinder.findPath(
        map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: Math.floor(doorX), y: Math.floor(doorY) },
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      } else {
        unit.workPhase = 'depositing';
        unit.workTimer = 6;
      }
    }
    return true;
  }

  // Phase 5: Putting the resource down on the front stockpile & walking back inside
  if (unit.workPhase === 'depositing') {
    if (unit.carrying) {
      const res = unit.carrying.resource;
      const drop = resolveDoorwayDropTile(map, building.x, building.y);
      economy.addResource(res, unit.carrying.amount);
      economy.logistics.spawnItem(res, drop.x, drop.y);
      building.productionCounter = 0; // Keep visual drop in sync with Economy
      unit.carrying = null;
      building.doorOpenTimer = 10;
    }

    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    // Step back inside hut -> window light turns back ON if active!
    unit.isInsideBuilding = true;
    building.workerInside = !isPaused;
    unit.workPhase = 'inside';
    unit.workTimer = job.insideTicks;
    unit.state = UnitState.Idle;
    return true;
  }

  return true;
}
