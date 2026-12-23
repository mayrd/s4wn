/**
 * S4WN v3 — Pure Wall-Clock Background Simulation & Catch-Up Scheduler
 *
 * Zero DOM/PixiJS imports so simulation pacing and mobile background/screen-off
 * catch-up logic remain 100% unit-testable in Node/Jest.
 */

export interface BackgroundClockOptions {
  /** Maximum elapsed wall-clock seconds buffered for catch-up (default: 1800s / 30 min). */
  maxCatchUpSec?: number;
  /** Frame gap threshold above which elapsed time switches to sliced catch-up (default: 0.25s). */
  catchUpThresholdSec?: number;
  /** Simulation step size drained per catch-up iteration (default: 0.4s = 1 normal tick). */
  subStepSec?: number;
}

export interface ForegroundFramePlan {
  renderDt: number;
  immediateSimDt: number;
  hasCatchUpPending: boolean;
}

const EPS = 1e-6;

export class BackgroundSimClock {
  private readonly maxCatchUpSec: number;
  private readonly catchUpThresholdSec: number;
  private readonly subStepSec: number;

  private lastWallMs: number | null = null;
  private pendingCatchUpSec = 0;
  private catchUpAccumSec = 0;
  private totalBackgroundSimulatedSec = 0;

  constructor(options: BackgroundClockOptions = {}) {
    this.maxCatchUpSec = Math.max(1, options.maxCatchUpSec ?? 1800);
    this.catchUpThresholdSec = Math.max(0.05, options.catchUpThresholdSec ?? 0.25);
    this.subStepSec = Math.max(0.05, options.subStepSec ?? 0.4);
  }

  /** Initialize wall-clock anchor and clear any queued catch-up backlog. */
  reset(wallNowMs: number): void {
    this.lastWallMs = wallNowMs;
    this.pendingCatchUpSec = 0;
    this.catchUpAccumSec = 0;
  }

  /** Re-anchor wall time without queueing elapsed delta (used while paused or finished). */
  syncWallTime(wallNowMs: number): void {
    this.lastWallMs = wallNowMs;
    this.pendingCatchUpSec = 0;
    this.catchUpAccumSec = 0;
  }

  /** Plan simulation work for a foreground animation frame. */
  planForegroundFrame(wallNowMs: number, isRunning: boolean): ForegroundFramePlan {
    const elapsedSec =
      this.lastWallMs !== null ? Math.max(0, (wallNowMs - this.lastWallMs) / 1000) : 0.016;
    this.lastWallMs = wallNowMs;

    if (!isRunning) {
      this.pendingCatchUpSec = 0;
      this.catchUpAccumSec = 0;
      return {
        renderDt: Math.min(0.05, Math.max(0.001, elapsedSec || 0.016)),
        immediateSimDt: 0,
        hasCatchUpPending: false,
      };
    }

    if (elapsedSec > this.catchUpThresholdSec) {
      this.enqueueCatchUp(elapsedSec);
      return {
        renderDt: 0.016,
        immediateSimDt: 0,
        hasCatchUpPending: this.pendingCatchUpSec > EPS,
      };
    }

    if (this.pendingCatchUpSec > EPS) {
      this.enqueueCatchUp(elapsedSec);
      return {
        renderDt: Math.min(0.05, Math.max(0.001, elapsedSec)),
        immediateSimDt: 0,
        hasCatchUpPending: true,
      };
    }

    return {
      renderDt: Math.min(0.05, Math.max(0.001, elapsedSec)),
      immediateSimDt: elapsedSec,
      hasCatchUpPending: false,
    };
  }

  /** Queue wall-clock elapsed time during a background heartbeat or resume pulse. */
  planBackgroundPulse(wallNowMs: number, isRunning: boolean): boolean {
    const elapsedSec =
      this.lastWallMs !== null ? Math.max(0, (wallNowMs - this.lastWallMs) / 1000) : 0;
    this.lastWallMs = wallNowMs;

    if (!isRunning) {
      this.pendingCatchUpSec = 0;
      this.catchUpAccumSec = 0;
      return false;
    }

    if (elapsedSec > 0) {
      this.enqueueCatchUp(elapsedSec);
    }
    return this.pendingCatchUpSec > EPS;
  }

  /** Pop the next bounded catch-up simulation step (`<= subStepSec`). */
  drainCatchUpStep(): number {
    if (this.pendingCatchUpSec <= EPS) {
      this.pendingCatchUpSec = 0;
      return 0;
    }
    const step = Math.min(this.pendingCatchUpSec, this.subStepSec);
    this.pendingCatchUpSec = Math.max(0, this.pendingCatchUpSec - step);
    this.catchUpAccumSec += step;
    this.totalBackgroundSimulatedSec += step;
    return step;
  }

  /** Return and clear completed catch-up duration once fully drained (if `>= minReportSec`). */
  consumeCompletedCatchUpReport(minReportSec = 5): number | null {
    if (this.pendingCatchUpSec > EPS) return null;
    this.pendingCatchUpSec = 0;
    const accumulated = this.catchUpAccumSec;
    this.catchUpAccumSec = 0;
    return accumulated >= minReportSec ? accumulated : null;
  }

  getPendingCatchUpSec(): number {
    return this.pendingCatchUpSec;
  }

  getTotalBackgroundSimulatedSec(): number {
    return this.totalBackgroundSimulatedSec;
  }

  getLastWallMs(): number {
    return this.lastWallMs ?? 0;
  }

  private enqueueCatchUp(elapsedSec: number): void {
    const clampedAdd = Math.min(elapsedSec, this.maxCatchUpSec);
    this.pendingCatchUpSec = Math.min(this.maxCatchUpSec, this.pendingCatchUpSec + clampedAdd);
  }
}

/** Format a catch-up elapsed duration into a compact readable string (`18s`, `2m`, `3m 12s`). */
export function formatCatchUpDuration(seconds: number): string {
  const totalSec = Math.max(1, Math.round(seconds));
  if (totalSec < 60) {
    return `${totalSec}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}
