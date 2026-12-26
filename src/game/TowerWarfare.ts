/**
 * SCE — Settlers II × IV Hybrid Tower Warfare Engine
 *
 * Pure simulation module (zero PixiJS/DOM imports):
 * - Garrison-first HQ: all soldiers stay inside Castles / GuardTowers / Fortresses
 * - Role-capped GuardTower staffing: max 3 Swordsmen + 2 Bowmen (auto-staffs 1 on build)
 * - Settlers II tower-to-tower assaults (always preserves >= 1 defender per source tower)
 * - Strict 1:1 Swordsman duels outside the target building doorway
 * - Elevated Bowmen arrow volleys fired from garrisoned archers (with crit & double-shot)
 * - Tower capture & breach routing once all defending Swordsmen fall
 */

import { BuildingType, GarrisonRoleLimits, garrisonRoleLimits } from '../economy/types';
import type { AlertInbox } from './AlertInbox';
import type { DiplomacyManager } from './Diplomacy';
import type { BuildingData, Economy } from './Economy';
import type { Map as GameMap } from './Map';
import {
  computeDeterministicRoll,
  computeSoldierHitDamage,
} from './SoldierRanks';
import type { Unit } from './Unit';
import type { UnitManager } from './UnitManager';
import { UnitKind, UnitStance, UnitState } from './types';
import { resolveDoorwayDropTile } from './WorkerActivity';
import { findBuildingPerimeterTiles } from './BuildingSiege';

export const TOWER_ASSAULT_RANGE = 24;
export const DUEL_ENGAGE_DIST = 4.2;
export const DUEL_STANDOFF_RADIUS = 3.0;

export interface TowerProjectileEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elevated?: boolean;
  isCrit?: boolean;
}

export interface CombatEventRef {
  type: 'heal' | 'tower_capture' | 'raid_warning' | 'theft';
  x: number;
  y: number;
  ownerId?: number;
}

export interface BuildingGarrisonBreakdown {
  swordsmen: Unit[];
  bowmen: Unit[];
  total: number;
  limits: GarrisonRoleLimits;
  desiredSwordsmen: number;
  desiredBowmen: number;
  enRouteSwordsmen: number;
  enRouteBowmen: number;
  moraleAuraMult: number;
}

export interface AssaultSourceContribution {
  buildingIndex: number;
  kind: BuildingType;
  x: number;
  y: number;
  availableSwordsmen: number;
}

export interface TowerAssaultPlan {
  targetBuildingIndex: number;
  maxAttackers: number;
  sourceTowerCount: number;
  sources: AssaultSourceContribution[];
}

export interface TowerAssaultResult {
  ok: boolean;
  dispatchedCount: number;
  sourceTowerCount: number;
}

export interface TowerSoldierItem {
  id: number;
  kind: 'swordsman' | 'bowman';
  rank: number;
  hp: number;
  maxHp: number;
  attack: number;
  enRoute: boolean;
}

export interface TowerSoldierTransferLists {
  towerSoldiers: TowerSoldierItem[];
  castleReserveSoldiers: TowerSoldierItem[];
  hasCastleSpace: boolean;
}

export interface TowerSoldierTransferResult {
  ok: boolean;
  reason?:
    | 'invalid_building'
    | 'no_castle'
    | 'castle_full'
    | 'tower_full'
    | 'role_full'
    | 'invalid_soldier'
    | 'not_in_tower'
    | 'not_in_castle';
  unitId?: number;
  territoryChanged?: boolean;
}

export function isMilitaryGarrisonBuilding(kind: BuildingType): boolean {
  return (
    kind === BuildingType.GuardTower ||
    kind === BuildingType.Fortress ||
    kind === BuildingType.DarkFortress ||
    kind === BuildingType.Castle
  );
}

export function isTowerBuilding(kind: BuildingType): boolean {
  return (
    kind === BuildingType.GuardTower ||
    kind === BuildingType.Fortress ||
    kind === BuildingType.DarkFortress
  );
}

function defaultDesiredForBuilding(b: BuildingData): { swordsmen: number; bowmen: number } {
  if (isTowerBuilding(b.kind)) {
    const limits = garrisonRoleLimits(b.kind);
    return {
      swordsmen: Math.max(0, Math.min(limits.maxSwordsmen, b.desiredSwordsmen ?? 1)),
      bowmen: Math.max(0, Math.min(limits.maxBowmen, b.desiredBowmen ?? 0)),
    };
  }
  return { swordsmen: 0, bowmen: 0 };
}

/** Detailed breakdown of garrisoned & en-route soldiers and morale aura for a military building. */
export function getBuildingGarrisonBreakdown(
  building: BuildingData,
  unitManager: UnitManager,
): BuildingGarrisonBreakdown {
  const limits = garrisonRoleLimits(building.kind);
  const swordsmen: Unit[] = [];
  const bowmen: Unit[] = [];
  let maxAura = 0;

  for (const uid of building.garrisonUnitIds ?? []) {
    const u = unitManager.getUnit(uid);
    if (!u || !u.isAlive() || u.garrisonBuildingIndex !== building.index) continue;
    if (u.kind === UnitKind.Swordsman) swordsmen.push(u);
    else if (u.kind === UnitKind.Bowman) bowmen.push(u);
    const aura = u.getMoraleAuraBonus();
    if (aura > maxAura) maxAura = aura;
  }

  swordsmen.sort((a, b) => b.rank - a.rank);
  bowmen.sort((a, b) => b.rank - a.rank);

  let enRouteSwordsmen = 0;
  let enRouteBowmen = 0;
  for (const u of unitManager.getAliveUnits()) {
    if (u.ownerId !== building.ownerId || u.isGarrisoned()) continue;
    if (u.garrisonTargetBuildingIndex !== building.index) continue;
    if (u.kind === UnitKind.Swordsman) enRouteSwordsmen++;
    else if (u.kind === UnitKind.Bowman) enRouteBowmen++;
  }

  const desired = defaultDesiredForBuilding(building);
  return {
    swordsmen,
    bowmen,
    total: swordsmen.length + bowmen.length,
    limits,
    desiredSwordsmen: desired.swordsmen,
    desiredBowmen: desired.bowmen,
    enRouteSwordsmen,
    enRouteBowmen,
    moraleAuraMult: 1 + maxAura,
  };
}

/** True when a building has both total and per-role garrison capacity for `unitKind`. */
export function canAcceptGarrisonSoldier(
  building: BuildingData,
  unitKind: UnitKind,
  unitManager: UnitManager,
): boolean {
  const br = getBuildingGarrisonBreakdown(building, unitManager);
  if (br.total >= br.limits.total) return false;
  if (unitKind === UnitKind.Swordsman) return br.swordsmen.length < br.limits.maxSwordsmen;
  if (unitKind === UnitKind.Bowman) return br.bowmen.length < br.limits.maxBowmen;
  return br.total < br.limits.total;
}

/** Update desired Swordsman/Bowman garrison counts for a player/AI GuardTower or Fortress. */
export function setTowerGarrisonTarget(
  economy: Economy,
  _unitManager: UnitManager,
  _map: GameMap,
  buildingIndex: number,
  ownerId: number,
  desiredSwordsmen: number,
  desiredBowmen: number,
): boolean {
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || !isTowerBuilding(b.kind)) {
    return false;
  }
  const limits = garrisonRoleLimits(b.kind);
  b.desiredSwordsmen = Math.max(0, Math.min(limits.maxSwordsmen, Math.floor(desiredSwordsmen)));
  b.desiredBowmen = Math.max(0, Math.min(limits.maxBowmen, Math.floor(desiredBowmen)));
  return true;
}

function toTowerSoldierItem(u: Unit, enRoute: boolean): TowerSoldierItem {
  return {
    id: u.id,
    kind: u.kind === UnitKind.Bowman ? 'bowman' : 'swordsman',
    rank: u.rank,
    hp: Math.max(0, Math.round(u.hp)),
    maxHp: Math.max(1, Math.round(u.getMaxHp())),
    attack: Math.round(u.getAttackDamage()),
    enRoute,
  };
}

function compareTowerSoldiers(a: TowerSoldierItem, c: TowerSoldierItem): number {
  if (a.kind !== c.kind) return a.kind === 'swordsman' ? -1 : 1;
  if (a.enRoute !== c.enRoute) return a.enRoute ? 1 : -1;
  if (a.rank !== c.rank) return c.rank - a.rank;
  if (a.hp !== c.hp) return c.hp - a.hp;
  return a.id - c.id;
}

/** Return sorted stationed/en-route soldiers for a tower/fortress and available Castle HQ reserve soldiers. */
export function getTowerSoldierTransferLists(
  building: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
): TowerSoldierTransferLists {
  const towerBr = getBuildingGarrisonBreakdown(building, unitManager);
  const towerSoldiers: TowerSoldierItem[] = [
    ...towerBr.swordsmen.map((u) => toTowerSoldierItem(u, false)),
    ...towerBr.bowmen.map((u) => toTowerSoldierItem(u, false)),
  ];

  for (const u of unitManager.getAliveUnits()) {
    if (u.ownerId !== building.ownerId || u.isGarrisoned()) continue;
    if (u.garrisonTargetBuildingIndex !== building.index) continue;
    if (u.kind !== UnitKind.Swordsman && u.kind !== UnitKind.Bowman) continue;
    towerSoldiers.push(toTowerSoldierItem(u, true));
  }
  towerSoldiers.sort(compareTowerSoldiers);

  const castle = findOwnerCastle(economy, building.ownerId);
  const castleReserveSoldiers: TowerSoldierItem[] = [];
  let hasCastleSpace = false;
  if (castle) {
    const castleBr = getBuildingGarrisonBreakdown(castle, unitManager);
    hasCastleSpace = castleBr.total < castleBr.limits.total;
    castleReserveSoldiers.push(
      ...castleBr.swordsmen.map((u) => toTowerSoldierItem(u, false)),
      ...castleBr.bowmen.map((u) => toTowerSoldierItem(u, false)),
    );
    castleReserveSoldiers.sort(compareTowerSoldiers);
  }

  return { towerSoldiers, castleReserveSoldiers, hasCastleSpace };
}

/** Send one exact soldier stationed in (or marching to) a GuardTower/Fortress back to the Castle HQ. */
export function sendTowerSoldierToCastle(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  buildingIndex: number,
  ownerId: number,
  unitId: number,
): TowerSoldierTransferResult {
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || b.constructionProgress < 1.0 || !isTowerBuilding(b.kind)) {
    return { ok: false, reason: 'invalid_building' };
  }
  const castle = findOwnerCastle(economy, ownerId);
  if (!castle) {
    return { ok: false, reason: 'no_castle' };
  }
  const soldier = unitManager.getUnit(unitId);
  if (
    !soldier ||
    !soldier.isAlive() ||
    soldier.ownerId !== ownerId ||
    (soldier.kind !== UnitKind.Swordsman && soldier.kind !== UnitKind.Bowman)
  ) {
    return { ok: false, reason: 'invalid_soldier' };
  }

  const isGarrisonedInTower =
    soldier.garrisonBuildingIndex === b.index && Boolean(b.garrisonUnitIds?.includes(soldier.id));
  const isEnRouteToTower =
    !soldier.isGarrisoned() && soldier.garrisonTargetBuildingIndex === b.index;
  if (!isGarrisonedInTower && !isEnRouteToTower) {
    return { ok: false, reason: 'not_in_tower' };
  }
  if (!canAcceptGarrisonSoldier(castle, soldier.kind, unitManager)) {
    return { ok: false, reason: 'castle_full' };
  }

  // Capture breakdown before mutating so desired counts stay synchronized with remaining committed soldiers
  const br = getBuildingGarrisonBreakdown(b, unitManager);
  let territoryChanged = false;

  if (isGarrisonedInTower) {
    economy.ungarrisonUnit(b.index, soldier.id);
    soldier.ungarrison();
    const drop = resolveDoorwayDropTile(map, b.x, b.y);
    soldier.x = drop.x;
    soldier.y = drop.y;
    territoryChanged = true;
  }

  soldier.homeBuildingIndex = castle.index;
  soldier.garrisonTargetBuildingIndex = castle.index;
  soldier.isReturningToGarrison = true;
  unitManager.moveUnitTo(soldier.id, castle.x, castle.y, map);

  if (soldier.kind === UnitKind.Swordsman) {
    const rem = Math.max(0, br.swordsmen.length + br.enRouteSwordsmen - 1);
    b.desiredSwordsmen = Math.min(br.desiredSwordsmen, rem);
    b.desiredBowmen = br.desiredBowmen;
  } else {
    const rem = Math.max(0, br.bowmen.length + br.enRouteBowmen - 1);
    b.desiredBowmen = Math.min(br.desiredBowmen, rem);
    b.desiredSwordsmen = br.desiredSwordsmen;
  }

  return { ok: true, unitId: soldier.id, territoryChanged };
}

/** Summon one exact soldier from the owner's Castle HQ reserve into a GuardTower/Fortress. */
export function callCastleSoldierToTower(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  buildingIndex: number,
  ownerId: number,
  unitId: number,
): TowerSoldierTransferResult {
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || b.constructionProgress < 1.0 || !isTowerBuilding(b.kind)) {
    return { ok: false, reason: 'invalid_building' };
  }
  const castle = findOwnerCastle(economy, ownerId);
  if (!castle) {
    return { ok: false, reason: 'no_castle' };
  }
  const soldier = unitManager.getUnit(unitId);
  if (
    !soldier ||
    !soldier.isAlive() ||
    soldier.ownerId !== ownerId ||
    (soldier.kind !== UnitKind.Swordsman && soldier.kind !== UnitKind.Bowman)
  ) {
    return { ok: false, reason: 'invalid_soldier' };
  }

  const isInCastle =
    soldier.garrisonBuildingIndex === castle.index && Boolean(castle.garrisonUnitIds?.includes(soldier.id));
  if (!isInCastle) {
    return { ok: false, reason: 'not_in_castle' };
  }

  const br = getBuildingGarrisonBreakdown(b, unitManager);
  if (br.total + br.enRouteSwordsmen + br.enRouteBowmen >= br.limits.total) {
    return { ok: false, reason: 'tower_full' };
  }
  if (soldier.kind === UnitKind.Swordsman) {
    if (br.swordsmen.length + br.enRouteSwordsmen >= br.limits.maxSwordsmen) {
      return { ok: false, reason: 'role_full' };
    }
  } else {
    if (br.bowmen.length + br.enRouteBowmen >= br.limits.maxBowmen) {
      return { ok: false, reason: 'role_full' };
    }
  }

  economy.ungarrisonUnit(castle.index, soldier.id);
  soldier.ungarrison();
  const drop = resolveDoorwayDropTile(map, castle.x, castle.y);
  soldier.x = drop.x;
  soldier.y = drop.y;
  soldier.homeBuildingIndex = b.index;
  soldier.garrisonTargetBuildingIndex = b.index;
  soldier.isReturningToGarrison = false;
  unitManager.moveUnitTo(soldier.id, b.x, b.y, map);

  if (soldier.kind === UnitKind.Swordsman) {
    b.desiredSwordsmen = Math.min(
      br.limits.maxSwordsmen,
      Math.max(br.desiredSwordsmen, br.swordsmen.length + br.enRouteSwordsmen + 1),
    );
    b.desiredBowmen = br.desiredBowmen;
  } else {
    b.desiredBowmen = Math.min(
      br.limits.maxBowmen,
      Math.max(br.desiredBowmen, br.bowmen.length + br.enRouteBowmen + 1),
    );
    b.desiredSwordsmen = br.desiredSwordsmen;
  }

  return { ok: true, unitId: soldier.id, territoryChanged: true };
}

/** Plan a Settlers II assault from nearby friendly towers/castles, always keeping >= 1 defender per source. */
export function planTowerAssault(
  economy: Economy,
  unitManager: UnitManager,
  diplomacy: DiplomacyManager,
  attackerOwnerId: number,
  targetBuildingIndex: number,
): TowerAssaultPlan {
  const target = economy.getBuilding(targetBuildingIndex);
  if (!target || target.hp <= 0 || target.destructionTimer !== null || !diplomacy.isHostile(attackerOwnerId, target.ownerId)) {
    return { targetBuildingIndex, maxAttackers: 0, sourceTowerCount: 0, sources: [] };
  }

  const sources: AssaultSourceContribution[] = [];
  for (const b of economy.buildings) {
    if (b.ownerId !== attackerOwnerId || b.hp <= 0 || b.constructionProgress < 1.0) continue;
    if (!isMilitaryGarrisonBuilding(b.kind)) continue;
    const dist = Math.hypot(b.x - target.x, b.y - target.y);
    if (dist > TOWER_ASSAULT_RANGE) continue;
    const br = getBuildingGarrisonBreakdown(b, unitManager);
    // Always preserve at least 1 defender inside every attacking tower/castle
    const avail = Math.max(0, Math.min(br.swordsmen.length, br.total - 1));
    if (avail <= 0) continue;
    sources.push({
      buildingIndex: b.index,
      kind: b.kind,
      x: b.x,
      y: b.y,
      availableSwordsmen: avail,
    });
  }

  sources.sort(
    (a, b) =>
      Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y),
  );
  const maxAttackers = sources.reduce((sum, s) => sum + s.availableSwordsmen, 0);
  return {
    targetBuildingIndex,
    maxAttackers,
    sourceTowerCount: sources.length,
    sources,
  };
}

/** Dispatch Swordsmen from nearby friendly towers/castles toward an enemy military building. */
export function launchTowerAssault(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  diplomacy: DiplomacyManager,
  attackerOwnerId: number,
  targetBuildingIndex: number,
  requestedCount: number,
): TowerAssaultResult {
  const target = economy.getBuilding(targetBuildingIndex);
  if (!target || target.hp <= 0 || target.destructionTimer !== null) {
    return { ok: false, dispatchedCount: 0, sourceTowerCount: 0 };
  }
  const plan = planTowerAssault(economy, unitManager, diplomacy, attackerOwnerId, targetBuildingIndex);
  const toSend = Math.max(0, Math.min(Math.floor(requestedCount), plan.maxAttackers));
  if (toSend <= 0) {
    return { ok: false, dispatchedCount: 0, sourceTowerCount: plan.sourceTowerCount };
  }

  const approachTiles = findBuildingPerimeterTiles(map, target.x, target.y, toSend);
  let dispatched = 0;
  const usedSources = new Set<number>();

  for (const srcInfo of plan.sources) {
    if (dispatched >= toSend) break;
    const src = economy.getBuilding(srcInfo.buildingIndex);
    if (!src) continue;
    const br = getBuildingGarrisonBreakdown(src, unitManager);
    const take = Math.min(toSend - dispatched, srcInfo.availableSwordsmen);

    for (let i = 0; i < take; i++) {
      const soldier = br.swordsmen[i];
      if (!soldier) break;
      economy.ungarrisonUnit(src.index, soldier.id);
      soldier.ungarrison();
      const drop = resolveDoorwayDropTile(map, src.x, src.y);
      soldier.x = drop.x;
      soldier.y = drop.y;
      soldier.homeBuildingIndex = src.index;
      soldier.assaultTargetBuildingIndex = target.index;
      soldier.duelPartnerId = null;
      soldier.duelBuildingIndex = null;
      soldier.isReturningToGarrison = false;
      soldier.attackBuildingIndex = null;
      soldier.stance = UnitStance.Aggressive;
      const dest = approachTiles[dispatched % approachTiles.length];
      unitManager.moveUnitTo(soldier.id, dest.x, dest.y, map);
      usedSources.add(src.index);
      dispatched++;
    }
  }

  return {
    ok: dispatched > 0,
    dispatchedCount: dispatched,
    sourceTowerCount: usedSources.size,
  };
}

function findOwnerCastle(economy: Economy, ownerId: number): BuildingData | null {
  return (
    economy.buildings.find(
      (b) => b.ownerId === ownerId && b.kind === BuildingType.Castle && b.hp > 0 && b.constructionProgress >= 1.0,
    ) ?? null
  );
}

function dispatchFromCastle(
  castle: BuildingData,
  kind: UnitKind.Swordsman | UnitKind.Bowman,
  target: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
): boolean {
  const br = getBuildingGarrisonBreakdown(castle, unitManager);
  const pool = kind === UnitKind.Swordsman ? br.swordsmen : br.bowmen;
  const soldier = pool[0]; // highest rank first
  if (!soldier) return false;
  economy.ungarrisonUnit(castle.index, soldier.id);
  soldier.ungarrison();
  const drop = resolveDoorwayDropTile(map, castle.x, castle.y);
  soldier.x = drop.x;
  soldier.y = drop.y;
  soldier.homeBuildingIndex = target.index;
  soldier.garrisonTargetBuildingIndex = target.index;
  soldier.isReturningToGarrison = false;
  unitManager.moveUnitTo(soldier.id, target.x, target.y, map);
  return true;
}

/** Auto-staff GuardTowers/Fortresses from owner's Castle and keep idle soldiers garrisoned (never loose on meadow). */
export function tickTowerStaffing(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  _tick: number,
  autoGarrisonPausedUntil?: ReadonlyMap<number, number>,
  currentTick = 0,
): boolean {
  let territoryChanged = false;
  const alive = unitManager.getAliveUnits();

  // 1. Fulfill desired Swordsmen/Bowmen targets on every completed GuardTower/Fortress
  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || !isTowerBuilding(b.kind)) continue;
    if (b.desiredSwordsmen === undefined && b.desiredBowmen === undefined) {
      b.desiredSwordsmen = 1;
      b.desiredBowmen = 0;
    }
    if ((autoGarrisonPausedUntil?.get(b.index) ?? 0) > currentTick) continue;
    const hasActiveDuelist = alive.some(
      (u) => u.ownerId === b.ownerId && u.duelBuildingIndex === b.index && !u.isGarrisoned(),
    );
    if (hasActiveDuelist) continue;

    const br = getBuildingGarrisonBreakdown(b, unitManager);
    const castle = findOwnerCastle(economy, b.ownerId);

    const dispatchLooseFallback = (preferKind: UnitKind.Swordsman | UnitKind.Bowman | 'any'): boolean => {
      const candidates = alive
        .filter(
          (u) =>
            u.ownerId === b.ownerId &&
            !u.isGarrisoned() &&
            u.isIdle() &&
            u.garrisonTargetBuildingIndex === null &&
            u.assaultTargetBuildingIndex === null &&
            u.duelPartnerId === null &&
            u.duelBuildingIndex === null &&
            u.attackTargetId === null &&
            u.attackBuildingIndex === null &&
            u.patrolRoute === null &&
            u.attackMoveTarget === null &&
            u.garrisonCooldownTicks <= 0 &&
            (preferKind === 'any' ? u.canFight() : u.kind === preferKind),
        )
        .sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
      const g = candidates[0];
      if (!g) return false;
      const dist = Math.hypot(g.x - b.x, g.y - b.y);
      if (dist <= 2.95) {
        if (economy.garrisonUnit(b.index, g.id)) {
          g.garrison(b.index);
          g.x = b.x;
          g.y = b.y;
          territoryChanged = true;
          return true;
        }
        return false;
      }
      if (unitManager.moveUnitTo(g.id, b.x, b.y, map)) {
        g.homeBuildingIndex = b.index;
        g.garrisonTargetBuildingIndex = b.index;
        g.isReturningToGarrison = false;
        return true;
      }
      return false;
    };

    // Pull missing Swordsmen from Castle (fallback to loose idle soldier or Bowman if completely empty)
    if (br.swordsmen.length + br.enRouteSwordsmen < br.desiredSwordsmen) {
      let dispatched = castle
        ? dispatchFromCastle(castle, UnitKind.Swordsman, b, economy, unitManager, map)
        : false;
      if (!dispatched) {
        dispatched = dispatchLooseFallback(UnitKind.Swordsman);
      }
      if (!dispatched && br.total === 0 && br.enRouteBowmen === 0 && br.desiredBowmen === 0) {
        const bwFromCastle = castle
          ? dispatchFromCastle(castle, UnitKind.Bowman, b, economy, unitManager, map)
          : false;
        if (!bwFromCastle) {
          dispatchLooseFallback('any');
        }
      }
    }

    // Pull missing Bowmen from Castle (fallback to loose idle Bowman)
    if (br.bowmen.length + br.enRouteBowmen < br.desiredBowmen) {
      const dispatched = castle
        ? dispatchFromCastle(castle, UnitKind.Bowman, b, economy, unitManager, map)
        : false;
      if (!dispatched) {
        dispatchLooseFallback(UnitKind.Bowman);
      }
    }

    // Release excess Swordsmen back to Castle
    if (br.swordsmen.length > br.desiredSwordsmen && castle) {
      const excess = br.swordsmen[br.swordsmen.length - 1]; // lowest rank returns
      economy.ungarrisonUnit(b.index, excess.id);
      excess.ungarrison();
      const drop = resolveDoorwayDropTile(map, b.x, b.y);
      excess.x = drop.x;
      excess.y = drop.y;
      excess.homeBuildingIndex = castle.index;
      excess.garrisonTargetBuildingIndex = castle.index;
      excess.isReturningToGarrison = true;
      unitManager.moveUnitTo(excess.id, castle.x, castle.y, map);
      territoryChanged = true;
    }

    // Release excess Bowmen back to Castle
    if (br.bowmen.length > br.desiredBowmen && castle) {
      const excess = br.bowmen[br.bowmen.length - 1];
      economy.ungarrisonUnit(b.index, excess.id);
      excess.ungarrison();
      const drop = resolveDoorwayDropTile(map, b.x, b.y);
      excess.x = drop.x;
      excess.y = drop.y;
      excess.homeBuildingIndex = castle.index;
      excess.garrisonTargetBuildingIndex = castle.index;
      excess.isReturningToGarrison = true;
      unitManager.moveUnitTo(excess.id, castle.x, castle.y, map);
      territoryChanged = true;
    }
  }

  // 2. Advance soldiers marching into a garrison target
  for (const u of alive) {
    if (u.isGarrisoned() || u.garrisonTargetBuildingIndex === null) continue;
    const tb = economy.getBuilding(u.garrisonTargetBuildingIndex);
    if (
      !tb ||
      tb.hp <= 0 ||
      tb.destructionTimer !== null ||
      tb.ownerId !== u.ownerId ||
      tb.constructionProgress < 1.0 ||
      !canAcceptGarrisonSoldier(tb, u.kind, unitManager)
    ) {
      const castle = findOwnerCastle(economy, u.ownerId);
      if (castle && castle.index !== u.garrisonTargetBuildingIndex && canAcceptGarrisonSoldier(castle, u.kind, unitManager)) {
        u.garrisonTargetBuildingIndex = castle.index;
        u.isReturningToGarrison = true;
        unitManager.moveUnitTo(u.id, castle.x, castle.y, map);
      } else {
        u.garrisonTargetBuildingIndex = null;
        u.isReturningToGarrison = false;
      }
      continue;
    }

    const dist = Math.hypot(u.x - tb.x, u.y - tb.y);
    if (dist <= 2.95) {
      if (economy.garrisonUnit(tb.index, u.id)) {
        u.garrison(tb.index);
        u.x = tb.x;
        u.y = tb.y;
        territoryChanged = true;
      } else {
        u.garrisonTargetBuildingIndex = null;
      }
    } else if (!u.path || u.path.isEmpty()) {
      if (!unitManager.moveUnitTo(u.id, tb.x, tb.y, map)) {
        u.garrisonTargetBuildingIndex = null;
        u.garrisonCooldownTicks = 20;
      }
    }
  }

  // 3. No free soldiers standing idle on the meadow — route any idle soldier back into their home or Castle
  for (const u of alive) {
    if (u.kind !== UnitKind.Swordsman && u.kind !== UnitKind.Bowman) continue;
    if (u.isGarrisoned()) continue;
    if (
      u.assaultTargetBuildingIndex !== null ||
      u.duelPartnerId !== null ||
      u.duelBuildingIndex !== null ||
      u.garrisonTargetBuildingIndex !== null ||
      u.attackTargetId !== null ||
      u.attackBuildingIndex !== null ||
      u.patrolRoute !== null ||
      u.attackMoveTarget !== null ||
      u.garrisonCooldownTicks > 0
    ) {
      continue;
    }
    const home = u.homeBuildingIndex !== null ? economy.getBuilding(u.homeBuildingIndex) : undefined;
    const castle = findOwnerCastle(economy, u.ownerId);
    const dest =
      home && home.hp > 0 && home.ownerId === u.ownerId && home.constructionProgress >= 1.0 && canAcceptGarrisonSoldier(home, u.kind, unitManager)
        ? home
        : castle && canAcceptGarrisonSoldier(castle, u.kind, unitManager)
          ? castle
          : null;
    if (!dest) continue;
    const dist = Math.hypot(u.x - dest.x, u.y - dest.y);
    if (dist <= 2.95) {
      if (economy.garrisonUnit(dest.index, u.id)) {
        u.garrison(dest.index);
        u.x = dest.x;
        u.y = dest.y;
        territoryChanged = true;
      }
    } else if (unitManager.moveUnitTo(u.id, dest.x, dest.y, map)) {
      u.garrisonTargetBuildingIndex = dest.index;
      u.isReturningToGarrison = true;
    }
  }

  return territoryChanged;
}

/** Check whether a building still has any living Swordsman defending it (garrisoned or dueling outside). */
export function hasDefendingSwordsmen(
  building: BuildingData,
  unitManager: UnitManager,
): boolean {
  for (const uid of building.garrisonUnitIds ?? []) {
    const u = unitManager.getUnit(uid);
    if (u && u.isAlive() && u.kind === UnitKind.Swordsman && u.garrisonBuildingIndex === building.index) {
      return true;
    }
  }
  return unitManager
    .getAliveUnits()
    .some(
      (u) =>
        u.ownerId === building.ownerId &&
        u.kind === UnitKind.Swordsman &&
        !u.isGarrisoned() &&
        u.duelBuildingIndex === building.index,
    );
}

/**
 * Orchestrate strict 1:1 Swordsman duels outside attacked buildings, breach routing of Bowmen
 * once all defending Swordsmen fall, and authentic tower capture.
 */
export function tickTowerDuelsAndCapture(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  diplomacy: DiplomacyManager,
  tick: number,
  combatVisualEvents: CombatEventRef[],
  alertInbox: AlertInbox,
  localPlayerId: number,
): boolean {
  let territoryChanged = false;
  const alive = unitManager.getAliveUnits();

  // Clean dead/stale duel & assault references
  for (const u of alive) {
    if (u.duelPartnerId !== null) {
      const partner = unitManager.getUnit(u.duelPartnerId);
      if (!partner || !partner.isAlive() || partner.isGarrisoned()) {
        u.duelPartnerId = null;
        if (u.attackTargetId !== null && (!partner || u.attackTargetId === partner.id)) {
          u.attackTargetId = null;
        }
      }
    }
    if (u.assaultTargetBuildingIndex !== null) {
      const tb = economy.getBuilding(u.assaultTargetBuildingIndex);
      if (!tb || tb.hp <= 0 || tb.destructionTimer !== null || !diplomacy.isHostile(u.ownerId, tb.ownerId)) {
        u.assaultTargetBuildingIndex = null;
        u.duelPartnerId = null;
        const castle = findOwnerCastle(economy, u.ownerId);
        if (castle) {
          u.garrisonTargetBuildingIndex = castle.index;
          u.isReturningToGarrison = true;
          unitManager.moveUnitTo(u.id, castle.x, castle.y, map);
        }
      }
    }
  }

  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || b.destructionTimer !== null) continue;
    if (!isMilitaryGarrisonBuilding(b.kind)) continue;

    const nearAttackers = alive.filter(
      (u) =>
        !u.isGarrisoned() &&
        u.kind === UnitKind.Swordsman &&
        diplomacy.isHostile(b.ownerId, u.ownerId) &&
        (u.assaultTargetBuildingIndex === b.index || Math.hypot(u.x - b.x, u.y - b.y) <= DUEL_ENGAGE_DIST) &&
        Math.hypot(u.x - b.x, u.y - b.y) <= DUEL_ENGAGE_DIST,
    );

    const activeDefender = alive.find(
      (u) =>
        u.ownerId === b.ownerId &&
        u.kind === UnitKind.Swordsman &&
        !u.isGarrisoned() &&
        u.duelBuildingIndex === b.index,
    );

    // No attackers near this building -> return any outside defender back inside!
    if (nearAttackers.length === 0) {
      if (activeDefender) {
        const anyApproaching = alive.some(
          (u) =>
            !u.isGarrisoned() &&
            diplomacy.isHostile(b.ownerId, u.ownerId) &&
            Math.hypot(u.x - b.x, u.y - b.y) <= 6,
        );
        if (!anyApproaching) {
          activeDefender.duelBuildingIndex = null;
          activeDefender.duelPartnerId = null;
          activeDefender.attackTargetId = null;
          activeDefender.garrisonTargetBuildingIndex = b.index;
          activeDefender.isReturningToGarrison = true;
          unitManager.moveUnitTo(activeDefender.id, b.x, b.y, map);
        }
      }
      continue;
    }

    const br = getBuildingGarrisonBreakdown(b, unitManager);

    // Step 1: If no active outside Swordsman defender, deploy highest-rank Swordsman from garrison
    let defender = activeDefender ?? null;
    if (!defender && br.swordsmen.length > 0) {
      const nextDef = br.swordsmen[0];
      economy.ungarrisonUnit(b.index, nextDef.id);
      nextDef.ungarrison();
      const drop = resolveDoorwayDropTile(map, b.x, b.y);
      nextDef.x = drop.x;
      nextDef.y = drop.y;
      nextDef.duelBuildingIndex = b.index;
      nextDef.homeBuildingIndex = b.index;
      nextDef.duelPartnerId = null;
      nextDef.stance = UnitStance.Aggressive;
      defender = nextDef;
    }

    // Step 2: Strict 1:1 Swordsman duel lock — other waiting attackers hold perimeter outside!
    if (defender) {
      const sortedAttackers = [...nearAttackers].sort(
        (a, c) => Math.hypot(a.x - defender!.x, a.y - defender!.y) - Math.hypot(c.x - defender!.x, c.y - defender!.y),
      );
      if (
        defender.duelPartnerId !== null &&
        !sortedAttackers.some((a) => a.id === defender!.duelPartnerId)
      ) {
        const oldPartner = unitManager.getUnit(defender.duelPartnerId);
        if (oldPartner && oldPartner.duelPartnerId === defender.id) {
          oldPartner.duelPartnerId = null;
          if (oldPartner.attackTargetId === defender.id) oldPartner.attackTargetId = null;
        }
        defender.duelPartnerId = null;
      }
      if (defender.duelPartnerId === null) {
        const challenger = sortedAttackers.find((a) => a.duelPartnerId === null) ?? sortedAttackers[0];
        if (challenger) {
          defender.duelPartnerId = challenger.id;
          challenger.duelPartnerId = defender.id;
          defender.attackTargetId = challenger.id;
          challenger.attackTargetId = defender.id;
        }
      }
      for (const att of sortedAttackers) {
        if (att.id === defender.duelPartnerId) {
          att.duelPartnerId = defender.id;
          att.attackTargetId = defender.id;
        } else {
          // Hold waiting attackers cleanly outside without dogpiling
          if (att.attackTargetId === defender.id) {
            att.attackTargetId = null;
          }
          if (att.duelPartnerId === defender.id || att.duelPartnerId !== null) {
            att.duelPartnerId = null;
          }
          att.path = null;
          att.state = UnitState.Idle;
        }
      }
      continue;
    }

    // Step 3: 0 defending Swordsmen remain!
    if (isTowerBuilding(b.kind)) {
      const closestAtt = nearAttackers[0];
      if (br.bowmen.length > 0 && b.hp > b.maxHp * 0.6) {
        // Breach the doorway while Bowmen fire down from the tower
        const breachDmg = Math.max(8, Math.round(closestAtt.getAttackDamage() * 0.35));
        b.hp = Math.max(1, b.hp - breachDmg);
        closestAtt.state = UnitState.Fighting;
        continue;
      }

      // Capture the tower! Route surviving defending Bowmen
      const prevOwner = b.ownerId;
      const newOwner = closestAtt.ownerId;
      for (const bw of br.bowmen) {
        economy.ungarrisonUnit(b.index, bw.id);
        bw.ungarrison();
        bw.takeDamage(9999);
      }
      b.ownerId = newOwner;
      b.hp = Math.max(Math.round(b.maxHp * 0.55), Math.round(b.hp));

      const limits = garrisonRoleLimits(b.kind);
      const winners = nearAttackers.filter((u) => u.ownerId === newOwner && u.isAlive());
      let entered = 0;
      for (const w of winners) {
        w.assaultTargetBuildingIndex = null;
        w.duelPartnerId = null;
        w.attackTargetId = null;
        if (entered < limits.maxSwordsmen && economy.garrisonUnit(b.index, w.id)) {
          w.garrison(b.index);
          w.x = b.x;
          w.y = b.y;
          entered++;
        } else {
          const home = findOwnerCastle(economy, newOwner);
          if (home) {
            w.garrisonTargetBuildingIndex = home.index;
            w.isReturningToGarrison = true;
            unitManager.moveUnitTo(w.id, home.x, home.y, map);
          }
        }
      }
      b.desiredSwordsmen = Math.max(1, entered);
      b.desiredBowmen = 0;
      combatVisualEvents.push({ type: 'tower_capture', x: b.x, y: b.y, ownerId: newOwner });
      territoryChanged = true;

      if (newOwner === localPlayerId || prevOwner === localPlayerId) {
        const isLocalCapture = newOwner === localPlayerId;
        alertInbox.push(
          {
            category: 'warfare',
            code: isLocalCapture ? 'tower_captured' : 'tower_lost',
            params: { buildingKind: b.kind, x: Math.round(b.x), y: Math.round(b.y) },
            title: isLocalCapture ? 'Tower Captured!' : 'Tower Lost!',
            detail: isLocalCapture
              ? `Your soldiers captured a ${b.kind === BuildingType.Fortress ? 'Fortress' : 'Guard Tower'} at (${b.x}, ${b.y})`
              : `Enemy forces captured your tower at (${b.x}, ${b.y})`,
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: `tower-cap-${b.index}-${prevOwner}-${newOwner}`,
          },
          60,
        );
      }
    }
  }

  return territoryChanged;
}

/** Elevated Bowmen arrow volleys fired exclusively by garrisoned Bowmen inside towers/castles. */
export function tickTowerArcherFire(
  economy: Economy,
  unitManager: UnitManager,
  diplomacy: DiplomacyManager,
  tick: number,
  projectilesOut: TowerProjectileEvent[],
): void {
  const alive = unitManager.getAliveUnits();

  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || b.destructionTimer !== null) continue;
    if (!isMilitaryGarrisonBuilding(b.kind)) continue;
    const br = getBuildingGarrisonBreakdown(b, unitManager);
    if (br.bowmen.length === 0) continue;

    for (const bowman of br.bowmen) {
      if (bowman.attackCooldown > 0) {
        bowman.attackCooldown--;
        continue;
      }

      const range = bowman.getAttackRange();
      let target: Unit | null = null;
      let bestScore = -1;

      for (const other of alive) {
        if (other.isGarrisoned() || !diplomacy.isHostile(b.ownerId, other.ownerId)) continue;
        const dist = Math.hypot(other.x - b.x, other.y - b.y);
        if (dist > range) continue;
        const assaultingBonus = other.assaultTargetBuildingIndex === b.index ? 2.0 : 0;
        const score = assaultingBonus + (1 - dist / range) * 1.2 + (other.canFight() ? 0.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          target = other;
        }
      }

      if (!target) continue;

      const hit = computeSoldierHitDamage(
        bowman,
        target,
        tick * 31 + bowman.id * 17,
        br.moraleAuraMult,
      );
      target.takeDamage(hit.damage);
      projectilesOut.push({
        fromX: b.x,
        fromY: b.y,
        toX: target.x,
        toY: target.y,
        elevated: true,
        isCrit: hit.isCrit,
      });

      const doubleChance = bowman.getDoubleShotChance();
      if (doubleChance > 0 && computeDeterministicRoll(tick * 53 + bowman.id * 29) < doubleChance) {
        const secondTarget = target.isAlive()
          ? target
          : alive.find(
              (o) =>
                !o.isGarrisoned() &&
                diplomacy.isHostile(b.ownerId, o.ownerId) &&
                Math.hypot(o.x - b.x, o.y - b.y) <= range,
            ) ?? null;
        if (secondTarget) {
          const hit2 = computeSoldierHitDamage(
            bowman,
            secondTarget,
            tick * 71 + bowman.id * 13,
            br.moraleAuraMult * 0.75,
          );
          secondTarget.takeDamage(hit2.damage);
          projectilesOut.push({
            fromX: b.x,
            fromY: b.y,
            toX: secondTarget.x,
            toY: secondTarget.y,
            elevated: true,
            isCrit: hit2.isCrit,
          });
        }
      }

      bowman.attackCooldown = bowman.getAttackInterval();
    }
  }
}
