import fs from 'node:fs';
import path from 'node:path';
import { Terrain } from '../../game/types';
import {
  biomePrefixForTerrain,
  biomeTerrainForPrefix,
  computeVertexShape,
  evaluateVertexShapeSdf,
  isFullInteriorShape,
  needsRoundedBiomeOverlay,
  needsRoundedDeepOverlay,
  needsRoundedWaterOverlay,
  resolveFlatBiomeVertexInfo,
  resolveWaterVertexInfo,
} from '../IsoTerrainShapes';

interface AtlasJson {
  frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
}

function makeGrid(rows: string[]): (x: number, y: number) => Terrain | undefined {
  const legend: Record<string, Terrain> = {
    G: Terrain.Grass,
    F: Terrain.Forest,
    W: Terrain.Water,
    D: Terrain.DeepWater,
    S: Terrain.Desert,
    M: Terrain.Swamp,
    N: Terrain.Snow,
    R: Terrain.Mountain,
  };
  return (x: number, y: number) => {
    if (y < 0 || y >= rows.length || x < 0 || x >= rows[y].length) return undefined;
    return legend[rows[y][x]];
  };
}

describe('IsoTerrainShapes 4-vertex sub-tile SDF math', () => {
  test('computeVertexShape counts 2x2 corners accurately and detects isolated 1-tile ponds', () => {
    const grid = makeGrid([
      'GGG',
      'GWG',
      'GGG',
    ]);
    const isWater = (x: number, y: number) => grid(x, y) === Terrain.Water;
    const pond = computeVertexShape(isWater, 1, 1);
    expect(pond).toEqual({ nw: 1, ne: 1, se: 1, sw: 1, isolated: true, key: '1111i' });
    expect(isFullInteriorShape(pond)).toBe(false);
    expect(needsRoundedWaterOverlay(pond)).toBe(true);

    const shore = computeVertexShape(isWater, 1, 0);
    expect(shore).toEqual({ nw: 0, ne: 0, se: 1, sw: 1, isolated: false, key: '0011' });
    expect(needsRoundedWaterOverlay(shore)).toBe(false);
  });

  test('full interior vs rounded overlay predicates behave consistently for water, deep water, and biomes', () => {
    const grid = makeGrid([
      'GGGGG',
      'GWWWG',
      'GWDWG',
      'GWWWG',
      'GGGGG',
    ]);
    const center = resolveWaterVertexInfo(grid, 2, 2);
    expect(isFullInteriorShape(center.water)).toBe(true);
    expect(needsRoundedWaterOverlay(center.water)).toBe(false);
    expect(center.deep).toEqual({ nw: 1, ne: 1, se: 1, sw: 1, isolated: true, key: '1111i' });
    expect(needsRoundedDeepOverlay(center.deep)).toBe(true);

    // Adjacent shallow water tile shares corners with the deep center (count=1)
    const adjShallow = resolveWaterVertexInfo(grid, 1, 2);
    expect(needsRoundedDeepOverlay(adjShallow.deep)).toBe(true);
    expect(needsRoundedWaterOverlay(adjShallow.water)).toBe(true);
    expect(adjShallow.underlayTerrain).toBe(Terrain.Grass);

    const interiorGrid = makeGrid([
      'GGGGGGG',
      'GGGGGGG',
      'GGWWWGG',
      'GGWDWGG',
      'GGWWWGG',
      'GGGGGGG',
      'GGGGGGG',
    ]);
    const grassFar = resolveWaterVertexInfo(interiorGrid, 1, 1);
    expect(needsRoundedWaterOverlay(grassFar.water)).toBe(false);
    expect(needsRoundedDeepOverlay(grassFar.deep)).toBe(false);
  });

  test('evaluateVertexShapeSdf matches exactly along shared tile edges with zero wobble seam', () => {
    // Two adjacent tiles sharing the vertical edge x = 0.5 -> tile A (u = +0.5, v) vs tile B (u = -0.5, v)
    // Shared vertices: NE(A) == NW(B) = 3, SE(A) == SW(B) = 2
    for (const v of [-0.4, -0.2, 0.0, 0.25, 0.45]) {
      const sdA = evaluateVertexShapeSdf(0.5, v, 1, 3, 2, 0, false);
      const sdB = evaluateVertexShapeSdf(-0.5, v, 3, 4, 4, 2, false);
      expect(sdA).toBeCloseTo(sdB, 6);
    }

    // Isolated 1-tile pond is positive at center and negative at outer tile borders
    expect(evaluateVertexShapeSdf(0, 0, 1, 1, 1, 1, true, 0)).toBeCloseTo(0.30, 5);
    expect(evaluateVertexShapeSdf(0, 0, 1, 1, 1, 1, true)).toBeCloseTo(0.3072, 5);
    expect(evaluateVertexShapeSdf(0.5, 0, 1, 1, 1, 1, true)).toBeLessThan(0);
    expect(evaluateVertexShapeSdf(0, -0.5, 1, 1, 1, 1, true)).toBeLessThan(0);
  });

  test('resolveWaterVertexInfo respects ocean OOB borders and desert oasis underlay', () => {
    const ocean = makeGrid([
      'DDW',
      'DWW',
      'WWW',
    ]);
    const corner = resolveWaterVertexInfo(ocean, 0, 0);
    expect(isFullInteriorShape(corner.water)).toBe(true);
    expect(corner.deep).toEqual({ nw: 4, ne: 4, se: 3, sw: 4, isolated: false, key: '4434' });

    const oasis = makeGrid([
      'SSS',
      'SWS',
      'SSS',
    ]);
    const oasisInfo = resolveWaterVertexInfo(oasis, 1, 1);
    expect(oasisInfo.water.isolated).toBe(true);
    expect(oasisInfo.underlayTerrain).toBe(Terrain.Desert);
  });

  test('resolveFlatBiomeVertexInfo handles Desert, Swamp, Snow and OOB matching', () => {
    const grid = makeGrid([
      'SSG',
      'SMG',
      'GNG',
    ]);
    expect(biomePrefixForTerrain(Terrain.Desert)).toBe('desert');
    expect(biomePrefixForTerrain(Terrain.Swamp)).toBe('swamp');
    expect(biomePrefixForTerrain(Terrain.Snow)).toBe('snow');
    expect(biomePrefixForTerrain(Terrain.Grass)).toBeNull();
    expect(biomeTerrainForPrefix('swamp')).toBe(Terrain.Swamp);

    const desertCorner = resolveFlatBiomeVertexInfo(grid, 0, 0, 'desert');
    expect(desertCorner).toEqual({ nw: 4, ne: 4, se: 3, sw: 4, isolated: false, key: '4434' });
    expect(needsRoundedBiomeOverlay(desertCorner)).toBe(true);

    const swampIso = resolveFlatBiomeVertexInfo(grid, 1, 1, 'swamp');
    expect(swampIso.isolated).toBe(true);
    expect(needsRoundedBiomeOverlay(swampIso)).toBe(true);

    const snowGrassNeighbor = resolveFlatBiomeVertexInfo(grid, 0, 2, 'snow');
    expect(needsRoundedBiomeOverlay(snowGrassNeighbor)).toBe(false);
  });

  test('terrain_atlas.json contains sand_0 and core water/biome frames at 136x96', () => {
    const atlasPath = path.resolve(process.cwd(), 'assets/sprites/terrain_atlas.json');
    const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8')) as AtlasJson;
    for (const key of ['sand_0', 'desert_0', 'swamp_0', 'snow_0', 'water_0', 'water_5', 'deep_water_0', 'deep_water_5']) {
      const entry = atlas.frames[key];
      expect(entry).toBeDefined();
      expect(entry.frame.w).toBe(136);
      expect(entry.frame.h).toBe(96);
    }
  });
});
