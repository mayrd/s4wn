/**
 * S4WN v2 — Static Asset Manifest (All 5 Factions)
 *
 * Pure, zero-dependency manifest of every HTTP asset fetched at runtime.
 * Validated at build time by `scripts/validate_assets.mjs` so missing files fail CI.
 */

export const ASSET_VERSION = 'overhaul-v19';

export function versionedAssetUrl(url: string): string {
  return `${url}?v=${ASSET_VERSION}`;
}

export type PlayableNation = 'romans' | 'vikings' | 'mayans' | 'trojans' | 'dark';

export const ALL_NATIONS: readonly PlayableNation[] = [
  'romans',
  'vikings',
  'mayans',
  'trojans',
  'dark',
] as const;

/** Human-playable factions (Dark Tribe is AI-only, matching Settlers IV). */
export const HUMAN_NATIONS: readonly PlayableNation[] = [
  'romans',
  'vikings',
  'mayans',
  'trojans',
] as const;

export interface NationMeta {
  id: PlayableNation;
  label: string;
  tagline: string;
  color: string;
  opposing: PlayableNation;
  warriorName: string;
}

export const NATION_META: Record<PlayableNation, NationMeta> = {
  romans: {
    id: 'romans',
    label: 'Romans',
    tagline: 'Stone & Bread',
    color: '#e5534b',
    opposing: 'vikings',
    warriorName: 'Roman Swordsman',
  },
  vikings: {
    id: 'vikings',
    label: 'Vikings',
    tagline: 'Timber & Mead',
    color: '#4ea1ff',
    opposing: 'romans',
    warriorName: 'Viking Axe Warrior',
  },
  mayans: {
    id: 'mayans',
    label: 'Mayans',
    tagline: 'Pyramids & Gold',
    color: '#3ec985',
    opposing: 'trojans',
    warriorName: 'Jaguar Warrior',
  },
  trojans: {
    id: 'trojans',
    label: 'Trojans',
    tagline: 'Marble & Powder',
    color: '#e6b85c',
    opposing: 'mayans',
    warriorName: 'Trojan Hoplite',
  },
  dark: {
    id: 'dark',
    label: 'Dark Tribe',
    tagline: 'Obsidian & Spores',
    color: '#b96cff',
    opposing: 'romans',
    warriorName: 'Shadow Warrior',
  },
};

export function getOpposingNation(nation: PlayableNation): PlayableNation {
  return NATION_META[nation].opposing;
}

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
    detailNormal: '/terrain/terrain_detail_normal.png',
    buildingApron: '/textures/terrain_apron.png',
    roadCobble: '/textures/road_cobble.png',
    roadDirt: '/textures/road_dirt.png',
  },
  foliage: {
    grassTuft: '/textures/foliage/grass_tuft.png',
    wildflower: '/textures/foliage/wildflower_clump.png',
    fernFrond: '/textures/foliage/fern_frond.png',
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
    mayans: {
      buildings: {
        castle: '/models/mayans/buildings/castle.glb',
        guard_tower: '/models/mayans/buildings/guard_tower.glb',
        barracks: '/models/mayans/buildings/barracks.glb',
        woodcutter: '/models/mayans/buildings/woodcutter.glb',
        forester: '/models/mayans/buildings/forester.glb',
        sawmill: '/models/mayans/buildings/sawmill.glb',
        farm: '/models/mayans/buildings/farm.glb',
        agave_farm: '/models/mayans/buildings/agave_farm.glb',
        distillery: '/models/mayans/buildings/distillery.glb',
        mine: '/models/mayans/buildings/mine.glb',
        smelter: '/models/mayans/buildings/smelter.glb',
        weaponsmith: '/models/mayans/buildings/weaponsmith.glb',
        storage_yard: '/models/mayans/buildings/storage_yard.glb',
        residence: '/models/mayans/buildings/residence.glb',
      },
      units: {
        swordsman: '/models/mayans/units/swordsman.glb',
        bowman: '/models/mayans/units/bowman.glb',
        settler: '/models/mayans/units/settler.glb',
        pioneer: '/models/mayans/units/pioneer.glb',
      },
    },
    trojans: {
      buildings: {
        castle: '/models/trojans/buildings/castle.glb',
        guard_tower: '/models/trojans/buildings/guard_tower.glb',
        barracks: '/models/trojans/buildings/barracks.glb',
        woodcutter: '/models/trojans/buildings/woodcutter.glb',
        forester: '/models/trojans/buildings/forester.glb',
        sawmill: '/models/trojans/buildings/sawmill.glb',
        farm: '/models/trojans/buildings/farm.glb',
        oil_press: '/models/trojans/buildings/oil_press.glb',
        powder_mill: '/models/trojans/buildings/powder_mill.glb',
        mine: '/models/trojans/buildings/mine.glb',
        smelter: '/models/trojans/buildings/smelter.glb',
        weaponsmith: '/models/trojans/buildings/weaponsmith.glb',
        storage_yard: '/models/trojans/buildings/storage_yard.glb',
        residence: '/models/trojans/buildings/residence.glb',
      },
      units: {
        swordsman: '/models/trojans/units/swordsman.glb',
        bowman: '/models/trojans/units/bowman.glb',
        settler: '/models/trojans/units/settler.glb',
        pioneer: '/models/trojans/units/pioneer.glb',
      },
    },
    dark: {
      buildings: {
        castle: '/models/dark/buildings/castle.glb',
        guard_tower: '/models/dark/buildings/guard_tower.glb',
        barracks: '/models/dark/buildings/barracks.glb',
        woodcutter: '/models/dark/buildings/woodcutter.glb',
        forester: '/models/dark/buildings/forester.glb',
        sawmill: '/models/dark/buildings/sawmill.glb',
        farm: '/models/dark/buildings/farm.glb',
        mushroom_farm: '/models/dark/buildings/mushroom_farm.glb',
        dark_garden: '/models/dark/buildings/dark_garden.glb',
        dark_temple: '/models/dark/buildings/dark_temple.glb',
        mine: '/models/dark/buildings/mine.glb',
        smelter: '/models/dark/buildings/smelter.glb',
        weaponsmith: '/models/dark/buildings/weaponsmith.glb',
        storage_yard: '/models/dark/buildings/storage_yard.glb',
        residence: '/models/dark/buildings/residence.glb',
      },
      units: {
        swordsman: '/models/dark/units/swordsman.glb',
        bowman: '/models/dark/units/bowman.glb',
        settler: '/models/dark/units/settler.glb',
        pioneer: '/models/dark/units/pioneer.glb',
      },
    },
  },
  resources: {
    wood: '/models/resources/wood.glb',
    planks: '/models/resources/planks.glb',
    stone: '/models/resources/stone.glb',
    coal: '/models/resources/coal.glb',
    iron_ore: '/models/resources/iron_ore.glb',
    iron_ingots: '/models/resources/iron_ingots.glb',
    gold: '/models/resources/gold.glb',
    sulfur: '/models/resources/sulfur.glb',
    grain: '/models/resources/grain.glb',
    flour: '/models/resources/flour.glb',
    bread: '/models/resources/bread.glb',
    fish: '/models/resources/fish.glb',
    meat: '/models/resources/meat.glb',
    water: '/models/resources/water.glb',
    honey: '/models/resources/honey.glb',
    mead: '/models/resources/mead.glb',
    wine: '/models/resources/wine.glb',
    tools: '/models/resources/tools.glb',
    weapons: '/models/resources/weapons.glb',
  },
  nature: {
    pine_tree: '/models/nature/pine_tree.glb',
    oak_tree: '/models/nature/oak_tree.glb',
    meadow_bush: '/models/nature/meadow_bush.glb',
    mountain_boulder: '/models/nature/mountain_boulder.glb',
    stone_bridge: '/models/nature/stone_bridge.glb',
    desert_cactus: '/models/nature/desert_cactus.glb',
    shore_reeds: '/models/nature/shore_reeds.glb',
    fallen_log: '/models/nature/fallen_log.glb',
    mushroom_ring: '/models/nature/mushroom_ring.glb',
    ancient_ruin: '/models/nature/ancient_ruin.glb',
    wheat_patch: '/models/nature/wheat_patch.glb',
  },
  buildingVariants: {
    romans: {
      residence: ['/models/romans/buildings/residence.glb', '/models/romans/buildings/residence_v2.glb'],
      farm: ['/models/romans/buildings/farm.glb', '/models/romans/buildings/farm_v2.glb'],
      woodcutter: ['/models/romans/buildings/woodcutter.glb', '/models/romans/buildings/woodcutter_v2.glb'],
    },
    vikings: {
      residence: ['/models/vikings/buildings/residence.glb', '/models/vikings/buildings/residence_v2.glb'],
      farm: ['/models/vikings/buildings/farm.glb', '/models/vikings/buildings/farm_v2.glb'],
      woodcutter: ['/models/vikings/buildings/woodcutter.glb', '/models/vikings/buildings/woodcutter_v2.glb'],
    },
    mayans: {
      residence: ['/models/mayans/buildings/residence.glb', '/models/mayans/buildings/residence_v2.glb'],
      farm: ['/models/mayans/buildings/farm.glb', '/models/mayans/buildings/farm_v2.glb'],
      woodcutter: ['/models/mayans/buildings/woodcutter.glb', '/models/mayans/buildings/woodcutter_v2.glb'],
    },
    trojans: {
      residence: ['/models/trojans/buildings/residence.glb', '/models/trojans/buildings/residence_v2.glb'],
      farm: ['/models/trojans/buildings/farm.glb', '/models/trojans/buildings/farm_v2.glb'],
      woodcutter: ['/models/trojans/buildings/woodcutter.glb', '/models/trojans/buildings/woodcutter_v2.glb'],
    },
    dark: {
      residence: ['/models/dark/buildings/residence.glb', '/models/dark/buildings/residence_v2.glb'],
      farm: ['/models/dark/buildings/farm.glb', '/models/dark/buildings/farm_v2.glb'],
      woodcutter: ['/models/dark/buildings/woodcutter.glb', '/models/dark/buildings/woodcutter_v2.glb'],
    },
  },
  specialists: {
    geologist: '/models/specialists/geologist.glb',
    thief: '/models/specialists/thief.glb',
    gardener: '/models/specialists/gardener.glb',
    donkey_cart: '/models/specialists/donkey_cart.glb',
    shaman: '/models/specialists/shaman.glb',
  },
  warMachines: {
    romans: '/models/war_machines/romans_catapult.glb',
    vikings: '/models/war_machines/vikings_ram.glb',
    mayans: '/models/war_machines/mayans_cannon.glb',
    trojans: '/models/war_machines/trojans_ballista.glb',
    dark: '/models/war_machines/dark_engine.glb',
  },
  ships: {
    cargo_ship: '/models/ships/cargo_ship.glb',
    warship: '/models/ships/warship.glb',
    ferry_ship: '/models/ships/ferry_ship.glb',
  },
  props: {
    market_stall: '/models/props/market_stall.glb',
    barrel_cart: '/models/props/barrel_cart.glb',
    street_lantern: '/models/props/street_lantern.glb',
    timber_fence: '/models/props/timber_fence.glb',
  },
  monuments: {
    romans: {
      small: '/models/monuments/romans_small.glb',
      medium: '/models/monuments/romans_medium.glb',
      grand: '/models/monuments/romans_grand.glb',
    },
    vikings: {
      small: '/models/monuments/vikings_small.glb',
      medium: '/models/monuments/vikings_medium.glb',
      grand: '/models/monuments/vikings_grand.glb',
    },
    mayans: {
      small: '/models/monuments/mayans_small.glb',
      medium: '/models/monuments/mayans_medium.glb',
      grand: '/models/monuments/mayans_grand.glb',
    },
    trojans: {
      small: '/models/monuments/trojans_small.glb',
      medium: '/models/monuments/trojans_medium.glb',
      grand: '/models/monuments/trojans_grand.glb',
    },
    dark: {
      small: '/models/monuments/dark_small.glb',
      medium: '/models/monuments/dark_medium.glb',
      grand: '/models/monuments/dark_grand.glb',
    },
  },
} as const;

export function getWarMachineGlbUrl(nation: PlayableNation): string {
  return REQUIRED_ASSETS.warMachines[nation] ?? REQUIRED_ASSETS.warMachines.romans;
}

export interface WarMachineCatalogEntry {
  id: string;
  nation: PlayableNation;
  label: string;
  url: string;
}

export const WAR_MACHINE_MODEL_CATALOG: WarMachineCatalogEntry[] = [
  { id: 'warmachine-romans', nation: 'romans', label: 'Roman Catapult (.glb)', url: REQUIRED_ASSETS.warMachines.romans },
  { id: 'warmachine-vikings', nation: 'vikings', label: 'Viking Battering Ram (.glb)', url: REQUIRED_ASSETS.warMachines.vikings },
  { id: 'warmachine-mayans', nation: 'mayans', label: 'Mayan Cannon (.glb)', url: REQUIRED_ASSETS.warMachines.mayans },
  { id: 'warmachine-trojans', nation: 'trojans', label: 'Trojan Ballista (.glb)', url: REQUIRED_ASSETS.warMachines.trojans },
  { id: 'warmachine-dark', nation: 'dark', label: 'Dark Siege Engine (.glb)', url: REQUIRED_ASSETS.warMachines.dark },
];

export type MonumentTierKey = 'small' | 'medium' | 'grand';

export function getMonumentGlbUrl(nation: PlayableNation, tier: MonumentTierKey): string {
  return REQUIRED_ASSETS.monuments[nation]?.[tier] ?? REQUIRED_ASSETS.monuments.romans[tier];
}

export interface MonumentCatalogEntry {
  id: string;
  nation: PlayableNation;
  tier: MonumentTierKey;
  label: string;
  url: string;
}

export const MONUMENT_MODEL_CATALOG: MonumentCatalogEntry[] = [
  { id: 'monument-romans-small', nation: 'romans', tier: 'small', label: 'Roman Marble Bust (.glb)', url: REQUIRED_ASSETS.monuments.romans.small },
  { id: 'monument-romans-medium', nation: 'romans', tier: 'medium', label: 'Roman Obelisk (.glb)', url: REQUIRED_ASSETS.monuments.romans.medium },
  { id: 'monument-romans-grand', nation: 'romans', tier: 'grand', label: 'Roman Triumphal Arch (.glb)', url: REQUIRED_ASSETS.monuments.romans.grand },
  { id: 'monument-vikings-small', nation: 'vikings', tier: 'small', label: 'Viking Standing Stone (.glb)', url: REQUIRED_ASSETS.monuments.vikings.small },
  { id: 'monument-vikings-medium', nation: 'vikings', tier: 'medium', label: 'Viking Axe Statue (.glb)', url: REQUIRED_ASSETS.monuments.vikings.medium },
  { id: 'monument-vikings-grand', nation: 'vikings', tier: 'grand', label: 'Viking Dragon Ship Prow (.glb)', url: REQUIRED_ASSETS.monuments.vikings.grand },
  { id: 'monument-mayans-small', nation: 'mayans', tier: 'small', label: 'Mayan Carved Stela (.glb)', url: REQUIRED_ASSETS.monuments.mayans.small },
  { id: 'monument-mayans-medium', nation: 'mayans', tier: 'medium', label: 'Mayan Jaguar Statue (.glb)', url: REQUIRED_ASSETS.monuments.mayans.medium },
  { id: 'monument-mayans-grand', nation: 'mayans', tier: 'grand', label: 'Mayan Golden Sun Wheel (.glb)', url: REQUIRED_ASSETS.monuments.mayans.grand },
  { id: 'monument-trojans-small', nation: 'trojans', tier: 'small', label: 'Trojan Marble Pillar (.glb)', url: REQUIRED_ASSETS.monuments.trojans.small },
  { id: 'monument-trojans-medium', nation: 'trojans', tier: 'medium', label: 'Trojan Horse Monument (.glb)', url: REQUIRED_ASSETS.monuments.trojans.medium },
  { id: 'monument-trojans-grand', nation: 'trojans', tier: 'grand', label: 'Trojan Triumphal Arch (.glb)', url: REQUIRED_ASSETS.monuments.trojans.grand },
  { id: 'monument-dark-small', nation: 'dark', tier: 'small', label: 'Dark Rune Totem (.glb)', url: REQUIRED_ASSETS.monuments.dark.small },
  { id: 'monument-dark-medium', nation: 'dark', tier: 'medium', label: 'Dark Obsidian Spire (.glb)', url: REQUIRED_ASSETS.monuments.dark.medium },
  { id: 'monument-dark-grand', nation: 'dark', tier: 'grand', label: 'Dark Shadow Gate (.glb)', url: REQUIRED_ASSETS.monuments.dark.grand },
];

export interface ShipOrPropCatalogEntry {
  id: string;
  category: 'ship' | 'city_prop';
  label: string;
  url: string;
}

export const SHIP_AND_PROP_CATALOG: ShipOrPropCatalogEntry[] = [
  { id: 'ship-cargo_ship', category: 'ship', label: 'Merchant Cargo Caravel (.glb)', url: REQUIRED_ASSETS.ships.cargo_ship },
  { id: 'ship-warship', category: 'ship', label: 'Twin-Masted War Galleon (.glb)', url: REQUIRED_ASSETS.ships.warship },
  { id: 'ship-ferry_ship', category: 'ship', label: 'Troop Transport Ferry (.glb)', url: REQUIRED_ASSETS.ships.ferry_ship },
  { id: 'city-market_stall', category: 'city_prop', label: 'Medieval Market Stall (.glb)', url: REQUIRED_ASSETS.props.market_stall },
  { id: 'city-barrel_cart', category: 'city_prop', label: 'Oak Barrel Handcart (.glb)', url: REQUIRED_ASSETS.props.barrel_cart },
  { id: 'city-street_lantern', category: 'city_prop', label: 'Cobblestone Street Lantern (.glb)', url: REQUIRED_ASSETS.props.street_lantern },
  { id: 'city-timber_fence', category: 'city_prop', label: 'Timber Fence & Planter (.glb)', url: REQUIRED_ASSETS.props.timber_fence },
];

export interface SpecialistCatalogEntry {
  id: string;
  key: keyof typeof REQUIRED_ASSETS.specialists;
  label: string;
  url: string;
}

const SPECIALIST_LABELS: Record<keyof typeof REQUIRED_ASSETS.specialists, string> = {
  geologist: 'Geologist (Ore Prospector)',
  thief: 'Thief (Hooded Scout)',
  gardener: 'Gardener (Land Reclaimer)',
  donkey_cart: 'Donkey Trade Cart (Bulk Logistics)',
  shaman: 'Dark Shaman (Blight Weaver)',
};

export const SPECIALIST_MODEL_CATALOG: SpecialistCatalogEntry[] = (
  Object.entries(REQUIRED_ASSETS.specialists) as Array<[keyof typeof REQUIRED_ASSETS.specialists, string]>
).map(([key, url]) => ({
  id: `specialist-${key}`,
  key,
  label: SPECIALIST_LABELS[key],
  url,
}));

export interface NatureCatalogEntry {
  id: string;
  key: keyof typeof REQUIRED_ASSETS.nature;
  label: string;
  url: string;
}

const NATURE_LABELS: Record<keyof typeof REQUIRED_ASSETS.nature, string> = {
  pine_tree: 'Sculpted Pine Tree (.glb)',
  oak_tree: 'Sculpted Oak Tree (.glb)',
  meadow_bush: 'Sculpted Berry Bush (.glb)',
  mountain_boulder: 'Alpine Granite Crags (.glb)',
  stone_bridge: 'Arched Stone Bridge (.glb)',
  desert_cactus: 'Sculpted Saguaro Cactus (.glb)',
  shore_reeds: 'Shoreline Cattail Reeds (.glb)',
  fallen_log: 'Mossy Fallen Oak Log (.glb)',
  mushroom_ring: 'Fairy Mushroom Ring (.glb)',
  ancient_ruin: 'Ancient Roman Marble Ruin (.glb)',
  wheat_patch: 'Golden Farm Wheat Patch (.glb)',
};

export const NATURE_MODEL_CATALOG: NatureCatalogEntry[] = (
  Object.entries(REQUIRED_ASSETS.nature) as Array<[keyof typeof REQUIRED_ASSETS.nature, string]>
).map(([key, url]) => ({
  id: `nature-${key}`,
  key,
  label: NATURE_LABELS[key],
  url,
}));

export interface ResourceCatalogEntry {
  id: string;
  key: keyof typeof REQUIRED_ASSETS.resources;
  label: string;
  url: string;
}

const RESOURCE_LABELS: Record<keyof typeof REQUIRED_ASSETS.resources, string> = {
  wood: 'Wood (Stacked Logs)',
  planks: 'Planks (Sawn Boards)',
  stone: 'Stone (Cut Ashlar Blocks)',
  coal: 'Coal (Anthracite Mound)',
  iron_ore: 'Iron Ore (Hematite Rock)',
  iron_ingots: 'Iron Ingots (Forged Bars)',
  gold: 'Gold (Bullion Bars)',
  sulfur: 'Sulfur (Brimstone Crystals)',
  grain: 'Grain (Golden Wheat Sheaf)',
  flour: 'Flour (Burlap Sack)',
  bread: 'Bread (Sourdough Loaves)',
  fish: 'Fish (Wicker Trout Basket)',
  meat: 'Meat (Glazed Roast Ham)',
  water: 'Water (Oak Stave Bucket)',
  honey: 'Honey (Glazed Honey Pot)',
  mead: 'Mead (Oak Barrel Cask)',
  wine: 'Wine (Roman Amphora)',
  tools: 'Tools (Hammer & Pick Crate)',
  weapons: 'Weapons (Sword & Shield)',
};

export const RESOURCE_MODEL_CATALOG: ResourceCatalogEntry[] = (
  Object.entries(REQUIRED_ASSETS.resources) as Array<[keyof typeof REQUIRED_ASSETS.resources, string]>
).map(([key, url]) => ({
  id: `resource-${key}`,
  key,
  label: RESOURCE_LABELS[key],
  url,
}));

function titleCase(key: string): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const ADJECTIVE: Record<PlayableNation, string> = {
  romans: 'Roman',
  vikings: 'Viking',
  mayans: 'Mayan',
  trojans: 'Trojan',
  dark: 'Dark',
};

function buildCatalog(): ModelCatalogEntry[] {
  const entries: ModelCatalogEntry[] = [];
  for (const nation of ALL_NATIONS) {
    const prefix = ADJECTIVE[nation];
    const pack = REQUIRED_ASSETS.models[nation];
    for (const [key, url] of Object.entries(pack.buildings)) {
      const label = nation === 'vikings' && key === 'castle' ? 'Viking Great Hall' : `${prefix} ${titleCase(key)}`;
      entries.push({ id: `${nation}-${key}`, nation, category: 'building', label, url });
    }
    const variants = REQUIRED_ASSETS.buildingVariants[nation];
    for (const [key, urls] of Object.entries(variants)) {
      for (let i = 1; i < urls.length; i++) {
        entries.push({
          id: `${nation}-${key}-v${i + 1}`,
          nation,
          category: 'building',
          label: `${prefix} ${titleCase(key)} (Var ${i + 1})`,
          url: urls[i],
        });
      }
    }
    for (const [key, url] of Object.entries(pack.units)) {
      entries.push({ id: `${nation}-${key}`, nation, category: 'unit', label: `${prefix} ${titleCase(key)}`, url });
    }
  }
  return entries;
}

export const MODEL_CATALOG: ModelCatalogEntry[] = buildCatalog();
