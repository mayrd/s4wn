/**
 * SCE — Settlers Couch Edition Pure Couch Co-op Simulation & Session Helpers
 *
 * Free of PixiJS / DOM imports so all logic stays fast and unit-testable in Node/Jest.
 * - Deterministic tax-free ally resource gifting (`executeAllyResourceGift`)
 * - Typed couch map ping metadata (`PING_INTENT_META`)
 * - Team victory / defeat standings builder (`buildMatchStandings`)
 * - Safe mobile reconnect session persistence (`saveReconnectSession` / `loadReconnectSession`)
 */

import { BuildingType, ResourceType } from '../economy/types';
import type { Economy } from './Economy';
import type { DiplomacyManager } from './Diplomacy';
import type { PingIntent, PlayerSlotId } from '../core/MultiplayerNetcode';
import type { CouchNation, SeatPlayerId } from './CouchMatchSetup';
import type { GameLoop } from './GameLoop';

export interface GiftBundle {
  resource: ResourceType;
  amount: number;
  shortLabel: string;
}

/** Curated one-tap resource gift bundles for sofa co-op sharing. */
export const GIFT_BUNDLES: ReadonlyArray<GiftBundle> = [
  { resource: ResourceType.Planks, amount: 5, shortLabel: '+5' },
  { resource: ResourceType.Stone, amount: 5, shortLabel: '+5' },
  { resource: ResourceType.Bread, amount: 5, shortLabel: '+5' },
  { resource: ResourceType.Tools, amount: 1, shortLabel: '+1' },
  { resource: ResourceType.Weapons, amount: 1, shortLabel: '+1' },
  { resource: ResourceType.Gold, amount: 2, shortLabel: '+2' },
];

export type GiftFailCode = 'invalid_amount' | 'self' | 'not_ally' | 'no_stock' | 'storage_full';

export interface GiftResult {
  ok: boolean;
  transferred: number;
  failCode?: GiftFailCode;
  reason?: string;
}

/**
 * Deterministically transfers `amount` of `resource` from `fromPlayerId` to allied `toPlayerId`.
 * Runs identically on every lockstep peer on the exact scheduled tick.
 */
export function executeAllyResourceGift(
  economy: Economy,
  diplomacy: DiplomacyManager,
  fromPlayerId: number,
  toPlayerId: number,
  resource: ResourceType,
  amount: number,
): GiftResult {
  if (amount <= 0) {
    return { ok: false, transferred: 0, failCode: 'invalid_amount', reason: 'Invalid gift amount' };
  }
  if (fromPlayerId === toPlayerId) {
    return { ok: false, transferred: 0, failCode: 'self', reason: 'Cannot gift resources to yourself' };
  }
  if (!diplomacy.areAllies(fromPlayerId, toPlayerId)) {
    return { ok: false, transferred: 0, failCode: 'not_ally', reason: 'Can only gift resources to allied teammates' };
  }
  const available = economy.getResource(resource, fromPlayerId);
  if (available < amount) {
    return { ok: false, transferred: 0, failCode: 'no_stock', reason: `Not enough supplies (need ${amount})` };
  }
  economy.removeResource(resource, amount, fromPlayerId);
  const added = economy.addResource(resource, amount, toPlayerId);
  if (added < amount) {
    // Recipient storage full: return the overflow to the sender so nothing is lost.
    economy.addResource(resource, amount - added, fromPlayerId);
  }
  if (added <= 0) {
    return { ok: false, transferred: 0, failCode: 'storage_full', reason: 'Ally storage is full' };
  }
  return { ok: true, transferred: added };
}

export interface PingIntentMeta {
  intent: PingIntent;
  icon: string;
  label: string;
  colorNum: number;
  colorHex: string;
}

export const PING_INTENT_META: Record<PingIntent, PingIntentMeta> = {
  look: { intent: 'look', icon: '📍', label: 'Look here!', colorNum: 0xffe066, colorHex: '#ffe066' },
  attack: { intent: 'attack', icon: '⚔️', label: 'Attack here!', colorNum: 0xff5a5a, colorHex: '#ff5a5a' },
  defend: { intent: 'defend', icon: '🛡️', label: 'Defend here!', colorNum: 0x4da6ff, colorHex: '#4da6ff' },
  goods: { intent: 'goods', icon: '📦', label: 'Need supplies!', colorNum: 0xf4c44e, colorHex: '#f4c44e' },
};

export interface PlayerStanding {
  playerId: SeatPlayerId;
  nation: CouchNation;
  team: number;
  isHuman: boolean;
  castleAlive: boolean;
  buildings: number;
  soldiers: number;
  isWinner: boolean;
}

export type MatchOutcome = 'playing' | 'victory' | 'defeat';

/** Build a clean 2–4 player match standings summary for the OutcomeModal. */
export function buildMatchStandings(
  loop: Pick<GameLoop, 'economy' | 'unitManager' | 'diplomacy' | 'localPlayerId' | 'seatNations'>,
  activePlayerIds: ReadonlyArray<number>,
  humanPlayerIds: ReadonlyArray<number>,
  outcome: MatchOutcome,
): PlayerStanding[] {
  const humanSet = new Set(humanPlayerIds);
  const localWon = outcome === 'victory';
  const localTeam = loop.diplomacy.getTeam(loop.localPlayerId) ?? loop.localPlayerId;

  const standings: PlayerStanding[] = activePlayerIds.map((pid) => {
    const id = pid as SeatPlayerId;
    const team = loop.diplomacy.getTeam(id) ?? id;
    const buildings = loop.economy.buildings.filter((b) => b.ownerId === id && b.hp > 0);
    const castleAlive = buildings.some((b) => b.kind === BuildingType.Castle);
    const soldiers = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === id && u.canFight()).length;

    const isWinner =
      outcome === 'playing'
        ? false
        : localWon
          ? team === localTeam
          : castleAlive && team !== localTeam;

    return {
      playerId: id,
      nation: (loop.seatNations[id] as CouchNation) ?? 'romans',
      team,
      isHuman: humanSet.has(id),
      castleAlive,
      buildings: buildings.length,
      soldiers,
      isWinner,
    };
  });

  // Sort winners first, then by team, then playerId
  return standings.sort((a, b) => {
    if (a.isWinner !== b.isWinner) return a.isWinner ? -1 : 1;
    if (a.team !== b.team) return a.team - b.team;
    return a.playerId - b.playerId;
  });
}

export interface ReconnectSessionInfo {
  roomCode: string;
  playerId: PlayerSlotId;
  nation: CouchNation;
  savedAt: number;
}

export const RECONNECT_STORAGE_KEY = 'sce_couch_reconnect_v1';
const RECONNECT_TTL_MS = 30 * 60 * 1000;

export function saveReconnectSession(
  info: Omit<ReconnectSessionInfo, 'savedAt'>,
  storage?: Pick<Storage, 'setItem'> | null,
  nowMs = Date.now(),
): void {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!s) return;
  try {
    const payload: ReconnectSessionInfo = { ...info, savedAt: nowMs };
    s.setItem(RECONNECT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function loadReconnectSession(
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null,
  nowMs = Date.now(),
): ReconnectSessionInfo | null {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!s) return null;
  try {
    const raw = s.getItem(RECONNECT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReconnectSessionInfo>;
    if (
      !parsed.roomCode ||
      typeof parsed.roomCode !== 'string' ||
      ![1, 2, 3, 4].includes(Number(parsed.playerId)) ||
      !parsed.savedAt ||
      nowMs - parsed.savedAt > RECONNECT_TTL_MS
    ) {
      s.removeItem(RECONNECT_STORAGE_KEY);
      return null;
    }
    return {
      roomCode: parsed.roomCode.toUpperCase(),
      playerId: parsed.playerId as PlayerSlotId,
      nation: (parsed.nation as CouchNation) || 'romans',
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearReconnectSession(storage?: Pick<Storage, 'removeItem'> | null): void {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!s) return;
  try {
    s.removeItem(RECONNECT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
