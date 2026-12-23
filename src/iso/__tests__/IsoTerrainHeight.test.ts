import fs from 'fs';
import path from 'path';
import { Map as GameMap } from '../../game/Map';
import { Terrain } from '../../game/types';
import { createCampaignMatch } from '../../game/CampaignMissions';
import { createRomanSkirmish } from '../../game/SkirmishSetup';
import {
  IsoTerrainHeightfield,
  getTerrainHeightfield,
  resolveTerrainSpriteKey,
} from '../IsoTerrainHeight';

function assertSlopeInvariant(hf: IsoTerrainHeightfield): void {
  for (let ty = 0; ty < hf.height; ty++) {
    for (let tx = 0; tx < hf.width; tx++) {
      const hT = hf.getVertexHeight(tx, ty);
      const hR = hf.getVertexHeight(tx + 1, ty);
      const hB = hf.getVertexHeight(tx + 1, ty + 1);
      const hL = hf.getVertexHeight(tx, ty + 1);
      const diff = Math.max(hT, hR, hB, hL) - Math.min(hT, hR, hB, hL);
      expect(diff).toBeLessThanOrEqual(1);
    }
  }
}

function makeDiscMap(size: number, radius: number, terrain: Terrain, elev: number): GameMap {
  const map = new GameMap(size, size, 'demo');
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
      map.setElevation(x, y, 0);
    }
  }
  const c = Math.floor(size / 2);
  for (let dy = -Math.ceil(radius); dy <= Math.ceil(radius); dy++) {
    for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
      if (dx * dx + dy * dy <= radius * radius) {
        map.setTerrain(c + dx, c + dy, terrain);
        map.setElevation(c + dx, c + dy, elev);
      }
    }
  }
  return map;
}

describe('IsoTerrainHeight', () => {
  test('enforces |Δh| <= 1 across mountain discs and real map generators', () => {
    for (const r of [2.5, 3, 4]) {
      const map = makeDiscMap(15, r, Terrain.Mountain, r >= 4 ? 4 : 3);
      assertSlopeInvariant(new IsoTerrainHeightfield(map));
    }

    assertSlopeInvariant(new IsoTerrainHeightfield(new GameMap(64, 64, 'demo')));
    assertSlopeInvariant(new IsoTerrainHeightfield(new GameMap(64, 64, 'tutorial')));
    assertSlopeInvariant(new IsoTerrainHeightfield(createRomanSkirmish().map));
    assertSlopeInvariant(new IsoTerrainHeightfield(createCampaignMatch('c1_beginning').map));
    assertSlopeInvariant(new IsoTerrainHeightfield(createCampaignMatch('c2_neighbor_gate').map));
  });

  test('keeps water-adjacent vertices strictly at elevation 0', () => {
    const map = makeDiscMap(12, 3, Terrain.Mountain, 3);
    map.setTerrain(6, 5, Terrain.Water);
    map.setElevation(6, 5, -1);
    const hf = new IsoTerrainHeightfield(map);

    expect(hf.getVertexHeight(6, 5)).toBe(0);
    expect(hf.getVertexHeight(7, 5)).toBe(0);
    expect(hf.getVertexHeight(6, 6)).toBe(0);
    expect(hf.getVertexHeight(7, 6)).toBe(0);
    expect(hf.getTileElevation(6, 5)).toBe(0);
    assertSlopeInvariant(hf);
  });

  test('produces 50% diagonal foothill masks on convex and concave mountain corners', () => {
    const map = makeDiscMap(15, 4, Terrain.Mountain, 3);
    const hf = new IsoTerrainHeightfield(map);
    const diagonalMasks = new Set([1, 2, 4, 8, 7, 11, 13, 14]);
    const seenDiagonalFoothills = new Set<string>();

    for (let ty = 0; ty < map.height; ty++) {
      for (let tx = 0; tx < map.width; tx++) {
        const info = hf.getTileInfo(tx, ty);
        const key = resolveTerrainSpriteKey(map.get(tx, ty)!.terrain, tx, ty, 0, info);
        if (diagonalMasks.has(info.slopeMask) && key.startsWith('foothill_grass_')) {
          seenDiagonalFoothills.add(key);
        }
      }
    }

    expect(seenDiagonalFoothills.size).toBeGreaterThanOrEqual(4);
  });

  test('interpolates elevation continuously across shared tile edges', () => {
    const map = makeDiscMap(15, 4, Terrain.Mountain, 3);
    const hf = new IsoTerrainHeightfield(map);
    const eps = 1e-4;

    for (let ty = 1; ty < map.height - 2; ty++) {
      for (let tx = 1; tx < map.width - 2; tx++) {
        // Check E edge (tx + 0.5)
        for (const t of [-0.35, 0, 0.35]) {
          const left = hf.getElevationAt(tx + 0.5 - eps, ty + t);
          const right = hf.getElevationAt(tx + 0.5 + eps, ty + t);
          expect(Math.abs(left - right)).toBeLessThan(1e-2);
        }
        // Check S edge (ty + 0.5)
        for (const s of [-0.35, 0, 0.35]) {
          const top = hf.getElevationAt(tx + s, ty + 0.5 - eps);
          const bot = hf.getElevationAt(tx + s, ty + 0.5 + eps);
          expect(Math.abs(top - bot)).toBeLessThan(1e-2);
        }
      }
    }
  });

  test('invalidates cached heightfield immediately on tile mutations', () => {
    const map = new GameMap(12, 12, 'demo');
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        map.setTerrain(x, y, Terrain.Grass);
        map.setElevation(x, y, 0);
      }
    }
    const hf0 = getTerrainHeightfield(map);
    expect(hf0.getTileElevation(6, 6)).toBe(0);

    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        map.setTerrain(6 + dx, 6 + dy, Terrain.Mountain);
        map.setElevation(6 + dx, 6 + dy, 3);
      }
    }
    const hf1 = getTerrainHeightfield(map);
    expect(hf1).not.toBe(hf0);
    expect(hf1.getTileElevation(6, 6)).toBeGreaterThanOrEqual(2);
  });

  test('all flat mountain/snow and 14-mask slope/foothill frames exist in terrain_atlas.json with exact dimensions', () => {
    const atlasPath = path.resolve(__dirname, '../../../assets/sprites/terrain_atlas.json');
    const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));

    for (let i = 0; i < 9; i++) {
      const f = atlas.frames[`mountain_${i}`];
      expect(f).toBeDefined();
      expect(f.frame.w).toBe(136);
      expect(f.frame.h).toBe(96);
    }
    for (let i = 0; i < 4; i++) {
      const f = atlas.frames[`snow_${i}`];
      expect(f).toBeDefined();
      expect(f.frame.w).toBe(136);
      expect(f.frame.h).toBe(96);
    }

    const straight = new Set([3, 6, 9, 12]);
    for (let mask = 1; mask <= 14; mask++) {
      for (const prefix of ['mtn_slope', 'snow_slope', 'foothill_grass', 'foothill_forest', 'grass_slope']) {
        const f = atlas.frames[`${prefix}_${mask}`];
        expect(f).toBeDefined();
        expect(f.frame.w).toBe(136);
        expect(f.frame.h).toBe(104);
      }
      if (straight.has(mask)) {
        for (const prefix of ['mtn_slope', 'foothill_grass']) {
          const f = atlas.frames[`${prefix}_${mask}_b`];
          expect(f).toBeDefined();
          expect(f.frame.w).toBe(136);
          expect(f.frame.h).toBe(104);
        }
      }
    }
  });
});
