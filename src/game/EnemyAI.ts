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
import { BuildingType } from '../economy/types';
import { UnitKind, UnitStance, UnitState } from './types';

export interface ProjectileEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export class EnemyAI {
  public static readonly ENEMY_OWNER = 2;
  public static readonly PLAYER_OWNER = 1;
  private static readonly ALERT_RADIUS = 16;
  private static readonly TOWER_RANGE = 7.5;
  private static readonly TOWER_FIRE_INTERVAL = 15; // ticks (1.5s at 10 TPS)
  private static readonly TOWER_DAMAGE = 12;
  private static readonly REINFORCE_INTERVAL = 450; // ticks (45s at 10 TPS)
  private static readonly MAX_GARRISON = 6;

  private tickCount = 0;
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

    // 3. Slow reinforcement from Enemy Castle
    if (this.tickCount % EnemyAI.REINFORCE_INTERVAL === 0 && enemyFighters.length < EnemyAI.MAX_GARRISON) {
      const castle = enemyBuildings.find(b => b.kind === BuildingType.Castle);
      if (castle) {
        const u = this.unitManager.spawnUnit(UnitKind.Swordsman, castle.x - 2, castle.y - 2);
        u.ownerId = EnemyAI.ENEMY_OWNER;
        u.stance = UnitStance.StandGround;
      }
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
