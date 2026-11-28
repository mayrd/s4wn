/**
 * S4WN v2 — Static Asset Manifest
 *
 * Pure, zero-dependency manifest of every HTTP asset fetched at runtime.
 * Validated at build time by `scripts/validate_assets.mjs` so missing files fail CI.
 */

export type PlayableNation = 'romans' | 'vikings';

export interface ModelCatalogEntry {
  id: string;
  nation: PlayableNation;
  category: 'building' | 'unit';
  label: string;
  url: string;
}

export const REQUIRED_ASSETS = {
  terrain: {
    grass: '/terrain/terrain_grass.png',
    forest: '/terrain/terrain_forest.png',
    desert: '/terrain/terrain_desert.png',
    mountain: '/terrain/terrain_mountain.png',
    snow: '/terrain/terrain_snow.png',
    water: '/terrain/terrain_water.png',
    swamp: '/terrain/terrain_swamp.png',
  },
  ui: {
    splash: '/ui/splash.png',
    logo: '/ui/logo-1024.png',
    favicon: '/ui/favicon-256.png',
  },
  models: {
    romans: {
      buildings: {
        castle: '/models/romans/buildings/castle.glb',
        guard_tower: '/models/romans/buildings/guard_tower.glb',
        barracks: '/models/romans/buildings/barracks.glb',
        woodcutter: '/models/romans/buildings/woodcutter.glb',
        forester: '/models/romans/buildings/forester.glb',
        sawmill: '/models/romans/buildings/sawmill.glb',
        farm: '/models/romans/buildings/farm.glb',
        mill: '/models/romans/buildings/mill.glb',
        bakery: '/models/romans/buildings/bakery.glb',
        mine: '/models/romans/buildings/mine.glb',
        smelter: '/models/romans/buildings/smelter.glb',
        weaponsmith: '/models/romans/buildings/weaponsmith.glb',
        storage_yard: '/models/romans/buildings/storage_yard.glb',
        residence: '/models/romans/buildings/residence.glb',
      },
      units: {
        swordsman: '/models/romans/units/swordsman.glb',
        bowman: '/models/romans/units/bowman.glb',
        settler: '/models/romans/units/settler.glb',
        pioneer: '/models/romans/units/pioneer.glb',
      },
    },
    vikings: {
      buildings: {
        castle: '/models/vikings/buildings/castle.glb',
        guard_tower: '/models/vikings/buildings/guard_tower.glb',
        barracks: '/models/vikings/buildings/barracks.glb',
        woodcutter: '/models/vikings/buildings/woodcutter.glb',
        forester: '/models/vikings/buildings/forester.glb',
        sawmill: '/models/vikings/buildings/sawmill.glb',
        farm: '/models/vikings/buildings/farm.glb',
        apiary: '/models/vikings/buildings/apiary.glb',
        mead_maker: '/models/vikings/buildings/mead_maker.glb',
        mine: '/models/vikings/buildings/mine.glb',
        smelter: '/models/vikings/buildings/smelter.glb',
        weaponsmith: '/models/vikings/buildings/weaponsmith.glb',
        storage_yard: '/models/vikings/buildings/storage_yard.glb',
        residence: '/models/vikings/buildings/residence.glb',
      },
      units: {
        swordsman: '/models/vikings/units/swordsman.glb',
        bowman: '/models/vikings/units/bowman.glb',
        settler: '/models/vikings/units/settler.glb',
        pioneer: '/models/vikings/units/pioneer.glb',
      },
    },
  },
} as const;

export const MODEL_CATALOG: ModelCatalogEntry[] = [
  // Romans
  { id: 'romans-castle', nation: 'romans', category: 'building', label: 'Roman Castle', url: REQUIRED_ASSETS.models.romans.buildings.castle },
  { id: 'romans-guard_tower', nation: 'romans', category: 'building', label: 'Roman Guard Tower', url: REQUIRED_ASSETS.models.romans.buildings.guard_tower },
  { id: 'romans-barracks', nation: 'romans', category: 'building', label: 'Roman Barracks', url: REQUIRED_ASSETS.models.romans.buildings.barracks },
  { id: 'romans-woodcutter', nation: 'romans', category: 'building', label: 'Roman Woodcutter', url: REQUIRED_ASSETS.models.romans.buildings.woodcutter },
  { id: 'romans-forester', nation: 'romans', category: 'building', label: 'Roman Forester', url: REQUIRED_ASSETS.models.romans.buildings.forester },
  { id: 'romans-sawmill', nation: 'romans', category: 'building', label: 'Roman Sawmill', url: REQUIRED_ASSETS.models.romans.buildings.sawmill },
  { id: 'romans-farm', nation: 'romans', category: 'building', label: 'Roman Grain Farm', url: REQUIRED_ASSETS.models.romans.buildings.farm },
  { id: 'romans-mill', nation: 'romans', category: 'building', label: 'Roman Windmill', url: REQUIRED_ASSETS.models.romans.buildings.mill },
  { id: 'romans-bakery', nation: 'romans', category: 'building', label: 'Roman Bakery', url: REQUIRED_ASSETS.models.romans.buildings.bakery },
  { id: 'romans-mine', nation: 'romans', category: 'building', label: 'Roman Mine', url: REQUIRED_ASSETS.models.romans.buildings.mine },
  { id: 'romans-smelter', nation: 'romans', category: 'building', label: 'Roman Smelter', url: REQUIRED_ASSETS.models.romans.buildings.smelter },
  { id: 'romans-weaponsmith', nation: 'romans', category: 'building', label: 'Roman Weaponsmith', url: REQUIRED_ASSETS.models.romans.buildings.weaponsmith },
  { id: 'romans-storage_yard', nation: 'romans', category: 'building', label: 'Roman Storage Yard', url: REQUIRED_ASSETS.models.romans.buildings.storage_yard },
  { id: 'romans-residence', nation: 'romans', category: 'building', label: 'Roman Residence', url: REQUIRED_ASSETS.models.romans.buildings.residence },
  { id: 'romans-swordsman', nation: 'romans', category: 'unit', label: 'Roman Swordsman', url: REQUIRED_ASSETS.models.romans.units.swordsman },
  { id: 'romans-bowman', nation: 'romans', category: 'unit', label: 'Roman Bowman', url: REQUIRED_ASSETS.models.romans.units.bowman },
  { id: 'romans-settler', nation: 'romans', category: 'unit', label: 'Roman Settler', url: REQUIRED_ASSETS.models.romans.units.settler },
  { id: 'romans-pioneer', nation: 'romans', category: 'unit', label: 'Roman Pioneer', url: REQUIRED_ASSETS.models.romans.units.pioneer },
  // Vikings
  { id: 'vikings-castle', nation: 'vikings', category: 'building', label: 'Viking Great Hall', url: REQUIRED_ASSETS.models.vikings.buildings.castle },
  { id: 'vikings-guard_tower', nation: 'vikings', category: 'building', label: 'Viking Watchtower', url: REQUIRED_ASSETS.models.vikings.buildings.guard_tower },
  { id: 'vikings-barracks', nation: 'vikings', category: 'building', label: 'Viking Barracks', url: REQUIRED_ASSETS.models.vikings.buildings.barracks },
  { id: 'vikings-woodcutter', nation: 'vikings', category: 'building', label: 'Viking Woodcutter', url: REQUIRED_ASSETS.models.vikings.buildings.woodcutter },
  { id: 'vikings-forester', nation: 'vikings', category: 'building', label: 'Viking Forester', url: REQUIRED_ASSETS.models.vikings.buildings.forester },
  { id: 'vikings-sawmill', nation: 'vikings', category: 'building', label: 'Viking Sawmill', url: REQUIRED_ASSETS.models.vikings.buildings.sawmill },
  { id: 'vikings-farm', nation: 'vikings', category: 'building', label: 'Viking Farm', url: REQUIRED_ASSETS.models.vikings.buildings.farm },
  { id: 'vikings-apiary', nation: 'vikings', category: 'building', label: 'Viking Apiary', url: REQUIRED_ASSETS.models.vikings.buildings.apiary },
  { id: 'vikings-mead_maker', nation: 'vikings', category: 'building', label: 'Viking Mead Maker', url: REQUIRED_ASSETS.models.vikings.buildings.mead_maker },
  { id: 'vikings-mine', nation: 'vikings', category: 'building', label: 'Viking Mine', url: REQUIRED_ASSETS.models.vikings.buildings.mine },
  { id: 'vikings-smelter', nation: 'vikings', category: 'building', label: 'Viking Smelter', url: REQUIRED_ASSETS.models.vikings.buildings.smelter },
  { id: 'vikings-weaponsmith', nation: 'vikings', category: 'building', label: 'Viking Weaponsmith', url: REQUIRED_ASSETS.models.vikings.buildings.weaponsmith },
  { id: 'vikings-storage_yard', nation: 'vikings', category: 'building', label: 'Viking Storage Yard', url: REQUIRED_ASSETS.models.vikings.buildings.storage_yard },
  { id: 'vikings-residence', nation: 'vikings', category: 'building', label: 'Viking Longhouse', url: REQUIRED_ASSETS.models.vikings.buildings.residence },
  { id: 'vikings-swordsman', nation: 'vikings', category: 'unit', label: 'Viking Axe Warrior', url: REQUIRED_ASSETS.models.vikings.units.swordsman },
  { id: 'vikings-bowman', nation: 'vikings', category: 'unit', label: 'Viking Bowman', url: REQUIRED_ASSETS.models.vikings.units.bowman },
  { id: 'vikings-settler', nation: 'vikings', category: 'unit', label: 'Viking Settler', url: REQUIRED_ASSETS.models.vikings.units.settler },
  { id: 'vikings-pioneer', nation: 'vikings', category: 'unit', label: 'Viking Pioneer', url: REQUIRED_ASSETS.models.vikings.units.pioneer },
];
