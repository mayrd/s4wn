/**
 * SCE — Pure Game Debug Dump & GitHub Issue URL Builder (zero PixiJS/DOM imports)
 *
 * Records chronological gameplay, UI, network, and system actions alongside a full
 * simulation snapshot and automated diagnostics (suspicious units, construction
 * sites, logistics demands, stockpiles, alerts, and recent error logs).
 */

import { ALL_RESOURCES, ResourceType, buildingName, resourceName } from '../economy/types';
import { evaluateBuildingStatus } from '../game/BuildCapabilities';
import type { GameLoop } from '../game/GameLoop';
import { Pathfinder } from '../game/Pathfinder';
import { FOOTPATH_VISIBLE_WEAR, PACKED_ROAD_WEAR_THRESHOLD } from '../game/RoadNetwork';
import { UnitKind, UnitState } from '../game/types';
import type { Locale } from '../i18n/types';
import { LogLevel, type LogEntry } from './Logger';
import { computeStateChecksum } from './MultiplayerNetcode';

export const DEBUG_DUMP_SCHEMA_VERSION = 1;
export const GITHUB_ISSUES_NEW_URL = 'https://github.com/mayrd/sce/issues/new';
export const DEFAULT_MAX_ACTIONS = 5000;
export const MAX_ISSUE_BODY_CHARS = 3400;

export type DebugActionSource = 'local' | 'remote' | 'ui' | 'system';

export interface DebugActionEntry {
  seq: number;
  tick: number;
  gameTime: number;
  at: string;
  source: DebugActionSource;
  ownerId: number | null;
  type: string;
  payload?: Record<string, unknown>;
  result?: string;
}

export type SuspiciousUnitReason =
  | 'free_but_not_idle'
  | 'orphaned_construction_role'
  | 'orphaned_carrier'
  | 'inside_without_building';

export interface SuspiciousUnitDiagnostic {
  id: number;
  kind: UnitKind;
  kindName: string;
  ownerId: number;
  x: number;
  y: number;
  state: UnitState;
  stateName: string;
  reasons: SuspiciousUnitReason[];
  assignedBuilding: number | null;
  constructionRole: 'digger' | 'builder' | 'carrier' | null;
  constructionTargetSite: number | null;
  carrying: { resource: number; resourceName: string; amount: number } | null;
  logisticsTargetItemId: number | null;
  logisticsTargetBuildingIndex: number | null;
  pathLen: number;
  isInsideBuilding: boolean;
  specialistMission: string | null;
  withinView: boolean;
}

export interface ConstructionSiteDiagnostic {
  buildingIndex: number;
  kind: number;
  kindName: string;
  ownerId: number;
  x: number;
  y: number;
  progress: number;
  siteRegistered: boolean;
  phase: string;
  needsDigging: boolean;
  diggingProgress: number;
  diggerAssigned: number | null;
  builderAssigned: number | null;
  builderAdjacentTile: { x: number; y: number } | null;
  builderAdjacentPassable: boolean | null;
  dropoffTile: { x: number; y: number } | null;
  builderInfo: {
    id: number;
    x: number;
    y: number;
    state: number;
    stateName: string;
    hasPath: boolean;
    pathLen: number;
    withinView: boolean;
  } | null;
  requiredMaterials: Array<{ resource: number; resourceName: string; amount: number }>;
  deliveredMaterials: Record<string, number>;
  allMaterialsDelivered: boolean;
}

export interface GameDebugDump {
  meta: {
    schemaVersion: number;
    app: string;
    assetVersion: string;
    exportedAt: string;
    locale: Locale;
    checksum: string;
    viewport: {
      width: number;
      height: number;
      dpr: number;
      isFullscreen: boolean;
      isStandalonePwa: boolean;
    } | null;
    userAgent: string;
  };
  match: {
    mode: 'campaign' | 'couch_mp' | 'solo';
    campaignMissionId: string | null;
    campaignStage: number | null;
    localPlayerId: number;
    seatNations: Record<string, string>;
    seats: Array<{
      playerId: number;
      kind: string;
      nation: string;
      team: number;
      difficulty?: string;
    }>;
    mapWidth: number;
    mapHeight: number;
    mapSeed: number | null;
    difficulty: string;
    loadedFromSave: boolean;
    tick: number;
    gameTime: number;
    gameSpeed: number;
    isPaused: boolean;
    outcome: 'playing' | 'victory' | 'defeat';
    camera: {
      x: number;
      y: number;
      zoom: number;
      centerTile: { x: number; y: number } | null;
    } | null;
    viewCuller: {
      center: { x: number; y: number };
      radius: number;
    };
  };
  actionLog: {
    totalRecorded: number;
    droppedCount: number;
    entries: DebugActionEntry[];
  };
  diagnostics: {
    freeSettlers: number;
    housingUsed: number;
    housingCap: number;
    unitCountsByState: {
      totalAlive: number;
      idle: number;
      moving: number;
      working: number;
      fighting: number;
      dying: number;
      garrisoned: number;
      insideBuilding: number;
    };
    suspiciousUnits: SuspiciousUnitDiagnostic[];
    constructionSites: ConstructionSiteDiagnostic[];
    activeDemands: Array<{
      buildingIndex: number;
      type: number;
      resourceName: string;
      amount: number;
      targetX: number;
      targetY: number;
      priority: number;
      isConstruction: boolean;
    }>;
    groundItemsSummary: {
      total: number;
      reserved: number;
      unreserved: number;
      byResource: Record<string, { total: number; reserved: number }>;
    };
    resourcesByPlayer: Record<string, Record<string, number>>;
    recentAlerts: Array<{
      id: number;
      category: string;
      code?: string;
      title: string;
      detail: string;
      x: number;
      y: number;
      tick: number;
    }>;
    errorCount: number;
  };
  snapshot: {
    buildings: Array<{
      index: number;
      kind: number;
      kindName: string;
      ownerId: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
      constructionProgress: number;
      isActive: boolean;
      targetPaused: boolean;
      status: string;
      assignedSettlers: number[];
      garrisonUnitIds: number[];
      workArea: { x: number; y: number } | null;
      inputBuffer: Record<string, number>;
      productionCounter: number;
      activelyProducing: boolean;
      workerInside: boolean;
    }>;
    units: Array<{
      id: number;
      kind: number;
      kindName: string;
      ownerId: number;
      x: number;
      y: number;
      hp: number;
      state: number;
      stateName: string;
      assignedBuilding: number | null;
      constructionRole: 'digger' | 'builder' | 'carrier' | null;
      constructionTargetSite: number | null;
      carrying: { resource: number; resourceName: string; amount: number } | null;
      logisticsTargetItemId: number | null;
      logisticsTargetBuildingIndex: number | null;
      pathLen: number;
      pathGoal: { x: number; y: number } | null;
      workPhase: string;
      workTool: string | null;
      workTimer: number;
      isInsideBuilding: boolean;
      garrisonBuildingIndex: number | null;
      specialistMission: string | null;
      dyingTimer: number | null;
    }>;
    groundItems: Array<{
      id: number;
      type: number;
      typeName: string;
      x: number;
      y: number;
      isReserved: boolean;
    }>;
    roads: {
      stoneCount: number;
      dirtCount: number;
    };
    geologist: {
      discoveredVeinsCount: number;
      surveyedTilesCount: number;
    };
    diplomacy: ReturnType<GameLoop['diplomacy']['serialize']>;
    matchStats: ReturnType<GameLoop['matchStats']['serialize']>;
  };
  recentLogs: LogEntry[];
}

export interface BuildDebugDumpInput {
  loop: GameLoop;
  actionRecorder: ActionRecorder;
  recentLogs: LogEntry[];
  assetVersion: string;
  locale: Locale;
  mode: 'campaign' | 'couch_mp' | 'solo';
  seats: Array<{
    playerId: number;
    kind: string;
    nation: string;
    team: number;
    difficulty?: string;
  }>;
  mapSeed: number | null;
  loadedFromSave: boolean;
  outcome: 'playing' | 'victory' | 'defeat';
  camera?: {
    x: number;
    y: number;
    zoom: number;
    centerTile: { x: number; y: number } | null;
  } | null;
  viewport?: {
    width: number;
    height: number;
    dpr: number;
    isFullscreen: boolean;
    isStandalonePwa: boolean;
  } | null;
  userAgent?: string;
  exportedAt?: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function sanitizeValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? round2(value) : String(value);
  if (t === 'bigint') return String(value);
  if (t === 'function') return undefined;
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (t !== 'object') return String(value);
  if (depth >= 4) return '[MaxDepth]';
  const obj = value as object;
  if (seen.has(obj)) return '[Circular]';
  seen.add(obj);
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => sanitizeValue(item, depth + 1, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
    const clean = sanitizeValue(v, depth + 1, seen);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

function sanitizePayload(payload: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!payload) return undefined;
  return sanitizeValue(payload, 0) as Record<string, unknown>;
}

function enumUnitKindName(kind: UnitKind): string {
  return UnitKind[kind] ?? `UnitKind(${kind})`;
}

function enumUnitStateName(state: UnitState): string {
  return UnitState[state] ?? `UnitState(${state})`;
}

function formatGameTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export class ActionRecorder {
  private entries: DebugActionEntry[] = [];
  private nextSeq = 1;
  private droppedCount = 0;

  constructor(private readonly maxEntries = DEFAULT_MAX_ACTIONS) {}

  record(input: Omit<DebugActionEntry, 'seq' | 'at'> & { at?: string }): DebugActionEntry {
    const entry: DebugActionEntry = {
      seq: this.nextSeq++,
      tick: input.tick,
      gameTime: round2(input.gameTime),
      at: input.at ?? new Date().toISOString(),
      source: input.source,
      ownerId: input.ownerId,
      type: input.type,
      ...(input.payload !== undefined ? { payload: sanitizePayload(input.payload) } : {}),
      ...(input.result !== undefined ? { result: input.result } : {}),
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      const overflow = this.entries.length - this.maxEntries;
      this.entries.splice(0, overflow);
      this.droppedCount += overflow;
    }
    return entry;
  }

  getEntries(): DebugActionEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  getCount(): number {
    return this.entries.length;
  }

  getDroppedCount(): number {
    return this.droppedCount;
  }

  clear(): void {
    this.entries = [];
    this.droppedCount = 0;
  }
}

export function buildDebugDump(input: BuildDebugDumpInput): GameDebugDump {
  const { loop, actionRecorder, recentLogs } = input;
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const localId = loop.localPlayerId;
  const economy = loop.economy;
  const sitesMap = loop.constructionManager.sites;
  const groundItemsRaw = economy.logistics.getItems();

  const checksum = computeStateChecksum({
    ticks: loop.state.ticks,
    resources: economy.resources,
    buildings: economy.buildings,
    units: loop.unitManager.units,
  });

  // Output item counts per building tile for accurate BuildingHealthStatus
  const tileItemCounts = new Map<string, number>();
  for (const it of groundItemsRaw) {
    const key = `${Math.round(it.x)},${Math.round(it.y)}`;
    tileItemCounts.set(key, (tileItemCounts.get(key) ?? 0) + 1);
  }

  // Unit state summary & suspicious unit detector
  const unitCountsByState = {
    totalAlive: 0,
    idle: 0,
    moving: 0,
    working: 0,
    fighting: 0,
    dying: 0,
    garrisoned: 0,
    insideBuilding: 0,
  };
  const suspiciousUnits: SuspiciousUnitDiagnostic[] = [];

  const unitSnapshots = loop.unitManager.units.map((u) => {
    const pathLen = u.path ? u.path.len() : 0;
    const goal = u.path?.goal();
    const withinView = loop.viewCuller.isWithinView(Math.floor(u.x), Math.floor(u.y));
    const carrying = u.carrying
      ? {
          resource: u.carrying.resource as number,
          resourceName: resourceName(u.carrying.resource),
          amount: u.carrying.amount,
        }
      : null;

    if (u.dyingTimer !== null) {
      unitCountsByState.dying++;
    } else if (u.isAlive()) {
      unitCountsByState.totalAlive++;
      if (u.state === UnitState.Idle) unitCountsByState.idle++;
      else if (u.state === UnitState.Moving) unitCountsByState.moving++;
      else if (u.state === UnitState.Working) unitCountsByState.working++;
      else if (u.state === UnitState.Fighting) unitCountsByState.fighting++;
      if (u.isGarrisoned()) unitCountsByState.garrisoned++;
      if (u.isInsideBuilding) unitCountsByState.insideBuilding++;

      const reasons: SuspiciousUnitReason[] = [];
      const isCivilian = u.kind === UnitKind.Settler || u.kind === UnitKind.Worker;
      if (
        isCivilian &&
        u.assignedBuilding === null &&
        u.constructionRole === null &&
        u.state !== UnitState.Idle &&
        pathLen === 0
      ) {
        reasons.push('free_but_not_idle');
      }
      if (
        u.constructionRole !== null &&
        (u.constructionTargetSite === null || !sitesMap.has(u.constructionTargetSite))
      ) {
        reasons.push('orphaned_construction_role');
      }
      if (carrying !== null && u.assignedBuilding === null && u.logisticsTargetBuildingIndex === null) {
        reasons.push('orphaned_carrier');
      }
      if (
        u.isInsideBuilding &&
        u.assignedBuilding === null &&
        u.specialistMission !== 'idle_in_castle'
      ) {
        reasons.push('inside_without_building');
      }

      if (reasons.length > 0) {
        suspiciousUnits.push({
          id: u.id,
          kind: u.kind,
          kindName: enumUnitKindName(u.kind),
          ownerId: u.ownerId,
          x: round2(u.x),
          y: round2(u.y),
          state: u.state,
          stateName: enumUnitStateName(u.state),
          reasons,
          assignedBuilding: u.assignedBuilding,
          constructionRole: u.constructionRole,
          constructionTargetSite: u.constructionTargetSite,
          carrying,
          logisticsTargetItemId: u.logisticsTargetItemId,
          logisticsTargetBuildingIndex: u.logisticsTargetBuildingIndex,
          pathLen,
          isInsideBuilding: Boolean(u.isInsideBuilding),
          specialistMission: u.specialistMission ?? null,
          withinView,
        });
      }
    }

    return {
      id: u.id,
      kind: u.kind as number,
      kindName: enumUnitKindName(u.kind),
      ownerId: u.ownerId,
      x: round2(u.x),
      y: round2(u.y),
      hp: round2(u.hp),
      state: u.state as number,
      stateName: enumUnitStateName(u.state),
      assignedBuilding: u.assignedBuilding,
      constructionRole: u.constructionRole,
      constructionTargetSite: u.constructionTargetSite,
      carrying,
      logisticsTargetItemId: u.logisticsTargetItemId,
      logisticsTargetBuildingIndex: u.logisticsTargetBuildingIndex,
      pathLen,
      pathGoal: goal ? { x: goal.x, y: goal.y } : null,
      workPhase: u.workPhase,
      workTool: u.workTool ?? null,
      workTimer: u.workTimer,
      isInsideBuilding: Boolean(u.isInsideBuilding),
      garrisonBuildingIndex: u.garrisonBuildingIndex ?? null,
      specialistMission: u.specialistMission ?? null,
      dyingTimer: u.dyingTimer !== null ? round2(u.dyingTimer) : null,
    };
  });

  // Construction site diagnostics
  const constructionSites: ConstructionSiteDiagnostic[] = [];
  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress >= 1.0) continue;
    const site = sitesMap.get(b.index) ?? null;
    const required = site ? site.requiredMaterials : [];
    const deliveredMap: Record<string, number> = {};
    for (const c of required) {
      const rName = resourceName(c.resource);
      deliveredMap[rName] = site
        ? Math.max(site.deliveredMaterials[c.resource as number] ?? 0, b.inputBuffer[c.resource as number] ?? 0)
        : (b.inputBuffer[c.resource as number] ?? 0);
    }
    const allMaterialsDelivered =
      required.length > 0 &&
      required.every((c) => (b.inputBuffer[c.resource as number] ?? 0) >= c.amount);
    const builderUnit =
      site && site.builderAssigned !== null ? loop.unitManager.getUnit(site.builderAssigned) ?? null : null;
    const adj = site?.builderAdjacentTile ?? null;
    constructionSites.push({
      buildingIndex: b.index,
      kind: b.kind as number,
      kindName: buildingName(b.kind),
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      progress: round2(b.constructionProgress),
      siteRegistered: site !== null,
      phase: site ? site.phase : 'unregistered',
      needsDigging: site ? site.needsDigging : false,
      diggingProgress: site ? round2(site.diggingProgress) : 0,
      diggerAssigned: site ? site.diggerAssigned : null,
      builderAssigned: site ? site.builderAssigned : null,
      builderAdjacentTile: adj ? { x: adj.x, y: adj.y } : null,
      builderAdjacentPassable: adj ? Pathfinder.isPassable(loop.map, adj.x, adj.y) : null,
      dropoffTile: site?.dropoffTile ? { x: site.dropoffTile.x, y: site.dropoffTile.y } : null,
      builderInfo: builderUnit
        ? {
            id: builderUnit.id,
            x: round2(builderUnit.x),
            y: round2(builderUnit.y),
            state: builderUnit.state as number,
            stateName: enumUnitStateName(builderUnit.state),
            hasPath: Boolean(builderUnit.path && !builderUnit.path.isEmpty()),
            pathLen: builderUnit.path ? builderUnit.path.len() : 0,
            withinView: loop.viewCuller.isWithinView(Math.floor(builderUnit.x), Math.floor(builderUnit.y)),
          }
        : null,
      requiredMaterials: required.map((c) => ({
        resource: c.resource as number,
        resourceName: resourceName(c.resource),
        amount: c.amount,
      })),
      deliveredMaterials: deliveredMap,
      allMaterialsDelivered,
    });
  }

  // Ground items summary
  const byResource: Record<string, { total: number; reserved: number }> = {};
  let reservedTotal = 0;
  const groundItems = groundItemsRaw.map((it) => {
    const tName = resourceName(it.type);
    if (!byResource[tName]) byResource[tName] = { total: 0, reserved: 0 };
    byResource[tName].total++;
    if (it.isReserved) {
      byResource[tName].reserved++;
      reservedTotal++;
    }
    return {
      id: it.id,
      type: it.type as number,
      typeName: tName,
      x: round2(it.x),
      y: round2(it.y),
      isReserved: it.isReserved,
    };
  });

  // Active logistics demands
  const activeDemands = economy.logistics.getDemands().map((d) => ({
    buildingIndex: d.buildingIndex,
    type: d.type as number,
    resourceName: resourceName(d.type),
    amount: d.amount,
    targetX: d.x,
    targetY: d.y,
    priority: d.priority ?? 3,
    isConstruction: Boolean(d.isConstruction),
  }));

  // Per-player stockpiles
  const playerIds = new Set<number>([localId]);
  for (const s of input.seats) playerIds.add(s.playerId);
  for (const b of economy.buildings) {
    if (b.ownerId > 0) playerIds.add(b.ownerId);
  }
  const resourcesByPlayer: Record<string, Record<string, number>> = {};
  for (const pid of Array.from(playerIds).sort((a, b) => a - b)) {
    const stock: Record<string, number> = {};
    for (const r of ALL_RESOURCES) {
      stock[resourceName(r)] = economy.getResource(r, pid);
    }
    resourcesByPlayer[`player_${pid}`] = stock;
  }

  // Buildings snapshot
  const buildings = economy.buildings
    .filter((b) => b.hp > 0)
    .map((b) => {
      const nonZeroInputs: Record<string, number> = {};
      for (const r of ALL_RESOURCES) {
        const amt = b.inputBuffer[r as number] ?? 0;
        if (amt > 0) nonZeroInputs[resourceName(r)] = amt;
      }
      const pileCount = tileItemCounts.get(`${Math.round(b.x)},${Math.round(b.y)}`) ?? 0;
      const availableTools = economy.getResource(ResourceType.Tools, b.ownerId);
      return {
        index: b.index,
        kind: b.kind as number,
        kindName: buildingName(b.kind),
        ownerId: b.ownerId,
        x: b.x,
        y: b.y,
        hp: round2(b.hp),
        maxHp: b.maxHp,
        constructionProgress: round2(b.constructionProgress),
        isActive: b.isActive,
        targetPaused: Boolean(b.targetPaused),
        status: evaluateBuildingStatus(b, pileCount, 8, availableTools),
        assignedSettlers: [...b.assignedSettlers],
        garrisonUnitIds: [...(b.garrisonUnitIds ?? [])],
        workArea:
          typeof b.workCenterX === 'number' && typeof b.workCenterY === 'number'
            ? { x: b.workCenterX, y: b.workCenterY }
            : null,
        inputBuffer: nonZeroInputs,
        productionCounter: b.productionCounter,
        activelyProducing: Boolean(b.activelyProducing),
        workerInside: Boolean(b.workerInside),
      };
    });

  // Roads summary
  const roadState = loop.roadNetwork.serialize();
  let stoneCount = 0;
  let dirtCount = 0;
  for (const [, , wear] of roadState.wear) {
    if (wear >= PACKED_ROAD_WEAR_THRESHOLD) stoneCount++;
    else if (wear >= FOOTPATH_VISIBLE_WEAR) dirtCount++;
  }

  // Recent alerts
  const recentAlerts = loop.alertInbox
    .getAlerts()
    .slice(0, 30)
    .map((a) => ({
      id: a.id,
      category: a.category,
      code: a.code,
      title: a.title,
      detail: a.detail,
      x: a.x,
      y: a.y,
      tick: a.tick,
    }));

  const seatNations: Record<string, string> = {};
  for (const [k, v] of Object.entries(loop.seatNations)) {
    seatNations[k] = v;
  }

  const errorCount = recentLogs.filter(
    (entry) => entry.level === LogLevel.ERROR || entry.level === LogLevel.FATAL,
  ).length;

  const entries = actionRecorder.getEntries();

  return {
    meta: {
      schemaVersion: DEBUG_DUMP_SCHEMA_VERSION,
      app: 'Settlers Couch Edition (SCE)',
      assetVersion: input.assetVersion,
      exportedAt,
      locale: input.locale,
      checksum,
      viewport: input.viewport ?? null,
      userAgent: input.userAgent ?? '',
    },
    match: {
      mode: input.mode,
      campaignMissionId: loop.campaignState?.missionId ?? null,
      campaignStage: loop.campaignState ? loop.campaignState.stageIndex + 1 : null,
      localPlayerId: localId,
      seatNations,
      seats: input.seats.map((s) => ({ ...s })),
      mapWidth: loop.map.width,
      mapHeight: loop.map.height,
      mapSeed: input.mapSeed,
      difficulty: loop.enemyAI.getDifficulty(),
      loadedFromSave: input.loadedFromSave,
      tick: loop.state.ticks,
      gameTime: round2(loop.state.gameTime),
      gameSpeed: loop.state.gameSpeed,
      isPaused: loop.state.isPaused,
      outcome: input.outcome,
      camera: input.camera ?? null,
      viewCuller: {
        center: { x: round2(loop.viewCuller.center.x), y: round2(loop.viewCuller.center.y) },
        radius: loop.viewCuller.radius,
      },
    },
    actionLog: {
      totalRecorded: entries.length + actionRecorder.getDroppedCount(),
      droppedCount: actionRecorder.getDroppedCount(),
      entries,
    },
    diagnostics: {
      freeSettlers: loop.getFreeSettlerCount(localId),
      housingUsed: loop.unitManager
        .getAliveUnits()
        .filter((u) => u.ownerId === localId && (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker))
        .length,
      housingCap: loop.getHousingCap(localId),
      unitCountsByState,
      suspiciousUnits,
      constructionSites,
      activeDemands,
      groundItemsSummary: {
        total: groundItems.length,
        reserved: reservedTotal,
        unreserved: groundItems.length - reservedTotal,
        byResource,
      },
      resourcesByPlayer,
      recentAlerts,
      errorCount,
    },
    snapshot: {
      buildings,
      units: unitSnapshots,
      groundItems,
      roads: { stoneCount, dirtCount },
      geologist: {
        discoveredVeinsCount: loop.geologist.getDiscoveredVeins().length,
        surveyedTilesCount: loop.geologist.getSurveyedTiles().length,
      },
      diplomacy: loop.diplomacy.serialize(),
      matchStats: loop.matchStats.serialize(),
    },
    recentLogs: recentLogs.map((l) => ({ ...l })),
  };
}

export function formatDebugDumpFilename(dump: GameDebugDump): string {
  const iso = dump.meta.exportedAt;
  const digits = iso.replace(/\D/g, '');
  const ymd = digits.slice(0, 8) || '00000000';
  const hms = digits.slice(8, 14) || '000000';
  const tick = Math.max(0, Math.floor(dump.match.tick));
  return `sce-debug-dump-${ymd}-${hms}-t${tick}.json`;
}

export function serializeDebugDump(dump: GameDebugDump): string {
  return JSON.stringify(dump, null, 2);
}

function summarizeAction(e: DebugActionEntry): string {
  const parts = [`t${e.tick}`, `p${e.ownerId ?? '-'}`, e.type];
  if (e.payload) {
    const brief = e.payload.kindName ?? e.payload.resourceName ?? e.payload.buildingIndex ?? e.payload.slot;
    if (brief !== undefined) parts.push(String(brief));
    if (typeof e.payload.x === 'number' && typeof e.payload.y === 'number') {
      parts.push(`(${e.payload.x},${e.payload.y})`);
    }
  }
  if (e.result) parts.push(`[${e.result}]`);
  return parts.join(' | ');
}

export function buildGitHubIssueUrl(
  dump: GameDebugDump,
  filename: string,
  locale: Locale = 'en',
): string {
  const isDe = locale === 'de';
  const nation = dump.match.seatNations[String(dump.match.localPlayerId)] ?? 'unknown';
  const readySites = dump.diagnostics.constructionSites.filter((s) => s.allMaterialsDelivered);
  const title = isDe
    ? `[Bug] SCE ${dump.meta.assetVersion} (Tick ${dump.match.tick}, ${dump.match.mode})`
    : `[Bug] SCE ${dump.meta.assetVersion} (Tick ${dump.match.tick}, ${dump.match.mode})`;

  const errLines = dump.recentLogs
    .filter((l) => l.level === LogLevel.ERROR || l.level === LogLevel.FATAL)
    .slice(-3)
    .map((l) => `- [${l.levelName}] ${l.category}: ${l.message.slice(0, 140)}`);

  const lastActions = dump.actionLog.entries.slice(-10).map(summarizeAction);

  const vp = dump.meta.viewport
    ? `${dump.meta.viewport.width}x${dump.meta.viewport.height} @${dump.meta.viewport.dpr}x`
    : 'n/a';

  const siteSummary =
    dump.diagnostics.constructionSites.length === 0
      ? isDe
        ? 'keine aktiven'
        : 'none active'
      : `${dump.diagnostics.constructionSites.length} (${readySites.length} ${isDe ? 'mit vollem Material' : 'materials ready'})`;

  const lines: string[] = isDe
    ? [
        '## Problembeschreibung',
        '<!-- Bitte kurz beschreiben, was passiert ist und was erwartet wurde -->',
        '',
        '## Debug-Dump anhängen',
        `Bitte die automatisch heruntergeladene Datei \`${filename}\` hier per Drag & Drop (oder Büroklammer auf dem Handy) anhängen.`,
        '',
        '## Spiel-Zusammenfassung',
        `- **Version:** \`${dump.meta.assetVersion}\` (Checksum \`${dump.meta.checksum}\`)`,
        `- **Modus:** ${dump.match.mode}${dump.match.campaignMissionId ? ` (${dump.match.campaignMissionId})` : ''} | **Nation:** ${nation}`,
        `- **Karte:** ${dump.match.mapWidth}×${dump.match.mapHeight} | **Seed:** ${dump.match.mapSeed ?? 'n/a'} | **Tick:** ${dump.match.tick} (${formatGameTime(dump.match.gameTime)})`,
        `- **Viewport:** ${vp}`,
        `- **Siedler:** ${dump.diagnostics.freeSettlers} frei | Wohnraum ${dump.diagnostics.housingUsed}/${dump.diagnostics.housingCap}`,
        `- **Baustellen:** ${siteSummary}`,
        `- **Auffällige Einheiten:** ${dump.diagnostics.suspiciousUnits.length} | **Fehler-Logs:** ${dump.diagnostics.errorCount} | **Aktionen:** ${dump.actionLog.totalRecorded}`,
      ]
    : [
        '## Description',
        '<!-- Please briefly describe what happened and what you expected -->',
        '',
        '## Attach Debug Dump',
        `Please attach the automatically downloaded file \`${filename}\` here via drag & drop (or the paperclip button on mobile).`,
        '',
        '## Match Summary',
        `- **Version:** \`${dump.meta.assetVersion}\` (Checksum \`${dump.meta.checksum}\`)`,
        `- **Mode:** ${dump.match.mode}${dump.match.campaignMissionId ? ` (${dump.match.campaignMissionId})` : ''} | **Nation:** ${nation}`,
        `- **Map:** ${dump.match.mapWidth}×${dump.match.mapHeight} | **Seed:** ${dump.match.mapSeed ?? 'n/a'} | **Tick:** ${dump.match.tick} (${formatGameTime(dump.match.gameTime)})`,
        `- **Viewport:** ${vp}`,
        `- **Settlers:** ${dump.diagnostics.freeSettlers} free | Housing ${dump.diagnostics.housingUsed}/${dump.diagnostics.housingCap}`,
        `- **Construction sites:** ${siteSummary}`,
        `- **Suspicious units:** ${dump.diagnostics.suspiciousUnits.length} | **Error logs:** ${dump.diagnostics.errorCount} | **Actions:** ${dump.actionLog.totalRecorded}`,
      ];

  if (errLines.length > 0) {
    lines.push('', isDe ? '### Letzte Fehler' : '### Recent Errors', ...errLines);
  }

  if (lastActions.length > 0) {
    lines.push(
      '',
      isDe ? '### Letzte Aktionen' : '### Recent Actions',
      '```text',
      ...lastActions,
      '```',
    );
  }

  let body = lines.join('\n');
  if (body.length > MAX_ISSUE_BODY_CHARS) {
    body = `${body.slice(0, MAX_ISSUE_BODY_CHARS - 24)}\n\n...(gekürzt / truncated)`;
  }

  const params = new URLSearchParams();
  params.set('labels', 'bug');
  params.set('title', title);
  params.set('body', body);
  return `${GITHUB_ISSUES_NEW_URL}?${params.toString()}`;
}
