/**
 * S4WN v2 — Typed GameStore (UI <-> Engine Bridge)
 *
 * Pure TypeScript, zero Babylon.js imports.
 * Holds reactive UI state snapshots and command dispatchers so Preact components
 * never touch Babylon.js or GameLoop internals directly.
 */

import { BuildingType, ResourceType } from '../economy/types';
import { UnitKind, UnitState, UnitStance } from '../game/types';
import { MatchOutcome } from '../game/SkirmishSetup';
import { TutorialSnapshot } from '../game/TutorialSteps';
import { ThemeId } from '../game/VisualThemes';
import { SpellId } from '../game/MagicSystem';
import { QualityTier } from '../game/GraphicsQuality';
import { EditorTool, BrushRadius } from '../game/MapEditorBrush';
import { SaveSlotInfo } from '../core/SaveManager';
import { GameAlert } from '../game/AlertInbox';
import { TargetQuantityRule } from '../game/EconomyDistribution';
import { BuildingHealthStatus } from '../game/BuildCapabilities';
import { emptySettlerCensus, SettlerCensusSnapshot } from '../game/SettlerCensus';
import { PlayableNation } from './AssetManifest';
import { TranslationKey } from '../i18n/translations';

export interface EditorStateSnapshot {
  open: boolean;
  tool: EditorTool;
  radius: BrushRadius;
}

export type ScreenMode = 'menu' | 'playing';
export type MapSizeOption = 64 | 80 | 100;

export interface SelectionBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ConstructionMaterialStatus {
  resource: ResourceType;
  needed: number;
  delivered: number;
}

export interface BuildingInputStatus {
  resource: ResourceType;
  required: number;
  buffered: number;
}

export interface BuildingOutputStatus {
  resource: ResourceType;
  amount: number;
  waitingOnGround: number;
}

export interface StorageItemStatus {
  resource: ResourceType;
  stored: number;
  allowed: boolean;
}

export interface UnitTaskDescriptor {
  key: TranslationKey;
  params?: Record<string, string | number>;
  buildingKind?: BuildingType;
  resourceType?: ResourceType;
}

export interface SelectedBuildingSnapshot {
  index: number;
  kind: BuildingType;
  ownerId: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  constructionProgress: number;
  constructionPhase: 'digging' | 'materials' | 'building' | 'complete';
  constructionMaterials: ConstructionMaterialStatus[];
  diggerAssigned: number | null;
  builderAssigned: number | null;
  isActive: boolean;
  healthStatus: BuildingHealthStatus;
  inputs: BuildingInputStatus[];
  outputs: BuildingOutputStatus[];
  productionProgress: number;
  assignedSettlers: number;
  maxSettlers: number;
  requiresSettler: boolean;
  garrisonCount?: number;
  maxGarrison?: number;
  outputPileCount?: number;
  outputLimit?: number;
  storageItems?: StorageItemStatus[];
  storageCapacityBonus?: number;
  housingBonus?: number;
  canDemolish?: boolean;
  workCenterX?: number;
  workCenterY?: number;
  highPriority?: boolean;
  repairCost?: Array<{ resource: ResourceType; amount: number }>;
  mineVein?: { resource: ResourceType; remaining: number; maxAmount: number; richness: number };
}

export interface SelectedUnitSnapshot {
  id: number;
  kind: UnitKind;
  ownerId: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  rank: number;
  state: UnitState;
  stance: UnitStance;
  role: 'Carrier' | 'Digger' | 'Builder' | 'Worker' | 'Pioneer' | 'Soldier' | 'Idle';
  carrying: { resource: ResourceType; amount: number } | null;
  taskSummary: string;
  taskDescriptor?: UnitTaskDescriptor;
  onOwnedTile: boolean;
}

export interface MinimapSnapshot {
  width: number;
  height: number;
  terrainRgba?: Uint8ClampedArray;
  playerBuildings: Array<{ x: number; y: number }>;
  enemyBuildings: Array<{ x: number; y: number }>;
  playerUnits: Array<{ x: number; y: number }>;
  enemyUnits: Array<{ x: number; y: number }>;
  pings?: Array<{ x: number; y: number; category: string }>;
  veins?: import('../game/MinimapLayers').MinimapVeinMarker[];
  cameraX: number;
  cameraZ: number;
}

export interface DebugSnapshot {
  open: boolean;
  fps: number;
  ticks: number;
  fogEnabled: boolean;
  territoryVisible: boolean;
  wireframe: boolean;
  hoverTile: { x: number; y: number; terrain: string; owner: number; elev: number } | null;
}

export interface BuildingOverviewEntry {
  index: number;
  kind: BuildingType;
  x: number;
  y: number;
  status: BuildingHealthStatus;
  isActive: boolean;
}

export interface ActiveTradeMissionSnapshot {
  id: number;
  kind: 'land' | 'sea';
  exportResource: ResourceType;
  cargoAmount: number;
  progress: number;
  returning: boolean;
}

export interface TradeSnapshot {
  hasTradeHub: boolean;
  marketCount: number;
  dockCount: number;
  landPreferredExport: ResourceType | null;
  seaPreferredExport: ResourceType | null;
  missions: ActiveTradeMissionSnapshot[];
}

export interface DiplomacySnapshot {
  stance: import('../game/Diplomacy').DiplomaticStance;
  relation: number;
  ceasefireSeconds: number;
  sharedVision: boolean;
  tributesSent: number;
  history: string[];
}

export interface GameSnapshot {
  screen: ScreenMode;
  nation: PlayableNation;
  theme: ThemeId;
  weatherOverride: import('../game/WeatherControl').WeatherOverride;
  idleSpecialistCount: number;
  stalledBuildingCount: number;
  quality: QualityTier;
  dayDuskCycle: boolean;
  muted: boolean;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  hasSave: boolean;
  pauseMenuOpen: boolean;
  economyPanelOpen: boolean;
  diplomacyPanelOpen: boolean;
  shortcutsModalOpen: boolean;
  economyInitialTab: 'stockpile' | 'overview' | 'chains' | 'trade' | 'settlers';
  roadMode: boolean;
  wareFlowVisible: boolean;
  distributionRules: Array<{ resource: ResourceType; building: BuildingType; label: string; priority: number }>;
  targetQuantities: TargetQuantityRule[];
  trade: TradeSnapshot;
  diplomacy: DiplomacySnapshot;
  census: SettlerCensusSnapshot;
  trainingQueue: UnitKind[];
  autoSaveEnabled: boolean;
  alerts: GameAlert[];
  unreadAlertCount: number;
  buildingOverview: BuildingOverviewEntry[];
  resourceHistory: Record<number, number[]>;
  saveSlots: Array<SaveSlotInfo | null>;
  editor: EditorStateSnapshot;
  isPaused: boolean;
  gameSpeed: number;
  gameTime: number;
  outcome: MatchOutcome;
  mana: number;
  maxMana: number;
  resources: Record<number, number>;
  resourceRates: Record<number, number>;
  storageCapacity: number;
  combatStrength: number;
  population: number;
  freeSettlers: number;
  housingCap: number;
  militaryCount: number;
  placingBuilding: BuildingType | null;
  placingDecoration: import('../game/Decorations').DecorationTier | null;
  selectedBuilding: SelectedBuildingSnapshot | null;
  selectedUnits: SelectedUnitSnapshot[];
  tacticalOrderMode: 'patrol' | 'attack_move' | null;
  controlGroups: Array<{ slot: number; count: number }>;
  selectionBox: SelectionBox | null;
  statusMessage: string | null;
  tutorial: TutorialSnapshot | null;
  campaignProgress: import('../game/CampaignMissions').CampaignProgressSnapshot | null;
  victoryProgress: import('../game/VictoryConditions').VictoryProgressSnapshot | null;
  mapSeed: number | null;
  nextCampaignMission: { id: string; title: string } | null;
  matchStats: import('../game/MatchStats').MatchStatsData | null;
  minimap: MinimapSnapshot | null;
  debug: DebugSnapshot;
}

export interface GameCommands {
  startNewSkirmish: (
    nation?: PlayableNation,
    mapSize?: MapSizeOption,
    theme?: ThemeId,
    scenario?: import('../game/ScenarioPresets').ScenarioId,
    difficulty?: import('../game/EnemyAI').DifficultyLevel,
    victoryMode?: import('../game/VictoryConditions').VictoryConditionId,
    mapSeed?: number,
  ) => void;
  startCampaignMission: (missionId: string) => void;
  startMultiplayerMatch: (session: {
    client: import('../core/MultiplayerNetcode').MultiplayerClient;
    room: import('../core/MultiplayerNetcode').RoomStatePayload;
    playerId: 1 | 2;
  }) => void;
  startCustomMap: (mapJson: string, nation?: PlayableNation) => void;
  startTutorial: () => void;
  loadSavedGame: () => void;
  watchReplay: (replayJson: string) => void;
  openMapEditor: (mapSize?: MapSizeOption, theme?: ThemeId) => void;
  exitToMenu: () => void;
  toggleDayDusk: () => void;
  togglePauseMenu: () => void;
  toggleEconomyPanel: () => void;
  toggleWareFlow: () => void;
  setDistributionPriority: (resource: ResourceType, building: BuildingType, priority: number) => void;
  setTargetQuantity: (resource: ResourceType, target: number) => void;
  marketSell: (resource: ResourceType) => void;
  marketBuy: (resource: ResourceType) => void;
  setTradePreferredExport: (kind: 'land' | 'sea', resource: ResourceType | null) => void;
  openTradePanel: () => void;
  toggleDiplomacyPanel: () => void;
  sendTribute: (resource: ResourceType) => void;
  proposeCeasefire: () => void;
  proposePeace: () => void;
  proposeAlliance: () => void;
  declareWar: () => void;
  markAlertRead: (id: number) => void;
  dismissAlert: (id: number) => void;
  clearAlerts: () => void;
  toggleRoadMode: () => void;
  sendGeologist: () => void;
  relocateWorkArea: (buildingIndex: number) => void;
  toggleEditor: () => void;
  setEditorTool: (tool: EditorTool) => void;
  setEditorRadius: (radius: BrushRadius) => void;
  rebuildNature: () => void;
  exportMapJson: () => void;
  saveGame: () => void;
  saveSlot: (slot: number) => void;
  loadSlot: (slot: number) => void;
  deleteSlot: (slot: number) => void;
  exportSave: () => void;
  exportReplay: () => void;
  garrisonBuilding: (buildingIndex: number) => void;
  releaseGarrison: (buildingIndex: number) => void;
  togglePause: () => void;
  toggleMute: () => void;
  setSfxVolume: (volume: number) => void;
  setAmbienceVolume: (volume: number) => void;
  setMusicVolume: (volume: number) => void;
  cycleTheme: () => void;
  cycleWeather: () => void;
  cycleIdleSpecialist: () => void;
  cycleStalledBuilding: () => void;
  cycleQuality: () => void;
  setGameSpeed: (speed: number) => void;
  setPlacingBuilding: (kind: BuildingType | null) => void;
  setPlacingDecoration: (tier: import('../game/Decorations').DecorationTier | null) => void;
  recruitUnit: (kind: UnitKind) => void;
  promoteSelectedUnits: () => void;
  commissionVessel: (buildingIndex: number, kind: 'warship' | 'ferry') => void;
  castSpell: (spellId: SpellId) => void;
  toggleBuildingPause: (buildingIndex: number) => void;
  setAllWorkshopsPaused: (paused: boolean) => void;
  toggleShortcutsModal: () => void;
  toggleConstructionPriority: (buildingIndex: number) => void;
  repairBuilding: (buildingIndex: number) => void;
  enqueueTraining: (kind: UnitKind) => void;
  cancelTrainingAt: (index: number) => void;
  toggleAutoSave: () => void;
  convertSpecialistToSettler: (kind: UnitKind) => void;
  selectUnitsByKind: (filter: 'military' | 'pioneer' | 'geologist' | 'thief' | 'gardener') => void;
  toggleStorageResource: (buildingIndex: number, resource: ResourceType) => void;
  setAllStorageResources: (buildingIndex: number, allowed: boolean) => void;
  demolishBuilding: (buildingIndex: number) => void;
  setSelectedUnitsStance: (stance: UnitStance) => void;
  startPatrolOrder: () => void;
  startAttackMoveOrder: () => void;
  stopSelectedUnits: () => void;
  pioneerExpandHere: () => void;
  geologistSurveyHere: () => void;
  thiefInfiltrate: () => void;
  gardenerPurify: () => void;
  focusCamera: (x: number, z: number) => void;
  focusCastle: () => void;
  recallControlGroup: (slot: number) => void;
  skipTutorialStep: () => void;
  closeTutorial: () => void;
  toggleDebug: () => void;
  toggleFog: () => void;
  toggleTerritory: () => void;
  toggleWireframe: () => void;
  openBabylonInspector: () => void;
}

type Listener = (snapshot: GameSnapshot) => void;

export class GameStore {
  private snapshot: GameSnapshot;
  private listeners = new Set<Listener>();
  public commands: GameCommands | null = null;

  constructor(hasSave = false) {
    this.snapshot = {
      screen: 'menu',
      nation: 'romans',
      theme: 'spring',
      weatherOverride: 'auto',
      idleSpecialistCount: 0,
      stalledBuildingCount: 0,
      quality: 'medium',
      dayDuskCycle: false,
      muted: false,
      sfxVolume: 0.85,
      ambienceVolume: 0.65,
      musicVolume: 0.35,
      hasSave,
      pauseMenuOpen: false,
      economyPanelOpen: false,
      diplomacyPanelOpen: false,
      shortcutsModalOpen: false,
      economyInitialTab: 'stockpile',
      roadMode: false,
      wareFlowVisible: false,
      distributionRules: [],
      targetQuantities: [],
      trade: {
        hasTradeHub: false,
        marketCount: 0,
        dockCount: 0,
        landPreferredExport: null,
        seaPreferredExport: null,
        missions: [],
      },
      diplomacy: {
        stance: 'war',
        relation: 20,
        ceasefireSeconds: 0,
        sharedVision: false,
        tributesSent: 0,
        history: [],
      },
      census: emptySettlerCensus(),
      trainingQueue: [],
      autoSaveEnabled: true,
      alerts: [],
      unreadAlertCount: 0,
      buildingOverview: [],
      resourceHistory: {},
      saveSlots: [null, null, null],
      editor: { open: false, tool: 'forest', radius: 2 },
      isPaused: false,
      gameSpeed: 1,
      gameTime: 0,
      outcome: 'playing',
      mana: 30,
      maxMana: 100,
      resources: {
        [ResourceType.Wood]: 0,
        [ResourceType.Planks]: 0,
        [ResourceType.Stone]: 0,
        [ResourceType.Bread]: 0,
        [ResourceType.Coal]: 0,
        [ResourceType.IronIngots]: 0,
        [ResourceType.Gold]: 0,
        [ResourceType.Tools]: 0,
        [ResourceType.Weapons]: 0,
      },
      resourceRates: {},
      storageCapacity: 50,
      combatStrength: 0,
      population: 0,
      freeSettlers: 0,
      housingCap: 28,
      militaryCount: 0,
      placingBuilding: null,
      placingDecoration: null,
      selectedBuilding: null,
      selectedUnits: [],
      tacticalOrderMode: null,
      controlGroups: [],
      selectionBox: null,
      statusMessage: null,
      tutorial: null,
      campaignProgress: null,
      victoryProgress: null,
      mapSeed: null,
      nextCampaignMission: null,
      matchStats: null,
      minimap: null,
      debug: {
        open: false,
        fps: 0,
        ticks: 0,
        fogEnabled: true,
        territoryVisible: true,
        wireframe: false,
        hoverTile: null,
      },
    };
  }

  getSnapshot(): GameSnapshot {
    return this.snapshot;
  }

  update(patch: Partial<GameSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const fn of this.listeners) {
      fn(this.snapshot);
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}
