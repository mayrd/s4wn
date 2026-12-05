/**
 * S4WN v2 — Pure Rolling Resource Net Rate Tracker (Babylon-free)
 *
 * Samples the player's resource stockpile over a rolling 60-second window
 * and computes per-minute net production/consumption rates (+X/m / -X/m).
 */

import { ResourceType } from '../economy/types';

interface RateSample {
  timeSec: number;
  stocks: Record<number, number>;
}

export class ResourceRateTracker {
  private static readonly SAMPLE_INTERVAL_SEC = 5;
  private static readonly WINDOW_SEC = 60;
  private samples: RateSample[] = [];

  /** Record a stockpile sample if at least 5 seconds have elapsed since the previous sample. */
  recordSample(gameTimeSec: number, resources: Record<number, number>): void {
    const last = this.samples[this.samples.length - 1];
    if (last && gameTimeSec - last.timeSec < ResourceRateTracker.SAMPLE_INTERVAL_SEC) {
      return;
    }
    this.samples.push({
      timeSec: gameTimeSec,
      stocks: { ...resources },
    });
    const cutoff = gameTimeSec - ResourceRateTracker.WINDOW_SEC;
    while (this.samples.length > 2 && this.samples[0].timeSec < cutoff) {
      this.samples.shift();
    }
  }

  /** Compute rounded per-minute net change for a single resource (0 if insufficient elapsed time). */
  getRatePerMinute(resource: ResourceType): number {
    if (this.samples.length < 2) return 0;
    const oldest = this.samples[0];
    const latest = this.samples[this.samples.length - 1];
    const elapsed = latest.timeSec - oldest.timeSec;
    if (elapsed < ResourceRateTracker.SAMPLE_INTERVAL_SEC) return 0;
    const delta = (latest.stocks[resource as number] ?? 0) - (oldest.stocks[resource as number] ?? 0);
    return Math.round((delta / elapsed) * 60);
  }

  /** Compute rounded per-minute net rates for a list of resources. */
  getAllRates(resources: readonly ResourceType[]): Record<number, number> {
    const out: Record<number, number> = {};
    for (const r of resources) {
      out[r as number] = this.getRatePerMinute(r);
    }
    return out;
  }

  reset(): void {
    this.samples.length = 0;
  }
}
