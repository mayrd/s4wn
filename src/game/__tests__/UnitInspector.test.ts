import { BuildingType, ResourceType } from '../../economy/types';
import { Economy } from '../Economy';
import { Map as GameMap } from '../Map';
import { Unit } from '../Unit';
import {
  inspectUnit,
  isPlayerCommandableUnit,
  type SettlerProfessionKey,
  type UnitActivityCode,
} from '../UnitInspector';
import { UnitKind, UnitState } from '../types';
import { SUPPORTED_LOCALES } from '../../i18n/types';
import { tSettlerProfession, tUnitActivity } from '../../i18n/gameNames';

function createFixture() {
  const map = new GameMap(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const tile = map.get(x, y);
      if (tile) tile.territory = x < 20 ? 1 : 2;
    }
  }
  const economy = new Economy();
  return { map, economy };
}

describe('UnitInspector & EN/DE/FR/ES settler descriptions', () => {
  test('carrier fetching wood for Sawmill and delivering planks to construction site', () => {
    const { map, economy } = createFixture();
    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    const residence = economy.tryPlaceBuilding(BuildingType.SmallResidence, 14, 10, map, 1)!;
    residence.constructionProgress = 0.2;

    const woodItem = economy.logistics.spawnItem(ResourceType.Wood, 8, 10)!;
    const carrier = new Unit(1, UnitKind.Settler, 9, 10);
    carrier.ownerId = 1;
    carrier.state = UnitState.Moving;
    carrier.logisticsTargetItemId = woodItem.id;
    carrier.logisticsTargetBuildingIndex = sawmill.index;

    const fetching = inspectUnit(carrier, economy, false);
    expect(fetching.profession).toBe('carrier');
    expect(fetching.carrying).toBeNull();
    expect(fetching.isCommandable).toBe(false);
    expect(fetching.activity).toEqual({
      code: 'fetching_for_building',
      buildingKind: BuildingType.Sawmill,
      resource: ResourceType.Wood,
    });
    expect(tUnitActivity(fetching.activity, 'de')).toBe('Holt Holz für Sägewerk');

    carrier.logisticsTargetItemId = null;
    carrier.carrying = { resource: ResourceType.Planks, amount: 1 };
    carrier.logisticsTargetBuildingIndex = residence.index;
    const delivering = inspectUnit(carrier, economy, false);
    expect(delivering.carrying).toBe(ResourceType.Planks);
    expect(delivering.activity).toEqual({
      code: 'delivering_to_site',
      buildingKind: BuildingType.SmallResidence,
      resource: ResourceType.Planks,
    });
    expect(tUnitActivity(delivering.activity, 'de')).toBe('Bringt Bretter zum Kleinen Wohnhaus');
  });

  test('builder and digger at SmallResidence construction site', () => {
    const { map, economy } = createFixture();
    const site = economy.tryPlaceBuilding(BuildingType.SmallResidence, 12, 12, map, 1)!;
    site.constructionProgress = 0.3;

    const builder = new Unit(2, UnitKind.Settler, 12, 13);
    builder.constructionRole = 'builder';
    builder.constructionTargetSite = site.index;
    builder.state = UnitState.Working;
    const bInfo = inspectUnit(builder, economy, false);
    expect(bInfo.profession).toBe('builder');
    expect(bInfo.workplaceKind).toBe(BuildingType.SmallResidence);
    expect(tUnitActivity(bInfo.activity, 'de')).toBe('Baut Kleines Wohnhaus');

    const digger = new Unit(3, UnitKind.Settler, 12, 13);
    digger.constructionRole = 'digger';
    digger.constructionTargetSite = site.index;
    digger.state = UnitState.Moving;
    const dInfo = inspectUnit(digger, economy, false);
    expect(dInfo.profession).toBe('digger');
    expect(dInfo.activity.code).toBe('going_to_dig');
  });

  test('farm worker walking to farm, woodcutter chopping and carrying wood', () => {
    const { map, economy } = createFixture();
    const farm = economy.tryPlaceBuilding(BuildingType.Farm, 10, 14, map, 1)!;
    farm.constructionProgress = 1.0;
    const woodcutter = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 24, map, 1)!;
    woodcutter.constructionProgress = 1.0;

    const farmer = new Unit(4, UnitKind.Worker, 11, 14);
    farmer.assignedBuilding = farm.index;
    farmer.state = UnitState.Moving;
    farmer.workPhase = 'walking_to_door';
    const fInfo = inspectUnit(farmer, economy, false);
    expect(fInfo.profession).toBe('farmer');
    expect(tSettlerProfession(fInfo.profession, 'de')).toBe('Bauer');
    expect(tUnitActivity(fInfo.activity, 'de')).toBe('Geht zur Getreidefarm');

    const wc = new Unit(5, UnitKind.Worker, 17, 14);
    wc.assignedBuilding = woodcutter.index;
    wc.state = UnitState.Working;
    wc.workPhase = 'working';
    expect(tUnitActivity(inspectUnit(wc, economy, false).activity, 'de')).toBe('Fällt Baum');

    wc.workPhase = 'carrying_output';
    wc.carrying = { resource: ResourceType.Wood, amount: 1 };
    const wcCarry = inspectUnit(wc, economy, false);
    expect(wcCarry.carrying).toBe(ResourceType.Wood);
    expect(tUnitActivity(wcCarry.activity, 'de')).toBe('Bringt Holz zur Holzfällerhütte');
  });

  test('geologist, swordsman, and idle unassigned settler', () => {
    const { map, economy } = createFixture();
    const enemyTower = economy.tryPlaceBuilding(BuildingType.GuardTower, 22, 22, map, 2)!;

    const geo = new Unit(6, UnitKind.Geologist, 10, 10);
    geo.state = UnitState.Working;
    geo.geologistSurveyTimer = 12;
    const gInfo = inspectUnit(geo, economy, false);
    expect(gInfo.profession).toBe('geologist');
    expect(gInfo.isCommandable).toBe(true);
    expect(tUnitActivity(gInfo.activity, 'de')).toBe('Untersucht Gestein');

    geo.state = UnitState.Moving;
    geo.geologistSurveyTimer = 0;
    expect(inspectUnit(geo, economy, false).activity.code).toBe('exploring_mountain');

    const sword = new Unit(7, UnitKind.Swordsman, 15, 15);
    sword.attackBuildingIndex = enemyTower.index;
    const sInfo = inspectUnit(sword, economy, false);
    expect(sInfo.profession).toBe('swordsman');
    expect(sInfo.isCommandable).toBe(false);
    expect(tUnitActivity(sInfo.activity, 'de')).toBe('Greift Wachturm an');

    expect(isPlayerCommandableUnit(geo)).toBe(true);
    expect(isPlayerCommandableUnit(sword)).toBe(false);
    expect(isPlayerCommandableUnit(new Unit(9, UnitKind.Bowman, 15, 15))).toBe(false);
    expect(isPlayerCommandableUnit(new Unit(10, UnitKind.SquadLeader, 15, 15))).toBe(false);
    expect(isPlayerCommandableUnit(new Unit(11, UnitKind.Settler, 15, 15))).toBe(false);

    sword.attackBuildingIndex = null;
    expect(inspectUnit(sword, economy, false).activity.code).toBe('standing_guard');

    const idle = new Unit(8, UnitKind.Settler, 11, 11);
    const iInfo = inspectUnit(idle, economy, false);
    expect(iInfo.profession).toBe('settler');
    expect(iInfo.carrying).toBeNull();
    expect(tUnitActivity(iInfo.activity, 'de')).toBe('Wartet auf Arbeit');

    const scout = new Unit(9, UnitKind.Scout, 12, 12);
    scout.specialistMission = 'outbound';
    scout.state = UnitState.Moving;
    const scOut = inspectUnit(scout, economy, false);
    expect(scOut.profession).toBe('scout');
    expect(scOut.activity.code).toBe('scouting_border');
    expect(tSettlerProfession(scOut.profession, 'de')).toBe('Erkunder');
    expect(tUnitActivity(scOut.activity, 'de')).toBe('Erkundet Grenzland');

    scout.specialistMission = 'returning';
    const scRet = inspectUnit(scout, economy, false);
    expect(scRet.activity.code).toBe('returning_to_castle');
    expect(tUnitActivity(scRet.activity, 'de')).toBe('Kehrt zur Burg zurück');
  });

  test('all professions and activity codes return non-empty text across EN, DE, FR, and ES', () => {
    const professions: SettlerProfessionKey[] = [
      'settler', 'carrier', 'builder', 'digger', 'woodcutter', 'forester', 'sawmiller',
      'stonecutter', 'miner', 'fisherman', 'waterworker', 'farmer', 'miller', 'baker',
      'butcher', 'breeder', 'smelter', 'toolsmith', 'weaponsmith', 'healer', 'worker', 'geologist',
      'scout', 'thief', 'gardener', 'swordsman', 'archer', 'squad_leader', 'shaman', 'war_machine',
      'donkey_cart',
    ];
    const codes: UnitActivityCode[] = [
      'building_site', 'going_to_build', 'digging_site', 'going_to_dig',
      'delivering_to_site', 'delivering_to_building', 'fetching_for_building',
      'fetching_resource', 'fetching_input', 'chopping_tree', 'planting_tree',
      'quarrying_stone', 'harvesting_grain', 'fishing', 'drawing_water', 'mining_ore',
      'working_in_building', 'going_to_work_site', 'going_to_station',
      'returning_to_building', 'going_to_building', 'resting_in_building',
      'waiting_at_building', 'surveying_mountain', 'exploring_mountain',
      'idle_geologist', 'scouting_border', 'returning_to_castle',
      'fighting', 'attacking_building', 'engaging_enemy',
      'going_to_garrison', 'patrolling', 'attack_moving', 'marching',
      'standing_guard', 'walking', 'waiting_for_work',
    ];
    for (const loc of SUPPORTED_LOCALES) {
      for (const p of professions) {
        expect(tSettlerProfession(p, loc).trim().length).toBeGreaterThan(0);
      }
      for (const code of codes) {
        expect(
          tUnitActivity(
            { code, buildingKind: BuildingType.Farm, resource: ResourceType.Wood },
            loc,
          ).trim().length,
        ).toBeGreaterThan(0);
      }
    }
  });
});
