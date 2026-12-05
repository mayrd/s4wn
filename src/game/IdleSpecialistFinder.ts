/**
 * S4WN v2 — Pure Idle Specialist Finder (Babylon-free)
 *
 * Locates alive, non-garrisoned player specialists (Pioneer, Geologist, Thief, Gardener)
 * that are idle and not currently expanding borders, supporting deterministic wrap-around cycling.
 */

import { UnitKind, UnitState } from './types';

export interface SpecialistCandidate {
  readonly id: number;
  readonly kind: UnitKind;
  readonly ownerId: number;
  readonly state: UnitState;
  readonly isExpandingBorder?: boolean;
  isAlive(): boolean;
  isGarrisoned(): boolean;
}

export const SPECIALIST_KINDS: ReadonlySet<UnitKind> = new Set<UnitKind>([
  UnitKind.Pioneer,
  UnitKind.Geologist,
  UnitKind.Thief,
  UnitKind.Gardener,
]);

export function isIdleSpecialist(u: SpecialistCandidate, ownerId: number): boolean {
  return (
    u.ownerId === ownerId &&
    SPECIALIST_KINDS.has(u.kind) &&
    u.isAlive() &&
    !u.isGarrisoned() &&
    u.state === UnitState.Idle &&
    !u.isExpandingBorder
  );
}

/**
 * Return all idle player specialists sorted by ascending unit ID.
 */
export function findIdleSpecialists<T extends SpecialistCandidate>(
  units: readonly T[],
  ownerId: number,
): T[] {
  return units
    .filter((u) => isIdleSpecialist(u, ownerId))
    .sort((a, b) => a.id - b.id);
}

/**
 * Pick the next idle specialist after `lastUnitId` (wrapping around to the first).
 */
export function pickNextIdleSpecialist<T extends SpecialistCandidate>(
  units: readonly T[],
  ownerId: number,
  lastUnitId: number | null,
): T | null {
  const idle = findIdleSpecialists(units, ownerId);
  if (idle.length === 0) return null;
  if (lastUnitId === null) return idle[0];
  const next = idle.find((u) => u.id > lastUnitId);
  return next ?? idle[0];
}
