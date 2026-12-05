/**
 * S4WN v2 — Pure Game Speed Stepper (Babylon-free)
 *
 * Steps simulation speed cleanly across 1x <-> 2x <-> 4x for + / - hotkeys.
 */

export const GAME_SPEED_STEPS = [1, 2, 4] as const;

export function stepGameSpeed(current: number, direction: 1 | -1): number {
  let idx = 0;
  for (let i = 0; i < GAME_SPEED_STEPS.length; i++) {
    if (GAME_SPEED_STEPS[i] <= current) idx = i;
  }
  const nextIdx = Math.max(0, Math.min(GAME_SPEED_STEPS.length - 1, idx + direction));
  return GAME_SPEED_STEPS[nextIdx];
}
