/**
 * S4WN v2 — Dynamic Weather Override Control (Babylon-free)
 *
 * Allows players to keep theme-driven weather ('auto') or explicitly select
 * Clear, Rain, or Snow weather effects from PauseModal.
 */

import { ThemeId } from './VisualThemes';

export type WeatherOverride = 'auto' | 'clear' | 'rain' | 'snow';

const WEATHER_ORDER: readonly WeatherOverride[] = ['auto', 'clear', 'rain', 'snow'];

/** Cycle to the next weather override option. */
export function nextWeatherOverride(current: WeatherOverride): WeatherOverride {
  const idx = WEATHER_ORDER.indexOf(current);
  return WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
}

/** Resolve the effective particle weather mode for a given override & theme. */
export function resolveWeatherEffect(
  override: WeatherOverride,
  theme: ThemeId,
): 'none' | 'rain' | 'snow' {
  if (override === 'clear') return 'none';
  if (override === 'rain') return 'rain';
  if (override === 'snow') return 'snow';
  if (theme === 'winter') return 'snow';
  if (theme === 'dark') return 'rain';
  return 'none';
}
