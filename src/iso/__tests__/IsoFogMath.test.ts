import { BuildingType } from '../../economy/types';
import {
  ISO_CIRCLE_RX_PER_TILE,
  ISO_CIRCLE_RY_PER_TILE,
  buildSmoothedExploredField,
  collectLiveVisionCircles,
  projectVisionCircleToCanvas,
  type FogLoopLike,
} from '../IsoFogMath';

function makeLoop(
  exploredPred: (x: number, y: number) => boolean,
  territoryPred: (x: number, y: number) => number = () => 0,
  size = 24,
): FogLoopLike {
  return {
    map: {
      width: size,
      height: size,
      get(x, y) {
        if (x < 0 || x >= size || y < 0 || y >= size) return undefined;
        return { territory: territoryPred(x, y) };
      },
      isExplored: exploredPred,
    },
    economy: {
      getCompleteBuildings() {
        return [
          { kind: BuildingType.Castle, ownerId: 1, x: 10, y: 10, hp: 500, constructionProgress: 1 },
          { kind: BuildingType.GuardTower, ownerId: 1, x: 14, y: 10, hp: 200, constructionProgress: 1 },
          { kind: BuildingType.Woodcutter, ownerId: 1, x: 8, y: 12, hp: 100, constructionProgress: 1 },
          { kind: BuildingType.Castle, ownerId: 2, x: 20, y: 20, hp: 500, constructionProgress: 1 },
        ];
      },
    },
    unitManager: {
      getAliveUnits() {
        return [
          { id: 1, ownerId: 1, x: 5, y: 5, isAlive: () => true, isGarrisoned: () => false },
          { id: 2, ownerId: 1, x: 6, y: 6, isAlive: () => true, isGarrisoned: () => true },
          { id: 3, ownerId: 2, x: 19, y: 19, isAlive: () => true, isGarrisoned: () => false },
        ];
      },
    },
    diplomacy: {
      areAllies: (a, b) => a === b,
    },
  };
}

describe('IsoFogMath — rounded visibility circles & smooth explored field', () => {
  test('ISO circle radii maintain exact 2:1 isometric projection ratio', () => {
    expect(ISO_CIRCLE_RX_PER_TILE / ISO_CIRCLE_RY_PER_TILE).toBeCloseTo(2.0, 6);
    const proj = projectVisionCircleToCanvas(
      { x: 10, y: 10, radius: 10 },
      0,
      0,
      0,
      1,
      800,
      600,
      0.5,
      0.5,
    );
    expect(proj.rx / proj.ry).toBeCloseTo(2.0, 6);
  });

  test('collectLiveVisionCircles uses smooth interpolated positions, allied radii, and skips garrisoned/enemy units', () => {
    const loop = makeLoop(() => true, (x, y) => (x === 27 && y === 27 ? 1 : 0), 30);
    const renderPos = new Map([[1, { renderX: 5.4, renderY: 5.7 }]]);
    const circles = collectLiveVisionCircles(loop, 1, renderPos);

    expect(circles.some((c) => c.x === 10 && c.y === 10 && c.radius === 16.2)).toBe(true);
    expect(circles.some((c) => c.x === 14 && c.y === 10 && c.radius === 14.5)).toBe(true);
    expect(circles.some((c) => c.x === 8 && c.y === 12 && c.radius === 9.5)).toBe(true);
    expect(circles.some((c) => Math.abs(c.x - 5.4) < 1e-6 && Math.abs(c.y - 5.7) < 1e-6 && c.radius === 7.4)).toBe(true);
    // Excludes enemy castle & unit and garrisoned allied unit
    expect(circles.some((c) => c.x === 20 && c.y === 20)).toBe(false);
    expect(circles.some((c) => c.x === 19 && c.y === 19)).toBe(false);
    expect(circles.some((c) => c.x === 6 && c.y === 6)).toBe(false);
    // Adds coarse fallback vision circle for uncovered owned territory at (27, 27)
    expect(circles.some((c) => c.x === 27 && c.y === 27 && c.radius === 4.5)).toBe(true);
  });

  test('buildSmoothedExploredField upsamples 2x and produces monotonic soft falloff at explored edge', () => {
    const loop = makeLoop((x, y) => x >= 8 && x <= 14 && y >= 8 && y <= 14);
    const field = buildSmoothedExploredField(loop.map);
    expect(field.width).toBe(48);
    expect(field.height).toBe(48);

    const sample = (mx: number, my: number) => field.data[my * field.width + mx];
    // Deep inside explored patch -> fully clear (1.0)
    expect(sample(22, 22)).toBe(1);
    // Deep outside explored patch -> fully opaque abyss (0.0)
    expect(sample(2, 2)).toBe(0);
    // Transition across x edge (mx from 14 -> 18) ramps smoothly between 0 and 1
    const edgeVals = [sample(13, 22), sample(15, 22), sample(16, 22), sample(18, 22)];
    for (let i = 1; i < edgeVals.length; i++) {
      expect(edgeVals[i]).toBeGreaterThanOrEqual(edgeVals[i - 1]);
    }
    expect(edgeVals.some((v) => v > 0.05 && v < 0.95)).toBe(true);
  });
});
