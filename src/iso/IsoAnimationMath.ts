/**
 * S4WN — Pure Isometric Unit & Production Animation Kinematics
 *
 * Strictly zero PixiJS/DOM dependencies so all interpolation, footfall timing,
 * workshop production gating, and foliage physics are 100% Jest-testable.
 */

import { BuildingType } from '../economy/types';
import type { BuildingData } from '../game/Economy';
import { UnitState } from '../game/types';
import { velocityToIsoFacing } from './IsoProjection';

/** World-space scale constants keeping settlers, wares, and wildlife proportioned to buildings. */
export const UNIT_WORLD_SCALE = 0.56;
export const CARRIED_WARE_SCALE = 0.62;
export const GROUND_WARE_SCALE = 0.72;
export const WILDLIFE_GRAZER_SCALE = 0.54;
export const WILDLIFE_BUTTERFLY_SCALE = 0.38;
export const WILDLIFE_BIRD_SCALE = 0.52;

export interface UnitMotionTrack {
  prevX: number;
  prevY: number;
  currX: number;
  currY: number;
  renderX: number;
  renderY: number;
  walkDist: number;
  lastStepHalf: number;
  facingFlip: boolean;
  backFacing: boolean;
  lastSimTick: number;
}

export interface UnitVisualPose {
  renderX: number;
  renderY: number;
  facingFlip: boolean;
  backFacing: boolean;
  walkFrame: number; // 0..5
  idleFrame: number; // 0..1
  workFrame: number; // 0..3
  bobY: number;
  scaleX: number;
  scaleY: number;
  wareOffsetX: number;
  wareOffsetY: number;
  steppedNow: boolean;
  isStrikeApex: boolean;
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
  | 'residence'
  | 'construction'
  | 'none';

export interface BuildingAnimState {
  mechanismKind: BuildingMechanismKind;
  isConstructing: boolean;
  isProducing: boolean;
  windowLit: boolean;
  doorOpen: boolean;
  productionProgress: number;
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
): UnitMotionTrack {
  return {
    prevX: x,
    prevY: y,
    currX: x,
    currY: y,
    renderX: x,
    renderY: y,
    walkDist: 0,
    lastStepHalf: 0,
    facingFlip: false,
    backFacing: false,
    lastSimTick: simTick,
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
): UnitVisualPose {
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

  if (
    (state === UnitState.Working || state === UnitState.Fighting) &&
    targetX !== null &&
    targetX !== undefined &&
    targetY !== null &&
    targetY !== undefined
  ) {
    const tdx = targetX - renderX;
    const tdy = targetY - renderY;
    if (Math.hypot(tdx, tdy) > 0.08) {
      const f = resolveTargetFacing(tdx, tdy);
      track.facingFlip = f.facingFlip;
      track.backFacing = f.backFacing;
    }
  } else if (moveStepDist > 0.002) {
    const f = resolveTargetFacing(moveDx, moveDy);
    track.facingFlip = f.facingFlip;
    track.backFacing = f.backFacing;
  } else if (state === UnitState.Moving && Math.hypot(simDx, simDy) > 0.01) {
    const f = resolveTargetFacing(simDx, simDy);
    track.facingFlip = f.facingFlip;
    track.backFacing = f.backFacing;
  }

  let walkFrame = 1;
  let idleFrame = 0;
  let workFrame = 0;
  let bobY = 0;
  let scaleX = 1;
  let scaleY = 1;
  let wareOffsetX = 0;
  let wareOffsetY = 0;
  let steppedNow = false;
  let isStrikeApex = false;

  if (state === UnitState.Moving || moveStepDist > 0.003) {
    track.walkDist += moveStepDist > 0.0005 ? moveStepDist : 0.025;
    walkFrame = Math.floor(track.walkDist * 6.4) % 6;

    const halfIdx = Math.floor(track.walkDist * 4.26);
    if (halfIdx !== track.lastStepHalf) {
      steppedNow = true;
      track.lastStepHalf = halfIdx;
    }

    const strideWave = Math.sin(track.walkDist * Math.PI * 2.13);
    const bounce = Math.abs(strideWave);
    bobY = -bounce * 2.4;
    scaleY = 1 + (bounce - 0.5) * 0.036;
    scaleX = 1 - (bounce - 0.5) * 0.022;
    wareOffsetX = strideWave * 1.25;
    wareOffsetY = -bounce * 1.8;
  } else if (state === UnitState.Working || state === UnitState.Fighting) {
    const rate = state === UnitState.Fighting ? 4.4 : 2.8;
    const phase = (elapsedSec * rate + (unitId % 17) * 0.37) % 4;
    workFrame = Math.floor(phase) % 4;
    isStrikeApex = workFrame === 1 || workFrame === 2;
    bobY = workFrame === 1 ? -1.8 : workFrame === 2 ? 0.9 : 0;
    scaleY = workFrame === 2 ? 0.96 : workFrame === 1 ? 1.03 : 1.0;
    scaleX = workFrame === 2 ? 1.04 : 1.0;
    wareOffsetY = bobY * 0.6;
  } else {
    const breathe = Math.sin(elapsedSec * 2.1 + (unitId % 23) * 1.13);
    idleFrame = breathe >= 0 ? 1 : 0;
    scaleY = 1 + breathe * 0.018;
    scaleX = 1 - breathe * 0.008;
    wareOffsetY = breathe * 0.6;
  }

  return {
    renderX,
    renderY,
    facingFlip: track.facingFlip,
    backFacing: track.backFacing,
    walkFrame,
    idleFrame,
    workFrame,
    bobY,
    scaleX,
    scaleY,
    wareOffsetX,
    wareOffsetY,
    steppedNow,
    isStrikeApex,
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
      return 'farm';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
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
      productionProgress: building.constructionProgress,
    };
  }

  const mechanismKind = classifyBuildingMechanism(building.kind);
  const canOperate =
    building.isActive && !building.targetPaused && building.assignedSettlers.length > 0;

  let isProducing = false;
  if (mechanismKind === 'residence') {
    isProducing = true;
  } else if (INDOOR_WORKSHOP_KINDS.has(mechanismKind)) {
    isProducing =
      canOperate &&
      (building.productionCounter > 0 ||
        building.productionProgress > 0 ||
        Boolean(building.workerInside));
  } else if (mechanismKind !== 'none') {
    isProducing = canOperate;
  }

  return {
    mechanismKind,
    isConstructing: false,
    isProducing,
    windowLit: Boolean(building.workerInside && building.isActive && !building.targetPaused),
    doorOpen: Boolean(building.doorOpenTimer && building.doorOpenTimer > 0),
    productionProgress: Math.max(0, Math.min(1, building.productionProgress)),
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
