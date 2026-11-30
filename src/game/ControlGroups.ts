/**
 * S4WN v2 — Pure RTS Control Group Manager (Ctrl+1..9 assign, 1..9 recall, double-tap focus)
 *
 * Zero Babylon.js imports; fully unit-testable in Node/Jest.
 */

export interface ControlGroupRecallResult {
  unitIds: number[];
  shouldFocus: boolean;
}

export interface ControlGroupSummary {
  slot: number;
  count: number;
}

export class ControlGroupManager {
  private static readonly DOUBLE_TAP_MS = 400;
  private groups = new Map<number, number[]>();
  private lastRecallSlot: number | null = null;
  private lastRecallTime = 0;

  /** Assign a set of unit IDs to control group slot (1..9). */
  assign(slot: number, unitIds: Iterable<number>): void {
    if (slot < 1 || slot > 9) return;
    const unique = Array.from(new Set(unitIds));
    if (unique.length === 0) {
      this.groups.delete(slot);
    } else {
      this.groups.set(slot, unique);
    }
  }

  /**
   * Recall surviving unit IDs in slot (1..9), pruning dead units automatically.
   * Returns `shouldFocus: true` when the same non-empty slot is recalled twice within 400ms.
   */
  recall(
    slot: number,
    aliveIds: ReadonlySet<number>,
    nowMs = Date.now(),
  ): ControlGroupRecallResult {
    if (slot < 1 || slot > 9) return { unitIds: [], shouldFocus: false };
    const stored = this.groups.get(slot);
    if (!stored || stored.length === 0) {
      return { unitIds: [], shouldFocus: false };
    }

    const alive = stored.filter((id) => aliveIds.has(id));
    if (alive.length === 0) {
      this.groups.delete(slot);
      return { unitIds: [], shouldFocus: false };
    }
    if (alive.length !== stored.length) {
      this.groups.set(slot, alive);
    }

    const shouldFocus =
      this.lastRecallSlot === slot &&
      nowMs - this.lastRecallTime < ControlGroupManager.DOUBLE_TAP_MS;
    this.lastRecallSlot = slot;
    this.lastRecallTime = nowMs;

    return { unitIds: [...alive], shouldFocus };
  }

  /** Return sorted list of populated control groups with live unit counts for HUD display. */
  getSummary(aliveIds: ReadonlySet<number>): ControlGroupSummary[] {
    const out: ControlGroupSummary[] = [];
    for (let slot = 1; slot <= 9; slot++) {
      const ids = this.groups.get(slot);
      if (!ids || ids.length === 0) continue;
      let count = 0;
      for (const id of ids) {
        if (aliveIds.has(id)) count++;
      }
      if (count > 0) {
        out.push({ slot, count });
      }
    }
    return out;
  }

  clear(): void {
    this.groups.clear();
    this.lastRecallSlot = null;
    this.lastRecallTime = 0;
  }

  serialize(): Record<number, number[]> {
    const out: Record<number, number[]> = {};
    for (const [slot, ids] of this.groups.entries()) {
      if (ids.length > 0) {
        out[slot] = [...ids];
      }
    }
    return out;
  }

  deserialize(data?: Record<number, number[]>): void {
    this.clear();
    if (!data || typeof data !== 'object') return;
    for (const [key, ids] of Object.entries(data)) {
      const slot = Number(key);
      if (slot >= 1 && slot <= 9 && Array.isArray(ids)) {
        this.assign(slot, ids.filter((id) => typeof id === 'number'));
      }
    }
  }
}

