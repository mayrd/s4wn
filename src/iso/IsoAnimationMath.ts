/**
 * S4WN — Pure Isometric Unit & Production Animation Kinematics
 *
 * Strictly zero PixiJS/DOM dependencies so all interpolation, footfall timing,
 * workshop production gating, foliage physics, and randomized settler/building
 * idle variants are 100% Jest-testable.
 */

import { BuildingType } from '../economy/types';
import type { BuildingData } from '../game/Economy';
import { UnitKind, UnitState } from '../game/types';
import { velocityToIsoFacing } from './IsoProjection';

/** Calm animation clock multiplier at 1× speed so visual loops match the relaxed 2.5 Hz simulation pace. */
export const BASE_ANIM_PACE = 0.6;

/** World-space scale constants keeping settlers, wares, and wildlife proportioned to buildings. */
export const UNIT_WORLD_SCALE = 0.56;
export const CARRIED_WARE_SCALE = 0.62;
export const GROUND_WARE_SCALE = 0.72;
export const WILDLIFE_GRAZER_SCALE = 0.54;
export const WILDLIFE_BUTTERFLY_SCALE = 0.38;
export const WILDLIFE_BIRD_SCALE = 0.52;

export type SettlerIdleVariant =
  | 'breathe'
  | 'look_around'
  | 'stretch'
  | 'weight_shift'
  | 'cheer_hop'
  | 'inspect_gear';

export const SETTLER_IDLE_QUIRKS: readonly Exclude<SettlerIdleVariant, 'breathe'>[] = [
  'look_around',
  'stretch',
  'weight_shift',
  'cheer_hop',
  'inspect_gear',
];

export type SettlerIdleFx = 'none' | 'sigh' | 'glint' | 'dust';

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
  facingFlip: boolean;
  backFacing: boolean;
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
  walkFrame: number; // 0..5
  idleFrame: number; // 0..3
  workFrame: number; // 0..3
  bobY: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  wareOffsetX: number;
  wareOffsetY: number;
  steppedNow: boolean;
  isStrikeApex: boolean;
  idleVariant: SettlerIdleVariant;
  idleFx: SettlerIdleFx;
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
  doorOpenProgress: number;
  productionProgress: number;
}

function nextIdleRand(state: number): { value: number; nextState: number } {
  const nextState = (Math.imul(state || 1, 1664525) + 1013904223) >>> 0;
  return { value: nextState / 0x100000000, nextState };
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
    idleVariant: 'breathe',
    lastIdleQuirk: 'breathe',
    idleTimer: 0,
    idleDuration: 0.5 + r0.value * 3.0,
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

  const dt = track.lastElapsed >= 0 ? Math.max(0, Math.min(0.5, elapsedSec - track.lastElapsed)) : 0;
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

  let facingFlipOut = track.facingFlip;
  let walkFrame = 1;
  let idleFrame = 0;
  let workFrame = 0;
  let bobY = 0;
  let scaleX = 1;
  let scaleY = 1;
  let rotationRad = 0;
  let wareOffsetX = 0;
  let wareOffsetY = 0;
  let steppedNow = false;
  let isStrikeApex = false;
  let idleVariant: SettlerIdleVariant = 'breathe';
  let idleFx: SettlerIdleFx = 'none';

  if (state === UnitState.Moving || moveStepDist > 0.003) {
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    if (track.idleDuration < 0.8) track.idleDuration = 1.4;

    track.walkDist += moveStepDist > 0.0005 ? moveStepDist : 0.025;
    walkFrame = Math.floor(track.walkDist * 9.0) % 6;

    const halfIdx = Math.floor(track.walkDist * 6.0);
    if (halfIdx !== track.lastStepHalf) {
      steppedNow = true;
      track.lastStepHalf = halfIdx;
    }

    const strideWave = Math.sin(track.walkDist * Math.PI * 3.0);
    const bounce = Math.abs(strideWave);
    bobY = -bounce * 2.4;
    scaleY = 1 + (bounce - 0.5) * 0.036;
    scaleX = 1 - (bounce - 0.5) * 0.022;
    wareOffsetX = strideWave * 1.25;
    wareOffsetY = -bounce * 1.8;
  } else if (state === UnitState.Working || state === UnitState.Fighting) {
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    if (track.idleDuration < 0.8) track.idleDuration = 1.4;

    const rate = state === UnitState.Fighting ? 4.4 : 2.8;
    const phase = (elapsedSec * rate + (unitId % 17) * 0.37) % 4;
    workFrame = Math.floor(phase) % 4;
    isStrikeApex = workFrame === 1 || workFrame === 2;
    bobY = workFrame === 1 ? -1.8 : workFrame === 2 ? 0.9 : 0;
    scaleY = workFrame === 2 ? 0.96 : workFrame === 1 ? 1.03 : 1.0;
    scaleX = workFrame === 2 ? 1.04 : 1.0;
    wareOffsetY = bobY * 0.6;
  } else {
    track.idleTimer += dt;
    if (track.idleTimer >= track.idleDuration) {
      if (track.idleVariant === 'breathe') {
        const pool = SETTLER_IDLE_QUIRKS.filter((q) => q !== track.lastIdleQuirk);
        const rPick = nextIdleRand(track.idleRngState);
        const chosen = pool[Math.min(pool.length - 1, Math.floor(rPick.value * pool.length))];
        const rDur = nextIdleRand(rPick.nextState);
        track.idleRngState = rDur.nextState;
        track.idleVariant = chosen;
        track.lastIdleQuirk = chosen;
        track.idleTimer = 0;
        track.idleDuration =
          chosen === 'look_around'
            ? 1.9 + rDur.value * 0.6
            : chosen === 'stretch'
              ? 1.7 + rDur.value * 0.5
              : chosen === 'weight_shift'
                ? 1.9 + rDur.value * 0.6
                : chosen === 'cheer_hop'
                  ? 1.15 + rDur.value * 0.25
                  : 1.8 + rDur.value * 0.5;
      } else {
        const rDur = nextIdleRand(track.idleRngState);
        track.idleRngState = rDur.nextState;
        track.idleVariant = 'breathe';
        track.idleTimer = 0;
        track.idleDuration = 2.0 + rDur.value * 3.2;
      }
    }

    idleVariant = track.idleVariant;
    const p = Math.max(0, Math.min(1, track.idleTimer / Math.max(0.01, track.idleDuration)));

    switch (idleVariant) {
      case 'look_around': {
        if (p >= 0.18 && p < 0.56) {
          facingFlipOut = !track.facingFlip;
        } else if (p >= 0.62 && p < 0.88) {
          facingFlipOut = track.facingFlip;
        }
        idleFrame = p > 0.2 && p < 0.8 ? 1 : 0;
        rotationRad = (p < 0.56 ? -1 : 1) * Math.sin(p * Math.PI) * 0.075;
        scaleY = 1 + Math.sin(p * Math.PI) * 0.015;
        break;
      }
      case 'stretch': {
        const arc = Math.sin(p * Math.PI);
        idleFrame = arc > 0.45 ? 2 : 1;
        scaleY = 1 + arc * 0.12;
        scaleX = 1 - arc * 0.07;
        bobY = -arc * 2.2;
        rotationRad = -arc * 0.09;
        wareOffsetY = bobY * 0.6;
        if (p > 0.44 && p < 0.64) idleFx = 'sigh';
        break;
      }
      case 'weight_shift': {
        const wave = Math.sin(p * Math.PI * 2);
        idleFrame = Math.abs(wave) > 0.55 ? 3 : 0;
        rotationRad = wave * 0.11;
        bobY = Math.abs(wave) * 0.8;
        scaleX = 1 + Math.abs(wave) * 0.03;
        scaleY = 1 - Math.abs(wave) * 0.025;
        wareOffsetX = Math.sin(rotationRad) * 3.5;
        wareOffsetY = bobY * 0.6;
        if ((p > 0.22 && p < 0.30) || (p > 0.72 && p < 0.80)) idleFx = 'dust';
        break;
      }
      case 'cheer_hop': {
        if (p < 0.22) {
          scaleY = 0.89;
          scaleX = 1.09;
          bobY = 1.1;
          idleFrame = 3;
        } else if (p < 0.78) {
          const hop = Math.sin(((p - 0.22) / 0.56) * Math.PI);
          bobY = -hop * 5.8;
          scaleY = 1 + hop * 0.07;
          scaleX = 1 - hop * 0.04;
          idleFrame = 2;
          rotationRad = (p < 0.5 ? -0.05 : 0.05) * hop;
        } else {
          scaleY = 0.93;
          scaleX = 1.06;
          bobY = 0.5;
          idleFrame = 3;
          if (p < 0.88) idleFx = 'dust';
        }
        wareOffsetY = bobY * 0.6;
        break;
      }
      case 'inspect_gear': {
        const nod = Math.abs(Math.sin(p * Math.PI * 2));
        idleFrame = nod > 0.35 ? 3 : 1;
        rotationRad = (0.04 + nod * 0.08) * (track.facingFlip ? -1 : 1);
        bobY = nod * 1.1;
        scaleY = 1 - nod * 0.03;
        wareOffsetX = Math.sin(rotationRad) * 3.0;
        wareOffsetY = bobY * 0.6;
        if (p > 0.32 && p < 0.68) idleFx = 'glint';
        break;
      }
      case 'breathe':
      default: {
        const breathe = Math.sin(elapsedSec * 2.1 + (unitId % 23) * 1.13);
        idleFrame = breathe >= 0 ? 1 : 0;
        scaleY = 1 + breathe * 0.018;
        scaleX = 1 - breathe * 0.008;
        wareOffsetY = breathe * 0.6;
        break;
      }
    }
  }

  return {
    renderX,
    renderY,
    facingFlip: facingFlipOut,
    backFacing: track.backFacing,
    walkFrame,
    idleFrame,
    workFrame,
    bobY,
    scaleX,
    scaleY,
    rotationRad,
    wareOffsetX,
    wareOffsetY,
    steppedNow,
    isStrikeApex,
    idleVariant,
    idleFx,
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

/** Resolve animated atlas frame key for any unit, includingSettler workers holding active tools. */
export function resolveUnitSpriteKey(
  kind: UnitKind,
  state: UnitState,
  carrying: boolean,
  workTool: string | null | undefined,
  isBackFacing: boolean,
  walkFrame: number,
  idleFrame = 0,
  workFrame = 0,
): string {
  const wf = ((walkFrame % 6) + 6) % 6;
  const af = ((idleFrame % 4) + 4) % 4;
  const kf = ((workFrame % 4) + 4) % 4;
  const dir = isBackFacing ? 'back' : 'front';

  if (kind === UnitKind.Swordsman || kind === UnitKind.SquadLeader) {
    if (state === UnitState.Fighting) return `swordsman_work_${kf}`;
    return state === UnitState.Moving ? `swordsman_${dir}_${wf}` : `swordsman_idle_${dir}_${af}`;
  }
  if (kind === UnitKind.Bowman) {
    if (state === UnitState.Fighting) return `archer_work_${kf}`;
    return state === UnitState.Moving ? `archer_${dir}_${wf}` : `archer_idle_${dir}_${af}`;
  }
  if (kind === UnitKind.Geologist) {
    if (state === UnitState.Working) return `geologist_work_${kf}`;
    return state === UnitState.Moving ? `geologist_${dir}_${wf}` : `geologist_idle_${dir}_${af}`;
  }
  if (carrying) {
    return state === UnitState.Moving ? `settler_carry_${dir}_${wf}` : `settler_carry_idle_${dir}_${af}`;
  }
  if (kind === UnitKind.Worker || Boolean(workTool)) {
    const role =
      workTool === 'axe'
        ? 'woodcutter'
        : workTool === 'pickaxe'
          ? 'miner'
          : workTool === 'scythe' || workTool === 'rod'
            ? 'farmer'
            : 'builder';
    if (state === UnitState.Working) return `${role}_work_${kf}`;
    return state === UnitState.Moving ? `${role}_${dir}_${wf}` : `${role}_idle_${dir}_${af}`;
  }
  return state === UnitState.Moving ? `settler_${dir}_${wf}` : `settler_idle_${dir}_${af}`;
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
    case 'residence':
      return ['chimney_wisp', 'ember_breathe', 'roof_bird', 'breeze_sway', 'courtyard_flutter'];
    case 'mill':
    case 'waterworks':
    case 'fisherman':
    case 'farm':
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
