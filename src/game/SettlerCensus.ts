/**
 * S4WN v2 — Settlers IV Settler Census & Specialist Reassignment (Babylon-free)
 *
 * Computes a live workforce breakdown (Free Carriers, Active Haulers, Diggers,
 * Builders, Workshop Workers, Specialists, Soldiers, War Machines, Donkey Carts)
 * and supports converting Specialists (Pioneers, Geologists, Thieves, Gardeners)
 * back into Free Carriers on demand.
 */

import { Unit } from './Unit';
import { UnitKind, UnitState } from './types';

export type ConvertibleSpecialistKind =
  | UnitKind.Pioneer
  | UnitKind.Geologist
  | UnitKind.Thief
  | UnitKind.Gardener;

export interface SettlerCensusSnapshot {
  freeCarriers: number;
  activeHaulers: number;
  diggers: number;
  builders: number;
  workshopWorkers: number;
  pioneers: number;
  geologists: number;
  thieves: number;
  gardeners: number;
  swordsmen: number;
  bowmen: number;
  squadLeaders: number;
  warMachines: number;
  donkeyCarts: number;
  totalCivilian: number;
  totalMilitary: number;
  totalPopulation: number;
}

export function emptySettlerCensus(): SettlerCensusSnapshot {
  return {
    freeCarriers: 0,
    activeHaulers: 0,
    diggers: 0,
    builders: 0,
    workshopWorkers: 0,
    pioneers: 0,
    geologists: 0,
    thieves: 0,
    gardeners: 0,
    swordsmen: 0,
    bowmen: 0,
    squadLeaders: 0,
    warMachines: 0,
    donkeyCarts: 0,
    totalCivilian: 0,
    totalMilitary: 0,
    totalPopulation: 0,
  };
}

export function isConvertibleSpecialist(kind: UnitKind): kind is ConvertibleSpecialistKind {
  return (
    kind === UnitKind.Pioneer ||
    kind === UnitKind.Geologist ||
    kind === UnitKind.Thief ||
    kind === UnitKind.Gardener
  );
}

/**
 * Compute live workforce & military census for a given player.
 */
export function computeSettlerCensus(units: readonly Unit[], ownerId: number): SettlerCensusSnapshot {
  const c = emptySettlerCensus();

  for (const u of units) {
    if (!u.isAlive() || u.ownerId !== ownerId) continue;
    c.totalPopulation++;

    switch (u.kind) {
      case UnitKind.Settler:
      case UnitKind.Worker:
        c.totalCivilian++;
        if (u.constructionRole === 'digger') {
          c.diggers++;
        } else if (u.constructionRole === 'builder') {
          c.builders++;
        } else if (u.assignedBuilding !== null) {
          c.workshopWorkers++;
        } else if (
          u.carrying !== null ||
          u.logisticsTargetItemId !== null ||
          u.logisticsTargetBuildingIndex !== null
        ) {
          c.activeHaulers++;
        } else {
          c.freeCarriers++;
        }
        break;
      case UnitKind.Pioneer:
        c.totalCivilian++;
        c.pioneers++;
        break;
      case UnitKind.Geologist:
        c.totalCivilian++;
        c.geologists++;
        break;
      case UnitKind.Thief:
        c.totalCivilian++;
        c.thieves++;
        break;
      case UnitKind.Gardener:
        c.totalCivilian++;
        c.gardeners++;
        break;
      case UnitKind.DonkeyCart:
        c.totalCivilian++;
        c.donkeyCarts++;
        break;
      case UnitKind.Swordsman:
        c.totalMilitary++;
        c.swordsmen++;
        break;
      case UnitKind.Bowman:
      case UnitKind.Shaman:
        c.totalMilitary++;
        c.bowmen++;
        break;
      case UnitKind.SquadLeader:
        c.totalMilitary++;
        c.squadLeaders++;
        break;
      case UnitKind.WarMachine:
        c.totalMilitary++;
        c.warMachines++;
        break;
    }
  }

  return c;
}

/**
 * Classic Settlers IV specialist dismissal: convert one specialist back into a
 * Free Settler (Carrier) so it immediately rejoins the transport/construction pool.
 * Prefers idle specialists over moving ones.
 */
export function convertSpecialistToSettler(
  units: readonly Unit[],
  kind: ConvertibleSpecialistKind,
  ownerId: number,
): { ok: boolean; unitId?: number; reason?: string } {
  if (!isConvertibleSpecialist(kind)) {
    return { ok: false, reason: 'Only specialists can be converted to carriers' };
  }

  const candidates = units.filter(
    (u) => u.isAlive() && u.ownerId === ownerId && u.kind === kind && !u.isGarrisoned(),
  );
  if (candidates.length === 0) {
    return { ok: false, reason: 'No specialist of this type available' };
  }

  // Prefer an idle specialist first
  const target = candidates.find((u) => u.isIdle()) ?? candidates[0];
  target.kind = UnitKind.Settler;
  target.state = UnitState.Idle;
  target.path = null;
  target.patrolRoute = null;
  target.attackMoveTarget = null;
  target.assignedBuilding = null;
  target.constructionRole = null;
  target.constructionTargetSite = null;
  target.logisticsTargetItemId = null;
  target.logisticsTargetBuildingIndex = null;
  target.carrying = null;
  target.isInsideBuilding = false;
  target.workPhase = 'idle';
  target.workTool = null;

  return { ok: true, unitId: target.id };
}
