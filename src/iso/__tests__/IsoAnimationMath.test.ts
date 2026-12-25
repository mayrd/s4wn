import { BuildingType } from '../../economy/types';
import { GameLoop } from '../../game/GameLoop';
import { Map as GameMap } from '../../game/Map';
import { UnitKind, UnitState } from '../../game/types';
import {
  BASE_ANIM_PACE,
  GROUND_WARE_SCALE,
  GROUND_WARE_VISUAL_CENTER_DY,
  computeBuildingAnimationState,
  computeFallingTreePose,
  computeSproutSaplingScale,
  createUnitMotionTrack,
  getGroundWareSlotOffset,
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
  test('stepUnitMotionTrack interpolates smoothly across ticks, steps 8 walk frames without double-bounce, and emits footfalls', () => {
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
    expect(mid.walkFrame).toBeLessThan(8);
    // Atlas already encodes stride bob; runtime bobY stays calm without double-bouncing
    expect(Math.abs(mid.bobY)).toBeLessThanOrEqual(0.5);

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

  test('stepUnitMotionTrack computes 6-frame work/combat cycles and smoothly turns toward aim targets', () => {
    const track = createUnitMotionTrack(10, 10, 1);
    // Target to upper-left NW (8, 10): sx = -2 < 0, sy = -2 < 0 -> backFacing & facingFlip
    const nw = stepUnitMotionTrack(track, 10, 10, UnitState.Working, 1, 0, 0.4, 0, 8, 10, 'woodcutter', 'axe');
    expect(nw.backFacing).toBe(true);
    expect(nw.facingFlip).toBe(true);
    expect(nw.workFrame).toBeGreaterThanOrEqual(0);
    expect(nw.workFrame).toBeLessThan(6);

    // Turn smoothly over time toward lower-left SW (10, 12): sx = -2 < 0, sy = +2 >= 0 -> front + facingFlip
    let sw = nw;
    for (let i = 1; i <= 12; i++) {
      sw = stepUnitMotionTrack(track, 10, 10, UnitState.Fighting, 1, 0, 0.4 + i * 0.05, 0, 10, 12, 'swordsman');
    }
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

  test('idle settlers cycle randomly across classic Settlers IV vignettes without immediate repeats and reset on move', async () => {
    const { SETTLER_IDLE_QUIRKS, getSettlerRoleSpec } = await import('../IsoAnimationMath');
    const seenVariants = new Set<string>();
    const seenFx = new Set<string>();
    const seenIdleFrames = new Set<number>();
    let sawRotation = false;

    // Sample across civilian settler + builder so all 9 idle quirks (including inspect_gear & rope_jumping) are exercised
    for (let u = 1; u <= 16; u++) {
      const role = u <= 10 ? 'settler' : 'builder';
      const track = createUnitMotionTrack(5 + u, 8, 1, u * 997);
      let t = 0;
      for (let step = 0; step < 320; step++) {
        t += 0.25;
        const pose = stepUnitMotionTrack(track, 5 + u, 8, UnitState.Idle, 1, 0, t, u, null, null, role);
        seenVariants.add(pose.idleVariant);
        seenIdleFrames.add(pose.idleFrame);
        if (pose.idleFx !== 'none') seenFx.add(pose.idleFx);
        if (Math.abs(pose.rotationRad) > 0.01) sawRotation = true;
      }
    }

    for (const q of SETTLER_IDLE_QUIRKS) {
      expect(seenVariants.has(q)).toBe(true);
    }
    expect(seenVariants.has('breathe')).toBe(true);
    expect(seenIdleFrames.size).toBe(2);
    expect(seenFx.has('bubblegum')).toBe(true);
    expect(seenFx.has('book')).toBe(true);
    expect(seenFx.has('jumprope')).toBe(true);
    expect(seenFx.has('whistle')).toBe(true);
    expect(seenFx.has('pebble')).toBe(true);
    expect(seenFx.has('sweat')).toBe(true);
    expect(sawRotation).toBe(true);

    // Armored swordsmen use their disciplined military idle pool (no jump rope)
    expect(getSettlerRoleSpec('swordsman').idlePool).not.toContain('rope_jumping');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('rope_jumping');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('chewing_gum');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('reading_book');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('whistling');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('loitering');

    // Explicitly verify a single unit never triggers the exact same quirk twice in consecutive quirk transitions
    const single = createUnitMotionTrack(12, 12, 1, 42);
    const quirkSequence: string[] = [];
    let wasBreathe = true;
    for (let step = 1; step <= 420; step++) {
      const pose = stepUnitMotionTrack(single, 12, 12, UnitState.Idle, 1, 0, step * 0.2, 1, null, null, 'settler');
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

    // Switching to Moving resets back to neutral breathe & smoothly damps rotation toward 0
    let movingPose = stepUnitMotionTrack(single, 13, 12, UnitState.Moving, 2, 0.5, 85, 1, null, null, 'settler');
    for (let k = 1; k <= 8; k++) {
      movingPose = stepUnitMotionTrack(single, 13 + k * 0.1, 12, UnitState.Moving, 2, 0.5, 85 + k * 0.08, 1, null, null, 'settler');
    }
    expect(movingPose.idleVariant).toBe('breathe');
    expect(Math.abs(movingPose.rotationRad)).toBeLessThan(0.01);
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

  test('resolveUnitSpriteKey equips assigned Settlers with active tool work, crouch, and 8-direction walk sprites', () => {
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'axe', false, 0, 0, 4)).toBe('woodcutter_work_4');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'pickaxe', false, 0, 0, 5)).toBe('miner_work_5');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'saw', false, 0, 0, 3)).toBe('builder_work_3');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'hammer', false, 0, 0, 0)).toBe('builder_work_0');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'scythe', false, 0, 0, 2)).toBe('farmer_work_2');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Moving, true, 'saw', true, 7, 0, 0)).toBe('settler_carry_walk_ne_7');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Moving, false, 'axe', false, 3, 0, 0, null, 's')).toBe('woodcutter_walk_s_3');
    expect(resolveUnitSpriteKey(UnitKind.Swordsman, UnitState.Moving, false, null, false, 5, 0, 0, null, 'e')).toBe('swordsman_walk_e_5');
    expect(resolveUnitSpriteKey(UnitKind.Bowman, UnitState.Moving, false, null, true, 1, 0, 0, null, 'n')).toBe('archer_walk_n_1');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, false, null, false, 0, 1, 0)).toBe('settler_idle_front_1');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, false, null, false, 0, 0, 0, 3)).toBe('settler_crouch_front_3');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, true, null, true, 0, 0, 0, 2)).toBe('settler_carry_crouch_back_2');
  });

  test('pick_up & put_down crouch choreography bends smoothly down and hands off carried ware along curved hand arc', () => {
    const track = createUnitMotionTrack(10, 10, 1);

    // Pick-up sequence: bends empty-handed (0..0.4), lifts ware from ground to chest (0.45..1.0)
    const reachDown = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0, 0.1, 5, 11, 10, 'settler', null, 'pick_up', 0.25);
    expect(reachDown.crouchFrame).toBeGreaterThanOrEqual(1);
    expect(reachDown.wareVisibleDuringAction).toBe(false);

    const grabBottom = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0, 0.2, 5, 11, 10, 'settler', null, 'pick_up', 0.50);
    expect(grabBottom.crouchFrame).toBe(3);
    expect(grabBottom.wareVisibleDuringAction).toBe(true);
    expect(grabBottom.wareOffsetY).toBeGreaterThan(4); // Near ground

    const standUp = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0, 0.45, 5, 11, 10, 'settler', null, 'pick_up', 0.95);
    expect(standUp.crouchFrame).toBeLessThanOrEqual(1);
    expect(standUp.wareVisibleDuringAction).toBe(true);
    expect(standUp.wareOffsetY).toBeLessThan(grabBottom.wareOffsetY); // Lifted toward chest

    // Put-down sequence: lowers ware toward ground then rises empty-handed
    const lowerStart = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 2, 0, 0.6, 5, 11, 10, 'settler_carry', null, 'put_down', 0.15);
    expect(lowerStart.wareVisibleDuringAction).toBe(true);
    const setDown = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 2, 0, 0.8, 5, 11, 10, 'settler_carry', null, 'put_down', 0.52);
    expect(setDown.crouchFrame).toBe(3);
    expect(setDown.wareVisibleDuringAction).toBe(true);
    expect(setDown.wareOffsetY).toBeGreaterThan(lowerStart.wareOffsetY);

    const riseEmpty = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 2, 0, 1.0, 5, 11, 10, 'settler_carry', null, 'put_down', 0.90);
    expect(riseEmpty.wareVisibleDuringAction).toBe(false);
    expect(riseEmpty.crouchFrame).toBeLessThanOrEqual(1);
  });

  test('continuous turning smoothly rotates headingRad with foreshortening instead of abrupt 1-frame flips', () => {
    const track = createUnitMotionTrack(10, 10, 1);
    // Start moving SE (+1, +1) -> heading = +PI/2 (downward)
    const p0 = stepUnitMotionTrack(track, 11, 11, UnitState.Moving, 2, 1, 0.1, 9, null, null, 'settler');
    const h0 = p0.headingRad;

    // Suddenly reverse NW (-1, -1) -> heading rotates gradually over ~0.35s, foreshortening during turn
    const p1 = stepUnitMotionTrack(track, 10, 10, UnitState.Moving, 3, 0.2, 0.14, 9, null, null, 'settler');
    expect(Math.abs(p1.headingRad - h0)).toBeGreaterThan(0.1);
    expect(Math.abs(p1.headingRad - h0)).toBeLessThan(Math.PI * 0.6);
    expect(p1.scaleX).toBeLessThan(0.99);
  });

  test('8-direction walk progression tracks sector turns, slope cadence, alternating stepSide, and passing start', () => {
    const flatTrack = createUnitMotionTrack(10, 10, 1);

    // Idle -> Moving starts near passing frame 3 (quarter-cycle of 12f) rather than an abrupt wide split at 0
    const firstStep = stepUnitMotionTrack(flatTrack, 10.02, 10, UnitState.Moving, 2, 1, 0.1, 1, null, null, 'swordsman');
    expect(firstStep.isMoving).toBe(true);
    expect(firstStep.walkFrame).toBe(3);
    expect(firstStep.walkDir).toBe('se');
    expect(firstStep.walkMirrorX).toBe(false);
    expect(firstStep.stepSide).toBe('left');
    expect(firstStep.rotationRad).toBeCloseTo(0, 5);

    // Turning smoothly from SE (+x) -> E (+x, -y) -> NW (-x) updates walkDir cleanly & mirrors NW
    let pose = firstStep;
    const seenDirs = new Set<string>([pose.walkDir]);
    for (let k = 1; k <= 12; k++) {
      pose = stepUnitMotionTrack(
        flatTrack,
        10.02 + k * 0.12,
        10 - k * 0.12,
        UnitState.Moving,
        2 + k,
        1,
        0.1 + k * 0.04,
        1,
        null,
        null,
        'swordsman',
      );
      seenDirs.add(pose.walkDir);
    }
    expect(seenDirs.has('e')).toBe(true);

    let nwPose = pose;
    for (let k = 1; k <= 16; k++) {
      nwPose = stepUnitMotionTrack(
        flatTrack,
        11.46 - k * 0.12,
        8.56,
        UnitState.Moving,
        20 + k,
        1,
        0.6 + k * 0.04,
        1,
        null,
        null,
        'swordsman',
      );
    }
    expect(nwPose.walkDir).toBe('ne');
    expect(nwPose.walkMirrorX).toBe(true);

    // Alternating left/right stepSide across half cycles & slower uphill slope cadence + slight uphill lean on E
    const flatRef = createUnitMotionTrack(5, 5, 1);
    const hillTrack = createUnitMotionTrack(5, 5, 1);
    const sidesSeen = new Set<'left' | 'right'>();
    let flatTotalDist = 0;
    let hillTotalDist = 0;
    for (let k = 0; k < 20; k++) {
      const fPose = stepUnitMotionTrack(flatRef, 5 + (k + 1) * 0.06, 5 - (k + 1) * 0.06, UnitState.Moving, 2 + k, 1, k * 0.05, 2, null, null, 'settler', null, 'none', 0, 0);
      const hPose = stepUnitMotionTrack(hillTrack, 5 + (k + 1) * 0.06, 5 - (k + 1) * 0.06, UnitState.Moving, 2 + k, 1, k * 0.05, 3, null, null, 'settler', null, 'none', 0, 0.8);
      sidesSeen.add(fPose.stepSide);
      if (k === 19) {
        flatTotalDist = flatRef.walkDist;
        hillTotalDist = hillTrack.walkDist;
        expect(Math.abs(hPose.rotationRad)).toBeGreaterThan(0.01);
        expect(Math.abs(fPose.rotationRad)).toBeLessThan(0.001);
      }
    }
    expect(sidesSeen.has('left')).toBe(true);
    expect(sidesSeen.has('right')).toBe(true);
    expect(hillTotalDist).toBeLessThan(flatTotalDist);
  });

  test('Pathfinder.trimStart prevents walking backwards to integer start tile & dual unit atlases satisfy all 9 role plans + 540 full-stride walk frames', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const { Path, Pathfinder } = await import('../../game/Pathfinder');
    const { SETTLER_ROLE_SPECS, WALK_DIRECTIONS_CANONICAL, WALK_FRAME_COUNT } = await import('../SettlerAnimationSpecs');

    // Unit at (10.7, 10.8) heading to (12, 11): tiles[0]=(10,10) must be trimmed
    const raw = new Path([{ x: 10, y: 10 }, { x: 11, y: 11 }, { x: 12, y: 11 }]);
    const trimmed = Pathfinder.trimStart(raw, 10.7, 10.8);
    expect(trimmed.start()).toEqual({ x: 11, y: 11 });

    // Verify units_atlas.json + units_tunic_atlas.json (idle/crouch/work),
    // units_walk_atlas.json + units_walk_tunic_atlas.json (540 12-frame 8-dir walk frames), and specs
    const atlasPath = path.resolve(__dirname, '../../../assets/sprites/units_atlas.json');
    const tunicAtlasPath = path.resolve(__dirname, '../../../assets/sprites/units_tunic_atlas.json');
    const walkAtlasPath = path.resolve(__dirname, '../../../assets/sprites/units_walk_atlas.json');
    const walkTunicAtlasPath = path.resolve(__dirname, '../../../assets/sprites/units_walk_tunic_atlas.json');
    const plansPath = path.resolve(__dirname, '../../../scripts/iso_sprites/settler_plans.json');
    const walkSpecsPath = path.resolve(__dirname, '../../../scripts/iso_sprites/walk_specs.json');

    const atlas = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));
    const tunicAtlas = JSON.parse(fs.readFileSync(tunicAtlasPath, 'utf8'));
    const walkAtlas = JSON.parse(fs.readFileSync(walkAtlasPath, 'utf8'));
    const walkTunicAtlas = JSON.parse(fs.readFileSync(walkTunicAtlasPath, 'utf8'));
    const plans = JSON.parse(fs.readFileSync(plansPath, 'utf8'));
    const walkSpecs = JSON.parse(fs.readFileSync(walkSpecsPath, 'utf8'));

    expect(WALK_FRAME_COUNT).toBe(12);
    let walkFrameCount = 0;
    for (const [role, spec] of Object.entries(SETTLER_ROLE_SPECS)) {
      expect(plans.roles[role]).toBeDefined();
      expect(walkSpecs.roles[role]).toBeDefined();

      for (const dir of WALK_DIRECTIONS_CANONICAL) {
        for (let f = 0; f < WALK_FRAME_COUNT; f++) {
          const k = `${role}_walk_${dir}_${f}`;
          const entry = walkAtlas.frames[k];
          expect(entry).toBeDefined();
          expect(entry.frame.w).toBe(walkSpecs.canvas.w);
          expect(entry.frame.h).toBe(walkSpecs.canvas.h);
          expect(walkTunicAtlas.frames[`${k}_tunic`]).toBeDefined();
          walkFrameCount++;
        }
      }

      for (const dir of ['front', 'back']) {
        for (let f = 0; f < 2; f++) {
          const k = `${role}_idle_${dir}_${f}`;
          expect(atlas.frames[k]).toBeDefined();
          expect(tunicAtlas.frames[`${k}_tunic`]).toBeDefined();
        }
        for (let f = 0; f < 4; f++) {
          const k = `${role}_crouch_${dir}_${f}`;
          expect(atlas.frames[k]).toBeDefined();
          expect(tunicAtlas.frames[`${k}_tunic`]).toBeDefined();
        }
      }
      if (spec.hasWorkCycle) {
        for (let f = 0; f < 6; f++) {
          const k = `${role}_work_${f}`;
          expect(atlas.frames[k]).toBeDefined();
          expect(tunicAtlas.frames[`${k}_tunic`]).toBeDefined();
        }
      }
    }
    expect(walkFrameCount).toBe(540);
    expect(Object.keys(walkAtlas.frames).length).toBe(540);
  });

  test('getGroundWareSlotOffset centers single wares at ox=0 and stacks row 1 upward', () => {
    expect(getGroundWareSlotOffset(0)).toEqual({ ox: 0, oy: 3 });
    expect(getGroundWareSlotOffset(1)).toEqual({ ox: -7, oy: 3 });
    expect(getGroundWareSlotOffset(2)).toEqual({ ox: 7, oy: 3 });
    const row1 = getGroundWareSlotOffset(3);
    expect(row1.ox).toBe(0);
    expect(row1.oy).toBeCloseTo(-2.5, 4);
    expect(GROUND_WARE_VISUAL_CENTER_DY).toBeCloseTo(-0.2 * 18 * GROUND_WARE_SCALE, 5);
  });

  test('sub-frame walk, work, and idle crossfade blends progress smoothly with lively workRateHz', async () => {
    const { getSettlerRoleSpec } = await import('../SettlerAnimationSpecs');
    expect(getSettlerRoleSpec('woodcutter').workRateHz).toBeGreaterThanOrEqual(5.0);
    expect(getSettlerRoleSpec('builder').workRateHz).toBeGreaterThanOrEqual(5.5);
    expect(getSettlerRoleSpec('swordsman').workRateHz).toBeGreaterThanOrEqual(6.5);

    const walkTrack = createUnitMotionTrack(5, 5, 1);
    let sawWalkBlend = false;
    for (let k = 1; k <= 20; k++) {
      const p = stepUnitMotionTrack(walkTrack, 5 + k * 0.04, 5, UnitState.Moving, 2 + k, 1, k * 0.03, 1, null, null, 'settler');
      expect(p.walkFrameBlend).toBeGreaterThanOrEqual(0);
      expect(p.walkFrameBlend).toBeLessThanOrEqual(1);
      expect(p.walkFrameNext).toBe((p.walkFrame + 1) % 12);
      if (p.walkFrameBlend > 0.05 && p.walkFrameBlend < 0.95) sawWalkBlend = true;
    }
    expect(sawWalkBlend).toBe(true);

    const workTrack = createUnitMotionTrack(5, 5, 1);
    let sawWorkBlend = false;
    const workFrames = new Set<number>();
    for (let k = 0; k < 30; k++) {
      const p = stepUnitMotionTrack(workTrack, 5, 5, UnitState.Working, 10, 0, k * 0.04, 2, 6, 5, 'woodcutter', 'axe');
      expect(p.workFrameBlend).toBeGreaterThanOrEqual(0);
      expect(p.workFrameBlend).toBeLessThanOrEqual(1);
      expect(p.workFrameNext).toBe((p.workFrame + 1) % 6);
      workFrames.add(p.workFrame);
      if (p.workFrameBlend > 0.05 && p.workFrameBlend < 0.95) sawWorkBlend = true;
    }
    expect(sawWorkBlend).toBe(true);
    expect(workFrames.size).toBeGreaterThanOrEqual(4);

    const idleTrack = createUnitMotionTrack(5, 5, 1);
    let sawIdleBlend = false;
    for (let k = 0; k < 20; k++) {
      const p = stepUnitMotionTrack(idleTrack, 5, 5, UnitState.Idle, 10, 0, k * 0.2, 3, null, null, 'settler');
      expect(p.idleFrameBlend).toBeGreaterThanOrEqual(0);
      expect(p.idleFrameBlend).toBeLessThanOrEqual(1);
      if (p.idleFrameBlend > 0.05 && p.idleFrameBlend < 0.95) sawIdleBlend = true;
    }
    expect(sawIdleBlend).toBe(true);
  });

  test('computeFoliageWindTransform yields continuous travelling gusts scaled by species stiffness', async () => {
    const { computeFoliageWindTransform } = await import('../IsoAnimationMath');
    const a = computeFoliageWindTransform(0.0, 4, 6, 'oak');
    const b = computeFoliageWindTransform(0.016, 4, 6, 'oak');
    const c = computeFoliageWindTransform(0.5, 4, 6, 'oak');
    // Continuous per-frame step without jumps
    expect(Math.abs(b.skewX - a.skewX)).toBeLessThan(0.01);
    expect(Math.abs(c.skewX - a.skewX)).toBeGreaterThan(0.005);
    expect(a.scaleYMul).toBeLessThanOrEqual(1);
    expect(a.scaleYMul).toBeGreaterThan(0.95);

    // Reeds sway more strongly than stiff oaks at the same gust phase
    const reedSamples = Array.from({ length: 20 }, (_, i) =>
      Math.abs(computeFoliageWindTransform(i * 0.25, 3, 5, 'reeds').skewX),
    );
    const oakSamples = Array.from({ length: 20 }, (_, i) =>
      Math.abs(computeFoliageWindTransform(i * 0.25, 3, 5, 'oak').skewX),
    );
    expect(Math.max(...reedSamples)).toBeGreaterThan(Math.max(...oakSamples) * 2.0);
  });

  test('mixRgbHex blends RGB channels accurately and clamps factor to [0, 1]', async () => {
    const { mixRgbHex } = await import('../IsoAnimationMath');
    expect(mixRgbHex(0xe5534b, 0xffffff, 0)).toBe(0xe5534b);
    expect(mixRgbHex(0xe5534b, 0xffffff, 1)).toBe(0xffffff);
    expect(mixRgbHex(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixRgbHex(0x204060, 0x80a0c0, 0.5)).toBe(0x507090);
    expect(mixRgbHex(0x112233, 0xaabbcc, -0.5)).toBe(0x112233);
    expect(mixRgbHex(0x112233, 0xaabbcc, 2.0)).toBe(0xaabbcc);
  });

  test('computeDeathMistPuffs rises smoothly, expands, fades out, and is deterministic per seed', async () => {
    const { DEATH_MIST_DURATION, computeDeathMistPuffs } = await import('../IsoAnimationMath');
    expect(DEATH_MIST_DURATION).toBeGreaterThan(2.0);
    expect(computeDeathMistPuffs(0, DEATH_MIST_DURATION, 7)).toEqual([]);
    expect(computeDeathMistPuffs(-0.1, DEATH_MIST_DURATION, 7)).toEqual([]);
    expect(computeDeathMistPuffs(DEATH_MIST_DURATION, DEATH_MIST_DURATION, 7)).toEqual([]);
    expect(computeDeathMistPuffs(1, 0, 7)).toEqual([]);

    const early = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.15, DEATH_MIST_DURATION, 42);
    const peak = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.25, DEATH_MIST_DURATION, 42);
    const mid = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.55, DEATH_MIST_DURATION, 42);
    const late = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.8, DEATH_MIST_DURATION, 42);
    const ending = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.95, DEATH_MIST_DURATION, 42);

    expect(mid.length).toBe(8);
    expect(mid.some((p) => p.sprite === 'smoke')).toBe(true);
    expect(mid.some((p) => p.sprite === 'steam')).toBe(true);

    const avg = (items: number[]) => items.reduce((a, b) => a + b, 0) / items.length;
    const earlyY = avg(early.map((p) => p.offsetY));
    const midY = avg(mid.map((p) => p.offsetY));
    const lateY = avg(late.map((p) => p.offsetY));
    expect(midY).toBeLessThan(earlyY);
    expect(lateY).toBeLessThan(midY);

    const earlyScale = avg(early.map((p) => p.scale));
    const midScale = avg(mid.map((p) => p.scale));
    const lateScale = avg(late.map((p) => p.scale));
    expect(midScale).toBeGreaterThan(earlyScale);
    expect(lateScale).toBeGreaterThan(midScale);

    const peakAlpha = avg(peak.map((p) => p.alpha));
    const midAlpha = avg(mid.map((p) => p.alpha));
    const lateAlpha = avg(late.map((p) => p.alpha));
    const endingAlpha = avg(ending.map((p) => p.alpha));
    expect(peakAlpha).toBeGreaterThan(midAlpha);
    expect(midAlpha).toBeGreaterThan(lateAlpha);
    expect(lateAlpha).toBeGreaterThan(0.08);
    expect(endingAlpha).toBeGreaterThanOrEqual(0);
    expect(endingAlpha).toBeLessThan(0.12);
    expect(endingAlpha).toBeLessThan(midAlpha * 0.25);

    const midSame = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.55, DEATH_MIST_DURATION, 42);
    const midOther = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.55, DEATH_MIST_DURATION, 99);
    expect(midSame).toEqual(mid);
    expect(midOther.map((p) => p.offsetX)).not.toEqual(mid.map((p) => p.offsetX));
  });
});
