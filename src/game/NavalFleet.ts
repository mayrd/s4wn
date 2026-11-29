/**
 * S4WN v2 — Naval Warfare & Ferry Transport Fleet
 *
 * Pure simulation module (zero Babylon.js imports).
 * Extends coastal Shipyards with playable Warships & Ferry Ships:
 * - Warships patrol coastal waters and bombard enemy coastal units & buildings (range 9).
 * - Ferry Ships board up to 4 military units at a friendly shore and disembark them on target shores.
 */

import { BuildingType, ResourceType } from '../economy/types';
import { BuildingData, Economy } from './Economy';
import { Map as GameMap } from './Map';
import { Unit } from './Unit';
import { Terrain, UnitState } from './types';

export type VesselKind = 'warship' | 'ferry';

export interface NavalVessel {
  id: number;
  kind: VesselKind;
  ownerId: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  hp: number;
  maxHp: number;
  fireCooldown: number;
  boardedUnitIds: number[];
}

export interface NavalVolleyEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export const FERRY_CAPACITY = 4;
export const WARSHIP_RANGE = 9.0;
export const WARSHIP_DAMAGE = 24;
export const WARSHIP_FIRE_INTERVAL = 28;

export class NavalFleet {
  private vessels: NavalVessel[] = [];
  private nextId = 5000;
  public recentVolleys: NavalVolleyEvent[] = [];

  getVessels(): readonly NavalVessel[] {
    return this.vessels;
  }

  /** Commission a Warship (4 Planks + 2 Iron) or Ferry (4 Planks + 1 Tool) at a completed Shipyard. */
  commissionVessel(
    kind: VesselKind,
    shipyard: BuildingData,
    map: GameMap,
    economy: Economy,
    ownerId = 1,
  ): { ok: boolean; vessel?: NavalVessel; reason?: string } {
    if (shipyard.kind !== BuildingType.Shipyard && shipyard.kind !== BuildingType.LandingDock) {
      return { ok: false, reason: 'Requires a completed Shipyard or Landing Dock' };
    }
    if (shipyard.constructionProgress < 1.0 || shipyard.hp <= 0) {
      return { ok: false, reason: 'Shipyard is not complete yet' };
    }

    const plankCost = 4;
    if (economy.getResource(ResourceType.Planks) < plankCost) {
      return { ok: false, reason: 'Needs 4 Planks' };
    }
    if (kind === 'warship') {
      if (economy.getResource(ResourceType.IronIngots) < 2) {
        return { ok: false, reason: 'Warship needs 4 Planks & 2 Iron Ingots' };
      }
      economy.removeResource(ResourceType.Planks, plankCost);
      economy.removeResource(ResourceType.IronIngots, 2);
    } else {
      if (economy.getResource(ResourceType.Tools) < 1) {
        return { ok: false, reason: 'Ferry needs 4 Planks & 1 Tool' };
      }
      economy.removeResource(ResourceType.Planks, plankCost);
      economy.removeResource(ResourceType.Tools, 1);
    }

    const water = this.findNearestWaterTile(shipyard.x, shipyard.y, map);
    const maxHp = kind === 'warship' ? 280 : 220;
    const vessel: NavalVessel = {
      id: this.nextId++,
      kind,
      ownerId,
      x: water.x,
      y: water.y,
      targetX: water.x,
      targetY: water.y,
      hp: maxHp,
      maxHp,
      fireCooldown: 0,
      boardedUnitIds: [],
    };
    this.vessels.push(vessel);
    return { ok: true, vessel };
  }

  /** Order a vessel to sail toward water coordinates (tx, ty). */
  orderSail(vesselId: number, tx: number, ty: number, map: GameMap): boolean {
    const v = this.vessels.find((s) => s.id === vesselId);
    if (!v) return false;
    const water = this.findNearestWaterTile(tx, ty, map);
    v.targetX = water.x;
    v.targetY = water.y;
    return true;
  }

  /** Board up to FERRY_CAPACITY friendly military units standing near a Ferry. */
  boardUnits(vesselId: number, units: ReadonlyArray<Unit>): number {
    const ferry = this.vessels.find((s) => s.id === vesselId && s.kind === 'ferry');
    if (!ferry) return 0;

    let boarded = 0;
    for (const u of units) {
      if (ferry.boardedUnitIds.length >= FERRY_CAPACITY) break;
      if (!u.isAlive() || !u.canFight() || u.ownerId !== ferry.ownerId) continue;
      if (ferry.boardedUnitIds.includes(u.id)) continue;
      if (Math.hypot(u.x - ferry.x, u.y - ferry.y) <= 5.5) {
        ferry.boardedUnitIds.push(u.id);
        u.isInsideBuilding = true;
        u.path = null;
        u.state = UnitState.Idle;
        u.x = ferry.x;
        u.y = ferry.y;
        boarded++;
      }
    }
    return boarded;
  }

  /** Disembark all boarded units onto the nearest passable land tile beside the Ferry. */
  disembarkUnits(vesselId: number, units: ReadonlyArray<Unit>, map: GameMap): number {
    const ferry = this.vessels.find((s) => s.id === vesselId && s.kind === 'ferry');
    if (!ferry || ferry.boardedUnitIds.length === 0) return 0;

    const shore = this.findNearestLandTile(ferry.x, ferry.y, map);
    let unloaded = 0;
    for (const uid of ferry.boardedUnitIds) {
      const u = units.find((unit) => unit.id === uid);
      if (u && u.isAlive()) {
        u.isInsideBuilding = false;
        u.x = shore.x + (unloaded % 2) * 0.4;
        u.y = shore.y + Math.floor(unloaded / 2) * 0.4;
        unloaded++;
      }
    }
    ferry.boardedUnitIds = [];
    return unloaded;
  }

  /** Advance vessel movement, Warship coastal bombardment, and Ferry passenger sync. */
  tick(map: GameMap, economy: Economy, units: ReadonlyArray<Unit>): void {
    this.recentVolleys = [];

    for (const v of this.vessels) {
      if (v.hp <= 0) continue;

      // 1. Move smoothly toward target water position
      const dx = v.targetX - v.x;
      const dy = v.targetY - v.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.25) {
        const step = Math.min(dist, v.kind === 'warship' ? 0.22 : 0.18);
        const nx = v.x + (dx / dist) * step;
        const ny = v.y + (dy / dist) * step;
        const t = map.get(Math.round(nx), Math.round(ny));
        if (t && (t.terrain === Terrain.Water || t.terrain === Terrain.DeepWater)) {
          v.x = nx;
          v.y = ny;
        } else {
          // Reached coastline — stop sailing
          v.targetX = v.x;
          v.targetY = v.y;
        }
      }

      // 2. Sync boarded Ferry passengers with vessel position
      if (v.kind === 'ferry' && v.boardedUnitIds.length > 0) {
        for (const uid of v.boardedUnitIds) {
          const u = units.find((unit) => unit.id === uid);
          if (u && u.isAlive()) {
            u.x = v.x;
            u.y = v.y;
          }
        }
        // Auto-disembark upon arriving at target shore
        if (dist <= 0.35) {
          const shore = this.findNearestLandTile(v.x, v.y, map);
          if (Math.hypot(shore.x - v.x, shore.y - v.y) <= 3.5) {
            this.disembarkUnits(v.id, units, map);
          }
        }
      }

      // 3. Warship coastal cannon bombardment (targets enemy units, then enemy buildings)
      if (v.kind === 'warship') {
        if (v.fireCooldown > 0) {
          v.fireCooldown--;
        } else {
          let fired = false;
          for (const enemy of units) {
            if (!enemy.isAlive() || enemy.ownerId === v.ownerId || enemy.ownerId === 0) continue;
            if (Math.hypot(enemy.x - v.x, enemy.y - v.y) <= WARSHIP_RANGE) {
              enemy.takeDamage(WARSHIP_DAMAGE);
              this.recentVolleys.push({ fromX: v.x, fromY: v.y, toX: enemy.x, toY: enemy.y });
              v.fireCooldown = WARSHIP_FIRE_INTERVAL;
              fired = true;
              break;
            }
          }
          if (!fired) {
            for (const b of economy.buildings) {
              if (b.hp <= 0 || b.ownerId === v.ownerId || b.ownerId === 0) continue;
              if (Math.hypot(b.x - v.x, b.y - v.y) <= WARSHIP_RANGE) {
                b.hp = Math.max(0, b.hp - WARSHIP_DAMAGE * 1.4);
                this.recentVolleys.push({ fromX: v.x, fromY: v.y, toX: b.x, toY: b.y });
                v.fireCooldown = WARSHIP_FIRE_INTERVAL;
                break;
              }
            }
          }
        }
      }
    }
  }

  private findNearestWaterTile(cx: number, cy: number, map: GameMap): { x: number; y: number } {
    let best = { x: Math.round(cx), y: Math.round(cy) };
    let bestDist = Infinity;
    for (let dy = -10; dy <= 10; dy++) {
      for (let dx = -10; dx <= 10; dx++) {
        const tx = Math.round(cx) + dx;
        const ty = Math.round(cy) + dy;
        const tile = map.get(tx, ty);
        if (tile && (tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater)) {
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            best = { x: tx, y: ty };
          }
        }
      }
    }
    return best;
  }

  private findNearestLandTile(cx: number, cy: number, map: GameMap): { x: number; y: number } {
    let best = { x: Math.round(cx), y: Math.round(cy) };
    let bestDist = Infinity;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const tx = Math.round(cx) + dx;
        const ty = Math.round(cy) + dy;
        const tile = map.get(tx, ty);
        if (
          tile &&
          tile.terrain !== Terrain.Water &&
          tile.terrain !== Terrain.DeepWater &&
          map.isPassable(tx, ty)
        ) {
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            best = { x: tx, y: ty };
          }
        }
      }
    }
    return best;
  }
}
