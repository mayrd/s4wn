/**
 * SCE — Faction-Specific Medicine Logistics & Tower/Fortress Healing
 *
 * Pure simulation module (zero PixiJS/DOM imports):
 * - Replaces the passive Healer's Hut aura with physical supply logistics:
 *   - Romans:  Winzer (Vineyard) → Wine
 *   - Vikings: Imkerei (Apiary) → Honey → Metbrauerei (MeadMaker) → Mead
 *   - Mayans:  Agavenfarm (AgaveFarm) → Agave → Tequilabrennerei (Distillery) → Tequila
 * - GuardTowers / Fortresses only register a high-priority demand when at least one
 *   stationed soldier is injured (`hp < maxHp`).
 * - 1 barrel restores `70 HP` (`MEDICINE_HEAL_PER_BARREL`), prioritizing the lowest
 *   `hp / maxHp` ratio (tie-breaking by highest rank) with zero-waste spillover.
 */

import type { PlayableNation } from '../app/AssetManifest';
import { ResourceType } from '../economy/types';
import type { BuildingData, Economy } from './Economy';
import { type CombatEventRef, isTowerBuilding } from './TowerWarfare';
import type { Unit } from './Unit';
import type { UnitManager } from './UnitManager';

export const MEDICINE_HEAL_PER_BARREL = 70;
export const MEDICINE_CONSUME_INTERVAL_TICKS = 20;
export const MAX_TOWER_MEDICINE_DEMAND_BUFFER = 3;
export const TOWER_MEDICINE_DEMAND_PRIORITY = 5;

export interface TowerMedicineStatus {
  resource: ResourceType;
  buffered: number;
  enRoute: number;
  woundedCount: number;
  totalMissingHp: number;
  barrelsNeeded: number;
  healPerBarrel: number;
}

/** Primary healing medicine barrel resource used by a faction inside towers/fortresses. */
export function getMedicineResourceForNation(nation?: PlayableNation): ResourceType {
  switch (nation) {
    case 'vikings':
      return ResourceType.Mead;
    case 'mayans':
      return ResourceType.Tequila;
    case 'romans':
    case 'trojans':
    case 'dark':
    default:
      return ResourceType.Wine;
  }
}

/** All resources belonging to a faction's medicine production chain (for HUD display). */
export function getMedicineChainResourcesForNation(nation?: PlayableNation): ResourceType[] {
  switch (nation) {
    case 'vikings':
      return [ResourceType.Honey, ResourceType.Mead];
    case 'mayans':
      return [ResourceType.Agave, ResourceType.Tequila];
    case 'romans':
    case 'trojans':
    case 'dark':
    default:
      return [ResourceType.Wine];
  }
}

function getWoundedStationedSoldiers(
  building: BuildingData,
  unitManager: UnitManager,
): Unit[] {
  const wounded: Unit[] = [];
  for (const uid of building.garrisonUnitIds ?? []) {
    const u = unitManager.getUnit(uid);
    if (!u || !u.isAlive() || u.garrisonBuildingIndex !== building.index || !u.canFight()) continue;
    if (u.hp < u.getMaxHp()) {
      wounded.push(u);
    }
  }
  wounded.sort((a, b) => {
    const ra = a.hp / Math.max(1, a.getMaxHp());
    const rb = b.hp / Math.max(1, b.getMaxHp());
    if (Math.abs(ra - rb) > 1e-6) return ra - rb;
    if (a.rank !== b.rank) return b.rank - a.rank;
    return a.id - b.id;
  });
  return wounded;
}

/** Summarize medicine buffer, en-route carriers, and wounded soldier healing demand for a tower/fortress. */
export function getTowerMedicineStatus(
  building: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
  nation?: PlayableNation,
): TowerMedicineStatus {
  const resource = getMedicineResourceForNation(nation);
  const disc = resource as number;
  const wounded = getWoundedStationedSoldiers(building, unitManager);
  const totalMissingHp = wounded.reduce((sum, u) => sum + Math.max(0, u.getMaxHp() - u.hp), 0);
  const buffered = building.inputBuffer[disc] ?? 0;

  let enRoute = 0;
  const items = economy.logistics.getItems();
  const itemTypeById = new Map<number, ResourceType>();
  for (const it of items) {
    itemTypeById.set(it.id, it.type);
  }
  for (const u of unitManager.getAliveUnits()) {
    if (u.ownerId !== building.ownerId || u.logisticsTargetBuildingIndex !== building.index) continue;
    if (u.carrying && u.carrying.resource === resource) {
      enRoute += u.carrying.amount;
    } else if (u.logisticsTargetItemId !== null && itemTypeById.get(u.logisticsTargetItemId) === resource) {
      enRoute++;
    }
  }

  return {
    resource,
    buffered,
    enRoute,
    woundedCount: wounded.length,
    totalMissingHp: Math.round(totalMissingHp),
    barrelsNeeded: totalMissingHp > 0 ? Math.ceil(totalMissingHp / MEDICINE_HEAL_PER_BARREL) : 0,
    healPerBarrel: MEDICINE_HEAL_PER_BARREL,
  };
}

/**
 * Register high-priority medicine logistics demands ONLY for active completed towers/fortresses
 * that currently hold at least one injured stationed soldier.
 */
export function registerTowerMedicineDemands(
  economy: Economy,
  unitManager: UnitManager,
  seatNations: Readonly<Record<number, PlayableNation>>,
): void {
  if (!Array.isArray(economy?.buildings) || typeof unitManager?.getUnit !== 'function') return;
  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || !b.isActive || b.destructionTimer !== null) continue;
    if (!isTowerBuilding(b.kind)) continue;

    const wounded = getWoundedStationedSoldiers(b, unitManager);
    if (wounded.length === 0) continue;

    const totalMissingHp = wounded.reduce((sum, u) => sum + Math.max(0, u.getMaxHp() - u.hp), 0);
    if (totalMissingHp <= 0) continue;

    const medicineRes = getMedicineResourceForNation(seatNations[b.ownerId] ?? 'romans');
    const disc = medicineRes as number;
    const targetBuf = Math.min(
      MAX_TOWER_MEDICINE_DEMAND_BUFFER,
      Math.ceil(totalMissingHp / MEDICINE_HEAL_PER_BARREL),
    );
    const needed = targetBuf - (b.inputBuffer[disc] ?? 0);
    if (needed > 0) {
      economy.logistics.registerDemand(
        b.index,
        medicineRes,
        needed,
        b.x,
        b.y,
        false,
        0,
        TOWER_MEDICINE_DEMAND_PRIORITY,
      );
      economy.dispatchStockpileForDemand(medicineRes, b.ownerId, b.x, b.y);
    }
  }
}

/**
 * Consume buffered faction medicine barrels in towers/fortresses to heal wounded stationed soldiers.
 * Restores up to `MEDICINE_HEAL_PER_BARREL` HP per barrel, spilling leftover HP onto the next wounded
 * soldier in the same building (zero waste).
 */
export function tickTowerMedicineHealing(
  economy: Economy,
  unitManager: UnitManager,
  seatNations: Readonly<Record<number, PlayableNation>>,
  currentTick: number,
  combatVisualEvents: CombatEventRef[],
): number {
  if (currentTick % MEDICINE_CONSUME_INTERVAL_TICKS !== 0) return 0;
  if (!Array.isArray(economy?.buildings) || typeof unitManager?.getUnit !== 'function') return 0;
  let barrelsConsumed = 0;

  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || !b.isActive || b.destructionTimer !== null) continue;
    if (!isTowerBuilding(b.kind)) continue;

    const medicineRes = getMedicineResourceForNation(seatNations[b.ownerId] ?? 'romans');
    const disc = medicineRes as number;
    if ((b.inputBuffer[disc] ?? 0) < 1) continue;

    const wounded = getWoundedStationedSoldiers(b, unitManager);
    if (wounded.length === 0) continue;

    // Consume 1 barrel from building buffer and sync owner stockpile
    b.inputBuffer[disc] = Math.max(0, b.inputBuffer[disc] - 1);
    economy.removeResource(medicineRes, 1, b.ownerId);
    barrelsConsumed++;

    let healPool = MEDICINE_HEAL_PER_BARREL;
    for (const u of wounded) {
      if (healPool <= 0) break;
      const missing = u.getMaxHp() - u.hp;
      if (missing <= 0) continue;
      const restored = Math.min(healPool, missing);
      u.hp += restored;
      healPool -= restored;
    }

    combatVisualEvents.push({ type: 'heal', x: b.x, y: b.y, ownerId: b.ownerId });
  }

  return barrelsConsumed;
}
