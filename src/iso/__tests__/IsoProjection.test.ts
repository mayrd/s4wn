import {
  ISO_ELEVATION_PX,
  ISO_HALF_H,
  ISO_HALF_W,
  getVisibleTileBounds,
  headingToIsoFacing8,
  isoDepth,
  isoToTile,
  resolveWalkDir8,
  tileToIso,
  velocityToIsoFacing,
} from '../IsoProjection';

describe('IsoProjection', () => {
  test('round-trips flat tile coordinates accurately', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 42.5, y: 17.25 },
      { x: 79, y: 79 },
    ];
    for (const p of pts) {
      const iso = tileToIso(p.x, p.y, 0);
      const back = isoToTile(iso.x, iso.y);
      expect(back.x).toBeCloseTo(p.x, 5);
      expect(back.y).toBeCloseTo(p.y, 5);
    }
  });

  test('applies elevation vertical offset and refines inverse pick on hills', () => {
    const elevFn = (tx: number, ty: number) => (tx > 15 && ty > 15 ? 3 : 0);
    const iso = tileToIso(20, 22, 3);
    expect(iso.x).toBe((20 - 22) * ISO_HALF_W);
    expect(iso.y).toBe((20 + 22) * ISO_HALF_H - 3 * ISO_ELEVATION_PX);

    const back = isoToTile(iso.x, iso.y, elevFn);
    expect(back.x).toBeCloseTo(20, 2);
    expect(back.y).toBeCloseTo(22, 2);
  });

  test('sorts south-eastern tiles in front of north-western tiles', () => {
    expect(isoDepth(10, 11)).toBeGreaterThan(isoDepth(10, 10));
    expect(isoDepth(11, 10)).toBeGreaterThan(isoDepth(10, 10));
    expect(isoDepth(10, 10, 5)).toBeGreaterThan(isoDepth(10, 10, 0));
  });

  test('computes clamped visible tile bounds around viewport center', () => {
    const center = tileToIso(40, 40, 0);
    const bounds = getVisibleTileBounds(
      center.x - 200,
      center.y - 300,
      center.x + 200,
      center.y + 300,
      80,
      80,
      2,
    );
    expect(bounds.minX).toBeGreaterThanOrEqual(0);
    expect(bounds.maxX).toBeLessThanOrEqual(79);
    expect(bounds.minX).toBeLessThan(40);
    expect(bounds.maxX).toBeGreaterThan(40);
    expect(bounds.minY).toBeLessThan(40);
    expect(bounds.maxY).toBeGreaterThan(40);
  });

  test('maps tile movement deltas to 4 isometric facing directions', () => {
    expect(velocityToIsoFacing(1, 0)).toBe('se');
    expect(velocityToIsoFacing(0, 1)).toBe('sw');
    expect(velocityToIsoFacing(0, -1)).toBe('ne');
    expect(velocityToIsoFacing(-1, 0)).toBe('nw');
  });

  test('headingToIsoFacing8 maps all 8 canonical angles, respects hysteresis, and resolveWalkDir8 mirrors W/SW/NW', () => {
    const Q = Math.PI / 4;
    expect(headingToIsoFacing8(0)).toBe('e');
    expect(headingToIsoFacing8(Q)).toBe('se');
    expect(headingToIsoFacing8(2 * Q)).toBe('s');
    expect(headingToIsoFacing8(3 * Q)).toBe('sw');
    expect(headingToIsoFacing8(Math.PI)).toBe('w');
    expect(headingToIsoFacing8(-Math.PI)).toBe('w');
    expect(headingToIsoFacing8(-3 * Q)).toBe('nw');
    expect(headingToIsoFacing8(-2 * Q)).toBe('n');
    expect(headingToIsoFacing8(-Q)).toBe('ne');

    // ±8° sector hysteresis prevents boundary flicker at 22.5° ± 4°
    const deg = Math.PI / 180;
    expect(headingToIsoFacing8(26.5 * deg, 'e')).toBe('e');
    expect(headingToIsoFacing8(18.5 * deg, 'se')).toBe('se');
    // Clearly past the 30.5° hysteresis threshold switches cleanly to 'se'
    expect(headingToIsoFacing8(33 * deg, 'e')).toBe('se');

    expect(resolveWalkDir8('s')).toEqual({ dir: 's', mirrorX: false });
    expect(resolveWalkDir8('se')).toEqual({ dir: 'se', mirrorX: false });
    expect(resolveWalkDir8('e')).toEqual({ dir: 'e', mirrorX: false });
    expect(resolveWalkDir8('ne')).toEqual({ dir: 'ne', mirrorX: false });
    expect(resolveWalkDir8('n')).toEqual({ dir: 'n', mirrorX: false });
    expect(resolveWalkDir8('sw')).toEqual({ dir: 'se', mirrorX: true });
    expect(resolveWalkDir8('w')).toEqual({ dir: 'e', mirrorX: true });
    expect(resolveWalkDir8('nw')).toEqual({ dir: 'ne', mirrorX: true });
  });
});
