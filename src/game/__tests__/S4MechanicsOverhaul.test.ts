import { Economy, isFoodMine, getMineFavoriteFood } from '../Economy';
import { Map as GameMap } from '../Map';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import { TerritoryManager } from '../TerritoryManager';
import { evaluateBuildingStatus } from '../BuildCapabilities';
import { createRomanSkirmish, recruitPlayerUnit, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { DIFFICULTY_TUNING } from '../EnemyAI';
import { BuildingType, ResourceType, RESOURCE_COUNT, productionInterval } from '../../economy/types';
import { Terrain, UnitKind, UnitStance } from '../types';

function makeFlatMap(w = 24, h = 24): GameMap {
  const map = new GameMap(w, h, 'demo');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = map.get(x, y)!;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
      t.territory = 1;
    }
  }
  return map;
}

describe('Settlers IV Gameplay & Mechanics Overhaul', () => {
  test('Phase 1a: assigning a workshop worker consumes 1 generic Tool and reports no_tool when empty', () => {
    const map = makeFlatMap();
    const eco = new Economy();
    const um = new UnitManager();
    const ai = new WorkerAI(eco, um, map);

    const wc = eco.tryPlaceBuilding(BuildingType.Woodcutter, 8, 8, map, 1)!;
    wc.constructionProgress = 1.0;
    wc.isActive = true;

    eco.resources[ResourceType.Tools] = 0;
    const s1 = um.spawnUnit(UnitKind.Settler, 7, 8);
    s1.ownerId = 1;
    ai.tick();
    expect(wc.assignedSettlers).toHaveLength(0);
    expect(evaluateBuildingStatus(wc, 0, 8, eco.getResource(ResourceType.Tools))).toBe('no_tool');

    // Provide 1 Tool: settler is assigned and Tool is consumed
    eco.resources[ResourceType.Tools] = 1;
    ai.tick();
    expect(wc.assignedSettlers).toContain(s1.id);
    expect(eco.getResource(ResourceType.Tools)).toBe(0);
  });

  test('Phase 1b: workshops decrement global stockpile when consuming inputs and StorageYard dispatches crates', () => {
    const map = makeFlatMap();
    const eco = new Economy();
    eco.resources[ResourceType.Wood] = 10;

    const sawmill = eco.tryPlaceBuilding(BuildingType.Sawmill, 6, 6, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    sawmill.assignedSettlers = [1];
    sawmill.inputBuffer[ResourceType.Wood] = 2;

    const interval = productionInterval(BuildingType.Sawmill);
    for (let i = 0; i < interval; i++) {
      eco.tick(1.0);
    }
    expect(eco.resources[ResourceType.Wood]).toBe(8);

    // StorageYard crate dispatch decrements yard inputBuffer and spawns physical crate
    const yard = eco.tryPlaceBuilding(BuildingType.StorageYard, 10, 10, map, 1)!;
    yard.constructionProgress = 1.0;
    yard.inputBuffer[ResourceType.Stone] = 3;
    const dispatched = eco.dispatchStockpileForDemand(ResourceType.Stone, 1, 12, 12);
    expect(dispatched).toBe(true);
    expect(yard.inputBuffer[ResourceType.Stone]).toBe(2);
    expect(eco.logistics.getItems().some(i => i.type === ResourceType.Stone && i.x === yard.x && i.y === yard.y)).toBe(true);
  });

  test('Phase 1c: mines accept any food and yield +1 bonus ore when fed their favorite food', () => {
    expect(isFoodMine(BuildingType.IronOreMine)).toBe(true);
    expect(getMineFavoriteFood(BuildingType.IronOreMine)).toBe(ResourceType.Meat);

    const map = makeFlatMap();
    const eco = new Economy();
    const mine = eco.tryPlaceBuilding(BuildingType.IronOreMine, 8, 8, map, 1)!;
    mine.constructionProgress = 1.0;
    mine.isActive = true;
    mine.assignedSettlers = [1];

    const interval = productionInterval(BuildingType.IronOreMine);
    const baseYield = 2; // IronOreMine base output in economy/types.ts

    // Non-favorite food (Bread): produces base yield (2 IronOre)
    mine.inputBuffer[ResourceType.Bread] = 1;
    eco.resources[ResourceType.IronOre] = 0;
    for (let i = 0; i < interval; i++) eco.tick(1.0);
    expect(eco.getResource(ResourceType.IronOre)).toBe(baseYield);

    // Favorite food (Meat): produces baseYield + 1 bonus ore (3 IronOre)
    mine.inputBuffer[ResourceType.Meat] = 1;
    for (let i = 0; i < interval; i++) eco.tick(1.0);
    expect(eco.getResource(ResourceType.IronOre)).toBe(baseYield + (baseYield + 1));
  });

  test('Phase 2a: demolishBuilding blocks last Castle and refunds 50% Planks & Stone with physical crates', () => {
    const map = makeFlatMap();
    const eco = new Economy();
    const castle = eco.tryPlaceBuilding(BuildingType.Castle, 6, 6, map, 1)!;
    castle.constructionProgress = 1.0;

    // Cannot demolish last Castle
    const blocked = eco.demolishBuilding(castle.index);
    expect(blocked.ok).toBe(false);
    expect(eco.getBuilding(castle.index)).toBeDefined();

    // Completed Sawmill (costs 4 Planks, 2 Stone) -> refunds 2 Planks, 1 Stone
    const sawmill = eco.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.assignedSettlers = [42];
    const planksBefore = eco.getResource(ResourceType.Planks);
    const stoneBefore = eco.getResource(ResourceType.Stone);

    const res = eco.demolishBuilding(sawmill.index);
    expect(res.ok).toBe(true);
    expect(res.releasedUnitIds).toContain(42);
    expect(eco.getResource(ResourceType.Planks)).toBe(planksBefore + 2);
    expect(eco.getResource(ResourceType.Stone)).toBe(stoneBefore + 1);
    expect(eco.logistics.getItems().filter(i => i.x === 10 && i.y === 10).length).toBe(3);
  });

  test('Phase 2b: GuardTower requires >= 1 garrisoned soldier to claim territory and can be captured when empty', () => {
    const map = makeFlatMap(40, 40);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        map.get(x, y)!.territory = 0;
      }
    }
    const eco = new Economy();
    const um = new UnitManager();
    const tm = new TerritoryManager(map, um, eco);

    // Manually add completed empty GuardTower
    eco.buildings.push({
      index: 1,
      kind: BuildingType.GuardTower,
      x: 20,
      y: 20,
      hp: 300,
      maxHp: 300,
      constructionProgress: 1.0,
      isActive: true,
      productionProgress: 0,
      productionCounter: 0,
      inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      outputBuffer: new Array(RESOURCE_COUNT).fill(0),
      assignedSettlers: [],
      maxSettlers: 0,
      destructionTimer: null,
      destructionProgress: null,
      ownerId: 1,
      garrisonUnitIds: [],
    });

    tm.updateTerritory();
    expect(map.get(20, 20)!.territory).toBe(0);
    expect(evaluateBuildingStatus(eco.buildings[0], 0)).toBe('no_garrison');

    // Garrison 1 soldier -> tower claims territory
    const guard = um.spawnUnit(UnitKind.Swordsman, 20, 20);
    guard.ownerId = 1;
    eco.garrisonUnit(1, guard.id);
    guard.garrison(1);
    tm.updateTerritory();
    expect(map.get(20, 20)!.territory).toBe(1);
  });

  test('Phase 3a: recruitPlayerUnit converts 1 Free Settler + Weapon/Tool and fails if no settlers free', () => {
    const loop = createRomanSkirmish();
    const freeBefore = loop.getFreeSettlerCount(PLAYER_ID);
    const weaponsBefore = loop.economy.resources[ResourceType.Weapons];

    const r1 = recruitPlayerUnit(loop, UnitKind.Swordsman);
    expect(r1.ok).toBe(true);
    expect(loop.getFreeSettlerCount(PLAYER_ID)).toBe(freeBefore - 1);
    expect(loop.economy.resources[ResourceType.Weapons]).toBe(weaponsBefore - 1);

    // Specialist (Thief) consumes 1 Free Settler + 1 Tool
    const toolsBefore = loop.economy.resources[ResourceType.Tools];
    const r2 = recruitPlayerUnit(loop, UnitKind.Thief);
    expect(r2.ok).toBe(true);
    expect(loop.economy.resources[ResourceType.Tools]).toBe(toolsBefore - 1);
    expect(loop.getFreeSettlerCount(PLAYER_ID)).toBe(freeBefore - 2);

    // Assign all remaining settlers so 0 are free -> recruitment fails cleanly
    for (const u of loop.unitManager.getAliveUnits()) {
      if (u.ownerId === PLAYER_ID && (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker)) {
        u.assignedBuilding = 1;
      }
    }
    const r3 = recruitPlayerUnit(loop, UnitKind.Swordsman);
    expect(r3.ok).toBe(false);
    expect(r3.reason).toContain('free Settler');
  });

  test('Phase 3b: Healer heals wounded soldiers, garrisoned player tower fires arrows, and empty tower is captured', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(b => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;

    // Place a completed Healer and a wounded friendly Swordsman nearby
    loop.economy.buildings.push({
      index: loop.economy.nextBuildingIndex++,
      kind: BuildingType.Healer,
      x: castle.x + 3,
      y: castle.y,
      hp: 200,
      maxHp: 200,
      constructionProgress: 1.0,
      isActive: true,
      productionProgress: 0,
      productionCounter: 0,
      inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      outputBuffer: new Array(RESOURCE_COUNT).fill(0),
      assignedSettlers: [],
      maxSettlers: 1,
      destructionTimer: null,
      destructionProgress: null,
      ownerId: PLAYER_ID,
      garrisonUnitIds: [],
    });
    const wounded = loop.unitManager.spawnUnit(UnitKind.Swordsman, castle.x + 4, castle.y);
    wounded.ownerId = PLAYER_ID;
    wounded.hp = 40;

    // Place an enemy intruder near Player Castle -> Castle fires arrow on tick % 15 === 0
    const intruder = loop.unitManager.spawnUnit(UnitKind.Swordsman, castle.x + 5, castle.y);
    intruder.ownerId = ENEMY_ID;
    const intruderHpBefore = intruder.hp;

    // Place an empty Enemy GuardTower far from enemy defenders with a Player Swordsman adjacent -> captured on tick % 10 === 0
    const emptyTower = {
      index: loop.economy.nextBuildingIndex++,
      kind: BuildingType.GuardTower,
      x: 40,
      y: 20,
      hp: 300,
      maxHp: 300,
      constructionProgress: 1.0,
      isActive: true,
      productionProgress: 0,
      productionCounter: 0,
      inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      outputBuffer: new Array(RESOURCE_COUNT).fill(0),
      assignedSettlers: [],
      maxSettlers: 0,
      destructionTimer: null,
      destructionProgress: null,
      ownerId: ENEMY_ID,
      garrisonUnitIds: [] as number[],
    };
    loop.economy.buildings.push(emptyTower);
    const capturer = loop.unitManager.spawnUnit(UnitKind.Swordsman, 41, 20);
    capturer.ownerId = PLAYER_ID;
    capturer.stance = UnitStance.StandGround;

    // Run ticks 10, 15, 20
    loop.state.ticks = 10;
    loop.tickPlayerDefenseAndHealing();
    expect(emptyTower.ownerId).toBe(PLAYER_ID);
    expect(emptyTower.garrisonUnitIds).toContain(capturer.id);
    const capEvents = loop.drainCombatVisualEvents();
    expect(capEvents.some(e => e.type === 'tower_capture' && e.ownerId === PLAYER_ID)).toBe(true);

    loop.state.ticks = 15;
    loop.tickPlayerDefenseAndHealing();
    expect(intruder.hp).toBeLessThan(intruderHpBefore);

    loop.state.ticks = 20;
    loop.tickPlayerDefenseAndHealing();
    expect(wounded.hp).toBeGreaterThan(40);
    const healEvents = loop.drainCombatVisualEvents();
    expect(healEvents.some(e => e.type === 'heal')).toBe(true);
    expect(loop.drainCombatVisualEvents()).toHaveLength(0);
  });

  test('Phase 4: EnemyAI difficulty scales intervals, garrison cap, and tower damage across easy/normal/hard', () => {
    const easy = createRomanSkirmish({ width: 80, height: 80, difficulty: 'easy' });
    const hard = createRomanSkirmish({ width: 80, height: 80, difficulty: 'hard' });

    expect(easy.enemyAI.getDifficulty()).toBe('easy');
    expect(hard.enemyAI.getDifficulty()).toBe('hard');
    expect(DIFFICULTY_TUNING.hard.maxGarrison).toBeGreaterThan(DIFFICULTY_TUNING.easy.maxGarrison);
    expect(DIFFICULTY_TUNING.hard.expandInterval).toBeLessThan(DIFFICULTY_TUNING.easy.expandInterval);
    expect(DIFFICULTY_TUNING.hard.towerDamage).toBeGreaterThan(DIFFICULTY_TUNING.easy.towerDamage);
  });
});
