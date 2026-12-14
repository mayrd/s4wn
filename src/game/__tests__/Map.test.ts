/**
 * TypeScript tests for Map module
 *
 * Migrated from Rust tests in engine/src/map.rs
 */

import { Map } from '../Map';
import { Terrain } from '../types';
import { ResourceType } from '../../economy/types';
import { UnitKind } from '../types';
import { UnitManager } from '../UnitManager';
import { Economy } from '../Economy';

describe('Map', () => {
  test('map creation has correct dimensions', () => {
    const map = new Map(10, 20);
    expect(map.width).toBe(10);
    expect(map.height).toBe(20);
    expect(map.tiles.length).toBe(20);
    expect(map.tiles[0].length).toBe(10);
  });

  test('get returns undefined for out of bounds', () => {
    const map = new Map(10, 10);
    expect(map.get(-1, 0)).toBeUndefined();
    expect(map.get(10, 10)).toBeUndefined();
  });

  test('grass tile is buildable', () => {
    const map = new Map(10, 10);
    expect(map.isBuildable(0, 0)).toBe(true);
  });

  test('water tile is not buildable', () => {
    const map = new Map(10, 10);
    map.setTerrain(0, 0, Terrain.Water);
    expect(map.isBuildable(0, 0)).toBe(false);
  });

  test('forest tile is not buildable so forests remain reserved for woodcutters', () => {
    const map = new Map(10, 10);
    map.setTerrain(2, 3, Terrain.Forest);
    expect(map.isBuildable(2, 3)).toBe(false);
    expect(map.isPassable(2, 3)).toBe(true);
  });

  test('grass tile is passable', () => {
    const map = new Map(10, 10);
    expect(map.isPassable(0, 0)).toBe(true);
  });

  test('mountain tile is not passable', () => {
    const map = new Map(10, 10);
    map.setTerrain(0, 0, Terrain.Mountain);
    expect(map.isPassable(0, 0)).toBe(false);
  });

  test('visibility initialized to zero', () => {
    const map = new Map(10, 10);
    expect(map.getVisibility(5, 5)).toBe(0);
  });

  test('setAllVisible sets all tiles to 1.0', () => {
    const map = new Map(5, 5);
    map.setAllVisible();
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        expect(map.getVisibility(x, y)).toBe(1.0);
      }
    }
  });

  test('tutorial map spawns player settlers and initializes resources', () => {
    const map = new Map(100, 100, 'tutorial');
    const unitManager = new UnitManager();
    const economy = new Economy();

    map.setupTutorialPlayer(economy, unitManager);

    // Verify resources were initialized
    expect(economy.getResource(ResourceType.Wood)).toBe(50);
    expect(economy.getResource(ResourceType.Stone)).toBe(30);
    expect(economy.getResource(ResourceType.Grain)).toBe(20);
    expect(economy.getResource(ResourceType.Fish)).toBe(10);

    // Verify settlers were spawned
    expect(unitManager.units.length).toBe(3);
    expect(unitManager.units[0].kind).toBe(UnitKind.Settler);
  });

  test('setupTutorialPlayer claims territory around center', () => {
    const map = new Map(100, 100, 'tutorial');
    const unitManager = new UnitManager();
    const economy = new Economy();

    map.setupTutorialPlayer(economy, unitManager);

    // Center tiles should be claimed by player (nation 1)
    const centerTile = map.get(50, 50)!;
    expect(centerTile.territory).toBe(1);

    // Tiles far from center should remain neutral
    const farTile = map.get(90, 90)!;
    expect(farTile.territory).toBe(0);
  });

  test('revealTerritoryWithMargin reveals owned territory + 1-tile cardinal/diagonal margin without revealing enemy territory', () => {
    const map = new Map(24, 24, 'demo');
    for (let y = 8; y <= 10; y++) {
      for (let x = 8; x <= 10; x++) {
        map.get(x, y)!.territory = 1;
      }
    }
    for (let y = 16; y <= 18; y++) {
      for (let x = 16; x <= 18; x++) {
        map.get(x, y)!.territory = 2;
      }
    }
    map.get(9, 9)!.visibility = 0.95;

    map.revealTerritoryWithMargin((ownerId) => ownerId === 1, 1);

    // Owned tiles are visible & explored, preserving higher existing visibility
    expect(map.get(9, 9)!.visibility).toBe(0.95);
    expect(map.get(8, 8)!.visibility).toBeGreaterThanOrEqual(0.5);
    expect(map.isExplored(8, 8)).toBe(true);

    // All 4 cardinal and 4 diagonal neighbors 1 tile outside the border are revealed without mutating territory
    const oneStepOutside: Array<[number, number]> = [
      [9, 7], [11, 9], [9, 11], [7, 9],
      [7, 7], [11, 7], [7, 11], [11, 11],
    ];
    for (const [nx, ny] of oneStepOutside) {
      expect(map.get(nx, ny)!.territory).toBe(0);
      expect(map.get(nx, ny)!.visibility).toBeGreaterThan(0);
      expect(map.isExplored(nx, ny)).toBe(true);
    }

    // 2 tiles away from player 1 territory stays hidden & unexplored
    expect(map.get(6, 9)!.visibility).toBe(0);
    expect(map.isExplored(6, 9)).toBe(false);
    expect(map.get(12, 12)!.visibility).toBe(0);
    expect(map.isExplored(12, 12)).toBe(false);

    // Hostile player 2 territory stays hidden & unexplored
    expect(map.get(17, 17)!.visibility).toBe(0);
    expect(map.isExplored(17, 17)).toBe(false);
  });
});