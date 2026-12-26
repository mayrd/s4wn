/**
 * S4WN v3 — Emergent Organic Footpaths & Packed Main Roads (Pure Simulation)
 *
 * Authentic Settlers IV automatic road network:
 * - Settlers naturally carve worn dirt footpaths (`wear >= FOOTPATH_WEAR_THRESHOLD`, +10% speed)
 *   and heavy-traffic main roads (`wear >= PACKED_ROAD_WEAR_THRESHOLD`, +25% speed) wherever
 *   paths are walked frequently.
 * - Established paths gently attract nearby pathfinding settlers into cohesive lanes.
 * - Unused trails slowly fade back into grass over time.
 */

import { Map as GameMap } from './Map';
import { Terrain, UnitKind, UnitState } from './types';

export interface FootpathWalkerLike {
  state: UnitState;
  isInsideBuilding: boolean;
  assignedBuilding: number | null;
  kind: UnitKind;
}

/**
 * Determine whether a moving unit should carve organic footpath wear.
 * - Building-assigned workers (Foresters, Woodcutters, Stonecutters, Farmers,
 *   Fishermen, Workshop workers) never trample paths through forests, fields,
 *   or around their own doorways.
 * - Wilderness HQ specialists (Geologist, Scout) leave no trails.
 * - Free carriers, builders, diggers, and garrison transfers between hubs carve paths.
 */
export function shouldUnitLeaveFootpath(unit: FootpathWalkerLike): boolean {
  if (unit.state !== UnitState.Moving || unit.isInsideBuilding) return false;
  if (unit.assignedBuilding !== null) return false;
  if (unit.kind === UnitKind.Geologist || unit.kind === UnitKind.Scout) return false;
  return true;
}

/** Wear level where a faint beaten-earth footpath becomes visible. */
export const FOOTPATH_VISIBLE_WEAR = 0.22;
/** Wear level where an established dirt footpath grants +10% movement speed. */
export const FOOTPATH_WEAR_THRESHOLD = 0.45;
/** Wear level where heavy repeated traffic packs a tile into a main road (+25% speed). */
export const PACKED_ROAD_WEAR_THRESHOLD = 0.85;

export const ROAD_BIT_N = 1;
export const ROAD_BIT_E = 2;
export const ROAD_BIT_S = 4;
export const ROAD_BIT_W = 8;

export type RoadDiagDir = 'ne' | 'se' | 'sw' | 'nw';

export interface RoadConnections {
  /** 4-bit cardinal connectivity bitmask (N=1, E=2, S=4, W=8) in 0..15. */
  cardinalMask: number;
  /** Diagonal bridges needed where a diagonal neighbor has road without a shared cardinal neighbor. */
  diagonals: RoadDiagDir[];
}

/** Compute 4-bit cardinal mask + diagonal-only bridges for narrow connected road rendering. */
export function computeRoadConnections(
  hasRoadAt: (x: number, y: number) => boolean,
  tx: number,
  ty: number,
): RoadConnections {
  const n = hasRoadAt(tx, ty - 1);
  const e = hasRoadAt(tx + 1, ty);
  const s = hasRoadAt(tx, ty + 1);
  const w = hasRoadAt(tx - 1, ty);

  const cardinalMask =
    (n ? ROAD_BIT_N : 0) |
    (e ? ROAD_BIT_E : 0) |
    (s ? ROAD_BIT_S : 0) |
    (w ? ROAD_BIT_W : 0);

  const diagonals: RoadDiagDir[] = [];
  if (!n && !e && hasRoadAt(tx + 1, ty - 1)) diagonals.push('ne');
  if (!e && !s && hasRoadAt(tx + 1, ty + 1)) diagonals.push('se');
  if (!s && !w && hasRoadAt(tx - 1, ty + 1)) diagonals.push('sw');
  if (!w && !n && hasRoadAt(tx - 1, ty - 1)) diagonals.push('nw');

  return { cardinalMask, diagonals };
}

export class RoadNetwork {
  public readonly width: number;
  public readonly height: number;
  /** Footpath / packed road wear per tile in [0, 1]. */
  public readonly wear: Float32Array;
  private dirty = true;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.wear = new Float32Array(width * height);
  }

  private idx(x: number, y: number): number {
    return y * this.width + x;
  }

  private inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Record a settler stepping on (x, y), organically wearing a footpath into a main road. */
  recordFootstep(x: number, y: number, amount = 0.045, map?: GameMap): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return;
    if (map) {
      const tile = map.get(ix, iy);
      if (
        !tile ||
        map.isBlockedByBuilding(ix, iy) ||
        tile.terrain === Terrain.Water ||
        tile.terrain === Terrain.DeepWater
      ) {
        return;
      }
    }
    const i = this.idx(ix, iy);
    const prev = this.wear[i];
    const next = Math.min(1.0, prev + amount);
    if (next !== prev) {
      this.wear[i] = next;
      this.dirty = true;
    }
  }

  getWear(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return 0;
    return this.wear[this.idx(ix, iy)];
  }

  getRoadTier(x: number, y: number): 0 | 1 | 2 {
    const w = this.getWear(x, y);
    if (w >= PACKED_ROAD_WEAR_THRESHOLD) return 2;
    if (w >= FOOTPATH_VISIBLE_WEAR) return 1;
    return 0;
  }

  hasWornRoad(x: number, y: number): boolean {
    return this.getWear(x, y) >= FOOTPATH_WEAR_THRESHOLD;
  }

  isMainRoad(x: number, y: number): boolean {
    return this.getWear(x, y) >= PACKED_ROAD_WEAR_THRESHOLD;
  }

  getAllWornRoads(): Array<{ x: number; y: number; wear: number }> {
    const out: Array<{ x: number; y: number; wear: number }> = [];
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        const w = this.wear[row + x];
        if (w >= FOOTPATH_WEAR_THRESHOLD) {
          out.push({ x, y, wear: w });
        }
      }
    }
    return out;
  }

  /** Movement speed multiplier: +25% on packed main roads, +10% on worn footpaths. */
  getSpeedMultiplier(x: number, y: number): number {
    const w = this.getWear(x, y);
    if (w >= PACKED_ROAD_WEAR_THRESHOLD) return 1.25;
    if (w >= FOOTPATH_WEAR_THRESHOLD) return 1.10;
    return 1.0;
  }

  /** Mild pathfinding attraction toward worn paths so traffic naturally converges into lanes. */
  getPathPreferenceMultiplier(x: number, y: number): number {
    const w = this.getWear(x, y);
    if (w >= PACKED_ROAD_WEAR_THRESHOLD) return 1.25;
    if (w >= FOOTPATH_WEAR_THRESHOLD) return 1.14;
    if (w >= FOOTPATH_VISIBLE_WEAR) return 1.06;
    return 1.0;
  }

  /** Slow natural grass regrowth on unused trails (packed main roads erode more slowly). */
  decayUnused(rate = 0.004): void {
    let changed = false;
    for (let i = 0; i < this.wear.length; i++) {
      const cur = this.wear[i];
      if (cur > 0) {
        const step = cur >= PACKED_ROAD_WEAR_THRESHOLD ? rate * 0.5 : rate;
        this.wear[i] = Math.max(0, cur - step);
        changed = true;
      }
    }
    if (changed) this.dirty = true;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  consumeDirty(): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    return true;
  }

  serialize(): SerializedRoadState {
    const wear: Array<[number, number, number]> = [];
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        const w = this.wear[row + x];
        if (w >= 0.05) {
          wear.push([x, y, Math.round(w * 100) / 100]);
        }
      }
    }
    return { width: this.width, height: this.height, wear };
  }

  deserialize(data?: SerializedRoadState): void {
    this.wear.fill(0);
    if (data) {
      if (Array.isArray(data.wear)) {
        for (const [x, y, val] of data.wear) {
          if (this.inBounds(x, y)) {
            this.wear[this.idx(x, y)] = Math.max(0, Math.min(1, Number(val) || 0));
          }
        }
      }
      // Migrate legacy stone road saves smoothly into packed main-road wear
      if (Array.isArray(data.stoneRoads)) {
        for (const [x, y] of data.stoneRoads) {
          if (this.inBounds(x, y)) {
            const idx = this.idx(x, y);
            this.wear[idx] = Math.max(this.wear[idx], 1.0);
          }
        }
      }
    }
    this.dirty = true;
  }
}

export interface SerializedRoadState {
  width: number;
  height: number;
  wear: Array<[number, number, number]>;
  stoneRoads?: Array<[number, number]>;
}
