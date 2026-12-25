/**
 * S4WN v3 — Pure Rounded Fog-of-War & Visibility Circle Math
 *
 * Zero PixiJS / DOM dependencies so vision radii, 2:1 elliptical projection,
 * and smoothed explored-field generation stay 100% unit-testable in Jest.
 */

import { BuildingType } from '../economy/types';
import { SCOUT_VISION_RADIUS } from '../game/HQSpecialists';
import { UnitKind } from '../game/types';
import { ISO_HALF_H, ISO_HALF_W, tileToIso } from './IsoProjection';

/** Isometric ellipse X-radius per tile for a true Euclidean circle in tile space. */
export const ISO_CIRCLE_RX_PER_TILE = ISO_HALF_W * Math.SQRT2;
/** Isometric ellipse Y-radius per tile (exact 2:1 ratio with RX). */
export const ISO_CIRCLE_RY_PER_TILE = ISO_HALF_H * Math.SQRT2;

export interface FogVisionCircle {
  x: number;
  y: number;
  radius: number;
}

export interface FogMapLike {
  width: number;
  height: number;
  get(x: number, y: number): { territory: number } | undefined;
  isExplored(x: number, y: number): boolean;
}

export interface FogBuildingLike {
  kind: BuildingType;
  ownerId: number;
  x: number;
  y: number;
  hp: number;
  constructionProgress: number;
}

export interface FogUnitLike {
  id: number;
  ownerId: number;
  kind?: UnitKind;
  x: number;
  y: number;
  isAlive(): boolean;
  isGarrisoned(): boolean;
  isInsideBuilding?: boolean;
}

export interface FogLoopLike {
  map: FogMapLike;
  economy: {
    getCompleteBuildings(): FogBuildingLike[];
  };
  unitManager: {
    getAliveUnits(): FogUnitLike[];
  };
  diplomacy: {
    areAllies(a: number, b: number): boolean;
  };
}

export interface SmoothedExploredField {
  width: number;
  height: number;
  data: Float32Array;
}

export interface ProjectedVisionCircle {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

function smooth01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function blurSeparable(src: Float32Array, dst: Float32Array, w: number, h: number): void {
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? src[row + x - 1] : 0;
      const c = src[row + x];
      const r = x + 1 < w ? src[row + x + 1] : 0;
      tmp[row + x] = 0.25 * l + 0.5 * c + 0.25 * r;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = y > 0 ? tmp[(y - 1) * w + x] : 0;
      const c = tmp[y * w + x];
      const d = y + 1 < h ? tmp[(y + 1) * w + x] : 0;
      dst[y * w + x] = 0.25 * u + 0.5 * c + 0.25 * d;
    }
  }
}

/**
 * Gather smooth live vision circles for all allied buildings and alive units.
 * Unit circles track 60 FPS interpolated `renderX/renderY` positions when provided
 * so the soft visibility rim glides smoothly across the map instead of stepping per tick.
 */
export function collectLiveVisionCircles(
  loop: FogLoopLike,
  localPlayerId: number,
  unitRenderPositions?: ReadonlyMap<number, { renderX: number; renderY: number }>,
): FogVisionCircle[] {
  const circles: FogVisionCircle[] = [];

  for (const b of loop.economy.getCompleteBuildings()) {
    if (b.hp <= 0) continue;
    if (b.ownerId !== localPlayerId && !loop.diplomacy.areAllies(localPlayerId, b.ownerId)) continue;
    const radius =
      b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress
        ? 16.2
        : b.kind === BuildingType.GuardTower
          ? 14.5
          : 9.5;
    circles.push({ x: b.x, y: b.y, radius });
  }

  for (const u of loop.unitManager.getAliveUnits()) {
    if (!u.isAlive() || u.isGarrisoned() || u.isInsideBuilding) continue;
    if (u.ownerId !== localPlayerId && !loop.diplomacy.areAllies(localPlayerId, u.ownerId)) continue;
    const tracked = unitRenderPositions?.get(u.id);
    const x = tracked ? tracked.renderX : u.x;
    const y = tracked ? tracked.renderY : u.y;
    const radius = u.kind === UnitKind.Scout ? SCOUT_VISION_RADIUS + 0.4 : 7.4;
    circles.push({ x, y, radius });
  }

  // Coarse stride-3 fallback keeps Pioneer-claimed territory edges visible without creating boxy corners.
  const map = loop.map;
  for (let ty = 0; ty < map.height; ty += 3) {
    for (let tx = 0; tx < map.width; tx += 3) {
      const tile = map.get(tx, ty);
      if (!tile || tile.territory <= 0) continue;
      if (tile.territory !== localPlayerId && !loop.diplomacy.areAllies(localPlayerId, tile.territory)) {
        continue;
      }
      let covered = false;
      for (let i = 0; i < circles.length; i++) {
        const c = circles[i];
        const dx = tx - c.x;
        const dy = ty - c.y;
        const safeR = c.radius * 0.93;
        if (dx * dx + dy * dy <= safeR * safeR) {
          covered = true;
          break;
        }
      }
      if (!covered) {
        circles.push({ x: tx, y: ty, radius: 4.5 });
      }
    }
  }

  return circles;
}

/**
 * Upsample the boolean explored tile grid to `(w*2) × (h*2)`, apply 3 separable blur
 * passes, and apply smoothstep shaping so unexplored map edges curve smoothly with
 * soft fade-out instead of jagged isometric diamond staircases.
 */
export function buildSmoothedExploredField(map: FogMapLike): SmoothedExploredField {
  const fw = Math.max(1, map.width * 2);
  const fh = Math.max(1, map.height * 2);
  const raw = new Float32Array(fw * fh);
  const buf = new Float32Array(fw * fh);
  const out = new Float32Array(fw * fh);

  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (!map.isExplored(tx, ty)) continue;
      const mx = tx * 2;
      const my = ty * 2;
      raw[my * fw + mx] = 1;
      raw[my * fw + mx + 1] = 1;
      raw[(my + 1) * fw + mx] = 1;
      raw[(my + 1) * fw + mx + 1] = 1;
    }
  }

  blurSeparable(raw, buf, fw, fh);
  blurSeparable(buf, raw, fw, fh);
  blurSeparable(raw, out, fw, fh);

  for (let i = 0; i < out.length; i++) {
    out[i] = smooth01(0.08, 0.68, out[i]);
  }

  return { width: fw, height: fh, data: out };
}

/** Project a circular world-tile vision disc into offscreen fog canvas ellipse coordinates. */
export function projectVisionCircleToCanvas(
  circle: FogVisionCircle,
  elevation: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  screenW: number,
  screenH: number,
  canvasScaleX: number,
  canvasScaleY: number,
): ProjectedVisionCircle {
  const worldPos = tileToIso(circle.x, circle.y, elevation);
  const sx = screenW * 0.5 + (worldPos.x - cameraX) * zoom;
  const sy = screenH * 0.5 + (worldPos.y - cameraY) * zoom;
  return {
    cx: sx * canvasScaleX,
    cy: sy * canvasScaleY,
    rx: circle.radius * ISO_CIRCLE_RX_PER_TILE * zoom * canvasScaleX,
    ry: circle.radius * ISO_CIRCLE_RY_PER_TILE * zoom * canvasScaleY,
  };
}
