/**
 * SCE — Settlers Couch Edition (Mobile Isometric Asset Manifest)
 *
 * Pure, zero-dependency manifest of every runtime sprite atlas, nation pack,
 * and PWA UI asset. Validated at build time by `scripts/validate_assets.mjs`.
 */

export const ASSET_VERSION = 'iso-v17';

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

/** Playable factions in the streamlined Mobile Isometric Couch Edition. */
export const HUMAN_NATIONS: readonly PlayableNation[] = [
  'romans',
  'vikings',
  'mayans',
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
    opposing: 'romans',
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

/** Distinct high-contrast player tint & territory colors for 1..4 couch players & AI. */
export const PLAYER_COLORS: Record<number, { hex: string; num: number; name: string }> = {
  1: { hex: '#e5534b', num: 0xe5534b, name: 'Crimson' },
  2: { hex: '#4ea1ff', num: 0x4ea1ff, name: 'Azure' },
  3: { hex: '#3ec985', num: 0x3ec985, name: 'Emerald' },
  4: { hex: '#f2b84b', num: 0xf2b84b, name: 'Gold' },
};

export function getPlayerColor(ownerId: number): { hex: string; num: number; name: string } {
  return PLAYER_COLORS[ownerId] ?? PLAYER_COLORS[1];
}

export function getOpposingNation(nation: PlayableNation): PlayableNation {
  return NATION_META[nation]?.opposing ?? 'vikings';
}

/** Map any PlayableNation to one of the 3 sprite-sheet architectural styles. */
export function spriteNationKey(nation: PlayableNation): 'romans' | 'vikings' | 'mayans' {
  if (nation === 'vikings') return 'vikings';
  if (nation === 'mayans') return 'mayans';
  return 'romans';
}

export const SPRITE_ATLASES = {
  terrainJson: '/sprites/terrain_atlas.json',
  terrainImage: '/sprites/terrain_atlas.webp',
  natureJson: '/sprites/nature_atlas.json',
  natureImage: '/sprites/nature_atlas.webp',
  buildingsJson: '/sprites/buildings_atlas.json',
  buildingsImage: '/sprites/buildings_atlas.webp',
  unitsJson: '/sprites/units_atlas.json',
  unitsImage: '/sprites/units_atlas.webp',
  unitsTunicJson: '/sprites/units_tunic_atlas.json',
  unitsTunicImage: '/sprites/units_tunic_atlas.webp',
  unitsWalkJson: '/sprites/units_walk_atlas.json',
  unitsWalkImage: '/sprites/units_walk_atlas.webp',
  unitsWalkTunicJson: '/sprites/units_walk_tunic_atlas.json',
  unitsWalkTunicImage: '/sprites/units_walk_tunic_atlas.webp',
} as const;

export const UI_ASSETS = {
  favicon: '/ui/favicon.ico',
  favicon16: '/ui/favicon-16x16.png',
  favicon32: '/ui/favicon-32x32.png',
  favicon256: '/ui/favicon-256.png',
  appleTouchIcon: '/ui/apple-touch-icon.png',
  icon192: '/ui/icon-192x192.png',
  icon512: '/ui/icon-512x512.png',
  logo: '/ui/logo-256.png',
  manifest: '/ui/manifest.json',
  splash: '/ui/splash.png',
} as const;

export const NATION_PACKS = {
  romans: '/nations/romans/nation.json',
  vikings: '/nations/vikings/nation.json',
  mayans: '/nations/mayans/nation.json',
} as const;

export const AUDIO_MUSIC = {
  music_romans_pastoral: '/audio/music/music_romans_pastoral.ogg',
  music_vikings_nordic: '/audio/music/music_vikings_nordic.ogg',
  music_mayans_jungle: '/audio/music/music_mayans_jungle.ogg',
  music_menu_theme: '/audio/music/music_menu_theme.ogg',
  music_skirmish_tension: '/audio/music/music_skirmish_tension.ogg',
} as const;

export const AUDIO_AMBIENCE = {
  amb_meadow: '/audio/ambience/amb_meadow.ogg',
  amb_forest: '/audio/ambience/amb_forest.ogg',
  amb_water: '/audio/ambience/amb_water.ogg',
  amb_mountain: '/audio/ambience/amb_mountain.ogg',
  amb_bird_0: '/audio/ambience/amb_bird_0.ogg',
  amb_bird_1: '/audio/ambience/amb_bird_1.ogg',
  amb_bird_2: '/audio/ambience/amb_bird_2.ogg',
  amb_bird_3: '/audio/ambience/amb_bird_3.ogg',
} as const;

export const AUDIO_SFX = {
  ui_click_0: '/audio/sfx/ui_click_0.ogg',
  ui_click_1: '/audio/sfx/ui_click_1.ogg',
  ui_select: '/audio/sfx/ui_select.ogg',
  ui_build_0: '/audio/sfx/ui_build_0.ogg',
  ui_build_1: '/audio/sfx/ui_build_1.ogg',
  ui_complete: '/audio/sfx/ui_complete.ogg',
  ui_error: '/audio/sfx/ui_error.ogg',
  ui_destroy: '/audio/sfx/ui_destroy.ogg',
  ui_alert: '/audio/sfx/ui_alert.ogg',
  ui_ping: '/audio/sfx/ui_ping.ogg',
  ui_recruit: '/audio/sfx/ui_recruit.ogg',
  ui_victory: '/audio/sfx/ui_victory.ogg',
  ui_defeat: '/audio/sfx/ui_defeat.ogg',
  axe_chop_0: '/audio/sfx/axe_chop_0.ogg',
  axe_chop_1: '/audio/sfx/axe_chop_1.ogg',
  axe_chop_2: '/audio/sfx/axe_chop_2.ogg',
  tree_fall: '/audio/sfx/tree_fall.ogg',
  sapling_plant: '/audio/sfx/sapling_plant.ogg',
  hammer_build_0: '/audio/sfx/hammer_build_0.ogg',
  hammer_build_1: '/audio/sfx/hammer_build_1.ogg',
  hammer_build_2: '/audio/sfx/hammer_build_2.ogg',
  pickaxe_clink_0: '/audio/sfx/pickaxe_clink_0.ogg',
  pickaxe_clink_1: '/audio/sfx/pickaxe_clink_1.ogg',
  pickaxe_clink_2: '/audio/sfx/pickaxe_clink_2.ogg',
  anvil_clang_0: '/audio/sfx/anvil_clang_0.ogg',
  anvil_clang_1: '/audio/sfx/anvil_clang_1.ogg',
  saw_stroke: '/audio/sfx/saw_stroke.ogg',
  scythe_swish: '/audio/sfx/scythe_swish.ogg',
  water_splash: '/audio/sfx/water_splash.ogg',
  mill_turn: '/audio/sfx/mill_turn.ogg',
  furnace_crackle: '/audio/sfx/furnace_crackle.ogg',
  item_pickup: '/audio/sfx/item_pickup.ogg',
  item_drop: '/audio/sfx/item_drop.ogg',
  door_creak: '/audio/sfx/door_creak.ogg',
  sword_clash_0: '/audio/sfx/sword_clash_0.ogg',
  sword_clash_1: '/audio/sfx/sword_clash_1.ogg',
  sword_clash_2: '/audio/sfx/sword_clash_2.ogg',
  bow_twang_0: '/audio/sfx/bow_twang_0.ogg',
  bow_twang_1: '/audio/sfx/bow_twang_1.ogg',
  war_horn: '/audio/sfx/war_horn.ogg',
  siege_hit: '/audio/sfx/siege_hit.ogg',
} as const;
