/**
 * S4WN v2 — Roman Vertical Slice Skirmish Setup
 *
 * Pure, deterministic match initialization for Milestone 1:
 * Player 1 (Romans) in the SW vs Player 2 (Enemy Outpost) in the NE.
 */

import { Map as GameMap } from './Map';
import { GameLoop } from './GameLoop';
import { Economy, BuildingData } from './Economy';
import { BuildingType, ResourceType, RESOURCE_COUNT, maxHp, maxSettlers } from '../economy/types';
import { Terrain, UnitKind, UnitStance } from './types';
import { carveScenicRiver } from './ScenicFeatures';
import {
  ScenarioId,
  CustomMapPayload,
  applyScenarioGeography,
  applyCustomMapToGameMap,
} from './ScenarioPresets';

export const PLAYER_ID = 1;
export const ENEMY_ID = 2;

export type MatchOutcome = 'playing' | 'victory' | 'defeat';
export type SkirmishNation = 'romans' | 'vikings' | 'mayans' | 'trojans' | 'dark';

export interface SkirmishConfig {
  width: number;
  height: number;
  nation?: SkirmishNation;
  scenario?: ScenarioId;
  customMap?: CustomMapPayload;
}

const DEFAULT_CONFIG: SkirmishConfig = {
  width: 80,
  height: 80,
  nation: 'romans',
};

function addCompletedBuilding(
  eco: Economy,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
): BuildingData {
  const hp = maxHp(kind);
  const b: BuildingData = {
    index: eco.nextBuildingIndex++,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress: 1.0,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
  };
  eco.buildings.push(b);
  return b;
}

/**
 * Create a balanced, playable 80x80 skirmish match for any of the 5 factions:
 * - Guaranteed flat grass clearing for Player 1 (SW) with nearby forest & mountain
 * - Enemy outpost in NE with Castle, GuardTower, and defending garrison
 */
export function createRomanSkirmish(config: SkirmishConfig = DEFAULT_CONFIG): GameLoop {
  const nation = config.nation ?? 'romans';
  const w = config.customMap?.width ?? config.width;
  const h = config.customMap?.height ?? config.height;
  const map = new GameMap(w, h, 'demo');
  if (config.customMap) {
    applyCustomMapToGameMap(map, config.customMap);
  } else {
    carveSkirmishGeography(map);
    if (config.scenario) {
      applyScenarioGeography(map, config.scenario);
    }
  }

  const loop = new GameLoop(map);
  loop.territoryManager.currentNationId = PLAYER_ID;

  // Player 1 starting stockpile tailored to chosen nation
  const eco = loop.economy;
  eco.resources[ResourceType.Wood] = 24;
  eco.resources[ResourceType.Planks] = 16;
  eco.resources[ResourceType.Stone] = 20;
  eco.resources[ResourceType.Bread] = 10;
  eco.resources[ResourceType.Tools] = 8;
  eco.resources[ResourceType.IronIngots] = 4;
  eco.resources[ResourceType.Coal] = 4;
  eco.resources[ResourceType.Weapons] = 4;

  if (nation === 'vikings') {
    eco.resources[ResourceType.Wood] = 32;
    eco.resources[ResourceType.Planks] = 22;
    eco.resources[ResourceType.Stone] = 14;
    eco.resources[ResourceType.Bread] = 8;
    eco.resources[ResourceType.Honey] = 6;
    eco.resources[ResourceType.Mead] = 4;
  } else if (nation === 'mayans') {
    eco.resources[ResourceType.Stone] = 28;
    eco.resources[ResourceType.Gold] = 8;
    eco.resources[ResourceType.Planks] = 18;
  } else if (nation === 'trojans') {
    eco.resources[ResourceType.Stone] = 24;
    eco.resources[ResourceType.Sulfur] = 6;
    eco.resources[ResourceType.Weapons] = 6;
  } else if (nation === 'dark') {
    eco.resources[ResourceType.Stone] = 26;
    eco.resources[ResourceType.Coal] = 10;
    eco.resources[ResourceType.Weapons] = 6;
  }

  // ── Player 1 (Romans / Vikings) — SW quadrant ───────────────────────
  const px = Math.floor(map.width * 0.28);
  const py = Math.floor(map.height * 0.28);
  addCompletedBuilding(eco, BuildingType.Castle, px, py, PLAYER_ID);

  // Physical starting supply crates beside the Castle for carriers & visual life
  for (let i = 0; i < 4; i++) {
    eco.logistics.spawnItem(ResourceType.Planks, px - 2, py - 1);
    eco.logistics.spawnItem(ResourceType.Stone, px - 1, py - 2);
  }

  // Starting settlers (14 Settlers + 4 Workers = 18 civilians) & small escort
  const pUnits: Array<[UnitKind, number, number]> = [
    [UnitKind.Settler, px + 2, py + 1],
    [UnitKind.Settler, px + 3, py + 1],
    [UnitKind.Settler, px + 2, py + 2],
    [UnitKind.Settler, px + 3, py + 2],
    [UnitKind.Settler, px + 1, py + 2],
    [UnitKind.Settler, px + 1, py + 3],
    [UnitKind.Settler, px + 2, py + 3],
    [UnitKind.Settler, px + 3, py + 3],
    [UnitKind.Settler, px - 1, py + 2],
    [UnitKind.Settler, px - 1, py + 3],
    [UnitKind.Settler, px + 2, py - 1],
    [UnitKind.Settler, px + 3, py - 1],
    [UnitKind.Settler, px + 2, py - 2],
    [UnitKind.Settler, px + 3, py - 2],
    [UnitKind.Worker, px - 2, py + 1],
    [UnitKind.Worker, px - 2, py + 2],
    [UnitKind.Worker, px - 3, py + 1],
    [UnitKind.Worker, px - 3, py + 2],
    [UnitKind.Pioneer, px + 4, py - 1],
    [UnitKind.Pioneer, px + 4, py + 0],
    [UnitKind.Swordsman, px + 3, py + 4],
    [UnitKind.Swordsman, px + 4, py + 4],
    [UnitKind.Bowman, px + 2, py + 4],
  ];
  for (const [kind, ux, uy] of pUnits) {
    const u = loop.unitManager.spawnUnit(kind, ux, uy);
    u.ownerId = PLAYER_ID;
    u.stance = kind === UnitKind.Swordsman || kind === UnitKind.Bowman
      ? UnitStance.Aggressive
      : UnitStance.Passive;
  }

  // ── Player 2 (Enemy Outpost) — NE quadrant ──────────────────────────
  const ex = Math.floor(map.width * 0.72);
  const ey = Math.floor(map.height * 0.72);
  addCompletedBuilding(eco, BuildingType.Castle, ex, ey, ENEMY_ID);
  addCompletedBuilding(eco, BuildingType.GuardTower, ex - 6, ey - 5, ENEMY_ID);

  const eUnits: Array<[UnitKind, number, number]> = [
    [UnitKind.Swordsman, ex - 4, ey - 4],
    [UnitKind.Swordsman, ex - 3, ey - 5],
    [UnitKind.Swordsman, ex - 2, ey - 2],
    [UnitKind.Bowman, ex - 5, ey - 3],
  ];
  for (const [kind, ux, uy] of eUnits) {
    const u = loop.unitManager.spawnUnit(kind, ux, uy);
    u.ownerId = ENEMY_ID;
    u.stance = UnitStance.StandGround;
  }

  // Compute initial territory & fog of war immediately
  loop.territoryManager.updateTerritory();
  loop.update(0.11); // Advance 1 tick so visibility & territory are populated

  return loop;
}

/**
 * Guarantee playable geography around both bases:
 * flat grass clearing, nearby forest grove, nearby mineral mountain, and a central river/lake.
 */
function carveSkirmishGeography(map: GameMap): void {
  const px = Math.floor(map.width * 0.28);
  const py = Math.floor(map.height * 0.28);
  const ex = Math.floor(map.width * 0.72);
  const ey = Math.floor(map.height * 0.72);

  // Clear flat grass around both castles
  paintCircle(map, px, py, 10, Terrain.Grass, 0);
  paintCircle(map, ex, ey, 10, Terrain.Grass, 0);

  // Forest grove west/north of Player 1 for Woodcutter/Forester
  paintCircle(map, px - 8, py + 7, 5, Terrain.Forest, 0);
  // Mountain ridge east of Player 1 for Coal/Iron/Gold mines
  paintCircle(map, px + 14, py - 4, 4, Terrain.Mountain, 3);
  // Second forest near enemy
  paintCircle(map, ex + 7, ey - 6, 4, Terrain.Forest, 0);

  // Ensure a walkable corridor across the center
  const cx = Math.floor(map.width / 2);
  const cy = Math.floor(map.height / 2);
  paintCircle(map, cx, cy, 4, Terrain.Water, -1);
  paintCircle(map, cx - 7, cy + 5, 5, Terrain.Grass, 0);
  paintCircle(map, cx + 7, cy - 5, 5, Terrain.Grass, 0);
  carveScenicRiver(map);
}

function paintCircle(
  map: GameMap,
  cx: number,
  cy: number,
  radius: number,
  terrain: Terrain,
  elevation: number,
): void {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = cx + dx;
      const y = cy + dy;
      const tile = map.get(x, y);
      if (!tile) continue;
      tile.terrain = terrain;
      tile.elevation = elevation;
    }
  }
}

/**
 * Recruit a unit for Player 1 from a completed Castle or Barracks.
 * Swordsman requires 1 Sword; Bowman requires 1 Bow; Pioneer & Worker are free.
 */
export function recruitPlayerUnit(
  loop: GameLoop,
  kind: UnitKind,
): { ok: boolean; reason?: string; unitId?: number } {
  const eco = loop.economy;
  const spawnBuilding = eco.getCompleteBuildings().find(
    b => b.ownerId === PLAYER_ID && (b.kind === BuildingType.Barracks || b.kind === BuildingType.Castle),
  );
  if (!spawnBuilding) {
    return { ok: false, reason: 'No completed Castle or Barracks available' };
  }

  if (kind === UnitKind.Swordsman || kind === UnitKind.Bowman) {
    if ((eco.resources[ResourceType.Weapons] ?? 0) < 1) {
      return { ok: false, reason: 'Requires 1 Weapon (build Weaponsmith)' };
    }
    eco.resources[ResourceType.Weapons] -= 1;
  } else if (kind === UnitKind.SquadLeader) {
    if ((eco.resources[ResourceType.Gold] ?? 0) < 1 || (eco.resources[ResourceType.Weapons] ?? 0) < 1) {
      return { ok: false, reason: 'Requires 1 Gold & 1 Weapon' };
    }
    eco.resources[ResourceType.Gold] -= 1;
    eco.resources[ResourceType.Weapons] -= 1;
  } else if (kind === UnitKind.WarMachine) {
    if ((eco.resources[ResourceType.Planks] ?? 0) < 3 || (eco.resources[ResourceType.IronIngots] ?? 0) < 2) {
      return { ok: false, reason: 'Requires 3 Planks & 2 Iron Ingots' };
    }
    eco.resources[ResourceType.Planks] -= 3;
    eco.resources[ResourceType.IronIngots] -= 2;
  } else if (kind === UnitKind.DonkeyCart) {
    if ((eco.resources[ResourceType.Planks] ?? 0) < 2 || (eco.resources[ResourceType.Tools] ?? 0) < 1) {
      return { ok: false, reason: 'Requires 2 Planks & 1 Tool' };
    }
    eco.resources[ResourceType.Planks] -= 2;
    eco.resources[ResourceType.Tools] -= 1;
  } else if (kind === UnitKind.Geologist) {
    if ((eco.resources[ResourceType.Tools] ?? 0) < 1) {
      return { ok: false, reason: 'Requires 1 Tool (build Toolsmith)' };
    }
    eco.resources[ResourceType.Tools] -= 1;
  }

  const angle = Math.random() * Math.PI * 2;
  const sx = Math.max(2, Math.min(loop.map.width - 3, Math.round(spawnBuilding.x + Math.cos(angle) * 2.5)));
  const sy = Math.max(2, Math.min(loop.map.height - 3, Math.round(spawnBuilding.y + Math.sin(angle) * 2.5)));
  const unit = loop.unitManager.spawnUnit(kind, sx, sy);
  unit.ownerId = PLAYER_ID;
  unit.stance = unit.canFight() ? UnitStance.Aggressive : UnitStance.Passive;
  if (kind === UnitKind.Geologist) {
    unit.workTool = 'hammer';
  }
  return { ok: true, unitId: unit.id };
}

/** Evaluate victory / defeat for Milestone 1 skirmish. */
export function checkMatchOutcome(loop: GameLoop): MatchOutcome {
  const playerCastles = loop.economy.buildings.filter(
    b => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle && b.hp > 0,
  );
  if (playerCastles.length === 0) return 'defeat';

  const enemySoldiers = loop.unitManager.getAliveUnits().filter(
    u => u.ownerId === ENEMY_ID && u.canFight(),
  );
  const enemyMilitaryBuildings = loop.economy.buildings.filter(
    b =>
      b.ownerId === ENEMY_ID &&
      (b.kind === BuildingType.Castle || b.kind === BuildingType.GuardTower) &&
      b.hp > 0,
  );

  // Victory when all enemy defenders are defeated or all enemy military buildings are destroyed
  if (enemySoldiers.length === 0 || enemyMilitaryBuildings.length === 0) {
    return 'victory';
  }
  return 'playing';
}
