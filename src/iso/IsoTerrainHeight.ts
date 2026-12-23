/**
 * S4WN v3 — Pure Continuous Sloped & 50% Diagonal Isometric Terrain Heightfield
 *
 * Strictly free of PixiJS/DOM dependencies so vertex smoothing, slope masks,
 * continuous triangle interpolation, and sprite key selection stay 100%
 * unit-testable in Node/Jest and match `scripts/iso_sprites/build_painted_atlases.py`.
 */

import { Terrain } from '../game/types';

export const FLAT_TERRAIN_ANCHOR_Y = 36 / 96;
export const SLOPE_TERRAIN_ANCHOR_Y = 60 / 104;

/** Must match SPLIT_LR_MASKS in scripts/iso_sprites/build_painted_atlases.py identically. */
const SPLIT_LR_MASKS = new Set<number>([0, 1, 3, 4, 10, 11, 12, 14]);
const STRAIGHT_FLANK_MASKS = new Set<number>([3, 6, 9, 12]);

export interface TerrainTileLike {
  terrain: Terrain;
  elevation: number;
}

export interface TerrainMapLike {
  width: number;
  height: number;
  get(x: number, y: number): TerrainTileLike | undefined;
}

export interface TileSlopeInfo {
  baseElev: number;
  centerElev: number;
  slopeMask: number;
  rockCorners: number;
  snowCorners: number;
  isSloped: boolean;
}

export const FLAT_ZERO_SLOPE_INFO: TileSlopeInfo = {
  baseElev: 0,
  centerElev: 0,
  slopeMask: 0,
  rockCorners: 0,
  snowCorners: 0,
  isSloped: false,
};

function isWaterTerrain(t: Terrain): boolean {
  return t === Terrain.Water || t === Terrain.DeepWater;
}

function isRockTerrain(t: Terrain): boolean {
  return t === Terrain.Mountain || t === Terrain.Snow;
}

function terrainCode(t: Terrain): number {
  switch (t) {
    case Terrain.Grass: return 1;
    case Terrain.Forest: return 2;
    case Terrain.Mountain: return 3;
    case Terrain.Water: return 4;
    case Terrain.DeepWater: return 5;
    case Terrain.Desert: return 6;
    case Terrain.Snow: return 7;
    case Terrain.Swamp: return 8;
    default: return 0;
  }
}

function computeMapChecksum(map: TerrainMapLike): number {
  let h = (Math.imul(map.width, 73856093) ^ Math.imul(map.height, 19349663)) >>> 0;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.get(x, y);
      if (!tile) continue;
      const code = terrainCode(tile.terrain);
      const qElev = (Math.round(tile.elevation * 16) + 128) & 0xff;
      h = Math.imul(h ^ ((code << 8) | qElev), 16777619) >>> 0;
    }
  }
  return h;
}

/**
 * Smooth 8-neighbor-relaxed isometric vertex heightfield derived from tile data
 * without mutating simulation `tile.elevation` or mine/save rules.
 */
export class IsoTerrainHeightfield {
  public readonly width: number;
  public readonly height: number;
  public readonly vw: number;
  public readonly vh: number;
  public readonly vertexHeight: Uint8Array;
  public readonly vertexRock: Uint8Array;
  private readonly isWaterTile: Uint8Array;

  constructor(map: TerrainMapLike) {
    this.width = map.width;
    this.height = map.height;
    this.vw = map.width + 1;
    this.vh = map.height + 1;
    this.vertexHeight = new Uint8Array(this.vw * this.vh);
    this.vertexRock = new Uint8Array(this.vw * this.vh);
    this.isWaterTile = new Uint8Array(this.width * this.height);

    for (let ty = 0; ty < this.height; ty++) {
      for (let tx = 0; tx < this.width; tx++) {
        const tile = map.get(tx, ty);
        if (tile && isWaterTerrain(tile.terrain)) {
          this.isWaterTile[ty * this.width + tx] = 1;
        }
      }
    }

    // Step 1: Seed vertex heights & rock/snow flags from the 4 surrounding tiles
    for (let vy = 0; vy < this.vh; vy++) {
      for (let vx = 0; vx < this.vw; vx++) {
        let touchesWater = false;
        let mtnCount = 0;
        let snowCount = 0;
        let hillCount = 0;
        let maxElev = 0;

        for (let dy = -1; dy <= 0; dy++) {
          for (let dx = -1; dx <= 0; dx++) {
            const tx = vx + dx;
            const ty = vy + dy;
            if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) continue;
            const tile = map.get(tx, ty);
            if (!tile) continue;
            if (isWaterTerrain(tile.terrain)) {
              touchesWater = true;
            } else if (isRockTerrain(tile.terrain)) {
              mtnCount++;
              if (tile.terrain === Terrain.Snow) snowCount++;
              if (tile.elevation > maxElev) maxElev = tile.elevation;
            } else if (tile.elevation > 0) {
              hillCount++;
              if (tile.elevation > maxElev) maxElev = tile.elevation;
            }
          }
        }

        const idx = vy * this.vw + vx;
        if (touchesWater) {
          this.vertexHeight[idx] = 0;
          this.vertexRock[idx] = 0;
        } else if (mtnCount >= 3) {
          this.vertexRock[idx] = snowCount >= 2 ? 2 : 1;
          this.vertexHeight[idx] = Math.max(1, Math.min(4, Math.round(maxElev)));
        } else if (hillCount >= 3) {
          this.vertexRock[idx] = 0;
          this.vertexHeight[idx] = Math.max(1, Math.min(3, Math.round(maxElev)));
        } else {
          this.vertexHeight[idx] = 0;
          this.vertexRock[idx] = 0;
        }
      }
    }

    // Step 2: 8-neighbor Chebyshev relaxation (guarantees |Δh| <= 1 across every tile)
    for (let pass = 0; pass < 5; pass++) {
      let changed = false;
      for (let vy = 0; vy < this.vh; vy++) {
        for (let vx = 0; vx < this.vw; vx++) {
          const idx = vy * this.vw + vx;
          let lim = this.vertexHeight[idx];
          if (lim === 0) continue;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = vy + dy;
            if (ny < 0 || ny >= this.vh) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = vx + dx;
              if (nx < 0 || nx >= this.vw) continue;
              const nh = this.vertexHeight[ny * this.vw + nx] + 1;
              if (nh < lim) lim = nh;
            }
          }
          if (lim < this.vertexHeight[idx]) {
            this.vertexHeight[idx] = lim;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
  }

  getVertexHeight(vx: number, vy: number): number {
    const cx = Math.max(0, Math.min(this.vw - 1, vx));
    const cy = Math.max(0, Math.min(this.vh - 1, vy));
    return this.vertexHeight[cy * this.vw + cx];
  }

  getVertexRock(vx: number, vy: number): number {
    const cx = Math.max(0, Math.min(this.vw - 1, vx));
    const cy = Math.max(0, Math.min(this.vh - 1, vy));
    return this.vertexRock[cy * this.vw + cx];
  }

  /** Compute slope mask, base/center elevations, and corner rock/snow counts for tile (tx, ty). */
  getTileInfo(tx: number, ty: number): TileSlopeInfo {
    if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) {
      return FLAT_ZERO_SLOPE_INFO;
    }
    if (this.isWaterTile[ty * this.width + tx] === 1) {
      return FLAT_ZERO_SLOPE_INFO;
    }

    const hT = this.vertexHeight[ty * this.vw + tx];
    const hR = this.vertexHeight[ty * this.vw + (tx + 1)];
    const hB = this.vertexHeight[(ty + 1) * this.vw + (tx + 1)];
    const hL = this.vertexHeight[(ty + 1) * this.vw + tx];

    const baseElev = Math.min(hT, hR, hB, hL);
    const slopeMask =
      (hT > baseElev ? 1 : 0) |
      (hR > baseElev ? 2 : 0) |
      (hB > baseElev ? 4 : 0) |
      (hL > baseElev ? 8 : 0);

    const rT = this.vertexRock[ty * this.vw + tx];
    const rR = this.vertexRock[ty * this.vw + (tx + 1)];
    const rB = this.vertexRock[(ty + 1) * this.vw + (tx + 1)];
    const rL = this.vertexRock[(ty + 1) * this.vw + tx];

    const rockCorners =
      (rT > 0 ? 1 : 0) +
      (rR > 0 ? 1 : 0) +
      (rB > 0 ? 1 : 0) +
      (rL > 0 ? 1 : 0);
    const snowCorners =
      (rT === 2 ? 1 : 0) +
      (rR === 2 ? 1 : 0) +
      (rB === 2 ? 1 : 0) +
      (rL === 2 ? 1 : 0);

    const centerElev = SPLIT_LR_MASKS.has(slopeMask)
      ? 0.5 * (hL + hR)
      : 0.5 * (hT + hB);

    return {
      baseElev,
      centerElev,
      slopeMask,
      rockCorners,
      snowCorners,
      isSloped: slopeMask !== 0,
    };
  }

  /** Visual elevation at integer tile center (tx, ty); 0 on water tiles. */
  getTileElevation(tx: number, ty: number): number {
    return this.getTileInfo(tx, ty).centerElev;
  }

  /** Continuous exact 2-triangle elevation matching the rendered isometric slope sprites. */
  getElevationAt(wx: number, wy: number): number {
    const clampedX = Math.max(-0.5, Math.min(this.width - 0.5001, wx));
    const clampedY = Math.max(-0.5, Math.min(this.height - 0.5001, wy));
    const tx = Math.max(0, Math.min(this.width - 1, Math.floor(clampedX + 0.5)));
    const ty = Math.max(0, Math.min(this.height - 1, Math.floor(clampedY + 0.5)));

    const hT = this.vertexHeight[ty * this.vw + tx];
    const hR = this.vertexHeight[ty * this.vw + (tx + 1)];
    const hB = this.vertexHeight[(ty + 1) * this.vw + (tx + 1)];
    const hL = this.vertexHeight[(ty + 1) * this.vw + tx];

    const baseElev = Math.min(hT, hR, hB, hL);
    const slopeMask =
      (hT > baseElev ? 1 : 0) |
      (hR > baseElev ? 2 : 0) |
      (hB > baseElev ? 4 : 0) |
      (hL > baseElev ? 8 : 0);

    if (slopeMask === 0) {
      return baseElev;
    }

    const s = Math.max(0, Math.min(1, clampedX - tx + 0.5));
    const t = Math.max(0, Math.min(1, clampedY - ty + 0.5));

    if (SPLIT_LR_MASKS.has(slopeMask)) {
      if (s + t <= 1) {
        return hT + (hR - hT) * s + (hL - hT) * t;
      }
      return hB + (hL - hB) * (1 - s) + (hR - hB) * (1 - t);
    }

    if (s >= t) {
      return hT + (hR - hT) * s + (hB - hR) * t;
    }
    return hT + (hB - hL) * s + (hL - hT) * t;
  }
}

interface CachedHeightfield {
  checksum: number;
  field: IsoTerrainHeightfield;
}

const heightfieldCache = new WeakMap<object, CachedHeightfield>();

/** Return a cached, mutation-aware heightfield for `map`. */
export function getTerrainHeightfield(map: TerrainMapLike): IsoTerrainHeightfield {
  const checksum = computeMapChecksum(map);
  const existing = heightfieldCache.get(map);
  if (existing && existing.checksum === checksum) {
    return existing.field;
  }
  const field = new IsoTerrainHeightfield(map);
  heightfieldCache.set(map, { checksum, field });
  return field;
}

function flatTerrainKey(terrain: Terrain, tx: number, ty: number, waterFrame: number): string {
  const m = (n: number, k: number) => ((n % k) + k) % k;
  const wf = waterFrame % 6;
  switch (terrain) {
    case Terrain.Water:
      return `water_${wf}`;
    case Terrain.DeepWater:
      return `deep_water_${wf}`;
    case Terrain.Forest:
      return `forest_${m(ty, 3) * 3 + m(tx, 3)}`;
    case Terrain.Mountain:
      return `mountain_${m(ty, 3) * 3 + m(tx, 3)}`;
    case Terrain.Desert:
      return `desert_${m(ty, 2) * 2 + m(tx, 2)}`;
    case Terrain.Snow:
      return `snow_${m(ty, 2) * 2 + m(tx, 2)}`;
    case Terrain.Swamp:
      return `swamp_${m(ty, 2) * 2 + m(tx, 2)}`;
    default:
      return `grass_${m(ty, 4) * 4 + m(tx, 4)}`;
  }
}

/** Resolve the terrain_atlas frame key for flat, 50% diagonal foothill, and sloped tiles. */
export function resolveTerrainSpriteKey(
  terrain: Terrain,
  tx: number,
  ty: number,
  waterFrame: number,
  info: TileSlopeInfo,
): string {
  if (info.slopeMask === 0) {
    return flatTerrainKey(terrain, tx, ty, waterFrame);
  }

  const useAlt = STRAIGHT_FLANK_MASKS.has(info.slopeMask) && ((tx + ty) & 1) === 1;
  const suffix = useAlt ? '_b' : '';

  if (info.baseElev >= 1 && info.rockCorners === 4) {
    if (terrain === Terrain.Snow || info.snowCorners >= 3) {
      return `snow_slope_${info.slopeMask}`;
    }
    return `mtn_slope_${info.slopeMask}${suffix}`;
  }

  if (info.rockCorners > 0) {
    if (terrain === Terrain.Forest) {
      return `foothill_forest_${info.slopeMask}`;
    }
    return `foothill_grass_${info.slopeMask}${suffix}`;
  }

  return `grass_slope_${info.slopeMask}`;
}
