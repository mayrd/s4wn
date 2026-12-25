/**
 * SCE — Settlers II × IV Hybrid 5-Tier Soldier Rank & Promotion System
 *
 * Pure simulation module (zero PixiJS/DOM imports) so rank stats, deterministic
 * crit/double-shot rolls, Castle-only Gold + Beer promotions, and morale auras
 * stay 100% unit-testable and lockstep-deterministic across Couch Multiplayer.
 */

import { BuildingType, ResourceType } from '../economy/types';
import type { Economy } from './Economy';
import type { Unit } from './Unit';
import type { UnitManager } from './UnitManager';
import { UnitKind } from './types';

export const MAX_SOLDIER_RANK = 4; // 0..4 => Stufe 1..5

export type SoldierRankId = 'recruit' | 'private' | 'sergeant' | 'captain' | 'general';
export type SoldierRankVisualTier = 'iron' | 'bronze' | 'silver' | 'gold' | 'royal';

export interface RankRoleStats {
  maxHp: number;
  attackDamage: number;
  attackInterval: number;
  attackRange: number;
  armorReduction: number; // [0..0.5]
  critChance: number;     // [0..1]
  critMultiplier: number; // e.g. 1.5
  doubleShotChance: number; // Bowman only [0..1]
}

export interface SoldierRankSpec {
  rank: number;      // 0..4
  level: number;     // 1..5 (display)
  id: SoldierRankId;
  visualTier: SoldierRankVisualTier;
  visualScale: number;
  /** Cost to upgrade FROM (rank - 1) TO this rank. Null for base rank 0. */
  upgradeCostFromPrev: { gold: number; beer: number } | null;
  moraleAuraBonus: number;  // e.g. 0.12 => +12% allied tower volley dmg
  duelVictoryHeal: number;  // HP restored to Swordsman upon winning a 1:1 duel
  swordsman: RankRoleStats;
  bowman: RankRoleStats;
}

export const SOLDIER_RANK_SPECS: readonly SoldierRankSpec[] = [
  {
    rank: 0,
    level: 1,
    id: 'recruit',
    visualTier: 'iron',
    visualScale: 1.0,
    upgradeCostFromPrev: null,
    moraleAuraBonus: 0,
    duelVictoryHeal: 0,
    swordsman: {
      maxHp: 140,
      attackDamage: 22,
      attackInterval: 58,
      attackRange: 1.15,
      armorReduction: 0,
      critChance: 0,
      critMultiplier: 1.0,
      doubleShotChance: 0,
    },
    bowman: {
      maxHp: 95,
      attackDamage: 16,
      attackInterval: 46,
      attackRange: 7.5,
      armorReduction: 0,
      critChance: 0,
      critMultiplier: 1.0,
      doubleShotChance: 0,
    },
  },
  {
    rank: 1,
    level: 2,
    id: 'private',
    visualTier: 'bronze',
    visualScale: 1.04,
    upgradeCostFromPrev: { gold: 1, beer: 1 },
    moraleAuraBonus: 0,
    duelVictoryHeal: 0,
    swordsman: {
      maxHp: 185,
      attackDamage: 29,
      attackInterval: 54,
      attackRange: 1.15,
      armorReduction: 0.1,
      critChance: 0,
      critMultiplier: 1.0,
      doubleShotChance: 0,
    },
    bowman: {
      maxHp: 125,
      attackDamage: 21,
      attackInterval: 42,
      attackRange: 8.1,
      armorReduction: 0.05,
      critChance: 0,
      critMultiplier: 1.0,
      doubleShotChance: 0,
    },
  },
  {
    rank: 2,
    level: 3,
    id: 'sergeant',
    visualTier: 'silver',
    visualScale: 1.08,
    upgradeCostFromPrev: { gold: 2, beer: 2 },
    moraleAuraBonus: 0,
    duelVictoryHeal: 0,
    swordsman: {
      maxHp: 240,
      attackDamage: 38,
      attackInterval: 50,
      attackRange: 1.15,
      armorReduction: 0.18,
      critChance: 0.15,
      critMultiplier: 1.5,
      doubleShotChance: 0,
    },
    bowman: {
      maxHp: 160,
      attackDamage: 28,
      attackInterval: 39,
      attackRange: 8.6,
      armorReduction: 0.1,
      critChance: 0.15,
      critMultiplier: 1.5,
      doubleShotChance: 0,
    },
  },
  {
    rank: 3,
    level: 4,
    id: 'captain',
    visualTier: 'gold',
    visualScale: 1.12,
    upgradeCostFromPrev: { gold: 3, beer: 3 },
    moraleAuraBonus: 0.12,
    duelVictoryHeal: 0,
    swordsman: {
      maxHp: 310,
      attackDamage: 48,
      attackInterval: 46,
      attackRange: 1.15,
      armorReduction: 0.24,
      critChance: 0.25,
      critMultiplier: 1.5,
      doubleShotChance: 0,
    },
    bowman: {
      maxHp: 205,
      attackDamage: 36,
      attackInterval: 36,
      attackRange: 9.2,
      armorReduction: 0.15,
      critChance: 0.25,
      critMultiplier: 1.5,
      doubleShotChance: 0.15,
    },
  },
  {
    rank: 4,
    level: 5,
    id: 'general',
    visualTier: 'royal',
    visualScale: 1.17,
    upgradeCostFromPrev: { gold: 4, beer: 4 },
    moraleAuraBonus: 0.15,
    duelVictoryHeal: 30,
    swordsman: {
      maxHp: 400,
      attackDamage: 62,
      attackInterval: 42,
      attackRange: 1.15,
      armorReduction: 0.3,
      critChance: 0.35,
      critMultiplier: 1.65,
      doubleShotChance: 0,
    },
    bowman: {
      maxHp: 265,
      attackDamage: 46,
      attackInterval: 33,
      attackRange: 9.8,
      armorReduction: 0.2,
      critChance: 0.35,
      critMultiplier: 1.65,
      doubleShotChance: 0.35,
    },
  },
] as const;

export function clampSoldierRank(rank: number): number {
  if (!Number.isFinite(rank)) return 0;
  return Math.max(0, Math.min(MAX_SOLDIER_RANK, Math.floor(rank)));
}

export function getSoldierRankSpec(rank: number): SoldierRankSpec {
  return SOLDIER_RANK_SPECS[clampSoldierRank(rank)];
}

export function getSoldierStatsForKindAndRank(
  kind: UnitKind,
  rank: number,
): RankRoleStats | null {
  const spec = getSoldierRankSpec(rank);
  if (kind === UnitKind.Swordsman) return spec.swordsman;
  if (kind === UnitKind.Bowman) return spec.bowman;
  return null;
}

/** Cost to promote a soldier from `currentRank` to `currentRank + 1` (Gold + Beer). */
export function getNextRankPromotionCost(
  currentRank: number,
): { gold: number; beer: number } | null {
  const next = Math.floor(currentRank) + 1;
  if (next < 1 || next > MAX_SOLDIER_RANK) return null;
  const cost = SOLDIER_RANK_SPECS[next].upgradeCostFromPrev;
  return cost ? { gold: cost.gold, beer: cost.beer } : null;
}

/** Pure deterministic [0, 1) pseudo-random roll safe for lockstep multiplayer. */
export function computeDeterministicRoll(seed: number): number {
  let x = (Math.floor(seed) | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

/** Compute effective hit damage applying attacker crit, morale aura, and defender armor reduction. */
export function computeSoldierHitDamage(
  attacker: Unit,
  defender: Unit,
  rollSeed: number,
  moraleMult = 1.0,
): { damage: number; isCrit: boolean } {
  const baseDmg = attacker.getAttackDamage() * moraleMult;
  const critChance = attacker.getCritChance();
  const isCrit = critChance > 0 && computeDeterministicRoll(rollSeed) < critChance;
  const rawDmg = isCrit ? baseDmg * attacker.getCritMultiplier() : baseDmg;
  const armor = defender.getArmorReduction();
  const finalDmg = Math.max(1, Math.round(rawDmg * (1 - armor)));
  return { damage: finalDmg, isCrit };
}

export interface CastlePromotionResult {
  ok: boolean;
  unitId?: number;
  newRank?: number;
  reason?: string;
}

/**
 * Promote one garrisoned Swordsman or Bowman of `fromRank` strictly inside the owner's Castle
 * using Gold + Beer from the owner's stockpile.
 */
export function promoteCastleSoldier(
  economy: Economy,
  unitManager: UnitManager,
  castleIndex: number,
  ownerId: number,
  kind: UnitKind.Swordsman | UnitKind.Bowman,
  fromRank: number,
): CastlePromotionResult {
  const castle = economy.getBuilding(castleIndex);
  if (!castle || castle.ownerId !== ownerId || castle.hp <= 0) {
    return { ok: false, reason: 'Castle not found' };
  }
  if (castle.kind !== BuildingType.Castle || castle.constructionProgress < 1.0) {
    return { ok: false, reason: 'Promotions require the starting Castle' };
  }
  const cost = getNextRankPromotionCost(fromRank);
  if (!cost) {
    return { ok: false, reason: 'Soldier is already at max rank' };
  }
  const gold = economy.getResource(ResourceType.Gold, ownerId);
  const beer = economy.getResource(ResourceType.Beer, ownerId);
  if (gold < cost.gold || beer < cost.beer) {
    return { ok: false, reason: `Needs ${cost.gold} Gold & ${cost.beer} Beer` };
  }

  const target = (castle.garrisonUnitIds ?? [])
    .map((id) => unitManager.getUnit(id))
    .find(
      (u): u is Unit =>
        Boolean(u && u.isAlive() && u.ownerId === ownerId && u.kind === kind && u.rank === fromRank),
    );
  if (!target) {
    return { ok: false, reason: 'No matching soldier stationed in Castle' };
  }

  economy.removeResource(ResourceType.Gold, cost.gold, ownerId);
  economy.removeResource(ResourceType.Beer, cost.beer, ownerId);
  target.rank = fromRank + 1;
  target.hp = target.getMaxHp();
  return { ok: true, unitId: target.id, newRank: target.rank };
}
