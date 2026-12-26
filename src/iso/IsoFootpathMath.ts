/**
 * SCE — Pure Organic Footpath & Main-Road Geometry Math
 *
 * Transforms the tile-based `RoadNetwork` wear grid into slender, meandering,
 * continuous ground-space spline ribbons with:
 * - anti-waffle 2x2 quad pruning (no hollow `#` grid squares)
 * - low-frequency organic meander damped safely away from water & buildings
 * - quadratic midpoint B-spline smoothing across bends and diagonal bridges
 * - natural tapered dead ends & subtle junction flaring
 * - sparse earth pebbles on footpaths and staggered flagstones on packed main roads
 *
 * Strictly free of PixiJS/DOM imports so all geometry math stays unit-testable in Jest.
 */

import { Terrain } from '../game/types';
import { FOOTPATH_VISIBLE_WEAR, PACKED_ROAD_WEAR_THRESHOLD } from '../game/RoadNetwork';

/** Half-widths in ground tile units (1.0 tile = 64x32 iso px). */
export const FOOTPATH_VERGE_HALF_MIN = 0.072;
export const FOOTPATH_VERGE_HALF_MAX = 0.118;
export const FOOTPATH_DIRT_HALF_MIN = 0.042;
export const FOOTPATH_DIRT_HALF_MAX = 0.078;
export const FOOTPATH_CORE_HALF_MIN = 0.020;
export const FOOTPATH_CORE_HALF_MAX = 0.042;
export const FOOTPATH_MAIN_ROAD_BONUS = 0.010;

export interface FootpathMapLike {
  width: number;
  height: number;
  get(x: number, y: number): { terrain: Terrain } | undefined;
  isBlockedByBuilding(x: number, y: number): boolean;
}

export interface FootpathRoadLike {
  width: number;
  height: number;
  getWear(x: number, y: number): number;
}

export interface GroundPoint {
  wx: number;
  wy: number;
}

export interface FootpathSample {
  wx: number;
  wy: number;
  wear: number;
  s: number;
  taper: number;
  nx: number;
  ny: number;
  vergeHalfL: number;
  vergeHalfR: number;
  dirtHalfL: number;
  dirtHalfR: number;
  coreHalfL: number;
  coreHalfR: number;
}

export interface FootpathChain {
  samples: FootpathSample[];
  closed: boolean;
  startDegree: number;
  endDegree: number;
  seed: number;
}

export interface FootpathJunction {
  tx: number;
  ty: number;
  wx: number;
  wy: number;
  wear: number;
  degree: number;
  vergeRadius: number;
  dirtRadius: number;
  coreRadius: number;
}

export interface FootpathIsolatedPatch {
  tx: number;
  ty: number;
  wx: number;
  wy: number;
  wear: number;
  radius: number;
  angle: number;
}

export interface FootpathStoneDetail {
  wx: number;
  wy: number;
  rx: number;
  ry: number;
  color: number;
  rimColor: number;
  alpha: number;
  isCobble: boolean;
}

export interface FootpathNetworkGeometry {
  chains: FootpathChain[];
  junctions: FootpathJunction[];
  isolated: FootpathIsolatedPatch[];
  details: FootpathStoneDetail[];
}

interface RawPoint {
  wx: number;
  wy: number;
  wear: number;
  taperOverride?: number;
}

interface GraphNode {
  id: number;
  tx: number;
  ty: number;
  wx: number;
  wy: number;
  wear: number;
  neighbors: number[];
}

const COBBLE_COLORS = [0xb99d77, 0xc5a882, 0xa68c67] as const;
const COBBLE_RIM_COLOR = 0x7b6342;
const PEBBLE_DARK = 0x755e36;
const PEBBLE_LIGHT = 0xb59a6d;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function isWaterTile(map: FootpathMapLike, x: number, y: number): boolean {
  const tile = map.get(x, y);
  return !tile || tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater;
}

function isTileObstacle(map: FootpathMapLike, x: number, y: number): boolean {
  return isWaterTile(map, x, y) || map.isBlockedByBuilding(x, y);
}

function wearFactor(wear: number): number {
  return clamp(
    (wear - FOOTPATH_VISIBLE_WEAR) / (PACKED_ROAD_WEAR_THRESHOLD - FOOTPATH_VISIBLE_WEAR),
    0,
    1,
  );
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Compute a smooth, deterministic, obstacle-safe meander offset for tile `(tx, ty)`.
 */
export function computeFootpathNodePos(tx: number, ty: number, map: FootpathMapLike): GroundPoint {
  const p1 = tx * 0.78 + ty * 0.51;
  const p2 = tx * 0.43 - ty * 0.89 + 1.7;
  const fine = Math.sin(tx * 2.31 + ty * 1.97) * 0.22;
  let ox = (Math.sin(p1) * 0.62 + Math.cos(p2) * 0.38 + fine * 0.3) * 0.19;
  let oy = (Math.cos(p1 * 0.92 + 0.8) * 0.58 - Math.sin(p2 * 1.07) * 0.42 - fine * 0.3) * 0.19;

  if (isTileObstacle(map, tx + 1, ty)) ox = Math.min(ox, 0);
  if (isTileObstacle(map, tx - 1, ty)) ox = Math.max(ox, 0);
  if (isTileObstacle(map, tx, ty + 1)) oy = Math.min(oy, 0);
  if (isTileObstacle(map, tx, ty - 1)) oy = Math.max(oy, 0);

  if (ox > 0 && oy > 0 && isWaterTile(map, tx + 1, ty + 1)) {
    ox *= 0.4;
    oy *= 0.4;
  } else if (ox < 0 && oy > 0 && isWaterTile(map, tx - 1, ty + 1)) {
    ox *= 0.4;
    oy *= 0.4;
  } else if (ox > 0 && oy < 0 && isWaterTile(map, tx + 1, ty - 1)) {
    ox *= 0.4;
    oy *= 0.4;
  } else if (ox < 0 && oy < 0 && isWaterTile(map, tx - 1, ty - 1)) {
    ox *= 0.4;
    oy *= 0.4;
  }

  ox = clamp(ox, -0.20, 0.20);
  oy = clamp(oy, -0.20, 0.20);

  return { wx: tx + ox, wy: ty + oy };
}

function evalQuadBezier(
  ax: number,
  ay: number,
  aw: number,
  cx: number,
  cy: number,
  cw: number,
  bx: number,
  by: number,
  bw: number,
  t: number,
): RawPoint {
  const mt = 1 - t;
  const w0 = mt * mt;
  const w1 = 2 * mt * t;
  const w2 = t * t;
  return {
    wx: w0 * ax + w1 * cx + w2 * bx,
    wy: w0 * ay + w1 * cy + w2 * by,
    wear: w0 * aw + w1 * cw + w2 * bw,
  };
}

function smoothChainPoints(
  nodes: GraphNode[],
  closed: boolean,
  startDegree: number,
  endDegree: number,
  map: FootpathMapLike,
  seed: number,
): RawPoint[] {
  const n = nodes.length;
  if (n < 2) return [];

  let raw: RawPoint[] = [];

  if (!closed && n === 2) {
    const p0 = nodes[0];
    const p1 = nodes[1];
    const dx = p1.wx - p0.wx;
    const dy = p1.wy - p0.wy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    let bow = (hash01(seed + 3.1) > 0.5 ? 1 : -1) * 0.075;
    const adjObs0 =
      isTileObstacle(map, p0.tx + 1, p0.ty) ||
      isTileObstacle(map, p0.tx - 1, p0.ty) ||
      isTileObstacle(map, p0.tx, p0.ty + 1) ||
      isTileObstacle(map, p0.tx, p0.ty - 1);
    const adjObs1 =
      isTileObstacle(map, p1.tx + 1, p1.ty) ||
      isTileObstacle(map, p1.tx - 1, p1.ty) ||
      isTileObstacle(map, p1.tx, p1.ty + 1) ||
      isTileObstacle(map, p1.tx, p1.ty - 1);
    if (adjObs0 || adjObs1) bow *= 0.35;
    const mx = (p0.wx + p1.wx) * 0.5 + nx * bow;
    const my = (p0.wy + p1.wy) * 0.5 + ny * bow;
    const mw = (p0.wear + p1.wear) * 0.5;
    const steps = 4;
    for (let s = 0; s <= steps; s++) {
      raw.push(evalQuadBezier(p0.wx, p0.wy, p0.wear, mx, my, mw, p1.wx, p1.wy, p1.wear, s / steps));
    }
  } else if (closed) {
    const steps = 4;
    for (let i = 0; i < n; i++) {
      const prev = nodes[(i - 1 + n) % n];
      const cur = nodes[i];
      const next = nodes[(i + 1) % n];
      const ax = (prev.wx + cur.wx) * 0.5;
      const ay = (prev.wy + cur.wy) * 0.5;
      const aw = (prev.wear + cur.wear) * 0.5;
      const bx = (cur.wx + next.wx) * 0.5;
      const by = (cur.wy + next.wy) * 0.5;
      const bw = (cur.wear + next.wear) * 0.5;
      for (let s = 0; s < steps; s++) {
        raw.push(evalQuadBezier(ax, ay, aw, cur.wx, cur.wy, cur.wear, bx, by, bw, s / steps));
      }
    }
  } else {
    const steps = 4;
    raw.push({ wx: nodes[0].wx, wy: nodes[0].wy, wear: nodes[0].wear });
    for (let i = 1; i < n - 1; i++) {
      const prev = nodes[i - 1];
      const cur = nodes[i];
      const next = nodes[i + 1];
      const ax = (prev.wx + cur.wx) * 0.5;
      const ay = (prev.wy + cur.wy) * 0.5;
      const aw = (prev.wear + cur.wear) * 0.5;
      const bx = (cur.wx + next.wx) * 0.5;
      const by = (cur.wy + next.wy) * 0.5;
      const bw = (cur.wear + next.wear) * 0.5;
      for (let s = 0; s <= steps; s++) {
        if (i > 1 && s === 0) continue;
        raw.push(evalQuadBezier(ax, ay, aw, cur.wx, cur.wy, cur.wear, bx, by, bw, s / steps));
      }
    }
    raw.push({ wx: nodes[n - 1].wx, wy: nodes[n - 1].wy, wear: nodes[n - 1].wear });
  }

  // Deduplicate ultra-close consecutive samples to keep normals well-conditioned
  const cleaned: RawPoint[] = [];
  for (const pt of raw) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(pt.wx - last.wx, pt.wy - last.wy) > 1e-4) {
      cleaned.push(pt);
    }
  }
  raw = cleaned;

  if (!closed && raw.length >= 2) {
    const tipDist = 0.12;
    if (startDegree === 1) {
      const dx = raw[1].wx - raw[0].wx;
      const dy = raw[1].wy - raw[0].wy;
      const len = Math.hypot(dx, dy) || 1;
      const tipX = raw[0].wx - (dx / len) * tipDist;
      const tipY = raw[0].wy - (dy / len) * tipDist;
      if (!isTileObstacle(map, Math.round(tipX), Math.round(tipY))) {
        raw.unshift({ wx: tipX, wy: tipY, wear: raw[0].wear * 0.7, taperOverride: 0.08 });
      } else {
        raw[0].taperOverride = 0.08;
      }
    }
    if (endDegree === 1) {
      const m = raw.length;
      const dx = raw[m - 1].wx - raw[m - 2].wx;
      const dy = raw[m - 1].wy - raw[m - 2].wy;
      const len = Math.hypot(dx, dy) || 1;
      const tipX = raw[m - 1].wx + (dx / len) * tipDist;
      const tipY = raw[m - 1].wy + (dy / len) * tipDist;
      if (!isTileObstacle(map, Math.round(tipX), Math.round(tipY))) {
        raw.push({ wx: tipX, wy: tipY, wear: raw[m - 1].wear * 0.7, taperOverride: 0.08 });
      } else {
        raw[m - 1].taperOverride = 0.08;
      }
    }
  }

  return raw;
}

function finalizeChain(
  raw: RawPoint[],
  closed: boolean,
  startDegree: number,
  endDegree: number,
  seed: number,
): FootpathChain {
  const m = raw.length;
  const arc: number[] = new Array(m).fill(0);
  for (let i = 1; i < m; i++) {
    arc[i] = arc[i - 1] + Math.hypot(raw[i].wx - raw[i - 1].wx, raw[i].wy - raw[i - 1].wy);
  }
  const totalLen = arc[m - 1] + (closed ? Math.hypot(raw[0].wx - raw[m - 1].wx, raw[0].wy - raw[m - 1].wy) : 0);

  const samples: FootpathSample[] = [];
  for (let i = 0; i < m; i++) {
    const prev = closed ? raw[(i - 1 + m) % m] : raw[Math.max(0, i - 1)];
    const next = closed ? raw[(i + 1) % m] : raw[Math.min(m - 1, i + 1)];
    let tx = next.wx - prev.wx;
    let ty = next.wy - prev.wy;
    const tLen = Math.hypot(tx, ty);
    if (tLen > 1e-6) {
      tx /= tLen;
      ty /= tLen;
    } else {
      tx = 1;
      ty = 0;
    }
    const nx = -ty;
    const ny = tx;

    const s = arc[i];
    const distFromStart = s;
    const distFromEnd = Math.max(0, totalLen - s);

    let taper = 1.0;
    if (!closed) {
      if (startDegree === 1) {
        taper = Math.min(taper, 0.12 + 0.88 * smoothstep(0, 0.42, distFromStart));
      }
      if (endDegree === 1) {
        taper = Math.min(taper, 0.12 + 0.88 * smoothstep(0, 0.42, distFromEnd));
      }
      if (raw[i].taperOverride !== undefined) {
        taper = Math.min(taper, raw[i].taperOverride!);
      }
    }

    let flare = 1.0;
    if (!closed) {
      if (startDegree >= 3) {
        flare = Math.max(flare, 1.0 + 0.10 * (1 - smoothstep(0, 0.22, distFromStart)));
      }
      if (endDegree >= 3) {
        flare = Math.max(flare, 1.0 + 0.10 * (1 - smoothstep(0, 0.22, distFromEnd)));
      }
    }

    // Smoothly zero wobble near junction hubs so multiple ribbons lock cleanly
    let wobbleEnv = 1.0;
    if (!closed) {
      if (startDegree >= 3) wobbleEnv = Math.min(wobbleEnv, smoothstep(0, 0.25, distFromStart));
      if (endDegree >= 3) wobbleEnv = Math.min(wobbleEnv, smoothstep(0, 0.25, distFromEnd));
    }

    const wear = raw[i].wear;
    const wt = wearFactor(wear);
    const mainBonus = wear >= PACKED_ROAD_WEAR_THRESHOLD ? FOOTPATH_MAIN_ROAD_BONUS : 0;

    const wobL = 1.0 + 0.15 * wobbleEnv * (Math.sin(s * 6.3 + seed * 1.3) * 0.65 + Math.cos(s * 11.7 - seed) * 0.35);
    const wobR = 1.0 + 0.15 * wobbleEnv * (Math.cos(s * 5.9 + seed * 2.1) * 0.65 - Math.sin(s * 10.9 + seed) * 0.35);

    const vergeBase = lerp(FOOTPATH_VERGE_HALF_MIN, FOOTPATH_VERGE_HALF_MAX, wt) + mainBonus;
    const dirtBase = lerp(FOOTPATH_DIRT_HALF_MIN, FOOTPATH_DIRT_HALF_MAX, wt) + mainBonus;
    const coreBase = lerp(FOOTPATH_CORE_HALF_MIN, FOOTPATH_CORE_HALF_MAX, wt) + mainBonus * 0.6;

    const scale = taper * flare;
    const maxCap = 0.125;

    samples.push({
      wx: raw[i].wx,
      wy: raw[i].wy,
      wear,
      s,
      taper,
      nx,
      ny,
      vergeHalfL: Math.min(maxCap, vergeBase * scale * wobL),
      vergeHalfR: Math.min(maxCap, vergeBase * scale * wobR),
      dirtHalfL: Math.min(0.095, dirtBase * scale * wobL),
      dirtHalfR: Math.min(0.095, dirtBase * scale * wobR),
      coreHalfL: Math.min(0.06, coreBase * scale * wobL),
      coreHalfR: Math.min(0.06, coreBase * scale * wobR),
    });
  }

  return { samples, closed, startDegree, endDegree, seed };
}

function buildChainDetails(chains: FootpathChain[]): FootpathStoneDetail[] {
  const details: FootpathStoneDetail[] = [];
  const stepDist = 0.24;

  for (const chain of chains) {
    const pts = chain.samples;
    if (pts.length < 2) continue;

    const totalLen = pts[pts.length - 1].s;
    let nextS = 0.14;
    let segIdx = 0;
    let stoneCounter = 0;

    while (nextS < totalLen - 0.08) {
      while (segIdx < pts.length - 2 && pts[segIdx + 1].s < nextS) {
        segIdx++;
      }
      const a = pts[segIdx];
      const b = pts[segIdx + 1];
      const span = Math.max(1e-5, b.s - a.s);
      const t = clamp((nextS - a.s) / span, 0, 1);
      const wx = lerp(a.wx, b.wx, t);
      const wy = lerp(a.wy, b.wy, t);
      const nx = lerp(a.nx, b.nx, t);
      const ny = lerp(a.ny, b.ny, t);
      const wear = lerp(a.wear, b.wear, t);
      const taper = lerp(a.taper, b.taper, t);
      const dSeed = chain.seed * 37.3 + stoneCounter * 13.7;
      stoneCounter++;

      if (taper >= 0.45) {
        if (wear >= PACKED_ROAD_WEAR_THRESHOLD) {
          const count = hash01(dSeed + 0.5) > 0.45 ? 2 : 1;
          for (let c = 0; c < count; c++) {
            const cSeed = dSeed + c * 7.13;
            const lat = (count === 2 ? (c === 0 ? -1 : 1) * 0.022 : 0) + (hash01(cSeed) - 0.5) * 0.042;
            const clampedLat = clamp(lat, -0.042, 0.042);
            const rx = 0.030 + hash01(cSeed + 1.2) * 0.016;
            const ry = 0.024 + hash01(cSeed + 2.4) * 0.014;
            const colIdx = Math.floor(hash01(cSeed + 3.6) * COBBLE_COLORS.length) % COBBLE_COLORS.length;
            details.push({
              wx: wx + nx * clampedLat,
              wy: wy + ny * clampedLat,
              rx,
              ry,
              color: COBBLE_COLORS[colIdx],
              rimColor: COBBLE_RIM_COLOR,
              alpha: 0.78 + hash01(cSeed + 4.8) * 0.16,
              isCobble: true,
            });
          }
        } else if (wear >= 0.32 && hash01(dSeed + 5.1) > 0.42) {
          const side = hash01(dSeed + 6.2) > 0.5 ? 1 : -1;
          const margin = lerp(0.026, 0.068, hash01(dSeed + 7.3)) * taper;
          const rx = 0.014 + hash01(dSeed + 8.4) * 0.010;
          const ry = rx * (0.78 + hash01(dSeed + 9.5) * 0.25);
          details.push({
            wx: wx + nx * side * margin,
            wy: wy + ny * side * margin,
            rx,
            ry,
            color: hash01(dSeed + 10.6) > 0.45 ? PEBBLE_DARK : PEBBLE_LIGHT,
            rimColor: PEBBLE_DARK,
            alpha: 0.28 + hash01(dSeed + 11.7) * 0.16,
            isCobble: false,
          });
        }
      }

      nextS += stepDist * (0.85 + hash01(dSeed + 12.8) * 0.32);
    }
  }

  return details;
}

/**
 * Build the complete organic footpath/road geometry for the current wear grid.
 */
export function buildFootpathGeometry(
  roads: FootpathRoadLike,
  map: FootpathMapLike,
): FootpathNetworkGeometry {
  const width = Math.min(roads.width, map.width);
  const height = Math.min(roads.height, map.height);
  const nodes = new Map<number, GraphNode>();

  const nodeId = (x: number, y: number): number => y * width + x;

  // 1. Collect active land, non-building-blocked worn tiles
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const wear = roads.getWear(tx, ty);
      if (wear < FOOTPATH_VISIBLE_WEAR) continue;
      if (isTileObstacle(map, tx, ty)) continue;
      const pos = computeFootpathNodePos(tx, ty, map);
      const id = nodeId(tx, ty);
      nodes.set(id, { id, tx, ty, wx: pos.wx, wy: pos.wy, wear, neighbors: [] });
    }
  }

  if (nodes.size === 0) {
    return { chains: [], junctions: [], isolated: [], details: [] };
  }

  // 2. Build cardinal + safe diagonal-only edge graph
  const edges = new Set<string>();
  const addEdge = (aId: number, bId: number): void => {
    const key = edgeKey(aId, bId);
    if (edges.has(key)) return;
    const a = nodes.get(aId);
    const b = nodes.get(bId);
    if (!a || !b) return;
    edges.add(key);
    a.neighbors.push(bId);
    b.neighbors.push(aId);
  };
  const removeEdge = (aId: number, bId: number): void => {
    const key = edgeKey(aId, bId);
    if (!edges.delete(key)) return;
    const a = nodes.get(aId);
    const b = nodes.get(bId);
    if (a) a.neighbors = a.neighbors.filter((id) => id !== bId);
    if (b) b.neighbors = b.neighbors.filter((id) => id !== aId);
  };

  for (const node of nodes.values()) {
    const { tx, ty, id } = node;
    const eId = tx + 1 < width ? nodeId(tx + 1, ty) : -1;
    const sId = ty + 1 < height ? nodeId(tx, ty + 1) : -1;
    const wId = tx - 1 >= 0 ? nodeId(tx - 1, ty) : -1;

    const hasE = eId >= 0 && nodes.has(eId);
    const hasS = sId >= 0 && nodes.has(sId);
    const hasW = wId >= 0 && nodes.has(wId);

    if (hasE) addEdge(id, eId);
    if (hasS) addEdge(id, sId);

    if (tx + 1 < width && ty + 1 < height) {
      const seId = nodeId(tx + 1, ty + 1);
      if (nodes.has(seId) && !hasE && !hasS) {
        addEdge(id, seId);
      }
    }
    if (tx - 1 >= 0 && ty + 1 < height) {
      const swId = nodeId(tx - 1, ty + 1);
      if (nodes.has(swId) && !hasW && !hasS) {
        addEdge(id, swId);
      }
    }
  }

  // Anti-waffle 2x2 quad pruning: open one weakest perimeter edge per hollow 2x2 square
  for (let ty = 0; ty < height - 1; ty++) {
    for (let tx = 0; tx < width - 1; tx++) {
      const aId = nodeId(tx, ty);
      const bId = nodeId(tx + 1, ty);
      const cId = nodeId(tx + 1, ty + 1);
      const dId = nodeId(tx, ty + 1);
      const a = nodes.get(aId);
      const b = nodes.get(bId);
      const c = nodes.get(cId);
      const d = nodes.get(dId);
      if (!a || !b || !c || !d) continue;

      const quadEdges: Array<[GraphNode, GraphNode]> = [
        [a, b],
        [b, c],
        [c, d],
        [d, a],
      ];
      if (!quadEdges.every(([u, v]) => edges.has(edgeKey(u.id, v.id)))) continue;

      const tieBreak = (tx * 7 + ty * 13) & 3;
      let weakestIdx = 0;
      let weakestScore = Infinity;
      for (let k = 0; k < 4; k++) {
        const [u, v] = quadEdges[k];
        const score = Math.min(u.wear, v.wear) + ((k === tieBreak) ? -1e-4 : 0);
        if (score < weakestScore) {
          weakestScore = score;
          weakestIdx = k;
        }
      }
      const [remA, remB] = quadEdges[weakestIdx];
      if (remA.neighbors.length >= 2 && remB.neighbors.length >= 2) {
        removeEdge(remA.id, remB.id);
      }
    }
  }

  // 3. Classify isolated scuffs and junction hubs
  const isolated: FootpathIsolatedPatch[] = [];
  const junctions: FootpathJunction[] = [];
  for (const node of nodes.values()) {
    const deg = node.neighbors.length;
    const wt = wearFactor(node.wear);
    const mainBonus = node.wear >= PACKED_ROAD_WEAR_THRESHOLD ? FOOTPATH_MAIN_ROAD_BONUS : 0;
    if (deg === 0) {
      isolated.push({
        tx: node.tx,
        ty: node.ty,
        wx: node.wx,
        wy: node.wy,
        wear: node.wear,
        radius: 0.055 + wt * 0.028,
        angle: hash01(node.tx * 17.3 + node.ty * 31.7) * Math.PI,
      });
    } else if (deg >= 3) {
      junctions.push({
        tx: node.tx,
        ty: node.ty,
        wx: node.wx,
        wy: node.wy,
        wear: node.wear,
        degree: deg,
        vergeRadius: (lerp(FOOTPATH_VERGE_HALF_MIN, FOOTPATH_VERGE_HALF_MAX, wt) + mainBonus) * 1.12,
        dirtRadius: (lerp(FOOTPATH_DIRT_HALF_MIN, FOOTPATH_DIRT_HALF_MAX, wt) + mainBonus) * 1.08,
        coreRadius: (lerp(FOOTPATH_CORE_HALF_MIN, FOOTPATH_CORE_HALF_MAX, wt) + mainBonus * 0.6) * 1.04,
      });
    }
  }

  // 4. Trace maximal chains between degree !== 2 nodes, then pure degree-2 closed loops
  const visitedEdges = new Set<string>();
  const chains: FootpathChain[] = [];
  let chainIdx = 0;

  const sortedIds = Array.from(nodes.keys()).sort((a, b) => a - b);

  for (const startId of sortedIds) {
    const startNode = nodes.get(startId)!;
    if (startNode.neighbors.length === 0 || startNode.neighbors.length === 2) continue;

    for (const nextId of startNode.neighbors) {
      const firstKey = edgeKey(startId, nextId);
      if (visitedEdges.has(firstKey)) continue;

      const chainNodes: GraphNode[] = [startNode];
      let prevId = startId;
      let curId = nextId;
      visitedEdges.add(firstKey);

      while (true) {
        const curNode = nodes.get(curId)!;
        chainNodes.push(curNode);
        if (curNode.neighbors.length !== 2) break;
        const contId = curNode.neighbors[0] === prevId ? curNode.neighbors[1] : curNode.neighbors[0];
        const contKey = edgeKey(curId, contId);
        if (visitedEdges.has(contKey)) break;
        visitedEdges.add(contKey);
        prevId = curId;
        curId = contId;
      }

      const endNode = chainNodes[chainNodes.length - 1];
      const seed = startNode.tx * 13.3 + startNode.ty * 29.7 + chainIdx * 5.1;
      chainIdx++;
      const raw = smoothChainPoints(
        chainNodes,
        false,
        startNode.neighbors.length,
        endNode.neighbors.length,
        map,
        seed,
      );
      if (raw.length >= 2) {
        chains.push(finalizeChain(raw, false, startNode.neighbors.length, endNode.neighbors.length, seed));
      }
    }
  }

  // Remaining unvisited edges form pure degree-2 closed loops
  for (const startId of sortedIds) {
    const startNode = nodes.get(startId)!;
    if (startNode.neighbors.length !== 2) continue;

    for (const nextId of startNode.neighbors) {
      const firstKey = edgeKey(startId, nextId);
      if (visitedEdges.has(firstKey)) continue;

      const chainNodes: GraphNode[] = [startNode];
      let prevId = startId;
      let curId = nextId;
      visitedEdges.add(firstKey);

      while (curId !== startId) {
        const curNode = nodes.get(curId)!;
        chainNodes.push(curNode);
        const contId = curNode.neighbors[0] === prevId ? curNode.neighbors[1] : curNode.neighbors[0];
        const contKey = edgeKey(curId, contId);
        if (visitedEdges.has(contKey)) break;
        visitedEdges.add(contKey);
        prevId = curId;
        curId = contId;
      }

      const seed = startNode.tx * 19.1 + startNode.ty * 41.3 + chainIdx * 7.9;
      chainIdx++;
      const raw = smoothChainPoints(chainNodes, true, 2, 2, map, seed);
      if (raw.length >= 3) {
        chains.push(finalizeChain(raw, true, 2, 2, seed));
      }
    }
  }

  const details = buildChainDetails(chains);
  return { chains, junctions, isolated, details };
}
