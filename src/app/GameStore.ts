/**
 * S4WN v3 — Reactive GameStore for Portrait-First Mobile Isometric HUD
 *
 * Bridges the pure simulation & PixiJS IsoGameSession with lightweight Preact drawers.
 */

import { BuildingType, RESOURCE_COUNT, ResourceType } from '../economy/types';
import { GameAlert } from '../game/AlertInbox';
import type { BuildingHealthStatus } from '../game/BuildCapabilities';
import type { BuildingProductionInfo } from '../game/WorkerActivity';
import { DecorationTier } from '../game/Decorations';
import { DifficultyLevel } from '../game/EnemyAI';
import { Terrain } from '../game/types';
import { CouchNation, CouchSeatConfig, SeatPlayerId } from '../game/CouchMatchSetup';
import {
  CampaignHudSnapshot,
  CampaignMissionId,
  loadCompletedCampaignIds,
} from '../game/CampaignMissions';
import { MatchStatsData } from '../game/MatchStats';
import { PingIntent, PlayerSlotId, RoomSeatInfo, RoomStatePayload } from '../core/MultiplayerNetcode';
import { PlayerStanding, ReconnectSessionInfo } from '../game/CouchCoopActions';
import type { BuildSubTab } from '../economy/buildCategories';
import type { MineralType } from '../game/GeologistSystem';
import type { SelectedUnitDetail } from '../game/UnitInspector';
import type { HQSpecialistStatus } from '../game/HQSpecialists';
import type { TowerSoldierItem } from '../game/TowerWarfare';

export type { TowerSoldierItem };

export interface LatestPingInfo {
  id: number;
  from: PlayerSlotId;
  x: number;
  y: number;
  intent: PingIntent;
  label: string;
  expiresAt: number;
}

export type { BuildSubTab };
export type BottomTab = 'none' | 'build' | 'settlers' | 'economy' | 'army' | 'map';
export type MapSizeOption = 56 | 72 | 88;

export interface ConstructionMaterialProgress {
  resource: ResourceType;
  delivered: number;
  required: number;
}

export interface StorageInventoryEntry {
  resource: ResourceType;
  stored: number;
  allowed: boolean;
}

export interface GarrisonRosterEntry {
  kind: 'swordsman' | 'bowman';
  rank: number;
  count: number;
}

export interface CastlePromotionGroup {
  kind: 'swordsman' | 'bowman';
  rank: number;
  count: number;
  nextRank: number | null;
  goldCost: number;
  beerCost: number;
  canAfford: boolean;
}

export interface TowerAssaultSummary {
  sourceTowerCount: number;
  maxAttackers: number;
}

export interface SelectedBuildingSnapshot {
  index: number;
  kind: BuildingType;
  ownerId: number;
  isHostile: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  constructionProgress: number;
  constructionMaterials: ConstructionMaterialProgress[];
  isActive: boolean;
  isPaused: boolean;
  settlers: number;
  maxSettlers: number;
  garrisonCount: number;
  garrisonCap: number;
  garrisonSwordsmen: number;
  garrisonBowmen: number;
  maxSwordsmen: number;
  maxBowmen: number;
  desiredSwordsmen: number;
  desiredBowmen: number;
  enRouteSwordsmen: number;
  enRouteBowmen: number;
  garrisonRoster: GarrisonRosterEntry[];
  towerSoldiers: TowerSoldierItem[];
  castleReserveSoldiers: TowerSoldierItem[];
  hasCastleSpace: boolean;
  castlePromotionGroups: CastlePromotionGroup[];
  assaultPlan: TowerAssaultSummary | null;
  workArea: { x: number; y: number } | null;
  status: BuildingHealthStatus;
  statusLabel: string;
  veinRemaining: number | null;
  veinMax: number | null;
  production: BuildingProductionInfo | null;
  storageInventory: StorageInventoryEntry[] | null;
  storageCapacityBonus: number;
}

export interface SelectedUnitsSnapshot {
  count: number;
  ids: number[];
  swordsmen: number;
  archers: number;
  geologists: number;
  civilians: number;
  hasCommandable: boolean;
  primary: SelectedUnitDetail | null;
}

export interface SelectedVeinSnapshot {
  x: number;
  y: number;
  resource: MineralType;
  richness: number;
  remaining: number;
  maxAmount: number;
  ownedByLocal: boolean;
}

export interface SelectedMountainSnapshot {
  x: number;
  y: number;
  geologistStatus: HQSpecialistStatus;
}

export interface SelectedBorderStoneSnapshot {
  x: number;
  y: number;
  wx: number;
  wy: number;
  radius: number;
  unexploredCount: number;
  scoutStatus: HQSpecialistStatus;
}

export interface ArmySummary {
  totalSoldiers: number;
  swordsmen: number;
  archers: number;
  inCastle: number;
  inTowers: number;
  highestRank: number;
  towerCount: number;
  geologists: number;
  geologistStatus: HQSpecialistStatus;
  scoutStatus: HQSpecialistStatus;
  freeSettlers: number;
  housingUsed: number;
  housingCap: number;
  combatStrength: number;
  barracksCount: number;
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
  settingWorkArea: boolean;
  pingMode: boolean;
  pingIntent: PingIntent;
  latestPing: LatestPingInfo | null;
  pendingPlacementTile: { x: number; y: number; valid: boolean } | null;

  // Selection
  selectedBuilding: SelectedBuildingSnapshot | null;
  selectedUnits: SelectedUnitsSnapshot | null;
  selectedVein: SelectedVeinSnapshot | null;
  selectedMountain: SelectedMountainSnapshot | null;
  selectedBorderStone: SelectedBorderStoneSnapshot | null;
  army: ArmySummary;

  // Alerts, Toasts & Couch Multiplayer
  alerts: GameAlert[];
  toast: string | null;
  pauseMenuOpen: boolean;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  muted: boolean;
  musicTrackLabel: string;

  // Multiplayer room status
  mpConnected: boolean;
  mpError: string | null;
  mpRoom: RoomStatePayload | null;
  mpChatLog: Array<{ from: PlayerSlotId; text: string }>;
  mpUnreadChat: number;
  matchStats: MatchStatsData | null;
  matchStandings: PlayerStanding[] | null;
  reconnectOffer: ReconnectSessionInfo | null;
  allyIds: number[];

  // Campaign state (Settlers II-inspired chapters)
  campaign: CampaignHudSnapshot | null;
  completedCampaigns: CampaignMissionId[];

  // Mobile device controls (Fullscreen & Screen Wake Lock)
  fullscreenSupported: boolean;
  isFullscreen: boolean;
  isStandalonePwa: boolean;
  wakeLockSupported: boolean;
  wakeLockEnabled: boolean;
  wakeLockActive: boolean;
}

export interface GameCommands {
  startSoloMatch: (nation: CouchNation, mapSize: MapSizeOption, aiCount: number, difficulty: DifficultyLevel) => void;
  startCampaignMission: (missionId: CampaignMissionId) => void;
  startCouchMatch: (seats: CouchSeatConfig[], mapSize: MapSizeOption, localPlayerId: SeatPlayerId, seed?: number) => void;
  continueSavedGame: () => void;
  returnToMenu: () => void;

  // Camera & speed
  setZoom: (z: number) => void;
  focusCastle: () => void;
  focusBarracks: () => void;
  focusTower: () => void;
  focusTile: (x: number, y: number) => void;
  togglePause: () => void;
  cycleGameSpeed: () => void;

  // Mobile device controls
  toggleFullscreen: () => Promise<void>;
  toggleWakeLock: () => Promise<void>;

  // Build & Decor
  startPlaceBuilding: (kind: BuildingType) => void;
  startPlaceDecoration: (tier: DecorationTier) => void;
  confirmPlacement: () => void;
  cancelModes: () => void;

  // Building Context actions
  toggleSelectedBuildingPause: () => void;
  toggleSelectedStorageResource: (resource: ResourceType) => void;
  setSelectedStorageAllAllowed: (allowed: boolean) => void;
  startSetWorkArea: () => void;
  recruitFromSelected: (kind: 'swordsman' | 'archer') => void;
  garrisonSelectedTower: () => void;
  ungarrisonSelectedTower: () => void;
  setTowerGarrisonTarget: (desiredSwordsmen: number, desiredBowmen: number) => void;
  sendTowerSoldierToCastle: (unitId: number) => void;
  callCastleSoldierToTower: (unitId: number) => void;
  promoteCastleSoldier: (kind: 'swordsman' | 'bowman', fromRank: number) => void;
  demolishSelectedBuilding: () => void;
  attackSelectedBuilding: (attackerCount?: number) => void;
  clearSelection: () => void;

  // Settlers & Army actions
  selectUnitGroup: (group: 'geologists') => void;
  issueUnitStanceOrStop: (action: 'stop') => void;
  recruitQuickUnit: (kind: 'geologist') => void;
  sendGeologistToSelectedMountain: () => void;
  sendScoutToSelectedBorderStone: () => void;
  sendGeologistToTile: (x: number, y: number) => void;
  recallHQSpecialist: (kind: 'geologist' | 'scout') => void;

  // Economy Distribution & Ally Gifts
  setDistributionPriority: (resource: number, building: number, weight: number) => void;
  getDistributionSnapshot: () => Array<{ resource: number; building: number; weight: number }>;
  giftResourceToAlly: (toPlayerId: number, resource: ResourceType, amount: number) => void;

  // Couch Multiplayer & Pings
  togglePingMode: () => void;
  setPingIntent: (intent: PingIntent) => void;
  sendCouchChat: (text: string) => void;
  clearUnreadChat: () => void;
  hostCouchRoom: (nation: CouchNation, mode: 'coop' | 'pvp', mapSize: MapSizeOption, seats?: RoomSeatInfo[]) => Promise<void>;
  joinCouchRoom: (roomCode: string, nation: CouchNation) => Promise<void>;
  reconnectCouchRoom: (info: ReconnectSessionInfo) => Promise<void>;
  dismissReconnectOffer: () => void;
  updateCouchSeats: (seats: RoomSeatInfo[]) => void;
  updateMyCouchSeat: (patch: { nation?: CouchNation; ready?: boolean }) => void;
  launchCouchRoomMatch: () => void;
  requestCouchRematch: () => void;
  returnToCouchLobby: () => void;
  leaveCouchRoom: () => void;

  // Save, Audio & Diagnostics
  saveGame: (slot?: number) => void;
  setAudioVolumes: (sfx: number, ambience: number, music: number, muted: boolean) => void;
  nextMusicTrack: () => void;
  downloadDebugDump: () => void;
  reportGitHubIssue: () => void;
  getDebugDumpBundle: () => { filename: string; issueUrl: string; actionCount: number; json: string } | null;

  // Minimap data accessor
  getMinimapData: () => {
    width: number;
    height: number;
    tiles: Array<{ terrain: Terrain; territory: number; explored: boolean; visible: boolean; hasTree?: boolean }>;
    buildings: Array<{ x: number; y: number; ownerId: number; isCastle: boolean }>;
    units: Array<{ x: number; y: number; ownerId: number }>;
    pings: Array<{ x: number; y: number; color: string; age: number }>;
    portalGate?: { x: number; y: number; ownerId: number; captured: boolean } | null;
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
      settingWorkArea: false,
      pingMode: false,
      pingIntent: 'look',
      latestPing: null,
      pendingPlacementTile: null,
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      army: {
        totalSoldiers: 0,
        swordsmen: 0,
        archers: 0,
        inCastle: 0,
        inTowers: 0,
        highestRank: 0,
        towerCount: 0,
        geologists: 0,
        geologistStatus: 'ready',
        scoutStatus: 'ready',
        freeSettlers: 0,
        housingUsed: 0,
        housingCap: 28,
        combatStrength: 100,
        barracksCount: 0,
      },
      alerts: [],
      toast: null,
      pauseMenuOpen: false,
      sfxVolume: 0.7,
      ambienceVolume: 0.45,
      musicVolume: 0.35,
      muted: false,
      musicTrackLabel: 'Founding March (Overture)',
      mpConnected: false,
      mpError: null,
      mpRoom: null,
      mpChatLog: [],
      mpUnreadChat: 0,
      matchStats: null,
      matchStandings: null,
      reconnectOffer: null,
      allyIds: [],
      campaign: null,
      completedCampaigns: loadCompletedCampaignIds(),
      fullscreenSupported: false,
      isFullscreen: false,
      isStandalonePwa: false,
      wakeLockSupported: false,
      wakeLockEnabled: false,
      wakeLockActive: false,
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
