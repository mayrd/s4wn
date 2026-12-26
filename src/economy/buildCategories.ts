/**
 * S4WN — Building Menu Categories (Pure Simulation Metadata, Pixi/DOM-Free)
 *
 * Splits production, processing, civilian town, military, and decoration buildings
 * into distinct tabs for mobile portrait & desktop usability.
 */

import { BuildingType } from './types';
import type { PlayableNation } from '../app/AssetManifest';

export type BuildSubTab = 'raw' | 'food' | 'smiths' | 'settlement' | 'military' | 'decor';

export interface BuildingMenuItem {
  kind: BuildingType;
  icon: string;
}

export const BUILD_SUBTAB_ORDER: ReadonlyArray<BuildSubTab> = [
  'raw',
  'food',
  'smiths',
  'settlement',
  'military',
  'decor',
];

/** Return the authentic Settlers IV livestock ranch building & icon for a faction. */
export function getLivestockRanchForNation(nation?: PlayableNation): BuildingMenuItem {
  switch (nation) {
    case 'vikings':
      return { kind: BuildingType.PigRanch, icon: '🐖' };
    case 'mayans':
      return { kind: BuildingType.GoatRanch, icon: '🐐' };
    case 'trojans':
      return { kind: BuildingType.GooseRanch, icon: '🪿' };
    case 'romans':
    case 'dark':
    default:
      return { kind: BuildingType.SheepRanch, icon: '🐑' };
  }
}

/** Return the faction-specific medicine production building(s) replacing Healer's Hut. */
export function getMedicineBuildingsForNation(nation?: PlayableNation): ReadonlyArray<BuildingMenuItem> {
  switch (nation) {
    case 'vikings':
      return [
        { kind: BuildingType.Apiary, icon: '🐝' },
        { kind: BuildingType.MeadMaker, icon: '🍯' },
      ];
    case 'mayans':
      return [
        { kind: BuildingType.AgaveFarm, icon: '🌵' },
        { kind: BuildingType.Distillery, icon: '🥃' },
      ];
    case 'romans':
    case 'trojans':
    case 'dark':
    default:
      return [{ kind: BuildingType.Vineyard, icon: '🍷' }];
  }
}

export const BUILD_MENU_ITEMS: Record<Exclude<BuildSubTab, 'decor'>, ReadonlyArray<BuildingMenuItem>> = {
  raw: [
    { kind: BuildingType.Woodcutter, icon: '🪓' },
    { kind: BuildingType.Forester, icon: '🌲' },
    { kind: BuildingType.Sawmill, icon: '🪚' },
    { kind: BuildingType.Stonecutter, icon: '⛏️' },
    { kind: BuildingType.CoalMine, icon: '⚫' },
    { kind: BuildingType.IronOreMine, icon: '🪨' },
    { kind: BuildingType.GoldMine, icon: '✨' },
  ],
  food: [
    { kind: BuildingType.Fisherman, icon: '🐟' },
    { kind: BuildingType.Waterworks, icon: '💧' },
    { kind: BuildingType.Farm, icon: '🌾' },
    { kind: BuildingType.Mill, icon: '🌬️' },
    { kind: BuildingType.Bakery, icon: '🍞' },
    { kind: BuildingType.Brewery, icon: '🍺' },
    { kind: BuildingType.SheepRanch, icon: '🐑' },
    { kind: BuildingType.Butcher, icon: '🥩' },
  ],
  smiths: [
    { kind: BuildingType.IronSmelter, icon: '🔥' },
    { kind: BuildingType.GoldSmelter, icon: '🪙' },
    { kind: BuildingType.Toolsmith, icon: '🔨' },
    { kind: BuildingType.Weaponsmith, icon: '⚔️' },
  ],
  settlement: [
    { kind: BuildingType.SmallResidence, icon: '🏠' },
    { kind: BuildingType.MediumResidence, icon: '🏘️' },
    { kind: BuildingType.StorageYard, icon: '📦' },
  ],
  military: [
    { kind: BuildingType.GuardTower, icon: '🗼' },
    { kind: BuildingType.Fortress, icon: '🏰' },
    { kind: BuildingType.Barracks, icon: '🛡️' },
  ],
};

/** Resolve build menu items for a subtab with faction-specific livestock ranch & medicine buildings. */
export function getBuildMenuItems(
  tab: Exclude<BuildSubTab, 'decor'>,
  nation?: PlayableNation,
): ReadonlyArray<BuildingMenuItem> {
  const items = BUILD_MENU_ITEMS[tab];
  if (tab === 'military') {
    return [...items, ...getMedicineBuildingsForNation(nation)];
  }
  if (tab !== 'food' || !nation) return items;
  const ranch = getLivestockRanchForNation(nation);
  return items.map((item) => (item.kind === BuildingType.SheepRanch ? ranch : item));
}
