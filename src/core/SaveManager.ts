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
import { UnitKind, UnitState } from '../game/types';
import { GameState } from '../game/GameLoop';
import { SerializedGeologistState } from '../game/GeologistSystem';
import { SerializedRoadState } from '../game/RoadNetwork';
import { MatchStatsData } from '../game/MatchStats';
import { SerializedDecorationsState } from '../game/Decorations';
import { SerializedDiplomacyState } from '../game/Diplomacy';
import type { SerializedCampaignState } from '../game/CampaignMissions';
import type { SerializedConstructionSite } from '../game/ConstructionManager';

const STORAGE_KEY = 's4wn_save';
export const SAVE_VERSION = 3;
export const MAX_SAVE_SLOTS = 3;

export interface SaveSlotInfo {
  slot: number;
  label: string;
  timestamp: number;
  gameTime: number;
  nation?: string;
  victoryMode?: string;
}

export interface SaveExtras {
  theme?: string;
  difficulty?: string;
  localPlayerId?: number;
  seatNations?: Record<number, string>;
  geologist?: SerializedGeologistState;
  roads?: SerializedRoadState;
  controlGroups?: Record<number, number[]>;
  matchStats?: MatchStatsData;
  decorations?: SerializedDecorationsState;
  diplomacy?: SerializedDiplomacyState;
  victoryMode?: string;
  mapSeed?: number | null;
  trainingQueue?: number[];
  campaign?: SerializedCampaignState;
  constructionSites?: SerializedConstructionSite[];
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
            assaultTargetBuildingIndex: u.assaultTargetBuildingIndex ?? null,
            homeBuildingIndex: u.homeBuildingIndex ?? null,
            duelPartnerId: u.duelPartnerId ?? null,
            duelBuildingIndex: u.duelBuildingIndex ?? null,
            isReturningToGarrison: u.isReturningToGarrison ?? false,
            carrying: u.carrying ? { ...u.carrying } : null,
            patrolRoute: u.patrolRoute ? { ...u.patrolRoute } : null,
            attackMoveTarget: u.attackMoveTarget ? { ...u.attackMoveTarget } : null,
            isInsideBuilding: Boolean(u.isInsideBuilding),
            specialistHomeCastleIndex: u.specialistHomeCastleIndex ?? null,
            specialistMission: u.specialistMission ?? null,
            specialistAnchorX: u.specialistAnchorX ?? null,
            specialistAnchorY: u.specialistAnchorY ?? null,
            scoutPauseTimer: u.scoutPauseTimer ?? 0,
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
      if (
        !data ||
        typeof data !== 'object' ||
        (data.version !== SAVE_VERSION && data.version !== 2 && data.version !== 1)
      ) {
        console.warn(`SaveManager: version mismatch (got ${data?.version}, expected ${SAVE_VERSION})`);
        return null;
      }
      if (!data.map || typeof data.map !== 'object' || !data.economy || typeof data.economy !== 'object') {
        console.warn('SaveManager: save data missing map or economy');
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
    um.nextUnitId = typeof raw?.nextUnitId === 'number' && raw.nextUnitId > 0 ? raw.nextUnitId : 1;
    let maxId = um.nextUnitId;
    for (const u of Array.isArray(raw?.units) ? raw!.units : []) {
      if (!u || typeof u !== 'object') continue;
      // Pioneers were removed in v3.2 — old saves load them as free Settlers.
      const rawKind = typeof u.kind === 'number' ? u.kind : UnitKind.Settler;
      const kind = rawKind === UnitKind.Pioneer ? UnitKind.Settler : rawKind;
      const id = typeof u.id === 'number' && Number.isFinite(u.id) ? u.id : maxId++;
      if (id >= maxId) maxId = id + 1;
      const ux = typeof u.x === 'number' && Number.isFinite(u.x) ? u.x : 10;
      const uy = typeof u.y === 'number' && Number.isFinite(u.y) ? u.y : 10;
      const unit = new Unit(id, kind, ux, uy);
      unit.ownerId = typeof u.ownerId === 'number' && Number.isFinite(u.ownerId) ? u.ownerId : 1;
      unit.hp = typeof u.hp === 'number' && Number.isFinite(u.hp) ? u.hp : unit.getMaxHp();
      unit.state = typeof u.state === 'number' ? u.state : unit.state;
      unit.stance = typeof u.stance === 'number' ? u.stance : unit.stance;
      unit.attackTargetId = typeof u.attackTargetId === 'number' ? u.attackTargetId : null;
      unit.assignedBuilding = typeof u.assignedBuilding === 'number' ? u.assignedBuilding : null;
      unit.rank = typeof u.rank === 'number' ? u.rank : 0;
      unit.experience = typeof u.experience === 'number' ? u.experience : 0;
      unit.dyingTimer = typeof u.dyingTimer === 'number' ? u.dyingTimer : null;
      unit.garrisonBuildingIndex = typeof u.garrisonBuildingIndex === 'number' ? u.garrisonBuildingIndex : null;
      unit.assaultTargetBuildingIndex = typeof u.assaultTargetBuildingIndex === 'number' ? u.assaultTargetBuildingIndex : null;
      unit.homeBuildingIndex = typeof u.homeBuildingIndex === 'number' ? u.homeBuildingIndex : null;
      unit.duelPartnerId = typeof u.duelPartnerId === 'number' ? u.duelPartnerId : null;
      unit.duelBuildingIndex = typeof u.duelBuildingIndex === 'number' ? u.duelBuildingIndex : null;
      unit.isReturningToGarrison = Boolean(u.isReturningToGarrison);
      unit.carrying = u.carrying && typeof u.carrying.resource === 'number'
        ? { resource: u.carrying.resource, amount: Number(u.carrying.amount) || 1 }
        : null;
      unit.patrolRoute = u.patrolRoute && typeof u.patrolRoute === 'object' ? { ...u.patrolRoute } : null;
      unit.attackMoveTarget = u.attackMoveTarget && typeof u.attackMoveTarget === 'object' ? { ...u.attackMoveTarget } : null;
      unit.isInsideBuilding = Boolean(u.isInsideBuilding);
      unit.specialistHomeCastleIndex =
        typeof u.specialistHomeCastleIndex === 'number' ? u.specialistHomeCastleIndex : null;
      unit.specialistMission =
        u.specialistMission === 'idle_in_castle' ||
        u.specialistMission === 'outbound' ||
        u.specialistMission === 'working' ||
        u.specialistMission === 'returning'
          ? u.specialistMission
          : null;
      unit.specialistAnchorX = typeof u.specialistAnchorX === 'number' ? u.specialistAnchorX : null;
      unit.specialistAnchorY = typeof u.specialistAnchorY === 'number' ? u.specialistAnchorY : null;
      unit.scoutPauseTimer = typeof u.scoutPauseTimer === 'number' ? u.scoutPauseTimer : 0;
      if (
        (unit.kind === UnitKind.Settler || unit.kind === UnitKind.Worker) &&
        !unit.isGarrisoned() &&
        unit.specialistMission === null
      ) {
        if (unit.assignedBuilding === null) {
          unit.state = UnitState.Idle;
          unit.isInsideBuilding = false;
          unit.carrying = null;
        } else if (unit.state === UnitState.Moving) {
          unit.state = UnitState.Idle;
        }
      }
      um.units.push(unit);
    }
    um.nextUnitId = Math.max(um.nextUnitId, maxId);
    return um;
  }

  /* ── Slot Management ──────────────────────────────────────── */

  static hasSave(slot = 0): boolean {
    return SaveManager.load(slot) !== null;
  }

  static deleteSave(slot = 0): void {
    localStorage.removeItem(keyForSlot(slot));
  }

  static getSaveInfo(slot = 0): {
    timestamp: number;
    gameTime: number;
    nation?: string;
    victoryMode?: string;
  } | null {
    const data = SaveManager.load(slot);
    if (!data) return null;
    return {
      timestamp: data.timestamp,
      gameTime: data.gameState.gameTime,
      nation: data.nation,
      victoryMode: data.victoryMode,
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
        });
      }
    }
    return result;
  }

  static exportSlotJson(slot = 0): string | null {
    return localStorage.getItem(keyForSlot(slot));
  }
}
