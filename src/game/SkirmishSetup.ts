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
import { DifficultyLevel } from './EnemyAI';
import {
  VictoryConditionId,
  applySeededMapVariation,
  evaluateVictoryCondition,
} from './VictoryConditions';

export const PLAYER_ID = 1;
export const ENEMY_ID = 2;

export type MatchOutcome = 'playing' | 'victory' | 'defeat';
export type SkirmishNation = 'romans' | 'vikings' | 'mayans' | 'trojans' | 'dark';

export interface SkirmishConfig {
  width: number;
  height: number;
  nation?: SkirmishNation;
  difficulty?: DifficultyLevel;
  seed?: number;
  victoryMode?: VictoryConditionId;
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
  const w = config.width;
  const h = config.height;
  const map = new GameMap(w, h, 'demo');
  carveSkirmishGeography(map);
  if (typeof config.seed === 'number' && Number.isFinite(config.seed)) {
    applySeededMapVariation(map, config.seed);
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
  const p1Castle = addCompletedBuilding(eco, BuildingType.Castle, px, py, PLAYER_ID);

  // Starting Castle garrison (1 Swordsman + 1 Bowman = 2/6) so Castle banner & defense start active
  for (const kind of [UnitKind.Swordsman, UnitKind.Bowman]) {
    const g = loop.unitManager.spawnUnit(kind, p1Castle.x, p1Castle.y);
    g.ownerId = PLAYER_ID;
    g.stance = UnitStance.Defensive;
    eco.garrisonUnit(p1Castle.index, g.id);
    g.garrison(p1Castle.index);
  }

  // Physical starting supply crates beside the Castle for carriers & visual life
  for (let i = 0; i < 4; i++) {
    eco.logistics.spawnItem(ResourceType.Planks, px - 2, py - 1);
    eco.logistics.spawnItem(ResourceType.Stone, px - 1, py - 2);
  }

  // Starting settlers (19 Settlers + 4 Workers = 23 civilians) & small escort (+ 2 Castle garrison = 28)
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
    [UnitKind.Settler, px + 1, py - 2],
    [UnitKind.Settler, px + 0, py - 2],
    [UnitKind.Settler, px - 1, py - 2],
    [UnitKind.Settler, px - 2, py - 2],
    [UnitKind.Settler, px + 0, py + 3],
    [UnitKind.Worker, px - 2, py + 1],
    [UnitKind.Worker, px - 2, py + 2],
    [UnitKind.Worker, px - 3, py + 1],
    [UnitKind.Worker, px - 3, py + 2],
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
  const p2Castle = addCompletedBuilding(eco, BuildingType.Castle, ex, ey, ENEMY_ID);
  for (const kind of [UnitKind.Swordsman, UnitKind.Bowman]) {
    const g = loop.unitManager.spawnUnit(kind, p2Castle.x, p2Castle.y);
    g.ownerId = ENEMY_ID;
    g.stance = UnitStance.StandGround;
    eco.garrisonUnit(p2Castle.index, g.id);
    g.garrison(p2Castle.index);
  }
  const enemyTower = addCompletedBuilding(eco, BuildingType.GuardTower, ex - 6, ey - 5, ENEMY_ID);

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
  // Garrison 1 starting defender inside the enemy GuardTower so it holds territory
  const towerGuard = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyTower.x, enemyTower.y);
  towerGuard.ownerId = ENEMY_ID;
  towerGuard.stance = UnitStance.StandGround;
  eco.garrisonUnit(enemyTower.index, towerGuard.id);
  towerGuard.garrison(enemyTower.index);

  if (config.difficulty) {
    loop.enemyAI.setDifficulty(config.difficulty);
  }

  // Compute initial territory, housing sync & fog of war immediately
  loop.territoryManager.updateTerritory();
  loop.syncHousingPopulation();
  loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01); // Advance 1 tick so visibility & territory are populated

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

  // Accessible surface stone boulder clusters for Stonecutters near both clearings
  const boulderOffsets: Array<[number, number, 'rock_0' | 'rock_1']> = [
    [0, 0, 'rock_1'],
    [1, 0, 'rock_0'],
    [0, 1, 'rock_0'],
    [-1, 1, 'rock_1'],
    [1, -1, 'rock_0'],
  ];
  seedStoneCluster(map, px + 8, py - 2, boulderOffsets);
  seedStoneCluster(map, ex - 8, ey + 2, boulderOffsets);

  // Ensure walkable crossings and a gentle scenic stream across the center
  const cx = Math.floor(map.width / 2);
  const cy = Math.floor(map.height / 2);
  for (let i = 4; i < map.width - 4; i++) {
    const rx = i;
    const ry = Math.round(map.height - 1 - i + Math.sin(i * 0.16) * 3);
    // Leave wide walkable grass fords near the center crossings
    if (Math.abs(rx - cx) <= 6 || Math.abs(rx - cx) >= map.width * 0.34) continue;
    const tile = map.get(rx, ry);
    if (tile && tile.terrain !== Terrain.Mountain) {
      tile.terrain = Terrain.Water;
      tile.elevation = -1;
    }
  }
  paintCircle(map, cx, cy, 3, Terrain.Water, -1);
  paintCircle(map, cx - 7, cy + 5, 5, Terrain.Grass, 0);
  paintCircle(map, cx + 7, cy - 5, 5, Terrain.Grass, 0);
}

function seedStoneCluster(
  map: GameMap,
  cx: number,
  cy: number,
  offsets: ReadonlyArray<[number, number, 'rock_0' | 'rock_1']>,
): void {
  for (const [dx, dy, variant] of offsets) {
    const tx = cx + dx;
    const ty = cy + dy;
    const tile = map.get(tx, ty);
    if (tile && tile.terrain === Terrain.Grass) {
      map.worldResources.placeStoneDeposit(tx, ty, 6, variant);
    }
  }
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
 * Recruit a unit for Player 1.
 * Military units (Swordsman, Bowman, SquadLeader) strictly require a completed Barracks;
 * specialists (Geologist, Thief, Gardener) can spawn at Castle or Barracks.
 */
export function recruitPlayerUnit(
  loop: GameLoop,
  kind: UnitKind,
): { ok: boolean; reason?: string; unitId?: number } {
  const eco = loop.economy;
  const completeOwned = eco.getCompleteBuildings().filter(b => b.ownerId === PLAYER_ID);
  const isSoldier =
    kind === UnitKind.Swordsman || kind === UnitKind.Bowman || kind === UnitKind.SquadLeader;
  const barracks = completeOwned.find(b => b.kind === BuildingType.Barracks);
  const castle = completeOwned.find(b => b.kind === BuildingType.Castle);
  if (isSoldier && !barracks) {
    return { ok: false, reason: 'Requires a completed Barracks to recruit soldiers' };
  }
  const spawnBuilding = isSoldier ? barracks : (castle ?? barracks);
  if (!spawnBuilding) {
    return { ok: false, reason: 'No completed Castle or Barracks available' };
  }

  // Settlers IV rule: soldiers & specialists convert 1 Free Settler instead of spawning from thin air
  const needsSettlerConversion =
    kind === UnitKind.Swordsman ||
    kind === UnitKind.Bowman ||
    kind === UnitKind.SquadLeader ||
    kind === UnitKind.Geologist ||
    kind === UnitKind.Thief ||
    kind === UnitKind.Gardener;

  const freeSettler = needsSettlerConversion
    ? loop.unitManager.getAliveUnits().find(
        u =>
          u.ownerId === PLAYER_ID &&
          (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
          u.assignedBuilding === null &&
          u.constructionRole === null,
      )
    : undefined;

  if (needsSettlerConversion && !freeSettler) {
    return { ok: false, reason: 'Requires 1 free Settler (build Residence)' };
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
  } else if (kind === UnitKind.Geologist || kind === UnitKind.Thief || kind === UnitKind.Gardener) {
    if ((eco.resources[ResourceType.Tools] ?? 0) < 1) {
      return { ok: false, reason: 'Requires 1 Tool (build Toolsmith)' };
    }
    eco.resources[ResourceType.Tools] -= 1;
  }

  // Convert the chosen free Settler into the recruited soldier/specialist
  if (freeSettler) {
    const idx = loop.unitManager.units.findIndex(u => u.id === freeSettler.id);
    if (idx !== -1) loop.unitManager.units.splice(idx, 1);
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
  // March newly recruited soldiers to the Barracks rally point if configured
  if (
    unit.canFight() &&
    spawnBuilding.kind === BuildingType.Barracks &&
    spawnBuilding.workCenterX !== undefined &&
    spawnBuilding.workCenterY !== undefined
  ) {
    loop.unitManager.moveUnitTo(unit.id, spawnBuilding.workCenterX, spawnBuilding.workCenterY, loop.map);
  }
  return { ok: true, unitId: unit.id };
}

/** Evaluate victory / defeat for skirmish under the selected Victory Condition. */
export function checkMatchOutcome(
  loop: GameLoop,
  victoryMode: VictoryConditionId = 'domination',
): MatchOutcome {
  return evaluateVictoryCondition(victoryMode, loop).outcome;
}
