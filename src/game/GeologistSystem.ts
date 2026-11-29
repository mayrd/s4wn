/**
 * S4WN v2 — Geologist & Mountain Mineral Vein Discovery System (Pure Simulation)
 *
 * Deterministic mountain mineral deposits (Coal, Iron Ore, Gold, Sulfur) hidden
 * beneath mountain tiles until surveyed by a Geologist. Discovered veins display
 * visible colored signposts on the mountain and grant a +50% production speed
 * bonus to matching Mines built nearby.
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';
import { BuildingType, ResourceType } from '../economy/types';

export type MineralType =
  | ResourceType.Coal
  | ResourceType.IronOre
  | ResourceType.Gold
  | ResourceType.Sulfur;

export interface MineralVein {
  x: number;
  y: number;
  resource: MineralType;
  richness: number; // 1..3
  discovered: boolean;
}

function hash2(x: number, y: number, salt = 0): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

export class GeologistSystem {
  private veins: MineralVein[] = [];

  constructor(map: GameMap) {
    this.seedMountainVeins(map);
  }

  private seedMountainVeins(map: GameMap): void {
    if (!map || typeof map.get !== 'function') return;
    const types: MineralType[] = [
      ResourceType.Coal,
      ResourceType.IronOre,
      ResourceType.Gold,
      ResourceType.Sulfur,
    ];
    for (let y = 2; y < map.height - 2; y += 2) {
      for (let x = 2; x < map.width - 2; x += 2) {
        const tile = map.get(x, y);
        if (!tile || (tile.terrain !== Terrain.Mountain && tile.terrain !== Terrain.Snow)) continue;
        const r = hash2(x, y, 42);
        if (r > 0.58) {
          const typeIdx = Math.floor(hash2(x, y, 77) * types.length);
          const richness = 1 + Math.floor(hash2(x, y, 91) * 3);
          this.veins.push({
            x,
            y,
            resource: types[typeIdx],
            richness,
            discovered: false,
          });
        }
      }
    }
  }

  /** Survey all mountain veins within `radius` of (cx, cy). Returns newly discovered veins. */
  surveyAround(cx: number, cy: number, radius = 8): MineralVein[] {
    const newlyFound: MineralVein[] = [];
    for (const v of this.veins) {
      if (v.discovered) continue;
      if (Math.hypot(v.x - cx, v.y - cy) <= radius) {
        v.discovered = true;
        newlyFound.push(v);
      }
    }
    return newlyFound;
  }

  getDiscoveredVeins(): MineralVein[] {
    return this.veins.filter((v) => v.discovered);
  }

  getAllVeins(): MineralVein[] {
    return this.veins;
  }

  /** Returns 1.5x mine speed multiplier if a discovered matching mineral vein is within 4 tiles. */
  getMineBonusMultiplier(kind: BuildingType, bx: number, by: number): number {
    const wanted =
      kind === BuildingType.CoalMine
        ? ResourceType.Coal
        : kind === BuildingType.IronOreMine
          ? ResourceType.IronOre
          : kind === BuildingType.GoldMine
            ? ResourceType.Gold
            : kind === BuildingType.SulfurMine
              ? ResourceType.Sulfur
              : null;
    if (wanted === null && kind !== BuildingType.Mine) return 1.0;

    for (const v of this.veins) {
      if (!v.discovered) continue;
      if (wanted !== null && v.resource !== wanted) continue;
      if (Math.hypot(v.x - bx, v.y - by) <= 4.5) {
        return 1.5;
      }
    }
    return 1.0;
  }
}
