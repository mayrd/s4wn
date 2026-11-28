/**
 * S4WN v2 — Static Asset Manifest
 *
 * Pure, zero-dependency manifest of every HTTP asset fetched at runtime.
 * Validated at build time by `scripts/validate_assets.mjs` so missing files fail CI.
 */

export interface ModelCatalogEntry {
  id: string;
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
} as const;

export const MODEL_CATALOG: ModelCatalogEntry[] = [
  { id: 'castle', category: 'building', label: 'Roman Castle', url: REQUIRED_ASSETS.models.buildings.castle },
  { id: 'guard_tower', category: 'building', label: 'Guard Tower', url: REQUIRED_ASSETS.models.buildings.guard_tower },
  { id: 'barracks', category: 'building', label: 'Barracks', url: REQUIRED_ASSETS.models.buildings.barracks },
  { id: 'woodcutter', category: 'building', label: 'Woodcutter', url: REQUIRED_ASSETS.models.buildings.woodcutter },
  { id: 'forester', category: 'building', label: 'Forester', url: REQUIRED_ASSETS.models.buildings.forester },
  { id: 'sawmill', category: 'building', label: 'Sawmill', url: REQUIRED_ASSETS.models.buildings.sawmill },
  { id: 'farm', category: 'building', label: 'Grain Farm', url: REQUIRED_ASSETS.models.buildings.farm },
  { id: 'mill', category: 'building', label: 'Windmill', url: REQUIRED_ASSETS.models.buildings.mill },
  { id: 'bakery', category: 'building', label: 'Bakery', url: REQUIRED_ASSETS.models.buildings.bakery },
  { id: 'mine', category: 'building', label: 'Mountain Mine', url: REQUIRED_ASSETS.models.buildings.mine },
  { id: 'smelter', category: 'building', label: 'Smelter', url: REQUIRED_ASSETS.models.buildings.smelter },
  { id: 'weaponsmith', category: 'building', label: 'Weaponsmith', url: REQUIRED_ASSETS.models.buildings.weaponsmith },
  { id: 'storage_yard', category: 'building', label: 'Storage Yard', url: REQUIRED_ASSETS.models.buildings.storage_yard },
  { id: 'residence', category: 'building', label: 'Roman Residence', url: REQUIRED_ASSETS.models.buildings.residence },
  { id: 'swordsman', category: 'unit', label: 'Roman Swordsman', url: REQUIRED_ASSETS.models.units.swordsman },
  { id: 'bowman', category: 'unit', label: 'Roman Bowman', url: REQUIRED_ASSETS.models.units.bowman },
  { id: 'settler', category: 'unit', label: 'Roman Settler', url: REQUIRED_ASSETS.models.units.settler },
  { id: 'pioneer', category: 'unit', label: 'Roman Pioneer', url: REQUIRED_ASSETS.models.units.pioneer },
];
