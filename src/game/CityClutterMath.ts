/**
 * S4WN v2 — Pure Deterministic City "Wuselfaktor" Clutter Planner
 *
 * Computes zero-gameplay-cost Anno 1800 city micro-props (market stalls,
 * oak barrel handcarts, cobblestone street lanterns, timber fences/planters,
 * and harbor gull anchors) around completed buildings and paved stone roads.
 *
 * Kept 100% free of Babylon.js imports for fast Jest unit testing.
 */

import { Map as GameMap } from './Map';
import { BuildingData } from './Economy';
import { RoadNetwork } from './RoadNetwork';
import { BuildingType } from '../economy/types';
import { Terrain } from './types';

export type CityPropKind = 'market_stall' | 'barrel_cart' | 'street_lantern' | 'timber_fence';

export interface CityPropPlacement {
  kind: CityPropKind;
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export interface CityClutterLayout {
  props: CityPropPlacement[];
  harborAnchors: Array<{ x: number; z: number }>;
}

const CIVIC_PLAZA_BUILDINGS = new Set<BuildingType>([
  BuildingType.Castle,
  BuildingType.StorageYard,
  BuildingType.Marketplace,
  BuildingType.SmallResidence,
  BuildingType.MediumResidence,
  BuildingType.LargeResidence,
  BuildingType.Bakery,
  BuildingType.Mill,
  BuildingType.Sawmill,
]);

const RURAL_FENCE_BUILDINGS = new Set<BuildingType>([
  BuildingType.Farm,
  BuildingType.TrojanFarm,
  BuildingType.AgaveFarm,
  BuildingType.Woodcutter,
  BuildingType.Forester,
  BuildingType.Apiary,
  BuildingType.Vineyard,
  BuildingType.PigRanch,
  BuildingType.SheepRanch,
  BuildingType.GoatRanch,
  BuildingType.DonkeyRanch,
]);

const LANTERN_BUILDINGS = new Set<BuildingType>([
  BuildingType.Castle,
  BuildingType.Barracks,
  BuildingType.GuardTower,
  BuildingType.LandingDock,
  BuildingType.Shipyard,
  BuildingType.StorageYard,
  BuildingType.SmallResidence,
  BuildingType.MediumResidence,
  BuildingType.LargeResidence,
]);

function hash(a: number, b: number, salt: number): number {
  const n = Math.sin(a * 12.9898 + b * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

function isDryLand(map: GameMap, wx: number, wz: number): boolean {
  const tile = map.get(Math.round(wx), Math.round(wz));
  if (!tile) return false;
  return tile.terrain !== Terrain.Water && tile.terrain !== Terrain.DeepWater && tile.terrain !== Terrain.Mountain;
}

/**
 * Deterministically compute Anno-1800 decorative micro-props around completed buildings
 * and paved stone roads without ever overlapping building centers or water tiles.
 */
export function computeCityClutter(
  buildings: readonly BuildingData[],
  map: GameMap,
  roads?: RoadNetwork,
): CityClutterLayout {
  const props: CityPropPlacement[] = [];
  const harborAnchors: Array<{ x: number; z: number }> = [];
  const completed = buildings.filter(b => b.hp > 0 && b.constructionProgress >= 1.0);

  const occupiedByBuilding = (wx: number, wz: number, ignoreIndex: number): boolean => {
    for (const b of buildings) {
      if (b.hp <= 0 || b.index === ignoreIndex) continue;
      const rad = b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress ? 2.1 : 1.45;
      if (Math.hypot(b.x - wx, b.y - wz) < rad) return true;
    }
    return false;
  };

  const tryAdd = (kind: CityPropKind, x: number, z: number, yaw: number, scale: number, ownerBuildingIdx: number) => {
    if (!isDryLand(map, x, z)) return;
    if (occupiedByBuilding(x, z, ownerBuildingIdx)) return;
    props.push({ kind, x, z, yaw, scale });
  };

  for (const b of completed) {
    const r = hash(b.x, b.y, b.index);
    const isLarge = b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress;
    const offset = isLarge ? 2.25 : 1.48;

    // 1. Civic & commercial plaza stalls / barrel handcarts
    if (CIVIC_PLAZA_BUILDINGS.has(b.kind)) {
      if (b.kind === BuildingType.Castle || b.kind === BuildingType.Marketplace || b.kind === BuildingType.StorageYard) {
        tryAdd('market_stall', b.x - offset, b.y + 0.85, 0.35, 0.92, b.index);
        tryAdd('barrel_cart', b.x + offset, b.y + 0.72, -0.55 + r * 0.6, 0.95, b.index);
      } else if (r > 0.42) {
        tryAdd('barrel_cart', b.x + (r > 0.7 ? offset : -offset), b.y + 0.65, r * Math.PI * 2, 0.88, b.index);
      } else {
        tryAdd('market_stall', b.x + offset, b.y + 0.60, -0.4, 0.84, b.index);
      }
    }

    // 2. Rural timber fences & flower planters framing farms & woodcutters
    if (RURAL_FENCE_BUILDINGS.has(b.kind)) {
      tryAdd('timber_fence', b.x - 1.38, b.y - 0.55, Math.PI * 0.5, 0.96, b.index);
      tryAdd('timber_fence', b.x + 1.38, b.y - 0.55, Math.PI * 0.5, 0.96, b.index);
      if (r > 0.35) {
        tryAdd('barrel_cart', b.x - 1.25, b.y + 1.05, r * 3.14, 0.86, b.index);
      }
    }

    // 3. Cobblestone wrought-iron street lanterns flanking entrances & docks
    if (LANTERN_BUILDINGS.has(b.kind)) {
      const lx = b.x + (isLarge ? 1.85 : 1.18);
      const lz = b.y + (isLarge ? 1.85 : 1.25);
      tryAdd('street_lantern', lx, lz, -Math.PI * 0.5, 0.95, b.index);
      if (isLarge) {
        tryAdd('street_lantern', b.x - 1.85, b.y + 1.85, Math.PI * 0.5, 0.95, b.index);
      }
    }

    // 4. Harbor gull patrol anchors over completed Shipyards & Landing Docks
    if (b.kind === BuildingType.Shipyard || b.kind === BuildingType.LandingDock) {
      harborAnchors.push({ x: b.x, z: b.y });
    }
  }

  // 5. Space wrought-iron street lanterns neatly along player-paved cobblestone roads
  if (roads) {
    const stoneTiles = roads.getAllStoneRoads();
    for (const tile of stoneTiles) {
      if ((tile.x + tile.y) % 4 !== 0 || tile.x % 2 !== 0) continue;
      const lx = tile.x + 0.52;
      const lz = tile.y + 0.52;
      tryAdd('street_lantern', lx, lz, 0, 0.90, -1);
    }
  }

  return { props, harborAnchors };
}
