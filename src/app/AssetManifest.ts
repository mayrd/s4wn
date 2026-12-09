/**
 * S4WN v3 — Mobile Isometric Asset Manifest
 *
 * Pure, zero-dependency manifest of every runtime sprite atlas, nation pack,
 * and PWA UI asset. Validated at build time by `scripts/validate_assets.mjs`.
 */

export const ASSET_VERSION = 'iso-v3';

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
} as const;

export const UI_ASSETS = {
  favicon: '/ui/favicon.ico',
  favicon256: '/ui/favicon-256.png',
  appleTouchIcon: '/ui/apple-touch-icon.png',
  manifest: '/ui/manifest.json',
} as const;

export const NATION_PACKS = {
  romans: '/nations/romans/nation.json',
  vikings: '/nations/vikings/nation.json',
  mayans: '/nations/mayans/nation.json',
} as const;
