/**
 * S4WN v2 — Pure Building Siege & Perimeter Targeting (Babylon-free)
 *
 * Ensures melee soldiers standing on the walkable r=2 perimeter around a 3x3
 * enemy Guard Tower / Fortress / Castle (distance up to ~2.83 tiles) actively
 * attack and damage hostile buildings, while Bowmen and War Machines engage
 * from range.
 */

import { Economy } from './Economy';
import { Map as GameMap } from './Map';
import { Unit } from './Unit';
import { UnitManager } from './UnitManager';
import { UnitKind, UnitStance, UnitState } from './types';
import { getSiegeBuildingDamage } from './MilitaryWarfare';
import { hasDefendingSwordsmen, isMilitaryGarrisonBuilding } from './TowerWarfare';

export interface SiegeHitEvent {
  attackerId: number;
  attackerKind: UnitKind;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  buildingIndex: number;
  damage: number;
  destroyed: boolean;
}

/** Effective siege reach from unit to building center (covers 3x3 footprint r=2 diagonals = 2.83). */
export function getBuildingSiegeRange(unit: Unit): number {
  return Math.max(3.4, unit.getAttackRange() + 1.6);
}

/**
 * Find up to `count` walkable perimeter tiles around a building at (bx, by),
 * starting at r=2 (just outside a 3x3 footprint) and expanding to r=3 if needed.
 */
export function findBuildingPerimeterTiles(
  map: GameMap,
  bx: number,
  by: number,
  count: number,
  fromX?: number,
  fromY?: number,
): Array<{ x: number; y: number }> {
  const candidates: Array<{ x: number; y: number; score: number }> = [];
  const seen = new Set<string>();

  for (const r of [2, 3]) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = Math.round(bx + dx);
        const ty = Math.round(by + dy);
        const key = `${tx},${ty}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!map.isPassable(tx, ty)) continue;
        const approachDist =
          fromX !== undefined && fromY !== undefined ? Math.hypot(tx - fromX, ty - fromY) : 0;
        candidates.push({ x: tx, y: ty, score: r * 10 + approachDist });
      }
    }
    if (candidates.length >= count) break;
  }

  candidates.sort((a, b) => a.score - b.score);
  if (candidates.length === 0) {
    return [{ x: Math.round(bx), y: Math.round(by) }];
  }
  const result: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < Math.max(1, count); i++) {
    const c = candidates[i % candidates.length];
    result.push({ x: c.x, y: c.y });
  }
  return result;
}

/**
 * Process one siege tick for all alive, non-garrisoned military units that are
 * within siege range of a hostile building and not already fighting an enemy unit.
 */
export function tickBuildingSiege(
  economy: Economy,
  unitManager: UnitManager,
  isHostile: (ownerA: number, ownerB: number) => boolean = (a, b) => a !== b && a !== 0 && b !== 0,
): SiegeHitEvent[] {
  const events: SiegeHitEvent[] = [];
  const alive = unitManager.getAliveUnits();
  const fighters = alive.filter(
    (u) => u.canFight() && !u.isGarrisoned() && u.stance !== UnitStance.Passive,
  );

  for (const f of fighters) {
    // Prioritize live enemy unit combat over hitting buildings
    if (f.attackTargetId !== null) {
      const targetUnit = unitManager.getUnit(f.attackTargetId);
      if (targetUnit && targetUnit.isAlive()) continue;
    }

    const reach = getBuildingSiegeRange(f);
    let bestBuilding: (typeof economy.buildings)[number] | null = null;
    let bestDist = Infinity;

    if (f.attackBuildingIndex !== null) {
      const targetB = economy.getBuilding(f.attackBuildingIndex);
      if (
        targetB &&
        targetB.hp > 0 &&
        targetB.destructionTimer === null &&
        isHostile(f.ownerId, targetB.ownerId)
      ) {
        if (Math.hypot(f.x - targetB.x, f.y - targetB.y) <= reach) {
          bestBuilding = targetB;
        }
      } else {
        f.attackBuildingIndex = null;
      }
    }

    if (!bestBuilding) {
      for (const b of economy.buildings) {
        if (b.hp <= 0 || b.destructionTimer !== null) continue;
        if (!isHostile(f.ownerId, b.ownerId)) continue;
        const dist = Math.hypot(f.x - b.x, f.y - b.y);
        if (dist <= reach && dist < bestDist) {
          bestDist = dist;
          bestBuilding = b;
        }
      }
    }

    if (!bestBuilding) continue;
    if (
      isMilitaryGarrisonBuilding(bestBuilding.kind) &&
      hasDefendingSwordsmen(bestBuilding, unitManager)
    ) {
      continue;
    }

    f.state = UnitState.Fighting;
    if (f.attackBuildingIndex === bestBuilding.index) {
      f.path = null;
    }
    if (
      f.kind === UnitKind.Bowman ||
      f.kind === UnitKind.WarMachine ||
      f.kind === UnitKind.Shaman
    ) {
      f.projectileTargetX = bestBuilding.x;
      f.projectileTargetY = bestBuilding.y;
    }
    const dmg = Math.max(6, Math.round(getSiegeBuildingDamage(f, fighters) * 0.3));
    const destroyed = economy.damageBuilding(bestBuilding.index, dmg);
    if (destroyed) {
      for (const other of fighters) {
        if (other.attackBuildingIndex === bestBuilding.index) {
          other.attackBuildingIndex = null;
          other.state = UnitState.Idle;
        }
      }
    }
    events.push({
      attackerId: f.id,
      attackerKind: f.kind,
      fromX: f.x,
      fromY: f.y,
      toX: bestBuilding.x,
      toY: bestBuilding.y,
      buildingIndex: bestBuilding.index,
      damage: dmg,
      destroyed,
    });
  }

  return events;
}
