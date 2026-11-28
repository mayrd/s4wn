/**
 * S4WN v2 — Static Asset Manifest
 *
 * Pure, zero-dependency manifest of every HTTP asset fetched at runtime.
 * Validated at build time by `scripts/validate_assets.mjs` so missing files fail CI.
 */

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
} as const;
