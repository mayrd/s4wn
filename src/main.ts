/**
 * S4WN v2 — Lightweight Entry Point
 *
 * Mounts the Preact UI immediately without loading Babylon.js.
 * Dynamically imports GameController only when the player starts or loads a match.
 */

import { render, h } from 'preact';
import { errorHandler } from './core/ErrorHandler';
import { SaveManager } from './core/SaveManager';
import { GameStore } from './app/GameStore';
import { App } from './ui/App';
import './ui/styles.css';

errorHandler.init();

const uiRoot = document.getElementById('ui-root');
const params = new URLSearchParams(window.location.search);
const isExplorerRoute = params.get('explorer') === '1';
const isEditorRoute = params.get('editor') === '1';

function mountStandaloneEditor(
  size: import('./app/GameStore').MapSizeOption = 80,
  theme: import('./game/VisualThemes').ThemeId = 'spring',
  onPlayMap?: (mapJson: string) => void,
): void {
  if (!uiRoot) return;
  void import('./ui/MapEditorApp').then(({ MapEditorApp }) => {
    render(
      h(MapEditorApp, {
        initialSize: size,
        initialTheme: theme,
        onPlayMap,
        onExit: () => {
          if (isEditorRoute) {
            window.location.href = '/';
          } else {
            bootGameApp();
          }
        },
      }),
      uiRoot,
    );
  });
}

if (isExplorerRoute && uiRoot) {
  void import('./explorer/AssetExplorerApp').then(({ AssetExplorerApp }) => {
    render(h(AssetExplorerApp, {}), uiRoot);
  });
} else if (isEditorRoute && uiRoot) {
  mountStandaloneEditor(80, 'spring');
} else {
  bootGameApp();
}

function bootGameApp(): void {
const store = new GameStore(SaveManager.hasSave());

type ControllerType = import('./app/GameController').GameController;
let controller: ControllerType | null = null;

async function startMatch(
  mode: 'new' | 'load' | 'tutorial',
  nation: import('./app/AssetManifest').PlayableNation = 'romans',
  mapSize: import('./app/GameStore').MapSizeOption = 80,
  theme: import('./game/VisualThemes').ThemeId = 'spring',
  playbackReplay?: import('./core/ReplayLog').ReplayLog,
  scenario: import('./game/ScenarioPresets').ScenarioId = 'standard',
  customMap?: import('./game/ScenarioPresets').CustomMapPayload,
  campaignMissionId?: string,
  mpSession?: {
    client: import('./core/MultiplayerNetcode').MultiplayerClient;
    room: import('./core/MultiplayerNetcode').RoomStatePayload;
    playerId: 1 | 2;
  },
  difficulty: import('./game/EnemyAI').DifficultyLevel = 'normal',
  victoryMode: import('./game/VictoryConditions').VictoryConditionId = 'domination',
  mapSeed?: number,
): Promise<void> {
  if (controller) {
    controller.dispose();
    controller = null;
  }
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #renderCanvas element');
  }
  const { GameController } = await import('./app/GameController');
  controller = new GameController(
    canvas,
    store,
    mode,
    nation,
    mapSize,
    theme,
    playbackReplay,
    scenario,
    customMap,
    campaignMissionId,
    mpSession,
    difficulty,
    victoryMode,
    mapSeed,
  );
  (window as unknown as { s4wnController?: ControllerType }).s4wnController = controller;
}

store.commands = {
  startNewSkirmish: (
    nation = 'romans',
    mapSize = 80,
    theme = 'spring',
    scenario = 'standard',
    difficulty = 'normal',
    victoryMode = 'domination',
    mapSeed,
  ) => {
    void startMatch(
      'new',
      nation,
      mapSize,
      theme,
      undefined,
      scenario,
      undefined,
      undefined,
      undefined,
      difficulty,
      victoryMode,
      mapSeed,
    ).catch((err) => errorHandler.handleError('StartMatch', err));
  },
  startMultiplayerMatch: (session) => {
    const peer = session.room.peers.find((p) => p.playerId === session.playerId);
    const nation = (peer?.nation ?? 'romans') as import('./app/AssetManifest').PlayableNation;
    const mapSize = (session.room.mapSize === 64 || session.room.mapSize === 100 ? session.room.mapSize : 80) as import('./app/GameStore').MapSizeOption;
    const theme = (session.room.theme || 'spring') as import('./game/VisualThemes').ThemeId;
    const scenario = session.room.mode === 'coop' ? 'dark_invasion' : 'standard';
    void startMatch('new', nation, mapSize, theme, undefined, scenario, undefined, undefined, session).catch((err) =>
      errorHandler.handleError('StartMultiplayer', err),
    );
  },
  startCampaignMission: (missionId: string) => {
    void (async () => {
      const { CAMPAIGN_MISSIONS } = await import('./game/CampaignMissions');
      const m = CAMPAIGN_MISSIONS.find((x) => x.id === missionId);
      if (!m) return;
      await startMatch(
        'new',
        m.nation,
        m.mapSize,
        m.theme,
        undefined,
        m.scenario,
        undefined,
        m.id,
        undefined,
        m.difficulty ?? 'normal',
        m.victoryMode ?? 'domination',
      );
    })().catch((err) => errorHandler.handleError('StartCampaign', err));
  },
  startCustomMap: (mapJson: string, nation = 'romans') => {
    void (async () => {
      const { parseCustomMapJson } = await import('./game/ScenarioPresets');
      const custom = parseCustomMapJson(mapJson);
      const mapSize = ([64, 80, 100].includes(custom.width) ? custom.width : 80) as import('./app/GameStore').MapSizeOption;
      const theme = custom.theme ?? 'spring';
      if (uiRoot) render(h(App, { store }), uiRoot);
      await startMatch('new', nation, mapSize, theme, undefined, 'standard', custom);
    })().catch((err) => errorHandler.handleError('StartCustomMap', err));
  },
  startTutorial: () => {
    void startMatch('tutorial', 'romans', 80, 'spring').catch((err) => errorHandler.handleError('StartTutorial', err));
  },
  loadSavedGame: () => {
    const saved = SaveManager.load(0);
    const nation = (saved?.nation && ['romans', 'vikings', 'mayans', 'trojans'].includes(saved.nation)
      ? saved.nation
      : 'romans') as import('./app/AssetManifest').PlayableNation;
    const savedMapW = (saved?.map as { width?: number } | undefined)?.width;
    const mapSize = (savedMapW === 64 || savedMapW === 100 ? savedMapW : 80) as import('./app/GameStore').MapSizeOption;
    const theme = (saved?.theme && ['spring', 'summer', 'autumn', 'winter', 'dark'].includes(saved.theme)
      ? saved.theme
      : 'spring') as import('./game/VisualThemes').ThemeId;
    const difficulty = (saved?.difficulty === 'easy' || saved?.difficulty === 'hard'
      ? saved.difficulty
      : 'normal') as import('./game/EnemyAI').DifficultyLevel;
    const campaignMissionId = saved?.campaignMissionId ?? undefined;
    const victoryMode = (saved?.victoryMode === 'economic' ||
    saved?.victoryMode === 'monument' ||
    saved?.victoryMode === 'diplomatic'
      ? saved.victoryMode
      : 'domination') as import('./game/VictoryConditions').VictoryConditionId;
    const mapSeed = typeof saved?.mapSeed === 'number' ? saved.mapSeed : undefined;
    void startMatch(
      'load',
      nation,
      mapSize,
      theme,
      undefined,
      'standard',
      undefined,
      campaignMissionId,
      undefined,
      difficulty,
      victoryMode,
      mapSeed,
    ).catch((err) => errorHandler.handleError('LoadMatch', err));
  },
  watchReplay: (replayJson: string) => {
    void (async () => {
      const { ReplayLog } = await import('./core/ReplayLog');
      const replay = ReplayLog.fromJson(replayJson);
      const nation = (replay.meta.nation as import('./app/AssetManifest').PlayableNation) || 'romans';
      const mapSize = ([64, 80, 100].includes(replay.meta.mapSize) ? replay.meta.mapSize : 80) as import('./app/GameStore').MapSizeOption;
      const theme = (replay.meta.theme as import('./game/VisualThemes').ThemeId) || 'spring';
      await startMatch('new', nation, mapSize, theme, replay);
    })().catch((err) => errorHandler.handleError('WatchReplay', err));
  },
  openMapEditor: (mapSize = 80, theme = 'spring') => {
    if (controller) {
      controller.dispose();
      controller = null;
    }
    mountStandaloneEditor(mapSize, theme, (mapJson) => {
      store.commands?.startCustomMap(mapJson, 'romans');
    });
  },
  exitToMenu: () => {
    if (controller) {
      controller.dispose();
      controller = null;
    }
    store.update({
      screen: 'menu',
      hasSave: SaveManager.hasSave(),
      pauseMenuOpen: false,
      placingBuilding: null,
      selectedBuilding: null,
      selectedUnits: [],
      selectionBox: null,
      statusMessage: null,
      tutorial: null,
    });
  },
  toggleDayDusk: () => controller?.toggleDayDusk(),
  togglePauseMenu: () => controller?.togglePauseMenu(),
  toggleEconomyPanel: () => controller?.toggleEconomyPanel(),
  toggleWareFlow: () => controller?.toggleWareFlow(),
  setDistributionPriority: (r, b, p) => controller?.setDistributionPriority(r, b, p),
  setTargetQuantity: (r, target) => controller?.setTargetQuantity(r, target),
  marketSell: (r) => controller?.marketSell(r),
  marketBuy: (r) => controller?.marketBuy(r),
  setTradePreferredExport: (kind, r) => controller?.setTradePreferredExport(kind, r),
  openTradePanel: () => controller?.openTradePanel(),
  toggleDiplomacyPanel: () => controller?.toggleDiplomacyPanel(),
  sendTribute: (r) => controller?.sendTribute(r),
  proposeCeasefire: () => controller?.proposeCeasefire(),
  proposePeace: () => controller?.proposePeace(),
  proposeAlliance: () => controller?.proposeAlliance(),
  declareWar: () => controller?.declareWar(),
  markAlertRead: (id) => controller?.markAlertRead(id),
  dismissAlert: (id) => controller?.dismissAlert(id),
  clearAlerts: () => controller?.clearAlerts(),
  toggleRoadMode: () => controller?.toggleRoadMode(),
  sendGeologist: () => controller?.sendGeologist(),
  relocateWorkArea: (idx) => controller?.relocateWorkArea(idx),
  toggleEditor: () => controller?.toggleEditor(),
  setEditorTool: (tool) => controller?.setEditorTool(tool),
  setEditorRadius: (radius) => controller?.setEditorRadius(radius),
  rebuildNature: () => controller?.rebuildNature(),
  exportMapJson: () => controller?.exportMapJson(),
  saveGame: () => controller?.saveGame(),
  saveSlot: (slot) => controller?.saveSlot(slot),
  loadSlot: (slot) => controller?.loadSlot(slot),
  deleteSlot: (slot) => controller?.deleteSlot(slot),
  exportSave: () => controller?.exportSave(),
  exportReplay: () => controller?.exportReplay(),
  garrisonBuilding: (idx) => controller?.garrisonBuilding(idx),
  releaseGarrison: (idx) => controller?.releaseGarrison(idx),
  togglePause: () => controller?.togglePause(),
  toggleMute: () => controller?.toggleMute(),
  setSfxVolume: (v) => controller?.setSfxVolume(v),
  setAmbienceVolume: (v) => controller?.setAmbienceVolume(v),
  setMusicVolume: (v) => controller?.setMusicVolume(v),
  cycleTheme: () => controller?.cycleTheme(),
  cycleWeather: () => controller?.cycleWeather(),
  cycleIdleSpecialist: () => controller?.cycleIdleSpecialist(),
  cycleStalledBuilding: () => controller?.cycleStalledBuilding(),
  cycleQuality: () => controller?.cycleQuality(),
  setGameSpeed: (speed) => controller?.setGameSpeed(speed),
  setPlacingBuilding: (kind) => controller?.setPlacingBuilding(kind),
  setPlacingDecoration: (tier) => controller?.setPlacingDecoration(tier),
  recruitUnit: (kind) => controller?.recruitUnit(kind),
  promoteSelectedUnits: () => controller?.promoteSelectedUnits(),
  commissionVessel: (idx, kind) => controller?.commissionVessel(idx, kind),
  castSpell: (spellId) => controller?.castSpell(spellId),
  toggleBuildingPause: (idx) => controller?.toggleBuildingPause(idx),
  setAllWorkshopsPaused: (paused) => controller?.setAllWorkshopsPaused(paused),
  toggleShortcutsModal: () => controller?.toggleShortcutsModal(),
  toggleConstructionPriority: (idx) => controller?.toggleConstructionPriority(idx),
  repairBuilding: (idx) => controller?.repairBuilding(idx),
  enqueueTraining: (kind) => controller?.enqueueTraining(kind),
  cancelTrainingAt: (index) => controller?.cancelTrainingAt(index),
  toggleAutoSave: () => controller?.toggleAutoSave(),
  convertSpecialistToSettler: (kind) => controller?.convertSpecialistToSettler(kind),
  selectUnitsByKind: (filter) => controller?.selectUnitsByKind(filter),
  toggleStorageResource: (idx, res) => controller?.toggleStorageResource(idx, res),
  setAllStorageResources: (idx, allowed) => controller?.setAllStorageResources(idx, allowed),
  demolishBuilding: (idx) => controller?.demolishBuilding(idx),
  setSelectedUnitsStance: (stance) => controller?.setSelectedUnitsStance(stance),
  startPatrolOrder: () => controller?.startPatrolOrder(),
  startAttackMoveOrder: () => controller?.startAttackMoveOrder(),
  stopSelectedUnits: () => controller?.stopSelectedUnits(),
  pioneerExpandHere: () => controller?.pioneerExpandHere(),
  geologistSurveyHere: () => controller?.geologistSurveyHere(),
  thiefInfiltrate: () => controller?.thiefInfiltrate(),
  gardenerPurify: () => controller?.gardenerPurify(),
  focusCamera: (x, z) => controller?.focusCamera(x, z),
  focusCastle: () => controller?.focusCastle(),
  recallControlGroup: (slot) => controller?.recallControlGroup(slot),
  skipTutorialStep: () => controller?.skipTutorialStep(),
  closeTutorial: () => controller?.closeTutorial(),
  toggleDebug: () => controller?.toggleDebug(),
  toggleFog: () => controller?.toggleFog(),
  toggleTerritory: () => controller?.toggleTerritory(),
  toggleWireframe: () => controller?.toggleWireframe(),
  openBabylonInspector: () => {
    void controller?.openBabylonInspector();
  },
};

if (uiRoot) {
  render(h(App, { store }), uiRoot);
}

window.addEventListener('beforeunload', () => {
  controller?.dispose();
  controller = null;
});
}
