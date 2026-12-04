/**
 * S4WN v2 — Tactical Minimap Vein Marker Helpers (Babylon-free)
 *
 * Maps active Geologist-discovered mineral veins into color-coded minimap
 * markers while excluding undiscovered or depleted veins.
 */

import { ResourceType } from '../economy/types';
import { MineralVein } from './GeologistSystem';

export interface MinimapVeinMarker {
  x: number;
  y: number;
  resource: ResourceType;
  color: string;
  richness: number;
}

/** Return high-contrast minimap marker color for a mineral resource. */
export function getVeinMarkerColor(resource: ResourceType): string {
  switch (resource) {
    case ResourceType.Gold:
      return '#ffd54f';
    case ResourceType.IronOre:
      return '#90caf9';
    case ResourceType.Coal:
      return '#b0bec5';
    case ResourceType.Sulfur:
      return '#fff176';
    default:
      return '#ffe082';
  }
}

/**
 * Convert discovered, non-depleted mountain mineral veins into minimap markers.
 */
export function buildMinimapVeinMarkers(veins: readonly MineralVein[]): MinimapVeinMarker[] {
  const markers: MinimapVeinMarker[] = [];
  for (const v of veins) {
    if (!v.discovered || v.remaining <= 0) continue;
    markers.push({
      x: v.x,
      y: v.y,
      resource: v.resource,
      color: getVeinMarkerColor(v.resource),
      richness: v.richness,
    });
  }
  return markers;
}
