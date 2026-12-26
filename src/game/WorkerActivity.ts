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
import type { BuildingHealthStatus } from './BuildCapabilities';

export interface WorkerVisualEvent {
  type: 'tree_fall' | 'tree_plant' | 'work_chips' | 'produce';
  x: number;
  y: number;
  kind?: 'wood' | 'stone' | 'grain';
  fallDir?: 1 | -1;
  treeKind?: ForestTreeKind;
}

export type BuildingSpriteNation = 'romans' | 'vikings' | 'mayans';

export type DoorVisualStyle = 'door' | 'arch' | 'open';

export interface BuildingDoorAnchor {
  /** Horizontal offset in logical world px from building sprite anchor (0.5, 0.78). */
  x: number;
  /** Vertical offset in logical world px of the doorway bottom threshold from building anchor. */
  y: number;
  /** Doorway opening width in logical world px. */
  w: number;
  /** Doorway opening height in logical world px. */
  h: number;
  /** Building wall face hosting the doorway ('left' = SW wall, 'right' = SE wall). */
  side: 'left' | 'right';
  /** Visual doorway treatment: hinged wooden door, dark arch/tunnel glow only, or open-air entrance. */
  style: DoorVisualStyle;
}

export interface BuildingWorkLayout {
  doorThreshold: { dx: number; dy: number };
  doorFront: { dx: number; dy: number };
  doorPx: BuildingDoorAnchor;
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
  [BuildingType.Apiary]: {
    tool: 'scythe',
    resource: ResourceType.Honey,
    targetTerrain: Terrain.Grass,
    chipKind: 'grain',
    searchRadius: 6,
    insideTicks: 8,
    workTicks: 18,
  },
  [BuildingType.AgaveFarm]: {
    tool: 'scythe',
    resource: ResourceType.Agave,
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

export type BuildingDoorSuffix =
  | 'woodcutter'
  | 'forester'
  | 'sawmill'
  | 'stonecutter'
  | 'mine'
  | 'fisherman'
  | 'waterworks'
  | 'farm'
  | 'mill'
  | 'bakery'
  | 'butcher'
  | 'ranch'
  | 'brewery'
  | 'smelter'
  | 'toolsmith'
  | 'weaponsmith';

/** Map a worker/production BuildingType to its sprite suffix in `buildings_atlas.json`. */
export function buildingDoorSuffix(kind: BuildingType): BuildingDoorSuffix {
  switch (kind) {
    case BuildingType.Woodcutter:
      return 'woodcutter';
    case BuildingType.Forester:
      return 'forester';
    case BuildingType.Sawmill:
      return 'sawmill';
    case BuildingType.Stonecutter:
      return 'stonecutter';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'mine';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Waterworks:
      return 'waterworks';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.Vineyard:
    case BuildingType.Apiary:
    case BuildingType.MushroomFarm:
      return 'farm';
    case BuildingType.Mill:
      return 'mill';
    case BuildingType.Bakery:
      return 'bakery';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return 'ranch';
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return 'brewery';
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return 'smelter';
    case BuildingType.Toolsmith:
      return 'toolsmith';
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return 'weaponsmith';
    default:
      return 'mill';
  }
}

/**
 * Pixel-calibrated doorway anchors for every faction building sprite in `buildings_atlas.webp`
 * (`anchor = (0.5, 0.78)`, `scale = 2`). `y` is the exact doorway bottom threshold in logical world px.
 */
export const BUILDING_DOOR_ANCHORS: Record<
  BuildingSpriteNation,
  Record<BuildingDoorSuffix, BuildingDoorAnchor>
> = {
  romans: {
    woodcutter: { x: -19, y: -2, w: 8, h: 12, side: 'left', style: 'door' },
    forester: { x: 12, y: -8, w: 8, h: 12, side: 'right', style: 'door' },
    sawmill: { x: -32, y: -6, w: 8, h: 13, side: 'left', style: 'door' },
    stonecutter: { x: -12, y: -7, w: 8, h: 12, side: 'left', style: 'arch' },
    mine: { x: -2, y: -5, w: 13, h: 15, side: 'left', style: 'arch' },
    fisherman: { x: -11, y: -4, w: 8, h: 13, side: 'left', style: 'door' },
    waterworks: { x: -8, y: -4, w: 8, h: 12, side: 'left', style: 'open' },
    farm: { x: 4, y: -10, w: 8, h: 12, side: 'right', style: 'door' },
    mill: { x: -12, y: -4, w: 8, h: 13, side: 'left', style: 'door' },
    bakery: { x: -11, y: -7, w: 8, h: 12, side: 'left', style: 'door' },
    butcher: { x: 12, y: -10, w: 8, h: 12, side: 'right', style: 'door' },
    ranch: { x: -27, y: -10, w: 8, h: 13, side: 'left', style: 'door' },
    brewery: { x: 18, y: -8, w: 9, h: 13, side: 'right', style: 'arch' },
    smelter: { x: -23, y: -11, w: 8, h: 12, side: 'left', style: 'door' },
    toolsmith: { x: 30, y: -2, w: 8, h: 13, side: 'right', style: 'door' },
    weaponsmith: { x: -23, y: -7, w: 8, h: 12, side: 'left', style: 'door' },
  },
  vikings: {
    woodcutter: { x: -19, y: -10, w: 8, h: 12, side: 'left', style: 'door' },
    forester: { x: -17, y: -8, w: 8, h: 12, side: 'left', style: 'door' },
    sawmill: { x: -5, y: -8, w: 9, h: 13, side: 'left', style: 'arch' },
    stonecutter: { x: -15, y: -9, w: 8, h: 12, side: 'left', style: 'door' },
    mine: { x: 5, y: -4, w: 12, h: 15, side: 'left', style: 'arch' },
    fisherman: { x: -13, y: -9, w: 8, h: 12, side: 'left', style: 'door' },
    waterworks: { x: -5, y: -6, w: 8, h: 12, side: 'left', style: 'open' },
    farm: { x: -15, y: -11, w: 8, h: 12, side: 'left', style: 'door' },
    mill: { x: -7, y: -8, w: 8, h: 13, side: 'left', style: 'door' },
    bakery: { x: -15, y: -9, w: 8, h: 12, side: 'left', style: 'door' },
    butcher: { x: 11, y: -9, w: 8, h: 12, side: 'right', style: 'door' },
    ranch: { x: -27, y: -11, w: 8, h: 13, side: 'left', style: 'door' },
    brewery: { x: 26, y: -6, w: 8, h: 13, side: 'right', style: 'door' },
    smelter: { x: 14, y: -7, w: 8, h: 12, side: 'right', style: 'door' },
    toolsmith: { x: 17, y: -8, w: 8, h: 12, side: 'right', style: 'door' },
    weaponsmith: { x: -21, y: -9, w: 8, h: 12, side: 'left', style: 'door' },
  },
  mayans: {
    woodcutter: { x: 10, y: -10, w: 8, h: 12, side: 'right', style: 'door' },
    forester: { x: -14, y: -5, w: 8, h: 13, side: 'left', style: 'door' },
    sawmill: { x: -27, y: -5, w: 9, h: 13, side: 'left', style: 'door' },
    stonecutter: { x: -8, y: -6, w: 8, h: 12, side: 'left', style: 'open' },
    mine: { x: 0, y: -3, w: 13, h: 15, side: 'left', style: 'arch' },
    fisherman: { x: 10, y: -9, w: 8, h: 12, side: 'right', style: 'door' },
    waterworks: { x: -10, y: -2, w: 8, h: 12, side: 'left', style: 'open' },
    farm: { x: 8, y: -8, w: 8, h: 12, side: 'right', style: 'door' },
    mill: { x: -14, y: -1, w: 9, h: 13, side: 'left', style: 'door' },
    bakery: { x: -27, y: -8, w: 8, h: 13, side: 'left', style: 'door' },
    butcher: { x: -13, y: -4, w: 8, h: 13, side: 'left', style: 'door' },
    ranch: { x: -17, y: -17, w: 10, h: 13, side: 'left', style: 'arch' },
    brewery: { x: -16, y: -6, w: 9, h: 13, side: 'left', style: 'door' },
    smelter: { x: 21, y: -11, w: 8, h: 12, side: 'right', style: 'door' },
    toolsmith: { x: -24, y: -5, w: 8, h: 13, side: 'left', style: 'door' },
    weaponsmith: { x: -22, y: -7, w: 8, h: 12, side: 'left', style: 'door' },
  },
};

/** Resolve the calibrated doorway pixel anchor for a building + faction sprite. */
export function getBuildingDoorAnchor(
  kind: BuildingType,
  nation: BuildingSpriteNation = 'romans',
): BuildingDoorAnchor {
  const table = BUILDING_DOOR_ANCHORS[nation] ?? BUILDING_DOOR_ANCHORS.romans;
  return table[buildingDoorSuffix(kind)];
}

/**
 * Convert a logical pixel doorway anchor `(x, y)` relative to the building tile origin
 * into exact 2:1 isometric tile offsets (`doorThreshold`) and an outward courtyard step
 * (`doorFront`) perpendicular to the doorway wall face (`left` = SW wall, `right` = SE wall).
 */
export function doorPxToTileOffsets(doorPx: BuildingDoorAnchor): {
  doorThreshold: { dx: number; dy: number };
  doorFront: { dx: number; dy: number };
} {
  // Exact inverse of tileToIso(dx, dy) = ((dx - dy) * 32, (dx + dy) * 16)
  const tx = doorPx.x / 64 + doorPx.y / 32;
  const ty = doorPx.y / 32 - doorPx.x / 64;
  const stepX = doorPx.side === 'right' ? 0.48 : 0.10;
  const stepY = doorPx.side === 'right' ? 0.10 : 0.48;
  return {
    doorThreshold: {
      dx: Math.round(tx * 1000) / 1000,
      dy: Math.round(ty * 1000) / 1000,
    },
    doorFront: {
      dx: Math.round((tx + stepX) * 1000) / 1000,
      dy: Math.round((ty + stepY) * 1000) / 1000,
    },
  };
}

/** Resolve sprite-aligned doorway, courtyard input stack, and workstation offsets per building type & faction. */
export function getBuildingWorkLayout(
  kind: BuildingType,
  nation: BuildingSpriteNation = 'romans',
): BuildingWorkLayout {
  const doorPx = getBuildingDoorAnchor(kind, nation);
  const { doorThreshold, doorFront } = doorPxToTileOffsets(doorPx);

  switch (kind) {
    case BuildingType.Sawmill:
      return {
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.04, dy: 1.06 },
        station: { dx: 0.72, dy: -0.14, aimDx: 0.96, aimDy: -0.40 },
        tool: 'saw',
        chipKind: 'wood',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.Toolsmith:
      return {
        doorThreshold,
        doorFront,
        doorPx,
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
        doorThreshold,
        doorFront,
        doorPx,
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
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.14, dy: 1.04 },
        station: { dx: 0.38, dy: 0.36, aimDx: 0.20, aimDy: -0.05 },
        tool: 'hammer',
        chipKind: 'stone',
        workTicks: 18,
        restTicks: 8,
      };
    case BuildingType.Bakery:
      return {
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.16, dy: 1.04 },
        station: { dx: 0.56, dy: 0.24, aimDx: 0.70, aimDy: -0.08 },
        tool: 'hammer',
        chipKind: 'grain',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return {
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.14, dy: 1.04 },
        station: { dx: 0.42, dy: 0.34, aimDx: 0.28, aimDy: -0.08 },
        tool: 'hammer',
        chipKind: 'grain',
        workTicks: 18,
        restTicks: 8,
      };
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return {
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.18, dy: 1.02 },
        station: { dx: 0.08, dy: 0.72, aimDx: -0.15, aimDy: 0.35 },
        tool: 'axe',
        chipKind: 'wood',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return {
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.18, dy: 1.02 },
        station: { dx: 0.20, dy: 0.68, aimDx: 0.0, aimDy: 0.30 },
        tool: 'scythe',
        chipKind: 'grain',
        workTicks: 16,
        restTicks: 8,
      };
    case BuildingType.Woodcutter:
    case BuildingType.Forester:
      return {
        doorThreshold,
        doorFront,
        doorPx,
        inputPile: { dx: -0.16, dy: 1.02 },
        station: null,
        tool: 'axe',
        chipKind: 'wood',
        workTicks: FIELD_JOBS[kind]?.workTicks ?? 22,
        restTicks: FIELD_JOBS[kind]?.insideTicks ?? 8,
      };
    case BuildingType.Stonecutter:
      return {
        doorThreshold,
        doorFront,
        doorPx,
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
    case BuildingType.Apiary:
    case BuildingType.AgaveFarm:
    case BuildingType.MushroomFarm:
      return {
        doorThreshold,
        doorFront,
        doorPx,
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
        doorThreshold,
        doorFront,
        doorPx,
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
        doorThreshold,
        doorFront,
        doorPx,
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

export type ForestTreeKind = 'oak' | 'pine' | 'birch' | 'palm';

export interface ForestTreeInfo {
  kind: ForestTreeKind;
  jitterX: number;
  jitterY: number;
  trunkX: number;
  trunkY: number;
}

/** Deterministic tree species & pixel jitter matching `IsoWorldRenderer` forest tree placement. */
export function getForestTreeInfo(tx: number, ty: number): ForestTreeInfo | null {
  const ix = Math.floor(tx);
  const iy = Math.floor(ty);
  const hash = Math.abs((ix * 73 + iy * 31) ^ (ix * 17)) & 31;
  if (hash >= 19) return null;
  const kind: ForestTreeKind =
    hash < 7 ? 'oak' : hash < 13 ? 'pine' : hash < 17 ? 'birch' : 'palm';
  const jitterX = ((ix * 19 + iy * 7) % 11) - 5;
  const jitterY = ((ix * 13 + iy * 23) % 7) - 3;
  // Exact inverse of tileToIso(dx, dy) = ((dx - dy) * 32, (dx + dy) * 16)
  const dx = jitterX / 64 + jitterY / 32;
  const dy = jitterY / 32 - jitterX / 64;
  return { kind, jitterX, jitterY, trunkX: ix + dx, trunkY: iy + dy };
}

/** Compute the exact standing position (~10px beside, +2px in front) so a Woodcutter chops right against the tree trunk. */
export function computeTreeChopStandPos(
  trunkX: number,
  trunkY: number,
  originX: number,
  originY: number,
): { standX: number; standY: number } {
  const sideSign = (originX - trunkX) - (originY - trunkY) <= 0 ? -1 : 1;
  const sx = sideSign * 10;
  const sy = 2;
  const dx = sx / 64 + sy / 32;
  const dy = sy / 32 - sx / 64;
  return {
    standX: Math.round((trunkX + dx) * 1000) / 1000,
    standY: Math.round((trunkY + dy) * 1000) / 1000,
  };
}

/** Compute the exact standing position (~7px beside, +1px in front) so workers deposit wares directly onto the pile tile. */
export function computeDepositStandPos(
  dropX: number,
  dropY: number,
  fromX: number,
  fromY: number,
): { x: number; y: number } {
  const sideSign = (fromX - dropX) - (fromY - dropY) >= 0 ? 1 : -1;
  const sx = sideSign * 7;
  const sy = 1;
  const dx = sx / 64 + sy / 32;
  const dy = sy / 32 - sx / 64;
  return {
    x: Math.round((dropX + dx) * 1000) / 1000,
    y: Math.round((dropY + dy) * 1000) / 1000,
  };
}

export function computeStoneChopStandPos(
  stoneX: number,
  stoneY: number,
  originX: number,
  originY: number,
): { standX: number; standY: number } {
  const sideSign = (originX - stoneX) - (originY - stoneY) <= 0 ? -1 : 1;
  const sx = sideSign * 11;
  const sy = 2;
  const dx = sx / 64 + sy / 32;
  const dy = sy / 32 - sx / 64;
  return {
    standX: Math.round((stoneX + dx) * 1000) / 1000,
    standY: Math.round((stoneY + dy) * 1000) / 1000,
  };
}

interface FieldWorkCandidate {
  standX: number;
  standY: number;
  pathTileX: number;
  pathTileY: number;
  aimX: number;
  aimY: number;
  siteX: number;
  siteY: number;
  dist: number;
}

function collectFieldWorkCandidates(
  map: GameMap,
  originX: number,
  originY: number,
  targetTerrain: Terrain,
  radius: number,
  buildingKind?: BuildingType,
  ownerId = 0,
): FieldWorkCandidate[] {
  const candidates: FieldWorkCandidate[] = [];
  const minX = Math.max(1, Math.floor(originX) - radius);
  const maxX = Math.min(map.width - 2, Math.floor(originX) + radius);
  const minY = Math.max(1, Math.floor(originY) - radius);
  const maxY = Math.min(map.height - 2, Math.floor(originY) + radius);

  const isWoodcutter = buildingKind === BuildingType.Woodcutter;
  const isForester = buildingKind === BuildingType.Forester;
  const isStonecutter = buildingKind === BuildingType.Stonecutter;
  const cardinalDirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const diagDirs: Array<[number, number]> = [[1, 1], [-1, 1], [1, -1], [-1, -1]];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dist = Math.hypot(x - originX, y - originY);
      if (dist < 1.1 || dist > radius) continue;
      const tile = map.get(x, y);
      if (!tile) continue;

      if (isWoodcutter) {
        if (!Pathfinder.isPassable(map, x, y)) continue;
        const tree = map.worldResources.getTreeAt(map, x, y);
        if (!tree || tree.stage !== 'mature') continue;
        const { standX, standY } = computeTreeChopStandPos(
          tree.trunkX,
          tree.trunkY,
          originX,
          originY,
        );
        candidates.push({
          standX,
          standY,
          pathTileX: x,
          pathTileY: y,
          aimX: tree.trunkX,
          aimY: tree.trunkY,
          siteX: x,
          siteY: y,
          dist,
        });
      } else if (isForester) {
        if (!Pathfinder.isPassable(map, x, y)) continue;
        if (!map.worldResources.canPlantSapling(map, x, y, ownerId)) continue;
        let hasAdjacentTree = false;
        for (const [dx, dy] of cardinalDirs) {
          if (map.worldResources.getTreeAt(map, x + dx, y + dy) !== null) {
            hasAdjacentTree = true;
            break;
          }
        }
        candidates.push({
          standX: x,
          standY: y,
          pathTileX: x,
          pathTileY: y,
          aimX: x,
          aimY: y,
          siteX: x,
          siteY: y,
          dist: dist + (hasAdjacentTree ? 1.8 : 0),
        });
      } else if (isStonecutter) {
        const stone = map.worldResources.getStoneAt(map, x, y);
        if (!stone || stone.remaining <= 0) continue;
        if (Pathfinder.isPassable(map, x, y)) {
          const { standX, standY } = computeStoneChopStandPos(x, y, originX, originY);
          candidates.push({
            standX,
            standY,
            pathTileX: x,
            pathTileY: y,
            aimX: x,
            aimY: y,
            siteX: x,
            siteY: y,
            dist,
          });
        } else {
          let bestNeighbor: { nx: number; ny: number; nDist: number } | null = null;
          for (const [dx, dy] of cardinalDirs) {
            const nx = x + dx;
            const ny = y + dy;
            if (!Pathfinder.isPassable(map, nx, ny)) continue;
            const nd = Math.hypot(nx - originX, ny - originY);
            if (!bestNeighbor || nd < bestNeighbor.nDist) {
              bestNeighbor = { nx, ny, nDist: nd };
            }
          }
          if (!bestNeighbor) {
            for (const [dx, dy] of diagDirs) {
              const nx = x + dx;
              const ny = y + dy;
              if (!Pathfinder.isPassable(map, nx, ny)) continue;
              const nd = Math.hypot(nx - originX, ny - originY);
              if (!bestNeighbor || nd < bestNeighbor.nDist) {
                bestNeighbor = { nx, ny, nDist: nd };
              }
            }
          }
          if (bestNeighbor) {
            const standX = bestNeighbor.nx + (x - bestNeighbor.nx) * 0.22;
            const standY = bestNeighbor.ny + (y - bestNeighbor.ny) * 0.22;
            candidates.push({
              standX,
              standY,
              pathTileX: bestNeighbor.nx,
              pathTileY: bestNeighbor.ny,
              aimX: x,
              aimY: y,
              siteX: x,
              siteY: y,
              dist: bestNeighbor.nDist,
            });
          }
        }
      } else if (targetTerrain === Terrain.Water || targetTerrain === Terrain.Mountain) {
        if (!Pathfinder.isPassable(map, x, y)) continue;
        for (const [dx, dy] of cardinalDirs) {
          if (map.get(x + dx, y + dy)?.terrain === targetTerrain) {
            candidates.push({
              standX: x,
              standY: y,
              pathTileX: x,
              pathTileY: y,
              aimX: x + dx,
              aimY: y + dy,
              siteX: x + dx,
              siteY: y + dy,
              dist,
            });
            break;
          }
        }
      } else if (targetTerrain === Terrain.Forest) {
        if (tile.terrain === Terrain.Forest && Pathfinder.isPassable(map, x, y)) {
          const tree = map.worldResources.getTreeAt(map, x, y);
          if (tree && tree.stage === 'mature') {
            const { standX, standY } = computeTreeChopStandPos(
              tree.trunkX,
              tree.trunkY,
              originX,
              originY,
            );
            candidates.push({
              standX,
              standY,
              pathTileX: x,
              pathTileY: y,
              aimX: tree.trunkX,
              aimY: tree.trunkY,
              siteX: x,
              siteY: y,
              dist,
            });
          }
        }
      } else {
        if (tile.terrain === targetTerrain && Pathfinder.isPassable(map, x, y)) {
          candidates.push({
            standX: x,
            standY: y,
            pathTileX: x,
            pathTileY: y,
            aimX: x,
            aimY: y,
            siteX: x,
            siteY: y,
            dist,
          });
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
  return { x: candidates[0].pathTileX, y: candidates[0].pathTileY };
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
  buildingKind?: BuildingType,
  ownerId = 0,
): FieldWorkCandidate | null {
  const candidates = collectFieldWorkCandidates(
    map,
    originX,
    originY,
    targetTerrain,
    radius,
    buildingKind,
    ownerId,
  );
  if (candidates.length === 0) return null;

  let firstReachable: FieldWorkCandidate | null = null;
  const maxChecks = Math.min(18, candidates.length);
  for (let i = 0; i < maxChecks; i++) {
    const c = candidates[i];
    const path = Pathfinder.findPath(map, { x: startX, y: startY }, { x: c.pathTileX, y: c.pathTileY });
    if (!path) continue;
    if (!firstReachable) {
      firstReachable = c;
      if (avoidX === null || avoidY === null || c.siteX !== avoidX || c.siteY !== avoidY) {
        return c;
      }
    } else if (c.dist <= firstReachable.dist + 1.25 && (c.siteX !== avoidX || c.siteY !== avoidY)) {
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
  allowMountain = false,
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
  if (allowMountain) {
    for (const [dx, dy] of offsets) {
      const nx = bx + dx;
      const ny = by + dy;
      if (Pathfinder.isPassableFor(map, nx, ny, null, true)) {
        return { x: nx, y: ny };
      }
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

function findPassableStartNear(
  map: GameMap,
  fx: number,
  fy: number,
  buildingX: number,
  buildingY: number,
  allowMountain = false,
): { x: number; y: number } {
  const rx = Math.round(fx);
  const ry = Math.round(fy);
  if (Pathfinder.isPassableFor(map, rx, ry, null, allowMountain)) {
    return { x: rx, y: ry };
  }
  let best: { x: number; y: number } | null = null;
  let bestDist = Infinity;
  const scanRing = (includeMountain: boolean): { x: number; y: number } | null => {
    best = null;
    bestDist = Infinity;
    for (let radius = 1; radius <= 2; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const cx = rx + dx;
          const cy = ry + dy;
          if (!Pathfinder.isPassableFor(map, cx, cy, null, includeMountain)) continue;
          const d = Math.hypot(cx - fx, cy - fy);
          if (
            d < bestDist - 1e-6 ||
            (Math.abs(d - bestDist) <= 1e-6 &&
              best !== null &&
              (cx + cy < best.x + best.y || (cx + cy === best.x + best.y && cx < best.x)))
          ) {
            best = { x: cx, y: cy };
            bestDist = d;
          }
        }
      }
      if (best !== null) {
        return best;
      }
    }
    return null;
  };
  return (
    scanRing(false) ??
    (allowMountain ? scanRing(true) : null) ??
    resolveDoorwayDropTile(map, buildingX, buildingY, allowMountain)
  );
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
  const allowMountain = isFoodMine(building.kind) || Pathfinder.isMountainTile(map, building.x, building.y);
  const drop = resolveDoorwayDropTile(map, building.x, building.y, allowMountain);
  let deposited = false;

  if (unit.pendingWorkshopOutputs && unit.pendingWorkshopOutputs.length > 0) {
    for (const out of unit.pendingWorkshopOutputs) {
      const disc = out.resource as number;
      building.outputBuffer[disc] += out.amount;
      while (building.outputBuffer[disc] > 0) {
        const transferred = economy.addResource(out.resource, 1, building.ownerId);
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
    economy.addResource(res, unit.carrying.amount, building.ownerId);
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
  nation: BuildingSpriteNation = 'romans',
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

  const allowMountain = isFoodMine(building.kind) || Pathfinder.isMountainTile(map, building.x, building.y);
  const layout = getBuildingWorkLayout(building.kind, nation);
  const slotIdx = Math.max(0, building.assignedSettlers.indexOf(unit.id));
  const slotOffX = slotIdx * 0.14;
  const slotOffY = slotIdx * 0.10;
  const doorThresholdX = building.x + layout.doorThreshold.dx;
  const doorThresholdY = building.y + layout.doorThreshold.dy;
  const doorFrontX = building.x + layout.doorFront.dx;
  const doorFrontY = building.y + layout.doorFront.dy;
  const inputX = building.x + layout.inputPile.dx + slotOffX;
  const inputY = building.y + layout.inputPile.dy + slotOffY;
  const dropTile = resolveDoorwayDropTile(map, building.x, building.y, allowMountain);

  const outputs = economy.getBuildingOutputs(building.kind);
  const outputPileFull =
    outputs.length > 0 &&
    !job?.plantsTree &&
    (isFoodMine(building.kind)
      ? economy.logistics.getStackCountNear(dropTile.x, dropTile.y, 1.1)
      : economy.logistics.getStackCountNear(building.x, building.y, 2.5)) >= Economy.BUILDING_OUTPUT_LIMIT;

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
    const goalNode = findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y, allowMountain);
    const dist = Math.hypot(unit.x - doorFrontX, unit.y - doorFrontY);
    const arrivedAtGoal =
      Math.hypot(unit.x - goalNode.x, unit.y - goalNode.y) <= 0.65 &&
      (!allowMountain || Math.hypot(unit.x - building.x, unit.y - building.y) <= 2.95);
    if (dist <= 1.8 || arrivedAtGoal) {
      unit.path = null;
      unit.carrying = null;
      unit.workTool = null;
      unit.workPhase = 'walking_to_door';
      unit.workTimer = DOOR_ANIM_TICKS;
    } else if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const canClimb = allowMountain || Pathfinder.isMountainTile(map, unit.x, unit.y);
      const startNode = findPassableStartNear(map, unit.x, unit.y, Math.round(unit.x), Math.round(unit.y), canClimb);
      if (startNode.x === goalNode.x && startNode.y === goalNode.y) {
        unit.path = null;
        unit.carrying = null;
        unit.workTool = null;
        unit.workPhase = 'walking_to_door';
        unit.workTimer = DOOR_ANIM_TICKS;
      } else {
        const path = Pathfinder.findPath(map, startNode, goalNode, canClimb);
        const trimmed = path ? Pathfinder.trimStart(path, unit.x, unit.y) : null;
        if (trimmed && trimmed.len() > 0) {
          unit.moveAlong(trimmed);
          unit.state = UnitState.Moving;
        } else if (!allowMountain || Math.hypot(unit.x - building.x, unit.y - building.y) <= 2.95) {
          unit.path = null;
          unit.carrying = null;
          unit.workTool = null;
          unit.workPhase = 'walking_to_door';
          unit.workTimer = DOOR_ANIM_TICKS;
        }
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
        building.kind,
        building.ownerId,
      );
      if (!site) {
        unit.workTimer = 12;
        return true;
      }
      unit.workStandX = site.standX;
      unit.workStandY = site.standY;
      unit.workTargetX = site.aimX;
      unit.workTargetY = site.aimY;
      unit.workSiteX = site.siteX;
      unit.workSiteY = site.siteY;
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
      const path = Pathfinder.findPath(map, startTile, { x: Math.round(sx), y: Math.round(sy) });
      unit.workPhase = 'walking_to_site';
      if (path) {
        unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y));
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
    const plan = inspectWorkshopInputs(building, economy);
    if (unit.workTimer > 0) {
      if (unit.actionCue !== 'pick_up') {
        unit.startActionCue('pick_up', unit.workTimer, plan?.primaryInput ?? null, inputX, inputY);
      }
      unit.workTimer--;
      return true;
    }

    if (!plan) {
      unit.clearActionCue();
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
    unit.clearActionCue();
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
      const arrived = stepTowardLocal(unit, sx, sy);
      if (arrived) {
        const siteX = unit.workSiteX ?? Math.round(unit.workTargetX ?? sx);
        const siteY = unit.workSiteY ?? Math.round(unit.workTargetY ?? sy);
        let stillValid = true;
        if (building.kind === BuildingType.Woodcutter) {
          const t = map.worldResources.getTreeAt(map, siteX, siteY);
          stillValid = t !== null && t.stage === 'mature';
        } else if (job.plantsTree) {
          stillValid = map.worldResources.canPlantSapling(map, siteX, siteY, building.ownerId);
        } else if (building.kind === BuildingType.Stonecutter) {
          stillValid = map.worldResources.getStoneAt(map, siteX, siteY) !== null;
        }
        if (!stillValid) {
          unit.workTool = null;
          unit.carrying = null;
          unit.workPhase = 'returning';
          return true;
        }

        unit.state = UnitState.Working;
        unit.workPhase = 'working';
        unit.workTimer = job.workTicks;
        unit.targetX = unit.workTargetX ?? sx;
        unit.targetY = unit.workTargetY ?? sy;
        building.activelyProducing = true;
      } else {
        unit.targetX = sx;
        unit.targetY = sy;
      }
      return true;
    }

    if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const startNode = findPassableStartNear(map, unit.x, unit.y, Math.round(unit.x), Math.round(unit.y));
      const path = Pathfinder.findPath(
        map,
        startNode,
        { x: Math.round(sx), y: Math.round(sy) },
      );
      if (path) {
        unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y));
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
      const siteX = unit.workSiteX ?? Math.round(tx);
      const siteY = unit.workSiteY ?? Math.round(ty);
      unit.targetX = tx;
      unit.targetY = ty;

      if (unit.workTimer > 0 && unit.workTimer % 7 === 0) {
        events.push({ type: 'work_chips', x: tx, y: ty, kind: job.chipKind });
      }
      if (unit.workTimer > 0) {
        unit.workTimer--;
        return true;
      }

      let harvested = job.resource !== null;
      if (building.kind === BuildingType.Woodcutter) {
        const felled = map.worldResources.fellTree(map, siteX, siteY);
        if (felled) {
          const fallDir: 1 | -1 = (unit.x - unit.y) < (felled.trunkX - felled.trunkY) ? 1 : -1;
          events.push({
            type: 'tree_fall',
            x: felled.trunkX,
            y: felled.trunkY,
            fallDir,
            treeKind: felled.kind,
          });
          harvested = true;
        } else {
          harvested = false;
        }
      } else if (job.plantsTree) {
        const planted = map.worldResources.plantSapling(map, siteX, siteY, building.ownerId);
        if (planted) {
          events.push({ type: 'tree_plant', x: planted.trunkX, y: planted.trunkY });
        }
        harvested = false;
      } else if (building.kind === BuildingType.Stonecutter) {
        const quarried = map.worldResources.quarryStone(map, siteX, siteY, 1);
        if (quarried && quarried.extracted > 0) {
          events.push({ type: 'work_chips', x: siteX, y: siteY, kind: 'stone' });
          harvested = true;
        } else {
          harvested = false;
        }
      }

      unit.lastHarvestX = siteX;
      unit.lastHarvestY = siteY;
      unit.workTool = null;
      building.activelyProducing = false;
      building.productionProgress = 1;
      unit.carrying = harvested && job.resource !== null ? { resource: job.resource, amount: 1 } : null;
      unit.workPhase = 'returning';

      const goalNode = unit.carrying
        ? dropTile
        : findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const startBack = findPassableStartNear(map, unit.x, unit.y, Math.round(unit.x), Math.round(unit.y));
      const path = Pathfinder.findPath(
        map,
        startBack,
        goalNode,
      );
      if (path) {
        unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y));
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

    const goalNode = unit.carrying
      ? dropTile
      : findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);

    const handleArrival = (): void => {
      unit.path = null;
      if (unit.carrying) {
        const dropStand = computeDepositStandPos(dropTile.x, dropTile.y, unit.x, unit.y);
        const arrived = stepTowardLocal(unit, dropStand.x, dropStand.y);
        if (arrived) {
          const dropRes = unit.carrying.resource;
          unit.state = UnitState.Idle;
          unit.workPhase = 'depositing';
          unit.workTimer = DEPOSIT_PAUSE_TICKS - 1;
          unit.startActionCue('put_down', DEPOSIT_PAUSE_TICKS, dropRes, dropTile.x, dropTile.y);
        } else {
          unit.targetX = dropTile.x;
          unit.targetY = dropTile.y;
        }
      } else {
        unit.workPhase = 'walking_to_door';
        unit.workTimer = DOOR_ANIM_TICKS;
      }
    };

    if (unit.carrying) {
      const dropStand = computeDepositStandPos(dropTile.x, dropTile.y, unit.x, unit.y);
      const dist = Math.hypot(unit.x - dropStand.x, unit.y - dropStand.y);
      const goalDist = Math.hypot(unit.x - goalNode.x, unit.y - goalNode.y);
      if (dist <= 1.25 || goalDist <= 0.65) {
        handleArrival();
        return true;
      }
    } else {
      const dist = Math.hypot(unit.x - doorFrontX, unit.y - doorFrontY);
      const goalDist = Math.hypot(unit.x - goalNode.x, unit.y - goalNode.y);
      if (dist <= 1.35 || goalDist <= 0.65) {
        handleArrival();
        return true;
      }
    }

    if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
      const startNode = findPassableStartNear(map, unit.x, unit.y, Math.round(unit.x), Math.round(unit.y));
      if (startNode.x === goalNode.x && startNode.y === goalNode.y) {
        handleArrival();
        return true;
      }
      const path = Pathfinder.findPath(map, startNode, goalNode);
      const trimmed = path ? Pathfinder.trimStart(path, unit.x, unit.y) : null;
      if (trimmed && trimmed.len() > 0) {
        unit.moveAlong(trimmed);
        unit.state = UnitState.Moving;
      } else {
        handleArrival();
      }
    }
    return true;
  }

  // ── Phase: Workshop Worker Carrying Output Out Front ('carrying_output') ─────
  if (unit.workPhase === 'carrying_output') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;

    const dropStand = computeDepositStandPos(dropTile.x, dropTile.y, unit.x, unit.y);
    const arrived = stepTowardLocal(unit, dropStand.x, dropStand.y);
    if (!arrived) return true;

    const outRes = unit.carrying?.resource ?? unit.pendingWorkshopOutputs?.[0]?.resource ?? null;
    unit.state = UnitState.Idle;
    unit.workPhase = 'depositing';
    unit.workTimer = DEPOSIT_PAUSE_TICKS - 1;
    unit.startActionCue('put_down', DEPOSIT_PAUSE_TICKS, outRes, dropTile.x, dropTile.y);
    return true;
  }

  // ── Phase: Putting Output Down On Front Pile ('depositing') ──────────────────
  if (unit.workPhase === 'depositing') {
    unit.isInsideBuilding = false;
    building.workerInside = false;
    unit.workTool = null;
    unit.state = UnitState.Idle;

    const hasPendingLoot = Boolean(
      unit.carrying || (unit.pendingWorkshopOutputs && unit.pendingWorkshopOutputs.length > 0),
    );
    if (hasPendingLoot) {
      const dropRes = unit.carrying?.resource ?? unit.pendingWorkshopOutputs?.[0]?.resource ?? null;
      if (unit.actionCue !== 'put_down') {
        unit.startActionCue(
          'put_down',
          Math.max(2, unit.workTimer || DEPOSIT_PAUSE_TICKS),
          dropRes,
          dropTile.x,
          dropTile.y,
        );
      }
      if (unit.workTimer <= Math.floor(DEPOSIT_PAUSE_TICKS / 2)) {
        depositProductionLoot(unit, building, economy, map, events);
      }
    }

    if (unit.workTimer > 0) {
      unit.workTimer--;
      return true;
    }

    unit.clearActionCue();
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

export type ProductionActivityState = 'producing' | 'idle' | 'paused' | 'stalled';

export interface ProductionSlotInfo {
  resource: ResourceType;
  stored: number;
  capacity: number;
  requiredPerCycle: number;
}

export interface BuildingProductionInfo {
  activityState: ProductionActivityState;
  status: BuildingHealthStatus;
  /** Cycle completion in [0..1] (0 when idle/paused/stalled). */
  progress: number;
  /** Estimated real-time seconds until next output is placed out front, or null when idle/paused/stalled. */
  nextReadySeconds: number | null;
  inputs: ProductionSlotInfo[];
  outputs: ProductionSlotInfo[];
  outputLimit: number;
  outputTotalStored: number;
}

function localWalkTicksEstimate(ax: number, ay: number, bx: number, by: number): number {
  const dist = Math.hypot(bx - ax, by - ay);
  return dist <= 0.14 ? 1 : Math.max(1, Math.ceil(dist / LOCAL_WALK_STEP));
}

/**
 * Compute live production telemetry (input storage, output storage, active vs. idle/stalled state,
 * cycle progress, and estimated seconds until the next product is deposited out front).
 * Returns null for non-production buildings or buildings still under construction.
 */
export function computeBuildingProductionInfo(
  building: BuildingData,
  economy: Economy,
  map: GameMap,
  units: ReadonlyArray<Unit>,
  status: BuildingHealthStatus,
  secondsPerTick: number,
  gamePaused = false,
  nation: BuildingSpriteNation = 'romans',
): BuildingProductionInfo | null {
  if (building.constructionProgress < 1.0 || !isWorkerActivityBuilding(building.kind)) {
    return null;
  }

  const reqInputs = economy.getBuildingInputs(building.kind);
  const reqOutputs = economy.getBuildingOutputs(building.kind);

  // Build input storage slots (food mines accept any MINE_FOODS with favorite capped at 2)
  const inputs: ProductionSlotInfo[] = [];
  if (isFoodMine(building.kind)) {
    const fav = getMineFavoriteFood(building.kind);
    inputs.push({
      resource: fav,
      stored: building.inputBuffer[fav as number] ?? 0,
      capacity: 2,
      requiredPerCycle: 1,
    });
    for (const alt of MINE_FOODS) {
      if (alt === fav) continue;
      const altStored = building.inputBuffer[alt as number] ?? 0;
      if (altStored > 0) {
        inputs.push({
          resource: alt,
          stored: altStored,
          capacity: 2,
          requiredPerCycle: 1,
        });
      }
    }
  } else {
    for (const inp of reqInputs) {
      inputs.push({
        resource: inp.resource,
        stored: building.inputBuffer[inp.resource as number] ?? 0,
        capacity: Math.max(inp.amount, 2),
        requiredPerCycle: inp.amount,
      });
    }
  }

  const allowMountain = isFoodMine(building.kind) || Pathfinder.isMountainTile(map, building.x, building.y);
  const dropTile = resolveDoorwayDropTile(map, building.x, building.y, allowMountain);

  // Build output storage slots (front ground items near drop tile for mines, 2.5 tiles for others)
  const allItems = economy.logistics.getItems();
  const outputs: ProductionSlotInfo[] = reqOutputs.map((out) => {
    let nearCount = 0;
    const countX = isFoodMine(building.kind) ? dropTile.x : building.x;
    const countY = isFoodMine(building.kind) ? dropTile.y : building.y;
    const countRadius = isFoodMine(building.kind) ? 1.1 : 2.5;
    for (const it of allItems) {
      if (it.type === out.resource && Math.hypot(it.x - countX, it.y - countY) <= countRadius) {
        nearCount++;
      }
    }
    const buffered = building.outputBuffer[out.resource as number] ?? 0;
    return {
      resource: out.resource,
      stored: nearCount + buffered,
      capacity: Economy.BUILDING_OUTPUT_LIMIT,
      requiredPerCycle: out.amount,
    };
  });
  const outputTotalStored = outputs.reduce((sum, slot) => sum + slot.stored, 0);

  if (!building.isActive || status === 'paused') {
    return {
      activityState: 'paused',
      status: 'paused',
      progress: 0,
      nextReadySeconds: null,
      inputs,
      outputs,
      outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
      outputTotalStored,
    };
  }

  if (status === 'target_met') {
    return {
      activityState: 'stalled',
      status: 'target_met',
      progress: 0,
      nextReadySeconds: null,
      inputs,
      outputs,
      outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
      outputTotalStored,
    };
  }

  const workers = units.filter((u) => building.assignedSettlers.includes(u.id) && u.hp > 0);
  const worker =
    workers.find(
      (u) =>
        u.workPhase !== 'inside' &&
        u.workPhase !== 'idle' &&
        u.workPhase !== 'walking_to_door' &&
        u.workPhase !== 'entering_door' &&
        u.workPhase !== 'closing_door_in',
    ) ??
    workers.find((u) => u.workPhase !== 'idle') ??
    workers[0] ??
    null;

  const job = FIELD_JOBS[building.kind];
  const layout = getBuildingWorkLayout(building.kind, nation);
  const slotIdx = worker ? Math.max(0, building.assignedSettlers.indexOf(worker.id)) : 0;
  const slotOffX = slotIdx * 0.14;
  const slotOffY = slotIdx * 0.10;
  const doorThresholdX = building.x + layout.doorThreshold.dx;
  const doorThresholdY = building.y + layout.doorThreshold.dy;
  const doorFrontX = building.x + layout.doorFront.dx;
  const doorFrontY = building.y + layout.doorFront.dy;
  const inputX = building.x + layout.inputPile.dx + slotOffX;
  const inputY = building.y + layout.inputPile.dy + slotOffY;

  const safeSecPerTick = Math.max(0.05, secondsPerTick);
  const toSeconds = (ticks: number): number | null =>
    gamePaused ? null : Math.max(0, Math.round(ticks * safeSecPerTick));

  if (worker) {
    if (job) {
      const startTile = findPassableStartNear(map, doorFrontX, doorFrontY, building.x, building.y);
      const hasAssignedStand =
        worker.workStandX !== null &&
        worker.workStandY !== null &&
        (worker.workPhase === 'opening_door_out' ||
          worker.workPhase === 'exiting_door' ||
          worker.workPhase === 'walking_to_site' ||
          worker.workPhase === 'working' ||
          worker.workPhase === 'returning');
      const site = hasAssignedStand
        ? { standX: worker.workStandX!, standY: worker.workStandY! }
        : findNearestFieldWorkSite(
            map,
            building.workCenterX ?? building.x,
            building.workCenterY ?? building.y,
            startTile.x,
            startTile.y,
            job.targetTerrain,
            job.searchRadius,
            null,
            null,
            building.kind,
            building.ownerId,
          );

      const speedPerTick = Math.max(0.05, worker.getSpeed() * 0.1);
      const exitStep = localWalkTicksEstimate(doorThresholdX, doorThresholdY, doorFrontX, doorFrontY);
      const standX = site ? site.standX : building.x;
      const standY = site ? site.standY : building.y;
      const toSiteTicks = Math.ceil(Math.hypot(standX - startTile.x, standY - startTile.y) / speedPerTick);
      const workTicks = job.workTicks + 1;
      const returnTicks = job.plantsTree
        ? 0
        : Math.ceil(Math.hypot(dropTile.x - standX, dropTile.y - standY) / speedPerTick) + 1;
      const fullCycleTicks = DOOR_ANIM_TICKS + exitStep + toSiteTicks + workTicks + returnTicks;

      const phase = worker.workPhase;
      let midRem: number | null = null;
      if (phase === 'opening_door_out') {
        midRem = Math.max(1, worker.workTimer) + exitStep + toSiteTicks + workTicks + returnTicks;
      } else if (phase === 'exiting_door') {
        midRem =
          localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY) +
          toSiteTicks +
          workTicks +
          returnTicks;
      } else if (phase === 'walking_to_site') {
        const remDist =
          worker.path && !worker.path.isEmpty()
            ? Math.max(1, worker.path.len())
            : Math.hypot(standX - worker.x, standY - worker.y);
        midRem = Math.ceil(remDist / speedPerTick) + workTicks + returnTicks;
      } else if (phase === 'working') {
        midRem = worker.workTimer + 1 + returnTicks;
      } else if (phase === 'returning' && (worker.carrying !== null || job.plantsTree)) {
        if (job.plantsTree) {
          midRem = null;
        } else {
          const retDist =
            worker.path && !worker.path.isEmpty()
              ? Math.max(1, worker.path.len())
              : Math.hypot(dropTile.x - worker.x, dropTile.y - worker.y);
          midRem = Math.max(1, Math.ceil(retDist / speedPerTick)) + 1;
        }
      } else if (phase === 'depositing' && worker.carrying !== null) {
        midRem = 1;
      }

      if (midRem !== null) {
        const progress = Math.max(0.02, Math.min(1, 1 - midRem / Math.max(1, fullCycleTicks)));
        return {
          activityState: 'producing',
          status: 'working',
          progress,
          nextReadySeconds: toSeconds(midRem),
          inputs,
          outputs,
          outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
          outputTotalStored,
        };
      }

      if (status !== 'working') {
        return {
          activityState: 'stalled',
          status,
          progress: 0,
          nextReadySeconds: null,
          inputs,
          outputs,
          outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
          outputTotalStored,
        };
      }

      if (!site || phase === 'idle' || (phase === 'returning' && !worker.carrying)) {
        return {
          activityState: 'idle',
          status: 'working',
          progress: 0,
          nextReadySeconds: null,
          inputs,
          outputs,
          outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
          outputTotalStored,
        };
      }

      // Worker is in post-deposit return or inside resting while harvestable sites exist
      let untilStartTicks = worker.workTimer + 1;
      const doorInStep = localWalkTicksEstimate(doorFrontX, doorFrontY, doorThresholdX, doorThresholdY);
      if (phase === 'depositing') {
        untilStartTicks =
          worker.workTimer +
          1 +
          localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY) +
          DOOR_ANIM_TICKS +
          doorInStep +
          DOOR_ANIM_TICKS +
          layout.restTicks +
          1;
      } else if (phase === 'walking_to_door') {
        untilStartTicks =
          localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY) +
          Math.max(0, worker.workTimer) +
          doorInStep +
          DOOR_ANIM_TICKS +
          layout.restTicks +
          1;
      } else if (phase === 'entering_door') {
        untilStartTicks =
          localWalkTicksEstimate(worker.x, worker.y, doorThresholdX, doorThresholdY) +
          DOOR_ANIM_TICKS +
          layout.restTicks +
          1;
      } else if (phase === 'closing_door_in') {
        untilStartTicks = Math.max(0, worker.workTimer) + layout.restTicks + 1;
      }

      return {
        activityState: 'producing',
        status: 'working',
        progress: 0,
        nextReadySeconds: toSeconds(untilStartTicks + fullCycleTicks),
        inputs,
        outputs,
        outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
        outputTotalStored,
      };
    }

    // ── Workshop / Mine ─────────────────────────────────────────────────────
    const hasInputs = reqInputs.length > 0 || isFoodMine(building.kind);
    const hasPlanReady = inspectWorkshopInputs(building, economy) !== null;
    const exitStep = localWalkTicksEstimate(doorThresholdX, doorThresholdY, doorFrontX, doorFrontY);
    const fetchTicks = hasInputs
      ? localWalkTicksEstimate(doorFrontX, doorFrontY, inputX, inputY) + 3
      : 0;
    const afterFetchX = hasInputs ? inputX : doorFrontX;
    const afterFetchY = hasInputs ? inputY : doorFrontY;
    const stX = layout.station !== null ? building.x + layout.station.dx + slotOffX : doorFrontX;
    const stY = layout.station !== null ? building.y + layout.station.dy + slotOffY : doorFrontY;
    const doorInStep = localWalkTicksEstimate(doorFrontX, doorFrontY, doorThresholdX, doorThresholdY);
    const toStationTicks =
      layout.station !== null
        ? localWalkTicksEstimate(afterFetchX, afterFetchY, stX, stY)
        : localWalkTicksEstimate(afterFetchX, afterFetchY, doorFrontX, doorFrontY) +
          DOOR_ANIM_TICKS +
          doorInStep;
    const workTicks = layout.workTicks + 1;
    const carryFromStationTicks =
      layout.station !== null
        ? localWalkTicksEstimate(stX, stY, dropTile.x, dropTile.y) + 1
        : DOOR_ANIM_TICKS +
          exitStep +
          localWalkTicksEstimate(doorFrontX, doorFrontY, dropTile.x, dropTile.y) +
          1;
    const fullCycleTicks =
      DOOR_ANIM_TICKS + exitStep + fetchTicks + toStationTicks + workTicks + carryFromStationTicks;

    const phase = worker.workPhase;
    const hasPendingOutputs = Boolean(worker.pendingWorkshopOutputs && worker.pendingWorkshopOutputs.length > 0);
    const hasPendingInputs = Boolean(worker.pendingWorkshopInputs && worker.pendingWorkshopInputs.length > 0);
    let midRem: number | null = null;

    if (phase === 'opening_door_out') {
      if (hasPendingOutputs) {
        midRem =
          Math.max(1, worker.workTimer) +
          exitStep +
          localWalkTicksEstimate(doorFrontX, doorFrontY, dropTile.x, dropTile.y) +
          1;
      } else if (hasPlanReady) {
        midRem =
          Math.max(1, worker.workTimer) +
          exitStep +
          fetchTicks +
          toStationTicks +
          workTicks +
          carryFromStationTicks;
      }
    } else if (phase === 'exiting_door') {
      const toFront = localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY);
      if (hasPendingOutputs) {
        midRem = toFront + localWalkTicksEstimate(doorFrontX, doorFrontY, dropTile.x, dropTile.y) + 1;
      } else if (hasPlanReady || !hasInputs) {
        midRem = toFront + fetchTicks + toStationTicks + workTicks + carryFromStationTicks;
      }
    } else if (phase === 'fetching_input' && hasPlanReady) {
      midRem =
        localWalkTicksEstimate(worker.x, worker.y, inputX, inputY) +
        worker.workTimer +
        1 +
        toStationTicks +
        workTicks +
        carryFromStationTicks;
    } else if (phase === 'walking_to_station' && (hasPendingInputs || hasPendingOutputs || !hasInputs)) {
      if (layout.station !== null && !worker.workshopIndoorWork) {
        midRem =
          localWalkTicksEstimate(worker.x, worker.y, stX, stY) + workTicks + carryFromStationTicks;
      } else {
        const atFront = Math.hypot(worker.x - doorFrontX, worker.y - doorFrontY) <= 0.14;
        const toFront = atFront ? 0 : localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY);
        midRem =
          toFront +
          Math.max(0, worker.workTimer) +
          doorInStep +
          workTicks +
          carryFromStationTicks;
      }
    } else if (phase === 'working') {
      midRem = worker.workTimer + 1 + carryFromStationTicks;
    } else if (phase === 'carrying_output') {
      midRem = localWalkTicksEstimate(worker.x, worker.y, dropTile.x, dropTile.y) + 1;
    } else if (phase === 'depositing' && (worker.carrying !== null || hasPendingOutputs)) {
      midRem = 1;
    }

    if (midRem !== null) {
      const progress = Math.max(0.02, Math.min(1, 1 - midRem / Math.max(1, fullCycleTicks)));
      return {
        activityState: 'producing',
        status: 'working',
        progress,
        nextReadySeconds: toSeconds(midRem),
        inputs,
        outputs,
        outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
        outputTotalStored,
      };
    }

    if (status !== 'working') {
      return {
        activityState: 'stalled',
        status,
        progress: 0,
        nextReadySeconds: null,
        inputs,
        outputs,
        outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
        outputTotalStored,
      };
    }

    if (phase === 'idle') {
      return {
        activityState: 'idle',
        status: 'working',
        progress: 0,
        nextReadySeconds: null,
        inputs,
        outputs,
        outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
        outputTotalStored,
      };
    }

    let untilStartTicks = worker.workTimer + 1;
    if (phase === 'depositing') {
      untilStartTicks =
        worker.workTimer +
        1 +
        localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY) +
        DOOR_ANIM_TICKS +
        doorInStep +
        DOOR_ANIM_TICKS +
        layout.restTicks +
        1;
    } else if (phase === 'walking_to_door') {
      untilStartTicks =
        localWalkTicksEstimate(worker.x, worker.y, doorFrontX, doorFrontY) +
        Math.max(0, worker.workTimer) +
        doorInStep +
        DOOR_ANIM_TICKS +
        layout.restTicks +
        1;
    } else if (phase === 'entering_door') {
      untilStartTicks =
        localWalkTicksEstimate(worker.x, worker.y, doorThresholdX, doorThresholdY) +
        DOOR_ANIM_TICKS +
        layout.restTicks +
        1;
    } else if (phase === 'closing_door_in') {
      untilStartTicks = Math.max(0, worker.workTimer) + layout.restTicks + 1;
    }

    return {
      activityState: 'producing',
      status: 'working',
      progress: 0,
      nextReadySeconds: toSeconds(untilStartTicks + fullCycleTicks),
      inputs,
      outputs,
      outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
      outputTotalStored,
    };
  }

  if (status !== 'working') {
    return {
      activityState: 'stalled',
      status,
      progress: 0,
      nextReadySeconds: null,
      inputs,
      outputs,
      outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
      outputTotalStored,
    };
  }

  return {
    activityState: 'idle',
    status: 'working',
    progress: 0,
    nextReadySeconds: null,
    inputs,
    outputs,
    outputLimit: Economy.BUILDING_OUTPUT_LIMIT,
    outputTotalStored,
  };
}
