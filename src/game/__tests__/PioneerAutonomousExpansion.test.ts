import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain, UnitKind } from '../types';

describe('Pioneer autonomous border expansion', () => {
  test('freshly spawned Pioneer (isExpandingBorder=false) autonomously marches to frontier and permanently expands territory', () => {
    const map = new GameMap(48, 48);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 1;
        t.territory = 1;
      }
    }

    const loop = new GameLoop(map);
    loop.economy.addResource(ResourceType.Planks, 50);
    loop.economy.addResource(ResourceType.Stone, 50);
    const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 16, 16, map, 1)!;
    castle.constructionProgress = 1.0;
    loop.territoryManager.updateTerritory();

    const countOwned = () => {
      let c = 0;
      for (let y = 0; y < 48; y++) {
        for (let x = 0; x < 48; x++) {
          if (map.get(x, y)?.territory === 1) c++;
        }
      }
      return c;
    };

    const initialOwned = countOwned();
    // Spawn Pioneer inland next to Castle with default isExpandingBorder = false
    const pioneer = loop.unitManager.spawnUnit(UnitKind.Pioneer, 18, 16);
    pioneer.ownerId = 1;
    expect(pioneer.isExpandingBorder).toBe(false);

    // Simulate ticks: Pioneer should march to the Castle's border and permanently expand territory
    for (let i = 0; i < 300; i++) {
      loop.update(0.1);
    }

    expect(countOwned()).toBeGreaterThan(initialOwned);
    expect(pioneer.isExpandingBorder).toBe(true);
  });
});
