import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import {
  SCENARIO_PRESETS,
  applyScenarioGeography,
  parseCustomMapJson,
  applyCustomMapToGameMap,
} from '../ScenarioPresets';

describe('ScenarioPresets & Custom Map JSON Loader', () => {
  test('provides 5 curated scenarios and sculpts distinct biome geography', () => {
    expect(SCENARIO_PRESETS.length).toBe(5);
    const map = new GameMap(48, 48, 'demo');
    applyScenarioGeography(map, 'dark_invasion');
    let swamps = 0;
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        if (map.get(x, y)?.terrain === Terrain.Swamp) swamps++;
      }
    }
    expect(swamps).toBeGreaterThan(20);
  });

  test('parses and applies custom map JSON exported by Map Editor', () => {
    const tiles = Array.from({ length: 32 * 32 }, (_, i) => ({
      t: i % 5 === 0 ? Terrain.Forest : Terrain.Grass,
      e: i % 5 === 0 ? 2 : 1,
    }));
    const payload = parseCustomMapJson(JSON.stringify({ version: 2, width: 32, height: 32, theme: 'autumn', tiles }));
    const map = new GameMap(32, 32);
    applyCustomMapToGameMap(map, payload);
    expect(map.get(0, 0)?.terrain).toBe(Terrain.Forest);
    expect(map.get(1, 0)?.terrain).toBe(Terrain.Grass);
  });
});
