/**
 * Unit tests for Tactical Minimap Vein Markers
 */

import { describe, it, expect } from '@jest/globals';
import { ResourceType } from '../../economy/types';
import { MineralVein } from '../GeologistSystem';
import { buildMinimapVeinMarkers, getVeinMarkerColor } from '../MinimapLayers';

describe('MinimapLayers', () => {
  it('maps each mineral resource to a distinct high-contrast marker color', () => {
    expect(getVeinMarkerColor(ResourceType.Gold)).toBe('#ffd54f');
    expect(getVeinMarkerColor(ResourceType.IronOre)).toBe('#90caf9');
    expect(getVeinMarkerColor(ResourceType.Coal)).toBe('#b0bec5');
    expect(getVeinMarkerColor(ResourceType.Sulfur)).toBe('#fff176');
  });

  it('filters out undiscovered and depleted mineral veins', () => {
    const veins: MineralVein[] = [
      { x: 10, y: 12, resource: ResourceType.Gold, richness: 3, remaining: 40, maxAmount: 60, discovered: true },
      { x: 14, y: 15, resource: ResourceType.IronOre, richness: 2, remaining: 0, maxAmount: 40, discovered: true },
      { x: 18, y: 20, resource: ResourceType.Coal, richness: 1, remaining: 20, maxAmount: 20, discovered: false },
      { x: 22, y: 24, resource: ResourceType.Sulfur, richness: 2, remaining: 15, maxAmount: 40, discovered: true },
    ];

    const markers = buildMinimapVeinMarkers(veins);
    expect(markers).toHaveLength(2);
    expect(markers[0]).toEqual({
      x: 10,
      y: 12,
      resource: ResourceType.Gold,
      color: '#ffd54f',
      richness: 3,
    });
    expect(markers[1]).toEqual({
      x: 22,
      y: 24,
      resource: ResourceType.Sulfur,
      color: '#fff176',
      richness: 2,
    });
  });
});
