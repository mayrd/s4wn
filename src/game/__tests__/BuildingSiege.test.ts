import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { UnitManager } from '../UnitManager';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain, UnitKind, UnitState } from '../types';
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
});
