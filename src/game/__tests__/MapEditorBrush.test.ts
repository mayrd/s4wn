import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { applyMapBrush, EDITOR_TOOLS } from '../MapEditorBrush';

describe('MapEditorBrush', () => {
  it('paints circular biome patches cleanly within map bounds', () => {
    const map = new GameMap(32, 32, 'demo');
    const changed = applyMapBrush(map, 16, 16, 'forest', 2);
    expect(changed).toBeGreaterThan(8);
    expect(map.get(16, 16)?.terrain).toBe(Terrain.Forest);
    expect(map.get(16, 16)?.elevation).toBeGreaterThanOrEqual(1);
    expect(EDITOR_TOOLS).toHaveLength(8);
  });

  it('sculpts elevation up and down and converts elevation 0 to Water', () => {
    const map = new GameMap(24, 24, 'demo');
    map.get(12, 12)!.terrain = Terrain.Grass;
    map.get(12, 12)!.elevation = 1;

    applyMapBrush(map, 12, 12, 'raise', 1);
    expect(map.get(12, 12)?.elevation).toBe(2);

    applyMapBrush(map, 12, 12, 'lower', 1);
    applyMapBrush(map, 12, 12, 'lower', 1);
    expect(map.get(12, 12)?.elevation).toBe(0);
    expect(map.get(12, 12)?.terrain).toBe(Terrain.Water);
  });
});
