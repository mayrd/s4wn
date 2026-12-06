/**
 * S4WN v2 — Pure Specialist Target Resolvers (Babylon-free)
 *
 * Provides deterministic target resolution for Thief infiltration orders:
 * prefers enemy StorageYards, Castles, and Marketplaces (falling back to any
 * alive enemy building) and returns a walkable perimeter tile beside the target.
 */

import { BuildingType } from '../economy/types';
import { Economy } from './Economy';
import { Map as GameMap } from './Map';
import { findBuildingPerimeterTiles } from './BuildingSiege';

export interface ThiefTarget {
  x: number;
  y: number;
  buildingIndex: number;
  buildingKind: BuildingType;
}

const HIGH_VALUE_LOOT_BUILDINGS = new Set<BuildingType>([
  BuildingType.StorageYard,
  BuildingType.Castle,
  BuildingType.Marketplace,
]);

/**
 * Find the closest alive enemy building for a Thief to infiltrate & steal from.
 * Prefers high-value loot hubs (StorageYard, Castle, Marketplace), falling back
 * to any alive hostile building. Returns a walkable perimeter tile beside it.
 */
export function findNearestEnemyTargetForThief(
  economy: Economy,
  map: GameMap,
  ownerId: number,
  ux: number,
  uy: number,
): ThiefTarget | null {
  let bestHighVal: (typeof economy.buildings)[number] | null = null;
  let bestHighValDist = Infinity;
  let bestAny: (typeof economy.buildings)[number] | null = null;
  let bestAnyDist = Infinity;

  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.destructionTimer !== null) continue;
    if (b.ownerId === 0 || b.ownerId === ownerId) continue;
    const d = Math.hypot(b.x - ux, b.y - uy);
    if (HIGH_VALUE_LOOT_BUILDINGS.has(b.kind)) {
      if (d < bestHighValDist) {
        bestHighValDist = d;
        bestHighVal = b;
      }
    }
    if (d < bestAnyDist) {
      bestAnyDist = d;
      bestAny = b;
    }
  }

  const chosen = bestHighVal ?? bestAny;
  if (!chosen) return null;

  const perimeter = findBuildingPerimeterTiles(map, chosen.x, chosen.y, 1, ux, uy);
  const dest = perimeter[0] ?? { x: chosen.x, y: chosen.y };
  return {
    x: dest.x,
    y: dest.y,
    buildingIndex: chosen.index,
    buildingKind: chosen.kind,
  };
}
