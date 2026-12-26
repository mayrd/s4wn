/**
 * S4WN v3 — Pure 4-Vertex Sub-Tile Rounded Terrain Shape Math
 *
 * Computes 2x2 vertex-averaged corner occupancies (`0..4`) across tile corners
 * so bilinear SDF interpolation produces smooth, zero-scallop rounded lakes,
 * deep-water basins, 1-tile ponds, and soft biome patches across tile seams.
 *
 * Zero PixiJS/DOM dependencies; 100% unit-testable in Jest.
 */

import { Terrain } from '../game/types';

export type RoundedBiomePrefix = 'desert' | 'swamp' | 'snow';

export interface VertexShapeSpec {
  /** Member tile count (0..4) in the 2x2 quad sharing the NW vertex (-0.5, -0.5). */
  nw: number;
  /** Member tile count (0..4) in the 2x2 quad sharing the NE vertex (+0.5, -0.5). */
  ne: number;
  /** Member tile count (0..4) in the 2x2 quad sharing the SE vertex (+0.5, +0.5). */
  se: number;
  /** Member tile count (0..4) in the 2x2 quad sharing the SW vertex (-0.5, +0.5). */
  sw: number;
  /** True when the tile itself is a member yet every corner count is <= 1 (1-tile pond/patch). */
  isolated: boolean;
  /** Stable cache key uniquely identifying this corner configuration. */
  key: string;
}

export interface WaterVertexInfo {
  water: VertexShapeSpec;
  deep: VertexShapeSpec;
  /** Underlying land terrain drawn beneath transparent portions of coastal water tiles. */
  underlayTerrain: Terrain;
}

function isWaterOrOob(t: Terrain | undefined): boolean {
  return t === undefined || t === Terrain.Water || t === Terrain.DeepWater;
}

function countQuad(
  isMember: (x: number, y: number) => boolean,
  x0: number,
  y0: number,
): number {
  return (
    (isMember(x0, y0) ? 1 : 0) +
    (isMember(x0 + 1, y0) ? 1 : 0) +
    (isMember(x0, y0 + 1) ? 1 : 0) +
    (isMember(x0 + 1, y0 + 1) ? 1 : 0)
  );
}

/**
 * Compute 2x2 vertex-averaged corner counts (`0..4`) around tile `(tx, ty)`.
 */
export function computeVertexShape(
  isMember: (x: number, y: number) => boolean,
  tx: number,
  ty: number,
): VertexShapeSpec {
  const nw = countQuad(isMember, tx - 1, ty - 1);
  const ne = countQuad(isMember, tx, ty - 1);
  const se = countQuad(isMember, tx, ty);
  const sw = countQuad(isMember, tx - 1, ty);
  const isolated = isMember(tx, ty) && Math.max(nw, ne, se, sw) <= 1;
  const key = `${nw}${ne}${se}${sw}${isolated ? 'i' : ''}`;
  return { nw, ne, se, sw, isolated, key };
}

export function isFullInteriorShape(s: VertexShapeSpec): boolean {
  return s.nw === 4 && s.ne === 4 && s.se === 4 && s.sw === 4;
}

export function needsRoundedWaterOverlay(s: VertexShapeSpec): boolean {
  return s.isolated || (Math.max(s.nw, s.ne, s.se, s.sw) >= 2 && !isFullInteriorShape(s));
}

export function needsRoundedDeepOverlay(s: VertexShapeSpec): boolean {
  return Math.max(s.nw, s.ne, s.se, s.sw) >= 1 && !isFullInteriorShape(s);
}

export function needsRoundedBiomeOverlay(s: VertexShapeSpec): boolean {
  return s.isolated || (Math.max(s.nw, s.ne, s.se, s.sw) >= 2 && !isFullInteriorShape(s));
}

/**
 * Evaluate the continuous sub-tile signed distance field (`sd > 0` inside, `sd < 0` outside)
 * with subtle edge-safe organic wobble that vanishes identically along `|u|=0.5` and `|v|=0.5`.
 */
export function evaluateVertexShapeSdf(
  u: number,
  v: number,
  nw: number,
  ne: number,
  se: number,
  sw: number,
  isolated: boolean,
  wobbleAmp = 0.018,
): number {
  let baseSd: number;
  if (isolated) {
    baseSd = 0.30 - Math.hypot(u, v);
  } else {
    const fu = Math.max(0, Math.min(1, u + 0.5));
    const fv = Math.max(0, Math.min(1, v + 0.5));
    const val =
      ((1 - fu) * (1 - fv) * nw +
        fu * (1 - fv) * ne +
        (1 - fu) * fv * sw +
        fu * fv * se) *
      0.25;
    baseSd = val - 0.50;
  }

  const au = Math.abs(u) * 2;
  const av = Math.abs(v) * 2;
  const interior = Math.max(0, 1 - au * au * au * au) * Math.max(0, 1 - av * av * av * av);
  const wobble =
    (Math.sin(u * 10.5 + v * 7.8) * 0.6 + Math.cos(u * 15.2 - v * 12.6) * 0.4) *
    wobbleAmp *
    interior;
  return baseSd + wobble;
}

function pickUnderlayTerrain(
  getTerrain: (x: number, y: number) => Terrain | undefined,
  tx: number,
  ty: number,
): Terrain {
  const cardinals: Array<Terrain | undefined> = [
    getTerrain(tx, ty - 1),
    getTerrain(tx + 1, ty),
    getTerrain(tx, ty + 1),
    getTerrain(tx - 1, ty),
  ];
  let fallback: Terrain | null = null;
  for (const nt of cardinals) {
    if (nt === undefined || isWaterOrOob(nt)) continue;
    if (nt === Terrain.Grass || nt === Terrain.Forest || nt === Terrain.Mountain) {
      return Terrain.Grass;
    }
    if (fallback === null) {
      fallback = nt;
    }
  }
  return fallback ?? Terrain.Grass;
}

/**
 * Resolve 4-vertex water & deep-water corner counts plus coastal underlay terrain.
 * Out-of-bounds neighbors (`undefined`) are treated as water so ocean edges stay continuous.
 */
export function resolveWaterVertexInfo(
  getTerrain: (x: number, y: number) => Terrain | undefined,
  tx: number,
  ty: number,
): WaterVertexInfo {
  const isWaterMember = (x: number, y: number) => isWaterOrOob(getTerrain(x, y));
  const isDeepMember = (x: number, y: number) => {
    const nt = getTerrain(x, y);
    return nt === undefined || nt === Terrain.DeepWater;
  };
  const water = computeVertexShape(isWaterMember, tx, ty);
  const deep = computeVertexShape(isDeepMember, tx, ty);
  const underlayTerrain = needsRoundedWaterOverlay(water)
    ? pickUnderlayTerrain(getTerrain, tx, ty)
    : Terrain.Grass;
  return { water, deep, underlayTerrain };
}

export function biomeTerrainForPrefix(prefix: RoundedBiomePrefix): Terrain {
  switch (prefix) {
    case 'desert': return Terrain.Desert;
    case 'swamp': return Terrain.Swamp;
    case 'snow': return Terrain.Snow;
  }
}

export function biomePrefixForTerrain(terrain: Terrain): RoundedBiomePrefix | null {
  switch (terrain) {
    case Terrain.Desert: return 'desert';
    case Terrain.Swamp: return 'swamp';
    case Terrain.Snow: return 'snow';
    default: return null;
  }
}

/**
 * Resolve 4-vertex corner counts for flat Desert, Swamp, or flat Snow tiles.
 * Out-of-bounds neighbors match the biome only when `(tx, ty)` itself belongs to it.
 */
export function resolveFlatBiomeVertexInfo(
  getTerrain: (x: number, y: number) => Terrain | undefined,
  tx: number,
  ty: number,
  prefix: RoundedBiomePrefix,
): VertexShapeSpec {
  const target = biomeTerrainForPrefix(prefix);
  const centerIsBiome = getTerrain(tx, ty) === target;
  const isBiomeMember = (x: number, y: number) => {
    const nt = getTerrain(x, y);
    return nt === undefined ? centerIsBiome : nt === target;
  };
  return computeVertexShape(isBiomeMember, tx, ty);
}
