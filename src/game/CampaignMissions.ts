/**
 * S4WN v3 — Settlers II-Inspired Campaign (Chapters I & II)
 *
 * Pure simulation module (zero PixiJS / DOM imports).
 *
 * Chapter I  ("The Beginning"):       Peaceful learning mission (0 enemies) with 5 monotonic
 *                                     building unlock stages; won by claiming the Ancient Gate.
 * Chapter II ("Neighbor at the Gate"): All buildings unlocked; Ancient Gate rests inside a
 *                                     simple, non-attacking Viking AI's territory.
 */

import { Map as GameMap } from './Map';
import { GameLoop } from './GameLoop';
import { BuildingData, Economy, STARTING_TOOLS } from './Economy';
import { BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../economy/types';
import { Terrain, UnitKind, UnitStance } from './types';
import { EnemyAI, EnemyAIBehaviorOptions } from './EnemyAI';
import { spawnHQSpecialists } from './HQSpecialists';

export type CampaignMissionId = 'c1_beginning' | 'c2_neighbor_gate';

export interface PortalGate {
  x: number;
  y: number;
  ownerId: number;
  captured: boolean;
}

export interface CampaignObjectiveItem {
  id: string;
  labelKey: string;
  current: number;
  target: number;
  done: boolean;
}

export interface CampaignStageDefinition {
  stageNumber: number;
  titleKey: string;
  hintKey: string;
  newlyUnlocked: BuildingType[];
  unlocksDecorations?: boolean;
}

export interface CampaignMissionDefinition {
  id: CampaignMissionId;
  order: number;
  titleKey: string;
  subtitleKey: string;
  descKey: string;
  mapSize: number;
  hasEnemy: boolean;
  progressiveUnlocks: boolean;
  gateX: number;
  gateY: number;
  stages: CampaignStageDefinition[];
  nextMissionId: CampaignMissionId | null;
}

export interface CampaignRuntimeState {
  missionId: CampaignMissionId;
  stageIndex: number;
  unlockedBuildings: BuildingType[];
  decorationsUnlocked: boolean;
  passiveAi: boolean;
}

export interface SerializedCampaignState {
  missionId: CampaignMissionId;
  stageIndex: number;
  portalGate: PortalGate;
  passiveAi: boolean;
}

export interface CampaignHudSnapshot {
  missionId: CampaignMissionId;
  missionOrder: number;
  titleKey: string;
  stageIndex: number;
  stageCount: number;
  stageTitleKey: string;
  hintKey: string;
  objectives: CampaignObjectiveItem[];
  unlockedBuildings: BuildingType[] | null;
  decorationsUnlocked: boolean;
  gateX: number;
  gateY: number;
  gateOwnerId: number;
  gateExplored: boolean;
  gateCaptured: boolean;
  nextMissionId: CampaignMissionId | null;
}

export interface CampaignProgressUpdate {
  snapshot: CampaignHudSnapshot;
  stageAdvanced: boolean;
  newlyUnlocked: BuildingType[];
  unlockedDecorNow: boolean;
}

export const PORTAL_LANDMARK_RADIUS = 2.3;
export const CAMPAIGN_PROGRESS_KEY = 's4wn_campaign_progress';

export const PASSIVE_CAMPAIGN_AI_BEHAVIOR: Readonly<EnemyAIBehaviorOptions> = {
  allowRaids: false,
  allowExpand: false,
  allowInterceptorDispatch: false,
  maxGarrisonOverride: 5,
  towerDamageOverride: 6,
};

const FOOD_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  BuildingType.Farm,
  BuildingType.Fisherman,
  BuildingType.Waterworks,
  BuildingType.Mill,
  BuildingType.Bakery,
  BuildingType.Brewery,
  BuildingType.SheepRanch,
  BuildingType.PigRanch,
  BuildingType.GoatRanch,
  BuildingType.GooseRanch,
  BuildingType.Butcher,
]);

const MINE_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.Mine,
]);

const C1_STAGES: CampaignStageDefinition[] = [
  {
    stageNumber: 1,
    titleKey: 'm.campaign.c1.s1.title',
    hintKey: 'm.campaign.c1.s1.hint',
    newlyUnlocked: [
      BuildingType.Woodcutter,
      BuildingType.Forester,
      BuildingType.Sawmill,
    ],
  },
  {
    stageNumber: 2,
    titleKey: 'm.campaign.c1.s2.title',
    hintKey: 'm.campaign.c1.s2.hint',
    newlyUnlocked: [
      BuildingType.Stonecutter,
      BuildingType.SmallResidence,
      BuildingType.StorageYard,
    ],
  },
  {
    stageNumber: 3,
    titleKey: 'm.campaign.c1.s3.title',
    hintKey: 'm.campaign.c1.s3.hint',
    newlyUnlocked: [BuildingType.GuardTower],
  },
  {
    stageNumber: 4,
    titleKey: 'm.campaign.c1.s4.title',
    hintKey: 'm.campaign.c1.s4.hint',
    newlyUnlocked: [
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.Brewery,
      BuildingType.SheepRanch,
      BuildingType.PigRanch,
      BuildingType.GoatRanch,
      BuildingType.GooseRanch,
      BuildingType.Butcher,
      BuildingType.CoalMine,
      BuildingType.IronOreMine,
      BuildingType.GoldMine,
    ],
  },
  {
    stageNumber: 5,
    titleKey: 'm.campaign.c1.s5.title',
    hintKey: 'm.campaign.c1.s5.hint',
    newlyUnlocked: [
      BuildingType.IronSmelter,
      BuildingType.GoldSmelter,
      BuildingType.Toolsmith,
      BuildingType.Weaponsmith,
      BuildingType.MediumResidence,
      BuildingType.Barracks,
      BuildingType.Fortress,
      BuildingType.Vineyard,
      BuildingType.Apiary,
      BuildingType.MeadMaker,
      BuildingType.AgaveFarm,
      BuildingType.Distillery,
    ],
    unlocksDecorations: true,
  },
];

export const CAMPAIGN_MISSIONS: Record<CampaignMissionId, CampaignMissionDefinition> = {
  c1_beginning: {
    id: 'c1_beginning',
    order: 1,
    titleKey: 'm.campaign.c1.title',
    subtitleKey: 'm.campaign.c1.subtitle',
    descKey: 'm.campaign.c1.desc',
    mapSize: 56,
    hasEnemy: false,
    progressiveUnlocks: true,
    gateX: 41,
    gateY: 41,
    stages: C1_STAGES,
    nextMissionId: 'c2_neighbor_gate',
  },
  c2_neighbor_gate: {
    id: 'c2_neighbor_gate',
    order: 2,
    titleKey: 'm.campaign.c2.title',
    subtitleKey: 'm.campaign.c2.subtitle',
    descKey: 'm.campaign.c2.desc',
    mapSize: 72,
    hasEnemy: true,
    progressiveUnlocks: false,
    gateX: 50,
    gateY: 50,
    stages: [
      {
        stageNumber: 1,
        titleKey: 'm.campaign.c2.s1.title',
        hintKey: 'm.campaign.c2.s1.hint',
        newlyUnlocked: [],
        unlocksDecorations: true,
      },
    ],
    nextMissionId: null,
  },
};

export const CAMPAIGN_MISSION_LIST: readonly CampaignMissionDefinition[] = [
  CAMPAIGN_MISSIONS.c1_beginning,
  CAMPAIGN_MISSIONS.c2_neighbor_gate,
];

function paintDisc(
  map: GameMap,
  cx: number,
  cy: number,
  radius: number,
  terrain: Terrain,
  elevation: number,
): void {
  const r2 = radius * radius;
  const rCeil = Math.ceil(radius);
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const t = map.get(cx + dx, cy + dy);
      if (!t) continue;
      t.terrain = terrain;
      t.elevation = elevation;
    }
  }
}

function addBuilding(
  eco: Economy,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
): BuildingData {
  const hp = maxHp(kind);
  const b: BuildingData = {
    index: eco.nextBuildingIndex++,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress: 1.0,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
  };
  eco.buildings.push(b);
  return b;
}

function garrisonSoldier(
  loop: GameLoop,
  building: BuildingData,
  kind: UnitKind,
  ownerId: number,
  stance: UnitStance,
): void {
  const u = loop.unitManager.spawnUnit(kind, building.x, building.y);
  u.ownerId = ownerId;
  u.stance = stance;
  loop.economy.garrisonUnit(building.index, u.id);
  u.garrison(building.index);
}

/** Return cumulative unlocked BuildingType list for a mission/stage, or null if all buildings are unlocked. */
export function getUnlockedBuildingsForStage(
  missionId: CampaignMissionId,
  stageIndex: number,
): BuildingType[] | null {
  const mission = CAMPAIGN_MISSIONS[missionId];
  if (!mission || !mission.progressiveUnlocks) return null;
  const clamped = Math.max(0, Math.min(mission.stages.length - 1, stageIndex));
  const out = new Set<BuildingType>();
  for (let i = 0; i <= clamped; i++) {
    for (const kind of mission.stages[i].newlyUnlocked) {
      out.add(kind);
    }
  }
  return Array.from(out);
}

function areDecorationsUnlockedForStage(missionId: CampaignMissionId, stageIndex: number): boolean {
  const mission = CAMPAIGN_MISSIONS[missionId];
  if (!mission || !mission.progressiveUnlocks) return true;
  const clamped = Math.max(0, Math.min(mission.stages.length - 1, stageIndex));
  for (let i = 0; i <= clamped; i++) {
    if (mission.stages[i].unlocksDecorations) return true;
  }
  return false;
}

export function isBuildingUnlockedInCampaign(
  kind: BuildingType,
  state: CampaignRuntimeState | null,
): boolean {
  if (!state) return true;
  const mission = CAMPAIGN_MISSIONS[state.missionId];
  if (!mission || !mission.progressiveUnlocks) return true;
  return state.unlockedBuildings.includes(kind);
}

export function areDecorationsUnlockedInCampaign(state: CampaignRuntimeState | null): boolean {
  if (!state) return true;
  const mission = CAMPAIGN_MISSIONS[state.missionId];
  if (!mission || !mission.progressiveUnlocks) return true;
  return state.decorationsUnlocked;
}

/** 1-indexed stage in which `kind` becomes available (returns 1 if unlocked immediately). */
export function getBuildingUnlockStage(kind: BuildingType, missionId: CampaignMissionId): number {
  const mission = CAMPAIGN_MISSIONS[missionId];
  if (!mission || !mission.progressiveUnlocks) return 1;
  for (const stage of mission.stages) {
    if (stage.newlyUnlocked.includes(kind)) {
      return stage.stageNumber;
    }
  }
  return mission.stages.length;
}

function buildChapter1Map(): GameMap {
  const size = CAMPAIGN_MISSIONS.c1_beginning.mapSize;
  const map = new GameMap(size, size, 'demo');

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = map.get(x, y);
      if (!t) continue;
      const edgeDist = Math.min(x, y, size - 1 - x, size - 1 - y);
      if (edgeDist <= 1) {
        t.terrain = Terrain.DeepWater;
        t.elevation = -2;
      } else if (edgeDist === 2) {
        t.terrain = Terrain.Water;
        t.elevation = -1;
      } else {
        t.terrain = Terrain.Grass;
        t.elevation = 0;
      }
    }
  }

  // Starting meadow, forests, stone outcrop & fishing bay around Castle (15, 16)
  paintDisc(map, 15, 16, 7, Terrain.Grass, 0);
  paintDisc(map, 10, 20, 4, Terrain.Forest, 0);
  paintDisc(map, 11, 12, 3, Terrain.Forest, 0);
  paintDisc(map, 21, 11, 2.5, Terrain.Mountain, 3);
  paintDisc(map, 9, 16, 2.5, Terrain.Water, -1);
  seedStoneCluster(map, 19, 13);

  // Central ore mountain ridge — eastern side lies just past starting Castle radius 15
  paintDisc(map, 28, 22, 4, Terrain.Mountain, 4);

  // Scenic forest groves leaving a clean open meadow corridor toward Gate (41, 41)
  paintDisc(map, 25, 34, 4, Terrain.Forest, 0);
  paintDisc(map, 35, 29, 3, Terrain.Forest, 0);

  // Clear plateau around Ancient Portal Gate (41, 41)
  paintDisc(map, 41, 41, 4, Terrain.Grass, 0);

  return map;
}

function seedStoneCluster(map: GameMap, cx: number, cy: number): void {
  const offsets: Array<[number, number, 'rock_0' | 'rock_1']> = [
    [0, 0, 'rock_1'],
    [1, 0, 'rock_0'],
    [0, 1, 'rock_0'],
    [-1, 1, 'rock_1'],
    [1, -1, 'rock_0'],
  ];
  for (const [dx, dy, variant] of offsets) {
    const t = map.get(cx + dx, cy + dy);
    if (t && t.terrain === Terrain.Grass) {
      map.worldResources.placeStoneDeposit(cx + dx, cy + dy, 6, variant);
    }
  }
}

function buildChapter2Map(): GameMap {
  const size = CAMPAIGN_MISSIONS.c2_neighbor_gate.mapSize;
  const map = new GameMap(size, size, 'demo');

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = map.get(x, y);
      if (!t) continue;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
    }
  }

  // Scenic central pond with wide open valleys on both sides
  paintDisc(map, 36, 36, 3, Terrain.Water, -1);
  paintDisc(map, 36, 36, 1.5, Terrain.DeepWater, -2);

  // Player 1 starting area around Castle (16, 16)
  paintDisc(map, 16, 16, 7, Terrain.Grass, 0);
  paintDisc(map, 11, 22, 4, Terrain.Forest, 0);
  paintDisc(map, 21, 10, 3.5, Terrain.Forest, 0);
  paintDisc(map, 23, 12, 2.5, Terrain.Mountain, 3);
  paintDisc(map, 10, 15, 2.5, Terrain.Water, -1);
  paintDisc(map, 28, 24, 4, Terrain.Mountain, 4);
  seedStoneCluster(map, 20, 14);

  // Viking neighbor clearing & nearby grove around Castle (58, 58)
  paintDisc(map, 58, 58, 7, Terrain.Grass, 0);
  paintDisc(map, 65, 54, 3.5, Terrain.Forest, 0);

  // Clear meadow around Ancient Portal Gate (50, 50) and Guard Tower (46, 51)
  paintDisc(map, 50, 50, 3, Terrain.Grass, 0);
  paintDisc(map, 46, 51, 3, Terrain.Grass, 0);

  return map;
}

/** Build a ready-to-play GameLoop for Campaign Chapter I or II. */
export function createCampaignMatch(missionId: CampaignMissionId): GameLoop {
  const mission = CAMPAIGN_MISSIONS[missionId];
  const isCh1 = missionId === 'c1_beginning';
  const map = isCh1 ? buildChapter1Map() : buildChapter2Map();
  const loop = new GameLoop(map);

  loop.localPlayerId = 1;
  loop.territoryManager.currentNationId = 1;
  loop.seatNations[1] = 'romans';
  loop.seatNations[2] = 'vikings';
  loop.diplomacy.setTeam(1, 1);

  const eco = loop.economy;
  const stock1 = eco.getStockpile(1);
  stock1.fill(0);
  stock1[ResourceType.Wood] = isCh1 ? 12 : 24;
  stock1[ResourceType.Planks] = isCh1 ? 26 : 24;
  stock1[ResourceType.Stone] = 20;
  stock1[ResourceType.Bread] = 12;
  stock1[ResourceType.Tools] = STARTING_TOOLS;
  stock1[ResourceType.IronIngots] = 4;
  stock1[ResourceType.Coal] = 4;
  stock1[ResourceType.Weapons] = 4;
  stock1[ResourceType.Gold] = 4;
  stock1[ResourceType.Beer] = 2;

  const p1X = isCh1 ? 15 : 16;
  const p1Y = isCh1 ? 16 : 16;
  const p1Castle = addBuilding(eco, BuildingType.Castle, p1X, p1Y, 1);
  // S2×S4 hybrid warfare: all starting soldiers are stationed inside the Castle HQ (0 loose)
  garrisonSoldier(loop, p1Castle, UnitKind.Swordsman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Swordsman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Swordsman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Bowman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Bowman, 1, UnitStance.Defensive);

  for (let i = 0; i < 3; i++) {
    eco.logistics.spawnItem(ResourceType.Planks, p1X - 2, p1Y - 1);
    eco.logistics.spawnItem(ResourceType.Stone, p1X - 1, p1Y - 2);
  }

  if (isCh1) {
    // Guaranteed mineral veins on the central ridge (28, 22)
    loop.geologist.ensureVein(26, 22, ResourceType.Coal, 3);
    loop.geologist.ensureVein(27, 22, ResourceType.Coal, 2);
    loop.geologist.ensureVein(29, 22, ResourceType.IronOre, 2);
    loop.geologist.ensureVein(28, 24, ResourceType.Gold, 2);

    const crew: Array<[UnitKind, number, number]> = [
      [UnitKind.Settler, 2, 1], [UnitKind.Settler, 3, 1], [UnitKind.Settler, 2, 2],
      [UnitKind.Settler, 3, 2], [UnitKind.Settler, 1, 2], [UnitKind.Settler, 1, 3],
      [UnitKind.Settler, 2, 3], [UnitKind.Settler, -1, 2], [UnitKind.Settler, -2, 2],
      [UnitKind.Settler, -2, 1], [UnitKind.Settler, 0, 3], [UnitKind.Settler, -1, 3],
      [UnitKind.Settler, 1, -2], [UnitKind.Settler, 2, -2], [UnitKind.Settler, 3, -2],
      [UnitKind.Settler, -1, -2], [UnitKind.Settler, 0, -2], [UnitKind.Settler, -2, -2],
      [UnitKind.Worker, 2, 0], [UnitKind.Worker, 3, 0], [UnitKind.Worker, -2, 0],
    ];
    for (const [kind, dx, dy] of crew) {
      const u = loop.unitManager.spawnUnit(kind, p1X + dx, p1Y + dy);
      u.ownerId = 1;
      if (u.canFight()) u.stance = UnitStance.Defensive;
    }
    spawnHQSpecialists(loop, p1Castle, 1);

    loop.disableEnemyAI = true;
    loop.aiControllers = [];
  } else {
    // Guaranteed mineral veins on the central-west ridge (28, 24)
    loop.geologist.ensureVein(26, 24, ResourceType.Coal, 3);
    loop.geologist.ensureVein(27, 24, ResourceType.Coal, 2);
    loop.geologist.ensureVein(29, 24, ResourceType.IronOre, 2);
    loop.geologist.ensureVein(28, 26, ResourceType.Gold, 2);

    const crew: Array<[UnitKind, number, number]> = [
      [UnitKind.Settler, 2, 1], [UnitKind.Settler, 3, 1], [UnitKind.Settler, 2, 2],
      [UnitKind.Settler, 3, 2], [UnitKind.Settler, 1, 2], [UnitKind.Settler, 1, 3],
      [UnitKind.Settler, 2, 3], [UnitKind.Settler, -1, 2], [UnitKind.Settler, -2, 2],
      [UnitKind.Settler, -2, 1], [UnitKind.Settler, 0, 3], [UnitKind.Settler, -1, 3],
      [UnitKind.Settler, 1, -2], [UnitKind.Settler, 2, -2], [UnitKind.Settler, 3, -2],
      [UnitKind.Settler, -1, -2], [UnitKind.Settler, 0, -2], [UnitKind.Settler, -2, -2],
      [UnitKind.Worker, 2, 0], [UnitKind.Worker, 3, 0], [UnitKind.Worker, -2, 0],
    ];
    for (const [kind, dx, dy] of crew) {
      const u = loop.unitManager.spawnUnit(kind, p1X + dx, p1Y + dy);
      u.ownerId = 1;
      if (u.canFight()) u.stance = UnitStance.Defensive;
    }
    spawnHQSpecialists(loop, p1Castle, 1);

    // Simple, non-attacking Viking neighbor (Player 2) holding the Ancient Portal Gate
    loop.diplomacy.setTeam(2, 2);
    const p2Castle = addBuilding(eco, BuildingType.Castle, 58, 58, 2);
    garrisonSoldier(loop, p2Castle, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Castle, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Castle, UnitKind.Bowman, 2, UnitStance.StandGround);

    const p2Tower = addBuilding(eco, BuildingType.GuardTower, 46, 51, 2);
    p2Tower.desiredSwordsmen = 2;
    p2Tower.desiredBowmen = 1;
    garrisonSoldier(loop, p2Tower, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Tower, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Tower, UnitKind.Bowman, 2, UnitStance.StandGround);

    // Living scenic Viking village buildings
    addBuilding(eco, BuildingType.Woodcutter, 62, 54, 2);
    addBuilding(eco, BuildingType.Sawmill, 59, 62, 2);
    addBuilding(eco, BuildingType.SmallResidence, 54, 62, 2);
    addBuilding(eco, BuildingType.Farm, 62, 60, 2);

    const isHostile = (a: number, b: number) => loop.diplomacy.isHostile(a, b);
    const passiveAi = new EnemyAI(
      map,
      eco,
      loop.unitManager,
      'easy',
      isHostile,
      2,
      { ...PASSIVE_CAMPAIGN_AI_BEHAVIOR },
    );
    loop.enemyAI = passiveAi;
    loop.aiControllers = [passiveAi];
    loop.disableEnemyAI = false;
  }

  // Register Ancient Portal Gate landmark + campaign runtime state
  const gate: PortalGate = {
    x: mission.gateX,
    y: mission.gateY,
    ownerId: 0,
    captured: false,
  };
  loop.portalGate = gate;
  loop.economy.blockedLandmark = {
    x: gate.x,
    y: gate.y,
    radius: PORTAL_LANDMARK_RADIUS,
  };
  loop.campaignState = {
    missionId,
    stageIndex: 0,
    unlockedBuildings: getUnlockedBuildingsForStage(missionId, 0) ?? [],
    decorationsUnlocked: areDecorationsUnlockedForStage(missionId, 0),
    passiveAi: !isCh1,
  };

  // Initial territory, gate ownership, visibility, housing sync, and first tick
  loop.territoryManager.updateTerritory();
  gate.ownerId = loop.map.get(gate.x, gate.y)?.territory ?? 0;
  gate.captured = gate.ownerId === loop.localPlayerId;
  loop.syncHousingPopulation();
  loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

  return loop;
}

function countCompleted(loop: GameLoop, ownerId: number, pred: (b: BuildingData) => boolean): number {
  let count = 0;
  for (const b of loop.economy.buildings) {
    if (b.ownerId === ownerId && b.hp > 0 && b.constructionProgress >= 1.0 && pred(b)) {
      count++;
    }
  }
  return count;
}

function stageCompleted(loop: GameLoop, stageIndex: number): boolean {
  const localId = loop.localPlayerId;
  if (stageIndex === 0) {
    const wc = countCompleted(loop, localId, (b) => b.kind === BuildingType.Woodcutter);
    const sm = countCompleted(loop, localId, (b) => b.kind === BuildingType.Sawmill);
    return wc >= 1 && sm >= 1;
  }
  if (stageIndex === 1) {
    const st = countCompleted(loop, localId, (b) => b.kind === BuildingType.Stonecutter);
    const res = countCompleted(
      loop,
      localId,
      (b) =>
        b.kind === BuildingType.SmallResidence ||
        b.kind === BuildingType.MediumResidence ||
        b.kind === BuildingType.LargeResidence,
    );
    return st >= 1 && res >= 1;
  }
  if (stageIndex === 2) {
    const gt = countCompleted(
      loop,
      localId,
      (b) => b.kind === BuildingType.GuardTower && (b.garrisonUnitIds?.length ?? 0) >= 1,
    );
    return gt >= 1;
  }
  if (stageIndex === 3) {
    const food = countCompleted(loop, localId, (b) => FOOD_BUILDINGS.has(b.kind));
    const mine = countCompleted(loop, localId, (b) => MINE_BUILDINGS.has(b.kind));
    return food >= 1 && mine >= 1;
  }
  return false;
}

function buildObjectivesForState(loop: GameLoop, state: CampaignRuntimeState): CampaignObjectiveItem[] {
  const localId = loop.localPlayerId;
  const gate = loop.portalGate;
  const gateCaptured = Boolean(gate?.captured);

  if (state.missionId === 'c1_beginning') {
    switch (state.stageIndex) {
      case 0: {
        const wc = countCompleted(loop, localId, (b) => b.kind === BuildingType.Woodcutter);
        const sm = countCompleted(loop, localId, (b) => b.kind === BuildingType.Sawmill);
        return [
          { id: 'wc', labelKey: 'm.campaign.obj.woodcutter', current: Math.min(1, wc), target: 1, done: wc >= 1 },
          { id: 'sm', labelKey: 'm.campaign.obj.sawmill', current: Math.min(1, sm), target: 1, done: sm >= 1 },
        ];
      }
      case 1: {
        const st = countCompleted(loop, localId, (b) => b.kind === BuildingType.Stonecutter);
        const res = countCompleted(
          loop,
          localId,
          (b) =>
            b.kind === BuildingType.SmallResidence ||
            b.kind === BuildingType.MediumResidence ||
            b.kind === BuildingType.LargeResidence,
        );
        return [
          { id: 'st', labelKey: 'm.campaign.obj.stonecutter', current: Math.min(1, st), target: 1, done: st >= 1 },
          { id: 'res', labelKey: 'm.campaign.obj.residence', current: Math.min(1, res), target: 1, done: res >= 1 },
        ];
      }
      case 2: {
        const gt = countCompleted(
          loop,
          localId,
          (b) => b.kind === BuildingType.GuardTower && (b.garrisonUnitIds?.length ?? 0) >= 1,
        );
        return [
          { id: 'gt', labelKey: 'm.campaign.obj.guardTower', current: Math.min(1, gt), target: 1, done: gt >= 1 },
        ];
      }
      case 3: {
        const food = countCompleted(loop, localId, (b) => FOOD_BUILDINGS.has(b.kind));
        const mine = countCompleted(loop, localId, (b) => MINE_BUILDINGS.has(b.kind));
        return [
          { id: 'food', labelKey: 'm.campaign.obj.food', current: Math.min(1, food), target: 1, done: food >= 1 },
          { id: 'mine', labelKey: 'm.campaign.obj.mine', current: Math.min(1, mine), target: 1, done: mine >= 1 },
        ];
      }
      default:
        return [
          { id: 'gate', labelKey: 'm.campaign.obj.claimGate', current: gateCaptured ? 1 : 0, target: 1, done: gateCaptured },
        ];
    }
  }

  // Chapter II: non-gating guided checklist + Portal Gate victory goal
  const barracks = countCompleted(loop, localId, (b) => b.kind === BuildingType.Barracks);
  const soldiers = loop.unitManager
    .getAliveUnits()
    .filter((u) => u.ownerId === localId && u.canFight()).length;
  return [
    { id: 'barracks', labelKey: 'm.campaign.obj.barracks', current: Math.min(1, barracks), target: 1, done: barracks >= 1 },
    { id: 'soldiers', labelKey: 'm.campaign.obj.soldiers', current: Math.min(6, soldiers), target: 6, done: soldiers >= 6 },
    { id: 'gate', labelKey: 'm.campaign.obj.claimGate', current: gateCaptured ? 1 : 0, target: 1, done: gateCaptured },
  ];
}

/**
 * Evaluate live campaign objectives and monotonically advance progressive unlock stages.
 * Returns null if the active GameLoop is not a campaign match.
 */
export function evaluateCampaignProgress(loop: GameLoop): CampaignProgressUpdate | null {
  const state = loop.campaignState;
  const gate = loop.portalGate;
  if (!state || !gate) return null;

  const mission = CAMPAIGN_MISSIONS[state.missionId];
  let stageAdvanced = false;
  const newlyUnlocked: BuildingType[] = [];
  let unlockedDecorNow = false;

  if (mission.progressiveUnlocks) {
    while (state.stageIndex < mission.stages.length - 1 && stageCompleted(loop, state.stageIndex)) {
      state.stageIndex++;
      stageAdvanced = true;
      const stage = mission.stages[state.stageIndex];
      for (const kind of stage.newlyUnlocked) {
        if (!state.unlockedBuildings.includes(kind)) {
          state.unlockedBuildings.push(kind);
          newlyUnlocked.push(kind);
        }
      }
      if (stage.unlocksDecorations && !state.decorationsUnlocked) {
        state.decorationsUnlocked = true;
        unlockedDecorNow = true;
      }
    }
  }

  const stage = mission.stages[Math.min(state.stageIndex, mission.stages.length - 1)];
  const unlockedList = mission.progressiveUnlocks ? [...state.unlockedBuildings] : null;
  const snapshot: CampaignHudSnapshot = {
    missionId: mission.id,
    missionOrder: mission.order,
    titleKey: mission.titleKey,
    stageIndex: state.stageIndex,
    stageCount: mission.stages.length,
    stageTitleKey: stage.titleKey,
    hintKey: stage.hintKey,
    objectives: buildObjectivesForState(loop, state),
    unlockedBuildings: unlockedList,
    decorationsUnlocked: state.decorationsUnlocked,
    gateX: gate.x,
    gateY: gate.y,
    gateOwnerId: gate.ownerId,
    gateExplored: loop.state.showFullMap || loop.map.isExplored(gate.x, gate.y),
    gateCaptured: gate.captured,
    nextMissionId: mission.nextMissionId,
  };

  return { snapshot, stageAdvanced, newlyUnlocked, unlockedDecorNow };
}

/**
 * Campaign victory evaluator:
 * - Defeat if no allied Castle remains.
 * - Victory strictly when the Ancient Portal Gate lies inside the player's territory.
 * - Never triggers premature domination victory on 0 enemies.
 */
export function evaluateCampaignOutcome(
  loop: GameLoop,
  localPlayerId = 1,
): 'playing' | 'victory' | 'defeat' {
  const alliedCastleAlive = loop.economy.buildings.some(
    (b) =>
      b.kind === BuildingType.Castle &&
      b.hp > 0 &&
      loop.diplomacy.areAllies(localPlayerId, b.ownerId),
  );
  if (!alliedCastleAlive) return 'defeat';
  if (loop.portalGate?.captured) return 'victory';
  return 'playing';
}

export function serializeCampaignState(loop: GameLoop): SerializedCampaignState | undefined {
  if (!loop.campaignState || !loop.portalGate) return undefined;
  return {
    missionId: loop.campaignState.missionId,
    stageIndex: loop.campaignState.stageIndex,
    portalGate: { ...loop.portalGate },
    passiveAi: loop.campaignState.passiveAi,
  };
}

export function restoreCampaignState(loop: GameLoop, data: SerializedCampaignState): void {
  const mission = CAMPAIGN_MISSIONS[data.missionId];
  if (!mission) return;

  const clampedStage = Math.max(0, Math.min(mission.stages.length - 1, data.stageIndex ?? 0));
  loop.campaignState = {
    missionId: data.missionId,
    stageIndex: clampedStage,
    unlockedBuildings: getUnlockedBuildingsForStage(data.missionId, clampedStage) ?? [],
    decorationsUnlocked: areDecorationsUnlockedForStage(data.missionId, clampedStage),
    passiveAi: Boolean(data.passiveAi),
  };

  const gate: PortalGate = {
    x: data.portalGate?.x ?? mission.gateX,
    y: data.portalGate?.y ?? mission.gateY,
    ownerId: data.portalGate?.ownerId ?? 0,
    captured: Boolean(data.portalGate?.captured),
  };
  loop.portalGate = gate;
  loop.economy.blockedLandmark = {
    x: gate.x,
    y: gate.y,
    radius: PORTAL_LANDMARK_RADIUS,
  };

  if (!mission.hasEnemy) {
    loop.disableEnemyAI = true;
    loop.aiControllers = [];
  } else {
    loop.disableEnemyAI = false;
    const isHostile = (a: number, b: number) => loop.diplomacy.isHostile(a, b);
    const behavior = data.passiveAi ? { ...PASSIVE_CAMPAIGN_AI_BEHAVIOR } : {};
    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager, 'easy', isHostile, 2, behavior);
    loop.enemyAI = ai;
    loop.aiControllers = [ai];
  }
}

export function loadCompletedCampaignIds(): CampaignMissionId[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CAMPAIGN_PROGRESS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (id): id is CampaignMissionId => id === 'c1_beginning' || id === 'c2_neighbor_gate',
    );
  } catch {
    return [];
  }
}

export function markCampaignCompleted(id: CampaignMissionId): CampaignMissionId[] {
  const existing = loadCompletedCampaignIds();
  if (!existing.includes(id)) {
    existing.push(id);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(CAMPAIGN_PROGRESS_KEY, JSON.stringify(existing));
      } catch {
        // ignore quota errors
      }
    }
  }
  return existing;
}
