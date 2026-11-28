import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { BuildingData } from '../Economy';
import { BuildingType, RESOURCE_COUNT } from '../../economy/types';
import {
  carveScenicRiver,
  findWaterfallSites,
  computeWheatFieldPlots,
} from '../ScenicFeatures';

describe('ScenicFeatures', () => {
  it('carves a river across the valley while keeping stone bridges passable', () => {
    const map = new GameMap(80, 80, 'demo');
    const bridges = carveScenicRiver(map);
    expect(bridges.length).toBe(2);

    // Bridge centers remain passable Grass
    for (const b of bridges) {
      const t = map.get(b.x, b.z);
      expect(t?.terrain).toBe(Terrain.Grass);
    }

    // River carved actual water tiles across the middle valley
    let waterCount = 0;
    for (let z = 15; z < 65; z++) {
      for (let x = 15; x < 65; x++) {
        if (map.get(x, z)?.terrain === Terrain.Water) waterCount++;
      }
    }
    expect(waterCount).toBeGreaterThan(20);
  });

  it('detects mountain cliff waterfall sites', () => {
    const map = new GameMap(40, 40);
    for (let z = 10; z < 20; z++) {
      for (let x = 10; x < 16; x++) {
        const t = map.get(x, z)!;
        t.terrain = Terrain.Mountain;
        t.elevation = 6;
      }
    }
    const sites = findWaterfallSites(map, 2);
    expect(sites.length).toBeGreaterThan(0);
    expect(sites[0].topY).toBeGreaterThan(sites[0].bottomY);
  });

  it('computes growing wheat plots around completed Farms', () => {
    const map = new GameMap(32, 32);
    for (let z = 12; z <= 20; z++) {
      for (let x = 12; x <= 20; x++) {
        map.get(x, z)!.terrain = Terrain.Grass;
      }
    }
    const farm: BuildingData = {
      index: 1,
      kind: BuildingType.Farm,
      x: 16,
      y: 16,
      hp: 100,
      maxHp: 100,
      constructionProgress: 1.0,
      isActive: true,
      productionProgress: 0.4,
      productionCounter: 0,
      inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      outputBuffer: new Array(RESOURCE_COUNT).fill(0),
      assignedSettlers: [],
      maxSettlers: 1,
      destructionTimer: null,
      destructionProgress: null,
      ownerId: 1,
      garrisonUnitIds: [],
    };
    const plots = computeWheatFieldPlots([farm], map, 2.5);
    expect(plots.length).toBe(12);
    expect(plots[0].kind).toBe('wheat');
    expect(plots[0].growth).toBeGreaterThanOrEqual(0.3);
    expect(plots[0].growth).toBeLessThanOrEqual(1.0);
  });
});
