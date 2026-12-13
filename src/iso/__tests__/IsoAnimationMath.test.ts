import { BuildingType } from '../../economy/types';
import { GameLoop } from '../../game/GameLoop';
import { Map as GameMap } from '../../game/Map';
import { UnitState } from '../../game/types';
import {
  computeBuildingAnimationState,
  computeFallingTreePose,
  computeSproutSaplingScale,
  createUnitMotionTrack,
  stepUnitMotionTrack,
} from '../IsoAnimationMath';

describe('Halved GameLoop Base Speed (5 Hz)', () => {
  test('BASE_TICK_INTERVAL is 0.2s (5 ticks/sec) and getTickAlpha interpolates [0..1)', () => {
    expect(GameLoop.BASE_TICK_INTERVAL).toBeCloseTo(0.2, 6);

    const map = new GameMap(20, 20);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;

    expect(loop.state.ticks).toBe(0);
    expect(loop.getTickAlpha()).toBeCloseTo(0, 5);

    // At 1x speed, 0.10s is half a tick — should not fire a tick yet
    loop.update(0.1);
    expect(loop.state.ticks).toBe(0);
    expect(loop.getTickAlpha()).toBeCloseTo(0.5, 5);

    // Another 0.11s advances past 0.20s -> triggers exactly 1 tick at 1x speed
    loop.update(0.11);
    expect(loop.state.ticks).toBe(1);
    expect(loop.getTickAlpha()).toBeGreaterThanOrEqual(0);
    expect(loop.getTickAlpha()).toBeLessThan(0.2);

    // At 2x speed, 0.11s reaches 0.22s simulated time -> triggers 1 tick
    loop.setGameSpeed(2.0);
    loop.update(0.11);
    expect(loop.state.ticks).toBe(2);
  });
});

describe('IsoAnimationMath', () => {
  test('stepUnitMotionTrack interpolates smoothly across ticks, steps 6 walk frames, and emits footfalls', () => {
    const track = createUnitMotionTrack(10, 10, 1);

    // Same tick midpoint stays cleanly at initial position
    const p0 = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0.5, 0.1, 7);
    expect(p0.renderX).toBe(10);
    expect(p0.renderY).toBe(10);
    expect(p0.idleFrame).toBeGreaterThanOrEqual(0);
    expect(p0.idleFrame).toBeLessThanOrEqual(1);

    // Tick 2 advances position by 1 tile SE (+x, +y)
    const mid = stepUnitMotionTrack(track, 11, 11, UnitState.Moving, 2, 0.5, 0.25, 7);
    expect(mid.renderX).toBeCloseTo(10.5, 4);
    expect(mid.renderY).toBeCloseTo(10.5, 4);
    expect(mid.walkFrame).toBeGreaterThanOrEqual(0);
    expect(mid.walkFrame).toBeLessThan(6);
    expect(mid.bobY).toBeLessThanOrEqual(0);

    // Advance sub-tick alpha across stride threshold -> should emit footstep event cleanly
    let sawFootstep = mid.steppedNow;
    for (let a = 0.6; a <= 1.0; a += 0.1) {
      const p = stepUnitMotionTrack(track, 11, 11, UnitState.Moving, 2, a, 0.35, 7);
      if (p.steppedNow) sawFootstep = true;
    }
    // Continue one more full tile in tick 3 to guarantee crossing a stride boundary
    const pNext = stepUnitMotionTrack(track, 12, 12, UnitState.Moving, 3, 1.0, 0.5, 7);
    if (pNext.steppedNow) sawFootstep = true;
    expect(sawFootstep).toBe(true);
  });

  test('stepUnitMotionTrack computes 4-frame work/combat cycles and faces aim targets', () => {
    const track = createUnitMotionTrack(10, 10, 1);
    // Target to upper-left NW (8, 10): sx = -2 < 0, sy = -2 < 0 -> backFacing & facingFlip
    const nw = stepUnitMotionTrack(track, 10, 10, UnitState.Working, 1, 0, 0.4, 0, 8, 10);
    expect(nw.backFacing).toBe(true);
    expect(nw.facingFlip).toBe(true);
    expect(nw.workFrame).toBeGreaterThanOrEqual(0);
    expect(nw.workFrame).toBeLessThan(4);

    // Target to lower-left SW (10, 12): sx = -2 < 0, sy = +2 >= 0 -> front + facingFlip
    const sw = stepUnitMotionTrack(track, 10, 10, UnitState.Fighting, 1, 0, 0.6, 0, 10, 12);
    expect(sw.backFacing).toBe(false);
    expect(sw.facingFlip).toBe(true);
  });

  test('computeBuildingAnimationState gates indoor workshops on active inputs, workers & pause flags', () => {
    const activeSawmill = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 8,
      productionProgress: 0.4,
      workerInside: true,
      doorOpenTimer: 4,
    });
    expect(activeSawmill.mechanismKind).toBe('sawmill');
    expect(activeSawmill.isProducing).toBe(true);
    expect(activeSawmill.windowLit).toBe(true);
    expect(activeSawmill.doorOpen).toBe(true);

    const starvedSawmill = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 0,
      productionProgress: 0,
      workerInside: false,
      doorOpenTimer: 0,
    });
    expect(starvedSawmill.isProducing).toBe(false);
    expect(starvedSawmill.windowLit).toBe(false);

    const pausedTargetMill = computeBuildingAnimationState({
      kind: BuildingType.Mill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: true,
      assignedSettlers: [2],
      productionCounter: 10,
      productionProgress: 0.5,
      workerInside: true,
      doorOpenTimer: 0,
    });
    expect(pausedTargetMill.isProducing).toBe(false);

    const constructionSite = computeBuildingAnimationState(
      {
        kind: BuildingType.Bakery,
        constructionProgress: 0.5,
        isActive: false,
        targetPaused: false,
        assignedSettlers: [],
        productionCounter: 0,
        productionProgress: 0,
        workerInside: false,
        doorOpenTimer: 0,
      },
      true,
    );
    expect(constructionSite.isConstructing).toBe(true);
    expect(constructionSite.mechanismKind).toBe('construction');
    expect(constructionSite.isProducing).toBe(true);
  });

  test('computeFallingTreePose & computeSproutSaplingScale produce smooth non-NaN arcs', () => {
    const start = computeFallingTreePose(0, 1.4);
    const hit = computeFallingTreePose(0.9, 1.4);
    const fade = computeFallingTreePose(1.35, 1.4);

    expect(start.angleRad).toBeCloseTo(0, 4);
    expect(start.impactProgress).toBe(0);
    expect(hit.angleRad).toBeGreaterThan(1.2);
    expect(hit.impactProgress).toBeGreaterThan(0);
    expect(fade.alpha).toBeLessThan(0.5);

    expect(computeSproutSaplingScale(0, 0.9)).toBeCloseTo(0.2, 4);
    expect(computeSproutSaplingScale(0.495, 0.9)).toBeGreaterThan(1.0);
    expect(computeSproutSaplingScale(0.9, 0.9)).toBeCloseTo(1.0, 4);
  });

  test('world scale constants keep settlers, wares, and wildlife proportioned to buildings', async () => {
    const {
      UNIT_WORLD_SCALE,
      CARRIED_WARE_SCALE,
      GROUND_WARE_SCALE,
      WILDLIFE_GRAZER_SCALE,
      WILDLIFE_BUTTERFLY_SCALE,
      WILDLIFE_BIRD_SCALE,
    } = await import('../IsoAnimationMath');

    const settlerPx = 34 * UNIT_WORLD_SCALE;
    const smallHouseRatio = settlerPx / 83.5;
    const castleRatio = settlerPx / 131;

    expect(smallHouseRatio).toBeGreaterThanOrEqual(0.18);
    expect(smallHouseRatio).toBeLessThanOrEqual(0.25);
    expect(castleRatio).toBeGreaterThanOrEqual(0.13);
    expect(castleRatio).toBeLessThanOrEqual(0.17);

    expect(CARRIED_WARE_SCALE).toBeGreaterThan(0.5);
    expect(CARRIED_WARE_SCALE).toBeLessThan(0.8);
    expect(GROUND_WARE_SCALE).toBeGreaterThan(0.5);
    expect(GROUND_WARE_SCALE).toBeLessThan(0.8);

    expect(26 * WILDLIFE_GRAZER_SCALE).toBeLessThan(settlerPx);
    expect(21 * WILDLIFE_BUTTERFLY_SCALE).toBeLessThan(10);
    expect(WILDLIFE_BIRD_SCALE).toBeGreaterThan(0.4);
    expect(WILDLIFE_BIRD_SCALE).toBeLessThan(0.7);
  });
});
