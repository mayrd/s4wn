/**
 * S4WN v2 — Geologist & Mountain Mineral Vein Discovery System (Pure Simulation)
 *
 * Deterministic mountain mineral deposits (Coal, Iron Ore, Gold, Sulfur) hidden
 * beneath mountain tiles until surveyed by a Geologist. Discovered veins display
 * visible colored signposts on the mountain, hold finite ore reserves based on
 * richness (20 / 40 / 60), grant a +50% speed bonus while active, and drop to a
 * trickle (0.25x) with a depletion alert when exhausted.
 */

import { Map as GameMap } from './Map';
import { Terrain, UnitKind } from './types';
import { BuildingType, ResourceType } from '../economy/types';
import { Pathfinder } from './Pathfinder';

export type MineralType =
  | ResourceType.Coal
  | ResourceType.IronOre
  | ResourceType.Gold
  | ResourceType.Sulfur;

export interface MineralVein {
  x: number;
  y: number;
  resource: MineralType;
  richness: number; // 1..3
  remaining: number;
  maxAmount: number;
  discovered: boolean;
}

/** True for mountainous terrain tiles that Geologists climb and survey. */
export function isMountainTerrain(terrain: Terrain): boolean {
  return terrain === Terrain.Mountain || terrain === Terrain.Snow;
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

function hash2(x: number, y: number, salt = 0): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

function wantedResourceForMine(kind: BuildingType): MineralType | 'any' | null {
  switch (kind) {
    case BuildingType.CoalMine:
      return ResourceType.Coal;
    case BuildingType.IronOreMine:
      return ResourceType.IronOre;
    case BuildingType.GoldMine:
      return ResourceType.Gold;
    case BuildingType.SulfurMine:
      return ResourceType.Sulfur;
    case BuildingType.Mine:
      return 'any';
    default:
      return null;
  }
}

/** Map a discovered mountain mineral type to its dedicated mine BuildingType. */
export function mineKindForMineral(resource: MineralType): BuildingType {
  switch (resource) {
    case ResourceType.Coal:
      return BuildingType.CoalMine;
    case ResourceType.IronOre:
      return BuildingType.IronOreMine;
    case ResourceType.Gold:
      return BuildingType.GoldMine;
    case ResourceType.Sulfur:
      return BuildingType.SulfurMine;
  }
}

/**
 * Pick a procedural mountain mineral using Settlers IV-balanced weights:
 * 50% Coal (needed by both smelters & smithies), 30% Iron Ore, 20% Gold.
 * Sulfur is intentionally omitted from procedural generation because no Sulfur
 * Mine is exposed in the build menu; `ensureVein()` still supports it.
 */
export function pickProceduralMineral(roll: number): MineralType {
  if (roll < 0.5) return ResourceType.Coal;
  if (roll < 0.8) return ResourceType.IronOre;
  return ResourceType.Gold;
}

export class GeologistSystem {
  private veins: MineralVein[] = [];
  private surveyedTiles = new Set<string>();

  constructor(map: GameMap) {
    this.seedMountainVeins(map);
  }

  private seedMountainVeins(map: GameMap): void {
    if (!map || typeof map.get !== 'function') return;
    for (let y = 2; y < map.height - 2; y += 2) {
      for (let x = 2; x < map.width - 2; x += 2) {
        const tile = map.get(x, y);
        if (!tile || !isMountainTerrain(tile.terrain)) continue;
        const r = hash2(x, y, 42);
        if (r > 0.5) {
          const resource = pickProceduralMineral(hash2(x, y, 77));
          const richness = 1 + Math.floor(hash2(x, y, 91) * 3);
          const maxAmount = richness * 20;
          this.veins.push({
            x,
            y,
            resource,
            richness,
            remaining: maxAmount,
            maxAmount,
            discovered: false,
          });
        }
      }
    }
  }

  isTileSurveyed(x: number, y: number): boolean {
    return this.surveyedTiles.has(tileKey(Math.round(x), Math.round(y)));
  }

  markTileSurveyed(x: number, y: number): void {
    this.surveyedTiles.add(tileKey(Math.round(x), Math.round(y)));
  }

  getSurveyedTileCount(): number {
    return this.surveyedTiles.size;
  }

  getSurveyedTiles(): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    for (const key of this.surveyedTiles) {
      const sep = key.indexOf(',');
      if (sep <= 0) continue;
      const x = Number(key.slice(0, sep));
      const y = Number(key.slice(sep + 1));
      if (Number.isFinite(x) && Number.isFinite(y)) {
        out.push({ x, y });
      }
    }
    return out;
  }

  /**
   * Survey the specific mountain tile (cx, cy) that a Geologist is standing on.
   * Marks the tile explored and discovers any hidden mineral vein directly on it.
   */
  surveyTile(cx: number, cy: number): MineralVein[] {
    const rx = Math.round(cx);
    const ry = Math.round(cy);
    this.surveyedTiles.add(tileKey(rx, ry));
    const newlyFound: MineralVein[] = [];
    for (const v of this.veins) {
      if (v.discovered) continue;
      if (v.x === rx && v.y === ry) {
        v.discovered = true;
        newlyFound.push(v);
      }
    }
    return newlyFound;
  }

  /** Survey all mountain veins within `radius` of (cx, cy). Returns newly discovered veins. */
  surveyAround(cx: number, cy: number, radius = 8): MineralVein[] {
    const newlyFound: MineralVein[] = [];
    for (const v of this.veins) {
      if (v.discovered) continue;
      if (Math.hypot(v.x - cx, v.y - cy) <= radius) {
        v.discovered = true;
        this.surveyedTiles.add(tileKey(v.x, v.y));
        newlyFound.push(v);
      }
    }
    return newlyFound;
  }

  getDiscoveredVeins(): MineralVein[] {
    return this.veins.filter((v) => v.discovered);
  }

  getAllVeins(): MineralVein[] {
    return this.veins;
  }

  /** Ensure a deterministic mineral vein exists at (x, y) for campaign maps. */
  ensureVein(x: number, y: number, resource: MineralType, richness = 2): MineralVein {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const maxAmount = Math.max(1, Math.floor(richness)) * 20;
    const vein: MineralVein = {
      x: rx,
      y: ry,
      resource,
      richness: Math.max(1, Math.floor(richness)),
      remaining: maxAmount,
      maxAmount,
      discovered: false,
    };
    const existingIdx = this.veins.findIndex((v) => v.x === rx && v.y === ry);
    if (existingIdx >= 0) {
      this.veins[existingIdx] = vein;
    } else {
      this.veins.push(vein);
    }
    return vein;
  }

  /**
   * Find the next unsurveyed mountain tile for a Geologist to climb onto and explore.
   * 1. Flood-fills the connected mountain massif touching (or within 2 tiles of) (ux, uy)
   *    so the Geologist systematically visits every single reachable mountain tile.
   * 2. If the entire connected massif is already surveyed, checks for another reachable
   *    unsurveyed mountain ridge within `maxJumpRadius` tiles.
   */
  findNextUnsurveyedMountainTile(
    map: GameMap,
    ux: number,
    uy: number,
    maxJumpRadius = 6,
    reservedKeys?: ReadonlySet<string>,
  ): { x: number; y: number } | null {
    const rx = Math.round(ux);
    const ry = Math.round(uy);
    const isEligible = (x: number, y: number): boolean => {
      const t = map.get(x, y);
      if (!t || !isMountainTerrain(t.terrain)) return false;
      return Pathfinder.isPassableFor(map, x, y, UnitKind.Geologist);
    };

    // 1. Seed BFS from the Geologist's current mountain tile or nearby foothills (radius <= 2)
    const visited = new Set<string>();
    const queue: Array<{ x: number; y: number; steps: number }> = [];
    const curTile = map.get(rx, ry);
    if (curTile && isMountainTerrain(curTile.terrain) && isEligible(rx, ry)) {
      visited.add(tileKey(rx, ry));
      queue.push({ x: rx, y: ry, steps: 0 });
    } else {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const sx = rx + dx;
          const sy = ry + dy;
          const k = tileKey(sx, sy);
          if (visited.has(k) || !isEligible(sx, sy)) continue;
          visited.add(k);
          queue.push({ x: sx, y: sy, steps: 1 });
        }
      }
    }

    let best: { x: number; y: number; steps: number; dist: number } | null = null;
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const curKey = tileKey(cur.x, cur.y);
      if (!this.surveyedTiles.has(curKey) && (!reservedKeys || !reservedKeys.has(curKey))) {
        const dist = Math.hypot(cur.x - rx, cur.y - ry);
        if (
          !best ||
          dist < best.dist - 1e-6 ||
          (Math.abs(dist - best.dist) <= 1e-6 &&
            (cur.steps < best.steps ||
              (cur.steps === best.steps && (cur.y < best.y || (cur.y === best.y && cur.x < best.x)))))
        ) {
          best = { x: cur.x, y: cur.y, steps: cur.steps, dist };
        }
      }

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          const nk = tileKey(nx, ny);
          if (visited.has(nk) || !isEligible(nx, ny)) continue;
          visited.add(nk);
          queue.push({ x: nx, y: ny, steps: cur.steps + 1 });
        }
      }
    }

    if (best) {
      return { x: best.x, y: best.y };
    }

    // 2. Fallback: jump across a small gap/valley to an adjacent mountain ridge within maxJumpRadius
    if (maxJumpRadius > 0) {
      const candidates: Array<{ x: number; y: number; dist: number }> = [];
      const minX = Math.max(0, rx - maxJumpRadius);
      const maxX = Math.min(map.width - 1, rx + maxJumpRadius);
      const minY = Math.max(0, ry - maxJumpRadius);
      const maxY = Math.min(map.height - 1, ry + maxJumpRadius);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const k = tileKey(x, y);
          if (visited.has(k) || this.surveyedTiles.has(k)) continue;
          if (reservedKeys && reservedKeys.has(k)) continue;
          if (!isEligible(x, y)) continue;
          const dist = Math.hypot(x - rx, y - ry);
          if (dist <= maxJumpRadius) {
            candidates.push({ x, y, dist });
          }
        }
      }
      candidates.sort((a, b) => a.dist - b.dist || a.y - b.y || a.x - b.x);
      for (const c of candidates) {
        if (Pathfinder.findPathForUnit(map, { x: rx, y: ry }, { x: c.x, y: c.y }, UnitKind.Geologist)) {
          return { x: c.x, y: c.y };
        }
      }
    }

    return null;
  }

  /**
   * Find the nearest mountain target for a Geologist to march to and survey.
   * Prefers undiscovered mineral veins; falls back to the nearest Mountain tile.
   * Returns a walkable tile adjacent to (or on) the mountain target, or null if none exist.
   */
  findNearestUnsurveyedTarget(
    map: GameMap,
    ux: number,
    uy: number,
    maxRadius = 40,
  ): { x: number; y: number; vein?: MineralVein } | null {
    const pickWalkableNear = (tx: number, ty: number): { x: number; y: number } => {
      if (map.isPassable(tx, ty)) return { x: tx, y: ty };
      let best: { x: number; y: number } | null = null;
      let bestD = Infinity;
      for (let r = 1; r <= 3; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = tx + dx;
            const ny = ty + dy;
            if (!map.isPassable(nx, ny)) continue;
            const d = Math.hypot(nx - ux, ny - uy);
            if (d < bestD) {
              bestD = d;
              best = { x: nx, y: ny };
            }
          }
        }
        if (best) return best;
      }
      return { x: tx, y: ty };
    };

    let bestVein: MineralVein | null = null;
    let bestVeinDist = Infinity;
    for (const v of this.veins) {
      if (v.discovered) continue;
      const d = Math.hypot(v.x - ux, v.y - uy);
      if (d <= maxRadius && d < bestVeinDist) {
        bestVeinDist = d;
        bestVein = v;
      }
    }
    if (bestVein) {
      const dest = pickWalkableNear(bestVein.x, bestVein.y);
      return { x: dest.x, y: dest.y, vein: bestVein };
    }

    // Fallback: nearest Mountain tile within maxRadius
    let bestTile: { x: number; y: number } | null = null;
    let bestTileDist = Infinity;
    const minX = Math.max(1, Math.floor(ux - maxRadius));
    const maxX = Math.min(map.width - 2, Math.ceil(ux + maxRadius));
    const minY = Math.max(1, Math.floor(uy - maxRadius));
    const maxY = Math.min(map.height - 2, Math.ceil(uy + maxRadius));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = map.get(x, y);
        if (!t || !isMountainTerrain(t.terrain)) continue;
        const d = Math.hypot(x - ux, y - uy);
        if (d < bestTileDist) {
          bestTileDist = d;
          bestTile = { x, y };
        }
      }
    }
    return bestTile ? pickWalkableNear(bestTile.x, bestTile.y) : null;
  }

  /** Look up a discovered mineral vein at an exact tile coordinate. */
  getDiscoveredVeinAt(x: number, y: number): MineralVein | null {
    const rx = Math.round(x);
    const ry = Math.round(y);
    for (const v of this.veins) {
      if (v.discovered && v.x === rx && v.y === ry) {
        return v;
      }
    }
    return null;
  }

  /** Find the closest discovered mineral vein within maxDist tiles (deterministic tie-breaker). */
  findDiscoveredVeinNear(x: number, y: number, maxDist = 1.8): MineralVein | null {
    let best: MineralVein | null = null;
    let bestDist = maxDist;
    for (const v of this.veins) {
      if (!v.discovered) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (
        d <= bestDist &&
        (!best ||
          d < bestDist - 1e-6 ||
          (Math.abs(d - bestDist) <= 1e-6 && (v.y < best.y || (v.y === best.y && v.x < best.x))))
      ) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  /** Find the closest discovered matching vein within 4.5 tiles of a Mine (preferring non-depleted veins). */
  getNearestVeinForMine(kind: BuildingType, bx: number, by: number): MineralVein | null {
    const wanted = wantedResourceForMine(kind);
    if (wanted === null) return null;

    let bestActive: MineralVein | null = null;
    let bestActiveDist = Infinity;
    let bestDepleted: MineralVein | null = null;
    let bestDepletedDist = Infinity;

    for (const v of this.veins) {
      if (!v.discovered) continue;
      if (wanted !== 'any' && v.resource !== wanted) continue;
      const d = Math.hypot(v.x - bx, v.y - by);
      if (d > 4.5) continue;
      if (v.remaining > 0) {
        if (d < bestActiveDist) {
          bestActiveDist = d;
          bestActive = v;
        }
      } else if (d < bestDepletedDist) {
        bestDepletedDist = d;
        bestDepleted = v;
      }
    }
    return bestActive ?? bestDepleted;
  }

  /** Extract finite ore from a mine's nearest discovered vein. */
  extractFromMine(
    kind: BuildingType,
    bx: number,
    by: number,
    amount = 1,
  ): { extracted: number; depletedNow: boolean; vein: MineralVein | null } {
    const vein = this.getNearestVeinForMine(kind, bx, by);
    if (!vein || vein.remaining <= 0) {
      return { extracted: 0, depletedNow: false, vein };
    }
    const prev = vein.remaining;
    const extracted = Math.min(prev, Math.max(1, amount));
    vein.remaining = Math.max(0, prev - extracted);
    return { extracted, depletedNow: prev > 0 && vein.remaining === 0, vein };
  }

  /**
   * Returns mine speed multiplier:
   * - 1.5x when a matching discovered vein has remaining ore
   * - 0.25x trickle when all nearby matching discovered veins are depleted
   * - 1.0x baseline when no matching vein has been surveyed nearby
   */
  getMineBonusMultiplier(kind: BuildingType, bx: number, by: number): number {
    const vein = this.getNearestVeinForMine(kind, bx, by);
    if (!vein) return 1.0;
    return vein.remaining > 0 ? 1.5 : 0.25;
  }

  serialize(): SerializedGeologistState {
    return {
      veins: this.veins.map((v) => ({ ...v })),
      surveyedTiles: Array.from(this.surveyedTiles),
    };
  }

  deserialize(data?: SerializedGeologistState): void {
    if (!data || !Array.isArray(data.veins)) return;
    this.veins = data.veins.map((v) => {
      const richness = Math.max(1, Math.min(3, Math.round(Number(v.richness) || 1)));
      const maxAmount = Number(v.maxAmount) > 0 ? Math.round(Number(v.maxAmount)) : richness * 20;
      const remaining = Math.max(0, Math.min(maxAmount, Math.round(Number(v.remaining ?? maxAmount))));
      return {
        x: Math.round(Number(v.x) || 0),
        y: Math.round(Number(v.y) || 0),
        resource: v.resource,
        richness,
        remaining,
        maxAmount,
        discovered: Boolean(v.discovered),
      };
    });
    this.surveyedTiles.clear();
    if (Array.isArray(data.surveyedTiles)) {
      for (const k of data.surveyedTiles) {
        if (typeof k === 'string' && k.includes(',')) {
          this.surveyedTiles.add(k);
        }
      }
    }
  }
}

export interface SerializedGeologistState {
  veins: MineralVein[];
  surveyedTiles?: string[];
}

