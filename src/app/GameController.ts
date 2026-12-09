/**
 * S4WN v2 — GameController (Composition Root)
 *
 * Thin orchestrator connecting Babylon.js Engine/Scene, GameLoop, renderers,
 * CameraController, InputController, and GameStore.
 */

import {
  Engine,
  Scene,
  HemisphericLight,
  DirectionalLight,
  Vector3,
  Color3,
  Color4,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
} from '@babylonjs/core';
import { GameLoop } from '../game/GameLoop';
import { createRomanSkirmish, recruitPlayerUnit, PLAYER_ID, ENEMY_ID } from '../game/SkirmishSetup';
import { evaluateVictoryCondition, VictoryConditionId } from '../game/VictoryConditions';
import { ScenarioId, CustomMapPayload } from '../game/ScenarioPresets';
import { TutorialTracker } from '../game/TutorialSteps';
import {
  BuildingType,
  buildCost,
  buildingInputs,
  buildingName,
  buildingOutputs,
  productionInterval,
  requiresSettler,
  resourceName,
  ResourceType,
} from '../economy/types';
import { Terrain, UnitKind, UnitStance, UnitState } from '../game/types';
import { SaveManager } from '../core/SaveManager';
import { ReplayLog } from '../core/ReplayLog';
import { soundManager } from '../audio/SoundManager';
import { SplatTerrainRenderer } from '../rendering/SplatTerrainRenderer';
import { WaterRenderer } from '../rendering/WaterRenderer';
import { FogOfWarRenderer } from '../rendering/FogOfWarRenderer';
import { TerritoryRenderer } from '../rendering/TerritoryRenderer';
import { EnvironmentRenderer } from '../rendering/EnvironmentRenderer';
import { BuildingRenderer } from '../rendering/BuildingRenderer';
import { UnitRenderer } from '../rendering/UnitRenderer';
import { EffectsRenderer } from '../rendering/EffectsRenderer';
import { ResourceRenderer } from '../rendering/ResourceRenderer';
import { RoadRenderer } from '../rendering/RoadRenderer';
import { ShipRenderer } from '../rendering/ShipRenderer';
import { WildlifeRenderer } from '../rendering/WildlifeRenderer';
import { ScenicPropsRenderer } from '../rendering/ScenicPropsRenderer';
import { WeatherRenderer } from '../rendering/WeatherRenderer';
import { AtmosphereRenderer } from '../rendering/AtmosphereRenderer';
import { CityLifeRenderer } from '../rendering/CityLifeRenderer';
import { PostFxManager } from '../rendering/PostFxManager';
import { GlbAssetCache } from '../rendering/GlbAssetCache';
import { ThemeId, getVisualTheme, nextThemeId } from '../game/VisualThemes';
import { MagicSystem, SpellId } from '../game/MagicSystem';
import {
  CAMPAIGN_MISSIONS,
  markCampaignMissionComplete,
  evaluateCampaignMission,
  loadCompletedCampaignIds,
} from '../game/CampaignMissions';
import {
  evaluateAchievements,
  loadUnlockedAchievements,
  saveUnlockedAchievements,
} from '../game/Achievements';
import { i18n } from '../i18n/store';
import { QUALITY_PRESETS, nextQualityTier } from '../game/GraphicsQuality';
import { applyMapBrush, EditorTool, BrushRadius } from '../game/MapEditorBrush';
import { computeCameraBiomeWeights } from '../game/AudioEcology';
import { findWaterfallSites } from '../game/ScenicFeatures';
import { evaluateBuildingStatus, getBuildingInfluenceRadius } from '../game/BuildCapabilities';
import { ControlGroupManager } from '../game/ControlGroups';
import { getWarMachineLabel, promoteSoldier } from '../game/MilitaryWarfare';
import { executeMarketBuy, executeMarketSell, hasCompletedTradeHub } from '../game/MarketExchange';
import { DecorationTier, getDecorationSpec } from '../game/Decorations';
import {
  computeSettlerCensus,
  convertSpecialistToSettler as convertSpecialistUnit,
  isConvertibleSpecialist,
} from '../game/SettlerCensus';
import { computeRepairCost, executeBuildingRepair } from '../game/BuildingRepair';
import { isTrainableMilitaryKind, TrainingQueueManager } from '../game/TrainingQueue';
import { buildMinimapVeinMarkers } from '../game/MinimapLayers';
import { nextWeatherOverride, WeatherOverride } from '../game/WeatherControl';
import { findIdleSpecialists, pickNextIdleSpecialist } from '../game/IdleSpecialistFinder';
import { ResourceRateTracker } from '../game/ResourceRateTracker';
import { recordMatchHistory } from '../game/MatchHistory';
import { stepGameSpeed } from '../game/GameSpeedControl';
import { tickBuildingSiege } from '../game/BuildingSiege';
import { findNearestEnemyTargetForThief } from '../game/SpecialistOrders';
import { countBuildingIssues, pickNextStalledBuilding } from '../game/OverviewFilter';
import { DecorationRenderer } from '../rendering/DecorationRenderer';
import { VesselKind } from '../game/NavalFleet';
import { computeWareFlowLinks } from '../game/ProductionChains';
import {
  computeStateChecksum,
  LockstepCoordinator,
  MultiplayerClient,
  RoomStatePayload,
} from '../core/MultiplayerNetcode';
import { CameraController } from './CameraController';
import { InputController } from './InputController';
import { GameStore, DebugSnapshot, MapSizeOption, EditorStateSnapshot } from './GameStore';
import { PlayableNation, getOpposingNation } from './AssetManifest';

export class GameController {
  private engine: Engine;
  private scene: Scene;
  private hemiLight: HemisphericLight;
  private sunLight: DirectionalLight;
  private gameLoop: GameLoop;
  private atmosphereRenderer: AtmosphereRenderer;
  private terrainRenderer: SplatTerrainRenderer;
  private waterRenderer: WaterRenderer;
  private fogRenderer: FogOfWarRenderer;
  private territoryRenderer: TerritoryRenderer;
  private envRenderer: EnvironmentRenderer;
  private wildlifeRenderer: WildlifeRenderer;
  private scenicRenderer: ScenicPropsRenderer;
  private roadRenderer: RoadRenderer;
  private shipRenderer: ShipRenderer;
  private cityLifeRenderer: CityLifeRenderer;
  private decorationRenderer: DecorationRenderer;
  private postFx: PostFxManager;
  private glbCache: GlbAssetCache;
  private buildingRenderer: BuildingRenderer;
  private unitRenderer: UnitRenderer;
  private effectsRenderer: EffectsRenderer;
  private resourceRenderer: ResourceRenderer;
  private cameraController: CameraController;
  private inputController: InputController;
  private tutorial: TutorialTracker;
  private magic = new MagicSystem();
  private themeId: ThemeId;

  private lastProdCount = new Map<number, number>();
  private completedBuildings = new Set<number>();
  private startCamX = 0;
  private startCamZ = 0;
  private cameraMoved = false;
  private recruitedCount = 0;

  private debugState: DebugSnapshot = {
    open: false,
    fps: 0,
    ticks: 0,
    fogEnabled: true,
    territoryVisible: true,
    wireframe: false,
    hoverTile: null,
  };
  private statusTimer = 0;
  private statusMessage: string | null = null;
  private uiSyncAccum = 0;
  private audioEcologyAccum = 0;
  private workshopAudioAccum = 0;
  private waterfallSites: Array<{ x: number; z: number }> = [];
  private elapsedSec = 0;
  private disposed = false;
  private outcomeAnnounced = false;
  private pauseMenuOpen = false;
  private economyPanelOpen = false;
  private diplomacyPanelOpen = false;
  private shortcutsModalOpen = false;
  private barracksCycleIdx = 0;
  private economyInitialTab: 'stockpile' | 'overview' | 'chains' | 'trade' | 'settlers' = 'stockpile';
  private roadMode = false;
  private lastRoadTile: { x: number; z: number } | null = null;
  private wareFlowVisible = false;
  private relocatingBuildingIndex: number | null = null;
  private tacticalOrderMode: 'patrol' | 'attack_move' | null = null;
  private placingDecoration: DecorationTier | null = null;
  private editorState: EditorStateSnapshot = { open: false, tool: 'forest', radius: 2 };
  private playerNation: PlayableNation;
  private replayLog: ReplayLog;
  private playbackReplay: ReplayLog | null = null;
  private minimapRgba: Uint8ClampedArray | null = null;
  private lastMinimapTick = -100;
  private lastBlightVersion = -1;
  private workAreaFlag: TransformNode | null = null;
  private weatherRenderer!: WeatherRenderer;
  private weatherOverride: WeatherOverride = 'auto';
  private lastIdleSpecialistId: number | null = null;
  private lastStalledBuildingId: number | null = null;
  private resourceRateTracker = new ResourceRateTracker();
  private dayDuskCycle = false;
  private rallyPoint: { x: number; z: number } | null = null;
  private controlGroups = new ControlGroupManager();
  private soldierCycleIdx = 0;
  private resourceHistory: Record<number, number[]> = {};
  private campaignMissionId: string | null = null;
  private victoryMode: VictoryConditionId = 'domination';
  private mapSeed: number | null = null;
  private trainingQueue = new TrainingQueueManager();
  private trainingTickAccum = 0;
  private autoSaveEnabled = true;
  private autoSaveAccum = 0;
  private unlockedAchievements = new Set<string>(loadUnlockedAchievements());
  private lastAchievementCheckTick = -100;
  private mpClient: MultiplayerClient | null = null;
  private mpCoordinator: LockstepCoordinator | null = null;
  private mpRoom: RoomStatePayload | null = null;
  private mpLastDesyncCount = 0;
  private onResize: () => void;
  private onKeyDown: (e: KeyboardEvent) => void;
  private onFirstGesture: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    private store: GameStore,
    mode: 'new' | 'load' | 'tutorial' = 'new',
    nation: PlayableNation = 'romans',
    mapSize: MapSizeOption = 80,
    theme: ThemeId = 'spring',
    playbackReplay?: ReplayLog,
    scenario: ScenarioId = 'standard',
    customMap?: CustomMapPayload,
    campaignMissionId?: string,
    mpSession?: { client: MultiplayerClient; room: RoomStatePayload; playerId: 1 | 2 },
    difficulty: import('../game/EnemyAI').DifficultyLevel = 'normal',
    victoryMode: VictoryConditionId = 'domination',
    mapSeed?: number,
  ) {
    this.playerNation = mode === 'tutorial' ? 'romans' : nation;
    this.themeId = theme;
    this.campaignMissionId = campaignMissionId ?? null;
    this.victoryMode = mode === 'tutorial' ? 'domination' : victoryMode;
    this.mapSeed = typeof mapSeed === 'number' && Number.isFinite(mapSeed) ? Math.floor(mapSeed) : null;
    if (mpSession) {
      this.mpClient = mpSession.client;
      this.mpRoom = mpSession.room;
      this.mpCoordinator = new LockstepCoordinator(mpSession.playerId, 2);
      this.mpClient.setHandlers({
        onRemoteTurn: (tick, _playerId, commands, checksum) => {
          this.mpCoordinator?.receiveRemoteTurn(tick, commands, checksum);
        },
        onChat: (from, text) => {
          this.setStatus(`💬 P${from}: ${text}`);
        },
        onError: (msg) => this.setStatus(`🌐 ${msg}`),
      });
      this.setStatus(
        `🌐 Room ${this.mpRoom.roomCode} (${this.mpRoom.mode === 'coop' ? '2P Co-op' : '1v1 PvP'} · P${mpSession.playerId})`,
      );
    }
    this.replayLog = new ReplayLog(this.playerNation, mapSize, theme);
    this.playbackReplay = playbackReplay ?? null;
    this.tutorial = new TutorialTracker(mode === 'tutorial');
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;
    this.scene.clearColor = new Color4(0.55, 0.76, 0.94, 1.0);
    // Warm aerial-perspective horizon haze for landscape depth
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.68, 0.80, 0.92);
    this.scene.fogDensity = 0.0042;

    // Warm Mediterranean sunlight
    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.78;
    hemi.groundColor = new Color3(0.32, 0.30, 0.22);
    this.hemiLight = hemi;

    const sun = new DirectionalLight('sun', new Vector3(-0.45, -0.85, -0.35), this.scene);
    sun.intensity = 0.92;
    this.sunLight = sun;

    // Create or restore match
    const size = mode === 'tutorial' ? 80 : mapSize;
    this.gameLoop = createRomanSkirmish({
      width: size,
      height: size,
      nation: this.playerNation,
      scenario: mode === 'tutorial' ? 'standard' : scenario,
      customMap,
      difficulty,
      seed: this.mapSeed ?? undefined,
      victoryMode: this.victoryMode,
    });
    if (mode === 'load') {
      const saved = SaveManager.load(0);
      if (saved) {
        this.gameLoop.applySaveData(saved);
        this.gameLoop.state.isPaused = false;
        if (typeof saved.mana === 'number') {
          this.magic.mana = Math.max(0, Math.min(this.magic.maxMana, saved.mana));
        }
        if (saved.controlGroups) {
          this.controlGroups.deserialize(saved.controlGroups);
        }
        if (saved.campaignMissionId !== undefined) {
          this.campaignMissionId = saved.campaignMissionId ?? null;
        }
        if (
          saved.victoryMode === 'domination' ||
          saved.victoryMode === 'economic' ||
          saved.victoryMode === 'monument' ||
          saved.victoryMode === 'diplomatic'
        ) {
          this.victoryMode = saved.victoryMode;
        }
        if (typeof saved.mapSeed === 'number' || saved.mapSeed === null) {
          this.mapSeed = saved.mapSeed;
        }
        if (saved.trainingQueue) {
          this.trainingQueue.deserialize(saved.trainingQueue);
        }
        if (
          saved.weatherOverride === 'auto' ||
          saved.weatherOverride === 'clear' ||
          saved.weatherOverride === 'rain' ||
          saved.weatherOverride === 'snow'
        ) {
          this.weatherOverride = saved.weatherOverride;
        }
      }
    }

    const map = this.gameLoop.map;

    // Seed initial completed/production tracking so starting buildings don't pop "Complete!"
    for (const b of this.gameLoop.economy.buildings) {
      if (b.constructionProgress >= 1.0) this.completedBuildings.add(b.index);
      this.lastProdCount.set(b.index, b.productionCounter);
    }

    // Center camera on Player 1 Castle
    const pCastle = this.gameLoop.economy.buildings.find(b => b.ownerId === PLAYER_ID);
    const startX = pCastle ? pCastle.x : Math.floor(map.width * 0.28);
    const startZ = pCastle ? pCastle.y : Math.floor(map.height * 0.28);
    this.startCamX = startX;
    this.startCamZ = startZ;
    this.cameraController = new CameraController(this.scene, canvas, map, startX, startZ);

    // GPU-tiered Post-FX (ACES Filmic + Bloom + FXAA + SSAO2 + Soft Directional Shadows)
    this.postFx = new PostFxManager(this.scene, this.cameraController.camera, this.sunLight, this.engine);
    const isLowTier = this.postFx.getTier() === 'low';
    const registerShadowCaster = (mesh: Parameters<PostFxManager['registerShadowCaster']>[0]) =>
      this.postFx.registerShadowCaster(mesh);

    // Atmospheric Rayleigh/Mie sky dome + procedural PBR sky IBL cubemap
    this.atmosphereRenderer = new AtmosphereRenderer(this.scene);
    this.atmosphereRenderer.setLowQuality(isLowTier);
    this.atmosphereRenderer.build();

    // Build all world renderers
    this.terrainRenderer = new SplatTerrainRenderer(this.scene, map, isLowTier ? 1 : 2);
    this.terrainRenderer.setLowQuality(isLowTier);
    this.terrainRenderer.build();
    this.terrainRenderer.setShadowSource(
      this.postFx.getShadowMap(),
      this.postFx.getShadowMapSize(),
      this.postFx.isShadowFloat(),
    );

    this.fogRenderer = new FogOfWarRenderer(this.scene, map, isLowTier ? 1 : 2);
    this.fogRenderer.build();
    const fowTex = this.fogRenderer.getTexture();

    this.waterRenderer = new WaterRenderer(this.scene, map.width, map.height, map, fowTex);
    this.waterRenderer.setLowQuality(isLowTier);
    this.waterRenderer.build();

    this.territoryRenderer = new TerritoryRenderer(this.scene, map, isLowTier ? 1 : 2);
    this.territoryRenderer.build();

    this.glbCache = new GlbAssetCache(this.scene);

    this.envRenderer = new EnvironmentRenderer(this.scene, map, this.glbCache, fowTex, registerShadowCaster);
    this.envRenderer.setLowQuality(isLowTier);
    this.envRenderer.build();

    this.wildlifeRenderer = new WildlifeRenderer(this.scene, map, fowTex);
    this.wildlifeRenderer.build();

    this.scenicRenderer = new ScenicPropsRenderer(this.scene, map, this.glbCache, fowTex);
    this.scenicRenderer.build();

    this.buildingRenderer = new BuildingRenderer(
      this.scene,
      map,
      this.glbCache,
      nation,
      registerShadowCaster,
    );
    this.unitRenderer = new UnitRenderer(this.scene, map, this.glbCache, nation);
    this.effectsRenderer = new EffectsRenderer(this.scene, map);
    this.resourceRenderer = new ResourceRenderer(this.scene, map, this.glbCache);
    this.roadRenderer = new RoadRenderer(this.scene, map, fowTex);
    this.roadRenderer.setLowQuality(isLowTier);
    this.roadRenderer.build(this.gameLoop.roadNetwork);
    this.shipRenderer = new ShipRenderer(this.scene, map, this.glbCache, fowTex, registerShadowCaster);
    this.cityLifeRenderer = new CityLifeRenderer(this.scene, map, this.glbCache, fowTex, registerShadowCaster);
    this.cityLifeRenderer.setLowQuality(isLowTier);
    this.decorationRenderer = new DecorationRenderer(this.scene, map, registerShadowCaster, this.glbCache, fowTex);
    this.weatherRenderer = new WeatherRenderer(this.scene, map.width, map.height);
    this.weatherRenderer.setEnabled(!isLowTier);
    this.weatherRenderer.applyTheme(this.themeId);

    // Apply selected seasonal / atmospheric theme across sky, IBL, lights, terrain, roads, water & foliage
    this.applyTheme(this.themeId);

    // Preload the 2 active nations' buildings, units, monuments, 19 shared 3D resources, 11 sculpted nature, 3 ship & (on GPU) 4 city prop .glb prefabs
    void this.glbCache.preloadNations([nation, getOpposingNation(nation)], !isLowTier).then(() => {
      if (this.disposed) return;
      this.buildingRenderer.rebuildCompleted(this.gameLoop.economy.buildings);
      this.unitRenderer.rebuildAll();
      this.resourceRenderer.rebuildAll();
      this.envRenderer.rebuild();
      this.envRenderer.applyTheme(getVisualTheme(this.themeId));
      this.scenicRenderer.rebuild();
      this.shipRenderer.rebuildAll();
      this.cityLifeRenderer.invalidate();
      this.decorationRenderer.rebuildAll(this.gameLoop.decorations.getDecorations());
    });

    if (this.playbackReplay) {
      this.setStatus(`📽️ Watching Replay (${this.playbackReplay.getCommands().length} commands)`);
    }

    // Wire RTS input
    this.inputController = new InputController(
      this.scene,
      canvas,
      this.gameLoop,
      this.buildingRenderer,
      {
        onSelectionChanged: () => this.pushSnapshot(),
        onSelectionBoxChanged: (box) => this.store.update({ selectionBox: box }),
        onPlacingChanged: (kind) => this.store.update({ placingBuilding: kind }),
        onHoverTile: (tile) => {
          this.debugState = { ...this.debugState, hoverTile: tile };
        },
        onStatus: (msg) => this.setStatus(msg),
        onOrderPulse: (x, z, isAttack) => this.effectsRenderer.spawnOrderPulse(x, z, isAttack),
        onEditorClick: (x, y) => this.handleEditorPaint(x, y),
        onSetRallyPoint: (_bIdx, x, z) => {
          this.rallyPoint = { x, z };
          this.updateWorkAreaFlag({ x, z });
          this.setStatus(`⚑ Barracks Rally Point set to (${x}, ${z})`);
          this.pushSnapshot();
        },
        onTogglePause: () => this.togglePause(),
        onToggleDebug: () => this.toggleDebug(),
      },
    );

    // Refresh overlays, spawn projectile arcs, production popups & check siege each tick
    this.gameLoop.onTick(() => {
      if (this.playbackReplay) {
        const due = this.playbackReplay.popCommandsForTick(this.gameLoop.state.ticks);
        for (const cmd of due) {
          const p = cmd.payload as Record<string, number>;
          if (cmd.type === 'set_distribution') {
            this.gameLoop.distribution.setPriority(p.resource as ResourceType, p.building as BuildingType, p.priority);
          } else if (cmd.type === 'garrison_add') {
            this.garrisonBuilding(p.buildingIndex);
          } else if (cmd.type === 'garrison_release') {
            this.releaseGarrison(p.buildingIndex);
          } else if (cmd.type === 'build_road') {
            this.gameLoop.roadNetwork.buildStoneRoad(p.x, p.y, this.gameLoop.map, PLAYER_ID);
            this.roadRenderer.refreshIfDirty(this.gameLoop.roadNetwork);
          } else if (cmd.type === 'geologist_survey') {
            this.gameLoop.geologist.surveyAround(p.x, p.y, 14);
          }
        }
      }
      this.processBuildingSiege();
      this.checkBuildingFeedback();
      this.magic.tick(this.gameLoop.economy, this.gameLoop.unitManager);
      if (this.tutorial.evaluate({
        loop: this.gameLoop,
        cameraMoved: this.cameraMoved,
        recruitedCount: this.recruitedCount,
      })) {
        soundManager.play('win', 0.4);
      }
      for (const proj of this.gameLoop.enemyAI.recentProjectiles) {
        this.effectsRenderer.spawnArrow(proj.fromX, proj.fromY, proj.toX, proj.toY);
      }
      if (this.gameLoop.state.ticks % 8 === 0) {
        const camPos = this.cameraController.camera.target;
        const camRadius = this.cameraController.camera.radius;
        for (const u of this.gameLoop.unitManager.getAliveUnits()) {
          if (u.projectileTargetX !== null && u.projectileTargetY !== null) {
            if (u.kind === UnitKind.WarMachine) {
              this.effectsRenderer.spawnSiegeBoulder(u.x, u.y, u.projectileTargetX, u.projectileTargetY);
              soundManager.playSpatial('siege_hit', u.projectileTargetX, u.projectileTargetY, camPos.x, camPos.z, camRadius, 0.72);
            } else {
              this.effectsRenderer.spawnArrow(u.x, u.y, u.projectileTargetX, u.projectileTargetY);
            }
          }
        }
      }
      if (this.gameLoop.darkBlight.version !== this.lastBlightVersion) {
        this.lastBlightVersion = this.gameLoop.darkBlight.version;
        this.terrainRenderer.updateBlight(this.gameLoop.darkBlight.getBlightData());
        for (const ev of this.gameLoop.darkBlight.consumePurifications()) {
          this.effectsRenderer.spawnPurifySparkle(ev.x, ev.y);
          soundManager.play('build', 0.25);
        }
        for (const ev of this.gameLoop.darkBlight.recentSpreads) {
          this.effectsRenderer.spawnBlightPuff(ev.x, ev.y);
        }
        this.gameLoop.darkBlight.recentSpreads = [];
      }
      if (this.mpClient && this.mpCoordinator) {
        const tick = this.gameLoop.state.ticks;
        const checksum =
          tick % 50 === 0
            ? computeStateChecksum({
                ticks: tick,
                resources: this.gameLoop.economy.resources,
                buildings: this.gameLoop.economy.buildings,
                units: this.gameLoop.unitManager.units,
                blightedCount: this.gameLoop.darkBlight.blightedCount,
              })
            : undefined;
        this.mpClient.send(this.mpCoordinator.flushLocalTurn(tick, checksum));
        const scheduled = this.mpCoordinator.drainCommandsForTick(tick);
        for (const cmd of scheduled) {
          if (cmd.playerId === this.mpCoordinator.localPlayerId) continue;
          const p = cmd.payload as Record<string, number>;
          if (cmd.type === 'build_road') {
            this.gameLoop.roadNetwork.buildStoneRoad(p.x, p.y, this.gameLoop.map, cmd.playerId);
            this.roadRenderer.refreshIfDirty(this.gameLoop.roadNetwork);
          } else if (cmd.type === 'geologist_survey') {
            this.gameLoop.geologist.surveyAround(p.x, p.y, 14);
          }
        }
        if (this.mpCoordinator.desyncs.length > this.mpLastDesyncCount) {
          const latest = this.mpCoordinator.desyncs[this.mpCoordinator.desyncs.length - 1];
          this.mpLastDesyncCount = this.mpCoordinator.desyncs.length;
          this.gameLoop.alertInbox.push(
            {
              category: 'warfare',
              title: `Multiplayer desync @ tick ${latest.tick}`,
              detail: `Local ${latest.localHash} ≠ Remote ${latest.remoteHash}`,
              x: this.startCamX,
              y: this.startCamZ,
              tick,
              dedupeKey: `mp-desync:${latest.tick}`,
            },
            100,
          );
        }
      }
      this.territoryRenderer.refresh();
      this.fogRenderer.refresh();
    });

    // Resize handling
    this.onResize = () => this.engine.resize();
    window.addEventListener('resize', this.onResize);

    this.onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const k = e.key.toLowerCase();
      if (k >= '1' && k <= '9') {
        const slot = Number(k);
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const sel = Array.from(this.inputController.getSelectedUnitIds());
          if (sel.length > 0) {
            this.controlGroups.assign(slot, sel);
            this.setStatus(`Assigned ${sel.length} unit${sel.length > 1 ? 's' : ''} to Group ${slot}`);
            this.pushSnapshot();
          }
        } else {
          this.recallControlGroup(slot);
        }
        return;
      }
      if (k === 'h') {
        this.cameraController.focusOn(this.startCamX, this.startCamZ);
        this.setStatus('Centered on Castle');
        this.pushSnapshot();
      } else if (k === ' ') {
        e.preventDefault();
        const alerts = this.gameLoop.alertInbox.getAlerts();
        const target = alerts.find(a => !a.read) ?? alerts[0];
        if (target) {
          this.cameraController.focusOn(target.x, target.y);
          this.gameLoop.alertInbox.markRead(target.id);
          this.setStatus(`🔔 ${target.title}`);
        } else {
          this.cameraController.focusOn(this.startCamX, this.startCamZ);
          this.setStatus('Centered on Castle');
        }
        this.pushSnapshot();
      } else if (k === 'e') {
        this.toggleEconomyPanel();
      } else if (k === 'n') {
        this.cycleIdleSpecialist();
      } else if (k === 'j') {
        this.cycleStalledBuilding();
      } else if (e.key === '+' || e.key === '=') {
        const next = stepGameSpeed(this.gameLoop.state.gameSpeed, 1);
        this.setGameSpeed(next);
      } else if (e.key === '-' || e.key === '_') {
        const next = stepGameSpeed(this.gameLoop.state.gameSpeed, -1);
        this.setGameSpeed(next);
      } else if (k === 'r') {
        this.toggleRoadMode();
      } else if (k === 'p') {
        this.togglePause();
      } else if (k === 'tab') {
        e.preventDefault();
        const fighters = this.gameLoop.unitManager
          .getAliveUnits()
          .filter(u => u.ownerId === PLAYER_ID && u.canFight() && !u.isGarrisoned());
        if (fighters.length > 0) {
          const u = fighters[this.soldierCycleIdx % fighters.length];
          this.soldierCycleIdx = (this.soldierCycleIdx + 1) % fighters.length;
          this.inputController.setSelectedUnitIds([u.id]);
          this.cameraController.focusOn(u.x, u.y);
          this.pushSnapshot();
        }
      } else if (k === 't') {
        const selIds = Array.from(this.inputController.getSelectedUnitIds());
        const hasFighters = selIds.some((id) => {
          const u = this.gameLoop.unitManager.getUnit(id);
          return Boolean(u && u.isAlive() && u.ownerId === PLAYER_ID && u.canFight());
        });
        if (hasFighters) {
          this.startPatrolOrder();
        } else {
          this.cycleTheme();
        }
      } else if (k === 'f') {
        const selIds = Array.from(this.inputController.getSelectedUnitIds());
        const hasFighters = selIds.some((id) => {
          const u = this.gameLoop.unitManager.getUnit(id);
          return Boolean(u && u.isAlive() && u.ownerId === PLAYER_ID && u.canFight());
        });
        if (hasFighters) {
          this.startAttackMoveOrder();
        }
      } else if (k === 'x') {
        if (this.inputController.getSelectedUnitIds().size > 0) {
          this.stopSelectedUnits();
        }
      } else if (k === 'm') {
        this.toggleMute();
      } else if (k === 'home') {
        this.focusCastle();
      } else if (k === 'b') {
        this.cycleBarracks();
      } else if (k === '?' || k === 'h') {
        this.toggleShortcutsModal();
      } else if (k === 'escape' && this.shortcutsModalOpen) {
        this.shortcutsModalOpen = false;
        this.pushSnapshot();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);

    // Cache waterfall locations for spatial waterfall ambience & unlock audio on first gesture
    this.waterfallSites = findWaterfallSites(map, 3);
    this.onFirstGesture = () => {
      soundManager.unlock();
      window.removeEventListener('pointerdown', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
    };
    window.addEventListener('pointerdown', this.onFirstGesture, { passive: true });
    window.addEventListener('keydown', this.onFirstGesture, { passive: true });

    // Initialize audio safely
    soundManager.generateDefaults();

    // Sync initial meshes & UI snapshot
    this.buildingRenderer.sync(this.gameLoop.economy.buildings);
    this.resourceRenderer.sync(this.gameLoop.economy.logistics.getItems());
    this.unitRenderer.sync(this.gameLoop.unitManager.units, this.inputController.getSelectedUnitIds(), 0);
    this.pushSnapshot();

    // Start render loop
    this.engine.runRenderLoop(() => this.frame());
  }

  /** Emit floating "+1 Resource" labels and completion bursts for player buildings. */
  private checkBuildingFeedback(): void {
    for (const b of this.gameLoop.economy.buildings) {
      if (b.ownerId !== PLAYER_ID || b.hp <= 0) continue;

      if (b.constructionProgress >= 1.0 && !this.completedBuildings.has(b.index)) {
        this.completedBuildings.add(b.index);
        this.effectsRenderer.spawnConstructionBurst(b.x, b.y);
        soundManager.play('place', 0.5);
      }

      const prev = this.lastProdCount.get(b.index) ?? 0;
      if (b.productionCounter > prev) {
        this.lastProdCount.set(b.index, b.productionCounter);
        const outs = buildingOutputs(b.kind);
        if (outs.length > 0) {
          this.effectsRenderer.spawnFloatingLabel(b.x, b.y, `+${outs[0].amount} ${resourceName(outs[0].resource)}`);
        }
      }
    }
  }

  /** Allow soldiers & War Machines within siege reach of a hostile building to attack & destroy it. */
  private processBuildingSiege(): void {
    for (const volley of this.gameLoop.navalFleet.recentVolleys) {
      this.effectsRenderer.spawnArrow(volley.fromX, volley.fromY, volley.toX, volley.toY);
    }
    const hits = tickBuildingSiege(
      this.gameLoop.economy,
      this.gameLoop.unitManager,
      (a, b) => this.gameLoop.diplomacy.isHostile(a, b),
    );
    const camPos = this.cameraController.getTargetXZ();
    const camRadius = this.cameraController.camera.radius;
    let playedSfx = false;
    for (const hit of hits) {
      if (hit.attackerKind === UnitKind.WarMachine) {
        this.effectsRenderer.spawnSiegeBoulder(hit.fromX, hit.fromY, hit.toX, hit.toY);
        if (!playedSfx) {
          soundManager.playSpatial('siege_hit', hit.toX, hit.toY, camPos.x, camPos.z, camRadius, 0.7);
          playedSfx = true;
        }
      } else if (hit.attackerKind === UnitKind.Bowman || hit.attackerKind === UnitKind.Shaman) {
        this.effectsRenderer.spawnArrow(hit.fromX, hit.fromY, hit.toX, hit.toY);
        if (!playedSfx) {
          soundManager.playSpatial('bow_twang', hit.fromX, hit.fromY, camPos.x, camPos.z, camRadius, 0.5);
          playedSfx = true;
        }
      } else {
        this.effectsRenderer.spawnWorkChips(hit.toX, hit.toY, 'stone');
        if (!playedSfx) {
          soundManager.playSpatial('sword_clash', hit.toX, hit.toY, camPos.x, camPos.z, camRadius, 0.55);
          playedSfx = true;
        }
      }
      if (hit.destroyed) {
        this.effectsRenderer.spawnSiegeImpact(hit.toX, hit.toY);
        soundManager.play('destroy', 0.65);
      }
    }
  }

  private frame(): void {
    const dt = Math.min(0.1, this.engine.getDeltaTime() / 1000);
    this.elapsedSec += dt;

    this.cameraController.update(dt);
    const camPos = this.cameraController.getTargetXZ();
    if (!this.cameraMoved && (Math.hypot(camPos.x - this.startCamX, camPos.z - this.startCamZ) > 2 || Math.abs(this.cameraController.camera.radius - 36) > 3)) {
      this.cameraMoved = true;
    }
    this.gameLoop.viewCuller.setCenter(camPos.x, camPos.z);

    this.gameLoop.update(dt);
    this.atmosphereRenderer.update(dt);
    this.postFx.updateShadowFocus(camPos.x, camPos.z);
    this.terrainRenderer.updateShadowMatrix(
      this.postFx.getShadowTransformMatrix(),
      this.postFx.getShadowDepthValues(),
    );
    this.terrainRenderer.update(dt);
    this.waterRenderer.update(dt);
    this.envRenderer.update(dt);
    this.wildlifeRenderer.update(dt);
    this.scenicRenderer.update(dt, this.gameLoop.economy.buildings);
    const camRadius = this.cameraController.getRadius();
    for (const ev of this.gameLoop.workerAI.drainVisualEvents()) {
      if (ev.type === 'tree_fall') {
        this.effectsRenderer.spawnFallingTree(ev.x, ev.y);
        soundManager.playSpatial('tree_fall', ev.x, ev.y, camPos.x, camPos.z, camRadius, 0.85);
      } else if (ev.type === 'tree_plant') {
        this.effectsRenderer.spawnPlantedSapling(ev.x, ev.y);
        soundManager.playSpatial('sapling_plant', ev.x, ev.y, camPos.x, camPos.z, camRadius, 0.55);
      } else if (ev.type === 'work_chips') {
        this.effectsRenderer.spawnWorkChips(ev.x, ev.y, ev.kind);
        const foley = ev.kind === 'stone' ? 'pickaxe_clink' : ev.kind === 'grain' ? 'scythe_swish' : 'axe_chop';
        soundManager.playSpatial(foley, ev.x, ev.y, camPos.x, camPos.z, camRadius, 0.65);
      }
    }
    for (const cev of this.gameLoop.drainCombatVisualEvents()) {
      if (cev.type === 'heal') {
        this.effectsRenderer.spawnHealBurst(cev.x, cev.y);
      } else if (cev.type === 'tower_capture') {
        this.effectsRenderer.spawnCaptureBurst(cev.x, cev.y, cev.ownerId ?? 1);
        soundManager.play('horn', 0.55);
      } else if (cev.type === 'raid_warning') {
        soundManager.playSpatial('war_horn', cev.x, cev.y, camPos.x, camPos.z, 1000, 0.85);
        this.effectsRenderer.spawnOrderPulse(cev.x, cev.y, true);
        this.setStatus('📯 Incoming Enemy Raid!');
      } else if (cev.type === 'theft') {
        this.effectsRenderer.spawnFloatingLabel(cev.x, cev.y, '🗡️ +1 Gold', '#ffd54f');
        soundManager.play('click', 0.35);
      }
    }

    // Periodic ambient workshop Foley (doors, mill, sawmill, smithy anvil, furnace, mines, waterwheel, bees, construction)
    this.workshopAudioAccum += dt;
    if (this.workshopAudioAccum >= 0.45 && !this.gameLoop.state.isPaused) {
      this.workshopAudioAccum = 0;
      for (const b of this.gameLoop.economy.buildings) {
        if (b.hp <= 0) continue;
        if (b.constructionProgress < 1.0) {
          soundManager.playSpatial('hammer_build', b.x, b.y, camPos.x, camPos.z, camRadius, 0.42);
          continue;
        }
        if (b.doorOpenTimer && b.doorOpenTimer >= 8) {
          soundManager.playSpatial('door_creak', b.x, b.y, camPos.x, camPos.z, camRadius, 0.45);
        }
        if (!b.isActive) continue;
        switch (b.kind) {
          case BuildingType.Sawmill:
            soundManager.playSpatial('saw_stroke', b.x, b.y, camPos.x, camPos.z, camRadius, 0.42);
            break;
          case BuildingType.Mill:
            soundManager.playSpatial('mill_turn', b.x, b.y, camPos.x, camPos.z, camRadius, 0.38);
            break;
          case BuildingType.Weaponsmith:
          case BuildingType.Toolsmith:
          case BuildingType.WeaponFoundry:
            soundManager.playSpatial('anvil_clang', b.x, b.y, camPos.x, camPos.z, camRadius, 0.46);
            break;
          case BuildingType.Smelter:
          case BuildingType.IronSmelter:
          case BuildingType.GoldSmelter:
          case BuildingType.Bakery:
            soundManager.playSpatial('furnace_crackle', b.x, b.y, camPos.x, camPos.z, camRadius, 0.36);
            break;
          case BuildingType.Mine:
          case BuildingType.CoalMine:
          case BuildingType.IronOreMine:
          case BuildingType.GoldMine:
          case BuildingType.SulfurMine:
            soundManager.playSpatial('mine_hoist', b.x, b.y, camPos.x, camPos.z, camRadius, 0.36);
            break;
          case BuildingType.Waterworks:
            soundManager.playSpatial('water_splash', b.x, b.y, camPos.x, camPos.z, camRadius, 0.35);
            break;
          case BuildingType.Apiary:
            soundManager.playSpatial('bee_buzz', b.x, b.y, camPos.x, camPos.z, camRadius, 0.30);
            break;
          default:
            break;
        }
      }
    }

    // Dynamic living nature soundscape cross-faded by camera biome weights + theme
    this.audioEcologyAccum += dt;
    if (this.audioEcologyAccum >= 0.25) {
      this.audioEcologyAccum = 0;
      const weights = computeCameraBiomeWeights(
        this.gameLoop.map,
        camPos.x,
        camPos.z,
        this.waterfallSites,
      );
      soundManager.updateNatureEcology(weights, this.themeId);
    }
    soundManager.updateAmbience(dt);

    this.effectsRenderer.update(dt, this.gameLoop.economy.buildings, this.buildingRenderer);
    this.buildingRenderer.sync(
      this.gameLoop.economy.buildings,
      (x, y) => this.gameLoop.economy.logistics.getStackCountNear(x, y, 1.8),
    );
    this.buildingRenderer.update(dt, this.elapsedSec, this.gameLoop.economy.buildings);

    // Show live work-area / territory influence ring when a building is selected (not placing)
    if (this.store.getSnapshot().placingBuilding === null) {
      const selIdx = this.inputController.getSelectedBuildingIndex();
      const selB = selIdx !== null ? this.gameLoop.economy.getBuilding(selIdx) : undefined;
      if (selB && selB.hp > 0) {
        const radius = getBuildingInfluenceRadius(selB.kind);
        if (radius > 0) {
          this.buildingRenderer.updateInfluenceRing(
            selB.workCenterX ?? selB.x,
            selB.workCenterY ?? selB.y,
            radius,
            'gold',
          );
        } else {
          this.buildingRenderer.hideInfluenceRing();
        }
      } else {
        this.buildingRenderer.hideInfluenceRing();
      }
    }
    if (this.wareFlowVisible) {
      this.buildingRenderer.syncWareFlow(computeWareFlowLinks(this.gameLoop.economy.buildings, PLAYER_ID));
    }
    this.roadRenderer.refreshIfDirty(this.gameLoop.roadNetwork);
    this.shipRenderer.sync(
      this.gameLoop.economy.buildings,
      this.gameLoop.geologist.getDiscoveredVeins(),
      this.elapsedSec,
      this.gameLoop.navalFleet.getVessels(),
    );
    this.cityLifeRenderer.sync(this.gameLoop.economy.buildings, this.gameLoop.roadNetwork, dt);
    this.decorationRenderer.sync(this.gameLoop.decorations.getDecorations());
    this.resourceRenderer.sync(this.gameLoop.economy.logistics.getItems());
    this.unitRenderer.sync(
      this.gameLoop.unitManager.units,
      this.inputController.getSelectedUnitIds(),
      this.elapsedSec,
    );

    if (this.statusTimer > 0) {
      this.statusTimer -= dt;
      if (this.statusTimer <= 0) this.statusMessage = null;
    }

    const camTarget = this.cameraController.getTargetXZ();
    this.weatherRenderer.update(dt, camTarget.x, camTarget.z);
    if (this.dayDuskCycle) {
      const dusk = 0.5 - 0.5 * Math.cos(this.elapsedSec * 0.08);
      this.sunLight.intensity = 0.94 - dusk * 0.42;
      this.hemiLight.intensity = 0.78 - dusk * 0.34;
      this.sunLight.direction.set(-0.45 - dusk * 0.35, -0.85 + dusk * 0.48, -0.35);
      this.atmosphereRenderer.setDuskAmount(dusk);
      this.cityLifeRenderer.setDuskAmount(dusk);
    }

    // Process Barracks Training Queue once per second while active
    if (!this.gameLoop.state.isPaused && this.trainingQueue.size() > 0) {
      this.trainingTickAccum += dt;
      if (this.trainingTickAccum >= 1.0) {
        this.trainingTickAccum = 0;
        const trained = this.trainingQueue.tryProcessNext((kind) =>
          recruitPlayerUnit(this.gameLoop, kind),
        );
        if (trained.trained && trained.unit) {
          this.recruitedCount++;
          soundManager.play('build', 0.42);
          this.effectsRenderer.spawnConstructionBurst(trained.unit.x, trained.unit.y);
          this.effectsRenderer.spawnFloatingLabel(trained.unit.x, trained.unit.y, '⚔️ Trained!', '#f6d57a');
        }
      }
    }

    // Periodic Auto-Save (every 180s of active play)
    if (this.autoSaveEnabled && !this.gameLoop.state.isPaused && !this.outcomeAnnounced) {
      this.autoSaveAccum += dt;
      if (this.autoSaveAccum >= 180) {
        this.autoSaveAccum = 0;
        const saved = this.gameLoop.save(0, this.playerNation, {
          theme: this.themeId,
          weatherOverride: this.weatherOverride,
          campaignMissionId: this.campaignMissionId,
          victoryMode: this.victoryMode,
          mapSeed: this.mapSeed,
          mana: this.magic.mana,
          controlGroups: this.controlGroups.serialize(),
          trainingQueue: this.trainingQueue.serialize(),
        });
        if (saved) {
          this.setStatus('💾 Auto-saved');
        }
      }
    }

    this.uiSyncAccum += dt;
    if (this.uiSyncAccum >= 0.15) {
      this.uiSyncAccum = 0;
      this.pushSnapshot();
    }

    this.scene.render();
  }

  // ── Command Handlers (invoked by Preact UI via GameStore) ──────────

  toggleDayDusk(): void {
    this.dayDuskCycle = !this.dayDuskCycle;
    if (!this.dayDuskCycle) {
      this.atmosphereRenderer.setDuskAmount(0);
      this.cityLifeRenderer.setDuskAmount(0);
      this.applyTheme(this.themeId);
    }
    this.setStatus(this.dayDuskCycle ? '🌅 Day/Dusk cycle enabled' : '☀️ Static daylight restored');
    this.pushSnapshot();
  }

  setPlacingBuilding(kind: BuildingType | null): void {
    if (kind !== null) this.placingDecoration = null;
    this.inputController.setPlacingBuilding(kind);
    this.pushSnapshot();
  }

  setPlacingDecoration(tier: DecorationTier | null): void {
    this.placingDecoration = this.placingDecoration === tier ? null : tier;
    if (this.placingDecoration !== null) {
      this.inputController.setPlacingBuilding(null);
      const spec = getDecorationSpec(this.playerNation, this.placingDecoration);
      this.setStatus(`Click map inside territory to place ${spec.names[i18n.getLocale()]}`);
    } else {
      this.setStatus('Monument placement canceled');
    }
    this.pushSnapshot();
  }

  recruitUnit(kind: UnitKind): void {
    const res = recruitPlayerUnit(this.gameLoop, kind);
    if (res.ok) {
      this.recruitedCount++;
      if (
        res.unitId !== undefined &&
        this.rallyPoint &&
        (kind === UnitKind.Swordsman ||
          kind === UnitKind.Bowman ||
          kind === UnitKind.SquadLeader ||
          kind === UnitKind.WarMachine)
      ) {
        this.gameLoop.unitManager.moveUnitTo(res.unitId, this.rallyPoint.x, this.rallyPoint.z, this.gameLoop.map);
      }
      soundManager.play('select', 0.45);
      const label =
        kind === UnitKind.WarMachine ? getWarMachineLabel(this.playerNation) : UnitKind[kind];
      this.setStatus(`Recruited ${label}`);
    } else {
      soundManager.play('error', 0.45);
      this.setStatus(res.reason ?? 'Cannot recruit unit');
    }
    this.pushSnapshot();
  }

  promoteSelectedUnits(): void {
    const selectedIds = this.inputController.getSelectedUnitIds();
    let promoted = 0;
    let lastErr: string | undefined;
    for (const id of selectedIds) {
      const u = this.gameLoop.unitManager.getUnit(id);
      if (!u || u.ownerId !== PLAYER_ID) continue;
      const res = promoteSoldier(u, this.gameLoop.economy);
      if (res.ok) {
        promoted++;
        this.effectsRenderer.spawnFloatingLabel(u.x, u.y, `★ Lv.${res.newRank + 1}`, '#ffe082');
      } else if (res.reason) {
        lastErr = res.reason;
      }
    }
    if (promoted > 0) {
      soundManager.play('win', 0.45);
      this.setStatus(`Promoted ${promoted} soldier${promoted > 1 ? 's' : ''}!`);
    } else {
      soundManager.play('error', 0.45);
      this.setStatus(lastErr ?? 'Cannot promote selected unit(s)');
    }
    this.pushSnapshot();
  }

  commissionVessel(buildingIndex: number, kind: VesselKind): void {
    const dock = this.gameLoop.economy.getBuilding(buildingIndex);
    if (!dock) return;
    const res = this.gameLoop.navalFleet.commissionVessel(
      kind,
      dock,
      this.gameLoop.map,
      this.gameLoop.economy,
      PLAYER_ID,
    );
    if (res.ok && res.vessel) {
      soundManager.play('build', 0.5);
      this.effectsRenderer.spawnConstructionBurst(res.vessel.x, res.vessel.y);
      this.setStatus(kind === 'warship' ? '⛵ Commissioned Warship!' : '⛴️ Commissioned Ferry Ship!');
    } else {
      soundManager.play('error', 0.45);
      this.setStatus(res.reason ?? 'Cannot commission vessel');
    }
    this.pushSnapshot();
  }

  castSpell(spellId: SpellId): void {
    const res = this.magic.castSpell(
      spellId,
      this.playerNation,
      this.gameLoop.economy,
      this.gameLoop.unitManager,
    );
    if (res.ok) {
      this.gameLoop.matchStats.recordSpellCast(1);
      soundManager.play('win', 0.5);
      if (res.targetX !== undefined && res.targetY !== undefined) {
        this.effectsRenderer.spawnConstructionBurst(res.targetX, res.targetY);
        this.effectsRenderer.spawnFloatingLabel(res.targetX, res.targetY, 'Divine Power!', '#d8b4ff');
      }
      this.setStatus(res.message);
    } else {
      soundManager.play('error', 0.45);
      this.setStatus(res.message);
    }
    this.pushSnapshot();
  }

  skipTutorialStep(): void {
    this.tutorial.skipStep();
    this.pushSnapshot();
  }

  closeTutorial(): void {
    this.tutorial.close();
    this.pushSnapshot();
  }

  togglePause(): void {
    this.gameLoop.togglePause();
    this.pushSnapshot();
  }

  toggleMute(): void {
    soundManager.toggleMute();
    this.pushSnapshot();
  }

  setSfxVolume(volume: number): void {
    soundManager.setSfxVolume(volume);
    this.pushSnapshot();
  }

  setAmbienceVolume(volume: number): void {
    soundManager.setAmbienceVolume(volume);
    this.pushSnapshot();
  }

  setMusicVolume(volume: number): void {
    soundManager.setMusicVolume(volume);
    this.pushSnapshot();
  }

  toggleEconomyPanel(): void {
    this.economyPanelOpen = !this.economyPanelOpen;
    if (this.economyPanelOpen) {
      this.economyInitialTab = 'stockpile';
    }
    this.pushSnapshot();
  }

  openTradePanel(): void {
    this.economyInitialTab = 'trade';
    this.economyPanelOpen = true;
    this.pauseMenuOpen = false;
    this.pushSnapshot();
  }

  marketSell(resource: ResourceType): void {
    const res = executeMarketSell(this.gameLoop.economy, resource, PLAYER_ID);
    soundManager.play(res.ok ? 'build' : 'error', res.ok ? 0.35 : 0.4);
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  marketBuy(resource: ResourceType): void {
    const res = executeMarketBuy(this.gameLoop.economy, resource, PLAYER_ID);
    soundManager.play(res.ok ? 'build' : 'error', res.ok ? 0.35 : 0.4);
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  setTradePreferredExport(kind: 'land' | 'sea', resource: ResourceType | null): void {
    if (kind === 'land') {
      this.gameLoop.economy.tradeRoutes.setPreferredExport(resource);
    } else {
      this.gameLoop.economy.maritimeTrade.setPreferredExport(resource);
    }
    this.pushSnapshot();
  }

  toggleDiplomacyPanel(): void {
    this.diplomacyPanelOpen = !this.diplomacyPanelOpen;
    if (this.diplomacyPanelOpen) {
      this.economyPanelOpen = false;
      this.pauseMenuOpen = false;
    }
    this.pushSnapshot();
  }

  sendTribute(resource: ResourceType): void {
    const res = this.gameLoop.diplomacy.sendTribute(this.gameLoop.economy, resource);
    soundManager.play(res.ok ? 'build' : 'error', res.ok ? 0.35 : 0.4);
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  proposeCeasefire(): void {
    const res = this.gameLoop.diplomacy.proposeCeasefire(this.gameLoop.economy);
    soundManager.play(res.ok ? 'win' : 'error', res.ok ? 0.4 : 0.4);
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  proposePeace(): void {
    const res = this.gameLoop.diplomacy.proposePeace();
    soundManager.play(res.ok ? 'win' : 'error', res.ok ? 0.45 : 0.4);
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  proposeAlliance(): void {
    const res = this.gameLoop.diplomacy.proposeAlliance();
    soundManager.play(res.ok ? 'win' : 'error', res.ok ? 0.5 : 0.4);
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  declareWar(): void {
    const res = this.gameLoop.diplomacy.declareWar();
    if (res.ok) {
      soundManager.play('horn', 0.55);
    }
    this.setStatus(res.message);
    this.pushSnapshot();
  }

  toggleWareFlow(): void {
    this.wareFlowVisible = !this.wareFlowVisible;
    if (this.wareFlowVisible) {
      const links = computeWareFlowLinks(this.gameLoop.economy.buildings, PLAYER_ID);
      this.buildingRenderer.syncWareFlow(links);
      this.setStatus(`⛓️ Ware-Flow overlay ON (${links.length} supply links)`);
    } else {
      this.buildingRenderer.hideWareFlow();
      this.setStatus('Ware-Flow overlay OFF');
    }
    this.pushSnapshot();
  }

  setDistributionPriority(resource: ResourceType, building: BuildingType, priority: number): void {
    this.gameLoop.distribution.setPriority(resource, building, priority);
    this.replayLog.record(this.gameLoop.state.ticks, 'set_distribution', { resource, building, priority });
    this.pushSnapshot();
  }

  setTargetQuantity(resource: ResourceType, target: number): void {
    this.gameLoop.distribution.setTargetQuantity(resource, target);
    this.pushSnapshot();
  }

  markAlertRead(id: number): void {
    this.gameLoop.alertInbox.markRead(id);
    this.pushSnapshot();
  }

  dismissAlert(id: number): void {
    this.gameLoop.alertInbox.dismiss(id);
    this.pushSnapshot();
  }

  clearAlerts(): void {
    this.gameLoop.alertInbox.clear();
    this.pushSnapshot();
  }

  exportReplay(): void {
    const json = this.replayLog.toJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `s4wn-replay-${this.playerNation}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.setStatus(`Exported replay (${this.replayLog.getCommands().length} commands)`);
    this.pushSnapshot();
  }

  garrisonBuilding(buildingIndex: number): void {
    const b = this.gameLoop.economy.getBuilding(buildingIndex);
    if (!b || b.ownerId !== PLAYER_ID) return;
    const maxCap =
      b.kind === BuildingType.GuardTower
        ? 4
        : b.kind === BuildingType.Castle || b.kind === BuildingType.Fortress || b.kind === BuildingType.DarkFortress
          ? 8
          : 0;
    if (maxCap === 0) return;
    const current = this.gameLoop.economy.getGarrisonUnits(buildingIndex);
    if (current.length >= maxCap) {
      this.setStatus('Tower garrison is full');
      this.pushSnapshot();
      return;
    }

    // Find nearest free player soldier
    let bestSoldier = null;
    let bestDist = Infinity;
    for (const u of this.gameLoop.unitManager.getAliveUnits()) {
      if (u.ownerId !== PLAYER_ID || !u.canFight() || u.isGarrisoned()) continue;
      const d = Math.hypot(u.x - b.x, u.y - b.y);
      if (d < bestDist) {
        bestDist = d;
        bestSoldier = u;
      }
    }

    if (!bestSoldier) {
      this.setStatus('No free soldiers available to garrison');
      this.pushSnapshot();
      return;
    }

    this.gameLoop.unitManager.garrisonUnit(bestSoldier.id, buildingIndex);
    this.gameLoop.economy.garrisonUnit(buildingIndex, bestSoldier.id);
    this.replayLog.record(this.gameLoop.state.ticks, 'garrison_add', { buildingIndex, unitId: bestSoldier.id });
    this.setStatus(`Garrisoned soldier (${current.length + 1}/${maxCap})`);
    this.pushSnapshot();
  }

  releaseGarrison(buildingIndex: number): void {
    const b = this.gameLoop.economy.getBuilding(buildingIndex);
    if (!b || b.ownerId !== PLAYER_ID) return;
    const ids = this.gameLoop.economy.getGarrisonUnits(buildingIndex);
    for (const uid of ids) {
      this.gameLoop.unitManager.ungarrisonUnit(uid);
      this.gameLoop.economy.ungarrisonUnit(buildingIndex, uid);
      const u = this.gameLoop.unitManager.getUnit(uid);
      if (u) {
        u.x = b.x;
        u.y = b.y + 1.4;
      }
    }
    this.replayLog.record(this.gameLoop.state.ticks, 'garrison_release', { buildingIndex });
    this.setStatus(`Released ${ids.length} garrisoned soldier(s)`);
    this.pushSnapshot();
  }

  toggleRoadMode(): void {
    this.roadMode = !this.roadMode;
    this.lastRoadTile = null;
    this.relocatingBuildingIndex = null;
    this.setStatus(
      this.roadMode
        ? 'Stone Road mode active — click two points to pave a stone road (+25% speed)'
        : 'Stone Road mode off',
    );
    this.pushSnapshot();
  }

  sendGeologist(): void {
    const cam = this.cameraController.getTargetXZ();
    const found = this.gameLoop.geologist.surveyAround(cam.x, cam.z, 14);
    this.replayLog.record(this.gameLoop.state.ticks, 'geologist_survey', { x: cam.x, y: cam.z });
    soundManager.playSpatial('pickaxe_clink', cam.x, cam.z, cam.x, cam.z, this.cameraController.getRadius(), 0.7);
    if (found.length > 0) {
      for (const v of found.slice(0, 4)) {
        this.effectsRenderer.spawnFloatingLabel(v.x, v.y, `⛏️ ${resourceName(v.resource)}`, '#ffe082');
      }
      this.setStatus(`Geologist discovered ${found.length} mountain mineral vein(s)! (+50% mine speed)`);
    } else {
      this.setStatus('Geologist surveyed nearby mountains — pan over mountains and try again.');
    }
    this.pushSnapshot();
  }

  relocateWorkArea(buildingIndex: number): void {
    this.relocatingBuildingIndex = buildingIndex;
    this.roadMode = false;
    this.setStatus('Left-click on the map to set this building’s work-area flag');
    this.pushSnapshot();
  }

  cycleTheme(): void {
    const next = nextThemeId(this.themeId);
    this.applyTheme(next);
    this.setStatus(`Theme: ${getVisualTheme(next).label}`);
    this.pushSnapshot();
  }

  cycleWeather(): void {
    this.weatherOverride = nextWeatherOverride(this.weatherOverride);
    this.weatherRenderer?.applyTheme(this.themeId, this.weatherOverride);
    soundManager.play('click', 0.3);
    this.setStatus(`🌦️ Weather: ${this.weatherOverride}`);
    this.pushSnapshot();
  }

  cycleIdleSpecialist(): void {
    const next = pickNextIdleSpecialist(
      this.gameLoop.unitManager.getAliveUnits(),
      PLAYER_ID,
      this.lastIdleSpecialistId,
    );
    if (!next) {
      this.setStatus('No idle specialists');
      this.pushSnapshot();
      return;
    }
    this.lastIdleSpecialistId = next.id;
    this.inputController.setSelectedUnitIds([next.id]);
    this.cameraController.focusOn(next.x, next.y);
    this.setStatus(`🧭 ${UnitKind[next.kind] ?? 'Specialist'} #${next.id} awaiting orders`);
    this.pushSnapshot();
  }

  cycleStalledBuilding(): void {
    const overview = this.store.getSnapshot().buildingOverview;
    const next = pickNextStalledBuilding(overview, this.lastStalledBuildingId);
    if (!next) {
      this.setStatus('All buildings running smoothly');
      this.pushSnapshot();
      return;
    }
    this.lastStalledBuildingId = next.index;
    this.inputController.selectBuilding(next.index);
    this.cameraController.focusOn(next.x, next.y);
    this.setStatus(`⚠️ ${buildingName(next.kind)} #${next.index} (${next.status})`);
    this.pushSnapshot();
  }

  cycleQuality(): void {
    const next = nextQualityTier(this.postFx.getTier());
    this.postFx.setTier(next);
    const isLow = next === 'low';
    const theme = getVisualTheme(this.themeId);
    this.atmosphereRenderer.setLowQuality(isLow);
    this.atmosphereRenderer.applyTheme(theme);
    this.terrainRenderer.setLowQuality(isLow);
    this.terrainRenderer.setSubdivision(isLow ? 1 : 2);
    this.terrainRenderer.setShadowSource(
      this.postFx.getShadowMap(),
      this.postFx.getShadowMapSize(),
      this.postFx.isShadowFloat(),
    );
    this.terrainRenderer.applyTheme(theme);
    this.waterRenderer.setLowQuality(isLow);
    this.waterRenderer.rebuild();
    this.waterRenderer.applyTheme(theme);
    this.envRenderer.setLowQuality(isLow);
    this.envRenderer.rebuild();
    this.envRenderer.applyTheme(theme);
    this.roadRenderer.setLowQuality(isLow);
    this.cityLifeRenderer.setLowQuality(isLow);
    if (!isLow) {
      void this.glbCache.preloadNations([], true).then(() => {
        if (!this.disposed) this.cityLifeRenderer.invalidate();
      });
    }
    this.weatherRenderer.setEnabled(!isLow);
    this.setStatus(`Graphics: ${QUALITY_PRESETS[next].label}`);
    this.pushSnapshot();
  }

  applyTheme(id: ThemeId): void {
    this.themeId = id;
    const t = getVisualTheme(id);
    this.scene.clearColor = new Color4(t.skyColor[0], t.skyColor[1], t.skyColor[2], 1.0);
    this.scene.fogColor = new Color3(...t.fogColor);
    this.scene.fogDensity = t.fogDensity;
    this.hemiLight.intensity = t.hemiIntensity;
    this.hemiLight.groundColor = new Color3(...t.hemiGround);
    this.sunLight.diffuse = new Color3(...t.sunColor);
    this.sunLight.intensity = t.sunIntensity;
    this.atmosphereRenderer.applyTheme(t);
    this.terrainRenderer.applyTheme(t);
    this.waterRenderer.applyTheme(t);
    this.envRenderer.applyTheme(t);
    this.roadRenderer.applyTheme(t);
    this.weatherRenderer?.applyTheme(id, this.weatherOverride);
  }

  setGameSpeed(speed: number): void {
    this.gameLoop.setGameSpeed(speed);
    this.pushSnapshot();
  }

  togglePauseMenu(): void {
    this.pauseMenuOpen = !this.pauseMenuOpen;
    this.gameLoop.state.isPaused = this.pauseMenuOpen;
    this.pushSnapshot();
  }

  toggleEditor(): void {
    this.editorState = { ...this.editorState, open: !this.editorState.open };
    this.setStatus(this.editorState.open ? 'Map Editor active — left-click terrain to paint' : 'Map Editor closed');
    this.pushSnapshot();
  }

  setEditorTool(tool: EditorTool): void {
    this.editorState = { ...this.editorState, tool };
    this.pushSnapshot();
  }

  setEditorRadius(radius: BrushRadius): void {
    this.editorState = { ...this.editorState, radius };
    this.pushSnapshot();
  }

  private handleEditorPaint(tx: number, tz: number): boolean {
    if (this.placingDecoration !== null) {
      const tier = this.placingDecoration;
      const res = this.gameLoop.decorations.placeDecoration(
        tier,
        this.playerNation,
        tx,
        tz,
        PLAYER_ID,
        this.gameLoop.economy,
        this.gameLoop.map,
      );
      if (res.ok && res.decoration) {
        this.placingDecoration = null;
        this.decorationRenderer.sync(this.gameLoop.decorations.getDecorations());
        this.effectsRenderer.spawnConstructionBurst(tx, tz);
        this.effectsRenderer.spawnFloatingLabel(tx, tz, `+${res.decoration.combatBonus} ⚔️`, '#f6d57a');
        soundManager.play('build', 0.45);
        const spec = getDecorationSpec(this.playerNation, tier);
        this.setStatus(`Placed ${spec.names[i18n.getLocale()]} (+${res.decoration.combatBonus} Combat Strength)`);
      } else {
        soundManager.play('error', 0.4);
        this.setStatus(res.reason ?? 'Cannot place monument here');
      }
      this.pushSnapshot();
      return true;
    }

    if (this.tacticalOrderMode !== null) {
      const mode = this.tacticalOrderMode;
      this.tacticalOrderMode = null;
      const ids = Array.from(this.inputController.getSelectedUnitIds());
      if (ids.length > 0) {
        if (mode === 'patrol') {
          const n = this.gameLoop.unitManager.patrolUnits(ids, tx, tz, this.gameLoop.map);
          if (n > 0) {
            this.effectsRenderer.spawnOrderPulse(tx, tz, false);
            this.effectsRenderer.spawnFloatingLabel(tx, tz, '🔁 Patrol', '#80ff9b');
            this.setStatus(`Patrol ordered to (${tx}, ${tz})`);
          }
        } else {
          const n = this.gameLoop.unitManager.attackMoveUnits(ids, tx, tz, this.gameLoop.map);
          if (n > 0) {
            this.effectsRenderer.spawnOrderPulse(tx, tz, true);
            this.effectsRenderer.spawnFloatingLabel(tx, tz, '⚔️ Attack-Move', '#ff8a80');
            this.setStatus(`Attack-Move ordered to (${tx}, ${tz})`);
          }
        }
      }
      this.pushSnapshot();
      return true;
    }

    if (this.relocatingBuildingIndex !== null) {
      const b = this.gameLoop.economy.getBuilding(this.relocatingBuildingIndex);
      this.relocatingBuildingIndex = null;
      if (b) {
        b.workCenterX = tx;
        b.workCenterY = tz;
        this.effectsRenderer.spawnOrderPulse(tx, tz, false);
        this.effectsRenderer.spawnFloatingLabel(tx, tz, '⚑ Work Area', '#ffe082');
        this.setStatus(`Work area moved to (${tx}, ${tz})`);
        this.pushSnapshot();
      }
      return true;
    }

    if (this.roadMode) {
      let builtCount = 0;
      if (
        this.lastRoadTile &&
        Math.hypot(tx - this.lastRoadTile.x, tz - this.lastRoadTile.z) <= 16
      ) {
        builtCount = this.gameLoop.roadNetwork.buildStoneRoadLine(
          this.lastRoadTile.x,
          this.lastRoadTile.z,
          tx,
          tz,
          this.gameLoop.map,
          PLAYER_ID,
        );
      } else {
        builtCount = this.gameLoop.roadNetwork.buildStoneRoad(tx, tz, this.gameLoop.map, PLAYER_ID) ? 1 : 0;
      }
      this.lastRoadTile = { x: tx, z: tz };
      if (builtCount > 0) {
        const stoneCost = Math.floor(builtCount / 4);
        if (stoneCost > 0) {
          this.gameLoop.economy.removeResource(ResourceType.Stone, Math.min(stoneCost, this.gameLoop.economy.getResource(ResourceType.Stone)));
        }
        this.roadRenderer.refreshIfDirty(this.gameLoop.roadNetwork);
        this.replayLog.record(this.gameLoop.state.ticks, 'build_road', { x: tx, y: tz });
        soundManager.playSpatial('pickaxe_clink', tx, tz, tx, tz, this.cameraController.getRadius(), 0.45);
        this.setStatus(`Paved ${builtCount} stone road tile${builtCount > 1 ? 's' : ''}`);
      } else {
        this.setStatus('Roads require passable player-owned terrain');
      }
      this.pushSnapshot();
      return true;
    }

    if (!this.editorState.open) return false;
    const changed = applyMapBrush(
      this.gameLoop.map,
      tx,
      tz,
      this.editorState.tool,
      this.editorState.radius,
    );
    if (changed > 0) {
      this.terrainRenderer.rebuild();
      this.terrainRenderer.applyTheme(getVisualTheme(this.themeId));
      this.setStatus(`Painted ${changed} tiles (${this.editorState.tool})`);
      this.pushSnapshot();
    }
    return true;
  }

  rebuildNature(): void {
    this.envRenderer.rebuild();
    this.envRenderer.applyTheme(getVisualTheme(this.themeId));
    this.setStatus('Rebuilt forests, meadows & wildflowers');
    this.pushSnapshot();
  }

  exportMapJson(): void {
    try {
      const json = JSON.stringify(this.gameLoop.map.toJSON());
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `s4wn-custom-map-${this.gameLoop.map.width}x${this.gameLoop.map.height}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.setStatus('Exported custom map JSON');
    } catch {
      this.setStatus('Map export unavailable');
    }
    this.pushSnapshot();
  }

  saveGame(): void {
    const ok = this.gameLoop.save(0, this.playerNation, {
      theme: this.themeId,
      weatherOverride: this.weatherOverride,
      campaignMissionId: this.campaignMissionId,
      victoryMode: this.victoryMode,
      mapSeed: this.mapSeed,
      mana: this.magic.mana,
      controlGroups: this.controlGroups.serialize(),
      trainingQueue: this.trainingQueue.serialize(),
    });
    this.setStatus(ok ? 'Game saved' : 'Failed to save game');
    this.pushSnapshot();
  }

  saveSlot(slot: number): void {
    const ok = this.gameLoop.save(slot, this.playerNation, {
      theme: this.themeId,
      weatherOverride: this.weatherOverride,
      campaignMissionId: this.campaignMissionId,
      victoryMode: this.victoryMode,
      mapSeed: this.mapSeed,
      mana: this.magic.mana,
      controlGroups: this.controlGroups.serialize(),
      trainingQueue: this.trainingQueue.serialize(),
    });
    this.setStatus(ok ? `Saved to Slot ${slot}` : `Failed to save Slot ${slot}`);
    this.pushSnapshot();
  }

  loadSlot(slot: number): void {
    const data = SaveManager.load(slot);
    if (!data) {
      this.setStatus(`Slot ${slot} is empty`);
      this.pushSnapshot();
      return;
    }
    this.gameLoop.economy.restoreFromJSON(data.economy);
    this.gameLoop.state.gameTime = data.gameState.gameTime;
    this.gameLoop.state.ticks = data.gameState.ticks;

    // Restore real Unit instances in-place so UnitManager reference remains intact
    const restoredUm = SaveManager.restoreUnits(data);
    this.gameLoop.unitManager.units = restoredUm.units;
    this.gameLoop.unitManager.nextUnitId = restoredUm.nextUnitId;

    // Restore map tile dynamic state in-place when dimensions match
    const restoredMap = SaveManager.restoreMap(data);
    if (restoredMap.width === this.gameLoop.map.width && restoredMap.height === this.gameLoop.map.height) {
      for (let y = 0; y < restoredMap.height; y++) {
        for (let x = 0; x < restoredMap.width; x++) {
          const src = restoredMap.get(x, y);
          const dst = this.gameLoop.map.get(x, y);
          if (src && dst) {
            dst.territory = src.territory;
            dst.visibility = src.visibility;
            dst.resource = src.resource;
          }
        }
      }
    }

    if (data.geologist) this.gameLoop.geologist.deserialize(data.geologist);
    if (data.roads) this.gameLoop.roadNetwork.deserialize(data.roads);
    if (data.darkBlight) this.gameLoop.darkBlight.deserialize(data.darkBlight);
    if (data.decorations) {
      this.gameLoop.decorations.deserialize(data.decorations);
      this.gameLoop.economy.decorationCombatBonus = this.gameLoop.decorations.getTotalCombatBonus(PLAYER_ID);
    }
    if (data.diplomacy) {
      this.gameLoop.diplomacy.deserialize(data.diplomacy);
    }
    if (data.matchStats) this.gameLoop.matchStats.deserialize(data.matchStats);
    if (data.difficulty === 'easy' || data.difficulty === 'normal' || data.difficulty === 'hard') {
      this.gameLoop.enemyAI.setDifficulty(data.difficulty);
    }
    if (typeof data.mana === 'number') {
      this.magic.mana = Math.max(0, Math.min(this.magic.maxMana, data.mana));
    }
    if (data.controlGroups) {
      this.controlGroups.deserialize(data.controlGroups);
    }
    if (data.campaignMissionId !== undefined) {
      this.campaignMissionId = data.campaignMissionId ?? null;
    }
    if (
      data.victoryMode === 'domination' ||
      data.victoryMode === 'economic' ||
      data.victoryMode === 'monument' ||
      data.victoryMode === 'diplomatic'
    ) {
      this.victoryMode = data.victoryMode;
    }
    if (typeof data.mapSeed === 'number' || data.mapSeed === null) {
      this.mapSeed = data.mapSeed;
    }
    if (
      data.weatherOverride === 'auto' ||
      data.weatherOverride === 'clear' ||
      data.weatherOverride === 'rain' ||
      data.weatherOverride === 'snow'
    ) {
      this.weatherOverride = data.weatherOverride;
      this.weatherRenderer?.applyTheme(this.themeId, this.weatherOverride);
    }
    this.trainingQueue.deserialize(data.trainingQueue);
    this.resourceRateTracker.reset();

    this.inputController.setSelectedUnitIds([]);
    this.pauseMenuOpen = false;
    this.gameLoop.state.isPaused = false;
    this.setStatus(`Loaded Slot ${slot}`);
    this.pushSnapshot();
  }

  deleteSlot(slot: number): void {
    SaveManager.deleteSave(slot);
    this.setStatus(`🗑️ Deleted Slot ${slot}`);
    this.pushSnapshot();
  }

  exportSave(): void {
    this.saveGame();
    const json = SaveManager.exportSlotJson(0);
    if (!json) return;
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `s4wn-${this.playerNation}-${Math.floor(this.gameLoop.state.gameTime)}s.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.setStatus('Exported save JSON');
    } catch {
      this.setStatus('Export unavailable');
    }
    this.pushSnapshot();
  }

  toggleBuildingPause(index: number): void {
    const b = this.gameLoop.economy.getBuilding(index);
    if (b) {
      b.isActive = !b.isActive;
      this.setStatus(`${buildingName(b.kind)} ${b.isActive ? 'resumed' : 'paused'}`);
      this.pushSnapshot();
    }
  }

  setAllWorkshopsPaused(paused: boolean): void {
    let count = 0;
    for (const b of this.gameLoop.economy.buildings) {
      if (b.ownerId !== PLAYER_ID || b.hp <= 0 || b.constructionProgress < 1.0) continue;
      const isWorkshop = buildingOutputs(b.kind).length > 0 || buildingInputs(b.kind).length > 0;
      if (!isWorkshop) continue;
      if (b.isActive === paused) {
        b.isActive = !paused;
        count++;
      }
    }
    soundManager.play('click', 0.35);
    this.setStatus(
      paused
        ? `⏸ Paused ${count} workshop(s)`
        : `▶ Resumed ${count} workshop(s)`,
    );
    this.pushSnapshot();
  }

  toggleShortcutsModal(): void {
    this.shortcutsModalOpen = !this.shortcutsModalOpen;
    if (this.shortcutsModalOpen) {
      this.economyPanelOpen = false;
      this.diplomacyPanelOpen = false;
      this.pauseMenuOpen = false;
    }
    this.pushSnapshot();
  }

  cycleBarracks(): void {
    const barracks = this.gameLoop.economy.buildings.filter(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Barracks && b.hp > 0 && b.constructionProgress >= 1.0,
    );
    if (barracks.length === 0) {
      this.setStatus('No completed Barracks yet');
      this.pushSnapshot();
      return;
    }
    const target = barracks[this.barracksCycleIdx % barracks.length];
    this.barracksCycleIdx = (this.barracksCycleIdx + 1) % barracks.length;
    this.inputController.selectBuilding(target.index);
    this.focusCamera(target.x, target.y);
    this.setStatus(`⚔️ Barracks (${target.x}, ${target.y})`);
    this.pushSnapshot();
  }

  focusCastle(): void {
    const castle = this.gameLoop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle && b.hp > 0,
    );
    if (!castle) return;
    this.focusCamera(castle.x, castle.y);
    this.setStatus('🏰 Centered on Castle');
    this.pushSnapshot();
  }

  toggleConstructionPriority(index: number): void {
    const b = this.gameLoop.economy.getBuilding(index);
    if (!b || b.ownerId !== PLAYER_ID || b.constructionProgress >= 1.0) return;
    const high = this.gameLoop.constructionManager.toggleSitePriority(index);
    soundManager.play('click', 0.35);
    this.setStatus(
      high
        ? `⭐ ${buildingName(b.kind)}: High Priority construction`
        : `${buildingName(b.kind)}: Normal construction priority`,
    );
    this.pushSnapshot();
  }

  repairBuilding(index: number): void {
    const b = this.gameLoop.economy.getBuilding(index);
    const res = executeBuildingRepair(this.gameLoop.economy, index, PLAYER_ID);
    if (res.ok && b) {
      soundManager.play('build', 0.5);
      this.effectsRenderer.spawnHealBurst(b.x, b.y);
      this.effectsRenderer.spawnFloatingLabel(b.x, b.y, `+${res.healed} HP 🔧`, '#80ff9b');
      this.setStatus(`🔧 Repaired ${buildingName(b.kind)} (+${res.healed} HP)`);
    } else {
      soundManager.play('error', 0.4);
      this.setStatus(res.reason ?? 'Cannot repair building');
    }
    this.pushSnapshot();
  }

  enqueueTraining(kind: UnitKind): void {
    if (!isTrainableMilitaryKind(kind)) return;
    const res = this.trainingQueue.enqueue(kind);
    if (res.ok) {
      soundManager.play('click', 0.35);
      // Try immediate recruitment if Weapons & Settlers are already ready
      const trained = this.trainingQueue.tryProcessNext((k) =>
        recruitPlayerUnit(this.gameLoop, k),
      );
      if (trained.trained && trained.unit) {
        this.recruitedCount++;
        soundManager.play('build', 0.42);
        this.effectsRenderer.spawnConstructionBurst(trained.unit.x, trained.unit.y);
        this.setStatus('⚔️ Soldier trained immediately!');
      } else {
        this.setStatus(`⚔️ Queued recruit (${this.trainingQueue.size()}/10)`);
      }
    } else {
      soundManager.play('error', 0.4);
      this.setStatus(res.reason ?? 'Training queue full');
    }
    this.pushSnapshot();
  }

  cancelTrainingAt(index: number): void {
    if (this.trainingQueue.cancelAt(index)) {
      soundManager.play('click', 0.3);
      this.setStatus('Canceled queued recruit');
    }
    this.pushSnapshot();
  }

  toggleAutoSave(): void {
    this.autoSaveEnabled = !this.autoSaveEnabled;
    this.autoSaveAccum = 0;
    soundManager.play('click', 0.3);
    this.setStatus(this.autoSaveEnabled ? '💾 Auto-Save enabled (every 3m)' : 'Auto-Save disabled');
    this.pushSnapshot();
  }

  convertSpecialistToSettler(kind: UnitKind): void {
    if (!isConvertibleSpecialist(kind)) return;
    const res = convertSpecialistUnit(
      this.gameLoop.unitManager.getAliveUnits(),
      kind,
      PLAYER_ID,
    );
    if (res.ok) {
      soundManager.play('click', 0.4);
      this.setStatus('↩️ Specialist returned to Free Carrier pool');
    } else {
      soundManager.play('error', 0.4);
      this.setStatus(res.reason ?? 'No specialist available');
    }
    this.pushSnapshot();
  }

  selectUnitsByKind(filter: 'military' | 'pioneer' | 'geologist' | 'thief' | 'gardener'): void {
    const alive = this.gameLoop.unitManager.getAliveUnits().filter((u) => u.ownerId === PLAYER_ID && !u.isGarrisoned());
    let matched: typeof alive = [];
    if (filter === 'military') {
      matched = alive.filter((u) => u.canFight());
    } else if (filter === 'pioneer') {
      matched = alive.filter((u) => u.kind === UnitKind.Pioneer);
    } else if (filter === 'geologist') {
      matched = alive.filter((u) => u.kind === UnitKind.Geologist);
    } else if (filter === 'thief') {
      matched = alive.filter((u) => u.kind === UnitKind.Thief);
    } else if (filter === 'gardener') {
      matched = alive.filter((u) => u.kind === UnitKind.Gardener);
    }

    if (matched.length === 0) {
      this.setStatus('No matching units available');
      this.pushSnapshot();
      return;
    }

    this.inputController.setSelectedUnitIds(matched.map((u) => u.id));
    this.economyPanelOpen = false;
    this.focusCamera(matched[0].x, matched[0].y);
    this.setStatus(`Selected ${matched.length} unit(s)`);
    this.pushSnapshot();
  }

  toggleStorageResource(index: number, resource: ResourceType): void {
    const b = this.gameLoop.economy.getBuilding(index);
    if (b && b.ownerId === PLAYER_ID && this.gameLoop.economy.isStorageBuilding(b.kind)) {
      this.gameLoop.economy.toggleStorageResourceAllowed(index, resource);
      this.pushSnapshot();
    }
  }

  setAllStorageResources(index: number, allowed: boolean): void {
    const b = this.gameLoop.economy.getBuilding(index);
    if (b && b.ownerId === PLAYER_ID && this.gameLoop.economy.isStorageBuilding(b.kind)) {
      this.gameLoop.economy.setAllStorageResourcesAllowed(index, allowed);
      this.pushSnapshot();
    }
  }

  demolishBuilding(index: number): void {
    const b = this.gameLoop.economy.getBuilding(index);
    if (!b || b.ownerId !== PLAYER_ID) return;
    const bName = buildingName(b.kind);
    const res = this.gameLoop.economy.demolishBuilding(index);
    if (!res.ok) {
      this.setStatus(res.reason ?? 'Cannot demolish building');
      this.pushSnapshot();
      return;
    }
    this.gameLoop.constructionManager.removeSite(index);
    // Immediately unassign released workers & release garrisoned soldiers
    for (const uid of res.releasedUnitIds) {
      const u = this.gameLoop.unitManager.getUnit(uid);
      if (!u) continue;
      if (u.assignedBuilding === index) {
        u.isInsideBuilding = false;
        u.workPhase = 'idle';
        u.workTool = null;
        u.unassign();
      }
      if (u.garrisonBuildingIndex === index) {
        u.ungarrison();
        u.x = b.x;
        u.y = b.y;
      }
    }
    this.gameLoop.territoryManager.updateTerritory();
    const refundSummary = res.refunded.length > 0
      ? ` (+${res.refunded.map(r => `${r.amount} ${resourceName(r.resource)}`).join(', ')})`
      : '';
    this.setStatus(`Demolished ${bName}${refundSummary}`);
    this.pushSnapshot();
  }

  setSelectedUnitsStance(stance: UnitStance): void {
    const ids = Array.from(this.inputController.getSelectedUnitIds());
    this.gameLoop.unitManager.setUnitsStance(ids, stance);
    this.setStatus(`Stance set to ${UnitStance[stance]}`);
    this.pushSnapshot();
  }

  startPatrolOrder(): void {
    this.tacticalOrderMode = this.tacticalOrderMode === 'patrol' ? null : 'patrol';
    this.setStatus(this.tacticalOrderMode ? 'Click map to set Patrol waypoint' : 'Patrol canceled');
    this.pushSnapshot();
  }

  startAttackMoveOrder(): void {
    this.tacticalOrderMode = this.tacticalOrderMode === 'attack_move' ? null : 'attack_move';
    this.setStatus(this.tacticalOrderMode ? 'Click map to Attack-Move' : 'Attack-Move canceled');
    this.pushSnapshot();
  }

  stopSelectedUnits(): void {
    this.tacticalOrderMode = null;
    const ids = Array.from(this.inputController.getSelectedUnitIds());
    const n = this.gameLoop.unitManager.stopUnits(ids);
    if (n > 0) {
      this.setStatus(`Stopped ${n} unit${n > 1 ? 's' : ''}`);
    }
    this.pushSnapshot();
  }

  focusCamera(x: number, z: number): void {
    this.cameraController.focusOn(x, z);
  }

  recallControlGroup(slot: number): void {
    const aliveUnits = this.gameLoop.unitManager.getAliveUnits().filter(u => u.ownerId === PLAYER_ID);
    const aliveSet = new Set(aliveUnits.map(u => u.id));
    const { unitIds, shouldFocus } = this.controlGroups.recall(slot, aliveSet);
    if (unitIds.length === 0) return;
    this.inputController.setSelectedUnitIds(unitIds);
    if (shouldFocus) {
      const members = aliveUnits.filter(u => unitIds.includes(u.id));
      if (members.length > 0) {
        const cx = members.reduce((s, u) => s + u.x, 0) / members.length;
        const cy = members.reduce((s, u) => s + u.y, 0) / members.length;
        this.cameraController.focusOn(cx, cy);
      }
    }
    this.pushSnapshot();
  }

  toggleDebug(): void {
    this.debugState = { ...this.debugState, open: !this.debugState.open };
    this.pushSnapshot();
  }

  toggleFog(): void {
    const next = !this.debugState.fogEnabled;
    this.debugState = { ...this.debugState, fogEnabled: next };
    this.fogRenderer.setEnabled(next);
    this.gameLoop.state.showFullMap = !next;
    if (!next) this.gameLoop.map.setAllVisible();
    this.pushSnapshot();
  }

  toggleTerritory(): void {
    const next = !this.debugState.territoryVisible;
    this.debugState = { ...this.debugState, territoryVisible: next };
    this.territoryRenderer.setVisible(next);
    this.pushSnapshot();
  }

  toggleWireframe(): void {
    const next = !this.debugState.wireframe;
    this.debugState = { ...this.debugState, wireframe: next };
    this.terrainRenderer.setWireframe(next);
    this.pushSnapshot();
  }

  async openBabylonInspector(): Promise<void> {
    try {
      await import('@babylonjs/inspector');
      this.scene.debugLayer.show({ overlay: true });
    } catch (err) {
      console.warn('Babylon Inspector unavailable:', err);
    }
  }

  private setStatus(msg: string): void {
    this.statusMessage = msg;
    this.statusTimer = 3.2;
  }

  pioneerExpandHere(): void {
    const selIds = this.inputController.getSelectedUnitIds();
    const pioneers = this.gameLoop.unitManager
      .getAliveUnits()
      .filter(u => selIds.has(u.id) && u.ownerId === PLAYER_ID && u.kind === UnitKind.Pioneer);
    if (pioneers.length === 0) return;

    for (const p of pioneers) {
      p.isExpandingBorder = true;
      p.expandTimer = 0;
      p.workTool = 'hammer';
      this.effectsRenderer.spawnConstructionBurst(p.x, p.y);
    }
    soundManager.play('place', 0.55);
    this.setStatus(
      pioneers.length === 1
        ? 'Pioneer began slowly expanding the border here.'
        : `${pioneers.length} Pioneers began slowly expanding the border.`,
    );
    this.pushSnapshot();
  }

  geologistSurveyHere(): void {
    const selIds = this.inputController.getSelectedUnitIds();
    const geologists = this.gameLoop.unitManager
      .getAliveUnits()
      .filter((u) => selIds.has(u.id) && u.ownerId === PLAYER_ID && u.kind === UnitKind.Geologist);
    if (geologists.length === 0) return;

    let totalFound = 0;
    let marching = 0;
    for (const g of geologists) {
      g.workTool = 'pickaxe';
      const found = this.gameLoop.geologist.surveyAround(g.x, g.y, 6);
      if (found.length > 0) {
        totalFound += found.length;
        this.effectsRenderer.spawnConstructionBurst(g.x, g.y);
        for (const v of found) {
          this.gameLoop.alertInbox.push({
            category: 'geologist',
            title: `${ResourceType[v.resource] ?? 'Mineral'} Vein Found!`,
            detail: `+50% mine yield near (${v.x}, ${v.y})`,
            x: v.x,
            y: v.y,
            tick: this.gameLoop.state.ticks,
            dedupeKey: `geo:${v.x},${v.y}`,
          });
        }
      } else {
        const target = this.gameLoop.geologist.findNearestUnsurveyedTarget(
          this.gameLoop.map,
          g.x,
          g.y,
          48,
        );
        if (target) {
          this.gameLoop.unitManager.moveUnitTo(g.id, target.x, target.y, this.gameLoop.map);
          marching++;
        }
      }
    }

    if (totalFound > 0) {
      soundManager.play('complete', 0.55);
      this.setStatus(`⛏️ Geologist discovered ${totalFound} ore vein(s)! (+50% mine yield)`);
    } else if (marching > 0) {
      soundManager.play('click', 0.45);
      this.setStatus(`⛏️ Geologist marching to nearest mountain to search for ores...`);
    } else {
      soundManager.play('click', 0.35);
      this.setStatus('⛏️ No unsurveyed mountains found nearby.');
    }
    this.pushSnapshot();
  }

  thiefInfiltrate(): void {
    const selIds = this.inputController.getSelectedUnitIds();
    const thieves = this.gameLoop.unitManager
      .getAliveUnits()
      .filter((u) => selIds.has(u.id) && u.ownerId === PLAYER_ID && u.kind === UnitKind.Thief);
    if (thieves.length === 0) return;

    let stolen = 0;
    let marching = 0;
    for (const th of thieves) {
      const nearEnemy = this.gameLoop.economy.buildings.find(
        (b) => b.hp > 0 && b.ownerId !== 0 && b.ownerId !== PLAYER_ID && Math.hypot(b.x - th.x, b.y - th.y) <= 4.5,
      );
      if (nearEnemy) {
        this.gameLoop.economy.addResource(ResourceType.Gold, 1);
        this.gameLoop.economy.addResource(ResourceType.Wood, 1);
        this.effectsRenderer.spawnFloatingLabel(th.x, th.y, '🗡️ +1 Gold', '#ffd54f');
        stolen++;
      } else {
        const target = findNearestEnemyTargetForThief(
          this.gameLoop.economy,
          this.gameLoop.map,
          PLAYER_ID,
          th.x,
          th.y,
        );
        if (target) {
          this.gameLoop.unitManager.moveUnitTo(th.id, target.x, target.y, this.gameLoop.map);
          marching++;
        }
      }
    }

    if (stolen > 0) {
      soundManager.play('complete', 0.5);
      this.setStatus(`🗡️ Stole +${stolen} Gold & +${stolen} Wood from enemy stores!`);
    } else if (marching > 0) {
      soundManager.play('click', 0.45);
      this.setStatus('🗡️ Thief infiltrating nearest enemy building...');
    } else {
      soundManager.play('click', 0.35);
      this.setStatus('🗡️ No enemy buildings found to infiltrate.');
    }
    this.pushSnapshot();
  }

  gardenerPurify(): void {
    const selIds = this.inputController.getSelectedUnitIds();
    const gardeners = this.gameLoop.unitManager
      .getAliveUnits()
      .filter((u) => selIds.has(u.id) && u.ownerId === PLAYER_ID && u.kind === UnitKind.Gardener);
    if (gardeners.length === 0) return;

    let purified = 0;
    let marching = 0;
    for (const g of gardeners) {
      const cx = Math.round(g.x);
      const cy = Math.round(g.y);
      const restored = this.gameLoop.darkBlight.purifyAround(cx, cy, this.gameLoop.map, 2.5);
      if (restored) {
        g.workTool = 'scythe';
        this.effectsRenderer.spawnPurifySparkle(g.x, g.y);
        purified++;
      } else {
        const target = this.gameLoop.darkBlight.findNearestBlightedTile(cx, cy, this.gameLoop.map, 40);
        if (target) {
          this.gameLoop.unitManager.moveUnitTo(g.id, target.x, target.y, this.gameLoop.map);
          marching++;
        }
      }
    }

    if (purified > 0) {
      soundManager.play('complete', 0.5);
      this.setStatus('🌿 Gardener purified Dark Land back into lush meadow!');
    } else if (marching > 0) {
      soundManager.play('click', 0.45);
      this.setStatus('🌿 Gardener marching to nearest blighted land...');
    } else {
      soundManager.play('click', 0.35);
      this.setStatus('🌿 No blighted land or swamp detected nearby.');
    }
    this.pushSnapshot();
  }

  private pushSnapshot(): void {
    const eco = this.gameLoop.economy;
    const um = this.gameLoop.unitManager;
    const cm = this.gameLoop.constructionManager;
    const logisticsItems = eco.logistics.getItems();
    const alive = um.getAliveUnits();
    const playerUnits = alive.filter(u => u.ownerId === PLAYER_ID);
    const enemyUnits = alive.filter(u => u.ownerId === ENEMY_ID);

    const selUnitIds = this.inputController.getSelectedUnitIds();
    const selectedUnits = playerUnits
      .filter(u => selUnitIds.has(u.id))
      .map(u => {
        const ux = Math.round(u.x);
        const uy = Math.round(u.y);
        const tile = this.gameLoop.map.get(ux, uy);
        const onOwnedTile = tile?.territory === PLAYER_ID;

        let role: 'Carrier' | 'Digger' | 'Builder' | 'Worker' | 'Pioneer' | 'Soldier' | 'Idle' = 'Idle';
        let taskSummary = 'Idle — awaiting task';
        let taskDescriptor: import('./GameStore').UnitTaskDescriptor = { key: 'sel.task.idle' };

        if (u.kind === UnitKind.Geologist) {
          role = 'Worker';
          taskSummary = u.state === UnitState.Working
            ? 'Surveying mountains for ore veins'
            : 'Geologist — send to mountains to find ores';
          taskDescriptor = { key: 'sel.task.idle' };
        } else if (u.kind === UnitKind.Swordsman || u.kind === UnitKind.Bowman || u.kind === UnitKind.SquadLeader || u.kind === UnitKind.WarMachine) {
          role = 'Soldier';
          if (u.attackTargetId !== null) {
            taskSummary = `Engaging enemy #${u.attackTargetId}`;
            taskDescriptor = { key: 'sel.task.attacking', params: { id: u.attackTargetId } };
          } else {
            taskSummary = 'Ready — right-click ground to move or enemy to attack';
            taskDescriptor = { key: 'sel.task.soldierReady' };
          }
        } else if (u.kind === UnitKind.Pioneer) {
          role = 'Pioneer';
          if (onOwnedTile) {
            taskSummary = `Inside your border at (${ux}, ${uy}) — move toward the frontier to expand`;
            taskDescriptor = { key: 'sel.task.pioneerInside', params: { x: ux, y: uy } };
          } else {
            taskSummary = `On frontier at (${ux}, ${uy}) — click Expand Territory Here to claim land`;
            taskDescriptor = { key: 'sel.task.pioneerFrontier', params: { x: ux, y: uy } };
          }
        } else if (u.constructionRole === 'digger' && u.constructionTargetSite !== null) {
          role = 'Digger';
          const siteB = eco.getBuilding(u.constructionTargetSite);
          if (siteB) {
            taskSummary = `Leveling ground for ${buildingName(siteB.kind)} at (${siteB.x}, ${siteB.y})`;
            taskDescriptor = { key: 'sel.task.diggerBuilding', buildingKind: siteB.kind, params: { x: siteB.x, y: siteB.y } };
          } else {
            taskSummary = 'Leveling construction site';
            taskDescriptor = { key: 'sel.task.diggerGeneric' };
          }
        } else if (u.constructionRole === 'builder' && u.constructionTargetSite !== null) {
          role = 'Builder';
          const siteB = eco.getBuilding(u.constructionTargetSite);
          if (siteB) {
            taskSummary = `Constructing ${buildingName(siteB.kind)} at (${siteB.x}, ${siteB.y})`;
            taskDescriptor = { key: 'sel.task.builderBuilding', buildingKind: siteB.kind, params: { x: siteB.x, y: siteB.y } };
          } else {
            taskSummary = 'Constructing building';
            taskDescriptor = { key: 'sel.task.builderGeneric' };
          }
        } else if (u.carrying && u.logisticsTargetBuildingIndex !== null) {
          role = 'Carrier';
          const destB = eco.getBuilding(u.logisticsTargetBuildingIndex);
          const itemLabel = `${u.carrying.amount}× ${resourceName(u.carrying.resource)}`;
          if (destB) {
            taskSummary = `Delivering ${itemLabel} → ${buildingName(destB.kind)} (${destB.x}, ${destB.y})`;
            taskDescriptor = {
              key: 'sel.task.deliveringTo',
              buildingKind: destB.kind,
              resourceType: u.carrying.resource,
              params: { amount: u.carrying.amount, x: destB.x, y: destB.y },
            };
          } else {
            taskSummary = `Carrying ${itemLabel}`;
            taskDescriptor = {
              key: 'sel.task.carryingItem',
              resourceType: u.carrying.resource,
              params: { amount: u.carrying.amount },
            };
          }
        } else if (u.logisticsTargetItemId !== null) {
          role = 'Carrier';
          const item = logisticsItems.find(i => i.id === u.logisticsTargetItemId);
          const destB = u.logisticsTargetBuildingIndex !== null
            ? eco.getBuilding(u.logisticsTargetBuildingIndex)
            : undefined;
          if (item && destB) {
            taskSummary = `Fetching ${resourceName(item.type)} at (${item.x}, ${item.y}) → ${buildingName(destB.kind)} (${destB.x}, ${destB.y})`;
            taskDescriptor = {
              key: 'sel.task.fetchingTo',
              resourceType: item.type,
              buildingKind: destB.kind,
              params: { ix: item.x, iy: item.y, bx: destB.x, by: destB.y },
            };
          } else if (item) {
            taskSummary = `Heading to pick up ${resourceName(item.type)} at (${item.x}, ${item.y})`;
            taskDescriptor = {
              key: 'sel.task.fetchingAt',
              resourceType: item.type,
              params: { x: item.x, y: item.y },
            };
          } else {
            taskSummary = 'Heading to pick up resource crate';
            taskDescriptor = { key: 'sel.task.fetchingGeneric' };
          }
        } else if (u.assignedBuilding !== null) {
          role = 'Worker';
          const workB = eco.getBuilding(u.assignedBuilding);
          if (u.carrying && workB) {
            taskSummary = `Delivering ${u.carrying.amount}× ${resourceName(u.carrying.resource)} to ${buildingName(workB.kind)}`;
            taskDescriptor = {
              key: 'sel.task.deliveringTo',
              buildingKind: workB.kind,
              resourceType: u.carrying.resource,
              params: { amount: u.carrying.amount, x: workB.x, y: workB.y },
            };
          } else if (workB) {
            taskSummary = `Assigned to ${buildingName(workB.kind)} at (${workB.x}, ${workB.y})`;
            taskDescriptor = {
              key: 'sel.task.assignedTo',
              buildingKind: workB.kind,
              params: { x: workB.x, y: workB.y },
            };
          }
        } else if (u.carrying) {
          role = 'Carrier';
          taskSummary = `Carrying ${u.carrying.amount}× ${resourceName(u.carrying.resource)}`;
          taskDescriptor = {
            key: 'sel.task.carryingItem',
            resourceType: u.carrying.resource,
            params: { amount: u.carrying.amount },
          };
        }

        return {
          id: u.id,
          kind: u.kind,
          ownerId: u.ownerId,
          x: ux,
          y: uy,
          hp: u.hp,
          maxHp: u.getMaxHp(),
          rank: u.rank,
          state: u.state,
          stance: u.stance,
          role,
          carrying: u.carrying ? { resource: u.carrying.resource, amount: u.carrying.amount } : null,
          taskSummary,
          taskDescriptor,
          onOwnedTile,
        };
      });

    const selBIdx = this.inputController.getSelectedBuildingIndex();
    const rawB = selBIdx !== null ? eco.getBuilding(selBIdx) : undefined;
    let selectedBuilding = null;
    if (rawB && rawB.hp > 0) {
      const site = cm.sites.get(rawB.index);
      const isComplete = rawB.constructionProgress >= 1.0;
      const reqCosts = site ? site.requiredMaterials : buildCost(rawB.kind);
      const constructionMaterials = reqCosts.map(c => ({
        resource: c.resource,
        needed: c.amount,
        delivered: isComplete ? c.amount : (rawB.inputBuffer[c.resource as number] ?? 0),
      }));

      const inputs = buildingInputs(rawB.kind).map(inp => ({
        resource: inp.resource,
        required: inp.amount,
        buffered: rawB.inputBuffer[inp.resource as number] ?? 0,
      }));

      const outputs = buildingOutputs(rawB.kind).map(out => {
        const waitingOnGround = logisticsItems.filter(
          i => i.type === out.resource && Math.hypot(i.x - rawB.x, i.y - rawB.y) <= 2.2,
        ).length;
        return {
          resource: out.resource,
          amount: out.amount,
          waitingOnGround,
        };
      });

      const interval = productionInterval(rawB.kind);
      const productionProgress = interval > 0 ? Math.min(1, rawB.productionCounter / interval) : 0;
      const outputPileCount = eco.logistics.getStackCountNear(rawB.x, rawB.y, 1.8);
      const isStorage = eco.isStorageBuilding(rawB.kind);
      const housingBonus =
        rawB.kind === BuildingType.LargeResidence
          ? 24
          : rawB.kind === BuildingType.MediumResidence
            ? 14
            : rawB.kind === BuildingType.SmallResidence
              ? 8
              : undefined;

      const playerTools = eco.getResource(ResourceType.Tools);
      const playerCastleCount = eco.buildings.filter(
        b => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle && b.hp > 0,
      ).length;
      const canDemolish = !(rawB.kind === BuildingType.Castle && playerCastleCount <= 1);

      const nearestVein = this.gameLoop.geologist.getNearestVeinForMine(rawB.kind, rawB.x, rawB.y);
      selectedBuilding = {
        index: rawB.index,
        kind: rawB.kind,
        ownerId: rawB.ownerId,
        x: rawB.x,
        y: rawB.y,
        hp: rawB.hp,
        maxHp: rawB.maxHp,
        constructionProgress: rawB.constructionProgress,
        constructionPhase: isComplete ? ('complete' as const) : (site?.phase ?? 'building'),
        constructionMaterials,
        diggerAssigned: site?.diggerAssigned ?? null,
        builderAssigned: site?.builderAssigned ?? null,
        isActive: rawB.isActive,
        healthStatus: evaluateBuildingStatus(
          rawB,
          outputPileCount,
          8,
          rawB.ownerId === PLAYER_ID ? playerTools : undefined,
        ),
        inputs,
        outputs,
        productionProgress,
        assignedSettlers: rawB.assignedSettlers.length,
        maxSettlers: rawB.maxSettlers,
        requiresSettler: requiresSettler(rawB.kind),
        garrisonCount: eco.getGarrisonUnits(rawB.index).length,
        maxGarrison:
          rawB.kind === BuildingType.GuardTower
            ? 4
            : rawB.kind === BuildingType.Castle || rawB.kind === BuildingType.Fortress || rawB.kind === BuildingType.DarkFortress
              ? 8
              : 0,
        outputPileCount,
        outputLimit: 8,
        storageItems: isStorage ? eco.getStorageInventory(rawB.index) : undefined,
        storageCapacityBonus: isStorage ? 50 : undefined,
        housingBonus,
        canDemolish,
        workCenterX: rawB.workCenterX,
        workCenterY: rawB.workCenterY,
        highPriority: Boolean(site?.highPriority),
        repairCost:
          isComplete && rawB.ownerId === PLAYER_ID && rawB.hp > 0 && rawB.hp < rawB.maxHp
            ? computeRepairCost(rawB)
            : undefined,
        mineVein: nearestVein
          ? {
              resource: nearestVein.resource,
              remaining: nearestVein.remaining,
              maxAmount: nearestVein.maxAmount,
              richness: nearestVein.richness,
            }
          : undefined,
      };
    }

    // Show 3D Work-Area / Rally Flag whenever a gatherer or Barracks is selected
    this.updateWorkAreaFlag(
      rawB &&
        rawB.constructionProgress >= 1.0 &&
        (rawB.workCenterX !== undefined ||
          rawB.kind === BuildingType.Woodcutter ||
          rawB.kind === BuildingType.Stonecutter ||
          rawB.kind === BuildingType.Farm ||
          rawB.kind === BuildingType.Fisherman ||
          rawB.kind === BuildingType.Barracks)
        ? { x: rawB.workCenterX ?? rawB.x, z: rawB.workCenterY ?? rawB.y }
        : null,
    );

    const cam = this.cameraController.getTargetXZ();
    const resCopy: Record<number, number> = {};
    for (let i = 0; i < eco.resources.length; i++) {
      resCopy[i] = eco.resources[i] ?? 0;
    }
    this.resourceRateTracker.recordSample(this.gameLoop.state.gameTime, resCopy);

    const victoryEval = evaluateVictoryCondition(this.victoryMode, this.gameLoop, i18n.getLocale());
    const outcome = victoryEval.outcome;
    if (!this.outcomeAnnounced && outcome !== 'playing') {
      this.outcomeAnnounced = true;
      soundManager.play(outcome === 'victory' ? 'win' : 'lose', 0.6);
      if (outcome === 'victory' && this.campaignMissionId) {
        markCampaignMissionComplete(this.campaignMissionId);
      }
      const statsSnap = this.gameLoop.matchStats.serialize();
      recordMatchHistory({
        outcome,
        nation: this.playerNation,
        victoryMode: this.victoryMode,
        campaignMissionId: this.campaignMissionId,
        durationSec: Math.round(this.gameLoop.state.gameTime),
        peakPopulation: statsSnap.peakPopulation,
        enemyUnitsDefeated: statsSnap.enemyUnitsDefeated,
      });
    }

    // Evaluate Achievements every ~30 ticks or immediately on victory
    if (
      outcome === 'victory' ||
      this.gameLoop.state.ticks - this.lastAchievementCheckTick >= 30
    ) {
      this.lastAchievementCheckTick = this.gameLoop.state.ticks;
      const newlyUnlocked = evaluateAchievements(
        {
          completedBuildings: eco.buildings.filter(
            (b) => b.ownerId === PLAYER_ID && b.hp > 0 && b.constructionProgress >= 1.0,
          ).length,
          gold: eco.getResource(ResourceType.Gold),
          monuments: this.gameLoop.decorations
            .getDecorations()
            .filter((d) => d.ownerId === PLAYER_ID).length,
          isAllied: this.gameLoop.diplomacy.stance === 'allied',
          militaryCount: playerUnits.filter((u) => u.canFight()).length,
          spellsCast: this.gameLoop.matchStats.serialize().spellsCast,
          outcome,
          difficulty: this.gameLoop.enemyAI.getDifficulty(),
          completedCampaignCount: loadCompletedCampaignIds().length,
        },
        this.unlockedAchievements,
      );
      if (newlyUnlocked.length > 0) {
        for (const a of newlyUnlocked) {
          this.unlockedAchievements.add(a.id);
        }
        saveUnlockedAchievements(this.unlockedAchievements);
        const first = newlyUnlocked[0];
        soundManager.play('win', 0.42);
        this.setStatus(`🏆 ${first.icon} ${first.title[i18n.getLocale()]}`);
      }
    }

    // Sample rolling production history every ~50 ticks (last 24 points)
    const trackedRes = [
      ResourceType.Wood,
      ResourceType.Planks,
      ResourceType.Stone,
      ResourceType.Bread,
      ResourceType.IronIngots,
      ResourceType.Gold,
      ResourceType.Weapons,
    ];
    if (this.gameLoop.state.ticks % 50 === 0 || Object.keys(this.resourceHistory).length === 0) {
      for (const rt of trackedRes) {
        const arr = this.resourceHistory[rt] ?? [];
        arr.push(resCopy[rt] ?? 0);
        if (arr.length > 24) arr.shift();
        this.resourceHistory[rt] = arr;
      }
    }

    const overviewTools = eco.getResource(ResourceType.Tools);
    const buildingOverview = eco.buildings
      .filter((b) => b.ownerId === PLAYER_ID && b.hp > 0)
      .map((b) => {
        const pile = eco.logistics.getStackCountNear(b.x, b.y, 2.5);
        const status = evaluateBuildingStatus(b, pile, 8, overviewTools);
        return { index: b.index, kind: b.kind, x: b.x, y: b.y, status, isActive: b.isActive };
      });

    this.debugState = {
      ...this.debugState,
      fps: Math.round(this.engine.getFps()),
      ticks: this.gameLoop.state.ticks,
    };

    this.store.update({
      screen: 'playing',
      nation: this.playerNation,
      theme: this.themeId,
      weatherOverride: this.weatherOverride,
      idleSpecialistCount: findIdleSpecialists(
        this.gameLoop.unitManager.getAliveUnits(),
        PLAYER_ID,
      ).length,
      stalledBuildingCount: countBuildingIssues(buildingOverview),
      quality: this.postFx.getTier(),
      dayDuskCycle: this.dayDuskCycle,
      muted: soundManager.muted,
      sfxVolume: soundManager.sfxVolume,
      ambienceVolume: soundManager.ambienceVolume,
      musicVolume: soundManager.musicVolume,
      hasSave: SaveManager.hasSave(),
      pauseMenuOpen: this.pauseMenuOpen,
      economyPanelOpen: this.economyPanelOpen,
      diplomacyPanelOpen: this.diplomacyPanelOpen,
      shortcutsModalOpen: this.shortcutsModalOpen,
      economyInitialTab: this.economyInitialTab,
      roadMode: this.roadMode,
      wareFlowVisible: this.wareFlowVisible,
      distributionRules: this.gameLoop.distribution.getRules(),
      targetQuantities: this.gameLoop.distribution.getTargetQuantities(),
      trade: {
        hasTradeHub: hasCompletedTradeHub(eco, PLAYER_ID),
        marketCount: eco.buildings.filter(
          (b) => b.ownerId === PLAYER_ID && b.hp > 0 && b.constructionProgress >= 1.0 && b.kind === BuildingType.Marketplace,
        ).length,
        dockCount: eco.buildings.filter(
          (b) => b.ownerId === PLAYER_ID && b.hp > 0 && b.constructionProgress >= 1.0 && b.kind === BuildingType.LandingDock,
        ).length,
        landPreferredExport: eco.tradeRoutes.getPreferredExport(),
        seaPreferredExport: eco.maritimeTrade.getPreferredExport(),
        missions: [
          ...eco.tradeRoutes.getMissions().map((m) => ({
            id: m.id,
            kind: 'land' as const,
            exportResource: m.exportResource,
            cargoAmount: m.cargoAmount,
            progress: m.progress,
            returning: m.returning,
          })),
          ...eco.maritimeTrade.getMissions().map((m) => ({
            id: m.id,
            kind: 'sea' as const,
            exportResource: m.exportResource,
            cargoAmount: m.cargoAmount,
            progress: m.progress,
            returning: m.returning,
          })),
        ],
      },
      diplomacy: {
        stance: this.gameLoop.diplomacy.stance,
        relation: this.gameLoop.diplomacy.relation,
        ceasefireSeconds: Math.ceil(this.gameLoop.diplomacy.ceasefireTicks / 10),
        sharedVision: this.gameLoop.diplomacy.hasSharedVision(),
        tributesSent: this.gameLoop.diplomacy.tributesSent,
        history: [...this.gameLoop.diplomacy.history],
      },
      census: computeSettlerCensus(playerUnits, PLAYER_ID),
      trainingQueue: this.trainingQueue.getQueue(),
      autoSaveEnabled: this.autoSaveEnabled,
      alerts: this.gameLoop.alertInbox.getAlerts(),
      unreadAlertCount: this.gameLoop.alertInbox.getUnreadCount(),
      buildingOverview,
      resourceHistory: { ...this.resourceHistory },
      saveSlots: SaveManager.listSlots(),
      editor: this.editorState,
      isPaused: this.gameLoop.state.isPaused,
      gameSpeed: this.gameLoop.state.gameSpeed,
      gameTime: this.gameLoop.state.gameTime,
      outcome,
      mana: this.magic.mana,
      maxMana: this.magic.maxMana,
      resources: resCopy,
      resourceRates: this.resourceRateTracker.getAllRates(
        Array.from({ length: eco.resources.length }, (_, i) => i as ResourceType),
      ),
      storageCapacity: eco.storageCapacity,
      combatStrength: eco.combatStrength,
      population: playerUnits.length,
      freeSettlers: this.gameLoop.getFreeSettlerCount(PLAYER_ID),
      housingCap: this.gameLoop.getHousingCap(PLAYER_ID),
      militaryCount: playerUnits.filter(u => u.canFight()).length,
      selectedBuilding,
      placingDecoration: this.placingDecoration,
      selectedUnits,
      tacticalOrderMode: this.tacticalOrderMode,
      controlGroups: this.controlGroups.getSummary(new Set(playerUnits.map(u => u.id))),
      statusMessage: this.statusMessage,
      tutorial: this.tutorial.getSnapshot(),
      campaignProgress: this.campaignMissionId
        ? evaluateCampaignMission(this.campaignMissionId, this.gameLoop, i18n.getLocale())
        : null,
      victoryProgress:
        !this.campaignMissionId && this.victoryMode !== 'domination' ? victoryEval.snapshot : null,
      mapSeed: this.mapSeed,
      nextCampaignMission: (() => {
        if (!this.campaignMissionId) return null;
        const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === this.campaignMissionId);
        const next = idx >= 0 ? CAMPAIGN_MISSIONS[idx + 1] : undefined;
        return next ? { id: next.id, title: next.title[i18n.getLocale()] } : null;
      })(),
      matchStats: this.gameLoop.matchStats.serialize(),
      minimap: {
        width: this.gameLoop.map.width,
        height: this.gameLoop.map.height,
        terrainRgba: this.getMinimapTerrainRgba(),
        playerBuildings: eco.buildings.filter(b => b.ownerId === PLAYER_ID && b.hp > 0).map(b => ({ x: b.x, y: b.y })),
        enemyBuildings: eco.buildings
          .filter(
            b =>
              b.ownerId === ENEMY_ID &&
              b.hp > 0 &&
              this.gameLoop.map.getVisibility(Math.floor(b.x), Math.floor(b.y)) > 0.08,
          )
          .map(b => ({ x: b.x, y: b.y })),
        playerUnits: playerUnits.map(u => ({ x: u.x, y: u.y })),
        enemyUnits: enemyUnits
          .filter(u => this.gameLoop.map.getVisibility(Math.floor(u.x), Math.floor(u.y)) > 0.08)
          .map(u => ({ x: u.x, y: u.y })),
        pings: this.gameLoop.alertInbox
          .getAlerts()
          .filter(a => this.gameLoop.state.ticks - a.tick <= 150)
          .slice(0, 6)
          .map(a => ({ x: a.x, y: a.y, category: a.category })),
        veins: buildMinimapVeinMarkers(this.gameLoop.geologist.getDiscoveredVeins()),
        cameraX: cam.x,
        cameraZ: cam.z,
      },
      debug: this.debugState,
    });
  }

  private getMinimapTerrainRgba(): Uint8ClampedArray {
    const map = this.gameLoop.map;
    const w = map.width;
    const h = map.height;
    if (!this.minimapRgba || this.minimapRgba.length !== w * h * 4) {
      this.minimapRgba = new Uint8ClampedArray(w * h * 4);
    }
    if (this.gameLoop.state.ticks - this.lastMinimapTick < 10 && this.lastMinimapTick >= 0) {
      return this.minimapRgba;
    }
    this.lastMinimapTick = this.gameLoop.state.ticks;
    const buf = this.minimapRgba;
    const roads = this.gameLoop.roadNetwork;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const vis = this.debugState.fogEnabled ? map.getVisibility(x, y) : 1.0;
        if (vis <= 0.05) {
          buf[idx] = 16;
          buf[idx + 1] = 20;
          buf[idx + 2] = 24;
          buf[idx + 3] = 255;
          continue;
        }
        const t = map.get(x, y)?.terrain ?? Terrain.Grass;
        let r = 82, g = 132, b = 56;
        if (t === Terrain.Forest) { r = 42; g = 88; b = 38; }
        else if (t === Terrain.Water || t === Terrain.DeepWater) { r = 36; g = 98; b = 152; }
        else if (t === Terrain.Mountain) { r = 122; g = 118; b = 112; }
        else if (t === Terrain.Desert) { r = 204; g = 176; b = 112; }
        else if (t === Terrain.Snow) { r = 224; g = 234; b = 244; }
        else if (t === Terrain.Swamp) { r = 68; g = 78; b = 48; }
        if (roads.getSpeedMultiplier(x, y) > 1.15) {
          r = 178; g = 170; b = 152;
        }
        const dim = vis < 0.55 ? 0.55 : 1.0;
        buf[idx] = Math.round(r * dim);
        buf[idx + 1] = Math.round(g * dim);
        buf[idx + 2] = Math.round(b * dim);
        buf[idx + 3] = 255;
      }
    }
    return buf;
  }

  private updateWorkAreaFlag(pos: { x: number; z: number } | null): void {
    if (!pos) {
      if (this.workAreaFlag) this.workAreaFlag.setEnabled(false);
      return;
    }
    if (!this.workAreaFlag) {
      const root = new TransformNode('work-area-flag', this.scene);
      const pole = MeshBuilder.CreateCylinder('waf-pole', { diameter: 0.08, height: 1.7, tessellation: 6 }, this.scene);
      pole.position.y = 0.85;
      pole.isPickable = false;
      pole.parent = root;
      const banner = MeshBuilder.CreateBox('waf-banner', { width: 0.72, height: 0.42, depth: 0.05 }, this.scene);
      banner.position.set(0.36, 1.45, 0);
      banner.isPickable = false;
      banner.parent = root;
      const mat = new StandardMaterial('waf-mat', this.scene);
      mat.diffuseColor = new Color3(0.96, 0.78, 0.22);
      mat.emissiveColor = new Color3(0.45, 0.32, 0.04);
      banner.material = mat;
      this.workAreaFlag = root;
    }
    const wy = this.gameLoop.map.getHeightAt(pos.x, pos.z);
    this.workAreaFlag.position.set(pos.x, wy, pos.z);
    this.workAreaFlag.setEnabled(true);
  }

  dispose(): void {
    this.disposed = true;
    this.mpClient?.disconnect();
    this.mpClient = null;
    this.mpCoordinator = null;
    this.mpRoom = null;
    this.workAreaFlag?.dispose();
    this.weatherRenderer?.dispose();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('pointerdown', this.onFirstGesture);
    window.removeEventListener('keydown', this.onFirstGesture);
    this.inputController.dispose();
    this.cameraController.dispose();
    this.postFx.dispose();
    this.cityLifeRenderer.dispose();
    this.decorationRenderer.dispose();
    this.roadRenderer.dispose();
    this.shipRenderer.dispose();
    this.resourceRenderer.dispose();
    this.effectsRenderer.dispose();
    this.unitRenderer.dispose();
    this.buildingRenderer.dispose();
    this.glbCache.dispose();
    this.scenicRenderer.dispose();
    this.wildlifeRenderer.dispose();
    this.envRenderer.dispose();
    this.fogRenderer.dispose();
    this.territoryRenderer.dispose();
    this.waterRenderer.dispose();
    this.terrainRenderer.dispose();
    this.atmosphereRenderer.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
