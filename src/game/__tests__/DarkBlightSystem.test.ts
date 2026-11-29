import { DarkBlightSystem, isDarkBlightBuilding } from '../DarkBlightSystem';
import { Map as GameMap } from '../Map';
import { GameLoop } from '../GameLoop';
import { Terrain, UnitKind } from '../types';
import { BuildingType } from '../../economy/types';

describe('DarkBlightSystem & Gardener Purification (Track 1)', () => {
  test('seeds Dark Land around Dark buildings and ignores Water/Mountain', () => {
    const map = new GameMap(20, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        map.setTerrain(x, y, Terrain.Grass);
      }
    }
    map.setTerrain(10, 10, Terrain.Forest);
    map.setTerrain(11, 10, Terrain.Water);
    map.setTerrain(12, 10, Terrain.Mountain);

    const blight = new DarkBlightSystem(20, 20);
    const seeded = blight.seedDisc(10, 10, 2.5, map);
    expect(seeded).toBeGreaterThan(5);
    expect(blight.isBlighted(10, 10)).toBe(true);
    // Forest withered into Grass under blight
    expect(map.get(10, 10)?.terrain).toBe(Terrain.Grass);
    // Water and Mountain remain immune
    expect(blight.isBlighted(11, 10)).toBe(false);
    expect(blight.isBlighted(12, 10)).toBe(false);
    expect(blight.blightedCount).toBe(seeded);
  });

  test('spreadFromSources expands organically outward and notifies via recentSpreads', () => {
    const map = new GameMap(20, 20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) map.setTerrain(x, y, Terrain.Grass);
    }
    const blight = new DarkBlightSystem(20, 20);
    blight.seedDisc(10, 10, 1.5, map);
    const before = blight.blightedCount;

    const spreads = blight.spreadFromSources([{ x: 10, y: 10, radius: 5 }], map);
    expect(spreads.length).toBe(1);
    expect(blight.blightedCount).toBe(before + 1);
  });

  test('Gardener purifyAround clears Dark Land & Swamp and finds nearest blighted border', () => {
    const map = new GameMap(24, 24);
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) map.setTerrain(x, y, Terrain.Grass);
    }
    map.setTerrain(14, 14, Terrain.Swamp);

    const blight = new DarkBlightSystem(24, 24);
    blight.seedDisc(10, 10, 2.0, map);

    const nearest = blight.findNearestBlightedTile(6, 10, map, 12);
    expect(nearest).not.toBeNull();
    expect(blight.isBlighted(nearest!.x, nearest!.y)).toBe(true);

    const before = blight.blightedCount;
    const restored = blight.purifyAround(10, 10, map, 2.5);
    expect(restored).not.toBeNull();
    expect(blight.blightedCount).toBeLessThan(before);
    expect(blight.consumePurifications().length).toBe(1);

    // Purifying Swamp converts it back to Grass
    const swampRestored = blight.purifyAround(14, 14, map, 1.0);
    expect(swampRestored).not.toBeNull();
    expect(map.get(14, 14)?.terrain).toBe(Terrain.Grass);
  });

  test('GameLoop autonomously drives Gardener purification and serializes blight cleanly', () => {
    const map = new GameMap(24, 24);
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) map.setTerrain(x, y, Terrain.Grass);
    }
    const loop = new GameLoop(map);
    loop.darkBlight.seedDisc(8, 8, 1.5, map);
    const before = loop.darkBlight.blightedCount;

    const gardener = loop.unitManager.spawnUnit(UnitKind.Gardener, 8, 8);
    gardener.ownerId = 1;

    // Step 30 ticks (~3 seconds) so Gardener runs a purification cycle
    for (let i = 0; i < 30; i++) {
      loop.update(0.1);
    }
    expect(loop.darkBlight.blightedCount).toBeLessThan(before);
    expect(loop.darkBlight.purifiedTotal).toBeGreaterThan(0);

    // Round-trip serialization
    const snap = loop.darkBlight.serialize();
    const copy = new DarkBlightSystem(24, 24);
    copy.deserialize(snap);
    expect(copy.blightedCount).toBe(loop.darkBlight.blightedCount);
    expect(copy.purifiedTotal).toBe(loop.darkBlight.purifiedTotal);
  });

  test('identifies Dark Tribe blight-emitting buildings', () => {
    expect(isDarkBlightBuilding(BuildingType.DarkTemple, 2)).toBe(true);
    expect(isDarkBlightBuilding(BuildingType.MushroomFarm, 2)).toBe(true);
    expect(isDarkBlightBuilding(BuildingType.Castle, 2)).toBe(true);
    expect(isDarkBlightBuilding(BuildingType.Castle, 1)).toBe(false);
    expect(isDarkBlightBuilding(BuildingType.Woodcutter, 1)).toBe(false);
  });
});
