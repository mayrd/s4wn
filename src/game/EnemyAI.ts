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

export interface ProjectileEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

const AI_BUILD_ORDER: BuildingType[] = [
  BuildingType.Woodcutter,
  BuildingType.Sawmill,
  BuildingType.Barracks,
  BuildingType.GuardTower,
];

export class EnemyAI {
  public static readonly ENEMY_OWNER = 2;
  public static readonly PLAYER_OWNER = 1;
  private static readonly ALERT_RADIUS = 16;
  private static readonly TOWER_RANGE = 7.5;
  private static readonly TOWER_FIRE_INTERVAL = 15; // ticks (1.5s at 10 TPS)
  private static readonly TOWER_DAMAGE = 12;
  private static readonly REINFORCE_INTERVAL = 380; // ticks (38s at 10 TPS)
  private static readonly EXPAND_INTERVAL = 300; // ticks (30s at 10 TPS)
  private static readonly RAID_INTERVAL = 600; // ticks (60s at 10 TPS)
  private static readonly MAX_GARRISON = 8;
  private static readonly MAX_BUILDINGS = 6;

  private tickCount = 0;
  private buildCursor = 0;
  private recruitToggle = 0;
  public recentProjectiles: ProjectileEvent[] = [];

  constructor(
    private map: GameMap,
    private economy: Economy,
    private unitManager: UnitManager,
  ) {}

  tick(): void {
    this.tickCount++;
    this.recentProjectiles = [];

    if (!this.economy?.buildings) return;
    const enemyBuildings = this.economy.buildings.filter(
      b => b.ownerId === EnemyAI.ENEMY_OWNER && b.hp > 0 && b.constructionProgress >= 1.0,
    );
    if (enemyBuildings.length === 0) return;

    const playerUnits = this.unitManager.getAliveUnits().filter(
      u => u.ownerId === EnemyAI.PLAYER_OWNER && !u.isGarrisoned(),
    );
    const enemyFighters = this.unitManager.getAliveUnits().filter(
      u => u.ownerId === EnemyAI.ENEMY_OWNER && u.canFight(),
    );

    // 1. Reactive garrison defense: intercept intruders near enemy buildings
    if (this.tickCount % 5 === 0 && playerUnits.length > 0) {
      this.dispatchDefenders(enemyBuildings, enemyFighters, playerUnits);
    }

    // 2. Defensive tower / castle arrow fire
    if (this.tickCount % EnemyAI.TOWER_FIRE_INTERVAL === 0 && playerUnits.length > 0) {
      this.fireDefensiveBuildings(enemyBuildings, playerUnits);
    }

    // 3. Settlement expansion around Enemy Castle
    if (
      this.tickCount % EnemyAI.EXPAND_INTERVAL === 0 &&
      enemyBuildings.length < EnemyAI.MAX_BUILDINGS &&
      this.buildCursor < AI_BUILD_ORDER.length
    ) {
      const castle = enemyBuildings.find(b => b.kind === BuildingType.Castle);
      if (castle) {
        this.expandSettlement(castle, AI_BUILD_ORDER[this.buildCursor]);
        this.buildCursor++;
      }
    }

    // 4. Mixed unit reinforcement (faster when Enemy has a Barracks)
    const hasBarracks = enemyBuildings.some(b => b.kind === BuildingType.Barracks);
    const reinforceEvery = hasBarracks ? 260 : EnemyAI.REINFORCE_INTERVAL;
    if (this.tickCount % reinforceEvery === 0 && enemyFighters.length < EnemyAI.MAX_GARRISON) {
      const spawnFrom = enemyBuildings.find(b => b.kind === BuildingType.Barracks)
        ?? enemyBuildings.find(b => b.kind === BuildingType.Castle);
      if (spawnFrom) {
        const kind = this.recruitToggle % 3 === 2 ? UnitKind.Bowman : UnitKind.Swordsman;
        this.recruitToggle++;
        const u = this.unitManager.spawnUnit(kind, spawnFrom.x - 2, spawnFrom.y - 2);
        u.ownerId = EnemyAI.ENEMY_OWNER;
        u.stance = UnitStance.StandGround;
      }
    }

    // 5. Tactical counter-raid when strike squad reaches >= 5 idle fighters
    if (this.tickCount % EnemyAI.RAID_INTERVAL === 0) {
      this.launchCounterRaid(enemyFighters);
    }
  }

  private expandSettlement(castle: { x: number; y: number }, kind: BuildingType): void {
    const offsets: Array<[number, number]> = [
      [-4, 3], [4, -3], [-3, -5], [5, 2], [-5, 0], [0, -5],
    ];
    for (const [dx, dy] of offsets) {
      const tx = castle.x + dx;
      const tz = castle.y + dy;
      const tile = this.map.get(tx, tz);
      if (!tile || tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater || tile.terrain === Terrain.Mountain) {
        continue;
      }
      const occupied = this.economy.buildings.some(
        b => b.hp > 0 && Math.hypot(b.x - tx, b.y - tz) < 3,
      );
      if (occupied) continue;

      const hp = maxHp(kind);
      this.economy.buildings.push({
        index: this.economy.nextBuildingIndex++,
        kind,
        x: tx,
        y: tz,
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
      return;
    }
  }

  private launchCounterRaid(enemyFighters: import('./Unit').Unit[]): void {
    const idle = enemyFighters.filter(u => u.state === UnitState.Idle && u.attackTargetId === null);
    if (idle.length < 5) return;

    const playerCastle = this.economy.buildings.find(
      b => b.ownerId === EnemyAI.PLAYER_OWNER && b.hp > 0,
    );
    if (!playerCastle) return;

    // Send 3 raiders, keep remaining defenders at home
    for (let i = 0; i < 3; i++) {
      const raider = idle[i];
      raider.stance = UnitStance.Aggressive;
      this.unitManager.moveUnitTo(
        raider.id,
        Math.max(2, playerCastle.x + 2),
        Math.max(2, playerCastle.y + 2),
        this.map,
      );
    }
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
        target.takeDamage(EnemyAI.TOWER_DAMAGE);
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
