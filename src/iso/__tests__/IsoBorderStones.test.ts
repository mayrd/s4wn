import fs from 'fs';
import path from 'path';
import {
  BORDER_STONE_PLAYERS,
  BORDER_STONE_VARIANTS,
  borderStoneSpriteKey,
  computeTileBorderStones,
} from '../IsoBorderStones';
import { tileToIso } from '../IsoProjection';

describe('IsoBorderStones', () => {
  test('interior tiles with all same-owner neighbors emit zero border stones', () => {
    expect(computeTileBorderStones(10, 10, false, false, false, false)).toEqual([]);
  });

  test('straight single-edge perimeter places 1 inward-tucked stone per border tile at ~35.8px spacing', () => {
    const a = computeTileBorderStones(10, 5, true, false, false, false);
    const b = computeTileBorderStones(11, 5, true, false, false, false);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0].wx).toBeCloseTo(10, 5);
    expect(a[0].wy).toBeCloseTo(5 - 0.33, 5);

    const pa = tileToIso(a[0].wx, a[0].wy, 0);
    const pb = tileToIso(b[0].wx, b[0].wy, 0);
    const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    expect(dist).toBeGreaterThan(34);
    expect(dist).toBeLessThan(38);
  });

  test('acute East (N+E) and West (S+W) corners collapse into 1 corner stone to prevent vertical stacking', () => {
    const eastTip0 = computeTileBorderStones(10, 10, true, true, false, false);
    const eastTip1 = computeTileBorderStones(11, 11, true, true, false, false);
    expect(eastTip0).toHaveLength(1);
    expect(eastTip1).toHaveLength(1);

    const p0 = tileToIso(eastTip0[0].wx, eastTip0[0].wy, 0);
    const p1 = tileToIso(eastTip1[0].wx, eastTip1[0].wy, 0);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeCloseTo(32, 1);

    const westTip = computeTileBorderStones(4, 8, false, false, true, true);
    expect(westTip).toHaveLength(1);
    expect(westTip[0].wx).toBeLessThan(4);
    expect(westTip[0].wy).toBeGreaterThan(8);
  });

  test('obtuse North (N+W) and South (S+E) caps emit 2 evenly spaced stones without crowding', () => {
    const northCap = computeTileBorderStones(10, 10, true, false, false, true);
    expect(northCap).toHaveLength(2);
    const p0 = tileToIso(northCap[0].wx, northCap[0].wy, 0);
    const p1 = tileToIso(northCap[1].wx, northCap[1].wy, 0);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeGreaterThan(20);
  });

  test('rival territories sharing an edge keep distinct parallel rows of stones separated cleanly', () => {
    const p1Stone = computeTileBorderStones(10, 10, false, true, false, false)[0];
    const p2Stone = computeTileBorderStones(11, 10, false, false, false, true)[0];
    const s1 = tileToIso(p1Stone.wx, p1Stone.wy, 0);
    const s2 = tileToIso(p2Stone.wx, p2Stone.wy, 0);
    const separation = Math.hypot(s2.x - s1.x, s2.y - s1.y);
    expect(separation).toBeGreaterThan(11);
    expect(separation).toBeLessThan(18);
  });

  test('borderStoneSpriteKey wraps cleanly and all 12 frames exist in nature_atlas.json', () => {
    const atlasPath = path.resolve(__dirname, '../../../assets/sprites/nature_atlas.json');
    const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));

    for (let pid = 1; pid <= BORDER_STONE_PLAYERS; pid++) {
      for (let v = 0; v < BORDER_STONE_VARIANTS; v++) {
        const key = borderStoneSpriteKey(pid, v);
        expect(key).toBe(`border_stone_p${pid}_${v}`);
        expect(atlas.frames[key]).toBeDefined();
        expect(atlas.frames[key].frame.w).toBe(44);
        expect(atlas.frames[key].frame.h).toBe(52);
      }
    }

    // Out-of-range ownerIds & variants wrap deterministically
    expect(borderStoneSpriteKey(0, 0)).toBe('border_stone_p1_0');
    expect(borderStoneSpriteKey(5, 4)).toBe('border_stone_p1_1');
  });

  test('border stones never mirror horizontally while exercising all 3 variants', () => {
    const seenVariants = new Set<number>();
    const masks: Array<[boolean, boolean, boolean, boolean]> = [
      [true, false, false, false],
      [false, true, false, false],
      [false, false, true, false],
      [false, false, false, true],
      [true, true, false, false],
      [false, false, true, true],
      [true, false, false, true],
      [false, true, true, false],
      [true, true, true, true],
    ];

    for (let tx = 0; tx < 8; tx++) {
      for (let ty = 0; ty < 8; ty++) {
        for (const [n, e, s, w] of masks) {
          for (const st of computeTileBorderStones(tx, ty, n, e, s, w)) {
            expect(st.flipX).toBe(false);
            seenVariants.add(st.variant);
          }
        }
      }
    }

    expect(Array.from(seenVariants).sort()).toEqual([0, 1, 2]);
  });
});

import { Terrain } from '../../game/types';
import {
  ROUNDED_BORDER_INSET,
  ROUNDED_BORDER_STONE_STEP_ISO_PX,
  computeRoundedTerritoryBorders,
  getRoundedTerritoryBorders,
  type TerritoryGridLike,
} from '../IsoBorderStones';

function makeGrid(
  w: number,
  h: number,
  paint: (x: number, y: number) => { territory: number; terrain: Terrain },
): TerritoryGridLike {
  const tiles = new Array<{ territory: number; terrain: Terrain }>(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      tiles[y * w + x] = paint(x, y);
    }
  }
  return {
    width: w,
    height: h,
    get(x: number, y: number) {
      if (x < 0 || x >= w || y < 0 || y >= h) return undefined;
      return tiles[y * w + x];
    },
  };
}

describe('IsoBorderStones — rounded territory borders', () => {
  test('circular territory yields a closed rounded contour inset inward with uniform isometric stone spacing', () => {
    const cx = 12;
    const cy = 12;
    const radius = 5;
    const grid = makeGrid(25, 25, (x, y) => ({
      territory: Math.hypot(x - cx, y - cy) <= radius ? 1 : 0,
      terrain: Terrain.Grass,
    }));

    const res = computeRoundedTerritoryBorders(grid);
    expect(res.contours).toHaveLength(1);
    const contour = res.contours[0];
    expect(contour.ownerId).toBe(1);
    expect(contour.closed).toBe(true);
    expect(contour.points.length).toBeGreaterThan(24);

    // Every contour point sits strictly inside radius (proving inward normal sign!).
    const radii = contour.points.map((p) => Math.hypot(p.wx - cx, p.wy - cy));
    const avgR = radii.reduce((a, b) => a + b, 0) / radii.length;
    expect(avgR).toBeLessThan(radius);
    expect(avgR).toBeGreaterThan(radius - 0.9);
    expect(Math.min(...radii)).toBeGreaterThan(radius - 1.2);
    expect(Math.max(...radii)).toBeLessThan(radius + 0.15);

    // Stones sit evenly spaced in isometric screen pixels with flipX === false.
    expect(res.stones.length).toBeGreaterThan(12);
    for (const st of res.stones) {
      expect(st.flipX).toBe(false);
      expect(st.ownerId).toBe(1);
    }
    const isoPts = res.stones.map((s) => tileToIso(s.wx, s.wy, 0));
    const gaps: number[] = [];
    for (let i = 0; i < isoPts.length; i++) {
      const a = isoPts[i];
      const b = isoPts[(i + 1) % isoPts.length];
      gaps.push(Math.hypot(b.x - a.x, b.y - a.y));
    }
    const minGap = Math.min(...gaps);
    const maxGap = Math.max(...gaps);
    expect(minGap).toBeGreaterThan(ROUNDED_BORDER_STONE_STEP_ISO_PX * 0.7);
    expect(maxGap).toBeLessThan(ROUNDED_BORDER_STONE_STEP_ISO_PX * 1.3);
  });

  test('touching rival territories stay separated by ~2x ROUNDED_BORDER_INSET along shared edge', () => {
    const grid = makeGrid(20, 20, (x, y) => {
      if (y < 4 || y > 15 || x < 3 || x > 16) return { territory: 0, terrain: Terrain.Grass };
      return { territory: x <= 9 ? 1 : 2, terrain: Terrain.Grass };
    });
    const res = computeRoundedTerritoryBorders(grid);
    const p1Right = Math.max(...res.contours.filter((c) => c.ownerId === 1).flatMap((c) => c.points.map((p) => p.wx)));
    const p2Left = Math.min(...res.contours.filter((c) => c.ownerId === 2).flatMap((c) => c.points.map((p) => p.wx)));
    expect(p2Left - p1Right).toBeGreaterThan(ROUNDED_BORDER_INSET * 1.7);
    expect(p2Left - p1Right).toBeLessThan(ROUNDED_BORDER_INSET * 2.4);
  });

  test('contours and stones skip water tiles and getRoundedTerritoryBorders caches until territory changes', () => {
    let flipOwner = false;
    const grid: TerritoryGridLike = {
      width: 18,
      height: 18,
      get(x, y) {
        if (x < 0 || x >= 18 || y < 0 || y >= 18) return undefined;
        const isWater = y >= 9 && y <= 11;
        const inside = Math.hypot(x - 9, y - 9) <= (flipOwner ? 6 : 5);
        return {
          territory: inside ? 1 : 0,
          terrain: isWater ? Terrain.Water : Terrain.Grass,
        };
      },
    };

    const first = getRoundedTerritoryBorders(grid);
    const second = getRoundedTerritoryBorders(grid);
    expect(second).toBe(first);
    expect(first.contours.length).toBeGreaterThanOrEqual(2);
    for (const c of first.contours) {
      expect(c.closed).toBe(false);
    }
    for (const st of first.stones) {
      const tile = grid.get(Math.round(st.wx), Math.round(st.wy));
      expect(tile?.terrain).toBe(Terrain.Grass);
    }

    flipOwner = true;
    const third = getRoundedTerritoryBorders(grid);
    expect(third).not.toBe(first);
  });
});
