/**
 * S4WN Babylon.js/TypeScript - Territory Manager
 * 
 * Handles the computation of nation territory based on influence sources.
 * Also manages border post placement by Pioneer settlers.
 */

import { Map as GameMap } from './Map';
import { UnitManager } from './UnitManager';
import { Economy } from './Economy';
import { UnitKind } from './types';
import { BuildingType } from '../economy/types';
import { BorderPostManager } from './BorderPost';

export interface InfluenceSource {
  x: number;
  y: number;
  radius: number;
  nationId: number;
}

export class TerritoryManager {
  private map: GameMap;
  private unitManager: UnitManager;
  private economy: Economy;
  public borderPosts: BorderPostManager;
  public currentNationId: number = 1;

  // Influence radii
  private static readonly PIONEER_RADIUS = 5;
  private static readonly TOWER_RADIUS = 10;
  private static readonly CASTLE_RADIUS = 15;

  constructor(map: GameMap, unitManager: UnitManager, economy: Economy) {
    this.map = map;
    this.unitManager = unitManager;
    this.economy = economy;
    this.borderPosts = new BorderPostManager();
  }

  /**
   * Update the map territory based on current influence sources.
   * Also places border posts at territorial boundaries from Pioneers.
   */
  updateTerritory(): void {
    const influencePoints: InfluenceSource[] = [];
    const currentNationId = this.currentNationId;

    // 1. Collect influence from Pioneers
    const pioneers = this.unitManager.getAliveUnits().filter(u => u.kind === UnitKind.Pioneer);
    for (const p of pioneers) {
      const nationId = p.ownerId > 0 ? p.ownerId : currentNationId;
      influencePoints.push({ x: p.x, y: p.y, radius: TerritoryManager.PIONEER_RADIUS, nationId });
    }

    // 2. Collect influence from Towers, Fortresses, and Castles
    for (const b of this.economy.getCompleteBuildings()) {
      let radius = 0;
      if (b.kind === BuildingType.GuardTower) {
        radius = TerritoryManager.TOWER_RADIUS;
      } else if (b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress) {
        radius = TerritoryManager.CASTLE_RADIUS;
      }

      if (radius > 0) {
        const nationId = b.ownerId > 0 ? b.ownerId : currentNationId;
        influencePoints.push({ x: b.x, y: b.y, radius, nationId });
      }
    }

    // Update the map for all nations
    this.map.updateMultiTerritory(influencePoints);

    // 3. Place border posts where player Pioneers are expanding territory
    const playerPioneers = pioneers.filter(p => (p.ownerId > 0 ? p.ownerId : currentNationId) === currentNationId);
    this.placeBorderPosts(currentNationId, playerPioneers);
  }

  /**
   * Place border posts at the periphery of Pioneer influence.
   * Only places posts on tiles that are claimed by the current nation
   * and are at the edge of the influence radius (near unclaimed tiles).
   */
  private placeBorderPosts(nationId: number, pioneers: Array<{ x: number; y: number }>): void {
    for (const p of pioneers) {
      const px = Math.floor(p.x);
      const py = Math.floor(p.y);
      const radius = TerritoryManager.PIONEER_RADIUS;

      // Scan the perimeter of the pioneer's influence
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          // Only check tiles near the perimeter (last 2 rings)
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < radius - 1 || dist > radius) continue;

          const tx = px + dx;
          const ty = py + dy;

          // Check if this tile is claimed by our nation
          const tile = this.map.get(tx, ty);
          if (!tile || tile.territory !== nationId) continue;

          // Check if at least one neighbor is unclaimed — that makes it a border tile
          let isBorderTile = false;
          for (const [ndx, ndy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const neighbor = this.map.get(tx + ndx, ty + ndy);
            if (!neighbor || neighbor.territory !== nationId) {
              isBorderTile = true;
              break;
            }
          }

          if (isBorderTile) {
            // Place a border post (max one per pioneer per update cycle)
            this.borderPosts.placePost(tx, ty, nationId);
          }
        }
      }
    }
  }

  /** Clear all border posts for a specific nation */
  clearBorderPosts(nationId: number): void {
    this.borderPosts.clearNation(nationId);
  }

  /**
   * Place border posts around the perimeter of a circular territory area.
   * Used by the tutorial to mark the initial territory edge without requiring Pioneers.
   */
  placeBorderPostsForArea(nationId: number, cx: number, cy: number, radius: number): void {
    const r = Math.floor(radius);
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > r) continue;

        const tx = cx + dx;
        const ty = cy + dy;

        const tile = this.map.get(tx, ty);
        if (!tile || tile.territory !== nationId) continue;

        // Only place posts on tiles near the perimeter (outer 2 rings)
        if (dist < r - 2) continue;

        // Check if at least one neighbor is unclaimed — that makes it a border tile
        let isBorderTile = false;
        for (const [ndx, ndy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const neighbor = this.map.get(tx + ndx, ty + ndy);
          if (!neighbor || neighbor.territory !== nationId) {
            isBorderTile = true;
            break;
          }
        }

        if (isBorderTile) {
          this.borderPosts.placePost(tx, ty, nationId);
        }
      }
    }
  }
}
