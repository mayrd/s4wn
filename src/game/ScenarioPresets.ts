/**
 * S4WN v2 — Curated Scenario Presets & Custom Map JSON Loader (Babylon-free)
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';
import { ThemeId } from './VisualThemes';

export type ScenarioId =
  | 'standard'
  | 'roman_heartland'
  | 'nordic_fjords'
  | 'mayan_highlands'
  | 'trojan_shores'
  | 'dark_invasion';

export interface ScenarioPreset {
  id: ScenarioId;
  label: string;
  tagline: string;
  recommendedTheme: ThemeId;
}

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  { id: 'standard', label: 'River Valley', tagline: 'Balanced skirmish', recommendedTheme: 'spring' },
  { id: 'roman_heartland', label: 'Roman Heartland', tagline: 'Fertile plains & quarries', recommendedTheme: 'spring' },
  { id: 'nordic_fjords', label: 'Nordic Fjords', tagline: 'Timber & snowy peaks', recommendedTheme: 'winter' },
  { id: 'mayan_highlands', label: 'Mayan Highlands', tagline: 'Gold ridges & desert', recommendedTheme: 'autumn' },
  { id: 'trojan_shores', label: 'Trojan Shores', tagline: 'Aegean bays & marble ridges', recommendedTheme: 'spring' },
  { id: 'dark_invasion', label: 'Dark Invasion', tagline: 'Reclaim blighted swamp', recommendedTheme: 'dark' },
] as const;

export interface CustomMapPayload {
  version?: number;
  width: number;
  height: number;
  theme?: ThemeId;
  tiles: Array<{ t: Terrain; e: number }>;
}

export function parseCustomMapJson(json: string): CustomMapPayload {
  const parsed = JSON.parse(json) as Partial<CustomMapPayload>;
  if (
    typeof parsed.width !== 'number' ||
    typeof parsed.height !== 'number' ||
    parsed.width < 24 ||
    parsed.height < 24 ||
    !Array.isArray(parsed.tiles) ||
    parsed.tiles.length < parsed.width * parsed.height
  ) {
    throw new Error('Invalid custom map JSON');
  }
  return {
    version: parsed.version ?? 2,
    width: parsed.width,
    height: parsed.height,
    theme: parsed.theme,
    tiles: parsed.tiles,
  };
}

export function applyCustomMapToGameMap(map: GameMap, payload: CustomMapPayload): void {
  let idx = 0;
  for (let y = 0; y < Math.min(map.height, payload.height); y++) {
    for (let x = 0; x < Math.min(map.width, payload.width); x++) {
      const entry = payload.tiles[idx++];
      const tile = map.get(x, y);
      if (tile && entry) {
        tile.terrain = entry.t;
        tile.elevation = entry.e;
      }
    }
  }
}

/** Sculpt scenario-specific geography while preserving player & enemy castle clearings. */
export function applyScenarioGeography(map: GameMap, scenarioId: ScenarioId): void {
  if (scenarioId === 'standard') return;
  const w = map.width;
  const h = map.height;
  const pCx = Math.floor(w * 0.28);
  const pCy = Math.floor(h * 0.28);
  const eCx = Math.floor(w * 0.72);
  const eCy = Math.floor(h * 0.72);

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const tile = map.get(x, y);
      if (!tile) continue;
      const nearBase = Math.hypot(x - pCx, y - pCy) < 7 || Math.hypot(x - eCx, y - eCy) < 7;
      if (nearBase) continue;

      if (scenarioId === 'roman_heartland') {
        if (tile.terrain === Terrain.Desert || tile.terrain === Terrain.Swamp) {
          tile.terrain = Terrain.Grass;
          tile.elevation = Math.max(1, tile.elevation);
        }
      } else if (scenarioId === 'nordic_fjords') {
        if (y > h * 0.65 && tile.terrain === Terrain.Mountain) {
          tile.terrain = Terrain.Snow;
          tile.elevation = Math.max(5, tile.elevation);
        } else if (tile.terrain === Terrain.Desert) {
          tile.terrain = Terrain.Forest;
        }
      } else if (scenarioId === 'mayan_highlands') {
        const distCenter = Math.hypot(x - w * 0.5, y - h * 0.5);
        if (distCenter < w * 0.14 && tile.terrain !== Terrain.Water) {
          tile.terrain = Terrain.Mountain;
          tile.elevation = Math.max(5, tile.elevation);
        } else if (x > w * 0.6 && y < h * 0.4 && tile.terrain === Terrain.Grass) {
          tile.terrain = Terrain.Desert;
        }
      } else if (scenarioId === 'trojan_shores') {
        // Wide Aegean coastal bays in NW & SE for Harbor/Naval play + flanking marble ridges
        const nwBay = Math.hypot(x - w * 0.15, y - h * 0.82) < w * 0.18;
        const seBay = Math.hypot(x - w * 0.85, y - h * 0.18) < w * 0.18;
        const ridgeA = Math.hypot(x - w * 0.46, y - h * 0.24) < w * 0.08;
        const ridgeB = Math.hypot(x - w * 0.54, y - h * 0.76) < w * 0.08;
        if (nwBay || seBay) {
          tile.terrain = Terrain.Water;
          tile.elevation = 0;
        } else if (ridgeA || ridgeB) {
          tile.terrain = Terrain.Mountain;
          tile.elevation = Math.max(tile.elevation, 5);
        } else if (tile.terrain === Terrain.Swamp || tile.terrain === Terrain.Snow) {
          tile.terrain = Terrain.Grass;
          tile.elevation = Math.max(1, tile.elevation);
        }
      } else if (scenarioId === 'dark_invasion') {
        // Blighted swamp wasteland advancing across the center-east frontier
        const dEnemy = Math.hypot(x - eCx, y - eCy);
        if (dEnemy < w * 0.28 && tile.terrain === Terrain.Grass) {
          tile.terrain = Terrain.Swamp;
        }
      }
    }
  }
}
