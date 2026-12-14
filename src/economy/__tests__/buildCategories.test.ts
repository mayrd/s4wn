import { BuildingType } from '../types';
import { BUILD_MENU_ITEMS, BUILD_SUBTAB_ORDER } from '../buildCategories';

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

  test('covers all 24 buildable structures without duplicates across categories', () => {
    const allKinds: BuildingType[] = [];
    for (const tab of BUILD_SUBTAB_ORDER) {
      if (tab === 'decor') continue;
      for (const item of BUILD_MENU_ITEMS[tab]) {
        allKinds.push(item.kind);
      }
    }
    expect(allKinds.length).toBe(24);
    expect(new Set(allKinds).size).toBe(24);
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

  test('separates town buildings from military fortifications and barracks', () => {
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
      BuildingType.Healer,
    ]);
    for (const k of militaryKinds) {
      expect(townKinds).not.toContain(k);
    }
  });
});
