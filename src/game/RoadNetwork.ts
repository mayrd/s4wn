/**
 * S4WN v2 — Organic Dirt Footpaths & Stone Road Network (Pure Simulation)
 *
 * Tracks:
 * - Dynamic settler foot-traffic wear per tile (0..1) that organically wears
 *   beaten-earth footpaths between busy buildings (classic Settlers feel).
 * - Player-built cobbled stone roads granting a +25% carrier speed bonus.
 */

import { Map as GameMap } from './Map';

/** Pure Bresenham grid line between two tile coordinates (inclusive). */
export function traceRoadLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let cx = Math.floor(x0);
  let cy = Math.floor(y0);
  const tx = Math.floor(x1);
  const ty = Math.floor(y1);
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  for (let steps = 0; steps < 256; steps++) {
    out.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return out;
}

export class RoadNetwork {
  public readonly width: number;
  public readonly height: number;
  /** Footpath wear per tile in [0, 1]. */
  public readonly wear: Float32Array;
  /** 1 = player-built cobbled stone road, 0 = none. */
  public readonly stoneRoads: Uint8Array;
  private dirty = true;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.wear = new Float32Array(width * height);
    this.stoneRoads = new Uint8Array(width * height);
  }

  private idx(x: number, y: number): number {
    return y * this.width + x;
  }

  private inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Record a settler stepping on (x, y), gradually wearing a dirt footpath. */
  recordFootstep(x: number, y: number, amount = 0.045): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return;
    const i = this.idx(ix, iy);
    const prev = this.wear[i];
    const next = Math.min(1.0, prev + amount);
    if (next !== prev) {
      this.wear[i] = next;
      this.dirty = true;
    }
  }

  /** Build a cobbled stone road on a passable, player-owned tile. */
  buildStoneRoad(x: number, y: number, map: GameMap, ownerId = 1): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return false;
    const tile = map.get(ix, iy);
    if (!tile || tile.territory !== ownerId || !map.isPassable(ix, iy)) return false;
    const i = this.idx(ix, iy);
    if (this.stoneRoads[i] === 1) return false;
    this.stoneRoads[i] = 1;
    this.wear[i] = Math.max(this.wear[i], 0.6);
    this.dirty = true;
    return true;
  }

  /** Pave a continuous stone road along the Bresenham line from (x0, y0) to (x1, y1). Returns tiles built. */
  buildStoneRoadLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    map: GameMap,
    ownerId = 1,
  ): number {
    let built = 0;
    for (const pt of traceRoadLine(x0, y0, x1, y1)) {
      if (this.buildStoneRoad(pt.x, pt.y, map, ownerId)) {
        built++;
      }
    }
    return built;
  }

  hasStoneRoad(x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return false;
    return this.stoneRoads[this.idx(ix, iy)] === 1;
  }

  getAllStoneRoads(): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        if (this.stoneRoads[row + x] === 1) {
          out.push({ x, y });
        }
      }
    }
    return out;
  }

  getWear(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return 0;
    return this.wear[this.idx(ix, iy)];
  }

  /** Movement speed multiplier: +25% on stone roads, +10% on well-worn footpaths. */
  getSpeedMultiplier(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return 1.0;
    const i = this.idx(ix, iy);
    if (this.stoneRoads[i] === 1) return 1.25;
    if (this.wear[i] >= 0.45) return 1.10;
    return 1.0;
  }

  /** Very slow natural grass regrowth on unused trails (keeps map tidy). */
  decayUnused(rate = 0.0006): void {
    let changed = false;
    for (let i = 0; i < this.wear.length; i++) {
      if (this.stoneRoads[i] === 1) continue;
      if (this.wear[i] > 0) {
        this.wear[i] = Math.max(0, this.wear[i] - rate);
        changed = true;
      }
    }
    if (changed) this.dirty = true;
  }

  consumeDirty(): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    return true;
  }

  serialize(): SerializedRoadState {
    const stoneRoads: Array<[number, number]> = [];
    const wear: Array<[number, number, number]> = [];
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        const i = row + x;
        if (this.stoneRoads[i] === 1) {
          stoneRoads.push([x, y]);
        }
        const w = this.wear[i];
        if (w >= 0.05) {
          wear.push([x, y, Math.round(w * 100) / 100]);
        }
      }
    }
    return { width: this.width, height: this.height, stoneRoads, wear };
  }

  deserialize(data?: SerializedRoadState): void {
    this.stoneRoads.fill(0);
    this.wear.fill(0);
    if (data) {
      if (Array.isArray(data.stoneRoads)) {
        for (const [x, y] of data.stoneRoads) {
          if (this.inBounds(x, y)) {
            this.stoneRoads[this.idx(x, y)] = 1;
          }
        }
      }
      if (Array.isArray(data.wear)) {
        for (const [x, y, val] of data.wear) {
          if (this.inBounds(x, y)) {
            this.wear[this.idx(x, y)] = Math.max(0, Math.min(1, Number(val) || 0));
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
  stoneRoads: Array<[number, number]>;
  wear: Array<[number, number, number]>;
}

