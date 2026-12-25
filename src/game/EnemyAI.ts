/**
 * S4WN v2 — Enemy Outpost AI (Pure Logic, No Babylon.js)
 *
 * Gives Player 2 (Enemy Outpost) reactive defense & siege feel:
 * - Dispatches idle enemy defenders when Player 1 approaches enemy buildings
 * - Enemy GuardTowers & Castles fire defensive arrows at nearby attackers
 * - Slowly reinforces from Enemy Castle up to a small garrison cap
 */

import { Map as GameMap } from './Map';
import { Economy } from './Economy';
import { UnitManager } from './UnitManager';
import { BuildingType, RESOURCE_COUNT, maxHp, maxSettlers } from '../economy/types';
import { Terrain, UnitKind, UnitStance, UnitState } from './types';
import { findBestPlacement, pickNextAIBuilding } from './AIPlacementScorer';

export type DifficultyLevel = 'easy' | 'normal' | 'hard';

export interface DifficultyTuning {
  reinforceInterval: number;
  barracksReinforceInterval: number;
  expandInterval: number;
  firstRaidTick: number;
  raidInterval: number;
  raidMinSquad: number;
  maxGarrison: number;
  maxBuildings: number;
  towerDamage: number;
}

// Normal game speed is 2.5 ticks/sec (150 ticks/min; 4× speed = 600 ticks/min).
export const DIFFICULTY_TUNING: Record<DifficultyLevel, DifficultyTuning> = {
  easy: {
    reinforceInterval: 750,
    barracksReinforceInterval: 540,
    expandInterval: 450,
    firstRaidTick: 3000, // 20 min @ 1× (5 min @ 4×)
    raidInterval: 1500,
    raidMinSquad: 6,
    maxGarrison: 6,
    maxBuildings: 6,
    towerDamage: 8,
  },
  normal: {
    reinforceInterval: 560,
    barracksReinforceInterval: 400,
    expandInterval: 300,
    firstRaidTick: 2100, // 14 min @ 1× (3.5 min @ 4×)
    raidInterval: 1200,
    raidMinSquad: 6,
    maxGarrison: 10,
    maxBuildings: 9,
    towerDamage: 12,
  },
  hard: {
    reinforceInterval: 340,
    barracksReinforceInterval: 240,
    expandInterval: 190,
    firstRaidTick: 1350, // 9 min @ 1× (2.25 min @ 4×)
    raidInterval: 900,
    raidMinSquad: 5,
    maxGarrison: 16,
    maxBuildings: 12,
    towerDamage: 16,
  },
};

export interface ProjectileEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elevated?: boolean;
  isCrit?: boolean;
}

export interface EnemyRaidEvent {
  count: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
}

export interface EnemyAIBehaviorOptions {
  allowRaids?: boolean;
  allowExpand?: boolean;
  allowInterceptorDispatch?: boolean;
  firstRaidTickOverride?: number;
  maxGarrisonOverride?: number;
  towerDamageOverride?: number;
}

export class EnemyAI {
  public static readonly ENEMY_OWNER = 2;
  public static readonly PLAYER_OWNER = 1;
  private static readonly ALERT_RADIUS = 16;

  private tickCount = 0;
  private recruitToggle = 0;
  private difficulty: DifficultyLevel = 'normal';
  private behavior: EnemyAIBehaviorOptions;
  public recentProjectiles: ProjectileEvent[] = [];
  private raidEvents: EnemyRaidEvent[] = [];

  public readonly ownerId: number;

  constructor(
    private map: GameMap,
    private economy: Economy,
    private unitManager: UnitManager,
    difficulty: DifficultyLevel = 'normal',
    private isHostile: (ownerA: number, ownerB: number) => boolean = () => true,
    ownerId: number = EnemyAI.ENEMY_OWNER,
    behavior: EnemyAIBehaviorOptions = {},
  ) {
    this.difficulty = difficulty;
    this.ownerId = ownerId;
    this.behavior = { ...behavior };
  }

  getBehaviorOptions(): EnemyAIBehaviorOptions {
    return { ...this.behavior };
  }

  setBehaviorOptions(opts: EnemyAIBehaviorOptions): void {
    this.behavior = { ...opts };
  }

  consumeRaidEvents(): EnemyRaidEvent[] {
    if (this.raidEvents.length === 0) return [];
    const out = this.raidEvents;
    this.raidEvents = [];
    return out;
  }

  setDifficulty(level: DifficultyLevel): void {
    this.difficulty = level;
  }

  getDifficulty(): DifficultyLevel {
    return this.difficulty;
  }

  getTuning(): DifficultyTuning {
    return DIFFICULTY_TUNING[this.difficulty];
  }

  tick(): void {
    this.tickCount++;
    this.recentProjectiles = [];

    if (!this.economy?.buildings) return;
    const enemyBuildings = this.economy.buildings.filter(
      (b) => b.ownerId === this.ownerId && b.hp > 0 && b.constructionProgress >= 1.0,
    );
    if (enemyBuildings.length === 0) return;

    const tuning = DIFFICULTY_TUNING[this.difficulty];
    const maxGarrison = this.behavior.maxGarrisonOverride ?? tuning.maxGarrison;
    const towerDamage = this.behavior.towerDamageOverride ?? tuning.towerDamage;

    const hostileUnits = this.unitManager.getAliveUnits().filter(
      (u) => u.ownerId !== this.ownerId && !u.isGarrisoned() && this.isHostile(this.ownerId, u.ownerId),
    );
    const enemyFighters = this.unitManager.getAliveUnits().filter(
      (u) => u.ownerId === this.ownerId && u.canFight(),
    );

    // 1. Reactive defense only for already-deployed non-garrisoned defenders
    if (
      this.behavior.allowInterceptorDispatch !== false &&
      this.tickCount % 5 === 0 &&
      hostileUnits.length > 0
    ) {
      this.dispatchDefenders(enemyBuildings, enemyFighters.filter((u) => !u.isGarrisoned() && u.duelPartnerId === null), hostileUnits);
    }

    // 2. Defensive arrows are fired by actual garrisoned Bowmen in GameLoop via TowerWarfare.tickTowerArcherFire
    void towerDamage;

    // 3. Terrain-aware, bottleneck-driven settlement expansion around AI Castle
    if (
      this.behavior.allowExpand !== false &&
      this.tickCount % tuning.expandInterval === 0 &&
      enemyBuildings.length < tuning.maxBuildings
    ) {
      const castle = enemyBuildings.find((b) => b.kind === BuildingType.Castle);
      if (castle) {
        const hasMountain = this.hasMountainNearby(castle.x, castle.y, 12);
        const nextKind = pickNextAIBuilding(enemyBuildings, hasMountain);
        if (nextKind !== null) {
          this.expandSettlement(castle, nextKind);
        }
      }
    }

    // 4. Reinforce soldiers directly inside the AI Castle HQ (never loose on the meadow)
    const hasBarracks = enemyBuildings.some((b) => b.kind === BuildingType.Barracks);
    const reinforceEvery = hasBarracks ? tuning.barracksReinforceInterval : tuning.reinforceInterval;
    if (this.tickCount % reinforceEvery === 0 && enemyFighters.length < maxGarrison) {
      const castle = enemyBuildings.find((b) => b.kind === BuildingType.Castle);
      if (castle) {
        const kind = this.recruitToggle % 3 === 2 ? UnitKind.Bowman : UnitKind.Swordsman;
        this.recruitToggle++;
        const u = this.unitManager.spawnUnit(kind, castle.x, castle.y);
        u.ownerId = this.ownerId;
        u.stance = UnitStance.StandGround;
        if (this.economy.garrisonUnit(castle.index, u.id)) {
          u.garrison(castle.index);
        }
      }
    }

    // 5. Tactical S2 tower-to-tower raid after buildup grace window when strike squad reaches threshold
    const firstRaidTick = this.behavior.firstRaidTickOverride ?? tuning.firstRaidTick;
    if (
      this.behavior.allowRaids !== false &&
      this.tickCount >= firstRaidTick &&
      (this.tickCount - firstRaidTick) % tuning.raidInterval === 0
    ) {
      this.launchCounterRaid(enemyFighters, tuning.raidMinSquad);
    }
  }

  private hasMountainNearby(cx: number, cy: number, radius: number): boolean {
    for (let dy = -radius; dy <= radius; dy += 2) {
      for (let dx = -radius; dx <= radius; dx += 2) {
        const t = this.map.get(cx + dx, cy + dy);
        if (t && t.terrain === Terrain.Mountain) return true;
      }
    }
    return false;
  }

  private expandSettlement(castle: { x: number; y: number }, kind: BuildingType): void {
    const hostileCastle = this.economy.buildings.find(
      (b) => b.ownerId !== this.ownerId && b.hp > 0 && this.isHostile(this.ownerId, b.ownerId),
    );
    const spot = findBestPlacement(
      this.map,
      this.economy.buildings,
      kind,
      castle,
      14,
      this.ownerId,
      hostileCastle ? { x: hostileCastle.x, y: hostileCastle.y } : null,
    );
    if (!spot) return;

    const hp = maxHp(kind);
    const isTower = kind === BuildingType.GuardTower || kind === BuildingType.Fortress;
    const targetSw = this.difficulty === 'hard' ? 3 : this.difficulty === 'normal' ? 2 : 1;
    const targetBw = this.difficulty === 'hard' ? 2 : 1;
    this.economy.buildings.push({
      index: this.economy.nextBuildingIndex++,
      kind,
      x: spot.x,
      y: spot.y,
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
      ownerId: this.ownerId,
      garrisonUnitIds: [],
      desiredSwordsmen: isTower ? targetSw : undefined,
      desiredBowmen: isTower ? targetBw : undefined,
    });
  }

  private launchCounterRaid(enemyFighters: import('./Unit').Unit[], minSquad = 5): void {
    // Prefer loose raiders if any, otherwise dispatch surplus Swordsmen from AI Castle / GuardTowers
    const looseIdle = enemyFighters.filter(
      (u) => !u.isGarrisoned() && u.state === UnitState.Idle && u.attackTargetId === null && u.duelPartnerId === null,
    );
    const garrisonSwords = enemyFighters.filter(
      (u) => u.isGarrisoned() && u.kind === UnitKind.Swordsman && u.garrisonBuildingIndex !== null,
    );
    if (looseIdle.length + Math.max(0, garrisonSwords.length - 2) < minSquad) return;

    const hostileTargets = this.economy.buildings.filter(
      (b) =>
        b.ownerId !== this.ownerId &&
        b.hp > 0 &&
        this.isHostile(this.ownerId, b.ownerId) &&
        (b.kind === BuildingType.GuardTower || b.kind === BuildingType.Fortress || b.kind === BuildingType.Castle),
    );
    if (hostileTargets.length === 0) return;
    const castle = this.economy.buildings.find((b) => b.ownerId === this.ownerId && b.kind === BuildingType.Castle && b.hp > 0);
    const origin = castle ?? hostileTargets[0];
    hostileTargets.sort(
      (a, b) => Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y),
    );
    const targetB = hostileTargets[0];
    const targetX = Math.max(2, targetB.x + 2);
    const targetY = Math.max(2, targetB.y + 2);

    const raiders: import('./Unit').Unit[] = [...looseIdle.slice(0, 3)];
    if (raiders.length < 3) {
      const need = 3 - raiders.length;
      for (const gs of garrisonSwords) {
        if (raiders.length >= need + looseIdle.length) break;
        const src = gs.garrisonBuildingIndex !== null ? this.economy.getBuilding(gs.garrisonBuildingIndex) : undefined;
        if (!src || (src.garrisonUnitIds?.length ?? 0) <= 1) continue;
        this.economy.ungarrisonUnit(src.index, gs.id);
        gs.ungarrison();
        gs.x = Math.max(1, Math.min(this.map.width - 2, src.x + 1));
        gs.y = Math.max(1, Math.min(this.map.height - 2, src.y + 1));
        gs.homeBuildingIndex = src.index;
        raiders.push(gs);
      }
    }
    if (raiders.length === 0) return;

    for (const raider of raiders) {
      raider.stance = UnitStance.Aggressive;
      raider.assaultTargetBuildingIndex = targetB.index;
      this.unitManager.moveUnitTo(raider.id, targetX, targetY, this.map);
    }

    const lead = raiders[0];
    this.raidEvents.push({
      count: raiders.length,
      fromX: lead.x,
      fromY: lead.y,
      targetX,
      targetY,
    });
  }

  private dispatchDefenders(
    enemyBuildings: Array<{ x: number; y: number }>,
    enemyFighters: import('./Unit').Unit[],
    playerUnits: import('./Unit').Unit[],
  ): void {
    // Find closest intruding player unit to any enemy building
    let intruder: import('./Unit').Unit | null = null;
    let closestDist = EnemyAI.ALERT_RADIUS;

    for (const p of playerUnits) {
      for (const b of enemyBuildings) {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < closestDist) {
          closestDist = d;
          intruder = p;
        }
      }
    }

    if (!intruder) return;

    for (const defender of enemyFighters) {
      if (defender.attackTargetId !== null) continue;
      if (defender.state === UnitState.Moving) continue;
      defender.stance = UnitStance.Aggressive;
      this.unitManager.moveUnitTo(
        defender.id,
        Math.round(intruder.x),
        Math.round(intruder.y),
        this.map,
      );
    }
  }
}
