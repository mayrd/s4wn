import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain } from '../types';
import { findNearestEnemyTargetForThief } from '../SpecialistOrders';

function makeFlatMap(size = 40): GameMap {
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

describe('SpecialistOrders — findNearestEnemyTargetForThief', () => {
  test('prefers enemy StorageYard/Castle over closer workshop and returns a walkable perimeter tile', () => {
    const map = makeFlatMap(40);
    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 100);
    eco.addResource(ResourceType.Stone, 100);

    // Friendly castle (must be ignored)
    map.get(8, 8)!.territory = 1;
    eco.tryPlaceBuilding(BuildingType.Castle, 8, 8, map, 1);

    // Closer enemy Woodcutter at (18, 18) and slightly farther enemy StorageYard at (24, 24)
    eco.tryPlaceBuilding(BuildingType.Woodcutter, 18, 18, map, 2);
    const yard = eco.tryPlaceBuilding(BuildingType.StorageYard, 24, 24, map, 2)!;

    const target = findNearestEnemyTargetForThief(eco, map, 1, 10, 10);
    expect(target).not.toBeNull();
    expect(target!.buildingIndex).toBe(yard.index);
    expect(target!.buildingKind).toBe(BuildingType.StorageYard);
    expect(map.isPassable(target!.x, target!.y)).toBe(true);
    expect(Math.hypot(target!.x - 24, target!.y - 24)).toBeLessThanOrEqual(3.5);
  });

  test('falls back to any alive enemy building and returns null when none exist', () => {
    const map = makeFlatMap(40);
    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 50);
    eco.addResource(ResourceType.Stone, 50);

    expect(findNearestEnemyTargetForThief(eco, map, 1, 10, 10)).toBeNull();

    const hut = eco.tryPlaceBuilding(BuildingType.Woodcutter, 20, 20, map, 2)!;
    const target = findNearestEnemyTargetForThief(eco, map, 1, 10, 10);
    expect(target?.buildingIndex).toBe(hut.index);

    // Destroyed enemy building is ignored
    eco.damageBuilding(hut.index, 9999);
    expect(findNearestEnemyTargetForThief(eco, map, 1, 10, 10)).toBeNull();
  });
});
