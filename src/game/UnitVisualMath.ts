/**
 * S4WN v2 — Pure Siege Engine & Special Unit Visual Helpers (Babylon-free)
 *
 * Maps each faction to its dedicated War Machine asset key and drives
 * deterministic wheel-rolling & catapult/ram/cannon attack animations.
 */

import { PlayableNation } from '../app/AssetManifest';

export type WarMachineAssetKey =
  | 'romans_catapult'
  | 'vikings_ram'
  | 'mayans_cannon'
  | 'trojans_ballista'
  | 'dark_engine';

export type SiegeAnimClip = 'idle' | 'walk' | 'work' | 'attack' | 'death';

export interface SiegeMotionPose {
  wheelSpinX: number;
  armPitchX: number;
  bodyBounceY: number;
}

export function resolveWarMachineAssetKey(nation: PlayableNation): WarMachineAssetKey {
  switch (nation) {
    case 'romans':
      return 'romans_catapult';
    case 'vikings':
      return 'vikings_ram';
    case 'mayans':
      return 'mayans_cannon';
    case 'trojans':
      return 'trojans_ballista';
    case 'dark':
      return 'dark_engine';
  }
}

/** Compute deterministic rolling-wheel and firing-arm pose for War Machines & Donkey Carts. */
export function computeSiegeMotion(
  clip: SiegeAnimClip,
  timeSec: number,
  unitId: number,
): SiegeMotionPose {
  if (clip === 'walk') {
    const wheelSpinX = (timeSec * 4.6 + unitId * 0.7) % (Math.PI * 2);
    const bodyBounceY = Math.abs(Math.sin(timeSec * 6.5 + unitId)) * 0.028;
    const armPitchX = Math.sin(timeSec * 3.2 + unitId) * 0.05;
    return { wheelSpinX, armPitchX, bodyBounceY };
  }
  if (clip === 'attack') {
    // Crisp catapult throw / ram thrust / cannon recoil cycle
    const phase = (timeSec * 1.65 + unitId * 0.37) % 1.0;
    const armPitchX =
      phase < 0.25
        ? -0.28 * (phase / 0.25) // wind up / pull back
        : phase < 0.42
          ? -0.28 + 1.08 * ((phase - 0.25) / 0.17) // snap forward launch!
          : 0.80 * (1.0 - (phase - 0.42) / 0.58); // smooth return to rest
    const bodyBounceY = phase >= 0.25 && phase < 0.48 ? 0.045 * Math.sin(((phase - 0.25) / 0.23) * Math.PI) : 0;
    return { wheelSpinX: 0, armPitchX, bodyBounceY };
  }
  return {
    wheelSpinX: 0,
    armPitchX: Math.sin(timeSec * 1.4 + unitId) * 0.025,
    bodyBounceY: 0,
  };
}
