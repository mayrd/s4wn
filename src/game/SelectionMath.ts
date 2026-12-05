/**
 * S4WN v2 — Pure RTS Selection Helpers (Babylon-free)
 *
 * Provides deterministic unit selection operations:
 * - Double-click "select all units of the same kind"
 * - Shift+click toggle unit in/out of selection
 * - Shift+drag additive box selection
 */

import { UnitKind } from './types';

export interface SelectableUnit {
  readonly id: number;
  readonly kind: UnitKind;
  readonly ownerId: number;
  isAlive(): boolean;
  isGarrisoned(): boolean;
}

/**
 * Return all alive, non-garrisoned unit IDs belonging to `ownerId` that match `kind`.
 */
export function selectUnitsByKind(
  units: readonly SelectableUnit[],
  ownerId: number,
  kind: UnitKind,
): Set<number> {
  const result = new Set<number>();
  for (const u of units) {
    if (u.ownerId === ownerId && u.kind === kind && u.isAlive() && !u.isGarrisoned()) {
      result.add(u.id);
    }
  }
  return result;
}

/**
 * Toggle `clickedId` in or out of `currentIds` (for Shift+Left-Click).
 */
export function applyShiftUnitClick(currentIds: ReadonlySet<number>, clickedId: number): Set<number> {
  const next = new Set(currentIds);
  if (next.has(clickedId)) {
    next.delete(clickedId);
  } else {
    next.add(clickedId);
  }
  return next;
}

/**
 * Return the union of `currentIds` and `boxIds` (for Shift+Drag box selection).
 */
export function mergeShiftBoxSelection(
  currentIds: ReadonlySet<number>,
  boxIds: ReadonlySet<number>,
): Set<number> {
  const next = new Set(currentIds);
  for (const id of boxIds) {
    next.add(id);
  }
  return next;
}
