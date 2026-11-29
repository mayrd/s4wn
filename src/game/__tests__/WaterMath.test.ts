import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import {
  WATER_LEVEL,
  MAX_OPTICAL_DEPTH,
  computeNormalizedWaterDepth,
  computeWaveExposure,
  buildWaterDataGrid,
  evaluateGerstnerDisplacement,
} from '../WaterMath';

describe('WaterMath (Anno-1800 Water Physics & Depth Grid)', () => {
  it('computes continuous optical depth from 0 on land to 1 in deep ocean', () => {
    expect(computeNormalizedWaterDepth(0.5)).toBe(0);
    expect(computeNormalizedWaterDepth(WATER_LEVEL)).toBe(0);
    expect(computeNormalizedWaterDepth(WATER_LEVEL - MAX_OPTICAL_DEPTH * 0.5)).toBeCloseTo(0.5, 4);
    expect(computeNormalizedWaterDepth(WATER_LEVEL - MAX_OPTICAL_DEPTH * 2)).toBe(1);
  });

  it('dampens wave exposure to 0 at shorelines and ramps to 1 in open deep water', () => {
    expect(computeWaveExposure(0.0, 1.0)).toBe(0);
    expect(computeWaveExposure(0.04, 0.9)).toBe(0);
    const mid = computeWaveExposure(0.4, 0.35);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.95);
    expect(computeWaveExposure(1.0, 0.0)).toBeCloseTo(1.0, 4);
  });

  it('bakes sub-tile RGBA water data grid distinguishing deep sea, shallow coast, and dry land', () => {
    const map = new GameMap(16, 16, 'demo');
    // Left half = DeepWater (-2), middle band = shallow Water (-1), right half = Grass (0)
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) {
        if (x < 5) {
          map.setTerrain(x, z, Terrain.DeepWater);
          map.setElevation(x, z, -2);
        } else if (x < 8) {
          map.setTerrain(x, z, Terrain.Water);
          map.setElevation(x, z, -1);
        } else {
          map.setTerrain(x, z, Terrain.Grass);
          map.setElevation(x, z, 0);
        }
      }
    }

    const grid = buildWaterDataGrid(map, 16, 16, 2);
    expect(grid.width).toBe(32);
    expect(grid.height).toBe(32);

    const sample = (gx: number, gz: number) => {
      const idx = (gz * grid.width + gx) * 4;
      return {
        depth: grid.data[idx] / 255,
        shore: grid.data[idx + 1] / 255,
        exposure: grid.data[idx + 2] / 255,
      };
    };

    const deep = sample(2, 16);
    const shallow = sample(12, 16);
    const land = sample(26, 16);

    // Deep water has higher depth & wave exposure, lower shore proximity
    expect(deep.depth).toBeGreaterThan(0.75);
    expect(deep.shore).toBeLessThan(0.1);
    expect(deep.exposure).toBeGreaterThan(0.8);

    // Shallow coastal water has intermediate optical depth (see-through!) & strong shore proximity
    expect(shallow.depth).toBeGreaterThan(0.15);
    expect(shallow.depth).toBeLessThan(0.6);
    expect(shallow.shore).toBeGreaterThan(0.35);

    // Dry land has 0 depth, 1 shore proximity, and 0 wave exposure
    expect(land.depth).toBe(0);
    expect(land.shore).toBe(1);
    expect(land.exposure).toBe(0);
  });

  it('evaluates bounded 3D Gerstner ocean displacement and clamps to 0 at shore exposure=0', () => {
    const calm = evaluateGerstnerDisplacement(12, 18, 4.5, 0);
    expect(calm).toEqual({ dx: 0, dy: 0, dz: 0 });

    const open1 = evaluateGerstnerDisplacement(12, 18, 0.0, 1.0);
    const open2 = evaluateGerstnerDisplacement(12, 18, 1.8, 1.0);
    // Wave height moves smoothly over time within bounded amplitude (< 0.16m total sum of amplitudes)
    expect(Math.abs(open1.dy)).toBeLessThanOrEqual(0.16);
    expect(Math.abs(open2.dy)).toBeLessThanOrEqual(0.16);
    expect(open1.dy).not.toBeCloseTo(open2.dy, 3);
  });
});
