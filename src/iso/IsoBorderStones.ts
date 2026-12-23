/**
 * S4WN v3 — Pure Isometric Territory Border Stone (Grenzstein) Placement
 *
 * Strictly free of PixiJS/DOM dependencies so perimeter geometry, acute-corner
 * collapsing, rival-border separation, Marching Squares rounding, and deterministic
 * sprite variety stay 100% unit-testable in Node/Jest.
 */

import { Terrain } from '../game/types';
import { tileToIso } from './IsoProjection';

export interface BorderStonePlacement {
  /** World tile coordinate (fractional, tucked slightly inside the owned tile). */
  wx: number;
  wy: number;
  /** Deterministic hand-painted stone shape variant (0..2). */
  variant: 0 | 1 | 2;
  /** Always false so 2:1 isometric perspective and NW sunlight stay consistent across borders. */
  flipX: boolean;
  /** World scale factor (compact waist-high medieval Grenzstein). */
  scale: number;
  /** Subtle deterministic screen-space jitter in logical px. */
  jitterX: number;
  jitterY: number;
}

export interface TerritoryTileLike {
  territory: number;
  terrain: Terrain;
}

export interface TerritoryGridLike {
  width: number;
  height: number;
  get(x: number, y: number): TerritoryTileLike | undefined;
}

export interface BorderContourPoint {
  wx: number;
  wy: number;
}

export interface BorderContour {
  ownerId: number;
  closed: boolean;
  points: BorderContourPoint[];
}

export interface RoundedBorderStone extends BorderStonePlacement {
  ownerId: number;
}

export interface RoundedTerritoryBorders {
  contours: BorderContour[];
  stones: RoundedBorderStone[];
}

export const BORDER_STONE_VARIANTS = 3;
export const BORDER_STONE_PLAYERS = 4;
/** Inward offset from smoothed iso-0.5 border contour so touching rival borders stay separated. */
export const ROUNDED_BORDER_INSET = 0.26;
/** Target spacing between neighboring Grenzsteine along the rounded isometric contour in logical px. */
export const ROUNDED_BORDER_STONE_STEP_ISO_PX = 28;

/** Inward edge offset from tile center (0.5 = tile boundary; 0.33 leaves clean rival separation). */
const EDGE_INSET = 0.33;
/** Inward corner offset for acute East/West merged diamond tips. */
const CORNER_INSET = 0.30;

function stoneHash(tx: number, ty: number, slot: number): number {
  let h = (Math.imul(tx, 374761393) + Math.imul(ty, 668265263) + Math.imul(slot, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function makePlacement(tx: number, ty: number, offX: number, offY: number, slot: number): BorderStonePlacement {
  const h = stoneHash(tx, ty, slot);
  const variant = (h % BORDER_STONE_VARIANTS) as 0 | 1 | 2;
  const flipX = false;
  const scaleT = ((h >>> 5) & 31) / 31; // 0..1
  const jxT = (((h >>> 10) & 31) / 31) * 2 - 1; // -1..+1
  const jyT = (((h >>> 15) & 31) / 31) * 2 - 1; // -1..+1
  return {
    wx: tx + offX,
    wy: ty + offY,
    variant,
    flipX,
    scale: 0.78 + scaleT * 0.11, // 0.78..0.89 -> ~13-16 logical px tall
    jitterX: jxT * 1.15,
    jitterY: jyT * 0.75,
  };
}

/**
 * Compute natural, evenly spaced Settlers-IV-style Grenzstein placements for an owned tile.
 *
 * - Merges acute East (`hasN && hasE`) and West (`hasS && hasW`) isometric tips into a single
 *   corner stone so vertical perimeter edges never double-stack.
 * - Keeps obtuse North (`hasN && hasW`) and South (`hasS && hasE`) caps as two cleanly spaced
 *   edge stones (~21-43 px apart) so horizontal borders stay continuous without gaps.
 * - Pulls stones slightly inward (`EDGE_INSET = 0.33`) so neighboring rival territories display
 *   distinct parallel rows of differently colored Grenzsteine facing each other.
 */
export function computeTileBorderStones(
  tx: number,
  ty: number,
  hasN: boolean,
  hasE: boolean,
  hasS: boolean,
  hasW: boolean,
): BorderStonePlacement[] {
  if (!hasN && !hasE && !hasS && !hasW) return [];

  const out: BorderStonePlacement[] = [];
  const mergeEastTip = hasN && hasE;
  const mergeWestTip = hasS && hasW;

  if (mergeEastTip) {
    out.push(makePlacement(tx, ty, CORNER_INSET, -CORNER_INSET, 1));
  } else {
    if (hasN) out.push(makePlacement(tx, ty, 0, -EDGE_INSET, 2));
    if (hasE) out.push(makePlacement(tx, ty, EDGE_INSET, 0, 3));
  }

  if (mergeWestTip) {
    out.push(makePlacement(tx, ty, -CORNER_INSET, CORNER_INSET, 4));
  } else {
    if (hasS) out.push(makePlacement(tx, ty, 0, EDGE_INSET, 5));
    if (hasW) out.push(makePlacement(tx, ty, -EDGE_INSET, 0, 6));
  }

  return out;
}

/** Resolve the nature_atlas frame key for a player's painted border stone variant. */
export function borderStoneSpriteKey(ownerId: number, variant: number): string {
  const pid = (((Math.max(1, Math.floor(ownerId)) - 1) % BORDER_STONE_PLAYERS) + BORDER_STONE_PLAYERS) % BORDER_STONE_PLAYERS + 1;
  const v = ((Math.floor(variant) % BORDER_STONE_VARIANTS) + BORDER_STONE_VARIANTS) % BORDER_STONE_VARIANTS;
  return `border_stone_p${pid}_${v}`;
}

function isWaterTerrain(terrain: Terrain | undefined): boolean {
  return terrain === Terrain.Water || terrain === Terrain.DeepWater;
}

interface Pt {
  x: number;
  y: number;
}

interface Seg {
  a: Pt;
  b: Pt;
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

function interpEdge(va: number, vb: number, iso: number): number {
  const denom = vb - va;
  if (Math.abs(denom) < 1e-6) return 0.5;
  const t = (iso - va) / denom;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function ptKey(p: Pt): string {
  return `${Math.round(p.x * 1024)},${Math.round(p.y * 1024)}`;
}

function stitchSegments(segments: Seg[]): Array<{ points: Pt[]; closed: boolean }> {
  if (segments.length === 0) return [];
  const used = new Uint8Array(segments.length);
  const outgoing = new Map<string, number[]>();

  for (let i = 0; i < segments.length; i++) {
    const k = ptKey(segments[i].a);
    let list = outgoing.get(k);
    if (!list) {
      list = [];
      outgoing.set(k, list);
    }
    list.push(i);
  }

  const polylines: Array<{ points: Pt[]; closed: boolean }> = [];
  for (let startIdx = 0; startIdx < segments.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const pts: Pt[] = [segments[startIdx].a, segments[startIdx].b];
    const startKey = ptKey(segments[startIdx].a);
    let curKey = ptKey(segments[startIdx].b);
    let closed = false;

    while (curKey !== startKey) {
      const nextList = outgoing.get(curKey);
      if (!nextList) break;
      let picked = -1;
      for (const cand of nextList) {
        if (!used[cand]) {
          picked = cand;
          break;
        }
      }
      if (picked < 0) break;
      used[picked] = 1;
      const nb = segments[picked].b;
      curKey = ptKey(nb);
      if (curKey === startKey) {
        closed = true;
        break;
      }
      pts.push(nb);
    }

    if (curKey === startKey && pts.length >= 3) {
      closed = true;
      if (ptKey(pts[pts.length - 1]) === startKey) pts.pop();
    }
    if (pts.length >= 2) {
      polylines.push({ points: pts, closed });
    }
  }
  return polylines;
}

function chaikinSmooth(points: Pt[], closed: boolean, passes: number): Pt[] {
  let cur = points;
  for (let p = 0; p < passes; p++) {
    const n = cur.length;
    if (n < 3) break;
    const next: Pt[] = [];
    if (closed) {
      for (let i = 0; i < n; i++) {
        const a = cur[i];
        const b = cur[(i + 1) % n];
        next.push(
          { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y },
          { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y },
        );
      }
    } else {
      next.push(cur[0]);
      for (let i = 0; i < n - 1; i++) {
        const a = cur[i];
        const b = cur[i + 1];
        next.push(
          { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y },
          { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y },
        );
      }
      next.push(cur[n - 1]);
    }
    cur = next;
  }
  return cur;
}

function insetPolylineInward(points: Pt[], closed: boolean, inset: number): Pt[] {
  const n = points.length;
  if (n < 2) return points;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = i > 0 ? points[i - 1] : closed ? points[n - 1] : points[i];
    const cur = points[i];
    const next = i + 1 < n ? points[i + 1] : closed ? points[0] : points[i];

    let nx = 0;
    let ny = 0;
    const d1x = cur.x - prev.x;
    const d1y = cur.y - prev.y;
    const l1 = Math.hypot(d1x, d1y);
    if (l1 > 1e-6) {
      // Oriented so (-dy, dx) always points inward toward ownerId.
      nx += -d1y / l1;
      ny += d1x / l1;
    }
    const d2x = next.x - cur.x;
    const d2y = next.y - cur.y;
    const l2 = Math.hypot(d2x, d2y);
    if (l2 > 1e-6) {
      nx += -d2y / l2;
      ny += d2x / l2;
    }
    const nl = Math.hypot(nx, ny);
    if (nl > 1e-6) {
      out.push({ x: cur.x + (nx / nl) * inset, y: cur.y + (ny / nl) * inset });
    } else {
      out.push({ x: cur.x, y: cur.y });
    }
  }
  return out;
}

function isLandPoint(map: TerritoryGridLike, wx: number, wy: number): boolean {
  const tx = Math.round(wx);
  const ty = Math.round(wy);
  if (tx < 0 || tx >= map.width || ty < 0 || ty >= map.height) return false;
  const tile = map.get(tx, ty);
  return tile !== undefined && !isWaterTerrain(tile.terrain);
}

function splitByLand(
  map: TerritoryGridLike,
  points: Pt[],
  closed: boolean,
): Array<{ points: BorderContourPoint[]; closed: boolean }> {
  const flags = points.map((p) => isLandPoint(map, p.x, p.y));
  if (closed && flags.every(Boolean)) {
    return [{ points: points.map((p) => ({ wx: p.x, wy: p.y })), closed: true }];
  }

  const runs: Array<{ points: BorderContourPoint[]; closed: boolean }> = [];
  const startOffset = closed ? flags.indexOf(false) : 0;
  if (closed && startOffset < 0) {
    return [{ points: points.map((p) => ({ wx: p.x, wy: p.y })), closed: true }];
  }

  let current: BorderContourPoint[] = [];
  const count = points.length;
  for (let k = 0; k < count; k++) {
    const idx = closed ? (startOffset + k) % count : k;
    if (flags[idx]) {
      current.push({ wx: points[idx].x, wy: points[idx].y });
    } else if (current.length >= 2) {
      runs.push({ points: current, closed: false });
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length >= 2) {
    runs.push({ points: current, closed: false });
  }
  return runs;
}

function sampleContourStones(
  map: TerritoryGridLike,
  contour: BorderContour,
  stepIsoPx: number,
): RoundedBorderStone[] {
  const pts = contour.points;
  if (pts.length < 2) return [];
  const isoPts = pts.map((p) => tileToIso(p.wx, p.wy, 0));
  const segCount = contour.closed ? pts.length : pts.length - 1;
  const cumLen = new Float64Array(segCount + 1);
  for (let i = 0; i < segCount; i++) {
    const a = isoPts[i];
    const b = isoPts[(i + 1) % pts.length];
    cumLen[i + 1] = cumLen[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const totalLen = cumLen[segCount];
  if (totalLen < stepIsoPx * 0.5) return [];

  const stoneCount = contour.closed
    ? Math.max(4, Math.round(totalLen / stepIsoPx))
    : Math.max(1, Math.round(totalLen / stepIsoPx));
  const actualStep = totalLen / stoneCount;
  const startOffset = contour.closed ? 0 : actualStep * 0.5;

  const out: RoundedBorderStone[] = [];
  let segIdx = 0;
  for (let i = 0; i < stoneCount; i++) {
    const targetDist = startOffset + i * actualStep;
    while (segIdx + 1 < segCount && cumLen[segIdx + 1] < targetDist) {
      segIdx++;
    }
    const segLen = Math.max(1e-6, cumLen[segIdx + 1] - cumLen[segIdx]);
    const t = Math.max(0, Math.min(1, (targetDist - cumLen[segIdx]) / segLen));
    const p0 = pts[segIdx];
    const p1 = pts[(segIdx + 1) % pts.length];
    const wx = p0.wx + (p1.wx - p0.wx) * t;
    const wy = p0.wy + (p1.wy - p0.wy) * t;
    if (!isLandPoint(map, wx, wy)) continue;

    const h = stoneHash(Math.round(wx * 4), Math.round(wy * 4), contour.ownerId * 17 + i);
    const variant = (h % BORDER_STONE_VARIANTS) as 0 | 1 | 2;
    const scaleT = ((h >>> 5) & 31) / 31;
    const jxT = (((h >>> 10) & 31) / 31) * 2 - 1;
    const jyT = (((h >>> 15) & 31) / 31) * 2 - 1;
    out.push({
      ownerId: contour.ownerId,
      wx,
      wy,
      variant,
      flipX: false,
      scale: 0.78 + scaleT * 0.11,
      jitterX: jxT * 0.6,
      jitterY: jyT * 0.4,
    });
  }
  return out;
}

/**
 * Extract smoothly rounded territory contours and evenly spaced isometric Grenzsteine
 * for every owning player on the map using:
 * 1. Padded scalar field + 2-pass separable `[0.25, 0.5, 0.25]` Gaussian-like blur
 * 2. Marching Squares iso-`0.5` contour extraction oriented with inward normals
 * 3. 2-pass Chaikin corner cutting
 * 4. Inward normal inset (`ROUNDED_BORDER_INSET = 0.26`) so rival territories stay cleanly separated
 * 5. Water/bounds splitting + uniform isometric arc-length stone placement (`28` logical px)
 */
export function computeRoundedTerritoryBorders(
  map: TerritoryGridLike,
  stepIsoPx = ROUNDED_BORDER_STONE_STEP_ISO_PX,
): RoundedTerritoryBorders {
  const w = map.width;
  const h = map.height;
  const owners = new Set<number>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const own = map.get(x, y)?.territory ?? 0;
      if (own > 0) owners.add(own);
    }
  }
  if (owners.size === 0) return { contours: [], stones: [] };

  const gw = w + 2;
  const gh = h + 2;
  const raw = new Float32Array(gw * gh);
  const tmp = new Float32Array(gw * gh);
  const field = new Float32Array(gw * gh);
  const iso = 0.5;

  const contours: BorderContour[] = [];
  const stones: RoundedBorderStone[] = [];
  const sortedOwners = [...owners].sort((a, b) => a - b);

  for (const ownerId of sortedOwners) {
    raw.fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if ((map.get(x, y)?.territory ?? 0) === ownerId) {
          raw[(y + 1) * gw + (x + 1)] = 1;
        }
      }
    }
    blurSeparable(raw, tmp, gw, gh);
    blurSeparable(tmp, field, gw, gh);

    const segments: Seg[] = [];
    const emitOriented = (a: Pt, b: Pt, x0: number, y0: number, v0: number, v1: number, v2: number, v3: number) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.hypot(dx, dy) < 1e-5) return;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const u = mx - x0;
      const v = my - y0;
      const gradX = (v1 - v0) * (1 - v) + (v2 - v3) * v;
      const gradY = (v3 - v0) * (1 - u) + (v2 - v1) * u;
      // Candidate inward normal (-dy, dx) should align with +gradient (pointing into ownerId).
      if (-dy * gradX + dx * gradY >= 0) {
        segments.push({ a, b });
      } else {
        segments.push({ a: b, b: a });
      }
    };

    for (let gy = 0; gy < gh - 1; gy++) {
      for (let gx = 0; gx < gw - 1; gx++) {
        const v0 = field[gy * gw + gx];
        const v1 = field[gy * gw + gx + 1];
        const v2 = field[(gy + 1) * gw + gx + 1];
        const v3 = field[(gy + 1) * gw + gx];

        let mask = 0;
        if (v0 >= iso) mask |= 1;
        if (v1 >= iso) mask |= 2;
        if (v2 >= iso) mask |= 4;
        if (v3 >= iso) mask |= 8;
        if (mask === 0 || mask === 15) continue;

        const x0 = gx - 1;
        const y0 = gy - 1;
        const x1 = gx;
        const y1 = gy;
        const top: Pt = { x: x0 + interpEdge(v0, v1, iso), y: y0 };
        const right: Pt = { x: x1, y: y0 + interpEdge(v1, v2, iso) };
        const bottom: Pt = { x: x0 + interpEdge(v3, v2, iso), y: y1 };
        const left: Pt = { x: x0, y: y0 + interpEdge(v0, v3, iso) };
        const center = (v0 + v1 + v2 + v3) * 0.25;

        const add = (p1: Pt, p2: Pt) => emitOriented(p1, p2, x0, y0, v0, v1, v2, v3);
        switch (mask) {
          case 1: add(left, top); break;
          case 2: add(top, right); break;
          case 3: add(left, right); break;
          case 4: add(right, bottom); break;
          case 5:
            if (center >= iso) {
              add(left, bottom);
              add(top, right);
            } else {
              add(left, top);
              add(right, bottom);
            }
            break;
          case 6: add(top, bottom); break;
          case 7: add(left, bottom); break;
          case 8: add(bottom, left); break;
          case 9: add(bottom, top); break;
          case 10:
            if (center >= iso) {
              add(left, top);
              add(right, bottom);
            } else {
              add(top, right);
              add(bottom, left);
            }
            break;
          case 11: add(bottom, right); break;
          case 12: add(right, left); break;
          case 13: add(top, right); break;
          case 14: add(left, top); break;
        }
      }
    }

    const polylines = stitchSegments(segments);
    for (const poly of polylines) {
      const smoothed = chaikinSmooth(poly.points, poly.closed, 2);
      const inset = insetPolylineInward(smoothed, poly.closed, ROUNDED_BORDER_INSET);
      const landRuns = splitByLand(map, inset, poly.closed);
      for (const run of landRuns) {
        const contour: BorderContour = {
          ownerId,
          closed: run.closed,
          points: run.points,
        };
        contours.push(contour);
        stones.push(...sampleContourStones(map, contour, stepIsoPx));
      }
    }
  }

  return { contours, stones };
}

interface RoundedBorderCacheEntry {
  width: number;
  height: number;
  hash: number;
  result: RoundedTerritoryBorders;
}

const roundedBorderCache = new WeakMap<TerritoryGridLike, RoundedBorderCacheEntry>();

function hashTerritoryAndWater(map: TerritoryGridLike): number {
  let h = 2166136261 >>> 0;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.get(x, y);
      const val = tile ? (((tile.territory & 0xff) << 1) | (isWaterTerrain(tile.terrain) ? 1 : 0)) : 0;
      h ^= val;
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h;
}

/** Cached rounded border geometry keyed by map object identity + territory/water FNV-1a hash. */
export function getRoundedTerritoryBorders(map: TerritoryGridLike): RoundedTerritoryBorders {
  const hash = hashTerritoryAndWater(map);
  const cached = roundedBorderCache.get(map);
  if (cached && cached.hash === hash && cached.width === map.width && cached.height === map.height) {
    return cached.result;
  }
  const result = computeRoundedTerritoryBorders(map);
  roundedBorderCache.set(map, { width: map.width, height: map.height, hash, result });
  return result;
}

