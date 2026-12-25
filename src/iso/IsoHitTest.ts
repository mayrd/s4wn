/**
 * S4WN v3 — Pure Visual Isometric Hit-Testing
 *
 * Zero PixiJS/DOM dependencies so object picking stays fast, exact, and unit-testable.
 * Matches the rendered isometric painter's order, sprite silhouettes, and tight
 * small-target touch slop without expanding buildings into open ground.
 */

import {
  BuildingSilhouette,
  computeConstructionVisuals,
  sampleSilhouetteSpan,
} from './BuildingSilhouettes';
import { PORTAL_GATE_LAYOUT } from './IsoPortalGate';

export interface IsoHitUnit {
  id: number;
  worldX: number;
  worldY: number;
  zIndex: number;
  ownerId: number;
  isHostile: boolean;
}

export interface IsoHitBuilding {
  index: number;
  worldX: number;
  worldY: number;
  zIndex: number;
  ownerId: number;
  isHostile: boolean;
  silhouette: BuildingSilhouette;
  constructionProgress: number;
}

export interface IsoHitVein {
  x: number;
  y: number;
  worldX: number;
  worldY: number;
  zIndex: number;
}

export interface IsoHitBorderStone {
  x: number;
  y: number;
  wx: number;
  wy: number;
  ownerId: number;
  worldX: number;
  worldY: number;
  zIndex: number;
}

export interface IsoHitPortalGate {
  x: number;
  y: number;
  worldX: number;
  worldY: number;
  zIndex: number;
}

export interface IsoHitCandidates {
  units: readonly IsoHitUnit[];
  buildings: readonly IsoHitBuilding[];
  veins: readonly IsoHitVein[];
  borderStones?: readonly IsoHitBorderStone[];
  portalGate?: IsoHitPortalGate | null;
}

export type IsoHitTarget =
  | { kind: 'unit'; id: number; ownerId: number; isHostile: boolean; zIndex: number }
  | { kind: 'building'; index: number; ownerId: number; isHostile: boolean; zIndex: number }
  | { kind: 'vein'; x: number; y: number; zIndex: number }
  | { kind: 'border_stone'; x: number; y: number; wx: number; wy: number; ownerId: number; zIndex: number }
  | { kind: 'portal_gate'; x: number; y: number; zIndex: number };

interface HitCandidateEntry {
  target: IsoHitTarget;
  sortZ: number;
  normDist: number;
}

export function isPointInBuildingSilhouette(
  worldPt: { x: number; y: number },
  b: IsoHitBuilding,
  padPx = 2,
): boolean {
  const relX = worldPt.x - b.worldX;
  const relY = worldPt.y - b.worldY;
  const sil = b.silhouette;
  const anchorY = sil.frameH * 0.78;
  const topRelY = sil.contentTop - anchorY;
  const botRelY = sil.contentBottom - anchorY;
  const spanH = Math.max(1, sil.contentBottom - sil.contentTop);

  if (b.constructionProgress >= 1.0) {
    if (relY < topRelY - padPx || relY > botRelY + padPx) {
      return false;
    }
    const heightFrac = (sil.contentBottom - (relY + anchorY)) / spanH;
    const span = sampleSilhouetteSpan(sil, heightFrac);
    return relX >= span.leftX - padPx && relX <= span.rightX + padPx;
  }

  const vis = computeConstructionVisuals(sil, b.constructionProgress);
  const padRx = 34 * vis.groundPadScaleX + padPx;
  const padRy = 17 * vis.groundPadScaleY + padPx;
  if (Math.abs(relX) / padRx + Math.abs(relY) / padRy <= 1.0) {
    return true;
  }

  const activeTopRelY = Math.min(vis.buildLineRelY, vis.baseRelY - 12);
  if (relY >= activeTopRelY - padPx && relY <= vis.baseRelY + padPx) {
    const heightFrac = (sil.contentBottom - (relY + anchorY)) / spanH;
    const span = sampleSilhouetteSpan(sil, heightFrac);
    return relX >= span.leftX - padPx && relX <= span.rightX + padPx;
  }

  return false;
}

export function hitTestIsoWorld(
  worldPt: { x: number; y: number },
  zoom: number,
  candidates: IsoHitCandidates,
): IsoHitTarget | null {
  const safeZoom = Math.max(0.5, zoom);
  const unitPad = Math.max(2.5, Math.min(5.5, 4 / safeZoom));
  const signPad = Math.max(2, Math.min(5, 3.5 / safeZoom));

  const directHits: HitCandidateEntry[] = [];

  for (const u of candidates.units) {
    const rx = 9 + unitPad;
    const ry = 13 + unitPad;
    const dx = worldPt.x - u.worldX;
    const dy = worldPt.y - (u.worldY - 10);
    const nd = (dx / rx) * (dx / rx) + (dy / ry) * (dy / ry);
    if (nd <= 1) {
      // +60 lets visible units beside a building wall win over the building's
      // sprite margin, while units occluded behind the north roof (z <= b.z - 102)
      // stay behind the foreground building.
      directHits.push({
        target: {
          kind: 'unit',
          id: u.id,
          ownerId: u.ownerId,
          isHostile: u.isHostile,
          zIndex: u.zIndex,
        },
        sortZ: u.zIndex + 60,
        normDist: nd,
      });
    }
  }

  for (const b of candidates.buildings) {
    if (isPointInBuildingSilhouette(worldPt, b, 2)) {
      directHits.push({
        target: {
          kind: 'building',
          index: b.index,
          ownerId: b.ownerId,
          isHostile: b.isHostile,
          zIndex: b.zIndex,
        },
        sortZ: b.zIndex,
        normDist: Math.hypot(worldPt.x - b.worldX, worldPt.y - b.worldY) / 100,
      });
    }
  }

  for (const v of candidates.veins) {
    const dx = worldPt.x - v.worldX;
    const dy = worldPt.y - v.worldY;
    if (Math.abs(dx) <= 12 + signPad && dy >= -(25 + signPad) && dy <= 5 + signPad) {
      directHits.push({
        target: {
          kind: 'vein',
          x: v.x,
          y: v.y,
          zIndex: v.zIndex,
        },
        sortZ: v.zIndex + 25,
        normDist: Math.hypot(dx, dy + 10) / 30,
      });
    }
  }

  if (candidates.borderStones) {
    for (const st of candidates.borderStones) {
      const rx = 10 + signPad;
      const ry = 12 + signPad;
      const dx = worldPt.x - st.worldX;
      const dy = worldPt.y - (st.worldY - 6);
      const nd = (dx / rx) * (dx / rx) + (dy / ry) * (dy / ry);
      if (nd <= 1) {
        directHits.push({
          target: {
            kind: 'border_stone',
            x: st.x,
            y: st.y,
            wx: st.wx,
            wy: st.wy,
            ownerId: st.ownerId,
            zIndex: st.zIndex,
          },
          sortZ: st.zIndex + 20,
          normDist: nd,
        });
      }
    }
  }

  if (candidates.portalGate) {
    const g = candidates.portalGate;
    const dx = worldPt.x - g.worldX;
    const dy = worldPt.y - g.worldY;
    const hb = PORTAL_GATE_LAYOUT.hitBounds;
    if (Math.abs(dx) <= hb.halfW && dy >= hb.topY && dy <= hb.bottomY) {
      const centerDy = (hb.topY + hb.bottomY) * 0.5;
      directHits.push({
        target: {
          kind: 'portal_gate',
          x: g.x,
          y: g.y,
          zIndex: g.zIndex,
        },
        sortZ: g.zIndex,
        normDist: Math.hypot(dx, dy - centerDy) / Math.max(1, hb.bottomY - hb.topY),
      });
    }
  }

  if (directHits.length > 0) {
    directHits.sort((a, b) => {
      if (Math.abs(a.sortZ - b.sortZ) > 5) {
        return b.sortZ - a.sortZ;
      }
      return a.normDist - b.normDist;
    });
    return directHits[0].target;
  }

  // Pass 2: tight mobile touch-slop fallback for small targets only (never buildings/portal gate).
  let bestFallback: { target: IsoHitTarget; normDist: number; zIndex: number } | null = null;

  for (const u of candidates.units) {
    const rx = 13 + unitPad;
    const ry = 17 + unitPad;
    const dx = worldPt.x - u.worldX;
    const dy = worldPt.y - (u.worldY - 10);
    const nd = (dx / rx) * (dx / rx) + (dy / ry) * (dy / ry);
    if (nd <= 1) {
      if (
        !bestFallback ||
        nd < bestFallback.normDist ||
        (nd === bestFallback.normDist && u.zIndex > bestFallback.zIndex)
      ) {
        bestFallback = {
          target: {
            kind: 'unit',
            id: u.id,
            ownerId: u.ownerId,
            isHostile: u.isHostile,
            zIndex: u.zIndex,
          },
          normDist: nd,
          zIndex: u.zIndex,
        };
      }
    }
  }

  for (const v of candidates.veins) {
    const dx = worldPt.x - v.worldX;
    const dy = worldPt.y - v.worldY;
    const maxW = 16 + signPad;
    const maxH = 19 + signPad;
    if (Math.abs(dx) <= maxW && dy >= -(29 + signPad) && dy <= 9 + signPad) {
      const nd = (dx / maxW) * (dx / maxW) + ((dy + 10) / maxH) * ((dy + 10) / maxH);
      if (
        !bestFallback ||
        nd < bestFallback.normDist ||
        (nd === bestFallback.normDist && v.zIndex > bestFallback.zIndex)
      ) {
        bestFallback = {
          target: {
            kind: 'vein',
            x: v.x,
            y: v.y,
            zIndex: v.zIndex,
          },
          normDist: nd,
          zIndex: v.zIndex,
        };
      }
    }
  }

  if (candidates.borderStones) {
    for (const st of candidates.borderStones) {
      const rx = 15 + signPad;
      const ry = 16 + signPad;
      const dx = worldPt.x - st.worldX;
      const dy = worldPt.y - (st.worldY - 6);
      const nd = (dx / rx) * (dx / rx) + (dy / ry) * (dy / ry);
      if (nd <= 1) {
        if (
          !bestFallback ||
          nd < bestFallback.normDist ||
          (nd === bestFallback.normDist && st.zIndex > bestFallback.zIndex)
        ) {
          bestFallback = {
            target: {
              kind: 'border_stone',
              x: st.x,
              y: st.y,
              wx: st.wx,
              wy: st.wy,
              ownerId: st.ownerId,
              zIndex: st.zIndex,
            },
            normDist: nd,
            zIndex: st.zIndex,
          };
        }
      }
    }
  }

  return bestFallback?.target ?? null;
}
