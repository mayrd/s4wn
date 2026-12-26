/**
 * S4WN TypeScript - Game Map Module
 *
 * Migrated from engine/src/map.rs terrain data.
 */

import { Terrain } from './types';
import { BuildingType, ResourceType } from '../economy/types';
import { UnitKind } from './types';
import { Economy } from './Economy';
import { UnitManager } from './UnitManager';
import { Unit } from './Unit';
import { WorldResourceState } from './WorldResources';

export type MapKind = 'demo' | 'tutorial';

export interface Tile {
  terrain: Terrain;
  elevation: number;
  resource: ResourceType | null;
  visibility: number;
  territory: number; // player_id (0=neutral)
}

export interface TilePosition {
  x: number;
  y: number;
}

export class Map {
  static readonly ELEVATION_SCALE = 0.6;
  width: number;
  height: number;
  tiles: Tile[][];
  explored: boolean[][];
  kind: MapKind;
  worldResources: WorldResourceState;

  constructor(width: number, height: number, kind: MapKind = 'demo') {
    this.width = width;
    this.height = height;
    this.kind = kind;
    this.tiles = [];
    this.explored = Array.from({ length: height }, () => Array<boolean>(width).fill(false));
    this.worldResources = new WorldResourceState(width, height);
    if (kind === 'tutorial') {
      this.generateTutorial();
    } else {
      this.generateDemo();
    }
  }

  /**
   * Bilinearly interpolated world Y height at continuous (x, z) coordinates.
   * Shared single source of truth for terrain, buildings, units, trees, and picking.
   */
  getHeightAt(x: number, z: number): number {
    const cx = Math.max(0, Math.min(this.width - 1, x));
    const cz = Math.max(0, Math.min(this.height - 1, z));
    const x0 = Math.floor(cx);
    const z0 = Math.floor(cz);
    const x1 = Math.min(this.width - 1, x0 + 1);
    const z1 = Math.min(this.height - 1, z0 + 1);
    const fx = cx - x0;
    const fz = cz - z0;

    const e00 = this.tiles[z0]?.[x0]?.elevation ?? 0;
    const e10 = this.tiles[z0]?.[x1]?.elevation ?? e00;
    const e01 = this.tiles[z1]?.[x0]?.elevation ?? e00;
    const e11 = this.tiles[z1]?.[x1]?.elevation ?? e00;

    const top = e00 + (e10 - e00) * fx;
    const bottom = e01 + (e11 - e01) * fx;
    return (top + (bottom - top) * fz) * Map.ELEVATION_SCALE;
  }

  isExplored(x: number, y: number): boolean {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
    return this.explored[y]?.[x] ?? false;
  }

  get(x: number, y: number): Tile | undefined {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return undefined;
    }
    return this.tiles[y]?.[x];
  }

  setTerrain(x: number, y: number, terrain: Terrain): boolean {
    const tile = this.get(x, y);
    if (!tile) return false;
    tile.terrain = terrain;
    this.worldResources.onTerrainChanged(x, y, terrain);
    return true;
  }

  setElevation(x: number, y: number, elevation: number): boolean {
    const tile = this.get(x, y);
    if (!tile) return false;
    tile.elevation = elevation;
    return true;
  }

  private buildingBlockers = new Set<string>();
  private buildingEaves = new Set<string>();

  /** Sync impassable building footprints and soft 1-tile perimeter eaves into the map obstacle sets. */
  syncBuildingBlockers(buildings: ReadonlyArray<{ x: number; y: number; hp: number; radius?: number }>): void {
    this.buildingBlockers.clear();
    this.buildingEaves.clear();
    for (const b of buildings) {
      if (b.hp <= 0) continue;
      const r = b.radius ?? 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const tx = Math.round(b.x) + dx;
          const ty = Math.round(b.y) + dy;
          if (tx >= 0 && tx < this.width && ty >= 0 && ty < this.height) {
            this.buildingBlockers.add(`${tx},${ty}`);
          }
        }
      }
    }
    for (const b of buildings) {
      if (b.hp <= 0) continue;
      const er = (b.radius ?? 0) + 1;
      for (let dy = -er; dy <= er; dy++) {
        for (let dx = -er; dx <= er; dx++) {
          const tx = Math.round(b.x) + dx;
          const ty = Math.round(b.y) + dy;
          if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) continue;
          const key = `${tx},${ty}`;
          if (!this.buildingBlockers.has(key)) {
            this.buildingEaves.add(key);
          }
        }
      }
    }
  }

  isBlockedByBuilding(x: number, y: number): boolean {
    return this.buildingBlockers.has(`${Math.round(x)},${Math.round(y)}`);
  }

  isNearBuildingEaves(x: number, y: number): boolean {
    return this.buildingEaves.has(`${Math.round(x)},${Math.round(y)}`);
  }

  isBuildable(x: number, y: number): boolean {
    const tile = this.get(x, y);
    if (!tile) return false;
    const terrain = tile.terrain;
    // Water, DeepWater, Swamp, and Forest are not buildable (Forest is for Woodcutters)
    if (
      terrain === Terrain.Water ||
      terrain === Terrain.DeepWater ||
      terrain === Terrain.Swamp ||
      terrain === Terrain.Forest
    ) {
      return false;
    }
    if (this.worldResources.hasBlockingObject(this, x, y)) {
      return false;
    }
    return true;
  }

  isPassable(x: number, y: number): boolean {
    const tile = this.get(x, y);
    if (!tile) return false;
    if (this.isBlockedByBuilding(x, y)) return false;
    // Mountains and Snow are not passable
    return tile.terrain !== Terrain.Mountain && tile.terrain !== Terrain.Snow;
  }

  updateTerritory(nationId: number, influencePoints: Array<{ x: number; y: number; radius: number }>): void {
    this.updateMultiTerritory(influencePoints.map(p => ({ ...p, nationId })));
  }

  /**
   * Recompute territory ownership across multiple nations simultaneously.
   * When multiple sources overlap, the closest influence source wins.
   */
  updateMultiTerritory(sources: Array<{ x: number; y: number; radius: number; nationId: number }>): void {
    const bestDist = new Float32Array(this.width * this.height);
    bestDist.fill(Infinity);

    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        this.tiles[y][x].territory = 0;
      }
    }

    for (const point of sources) {
      const r = point.radius;
      const startX = Math.max(0, Math.floor(point.x - r));
      const endX = Math.min(this.width - 1, Math.ceil(point.x + r));
      const startY = Math.max(0, Math.floor(point.y - r));
      const endY = Math.min(this.height - 1, Math.ceil(point.y + r));

      for (let y = startY; y <= endY; y++) {
        for (let x = startX; x <= endX; x++) {
          const dist = Math.sqrt((x - point.x) ** 2 + (y - point.y) ** 2);
          const idx = y * this.width + x;
          if (dist <= r && dist < bestDist[idx]) {
            bestDist[idx] = dist;
            this.tiles[y][x].territory = point.nationId;
          }
        }
      }
    }
  }

  /** Optional road/footpath preference resolver attached by GameLoop for path convergence. */
  public roadSpeedResolver: ((x: number, y: number) => number) | null = null;

  getRoadSpeedMultiplier(x: number, y: number): number {
    return this.roadSpeedResolver ? this.roadSpeedResolver(x, y) : 1.0;
  }

  speedMultiplier(x: number, y: number): number {
    const tile = this.get(x, y);
    if (!tile) return 1.0;

    switch (tile.terrain) {
      case Terrain.Water:
      case Terrain.DeepWater:
        return 0.5; // Swimming is slow
      case Terrain.Forest:
        return 0.8; // Forest is somewhat slow
      case Terrain.Desert:
      case Terrain.Swamp:
        return 0.7; // Difficult terrain
      default:
        return 1.0;
    }
  }

  getVisibility(x: number, y: number): number {
    const tile = this.get(x, y);
    return tile?.visibility ?? 0;
  }

  computeVisibility(sources: Array<{ x: number; y: number; radius: number }>): void {
    // Reset current-frame visibility
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        this.tiles[y][x].visibility = 0;
      }
    }

    // Compute visibility from each source and mark explored tiles
    for (const source of sources) {
      const startX = Math.max(0, Math.floor(source.x - source.radius));
      const endX = Math.min(this.width - 1, Math.ceil(source.x + source.radius));
      const startY = Math.max(0, Math.floor(source.y - source.radius));
      const endY = Math.min(this.height - 1, Math.ceil(source.y + source.radius));

      for (let y = startY; y <= endY; y++) {
        for (let x = startX; x <= endX; x++) {
          const dist = Math.sqrt((x - source.x) ** 2 + (y - source.y) ** 2);
          if (dist <= source.radius) {
            const vis = 1 - dist / source.radius;
            if (vis > this.tiles[y][x].visibility) {
              this.tiles[y][x].visibility = vis;
            }
            if (vis > 0.05 && this.explored[y]) {
              this.explored[y][x] = true;
            }
          }
        }
      }
    }
  }

  /**
   * Ensure every tile owned by a visible player (plus a `margin`-tile Chebyshev
   * 8-neighborhood buffer outside the border) is both visible and explored so
   * territory border lines and corners are always clearly visible outside fog of war.
   */
  revealTerritoryWithMargin(
    isVisibleOwner: (ownerId: number) => boolean,
    margin = 1,
  ): void {
    const pad = Math.max(0, Math.floor(margin));
    for (let y = 0; y < this.height; y++) {
      const row = this.tiles[y];
      const expRowSelf = this.explored[y];
      for (let x = 0; x < this.width; x++) {
        const ownerId = row[x].territory;
        if (ownerId <= 0 || !isVisibleOwner(ownerId)) continue;

        if (row[x].visibility < 0.5) row[x].visibility = 0.5;
        if (expRowSelf) expRowSelf[x] = true;

        if (pad === 0) continue;

        const minY = Math.max(0, y - pad);
        const maxY = Math.min(this.height - 1, y + pad);
        const minX = Math.max(0, x - pad);
        const maxX = Math.min(this.width - 1, x + pad);
        for (let ny = minY; ny <= maxY; ny++) {
          const nRow = this.tiles[ny];
          const expRow = this.explored[ny];
          for (let nx = minX; nx <= maxX; nx++) {
            if (nRow[nx].visibility < 0.35) nRow[nx].visibility = 0.35;
            if (expRow) expRow[nx] = true;
          }
        }
      }
    }
  }

  setAllVisible(): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        this.tiles[y][x].visibility = 1.0;
        if (this.explored[y]) {
          this.explored[y][x] = true;
        }
      }
    }
  }

  /* ── Map Generators ──────────────────────────────────────────── */

  private makeTile(terrain: Terrain, elevation: number): Tile {
    return { terrain, elevation, resource: null, visibility: 0, territory: 0 };
  }

  /**
   * Default map: a continent surrounded by an ocean border, with a small
   * central lake, mountains, forests and a few hills for relief.
   */
  private generateDemo(): void {
    const seed = 42; // Deterministic
    const W = this.width;
    const H = this.height;

    for (let y = 0; y < H; y++) {
      this.tiles[y] = [];
      for (let x = 0; x < W; x++) {
        const cx = W / 2;
        const cy = H / 2;
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const edgeDist = Math.min(x, y, W - 1 - x, H - 1 - y);

        const noise1 = Math.sin(x * 0.3 + seed) * Math.cos(y * 0.3 + seed + 1);
        const noise2 = Math.sin(x * 0.15 - y * 0.15) * Math.cos(x * 0.1 + y * 0.2);
        const noiseVal = (noise1 + noise2) * 0.5; // ~[-1, 1]

        let terrain: Terrain;
        let elevation = 0;

        // Ocean border (island feeling): deep water at the very edge, then
        // shallower water just inside it. Only applied to maps large enough
        // to leave a buildable interior (keeps small test maps fully land).
        const hasOcean = W >= 16 && H >= 16;
        if (hasOcean && edgeDist < 2) {
          terrain = Terrain.DeepWater;
          elevation = -2;
        } else if (hasOcean && edgeDist < 4) {
          terrain = Terrain.Water;
          elevation = -1;
        }
        // Central lake
        else if (dist < 3.45) {
          terrain = Terrain.Water;
          elevation = -1;
        }
        // Rings radiating from the centre
        else if (dist < 8) {
          terrain = noiseVal > 0.3 ? Terrain.Forest : Terrain.Grass;
        } else if (dist < 14) {
          if (noiseVal > 0.5) terrain = Terrain.Desert;
          else if (noiseVal < -0.5) {
            terrain = Terrain.Forest;
            elevation = 1;
          } else terrain = Terrain.Grass;
        } else if (dist < 20) {
          if (noiseVal > 0.6) {
            terrain = Terrain.Mountain;
            elevation = 3;
          } else if (noiseVal > 0.2) {
            terrain = Terrain.Grass;
            if (noiseVal > 0.4) elevation = 1;
          } else {
            terrain = Terrain.Forest;
          }
        } else if (dist < 24) {
          if (noiseVal > 0.7) {
            terrain = Terrain.Snow;
            elevation = 4;
          } else if (noiseVal > 0.3) {
            terrain = Terrain.Mountain;
            elevation = 3;
          } else {
            terrain = Terrain.Forest;
          }
        } else {
          terrain = noiseVal > 0.1 ? Terrain.Snow : Terrain.Mountain;
          elevation = terrain === Terrain.Snow ? 4 : 3;
        }

        this.tiles[y][x] = this.makeTile(terrain, elevation);
      }
    }
  }

  /**
   * Tutorial map: a friendly single island surrounded by ocean, with gentle
   * rolling hills, a couple of forests, a small lake and a clear buildable
   * plateau in the centre. Designed to teach the basics, not to be hostile.
   */
  private generateTutorial(): void {
    const seed = 7; // Deterministic, different layout from demo
    const W = this.width;
    const H = this.height;
    const cx = W / 2;
    const cy = H / 2;

    for (let y = 0; y < H; y++) {
      this.tiles[y] = [];
      for (let x = 0; x < W; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const edgeDist = Math.min(x, y, W - 1 - x, H - 1 - y);

        const noise1 = Math.sin(x * 0.27 + seed) * Math.cos(y * 0.27 + seed + 1);
        const noise2 = Math.sin(x * 0.13 - y * 0.11) * Math.cos(x * 0.09 + y * 0.17);
        const noiseVal = (noise1 + noise2) * 0.5; // ~[-1, 1]

        let terrain: Terrain;
        let elevation = 0;

        // Ocean border all around — the island sits in open sea.
        // Only on maps large enough to keep a buildable interior.
        const hasOcean = W >= 16 && H >= 16;
        if (hasOcean && edgeDist < 2) {
          terrain = Terrain.DeepWater;
          elevation = -2;
        } else if (hasOcean && edgeDist < 4) {
          terrain = Terrain.Water;
          elevation = -1;
        }
        // Small central lake (avoids the very centre so HQ has room)
        else if ((dx * dx) / 100 + (dy * dy) / 60 > 1 && dist < 10 && noiseVal > 0.2) {
          terrain = Terrain.Water;
          elevation = -1;
        }
        // Buildable heartland with gentle hills
        else if (dist < 18) {
          if (noiseVal > 0.45) {
            terrain = Terrain.Forest;
          } else if (noiseVal < -0.45) {
            // Rolling hill
            terrain = Terrain.Grass;
            elevation = 1 + Math.floor((Math.abs(noiseVal) - 0.45) * 6); // 1..3
          } else {
            terrain = Terrain.Grass;
          }
        }
        // Outer island rim: a few hills + forest, still land
        else if (dist < 30) {
          if (noiseVal > 0.55) {
            terrain = Terrain.Forest;
            elevation = 1;
          } else if (noiseVal < -0.5) {
            terrain = Terrain.Grass;
            elevation = 2;
          } else {
            terrain = Terrain.Grass;
          }
        }
        // Everything that somehow remains becomes shoreline grass
        else {
          terrain = Terrain.Grass;
        }

        this.tiles[y][x] = this.makeTile(terrain, elevation);
      }
    }
  }

  /**
   * Spawn the enemy outpost required by the tutorial's final combat step.
   * Places an enemy castle and a lone guard in the far upper corner of the
   * map and claims a small patch of enemy territory around it. The tutorial's
   * combat step references these pre-placed entities rather than creating them
   * at runtime, so the enemy is visible from the start of the mission.
   *
   * @returns the id of the spawned enemy guard unit (or -1 if spawn failed).
   */
  spawnTutorialEnemies(economy: Economy, unitManager: UnitManager): number {
    const ex = this.width - 5;
    const ey = this.height - 5;

    // Claim a small enemy territory patch around the outpost BEFORE placing
    // the castle, since tryPlaceBuilding requires the tile to be owned.
    this.updateTerritory(2, [{ x: ex, y: ey, radius: 8 }]);

    const enemyCastle = economy.tryPlaceBuilding(BuildingType.Castle, ex, ey, this, 2);
    if (enemyCastle) {
      enemyCastle.constructionProgress = 1.0;
      enemyCastle.isActive = true;
    }

    const guard = new Unit(unitManager.nextUnitId++, UnitKind.Swordsman, ex - 1, ey - 1);
    unitManager.units.push(guard);
    return guard.id;
  }

   /**
    * Initialize player starting conditions for the tutorial:
    * - Claims territory around the starting castle position
    * - Spawns initial settlers to work buildings
    * - Adds starting resource stock for building construction
    */
   setupTutorialPlayer(economy: Economy, unitManager: UnitManager): void {
    const cx = Math.floor(this.width / 2);
    const cy = Math.floor(this.height / 2);
    // Claim player territory around the starting castle (without wiping enemy territory)
    const r = 15;
    const startX = Math.max(0, Math.floor(cx - r));
    const endX = Math.min(this.width - 1, Math.ceil(cx + r));
    const startY = Math.max(0, Math.floor(cy - r));
    const endY = Math.min(this.height - 1, Math.ceil(cy + r));
    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
        if (dist <= r) {
          if (this.tiles[y][x].territory === 0) {
            this.tiles[y][x].territory = 1;
          }
        }
      }
    }

    // Initialize starting resources (more than default for tutorial)
    economy.resources[ResourceType.Wood] = 50;
    economy.resources[ResourceType.Stone] = 30;
    economy.resources[ResourceType.Grain] = 20;
    economy.resources[ResourceType.Fish] = 10;

    // Spawn 3 initial settlers NE of the castle (offset so they don't share
    // the castle's 2×2 tile footprint).
    const settlerSpawnX = cx + 2;
    const settlerSpawnY = cy - 2;
    for (let i = 0; i < 3; i++) {
      const sx = settlerSpawnX + (i % 2);
      const sy = settlerSpawnY + Math.floor(i / 2);
      const settler = new Unit(unitManager.nextUnitId++, UnitKind.Settler, sx, sy);
      unitManager.units.push(settler);
    }
  }

  /* ── Save / Load ─────────────────────────────────────────── */

  toJSON(): object {
    let exploredBits = '';
    for (let y = 0; y < this.height; y++) {
      const row = this.explored[y];
      for (let x = 0; x < this.width; x++) {
        exploredBits += row?.[x] ? '1' : '0';
      }
    }
    return {
      width: this.width,
      height: this.height,
      kind: this.kind,
      exploredBits,
      worldResources: this.worldResources.serialize(),
      tiles: this.tiles.map(row => row.map(t => ({
        terrain: t.terrain,
        elevation: t.elevation,
        resource: t.resource,
        visibility: t.visibility,
        territory: t.territory,
      }))),
    };
  }

  static fromJSON(data: any): Map {
    const width = Math.max(1, Math.min(256, Math.round(Number(data?.width) || 64)));
    const height = Math.max(1, Math.min(256, Math.round(Number(data?.height) || 64)));
    const kind: MapKind = data?.kind === 'tutorial' ? 'tutorial' : 'demo';
    const m = new Map(width, height, kind);
    const tiles = Array.isArray(data?.tiles) ? data.tiles : [];
    const bits = typeof data?.exploredBits === 'string' ? data.exploredBits : null;
    // Overwrite generated tiles with saved data
    for (let y = 0; y < height; y++) {
      const row = Array.isArray(tiles[y]) ? tiles[y] : null;
      for (let x = 0; x < width; x++) {
        const t = row?.[x];
        if (t && typeof t === 'object') {
          const vis = typeof t.visibility === 'number' && Number.isFinite(t.visibility) ? t.visibility : 0;
          m.tiles[y][x] = {
            terrain: typeof t.terrain === 'string' && t.terrain.length > 0 ? (t.terrain as Terrain) : Terrain.Grass,
            elevation: typeof t.elevation === 'number' && Number.isFinite(t.elevation) ? t.elevation : 0,
            resource: t.resource ?? null,
            visibility: vis,
            territory: typeof t.territory === 'number' ? t.territory : 0,
          };
          if (bits && bits.length === width * height) {
            m.explored[y][x] = bits[y * width + x] === '1';
          } else if (vis > 0.05) {
            m.explored[y][x] = true;
          }
        }
      }
    }
    if (data?.worldResources) {
      m.worldResources.deserialize(data.worldResources);
    }
    return m;
  }
}

// Export Terrain for backward compatibility
export { Terrain };