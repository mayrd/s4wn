/**
 * S4WN v3 — Reactive GameStore for Portrait-First Mobile Isometric HUD
 *
 * Bridges the pure simulation & PixiJS IsoGameSession with lightweight Preact drawers.
 */

import { BuildingType, RESOURCE_COUNT, ResourceType } from '../economy/types';
import { GameAlert } from '../game/AlertInbox';
import { DecorationTier } from '../game/Decorations';
import { DifficultyLevel } from '../game/EnemyAI';
import { Terrain } from '../game/types';
import { CouchNation, CouchSeatConfig, SeatPlayerId } from '../game/CouchMatchSetup';
import { MatchStatsData } from '../game/MatchStats';
import { PingIntent, PlayerSlotId, RoomSeatInfo, RoomStatePayload } from '../core/MultiplayerNetcode';
import { PlayerStanding, ReconnectSessionInfo } from '../game/CouchCoopActions';

export interface LatestPingInfo {
  id: number;
  from: PlayerSlotId;
  x: number;
  y: number;
  intent: PingIntent;
  label: string;
  expiresAt: number;
}

export type BottomTab = 'none' | 'build' | 'settlers' | 'economy' | 'army' | 'map';
export type BuildSubTab = 'raw' | 'food' | 'settlement' | 'decor';
export type MapSizeOption = 56 | 72 | 88;

export interface SelectedBuildingSnapshot {
  index: number;
  kind: BuildingType;
  ownerId: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  constructionProgress: number;
  isActive: boolean;
  isPaused: boolean;
  settlers: number;
  maxSettlers: number;
  garrisonCount: number;
  garrisonCap: number;
  workArea: { x: number; y: number } | null;
  statusLabel: string;
  veinRemaining: number | null;
  veinMax: number | null;
}

export interface SelectedUnitsSnapshot {
  count: number;
  ids: number[];
  swordsmen: number;
  archers: number;
  pioneers: number;
  geologists: number;
  civilians: number;
}

export interface ArmySummary {
  totalSoldiers: number;
  swordsmen: number;
  archers: number;
  pioneers: number;
  geologists: number;
  freeSettlers: number;
  housingUsed: number;
  housingCap: number;
  combatStrength: number;
}

export interface GameStoreState {
  screen: 'menu' | 'playing';
  hasSave: boolean;
  localPlayerId: SeatPlayerId;
  nation: CouchNation;
  mapSize: MapSizeOption;
  isPaused: boolean;
  gameSpeed: number;
  gameTime: number;
  zoom: number;
  outcome: 'playing' | 'victory' | 'defeat';

  // Resources (local player's stockpile)
  resources: number[];
  resourceDrawerOpen: boolean;

  // Navigation & interaction modes
  activeTab: BottomTab;
  buildSubTab: BuildSubTab;
  placingBuilding: BuildingType | null;
  placingDecoration: DecorationTier | null;
  pavingRoadMode: boolean;
  settingWorkArea: boolean;
  pingMode: boolean;
  pingIntent: PingIntent;
  pendingPlacementTile: { x: number; y: number; valid: boolean } | null;
  pendingRoadCount: number;

  // Selection
  selectedBuilding: SelectedBuildingSnapshot | null;
  selectedUnits: SelectedUnitsSnapshot | null;
  army: ArmySummary;

  // Alerts, Toasts & Couch Multiplayer
  alerts: GameAlert[];
  toast: string | null;
  pauseMenuOpen: boolean;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  muted: boolean;

  // Multiplayer room status
  mpConnected: boolean;
  mpRoom: RoomStatePayload | null;
  mpChatLog: Array<{ from: PlayerSlotId; text: string }>;
  matchStats: MatchStatsData | null;

  // v3.2 Couch Co-op polish
  latestPing: LatestPingInfo | null;
  mpError: string | null;
  mpUnreadChat: number;
  matchStandings: PlayerStanding[] | null;
  reconnectOffer: ReconnectSessionInfo | null;
  allyIds: number[];
}

export interface GameCommands {
  startSoloMatch: (nation: CouchNation, mapSize: MapSizeOption, aiCount: number, difficulty: DifficultyLevel) => void;
  startCouchMatch: (seats: CouchSeatConfig[], mapSize: MapSizeOption, localPlayerId: SeatPlayerId, seed?: number) => void;
  continueSavedGame: () => void;
  returnToMenu: () => void;

  // Camera & speed
  setZoom: (z: number) => void;
  focusCastle: () => void;
  focusTile: (x: number, y: number) => void;
  togglePause: () => void;
  cycleGameSpeed: () => void;

  // Build, Decor & Roads
  startPlaceBuilding: (kind: BuildingType) => void;
  startPlaceDecoration: (tier: DecorationTier) => void;
  startPaveRoad: () => void;
  confirmPlacement: () => void;
  cancelModes: () => void;

  // Building Context actions
  toggleSelectedBuildingPause: () => void;
  startSetWorkArea: () => void;
  recruitFromSelected: (kind: 'swordsman' | 'archer' | 'pioneer' | 'geologist') => void;
  garrisonSelectedTower: () => void;
  demolishSelectedBuilding: () => void;

  // Settlers & Army actions
  selectUnitGroup: (group: 'all_army' | 'swordsmen' | 'archers' | 'pioneers' | 'geologists') => void;
  issueUnitStanceOrStop: (action: 'stop' | 'attack_move_nearest') => void;
  recruitQuickUnit: (kind: 'swordsman' | 'archer' | 'pioneer' | 'geologist') => void;

  // Economy Distribution
  setDistributionPriority: (resource: number, building: number, weight: number) => void;
  getDistributionSnapshot: () => Array<{ resource: number; building: number; weight: number }>;

  // Couch Multiplayer & Pings
  togglePingMode: () => void;
  sendCouchChat: (text: string) => void;
  hostCouchRoom: (nation: CouchNation, mode: 'coop' | 'pvp', mapSize: MapSizeOption, seats?: RoomSeatInfo[]) => Promise<void>;
  joinCouchRoom: (roomCode: string, nation: CouchNation) => Promise<void>;
  updateCouchSeats: (seats: RoomSeatInfo[]) => void;
  launchCouchRoomMatch: () => void;
  leaveCouchRoom: () => void;
  setPingIntent: (intent: PingIntent) => void;
  giftResourceToAlly: (toPlayerId: number, resource: ResourceType, amount: number) => void;
  updateMyCouchSeat: (patch: { nation?: CouchNation; ready?: boolean }) => void;
  requestCouchRematch: () => void;
  returnToCouchLobby: () => void;
  reconnectCouchRoom: () => Promise<void>;
  dismissReconnectOffer: () => void;
  clearUnreadChat: () => void;

  // Save & Audio
  saveGame: (slot?: number) => void;
  setAudioVolumes: (sfx: number, ambience: number, music: number, muted: boolean) => void;

  // Minimap data accessor
  getMinimapData: () => {
    width: number;
    height: number;
    tiles: Array<{ terrain: Terrain; territory: number; explored: boolean; visible: boolean }>;
    buildings: Array<{ x: number; y: number; ownerId: number; isCastle: boolean }>;
    units: Array<{ x: number; y: number; ownerId: number }>;
    pings: Array<{ x: number; y: number; color: string; age: number }>;
    cameraTile: { x: number; y: number };
  } | null;
}

export type StoreListener = (state: GameStoreState) => void;

export class GameStore {
  public state: GameStoreState;
  public commands!: GameCommands;
  private listeners = new Set<StoreListener>();
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(hasSave: boolean) {
    this.state = {
      screen: 'menu',
      hasSave,
      localPlayerId: 1,
      nation: 'romans',
      mapSize: 72,
      isPaused: false,
      gameSpeed: 1,
      gameTime: 0,
      zoom: 1.05,
      outcome: 'playing',
      resources: new Array(RESOURCE_COUNT).fill(0),
      resourceDrawerOpen: false,
      activeTab: 'none',
      buildSubTab: 'raw',
      placingBuilding: null,
      placingDecoration: null,
      pavingRoadMode: false,
      settingWorkArea: false,
      pingMode: false,
      pingIntent: 'look',
      pendingPlacementTile: null,
      pendingRoadCount: 0,
      selectedBuilding: null,
      selectedUnits: null,
      army: {
        totalSoldiers: 0,
        swordsmen: 0,
        archers: 0,
        pioneers: 0,
        geologists: 0,
        freeSettlers: 0,
        housingUsed: 0,
        housingCap: 28,
        combatStrength: 100,
      },
      alerts: [],
      toast: null,
      pauseMenuOpen: false,
      sfxVolume: 0.7,
      ambienceVolume: 0.45,
      musicVolume: 0.35,
      muted: false,
      mpConnected: false,
      mpRoom: null,
      mpChatLog: [],
      matchStats: null,
      latestPing: null,
      mpError: null,
      mpUnreadChat: 0,
      matchStandings: null,
      reconnectOffer: null,
      allyIds: [],
    };
  }

  subscribe(fn: StoreListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update(patch: Partial<GameStoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  showToast(message: string, durationMs = 2400): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.update({ toast: message });
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.update({ toast: null });
    }, durationMs);
  }
}
