/**
 * S4WN v2 — Pure-Logic Map Editor Brush Engine (Babylon-free)
 *
 * Applies circular biome paint & elevation sculpting brushes to GameMap
 * for the interactive v2 Custom Map Editor.
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';

export type EditorTool =
  | 'grass'
  | 'forest'
  | 'water'
  | 'mountain'
  | 'desert'
  | 'snow'
  | 'raise'
  | 'lower';

export type BrushRadius = 1 | 2 | 4;

export interface EditorToolMeta {
  id: EditorTool;
  label: string;
  color: string;
}

export const EDITOR_TOOLS: readonly EditorToolMeta[] = [
  { id: 'grass', label: 'Meadow', color: '#58a846' },
  { id: 'forest', label: 'Forest', color: '#2b6e32' },
  { id: 'water', label: 'Water', color: '#2d82c4' },
  { id: 'mountain', label: 'Mountain', color: '#7d7a74' },
  { id: 'desert', label: 'Desert', color: '#d4b46a' },
  { id: 'snow', label: 'Snow', color: '#dce8f4' },
  { id: 'raise', label: 'Raise +', color: '#c48f45' },
  { id: 'lower', label: 'Lower -', color: '#8a5a44' },
];

const BIOME_MAP: Partial<Record<EditorTool, Terrain>> = {
  grass: Terrain.Grass,
  forest: Terrain.Forest,
  water: Terrain.Water,
  mountain: Terrain.Mountain,
  desert: Terrain.Desert,
  snow: Terrain.Snow,
};

/**
 * Paint a circular biome or elevation brush onto the map.
 * Returns the number of tiles modified.
 */
export function applyMapBrush(
  map: GameMap,
  cx: number,
  cz: number,
  tool: EditorTool,
  radius: BrushRadius = 2,
): number {
  let changed = 0;
  const r2 = radius * radius + 0.25;

  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dz * dz > r2) continue;
      const x = Math.round(cx + dx);
      const z = Math.round(cz + dz);
      if (x < 1 || z < 1 || x >= map.width - 1 || z >= map.height - 1) continue;

      const tile = map.get(x, z);
      if (!tile) continue;

      const targetBiome = BIOME_MAP[tool];
      if (targetBiome !== undefined) {
        tile.terrain = targetBiome;
        if (targetBiome === Terrain.Water) {
          tile.elevation = 0;
        } else if (targetBiome === Terrain.Mountain) {
          tile.elevation = Math.max(tile.elevation, 4);
        } else if (targetBiome === Terrain.Snow) {
          tile.elevation = Math.max(tile.elevation, 5);
        } else if (tile.elevation <= 0) {
          tile.elevation = 1;
        }
        changed++;
      } else if (tool === 'raise') {
        tile.elevation = Math.min(8, tile.elevation + 1);
        if (tile.terrain === Terrain.Water && tile.elevation > 0) {
          tile.terrain = Terrain.Grass;
        }
        changed++;
      } else if (tool === 'lower') {
        tile.elevation = Math.max(0, tile.elevation - 1);
        if (tile.elevation === 0) {
          tile.terrain = Terrain.Water;
        }
        changed++;
      }
    }
  }

  return changed;
}
