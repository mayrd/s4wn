/**
 * S4WN v2 — Runtime Visual Themes (Milestone 9)
 *
 * Pure-logic palette & lighting presets for seasonal and atmospheric themes:
 * - spring: S4 Classic Mediterranean Spring Meadow (default)
 * - autumn: Golden-Hour Autumn Harvest
 * - winter: Alpine Winter Snow
 * - dark:   Dark Fantasy Twilight
 */

export type ThemeId = 'spring' | 'autumn' | 'winter' | 'dark';

export type RGB = readonly [number, number, number];

export interface VisualTheme {
  id: ThemeId;
  label: string;
  badge: string;
  skyColor: RGB;
  fogColor: RGB;
  fogDensity: number;
  sunColor: RGB;
  sunIntensity: number;
  hemiIntensity: number;
  hemiGround: RGB;
  terrainTint: RGB;
  gritTint: RGB;
  cliffTint: RGB;
  pineColor: RGB;
  oakColor: RGB;
  bushColor: RGB;
  grassColor: RGB;
  waterDeep: RGB;
  waterShallow: RGB;
}

export const THEME_ORDER: readonly ThemeId[] = ['spring', 'autumn', 'winter', 'dark'];

export const VISUAL_THEMES: Record<ThemeId, VisualTheme> = {
  spring: {
    id: 'spring',
    label: 'Spring Meadow',
    badge: 'Spring',
    skyColor: [0.55, 0.76, 0.94],
    fogColor: [0.68, 0.80, 0.92],
    fogDensity: 0.0042,
    sunColor: [1.0, 0.96, 0.88],
    sunIntensity: 0.92,
    hemiIntensity: 0.78,
    hemiGround: [0.32, 0.30, 0.22],
    terrainTint: [1.0, 1.0, 1.0],
    gritTint: [0.66, 0.58, 0.45],
    cliffTint: [0.96, 0.93, 0.86],
    pineColor: [0.18, 0.44, 0.16],
    oakColor: [0.28, 0.56, 0.20],
    bushColor: [0.22, 0.48, 0.18],
    grassColor: [0.35, 0.65, 0.23],
    waterDeep: [0.14, 0.42, 0.68],
    waterShallow: [0.26, 0.66, 0.78],
  },
  autumn: {
    id: 'autumn',
    label: 'Autumn Gold',
    badge: 'Autumn',
    skyColor: [0.84, 0.68, 0.54],
    fogColor: [0.86, 0.72, 0.58],
    fogDensity: 0.0048,
    sunColor: [1.0, 0.84, 0.62],
    sunIntensity: 0.98,
    hemiIntensity: 0.74,
    hemiGround: [0.40, 0.28, 0.18],
    terrainTint: [1.08, 0.93, 0.78],
    gritTint: [0.72, 0.54, 0.36],
    cliffTint: [1.04, 0.88, 0.72],
    pineColor: [0.24, 0.38, 0.16],
    oakColor: [0.82, 0.42, 0.14],
    bushColor: [0.68, 0.34, 0.14],
    grassColor: [0.66, 0.54, 0.20],
    waterDeep: [0.18, 0.36, 0.56],
    waterShallow: [0.34, 0.58, 0.66],
  },
  winter: {
    id: 'winter',
    label: 'Winter Snow',
    badge: 'Winter',
    skyColor: [0.74, 0.84, 0.94],
    fogColor: [0.82, 0.89, 0.96],
    fogDensity: 0.0052,
    sunColor: [0.92, 0.96, 1.0],
    sunIntensity: 0.86,
    hemiIntensity: 0.88,
    hemiGround: [0.58, 0.66, 0.76],
    terrainTint: [1.14, 1.18, 1.24],
    gritTint: [0.68, 0.72, 0.78],
    cliffTint: [0.84, 0.90, 0.98],
    pineColor: [0.30, 0.48, 0.44],
    oakColor: [0.78, 0.84, 0.90],
    bushColor: [0.64, 0.74, 0.82],
    grassColor: [0.76, 0.84, 0.88],
    waterDeep: [0.16, 0.34, 0.54],
    waterShallow: [0.44, 0.72, 0.86],
  },
  dark: {
    id: 'dark',
    label: 'Dark Fantasy',
    badge: 'Dark',
    skyColor: [0.18, 0.16, 0.28],
    fogColor: [0.24, 0.20, 0.36],
    fogDensity: 0.0062,
    sunColor: [0.76, 0.68, 0.96],
    sunIntensity: 0.72,
    hemiIntensity: 0.58,
    hemiGround: [0.18, 0.14, 0.24],
    terrainTint: [0.76, 0.72, 0.88],
    gritTint: [0.36, 0.32, 0.42],
    cliffTint: [0.62, 0.58, 0.76],
    pineColor: [0.16, 0.24, 0.26],
    oakColor: [0.36, 0.20, 0.42],
    bushColor: [0.26, 0.18, 0.34],
    grassColor: [0.24, 0.34, 0.32],
    waterDeep: [0.12, 0.14, 0.30],
    waterShallow: [0.26, 0.22, 0.46],
  },
};

export function getVisualTheme(id: ThemeId): VisualTheme {
  return VISUAL_THEMES[id] ?? VISUAL_THEMES.spring;
}

export function nextThemeId(current: ThemeId): ThemeId {
  const idx = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
}
