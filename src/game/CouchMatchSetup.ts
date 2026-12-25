/**
 * S4WN v3 — Couch Match Setup (2–4 Players + AI Bots + Teams)
 *
 * Pure, deterministic match factory supporting:
 * - Solo vs 1–3 AI opponents
 * - 2–4 Human Couch Co-op vs AI
 * - 2v2 Teams or 4-Player Free-For-All
 */

import { Map as GameMap } from './Map';
import { GameLoop } from './GameLoop';
import { BuildingData, Economy, STARTING_TOOLS } from './Economy';
import { BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../economy/types';
import { Terrain, UnitKind, UnitStance } from './types';
import { DifficultyLevel, EnemyAI } from './EnemyAI';
import { applySeededMapVariation } from './VictoryConditions';
import { spawnHQSpecialists } from './HQSpecialists';

export type SeatPlayerId = 1 | 2 | 3 | 4;
export type CouchNation = 'romans' | 'vikings' | 'mayans';

export interface CouchSeatConfig {
  playerId: SeatPlayerId;
  kind: 'human' | 'ai';
  nation: CouchNation;
  team: number; // players sharing a team number are Co-op Allies with shared vision
  difficulty?: DifficultyLevel;
  label?: string;
}

export interface CouchMatchConfig {
  width: number;
  height: number;
  seats: CouchSeatConfig[];
  localPlayerId?: SeatPlayerId;
  seed?: number;
}

function addBuilding(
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

function garrisonStartingSoldier(
  loop: GameLoop,
  building: BuildingData,
  kind: UnitKind,
  ownerId: number,
  stance: UnitStance,
): void {
  const u = loop.unitManager.spawnUnit(kind, building.x, building.y);
  u.ownerId = ownerId;
  u.stance = stance;
  loop.economy.garrisonUnit(building.index, u.id);
  u.garrison(building.index);
}

function paintDisc(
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
      const t = map.get(cx + dx, cy + dy);
      if (!t) continue;
      t.terrain = terrain;
      t.elevation = elevation;
    }
  }
}

function paintOrganicLake(
  map: GameMap,
  cx: number,
  cy: number,
  outerRx: number,
  outerRy: number,
): void {
  const maxR = Math.ceil(Math.max(outerRx, outerRy) + 1);
  for (let dy = -maxR; dy <= maxR; dy++) {
    for (let dx = -maxR; dx <= maxR; dx++) {
      const normDist = Math.hypot(dx / outerRx, dy / outerRy);
      if (normDist > 1.0) continue;
      const t = map.get(cx + dx, cy + dy);
      if (!t) continue;
      if (normDist <= 0.56) {
        t.terrain = Terrain.DeepWater;
        t.elevation = -2;
      } else {
        t.terrain = Terrain.Water;
        t.elevation = -1;
      }
    }
  }

  // Deterministically prune isolated 1-tile spikes from both DeepWater and Water.
  const dirs: ReadonlyArray<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (const [target, fallback, fbElev] of [
    [Terrain.DeepWater, Terrain.Water, -1] as const,
    [Terrain.Water, Terrain.Grass, 0] as const,
  ]) {
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (let dy = -maxR; dy <= maxR; dy++) {
        for (let dx = -maxR; dx <= maxR; dx++) {
          const t = map.get(cx + dx, cy + dy);
          if (!t || t.terrain !== target) continue;
          let same = 0;
          for (const [ox, oy] of dirs) {
            const nt = map.get(cx + dx + ox, cy + dy + oy)?.terrain;
            if (nt === target || (target === Terrain.Water && nt === Terrain.DeepWater)) {
              same++;
            }
          }
          if (same <= 1) {
            t.terrain = fallback;
            t.elevation = fbElev;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
  }
}

/** Compute balanced starting anchors around the map for up to 4 seats. */
export function getSeatAnchors(width: number, height: number): Record<SeatPlayerId, { x: number; y: number }> {
  return {
    1: { x: Math.floor(width * 0.24), y: Math.floor(height * 0.24) },
    2: { x: Math.floor(width * 0.76), y: Math.floor(height * 0.76) },
    3: { x: Math.floor(width * 0.24), y: Math.floor(height * 0.76) },
    4: { x: Math.floor(width * 0.76), y: Math.floor(height * 0.24) },
  };
}

/** Build a balanced 2–4 player + AI couch match with guaranteed starting forests, mountains, and central water. */
export function createCouchMatch(config: CouchMatchConfig): GameLoop {
  const width = Math.max(48, config.width);
  const height = Math.max(48, config.height);
  const map = new GameMap(width, height, 'demo');

  // Flatten base meadow first for crisp isometric readability
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = map.get(x, y);
      if (t) {
        t.terrain = Terrain.Grass;
        t.elevation = 0;
      }
    }
  }

  // Central smooth oval lake with clean inset deep-water core
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  paintOrganicLake(
    map,
    cx,
    cy,
    Math.max(3.8, width * 0.060),
    Math.max(3.4, height * 0.052),
  );

  // Mid-map resource mountains & groves
  paintDisc(map, cx - Math.floor(width * 0.14), cy, 4, Terrain.Mountain, 3);
  paintDisc(map, cx + Math.floor(width * 0.14), cy, 4, Terrain.Mountain, 3);
  paintDisc(map, cx, cy - Math.floor(height * 0.16), 5, Terrain.Forest, 0);
  paintDisc(map, cx, cy + Math.floor(height * 0.16), 5, Terrain.Forest, 0);

  if (typeof config.seed === 'number' && Number.isFinite(config.seed)) {
    applySeededMapVariation(map, config.seed);
  }

  const anchors = getSeatAnchors(width, height);
  const activeSeats = config.seats.length > 0
    ? config.seats
    : [
        { playerId: 1 as SeatPlayerId, kind: 'human' as const, nation: 'romans' as const, team: 1 },
        { playerId: 2 as SeatPlayerId, kind: 'ai' as const, nation: 'vikings' as const, team: 2, difficulty: 'normal' as DifficultyLevel },
      ];

  // Carve balanced grass clearing + nearby forest & mountain ridge for EVERY active seat
  for (const seat of activeSeats) {
    const a = anchors[seat.playerId];
    paintDisc(map, a.x, a.y, 7, Terrain.Grass, 0);

    const fdx = a.x < cx ? -5 : 5;
    const fdy = a.y < cy ? 5 : -5;
    paintDisc(map, a.x + fdx, a.y + fdy, 4, Terrain.Forest, 0);

    const mdx = a.x < cx ? 10 : -10;
    const mdy = a.y < cy ? -3 : 3;
    paintDisc(map, a.x + mdx, a.y + mdy, 3, Terrain.Mountain, 3);

    const sx = a.x + (a.x < cx ? 6 : -6);
    const sy = a.y + (a.y < cy ? -2 : 2);
    const stoneOffsets: Array<[number, number, 'rock_0' | 'rock_1']> = [
      [0, 0, 'rock_1'],
      [1, 0, 'rock_0'],
      [0, 1, 'rock_0'],
      [-1, 0, 'rock_1'],
    ];
    for (const [dx, dy, variant] of stoneOffsets) {
      const st = map.get(sx + dx, sy + dy);
      if (st && st.terrain === Terrain.Grass) {
        map.worldResources.placeStoneDeposit(sx + dx, sy + dy, 6, variant);
      }
    }
  }

  const loop = new GameLoop(map);
  const localId = config.localPlayerId ?? activeSeats.find((s) => s.kind === 'human')?.playerId ?? 1;
  loop.localPlayerId = localId;
  loop.territoryManager.currentNationId = localId;
  loop.aiControllers = [];

  // Guarantee balanced starting veins (2× Coal, 1× Iron Ore, 1× Gold) on every seat's home ridge
  for (const seat of activeSeats) {
    const a = anchors[seat.playerId];
    const mx = a.x + (a.x < cx ? 10 : -10);
    const my = a.y + (a.y < cy ? -3 : 3);
    const guaranteed: Array<[number, number, ResourceType.Coal | ResourceType.IronOre | ResourceType.Gold, number]> = [
      [mx - 1, my, ResourceType.Coal, 3],
      [mx + 1, my, ResourceType.Coal, 2],
      [mx, my - 1, ResourceType.IronOre, 2],
      [mx, my + 1, ResourceType.Gold, 2],
    ];
    for (const [vx, vy, res, richness] of guaranteed) {
      const vt = map.get(vx, vy);
      if (vt && (vt.terrain === Terrain.Mountain || vt.terrain === Terrain.Snow)) {
        loop.geologist.ensureVein(vx, vy, res, richness);
      }
    }
  }

  const eco = loop.economy;

  // Register team alliances
  for (const seat of activeSeats) {
    loop.diplomacy.setTeam(seat.playerId, seat.team);
    loop.seatNations[seat.playerId] = seat.nation;
  }

  const isHostile = (a: number, b: number) => loop.diplomacy.isHostile(a, b);

  // Spawn Castle, starting stockpiles, settlers, and escorts for every seat
  for (const seat of activeSeats) {
    const a = anchors[seat.playerId];
    const stock = eco.getStockpile(seat.playerId);
    stock.fill(0);
    stock[ResourceType.Wood] = seat.nation === 'vikings' ? 30 : 24;
    stock[ResourceType.Planks] = seat.nation === 'vikings' ? 22 : 18;
    stock[ResourceType.Stone] = seat.nation === 'mayans' ? 26 : 18;
    stock[ResourceType.Bread] = 10;
    stock[ResourceType.Tools] = STARTING_TOOLS;
    stock[ResourceType.IronIngots] = 4;
    stock[ResourceType.Coal] = 4;
    stock[ResourceType.Weapons] = 4;
    stock[ResourceType.Gold] = seat.nation === 'mayans' ? 8 : 4;
    stock[ResourceType.Beer] = 2;

    const castle = addBuilding(eco, BuildingType.Castle, a.x, a.y, seat.playerId);
    const castleStance = seat.kind === 'human' ? UnitStance.Defensive : UnitStance.StandGround;
    if (seat.kind === 'human') {
      garrisonStartingSoldier(loop, castle, UnitKind.Swordsman, seat.playerId, castleStance);
      garrisonStartingSoldier(loop, castle, UnitKind.Swordsman, seat.playerId, castleStance);
      garrisonStartingSoldier(loop, castle, UnitKind.Swordsman, seat.playerId, castleStance);
      garrisonStartingSoldier(loop, castle, UnitKind.Bowman, seat.playerId, castleStance);
      garrisonStartingSoldier(loop, castle, UnitKind.Bowman, seat.playerId, castleStance);
    } else {
      garrisonStartingSoldier(loop, castle, UnitKind.Swordsman, seat.playerId, castleStance);
      garrisonStartingSoldier(loop, castle, UnitKind.Swordsman, seat.playerId, castleStance);
      garrisonStartingSoldier(loop, castle, UnitKind.Bowman, seat.playerId, castleStance);
    }

    // Physical starting crates outside the Castle
    for (let i = 0; i < 3; i++) {
      eco.logistics.spawnItem(ResourceType.Planks, a.x - 2, a.y - 1);
      eco.logistics.spawnItem(ResourceType.Stone, a.x - 1, a.y - 2);
    }

    if (seat.kind === 'human') {
      // Exact 1:1 Castle housing starting crew (18 settlers + 3 builders + 1 HQ geologist + 1 HQ scout + 5 Castle garrison = 28)
      const offsets: Array<[UnitKind, number, number]> = [
        [UnitKind.Settler, 2, 1], [UnitKind.Settler, 3, 1], [UnitKind.Settler, 2, 2],
        [UnitKind.Settler, 3, 2], [UnitKind.Settler, 1, 2], [UnitKind.Settler, 1, 3],
        [UnitKind.Settler, 2, 3], [UnitKind.Settler, -1, 2], [UnitKind.Settler, -2, 2],
        [UnitKind.Settler, -2, 1], [UnitKind.Settler, 0, 3], [UnitKind.Settler, -1, 3],
        [UnitKind.Settler, 1, -2], [UnitKind.Settler, 2, -2], [UnitKind.Settler, 3, -2],
        [UnitKind.Settler, -1, -2], [UnitKind.Settler, 0, -2], [UnitKind.Settler, -2, -2],
        [UnitKind.Worker, 2, 0], [UnitKind.Worker, 3, 0], [UnitKind.Worker, -2, 0],
      ];
      for (const [kind, dx, dy] of offsets) {
        const u = loop.unitManager.spawnUnit(kind, a.x + dx, a.y + dy);
        u.ownerId = seat.playerId;
      }
      spawnHQSpecialists(loop, castle, seat.playerId);
    } else {
      // AI outpost starts with Castle (2/1) and garrisoned GuardTower (2/1) — 0 loose soldiers on meadow
      const tx = a.x + (a.x < cx ? 5 : -5);
      const ty = a.y + (a.y < cy ? 5 : -5);
      const tower = addBuilding(eco, BuildingType.GuardTower, tx, ty, seat.playerId);
      tower.desiredSwordsmen = 2;
      tower.desiredBowmen = 1;
      garrisonStartingSoldier(loop, tower, UnitKind.Swordsman, seat.playerId, UnitStance.StandGround);
      garrisonStartingSoldier(loop, tower, UnitKind.Swordsman, seat.playerId, UnitStance.StandGround);
      garrisonStartingSoldier(loop, tower, UnitKind.Bowman, seat.playerId, UnitStance.StandGround);
      const ai = new EnemyAI(
        map,
        eco,
        loop.unitManager,
        seat.difficulty ?? 'normal',
        isHostile,
        seat.playerId,
      );
      loop.aiControllers.push(ai);
    }
  }

  if (loop.aiControllers.length > 0) {
    loop.enemyAI = loop.aiControllers[0];
  }

  // Initial territory, housing sync & visibility pass
  loop.territoryManager.updateTerritory();
  loop.syncHousingPopulation();
  loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

  return loop;
}

/** Check whether the local player's team has won or been defeated in a 2–4P match. */
export function evaluateCouchMatchOutcome(
  loop: GameLoop,
  localPlayerId: number,
): 'playing' | 'victory' | 'defeat' {
  const castles = loop.economy.buildings.filter(
    (b) => b.kind === BuildingType.Castle && b.hp > 0,
  );
  const alliedCastleAlive = castles.some((b) => loop.diplomacy.areAllies(localPlayerId, b.ownerId));
  if (!alliedCastleAlive) return 'defeat';

  const hostileCastleAlive = castles.some((b) => loop.diplomacy.isHostile(localPlayerId, b.ownerId));
  if (!hostileCastleAlive) return 'victory';

  return 'playing';
}
