import { BuildingType } from '../types';
import {
  BUILD_MENU_ITEMS,
  BUILD_SUBTAB_ORDER,
  getBuildMenuItems,
  getLivestockRanchForNation,
} from '../buildCategories';

describe('Building menu categories catalog', () => {
  test('declares 6 dedicated subtabs including separated smiths and military tabs', () => {
    expect(BUILD_SUBTAB_ORDER).toEqual([
      'raw',
      'food',
      'smiths',
      'settlement',
      'military',
      'decor',
    ]);
  });

  test('covers all 25 base buildable structures without duplicates across categories', () => {
    const allKinds: BuildingType[] = [];
    for (const tab of BUILD_SUBTAB_ORDER) {
      if (tab === 'decor') continue;
      for (const item of BUILD_MENU_ITEMS[tab]) {
        allKinds.push(item.kind);
      }
    }
    expect(allKinds.length).toBe(25);
    expect(new Set(allKinds).size).toBe(25);
  });

  test('separates food buildings from smelters and smiths', () => {
    const foodKinds = BUILD_MENU_ITEMS.food.map((b) => b.kind);
    const smithKinds = BUILD_MENU_ITEMS.smiths.map((b) => b.kind);

    expect(foodKinds).toEqual([
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.Brewery,
      BuildingType.SheepRanch,
      BuildingType.Butcher,
    ]);
    expect(smithKinds).toEqual([
      BuildingType.IronSmelter,
      BuildingType.GoldSmelter,
      BuildingType.Toolsmith,
      BuildingType.Weaponsmith,
    ]);
    for (const k of smithKinds) {
      expect(foodKinds).not.toContain(k);
    }
  });

  test('swaps livestock ranch per nation cleanly in the food tab', () => {
    expect(getLivestockRanchForNation('romans').kind).toBe(BuildingType.SheepRanch);
    expect(getLivestockRanchForNation('vikings').kind).toBe(BuildingType.PigRanch);
    expect(getLivestockRanchForNation('mayans').kind).toBe(BuildingType.GoatRanch);
    expect(getLivestockRanchForNation('trojans').kind).toBe(BuildingType.GooseRanch);

    expect(getBuildMenuItems('food', 'vikings').map((b) => b.kind)).toEqual([
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.Brewery,
      BuildingType.PigRanch,
      BuildingType.Butcher,
    ]);
    expect(getBuildMenuItems('food', 'mayans').some((b) => b.kind === BuildingType.GoatRanch)).toBe(true);
    expect(getBuildMenuItems('food', 'romans').some((b) => b.kind === BuildingType.SheepRanch)).toBe(true);
  });

  test('separates town buildings from military fortifications and replaces Healer with faction medicine chains', () => {
    const townKinds = BUILD_MENU_ITEMS.settlement.map((b) => b.kind);
    const militaryKinds = BUILD_MENU_ITEMS.military.map((b) => b.kind);

    expect(townKinds).toEqual([
      BuildingType.SmallResidence,
      BuildingType.MediumResidence,
      BuildingType.StorageYard,
    ]);
    expect(militaryKinds).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
    ]);
    expect(militaryKinds).not.toContain(BuildingType.Healer);

    expect(getBuildMenuItems('military', 'romans').map((b) => b.kind)).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
      BuildingType.Vineyard,
    ]);
    expect(getBuildMenuItems('military', 'vikings').map((b) => b.kind)).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
      BuildingType.Apiary,
      BuildingType.MeadMaker,
    ]);
    expect(getBuildMenuItems('military', 'mayans').map((b) => b.kind)).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
      BuildingType.AgaveFarm,
      BuildingType.Distillery,
    ]);
    for (const k of militaryKinds) {
      expect(townKinds).not.toContain(k);
    }
  });
});
