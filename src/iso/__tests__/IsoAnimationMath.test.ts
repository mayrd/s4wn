import { BuildingType } from '../../economy/types';
import { GameLoop } from '../../game/GameLoop';
import { Map as GameMap } from '../../game/Map';
import { UnitKind, UnitState } from '../../game/types';
import {
  BASE_ANIM_PACE,
  computeBuildingAnimationState,
  computeFallingTreePose,
  computeSproutSaplingScale,
  createUnitMotionTrack,
  resolveUnitSpriteKey,
  stepUnitMotionTrack,
} from '../IsoAnimationMath';

describe('Calm GameLoop Base Speed (2.5 Hz)', () => {
  test('BASE_TICK_INTERVAL is 0.4s (2.5 ticks/sec), BASE_ANIM_PACE is 0.6, and getTickAlpha interpolates [0..1)', () => {
    expect(GameLoop.BASE_TICK_INTERVAL).toBeCloseTo(0.4, 6);
    expect(BASE_ANIM_PACE).toBeCloseTo(0.6, 6);

    const map = new GameMap(20, 20);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;

    expect(loop.state.ticks).toBe(0);
    expect(loop.getTickAlpha()).toBeCloseTo(0, 5);

    // At 1x speed, 0.20s is half a tick — should not fire a tick yet
    loop.update(0.2);
    expect(loop.state.ticks).toBe(0);
    expect(loop.getTickAlpha()).toBeCloseTo(0.5, 5);

    // Another 0.21s advances past 0.40s -> triggers exactly 1 tick at 1x speed
    loop.update(0.21);
    expect(loop.state.ticks).toBe(1);
    expect(loop.getTickAlpha()).toBeGreaterThanOrEqual(0);
    expect(loop.getTickAlpha()).toBeLessThan(0.1);

    // At 2x speed, 0.21s reaches 0.42s simulated time -> triggers 1 tick
    loop.setGameSpeed(2.0);
    loop.update(0.21);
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

  test('idle settlers cycle randomly across all 5 quirks without immediate repeats and reset on move', async () => {
    const { SETTLER_IDLE_QUIRKS } = await import('../IsoAnimationMath');
    const seenVariants = new Set<string>();
    const seenFx = new Set<string>();
    const seenIdleFrames = new Set<number>();
    let sawRotation = false;

    for (let u = 1; u <= 8; u++) {
      const track = createUnitMotionTrack(5 + u, 8, 1, u * 997);
      let prevQuirk: string | null = null;
      let t = 0;
      for (let step = 0; step < 180; step++) {
        t += 0.25;
        const pose = stepUnitMotionTrack(track, 5 + u, 8, UnitState.Idle, 1, 0, t, u);
        seenVariants.add(pose.idleVariant);
        seenIdleFrames.add(pose.idleFrame);
        if (pose.idleFx !== 'none') seenFx.add(pose.idleFx);
        if (Math.abs(pose.rotationRad) > 0.01) sawRotation = true;
        if (pose.idleVariant !== 'breathe') {
          if (prevQuirk !== null && prevQuirk !== pose.idleVariant) {
            expect(pose.idleVariant).not.toBe(prevQuirk);
          }
          // Check when entering a new quirk right after breathe (track switches cleanly)
          prevQuirk = pose.idleVariant;
        }
      }
    }

    for (const q of SETTLER_IDLE_QUIRKS) {
      expect(seenVariants.has(q)).toBe(true);
    }
    expect(seenVariants.has('breathe')).toBe(true);
    expect(seenIdleFrames.size).toBeGreaterThanOrEqual(4);
    expect(seenFx.size).toBeGreaterThanOrEqual(2);
    expect(sawRotation).toBe(true);

    // Explicitly verify a single unit never triggers the exact same quirk twice in consecutive quirk transitions
    const single = createUnitMotionTrack(12, 12, 1, 42);
    const quirkSequence: string[] = [];
    let wasBreathe = true;
    for (let step = 1; step <= 260; step++) {
      const pose = stepUnitMotionTrack(single, 12, 12, UnitState.Idle, 1, 0, step * 0.2, 1);
      if (pose.idleVariant !== 'breathe' && wasBreathe) {
        quirkSequence.push(pose.idleVariant);
        wasBreathe = false;
      } else if (pose.idleVariant === 'breathe') {
        wasBreathe = true;
      }
    }
    expect(quirkSequence.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < quirkSequence.length; i++) {
      expect(quirkSequence[i]).not.toBe(quirkSequence[i - 1]);
    }

    // Switching to Moving immediately resets back to neutral breathe & zero rotation
    const movingPose = stepUnitMotionTrack(single, 13, 12, UnitState.Moving, 2, 0.5, 53, 1);
    expect(movingPose.idleVariant).toBe('breathe');
    expect(movingPose.rotationRad).toBe(0);
    expect(movingPose.idleFx).toBe('none');
  });

  test('idle production buildings pick context-appropriate random variants and reset when producing', async () => {
    const {
      pickAllowedBuildingIdleVariants,
      createBuildingIdleTrack,
      stepBuildingIdleTrack,
    } = await import('../IsoAnimationMath');

    const waterPool = pickAllowedBuildingIdleVariants('waterworks', BuildingType.Waterworks);
    expect(waterPool).not.toContain('chimney_wisp');
    expect(waterPool).toContain('breeze_sway');
    expect(waterPool).toContain('roof_bird');

    const bakeryPool = pickAllowedBuildingIdleVariants('bakery', BuildingType.Bakery);
    expect(bakeryPool).toContain('chimney_wisp');
    expect(bakeryPool).toContain('ember_breathe');

    const millPool = pickAllowedBuildingIdleVariants('mill', BuildingType.Mill);
    expect(millPool).toContain('breeze_sway');
    expect(millPool).toContain('roof_bird');

    // Multiple staggered idle buildings visit distinct variants without repeating back-to-back
    const track = createBuildingIdleTrack(3, 1337);
    const transitions: string[] = [];
    let prevActive: string | null = null;
    for (let step = 0; step < 260; step++) {
      const pose = stepBuildingIdleTrack(track, step * 0.25, 'bakery', BuildingType.Bakery, false);
      expect(pose.progress).toBeGreaterThanOrEqual(0);
      expect(pose.progress).toBeLessThanOrEqual(1);
      if (pose.variant !== 'calm' && pose.variant !== prevActive) {
        transitions.push(pose.variant);
        prevActive = pose.variant;
      } else if (pose.variant === 'calm') {
        prevActive = null;
      }
    }
    expect(new Set(transitions).size).toBeGreaterThanOrEqual(3);

    // Another building ID starts staggered cleanly
    const trackB = createBuildingIdleTrack(9, 1337);
    expect(trackB.duration).not.toBe(createBuildingIdleTrack(3, 1337).duration);

    // Active production immediately returns non-residence workshops to 'calm'
    const activeReset = stepBuildingIdleTrack(track, 70, 'bakery', BuildingType.Bakery, true);
    expect(activeReset.variant).toBe('calm');
    expect(activeReset.progress).toBe(0);
  });

  test('workerDriven workshops gate isProducing strictly on activelyProducing and expose doorOpenProgress', () => {
    const walking = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 0,
      productionProgress: 0,
      workerInside: false,
      doorOpenTimer: 2,
      doorOpenProgress: 0.5,
      workerDriven: true,
      activelyProducing: false,
    });
    expect(walking.isProducing).toBe(false);
    expect(walking.doorOpen).toBe(true);
    expect(walking.doorOpenProgress).toBeCloseTo(0.5, 5);

    const working = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 0,
      productionProgress: 0.4,
      workerInside: false,
      doorOpenTimer: 0,
      doorOpenProgress: 0,
      workerDriven: true,
      activelyProducing: true,
    });
    expect(working.isProducing).toBe(true);
    expect(working.doorOpen).toBe(false);
    expect(working.doorOpenProgress).toBe(0);
  });

  test('resolveUnitSpriteKey equips assigned Settlers with active tool work sprites and carry sprites', () => {
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'axe', false, 0, 0, 2)).toBe('woodcutter_work_2');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'pickaxe', false, 0, 0, 1)).toBe('miner_work_1');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'saw', false, 0, 0, 3)).toBe('builder_work_3');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'hammer', false, 0, 0, 0)).toBe('builder_work_0');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'scythe', false, 0, 0, 2)).toBe('farmer_work_2');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Moving, true, 'saw', true, 4, 0, 0)).toBe('settler_carry_back_4');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, false, null, false, 0, 1, 0)).toBe('settler_idle_front_1');
  });
});
