/**
 * S4WN v2 — Pure Anno-1800 Water Depth, Shoreline & Gerstner Wave Math
 *
 * Kept 100% free of Babylon.js imports so all water optics & wave physics
 * stay fast and unit-testable in Node/Jest.
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';

/** World Y height of the calm ocean surface (between land y=0 and shallow seabed y=-0.6). */
export const WATER_LEVEL = -0.22;

/** Depth in world units at which water reaches maximum deep-ocean optical absorption. */
export const MAX_OPTICAL_DEPTH = 1.15;

export interface WaterDataGrid {
  width: number;
  height: number;
  /** Packed RGBA bytes: R = optical depth [0..255], G = shore proximity [0..255], B = open-sea wave exposure [0..255], A = 255 */
  data: Uint8Array;
}

export interface GerstnerWaveSpec {
  dirX: number;
  dirZ: number;
  amplitude: number;
  wavelength: number;
  speed: number;
  steepness: number;
}

/**
 * 4 cross-directional Gerstner ocean swells matching the GPU vertex shader in WaterRenderer.ts:
 * primary swell + diagonal cross-swell + medium wind chop + crisp surface ripple.
 */
export const ANNO_GERSTNER_WAVES: readonly GerstnerWaveSpec[] = [
  { dirX: 0.86, dirZ: 0.51, amplitude: 0.068, wavelength: 14.0, speed: 1.15, steepness: 0.34 },
  { dirX: -0.44, dirZ: 0.90, amplitude: 0.044, wavelength: 9.2, speed: 1.45, steepness: 0.30 },
  { dirX: 0.32, dirZ: -0.95, amplitude: 0.026, wavelength: 5.4, speed: 1.85, steepness: 0.24 },
  { dirX: -0.92, dirZ: -0.39, amplitude: 0.015, wavelength: 3.1, speed: 2.35, steepness: 0.18 },
] as const;

/** Normalized optical depth [0..1]: 0 at or above WATER_LEVEL, rising smoothly to 1 at MAX_OPTICAL_DEPTH. */
export function computeNormalizedWaterDepth(seabedY: number, waterLevel = WATER_LEVEL): number {
  const raw = (waterLevel - seabedY) / MAX_OPTICAL_DEPTH;
  return Math.max(0, Math.min(1, raw));
}

/**
 * Compute smooth shoreline proximity [0..1] for a continuous world coordinate:
 * 1.0 at dry land / beach edge, tapering smoothly to 0.0 offshore (~3.4 tiles from coast).
 */
export function computeShoreProximity(map: GameMap, wx: number, wz: number): number {
  const tx = Math.max(0, Math.min(map.width - 1, Math.round(wx)));
  const tz = Math.max(0, Math.min(map.height - 1, Math.round(wz)));
  const seabedY = map.getHeightAt(wx, wz);

  if (seabedY >= WATER_LEVEL + 0.02) {
    return 1.0;
  }

  // Fast-path: deep open ocean tiles surrounded by water have zero shore proximity
  const centerTile = map.get(tx, tz);
  if (centerTile?.terrain === Terrain.DeepWater && seabedY <= -1.1) {
    let nearNonDeep = false;
    for (let dz = -2; dz <= 2 && !nearNonDeep; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nt = map.get(tx + dx, tz + dz)?.terrain;
        if (nt !== undefined && nt !== Terrain.DeepWater && nt !== Terrain.Water) {
          nearNonDeep = true;
          break;
        }
      }
    }
    if (!nearNonDeep) return 0.0;
  }

  let minDist = 4.0;
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const nx = tx + dx;
      const nz = tz + dz;
      const tile = map.get(nx, nz);
      if (!tile) continue;
      if (tile.terrain !== Terrain.Water && tile.terrain !== Terrain.DeepWater) {
        const d = Math.hypot(nx - wx, nz - wz);
        if (d < minDist) minDist = d;
      }
    }
  }

  // Blend geometric shore distance with continuous seabed depth for crisp coves & beaches
  const distFactor = minDist < 3.6 ? Math.max(0, 1 - minDist / 3.4) : 0;
  const depthFactor = Math.max(0, 1 - computeNormalizedWaterDepth(seabedY) * 2.4);
  return Math.max(0, Math.min(1, Math.max(distFactor, depthFactor)));
}

/**
 * Compute open-sea wave exposure [0..1]:
 * 0.0 right at the beach/riverbank (prevents waves clipping through flat land),
 * ramping smoothly to 1.0 in open deep water so ocean swells roll boldly offshore.
 */
export function computeWaveExposure(normalizedDepth: number, shoreProximity: number): number {
  const depthGate = Math.max(0, Math.min(1, (normalizedDepth - 0.06) / 0.55));
  const offshoreGate = Math.max(0, Math.min(1, 1.0 - shoreProximity * 0.72));
  return Math.max(0, Math.min(1, depthGate * (0.28 + 0.72 * offshoreGate)));
}

/**
 * Bake a smooth sub-tile RGBA data texture encoding:
 * - R: continuous optical water depth [0..255]
 * - G: smooth coastal shoreline proximity [0..255]
 * - B: open-sea 3D wave exposure [0..255]
 * - A: 255
 */
export function buildWaterDataGrid(
  map: GameMap | undefined,
  mapWidth: number,
  mapHeight: number,
  scale = 2,
): WaterDataGrid {
  const gw = Math.max(2, Math.round(mapWidth * scale));
  const gh = Math.max(2, Math.round(mapHeight * scale));
  const data = new Uint8Array(gw * gh * 4);
  const spanX = Math.max(1, mapWidth - 1);
  const spanZ = Math.max(1, mapHeight - 1);

  for (let gz = 0; gz < gh; gz++) {
    const wz = ((gz + 0.5) / gh) * spanZ;
    for (let gx = 0; gx < gw; gx++) {
      const wx = ((gx + 0.5) / gw) * spanX;
      let depth = 1.0;
      let shore = 0.0;
      let exposure = 1.0;

      if (map) {
        const seabedY = map.getHeightAt(wx, wz);
        depth = computeNormalizedWaterDepth(seabedY);
        shore = computeShoreProximity(map, wx, wz);
        exposure = computeWaveExposure(depth, shore);
      }

      const idx = (gz * gw + gx) * 4;
      data[idx] = Math.round(depth * 255);
      data[idx + 1] = Math.round(shore * 255);
      data[idx + 2] = Math.round(exposure * 255);
      data[idx + 3] = 255;
    }
  }

  return { width: gw, height: gh, data };
}

/**
 * Evaluate the exact 3D Gerstner surface displacement (dx, dy, dz) at world (x, z, time),
 * mirroring the GPU vertex shader in WaterRenderer.ts.
 */
export function evaluateGerstnerDisplacement(
  x: number,
  z: number,
  time: number,
  exposure: number,
): { dx: number; dy: number; dz: number } {
  const ampScale = Math.max(0, Math.min(1, exposure));
  if (ampScale <= 1e-5) return { dx: 0, dy: 0, dz: 0 };

  let dx = 0;
  let dy = 0;
  let dz = 0;

  for (const w of ANNO_GERSTNER_WAVES) {
    const k = (Math.PI * 2) / w.wavelength;
    const phase = k * (w.dirX * x + w.dirZ * z) - w.speed * time;
    const a = w.amplitude * ampScale;
    const c = Math.cos(phase);
    const s = Math.sin(phase);
    dx += w.dirX * (w.steepness * a * c);
    dz += w.dirZ * (w.steepness * a * c);
    dy += a * s;
  }

  return { dx, dy, dz };
}
