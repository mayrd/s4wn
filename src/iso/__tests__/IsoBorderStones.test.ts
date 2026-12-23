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
