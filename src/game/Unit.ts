/**
 * S4WN Phaser/TypeScript - Unit Module
 *
 * Migrated from engine/src/units.rs
 * Unit kinds, states, stances, and stats.
 */

import { UnitKind, UnitState, UnitStance } from './types';
import { ResourceType as EconomyResourceType } from '../economy/types';
import { Path } from './Pathfinder';
import {
  MAX_SOLDIER_RANK,
  getSoldierRankSpec,
  getSoldierStatsForKindAndRank,
} from './SoldierRanks';

export interface UnitStats {
  maxHp: number;
  speed: number;
  attackDamage: number;
  attackRange: number;
  attackInterval: number;
  canWork: boolean;
  canFight: boolean;
}

const UNIT_STATS: Record<UnitKind, UnitStats> = {
  [UnitKind.Settler]: {
    maxHp: 100,
    speed: 1.0,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Swordsman]: {
    maxHp: 150,
    speed: 0.8,
    attackDamage: 25,
    attackRange: 1,
    attackInterval: 60,
    canWork: false,
    canFight: true,
  },
  [UnitKind.Bowman]: {
    maxHp: 100,
    speed: 0.9,
    attackDamage: 20,
    attackRange: 5,
    attackInterval: 45,
    canWork: false,
    canFight: true,
  },
  [UnitKind.Worker]: {
    maxHp: 80,
    speed: 1.1,
    attackDamage: 5,
    attackRange: 0.5,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Pioneer]: {
    maxHp: 100,
    speed: 1.2,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Geologist]: {
    maxHp: 90,
    speed: 1.05,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Thief]: {
    maxHp: 85,
    speed: 1.35,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Gardener]: {
    maxHp: 90,
    speed: 1.05,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Shaman]: {
    maxHp: 115,
    speed: 0.85,
    attackDamage: 16,
    attackRange: 4,
    attackInterval: 55,
    canWork: false,
    canFight: true,
  },
  [UnitKind.SquadLeader]: {
    maxHp: 210,
    speed: 0.85,
    attackDamage: 30,
    attackRange: 1.2,
    attackInterval: 55,
    canWork: false,
    canFight: true,
  },
  [UnitKind.WarMachine]: {
    maxHp: 260,
    speed: 0.55,
    attackDamage: 55,
    attackRange: 7.5,
    attackInterval: 80,
    canWork: false,
    canFight: true,
  },
  [UnitKind.DonkeyCart]: {
    maxHp: 120,
    speed: 1.15,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
  [UnitKind.Scout]: {
    maxHp: 90,
    speed: 0.58,
    attackDamage: 0,
    attackRange: 0,
    attackInterval: 0,
    canWork: true,
    canFight: false,
  },
};

export type WorkPhase =
  | 'idle'
  | 'inside'
  | 'opening_door_out'
  | 'exiting_door'
  | 'fetching_input'
  | 'walking_to_station'
  | 'walking_to_site'
  | 'working'
  | 'carrying_output'
  | 'returning'
  | 'depositing'
  | 'walking_to_door'
  | 'entering_door'
  | 'closing_door_in';

export type UnitActionCue = 'none' | 'pick_up' | 'put_down';

export class Unit {
  id: number;
  kind: UnitKind;
  x: number;
  y: number;
  hp: number;
  state: UnitState;
  stance: UnitStance;
  ownerId: number = 0;
  path: Path | null = null;
  targetX: number | null = null;
  targetY: number | null = null;
  assignedBuilding: number | null = null;
  rank: number = 0;
  experience: number = 0;
  attackCooldown: number = 0;
  attackTargetId: number | null = null;
  attackBuildingIndex: number | null = null;
  dyingTimer: number | null = null;
  /** Current projectile/target tile for Bowman arrow arcs */
  projectileTargetX: number | null = null;
  projectileTargetY: number | null = null;
  /** If garrisoned, the building index this unit is defending */
  garrisonBuildingIndex: number | null = null;
  /** Building index this soldier is currently marching to occupy via auto-garrison. */
  garrisonTargetBuildingIndex: number | null = null;
  /** Remaining ticks before this soldier may be picked by auto-garrison again. */
  garrisonCooldownTicks: number = 0;
  /** Target enemy building index this soldier is assaulting from a tower/castle. */
  assaultTargetBuildingIndex: number | null = null;
  /** Source home GuardTower/Fortress/Castle index this soldier belongs to. */
  homeBuildingIndex: number | null = null;
  /** Active 1:1 Swordsman duel opponent unit ID. */
  duelPartnerId: number | null = null;
  /** Building index this defending Swordsman stepped out of for a 1:1 duel. */
  duelBuildingIndex: number | null = null;
  /** True while this soldier is marching back into a Castle/Tower garrison. */
  isReturningToGarrison: boolean = false;
  /** Active patrol route between two waypoints (cycles continuously until stopped/re-ordered). */
  patrolRoute: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    headingToEnd: boolean;
  } | null = null;
  /** Active attack-move destination (unit engages enemies en route and resumes march). */
  attackMoveTarget: { x: number; y: number } | null = null;
  carrying: { resource: EconomyResourceType; amount: number } | null = null;
  logisticsTargetItemId: number | null = null;
  logisticsTargetBuildingIndex: number | null = null;

  /** Construction role if this unit is assigned to a construction site. */
  constructionRole: 'digger' | 'builder' | 'carrier' | null = null;
  /** Index of the ConstructionSite this unit is working on. */
  constructionTargetSite: number | null = null;

  /** Tick accumulator for Geologist wander pacing. */
  expandTimer: number = 0;
  /** Tick accumulator for Geologist mountain ore surveying (~35 ticks per tap). */
  geologistSurveyTimer: number = 0;
  /** Home Castle building index for HQ-stationed Geologist & Scout. */
  specialistHomeCastleIndex: number | null = null;
  /** Active Settlers-II HQ specialist mission lifecycle state. */
  specialistMission: 'idle_in_castle' | 'outbound' | 'working' | 'returning' | null = null;
  /** Target anchor coordinate (mountain tile for Geologist, border stone for Scout). */
  specialistAnchorX: number | null = null;
  specialistAnchorY: number | null = null;
  /** Brief calm pause counter between Scout exploration steps. */
  scoutPauseTimer: number = 0;

  /** True while the worker is inside their assigned hut (hidden outside, window light ON). */
  isInsideBuilding: boolean = false;
  /** Visible hand tool while walking to work site or working. */
  workTool: 'axe' | 'pickaxe' | 'scythe' | 'rod' | 'hammer' | 'saw' | null = null;
  /** Current Settlers-style worker loop phase. */
  workPhase: WorkPhase = 'idle';
  /** Remaining simulation ticks in current workPhase. */
  workTimer: number = 0;
  /** World tile coordinates of the active field work site (e.g. target forest tree or workstation aim). */
  workTargetX: number | null = null;
  workTargetY: number | null = null;
  /** Passable standing tile next to Mountain/Water for field harvest, or null when standing on target tile. */
  workStandX: number | null = null;
  workStandY: number | null = null;
  /** Exact integer world tile targeted by outdoor gatherers (tree/sapling/stone deposit). */
  workSiteX: number | null = null;
  workSiteY: number | null = null;
  /** Last harvested world tile so gatherers advance to neighboring items. */
  lastHarvestX: number | null = null;
  lastHarvestY: number | null = null;
  /** Inputs consumed for an active workshop cycle (refunded if aborted/paused mid-cycle). */
  pendingWorkshopInputs: Array<{ resource: EconomyResourceType; amount: number }> | null = null;
  /** Finished outputs queued during an active workshop cycle. */
  pendingWorkshopOutputs: Array<{ resource: EconomyResourceType; amount: number }> | null = null;
  /** True while an enclosed indoor workshop (Mill/Mine) is processing inside with inputs loaded. */
  workshopIndoorWork: boolean = false;

  /** Active crouch/pickup or bend/put-down choreography cue played by the isometric renderer. */
  actionCue: UnitActionCue = 'none';
  /** Remaining simulation ticks in the active pickup/put-down choreography cue. */
  actionCueTimer: number = 0;
  /** Total simulation ticks of the active pickup/put-down choreography cue. */
  actionCueDuration: number = 0;
  /** Resource being visibly lifted or lowered during the active pickup/put-down cue. */
  actionCueResource: EconomyResourceType | null = null;
  /** World tile coordinate the unit faces while bending to pick up or set down a ware. */
  actionCueX: number | null = null;
  actionCueY: number | null = null;

  constructor(id: number, kind: UnitKind, x: number, y: number) {
    this.id = id;
    this.kind = kind;
    this.x = x;
    this.y = y;
    this.hp = this.getMaxHp();
    this.state = UnitState.Idle;
    this.stance = UnitStance.Aggressive;
    this.projectileTargetX = null;
    this.projectileTargetY = null;
    this.garrisonBuildingIndex = null;
  }

  startActionCue(
    cue: Exclude<UnitActionCue, 'none'>,
    ticks: number,
    resource: EconomyResourceType | null = null,
    targetX: number | null = null,
    targetY: number | null = null,
  ): void {
    const dur = Math.max(1, Math.round(ticks));
    this.actionCue = cue;
    this.actionCueTimer = dur;
    this.actionCueDuration = dur;
    this.actionCueResource = resource;
    this.actionCueX = targetX;
    this.actionCueY = targetY;
  }

  clearActionCue(): void {
    this.actionCue = 'none';
    this.actionCueTimer = 0;
    this.actionCueDuration = 0;
    this.actionCueResource = null;
    this.actionCueX = null;
    this.actionCueY = null;
  }

  getMaxHp(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    if (rankStats) return rankStats.maxHp;
    return UNIT_STATS[this.kind].maxHp + this.rank * 35;
  }

  getSpeed(): number {
    return UNIT_STATS[this.kind].speed;
  }

  getAttackDamage(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    if (rankStats) return rankStats.attackDamage;
    const baseDamage = UNIT_STATS[this.kind].attackDamage;
    return baseDamage + this.rank * 5;
  }

  getAttackRange(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    if (rankStats) return rankStats.attackRange;
    return UNIT_STATS[this.kind].attackRange;
  }

  getAttackInterval(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    if (rankStats) return rankStats.attackInterval;
    return UNIT_STATS[this.kind].attackInterval;
  }

  getArmorReduction(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    return rankStats ? rankStats.armorReduction : 0;
  }

  getCritChance(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    return rankStats ? rankStats.critChance : 0;
  }

  getCritMultiplier(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    return rankStats ? rankStats.critMultiplier : 1.0;
  }

  getDoubleShotChance(): number {
    const rankStats = getSoldierStatsForKindAndRank(this.kind, this.rank);
    return rankStats ? rankStats.doubleShotChance : 0;
  }

  getDuelVictoryHeal(): number {
    if (this.kind !== UnitKind.Swordsman) return 0;
    return getSoldierRankSpec(this.rank).duelVictoryHeal;
  }

  getMoraleAuraBonus(): number {
    if (this.kind !== UnitKind.Swordsman && this.kind !== UnitKind.Bowman) return 0;
    return getSoldierRankSpec(this.rank).moraleAuraBonus;
  }

  canWork(): boolean {
    return UNIT_STATS[this.kind].canWork;
  }

  canFight(): boolean {
    return UNIT_STATS[this.kind].canFight;
  }

  isAlive(): boolean {
    return this.dyingTimer === null && this.hp > 0;
  }

  isIdle(): boolean {
    return this.path === null && this.state === UnitState.Idle;
  }

  assignTo(buildingIndex: number): void {
    this.assignedBuilding = buildingIndex;
    this.path = null;
  }

  /** Enter a building as a garrison defender */
  garrison(buildingIndex: number): void {
    this.garrisonBuildingIndex = buildingIndex;
    this.homeBuildingIndex = buildingIndex;
    this.garrisonTargetBuildingIndex = null;
    this.garrisonCooldownTicks = 0;
    this.assaultTargetBuildingIndex = null;
    this.duelPartnerId = null;
    this.duelBuildingIndex = null;
    this.isReturningToGarrison = false;
    this.path = null;
    this.attackTargetId = null;
    this.attackBuildingIndex = null;
    this.patrolRoute = null;
    this.attackMoveTarget = null;
    this.state = UnitState.Idle;
  }

  /** Leave garrison */
  ungarrison(): void {
    this.garrisonBuildingIndex = null;
  }

  /** Whether this unit is currently garrisoned inside a building */
  isGarrisoned(): boolean {
    return this.garrisonBuildingIndex !== null;
  }

  unassign(): void {
    this.assignedBuilding = null;
    this.path = null;
    this.state = UnitState.Idle;
    this.carrying = null;
    this.logisticsTargetItemId = null;
    this.logisticsTargetBuildingIndex = null;
    this.isInsideBuilding = false;
    this.workPhase = 'idle';
    this.workTool = null;
    this.workTimer = 0;
    this.workTargetX = null;
    this.workTargetY = null;
    this.workStandX = null;
    this.workStandY = null;
    this.workSiteX = null;
    this.workSiteY = null;
    this.pendingWorkshopInputs = null;
    this.pendingWorkshopOutputs = null;
    this.workshopIndoorWork = false;
  }

  moveAlong(path: Path): void {
    this.path = path;
  }

  targetTile(): PathPoint | null {
    if (this.targetX === null || this.targetY === null) return null;
    return { x: this.targetX, y: this.targetY };
  }

  takeDamage(amount: number): boolean {
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp === 0 && this.dyingTimer === null) {
      this.dyingTimer = 1.0; // 1 second death animation
      return true; // Just died
    }
    return false;
  }

  addExperience(xp: number): boolean {
    if (this.kind === UnitKind.Settler) return false; // Settlers can't gain XP

    this.experience += xp;
    const xpForNextRank = [100, 300, 600, 1000]; // XP thresholds for ranks 1..4 (Stufe 2..5)

    if (this.rank < MAX_SOLDIER_RANK && this.experience >= xpForNextRank[this.rank]) {
      this.rank++;
      this.hp = this.getMaxHp(); // Heal on promotion
      return true; // Promoted
    }
    return false;
  }
}

interface PathPoint {
  x: number;
  y: number;
}