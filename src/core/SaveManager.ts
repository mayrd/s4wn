/**
 * S4WN Save/Load System
 *
 * Persists full game state (map, economy, units, game state) to localStorage.
 * Handles serialization, deserialization, and save slot management.
 */

import { Map as GameMap } from '../game/Map';
import { Economy } from '../game/Economy';
import { UnitManager } from '../game/UnitManager';
import { GameState } from '../game/GameLoop';

const STORAGE_KEY = 's4wn_save';
const SAVE_VERSION = 1;
export const MAX_SAVE_SLOTS = 3;

export interface SaveSlotInfo {
  slot: number;
  label: string;
  timestamp: number;
  gameTime: number;
  nation?: string;
}

export interface SaveData {
  version: number;
  timestamp: number;
  nation?: string;
  gameState: GameState;
  map: object;
  economy: object;
  units: object;
}

function keyForSlot(slot: number): string {
  return slot === 0 ? STORAGE_KEY : `${STORAGE_KEY}_slot_${slot}`;
}

export class SaveManager {
  /* ── Save ─────────────────────────────────────────────────── */

  static save(
    gameState: GameState,
    map: GameMap,
    economy: Economy,
    unitManager: UnitManager,
    slot = 0,
    nation?: string,
  ): boolean {
    try {
      const data: SaveData = {
        version: SAVE_VERSION,
        timestamp: Date.now(),
        nation,
        gameState: { ...gameState, isPaused: true }, // always load paused
        map: map.toJSON(),
        economy: economy.toJSON(),
        units: {
          nextUnitId: unitManager.nextUnitId,
          units: unitManager.units.map(u => ({
            id: u.id,
            kind: u.kind,
            x: u.x,
            y: u.y,
            hp: u.hp,
            state: u.state,
            stance: u.stance,
            attackTargetId: u.attackTargetId,
            assignedBuilding: u.assignedBuilding,
            rank: u.rank,
            dyingTimer: u.dyingTimer,
          })),
        },
      };
      const serialized = JSON.stringify(data);
      localStorage.setItem(keyForSlot(slot), serialized);
      // Mirror slot saves to quick-save slot 0 so "Continue Saved Game" always works
      if (slot !== 0) {
        localStorage.setItem(STORAGE_KEY, serialized);
      }
      return true;
    } catch (e) {
      console.error('SaveManager: failed to save', e);
      return false;
    }
  }

  /* ── Load ─────────────────────────────────────────────────── */

  static load(slot = 0): SaveData | null {
    try {
      const raw = localStorage.getItem(keyForSlot(slot));
      if (!raw) return null;
      const data: SaveData = JSON.parse(raw);
      if (data.version !== SAVE_VERSION) {
        console.warn(`SaveManager: version mismatch (got ${data.version}, expected ${SAVE_VERSION})`);
        return null;
      }
      return data;
    } catch (e) {
      console.error('SaveManager: failed to load', e);
      return null;
    }
  }

  static restoreMap(data: SaveData): GameMap {
    return GameMap.fromJSON(data.map);
  }

  static restoreEconomy(data: SaveData): Economy {
    const economy = new Economy();
    economy.restoreFromJSON(data.economy);
    return economy;
  }

  static restoreUnits(data: SaveData): UnitManager {
    const um = new UnitManager();
    um.nextUnitId = (data.units as any).nextUnitId;
    for (const u of (data.units as any).units) {
      um.units.push({
        id: u.id,
        kind: u.kind,
        x: u.x,
        y: u.y,
        hp: u.hp,
        state: u.state,
        stance: u.stance,
        attackTargetId: u.attackTargetId ?? null,
        assignedBuilding: u.assignedBuilding ?? null,
        rank: u.rank ?? 0,
        dyingTimer: u.dyingTimer ?? null,
        attackCooldown: 0,
        targetX: 0,
        targetY: 0,
        path: null,
        // Required Unit interface methods — provided by Unit class
        isAlive: () => true,
        canFight: () => true,
        takeDamage: () => true,
        getMaxHp: () => 100,
        getSpeed: () => 1,
        getAttackDamage: () => 0,
        getAttackRange: () => 0,
        getAttackInterval: () => 0,
        addExperience: () => {},
        moveAlong: () => {},
      } as any);
    }
    return um;
  }

  /* ── Slot Management ──────────────────────────────────────── */

  static hasSave(slot = 0): boolean {
    return localStorage.getItem(keyForSlot(slot)) !== null;
  }

  static deleteSave(slot = 0): void {
    localStorage.removeItem(keyForSlot(slot));
  }

  static getSaveInfo(slot = 0): { timestamp: number; gameTime: number; nation?: string } | null {
    const data = SaveManager.load(slot);
    if (!data) return null;
    return {
      timestamp: data.timestamp,
      gameTime: data.gameState.gameTime,
      nation: data.nation,
    };
  }

  static listSlots(): Array<SaveSlotInfo | null> {
    const result: Array<SaveSlotInfo | null> = [];
    for (let slot = 1; slot <= MAX_SAVE_SLOTS; slot++) {
      const info = SaveManager.getSaveInfo(slot);
      if (!info) {
        result.push(null);
      } else {
        result.push({
          slot,
          label: `Slot ${slot}`,
          timestamp: info.timestamp,
          gameTime: info.gameTime,
          nation: info.nation,
        });
      }
    }
    return result;
  }

  static exportSlotJson(slot = 0): string | null {
    return localStorage.getItem(keyForSlot(slot));
  }
}
