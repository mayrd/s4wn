/**
 * Unit tests for Settlers IV Faction Decorations (Zierobjekte)
 * and Combat Strength (Kampfkraft) integration.
 */

import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import {
  DecorationManager,
  getDecorationsForNation,
} from '../Decorations';
import { PlayableNation } from '../../app/AssetManifest';
import { Terrain } from '../types';
import { ResourceType } from '../../economy/types';

function makeOwnedGrassMap(size = 20): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y)!;
      tile.terrain = Terrain.Grass;
      tile.territory = x < 14 ? 1 : 0;
    }
  }
  return map;
}

describe('Faction Decorations (Zierobjekte)', () => {
  it('provides 3 localized monuments per playable nation with ascending combat bonuses', () => {
    const nations: PlayableNation[] = ['romans', 'vikings', 'mayans', 'trojans'];
    for (const nation of nations) {
      const specs = getDecorationsForNation(nation);
      expect(specs).toHaveLength(3);
      expect(specs.map((s) => s.combatBonus)).toEqual([1, 2, 3]);
      for (const spec of specs) {
        expect(spec.names.en.length).toBeGreaterThan(0);
        expect(spec.names.de.length).toBeGreaterThan(0);
        expect(spec.names.fr.length).toBeGreaterThan(0);
        expect(spec.names.es.length).toBeGreaterThan(0);
      }
    }
  });

  it('validates territory, resources, deducts costs, boosts Economy.combatStrength, and serializes cleanly', () => {
    const map = makeOwnedGrassMap(20);
    const eco = new Economy();
    eco.storageCapacity = 200;
    eco.addResource(ResourceType.Planks, 10);
    eco.addResource(ResourceType.Stone, 10);
    eco.addResource(ResourceType.Gold, 5);

    const mgr = new DecorationManager();

    // Outside territory rejected
    expect(mgr.placeDecoration('small', 'romans', 16, 10, 1, eco, map).ok).toBe(false);

    // Inside territory succeeds
    const res1 = mgr.placeDecoration('medium', 'vikings', 6, 6, 1, eco, map);
    expect(res1.ok).toBe(true);
    expect(res1.decoration?.combatBonus).toBe(2);
    expect(eco.getResource(ResourceType.Gold)).toBe(3);

    // Overlapping placement rejected
    expect(mgr.placeDecoration('small', 'vikings', 6, 6, 1, eco, map).ok).toBe(false);

    // Economy tick reflects decorationCombatBonus in combatStrength
    eco.tick(1.0);
    expect(eco.combatStrength).toBeGreaterThanOrEqual(2);

    // Round-trip serialization
    const restored = new DecorationManager();
    restored.deserialize(mgr.serialize());
    expect(restored.getDecorations()).toHaveLength(1);
    expect(restored.getTotalCombatBonus(1)).toBe(2);
  });
});
