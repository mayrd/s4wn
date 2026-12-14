import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { GameLoop } from '../GameLoop';
import { UnitManager } from '../UnitManager';
import { BuildingType, RESOURCE_COUNT, ResourceType } from '../../economy/types';
import { Terrain, UnitKind, UnitStance, UnitState } from '../types';
import {
  findBuildingPerimeterTiles,
  getBuildingSiegeRange,
  tickBuildingSiege,
} from '../BuildingSiege';

function makeFlatMap(size = 32): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = map.get(x, y)!;
      t.terrain = Terrain.Grass;
      t.elevation = 1;
      t.territory = 2;
    }
  }
  return map;
}

function placeEnemyTower(economy: Economy, map: GameMap, x: number, y: number) {
  economy.addResource(ResourceType.Planks, 20);
  economy.addResource(ResourceType.Stone, 20);
  const tower = economy.tryPlaceBuilding(BuildingType.GuardTower, x, y, map, 2)!;
  tower.constructionProgress = 1.0;
  return tower;
}

describe('BuildingSiege', () => {
  test('melee Swordsman on r=2 diagonal perimeter (dist 2.83) actively attacks and damages enemy Guard Tower', () => {
    const map = makeFlatMap(32);
    const economy = new Economy();
    const um = new UnitManager();
    const tower = placeEnemyTower(economy, map, 20, 20);
    const startHp = tower.hp;

    // Place player Swordsman on the r=2 diagonal outside a 3x3 tower footprint (dist = 2.83)
    const sword = um.spawnUnit(UnitKind.Swordsman, 18, 18);
    sword.ownerId = 1;
    expect(getBuildingSiegeRange(sword)).toBeGreaterThanOrEqual(3.4);

    const hits = tickBuildingSiege(economy, um);
    expect(hits.length).toBe(1);
    expect(hits[0].buildingIndex).toBe(tower.index);
    expect(hits[0].damage).toBeGreaterThan(0);
    expect(tower.hp).toBeLessThan(startHp);
    expect(sword.state).toBe(UnitState.Fighting);
  });

  test('does not attack non-hostile (allied/peace) towers', () => {
    const map = makeFlatMap(32);
    const economy = new Economy();
    const um = new UnitManager();
    const tower = placeEnemyTower(economy, map, 20, 20);
    const startHp = tower.hp;

    const sword = um.spawnUnit(UnitKind.Swordsman, 18, 18);
    sword.ownerId = 1;
    const hits = tickBuildingSiege(economy, um, () => false);
    expect(hits.length).toBe(0);
    expect(tower.hp).toBe(startHp);
  });

  test('findBuildingPerimeterTiles returns walkable tiles around a blocked 3x3 building footprint', () => {
    const map = makeFlatMap(32);
    const economy = new Economy();
    placeEnemyTower(economy, map, 16, 16);

    const tiles = findBuildingPerimeterTiles(map, 16, 16, 5, 10, 10);
    expect(tiles.length).toBe(5);
    for (const t of tiles) {
      expect(map.isPassable(t.x, t.y)).toBe(true);
      expect(Math.hypot(t.x - 16, t.y - 16)).toBeLessThanOrEqual(3.4);
    }
  });

  test('GameLoop live siege: player squad marches to garrisoned enemy tower, triggers sally-out, and captures or destroys it', () => {
    const map = new GameMap(40, 40);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 1;
        t.territory = 0;
      }
    }

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const enemyTower = {
      index: loop.economy.nextBuildingIndex++,
      kind: BuildingType.GuardTower,
      x: 24,
      y: 20,
      hp: 180,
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
      ownerId: 2,
      garrisonUnitIds: [] as number[],
    };
    loop.economy.buildings.push(enemyTower);

    const enemyDefender = loop.unitManager.spawnUnit(UnitKind.Swordsman, 24, 20);
    enemyDefender.ownerId = 2;
    enemyDefender.stance = UnitStance.StandGround;
    loop.economy.garrisonUnit(enemyTower.index, enemyDefender.id);
    enemyDefender.garrison(enemyTower.index);

    loop.territoryManager.updateTerritory();
    expect(map.get(28, 20)?.territory).toBe(2);

    // Spawn 4 Defensive player soldiers 10 tiles west and order them to attack the enemy tower
    const attackers = [
      loop.unitManager.spawnUnit(UnitKind.Swordsman, 14, 19),
      loop.unitManager.spawnUnit(UnitKind.Swordsman, 14, 20),
      loop.unitManager.spawnUnit(UnitKind.Swordsman, 14, 21),
      loop.unitManager.spawnUnit(UnitKind.Bowman, 13, 20),
    ];
    for (const a of attackers) {
      a.ownerId = 1;
      a.stance = UnitStance.Defensive;
    }

    const ordered = loop.unitManager.attackBuildingUnits(
      attackers.map((u) => u.id),
      enemyTower.index,
      enemyTower.x,
      enemyTower.y,
      map,
    );
    expect(ordered).toBe(4);

    // Keep ViewCuller far away so siege must work even if camera moves away
    loop.viewCuller.setCenter(0, 0);

    let sawSiegeHits = 0;
    let sawSallyOut = false;
    for (let t = 0; t < 240; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      sawSiegeHits += loop.drainSiegeHitEvents().length;
      if (!enemyDefender.isGarrisoned()) sawSallyOut = true;
      if (enemyTower.ownerId === 1 || enemyTower.hp <= 0) break;
    }

    expect(sawSiegeHits).toBeGreaterThan(0);
    expect(sawSallyOut).toBe(true);
    expect(enemyTower.ownerId === 1 || enemyTower.hp <= 0).toBe(true);
  });

  test('destroying a garrisoned enemy tower releases defenders and clears tower territory immediately', () => {
    const map = new GameMap(40, 40);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 1;
        t.territory = 0;
      }
    }

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const enemyTower = {
      index: loop.economy.nextBuildingIndex++,
      kind: BuildingType.GuardTower,
      x: 24,
      y: 20,
      hp: 8,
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
      ownerId: 2,
      garrisonUnitIds: [] as number[],
    };
    loop.economy.buildings.push(enemyTower);

    const garrisoned = loop.unitManager.spawnUnit(UnitKind.Swordsman, 24, 20);
    garrisoned.ownerId = 2;
    loop.economy.garrisonUnit(enemyTower.index, garrisoned.id);
    garrisoned.garrison(enemyTower.index);
    loop.territoryManager.updateTerritory();
    expect(map.get(28, 20)?.territory).toBe(2);

    const demolisher = loop.unitManager.spawnUnit(UnitKind.Swordsman, 22, 20);
    demolisher.ownerId = 1;
    loop.unitManager.attackBuildingUnits([demolisher.id], enemyTower.index, enemyTower.x, enemyTower.y, map);

    for (let t = 0; t < 8; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(enemyTower.hp).toBe(0);
    expect(garrisoned.isGarrisoned()).toBe(false);
    expect(map.isPassable(Math.round(garrisoned.x), Math.round(garrisoned.y))).toBe(true);
    expect(map.get(28, 20)?.territory).toBe(0);
    expect(demolisher.attackBuildingIndex).toBeNull();
  });
});
