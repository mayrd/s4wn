/**
 * S4WN — Pure Isometric Unit & Production Animation Kinematics
 *
 * Strictly zero PixiJS/DOM dependencies so all interpolation, continuous turning,
 * crouch pickup/put-down choreography, profession job cycles, footfall timing,
 * workshop production gating, foliage physics, and classic Settlers IV idle
 * vignettes are 100% Jest-testable.
 */

import { BuildingType } from '../economy/types';
import type { BuildingData } from '../game/Economy';
import type { UnitActionCue } from '../game/Unit';
import { UnitKind, UnitState } from '../game/types';
import {
  CanonicalWalkDir,
  IsoFacing8,
  headingToIsoFacing8,
  resolveWalkDir8,
  velocityToIsoFacing,
} from './IsoProjection';
import {
  CARRY_HAND_OFFSETS_8,
  CROUCH_FRAME_COUNT,
  IDLE_FRAME_COUNT,
  IDLE_QUIRK_DURATIONS,
  SETTLER_IDLE_QUIRKS,
  SettlerIdleVariant,
  SettlerSpriteRole,
  WALK_DIRECTIONS_CANONICAL,
  WALK_FRAME_COUNT,
  WORK_FRAME_COUNT,
  getSettlerRoleSpec,
  resolveSettlerRole,
} from './SettlerAnimationSpecs';

export {
  CARRY_HAND_OFFSETS_8,
  SETTLER_IDLE_QUIRKS,
  WALK_DIRECTIONS_CANONICAL,
  getSettlerRoleSpec,
  resolveSettlerRole,
  WALK_FRAME_COUNT,
  IDLE_FRAME_COUNT,
  CROUCH_FRAME_COUNT,
  WORK_FRAME_COUNT,
};
export type { CanonicalWalkDir, IsoFacing8, SettlerIdleVariant, SettlerSpriteRole };

/** Calm animation clock multiplier at 1× speed so visual loops match the relaxed 2.5 Hz simulation pace. */
export const BASE_ANIM_PACE = 0.6;

/** World-space scale constants keeping settlers, wares, and wildlife proportioned to buildings. */
export const UNIT_WORLD_SCALE = 0.56;
export const CARRIED_WARE_SCALE = 0.62;
export const GROUND_WARE_SCALE = 0.72;
export const WILDLIFE_GRAZER_SCALE = 0.54;
export const WILDLIFE_BUTTERFLY_SCALE = 0.38;
export const WILDLIFE_BIRD_SCALE = 0.52;

const GROUND_WARE_COL_OFFSETS = [0, -7, 7] as const;
/** Logical sprite height (18px) × anchor delta (0.7 - 0.5 = 0.2) × GROUND_WARE_SCALE. */
export const GROUND_WARE_VISUAL_CENTER_DY = -0.2 * 18 * GROUND_WARE_SCALE;

/** Deterministic pixel offset of the `stackIdx`-th ground ware on a tile (center-first, 2 rows of 3). */
export function getGroundWareSlotOffset(stackIdx: number): { ox: number; oy: number } {
  const clamped = Math.max(0, Math.min(5, Math.floor(stackIdx)));
  const col = clamped % 3;
  const row = Math.floor(clamped / 3);
  return {
    ox: GROUND_WARE_COL_OFFSETS[col],
    oy: 3 - row * 5.5,
  };
}

export type SettlerIdleFx =
  | 'none'
  | 'sigh'
  | 'glint'
  | 'dust'
  | 'bubblegum'
  | 'book'
  | 'jumprope'
  | 'whistle'
  | 'pebble'
  | 'sweat';

export type BuildingIdleVariant =
  | 'calm'
  | 'chimney_wisp'
  | 'breeze_sway'
  | 'roof_bird'
  | 'ember_breathe'
  | 'courtyard_flutter';

export const BUILDING_IDLE_QUIRKS: readonly Exclude<BuildingIdleVariant, 'calm'>[] = [
  'chimney_wisp',
  'breeze_sway',
  'roof_bird',
  'ember_breathe',
  'courtyard_flutter',
];

export interface BuildingIdleTrack {
  variant: BuildingIdleVariant;
  lastVariant: BuildingIdleVariant;
  timer: number;
  duration: number;
  rngState: number;
  lastElapsed: number;
  side: 1 | -1;
}

export interface BuildingIdlePose {
  variant: BuildingIdleVariant;
  progress: number;
  side: 1 | -1;
}

export interface UnitMotionTrack {
  prevX: number;
  prevY: number;
  currX: number;
  currY: number;
  renderX: number;
  renderY: number;
  walkDist: number;
  lastStepHalf: number;
  headingRad: number;
  targetHeadingRad: number;
  hasHeading: boolean;
  facingFlip: boolean;
  backFacing: boolean;
  facing8: IsoFacing8;
  wasMoving: boolean;
  speedBlend: number;
  smoothBobY: number;
  smoothScaleX: number;
  smoothScaleY: number;
  smoothRotRad: number;
  smoothSkewX: number;
  smoothWareX: number;
  smoothWareY: number;
  workPhaseAcc: number;
  lastSimTick: number;
  idleVariant: SettlerIdleVariant;
  lastIdleQuirk: SettlerIdleVariant;
  idleTimer: number;
  idleDuration: number;
  idleRngState: number;
  lastElapsed: number;
}

export interface UnitVisualPose {
  renderX: number;
  renderY: number;
  facingFlip: boolean;
  backFacing: boolean;
  facing8: IsoFacing8;
  walkDir: CanonicalWalkDir;
  walkMirrorX: boolean;
  isMoving: boolean;
  stepSide: 'left' | 'right';
  headingRad: number;
  walkFrame: number; // 0..11
  walkFrameNext: number; // 0..11
  walkFrameBlend: number; // 0..1 smooth sub-frame blend
  idleFrame: number; // 0..1
  idleFrameNext: number; // 0..1
  idleFrameBlend: number; // 0..1
  crouchFrame: number | null; // 0..3 while picking up / putting down
  crouchFrameNext: number | null;
  crouchFrameBlend: number;
  workFrame: number; // 0..5
  workFrameNext: number; // 0..5
  workFrameBlend: number; // 0..1
  bobY: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  skewX: number;
  wareOffsetX: number;
  wareOffsetY: number;
  wareVisibleDuringAction: boolean;
  steppedNow: boolean;
  isStrikeApex: boolean;
  idleVariant: SettlerIdleVariant;
  idleProgress: number; // 0..1
  idleFx: SettlerIdleFx;
  role: SettlerSpriteRole;
}

export type BuildingMechanismKind =
  | 'mill'
  | 'sawmill'
  | 'waterworks'
  | 'forge'
  | 'smelter'
  | 'bakery'
  | 'mine'
  | 'farm'
  | 'fisherman'
  | 'butcher'
  | 'ranch'
  | 'brewery'
  | 'residence'
  | 'construction'
  | 'none';

export interface BuildingAnimState {
  mechanismKind: BuildingMechanismKind;
  isConstructing: boolean;
  isProducing: boolean;
  windowLit: boolean;
  doorOpen: boolean;
  doorOpenProgress: number;
  productionProgress: number;
}

function nextIdleRand(state: number): { value: number; nextState: number } {
  const nextState = (Math.imul(state || 1, 1664525) + 1013904223) >>> 0;
  return { value: nextState / 0x100000000, nextState };
}

function wrapAngleRad(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out <= -Math.PI) out += Math.PI * 2;
  return out;
}

function isoVectorToHeadingRad(dx: number, dy: number): number {
  // Screen-space isometric vector: sx = dx - dy, sy = dx + dy
  return Math.atan2(dx + dy, dx - dy);
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return target;
  const f = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * f;
}

export function smoothBlend(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function resolveTargetFacing(
  dx: number,
  dy: number,
): { facingFlip: boolean; backFacing: boolean } {
  const facing = velocityToIsoFacing(dx, dy);
  return {
    facingFlip: facing === 'sw' || facing === 'nw',
    backFacing: facing === 'ne' || facing === 'nw',
  };
}

export function createUnitMotionTrack(
  x: number,
  y: number,
  simTick: number,
  salt = 0,
): UnitMotionTrack {
  const seed =
    ((Math.imul(Math.floor(x * 73 + y * 131 + simTick * 17), 2654435761) ^ salt) >>> 0) || 1;
  const r0 = nextIdleRand(seed);
  const initialHeading = Math.PI * 0.25; // SE front-right
  return {
    prevX: x,
    prevY: y,
    currX: x,
    currY: y,
    renderX: x,
    renderY: y,
    walkDist: 0,
    lastStepHalf: 0,
    headingRad: initialHeading,
    targetHeadingRad: initialHeading,
    hasHeading: false,
    facingFlip: false,
    backFacing: false,
    facing8: 'se',
    wasMoving: false,
    speedBlend: 0,
    smoothBobY: 0,
    smoothScaleX: 1,
    smoothScaleY: 1,
    smoothRotRad: 0,
    smoothSkewX: 0,
    smoothWareX: 0,
    smoothWareY: 0,
    workPhaseAcc: r0.value * WORK_FRAME_COUNT,
    lastSimTick: simTick,
    idleVariant: 'breathe',
    lastIdleQuirk: 'breathe',
    idleTimer: 0,
    idleDuration: 0.5 + r0.value * 2.8,
    idleRngState: r0.nextState,
    lastElapsed: -1,
  };
}

export function stepUnitMotionTrack(
  track: UnitMotionTrack,
  unitX: number,
  unitY: number,
  state: UnitState,
  simTick: number,
  tickAlpha: number,
  elapsedSec: number,
  unitId: number,
  targetX?: number | null,
  targetY?: number | null,
  role: SettlerSpriteRole = 'settler',
  workTool?: string | null,
  actionCue: UnitActionCue = 'none',
  actionCueProgress = 0,
  terrainSlope = 0,
): UnitVisualPose {
  const spec = getSettlerRoleSpec(role);

  if (simTick !== track.lastSimTick) {
    const jumpDist = Math.hypot(unitX - track.currX, unitY - track.currY);
    if (jumpDist > 2.5) {
      track.prevX = unitX;
      track.prevY = unitY;
    } else {
      track.prevX = track.currX;
      track.prevY = track.currY;
    }
    track.currX = unitX;
    track.currY = unitY;
    track.lastSimTick = simTick;
  }

  const dt = track.lastElapsed >= 0 ? Math.max(0, Math.min(0.25, elapsedSec - track.lastElapsed)) : 0;
  track.lastElapsed = elapsedSec;

  const alpha = Math.max(0, Math.min(1, tickAlpha));
  const renderX = track.prevX + (track.currX - track.prevX) * alpha;
  const renderY = track.prevY + (track.currY - track.prevY) * alpha;

  const moveDx = renderX - track.renderX;
  const moveDy = renderY - track.renderY;
  const moveStepDist = Math.hypot(moveDx, moveDy);
  const simDx = track.currX - track.prevX;
  const simDy = track.currY - track.prevY;

  track.renderX = renderX;
  track.renderY = renderY;

  const isActionCrouch = actionCue === 'pick_up' || actionCue === 'put_down';
  const isMoving = !isActionCrouch && (state === UnitState.Moving || moveStepDist > 0.0025);

  // ── 1. Continuous Heading & Hysteresis-Damped 8-Dir Turning ────────────────
  let desiredHeading: number | null = null;
  if (
    (isActionCrouch || state === UnitState.Working || state === UnitState.Fighting) &&
    targetX !== null &&
    targetX !== undefined &&
    targetY !== null &&
    targetY !== undefined
  ) {
    const tdx = targetX - renderX;
    const tdy = targetY - renderY;
    if (Math.hypot(tdx, tdy) > 0.08) {
      desiredHeading = isoVectorToHeadingRad(tdx, tdy);
    }
  } else if (moveStepDist > 0.002) {
    desiredHeading = isoVectorToHeadingRad(moveDx, moveDy);
  } else if (state === UnitState.Moving && Math.hypot(simDx, simDy) > 0.01) {
    desiredHeading = isoVectorToHeadingRad(simDx, simDy);
  }

  let turnSquashX = 1;
  if (desiredHeading !== null) {
    track.targetHeadingRad = desiredHeading;
    if (!track.hasHeading || dt <= 0) {
      track.headingRad = desiredHeading;
      track.hasHeading = true;
      const sx = Math.cos(desiredHeading);
      const sy = Math.sin(desiredHeading);
      track.facingFlip = sx < 0;
      track.backFacing = sy < 0;
      track.facing8 = headingToIsoFacing8(track.headingRad);
    } else {
      const diff = wrapAngleRad(desiredHeading - track.headingRad);
      const maxStep = spec.turnRateRadS * dt;
      if (Math.abs(diff) <= maxStep) {
        track.headingRad = desiredHeading;
      } else {
        track.headingRad = wrapAngleRad(track.headingRad + Math.sign(diff) * maxStep);
      }
      // Subtle horizontal foreshortening while pivoting across left<->right or front<->back
      const turnIntensity = Math.min(1, Math.abs(diff) / (Math.PI * 0.45));
      const crossFactor = 1 - Math.abs(Math.cos(track.headingRad));
      turnSquashX = 1 - (1 - spec.turnSquashMin) * turnIntensity * (0.45 + 0.55 * crossFactor);

      // Apply quadrant hysteresis so diagonal paths never flicker facing
      const h = spec.hysteresisRad;
      const cosH = Math.cos(track.headingRad);
      const sinH = Math.sin(track.headingRad);
      const hystSin = Math.sin(h);
      if (track.facingFlip && cosH > hystSin) track.facingFlip = false;
      else if (!track.facingFlip && cosH < -hystSin) track.facingFlip = true;
      if (track.backFacing && sinH > hystSin) track.backFacing = false;
      else if (!track.backFacing && sinH < -hystSin) track.backFacing = true;
      track.facing8 = headingToIsoFacing8(track.headingRad, track.facing8);
    }
  }

  const { dir: walkDir, mirrorX: walkMirrorX } = resolveWalkDir8(track.facing8);

  // Smooth start/stop velocity blend
  track.speedBlend = damp(track.speedBlend, isMoving ? 1 : 0, isMoving ? 10 : 8, dt);

  let facingFlipOut = track.facingFlip;
  let walkFrame = 0;
  let walkFrameNext = 0;
  let walkFrameBlend = 0;
  let idleFrame = 0;
  let idleFrameNext = 1;
  let idleFrameBlend = 0;
  let crouchFrame: number | null = null;
  let crouchFrameNext: number | null = null;
  let crouchFrameBlend = 0;
  let workFrame = 0;
  let workFrameNext = 0;
  let workFrameBlend = 0;
  let stepSide: 'left' | 'right' = 'left';
  let targetBobY = 0;
  let targetScaleX = turnSquashX;
  let targetScaleY = 1;
  let targetRotRad = 0;
  let targetSkewX = 0;
  let targetWareX = 0;
  let targetWareY = 0;
  let wareVisibleDuringAction = false;
  let steppedNow = false;
  let isStrikeApex = false;
  let idleVariant: SettlerIdleVariant = 'breathe';
  let idleProgress = 0;
  let idleFx: SettlerIdleFx = 'none';

  // ── 2. Active Bend-Down Pickup / Put-Down Choreography ───────────────────
  if (isActionCrouch) {
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    const p = Math.max(0, Math.min(1, actionCueProgress));
    // Smooth bell curve: upright (0) -> crouched reach (1) -> upright (0)
    const bend = Math.sin(p * Math.PI);
    const cfPos = bend * (CROUCH_FRAME_COUNT - 1);
    crouchFrame = Math.min(CROUCH_FRAME_COUNT - 1, Math.floor(cfPos + 0.05));
    crouchFrameNext = Math.min(CROUCH_FRAME_COUNT - 1, crouchFrame + 1);
    crouchFrameBlend =
      crouchFrame === crouchFrameNext ? 0 : smoothBlend(0.1, 0.95, Math.max(0, cfPos - crouchFrame));
    const forwardSign = facingFlipOut ? -1 : 1;

    if (actionCue === 'pick_up') {
      // Reach down empty-handed (0..0.44), grasp crate at ground and hoist smoothly to chest (0.44..1.0)
      if (p >= 0.42) {
        wareVisibleDuringAction = true;
        const liftT = Math.min(1, (p - 0.42) / 0.48);
        const easedLift = liftT * liftT * (3 - 2 * liftT);
        targetWareY = (1 - easedLift) * 11.5;
        targetWareX = forwardSign * (1 - easedLift) * 2.5;
      }
    } else {
      // Lower crate smoothly from chest to ground (0..0.56), release and stand back up (0.56..1.0)
      if (p <= 0.62) {
        wareVisibleDuringAction = true;
        const dropT = Math.min(1, p / 0.55);
        const easedDrop = dropT * dropT * (3 - 2 * dropT);
        targetWareY = easedDrop * 11.5;
        targetWareX = forwardSign * easedDrop * 2.5;
      }
    }
    targetBobY = 0;
    targetScaleX = turnSquashX;
    targetScaleY = 1;
    targetSkewX = forwardSign * bend * 0.035;
  } else if (isMoving) {
    // ── 3. Smooth 12-Frame Periodic Walk Gait with Sub-Frame Blend ─────────
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    if (track.idleDuration < 1.2) track.idleDuration = 1.8;

    // On Idle -> Moving transition, seed walkDist near passing frame 3 (quarter-cycle) so legs transition smoothly
    if (!track.wasMoving) {
      const targetStartCycle = 3.1 / WALK_FRAME_COUNT;
      track.walkDist = targetStartCycle / spec.cyclesPerTile;
      track.lastStepHalf = Math.floor(targetStartCycle * 2.0);
    }

    const clampedSlope = Math.max(-1, Math.min(1, terrainSlope));
    const slopeCadence = Math.max(0.78, Math.min(1.12, 1 - clampedSlope * 0.2));
    const rawStep = moveStepDist > 0.0005 ? moveStepDist : Math.max(0.012, dt * 0.28);
    track.walkDist += rawStep * slopeCadence;

    const cyclePos = track.walkDist * spec.cyclesPerTile;
    const framePos = cyclePos * WALK_FRAME_COUNT;
    walkFrame = ((Math.floor(framePos) % WALK_FRAME_COUNT) + WALK_FRAME_COUNT) % WALK_FRAME_COUNT;
    walkFrameNext = (walkFrame + 1) % WALK_FRAME_COUNT;
    walkFrameBlend = smoothBlend(0.20, 1.0, framePos - Math.floor(framePos));
    stepSide = walkFrame < WALK_FRAME_COUNT / 2 ? 'left' : 'right';

    // Exactly 2 footfalls per stride cycle (frames 0 & 6)
    const halfIdx = Math.floor(cyclePos * 2.0);
    if (halfIdx !== track.lastStepHalf) {
      steppedNow = true;
      track.lastStepHalf = halfIdx;
    }

    // Subtle continuous 60 FPS stride rhythm keeping |bobY| well under 0.5px (zero double-bounce)
    const strideWave = Math.sin(cyclePos * Math.PI * 2.0);
    targetBobY = -Math.abs(strideWave) * 0.28;
    targetScaleX = turnSquashX;
    targetScaleY = 1;
    // Subtle terrain incline torso lean on diagonal & lateral walks (0 when strictly S/N or flat)
    targetRotRad =
      walkDir !== 's' && walkDir !== 'n'
        ? clampedSlope * 0.045 * (walkMirrorX ? -1 : 1)
        : 0;
    targetSkewX = strideWave * 0.022;
    targetWareX = strideWave * (spec.carryMode ? 0.85 : 1.0);
    targetWareY = -Math.abs(strideWave) * (spec.carryMode ? 0.7 : 0.9);
  } else if (state === UnitState.Working || state === UnitState.Fighting) {
    // ── 4. Profession-Specific 6-Frame Work & Combat Choreography ──────────
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    if (track.idleDuration < 1.2) track.idleDuration = 1.8;

    const isFishing = workTool === 'rod' && state === UnitState.Working;
    const isSawing = workTool === 'saw' && state === UnitState.Working;

    const effectiveRate = isFishing
      ? spec.workRateHz * 0.55
      : isSawing
        ? spec.workRateHz * 1.15
        : spec.workRateHz;

    if (dt > 0) {
      track.workPhaseAcc = (track.workPhaseAcc + dt * effectiveRate) % WORK_FRAME_COUNT;
    } else {
      track.workPhaseAcc = (elapsedSec * effectiveRate + (unitId % 17) * 0.37) % WORK_FRAME_COUNT;
    }

    workFrame = Math.floor(track.workPhaseAcc) % WORK_FRAME_COUNT;
    workFrameNext = (workFrame + 1) % WORK_FRAME_COUNT;
    workFrameBlend = smoothBlend(0.15, 1.0, track.workPhaseAcc - Math.floor(track.workPhaseAcc));
    const dirSign = facingFlipOut ? -1 : 1;
    const swingPhase = (track.workPhaseAcc / WORK_FRAME_COUNT) * Math.PI * 2;
    const swing = Math.sin(swingPhase);

    if (isFishing) {
      // Calm cast (0..1) -> serene rod bobbing (2..3) -> gentle tug (4..5)
      isStrikeApex = workFrame === 4;
      targetRotRad = swing * 0.028 * dirSign;
      targetSkewX = -swing * 0.022 * dirSign;
    } else if (isSawing) {
      // Reciprocating smooth sawmill push-pull rhythm
      isStrikeApex = workFrame === 2 || workFrame === 4;
      targetRotRad = swing * 0.055 * dirSign;
      targetSkewX = -swing * 0.068 * dirSign;
      targetBobY = Math.abs(swing) * 0.5;
    } else {
      isStrikeApex = spec.strikeApexFrames.includes(workFrame);
      // Continuous 60 FPS wind-up lean back into crisp forward strike follow-through
      targetSkewX = -swing * 0.065 * dirSign;
      targetRotRad = swing * 0.045 * dirSign;
      targetBobY = Math.max(0, swing) * 0.65;
      targetScaleX = turnSquashX * (1 + Math.max(0, swing) * 0.02);
      targetScaleY = 1 - Math.max(0, swing) * 0.025;
    }
    targetWareY = targetBobY * 0.4;
  } else {
    // ── 5. Rich Classic Settlers IV Idle Vignettes (Role-Curated & Smooth) ─
    track.idleTimer += dt;
    if (track.idleTimer >= track.idleDuration) {
      if (track.idleVariant === 'breathe') {
        const basePool = spec.idlePool;
        const pool =
          basePool.length > 1 ? basePool.filter((q) => q !== track.lastIdleQuirk) : basePool;
        const rPick = nextIdleRand(track.idleRngState);
        const chosen = pool[Math.min(pool.length - 1, Math.floor(rPick.value * pool.length))];
        const rDur = nextIdleRand(rPick.nextState);
        track.idleRngState = rDur.nextState;
        track.idleVariant = chosen;
        track.lastIdleQuirk = chosen;
        track.idleTimer = 0;
        const [minD, maxD] = IDLE_QUIRK_DURATIONS[chosen];
        track.idleDuration = minD + rDur.value * (maxD - minD);
      } else {
        const rDur = nextIdleRand(track.idleRngState);
        track.idleRngState = rDur.nextState;
        track.idleVariant = 'breathe';
        track.idleTimer = 0;
        track.idleDuration = 2.4 + rDur.value * 3.4;
      }
    }

    idleVariant = track.idleVariant;
    const p = Math.max(0, Math.min(1, track.idleTimer / Math.max(0.01, track.idleDuration)));
    idleProgress = p;
    // Smooth C1 fade-in/out envelope so every idle vignette begins and ends seamlessly
    const env = Math.sin(Math.min(1, p / 0.16) * (Math.PI * 0.5)) *
      Math.sin(Math.min(1, (1 - p) / 0.16) * (Math.PI * 0.5));
    const dirSign = track.facingFlip ? -1 : 1;

    switch (idleVariant) {
      case 'chewing_gum': {
        // Rhythmic jaw munch -> inflate glossy pink bubble -> POP! with tiny head recoil
        const chew = Math.sin(p * Math.PI * 10);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * chew;
        if (p < 0.78) {
          targetScaleY = 1 + chew * 0.012 * env;
          targetRotRad = -0.025 * env * dirSign;
        } else if (p < 0.86) {
          // Surprised tiny recoil right on bubble pop
          const popT = (p - 0.78) / 0.08;
          targetRotRad = -0.065 * Math.sin(popT * Math.PI) * dirSign;
          targetScaleY = 1 + 0.025 * Math.sin(popT * Math.PI);
        } else {
          // Chuckle settle
          targetRotRad = Math.sin((p - 0.86) * Math.PI * 6) * 0.02 * env;
        }
        idleFx = 'bubblegum';
        break;
      }
      case 'reading_book': {
        // Tilt gently downward reading an open miniature tome with page turns
        const pageNod = Math.sin(p * Math.PI * 4) * 0.02;
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);
        targetRotRad = (0.055 + pageNod) * env * dirSign;
        targetBobY = 0.55 * env;
        targetScaleY = 1 - 0.015 * env;
        idleFx = 'book';
        break;
      }
      case 'rope_jumping': {
        // 4 rhythmic light jump-rope skips synced with a 3D swinging rope arc
        const skips = 4;
        const activeStart = 0.12;
        const activeEnd = 0.88;
        if (p >= activeStart && p <= activeEnd) {
          const lp = ((p - activeStart) / (activeEnd - activeStart)) * skips;
          const frac = lp - Math.floor(lp);
          const hop = Math.sin(frac * Math.PI);
          targetBobY = -hop * 3.8;
          targetScaleY = 1 + (hop - 0.35) * 0.045;
          targetScaleX = turnSquashX * (1 - (hop - 0.35) * 0.03);
          idleFrame = 0;
          idleFrameNext = 1;
          idleFrameBlend = hop;
          if (frac > 0.88) steppedNow = true;
        } else {
          idleFrame = 0;
          idleFrameBlend = 0;
        }
        idleFx = 'jumprope';
        break;
      }
      case 'whistling': {
        // Jaunty relaxed head-sway while musical notes float up
        const sway = Math.sin(p * Math.PI * 4);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * sway;
        targetRotRad = (-0.04 + sway * 0.045) * env * dirSign;
        targetBobY = -Math.abs(sway) * 0.55 * env;
        targetScaleY = 1 + 0.014 * env;
        idleFx = 'whistle';
        break;
      }
      case 'loitering': {
        // Casual slouch lean + impatient weight shift + kicking a little pebble
        const sway = Math.sin(p * Math.PI * 2);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = Math.abs(sway);
        targetRotRad = (-0.03 + sway * 0.065) * env;
        targetBobY = Math.abs(sway) * 0.45 * env;
        targetScaleX = turnSquashX * (1 + Math.abs(sway) * 0.018 * env);
        targetScaleY = 1 - Math.abs(sway) * 0.016 * env;
        idleFx = 'pebble';
        break;
      }
      case 'wipe_brow': {
        // Lean slightly back & wipe forehead with glistening sweat flick
        const arc = Math.sin(p * Math.PI);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = arc;
        targetRotRad = -0.055 * arc * dirSign;
        targetScaleY = 1 + 0.022 * arc;
        targetBobY = -0.5 * arc;
        if (p > 0.32 && p < 0.78) idleFx = 'sweat';
        break;
      }
      case 'stretch': {
        // Smooth gentle arched back-stretch + soft sigh puff
        const arc = Math.sin(p * Math.PI);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = arc;
        targetScaleY = 1 + arc * 0.075;
        targetScaleX = turnSquashX * (1 - arc * 0.045);
        targetBobY = -arc * 1.25;
        targetRotRad = -arc * 0.065 * dirSign;
        if (p > 0.42 && p < 0.68) idleFx = 'sigh';
        break;
      }
      case 'look_around': {
        // Smooth foreshortened glance left and right without abrupt mirror popping
        const glanceWave = Math.sin(p * Math.PI * 2);
        const turnCross = Math.abs(glanceWave);
        if (p >= 0.24 && p < 0.58) {
          facingFlipOut = !track.facingFlip;
        } else {
          facingFlipOut = track.facingFlip;
        }
        // Gently foreshorten across the 0.24 and 0.58 flip edges so it reads as a smooth pivot
        const edgeDist = Math.min(Math.abs(p - 0.24), Math.abs(p - 0.58));
        const flipForeshorten = edgeDist < 0.07 ? 0.76 + (edgeDist / 0.07) * 0.24 : 1;
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = turnCross;
        targetScaleX = turnSquashX * flipForeshorten;
        targetRotRad = glanceWave * 0.045 * env;
        targetScaleY = 1 + 0.01 * env;
        break;
      }
      case 'inspect_gear': {
        // Steady downward inspection nod with metallic tool/weapon glint
        const nod = Math.sin(p * Math.PI);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = nod;
        targetRotRad = 0.065 * nod * dirSign;
        targetBobY = nod * 0.65;
        targetScaleY = 1 - nod * 0.02;
        if (p > 0.30 && p < 0.70) idleFx = 'glint';
        break;
      }
      case 'breathe':
      default: {
        const breathe = Math.sin(elapsedSec * 1.9 + (unitId % 23) * 1.13);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * breathe;
        targetScaleY = 1 + breathe * 0.014;
        targetScaleX = turnSquashX * (1 - breathe * 0.007);
        targetSkewX = Math.sin(elapsedSec * 1.1 + unitId) * 0.012;
        targetWareY = breathe * 0.35;
        break;
      }
    }
    if (idleFrame === 0 && idleFrameNext === 1 && idleFrameBlend > 0.5) {
      idleFrame = 1;
      idleFrameNext = 0;
      idleFrameBlend = 1 - idleFrameBlend;
    }
    targetWareX = Math.sin(targetRotRad) * 2.2;
    targetWareY += targetBobY * 0.5;
  }

  // ── 6. Exponential Pose Damping (C1-Smooth Across Every State Change) ────
  const posLambda = isActionCrouch ? 16 : 14;
  track.smoothBobY = damp(track.smoothBobY, targetBobY, posLambda, dt);
  track.smoothScaleX = damp(track.smoothScaleX, targetScaleX, 16, dt);
  track.smoothScaleY = damp(track.smoothScaleY, targetScaleY, 16, dt);
  track.smoothRotRad = damp(track.smoothRotRad, targetRotRad, 14, dt);
  track.smoothSkewX = damp(track.smoothSkewX, targetSkewX, 16, dt);
  track.smoothWareX = damp(track.smoothWareX, targetWareX, 16, dt);
  track.smoothWareY = damp(track.smoothWareY, targetWareY, 16, dt);

  track.wasMoving = isMoving;

  return {
    renderX,
    renderY,
    facingFlip: facingFlipOut,
    backFacing: track.backFacing,
    facing8: track.facing8,
    walkDir,
    walkMirrorX,
    isMoving,
    stepSide,
    headingRad: track.headingRad,
    walkFrame,
    walkFrameNext,
    walkFrameBlend,
    idleFrame,
    idleFrameNext,
    idleFrameBlend,
    crouchFrame,
    crouchFrameNext,
    crouchFrameBlend,
    workFrame,
    workFrameNext,
    workFrameBlend,
    bobY: track.smoothBobY,
    scaleX: track.smoothScaleX,
    scaleY: track.smoothScaleY,
    rotationRad: track.smoothRotRad,
    skewX: track.smoothSkewX,
    wareOffsetX: track.smoothWareX,
    wareOffsetY: track.smoothWareY,
    wareVisibleDuringAction,
    steppedNow,
    isStrikeApex,
    idleVariant,
    idleProgress,
    idleFx,
    role,
  };
}

export function classifyBuildingMechanism(kind: BuildingType): BuildingMechanismKind {
  switch (kind) {
    case BuildingType.Mill:
      return 'mill';
    case BuildingType.Sawmill:
      return 'sawmill';
    case BuildingType.Waterworks:
      return 'waterworks';
    case BuildingType.Toolsmith:
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return 'forge';
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return 'smelter';
    case BuildingType.Bakery:
      return 'bakery';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'mine';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.Vineyard:
    case BuildingType.Apiary:
      return 'farm';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return 'ranch';
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return 'brewery';
    case BuildingType.SmallResidence:
    case BuildingType.MediumResidence:
    case BuildingType.LargeResidence:
      return 'residence';
    default:
      return 'none';
  }
}

const INDOOR_WORKSHOP_KINDS = new Set<BuildingMechanismKind>([
  'sawmill',
  'mill',
  'bakery',
  'butcher',
  'ranch',
  'brewery',
  'smelter',
  'forge',
  'mine',
]);

export function computeBuildingAnimationState(
  building: Pick<
    BuildingData,
    | 'kind'
    | 'constructionProgress'
    | 'isActive'
    | 'targetPaused'
    | 'assignedSettlers'
    | 'productionCounter'
    | 'productionProgress'
    | 'workerInside'
    | 'doorOpenTimer'
    | 'doorOpenProgress'
    | 'activelyProducing'
    | 'workerDriven'
  >,
  hasActiveBuilder = false,
): BuildingAnimState {
  if (building.constructionProgress < 1.0) {
    return {
      mechanismKind: 'construction',
      isConstructing: true,
      isProducing: hasActiveBuilder,
      windowLit: false,
      doorOpen: false,
      doorOpenProgress: 0,
      productionProgress: building.constructionProgress,
    };
  }

  const mechanismKind = classifyBuildingMechanism(building.kind);
  const canOperate =
    building.isActive && !building.targetPaused && building.assignedSettlers.length > 0;

  let isProducing = false;
  if (mechanismKind === 'residence') {
    isProducing = true;
  } else if (building.workerDriven) {
    isProducing = canOperate && Boolean(building.activelyProducing);
  } else if (INDOOR_WORKSHOP_KINDS.has(mechanismKind)) {
    isProducing =
      canOperate &&
      (building.productionCounter > 0 ||
        building.productionProgress > 0 ||
        Boolean(building.workerInside));
  } else if (mechanismKind !== 'none') {
    isProducing = canOperate;
  }

  const doorOpenProgress =
    building.doorOpenProgress !== undefined
      ? Math.max(0, Math.min(1, building.doorOpenProgress))
      : building.doorOpenTimer && building.doorOpenTimer > 0
        ? Math.min(1, building.doorOpenTimer / 4)
        : 0;

  return {
    mechanismKind,
    isConstructing: false,
    isProducing,
    windowLit: Boolean(building.workerInside && building.isActive && !building.targetPaused),
    doorOpen: doorOpenProgress > 0.01,
    doorOpenProgress,
    productionProgress: Math.max(0, Math.min(1, building.productionProgress)),
  };
}

/** Resolve animated atlas frame key for any unit, including 8-direction walk, crouch & 6-frame job actions. */
export function resolveUnitSpriteKey(
  kind: UnitKind,
  state: UnitState,
  carrying: boolean,
  workTool: string | null | undefined,
  isBackFacing: boolean,
  walkFrame: number,
  idleFrame = 0,
  workFrame = 0,
  crouchFrame: number | null = null,
  walkDir?: CanonicalWalkDir | null,
): string {
  const wf = ((walkFrame % WALK_FRAME_COUNT) + WALK_FRAME_COUNT) % WALK_FRAME_COUNT;
  const af = ((idleFrame % IDLE_FRAME_COUNT) + IDLE_FRAME_COUNT) % IDLE_FRAME_COUNT;
  const kf = ((workFrame % WORK_FRAME_COUNT) + WORK_FRAME_COUNT) % WORK_FRAME_COUNT;
  const dir = isBackFacing ? 'back' : 'front';
  const role = resolveSettlerRole(kind, carrying, workTool);

  if (crouchFrame !== null && crouchFrame !== undefined) {
    const cf = ((crouchFrame % CROUCH_FRAME_COUNT) + CROUCH_FRAME_COUNT) % CROUCH_FRAME_COUNT;
    return `${role}_crouch_${dir}_${cf}`;
  }

  const wd: CanonicalWalkDir = walkDir ?? (isBackFacing ? 'ne' : 'se');
  if (role === 'swordsman' || role === 'archer') {
    if (state === UnitState.Fighting) return `${role}_work_${kf}`;
    return state === UnitState.Moving ? `${role}_walk_${wd}_${wf}` : `${role}_idle_${dir}_${af}`;
  }
  if (role === 'geologist' || role === 'woodcutter' || role === 'miner' || role === 'farmer' || role === 'builder') {
    if (state === UnitState.Working) return `${role}_work_${kf}`;
    return state === UnitState.Moving ? `${role}_walk_${wd}_${wf}` : `${role}_idle_${dir}_${af}`;
  }
  return state === UnitState.Moving ? `${role}_walk_${wd}_${wf}` : `${role}_idle_${dir}_${af}`;
}

export function pickAllowedBuildingIdleVariants(
  mechanismKind: BuildingMechanismKind,
  buildingType: BuildingType,
): Exclude<BuildingIdleVariant, 'calm'>[] {
  switch (mechanismKind) {
    case 'bakery':
    case 'forge':
    case 'smelter':
    case 'sawmill':
    case 'butcher':
    case 'brewery':
    case 'residence':
      return ['chimney_wisp', 'ember_breathe', 'roof_bird', 'breeze_sway', 'courtyard_flutter'];
    case 'mill':
    case 'waterworks':
    case 'fisherman':
    case 'farm':
    case 'ranch':
      return ['breeze_sway', 'roof_bird', 'courtyard_flutter'];
    case 'mine':
      return ['ember_breathe', 'roof_bird', 'breeze_sway'];
    default:
      if (
        buildingType === BuildingType.Castle ||
        buildingType === BuildingType.Woodcutter ||
        buildingType === BuildingType.Forester ||
        buildingType === BuildingType.Healer ||
        buildingType === BuildingType.Barracks ||
        buildingType === BuildingType.Fortress
      ) {
        return ['chimney_wisp', 'ember_breathe', 'roof_bird', 'breeze_sway', 'courtyard_flutter'];
      }
      return ['roof_bird', 'breeze_sway', 'courtyard_flutter'];
  }
}

export function createBuildingIdleTrack(buildingIndex: number, salt = 0): BuildingIdleTrack {
  const seed = ((Math.imul(buildingIndex + 1, 2246822519) ^ salt) >>> 0) || 1;
  const r0 = nextIdleRand(seed);
  return {
    variant: 'calm',
    lastVariant: 'calm',
    timer: 0,
    duration: 0.4 + r0.value * 3.4,
    rngState: r0.nextState,
    lastElapsed: -1,
    side: r0.value >= 0.5 ? 1 : -1,
  };
}

export function stepBuildingIdleTrack(
  track: BuildingIdleTrack,
  elapsedSec: number,
  mechanismKind: BuildingMechanismKind,
  buildingType: BuildingType,
  isProducing: boolean,
): BuildingIdlePose {
  const dt = track.lastElapsed >= 0 ? Math.max(0, Math.min(0.5, elapsedSec - track.lastElapsed)) : 0;
  track.lastElapsed = elapsedSec;

  if (isProducing && mechanismKind !== 'residence') {
    track.variant = 'calm';
    track.timer = 0;
    if (track.duration < 0.8) track.duration = 1.6;
    return { variant: 'calm', progress: 0, side: track.side };
  }

  track.timer += dt;
  if (track.timer >= track.duration) {
    if (track.variant === 'calm') {
      const rawPool = pickAllowedBuildingIdleVariants(mechanismKind, buildingType);
      const pool = rawPool.length > 1 ? rawPool.filter((v) => v !== track.lastVariant) : rawPool;
      const rPick = nextIdleRand(track.rngState);
      const chosen = pool[Math.min(pool.length - 1, Math.floor(rPick.value * pool.length))];
      const rSide = nextIdleRand(rPick.nextState);
      const rDur = nextIdleRand(rSide.nextState);
      track.rngState = rDur.nextState;
      track.variant = chosen;
      track.lastVariant = chosen;
      track.side = rSide.value > 0.5 ? 1 : -1;
      track.timer = 0;
      track.duration = 3.2 + rDur.value * 2.2;
    } else {
      const rDur = nextIdleRand(track.rngState);
      track.rngState = rDur.nextState;
      track.variant = 'calm';
      track.timer = 0;
      track.duration = 2.2 + rDur.value * 3.6;
    }
  }

  return {
    variant: track.variant,
    progress: Math.max(0, Math.min(1, track.timer / Math.max(0.01, track.duration))),
    side: track.side,
  };
}

export function computeFallingTreePose(
  age: number,
  duration: number,
): { angleRad: number; alpha: number; impactProgress: number } {
  const t = Math.max(0, Math.min(1, age / Math.max(0.01, duration)));
  // Gravity-accelerated topple during the first 60%, slight bounce settle & dust fade in final 40%
  const fallT = Math.min(1, t / 0.6);
  const easedFall = fallT * fallT;
  const settleWave = t > 0.6 && t < 0.78 ? -Math.sin(((t - 0.6) / 0.18) * Math.PI) * 0.08 : 0;
  const angleRad = Math.min(1.48, easedFall * 1.42 + settleWave);
  const impactProgress = t >= 0.58 ? Math.min(1, (t - 0.58) / 0.42) : 0;
  const alpha = t < 0.72 ? 1.0 : Math.max(0, 1 - (t - 0.72) / 0.28);
  return { angleRad, alpha, impactProgress };
}

export function computeSproutSaplingScale(age: number, duration: number): number {
  const t = Math.max(0, Math.min(1, age / Math.max(0.01, duration)));
  if (t < 0.55) {
    const p = t / 0.55;
    return 0.2 + p * 0.88; // Overshoots cleanly to 1.08
  }
  const settle = (t - 0.55) / 0.45;
  return 1.08 - 0.08 * settle;
}

export type FoliageWindKind = 'oak' | 'pine' | 'birch' | 'palm' | 'sapling' | 'fern' | 'reeds' | 'flowers' | 'bush';

export interface FoliageWindTransform {
  /** Horizontal lean shear (`sprite.skew.x`) anchored at the trunk/stem base. */
  skewX: number;
  /** Subtle vertical squash multiplier so bending canopies preserve silhouette length. */
  scaleYMul: number;
}

const FOLIAGE_WIND_AMPLITUDE: Record<FoliageWindKind, number> = {
  oak: 0.048,
  pine: 0.048,
  birch: 0.062,
  palm: 0.072,
  sapling: 0.085,
  fern: 0.105,
  flowers: 0.105,
  bush: 0.105,
  reeds: 0.135,
};

/**
 * Compute a smooth 60 FPS travelling wind gust transform for trees, saplings,
 * ferns, reeds, wildflowers, and bushes anchored at their base.
 */
export function computeFoliageWindTransform(
  elapsedSec: number,
  tx: number,
  ty: number,
  kind: FoliageWindKind,
): FoliageWindTransform {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const amp = FOLIAGE_WIND_AMPLITUDE[kind];
  const wave =
    0.68 * Math.sin(t * 1.85 + tx * 0.34 + ty * 0.22) +
    0.32 * Math.sin(t * 3.55 - tx * 0.21 + ty * 0.46) +
    0.16;
  const skewX = wave * amp;
  const scaleYMul = 1 - Math.abs(skewX) * 0.14;
  return { skewX, scaleYMul };
}

/** Total duration of a fallen soldier's rising mist cloud in `fxDt` seconds (~4.7s wall time at 1x speed). */
export const DEATH_MIST_DURATION = 2.8;

export interface DeathMistPuff {
  sprite: 'smoke' | 'steam';
  offsetX: number;
  offsetY: number;
  scale: number;
  rotationRad: number;
  alpha: number;
  /** 0 = pure player color, 1 = pure white (used to tint luminous inner wisps). */
  highlightMix: number;
}

/** Linearly blend two 24-bit RGB hex colors, clamping factor to [0, 1]. */
export function mixRgbHex(baseColor: number, targetColor: number, factor: number): number {
  const f = Math.max(0, Math.min(1, factor));
  const br = (baseColor >> 16) & 0xff;
  const bg = (baseColor >> 8) & 0xff;
  const bb = baseColor & 0xff;
  const tr = (targetColor >> 16) & 0xff;
  const tg = (targetColor >> 8) & 0xff;
  const tb = targetColor & 0xff;
  const r = Math.max(0, Math.min(255, Math.round(br + (tr - br) * f)));
  const g = Math.max(0, Math.min(255, Math.round(bg + (tg - bg) * f)));
  const b = Math.max(0, Math.min(255, Math.round(bb + (tb - bb) * f)));
  return (r << 16) | (g << 8) | b;
}

/**
 * Compute staggered billowing mist puffs that rise smoothly above a fallen soldier
 * and slowly dissipate in the owning player's color.
 */
export function computeDeathMistPuffs(
  age: number,
  duration: number,
  seed: number,
): DeathMistPuff[] {
  if (duration <= 0 || age <= 0 || age >= duration) return [];
  const g = age / duration;
  const puffs: DeathMistPuff[] = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const delay = i * 0.042;
    if (g <= delay) continue;
    const span = 1 - delay;
    const p = Math.min(1, (g - delay) / span);
    const phase = (seed * 1.6180339 + i * 2.399963) % (Math.PI * 2);
    const spinDir = ((seed + i) & 1) === 0 ? 1 : -1;

    const riseEase = 1 - Math.pow(1 - p, 1.45);
    const baseY = -7 - (i % 3) * 3.0;
    const riseHeight = 56 + (i % 3) * 8 + (i >= 4 ? 6 : 0);
    const offsetY = baseY - riseEase * riseHeight;

    const spread = (i - 3.5) * (1.8 + p * 3.2);
    const sway = Math.sin(p * Math.PI * 2.0 + phase) * (2.5 + p * 4.5);
    const offsetX = spread + sway;

    const isEven = i % 2 === 0;
    const sprite: 'smoke' | 'steam' = isEven ? 'smoke' : 'steam';
    const highlightMix = isEven ? 0.04 : 0.30;
    const baseScale = isEven ? 1.95 + (i / 7) * 0.55 : 1.85 + (i / 7) * 0.60;
    const maxAlpha = isEven ? 0.96 : 0.88;

    const scale = baseScale * (0.76 + p * 1.15);
    const rotationRad = spinDir * (phase * 0.5 + p * 1.15);

    const fadeIn = smoothBlend(0, 0.12, p);
    const fadeOut = p <= 0.28 ? 1 : Math.pow(1 - (p - 0.28) / 0.72, 1.35);
    const alpha = maxAlpha * fadeIn * fadeOut;

    puffs.push({
      sprite,
      offsetX,
      offsetY,
      scale,
      rotationRad,
      alpha,
      highlightMix,
    });
  }
  return puffs;
}


