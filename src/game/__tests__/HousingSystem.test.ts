/**
 * @jest-environment jsdom
 */
import { BuildingType, ResourceType, RESOURCE_COUNT, maxHp, maxSettlers } from '../../economy/types';
import type { BuildingData } from '../Economy';
import {
  CASTLE_HOUSING_CAPACITY,
  LARGE_RESIDENCE_HOUSING,
  MEDIUM_RESIDENCE_HOUSING,
  SMALL_RESIDENCE_HOUSING,
  buildingHousingCapacity,
} from '../HousingSystem';
import { createCampaignMatch } from '../CampaignMissions';
import { createCouchMatch } from '../CouchMatchSetup';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { Pathfinder } from '../Pathfinder';
import { PLAYER_ID, createRomanSkirmish } from '../SkirmishSetup';
import { Terrain, UnitKind, UnitState } from '../types';

function makeFlatMap(w = 32, h = 32): GameMap {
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

function addBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
  constructionProgress = 1.0,
): BuildingData {
  const hp = maxHp(kind);
  const b: BuildingData = {
    index: loop.economy.nextBuildingIndex++,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [] as number[],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null as number | null,
    destructionProgress: null as number | null,
    ownerId,
    garrisonUnitIds: [] as number[],
    doorOpenTimer: 0,
  };
  loop.economy.buildings.push(b);
  return b;
}

function countAliveByOwner(loop: GameLoop, ownerId: number): number {
  return loop.unitManager.getAliveUnits().filter((u) => u.ownerId === ownerId).length;
}

describe('HousingSystem — Exact 1:1 Wohnraum = Siedler rule', () => {
  test('buildingHousingCapacity matches BASE.md / Castle constants', () => {
    expect(buildingHousingCapacity(BuildingType.Castle)).toBe(CASTLE_HOUSING_CAPACITY);
    expect(buildingHousingCapacity(BuildingType.SmallResidence)).toBe(SMALL_RESIDENCE_HOUSING);
    expect(buildingHousingCapacity(BuildingType.MediumResidence)).toBe(MEDIUM_RESIDENCE_HOUSING);
    expect(buildingHousingCapacity(BuildingType.LargeResidence)).toBe(LARGE_RESIDENCE_HOUSING);
    expect(buildingHousingCapacity(BuildingType.Woodcutter)).toBe(0);
    expect(buildingHousingCapacity(BuildingType.StorageYard)).toBe(0);
    expect(buildingHousingCapacity(BuildingType.GuardTower)).toBe(0);
  });

  test('all 4 match factories start every human player at exact 28/28 population = housingCap', () => {
    const skirmish = createRomanSkirmish();
    expect(skirmish.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(skirmish, PLAYER_ID)).toBe(28);

    const couch = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
      ],
    });
    expect(couch.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(couch, 1)).toBe(28);
    expect(couch.getHousingCap(2)).toBe(28);
    expect(countAliveByOwner(couch, 2)).toBe(28);

    const c1 = createCampaignMatch('c1_beginning');
    expect(c1.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(c1, 1)).toBe(28);

    const c2 = createCampaignMatch('c2_neighbor_gate');
    expect(c2.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(c2, 1)).toBe(28);
  });

  test('under-construction SmallResidence adds 0; completing it immediately spawns 10 passable free Settlers and opens its door', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;

    const site = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 0.5);
    loop.constructionManager.registerSite(site.index, site.kind, site.x, site.y, PLAYER_ID, loop.map);
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);

    const beforeIds = new Set(loop.unitManager.getAliveUnits().map((u) => u.id));
    loop.constructionManager.removeSite(site.index);
    site.constructionProgress = 1.0;
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

    expect(loop.getHousingCap(PLAYER_ID)).toBe(38);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(38);
    expect(site.doorOpenTimer ?? 0).toBeGreaterThan(0);

    const spawned = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === PLAYER_ID && !beforeIds.has(u.id));
    expect(spawned).toHaveLength(10);
    for (const u of spawned) {
      expect(u.kind).toBe(UnitKind.Settler);
      expect(Pathfinder.isPassable(loop.map, Math.floor(u.x), Math.floor(u.y))).toBe(true);
      expect(Math.hypot(u.x - site.x, u.y - site.y)).toBeLessThanOrEqual(6);
    }
  });

  test('completing a MediumResidence immediately adds +30 housing and 30 free Settlers', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const beforeCap = loop.getHousingCap(PLAYER_ID);

    addBuilding(loop, BuildingType.MediumResidence, castle.x + 5, castle.y + 4, PLAYER_ID, 1.0);
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

    expect(loop.getHousingCap(PLAYER_ID)).toBe(beforeCap + 30);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(58);
  });

  test('demolishing a SmallResidence immediately lowers cap and trims excess civilians safely without touching soldiers', () => {
    const map = makeFlatMap(32, 32);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.economy.resources[ResourceType.Wood] = 20;

    addBuilding(loop, BuildingType.Castle, 10, 10, 1, 1.0);
    const small = addBuilding(loop, BuildingType.SmallResidence, 16, 10, 1, 1.0);
    const wc = addBuilding(loop, BuildingType.Woodcutter, 12, 16, 1, 1.0);
    const site = addBuilding(loop, BuildingType.Sawmill, 18, 16, 1, 0.2);
    const cSite = loop.constructionManager.registerSite(site.index, site.kind, site.x, site.y, 1, map);

    loop.syncHousingPopulation();
    expect(loop.getHousingCap(1)).toBe(38);
    expect(countAliveByOwner(loop, 1)).toBe(38);

    // Assign every single civilian to a disruptive role so trimming tests all cleanup paths:
    // keep 5 combat soldiers (must NEVER be deleted), 1 carrying settler, 1 builder, 1 worker.
    const alive = loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    for (let i = 0; i < 5; i++) {
      alive[i].kind = UnitKind.Swordsman;
    }
    const worker = alive[5];
    worker.assignedBuilding = wc.index;
    wc.assignedSettlers.push(worker.id);

    const builder = alive[6];
    builder.constructionRole = 'builder';
    builder.constructionTargetSite = cSite.buildingIndex;
    cSite.builderAssigned = builder.id;

    const carrier = alive[7];
    carrier.carrying = { resource: ResourceType.Wood, amount: 2 };
    carrier.state = UnitState.Moving;

    // Make the remaining civilians idle settlers (30 idle settlers)
    // Trim 10 after demolishing small -> only Tier 0 idle settlers removed
    const logItemsBefore = loop.economy.logistics.getItems().length;
    const dem = loop.economy.demolishBuilding(small.index);
    expect(dem.ok).toBe(true);
    const res = loop.syncHousingPopulation();
    expect(res.removed).toBe(10);
    expect(loop.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(loop, 1)).toBe(28);
    expect(loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1 && u.canFight())).toHaveLength(5);
    expect(wc.assignedSettlers).toContain(worker.id);
    expect(cSite.builderAssigned).toBe(builder.id);
    expect(carrier.carrying?.resource).toBe(ResourceType.Wood);
    expect(loop.economy.logistics.getItems().length).toBeGreaterThanOrEqual(logItemsBefore);

    // Now test forced cleanup of carrying/builder/worker when ONLY those + soldiers remain
    const loop2 = new GameLoop(makeFlatMap(32, 32));
    addBuilding(loop2, BuildingType.Castle, 10, 10, 1, 1.0);
    const res2 = addBuilding(loop2, BuildingType.SmallResidence, 16, 10, 1, 1.0);
    const wc2 = addBuilding(loop2, BuildingType.Woodcutter, 12, 16, 1, 1.0);
    const s2 = addBuilding(loop2, BuildingType.Sawmill, 18, 16, 1, 0.2);
    const cs2 = loop2.constructionManager.registerSite(s2.index, s2.kind, s2.x, s2.y, 1, loop2.map);
    loop2.syncHousingPopulation();
    const u2 = loop2.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    // 28 soldiers (exact castle cap) + 10 civilians (1 carrier, 1 builder, 1 worker, 7 idle)
    for (let i = 0; i < 28; i++) {
      u2[i].kind = UnitKind.Swordsman;
    }
    const c2 = u2[28];
    c2.carrying = { resource: ResourceType.Stone, amount: 1 };
    c2.state = UnitState.Moving;
    const b2 = u2[29];
    b2.constructionRole = 'builder';
    b2.constructionTargetSite = cs2.buildingIndex;
    cs2.builderAssigned = b2.id;
    const w2 = u2[30];
    w2.assignedBuilding = wc2.index;
    wc2.assignedSettlers.push(w2.id);

    const stonesBefore = loop2.economy.logistics
      .getItems()
      .filter((it) => it.type === ResourceType.Stone).length;
    loop2.economy.demolishBuilding(res2.index);
    const trim2 = loop2.syncHousingPopulation();
    expect(trim2.removed).toBe(10);
    expect(countAliveByOwner(loop2, 1)).toBe(28);
    expect(loop2.unitManager.getAliveUnits().filter((u) => u.canFight())).toHaveLength(28);
    expect(wc2.assignedSettlers).toHaveLength(0);
    expect(wc2.activelyProducing).toBe(false);
    expect(cs2.builderAssigned).toBeNull();
    expect(
      loop2.economy.logistics.getItems().filter((it) => it.type === ResourceType.Stone).length,
    ).toBeGreaterThanOrEqual(stonesBefore + 1);
  });

  test('never deletes soldiers even if combat army alone exceeds housing cap', () => {
    const loop = new GameLoop(makeFlatMap(32, 32));
    addBuilding(loop, BuildingType.Castle, 10, 10, 1, 1.0);
    for (let i = 0; i < 32; i++) {
      const s = loop.unitManager.spawnUnit(UnitKind.Swordsman, 12, 12);
      s.ownerId = 1;
    }
    const res = loop.syncHousingPopulation();
    expect(res.removed).toBe(0);
    expect(countAliveByOwner(loop, 1)).toBe(32);
  });

  test('destroying a Residence via damage immediately drops housingCap and trims excess civilians on tick', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const house = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 1.0);
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(38);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(38);

    loop.economy.damageBuilding(house.index, house.maxHp + 50);
    expect(house.hp).toBe(0);
    expect(house.destructionTimer).toBe(5.0);

    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);
  });

  test('combat death immediately spawns a replacement free Settler on the next tick', () => {
    const loop = createRomanSkirmish();
    const soldier = loop.unitManager
      .getAliveUnits()
      .find((u) => u.ownerId === PLAYER_ID && u.canFight() && !u.isGarrisoned())!;
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);

    soldier.takeDamage(9999);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(27);

    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(28);
  });

  test('2P Couch Co-op grants seat 2 its own +10 settlers while leaving AI seat 3 untouched', () => {
    const loop = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
      ],
    });
    const p2Castle = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.Castle,
    )!;
    const p3Castle = loop.economy.buildings.find(
      (b) => b.ownerId === 3 && b.kind === BuildingType.Castle,
    )!;
    const aiCountBefore = countAliveByOwner(loop, 3);

    addBuilding(loop, BuildingType.SmallResidence, p2Castle.x + 4, p2Castle.y, 2, 1.0);
    addBuilding(loop, BuildingType.SmallResidence, p3Castle.x - 4, p3Castle.y, 3, 1.0);
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

    expect(countAliveByOwner(loop, 1)).toBe(28);
    expect(countAliveByOwner(loop, 2)).toBe(38);
    expect(countAliveByOwner(loop, 3)).toBe(aiCountBefore);
  });

  test('headless GameLoop with no Castle or Residence does not touch units', () => {
    const loop = new GameLoop(makeFlatMap(20, 20));
    loop.state.isPaused = false;
    const geo = loop.unitManager.spawnUnit(UnitKind.Geologist, 10, 10);
    geo.ownerId = 1;

    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(loop.unitManager.getAliveUnits()).toHaveLength(1);
    expect(loop.unitManager.getAliveUnits()[0].id).toBe(geo.id);
  });

  test('legacy save restoration immediately fills missing settlers up to housingCap', () => {
    const loop = createRomanSkirmish();
    // Trim 7 settlers to simulate an older 21/28 save
    const settlers = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === PLAYER_ID && u.kind === UnitKind.Settler);
    for (let i = 0; i < 7; i++) {
      const idx = loop.unitManager.units.findIndex((x) => x.id === settlers[i].id);
      if (idx !== -1) loop.unitManager.units.splice(idx, 1);
    }
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(21);
    expect(loop.save(0, 'romans')).toBe(true);

    const restored = new GameLoop(new GameMap(16, 16));
    expect(restored.load(0)).toBe(true);
    expect(restored.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(restored, PLAYER_ID)).toBe(28);
  });
});
