/**
 * S4WN — Pure World Resources: Living Trees, Saplings, Stumps & Depletable Stone Boulders
 *
 * Strictly free of PixiJS/DOM dependencies so felling, planting, growth stages,
 * stump decay, boulder shrinking, build-blocking, and save serialization stay
 * 100% unit-testable in Node/Jest.
 */

import { Terrain } from './types';

export type TreeSpecies = 'oak' | 'pine' | 'birch' | 'palm';
export type TreeStage = 'sapling' | 'young' | 'growing' | 'mature' | 'stump';
export type StoneVariant = 'rock_0' | 'rock_1' | 'mossy_stones';

/** Growth & decay timings at 2.5 TPS (0.4s per simulation tick). */
export const TREE_YOUNG_TICKS = 50;   // ~20s at 1×
export const TREE_GROWING_TICKS = 100; // ~40s at 1×
export const TREE_MATURE_TICKS = 150;  // ~60s at 1×
export const STUMP_DECAY_TICKS = 45;   // ~18s at 1×

export const MOUNTAIN_BOULDER_AMOUNT = 6;
export const MEADOW_BOULDER_AMOUNT = 6;

export interface TreeRecord {
  x: number;
  y: number;
  kind: TreeSpecies;
  stage: TreeStage;
  growthTicks: number;
  stumpTicks: number;
  jitterX: number;
  jitterY: number;
  trunkX: number;
  trunkY: number;
}

export interface StoneDeposit {
  x: number;
  y: number;
  variant: StoneVariant;
  remaining: number;
  maxAmount: number;
}

export interface StoneVisual {
  spriteKey: StoneVariant;
  scaleX: number;
  scaleY: number;
  anchorY: number;
}

export interface WorldMapLike {
  width: number;
  height: number;
  get(x: number, y: number): { terrain: Terrain; territory: number } | undefined;
  isBlockedByBuilding?(x: number, y: number): boolean;
  isNearBuildingEaves?(x: number, y: number): boolean;
  getRoadSpeedMultiplier?(x: number, y: number): number;
}

export interface SerializedWorldResources {
  trees: Array<{
    x: number;
    y: number;
    kind: TreeSpecies;
    stage: TreeStage;
    growthTicks: number;
    stumpTicks: number;
  }>;
  clearedTreeTiles: number[];
  stones: Array<{
    x: number;
    y: number;
    variant: StoneVariant;
    remaining: number;
    maxAmount: number;
  }>;
  depletedStoneTiles: number[];
}

const VALID_SPECIES = new Set<TreeSpecies>(['oak', 'pine', 'birch', 'palm']);
const VALID_STAGES = new Set<TreeStage>(['sapling', 'young', 'growing', 'mature', 'stump']);
const VALID_STONE_VARIANTS = new Set<StoneVariant>(['rock_0', 'rock_1', 'mossy_stones']);
const TEMPERATE_SPECIES: readonly TreeSpecies[] = ['oak', 'pine', 'birch'];

/** Exact pixel & world trunk jitter matching `WorkerActivity.getForestTreeInfo`. */
export function computeTreeJitter(tx: number, ty: number): {
  jitterX: number;
  jitterY: number;
  trunkX: number;
  trunkY: number;
} {
  const ix = Math.floor(tx);
  const iy = Math.floor(ty);
  const jitterX = ((ix * 19 + iy * 7) % 11) - 5;
  const jitterY = ((ix * 13 + iy * 23) % 7) - 3;
  // Exact inverse of tileToIso(dx, dy) = ((dx - dy) * 32, (dx + dy) * 16)
  const dx = jitterX / 64 + jitterY / 32;
  const dy = jitterY / 32 - jitterX / 64;
  return { jitterX, jitterY, trunkX: ix + dx, trunkY: iy + dy };
}

/** Deterministic natural forest tree species matching `WorkerActivity.getForestTreeInfo`. */
export function getNaturalForestTreeKind(tx: number, ty: number): TreeSpecies | null {
  const ix = Math.floor(tx);
  const iy = Math.floor(ty);
  const hash = Math.abs((ix * 73 + iy * 31) ^ (ix * 17)) & 31;
  if (hash >= 19) return null;
  return hash < 7 ? 'oak' : hash < 13 ? 'pine' : hash < 17 ? 'birch' : 'palm';
}

function hash2D(tx: number, ty: number): number {
  let h = (Math.imul(tx, 374761393) + Math.imul(ty, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Deterministic ~50% boulder coverage on Mountain tiles (no linear stripes along edges). */
export function isNaturalMountainBoulder(tx: number, ty: number): boolean {
  return (hash2D(Math.floor(tx), Math.floor(ty)) % 10) < 5;
}

export function getNaturalMountainBoulderVariant(tx: number, ty: number): StoneVariant {
  return ((hash2D(Math.floor(tx), Math.floor(ty)) >>> 4) & 1) === 0 ? 'rock_0' : 'rock_1';
}

/** Continuous visual sprite scale across stump -> sapling -> young -> growing -> mature. */
export function getTreeVisualScale(tree: TreeRecord): number {
  switch (tree.stage) {
    case 'stump':
      return 0.88;
    case 'sapling': {
      const t = Math.max(0, Math.min(1, tree.growthTicks / TREE_YOUNG_TICKS));
      return 0.66 + t * 0.28;
    }
    case 'young': {
      const t = Math.max(
        0,
        Math.min(1, (tree.growthTicks - TREE_YOUNG_TICKS) / (TREE_GROWING_TICKS - TREE_YOUNG_TICKS)),
      );
      return 0.54 + t * 0.18;
    }
    case 'growing': {
      const t = Math.max(
        0,
        Math.min(1, (tree.growthTicks - TREE_GROWING_TICKS) / (TREE_MATURE_TICKS - TREE_GROWING_TICKS)),
      );
      return 0.72 + t * 0.18;
    }
    case 'mature':
    default:
      return 1.0;
  }
}

/** Visual stage & shrinking scale for a finite stone boulder deposit. */
export function getStoneDepositVisual(deposit: StoneDeposit): StoneVisual | null {
  if (deposit.remaining <= 0) return null;
  const ratio = Math.max(0, Math.min(1, deposit.remaining / Math.max(1, deposit.maxAmount)));
  if (deposit.variant === 'mossy_stones') {
    return {
      spriteKey: 'mossy_stones',
      scaleX: 0.44 + 0.56 * ratio,
      scaleY: 0.40 + 0.60 * ratio,
      anchorY: 0.74,
    };
  }
  if (ratio > 0.68) {
    const t = (ratio - 0.68) / 0.32;
    return {
      spriteKey: deposit.variant,
      scaleX: 0.88 + 0.12 * t,
      scaleY: 0.84 + 0.16 * t,
      anchorY: 0.78,
    };
  }
  if (ratio > 0.36) {
    const t = (ratio - 0.36) / 0.32;
    return {
      spriteKey: 'rock_0',
      scaleX: 0.68 + 0.16 * t,
      scaleY: 0.62 + 0.18 * t,
      anchorY: 0.78,
    };
  }
  const t = ratio / 0.36;
  return {
    spriteKey: 'mossy_stones',
    scaleX: 0.42 + 0.24 * t,
    scaleY: 0.38 + 0.22 * t,
    anchorY: 0.74,
  };
}

function isWaterOrMountain(terrain: Terrain): boolean {
  return (
    terrain === Terrain.Water ||
    terrain === Terrain.DeepWater ||
    terrain === Terrain.Mountain ||
    terrain === Terrain.Snow
  );
}

/** Tracks dynamic tree lifecycle (saplings, growth, stumps, clearing) and finite stone boulders. */
export class WorldResourceState {
  public readonly width: number;
  public readonly height: number;
  private trees = new Map<number, TreeRecord>();
  private clearedTreeTiles = new Set<number>();
  private stones = new Map<number, StoneDeposit>();
  private depletedStoneTiles = new Set<number>();

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  private inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && tx < this.width && ty >= 0 && ty < this.height;
  }

  private key(tx: number, ty: number): number {
    return ty * this.width + tx;
  }

  getTreeAt(map: WorldMapLike, tx: number, ty: number): TreeRecord | null {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.inBounds(ix, iy)) return null;
    const tile = map.get(ix, iy);
    if (!tile || isWaterOrMountain(tile.terrain)) return null;

    const k = this.key(ix, iy);
    const tracked = this.trees.get(k);
    if (tracked) return tracked;
    if (this.clearedTreeTiles.has(k)) return null;

    if (tile.terrain === Terrain.Forest) {
      const kind = getNaturalForestTreeKind(ix, iy);
      if (kind) {
        return {
          x: ix,
          y: iy,
          kind,
          stage: 'mature',
          growthTicks: TREE_MATURE_TICKS,
          stumpTicks: 0,
          ...computeTreeJitter(ix, iy),
        };
      }
    }
    return null;
  }

  /** Fell a mature tree, leaving a decaying stump and marking the natural slot cleared. */
  fellTree(
    map: WorldMapLike,
    tx: number,
    ty: number,
  ): { kind: TreeSpecies; trunkX: number; trunkY: number } | null {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const tree = this.getTreeAt(map, ix, iy);
    if (!tree || tree.stage !== 'mature') return null;

    const k = this.key(ix, iy);
    this.trees.set(k, {
      ...tree,
      stage: 'stump',
      growthTicks: 0,
      stumpTicks: STUMP_DECAY_TICKS,
    });
    this.clearedTreeTiles.add(k);
    return { kind: tree.kind, trunkX: tree.trunkX, trunkY: tree.trunkY };
  }

  canPlantSapling(map: WorldMapLike, tx: number, ty: number, ownerId = 0): boolean {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.inBounds(ix, iy)) return false;
    const tile = map.get(ix, iy);
    if (!tile || (tile.terrain !== Terrain.Grass && tile.terrain !== Terrain.Forest)) {
      return false;
    }
    if (ownerId > 0 && tile.territory !== 0 && tile.territory !== ownerId) {
      return false;
    }
    if (map.isBlockedByBuilding?.(ix, iy)) return false;
    if (map.isNearBuildingEaves?.(ix, iy)) return false;
    if ((map.getRoadSpeedMultiplier?.(ix, iy) ?? 1.0) > 1.05) return false;
    if (this.getTreeAt(map, ix, iy) !== null) return false;
    if (this.getStoneAt(map, ix, iy) !== null) return false;
    return true;
  }

  plantSapling(map: WorldMapLike, tx: number, ty: number, ownerId = 0): TreeRecord | null {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.canPlantSapling(map, ix, iy, ownerId)) return null;

    const k = this.key(ix, iy);
    const kind =
      getNaturalForestTreeKind(ix, iy) ??
      TEMPERATE_SPECIES[Math.abs(ix * 13 + iy * 7) % TEMPERATE_SPECIES.length];
    const rec: TreeRecord = {
      x: ix,
      y: iy,
      kind,
      stage: 'sapling',
      growthTicks: 0,
      stumpTicks: 0,
      ...computeTreeJitter(ix, iy),
    };
    this.clearedTreeTiles.delete(k);
    this.trees.set(k, rec);
    return rec;
  }

  getStoneAt(map: WorldMapLike, tx: number, ty: number): StoneDeposit | null {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.inBounds(ix, iy)) return null;
    const tile = map.get(ix, iy);
    if (!tile) return null;

    const k = this.key(ix, iy);
    const tracked = this.stones.get(k);
    if (tracked) return tracked.remaining > 0 ? tracked : null;
    if (this.depletedStoneTiles.has(k)) return null;

    if (tile.terrain === Terrain.Mountain && isNaturalMountainBoulder(ix, iy)) {
      return {
        x: ix,
        y: iy,
        variant: getNaturalMountainBoulderVariant(ix, iy),
        remaining: MOUNTAIN_BOULDER_AMOUNT,
        maxAmount: MOUNTAIN_BOULDER_AMOUNT,
      };
    }
    return null;
  }

  placeStoneDeposit(
    tx: number,
    ty: number,
    maxAmount = MEADOW_BOULDER_AMOUNT,
    variant: StoneVariant = 'rock_0',
  ): void {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.inBounds(ix, iy) || maxAmount <= 0) return;
    const k = this.key(ix, iy);
    this.depletedStoneTiles.delete(k);
    this.stones.set(k, {
      x: ix,
      y: iy,
      variant,
      remaining: Math.floor(maxAmount),
      maxAmount: Math.floor(maxAmount),
    });
  }

  quarryStone(
    map: WorldMapLike,
    tx: number,
    ty: number,
    amount = 1,
  ): { extracted: number; remaining: number; maxAmount: number; depleted: boolean } | null {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const existing = this.getStoneAt(map, ix, iy);
    if (!existing || existing.remaining <= 0) return null;

    const take = Math.max(1, Math.floor(amount));
    const extracted = Math.min(take, existing.remaining);
    const remaining = existing.remaining - extracted;
    const k = this.key(ix, iy);

    if (remaining <= 0) {
      this.stones.delete(k);
      this.depletedStoneTiles.add(k);
    } else {
      this.stones.set(k, { ...existing, remaining });
    }
    return {
      extracted,
      remaining,
      maxAmount: existing.maxAmount,
      depleted: remaining <= 0,
    };
  }

  /** Return true when a dynamic non-mountain tree/stump/boulder blocks construction on this tile. */
  hasBlockingObject(map: WorldMapLike, tx: number, ty: number): boolean {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.inBounds(ix, iy)) return false;
    const tile = map.get(ix, iy);
    if (!tile || tile.terrain === Terrain.Mountain || tile.terrain === Terrain.Snow) {
      return false;
    }
    const k = this.key(ix, iy);
    if (this.trees.has(k)) return true;
    const st = this.stones.get(k);
    return st !== undefined && st.remaining > 0;
  }

  onTerrainChanged(tx: number, ty: number, terrain: Terrain): void {
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!this.inBounds(ix, iy)) return;
    const k = this.key(ix, iy);
    if (terrain === Terrain.Forest) {
      this.clearedTreeTiles.delete(k);
    } else if (terrain === Terrain.Mountain) {
      this.depletedStoneTiles.delete(k);
      this.trees.delete(k);
    } else if (terrain === Terrain.Water || terrain === Terrain.DeepWater) {
      this.trees.delete(k);
      this.stones.delete(k);
    }
  }

  tick(map: WorldMapLike): void {
    for (const [k, rec] of this.trees.entries()) {
      const tile = map.get(rec.x, rec.y);
      if (!tile || isWaterOrMountain(tile.terrain) || map.isBlockedByBuilding?.(rec.x, rec.y)) {
        this.trees.delete(k);
        continue;
      }

      if (rec.stage === 'stump') {
        rec.stumpTicks--;
        if (rec.stumpTicks <= 0) {
          this.trees.delete(k);
          this.clearedTreeTiles.add(k);
          if (tile.terrain === Terrain.Forest) {
            tile.terrain = Terrain.Grass;
          }
        }
      } else if (rec.stage !== 'mature') {
        rec.growthTicks++;
        if (rec.growthTicks >= TREE_MATURE_TICKS) {
          rec.stage = 'mature';
          if (tile.terrain === Terrain.Grass) {
            tile.terrain = Terrain.Forest;
          }
        } else if (rec.growthTicks >= TREE_GROWING_TICKS) {
          rec.stage = 'growing';
        } else if (rec.growthTicks >= TREE_YOUNG_TICKS) {
          rec.stage = 'young';
        }
      }
    }
  }

  serialize(): SerializedWorldResources {
    const trees = Array.from(this.trees.values()).map((t) => ({
      x: t.x,
      y: t.y,
      kind: t.kind,
      stage: t.stage,
      growthTicks: t.growthTicks,
      stumpTicks: t.stumpTicks,
    }));
    const stones = Array.from(this.stones.values()).map((s) => ({
      x: s.x,
      y: s.y,
      variant: s.variant,
      remaining: s.remaining,
      maxAmount: s.maxAmount,
    }));
    return {
      trees,
      clearedTreeTiles: Array.from(this.clearedTreeTiles),
      stones,
      depletedStoneTiles: Array.from(this.depletedStoneTiles),
    };
  }

  deserialize(data: unknown): void {
    this.trees.clear();
    this.clearedTreeTiles.clear();
    this.stones.clear();
    this.depletedStoneTiles.clear();
    if (!data || typeof data !== 'object') return;
    const raw = data as Partial<SerializedWorldResources>;

    if (Array.isArray(raw.clearedTreeTiles)) {
      for (const k of raw.clearedTreeTiles) {
        if (typeof k === 'number' && Number.isInteger(k) && k >= 0 && k < this.width * this.height) {
          this.clearedTreeTiles.add(k);
        }
      }
    }
    if (Array.isArray(raw.trees)) {
      for (const t of raw.trees) {
        if (!t || typeof t !== 'object') continue;
        const x = Math.floor(Number(t.x));
        const y = Math.floor(Number(t.y));
        if (!this.inBounds(x, y)) continue;
        const kind: TreeSpecies = VALID_SPECIES.has(t.kind) ? t.kind : 'oak';
        const stage: TreeStage = VALID_STAGES.has(t.stage) ? t.stage : 'sapling';
        this.trees.set(this.key(x, y), {
          x,
          y,
          kind,
          stage,
          growthTicks: Math.max(0, Math.floor(Number(t.growthTicks) || 0)),
          stumpTicks: Math.max(0, Math.floor(Number(t.stumpTicks) || 0)),
          ...computeTreeJitter(x, y),
        });
      }
    }
    if (Array.isArray(raw.depletedStoneTiles)) {
      for (const k of raw.depletedStoneTiles) {
        if (typeof k === 'number' && Number.isInteger(k) && k >= 0 && k < this.width * this.height) {
          this.depletedStoneTiles.add(k);
        }
      }
    }
    if (Array.isArray(raw.stones)) {
      for (const s of raw.stones) {
        if (!s || typeof s !== 'object') continue;
        const x = Math.floor(Number(s.x));
        const y = Math.floor(Number(s.y));
        if (!this.inBounds(x, y)) continue;
        const maxAmount = Math.max(1, Math.floor(Number(s.maxAmount) || MEADOW_BOULDER_AMOUNT));
        const remaining = Math.max(0, Math.min(maxAmount, Math.floor(Number(s.remaining) || 0)));
        if (remaining <= 0) continue;
        const variant: StoneVariant = VALID_STONE_VARIANTS.has(s.variant) ? s.variant : 'rock_0';
        this.stones.set(this.key(x, y), { x, y, variant, remaining, maxAmount });
      }
    }
  }
}
