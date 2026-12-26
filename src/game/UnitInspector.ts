/**
 * S4WN — Pure Settler & Unit Inspection Model
 *
 * Derives a settler's specific profession, carried ware, and current human-readable
 * activity descriptor directly from simulation state with zero PixiJS/DOM imports.
 */

import { BuildingType, ResourceType } from '../economy/types';
import type { Economy } from './Economy';
import { MAX_SOLDIER_RANK } from './SoldierRanks';
import type { Unit } from './Unit';
import { UnitKind, UnitState } from './types';

export type SettlerProfessionKey =
  | 'settler'
  | 'carrier'
  | 'builder'
  | 'digger'
  | 'woodcutter'
  | 'forester'
  | 'sawmiller'
  | 'stonecutter'
  | 'miner'
  | 'fisherman'
  | 'waterworker'
  | 'farmer'
  | 'miller'
  | 'baker'
  | 'butcher'
  | 'breeder'
  | 'brewer'
  | 'smelter'
  | 'toolsmith'
  | 'weaponsmith'
  | 'healer'
  | 'worker'
  | 'geologist'
  | 'scout'
  | 'thief'
  | 'gardener'
  | 'swordsman'
  | 'archer'
  | 'squad_leader'
  | 'shaman'
  | 'war_machine'
  | 'donkey_cart';

export type UnitActivityCode =
  | 'building_site'
  | 'going_to_build'
  | 'digging_site'
  | 'going_to_dig'
  | 'delivering_to_site'
  | 'delivering_to_building'
  | 'fetching_for_building'
  | 'fetching_resource'
  | 'fetching_input'
  | 'chopping_tree'
  | 'planting_tree'
  | 'quarrying_stone'
  | 'harvesting_grain'
  | 'fishing'
  | 'drawing_water'
  | 'mining_ore'
  | 'working_in_building'
  | 'going_to_work_site'
  | 'going_to_station'
  | 'returning_to_building'
  | 'going_to_building'
  | 'resting_in_building'
  | 'waiting_at_building'
  | 'surveying_mountain'
  | 'exploring_mountain'
  | 'idle_geologist'
  | 'scouting_border'
  | 'returning_to_castle'
  | 'fighting'
  | 'attacking_building'
  | 'engaging_enemy'
  | 'going_to_garrison'
  | 'patrolling'
  | 'attack_moving'
  | 'marching'
  | 'standing_guard'
  | 'walking'
  | 'waiting_for_work';

export interface UnitActivityDescriptor {
  code: UnitActivityCode;
  buildingKind?: BuildingType;
  resource?: ResourceType;
}

export interface SelectedUnitDetail {
  id: number;
  kind: UnitKind;
  ownerId: number;
  isHostile: boolean;
  isCommandable: boolean;
  hp: number;
  maxHp: number;
  rank: number;
  maxRank: number;
  attackDamage: number;
  armorPct: number;
  profession: SettlerProfessionKey;
  workplaceKind: BuildingType | null;
  carrying: ResourceType | null;
  activity: UnitActivityDescriptor;
}

function professionForBuilding(kind: BuildingType): SettlerProfessionKey {
  switch (kind) {
    case BuildingType.Woodcutter:
      return 'woodcutter';
    case BuildingType.Forester:
      return 'forester';
    case BuildingType.Sawmill:
      return 'sawmiller';
    case BuildingType.Stonecutter:
      return 'stonecutter';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'miner';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Waterworks:
      return 'waterworker';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.Vineyard:
    case BuildingType.Apiary:
      return 'farmer';
    case BuildingType.Mill:
      return 'miller';
    case BuildingType.Bakery:
      return 'baker';
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return 'brewer';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return 'breeder';
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return 'smelter';
    case BuildingType.Toolsmith:
      return 'toolsmith';
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return 'weaponsmith';
    case BuildingType.Healer:
      return 'healer';
    default:
      return 'worker';
  }
}

function workingActivityForBuilding(kind: BuildingType): UnitActivityCode {
  switch (kind) {
    case BuildingType.Woodcutter:
      return 'chopping_tree';
    case BuildingType.Forester:
      return 'planting_tree';
    case BuildingType.Stonecutter:
      return 'quarrying_stone';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.Vineyard:
    case BuildingType.Apiary:
      return 'harvesting_grain';
    case BuildingType.Fisherman:
      return 'fishing';
    case BuildingType.Waterworks:
      return 'drawing_water';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'mining_ore';
    default:
      return 'working_in_building';
  }
}

export function resolveSettlerProfession(unit: Unit, economy: Economy): SettlerProfessionKey {
  switch (unit.kind) {
    case UnitKind.Swordsman:
      return 'swordsman';
    case UnitKind.Bowman:
      return 'archer';
    case UnitKind.SquadLeader:
      return 'squad_leader';
    case UnitKind.Geologist:
      return 'geologist';
    case UnitKind.Scout:
      return 'scout';
    case UnitKind.Thief:
      return 'thief';
    case UnitKind.Gardener:
      return 'gardener';
    case UnitKind.Shaman:
      return 'shaman';
    case UnitKind.WarMachine:
      return 'war_machine';
    case UnitKind.DonkeyCart:
      return 'donkey_cart';
    default:
      break;
  }

  if (unit.constructionRole === 'builder') return 'builder';
  if (unit.constructionRole === 'digger') return 'digger';

  if (unit.assignedBuilding !== null) {
    const b = economy.getBuilding(unit.assignedBuilding);
    if (b) return professionForBuilding(b.kind);
    return 'worker';
  }

  if (
    unit.carrying !== null ||
    unit.logisticsTargetItemId !== null ||
    unit.logisticsTargetBuildingIndex !== null ||
    unit.constructionRole === 'carrier'
  ) {
    return 'carrier';
  }

  return 'settler';
}

export function resolveUnitActivity(unit: Unit, economy: Economy): UnitActivityDescriptor {
  const cueResource = unit.actionCueTimer > 0 ? unit.actionCueResource : null;
  const carried = unit.carrying?.resource ?? cueResource;

  // 1. Construction site assignment (builder / digger)
  if (unit.constructionTargetSite !== null) {
    const siteBld = economy.getBuilding(unit.constructionTargetSite);
    const buildingKind = siteBld?.kind;
    if (unit.constructionRole === 'builder') {
      return {
        code: unit.state === UnitState.Working ? 'building_site' : 'going_to_build',
        buildingKind,
      };
    }
    if (unit.constructionRole === 'digger') {
      return {
        code: unit.state === UnitState.Working ? 'digging_site' : 'going_to_dig',
        buildingKind,
      };
    }
  }

  // 2. Unassigned carrier logistics
  if (unit.assignedBuilding === null) {
    const targetBld =
      unit.logisticsTargetBuildingIndex !== null
        ? economy.getBuilding(unit.logisticsTargetBuildingIndex)
        : undefined;

    if (carried !== null && (unit.carrying !== null || unit.logisticsTargetBuildingIndex !== null)) {
      if (targetBld) {
        return {
          code:
            targetBld.constructionProgress < 1.0
              ? 'delivering_to_site'
              : 'delivering_to_building',
          buildingKind: targetBld.kind,
          resource: carried,
        };
      }
      return { code: 'delivering_to_building', resource: carried };
    }

    if (unit.logisticsTargetItemId !== null) {
      const item = economy.logistics.getItems().find((it) => it.id === unit.logisticsTargetItemId);
      const res = item?.type;
      if (targetBld) {
        return {
          code: 'fetching_for_building',
          buildingKind: targetBld.kind,
          resource: res,
        };
      }
      return { code: 'fetching_resource', resource: res };
    }

    if (targetBld) {
      return { code: 'going_to_building', buildingKind: targetBld.kind };
    }
  }

  // 3. Assigned building worker
  if (unit.assignedBuilding !== null) {
    const b = economy.getBuilding(unit.assignedBuilding);
    if (b) {
      if (unit.workPhase === 'working') {
        return {
          code: workingActivityForBuilding(b.kind),
          buildingKind: b.kind,
        };
      }
      if (unit.workPhase === 'walking_to_site') {
        return { code: 'going_to_work_site', buildingKind: b.kind };
      }
      if (unit.workPhase === 'fetching_input') {
        return {
          code: 'fetching_input',
          buildingKind: b.kind,
          resource: cueResource ?? undefined,
        };
      }
      if (unit.workPhase === 'walking_to_station') {
        return { code: 'going_to_station', buildingKind: b.kind };
      }
      if (
        unit.workPhase === 'carrying_output' ||
        unit.workPhase === 'returning' ||
        unit.workPhase === 'depositing'
      ) {
        if (carried !== null) {
          return {
            code: 'delivering_to_building',
            buildingKind: b.kind,
            resource: carried,
          };
        }
        return { code: 'returning_to_building', buildingKind: b.kind };
      }
      if (unit.workPhase === 'inside' || unit.isInsideBuilding) {
        return {
          code: unit.workshopIndoorWork ? 'working_in_building' : 'resting_in_building',
          buildingKind: b.kind,
        };
      }
      if (
        unit.workPhase === 'opening_door_out' ||
        unit.workPhase === 'exiting_door' ||
        unit.workPhase === 'walking_to_door' ||
        unit.workPhase === 'entering_door' ||
        unit.workPhase === 'closing_door_in' ||
        unit.state === UnitState.Moving
      ) {
        return { code: 'going_to_building', buildingKind: b.kind };
      }
      return { code: 'waiting_at_building', buildingKind: b.kind };
    }
  }

  // 4. HQ Specialists: Geologist & Scout
  if (unit.kind === UnitKind.Scout) {
    if (unit.specialistMission === 'returning') {
      return { code: 'returning_to_castle' };
    }
    if (
      unit.specialistMission === 'outbound' ||
      unit.state === UnitState.Moving ||
      unit.scoutPauseTimer > 0
    ) {
      return { code: 'scouting_border' };
    }
    return { code: 'waiting_for_work' };
  }

  if (unit.kind === UnitKind.Geologist) {
    if (unit.specialistMission === 'returning') {
      return { code: 'returning_to_castle' };
    }
    if (unit.state === UnitState.Working || unit.geologistSurveyTimer > 0) {
      return { code: 'surveying_mountain' };
    }
    if (unit.specialistMission === 'outbound' || unit.state === UnitState.Moving) {
      return { code: 'exploring_mountain' };
    }
    return { code: 'idle_geologist' };
  }

  // 5. Combat units
  if (unit.canFight()) {
    if (unit.state === UnitState.Fighting) {
      return { code: 'fighting' };
    }
    if (unit.attackBuildingIndex !== null) {
      const tb = economy.getBuilding(unit.attackBuildingIndex);
      return { code: 'attacking_building', buildingKind: tb?.kind };
    }
    if (unit.attackTargetId !== null) {
      return { code: 'engaging_enemy' };
    }
    if (unit.garrisonTargetBuildingIndex !== null) {
      const gb = economy.getBuilding(unit.garrisonTargetBuildingIndex);
      return { code: 'going_to_garrison', buildingKind: gb?.kind };
    }
    if (unit.patrolRoute !== null) {
      return { code: 'patrolling' };
    }
    if (unit.attackMoveTarget !== null) {
      return { code: 'attack_moving' };
    }
    if (unit.state === UnitState.Moving) {
      return { code: 'marching' };
    }
    return { code: 'standing_guard' };
  }

  // 6. Idle / walking unassigned civilian
  return { code: unit.state === UnitState.Moving ? 'walking' : 'waiting_for_work' };
}

/** Only Geologists receive manual map-tile orders; soldiers operate strictly via Castle/Tower garrisoning and S2 tower assaults. */
export function isPlayerCommandableUnit(unit: Unit): boolean {
  return unit.kind === UnitKind.Geologist;
}

export function inspectUnit(
  unit: Unit,
  economy: Economy,
  isHostile: boolean,
): SelectedUnitDetail {
  const workplaceIndex = unit.assignedBuilding ?? unit.constructionTargetSite;
  const workplaceKind =
    workplaceIndex !== null ? economy.getBuilding(workplaceIndex)?.kind ?? null : null;
  const carrying =
    unit.carrying?.resource ?? (unit.actionCueTimer > 0 ? unit.actionCueResource : null);

  return {
    id: unit.id,
    kind: unit.kind,
    ownerId: unit.ownerId,
    isHostile,
    isCommandable: isPlayerCommandableUnit(unit),
    hp: Math.round(unit.hp),
    maxHp: Math.round(unit.getMaxHp()),
    rank: unit.rank,
    maxRank: MAX_SOLDIER_RANK,
    attackDamage: unit.getAttackDamage(),
    armorPct: Math.round(unit.getArmorReduction() * 100),
    profession: resolveSettlerProfession(unit, economy),
    workplaceKind,
    carrying,
    activity: resolveUnitActivity(unit, economy),
  };
}
