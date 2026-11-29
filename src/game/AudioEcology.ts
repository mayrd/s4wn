/**
 * S4WN v2 — Pure Spatial Audio & Biome Ecology Helpers (Babylon-Free, WebAudio-Free)
 *
 * Computes:
 * - Camera-relative distance attenuation & stereo panning for world Foley SFX
 * - Biome weights around the camera target for cross-fading the nature soundscape
 * - Per-sound cooldown & active voice throttling to keep the mix clean
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';

export interface SpatialMix {
  /** Attenuated gain in [0, 1]. Zero means out of audible range. */
  gain: number;
  /** Stereo pan in [-0.85, +0.85]. */
  pan: number;
}

export interface BiomeWeights {
  forest: number;
  meadow: number;
  water: number;
  mountain: number;
  waterfall: number;
}

/**
 * Compute distance attenuation and stereo pan for a world sound relative to the camera target.
 * Zooming in (smaller camRadius) gently boosts close-up warmth; sounds beyond maxDist fade to 0.
 */
export function computeSpatialMix(
  worldX: number,
  worldZ: number,
  camX: number,
  camZ: number,
  camRadius: number,
): SpatialMix {
  const dx = worldX - camX;
  const dz = worldZ - camZ;
  const dist = Math.hypot(dx, dz);
  const maxDist = Math.max(14, 18 + camRadius * 0.45);
  if (dist >= maxDist) {
    return { gain: 0, pan: 0 };
  }

  // Smooth quadratic falloff
  const linear = 1 - dist / maxDist;
  // Close-zoom warmth factor (1.0 when zoomed in, ~0.55 when zoomed far out)
  const zoomBoost = Math.max(0.5, Math.min(1.15, 1.25 - camRadius * 0.015));
  const gain = Math.max(0, Math.min(1, linear * linear * zoomBoost));

  const pan = Math.max(-0.85, Math.min(0.85, dx / (maxDist * 0.65)));
  return { gain, pan };
}

/**
 * Sample terrain tiles around the camera target (camX, camZ) and nearby waterfalls
 * to compute continuous [0, 1] biome weights for the NatureAmbience cross-fader.
 */
export function computeCameraBiomeWeights(
  map: GameMap,
  camX: number,
  camZ: number,
  waterfalls: ReadonlyArray<{ x: number; z: number }> = [],
): BiomeWeights {
  let forest = 0;
  let meadow = 0;
  let water = 0;
  let mountain = 0;
  let total = 0;

  const cx = Math.round(camX);
  const cz = Math.round(camZ);
  const sampleRadius = 7;

  for (let dz = -sampleRadius; dz <= sampleRadius; dz += 2) {
    for (let dx = -sampleRadius; dx <= sampleRadius; dx += 2) {
      const tile = map.get(cx + dx, cz + dz);
      if (!tile) continue;
      total++;
      switch (tile.terrain) {
        case Terrain.Forest:
          forest++;
          break;
        case Terrain.Grass:
          meadow++;
          break;
        case Terrain.Water:
        case Terrain.DeepWater:
        case Terrain.Swamp:
          water++;
          break;
        case Terrain.Mountain:
        case Terrain.Snow:
          mountain++;
          break;
        default:
          meadow += 0.35;
          break;
      }
    }
  }

  const denom = Math.max(1, total);
  let wfWeight = 0;
  for (const wf of waterfalls) {
    const d = Math.hypot(wf.x - camX, wf.z - camZ);
    if (d < 16) {
      wfWeight = Math.max(wfWeight, (1 - d / 16) * (1 - d / 16));
    }
  }

  return {
    forest: Math.min(1, forest / denom),
    meadow: Math.min(1, meadow / denom),
    water: Math.min(1, water / denom),
    mountain: Math.min(1, mountain / denom),
    waterfall: Math.min(1, wfWeight),
  };
}

/**
 * Per-sound cooldown and global concurrency guard so dozens of workers never clip the mix.
 */
export class SoundThrottle {
  private lastPlayedMs = new Map<string, number>();
  private activeUntilMs: number[] = [];

  constructor(private readonly maxConcurrent = 8) {}

  /**
   * Returns true and records playback if this sound passes cooldown and polyphony limits.
   */
  tryAcquire(soundId: string, nowMs: number, cooldownMs: number, durationMs = 400): boolean {
    const prev = this.lastPlayedMs.get(soundId);
    if (prev !== undefined && nowMs - prev < cooldownMs) {
      return false;
    }

    // Prune finished voices
    this.activeUntilMs = this.activeUntilMs.filter((t) => t > nowMs);
    if (this.activeUntilMs.length >= this.maxConcurrent) {
      return false;
    }

    this.lastPlayedMs.set(soundId, nowMs);
    this.activeUntilMs.push(nowMs + durationMs);
    return true;
  }

  reset(): void {
    this.lastPlayedMs.clear();
    this.activeUntilMs = [];
  }
}
