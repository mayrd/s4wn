/**
 * S4WN v2 — Pure-Logic Scenic World Features (Babylon-free)
 *
 * Generates scenic rivers with passable stone bridge crossings, detects
 * mountain waterfall cliff sites, and computes growing wheat/crop fields
 * around completed farms.
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';
import { BuildingData } from './Economy';
import { BuildingType } from '../economy/types';

export interface BridgeSite {
  x: number;
  z: number;
  yaw: number;
  length: number;
}

export interface WaterfallSite {
  x: number;
  z: number;
  topY: number;
  bottomY: number;
  facingYaw: number;
}

export interface CropPlot {
  x: number;
  z: number;
  growth: number; // 0.25..1.0
  kind: 'wheat' | 'vine' | 'agave' | 'mushroom';
}

const CROP_BUILDINGS: Partial<Record<BuildingType, CropPlot['kind']>> = {
  [BuildingType.Farm]: 'wheat',
  [BuildingType.Vineyard]: 'vine',
  [BuildingType.AgaveFarm]: 'agave',
  [BuildingType.MushroomFarm]: 'mushroom',
};

/**
 * Carves a scenic winding valley river running roughly NW -> SE across the
 * middle of the map (safely clear of both Castle clearings) and returns
 * stone bridge crossing coordinates where units march across.
 */
export function carveScenicRiver(map: GameMap): BridgeSite[] {
  const w = map.width;
  const h = map.height;
  const pCx = Math.floor(w * 0.28);
  const pCy = Math.floor(h * 0.28);
  const eCx = Math.floor(w * 0.72);
  const eCy = Math.floor(h * 0.72);

  const bridges: BridgeSite[] = [];
  const bridgeFractions = [0.38, 0.62];

  // Parametric river running from (0.18w, 0.85h) to (0.85w, 0.18h)
  const steps = Math.max(w, h) * 2;
  const bridgeCenters: Array<{ x: number; z: number; yaw: number }> = [];

  for (const frac of bridgeFractions) {
    const bx = Math.round(w * (0.18 + frac * 0.66) + Math.sin(frac * Math.PI * 2) * 3.5);
    const bz = Math.round(h * (0.84 - frac * 0.66) + Math.cos(frac * Math.PI * 1.5) * 2.5);
    bridgeCenters.push({ x: bx, z: bz, yaw: Math.PI / 4 });
    bridges.push({ x: bx, z: bz, yaw: Math.PI / 4, length: 4.4 });
  }

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = w * (0.18 + t * 0.66) + Math.sin(t * Math.PI * 2) * 3.5;
    const cz = h * (0.84 - t * 0.66) + Math.cos(t * Math.PI * 1.5) * 2.5;

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = Math.round(cx + dx);
        const tz = Math.round(cz + dz);
        const dist = Math.hypot(tx - cx, tz - cz);
        if (dist > 1.75) continue;

        // Keep Castle clearings dry
        if (Math.hypot(tx - pCx, tz - pCy) < 9 || Math.hypot(tx - eCx, tz - eCy) < 9) {
          continue;
        }

        const tile = map.get(tx, tz);
        if (!tile) continue;

        // Keep bridge crossings passable Grass so units walk smoothly across
        const onBridge = bridgeCenters.some(b => Math.hypot(tx - b.x, tz - b.z) <= 2.3);
        if (onBridge) {
          tile.terrain = Terrain.Grass;
          tile.elevation = Math.max(tile.elevation, 1);
          continue;
        }

        if (dist <= 1.25) {
          tile.terrain = Terrain.Water;
          tile.elevation = 0;
        } else if (tile.terrain !== Terrain.Water && tile.terrain !== Terrain.DeepWater) {
          tile.elevation = Math.min(tile.elevation, 1);
        }
      }
    }
  }

  return bridges;
}

/**
 * Finds scenic high-elevation mountain/snow cliff tiles overlooking lower
 * ground to place animated waterfalls.
 */
export function findWaterfallSites(map: GameMap, maxCount = 3): WaterfallSite[] {
  const sites: WaterfallSite[] = [];
  const dirs = [
    { dx: 1, dz: 0, yaw: Math.PI / 2 },
    { dx: -1, dz: 0, yaw: -Math.PI / 2 },
    { dx: 0, dz: 1, yaw: 0 },
    { dx: 0, dz: -1, yaw: Math.PI },
  ];

  for (let z = 4; z < map.height - 4; z += 3) {
    for (let x = 4; x < map.width - 4; x += 3) {
      const tile = map.get(x, z);
      if (!tile || tile.elevation < 4) continue;
      if (tile.terrain !== Terrain.Mountain && tile.terrain !== Terrain.Snow) continue;

      for (const d of dirs) {
        const low = map.get(x + d.dx * 2, z + d.dz * 2);
        if (low && tile.elevation - low.elevation >= 2) {
          const tooClose = sites.some(s => Math.hypot(s.x - x, s.z - z) < 12);
          if (!tooClose) {
            sites.push({
              x: x + d.dx * 0.6,
              z: z + d.dz * 0.6,
              topY: map.getHeightAt(x, z),
              bottomY: map.getHeightAt(x + d.dx * 2, z + d.dz * 2),
              facingYaw: d.yaw,
            });
            if (sites.length >= maxCount) return sites;
          }
          break;
        }
      }
    }
  }

  return sites;
}

/**
 * Computes scenic growing crop plots surrounding every completed Farm building.
 */
export function computeWheatFieldPlots(
  buildings: BuildingData[],
  map: GameMap,
  elapsedSec: number,
): CropPlot[] {
  const plots: CropPlot[] = [];
  const offsets: Array<[number, number]> = [
    [-2, -1], [-2, 0], [-2, 1],
    [2, -1], [2, 0], [2, 1],
    [-1, -2], [0, -2], [1, -2],
    [-1, 2], [0, 2], [1, 2],
  ];

  for (const b of buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
    const kind = CROP_BUILDINGS[b.kind];
    if (!kind) continue;

    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz] = offsets[i];
      const tx = b.x + ox;
      const tz = b.y + oz;
      const tile = map.get(tx, tz);
      if (!tile || tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater) continue;
      // Smooth wave of growth driven by farm production progress + elapsed time
      const baseGrowth = (b.productionProgress + elapsedSec * 0.04 + i * 0.07) % 1;
      const growth = 0.3 + baseGrowth * 0.7;
      plots.push({ x: tx, z: tz, growth, kind });
    }
  }

  return plots;
}
