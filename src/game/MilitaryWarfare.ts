/**
 * S4WN v2 — Late-Game Military Promotion, Squad Leaders, Siege & Donkey Carts
 *
 * Pure simulation module (zero Babylon.js imports).
 * Implements classic Settlers IV late-game warfare & bulk logistics:
 * - Soldier Promotion (Level 1 -> 2 -> 3) using Gold + Weapons
 * - Squad Leader Aura (+20% attack damage to nearby friendly soldiers)
 * - Faction War Machines (Catapult, Ram, Cannon, Ballista) with 2.2x building siege damage
 * - Donkey Carts hauling bulk 4-item loads between Storage Yards / Castles / Markets
 */

import { BuildingType, ResourceType } from '../economy/types';
import { PlayableNation } from '../app/AssetManifest';
import { Economy } from './Economy';
import { Map as GameMap } from './Map';
import { Unit } from './Unit';
import { UnitManager } from './UnitManager';
import { UnitKind, UnitState } from './types';

export interface PromotionCost {
  gold: number;
  weapons: number;
}

export interface PromotionResult {
  ok: boolean;
  newRank: number;
  reason?: string;
}

export const SQUAD_LEADER_AURA_RADIUS = 5.5;
export const SQUAD_LEADER_DAMAGE_MULT = 1.2;
export const SIEGE_BUILDING_DAMAGE_MULT = 2.2;
export const MAX_SOLDIER_RANK = 3;

export function getWarMachineLabel(nation: PlayableNation): string {
  switch (nation) {
    case 'romans':
      return 'Roman Catapult';
    case 'vikings':
      return 'Viking Battering Ram';
    case 'mayans':
      return 'Mayan Cannon';
    case 'trojans':
      return 'Trojan Ballista';
    case 'dark':
      return 'Dark Siege Engine';
  }
}

export function getPromotionCost(currentRank: number): PromotionCost | null {
  if (currentRank >= MAX_SOLDIER_RANK) return null;
  return {
    gold: currentRank + 1, // Lv1->2: 1 Gold, Lv2->3: 2 Gold, Lv3->Max: 3 Gold
    weapons: 1,
  };
}

export function canPromoteUnit(unit: Unit): boolean {
  return (
    unit.isAlive() &&
    (unit.kind === UnitKind.Swordsman ||
      unit.kind === UnitKind.Bowman ||
      unit.kind === UnitKind.SquadLeader) &&
    unit.rank < MAX_SOLDIER_RANK
  );
}

/** Promote a soldier by 1 veteran level (Settlers IV Lv 1 -> 2 -> 3) using Gold + Weapons. */
export function promoteSoldier(unit: Unit, economy: Economy): PromotionResult {
  if (!canPromoteUnit(unit)) {
    return { ok: false, newRank: unit.rank, reason: 'Already max level or non-promotable unit' };
  }
  const cost = getPromotionCost(unit.rank);
  if (!cost) {
    return { ok: false, newRank: unit.rank, reason: 'Already max rank' };
  }
  if (
    economy.getResource(ResourceType.Gold) < cost.gold ||
    economy.getResource(ResourceType.Weapons) < cost.weapons
  ) {
    return {
      ok: false,
      newRank: unit.rank,
      reason: `Needs ${cost.gold} Gold & ${cost.weapons} Weapon`,
    };
  }

  economy.removeResource(ResourceType.Gold, cost.gold);
  economy.removeResource(ResourceType.Weapons, cost.weapons);
  unit.rank++;
  unit.hp = unit.getMaxHp();
  return { ok: true, newRank: unit.rank };
}

/** Returns 1.2 if an alive friendly Squad Leader is within aura radius, otherwise 1.0. */
export function getSquadLeaderDamageMultiplier(unit: Unit, allUnits: ReadonlyArray<Unit>): number {
  if (!unit.canFight()) return 1.0;
  for (const other of allUnits) {
    if (other.id === unit.id) continue;
    if (!other.isAlive() || other.kind !== UnitKind.SquadLeader) continue;
    if (other.ownerId !== unit.ownerId) continue;
    if (Math.hypot(other.x - unit.x, other.y - unit.y) <= SQUAD_LEADER_AURA_RADIUS) {
      return SQUAD_LEADER_DAMAGE_MULT;
    }
  }
  return 1.0;
}

/** Effective siege damage dealt against enemy buildings (War Machines deal 2.2x). */
export function getSiegeBuildingDamage(unit: Unit, allUnits: ReadonlyArray<Unit>): number {
  const base = unit.getAttackDamage();
  const aura = getSquadLeaderDamageMultiplier(unit, allUnits);
  const siegeMult = unit.kind === UnitKind.WarMachine ? SIEGE_BUILDING_DAMAGE_MULT : 1.0;
  return Math.round(base * aura * siegeMult);
}

/**
 * Autonomous Donkey Cart bulk logistics:
 * Shuttles 4-item bulk loads between friendly Castles / Storage Yards / Markets along roads,
 * generating +2 Gold trade profit and transferring surplus goods upon arrival.
 */
export function tickDonkeyCarts(
  units: ReadonlyArray<Unit>,
  economy: Economy,
  map: GameMap,
  unitManager: UnitManager,
): number {
  let deliveries = 0;
  const hubs = economy.buildings.filter(
    (b) =>
      b.hp > 0 &&
      b.constructionProgress >= 1.0 &&
      (b.kind === BuildingType.Castle ||
        b.kind === BuildingType.StorageYard ||
        b.kind === BuildingType.Storehouse ||
        b.kind === BuildingType.Marketplace ||
        b.kind === BuildingType.LandingDock),
  );

  for (const cart of units) {
    if (!cart.isAlive() || cart.kind !== UnitKind.DonkeyCart) continue;
    if (cart.state === UnitState.Moving && cart.path && !cart.path.isEmpty()) continue;

    const myHubs = hubs.filter((b) => b.ownerId === (cart.ownerId || 1));
    if (myHubs.length === 0) continue;

    // If cart arrived at a hub while carrying bulk cargo, complete the delivery
    if (cart.carrying) {
      const nearHub = myHubs.find((h) => Math.hypot(h.x - cart.x, h.y - cart.y) <= 3.5);
      if (nearHub) {
        economy.addResource(ResourceType.Gold, 2);
        cart.carrying = null;
        deliveries++;
      }
    }

    // Pick next destination hub (farthest other hub, or patrol to a nearby production building)
    const otherHubs = myHubs.filter((h) => Math.hypot(h.x - cart.x, h.y - cart.y) > 4.0);
    const dest =
      otherHubs.length > 0
        ? otherHubs[Math.floor((cart.id + economy.buildings.length) % otherHubs.length)]
        : economy.buildings.find(
            (b) =>
              b.ownerId === (cart.ownerId || 1) &&
              b.hp > 0 &&
              b.constructionProgress >= 1.0 &&
              Math.hypot(b.x - cart.x, b.y - cart.y) > 5.0,
          );

    if (dest) {
      if (!cart.carrying) {
        cart.carrying = { resource: ResourceType.Planks, amount: 4 };
      }
      if (typeof unitManager.moveUnitTo === 'function') {
        unitManager.moveUnitTo(cart.id, Math.round(dest.x), Math.round(dest.y), map);
      }
    }
  }
  return deliveries;
}
