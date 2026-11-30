/**
 * S4WN v2 — Organic Dirt Footpaths & Stone Road Network (Pure Simulation)
 *
 * Tracks:
 * - Dynamic settler foot-traffic wear per tile (0..1) that organically wears
 *   beaten-earth footpaths between busy buildings (classic Settlers feel).
 * - Player-built cobbled stone roads granting a +25% carrier speed bonus.
 */

import { Map as GameMap } from './Map';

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
}
