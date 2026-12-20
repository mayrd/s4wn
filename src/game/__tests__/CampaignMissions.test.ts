/**
 * Unit tests for Settlers II-inspired Campaign Chapters I & II
 *
 * @jest-environment jsdom
 */

import {
  areDecorationsUnlockedInCampaign,
  createCampaignMatch,
  evaluateCampaignOutcome,
  evaluateCampaignProgress,
  getBuildingUnlockStage,
  isBuildingUnlockedInCampaign,
  loadCompletedCampaignIds,
  markCampaignCompleted,
  CAMPAIGN_PROGRESS_KEY,
} from '../CampaignMissions';
import { BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../../economy/types';
import { UnitKind, UnitStance } from '../types';
import { GameLoop } from '../GameLoop';

function addCompleteBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId = 1,
) {
  const hp = maxHp(kind);
  const b = {
    index: loop.economy.nextBuildingIndex++,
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
    garrisonUnitIds: [] as number[],
  };
  loop.economy.buildings.push(b);
  return b;
}

describe('Settlers II Campaign — Chapter I (The Beginning)', () => {
  test('starts peacefully with 0 enemies, neutral gate, guaranteed mountain veins, and no premature victory', () => {
    const loop = createCampaignMatch('c1_beginning');

    expect(loop.map.width).toBe(56);
    expect(loop.disableEnemyAI).toBe(true);
    expect(loop.aiControllers).toHaveLength(0);

    const enemies = loop.economy.buildings.filter((b) => b.ownerId !== 1);
    const enemyUnits = loop.unitManager.getAliveUnits().filter((u) => u.ownerId !== 1);
    expect(enemies).toHaveLength(0);
    expect(enemyUnits).toHaveLength(0);

    expect(loop.portalGate).not.toBeNull();
    expect(loop.portalGate!.x).toBe(41);
    expect(loop.portalGate!.y).toBe(41);
    expect(loop.portalGate!.ownerId).toBe(0);
    expect(loop.portalGate!.captured).toBe(false);

    // Guaranteed mineral deposits on central ridge
    const veins = loop.geologist.getAllVeins();
    expect(veins.some((v) => v.x === 27 && v.y === 22 && v.resource === ResourceType.Coal)).toBe(true);
    expect(veins.some((v) => v.x === 29 && v.y === 22 && v.resource === ResourceType.IronOre)).toBe(true);
    expect(veins.some((v) => v.x === 28 && v.y === 24 && v.resource === ResourceType.Gold)).toBe(true);

    // Must NOT win immediately even though there are 0 enemies
    expect(evaluateCampaignOutcome(loop, 1)).toBe('playing');

    // Run 30 ticks without claiming gate — still playing
    for (let i = 0; i < 30; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(evaluateCampaignOutcome(loop, 1)).toBe('playing');
  });

  test('unlocks buildings monotonically across all 5 learning stages', () => {
    const loop = createCampaignMatch('c1_beginning');

    // Stage 1: only Woodcutter, Forester, Sawmill
    expect(loop.campaignState!.stageIndex).toBe(0);
    expect(isBuildingUnlockedInCampaign(BuildingType.Woodcutter, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Forester, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Sawmill, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(false);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(false);

    expect(getBuildingUnlockStage(BuildingType.Woodcutter, 'c1_beginning')).toBe(1);
    expect(getBuildingUnlockStage(BuildingType.Stonecutter, 'c1_beginning')).toBe(2);
    expect(getBuildingUnlockStage(BuildingType.GuardTower, 'c1_beginning')).toBe(3);
    expect(getBuildingUnlockStage(BuildingType.Bakery, 'c1_beginning')).toBe(4);
    expect(getBuildingUnlockStage(BuildingType.Barracks, 'c1_beginning')).toBe(5);

    // Complete Woodcutter + Sawmill -> advances to Stage 2
    const wc = addCompleteBuilding(loop, BuildingType.Woodcutter, 12, 18, 1);
    addCompleteBuilding(loop, BuildingType.Sawmill, 18, 18, 1);
    const p2 = evaluateCampaignProgress(loop)!;
    expect(p2.stageAdvanced).toBe(true);
    expect(p2.snapshot.stageIndex).toBe(1);
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.SmallResidence, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.StorageYard, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loop.campaignState)).toBe(false);

    // Demolishing Woodcutter MUST NOT re-lock Stage 2 buildings
    loop.economy.removeBuilding(wc.index);
    const p2After = evaluateCampaignProgress(loop)!;
    expect(p2After.snapshot.stageIndex).toBe(1);
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loop.campaignState)).toBe(true);

    // Complete Stonecutter + SmallResidence -> Stage 3 unlocks GuardTower
    addCompleteBuilding(loop, BuildingType.Stonecutter, 20, 14, 1);
    addCompleteBuilding(loop, BuildingType.SmallResidence, 14, 21, 1);
    const p3 = evaluateCampaignProgress(loop)!;
    expect(p3.stageAdvanced).toBe(true);
    expect(p3.snapshot.stageIndex).toBe(2);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Farm, loop.campaignState)).toBe(false);

    // Ungarrisoned GuardTower must NOT complete Stage 3
    const gt = addCompleteBuilding(loop, BuildingType.GuardTower, 22, 20, 1);
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(2);

    // Garrison the GuardTower -> Stage 4 unlocks Food & Mines
    const guard = loop.unitManager.spawnUnit(UnitKind.Swordsman, gt.x, gt.y);
    guard.ownerId = 1;
    loop.economy.garrisonUnit(gt.index, guard.id);
    guard.garrison(gt.index);
    const p4 = evaluateCampaignProgress(loop)!;
    expect(p4.stageAdvanced).toBe(true);
    expect(p4.snapshot.stageIndex).toBe(3);
    expect(isBuildingUnlockedInCampaign(BuildingType.Farm, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.CoalMine, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(false);

    // Complete Food + Mine -> Stage 5 unlocks remaining buildings & Decorations
    addCompleteBuilding(loop, BuildingType.Fisherman, 11, 16, 1);
    addCompleteBuilding(loop, BuildingType.CoalMine, 27, 22, 1);
    const p5 = evaluateCampaignProgress(loop)!;
    expect(p5.stageAdvanced).toBe(true);
    expect(p5.snapshot.stageIndex).toBe(4);
    expect(p5.unlockedDecorNow).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Weaponsmith, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Fortress, loop.campaignState)).toBe(true);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(true);
  });

  test('blocks building placement directly on the Ancient Portal Gate and wins when claimed', () => {
    const loop = createCampaignMatch('c1_beginning');
    const gate = loop.portalGate!;

    // Claim territory around the gate via a garrisoned Guard Tower nearby (distance = 4 <= 10)
    const gt = addCompleteBuilding(loop, BuildingType.GuardTower, gate.x - 4, gate.y, 1);
    const guard = loop.unitManager.spawnUnit(UnitKind.Swordsman, gt.x, gt.y);
    guard.ownerId = 1;
    loop.economy.garrisonUnit(gt.index, guard.id);
    guard.garrison(gt.index);

    loop.territoryManager.updateTerritory();
    loop.economy.addResource(ResourceType.Planks, 40, 1);
    loop.economy.addResource(ResourceType.Stone, 40, 1);

    // Even inside player territory, placing a building on top of the gate must fail
    expect(loop.map.get(gate.x, gate.y)!.territory).toBe(1);
    expect(loop.economy.tryPlaceBuilding(BuildingType.SmallResidence, gate.x, gate.y, loop.map, 1)).toBeNull();
    expect(loop.economy.tryPlaceBuilding(BuildingType.Woodcutter, gate.x + 1, gate.y, loop.map, 1)).toBeNull();

    // Advance simulation tick -> portalGate.captured becomes true -> victory!
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(gate.ownerId).toBe(1);
    expect(gate.captured).toBe(true);
    expect(evaluateCampaignOutcome(loop, 1)).toBe('victory');
  });
});

describe('Settlers II Campaign — Chapter II (Neighbor at the Gate)', () => {
  test('unlocks all buildings immediately and places the gate inside a non-attacking Viking territory', () => {
    const loop = createCampaignMatch('c2_neighbor_gate');
    const gate = loop.portalGate!;

    expect(loop.map.width).toBe(72);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Fortress, loop.campaignState)).toBe(true);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(true);

    // Gate starts firmly inside Viking territory (owner 2)
    expect(gate.x).toBe(50);
    expect(gate.y).toBe(50);
    expect(loop.map.get(gate.x, gate.y)!.territory).toBe(2);
    expect(gate.ownerId).toBe(2);
    expect(gate.captured).toBe(false);

    // EnemyAI is configured passive / non-attacking
    expect(loop.aiControllers).toHaveLength(1);
    const behavior = loop.aiControllers[0].getBehaviorOptions();
    expect(behavior.allowRaids).toBe(false);
    expect(behavior.allowExpand).toBe(false);
    expect(behavior.allowInterceptorDispatch).toBe(false);

    const initialEnemyBuildings = loop.economy.buildings.filter((b) => b.ownerId === 2).length;
    const outdoorGuardsStart = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === 2 && !u.isGarrisoned())
      .map((u) => ({ id: u.id, x: u.x, y: u.y }));

    // Tick 1200 ticks: 0 raids, 0 expansion, guards never march toward player base
    for (let i = 0; i < 1200; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(loop.economy.buildings.filter((b) => b.ownerId === 2).length).toBe(initialEnemyBuildings);
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    for (const start of outdoorGuardsStart) {
      const cur = loop.unitManager.getUnit(start.id)!;
      expect(Math.hypot(cur.x - start.x, cur.y - start.y)).toBeLessThan(3);
      expect(cur.stance).toBe(UnitStance.StandGround);
    }
    expect(evaluateCampaignOutcome(loop, 1)).toBe('playing');
  });

  test('capturing the Viking Guard Tower at (46, 51) immediately flips the gate to Player 1 and wins', () => {
    const loop = createCampaignMatch('c2_neighbor_gate');
    const gate = loop.portalGate!;
    const tower = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.GuardTower && b.x === 46 && b.y === 51,
    )!;
    expect(tower).toBeDefined();

    // Simulate capturing the tower by replacing its garrison with a Player 1 soldier
    for (const id of [...(tower.garrisonUnitIds ?? [])]) {
      loop.economy.ungarrisonUnit(tower.index, id);
      loop.unitManager.ungarrisonUnit(id);
    }
    tower.ownerId = 1;
    const capturer = loop.unitManager.spawnUnit(UnitKind.Swordsman, tower.x, tower.y);
    capturer.ownerId = 1;
    loop.economy.garrisonUnit(tower.index, capturer.id);
    capturer.garrison(tower.index);

    loop.territoryManager.updateTerritory();
    loop.update(GameLoop.BASE_TICK_INTERVAL);

    expect(loop.map.get(gate.x, gate.y)!.territory).toBe(1);
    expect(gate.ownerId).toBe(1);
    expect(gate.captured).toBe(true);
    expect(evaluateCampaignOutcome(loop, 1)).toBe('victory');
  });
});

describe('Campaign Save/Load & Progress Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('round-trips Chapter I stage progress and disableEnemyAI through SaveManager', () => {
    const loop = createCampaignMatch('c1_beginning');
    addCompleteBuilding(loop, BuildingType.Woodcutter, 12, 18, 1);
    addCompleteBuilding(loop, BuildingType.Sawmill, 18, 18, 1);
    evaluateCampaignProgress(loop);
    expect(loop.campaignState!.stageIndex).toBe(1);

    expect(loop.save(0, 'romans')).toBe(true);
    const loaded = createCampaignMatch('c2_neighbor_gate');
    expect(loaded.load(0)).toBe(true);

    expect(loaded.campaignState!.missionId).toBe('c1_beginning');
    expect(loaded.campaignState!.stageIndex).toBe(1);
    expect(loaded.disableEnemyAI).toBe(true);
    expect(loaded.portalGate).toEqual({ x: 41, y: 41, ownerId: 0, captured: false });
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loaded.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loaded.campaignState)).toBe(false);
    expect(loaded.economy.blockedLandmark).toEqual({ x: 41, y: 41, radius: 2.3 });
  });

  test('round-trips Chapter II passive AI behavior through SaveManager', () => {
    const loop = createCampaignMatch('c2_neighbor_gate');
    expect(loop.save(0, 'romans')).toBe(true);

    const loaded = createCampaignMatch('c1_beginning');
    expect(loaded.load(0)).toBe(true);

    expect(loaded.campaignState!.missionId).toBe('c2_neighbor_gate');
    expect(loaded.campaignState!.passiveAi).toBe(true);
    expect(loaded.disableEnemyAI).toBe(false);
    expect(loaded.aiControllers).toHaveLength(1);
    expect(loaded.aiControllers[0].getBehaviorOptions().allowRaids).toBe(false);
    expect(loaded.aiControllers[0].getBehaviorOptions().allowExpand).toBe(false);
    expect(loaded.aiControllers[0].getBehaviorOptions().allowInterceptorDispatch).toBe(false);
    expect(loaded.portalGate!.x).toBe(50);
    expect(loaded.portalGate!.y).toBe(50);
  });

  test('persists completed campaign IDs in localStorage', () => {
    expect(loadCompletedCampaignIds()).toEqual([]);
    markCampaignCompleted('c1_beginning');
    markCampaignCompleted('c1_beginning');
    expect(loadCompletedCampaignIds()).toEqual(['c1_beginning']);
    markCampaignCompleted('c2_neighbor_gate');
    expect(JSON.parse(localStorage.getItem(CAMPAIGN_PROGRESS_KEY) ?? '[]')).toEqual([
      'c1_beginning',
      'c2_neighbor_gate',
    ]);
  });
});
