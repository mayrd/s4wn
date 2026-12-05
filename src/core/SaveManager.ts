/**
 * S4WN Save/Load System
 *
 * Persists full game state (map, economy, units, game state) to localStorage.
 * Handles serialization, deserialization, and save slot management.
 */

import { Map as GameMap } from '../game/Map';
import { Economy } from '../game/Economy';
import { UnitManager } from '../game/UnitManager';
import { Unit } from '../game/Unit';
import { GameState } from '../game/GameLoop';
import { SerializedGeologistState } from '../game/GeologistSystem';
import { SerializedRoadState } from '../game/RoadNetwork';
import { SerializedBlightState } from '../game/DarkBlightSystem';
import { MatchStatsData } from '../game/MatchStats';
import { SerializedDecorationsState } from '../game/Decorations';
import { SerializedDiplomacyState } from '../game/Diplomacy';
import { WeatherOverride } from '../game/WeatherControl';

const STORAGE_KEY = 's4wn_save';
export const SAVE_VERSION = 2;
export const MAX_SAVE_SLOTS = 3;

export interface SaveSlotInfo {
  slot: number;
  label: string;
  timestamp: number;
  gameTime: number;
  nation?: string;
  victoryMode?: string;
  campaignMissionId?: string | null;
}

export interface SaveExtras {
  theme?: string;
  weatherOverride?: WeatherOverride;
  difficulty?: string;
  campaignMissionId?: string | null;
  mana?: number;
  geologist?: SerializedGeologistState;
  roads?: SerializedRoadState;
  darkBlight?: SerializedBlightState;
  controlGroups?: Record<number, number[]>;
  matchStats?: MatchStatsData;
  decorations?: SerializedDecorationsState;
  diplomacy?: SerializedDiplomacyState;
  victoryMode?: string;
  mapSeed?: number | null;
  trainingQueue?: number[];
}

export interface SaveData extends SaveExtras {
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
    extras?: SaveExtras,
  ): boolean {
    try {
      const data: SaveData = {
        version: SAVE_VERSION,
        timestamp: Date.now(),
        nation,
        ...(extras ?? {}),
        gameState: { ...gameState, isPaused: true }, // always load paused
        map: map.toJSON(),
        economy: economy.toJSON(),
        units: {
          nextUnitId: unitManager.nextUnitId,
          units: unitManager.units.map((u) => ({
            id: u.id,
            kind: u.kind,
            x: u.x,
            y: u.y,
            hp: u.hp,
            ownerId: u.ownerId ?? 0,
            state: u.state,
            stance: u.stance,
            attackTargetId: u.attackTargetId,
            assignedBuilding: u.assignedBuilding,
            rank: u.rank,
            experience: u.experience ?? 0,
            dyingTimer: u.dyingTimer,
            garrisonBuildingIndex: u.garrisonBuildingIndex ?? null,
            carrying: u.carrying ? { ...u.carrying } : null,
            isExpandingBorder: u.isExpandingBorder ?? false,
            patrolRoute: u.patrolRoute ? { ...u.patrolRoute } : null,
            attackMoveTarget: u.attackMoveTarget ? { ...u.attackMoveTarget } : null,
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
      if (data.version !== SAVE_VERSION && data.version !== 1) {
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
    const raw = data.units as { nextUnitId?: number; units?: Array<Record<string, any>> } | undefined;
    um.nextUnitId = raw?.nextUnitId ?? 1;
    for (const u of raw?.units ?? []) {
      const unit = new Unit(u.id, u.kind, u.x, u.y);
      unit.ownerId = u.ownerId ?? 1;
      unit.hp = typeof u.hp === 'number' ? u.hp : unit.getMaxHp();
      unit.state = u.state ?? unit.state;
      unit.stance = u.stance ?? unit.stance;
      unit.attackTargetId = u.attackTargetId ?? null;
      unit.assignedBuilding = u.assignedBuilding ?? null;
      unit.rank = u.rank ?? 0;
      unit.experience = u.experience ?? 0;
      unit.dyingTimer = u.dyingTimer ?? null;
      unit.garrisonBuildingIndex = u.garrisonBuildingIndex ?? null;
      unit.carrying = u.carrying ? { resource: u.carrying.resource, amount: u.carrying.amount } : null;
      unit.isExpandingBorder = Boolean(u.isExpandingBorder);
      unit.patrolRoute = u.patrolRoute ? { ...u.patrolRoute } : null;
      unit.attackMoveTarget = u.attackMoveTarget ? { ...u.attackMoveTarget } : null;
      um.units.push(unit);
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

  static getSaveInfo(slot = 0): {
    timestamp: number;
    gameTime: number;
    nation?: string;
    victoryMode?: string;
    campaignMissionId?: string | null;
  } | null {
    const data = SaveManager.load(slot);
    if (!data) return null;
    return {
      timestamp: data.timestamp,
      gameTime: data.gameState.gameTime,
      nation: data.nation,
      victoryMode: data.victoryMode,
      campaignMissionId: data.campaignMissionId,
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
          victoryMode: info.victoryMode,
          campaignMissionId: info.campaignMissionId,
        });
      }
    }
    return result;
  }

  static exportSlotJson(slot = 0): string | null {
    return localStorage.getItem(keyForSlot(slot));
  }
}
