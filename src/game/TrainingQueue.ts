/**
 * S4WN v2 — Barracks Military Training Queue (Babylon-free)
 *
 * Queues up to 10 military recruits (Swordsman, Bowman, SquadLeader) and
 * automatically trains the head of the queue whenever Weapons and Free
 * Settlers become available. Persisted in SaveManager v2.
 */

import { Unit } from './Unit';
import { UnitKind } from './types';

export type TrainableMilitaryKind =
  | UnitKind.Swordsman
  | UnitKind.Bowman
  | UnitKind.SquadLeader;

export const MAX_TRAINING_QUEUE = 10;

export function isTrainableMilitaryKind(kind: UnitKind): kind is TrainableMilitaryKind {
  return (
    kind === UnitKind.Swordsman ||
    kind === UnitKind.Bowman ||
    kind === UnitKind.SquadLeader
  );
}

export class TrainingQueueManager {
  private queue: TrainableMilitaryKind[] = [];

  enqueue(kind: TrainableMilitaryKind): { ok: boolean; reason?: string } {
    if (!isTrainableMilitaryKind(kind)) {
      return { ok: false, reason: 'Unit type cannot be queued at Barracks' };
    }
    if (this.queue.length >= MAX_TRAINING_QUEUE) {
      return { ok: false, reason: `Training queue full (${MAX_TRAINING_QUEUE}/${MAX_TRAINING_QUEUE})` };
    }
    this.queue.push(kind);
    return { ok: true };
  }

  cancelAt(index: number): boolean {
    if (index < 0 || index >= this.queue.length) return false;
    this.queue.splice(index, 1);
    return true;
  }

  clear(): void {
    this.queue = [];
  }

  getQueue(): TrainableMilitaryKind[] {
    return [...this.queue];
  }

  size(): number {
    return this.queue.length;
  }

  /**
   * Attempt to train the next queued soldier using the provided recruit callback.
   * Only pops the queue head when recruitment succeeds.
   */
  tryProcessNext(
    recruitFn: (kind: TrainableMilitaryKind) => { ok: boolean; unit?: Unit },
  ): { trained: boolean; kind?: TrainableMilitaryKind; unit?: Unit } {
    if (this.queue.length === 0) return { trained: false };
    const nextKind = this.queue[0];
    const res = recruitFn(nextKind);
    if (!res.ok) return { trained: false };
    this.queue.shift();
    return { trained: true, kind: nextKind, unit: res.unit };
  }

  serialize(): number[] {
    return this.queue.map((k) => k as number);
  }

  deserialize(raw: number[] | undefined): void {
    this.queue = [];
    if (!Array.isArray(raw)) return;
    for (const val of raw) {
      if (this.queue.length >= MAX_TRAINING_QUEUE) break;
      const kind = val as UnitKind;
      if (isTrainableMilitaryKind(kind)) {
        this.queue.push(kind);
      }
    }
  }
}
