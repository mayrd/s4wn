/**
 * S4WN Babylon.js/TypeScript - Combat AI
 *
 * AI logic for military units: engage enemies, patrol, defend.
 * Fully migrated from engine/src/combat.rs
 */

import { UnitManager } from './UnitManager';
import { UnitKind, UnitStance } from './types';

export class CombatAI {
  constructor(
    private unitManager: UnitManager,
    private isHostile: (ownerA: number, ownerB: number) => boolean = (a, b) =>
      a === 0 || b === 0 || a !== b,
  ) {}

  tick(): void {
    const military = this.unitManager.getAliveUnits().filter(u => u.canFight());

    for (const unit of military) {
      if (unit.isGarrisoned()) continue;
      if (unit.duelPartnerId !== null) continue;
      if (unit.assaultTargetBuildingIndex !== null && unit.attackTargetId === null) continue;

      // Clear target immediately if diplomacy turned non-hostile (e.g. Ceasefire / Peace)
      if (unit.attackTargetId !== null) {
        const curTarget = this.unitManager.getUnit(unit.attackTargetId);
        if (curTarget && !this.isHostile(unit.ownerId, curTarget.ownerId)) {
          unit.attackTargetId = null;
          unit.projectileTargetX = null;
          unit.projectileTargetY = null;
        }
      }

      // 1. Low Health Retreat: If HP < 20%, stop attacking and go passive
      if (unit.hp < unit.getMaxHp() * 0.2) {
        if (unit.attackTargetId !== null) {
          unit.attackTargetId = null;
          unit.stance = UnitStance.Passive;
        }
        continue;
      }

      if (unit.attackTargetId !== null) continue;

      switch (unit.stance) {
        case UnitStance.Aggressive:
          this.tryEngageNearby(unit, 8);
          break;
        case UnitStance.Defensive:
          this.tryEngageNearby(unit, 5.5);
          break;
        case UnitStance.StandGround:
          this.tryAttackInRange(unit);
          break;
        case UnitStance.Passive:
          // Passive units don't initiate, but could be expanded to defend
          break;
      }
    }
  }

  private tryEngageNearby(unit: import('./Unit').Unit, searchRadius = 8): void {
    let bestTarget: import('./Unit').Unit | null = null;
    let bestScore = -1;

    for (const other of this.unitManager.getAliveUnits()) {
      if (other.id === unit.id) continue;
      if (!other.canFight()) continue;
      if (other.isGarrisoned()) continue;
      if (!this.isHostile(unit.ownerId, other.ownerId)) continue;

      const dist = Math.sqrt(
        (unit.x - other.x) ** 2 + (unit.y - other.y) ** 2
      );

      if (dist <= searchRadius) {
        // Score based on distance and health (prioritize closer, weaker targets)
        const healthFactor = 1 - (other.hp / other.getMaxHp());
        const distFactor = 1 - (dist / searchRadius);
        const score = (healthFactor * 0.6) + (distFactor * 0.4);

        if (score > bestScore) {
          bestScore = score;
          bestTarget = other;
        }
      }
    }

    const isRanged =
      unit.kind === UnitKind.Bowman ||
      unit.kind === UnitKind.WarMachine ||
      unit.kind === UnitKind.Shaman;

    if (bestTarget) {
      this.unitManager.attackUnit(unit.id, bestTarget.id);
      if (isRanged) {
        unit.projectileTargetX = bestTarget.x;
        unit.projectileTargetY = bestTarget.y;
      }
    } else if (isRanged) {
      unit.projectileTargetX = null;
      unit.projectileTargetY = null;
    }
  }

  private tryAttackInRange(unit: import('./Unit').Unit): void {
    const isRanged =
      unit.kind === UnitKind.Bowman ||
      unit.kind === UnitKind.WarMachine ||
      unit.kind === UnitKind.Shaman;

    for (const other of this.unitManager.getAliveUnits()) {
      if (other.id === unit.id) continue;
      if (!other.canFight()) continue;
      if (other.isGarrisoned()) continue;
      if (!this.isHostile(unit.ownerId, other.ownerId)) continue;

      const dist = Math.sqrt(
        (unit.x - other.x) ** 2 + (unit.y - other.y) ** 2
      );

      if (dist <= unit.getAttackRange()) {
        this.unitManager.attackUnit(unit.id, other.id);
        if (isRanged) {
          unit.projectileTargetX = other.x;
          unit.projectileTargetY = other.y;
        }
        return;
      }
    }
  }
}
