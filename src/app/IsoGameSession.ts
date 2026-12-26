/**
 * S4WN v3 — IsoGameSession (Lean Composition Root)
 *
 * Replaces the legacy 112 KB Babylon GameController with a crisp, modular
 * session coordinator connecting:
 * - Pure Simulation Core (GameLoop, WildlifeSim, CouchMatchSetup, SaveManager)
 * - PixiJS 8 Isometric Renderer (IsoWorldRenderer, IsoCamera, IsoInputController)
 * - Audio (SoundManager with mobile first-tap unlock)
 * - 2–4P Couch Multiplayer (LockstepCoordinator + MultiplayerClient + Reconnect Sync)
 */

import { GameLoop } from '../game/GameLoop';
import { Economy } from '../game/Economy';
import { WildlifeSim } from '../game/WildlifeSim';
import {
  CouchMatchConfig,
  CouchNation,
  SeatPlayerId,
  createCouchMatch,
  evaluateCouchMatchOutcome,
} from '../game/CouchMatchSetup';
import {
  CampaignMissionId,
  areDecorationsUnlockedInCampaign,
  createCampaignMatch,
  evaluateCampaignOutcome,
  evaluateCampaignProgress,
  getBuildingUnlockStage,
  isBuildingUnlockedInCampaign,
  markCampaignCompleted,
} from '../game/CampaignMissions';
import { BuildingType, ResourceType, buildingName, garrisonCapacity, resourceName } from '../economy/types';
import { Terrain, UnitKind, UnitStance, UnitState } from '../game/types';
import { DecorationTier } from '../game/Decorations';
import {
  evaluateBuildingStatus,
  hasDecorationBuildingClearance,
  hasOutdoorWorkArea,
  isBuildingCompatibleWithTile,
  isMineBuilding,
} from '../game/BuildCapabilities';
import { Pathfinder } from '../game/Pathfinder';
import { computeCameraBiomeWeights } from '../game/AudioEcology';
import { computeBuildingProductionInfo, resolveDoorwayDropTile } from '../game/WorkerActivity';
import { type FoleySoundId } from '../audio/FoleySynth';
import { SoundManager } from '../audio/SoundManager';
import { BackgroundSimClock, formatCatchUpDuration } from '../core/BackgroundSimClock';
import {
  ActionRecorder,
  buildDebugDump,
  buildGitHubIssueUrl,
  formatDebugDumpFilename,
  serializeDebugDump,
  type GameDebugDump,
} from '../core/DebugDump';
import { logger } from '../core/Logger';
import { SaveManager } from '../core/SaveManager';
import { i18n } from '../i18n/store';
import { tBuildingName, tBuildingStatus, tDecorationError, tDemolishError, tResourceName } from '../i18n/gameNames';
import {
  LockstepCoordinator,
  MultiplayerClient,
  PingIntent,
  PlayerSlotId,
  ReplayCommand,
  RoomStatePayload,
  computeStateChecksum,
} from '../core/MultiplayerNetcode';
import {
  PING_INTENT_META,
  buildMatchStandings,
  executeAllyResourceGift,
} from '../game/CouchCoopActions';
import { ASSET_VERSION, spriteNationKey } from './AssetManifest';
import { isMountainTerrain } from '../game/GeologistSystem';
import {
  SCOUT_EXPLORE_RADIUS,
  countUnexploredInRadius,
  dispatchGeologistToMountain,
  dispatchScoutToBorderStone,
  findHQSpecialist,
  getHQSpecialistStatus,
  recallSpecialistToCastle,
} from '../game/HQSpecialists';
import { inspectUnit, isPlayerCommandableUnit } from '../game/UnitInspector';
import { buildingSpriteKey, getBuildingSilhouette } from '../iso/BuildingSilhouettes';
import { BASE_ANIM_PACE, DEATH_MIST_DURATION } from '../iso/IsoAnimationMath';
import { getRoundedTerritoryBorders } from '../iso/IsoBorderStones';
import { IsoCamera } from '../iso/IsoCamera';
import {
  hitTestIsoWorld,
  type IsoHitBorderStone,
  type IsoHitBuilding,
  type IsoHitPortalGate,
  type IsoHitTarget,
  type IsoHitUnit,
  type IsoHitVein,
} from '../iso/IsoHitTest';
import { IsoInputController } from '../iso/IsoInputController';
import { isoDepth, tileToIso } from '../iso/IsoProjection';
import { getTerrainHeightfield } from '../iso/IsoTerrainHeight';
import {
  ActiveMapPing,
  ArrowFx,
  DeathMistFx,
  FallingTreeFx,
  GroundMarkerFx,
  IsoWorldRenderer,
  PlantedSaplingFx,
  WorkBurstFx,
} from '../iso/IsoWorldRenderer';
import {
  CastlePromotionGroup,
  GameStore,
  GarrisonRosterEntry,
  SelectedBorderStoneSnapshot,
  SelectedBuildingSnapshot,
  SelectedMountainSnapshot,
  SelectedUnitsSnapshot,
  SelectedVeinSnapshot,
} from './GameStore';
import {
  MAX_SOLDIER_RANK,
  getNextRankPromotionCost,
  promoteCastleSoldier,
} from '../game/SoldierRanks';
import {
  callCastleSoldierToTower,
  getBuildingGarrisonBreakdown,
  getTowerSoldierTransferLists,
  isMilitaryGarrisonBuilding,
  isTowerBuilding,
  launchTowerAssault,
  planTowerAssault,
  sendTowerSoldierToCastle,
  setTowerGarrisonTarget,
} from '../game/TowerWarfare';

export interface ActiveMpContext {
  client: MultiplayerClient;
  room: RoomStatePayload;
  playerId: PlayerSlotId;
}

export class IsoGameSession {
  public readonly loop: GameLoop;
  public readonly wildlife: WildlifeSim;
  public readonly camera = new IsoCamera();
  public readonly renderer = new IsoWorldRenderer();
  public readonly sound = new SoundManager();
  public readonly bgClock = new BackgroundSimClock({
    maxCatchUpSec: 1800,
    catchUpThresholdSec: 0.25,
    subStepSec: 0.4,
  });
  public readonly actionRecorder = new ActionRecorder();

  private readonly matchConfig: CouchMatchConfig;
  private readonly loadedFromSave: boolean;
  private input: IsoInputController | null = null;
  private rafId: number | null = null;
  private resizeRafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeTimers: Array<ReturnType<typeof setTimeout>> = [];
  private readonly onViewportChange = (): void => {
    this.handleViewportResize();
  };
  private lastFrameMs = 0;
  private uiSyncTimer = 0;
  private bgSyncTimer = 0;
  private ecologyTimer = 0;
  private worldFoleyTimer = 0;
  private knownCompletedBuildings = new Set<number>();
  private lastOutcome: 'playing' | 'victory' | 'defeat' = 'playing';
  private disposed = false;

  // Interactive placement / selection state
  private selectedBuildingIndex: number | null = null;
  private selectedUnitIds = new Set<number>();
  private selectedVeinCoord: { x: number; y: number } | null = null;
  private selectedMountainCoord: { x: number; y: number } | null = null;
  private selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null = null;
  private previewTile: { x: number; y: number } | null = null;
  private hoverTile: { x: number; y: number } | null = null;

  // Visual FX queues
  private pings: ActiveMapPing[] = [];
  private groundMarkers: GroundMarkerFx[] = [];
  private arrows: ArrowFx[] = [];
  private fallingTrees: FallingTreeFx[] = [];
  private plantedSaplings: PlantedSaplingFx[] = [];
  private workBursts: WorkBurstFx[] = [];
  private deathMists: DeathMistFx[] = [];
  private seenDeadSoldierIds = new Set<number>();
  private prevBuildingProdCounter = new Map<number, number>();

  // Optional 2–4P couch lockstep context
  private mp: ActiveMpContext | null = null;
  private lockstep: LockstepCoordinator | null = null;
  private lastFlushedTick = -1;

  // Seat roster (for team standings, ally gifting & couch HUD)
  private seatIds: number[] = [];
  private humanIds: number[] = [];
  private latestPingKey = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private store: GameStore,
    config: CouchMatchConfig,
    loadSaved = false,
    mpContext?: ActiveMpContext,
    campaignMissionId?: CampaignMissionId,
  ) {
    this.matchConfig = config;
    this.loadedFromSave = loadSaved;
    this.loop =
      campaignMissionId && !loadSaved
        ? createCampaignMatch(campaignMissionId)
        : createCouchMatch(config);
    this.seatIds = config.seats.map((s) => s.playerId);
    this.humanIds = config.seats.filter((s) => s.kind === 'human').map((s) => s.playerId);
    if (loadSaved) {
      if (!this.loop.load(0)) {
        throw new Error('Saved game could not be loaded');
      }
      this.loop.state.isPaused = false;
    }
    this.wildlife = new WildlifeSim(this.loop.map);

    if (mpContext) {
      this.mp = mpContext;
      const humanIds = mpContext.room.peers.map((p) => p.playerId);
      this.humanIds = humanIds;
      this.lockstep = new LockstepCoordinator(mpContext.playerId, 2, humanIds);
      this.loop.localPlayerId = mpContext.playerId;
      this.loop.territoryManager.currentNationId = mpContext.playerId;
    }

    this.actionRecorder.record({
      tick: this.loop.state.ticks,
      gameTime: this.loop.state.gameTime,
      source: 'system',
      ownerId: this.loop.localPlayerId,
      type: 'session_start',
      payload: {
        mode: this.loop.campaignState ? 'campaign' : this.mp ? 'couch_mp' : 'solo',
        nation: this.loop.seatNations[this.loop.localPlayerId] ?? 'romans',
        mapWidth: this.loop.map.width,
        mapHeight: this.loop.map.height,
        mapSeed: config.seed ?? null,
        loadedFromSave: loadSaved,
        campaignMissionId: this.loop.campaignState?.missionId ?? null,
        seats: config.seats.map((s) => ({
          playerId: s.playerId,
          kind: s.kind,
          nation: s.nation,
          team: s.team,
          difficulty: s.difficulty,
        })),
      },
      result: 'ok',
    });

    this.sound.generateDefaults();
    this.sound.setNation(this.loop.seatNations[this.loop.localPlayerId] ?? 'romans');
    this.sound.onTrackChange = (_id, label) => {
      this.store.update({ musicTrackLabel: label });
    };
    this.sound.setSfxVolume(store.state.sfxVolume);
    this.sound.setAmbienceVolume(store.state.ambienceVolume);
    this.sound.setMusicVolume(store.state.musicVolume);
    this.sound.setMuted(store.state.muted);
    for (const b of this.loop.economy.buildings) {
      if (b.hp > 0 && b.constructionProgress >= 1.0) {
        this.knownCompletedBuildings.add(b.index);
      }
    }
    this.bgClock.reset(Date.now());
  }

  async start(): Promise<void> {
    await this.renderer.init(this.canvas);
    if (this.disposed) return;

    this.camera.setViewport(this.renderer.app.screen.width, this.renderer.app.screen.height);
    this.focusCastle(true);

    this.input = new IsoInputController(this.canvas, this.camera, {
      getElevation: (tx, ty) => getTerrainHeightfield(this.loop.map).getElevationAt(tx, ty),
      onTapTile: (tx, ty, worldPt) => this.handleTapTile(tx, ty, worldPt),
      onHoverTile: (tx, ty) => this.handleHoverTile(tx, ty),
      onFirstInteraction: () => {
        this.sound.unlock();
      },
    });

    window.addEventListener('resize', this.onViewportChange);
    window.addEventListener('orientationchange', this.onViewportChange);
    window.visualViewport?.addEventListener('resize', this.onViewportChange);
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(this.onViewportChange);
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    this.syncStore();
    this.lastFrameMs = performance.now();
    this.bgClock.reset(Date.now());
    this.rafId = requestAnimationFrame(this.frame);
  }

  private drainSilentEvents(suppressDeathMist = false): void {
    this.loop.workerAI.drainVisualEvents();
    this.loop.drainCombatVisualEvents();
    this.loop.drainSiegeHitEvents();
    this.loop.drainTowerProjectiles();
    const ais = this.loop.disableEnemyAI
      ? []
      : this.loop.aiControllers.length > 0
        ? this.loop.aiControllers
        : [this.loop.enemyAI];
    for (const ai of ais) {
      ai.recentProjectiles.length = 0;
    }
    for (const b of this.loop.economy.buildings) {
      if (b.hp > 0 && b.constructionProgress >= 1.0) {
        this.prevBuildingProdCounter.set(b.index, b.productionCounter);
      }
    }
    if (suppressDeathMist) {
      for (const u of this.loop.unitManager.units) {
        if (u.canFight() && !u.isAlive() && u.dyingTimer !== null) {
          this.seenDeadSoldierIds.add(u.id);
        }
      }
    }
  }

  private advanceMultiplayerStep(stepDt: number): boolean {
    if (!this.lockstep || !this.mp) return false;
    const curTick = this.loop.state.ticks;
    if (curTick > this.lastFlushedTick) {
      this.lastFlushedTick = curTick;
      const hash = curTick % 20 === 0 ? this.computeChecksum() : undefined;
      const out = this.lockstep.flushLocalTurn(curTick, hash);
      this.mp.client.send(out);
    }
    if (this.lockstep.canAdvanceTick(curTick)) {
      const scheduled = this.lockstep.drainCommandsForTick(curTick);
      for (const cmd of scheduled) {
        this.applyCommand(cmd.playerId, cmd);
      }
      this.loop.update(stepDt);
      return true;
    }
    return false;
  }

  private drainCatchUpSlice(cpuBudgetMs: number, suppressDeathMist = false): number {
    const startMs = performance.now();
    const localId = this.loop.localPlayerId;
    let simulated = 0;
    let sinceOutcomeCheck = 0;

    while (this.bgClock.getPendingCatchUpSec() > 0 && performance.now() - startMs < cpuBudgetMs) {
      const step = this.bgClock.drainCatchUpStep();
      if (step <= 0) break;
      this.loop.update(step);
      this.wildlife.update(step * 0.15);
      simulated += step;
      sinceOutcomeCheck += step;

      if (sinceOutcomeCheck >= 4.0) {
        sinceOutcomeCheck = 0;
        const outcome = this.loop.campaignState
          ? evaluateCampaignOutcome(this.loop, localId)
          : evaluateCouchMatchOutcome(this.loop, localId);
        if (outcome !== 'playing') {
          this.bgClock.syncWallTime(Date.now());
          break;
        }
      }
    }

    if (simulated > 0) {
      this.actionRecorder.record({
        tick: this.loop.state.ticks,
        gameTime: this.loop.state.gameTime,
        source: 'system',
        ownerId: this.loop.localPlayerId,
        type: 'bg_catch_up',
        payload: { simulatedSec: Math.round(simulated * 100) / 100, newTick: this.loop.state.ticks },
        result: 'ok',
      });
      const outcome = this.loop.campaignState
        ? evaluateCampaignOutcome(this.loop, localId)
        : evaluateCouchMatchOutcome(this.loop, localId);
      if (outcome !== 'playing') {
        this.bgClock.syncWallTime(Date.now());
      }
      this.drainSilentEvents(suppressDeathMist || simulated >= 2.0);
    }
    return simulated;
  }

  /** Advance simulation while Chrome is backgrounded or screen-off heartbeat fires. */
  public stepBackgroundSimulation(wallNowMs = Date.now()): number {
    if (this.disposed) return 0;
    if (this.loop.state.isPaused || this.lastOutcome !== 'playing') {
      this.bgClock.syncWallTime(wallNowMs);
      return 0;
    }

    if (this.lockstep && this.mp) {
      this.advanceMultiplayerStep(0.25);
      this.drainSilentEvents(true);
      this.bgClock.syncWallTime(wallNowMs);
      return 0.25;
    }

    this.bgClock.planBackgroundPulse(wallNowMs, true);
    const simulated = this.drainCatchUpSlice(24, true);
    this.bgSyncTimer += simulated;
    if (this.bgSyncTimer >= 2.0) {
      this.bgSyncTimer = 0;
      this.syncStore();
    }
    return simulated;
  }

  /** Handle tab visibility transitions (audio suspend/resume + wall-clock catch-up). */
  public handleVisibilityChange(hidden: boolean, wallNowMs = Date.now()): void {
    if (this.disposed) return;
    this.sound.setBackgrounded(hidden);
    if (!hidden) {
      this.lastFrameMs = performance.now();
      if (!this.lockstep && !this.loop.state.isPaused && this.lastOutcome === 'playing') {
        this.bgClock.planBackgroundPulse(wallNowMs, true);
        this.drainCatchUpSlice(28, true);
        const reportSec = this.bgClock.consumeCompletedCatchUpReport(5);
        if (reportSec !== null) {
          this.store.showToast(
            i18n.t('m.toast.bgSimulated', { duration: formatCatchUpDuration(reportSec) }),
            3400,
          );
        }
      } else {
        this.bgClock.syncWallTime(wallNowMs);
      }
      this.syncStore();
    }
  }

  /** Sync PixiJS canvas and camera immediately after fullscreen or orientation changes. */
  public handleViewportResize(): void {
    if (this.disposed) return;
    const syncOnce = () => {
      if (this.disposed) return;
      this.renderer.resizeNow();
      this.camera.setViewport(this.renderer.app.screen.width, this.renderer.app.screen.height);
    };
    syncOnce();
    if (this.resizeRafId !== null) cancelAnimationFrame(this.resizeRafId);
    for (const timer of this.resizeTimers) clearTimeout(timer);
    this.resizeTimers = [];

    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = null;
      syncOnce();
    });
    for (const delayMs of [120, 320, 600]) {
      const id = setTimeout(() => {
        this.resizeTimers = this.resizeTimers.filter((t) => t !== id);
        syncOnce();
      }, delayMs);
      this.resizeTimers.push(id);
    }
  }

  private frame = (nowMs: number): void => {
    if (this.disposed) return;
    const prevFrameMs = this.lastFrameMs;
    this.lastFrameMs = nowMs;

    const wallNowMs = Date.now();
    const isRunning = !this.loop.state.isPaused && this.lastOutcome === 'playing';
    let dt: number;

    // Advance simulation (lockstep-gated in multiplayer, wall-clock catch-up in solo/campaign)
    if (this.lockstep && this.mp) {
      dt = Math.min(0.05, Math.max(0.001, (nowMs - prevFrameMs) / 1000));
      this.advanceMultiplayerStep(dt);
      this.bgClock.syncWallTime(wallNowMs);
    } else {
      const plan = this.bgClock.planForegroundFrame(wallNowMs, isRunning);
      dt = plan.renderDt;
      if (plan.immediateSimDt > 0) {
        this.loop.update(plan.immediateSimDt);
      } else if (plan.hasCatchUpPending) {
        this.drainCatchUpSlice(18);
        const reportSec = this.bgClock.consumeCompletedCatchUpReport(5);
        if (reportSec !== null) {
          this.store.showToast(
            i18n.t('m.toast.bgSimulated', { duration: formatCatchUpDuration(reportSec) }),
            3400,
          );
          this.syncStore();
        }
      }
    }

    const centerTile = this.camera.screenToTile(this.camera.viewportW * 0.5, this.camera.viewportH * 0.5);
    const camRadius = Math.max(12, 26 / Math.max(0.5, this.camera.zoom));

    if (!this.loop.state.isPaused) {
      const speedScale = Math.max(0.5, this.loop.state.gameSpeed);
      this.wildlife.update(dt * 0.35 * speedScale);
      this.sound.updateAmbience(dt);

      this.ecologyTimer += dt;
      if (this.ecologyTimer >= 0.6) {
        this.ecologyTimer = 0;
        const weights = computeCameraBiomeWeights(this.loop.map, centerTile.x, centerTile.y);
        this.sound.updateNatureEcology(weights, 'spring');
      }

      for (const wev of this.loop.workerAI.drainVisualEvents()) {
        if (wev.type === 'tree_fall') {
          this.sound.playSpatial('tree_fall', wev.x, wev.y, centerTile.x, centerTile.y, camRadius, 0.72);
          this.fallingTrees.push({
            x: wev.x,
            y: wev.y,
            age: 0,
            duration: 1.4,
            dir: wev.fallDir ?? ((Math.round(wev.x + wev.y) & 1) === 0 ? 1 : -1),
            kind: wev.treeKind,
          });
        } else if (wev.type === 'tree_plant') {
          this.sound.playSpatial('sapling_plant', wev.x, wev.y, centerTile.x, centerTile.y, camRadius, 0.48);
          this.plantedSaplings.push({ x: wev.x, y: wev.y, age: 0, duration: 0.9 });
        } else if (wev.type === 'work_chips') {
          const foleyId: FoleySoundId =
            wev.kind === 'stone' ? 'pickaxe_clink' : wev.kind === 'grain' ? 'scythe_swish' : 'axe_chop';
          this.sound.playSpatial(foleyId, wev.x, wev.y, centerTile.x, centerTile.y, camRadius, 0.58);
          this.workBursts.push({
            x: wev.x,
            y: wev.y,
            age: 0,
            duration: 0.65,
            kind: wev.kind ?? 'wood',
          });
        } else if (wev.type === 'produce') {
          this.workBursts.push({
            x: wev.x,
            y: wev.y,
            age: 0,
            duration: 0.75,
            kind: 'produce',
          });
        }
      }

      // Emit celebratory workshop ware-drop burst whenever an active building completes a production cycle
      for (const b of this.loop.economy.buildings) {
        if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
        const prev = this.prevBuildingProdCounter.get(b.index) ?? 0;
        if (prev > 1 && b.productionCounter < prev && b.productionCounter <= 1) {
          this.workBursts.push({
            x: b.x,
            y: b.y + 0.55,
            age: 0,
            duration: 0.75,
            kind: 'produce',
          });
        }
        this.prevBuildingProdCounter.set(b.index, b.productionCounter);
      }

      this.worldFoleyTimer += dt;
      if (this.worldFoleyTimer >= 0.9) {
        this.worldFoleyTimer = 0;
        this.emitAmbientWorldFoley(centerTile.x, centerTile.y, camRadius);
      }
    } else {
      // Prevent accumulation while paused
      this.loop.workerAI.drainVisualEvents();
    }

    // Drain defensive projectiles & combat visual bursts
    const ais = this.loop.disableEnemyAI
      ? []
      : this.loop.aiControllers.length > 0
        ? this.loop.aiControllers
        : [this.loop.enemyAI];
    for (const proj of this.loop.drainTowerProjectiles()) {
      this.arrows.push({
        fromX: proj.fromX,
        fromY: proj.fromY,
        toX: proj.toX,
        toY: proj.toY,
        age: 0,
        duration: 0.45,
        elevated: proj.elevated ?? true,
        isCrit: proj.isCrit,
      });
      this.sound.playSpatial('bow_twang', proj.fromX, proj.fromY, centerTile.x, centerTile.y, camRadius, 0.52);
      this.sound.reportCombatActivity(0.5);
    }
    for (const ai of ais) {
      for (const proj of ai.recentProjectiles) {
        this.arrows.push({
          fromX: proj.fromX,
          fromY: proj.fromY,
          toX: proj.toX,
          toY: proj.toY,
          age: 0,
          duration: 0.45,
          elevated: proj.elevated,
          isCrit: proj.isCrit,
        });
        this.sound.playSpatial('bow_twang', proj.fromX, proj.fromY, centerTile.x, centerTile.y, camRadius, 0.52);
        this.sound.reportCombatActivity(0.5);
      }
    }
    for (const ev of this.loop.drainCombatVisualEvents()) {
      this.groundMarkers.push({
        x: ev.x,
        y: ev.y,
        color: ev.type === 'heal' ? 0x52e07a : ev.type === 'tower_capture' ? 0xf4c44e : 0xff5a5a,
        age: 0,
        kind: ev.type === 'heal' ? 'heal' : 'spark',
      });
      if (ev.type === 'raid_warning') {
        this.sound.play('alert', 0.65);
        this.sound.playSpatial('war_horn', ev.x, ev.y, centerTile.x, centerTile.y, camRadius * 1.4, 0.72);
        this.sound.reportCombatActivity(2.5);
      } else if (ev.type === 'tower_capture') {
        this.sound.playSpatial('war_horn', ev.x, ev.y, centerTile.x, centerTile.y, camRadius * 1.3, 0.7);
        this.sound.reportCombatActivity(1.5);
      }
    }
    for (const hit of this.loop.drainSiegeHitEvents()) {
      const isRanged =
        hit.attackerKind === UnitKind.Bowman ||
        hit.attackerKind === UnitKind.WarMachine ||
        hit.attackerKind === UnitKind.Shaman;
      if (isRanged) {
        this.arrows.push({
          fromX: hit.fromX,
          fromY: hit.fromY,
          toX: hit.toX,
          toY: hit.toY,
          age: 0,
          duration: 0.42,
        });
        this.sound.playSpatial('bow_twang', hit.fromX, hit.fromY, centerTile.x, centerTile.y, camRadius, 0.48);
      } else {
        this.sound.playSpatial('sword_clash', hit.toX, hit.toY, centerTile.x, centerTile.y, camRadius, 0.55);
      }
      this.groundMarkers.push({
        x: hit.toX,
        y: hit.toY,
        color: hit.destroyed ? 0xff453a : 0xff9f0a,
        age: 0,
        kind: 'spark',
      });
      if (hit.destroyed) {
        this.sound.play('destroy', 0.72);
      }
      this.sound.reportCombatActivity(hit.destroyed ? 2.0 : 0.65);
    }

    // Spawn player-colored rising mist clouds for newly fallen visible combat soldiers
    for (const u of this.loop.unitManager.units) {
      if (
        !u.canFight() ||
        u.isAlive() ||
        u.dyingTimer === null ||
        u.dyingTimer <= 0 ||
        u.isGarrisoned() ||
        u.isInsideBuilding ||
        this.seenDeadSoldierIds.has(u.id)
      ) {
        continue;
      }
      this.seenDeadSoldierIds.add(u.id);
      const ut = this.loop.map.get(Math.round(u.x), Math.round(u.y));
      const visible =
        this.loop.state.showFullMap ||
        (ut?.visibility ?? 0) > 0 ||
        this.loop.diplomacy.areAllies(this.loop.localPlayerId, u.ownerId);
      if (visible) {
        this.deathMists.push({
          x: u.x,
          y: u.y,
          ownerId: u.ownerId || 1,
          age: 0,
          duration: DEATH_MIST_DURATION,
          seed: u.id,
        });
      }
    }
    if (this.seenDeadSoldierIds.size > 256) {
      const activeIds = new Set(this.loop.unitManager.units.map((u) => u.id));
      for (const id of this.seenDeadSoldierIds) {
        if (!activeIds.has(id)) this.seenDeadSoldierIds.delete(id);
      }
    }

    // Age FX arrays smoothly with speed
    const fxDt = this.loop.state.isPaused
      ? 0
      : dt * Math.min(3.0, Math.max(0.5, this.loop.state.gameSpeed)) * BASE_ANIM_PACE;
    this.pings = this.pings.filter((p) => {
      p.age += dt;
      return p.age < 5.0;
    });
    this.groundMarkers = this.groundMarkers.filter((g) => {
      g.age += fxDt;
      return g.age < 0.7;
    });
    this.arrows = this.arrows.filter((a) => {
      a.age += fxDt;
      return a.age < a.duration;
    });
    this.fallingTrees = this.fallingTrees.filter((t) => {
      t.age += fxDt;
      return t.age < t.duration;
    });
    this.plantedSaplings = this.plantedSaplings.filter((s) => {
      s.age += fxDt;
      return s.age < s.duration;
    });
    this.workBursts = this.workBursts.filter((w) => {
      w.age += fxDt;
      return w.age < w.duration;
    });
    this.deathMists = this.deathMists.filter((m) => {
      m.age += fxDt;
      return m.age < m.duration;
    });

    this.renderer.render(dt, this.loop, this.wildlife, this.camera, {
      placingBuilding: this.store.state.placingBuilding,
      placingDecoration: this.store.state.placingDecoration,
      previewTile: this.previewTile ?? this.hoverTile,
      selectedBuildingIndex: this.selectedBuildingIndex,
      selectedUnitIds: this.selectedUnitIds,
      selectedVein: this.selectedVeinCoord,
      selectedMountain: this.selectedMountainCoord,
      selectedBorderStone: this.selectedBorderStoneCoord,
      settingWorkArea: this.store.state.settingWorkArea,
      pings: this.pings,
      groundMarkers: this.groundMarkers,
      arrows: this.arrows,
      fallingTrees: this.fallingTrees,
      plantedSaplings: this.plantedSaplings,
      workBursts: this.workBursts,
      deathMists: this.deathMists,
    });

    this.uiSyncTimer += dt;
    if (this.uiSyncTimer >= 0.2) {
      this.uiSyncTimer = 0;
      this.syncStore();
    }

    this.rafId = requestAnimationFrame(this.frame);
  };

  // ── Multiplayer Incoming Hooks ─────────────────────────────────────

  receiveRemoteTurn(tick: number, playerId: PlayerSlotId, commands: ReplayCommand[], checksum?: string): void {
    this.lockstep?.receiveRemoteTurn(tick, commands, checksum, playerId);
  }

  receiveMapPing(
    from: PlayerSlotId,
    x: number,
    y: number,
    label?: string,
    intent: PingIntent = 'look',
  ): void {
    const meta = PING_INTENT_META[intent] ?? PING_INTENT_META.look;
    const text = label || i18n.t(`m.ping.${intent}` as const);
    this.pings.push({ x, y, ownerId: from, label: text, intent, age: 0 });
    this.sound.play(intent === 'attack' ? 'alert' : 'ping', 0.6);
    this.latestPingKey++;
    this.store.update({
      latestPing: {
        id: this.latestPingKey,
        from,
        x,
        y,
        intent,
        label: text,
        expiresAt: Date.now() + 8000,
      },
    });
    this.store.showToast(`${meta.icon} ${i18n.t('m.toast.playerChat', { player: from, text })}`);
  }

  /** A remote couch player dropped mid-match: unblock lockstep so the table keeps playing. */
  handlePeerDisconnected(playerId: PlayerSlotId): void {
    this.lockstep?.removeRemotePeer(playerId);
    this.actionRecorder.record({
      tick: this.loop.state.ticks,
      gameTime: this.loop.state.gameTime,
      source: 'system',
      ownerId: playerId,
      type: 'mp_peer_disconnected',
      payload: { playerId },
      result: 'ok',
    });
    this.store.showToast(i18n.t('m.couch.peerDisconnected', { player: playerId }), 3600);
  }

  /** A reconnecting couch player is back: wait for their turns again. */
  handlePeerReconnected(playerId: PlayerSlotId): void {
    if (playerId === this.mp?.playerId) return;
    this.lockstep?.addRemotePeer(playerId);
  }

  exportSnapshotJson(): string {
    return JSON.stringify({
      version: 3,
      timestamp: Date.now(),
      gameState: this.loop.state,
      map: this.loop.map.toJSON(),
      economy: this.loop.economy.toJSON(),
      units: {
        nextUnitId: this.loop.unitManager.nextUnitId,
        units: this.loop.unitManager.units.map((u) => ({
          id: u.id, kind: u.kind, x: u.x, y: u.y, hp: u.hp, ownerId: u.ownerId,
          state: u.state, stance: u.stance, attackTargetId: u.attackTargetId,
          assignedBuilding: u.assignedBuilding, rank: u.rank, experience: u.experience,
          dyingTimer: u.dyingTimer, garrisonBuildingIndex: u.garrisonBuildingIndex,
          carrying: u.carrying,
        })),
      },
      roads: this.loop.roadNetwork.serialize(),
      geologist: this.loop.geologist.serialize(),
      decorations: this.loop.decorations.serialize(),
      diplomacy: this.loop.diplomacy.serialize(),
    });
  }

  applySnapshotJson(raw: string): void {
    try {
      const data = JSON.parse(raw);
      this.loop.applySaveData(data);
      this.loop.state.isPaused = false;
      this.lastFlushedTick = this.loop.state.ticks - 1;
      this.lockstep?.resyncFromTick(this.loop.state.ticks);
      this.store.showToast(i18n.t('m.toast.reconnected'));
      this.syncStore();
    } catch {
      // ignore invalid snapshot
    }
  }

  private computeChecksum(): string {
    const resources: number[] = [];
    const pids = this.seatIds.length > 0 ? this.seatIds : [1, 2, 3, 4];
    for (const pid of pids) resources.push(...this.loop.economy.getResourceCounts(pid));
    return computeStateChecksum({
      ticks: this.loop.state.ticks,
      resources,
      buildings: this.loop.economy.buildings,
      units: this.loop.unitManager.units,
    });
  }

  // ── Command Dispatch (Solo & 2–4P Lockstep Unified) ───────────────

  private dispatchCommand(cmd: Omit<ReplayCommand, 'tick'>): void {
    const full: ReplayCommand = { ...cmd, tick: this.loop.state.ticks };
    if (this.lockstep) {
      this.lockstep.queueLocalCommand(full);
    } else {
      this.applyCommand(this.loop.localPlayerId as PlayerSlotId, full);
    }
  }

  private applyCommand(ownerId: SeatPlayerId, cmd: ReplayCommand): void {
    const p = cmd.payload;
    let actionResult = 'ok';
    switch (cmd.type) {
      case 'place_building': {
        const kind = p.kind as BuildingType;
        const x = Number(p.x);
        const y = Number(p.y);
        if (
          ownerId === this.loop.localPlayerId &&
          !isBuildingUnlockedInCampaign(kind, this.loop.campaignState)
        ) {
          actionResult = 'rejected:locked';
          const stage = getBuildingUnlockStage(kind, this.loop.campaignState!.missionId);
          this.sound.play('error', 0.55);
          this.store.showToast(i18n.t('m.campaign.lockedToast', { stage }));
          break;
        }
        const created = this.loop.economy.tryPlaceBuilding(kind, x, y, this.loop.map, ownerId);
        if (created) {
          actionResult = `ok:b#${created.index}`;
          this.loop.constructionManager.registerSite(created.index, kind, x, y, ownerId, this.loop.map);
          this.groundMarkers.push({ x, y, color: 0x52e07a, age: 0, kind: 'move' });
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('build', 0.7);
            this.selectedBuildingIndex = created.index;
            this.selectedVeinCoord = null;
          }
        } else {
          actionResult = 'rejected:cannot_build';
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('error', 0.55);
            this.store.showToast(i18n.t('m.toast.cannotBuild'));
          }
        }
        break;
      }
      case 'place_decoration': {
        const tier = p.tier as DecorationTier;
        const x = Number(p.x);
        const y = Number(p.y);
        if (
          ownerId === this.loop.localPlayerId &&
          !areDecorationsUnlockedInCampaign(this.loop.campaignState)
        ) {
          actionResult = 'rejected:locked';
          this.sound.play('error', 0.55);
          this.store.showToast(i18n.t('m.campaign.lockedToast', { stage: 5 }));
          break;
        }
        const nat = this.loop.seatNations[ownerId] ?? 'romans';
        const res = this.loop.decorations.placeDecoration(tier, nat, x, y, ownerId, this.loop.economy, this.loop.map);
        if (res.ok) {
          actionResult = 'ok';
          this.groundMarkers.push({ x, y, color: 0xf4c44e, age: 0, kind: 'heal' });
          if (ownerId === this.loop.localPlayerId) this.sound.play('build', 0.65);
        } else {
          actionResult = `rejected:${res.reasonCode ?? 'failed'}`;
          if (ownerId === this.loop.localPlayerId && res.reason) {
            this.sound.play('error', 0.55);
            this.store.showToast(tDecorationError(res.reasonCode, res.cost, res.reason));
          }
        }
        break;
      }
      case 'attack_move':
        // Soldiers attack exclusively via S2 launch_tower_assault; free-map attack-move is disabled.
        break;
      case 'move_units': {
        const ids = (p.ids as number[]) ?? [];
        const tx = Number(p.x);
        const ty = Number(p.y);
        const validIds = ids.filter((id) => {
          const u = this.loop.unitManager.getUnit(id);
          return Boolean(
            u &&
              u.ownerId === ownerId &&
              u.isAlive() &&
              !u.isGarrisoned() &&
              isPlayerCommandableUnit(u),
          );
        });
        if (validIds.length === 0) break;

        const formationOffsets: ReadonlyArray<readonly [number, number]> = [
          [0, 0],
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ];
        for (let i = 0; i < validIds.length; i++) {
          const u = this.loop.unitManager.getUnit(validIds[i])!;
          u.garrisonTargetBuildingIndex = null;
          u.garrisonCooldownTicks = 30;
          u.attackBuildingIndex = null;
          u.attackMoveTarget = null;
          u.attackTargetId = null;
          u.patrolRoute = null;
          if (u.kind === UnitKind.Geologist) {
            u.geologistSurveyTimer = 0;
          }
          const [ox, oy] =
            validIds.length === 1 ? [0, 0] : formationOffsets[i % formationOffsets.length];
          const destX = Math.max(1, Math.min(this.loop.map.width - 2, tx + ox));
          const destY = Math.max(1, Math.min(this.loop.map.height - 2, ty + oy));
          this.loop.unitManager.moveUnitTo(u.id, destX, destY, this.loop.map);
        }
        if (ownerId === this.loop.localPlayerId) {
          this.groundMarkers.push({ x: tx, y: ty, color: 0xffe066, age: 0, kind: 'move' });
          this.sound.play('click', 0.45);
        }
        break;
      }
      case 'stop_units': {
        const ids = (p.ids as number[]) ?? [];
        for (const id of ids) {
          const u = this.loop.unitManager.getUnit(id);
          if (u && u.ownerId === ownerId && isPlayerCommandableUnit(u)) {
            u.path = null;
            u.attackTargetId = null;
            u.attackBuildingIndex = null;
            u.attackMoveTarget = null;
            u.patrolRoute = null;
            u.garrisonTargetBuildingIndex = null;
            u.garrisonCooldownTicks = 30;
            u.state = UnitState.Idle;
          }
        }
        break;
      }
      case 'recruit_unit': {
        const role = String(p.role);
        const buildingIndex = Number(p.buildingIndex);
        this.executeRecruit(ownerId, role, buildingIndex);
        break;
      }
      case 'set_work_area': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (b && b.ownerId === ownerId && hasOutdoorWorkArea(b.kind)) {
          b.workCenterX = Number(p.x);
          b.workCenterY = Number(p.y);
          if (ownerId === this.loop.localPlayerId) {
            this.store.showToast(i18n.t('m.toast.workFlagMoved'));
            this.sound.play('click', 0.5);
          }
        }
        break;
      }
      case 'toggle_pause_building': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (b && b.ownerId === ownerId) {
          if (b.constructionProgress < 1.0) {
            const res = this.loop.toggleConstructionPause(b.index);
            if (res.ok && ownerId === this.loop.localPlayerId) {
              this.sound.play('click', 0.5);
              if (res.paused && res.totalFreed > 0) {
                this.store.showToast(i18n.t('m.toast.buildPausedReleased', { count: res.totalFreed }));
              } else if (res.paused) {
                this.store.showToast(i18n.t('m.toast.buildPaused'));
              } else {
                this.store.showToast(i18n.t('m.toast.buildResumed'));
              }
              this.syncStore();
            }
          } else {
            b.isActive = !b.isActive;
            if (ownerId === this.loop.localPlayerId) {
              this.syncStore();
            }
          }
        }
        break;
      }
      case 'set_storage_filter': {
        const buildingIndex = Number(p.buildingIndex);
        const b = this.loop.economy.getBuilding(buildingIndex);
        if (b && b.ownerId === ownerId && this.loop.economy.isStorageBuilding(b.kind)) {
          if (p.all !== undefined) {
            this.loop.economy.setAllStorageResourcesAllowed(buildingIndex, Boolean(p.all));
          } else if (typeof p.resource === 'number') {
            this.loop.economy.setStorageResourceAllowed(
              buildingIndex,
              p.resource as ResourceType,
              Boolean(p.allowed),
            );
          }
          if (ownerId === this.loop.localPlayerId) {
            this.syncStore();
          }
        }
        break;
      }
      case 'demolish_building': {
        const buildingIndex = Number(p.buildingIndex);
        const target = this.loop.economy.getBuilding(buildingIndex);
        const dropOriginX = target?.x ?? 0;
        const dropOriginY = target?.y ?? 0;
        const res = this.loop.economy.demolishBuilding(buildingIndex);
        if (res.ok) {
          this.loop.constructionManager.removeSite(buildingIndex, this.loop.unitManager, this.loop.economy);
          for (const unitId of res.releasedUnitIds) {
            const unit = this.loop.unitManager.getUnit(unitId);
            if (!unit || !unit.isAlive()) continue;
            if (unit.assignedBuilding === buildingIndex) {
              const wasInside = unit.isInsideBuilding;
              unit.unassign();
              if (wasInside) {
                const originX = target ? dropOriginX : unit.x;
                const originY = target ? dropOriginY : unit.y;
                const allowMountain =
                  (target ? isMineBuilding(target.kind) : false) ||
                  Pathfinder.isMountainTile(this.loop.map, originX, originY);
                const drop = resolveDoorwayDropTile(this.loop.map, originX, originY, allowMountain);
                unit.x = drop.x;
                unit.y = drop.y;
              }
            }
            if (unit.isGarrisoned() && unit.garrisonBuildingIndex === buildingIndex) {
              unit.ungarrison();
              const drop = resolveDoorwayDropTile(
                this.loop.map,
                target ? dropOriginX : unit.x,
                target ? dropOriginY : unit.y,
              );
              unit.x = drop.x;
              unit.y = drop.y;
              unit.state = UnitState.Idle;
            }
          }
          this.loop.syncHousingPopulation();
          this.loop.territoryManager.updateTerritory();
          this.loop.refreshVisibility();
          if (ownerId === this.loop.localPlayerId) {
            this.selectedBuildingIndex = null;
            this.sound.play('destroy', 0.68);
            this.store.showToast(i18n.t('m.toast.demolished'));
          }
        } else {
          actionResult = `rejected:${res.reasonCode ?? 'failed'}`;
          if (ownerId === this.loop.localPlayerId && res.reason) {
            this.sound.play('error', 0.55);
            this.store.showToast(tDemolishError(res.reasonCode, res.reason));
          }
        }
        break;
      }
      case 'gift_resource': {
        const to = Number(p.to);
        const resource = Number(p.resource) as ResourceType;
        const amount = Number(p.amount);
        const res = executeAllyResourceGift(
          this.loop.economy,
          this.loop.diplomacy,
          ownerId,
          to,
          resource,
          amount,
        );
        const localId = this.loop.localPlayerId;
        if (res.ok) {
          const castle = this.loop.economy.buildings.find(
            (b) => b.ownerId === to && b.kind === BuildingType.Castle && b.hp > 0,
          );
          if (castle) {
            this.groundMarkers.push({ x: castle.x, y: castle.y, color: 0xf4c44e, age: 0, kind: 'heal' });
          }
          const name = tResourceName(resource);
          if (ownerId === localId) {
            this.sound.play('build', 0.5);
            this.store.showToast(i18n.t('m.couch.giftSent', { amount: res.transferred, resource: name, player: to }));
          } else if (to === localId) {
            this.sound.play('ping', 0.7);
            this.store.showToast(i18n.t('m.couch.giftReceived', { player: ownerId, amount: res.transferred, resource: name }));
          }
        } else if (ownerId === localId && res.failCode) {
          this.sound.play('error', 0.5);
          this.store.showToast(this.formatGiftFailToast(res.failCode, amount));
        }
        break;
      }
      case 'garrison_tower': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (!b || b.ownerId !== ownerId) break;
        const cap = garrisonCapacity(b.kind);
        if ((b.garrisonUnitIds?.length ?? 0) >= cap) break;
        const candidates = this.loop.unitManager
          .getAliveUnits()
          .filter((u) => u.ownerId === ownerId && u.canFight() && !u.isGarrisoned());
        candidates.sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
        const soldier = candidates[0];
        if (soldier && this.loop.economy.garrisonUnit(b.index, soldier.id)) {
          soldier.garrison(b.index);
          soldier.x = b.x;
          soldier.y = b.y;
          this.loop.clearAutoGarrisonPause(b.index);
          this.loop.territoryManager.updateTerritory();
          this.loop.refreshVisibility();
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('select', 0.5);
            this.store.showToast(i18n.t('m.toast.garrisoned'));
          }
        } else if (ownerId === this.loop.localPlayerId) {
          this.sound.play('error', 0.55);
          this.store.showToast(i18n.t('m.toast.noFreeSoldier'));
        }
        break;
      }
      case 'ungarrison_tower': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (!b || b.ownerId !== ownerId) break;
        const ids = b.garrisonUnitIds ?? [];
        const unitId = ids[ids.length - 1];
        if (unitId === undefined) break;
        if (this.loop.economy.ungarrisonUnit(b.index, unitId)) {
          const soldier = this.loop.unitManager.getUnit(unitId);
          if (soldier && soldier.isAlive()) {
            soldier.ungarrison();
            const drop = resolveDoorwayDropTile(this.loop.map, b.x, b.y);
            soldier.x = drop.x;
            soldier.y = drop.y;
            soldier.state = UnitState.Idle;
            if (b.kind === BuildingType.GuardTower || b.kind === BuildingType.Fortress) {
              soldier.garrisonCooldownTicks = 60;
              this.loop.pauseAutoGarrisonForBuilding(b.index, 75);
            }
          }
          this.loop.territoryManager.updateTerritory();
          this.loop.refreshVisibility();
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('select', 0.5);
            this.store.showToast(i18n.t('m.toast.ungarrisoned'));
          }
        }
        break;
      }
      case 'set_tower_garrison_target': {
        const bIdx = Number(p.buildingIndex);
        const desSw = Number(p.desiredSwordsmen);
        const desBw = Number(p.desiredBowmen);
        const ok = setTowerGarrisonTarget(
          this.loop.economy,
          this.loop.unitManager,
          this.loop.map,
          bIdx,
          ownerId,
          desSw,
          desBw,
        );
        if (ok && ownerId === this.loop.localPlayerId) {
          this.sound.play('click', 0.45);
        }
        break;
      }
      case 'send_tower_soldier_to_castle': {
        const res = sendTowerSoldierToCastle(
          this.loop.economy,
          this.loop.unitManager,
          this.loop.map,
          Number(p.buildingIndex),
          ownerId,
          Number(p.unitId),
        );
        if (res.ok) {
          if (res.territoryChanged) {
            this.loop.territoryManager.updateTerritory();
            this.loop.refreshVisibility();
          }
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('select', 0.45);
            this.store.showToast(i18n.t('m.toast.soldierSentToCastle'));
            this.syncStore();
          }
        } else if (ownerId === this.loop.localPlayerId) {
          this.sound.play('error', 0.5);
          if (res.reason === 'no_castle' || res.reason === 'castle_full') {
            this.store.showToast(i18n.t('m.toast.noCastleSpace'));
          }
        }
        break;
      }
      case 'call_castle_soldier_to_tower': {
        const res = callCastleSoldierToTower(
          this.loop.economy,
          this.loop.unitManager,
          this.loop.map,
          Number(p.buildingIndex),
          ownerId,
          Number(p.unitId),
        );
        if (res.ok) {
          if (res.territoryChanged) {
            this.loop.territoryManager.updateTerritory();
            this.loop.refreshVisibility();
          }
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('select', 0.45);
            this.store.showToast(i18n.t('m.toast.soldierCalledToTower'));
            this.syncStore();
          }
        } else if (ownerId === this.loop.localPlayerId) {
          this.sound.play('error', 0.5);
          if (res.reason === 'tower_full' || res.reason === 'role_full') {
            this.store.showToast(i18n.t('m.toast.towerRoleFull'));
          } else if (res.reason === 'no_castle') {
            this.store.showToast(i18n.t('m.toast.noCastleSpace'));
          }
        }
        break;
      }
      case 'promote_castle_soldier': {
        const castleIdx = Number(p.buildingIndex);
        const kind = p.kind === 'bowman' ? UnitKind.Bowman : UnitKind.Swordsman;
        const fromRank = Number(p.fromRank);
        const res = promoteCastleSoldier(
          this.loop.economy,
          this.loop.unitManager,
          castleIdx,
          ownerId,
          kind,
          fromRank,
        );
        if (res.ok && res.newRank !== undefined) {
          actionResult = `ok:rank${res.newRank + 1}`;
          if (ownerId === this.loop.localPlayerId) {
            const castle = this.loop.economy.getBuilding(castleIdx);
            if (castle) {
              this.groundMarkers.push({ x: castle.x, y: castle.y, color: 0xffd740, age: 0, kind: 'heal' });
            }
            this.sound.play('complete', 0.72);
            this.store.showToast(
              i18n.t('m.toast.soldierPromoted', { level: res.newRank + 1 }),
            );
          }
        } else {
          actionResult = 'rejected:promote_failed';
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('error', 0.55);
            this.store.showToast(i18n.t('m.toast.promoteFail'));
          }
        }
        break;
      }
      case 'launch_tower_assault': {
        const targetIdx = Number(p.buildingIndex);
        const count = Number(p.count);
        const res = launchTowerAssault(
          this.loop.economy,
          this.loop.unitManager,
          this.loop.map,
          this.loop.diplomacy,
          ownerId,
          targetIdx,
          count,
        );
        const target = this.loop.economy.getBuilding(targetIdx);
        if (res.ok) {
          actionResult = `ok:${res.dispatchedCount}`;
          if (target) {
            this.groundMarkers.push({ x: target.x, y: target.y, color: 0xff5a5a, age: 0, kind: 'attack' });
          }
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('war_horn', 0.72);
            this.store.showToast(
              i18n.t('m.toast.towerAssaultSent', {
                count: res.dispatchedCount,
                towers: res.sourceTowerCount,
              }),
            );
          }
        } else {
          actionResult = 'rejected:no_attackers';
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('error', 0.55);
            this.store.showToast(i18n.t('m.toast.noAttackersInRange'));
          }
        }
        break;
      }
      case 'send_geologist': {
        const tx = Number(p.x);
        const ty = Number(p.y);
        const res = dispatchGeologistToMountain(this.loop, ownerId, tx, ty);
        if (res.ok) {
          actionResult = 'ok';
          if (ownerId === this.loop.localPlayerId) {
            this.groundMarkers.push({
              x: res.targetX ?? tx,
              y: res.targetY ?? ty,
              color: 0xf4c44e,
              age: 0,
              kind: 'move',
            });
            this.sound.play('select', 0.55);
            this.store.showToast(i18n.t('m.toast.geologistDispatched'));
          }
        } else {
          actionResult = `rejected:${res.reason ?? 'failed'}`;
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('error', 0.55);
            const key =
              res.reason === 'no_castle'
                ? 'm.toast.geologistNoCastle'
                : res.reason === 'not_mountain'
                  ? 'm.toast.geologistNotMountain'
                  : res.reason === 'unreachable'
                    ? 'm.toast.geologistUnreachable'
                    : 'm.toast.specialistMissing';
            this.store.showToast(i18n.t(key));
          }
        }
        break;
      }
      case 'send_scout': {
        const tx = Number(p.x);
        const ty = Number(p.y);
        const res = dispatchScoutToBorderStone(this.loop, ownerId, tx, ty);
        if (res.ok) {
          actionResult = 'ok';
          if (ownerId === this.loop.localPlayerId) {
            this.groundMarkers.push({
              x: res.targetX ?? tx,
              y: res.targetY ?? ty,
              color: 0x58c4ff,
              age: 0,
              kind: 'move',
            });
            this.sound.play('select', 0.55);
            this.store.showToast(i18n.t('m.toast.scoutDispatched'));
          }
        } else {
          actionResult = `rejected:${res.reason ?? 'failed'}`;
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('error', 0.55);
            const key =
              res.reason === 'already_explored'
                ? 'm.toast.scoutAlreadyExplored'
                : res.reason === 'no_castle'
                  ? 'm.toast.geologistNoCastle'
                  : res.reason === 'unreachable'
                    ? 'm.toast.scoutUnreachable'
                    : 'm.toast.specialistMissing';
            this.store.showToast(i18n.t(key));
          }
        }
        break;
      }
      case 'recall_specialist': {
        const kind = p.kind === 'scout' ? UnitKind.Scout : UnitKind.Geologist;
        const unit = findHQSpecialist(this.loop.unitManager, ownerId, kind);
        if (unit) {
          recallSpecialistToCastle(this.loop, unit);
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('click', 0.45);
            this.store.showToast(i18n.t('m.toast.specialistRecalled'));
          }
        } else {
          actionResult = 'rejected:missing';
        }
        break;
      }
    }
    const enrichedPayload: Record<string, unknown> = { ...p };
    if (cmd.type === 'place_building' && typeof p.kind === 'number') {
      enrichedPayload.kindName = buildingName(p.kind);
    }
    if (typeof p.resource === 'number') {
      enrichedPayload.resourceName = resourceName(p.resource);
    }
    this.actionRecorder.record({
      tick: cmd.tick,
      gameTime: this.loop.state.gameTime,
      source: this.lockstep ? (ownerId === this.loop.localPlayerId ? 'local' : 'remote') : 'local',
      ownerId,
      type: cmd.type,
      payload: enrichedPayload,
      result: actionResult,
    });
    this.syncStore();
  }

  private executeRecruit(ownerId: SeatPlayerId, role: string, buildingIndex: number): void {
    const isMilitary = role === 'swordsman' || role === 'archer';

    if (isMilitary) {
      const target = this.loop.economy.getBuilding(buildingIndex);
      const validBarracks =
        target &&
        target.ownerId === ownerId &&
        target.kind === BuildingType.Barracks &&
        target.constructionProgress >= 1.0 &&
        target.hp > 0
          ? target
          : null;
      if (!validBarracks) {
        if (ownerId === this.loop.localPlayerId) {
          this.sound.play('error', 0.55);
          this.store.showToast(i18n.t('m.drawer.needBarracks'));
        }
        return;
      }

      const freeSettler = this.loop.unitManager
        .getAliveUnits()
        .find((u) => u.ownerId === ownerId && u.kind === UnitKind.Settler && u.assignedBuilding === null && !u.carrying);

      if (this.loop.economy.getResource(ResourceType.Weapons, ownerId) < 1) {
        if (ownerId === this.loop.localPlayerId) {
          this.sound.play('error', 0.55);
          this.store.showToast(i18n.t('m.toast.needWeapon'));
        }
        return;
      }
      if (!freeSettler) {
        if (ownerId === this.loop.localPlayerId) {
          this.sound.play('error', 0.55);
          this.store.showToast(i18n.t('m.toast.needSettlerResidences'));
        }
        return;
      }
      this.loop.economy.removeResource(ResourceType.Weapons, 1, ownerId);
      freeSettler.kind = role === 'archer' ? UnitKind.Bowman : UnitKind.Swordsman;
      freeSettler.x = validBarracks.x + 1;
      freeSettler.y = validBarracks.y + 1;
      freeSettler.hp = freeSettler.getMaxHp();
      const ownerCastle = this.loop.economy.buildings.find(
        (b) =>
          b.ownerId === ownerId &&
          b.kind === BuildingType.Castle &&
          b.constructionProgress >= 1.0 &&
          b.hp > 0,
      );
      if (ownerCastle) {
        freeSettler.stance = UnitStance.Defensive;
        freeSettler.homeBuildingIndex = ownerCastle.index;
        freeSettler.garrisonTargetBuildingIndex = ownerCastle.index;
        this.loop.unitManager.moveUnitTo(
          freeSettler.id,
          ownerCastle.x,
          ownerCastle.y,
          this.loop.map,
        );
      } else {
        freeSettler.stance = UnitStance.Aggressive;
        if (validBarracks.workCenterX !== undefined && validBarracks.workCenterY !== undefined) {
          this.loop.unitManager.moveUnitTo(
            freeSettler.id,
            validBarracks.workCenterX,
            validBarracks.workCenterY,
            this.loop.map,
          );
        }
      }
      if (ownerId === this.loop.localPlayerId) {
        this.sound.play('recruit', 0.65);
        this.store.showToast(
          i18n.t(role === 'archer' ? 'm.toast.archerRecruited' : 'm.toast.swordsmanRecruited'),
        );
      }
      return;
    }

    // Specialist conversion (Geologist)
    const spawnBuilding =
      this.loop.economy.getBuilding(buildingIndex) ??
      this.loop.economy.buildings.find((b) => b.ownerId === ownerId && b.kind === BuildingType.Castle && b.hp > 0);
    if (!spawnBuilding) return;

    const freeSettler = this.loop.unitManager
      .getAliveUnits()
      .find((u) => u.ownerId === ownerId && u.kind === UnitKind.Settler && u.assignedBuilding === null && !u.carrying);

    if (!freeSettler) {
      if (ownerId === this.loop.localPlayerId) {
        this.sound.play('error', 0.55);
        this.store.showToast(i18n.t('m.toast.needSettler'));
      }
      return;
    }
    if (role === 'geologist' && this.loop.economy.getResource(ResourceType.Tools, ownerId) >= 1) {
      this.loop.economy.removeResource(ResourceType.Tools, 1, ownerId);
    }
    freeSettler.kind = UnitKind.Geologist;
    if (ownerId === this.loop.localPlayerId) {
      this.sound.play('recruit', 0.65);
      this.store.showToast(i18n.t('m.toast.geologistReady'));
    }
  }

  // ── Touch Tap & Mode Handlers ──────────────────────────────────────

  private handleHoverTile(tx: number, ty: number): void {
    if (this.store.state.placingBuilding !== null || this.store.state.placingDecoration !== null) {
      this.hoverTile = { x: tx, y: ty };
    }
  }

  private isPlacementTileValid(tx: number, ty: number): boolean {
    const st = this.store.state;
    const localId = this.loop.localPlayerId;
    if (st.placingBuilding !== null) {
      return isBuildingCompatibleWithTile(
        st.placingBuilding,
        this.loop.map,
        this.loop.economy.buildings,
        tx,
        ty,
        localId,
        this.loop.economy.blockedLandmark,
      );
    }
    if (st.placingDecoration !== null) {
      const tile = this.loop.map.get(tx, ty);
      return Boolean(
        tile &&
          tile.territory === localId &&
          this.loop.map.isBuildable(tx, ty) &&
          this.loop.map.isPassable(tx, ty) &&
          !this.loop.decorations.getDecorations().some((d) => Math.hypot(d.x - tx, d.y - ty) < 2.0) &&
          hasDecorationBuildingClearance(tx, ty, this.loop.economy.buildings, this.loop.economy.blockedLandmark),
      );
    }
    return false;
  }

  private handleTapTile(tx: number, ty: number, worldPt?: { x: number; y: number }): void {
    const st = this.store.state;
    const localId = this.loop.localPlayerId;

    // 1. Map Ping mode
    if (st.pingMode) {
      const intent: PingIntent = st.pingIntent ?? 'look';
      const label = i18n.t(`m.ping.${intent}` as const);
      this.pings.push({ x: tx, y: ty, ownerId: localId, label, intent, age: 0 });
      this.mp?.client.sendMapPing(tx, ty, label, intent);
      this.store.update({ pingMode: false });
      this.sound.play(intent === 'attack' ? 'alert' : 'ping', 0.6);
      return;
    }

    // 2. Relocate Work-Area Flag
    if (st.settingWorkArea && this.selectedBuildingIndex !== null) {
      this.dispatchCommand({
        type: 'set_work_area',
        payload: { buildingIndex: this.selectedBuildingIndex, x: tx, y: ty },
      });
      this.store.update({ settingWorkArea: false });
      return;
    }

    // 3. Building or Decoration Placement (tap to position preview; tap same tile or Confirm button to build!)
    if (st.placingBuilding !== null || st.placingDecoration !== null) {
      const valid = this.isPlacementTileValid(tx, ty);
      if (this.previewTile && this.previewTile.x === tx && this.previewTile.y === ty && valid) {
        this.confirmPlacement();
      } else {
        this.previewTile = { x: tx, y: ty };
        this.store.update({ pendingPlacementTile: { x: tx, y: ty, valid } });
      }
      return;
    }

    const hit = this.hitTestWorldPoint(tx, ty, worldPt);

    // 4. Tap-to-send order only for player-commandable Geologists (soldiers move solely via garrisoning & S2 tower assaults)
    if (this.selectedUnitIds.size > 0) {
      const commandableIds: number[] = [];
      for (const id of this.selectedUnitIds) {
        const u = this.loop.unitManager.getUnit(id);
        if (
          u &&
          u.isAlive() &&
          u.ownerId === localId &&
          !u.isGarrisoned() &&
          isPlayerCommandableUnit(u)
        ) {
          commandableIds.push(u.id);
        }
      }

      if (commandableIds.length > 0 && hit?.kind !== 'building' && hit?.kind !== 'unit') {
        this.dispatchCommand({
          type: 'move_units',
          payload: { ids: commandableIds, x: tx, y: ty },
        });
        return;
      }
    }

    // 5. Select the exact visual object under the pointer
    if (hit?.kind === 'unit') {
      this.selectedBuildingIndex = null;
      this.selectedVeinCoord = null;
      this.selectedMountainCoord = null;
      this.selectedBorderStoneCoord = null;
      this.selectedUnitIds.clear();
      this.selectedUnitIds.add(hit.id);
      this.store.update({ activeTab: 'none' });
      this.sound.play('select', 0.45);
      this.syncStore();
      return;
    }

    if (hit?.kind === 'building') {
      this.selectedBuildingIndex = hit.index;
      this.selectedUnitIds.clear();
      this.selectedVeinCoord = null;
      this.selectedMountainCoord = null;
      this.selectedBorderStoneCoord = null;
      this.store.update({ activeTab: 'none' });
      this.sound.play('select', 0.45);
      this.syncStore();
      return;
    }

    if (hit?.kind === 'vein') {
      this.selectedBuildingIndex = null;
      this.selectedUnitIds.clear();
      this.selectedVeinCoord = { x: hit.x, y: hit.y };
      this.selectedMountainCoord = null;
      this.selectedBorderStoneCoord = null;
      this.store.update({ activeTab: 'none' });
      this.sound.play('select', 0.45);
      this.syncStore();
      return;
    }

    if (hit?.kind === 'border_stone' && hit.ownerId === localId) {
      this.selectedBuildingIndex = null;
      this.selectedUnitIds.clear();
      this.selectedVeinCoord = null;
      this.selectedMountainCoord = null;
      this.selectedBorderStoneCoord = { x: hit.x, y: hit.y, wx: hit.wx, wy: hit.wy };
      this.store.update({ activeTab: 'none' });
      this.sound.play('select', 0.45);
      this.syncStore();
      return;
    }

    if (hit?.kind === 'portal_gate' && this.loop.portalGate) {
      const g = this.loop.portalGate;
      this.sound.play('select', 0.45);
      if (g.captured || g.ownerId === localId) {
        this.store.showToast(i18n.t('m.campaign.gateCapturedToast'), 2800);
      } else if (g.ownerId !== 0) {
        this.store.showToast(i18n.t('m.campaign.gateEnemyToast'), 3200);
      } else {
        this.store.showToast(i18n.t('m.campaign.gateNeutralToast'), 3200);
      }
      return;
    }

    // Check explored mountain terrain click (opens Geologist dispatch panel)
    if (hit === null) {
      const tile = this.loop.map.get(tx, ty);
      const explored = this.loop.state.showFullMap || this.loop.map.isExplored(tx, ty);
      if (explored && tile && isMountainTerrain(tile.terrain)) {
        this.selectedBuildingIndex = null;
        this.selectedUnitIds.clear();
        this.selectedVeinCoord = null;
        this.selectedBorderStoneCoord = null;
        this.selectedMountainCoord = { x: tx, y: ty };
        this.store.update({ activeTab: 'none' });
        this.sound.play('select', 0.45);
        this.syncStore();
        return;
      }
    }

    // Clear selection on open ground tap
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.store.update({ activeTab: 'none' });
    this.syncStore();
  }

  private hitTestWorldPoint(
    tx: number,
    ty: number,
    worldPt?: { x: number; y: number },
  ): IsoHitTarget | null {
    const localId = this.loop.localPlayerId;
    const map = this.loop.map;
    const hf = getTerrainHeightfield(map);
    const showFull = this.loop.state.showFullMap;
    const pt =
      worldPt ?? tileToIso(tx, ty, hf.getElevationAt(tx, ty));

    const units: IsoHitUnit[] = [];
    for (const u of this.loop.unitManager.getAliveUnits()) {
      if (u.isGarrisoned() || u.isInsideBuilding) continue;
      if (
        !showFull &&
        !this.loop.diplomacy.areAllies(localId, u.ownerId) &&
        (map.get(Math.round(u.x), Math.round(u.y))?.visibility ?? 0) <= 0
      ) {
        continue;
      }
      const rp = this.renderer.getUnitRenderPos(u.id) ?? { x: u.x, y: u.y };
      const elev = hf.getElevationAt(rp.x, rp.y);
      const pos = tileToIso(rp.x, rp.y, elev);
      let unitZ = isoDepth(rp.x, rp.y, 19);
      if (
        u.assignedBuilding !== null &&
        (u.workPhase === 'exiting_door' ||
          u.workPhase === 'entering_door' ||
          u.workPhase === 'walking_to_door')
      ) {
        const ab = this.loop.economy.getBuilding(u.assignedBuilding);
        if (ab && Math.hypot(rp.x - ab.x, rp.y - ab.y) <= 1.45) {
          unitZ = Math.max(unitZ, isoDepth(ab.x, ab.y, 24));
        }
      }
      units.push({
        id: u.id,
        worldX: pos.x,
        worldY: pos.y,
        zIndex: unitZ,
        ownerId: u.ownerId,
        isHostile: this.loop.diplomacy.isHostile(localId, u.ownerId),
      });
    }

    const buildings: IsoHitBuilding[] = [];
    for (const b of this.loop.economy.buildings) {
      if (b.hp <= 0 || b.destructionTimer !== null) continue;
      const tile = map.get(b.x, b.y);
      const explored = showFull || map.isExplored(b.x, b.y);
      const visible = showFull || (tile?.visibility ?? 0) > 0;
      if (!explored || (!visible && !this.loop.diplomacy.areAllies(localId, b.ownerId))) {
        continue;
      }
      const pos = tileToIso(b.x, b.y, hf.getTileElevation(b.x, b.y));
      const seatNation = spriteNationKey(this.loop.seatNations[b.ownerId] ?? 'romans');
      const silhouette = getBuildingSilhouette(buildingSpriteKey(b.kind, seatNation));
      buildings.push({
        index: b.index,
        worldX: pos.x,
        worldY: pos.y,
        zIndex: isoDepth(b.x, b.y, 21),
        ownerId: b.ownerId,
        isHostile: this.loop.diplomacy.isHostile(localId, b.ownerId),
        silhouette,
        constructionProgress: b.constructionProgress,
      });
    }

    const veins: IsoHitVein[] = [];
    for (const v of this.loop.geologist.getAllVeins()) {
      if (!v.discovered) continue;
      if (!showFull && !map.isExplored(v.x, v.y)) continue;
      const pos = tileToIso(v.x, v.y, hf.getTileElevation(v.x, v.y));
      veins.push({
        x: v.x,
        y: v.y,
        worldX: pos.x,
        worldY: pos.y,
        zIndex: isoDepth(v.x, v.y, 12),
      });
    }

    const borderStones: IsoHitBorderStone[] = [];
    for (const st of getRoundedTerritoryBorders(map).stones) {
      if (st.ownerId !== localId) continue;
      const sx = Math.max(0, Math.min(map.width - 1, Math.round(st.wx)));
      const sy = Math.max(0, Math.min(map.height - 1, Math.round(st.wy)));
      if (!showFull && !map.isExplored(sx, sy)) continue;
      const pos = tileToIso(st.wx, st.wy, hf.getElevationAt(st.wx, st.wy));
      borderStones.push({
        x: sx,
        y: sy,
        wx: st.wx,
        wy: st.wy,
        ownerId: st.ownerId,
        worldX: pos.x + st.jitterX,
        worldY: pos.y + st.jitterY,
        zIndex: isoDepth(st.wx, st.wy, 4),
      });
    }

    let portalGate: IsoHitPortalGate | null = null;
    if (
      this.loop.portalGate &&
      (showFull || map.isExplored(this.loop.portalGate.x, this.loop.portalGate.y))
    ) {
      const g = this.loop.portalGate;
      const pos = tileToIso(g.x, g.y, hf.getTileElevation(g.x, g.y));
      portalGate = {
        x: g.x,
        y: g.y,
        worldX: pos.x,
        worldY: pos.y,
        zIndex: isoDepth(g.x, g.y, 21),
      };
    }

    return hitTestIsoWorld(pt, this.camera.zoom, { units, buildings, veins, borderStones, portalGate });
  }

  // ── Public UI Command API ──────────────────────────────────────────

  focusCastle(instant = false): void {
    const castle = this.loop.economy.buildings.find(
      (b) => b.ownerId === this.loop.localPlayerId && b.kind === BuildingType.Castle && b.hp > 0,
    );
    if (castle) {
      const elev = getTerrainHeightfield(this.loop.map).getTileElevation(castle.x, castle.y);
      this.camera.focusTile(castle.x, castle.y, elev, instant);
    } else {
      this.camera.focusTile(this.loop.map.width * 0.5, this.loop.map.height * 0.5, 0, instant);
    }
  }

  focusBarracks(): void {
    const localId = this.loop.localPlayerId;
    const barracksList = this.loop.economy.buildings.filter(
      (b) =>
        b.ownerId === localId &&
        b.kind === BuildingType.Barracks &&
        b.constructionProgress >= 1.0 &&
        b.hp > 0,
    );
    if (barracksList.length === 0) {
      this.sound.play('error', 0.55);
      this.store.showToast(i18n.t('m.drawer.needBarracks'));
      return;
    }
    const curIdx = barracksList.findIndex((b) => b.index === this.selectedBuildingIndex);
    const next = barracksList[(curIdx + 1) % barracksList.length];
    this.selectedUnitIds.clear();
    this.selectedBuildingIndex = next.index;
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.focusTile(next.x, next.y);
    this.store.update({ activeTab: 'none' });
    this.sound.play('select', 0.45);
    this.syncStore();
  }

  focusTower(): void {
    const localId = this.loop.localPlayerId;
    const towers = this.loop.economy.buildings.filter(
      (b) =>
        b.ownerId === localId &&
        isTowerBuilding(b.kind) &&
        b.constructionProgress >= 1.0 &&
        b.hp > 0,
    );
    if (towers.length === 0) {
      this.sound.play('error', 0.55);
      this.store.showToast(i18n.t('m.toast.noTower'));
      return;
    }
    const curIdx = towers.findIndex((b) => b.index === this.selectedBuildingIndex);
    const next = towers[(curIdx + 1) % towers.length];
    this.selectedUnitIds.clear();
    this.selectedBuildingIndex = next.index;
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.focusTile(next.x, next.y);
    this.store.update({ activeTab: 'none' });
    this.sound.play('select', 0.45);
    this.syncStore();
  }

  focusTile(x: number, y: number): void {
    const elev = getTerrainHeightfield(this.loop.map).getElevationAt(x, y);
    this.camera.focusTile(x, y, elev, false);
  }

  setZoom(z: number): void {
    this.camera.setZoomCentered(z);
    this.store.update({ zoom: this.camera.zoom });
  }

  startPlaceBuilding(kind: BuildingType): void {
    if (!isBuildingUnlockedInCampaign(kind, this.loop.campaignState)) {
      const stage = getBuildingUnlockStage(kind, this.loop.campaignState!.missionId);
      this.sound.play('error', 0.55);
      this.store.showToast(i18n.t('m.campaign.lockedToast', { stage }));
      return;
    }
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.previewTile = null;
    this.hoverTile = null;
    this.store.update({
      activeTab: 'none',
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      placingBuilding: kind,
      placingDecoration: null,
      settingWorkArea: false,
      pingMode: false,
      pendingPlacementTile: null,
    });
  }

  startPlaceDecoration(tier: DecorationTier): void {
    if (!areDecorationsUnlockedInCampaign(this.loop.campaignState)) {
      this.sound.play('error', 0.55);
      this.store.showToast(i18n.t('m.campaign.lockedToast', { stage: 5 }));
      return;
    }
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.previewTile = null;
    this.hoverTile = null;
    this.store.update({
      activeTab: 'none',
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      placingBuilding: null,
      placingDecoration: tier,
      settingWorkArea: false,
      pingMode: false,
      pendingPlacementTile: null,
    });
  }

  confirmPlacement(): void {
    const st = this.store.state;
    const targetTile = this.previewTile ?? this.hoverTile;
    if (st.placingBuilding !== null && targetTile) {
      this.dispatchCommand({
        type: 'place_building',
        payload: { kind: st.placingBuilding, x: targetTile.x, y: targetTile.y },
      });
      this.cancelModes();
      return;
    }
    if (st.placingDecoration !== null && targetTile) {
      this.dispatchCommand({
        type: 'place_decoration',
        payload: { tier: st.placingDecoration, x: targetTile.x, y: targetTile.y },
      });
      this.cancelModes();
    }
  }

  cancelModes(): void {
    this.previewTile = null;
    this.hoverTile = null;
    this.store.update({
      placingBuilding: null,
      placingDecoration: null,
      settingWorkArea: false,
      pingMode: false,
      pendingPlacementTile: null,
    });
  }

  clearSelection(): void {
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.store.update({
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      settingWorkArea: false,
    });
  }

  toggleSelectedBuildingPause(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'toggle_pause_building', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  toggleSelectedStorageResource(resource: ResourceType): void {
    if (this.selectedBuildingIndex === null) return;
    const b = this.loop.economy.getBuilding(this.selectedBuildingIndex);
    if (!b || b.ownerId !== this.loop.localPlayerId || !this.loop.economy.isStorageBuilding(b.kind)) return;
    const nextAllowed = !this.loop.economy.isStorageResourceAllowed(b.index, resource);
    this.dispatchCommand({
      type: 'set_storage_filter',
      payload: { buildingIndex: b.index, resource, allowed: nextAllowed },
    });
    this.sound.play('click', 0.45);
  }

  setSelectedStorageAllAllowed(allowed: boolean): void {
    if (this.selectedBuildingIndex === null) return;
    const b = this.loop.economy.getBuilding(this.selectedBuildingIndex);
    if (!b || b.ownerId !== this.loop.localPlayerId || !this.loop.economy.isStorageBuilding(b.kind)) return;
    this.dispatchCommand({
      type: 'set_storage_filter',
      payload: { buildingIndex: b.index, all: allowed },
    });
    this.sound.play('click', 0.45);
  }

  startSetWorkArea(): void {
    if (this.selectedBuildingIndex === null) return;
    const b = this.loop.economy.getBuilding(this.selectedBuildingIndex);
    if (!b || b.ownerId !== this.loop.localPlayerId || !hasOutdoorWorkArea(b.kind)) return;
    this.store.update({ settingWorkArea: true });
    this.store.showToast(i18n.t('m.toast.tapWorkFlag'));
  }

  recruitUnit(role: 'swordsman' | 'archer' | 'geologist', buildingIndex?: number): void {
    this.dispatchCommand({
      type: 'recruit_unit',
      payload: { role, buildingIndex: buildingIndex ?? this.selectedBuildingIndex ?? -1 },
    });
  }

  sendGeologistToTile(x: number, y: number): void {
    this.dispatchCommand({
      type: 'send_geologist',
      payload: { x, y },
    });
    this.selectedMountainCoord = null;
    this.syncStore();
  }

  sendGeologistToSelectedMountain(): void {
    if (!this.selectedMountainCoord) return;
    this.sendGeologistToTile(this.selectedMountainCoord.x, this.selectedMountainCoord.y);
  }

  sendScoutToSelectedBorderStone(): void {
    if (!this.selectedBorderStoneCoord) return;
    this.dispatchCommand({
      type: 'send_scout',
      payload: {
        x: this.selectedBorderStoneCoord.x,
        y: this.selectedBorderStoneCoord.y,
      },
    });
    this.selectedBorderStoneCoord = null;
    this.syncStore();
  }

  recallHQSpecialist(kind: 'geologist' | 'scout'): void {
    this.dispatchCommand({
      type: 'recall_specialist',
      payload: { kind },
    });
  }

  garrisonSelectedTower(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'garrison_tower', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  ungarrisonSelectedTower(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'ungarrison_tower', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  setTowerGarrisonTarget(desiredSwordsmen: number, desiredBowmen: number): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({
      type: 'set_tower_garrison_target',
      payload: {
        buildingIndex: this.selectedBuildingIndex,
        desiredSwordsmen,
        desiredBowmen,
      },
    });
  }

  sendTowerSoldierToCastle(unitId: number): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({
      type: 'send_tower_soldier_to_castle',
      payload: {
        buildingIndex: this.selectedBuildingIndex,
        unitId,
      },
    });
  }

  callCastleSoldierToTower(unitId: number): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({
      type: 'call_castle_soldier_to_tower',
      payload: {
        buildingIndex: this.selectedBuildingIndex,
        unitId,
      },
    });
  }

  promoteCastleSoldier(kind: 'swordsman' | 'bowman', fromRank: number): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({
      type: 'promote_castle_soldier',
      payload: {
        buildingIndex: this.selectedBuildingIndex,
        kind,
        fromRank,
      },
    });
  }

  demolishSelectedBuilding(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'demolish_building', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  private formatGiftFailToast(failCode: string, amount: number): string {
    switch (failCode) {
      case 'not_ally':
        return i18n.t('m.couch.giftFailNotAlly');
      case 'no_stock':
        return i18n.t('m.couch.giftFailNoStock', { amount });
      case 'storage_full':
        return i18n.t('m.couch.giftFailFull');
      default:
        return i18n.t('m.couch.giftFailInvalid');
    }
  }

  /** Send a tax-free resource bundle to an allied couch teammate (lockstep-deterministic). */
  giftResourceToAlly(toPlayerId: number, resource: ResourceType, amount: number): void {
    const localId = this.loop.localPlayerId;
    if (!this.loop.diplomacy.areAllies(localId, toPlayerId) || toPlayerId === localId) {
      this.sound.play('error', 0.5);
      this.store.showToast(i18n.t('m.couch.giftFailNotAlly'));
      return;
    }
    if (this.loop.economy.getResource(resource, localId) < amount) {
      this.sound.play('error', 0.5);
      this.store.showToast(i18n.t('m.couch.giftFailNoStock', { amount }));
      return;
    }
    this.dispatchCommand({ type: 'gift_resource', payload: { to: toPlayerId, resource, amount } });
  }

  selectUnitGroup(_group: 'geologists'): void {
    const localId = this.loop.localPlayerId;
    const matched = this.loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === localId && !u.isGarrisoned() && u.kind === UnitKind.Geologist);
    this.selectedBuildingIndex = null;
    this.selectedVeinCoord = null;
    this.selectedMountainCoord = null;
    this.selectedBorderStoneCoord = null;
    this.selectedUnitIds = new Set(matched.map((u) => u.id));
    if (matched.length > 0) {
      this.focusTile(matched[0].x, matched[0].y);
      this.store.update({ activeTab: 'none' });
      this.store.showToast(i18n.t('m.toast.selectedUnits', { count: matched.length }));
    } else {
      this.store.showToast(i18n.t('m.toast.noUnitsOfType'));
    }
    this.syncStore();
  }

  attackSelectedBuilding(attackerCount?: number): void {
    if (this.selectedBuildingIndex === null) return;
    const localId = this.loop.localPlayerId;
    const b = this.loop.economy.getBuilding(this.selectedBuildingIndex);
    if (
      !b ||
      b.hp <= 0 ||
      b.destructionTimer !== null ||
      !this.loop.diplomacy.isHostile(localId, b.ownerId) ||
      !isMilitaryGarrisonBuilding(b.kind)
    ) {
      return;
    }

    const plan = planTowerAssault(
      this.loop.economy,
      this.loop.unitManager,
      this.loop.diplomacy,
      localId,
      b.index,
    );
    if (plan.maxAttackers <= 0) {
      this.sound.play('error', 0.55);
      this.store.showToast(i18n.t('m.toast.noAttackersInRange'));
      return;
    }

    const count = Math.max(
      1,
      Math.min(plan.maxAttackers, Math.floor(attackerCount ?? plan.maxAttackers)),
    );
    this.dispatchCommand({
      type: 'launch_tower_assault',
      payload: { buildingIndex: b.index, count },
    });
  }

  issueUnitAction(action: 'stop'): void {
    if (this.selectedUnitIds.size === 0 || action !== 'stop') return;
    this.dispatchCommand({ type: 'stop_units', payload: { ids: Array.from(this.selectedUnitIds) } });
  }

  saveGame(slot = 0): void {
    const nat = this.loop.seatNations[this.loop.localPlayerId] ?? 'romans';
    const ok = this.loop.save(slot, nat);
    this.actionRecorder.record({
      tick: this.loop.state.ticks,
      gameTime: this.loop.state.gameTime,
      source: 'ui',
      ownerId: this.loop.localPlayerId,
      type: 'session_save',
      payload: { slot, ok },
      result: ok ? 'ok' : 'failed',
    });
    this.store.update({ hasSave: SaveManager.hasSave() });
    this.store.showToast(i18n.t(ok ? 'm.toast.saved' : 'm.toast.saveFailed'));
  }

  recordUiAction(type: string, payload?: Record<string, unknown>): void {
    this.actionRecorder.record({
      tick: this.loop.state.ticks,
      gameTime: this.loop.state.gameTime,
      source: 'ui',
      ownerId: this.loop.localPlayerId,
      type,
      payload,
      result: 'ok',
    });
  }

  getDebugDumpBundle(): {
    dump: GameDebugDump;
    json: string;
    filename: string;
    issueUrl: string;
  } {
    const centerTile = this.camera.screenToTile(this.camera.viewportW * 0.5, this.camera.viewportH * 0.5);
    const mode: 'campaign' | 'couch_mp' | 'solo' = this.loop.campaignState
      ? 'campaign'
      : this.mp
        ? 'couch_mp'
        : 'solo';
    const dump = buildDebugDump({
      loop: this.loop,
      actionRecorder: this.actionRecorder,
      recentLogs: logger.getRecentLogs(200),
      assetVersion: ASSET_VERSION,
      locale: i18n.getLocale(),
      mode,
      seats: this.matchConfig.seats,
      mapSeed: this.matchConfig.seed ?? null,
      loadedFromSave: this.loadedFromSave,
      outcome: this.lastOutcome,
      camera: {
        x: Math.round(this.camera.x * 100) / 100,
        y: Math.round(this.camera.y * 100) / 100,
        zoom: Math.round(this.camera.zoom * 100) / 100,
        centerTile: { x: Math.round(centerTile.x * 100) / 100, y: Math.round(centerTile.y * 100) / 100 },
      },
      viewport:
        typeof window !== 'undefined'
          ? {
              width: window.innerWidth,
              height: window.innerHeight,
              dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
              isFullscreen: this.store.state.isFullscreen,
              isStandalonePwa: this.store.state.isStandalonePwa,
            }
          : null,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    });
    const filename = formatDebugDumpFilename(dump);
    const json = serializeDebugDump(dump);
    const issueUrl = buildGitHubIssueUrl(dump, filename, i18n.getLocale());
    return { dump, json, filename, issueUrl };
  }

  private triggerJsonDownload(filename: string, json: string): void {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return;
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  downloadDebugDump(): { filename: string; actionCount: number } {
    const { dump, json, filename } = this.getDebugDumpBundle();
    this.triggerJsonDownload(filename, json);
    this.sound.play('click', 0.55);
    this.store.showToast(
      i18n.t('m.toast.debugDumpDownloaded', { count: dump.actionLog.totalRecorded }),
    );
    return { filename, actionCount: dump.actionLog.totalRecorded };
  }

  openGitHubBugReport(): { filename: string; issueUrl: string; actionCount: number } {
    const { dump, json, filename, issueUrl } = this.getDebugDumpBundle();
    this.triggerJsonDownload(filename, json);
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(issueUrl, '_blank', 'noopener,noreferrer');
    }
    this.sound.play('click', 0.55);
    this.store.showToast(i18n.t('m.toast.debugIssueOpened', { filename }), 4800);
    return { filename, issueUrl, actionCount: dump.actionLog.totalRecorded };
  }

  getMinimapData() {
    const map = this.loop.map;
    const tiles: Array<{ terrain: Terrain; territory: number; explored: boolean; visible: boolean; hasTree: boolean }> = [];
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const t = map.get(x, y);
        const tree = map.worldResources.getTreeAt(map, x, y);
        tiles.push({
          terrain: t?.terrain ?? Terrain.Grass,
          territory: t?.territory ?? 0,
          explored: this.loop.state.showFullMap || map.isExplored(x, y),
          visible: this.loop.state.showFullMap || (t?.visibility ?? 0) > 0,
          hasTree: tree !== null && tree.stage !== 'stump',
        });
      }
    }
    const localId = this.loop.localPlayerId;
    const buildings = this.loop.economy.buildings
      .filter((b) => b.hp > 0 && (this.loop.state.showFullMap || map.isExplored(b.x, b.y)))
      .map((b) => ({ x: b.x, y: b.y, ownerId: b.ownerId, isCastle: b.kind === BuildingType.Castle }));
    const units = this.loop.unitManager
      .getAliveUnits()
      .filter(
        (u) =>
          !u.isGarrisoned() &&
          (this.loop.diplomacy.areAllies(localId, u.ownerId) ||
            (map.get(Math.round(u.x), Math.round(u.y))?.visibility ?? 0) > 0),
      )
      .map((u) => ({ x: u.x, y: u.y, ownerId: u.ownerId }));
    const centerTile = this.camera.screenToTile(this.camera.viewportW * 0.5, this.camera.viewportH * 0.5);
    const portalGate = this.loop.portalGate ? { ...this.loop.portalGate } : null;
    const pings = this.pings.map((p) => ({
      x: p.x,
      y: p.y,
      color: PING_INTENT_META[p.intent ?? 'look'].colorHex,
      age: p.age,
    }));
    return {
      width: map.width,
      height: map.height,
      tiles,
      buildings,
      units,
      pings,
      portalGate,
      cameraTile: centerTile,
    };
  }

  // ── Reactive Store Snapshot ────────────────────────────────────────

  syncStore(): void {
    const localId = this.loop.localPlayerId as SeatPlayerId;
    const allAlive = this.loop.unitManager.getAliveUnits();
    const alive = allAlive.filter((u) => u.ownerId === localId);
    const swordsmen = alive.filter((u) => u.kind === UnitKind.Swordsman || u.kind === UnitKind.SquadLeader).length;
    const archers = alive.filter((u) => u.kind === UnitKind.Bowman).length;
    const geologists = alive.filter((u) => u.kind === UnitKind.Geologist).length;

    let selectedBuilding: SelectedBuildingSnapshot | null = null;
    if (this.selectedBuildingIndex !== null) {
      const b = this.loop.economy.getBuilding(this.selectedBuildingIndex);
      if (b && b.hp > 0) {
        const outputPileCount = this.loop.economy.logistics
          .getItems()
          .filter((it) => !it.isReserved && Math.hypot(it.x - b.x, it.y - b.y) <= 2.5).length;
        const status = evaluateBuildingStatus(
          b,
          outputPileCount,
          8,
          this.loop.economy.getResource(ResourceType.Tools, localId),
        );
        const secondsPerTick =
          GameLoop.BASE_TICK_INTERVAL / Math.max(0.25, this.loop.state.gameSpeed);
        const production =
          b.ownerId === localId
            ? computeBuildingProductionInfo(
                b,
                this.loop.economy,
                this.loop.map,
                allAlive,
                status,
                secondsPerTick,
                this.loop.state.isPaused,
                this.loop.seatNations[b.ownerId] ?? 'romans',
              )
            : null;
        const effectiveStatus = production ? production.status : status;
        const vein = this.loop.geologist.getNearestVeinForMine(b.kind, b.x, b.y);
        const constructionMaterials =
          b.constructionProgress < 1.0
            ? this.loop.economy.getBuildingCost(b.kind).map((c) => ({
                resource: c.resource,
                delivered: Math.min(c.amount, b.inputBuffer[c.resource as number] ?? 0),
                required: c.amount,
              }))
            : [];
        const isStorage = this.loop.economy.isStorageBuilding(b.kind);
        const gb = getBuildingGarrisonBreakdown(b, this.loop.unitManager);
        const rosterMap = new Map<string, GarrisonRosterEntry>();
        for (const sw of gb.swordsmen) {
          const k = `swordsman:${sw.rank}`;
          const prev = rosterMap.get(k);
          if (prev) prev.count++;
          else rosterMap.set(k, { kind: 'swordsman', rank: sw.rank, count: 1 });
        }
        for (const bw of gb.bowmen) {
          const k = `bowman:${bw.rank}`;
          const prev = rosterMap.get(k);
          if (prev) prev.count++;
          else rosterMap.set(k, { kind: 'bowman', rank: bw.rank, count: 1 });
        }
        const garrisonRoster = Array.from(rosterMap.values()).sort((a, c) =>
          a.kind === c.kind ? c.rank - a.rank : a.kind === 'swordsman' ? -1 : 1,
        );
        const isHostileB = this.loop.diplomacy.isHostile(localId, b.ownerId);
        const castlePromotionGroups: CastlePromotionGroup[] = [];
        if (b.ownerId === localId && b.kind === BuildingType.Castle && b.constructionProgress >= 1.0) {
          const goldStock = this.loop.economy.getResource(ResourceType.Gold, localId);
          const beerStock = this.loop.economy.getResource(ResourceType.Beer, localId);
          for (const entry of garrisonRoster) {
            const cost = getNextRankPromotionCost(entry.rank);
            castlePromotionGroups.push({
              kind: entry.kind,
              rank: entry.rank,
              count: entry.count,
              nextRank: entry.rank < MAX_SOLDIER_RANK ? entry.rank + 1 : null,
              goldCost: cost?.gold ?? 0,
              beerCost: cost?.beer ?? 0,
              canAfford: Boolean(cost && goldStock >= cost.gold && beerStock >= cost.beer),
            });
          }
        }
        const rawPlan =
          isHostileB && isMilitaryGarrisonBuilding(b.kind)
            ? planTowerAssault(this.loop.economy, this.loop.unitManager, this.loop.diplomacy, localId, b.index)
            : null;
        const transferLists =
          b.ownerId === localId && b.constructionProgress >= 1.0 && isTowerBuilding(b.kind)
            ? getTowerSoldierTransferLists(b, this.loop.economy, this.loop.unitManager)
            : { towerSoldiers: [], castleReserveSoldiers: [], hasCastleSpace: false };
        selectedBuilding = {
          index: b.index,
          kind: b.kind,
          ownerId: b.ownerId,
          isHostile: isHostileB,
          x: b.x,
          y: b.y,
          hp: Math.round(b.hp),
          maxHp: Math.round(b.maxHp),
          constructionProgress: b.constructionProgress,
          constructionMaterials,
          isActive: b.isActive,
          isPaused: b.constructionProgress < 1.0 ? Boolean(b.constructionPaused) : !b.isActive,
          settlers: b.assignedSettlers.length,
          maxSettlers: b.maxSettlers,
          garrisonCount: b.garrisonUnitIds?.length ?? 0,
          garrisonCap: garrisonCapacity(b.kind),
          garrisonSwordsmen: gb.swordsmen.length,
          garrisonBowmen: gb.bowmen.length,
          maxSwordsmen: gb.limits.maxSwordsmen,
          maxBowmen: gb.limits.maxBowmen,
          desiredSwordsmen: gb.desiredSwordsmen,
          desiredBowmen: gb.desiredBowmen,
          enRouteSwordsmen: gb.enRouteSwordsmen,
          enRouteBowmen: gb.enRouteBowmen,
          garrisonRoster,
          towerSoldiers: transferLists.towerSoldiers,
          castleReserveSoldiers: transferLists.castleReserveSoldiers,
          hasCastleSpace: transferLists.hasCastleSpace,
          castlePromotionGroups,
          assaultPlan: rawPlan
            ? { sourceTowerCount: rawPlan.sourceTowerCount, maxAttackers: rawPlan.maxAttackers }
            : null,
          workArea:
            hasOutdoorWorkArea(b.kind) && b.workCenterX !== undefined && b.workCenterY !== undefined
              ? { x: b.workCenterX, y: b.workCenterY }
              : null,
          status: effectiveStatus,
          statusLabel: tBuildingStatus(effectiveStatus),
          veinRemaining: vein ? vein.remaining : null,
          veinMax: vein ? vein.maxAmount : null,
          production,
          storageInventory:
            isStorage && b.ownerId === localId && b.constructionProgress >= 1.0
              ? this.loop.economy.getStorageInventory(b.index)
              : null,
          storageCapacityBonus: isStorage ? Economy.STORAGE_PER_YARD : 0,
        };
      } else {
        this.selectedBuildingIndex = null;
      }
    }

    let selectedUnits: SelectedUnitsSnapshot | null = null;
    if (this.selectedUnitIds.size > 0) {
      const sel = allAlive.filter(
        (u) =>
          this.selectedUnitIds.has(u.id) &&
          !u.isGarrisoned() &&
          (this.loop.diplomacy.areAllies(localId, u.ownerId) ||
            this.loop.state.showFullMap ||
            (this.loop.map.get(Math.round(u.x), Math.round(u.y))?.visibility ?? 0) > 0),
      );
      if (sel.length > 0) {
        const hasCommandable = sel.some(
          (u) => u.ownerId === localId && isPlayerCommandableUnit(u),
        );
        selectedUnits = {
          count: sel.length,
          ids: sel.map((u) => u.id),
          swordsmen: sel.filter((u) => u.kind === UnitKind.Swordsman || u.kind === UnitKind.SquadLeader).length,
          archers: sel.filter((u) => u.kind === UnitKind.Bowman).length,
          geologists: sel.filter((u) => u.kind === UnitKind.Geologist).length,
          civilians: sel.filter((u) => !u.canFight() && u.kind !== UnitKind.Geologist).length,
          hasCommandable,
          primary:
            sel.length === 1
              ? inspectUnit(
                  sel[0],
                  this.loop.economy,
                  this.loop.diplomacy.isHostile(localId, sel[0].ownerId),
                )
              : null,
        };
      } else {
        this.selectedUnitIds.clear();
      }
    }

    let selectedVein: SelectedVeinSnapshot | null = null;
    if (this.selectedVeinCoord !== null) {
      const v = this.loop.geologist.getDiscoveredVeinAt(
        this.selectedVeinCoord.x,
        this.selectedVeinCoord.y,
      );
      if (v) {
        const tile = this.loop.map.get(v.x, v.y);
        selectedVein = {
          x: v.x,
          y: v.y,
          resource: v.resource,
          richness: v.richness,
          remaining: v.remaining,
          maxAmount: v.maxAmount,
          ownedByLocal: tile?.territory === localId,
        };
      } else {
        this.selectedVeinCoord = null;
      }
    }

    const geologistStatus = getHQSpecialistStatus(this.loop.unitManager, localId, UnitKind.Geologist);
    const scoutStatus = getHQSpecialistStatus(this.loop.unitManager, localId, UnitKind.Scout);

    let selectedMountain: SelectedMountainSnapshot | null = null;
    if (this.selectedMountainCoord !== null) {
      const mt = this.loop.map.get(this.selectedMountainCoord.x, this.selectedMountainCoord.y);
      if (mt && isMountainTerrain(mt.terrain)) {
        selectedMountain = {
          x: this.selectedMountainCoord.x,
          y: this.selectedMountainCoord.y,
          geologistStatus,
        };
      } else {
        this.selectedMountainCoord = null;
      }
    }

    let selectedBorderStone: SelectedBorderStoneSnapshot | null = null;
    if (this.selectedBorderStoneCoord !== null) {
      const bs = this.selectedBorderStoneCoord;
      selectedBorderStone = {
        x: bs.x,
        y: bs.y,
        wx: bs.wx,
        wy: bs.wy,
        radius: SCOUT_EXPLORE_RADIUS,
        unexploredCount: countUnexploredInRadius(this.loop.map, bs.x, bs.y, SCOUT_EXPLORE_RADIUS),
        scoutStatus,
      };
    }

    for (const b of this.loop.economy.buildings) {
      if (b.hp > 0 && b.constructionProgress >= 1.0 && !this.knownCompletedBuildings.has(b.index)) {
        this.knownCompletedBuildings.add(b.index);
        if (b.ownerId === localId) {
          this.sound.play('complete', 0.68);
        }
      }
    }

    const campaignProg = evaluateCampaignProgress(this.loop);
    if (campaignProg?.stageAdvanced) {
      this.sound.play('complete', 0.78);
      const names = campaignProg.newlyUnlocked.map((k) => tBuildingName(k));
      if (campaignProg.unlockedDecorNow) {
        names.push(i18n.t('m.build.tab.decor'));
      }
      if (names.length > 0) {
        this.store.showToast(
          i18n.t('m.campaign.unlockedToast', { items: names.join(', ') }),
          3800,
        );
      }
    }

    const outcome = this.loop.campaignState
      ? evaluateCampaignOutcome(this.loop, localId)
      : evaluateCouchMatchOutcome(this.loop, localId);
    let completedCampaigns = this.store.state.completedCampaigns;
    if (outcome !== this.lastOutcome) {
      this.lastOutcome = outcome;
      if (outcome === 'victory' || outcome === 'defeat') {
        this.sound.setCombatActive(false);
        this.sound.play(outcome, 0.85);
        if (outcome === 'victory' && this.loop.campaignState) {
          completedCampaigns = markCampaignCompleted(this.loop.campaignState.missionId);
        }
      }
    }
    const nation: CouchNation = this.loop.seatNations[localId] ?? 'romans';
    const curLatestPing = this.store.state.latestPing;
    const latestPing =
      curLatestPing && Date.now() <= curLatestPing.expiresAt ? curLatestPing : null;
    const seatRoster =
      this.seatIds.length > 0 ? this.seatIds : [localId];

    this.store.update({
      localPlayerId: localId,
      nation,
      isPaused: this.loop.state.isPaused,
      gameSpeed: this.loop.state.gameSpeed,
      gameTime: this.loop.state.gameTime,
      zoom: this.camera.zoom,
      outcome,
      latestPing,
      musicTrackLabel: this.sound.getCurrentTrackLabel(),
      resources: this.loop.economy.getResourceCounts(localId),
      selectedBuilding,
      selectedUnits,
      selectedVein,
      selectedMountain,
      selectedBorderStone,
      army: (() => {
        const localCastles = new Set(
          this.loop.economy.buildings
            .filter((b) => b.ownerId === localId && b.kind === BuildingType.Castle && b.hp > 0)
            .map((b) => b.index),
        );
        const localTowers = this.loop.economy.buildings.filter(
          (b) =>
            b.ownerId === localId &&
            isTowerBuilding(b.kind) &&
            b.constructionProgress >= 1.0 &&
            b.hp > 0,
        );
        const localTowerSet = new Set(localTowers.map((b) => b.index));
        const soldiers = alive.filter(
          (u) =>
            u.kind === UnitKind.Swordsman ||
            u.kind === UnitKind.Bowman ||
            u.kind === UnitKind.SquadLeader,
        );
        let inCastle = 0;
        let inTowers = 0;
        let highestRank = 0;
        for (const s of soldiers) {
          if (s.rank > highestRank) highestRank = s.rank;
          if (s.isGarrisoned() && s.garrisonBuildingIndex !== null) {
            if (localCastles.has(s.garrisonBuildingIndex)) inCastle++;
            else if (localTowerSet.has(s.garrisonBuildingIndex)) inTowers++;
          }
        }
        return {
          totalSoldiers: swordsmen + archers,
          swordsmen,
          archers,
          inCastle,
          inTowers,
          highestRank,
          towerCount: localTowers.length,
          geologists,
          geologistStatus,
          scoutStatus,
          freeSettlers: this.loop.getFreeSettlerCount(localId),
          housingUsed: alive.length,
          housingCap: this.loop.getHousingCap(localId),
          combatStrength: Math.round(100 + this.loop.economy.combatStrength),
          barracksCount: this.loop.economy.buildings.filter(
            (b) =>
              b.ownerId === localId &&
              b.kind === BuildingType.Barracks &&
              b.constructionProgress >= 1.0 &&
              b.hp > 0,
          ).length,
        };
      })(),
      alerts: this.loop.alertInbox.getAlerts().slice(0, 6),
      matchStats: outcome !== 'playing' ? this.loop.matchStats.serialize() : null,
      allyIds: seatRoster.filter((pid) => pid !== localId && this.loop.diplomacy.areAllies(localId, pid)),
      matchStandings:
        outcome !== 'playing'
          ? buildMatchStandings(this.loop, seatRoster, this.humanIds, outcome)
          : null,
      campaign: campaignProg?.snapshot ?? null,
      completedCampaigns,
    });
  }

  private emitAmbientWorldFoley(camX: number, camY: number, camRadius: number): void {
    const alive = this.loop.unitManager.getAliveUnits();

    // Closest active construction site with working settlers -> hammer_build
    let bestSite: { x: number; y: number; dist: number } | null = null;
    // Closest active completed workshop -> specific workshop Foley
    let bestWorkshop: { id: FoleySoundId; x: number; y: number; dist: number } | null = null;

    for (const b of this.loop.economy.buildings) {
      if (b.hp <= 0) continue;
      const dist = Math.hypot(b.x - camX, b.y - camY);
      if (dist > camRadius * 1.4) continue;

      if (b.constructionProgress < 1.0) {
        const hasBuilder = alive.some(
          (u) => u.state === UnitState.Working && (u.assignedBuilding === b.index || Math.hypot(u.x - b.x, u.y - b.y) <= 2.5),
        );
        if (hasBuilder && (!bestSite || dist < bestSite.dist)) {
          bestSite = { x: b.x, y: b.y, dist };
        }
        continue;
      }

      if (!b.isActive || b.assignedSettlers.length === 0) continue;
      let fid: FoleySoundId | null = null;
      if (b.kind === BuildingType.Sawmill) fid = 'saw_stroke';
      else if (
        b.kind === BuildingType.IronSmelter ||
        b.kind === BuildingType.GoldSmelter ||
        b.kind === BuildingType.Smelter ||
        b.kind === BuildingType.Bakery
      ) {
        fid = 'furnace_crackle';
      } else if (
        b.kind === BuildingType.Weaponsmith ||
        b.kind === BuildingType.WeaponFoundry ||
        b.kind === BuildingType.Toolsmith
      ) {
        fid = 'anvil_clang';
      } else if (b.kind === BuildingType.Mill) fid = 'mill_turn';
      else if (b.kind === BuildingType.Waterworks || b.kind === BuildingType.Fisherman) fid = 'water_splash';
      else if (
        b.kind === BuildingType.Mine ||
        b.kind === BuildingType.CoalMine ||
        b.kind === BuildingType.IronOreMine ||
        b.kind === BuildingType.GoldMine ||
        b.kind === BuildingType.SulfurMine
      ) {
        fid = 'pickaxe_clink';
      }

      if (fid && (!bestWorkshop || dist < bestWorkshop.dist)) {
        bestWorkshop = { id: fid, x: b.x, y: b.y, dist };
      }
    }

    if (bestSite) {
      this.sound.playSpatial('hammer_build', bestSite.x, bestSite.y, camX, camY, camRadius, 0.56);
    }
    if (bestWorkshop) {
      this.sound.playSpatial(bestWorkshop.id, bestWorkshop.x, bestWorkshop.y, camX, camY, camRadius, 0.50);
    }

    // Active fighting units -> sword_clash + combat music engagement
    let fightsSampled = 0;
    for (const u of alive) {
      if (u.state !== UnitState.Fighting) continue;
      this.sound.reportCombatActivity(0.8);
      if (fightsSampled < 2 && Math.hypot(u.x - camX, u.y - camY) <= camRadius * 1.4) {
        this.sound.playSpatial('sword_clash', u.x, u.y, camX, camY, camRadius, 0.58);
        fightsSampled++;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.resizeRafId !== null) cancelAnimationFrame(this.resizeRafId);
    for (const timer of this.resizeTimers) clearTimeout(timer);
    this.resizeTimers = [];
    window.removeEventListener('resize', this.onViewportChange);
    window.removeEventListener('orientationchange', this.onViewportChange);
    window.visualViewport?.removeEventListener('resize', this.onViewportChange);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.input?.dispose();
    this.renderer.dispose();
    this.sound.dispose();
  }
}
