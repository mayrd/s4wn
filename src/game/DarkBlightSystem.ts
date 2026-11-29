/**
 * S4WN v2 — Dark Tribe Blight & Gardener Purification System
 *
 * Pure simulation module (zero Babylon.js imports).
 * Implements Settlers IV's signature asymmetric mechanic:
 * - Dark Tribe Temples, Dark Gardens, Mushroom Farms, and Dark Shamans spread
 *   corrupted Dark Land outward across passable land tiles.
 * - Dark Land destroys trees (Forest -> Grass) and blocks human construction.
 * - Gardener specialists autonomously seek out nearby Dark Land / Swamp borders
 *   and purify them back into fertile green meadow.
 */

import { BuildingType } from '../economy/types';
import { Map as GameMap } from './Map';
import { Terrain } from './types';

export interface BlightEvent {
  x: number;
  y: number;
}

export interface BlightSource {
  x: number;
  y: number;
  radius: number;
}

export interface SerializedBlightState {
  width: number;
  height: number;
  /** Compact list of [x, y, intensity] entries where intensity > 0. */
  tiles: Array<[number, number, number]>;
  purifiedTotal: number;
}

const DARK_BUILDING_TYPES = new Set<BuildingType>([
  BuildingType.DarkTemple,
  BuildingType.DarkGarden,
  BuildingType.MushroomFarm,
  BuildingType.DemonGate,
]);

export function isDarkBlightBuilding(kind: BuildingType, ownerId: number): boolean {
  if (DARK_BUILDING_TYPES.has(kind)) return true;
  // Enemy Castle/Outpost also radiates a small core of Dark Land
  return ownerId === 2 && kind === BuildingType.Castle;
}

export class DarkBlightSystem {
  public readonly width: number;
  public readonly height: number;
  private blight: Uint8Array;
  private _version = 0;
  private _blightedCount = 0;
  public purifiedTotal = 0;
  public recentSpreads: BlightEvent[] = [];
  public recentPurifications: BlightEvent[] = [];
  private spreadCursor = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.blight = new Uint8Array(width * height);
  }

  get version(): number {
    return this._version;
  }

  get blightedCount(): number {
    return this._blightedCount;
  }

  getBlightData(): Uint8Array {
    return this.blight;
  }

  private idx(x: number, y: number): number {
    return y * this.width + x;
  }

  private inBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  getIntensity(x: number, y: number): number {
    const tx = Math.round(x);
    const ty = Math.round(y);
    if (!this.inBounds(tx, ty)) return 0;
    return this.blight[this.idx(tx, ty)];
  }

  /** True when tile is corrupted enough to block human building placement. */
  isBlighted(x: number, y: number): boolean {
    return this.getIntensity(x, y) >= 128;
  }

  /** Directly set blight intensity on a land tile (ignoring Water/DeepWater/Mountain). */
  setBlight(x: number, y: number, intensity: number, map: GameMap): boolean {
    const tx = Math.round(x);
    const ty = Math.round(y);
    if (!this.inBounds(tx, ty)) return false;
    const tile = map.get(tx, ty);
    if (!tile) return false;
    if (
      intensity > 0 &&
      (tile.terrain === Terrain.Water ||
        tile.terrain === Terrain.DeepWater ||
        tile.terrain === Terrain.Mountain)
    ) {
      return false;
    }

    const i = this.idx(tx, ty);
    const clamped = Math.max(0, Math.min(255, Math.round(intensity)));
    const prev = this.blight[i];
    if (prev === clamped) return false;

    const wasBlighted = prev >= 128;
    const nowBlighted = clamped >= 128;
    if (!wasBlighted && nowBlighted) this._blightedCount++;
    else if (wasBlighted && !nowBlighted) this._blightedCount = Math.max(0, this._blightedCount - 1);

    this.blight[i] = clamped;
    // Blight withers trees when fully corrupted
    if (nowBlighted && tile.terrain === Terrain.Forest) {
      tile.terrain = Terrain.Grass;
    }
    this._version++;
    return true;
  }

  /** Seed an organic disc of Dark Land around a Dark Tribe building or origin. */
  seedDisc(cx: number, cy: number, radius: number, map: GameMap): number {
    let seeded = 0;
    const r = Math.ceil(radius);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > radius) continue;
        const falloff = 1 - d / (radius + 0.5);
        const val = falloff >= 0.35 ? 255 : Math.round(140 + falloff * 240);
        const tx = Math.round(cx) + dx;
        const ty = Math.round(cy) + dy;
        if (val > this.getIntensity(tx, ty) && this.setBlight(tx, ty, val, map)) {
          seeded++;
        }
      }
    }
    return seeded;
  }

  /**
   * Spread Dark Land 1 tile outward from each active source (Temple, Mushroom Farm, Shaman).
   * Deterministic rotation via `spreadCursor` so lockstep/replays remain identical.
   */
  spreadFromSources(sources: ReadonlyArray<BlightSource>, map: GameMap): BlightEvent[] {
    this.recentSpreads = [];
    if (sources.length === 0) return this.recentSpreads;

    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ];

    for (const src of sources) {
      const r = Math.ceil(src.radius);
      const cx = Math.round(src.x);
      const cy = Math.round(src.y);

      // Ensure source core is blighted first
      if (!this.isBlighted(cx, cy)) {
        if (this.setBlight(cx, cy, 240, map)) {
          this.recentSpreads.push({ x: cx, y: cy });
        }
        continue;
      }

      // Collect candidate edge tiles inside radius that border existing blight
      const candidates: Array<{ x: number; y: number; dist: number }> = [];
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const dist = Math.hypot(dx, dy);
          if (dist > src.radius) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (!this.inBounds(tx, ty) || this.isBlighted(tx, ty)) continue;
          const tile = map.get(tx, ty);
          if (
            !tile ||
            tile.terrain === Terrain.Water ||
            tile.terrain === Terrain.DeepWater ||
            tile.terrain === Terrain.Mountain
          ) {
            continue;
          }
          // Must touch an already-blighted neighbor
          let adjacent = false;
          for (const [ox, oy] of dirs) {
            if (this.isBlighted(tx + ox, ty + oy)) {
              adjacent = true;
              break;
            }
          }
          if (adjacent) {
            candidates.push({ x: tx, y: ty, dist });
          }
        }
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => a.dist - b.dist || a.x - b.x || a.y - b.y);
      const pickIdx = this.spreadCursor % Math.min(candidates.length, 4);
      this.spreadCursor++;
      const chosen = candidates[pickIdx];
      if (this.setBlight(chosen.x, chosen.y, 235, map)) {
        this.recentSpreads.push({ x: chosen.x, y: chosen.y });
      }
    }
    return this.recentSpreads;
  }

  /**
   * Purify blighted Dark Land (and Swamp) around (cx, cy) — invoked by Gardener specialists.
   * Returns true if at least one tile was restored.
   */
  purifyAround(cx: number, cy: number, map: GameMap, radius = 1.6): BlightEvent | null {
    const r = Math.ceil(radius);
    let restored: BlightEvent | null = null;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.hypot(dx, dy) > radius) continue;
        const tx = Math.round(cx) + dx;
        const ty = Math.round(cy) + dy;
        if (!this.inBounds(tx, ty)) continue;
        const tile = map.get(tx, ty);
        if (!tile) continue;

        let changed = false;
        if (this.getIntensity(tx, ty) > 0) {
          this.setBlight(tx, ty, 0, map);
          changed = true;
        }
        if (tile.terrain === Terrain.Swamp) {
          tile.terrain = Terrain.Grass;
          tile.elevation = Math.max(1, tile.elevation);
          changed = true;
        }
        if (changed) {
          this.purifiedTotal++;
          if (!restored) restored = { x: tx, y: ty };
        }
      }
    }
    if (restored) {
      this.recentPurifications.push(restored);
      if (this.recentPurifications.length > 24) {
        this.recentPurifications.splice(0, this.recentPurifications.length - 24);
      }
    }
    return restored;
  }

  /** Find nearest blighted (or Swamp) tile within `maxRadius` so idle Gardeners march to it. */
  findNearestBlightedTile(cx: number, cy: number, map: GameMap, maxRadius = 16): BlightEvent | null {
    let best: BlightEvent | null = null;
    let bestDist = Infinity;
    const x0 = Math.max(0, Math.floor(cx - maxRadius));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + maxRadius));
    const y0 = Math.max(0, Math.floor(cy - maxRadius));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + maxRadius));

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const isDark = this.isBlighted(x, y);
        const tile = map.get(x, y);
        const isSwamp = tile?.terrain === Terrain.Swamp;
        if (!isDark && !isSwamp) continue;
        const d = Math.hypot(x - cx, y - cy);
        if (d <= maxRadius && d < bestDist) {
          bestDist = d;
          best = { x, y };
        }
      }
    }
    return best;
  }

  consumePurifications(): BlightEvent[] {
    const out = this.recentPurifications;
    this.recentPurifications = [];
    return out;
  }

  serialize(): SerializedBlightState {
    const tiles: Array<[number, number, number]> = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const v = this.blight[this.idx(x, y)];
        if (v > 0) tiles.push([x, y, v]);
      }
    }
    return {
      width: this.width,
      height: this.height,
      tiles,
      purifiedTotal: this.purifiedTotal,
    };
  }

  deserialize(data: SerializedBlightState | undefined): void {
    this.blight.fill(0);
    this._blightedCount = 0;
    this.purifiedTotal = data?.purifiedTotal ?? 0;
    if (data?.tiles) {
      for (const [x, y, v] of data.tiles) {
        if (!this.inBounds(x, y)) continue;
        const clamped = Math.max(0, Math.min(255, v));
        this.blight[this.idx(x, y)] = clamped;
        if (clamped >= 128) this._blightedCount++;
      }
    }
    this._version++;
  }
}
