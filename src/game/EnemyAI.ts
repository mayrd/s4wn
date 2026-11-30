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
  raidInterval: number;
  raidMinSquad: number;
  maxGarrison: number;
  maxBuildings: number;
  towerDamage: number;
}

export const DIFFICULTY_TUNING: Record<DifficultyLevel, DifficultyTuning> = {
  easy: {
    reinforceInterval: 520,
    barracksReinforceInterval: 380,
    expandInterval: 450,
    raidInterval: 900,
    raidMinSquad: 6,
    maxGarrison: 6,
    maxBuildings: 6,
    towerDamage: 8,
  },
  normal: {
    reinforceInterval: 380,
    barracksReinforceInterval: 260,
    expandInterval: 300,
    raidInterval: 600,
    raidMinSquad: 5,
    maxGarrison: 10,
    maxBuildings: 9,
    towerDamage: 12,
  },
  hard: {
    reinforceInterval: 220,
    barracksReinforceInterval: 150,
    expandInterval: 190,
    raidInterval: 400,
    raidMinSquad: 4,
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
}

export interface EnemyRaidEvent {
  count: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
}

export class EnemyAI {
  public static readonly ENEMY_OWNER = 2;
  public static readonly PLAYER_OWNER = 1;
  private static readonly ALERT_RADIUS = 16;
  private static readonly TOWER_RANGE = 7.5;
  private static readonly TOWER_FIRE_INTERVAL = 15; // ticks (1.5s at 10 TPS)

  private tickCount = 0;
  private recruitToggle = 0;
  private difficulty: DifficultyLevel = 'normal';
  public recentProjectiles: ProjectileEvent[] = [];
  private raidEvents: EnemyRaidEvent[] = [];

  constructor(
    private map: GameMap,
    private economy: Economy,
    private unitManager: UnitManager,
    difficulty: DifficultyLevel = 'normal',
    private isHostile: (ownerA: number, ownerB: number) => boolean = () => true,
  ) {
    this.difficulty = difficulty;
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
      b => b.ownerId === EnemyAI.ENEMY_OWNER && b.hp > 0 && b.constructionProgress >= 1.0,
    );
    if (enemyBuildings.length === 0) return;

    const tuning = DIFFICULTY_TUNING[this.difficulty];

    const playerUnits = this.unitManager.getAliveUnits().filter(
      u => u.ownerId === EnemyAI.PLAYER_OWNER && !u.isGarrisoned(),
    );
    const enemyFighters = this.unitManager.getAliveUnits().filter(
      u => u.ownerId === EnemyAI.ENEMY_OWNER && u.canFight(),
    );

    const hostileToPlayer = this.isHostile(EnemyAI.ENEMY_OWNER, EnemyAI.PLAYER_OWNER);

    // 1. Reactive garrison defense: intercept intruders near enemy buildings
    if (hostileToPlayer && this.tickCount % 5 === 0 && playerUnits.length > 0) {
      this.dispatchDefenders(enemyBuildings, enemyFighters, playerUnits);
    }

    // 2. Defensive tower / castle arrow fire
    if (hostileToPlayer && this.tickCount % EnemyAI.TOWER_FIRE_INTERVAL === 0 && playerUnits.length > 0) {
      this.fireDefensiveBuildings(enemyBuildings, playerUnits, tuning.towerDamage);
    }

    // 3. Terrain-aware, bottleneck-driven settlement expansion around Enemy Castle
    if (
      this.tickCount % tuning.expandInterval === 0 &&
      enemyBuildings.length < tuning.maxBuildings
    ) {
      const castle = enemyBuildings.find(b => b.kind === BuildingType.Castle);
      if (castle) {
        const hasDarkTemple = enemyBuildings.some(b => b.kind === BuildingType.DarkTemple);
        const hasMushroom = enemyBuildings.some(b => b.kind === BuildingType.MushroomFarm);
        let nextKind: BuildingType | null = null;
        if (enemyBuildings.length >= 3 && !hasMushroom) {
          nextKind = BuildingType.MushroomFarm;
        } else if (enemyBuildings.length >= 4 && !hasDarkTemple) {
          nextKind = BuildingType.DarkTemple;
        } else {
          const hasMountain = this.hasMountainNearby(castle.x, castle.y, 12);
          nextKind = pickNextAIBuilding(enemyBuildings, hasMountain);
        }
        if (nextKind !== null) {
          this.expandSettlement(castle, nextKind);
        }
      }
    }

    // 4. Mixed unit reinforcement (faster when Enemy has a Barracks; includes Dark Shamans)
    const hasBarracks = enemyBuildings.some(b => b.kind === BuildingType.Barracks);
    const reinforceEvery = hasBarracks ? tuning.barracksReinforceInterval : tuning.reinforceInterval;
    if (this.tickCount % reinforceEvery === 0 && enemyFighters.length < tuning.maxGarrison) {
      const spawnFrom = enemyBuildings.find(b => b.kind === BuildingType.Barracks)
        ?? enemyBuildings.find(b => b.kind === BuildingType.DarkTemple)
        ?? enemyBuildings.find(b => b.kind === BuildingType.Castle);
      if (spawnFrom) {
        const mod = this.recruitToggle % 4;
        const kind =
          mod === 3 ? UnitKind.Shaman : mod === 2 ? UnitKind.Bowman : UnitKind.Swordsman;
        this.recruitToggle++;
        const u = this.unitManager.spawnUnit(kind, spawnFrom.x - 2, spawnFrom.y - 2);
        u.ownerId = EnemyAI.ENEMY_OWNER;
        u.stance = UnitStance.StandGround;
      }
    }

    // 5. Tactical counter-raid when strike squad reaches difficulty threshold
    if (hostileToPlayer && this.tickCount % tuning.raidInterval === 0) {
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
    const playerCastle = this.economy.buildings.find(
      b => b.ownerId === EnemyAI.PLAYER_OWNER && b.hp > 0,
    );
    const spot = findBestPlacement(
      this.map,
      this.economy.buildings,
      kind,
      castle,
      12,
      EnemyAI.ENEMY_OWNER,
      playerCastle ? { x: playerCastle.x, y: playerCastle.y } : null,
    );
    if (!spot) return;

    const hp = maxHp(kind);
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
      ownerId: EnemyAI.ENEMY_OWNER,
      garrisonUnitIds: [],
    });
  }

  private launchCounterRaid(enemyFighters: import('./Unit').Unit[], minSquad = 5): void {
    const idle = enemyFighters.filter(u => u.state === UnitState.Idle && u.attackTargetId === null);
    if (idle.length < minSquad) return;

    const playerCastle = this.economy.buildings.find(
      b => b.ownerId === EnemyAI.PLAYER_OWNER && b.hp > 0,
    );
    if (!playerCastle) return;

    // Send 3 raiders, keep remaining defenders at home
    const targetX = Math.max(2, playerCastle.x + 2);
    const targetY = Math.max(2, playerCastle.y + 2);
    const sendCount = Math.min(3, idle.length);
    for (let i = 0; i < sendCount; i++) {
      const raider = idle[i];
      raider.stance = UnitStance.Aggressive;
      this.unitManager.moveUnitTo(
        raider.id,
        targetX,
        targetY,
        this.map,
      );
    }

    const lead = idle[0];
    this.raidEvents.push({
      count: sendCount,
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

  private fireDefensiveBuildings(
    enemyBuildings: Array<{ kind: BuildingType; x: number; y: number }>,
    playerUnits: import('./Unit').Unit[],
    towerDamage = 12,
  ): void {
    for (const b of enemyBuildings) {
      if (b.kind !== BuildingType.GuardTower && b.kind !== BuildingType.Castle && b.kind !== BuildingType.Fortress) {
        continue;
      }

      let target: import('./Unit').Unit | null = null;
      let bestDist = EnemyAI.TOWER_RANGE;
      for (const p of playerUnits) {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d <= bestDist) {
          bestDist = d;
          target = p;
        }
      }

      if (target) {
        target.takeDamage(towerDamage);
        this.recentProjectiles.push({
          fromX: b.x,
          fromY: b.y,
          toX: target.x,
          toY: target.y,
        });
      }
    }
  }
}
