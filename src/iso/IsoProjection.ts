/**
 * S4WN v3 — Pure 2:1 Isometric Projection & Culling Math
 *
 * Zero PixiJS/DOM dependencies; 100% unit-testable in Jest.
 * Coordinates map tile (tx, ty) + elevation to classic Settlers IV 2:1 diamond space.
 */

export const ISO_TILE_W = 64;
export const ISO_TILE_H = 32;
export const ISO_HALF_W = ISO_TILE_W / 2;
export const ISO_HALF_H = ISO_TILE_H / 2;
export const ISO_ELEVATION_PX = 10;

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface TilePoint {
  x: number;
  y: number;
}

export interface VisibleTileBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Convert continuous map tile coordinates (tx, ty) + elevation into isometric world pixels. */
export function tileToIso(tx: number, ty: number, elevation = 0): ScreenPoint {
  return {
    x: (tx - ty) * ISO_HALF_W,
    y: (tx + ty) * ISO_HALF_H - elevation * ISO_ELEVATION_PX,
  };
}

/**
 * Convert isometric world pixels back into continuous tile coordinates (tx, ty).
 * When `getElevation` is provided, performs fixed-point elevation refinement so
 * tapping hills and mountain ridges selects the exact tile under the pointer.
 */
export function isoToTile(
  sx: number,
  sy: number,
  getElevation?: (tx: number, ty: number) => number,
): TilePoint {
  let elev = 0;
  let tx = 0;
  let ty = 0;
  const iterations = getElevation ? 4 : 1;

  for (let i = 0; i < iterations; i++) {
    const adjY = sy + elev * ISO_ELEVATION_PX;
    const u = sx / ISO_HALF_W;
    const v = adjY / ISO_HALF_H;
    tx = (u + v) * 0.5;
    ty = (v - u) * 0.5;
    if (getElevation) {
      elev = getElevation(tx, ty);
    }
  }

  return { x: tx, y: ty };
}

/** Compute painter's-order depth key for Y-sorting buildings, nature, decor, and settlers. */
export function isoDepth(tx: number, ty: number, subLayerBias = 0): number {
  return (tx + ty) * 100 + subLayerBias;
}

/**
 * Compute conservative visible tile bounds for an isometric world viewport rectangle.
 * Includes a margin for tall buildings/trees and elevated terrain.
 */
export function getVisibleTileBounds(
  worldLeft: number,
  worldTop: number,
  worldRight: number,
  worldBottom: number,
  mapWidth: number,
  mapHeight: number,
  margin = 4,
): VisibleTileBounds {
  const corners = [
    isoToTile(worldLeft, worldTop),
    isoToTile(worldRight, worldTop),
    isoToTile(worldLeft, worldBottom),
    isoToTile(worldRight, worldBottom),
  ];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }

  return {
    minX: Math.max(0, Math.floor(minX) - margin),
    maxX: Math.min(mapWidth - 1, Math.ceil(maxX) + margin),
    minY: Math.max(0, Math.floor(minY) - margin),
    maxY: Math.min(mapHeight - 1, Math.ceil(maxY) + margin),
  };
}

/**
 * Convert a screen-space movement vector (dx, dy) into 4 isometric cardinal directions
 * for choosing settler walk-cycle facing (`se` | `sw` | `ne` | `nw`).
 */
export type IsoFacing = 'se' | 'sw' | 'ne' | 'nw';

export function velocityToIsoFacing(dtx: number, dty: number): IsoFacing {
  // In isometric screen space: sx = dtx - dty, sy = dtx + dty
  const sx = dtx - dty;
  const sy = dtx + dty;
  if (sy >= 0) {
    return sx >= 0 ? 'se' : 'sw';
  }
  return sx >= 0 ? 'ne' : 'nw';
}
