/**
 * S4WN Babylon.js/TypeScript - Game Loop
 *
 * Tick-based simulation loop. Runs economy, units, AI at 10 TPS.
 * Fully migrated from engine/src/lib.rs game loop logic.
 */

import { Economy } from './Economy';
import { UnitManager } from './UnitManager';
import { Map as GameMap } from './Map';
import { Nation } from './Nation';
import { WorkerAI } from './WorkerAI';
import { CombatAI } from './CombatAI';
import { TerritoryManager } from './TerritoryManager';
import { SaveData, SaveExtras, SaveManager } from '../core/SaveManager';
import { ViewCuller } from '../core/ViewCuller';
import { ConstructionManager } from './ConstructionManager';
import { DifficultyLevel, EnemyAI } from './EnemyAI';
import { BuildingType, buildingName, garrisonCapacity, ResourceType, resourceName } from '../economy/types';
import { RoadNetwork } from './RoadNetwork';
import { EconomyDistribution } from './EconomyDistribution';
import { GeologistSystem, isMountainTerrain } from './GeologistSystem';
import { AlertInbox } from './AlertInbox';
import { MatchStatsTracker } from './MatchStats';
import { DecorationManager } from './Decorations';
import { DiplomacyManager } from './Diplomacy';
import { Terrain, UnitKind, UnitStance, UnitState } from './types';
import { getBuildingFootprintRadius } from './BuildCapabilities';
import { findBuildingPerimeterTiles, getBuildingSiegeRange, SiegeHitEvent, tickBuildingSiege } from './BuildingSiege';
import {
  type CampaignRuntimeState,
  type PortalGate,
  restoreCampaignState,
  serializeCampaignState,
} from './CampaignMissions';

export interface GameState {
  gameTime: number;
  ticks: number;
  isPaused: boolean;
  gameSpeed: number;
  dayPhase: number;
  showFullMap: boolean;
}

export interface CombatVisualEvent {
  type: 'heal' | 'tower_capture' | 'raid_warning' | 'theft';
  x: number;
  y: number;
  ownerId?: number;
}

export class GameLoop {
  economy: Economy;
  unitManager: UnitManager;
  map: GameMap;
  nation: Nation;
  territoryManager: TerritoryManager;
  workerAI: WorkerAI;
  combatAI: CombatAI;
  enemyAI: EnemyAI;
  /** All active AI controllers (supports 1..3 AI opponents alongside 1..4 human couch players). */
  aiControllers: EnemyAI[] = [];
  /** When true (e.g. peaceful Campaign Chapter I), no EnemyAI controllers tick. */
  disableEnemyAI = false;
  /** Optional Settlers II-style Ancient Portal Gate objective landmark. */
  portalGate: PortalGate | null = null;
  /** Optional active campaign mission state (progressive building unlocks & passive AI flag). */
  campaignState: CampaignRuntimeState | null = null;
  /** Local human player's seat ID (1..4). Defaults to 1 for solo play. */
  localPlayerId: number = 1;
  /** Faction architecture per seat ID (1..4). */
  seatNations: Record<number, 'romans' | 'vikings' | 'mayans'> = {
    1: 'romans',
    2: 'vikings',
    3: 'mayans',
    4: 'romans',
  };
  constructionManager: ConstructionManager;
  roadNetwork: RoadNetwork;
  distribution: EconomyDistribution;
  geologist: GeologistSystem;
  alertInbox: AlertInbox;
  decorations: DecorationManager = new DecorationManager();
  diplomacy: DiplomacyManager = new DiplomacyManager();
  matchStats: MatchStatsTracker = new MatchStatsTracker();

  private prevBuildingHp = new Map<number, number>();
  private completedBuildingIds = new Set<number>();
  private combatVisualEvents: CombatVisualEvent[] = [];
  private siegeHitEvents: SiegeHitEvent[] = [];
  private matchStatsSeeded = false;
  private trackedPlayerBuildings = new Set<number>();
  private trackedEnemyBuildings = new Set<number>();
  private trackedPlayerUnits = new Set<number>();
  private trackedEnemyUnits = new Set<number>();
  private autoGarrisonPausedUntil = new Map<number, number>();

  /** Temporarily suppress auto-garrison for a building (e.g. after manually deploying soldiers). */
  pauseAutoGarrisonForBuilding(buildingIndex: number, ticks = 75): void {
    this.autoGarrisonPausedUntil.set(buildingIndex, this.state.ticks + ticks);
  }

  /** Re-enable immediate auto-garrison eligibility for a building. */
  clearAutoGarrisonPause(buildingIndex: number): void {
    this.autoGarrisonPausedUntil.delete(buildingIndex);
  }

  /** Drain queued visual events (healing bursts, tower captures) for the renderer. */
  drainCombatVisualEvents(): CombatVisualEvent[] {
    if (this.combatVisualEvents.length === 0) return [];
    const out = this.combatVisualEvents;
    this.combatVisualEvents = [];
    return out;
  }

  /** Drain queued building siege hits (sparks, arrows, collapses) for FX & spatial foley. */
  drainSiegeHitEvents(): SiegeHitEvent[] {
    if (this.siegeHitEvents.length === 0) return [];
    const out = this.siegeHitEvents;
    this.siegeHitEvents = [];
    return out;
  }

  state: GameState = {
    gameTime: 0,
    ticks: 0,
    isPaused: false,  // Start unpaused — game-start event is redundant backup
    gameSpeed: 1.0,
    dayPhase: 0.25,
    showFullMap: false,
  };

  /** View culler — skips off-screen entities for performance. */
  viewCuller: ViewCuller = new ViewCuller();

  /** Per-tick callbacks for external subscribers (e.g. UI panels, debug tools). */
  private tickSubscribers: Array<(gameLoop: GameLoop) => void> = [];

  static readonly BASE_TICK_INTERVAL: number = 1.0 / 2.5; // 2.5 Hz calm Settlers IV normal pace (0.4s/tick; 2×=5 Hz, 4×=10 Hz)
  static readonly TERRITORY_VISIBILITY_MARGIN = 1; // Always reveal 1 tile past visible territory borders

  private tickAccumulator: number = 0;
  private readonly TICK_INTERVAL: number = GameLoop.BASE_TICK_INTERVAL;

  /** Register a callback that fires once per simulation tick. */
  onTick(fn: (gameLoop: GameLoop) => void): void {
    this.tickSubscribers.push(fn);
  }

  /** Normalized [0..1) interpolation progress between the previous and next simulation tick. */
  getTickAlpha(): number {
    return Math.max(0, Math.min(1, this.tickAccumulator / this.TICK_INTERVAL));
  }

  constructor(map: GameMap) {
    this.map = map;
    this.economy = new Economy();
    this.unitManager = new UnitManager();
    this.nation = new Nation();
    this.workerAI = new WorkerAI(
      this.economy,
      this.unitManager,
      this.map,
      (ownerId) => this.seatNations[ownerId] ?? 'romans',
    );
    const isHostile = (a: number, b: number) => this.diplomacy.isHostile(a, b);
    this.combatAI = new CombatAI(this.unitManager, isHostile);
    this.territoryManager = new TerritoryManager(map, this.unitManager, this.economy);
    this.enemyAI = new EnemyAI(map, this.economy, this.unitManager, 'normal', isHostile, 2);
    this.aiControllers = [this.enemyAI];
    this.constructionManager = new ConstructionManager();
    this.roadNetwork = new RoadNetwork(map.width, map.height);
    this.map.roadSpeedResolver = (x, y) => this.roadNetwork.getPathPreferenceMultiplier(x, y);
    this.distribution = new EconomyDistribution();
    this.geologist = new GeologistSystem(map);
    this.alertInbox = new AlertInbox();
    this.economy.itemOwnerResolver = (x, y) =>
      this.map.get(Math.floor(x), Math.floor(y))?.territory ?? 0;
    this.economy.carriedCountResolver = (resource, ownerId) => {
      let count = 0;
      for (const u of this.unitManager.units) {
        if (
          u.hp > 0 &&
          u.ownerId === ownerId &&
          u.assignedBuilding === null &&
          u.carrying &&
          u.carrying.resource === resource
        ) {
          count += u.carrying.amount;
        }
      }
      return count;
    };
  }

  update(dt: number): void {
    if (this.state.isPaused) return;

    this.state.gameTime += dt;
    this.tickAccumulator += dt * this.state.gameSpeed;

    while (this.tickAccumulator >= this.TICK_INTERVAL) {
      this.tickAccumulator -= this.TICK_INTERVAL;
      this.tick();
    }

    // Update day phase (full cycle every 120 seconds)
    this.state.dayPhase = (this.state.gameTime % 120) / 120;
  }

  private tick(): void {
    this.state.ticks++;

    // Economy always runs (production is global)
    // Pass construction site indices so Economy skips auto-advancing progress
    // for buildings managed by ConstructionManager
    const skipIndices = new Set(this.constructionManager.sites.keys());
    this.economy.tick(
      1.0,
      skipIndices,
      (r, b) => this.distribution.getPriority(r, b),
      (r) => this.distribution.isTargetMet(r, this.economy.getResource(r)),
    );

    // Keep building footprints (and optional Ancient Portal Gate) blocked so settlers walk around them
    if (typeof this.map.syncBuildingBlockers === 'function' && Array.isArray(this.economy.buildings)) {
      const blockers = this.economy.buildings.map(b => ({
        x: b.x,
        y: b.y,
        hp: b.hp,
        radius: getBuildingFootprintRadius(b.kind),
      }));
      if (this.portalGate) {
        blockers.push({ x: this.portalGate.x, y: this.portalGate.y, hp: 1, radius: 0 });
      }
      this.map.syncBuildingBlockers(blockers);
    }

    // Construction manager — handles digger, materials, builder phases
    this.constructionManager.tick(this.unitManager, this.economy, this.map);

    // Notify external subscribers (UI panels, debug tools)
    for (const fn of this.tickSubscribers) {
      fn(this);
    }

    const isFullTick = this.viewCuller.isFullTick(this.state.ticks);

    // Apply Geologist discovered mountain vein bonus (+50%) & finite extraction to active Mines
    if (isFullTick && Array.isArray(this.economy.buildings)) {
      const aliveUnits = typeof this.unitManager?.getAliveUnits === 'function' ? this.unitManager.getAliveUnits() : [];
      for (const b of this.economy.buildings) {
        const isActiveWork = b.productionCounter > 0 || Boolean(b.workerDriven && b.activelyProducing);
        if (b.constructionProgress < 1.0 || !b.isActive || !isActiveWork) continue;
        const mult = this.geologist.getMineBonusMultiplier(b.kind, b.x, b.y);
        if (mult > 1.0) {
          if (b.workerDriven) {
            const miner = aliveUnits.find(
              (u) => u.assignedBuilding === b.index && u.workPhase === 'working' && u.workTimer > 1,
            );
            if (miner) {
              miner.workTimer = Math.max(1, miner.workTimer - 2);
            }
          } else {
            b.productionCounter += 2;
          }
          if (this.state.ticks % 20 === 0) {
            const ext = this.geologist.extractFromMine(b.kind, b.x, b.y, 1);
            if (ext.depletedNow && b.ownerId === this.localPlayerId) {
              this.alertInbox.push(
                {
                  category: 'economy',
                  code: 'mine_depleted',
                  params: { x: Math.round(b.x), y: Math.round(b.y) },
                  title: 'Mine Vein Depleted!',
                  detail: `Ore deposit exhausted near (${b.x}, ${b.y}) — send a Geologist to find a new vein.`,
                  x: b.x,
                  y: b.y,
                  tick: this.state.ticks,
                  dedupeKey: `mine-depleted-${b.index}`,
                },
                300,
              );
            }
          }
        }
      }
    }

    // Unit tick — cull off-screen units on non-full ticks, with road speed bonus
    const roadSpeedAt = (x: number, y: number) => this.roadNetwork.getSpeedMultiplier(x, y);
    if (isFullTick || this.state.showFullMap) {
      this.unitManager.tick(this.map, roadSpeedAt);
    } else {
      this.unitManager.tickCulled(this.map, this.viewCuller, roadSpeedAt);
    }
    if (typeof this.unitManager.tickGarrisons === 'function') {
      this.unitManager.tickGarrisons(this.economy, (a, b) => this.diplomacy.isHostile(a, b));
    }

    // Record organic Settlers IV footpath/road wear under moving settlers
    for (const u of this.unitManager.getAliveUnits()) {
      if (u.state === UnitState.Moving && !u.isInsideBuilding) {
        const wearStep = u.carrying ? 0.018 : 0.013;
        this.roadNetwork.recordFootstep(u.x, u.y, wearStep, this.map);
      }
    }
    if (isFullTick) {
      this.roadNetwork.decayUnused(0.004);
    }

    // Advance living tree growth & stump decay before Worker AI chooses targets
    if (this.map.worldResources) {
      this.map.worldResources.tick(this.map);
    }

    // Worker AI
    this.workerAI.tick();
    this.workerAI.logisticsTick();

    // Combat AI & Live Building Siege
    this.combatAI.tick();
    this.tickBuildingCombat();
    const ais = this.disableEnemyAI
      ? []
      : this.aiControllers.length > 0
        ? this.aiControllers
        : [this.enemyAI];
    for (const ai of ais) {
      ai.tick();
      if (typeof ai.consumeRaidEvents === 'function') {
        for (const raid of ai.consumeRaidEvents()) {
          this.alertInbox.push(
            {
              category: 'warfare',
              code: 'enemy_raid',
              params: { count: raid.count },
              title: 'Incoming Enemy Raid!',
              detail: `${raid.count} enemy raiders spotted marching toward your settlement.`,
              x: Math.round(raid.fromX),
              y: Math.round(raid.fromY),
              tick: this.state.ticks,
              dedupeKey: `enemy-raid-${ai.ownerId}`,
            },
            180,
          );
          this.combatVisualEvents.push({
            type: 'raid_warning',
            x: raid.fromX,
            y: raid.fromY,
            ownerId: ai.ownerId,
          });
        }
      }
    }
    // Diplomacy tick (ceasefire countdown & allied Gold dividends)
    const dipTick = this.diplomacy.tick();
    if (dipTick.ceasefireExpired) {
      this.alertInbox.push(
        {
          category: 'warfare',
          code: 'ceasefire_expired',
          title: 'Ceasefire Expired!',
          detail: 'The 60-second truce has ended — hostilities have resumed.',
          x: Math.floor(this.map.width * 0.5),
          y: Math.floor(this.map.height * 0.5),
          tick: this.state.ticks,
          dedupeKey: 'ceasefire-expired',
        },
        120,
      );
    }
    if (dipTick.alliedDividendGold > 0) {
      this.economy.addResource(ResourceType.Gold, dipTick.alliedDividendGold);
    }

    this.tickPlayerDefenseAndHealing();

    // Autonomous Geologist surveying
    this.tickAutonomousSpecialists();
    this.tickResidences();
    this.tickSettlementAlerts();

    // Update territory (only on full ticks for performance)
    if (isFullTick || this.state.showFullMap) {
      this.territoryManager.updateTerritory();
    }
    if (this.portalGate) {
      this.portalGate.ownerId = this.map.get(this.portalGate.x, this.portalGate.y)?.territory ?? 0;
      if (this.portalGate.ownerId === this.localPlayerId) {
        this.portalGate.captured = true;
      }
    }

    // Update visibility (always run full unculled pass on tick 1 so all allied bases start revealed)
    if (this.state.ticks === 1 || isFullTick || this.state.showFullMap) {
      this.updateVisibility();
    } else {
      this.updateVisibilityCulled();
    }

    // Track cumulative match statistics & rolling timeline
    this.tickMatchStats();
  }

  /** Emit deduplicated jump-to-location alerts for local player completions, attacks, and stalled workshops. */
  private tickSettlementAlerts(): void {
    if (!Array.isArray(this.economy?.buildings)) return;
    const tick = this.state.ticks;

    for (const b of this.economy.buildings) {
      if (b.ownerId !== this.localPlayerId) continue;

      // 1. Track building completions (ignore initial starting buildings on tick <= 2)
      if (b.constructionProgress >= 1.0 && !this.completedBuildingIds.has(b.index)) {
        this.completedBuildingIds.add(b.index);
        if (tick > 2) {
          this.alertInbox.push(
            {
              category: 'construction',
              code: 'building_complete',
              params: { buildingKind: b.kind, x: Math.round(b.x), y: Math.round(b.y) },
              title: `${buildingName(b.kind)} complete`,
              detail: `Finished at (${Math.round(b.x)}, ${Math.round(b.y)})`,
              x: b.x,
              y: b.y,
              tick,
              dedupeKey: `done:${b.index}`,
            },
            300,
          );
        }
      }

      // 2. Detect buildings taking enemy damage
      const prevHp = this.prevBuildingHp.get(b.index);
      if (prevHp !== undefined && b.hp < prevHp) {
        this.alertInbox.push(
          {
            category: 'warfare',
            code: 'building_under_attack',
            params: { buildingKind: b.kind, hp: Math.max(0, Math.round(b.hp)), maxHp: b.maxHp },
            title: `${buildingName(b.kind)} under attack!`,
            detail: `HP ${Math.max(0, Math.round(b.hp))}/${b.maxHp}`,
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: `atk:${b.index}`,
          },
          150,
        );
      }
      this.prevBuildingHp.set(b.index, b.hp);

      // 3. Warn when a production building's output pile hits the 8/8 Settlers IV cap
      if (
        tick % 50 === 0 &&
        b.constructionProgress >= 1.0 &&
        b.isActive &&
        !b.targetPaused &&
        this.economy.logistics?.getStackCountNear(b.x, b.y, 1.8) >= Economy.BUILDING_OUTPUT_LIMIT
      ) {
        this.alertInbox.push(
          {
            category: 'economy',
            code: 'output_full',
            params: { buildingKind: b.kind, max: Economy.BUILDING_OUTPUT_LIMIT },
            title: `${buildingName(b.kind)} output full (8/8)`,
            detail: `Carriers needed to haul goods away`,
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: `full:${b.index}`,
          },
          360,
        );
      }
    }
  }

  /**
   * Autonomous Settlers-IV specialists:
   * - Geologists climb onto Mountain/Snow terrain, hammer-survey each mountain tile in turn
   *   to discover mineral veins, and systematically explore every reachable tile on the mountain.
   */
  private tickAutonomousSpecialists(): void {
    if (!this.map || typeof this.map.get !== 'function') return;
    const units = this.unitManager.getAliveUnits();

    const reservedMountainTargets = new Set<string>();
    for (const u of units) {
      if (u.kind !== UnitKind.Geologist) continue;
      if (u.state === UnitState.Moving && u.path && !u.path.isEmpty() && u.targetX !== null && u.targetY !== null) {
        reservedMountainTargets.add(`${Math.round(u.targetX)},${Math.round(u.targetY)}`);
      }
    }

    for (const u of units) {
      // Geologist mountain climbing & exhaustive mountain tile surveying
      if (u.kind === UnitKind.Geologist) {
        if (u.state === UnitState.Moving && u.path && !u.path.isEmpty()) {
          u.workTool = 'hammer';
          continue;
        }
        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        const curTile = this.map.get(cx, cy);
        const onMountain = Boolean(curTile && isMountainTerrain(curTile.terrain));

        if (onMountain && !this.geologist.isTileSurveyed(cx, cy)) {
          u.state = UnitState.Working;
          u.workTool = 'hammer';
          u.geologistSurveyTimer++;
          if (u.geologistSurveyTimer < 10) continue;
          u.geologistSurveyTimer = 0;

          const found = this.geologist.surveyTile(cx, cy);
          if (found.length > 0 && (u.ownerId || 1) === this.localPlayerId) {
            const first = found[0];
            const resLabel = resourceName(first.resource as ResourceType);
            this.alertInbox.push(
              {
                category: 'geologist',
                code: 'vein_discovered',
                params: { resourceKind: first.resource as ResourceType, x: first.x, y: first.y },
                title: `${resLabel} vein discovered!`,
                detail: `+50% mine yield near (${first.x}, ${first.y})`,
                x: first.x,
                y: first.y,
                tick: this.state.ticks,
                dedupeKey: `vein:${first.x},${first.y}`,
              },
              200,
            );
          }

          const nextMtn = this.geologist.findNextUnsurveyedMountainTile(
            this.map,
            cx,
            cy,
            6,
            reservedMountainTargets,
          );
          if (nextMtn && typeof this.unitManager.moveUnitTo === 'function') {
            reservedMountainTargets.add(`${nextMtn.x},${nextMtn.y}`);
            this.unitManager.moveUnitTo(u.id, nextMtn.x, nextMtn.y, this.map);
          } else {
            u.state = UnitState.Idle;
            u.workTool = 'hammer';
          }
          continue;
        }

        u.geologistSurveyTimer = 0;
        if (!onMountain && !this.isNearMountain(cx, cy, 2)) continue;

        const nextMtn = this.geologist.findNextUnsurveyedMountainTile(
          this.map,
          cx,
          cy,
          6,
          reservedMountainTargets,
        );
        if (nextMtn && typeof this.unitManager.moveUnitTo === 'function') {
          reservedMountainTargets.add(`${nextMtn.x},${nextMtn.y}`);
          u.workTool = 'hammer';
          this.unitManager.moveUnitTo(u.id, nextMtn.x, nextMtn.y, this.map);
        } else {
          u.state = UnitState.Idle;
          u.workTool = 'hammer';
        }
      }

      // 3. Gardener Swamp reclamation (converts Swamp tiles to buildable Grass)
      if (u.kind === UnitKind.Gardener && !(u.state === UnitState.Moving && u.path && !u.path.isEmpty())) {
        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        u.expandTimer++;
        if (u.expandTimer >= 25) {
          u.expandTimer = 0;
          const tile = this.map.get(cx, cy);
          if (tile && tile.terrain === Terrain.Swamp) {
            tile.terrain = Terrain.Grass;
            u.state = UnitState.Working;
            u.workTool = 'scythe';
          } else {
            u.state = UnitState.Idle;
            u.workTool = null;
          }
        }
      }

      // 4. Thief scouting & stealing from nearby enemy buildings
      if (u.kind === UnitKind.Thief && !(u.state === UnitState.Moving && u.path && !u.path.isEmpty())) {
        u.expandTimer++;
        if (u.expandTimer >= 60) {
          u.expandTimer = 0;
          const nearEnemy = this.economy?.buildings?.find(
            (b) => b.ownerId !== (u.ownerId || 1) && Math.hypot(b.x - u.x, b.y - u.y) <= 4.5,
          );
          if (nearEnemy) {
            this.economy.addResource(ResourceType.Wood, 1);
            this.economy.addResource(ResourceType.Gold, 1);
            this.combatVisualEvents.push({
              type: 'theft',
              x: u.x,
              y: u.y,
              ownerId: u.ownerId || 1,
            });
          }
        }
      }
    }
  }

  /** Total settlement housing capacity (base 28 + completed Residences). */
  getHousingCap(ownerId = 1): number {
    if (!this.economy?.buildings) return 28;
    const residences = this.economy.buildings.filter(
      (b) =>
        b.constructionProgress >= 1.0 &&
        b.ownerId === ownerId &&
        (b.kind === BuildingType.SmallResidence ||
          b.kind === BuildingType.MediumResidence ||
          b.kind === BuildingType.LargeResidence),
    );
    return (
      28 +
      residences.reduce(
        (sum, b) =>
          sum +
          (b.kind === BuildingType.LargeResidence ? 24 : b.kind === BuildingType.MediumResidence ? 14 : 8),
        0,
      )
    );
  }

  /** Count unassigned civilian settlers (available for hauling, construction, or staffing buildings). */
  getFreeSettlerCount(ownerId = 1): number {
    if (!this.unitManager?.getAliveUnits) return 0;
    return this.unitManager
      .getAliveUnits()
      .filter(
        (u) =>
          u.ownerId === ownerId &&
          (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
          u.assignedBuilding === null &&
          u.constructionRole === null,
      ).length;
  }

  /**
   * Handle unit marches toward hostile buildings, periodic siege damage,
   * garrison sally-outs on Guard Towers/Fortresses, and cleanup on destruction.
   */
  private tickBuildingCombat(): void {
    if (!this.economy?.buildings || typeof this.unitManager.getAliveUnits !== 'function') return;
    const alive = this.unitManager.getAliveUnits();

    // 1. Keep building-attack marches aimed at walkable perimeter slots & clear dead targets
    for (const u of alive) {
      if (!u.canFight() || u.isGarrisoned() || u.attackBuildingIndex === null) continue;
      const tb = this.economy.getBuilding(u.attackBuildingIndex);
      if (
        !tb ||
        tb.hp <= 0 ||
        tb.destructionTimer !== null ||
        !this.diplomacy.isHostile(u.ownerId, tb.ownerId)
      ) {
        u.attackBuildingIndex = null;
        u.attackMoveTarget = null;
        u.projectileTargetX = null;
        u.projectileTargetY = null;
        if (u.attackTargetId === null && u.state === UnitState.Fighting) {
          u.state = UnitState.Idle;
        }
        continue;
      }

      if (
        u.attackTargetId === null &&
        (!u.path || u.path.isEmpty()) &&
        Math.hypot(u.x - tb.x, u.y - tb.y) > getBuildingSiegeRange(u)
      ) {
        const slot = findBuildingPerimeterTiles(this.map, tb.x, tb.y, 1, u.x, u.y)[0];
        this.unitManager.moveUnitTo(u.id, slot.x, slot.y, this.map);
      }
    }

    // 2. Apply siege hits every 4 ticks
    if (this.state.ticks % 4 !== 0) return;

    const hits = tickBuildingSiege(this.economy, this.unitManager, (a, b) => this.diplomacy.isHostile(a, b));
    const hitAttackers = new Set<number>();
    let territoryChanged = false;

    for (const hit of hits) {
      hitAttackers.add(hit.attackerId);
      if (this.siegeHitEvents.length >= 64) {
        this.siegeHitEvents.shift();
      }
      this.siegeHitEvents.push(hit);

      const b = this.economy.getBuilding(hit.buildingIndex);
      if (!b) continue;

      if (hit.destroyed) {
        const drop = findBuildingPerimeterTiles(this.map, b.x, b.y, 1, hit.fromX, hit.fromY)[0];
        const trappedIds = new Set<number>(b.garrisonUnitIds ?? []);
        for (const u of alive) {
          if (u.isGarrisoned() && u.garrisonBuildingIndex === b.index) {
            trappedIds.add(u.id);
          }
        }
        for (const gid of trappedIds) {
          this.economy.ungarrisonUnit(b.index, gid);
          const gu = this.unitManager.getUnit(gid);
          this.unitManager.ungarrisonUnit(gid);
          if (gu && gu.isAlive()) {
            gu.x = drop.x;
            gu.y = drop.y;
            gu.state = UnitState.Idle;
          }
        }
        territoryChanged = true;
      } else if (
        (b.kind === BuildingType.GuardTower || b.kind === BuildingType.Fortress) &&
        (b.garrisonUnitIds?.length ?? 0) > 0 &&
        b.hp <= b.maxHp * 0.7
      ) {
        const friendlyOutside = alive.some(
          (u) =>
            u.ownerId === b.ownerId &&
            u.canFight() &&
            !u.isGarrisoned() &&
            Math.hypot(u.x - b.x, u.y - b.y) <= 4.5,
        );
        if (!friendlyOutside) {
          const garrisonList = b.garrisonUnitIds!;
          const defenderId = garrisonList[garrisonList.length - 1];
          this.economy.ungarrisonUnit(b.index, defenderId);
          this.unitManager.ungarrisonUnit(defenderId);
          const defender = this.unitManager.getUnit(defenderId);
          if (defender && defender.isAlive()) {
            const drop = findBuildingPerimeterTiles(this.map, b.x, b.y, 1, hit.fromX, hit.fromY)[0];
            defender.x = drop.x;
            defender.y = drop.y;
            defender.stance = UnitStance.Aggressive;
            defender.garrisonCooldownTicks = 80;
            this.pauseAutoGarrisonForBuilding(b.index, 80);
            this.unitManager.attackUnit(defender.id, hit.attackerId);
          }
        }
      }
    }

    // Clear lingering siege Fighting animations when no hostile building remains in range
    for (const u of alive) {
      if (u.isGarrisoned() || u.attackTargetId !== null || u.state !== UnitState.Fighting) continue;
      if (hitAttackers.has(u.id)) continue;
      const reach = getBuildingSiegeRange(u);
      const stillNearHostile = this.economy.buildings.some(
        (b) =>
          b.hp > 0 &&
          b.destructionTimer === null &&
          this.diplomacy.isHostile(u.ownerId, b.ownerId) &&
          Math.hypot(u.x - b.x, u.y - b.y) <= reach,
      );
      if (!stillNearHostile) {
        u.state = UnitState.Idle;
        u.projectileTargetX = null;
        u.projectileTargetY = null;
      }
    }

    if (territoryChanged) {
      this.territoryManager.updateTerritory();
      this.refreshVisibility();
    }
  }

  /**
   * Settlers IV military & defense rules:
   * 1. Completed Healer huts heal nearby wounded friendly soldiers (+12 HP every 20 ticks).
   * 2. Player Castle and garrisoned Guard Towers / Fortresses fire defensive arrows at enemies in range.
   * 3. Empty Guard Towers / Fortresses auto-pull an idle nearby soldier or can be captured by enemy soldiers.
   */
  public tickPlayerDefenseAndHealing(): void {
    if (!this.economy?.buildings || typeof this.unitManager.getAliveUnits !== 'function') return;
    const alive = this.unitManager.getAliveUnits();
    for (const u of alive) {
      if (u.garrisonCooldownTicks > 0) u.garrisonCooldownTicks--;
    }
    const completeBuildings = this.economy.buildings.filter(
      (b) => b.hp > 0 && b.constructionProgress >= 1.0,
    );

    // 1. Healer huts restore HP to nearby wounded friendly soldiers
    if (this.state.ticks % 20 === 0) {
      for (const b of completeBuildings) {
        if (b.kind !== BuildingType.Healer || !b.isActive) continue;
        for (const u of alive) {
          if (u.ownerId !== b.ownerId || !u.canFight() || u.isGarrisoned()) continue;
          const max = u.getMaxHp();
          if (u.hp < max && Math.hypot(u.x - b.x, u.y - b.y) <= 10) {
            u.hp = Math.min(max, u.hp + 12);
            this.combatVisualEvents.push({ type: 'heal', x: u.x, y: u.y, ownerId: u.ownerId });
          }
        }
      }
    }

    // 2. Player Castle & garrisoned Guard Towers / Fortresses fire defensive arrows
    if (this.state.ticks % 15 === 0) {
      const enemies = alive.filter(
        (u) => this.diplomacy.isHostile(1, u.ownerId) && !u.isGarrisoned(),
      );
      if (enemies.length > 0) {
        for (const b of completeBuildings) {
          if (b.ownerId !== 1) continue;
          const garrisonCount = b.garrisonUnitIds?.length ?? 0;
          const canFire =
            (b.kind === BuildingType.Castle ||
              b.kind === BuildingType.GuardTower ||
              b.kind === BuildingType.Fortress) &&
            garrisonCount >= 1;
          if (!canFire) continue;

          let target = null;
          let bestDist = 7.5;
          for (const e of enemies) {
            const d = Math.hypot(e.x - b.x, e.y - b.y);
            if (d <= bestDist) {
              bestDist = d;
              target = e;
            }
          }
          if (target) {
            target.takeDamage(12 + garrisonCount * 3);
            this.enemyAI.recentProjectiles.push({
              fromX: b.x,
              fromY: b.y,
              toX: target.x,
              toY: target.y,
            });
          }
        }
      }
    }

    // 3. Auto-garrison empty towers (with full-map march dispatch) & allow enemy capture
    if (this.state.ticks % 2 === 0) {
      let territoryChanged = false;

      // 3a. Advance / enter soldiers currently marching to garrison an empty tower or fortress
      for (const u of alive) {
        if (u.garrisonTargetBuildingIndex === null) continue;
        const tb = this.economy.getBuilding(u.garrisonTargetBuildingIndex);
        if (
          u.isGarrisoned() ||
          !tb ||
          tb.hp <= 0 ||
          tb.destructionTimer !== null ||
          tb.ownerId !== u.ownerId ||
          tb.constructionProgress < 1.0 ||
          (tb.garrisonUnitIds?.length ?? 0) >= garrisonCapacity(tb.kind) ||
          u.attackTargetId !== null ||
          u.patrolRoute !== null ||
          u.attackMoveTarget !== null
        ) {
          u.garrisonTargetBuildingIndex = null;
          continue;
        }

        const dist = Math.hypot(u.x - tb.x, u.y - tb.y);
        if (dist <= 2.9) {
          if (this.economy.garrisonUnit(tb.index, u.id)) {
            u.garrison(tb.index);
            u.x = tb.x;
            u.y = tb.y;
            territoryChanged = true;
          } else {
            u.garrisonTargetBuildingIndex = null;
          }
        } else if (!u.path || u.path.isEmpty()) {
          if (!this.unitManager.moveUnitTo(u.id, tb.x, tb.y, this.map)) {
            u.garrisonTargetBuildingIndex = null;
            u.garrisonCooldownTicks = 20;
          }
        }
      }

      // 3b. Capture undefended towers OR dispatch nearest free soldier to fill empty GuardTower / Fortress
      for (const b of completeBuildings) {
        if (b.kind !== BuildingType.GuardTower && b.kind !== BuildingType.Fortress) continue;
        const garrisonCount = b.garrisonUnitIds?.length ?? 0;
        if (garrisonCount > 0) continue;

        // Check for an enemy soldier capturing the empty tower (no friendly soldier within 4 tiles)
        const friendlyNearby = alive.some(
          (u) => u.ownerId === b.ownerId && u.canFight() && !u.isGarrisoned() && Math.hypot(u.x - b.x, u.y - b.y) <= 4,
        );
        if (!friendlyNearby) {
          const capturer = alive.find(
            (u) =>
              u.ownerId !== b.ownerId &&
              this.diplomacy.isHostile(b.ownerId, u.ownerId) &&
              u.canFight() &&
              !u.isGarrisoned() &&
              Math.hypot(u.x - b.x, u.y - b.y) <= 3.1,
          );
          if (capturer) {
            const prevOwner = b.ownerId;
            b.ownerId = capturer.ownerId;
            this.economy.garrisonUnit(b.index, capturer.id);
            capturer.garrison(b.index);
            capturer.attackBuildingIndex = null;
            capturer.attackMoveTarget = null;
            capturer.x = b.x;
            capturer.y = b.y;
            this.combatVisualEvents.push({ type: 'tower_capture', x: b.x, y: b.y, ownerId: capturer.ownerId });
            territoryChanged = true;
            if (capturer.ownerId === this.localPlayerId || prevOwner === this.localPlayerId) {
              const isLocalCapture = capturer.ownerId === this.localPlayerId;
              this.alertInbox.push(
                {
                  category: 'warfare',
                  code: isLocalCapture ? 'tower_captured' : 'tower_lost',
                  params: { buildingKind: b.kind, x: Math.round(b.x), y: Math.round(b.y) },
                  title: isLocalCapture ? 'Tower Captured!' : 'Tower Lost!',
                  detail: isLocalCapture
                    ? `Your soldiers captured a ${b.kind === BuildingType.Fortress ? 'Fortress' : 'Guard Tower'} at (${b.x}, ${b.y})`
                    : `Enemy forces captured your tower at (${b.x}, ${b.y})`,
                  x: b.x,
                  y: b.y,
                  tick: this.state.ticks,
                  dedupeKey: `tower-cap-${b.index}-${prevOwner}-${b.ownerId}`,
                },
                60,
              );
            }
            continue;
          }
        }

        if ((this.autoGarrisonPausedUntil.get(b.index) ?? 0) > this.state.ticks) continue;
        const alreadyDispatched = alive.some(
          (u) => u.ownerId === b.ownerId && u.garrisonTargetBuildingIndex === b.index,
        );
        if (alreadyDispatched) continue;

        const candidates = alive
          .filter(
            (u) =>
              u.ownerId === b.ownerId &&
              u.canFight() &&
              !u.isGarrisoned() &&
              u.isIdle() &&
              u.attackTargetId === null &&
              u.patrolRoute === null &&
              u.attackMoveTarget === null &&
              u.garrisonTargetBuildingIndex === null &&
              u.garrisonCooldownTicks <= 0,
          )
          .sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));

        for (const guard of candidates) {
          const dist = Math.hypot(guard.x - b.x, guard.y - b.y);
          if (dist <= 2.9) {
            if (this.economy.garrisonUnit(b.index, guard.id)) {
              guard.garrison(b.index);
              guard.x = b.x;
              guard.y = b.y;
              territoryChanged = true;
              break;
            }
          } else if (this.unitManager.moveUnitTo(guard.id, b.x, b.y, this.map)) {
            guard.garrisonTargetBuildingIndex = b.index;
            break;
          }
        }
      }

      if (territoryChanged) {
        this.territoryManager.updateTerritory();
        this.applyTerritoryBorderVisibility();
      }
    }
  }

  /** Completed Residences generate new free Settlers up to settlement housing capacity. */
  private tickResidences(): void {
    if (this.state.ticks % 140 !== 0) return;
    if (!this.economy?.buildings || typeof this.unitManager.spawnUnit !== 'function') return;

    const residences = this.economy.buildings.filter(
      (b) =>
        b.constructionProgress >= 1.0 &&
        b.ownerId === 1 &&
        (b.kind === BuildingType.SmallResidence ||
          b.kind === BuildingType.MediumResidence ||
          b.kind === BuildingType.LargeResidence),
    );
    if (residences.length === 0) return;

    const housingCap = this.getHousingCap(1);
    const currentPop = this.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === 1).length;
    if (currentPop >= housingCap) return;

    const home = residences[Math.floor(this.state.ticks / 140) % residences.length];
    const spawned = this.unitManager.spawnUnit(UnitKind.Settler, home.x, Math.min(this.map.height - 2, home.y + 1));
    spawned.ownerId = 1;
  }

  private isNearMountain(cx: number, cy: number, radius: number): boolean {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const t = this.map.get(cx + dx, cy + dy);
        if (t && isMountainTerrain(t.terrain)) return true;
      }
    }
    return false;
  }

  private canSeeOwner(ownerId: number): boolean {
    if (ownerId === 0 || ownerId === this.localPlayerId) return true;
    return this.diplomacy.hasSharedVision() && this.diplomacy.areAllies(this.localPlayerId, ownerId);
  }

  private canSeeTerritoryOwner(ownerId: number): boolean {
    return ownerId > 0 && this.canSeeOwner(ownerId);
  }

  private applyTerritoryBorderVisibility(): void {
    if (typeof this.map.revealTerritoryWithMargin === 'function') {
      this.map.revealTerritoryWithMargin(
        (ownerId) => this.canSeeTerritoryOwner(ownerId),
        GameLoop.TERRITORY_VISIBILITY_MARGIN,
      );
    }
  }

  /** Immediately recompute fog-of-war visibility (including the 1-tile territory border margin). */
  public refreshVisibility(): void {
    this.updateVisibility();
  }

  private updateVisibility(): void {
    if (this.state.showFullMap) {
      this.map.setAllVisible();
      return;
    }

    const sources: Array<{ x: number; y: number; radius: number }> = [];

    for (const building of this.economy.getCompleteBuildings()) {
      if (!this.canSeeOwner(building.ownerId)) continue;
      const isMajor =
        building.kind === BuildingType.Castle ||
        building.kind === BuildingType.Fortress ||
        building.kind === BuildingType.GuardTower;
      sources.push({ x: building.x, y: building.y, radius: isMajor ? 14 : 9 });
    }

    for (const unit of this.unitManager.getAliveUnits()) {
      if (!this.canSeeOwner(unit.ownerId)) continue;
      sources.push({ x: Math.floor(unit.x), y: Math.floor(unit.y), radius: 7 });
    }

    this.map.computeVisibility(sources);
    this.applyTerritoryBorderVisibility();
  }

  private updateVisibilityCulled(): void {
    if (this.state.showFullMap) {
      this.map.setAllVisible();
      return;
    }

    const sources: Array<{ x: number; y: number; radius: number }> = [];

    // Only include local player (and allied teammates) buildings near the view
    for (const building of this.economy.getCompleteBuildings()) {
      if (!this.canSeeOwner(building.ownerId)) continue;
      if (this.viewCuller.isWithinView(building.x, building.y)) {
        const isMajor =
          building.kind === BuildingType.Castle ||
          building.kind === BuildingType.Fortress ||
          building.kind === BuildingType.GuardTower;
        sources.push({ x: building.x, y: building.y, radius: isMajor ? 14 : 9 });
      }
    }

    // Only include local player (and allied teammates) units near the view
    for (const unit of this.unitManager.getAliveUnits()) {
      if (!this.canSeeOwner(unit.ownerId)) continue;
      const ux = Math.floor(unit.x);
      const uy = Math.floor(unit.y);
      if (this.viewCuller.isWithinView(ux, uy)) {
        sources.push({ x: ux, y: uy, radius: 7 });
      }
    }

    this.map.computeVisibility(sources);
    this.applyTerritoryBorderVisibility();
  }

  // ── Controls ─────────────────────────────────────────────────────

  togglePause(): void {
    this.state.isPaused = !this.state.isPaused;
  }

  setGameSpeed(speed: number): void {
    this.state.gameSpeed = Math.max(0.25, Math.min(8.0, speed));
  }

  setDayPhase(phase: number): void {
    this.state.dayPhase = phase;
  }

  revealMap(): void {
    this.state.showFullMap = true;
    this.map.setAllVisible();
  }

  // ── Match Statistics Tracking ────────────────────────────────

  private tickMatchStats(): void {
    if (!Array.isArray(this.economy?.buildings)) return;
    const aliveBuildings = this.economy.buildings.filter((b) => b.hp > 0);
    const curPlayerB = new Set<number>();
    const curEnemyB = new Set<number>();
    for (const b of aliveBuildings) {
      if (b.ownerId === 1 && b.constructionProgress >= 1.0) curPlayerB.add(b.index);
      if (b.ownerId === 2) curEnemyB.add(b.index);
    }

    const aliveUnits = this.unitManager.getAliveUnits();
    const curPlayerU = new Set<number>();
    const curEnemyU = new Set<number>();
    let playerMilitary = 0;
    for (const u of aliveUnits) {
      if (u.ownerId === 1) {
        curPlayerU.add(u.id);
        if (u.canFight()) playerMilitary++;
      } else if (u.ownerId === 2) {
        curEnemyU.add(u.id);
      }
    }

    if (!this.matchStatsSeeded) {
      this.matchStatsSeeded = true;
      this.trackedPlayerBuildings = curPlayerB;
      this.trackedEnemyBuildings = curEnemyB;
      this.trackedPlayerUnits = curPlayerU;
      this.trackedEnemyUnits = curEnemyU;
    } else {
      for (const id of curPlayerB) {
        if (!this.trackedPlayerBuildings.has(id)) this.matchStats.recordBuildingConstructed(1);
      }
      for (const id of this.trackedPlayerBuildings) {
        if (!curPlayerB.has(id)) this.matchStats.recordBuildingLost(1);
      }
      for (const id of this.trackedEnemyBuildings) {
        if (!curEnemyB.has(id)) this.matchStats.recordEnemyBuildingDestroyed(1);
      }
      for (const id of curPlayerU) {
        if (!this.trackedPlayerUnits.has(id)) this.matchStats.recordUnitTrained(1);
      }
      for (const id of this.trackedPlayerUnits) {
        if (!curPlayerU.has(id)) this.matchStats.recordUnitLost(1);
      }
      for (const id of this.trackedEnemyUnits) {
        if (!curEnemyU.has(id)) this.matchStats.recordEnemyUnitDefeated(1);
      }
      this.trackedPlayerBuildings = curPlayerB;
      this.trackedEnemyBuildings = curEnemyB;
      this.trackedPlayerUnits = curPlayerU;
      this.trackedEnemyUnits = curEnemyU;
    }

    this.matchStats.veinsDiscovered = this.geologist.getDiscoveredVeins().length;
    this.matchStats.stoneRoadsBuilt = this.roadNetwork.getAllWornRoads().length;

    if (this.state.ticks === 1 || this.state.ticks % 50 === 0) {
      let territoryTiles = 0;
      const totalTiles = this.map.width * this.map.height;
      for (let y = 0; y < this.map.height; y++) {
        for (let x = 0; x < this.map.width; x++) {
          if (this.map.get(x, y)?.territory === 1) territoryTiles++;
        }
      }
      let stockpileTotal = 0;
      for (let i = 0; i < this.economy.resources.length; i++) {
        stockpileTotal += this.economy.resources[i] ?? 0;
      }
      this.matchStats.sampleTimeline(
        this.state.gameTime,
        curPlayerU.size,
        playerMilitary,
        territoryTiles,
        totalTiles,
        stockpileTotal,
      );
    }
  }

  // ── Save / Load ──────────────────────────────────────────────

  save(slot = 0, nation?: string, extras?: SaveExtras): boolean {
    const mergedExtras: SaveExtras = {
      difficulty: this.enemyAI.getDifficulty(),
      localPlayerId: this.localPlayerId,
      seatNations: { ...this.seatNations },
      geologist: this.geologist.serialize(),
      roads: this.roadNetwork.serialize(),
      matchStats: this.matchStats.serialize(),
      decorations: this.decorations.serialize(),
      diplomacy: this.diplomacy.serialize(),
      campaign: serializeCampaignState(this),
      constructionSites: this.constructionManager.serialize(),
      ...(extras ?? {}),
    };
    return SaveManager.save(
      this.state,
      this.map,
      this.economy,
      this.unitManager,
      slot,
      nation,
      mergedExtras,
    );
  }

  applySaveData(data: SaveData): void {
    const gs = data.gameState ?? ({} as Partial<GameState>);
    this.state = {
      gameTime: typeof gs.gameTime === 'number' && Number.isFinite(gs.gameTime) ? gs.gameTime : 0,
      ticks: typeof gs.ticks === 'number' && Number.isFinite(gs.ticks) ? gs.ticks : 0,
      isPaused: true,
      gameSpeed: typeof gs.gameSpeed === 'number' && gs.gameSpeed > 0 ? gs.gameSpeed : 1,
      dayPhase: typeof gs.dayPhase === 'number' && Number.isFinite(gs.dayPhase) ? gs.dayPhase : 0.25,
      showFullMap: Boolean(gs.showFullMap),
    };
    this.map = SaveManager.restoreMap(data);
    this.economy = SaveManager.restoreEconomy(data);
    this.unitManager = SaveManager.restoreUnits(data);

    if (typeof data.localPlayerId === 'number' && data.localPlayerId >= 1 && data.localPlayerId <= 4) {
      this.localPlayerId = data.localPlayerId;
    }
    if (data.seatNations && typeof data.seatNations === 'object') {
      const nextNations: Record<number, 'romans' | 'vikings' | 'mayans'> = {};
      for (const [k, v] of Object.entries(data.seatNations)) {
        if (v === 'romans' || v === 'vikings' || v === 'mayans') {
          nextNations[Number(k)] = v;
        }
      }
      if (Object.keys(nextNations).length > 0) {
        this.seatNations = nextNations;
      }
    } else if (data.nation === 'romans' || data.nation === 'vikings' || data.nation === 'mayans') {
      this.seatNations[this.localPlayerId] = data.nation;
    }

    this.diplomacy = new DiplomacyManager();
    if (data.diplomacy) {
      this.diplomacy.deserialize(data.diplomacy);
    }
    const isHostile = (a: number, b: number) => this.diplomacy.isHostile(a, b);

    // Re-create AI & world subsystems bound to restored instances
    this.constructionManager = new ConstructionManager();
    this.constructionManager.deserialize(data.constructionSites, this.map);
    for (const b of this.economy.buildings) {
      if (
        b.hp > 0 &&
        b.destructionTimer === null &&
        b.constructionProgress < 1.0 &&
        !this.constructionManager.sites.has(b.index)
      ) {
        this.constructionManager.registerSite(b.index, b.kind, b.x, b.y, b.ownerId, this.map);
      }
    }

    this.workerAI = new WorkerAI(
      this.economy,
      this.unitManager,
      this.map,
      (ownerId) => this.seatNations[ownerId] ?? 'romans',
    );
    this.combatAI = new CombatAI(this.unitManager, isHostile);
    this.territoryManager = new TerritoryManager(this.map, this.unitManager, this.economy);
    this.territoryManager.currentNationId = this.localPlayerId;
    const diff = (data.difficulty === 'easy' || data.difficulty === 'hard'
      ? data.difficulty
      : 'normal') as DifficultyLevel;
    this.enemyAI = new EnemyAI(this.map, this.economy, this.unitManager, diff, isHostile);
    this.aiControllers = [this.enemyAI];
    this.portalGate = null;
    this.campaignState = null;
    this.disableEnemyAI = false;
    this.economy.blockedLandmark = null;
    if (data.campaign) {
      restoreCampaignState(this, data.campaign);
    }

    this.geologist = new GeologistSystem(this.map);
    if (data.geologist) {
      this.geologist.deserialize(data.geologist);
    }

    this.roadNetwork = new RoadNetwork(this.map.width, this.map.height);
    if (data.roads) {
      this.roadNetwork.deserialize(data.roads);
    }
    this.map.roadSpeedResolver = (x, y) => this.roadNetwork.getPathPreferenceMultiplier(x, y);

    this.matchStats = new MatchStatsTracker();
    if (data.matchStats) {
      this.matchStats.deserialize(data.matchStats);
    }
    this.decorations = new DecorationManager();
    if (data.decorations) {
      this.decorations.deserialize(data.decorations);
      this.economy.decorationCombatBonus = this.decorations.getTotalCombatBonus(this.localPlayerId);
    }
    this.matchStatsSeeded = false;
    this.autoGarrisonPausedUntil.clear();
    this.tickAccumulator = 0;

    // Ensure territory & visibility are immediately coherent on frame 1 after load
    this.territoryManager.updateTerritory();
    if (this.state.showFullMap) {
      this.map.setAllVisible();
    } else {
      this.refreshVisibility();
    }
  }

  load(slot = 0): boolean {
    const data = SaveManager.load(slot);
    if (!data) return false;
    this.applySaveData(data);
    return true;
  }

  hasSave(): boolean {
    return SaveManager.hasSave();
  }

  // ── Stats ────────────────────────────────────────────────────────

  getStats(): { fps: number; ticks: number; gameTime: number; zoom: number } {
    return {
      fps: 0, // Set externally by renderer
      ticks: this.state.ticks,
      gameTime: this.state.gameTime,
      zoom: 0, // Set externally by camera
    };
  }
}