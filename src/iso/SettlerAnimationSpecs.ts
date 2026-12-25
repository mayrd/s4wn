/**
 * S4WN v3 — Per-Settler Runtime Animation Specifications (Pure Simulation, Pixi/DOM-Free)
 *
 * Mirrors Stage 1 (`scripts/iso_sprites/settler_plans.json`) so runtime heading/turn
 * smoothing, walk gait cadence, crouch pickup/put-down arcs, profession work timing,
 * and curated Settlers-IV idle repertoires stay 100% locked to the generated sprite atlas.
 */

import { UnitKind } from '../game/types';
import type { CanonicalWalkDir } from './IsoProjection';

export const WALK_DIRECTIONS_CANONICAL: readonly CanonicalWalkDir[] = ['s', 'se', 'e', 'ne', 'n'];

/** Per-direction chest/palm carry anchor (logical world px above foot origin) & depth front/behind flag. */
export const CARRY_HAND_OFFSETS_8: Record<CanonicalWalkDir, { x: number; y: number; inFront: boolean }> = {
  s: { x: 0.0, y: -9.8, inFront: true },
  se: { x: 5.2, y: -10.2, inFront: true },
  e: { x: 6.4, y: -10.2, inFront: true },
  ne: { x: 4.2, y: -10.8, inFront: false },
  n: { x: 0.0, y: -11.0, inFront: false },
};

export type SettlerSpriteRole =
  | 'settler'
  | 'settler_carry'
  | 'woodcutter'
  | 'miner'
  | 'builder'
  | 'farmer'
  | 'geologist'
  | 'swordsman'
  | 'archer';

export type SettlerIdleVariant =
  | 'breathe'
  | 'chewing_gum'
  | 'reading_book'
  | 'rope_jumping'
  | 'whistling'
  | 'loitering'
  | 'wipe_brow'
  | 'stretch'
  | 'look_around'
  | 'inspect_gear';

export const SETTLER_IDLE_QUIRKS: readonly Exclude<SettlerIdleVariant, 'breathe'>[] = [
  'chewing_gum',
  'reading_book',
  'rope_jumping',
  'whistling',
  'loitering',
  'wipe_brow',
  'stretch',
  'look_around',
  'inspect_gear',
];

export const WALK_FRAME_COUNT = 12;
export const IDLE_FRAME_COUNT = 2;
export const CROUCH_FRAME_COUNT = 4;
export const WORK_FRAME_COUNT = 6;

export interface SettlerRoleSpec {
  role: SettlerSpriteRole;
  hasWorkCycle: boolean;
  carryMode: boolean;
  /** Continuous heading rotation speed in rad/sec. */
  turnRateRadS: number;
  /** Minimum horizontal foreshorten scale during cross-quadrant turn. */
  turnSquashMin: number;
  /** Quadrant hysteresis band in radians to stop diagonal flip flicker. */
  hysteresisRad: number;
  /** Stride cycles per traversed map tile (drives 12-frame periodic walk with zero foot skating). */
  cyclesPerTile: number;
  /** Base work/combat frames per second at 1× animation clock. */
  workRateHz: number;
  /** Indices inside the 6-frame work cycle that emit sparks/glints. */
  strikeApexFrames: readonly number[];
  /** Mouth prop anchor in logical world px above foot origin (for bubblegum & whistling). */
  mouthOffsetPx: { x: number; y: number };
  /** Chest/hand carry anchor in logical world px above foot origin. */
  handOffsetPx: { x: number; y: number };
  /** Curated Settlers-IV idle vignettes appropriate for this profession. */
  idlePool: readonly Exclude<SettlerIdleVariant, 'breathe'>[];
}

const DEG = Math.PI / 180;

export const SETTLER_ROLE_SPECS: Record<SettlerSpriteRole, SettlerRoleSpec> = {
  settler: {
    role: 'settler',
    hasWorkCycle: false,
    carryMode: false,
    turnRateRadS: 9.2,
    turnSquashMin: 0.78,
    hysteresisRad: 14 * DEG,
    cyclesPerTile: 2.50,
    workRateHz: 4.6,
    strikeApexFrames: [],
    mouthOffsetPx: { x: 2.5, y: -15.5 },
    handOffsetPx: { x: 4.5, y: -10.5 },
    idlePool: [
      'chewing_gum',
      'reading_book',
      'rope_jumping',
      'whistling',
      'loitering',
      'look_around',
      'stretch',
      'wipe_brow',
    ],
  },
  settler_carry: {
    role: 'settler_carry',
    hasWorkCycle: false,
    carryMode: true,
    turnRateRadS: 7.8,
    turnSquashMin: 0.82,
    hysteresisRad: 16 * DEG,
    cyclesPerTile: 2.70,
    workRateHz: 4.4,
    strikeApexFrames: [],
    mouthOffsetPx: { x: 2.0, y: -15.5 },
    handOffsetPx: { x: 5.2, y: -10.2 },
    idlePool: ['loitering', 'wipe_brow', 'look_around', 'whistling'],
  },
  woodcutter: {
    role: 'woodcutter',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 8.6,
    turnSquashMin: 0.80,
    hysteresisRad: 14 * DEG,
    cyclesPerTile: 2.45,
    workRateHz: 5.6,
    strikeApexFrames: [2, 3],
    mouthOffsetPx: { x: 2.0, y: -16.0 },
    handOffsetPx: { x: 4.5, y: -10.5 },
    idlePool: [
      'whistling',
      'loitering',
      'wipe_brow',
      'inspect_gear',
      'stretch',
      'chewing_gum',
      'look_around',
    ],
  },
  miner: {
    role: 'miner',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 8.2,
    turnSquashMin: 0.80,
    hysteresisRad: 15 * DEG,
    cyclesPerTile: 2.60,
    workRateHz: 5.2,
    strikeApexFrames: [2, 3],
    mouthOffsetPx: { x: 2.2, y: -15.5 },
    handOffsetPx: { x: 4.5, y: -10.5 },
    idlePool: [
      'wipe_brow',
      'inspect_gear',
      'loitering',
      'stretch',
      'whistling',
      'chewing_gum',
      'look_around',
    ],
  },
  builder: {
    role: 'builder',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 9.0,
    turnSquashMin: 0.79,
    hysteresisRad: 14 * DEG,
    cyclesPerTile: 2.55,
    workRateHz: 6.0,
    strikeApexFrames: [2, 4],
    mouthOffsetPx: { x: 2.2, y: -15.5 },
    handOffsetPx: { x: 4.8, y: -10.5 },
    idlePool: [
      'reading_book',
      'inspect_gear',
      'whistling',
      'wipe_brow',
      'loitering',
      'stretch',
      'chewing_gum',
      'look_around',
    ],
  },
  farmer: {
    role: 'farmer',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 8.8,
    turnSquashMin: 0.79,
    hysteresisRad: 14 * DEG,
    cyclesPerTile: 2.50,
    workRateHz: 5.0,
    strikeApexFrames: [2, 3],
    mouthOffsetPx: { x: 2.2, y: -15.5 },
    handOffsetPx: { x: 4.5, y: -10.5 },
    idlePool: [
      'chewing_gum',
      'whistling',
      'loitering',
      'wipe_brow',
      'stretch',
      'reading_book',
      'look_around',
    ],
  },
  geologist: {
    role: 'geologist',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 9.0,
    turnSquashMin: 0.80,
    hysteresisRad: 14 * DEG,
    cyclesPerTile: 2.50,
    workRateHz: 5.4,
    strikeApexFrames: [2, 4],
    mouthOffsetPx: { x: 2.2, y: -16.0 },
    handOffsetPx: { x: 4.5, y: -10.2 },
    idlePool: [
      'reading_book',
      'inspect_gear',
      'look_around',
      'whistling',
      'loitering',
      'stretch',
    ],
  },
  swordsman: {
    role: 'swordsman',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 10.2,
    turnSquashMin: 0.80,
    hysteresisRad: 13 * DEG,
    cyclesPerTile: 2.45,
    workRateHz: 7.2,
    strikeApexFrames: [2, 3],
    mouthOffsetPx: { x: 2.2, y: -15.5 },
    handOffsetPx: { x: 4.5, y: -10.5 },
    idlePool: ['inspect_gear', 'look_around', 'loitering', 'stretch', 'whistling'],
  },
  archer: {
    role: 'archer',
    hasWorkCycle: true,
    carryMode: false,
    turnRateRadS: 10.5,
    turnSquashMin: 0.79,
    hysteresisRad: 13 * DEG,
    cyclesPerTile: 2.45,
    workRateHz: 6.6,
    strikeApexFrames: [3],
    mouthOffsetPx: { x: 2.2, y: -16.0 },
    handOffsetPx: { x: 4.8, y: -10.5 },
    idlePool: [
      'inspect_gear',
      'look_around',
      'whistling',
      'loitering',
      'chewing_gum',
      'stretch',
    ],
  },
};

export function resolveSettlerRole(
  kind: UnitKind,
  carrying: boolean,
  workTool?: string | null,
): SettlerSpriteRole {
  if (kind === UnitKind.Swordsman || kind === UnitKind.SquadLeader) return 'swordsman';
  if (kind === UnitKind.Bowman) return 'archer';
  if (kind === UnitKind.Geologist || kind === UnitKind.Scout) return 'geologist';
  if (carrying) return 'settler_carry';
  if (kind === UnitKind.Worker || Boolean(workTool)) {
    if (workTool === 'axe') return 'woodcutter';
    if (workTool === 'pickaxe') return 'miner';
    if (workTool === 'scythe' || workTool === 'rod') return 'farmer';
    return 'builder';
  }
  return 'settler';
}

export function getSettlerRoleSpec(role: SettlerSpriteRole): SettlerRoleSpec {
  return SETTLER_ROLE_SPECS[role] ?? SETTLER_ROLE_SPECS.settler;
}

/** Duration range [minSec, maxSec] for each charming Settlers-IV idle vignette. */
export const IDLE_QUIRK_DURATIONS: Record<
  Exclude<SettlerIdleVariant, 'breathe'>,
  readonly [number, number]
> = {
  chewing_gum: [3.2, 4.1],
  reading_book: [3.8, 5.0],
  rope_jumping: [3.4, 4.4],
  whistling: [3.0, 4.0],
  loitering: [3.2, 4.2],
  wipe_brow: [1.9, 2.5],
  stretch: [2.0, 2.7],
  look_around: [2.3, 3.1],
  inspect_gear: [2.4, 3.2],
};
