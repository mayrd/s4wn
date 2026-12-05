/**
 * S4WN v2 — Geologist & Mountain Mineral Vein Discovery System (Pure Simulation)
 *
 * Deterministic mountain mineral deposits (Coal, Iron Ore, Gold, Sulfur) hidden
 * beneath mountain tiles until surveyed by a Geologist. Discovered veins display
 * visible colored signposts on the mountain, hold finite ore reserves based on
 * richness (20 / 40 / 60), grant a +50% speed bonus while active, and drop to a
 * trickle (0.25x) with a depletion alert when exhausted.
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
  remaining: number;
  maxAmount: number;
  discovered: boolean;
}

function hash2(x: number, y: number, salt = 0): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

function wantedResourceForMine(kind: BuildingType): MineralType | 'any' | null {
  switch (kind) {
    case BuildingType.CoalMine:
      return ResourceType.Coal;
    case BuildingType.IronOreMine:
      return ResourceType.IronOre;
    case BuildingType.GoldMine:
      return ResourceType.Gold;
    case BuildingType.SulfurMine:
      return ResourceType.Sulfur;
    case BuildingType.Mine:
      return 'any';
    default:
      return null;
  }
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
          const maxAmount = richness * 20;
          this.veins.push({
            x,
            y,
            resource: types[typeIdx],
            richness,
            remaining: maxAmount,
            maxAmount,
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

  /**
   * Find the nearest mountain target for a Geologist to march to and survey.
   * Prefers undiscovered mineral veins; falls back to the nearest Mountain tile.
   * Returns a walkable tile adjacent to (or on) the mountain target, or null if none exist.
   */
  findNearestUnsurveyedTarget(
    map: GameMap,
    ux: number,
    uy: number,
    maxRadius = 40,
  ): { x: number; y: number; vein?: MineralVein } | null {
    const pickWalkableNear = (tx: number, ty: number): { x: number; y: number } => {
      if (map.isPassable(tx, ty)) return { x: tx, y: ty };
      let best: { x: number; y: number } | null = null;
      let bestD = Infinity;
      for (let r = 1; r <= 3; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = tx + dx;
            const ny = ty + dy;
            if (!map.isPassable(nx, ny)) continue;
            const d = Math.hypot(nx - ux, ny - uy);
            if (d < bestD) {
              bestD = d;
              best = { x: nx, y: ny };
            }
          }
        }
        if (best) return best;
      }
      return { x: tx, y: ty };
    };

    let bestVein: MineralVein | null = null;
    let bestVeinDist = Infinity;
    for (const v of this.veins) {
      if (v.discovered) continue;
      const d = Math.hypot(v.x - ux, v.y - uy);
      if (d <= maxRadius && d < bestVeinDist) {
        bestVeinDist = d;
        bestVein = v;
      }
    }
    if (bestVein) {
      const dest = pickWalkableNear(bestVein.x, bestVein.y);
      return { x: dest.x, y: dest.y, vein: bestVein };
    }

    // Fallback: nearest Mountain tile within maxRadius
    let bestTile: { x: number; y: number } | null = null;
    let bestTileDist = Infinity;
    const minX = Math.max(1, Math.floor(ux - maxRadius));
    const maxX = Math.min(map.width - 2, Math.ceil(ux + maxRadius));
    const minY = Math.max(1, Math.floor(uy - maxRadius));
    const maxY = Math.min(map.height - 2, Math.ceil(uy + maxRadius));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = map.get(x, y);
        if (!t || (t.terrain !== Terrain.Mountain && t.terrain !== Terrain.Snow)) continue;
        const d = Math.hypot(x - ux, y - uy);
        if (d < bestTileDist) {
          bestTileDist = d;
          bestTile = { x, y };
        }
      }
    }
    return bestTile ? pickWalkableNear(bestTile.x, bestTile.y) : null;
  }

  /** Find the closest discovered matching vein within 4.5 tiles of a Mine (preferring non-depleted veins). */
  getNearestVeinForMine(kind: BuildingType, bx: number, by: number): MineralVein | null {
    const wanted = wantedResourceForMine(kind);
    if (wanted === null) return null;

    let bestActive: MineralVein | null = null;
    let bestActiveDist = Infinity;
    let bestDepleted: MineralVein | null = null;
    let bestDepletedDist = Infinity;

    for (const v of this.veins) {
      if (!v.discovered) continue;
      if (wanted !== 'any' && v.resource !== wanted) continue;
      const d = Math.hypot(v.x - bx, v.y - by);
      if (d > 4.5) continue;
      if (v.remaining > 0) {
        if (d < bestActiveDist) {
          bestActiveDist = d;
          bestActive = v;
        }
      } else if (d < bestDepletedDist) {
        bestDepletedDist = d;
        bestDepleted = v;
      }
    }
    return bestActive ?? bestDepleted;
  }

  /** Extract finite ore from a mine's nearest discovered vein. */
  extractFromMine(
    kind: BuildingType,
    bx: number,
    by: number,
    amount = 1,
  ): { extracted: number; depletedNow: boolean; vein: MineralVein | null } {
    const vein = this.getNearestVeinForMine(kind, bx, by);
    if (!vein || vein.remaining <= 0) {
      return { extracted: 0, depletedNow: false, vein };
    }
    const prev = vein.remaining;
    const extracted = Math.min(prev, Math.max(1, amount));
    vein.remaining = Math.max(0, prev - extracted);
    return { extracted, depletedNow: prev > 0 && vein.remaining === 0, vein };
  }

  /**
   * Returns mine speed multiplier:
   * - 1.5x when a matching discovered vein has remaining ore
   * - 0.25x trickle when all nearby matching discovered veins are depleted
   * - 1.0x baseline when no matching vein has been surveyed nearby
   */
  getMineBonusMultiplier(kind: BuildingType, bx: number, by: number): number {
    const vein = this.getNearestVeinForMine(kind, bx, by);
    if (!vein) return 1.0;
    return vein.remaining > 0 ? 1.5 : 0.25;
  }

  serialize(): SerializedGeologistState {
    return {
      veins: this.veins.map((v) => ({ ...v })),
    };
  }

  deserialize(data?: SerializedGeologistState): void {
    if (!data || !Array.isArray(data.veins)) return;
    this.veins = data.veins.map((v) => {
      const richness = Math.max(1, Math.min(3, Math.round(Number(v.richness) || 1)));
      const maxAmount = Number(v.maxAmount) > 0 ? Math.round(Number(v.maxAmount)) : richness * 20;
      const remaining = Math.max(0, Math.min(maxAmount, Math.round(Number(v.remaining ?? maxAmount))));
      return {
        x: Math.round(Number(v.x) || 0),
        y: Math.round(Number(v.y) || 0),
        resource: v.resource,
        richness,
        remaining,
        maxAmount,
        discovered: Boolean(v.discovered),
      };
    });
  }
}

export interface SerializedGeologistState {
  veins: MineralVein[];
}

