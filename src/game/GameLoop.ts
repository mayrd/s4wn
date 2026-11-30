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
import { SaveManager } from '../core/SaveManager';
import { ViewCuller } from '../core/ViewCuller';
import { ConstructionManager } from './ConstructionManager';
import { EnemyAI } from './EnemyAI';
import { BuildingType, buildingName, ResourceType, resourceName } from '../economy/types';
import { RoadNetwork } from './RoadNetwork';
import { EconomyDistribution } from './EconomyDistribution';
import { GeologistSystem } from './GeologistSystem';
import { AlertInbox } from './AlertInbox';
import { DarkBlightSystem, isDarkBlightBuilding } from './DarkBlightSystem';
import { NavalFleet } from './NavalFleet';
import { tickDonkeyCarts } from './MilitaryWarfare';
import { Terrain, UnitKind, UnitState } from './types';

export interface GameState {
  gameTime: number;
  ticks: number;
  isPaused: boolean;
  gameSpeed: number;
  dayPhase: number;
  showFullMap: boolean;
}

export interface CombatVisualEvent {
  type: 'heal' | 'tower_capture';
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
  constructionManager: ConstructionManager;
  roadNetwork: RoadNetwork;
  distribution: EconomyDistribution;
  geologist: GeologistSystem;
  alertInbox: AlertInbox;
  darkBlight: DarkBlightSystem;
  navalFleet: NavalFleet;

  private prevBuildingHp = new Map<number, number>();
  private completedBuildingIds = new Set<number>();
  private blightSeeded = false;
  private combatVisualEvents: CombatVisualEvent[] = [];

  /** Drain queued visual events (healing bursts, tower captures) for the 3D renderer. */
  drainCombatVisualEvents(): CombatVisualEvent[] {
    if (this.combatVisualEvents.length === 0) return [];
    const out = this.combatVisualEvents;
    this.combatVisualEvents = [];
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

  private tickAccumulator: number = 0;
  private readonly TICK_INTERVAL: number = 1.0 / 10;

  /** Register a callback that fires once per simulation tick. */
  onTick(fn: (gameLoop: GameLoop) => void): void {
    this.tickSubscribers.push(fn);
  }

  constructor(map: GameMap) {
    this.map = map;
    this.economy = new Economy();
    this.unitManager = new UnitManager();
    this.nation = new Nation();
    this.workerAI = new WorkerAI(this.economy, this.unitManager, this.map);
    this.combatAI = new CombatAI(this.unitManager);
    this.territoryManager = new TerritoryManager(map, this.unitManager, this.economy);
    this.enemyAI = new EnemyAI(map, this.economy, this.unitManager);
    this.constructionManager = new ConstructionManager();
    this.roadNetwork = new RoadNetwork(map.width, map.height);
    this.distribution = new EconomyDistribution();
    this.geologist = new GeologistSystem(map);
    this.alertInbox = new AlertInbox();
    this.darkBlight = new DarkBlightSystem(map.width, map.height);
    this.navalFleet = new NavalFleet();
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

    // Keep building footprints blocked so settlers walk around buildings, never through them
    if (typeof this.map.syncBuildingBlockers === 'function' && Array.isArray(this.economy.buildings)) {
      this.map.syncBuildingBlockers(
        this.economy.buildings.map(b => ({
          x: b.x,
          y: b.y,
          hp: b.hp,
          radius:
            b.kind === BuildingType.Castle ||
            b.kind === BuildingType.Fortress ||
            b.kind === BuildingType.DarkFortress
              ? 1
              : 0, // Castle/Fortress 3x3, others 1x1
        })),
      );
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
      for (const b of this.economy.buildings) {
        if (b.constructionProgress < 1.0 || !b.isActive || b.productionCounter <= 0) continue;
        const mult = this.geologist.getMineBonusMultiplier(b.kind, b.x, b.y);
        if (mult > 1.0) {
          b.productionCounter += 2;
          if (this.state.ticks % 20 === 0) {
            const ext = this.geologist.extractFromMine(b.kind, b.x, b.y, 1);
            if (ext.depletedNow && b.ownerId === 1) {
              this.alertInbox.push(
                {
                  category: 'economy',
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
      this.unitManager.tickGarrisons(this.economy);
    }

    // Record organic dirt footpath wear under moving settlers
    for (const u of this.unitManager.getAliveUnits()) {
      if (u.state === UnitState.Moving && !u.isInsideBuilding) {
        this.roadNetwork.recordFootstep(u.x, u.y, 0.035);
      }
    }
    if (isFullTick) {
      this.roadNetwork.decayUnused(0.0004);
    }

    // Worker AI
    this.workerAI.tick();
    this.workerAI.logisticsTick();

    // Combat AI & Enemy Outpost AI
    this.combatAI.tick();
    this.enemyAI.tick();
    this.tickPlayerDefenseAndHealing();

    // Autonomous Pioneer border expansion, Geologist surveying, Dark Blight, Donkey Carts & Naval Fleet
    this.tickDarkBlight();
    this.tickAutonomousSpecialists();
    if (this.state.ticks % 10 === 0) {
      tickDonkeyCarts(this.unitManager.getAliveUnits(), this.economy, this.map, this.unitManager);
    }
    this.navalFleet.tick(this.map, this.economy, this.unitManager.getAliveUnits());
    this.tickResidences();
    this.tickSettlementAlerts();

    // Update territory (only on full ticks for performance)
    if (isFullTick || this.state.showFullMap) {
      this.territoryManager.updateTerritory();
    }

    // Update visibility (always, but cull off-screen sources on non-full ticks)
    if (isFullTick || this.state.showFullMap) {
      this.updateVisibility();
    } else {
      this.updateVisibilityCulled();
    }
  }

  /** Emit deduplicated jump-to-location alerts for Player 1 completions, attacks, and stalled workshops. */
  private tickSettlementAlerts(): void {
    if (!Array.isArray(this.economy?.buildings)) return;
    const tick = this.state.ticks;

    for (const b of this.economy.buildings) {
      if (b.ownerId !== 1) continue;

      // 1. Track building completions (ignore initial starting buildings on tick <= 2)
      if (b.constructionProgress >= 1.0 && !this.completedBuildingIds.has(b.index)) {
        this.completedBuildingIds.add(b.index);
        if (tick > 2) {
          this.alertInbox.push(
            {
              category: 'construction',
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
   * - Expanding Pioneers slowly & steadily claim 1 neutral adjacent border tile every 45 ticks (~4.5s)
   *   and walk to the next adjacent border tile.
   * - Geologists standing on or adjacent to Mountains tap every 35 ticks (~3.5s) to discover mineral veins
   *   and wander to the next nearby mountain tile.
   */
  private tickAutonomousSpecialists(): void {
    if (!this.map || typeof this.map.get !== 'function') return;
    const units = this.unitManager.getAliveUnits();

    for (const u of units) {
      // 1. Slow & steady autonomous Pioneer border expansion
      if (u.kind === UnitKind.Pioneer && u.isExpandingBorder) {
        if (u.state === UnitState.Moving && u.path && !u.path.isEmpty()) {
          continue;
        }
        u.state = UnitState.Working;
        u.workTool = 'hammer';
        u.expandTimer++;
        if (u.expandTimer < 45) continue; // ~4.5 seconds per tile — slow and steady
        u.expandTimer = 0;

        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        const claimTile = this.findNextBorderTile(cx, cy, u.ownerId || 1, 1);
        if (claimTile) {
          const targetTile = this.map.get(claimTile.x, claimTile.y);
          if (targetTile) targetTile.territory = u.ownerId || 1;
          // Walk to the next adjacent neutral border tile within 5 tiles
          const nextTarget = this.findNextBorderTile(claimTile.x, claimTile.y, u.ownerId || 1, 5);
          if (nextTarget && typeof this.unitManager.moveUnitTo === 'function') {
            this.unitManager.moveUnitTo(u.id, nextTarget.x, nextTarget.y, this.map);
          } else {
            u.isExpandingBorder = false;
            u.workTool = null;
            u.state = UnitState.Idle;
          }
        } else {
          // Look slightly further for an unclaimed border tile to walk to
          const nextTarget = this.findNextBorderTile(cx, cy, u.ownerId || 1, 5);
          if (nextTarget && typeof this.unitManager.moveUnitTo === 'function') {
            this.unitManager.moveUnitTo(u.id, nextTarget.x, nextTarget.y, this.map);
          } else {
            u.isExpandingBorder = false;
            u.workTool = null;
            u.state = UnitState.Idle;
          }
        }
      }

      // 2. Geologist mountain ore surveying
      if (u.kind === UnitKind.Geologist) {
        if (u.state === UnitState.Moving && u.path && !u.path.isEmpty()) {
          u.workTool = 'hammer';
          continue;
        }
        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        if (!this.isNearMountain(cx, cy, 2)) continue;

        u.state = UnitState.Working;
        u.workTool = 'hammer';
        u.geologistSurveyTimer++;
        if (u.geologistSurveyTimer < 35) continue;
        u.geologistSurveyTimer = 0;

        const found = this.geologist.surveyAround(cx, cy, 4);
        if (found.length > 0 && (u.ownerId || 1) === 1) {
          const first = found[0];
          const resLabel = resourceName(first.resource as ResourceType);
          this.alertInbox.push(
            {
              category: 'geologist',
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

        // Wander to another nearby mountain tile to continue surveying
        const nextMtn = this.findNearbyMountainTile(cx, cy, 5, this.state.ticks + u.id * 13);
        if (nextMtn && typeof this.unitManager.moveUnitTo === 'function') {
          this.unitManager.moveUnitTo(u.id, nextMtn.x, nextMtn.y, this.map);
        }
      }

      // 3. Gardener Dark Land & Swamp purification (Settlers IV signature counter to Dark Tribe)
      if (u.kind === UnitKind.Gardener && !(u.state === UnitState.Moving && u.path && !u.path.isEmpty())) {
        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        u.expandTimer++;
        if (u.expandTimer >= 25) {
          u.expandTimer = 0;
          const restored = this.darkBlight.purifyAround(cx, cy, this.map, 2.0);
          if (restored) {
            u.state = UnitState.Working;
            u.workTool = 'scythe';
          } else {
            // Autonomously march toward nearest blighted or swamp tile within 16 tiles
            const nextBlight = this.darkBlight.findNearestBlightedTile(cx, cy, this.map, 16);
            if (nextBlight && typeof this.unitManager.moveUnitTo === 'function') {
              this.unitManager.moveUnitTo(u.id, nextBlight.x, nextBlight.y, this.map);
            } else {
              u.state = UnitState.Idle;
              u.workTool = null;
            }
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
            this.economy.addResource(0 /* Wood */, 1);
            this.economy.addResource(6 /* Gold */, 1);
          }
        }
      }
    }
  }

  /** Seed and organically spread Dark Tribe Blight from Dark buildings & Dark Shamans. */
  private tickDarkBlight(): void {
    if (!this.map || typeof this.map.get !== 'function' || !Array.isArray(this.economy?.buildings)) {
      return;
    }

    // Seed initial Dark Land disc around enemy Dark structures once at match start
    if (!this.blightSeeded && this.economy.buildings.length > 0) {
      this.blightSeeded = true;
      for (const b of this.economy.buildings) {
        if (b.hp > 0 && isDarkBlightBuilding(b.kind, b.ownerId)) {
          this.darkBlight.seedDisc(b.x, b.y, b.kind === BuildingType.DarkTemple ? 6 : 4, this.map);
        }
      }
    }

    if (this.state.ticks % 28 !== 0) return;

    const sources: Array<{ x: number; y: number; radius: number }> = [];
    for (const b of this.economy.buildings) {
      if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
      if (isDarkBlightBuilding(b.kind, b.ownerId)) {
        const radius =
          b.kind === BuildingType.DarkTemple
            ? 12
            : b.kind === BuildingType.MushroomFarm || b.kind === BuildingType.DarkGarden
              ? 8
              : 7;
        sources.push({ x: b.x, y: b.y, radius });
      }
    }

    for (const u of this.unitManager.getAliveUnits()) {
      if (u.kind === UnitKind.Shaman) {
        sources.push({ x: u.x, y: u.y, radius: 3.5 });
      }
    }

    const spreads = this.darkBlight.spreadFromSources(sources, this.map);
    for (const ev of spreads) {
      const tile = this.map.get(ev.x, ev.y);
      if (tile && tile.territory === 1) {
        this.alertInbox.push(
          {
            category: 'warfare',
            title: 'Dark Land encroaching!',
            detail: `Send a Gardener to purify (${ev.x}, ${ev.y})`,
            x: ev.x,
            y: ev.y,
            tick: this.state.ticks,
            dedupeKey: 'dark-blight-border',
          },
          240,
        );
        break;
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
   * Settlers IV military & defense rules:
   * 1. Completed Healer huts heal nearby wounded friendly soldiers (+12 HP every 20 ticks).
   * 2. Player Castle and garrisoned Guard Towers / Fortresses fire defensive arrows at enemies in range.
   * 3. Empty Guard Towers / Fortresses auto-pull an idle nearby soldier or can be captured by enemy soldiers.
   */
  public tickPlayerDefenseAndHealing(): void {
    if (!this.economy?.buildings || typeof this.unitManager.getAliveUnits !== 'function') return;
    const alive = this.unitManager.getAliveUnits();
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
      const enemies = alive.filter((u) => u.ownerId !== 1 && !u.isGarrisoned());
      if (enemies.length > 0) {
        for (const b of completeBuildings) {
          if (b.ownerId !== 1) continue;
          const garrisonCount = b.garrisonUnitIds?.length ?? 0;
          const canFire =
            b.kind === BuildingType.Castle ||
            ((b.kind === BuildingType.GuardTower || b.kind === BuildingType.Fortress) && garrisonCount >= 1);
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

    // 3. Auto-garrison empty towers & allow enemy soldiers to capture undefended towers
    if (this.state.ticks % 10 === 0) {
      let territoryChanged = false;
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
              u.canFight() &&
              !u.isGarrisoned() &&
              Math.hypot(u.x - b.x, u.y - b.y) <= 2.6,
          );
          if (capturer) {
            const prevOwner = b.ownerId;
            b.ownerId = capturer.ownerId;
            this.economy.garrisonUnit(b.index, capturer.id);
            capturer.garrison(b.index);
            this.combatVisualEvents.push({ type: 'tower_capture', x: b.x, y: b.y, ownerId: capturer.ownerId });
            territoryChanged = true;
            this.alertInbox.push(
              {
                category: 'warfare',
                title: capturer.ownerId === 1 ? 'Tower Captured!' : 'Tower Lost!',
                detail:
                  capturer.ownerId === 1
                    ? `Your soldiers captured a ${b.kind === BuildingType.Fortress ? 'Fortress' : 'Guard Tower'} at (${b.x}, ${b.y})`
                    : `Enemy forces captured your tower at (${b.x}, ${b.y})`,
                x: b.x,
                y: b.y,
                tick: this.state.ticks,
                dedupeKey: `tower-cap-${b.index}-${prevOwner}-${b.ownerId}`,
              },
              60,
            );
            continue;
          }
        }

        // Auto-garrison an idle nearby friendly soldier (within 8 tiles) so new towers claim territory smoothly
        const idleGuard = alive.find(
          (u) =>
            u.ownerId === b.ownerId &&
            u.canFight() &&
            !u.isGarrisoned() &&
            u.isIdle() &&
            u.attackTargetId === null &&
            Math.hypot(u.x - b.x, u.y - b.y) <= 8,
        );
        if (idleGuard) {
          this.economy.garrisonUnit(b.index, idleGuard.id);
          idleGuard.garrison(b.index);
          territoryChanged = true;
        }
      }
      if (territoryChanged) {
        this.territoryManager.updateTerritory();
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

  private findNextBorderTile(
    cx: number,
    cy: number,
    ownerId: number,
    maxRadius: number,
  ): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null;
    let bestDist = Infinity;
    for (let dy = -maxRadius; dy <= maxRadius; dy++) {
      for (let dx = -maxRadius; dx <= maxRadius; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 1 || y < 1 || x >= this.map.width - 1 || y >= this.map.height - 1) continue;
        const tile = this.map.get(x, y);
        if (!tile || tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater) continue;
        if (tile.territory !== 0) continue; // Only claim neutral tiles
        // Must border existing owned territory
        const bordersOwned =
          this.map.get(x + 1, y)?.territory === ownerId ||
          this.map.get(x - 1, y)?.territory === ownerId ||
          this.map.get(x, y + 1)?.territory === ownerId ||
          this.map.get(x, y - 1)?.territory === ownerId;
        if (!bordersOwned) continue;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = { x, y };
        }
      }
    }
    return best;
  }

  private isNearMountain(cx: number, cy: number, radius: number): boolean {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const t = this.map.get(cx + dx, cy + dy);
        if (t && t.terrain === Terrain.Mountain) return true;
      }
    }
    return false;
  }

  private findNearbyMountainTile(
    cx: number,
    cy: number,
    radius: number,
    seed: number,
  ): { x: number; y: number } | null {
    const candidates: Array<{ x: number; y: number }> = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy < 4) continue;
        const x = cx + dx;
        const y = cy + dy;
        const t = this.map.get(x, y);
        if (t && t.terrain === Terrain.Mountain) {
          candidates.push({ x, y });
        }
      }
    }
    if (candidates.length === 0) return null;
    return candidates[Math.abs(seed) % candidates.length];
  }

  private updateVisibility(): void {
    if (this.state.showFullMap) {
      this.map.setAllVisible();
      return;
    }

    const sources: Array<{ x: number; y: number; radius: number }> = [];

    for (const building of this.economy.getCompleteBuildings()) {
      if (building.ownerId !== 0 && building.ownerId !== 1) continue;
      const isMajor =
        building.kind === BuildingType.Castle ||
        building.kind === BuildingType.Fortress ||
        building.kind === BuildingType.GuardTower;
      sources.push({ x: building.x, y: building.y, radius: isMajor ? 14 : 9 });
    }

    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.ownerId !== 0 && unit.ownerId !== 1) continue;
      sources.push({ x: Math.floor(unit.x), y: Math.floor(unit.y), radius: 7 });
    }

    this.map.computeVisibility(sources);
  }

  private updateVisibilityCulled(): void {
    if (this.state.showFullMap) {
      this.map.setAllVisible();
      return;
    }

    const sources: Array<{ x: number; y: number; radius: number }> = [];

    // Only include player buildings near the view
    for (const building of this.economy.getCompleteBuildings()) {
      if (building.ownerId !== 0 && building.ownerId !== 1) continue;
      if (this.viewCuller.isWithinView(building.x, building.y)) {
        const isMajor =
          building.kind === BuildingType.Castle ||
          building.kind === BuildingType.Fortress ||
          building.kind === BuildingType.GuardTower;
        sources.push({ x: building.x, y: building.y, radius: isMajor ? 14 : 9 });
      }
    }

    // Only include player units near the view
    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.ownerId !== 0 && unit.ownerId !== 1) continue;
      const ux = Math.floor(unit.x);
      const uy = Math.floor(unit.y);
      if (this.viewCuller.isWithinView(ux, uy)) {
        sources.push({ x: ux, y: uy, radius: 7 });
      }
    }

    this.map.computeVisibility(sources);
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

  // ── Save / Load ──────────────────────────────────────────────

  save(): boolean {
    return SaveManager.save(this.state, this.map, this.economy, this.unitManager);
  }

  load(): boolean {
    const data = SaveManager.load();
    if (!data) return false;
    // Restore game state
    this.state = { ...data.gameState, isPaused: true };
    // Replace map, economy, unitManager
    this.map = SaveManager.restoreMap(data);
    this.economy = SaveManager.restoreEconomy(data);
    this.unitManager = SaveManager.restoreUnits(data);
    // Re-create AI systems with new instances
    this.workerAI = new WorkerAI(this.economy, this.unitManager, this.map);
    this.combatAI = new CombatAI(this.unitManager);
    this.territoryManager = new TerritoryManager(this.map, this.unitManager, this.economy);
    this.enemyAI = new EnemyAI(this.map, this.economy, this.unitManager);
    this.tickAccumulator = 0;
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