import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { WildlifeSim } from '../WildlifeSim';

describe('WildlifeSim (Grazing Deer, Sheep & Ambient Fauna)', () => {
  function makeMixedMap(size = 32): GameMap {
    const map = new GameMap(size, size);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const tile = map.get(x, z);
        if (!tile) continue;
        if (x < 8) {
          tile.terrain = Terrain.Water;
          tile.elevation = -0.5;
        } else if (x < 16) {
          tile.terrain = Terrain.Forest;
          tile.elevation = 0.6;
        } else if (x < 26) {
          tile.terrain = Terrain.Grass;
          tile.elevation = 0.4;
        } else {
          tile.terrain = Terrain.Mountain;
          tile.elevation = 2.4;
        }
      }
    }
    return map;
  }

  it('deterministically spawns woodland deer and meadow sheep alongside ambient fauna', () => {
    const map = makeMixedMap();
    const simA = new WildlifeSim(map);
    const simB = new WildlifeSim(map);

    const deer = simA.grazers.filter((g) => g.species === 'deer');
    const sheep = simA.grazers.filter((g) => g.species === 'sheep');

    expect(deer.length).toBeGreaterThanOrEqual(4);
    expect(sheep.length).toBeGreaterThanOrEqual(4);
    expect(deer.some((d) => d.hasAntlers)).toBe(true);
    expect(sheep.every((s) => !s.hasAntlers)).toBe(true);

    // Deterministic spawn coordinates
    expect(simA.grazers.map((g) => [g.species, g.x, g.z])).toEqual(
      simB.grazers.map((g) => [g.species, g.x, g.z]),
    );
  });

  it('transitions grazers between grazing and walking while keeping them off water and mountains', () => {
    const map = makeMixedMap();
    const sim = new WildlifeSim(map);
    const initialPositions = sim.grazers.map((g) => [g.x, g.z]);

    let sawGrazePitch = false;
    let sawWalkState = false;

    for (let step = 0; step < 180; step++) {
      sim.update(0.1);
      for (const g of sim.grazers) {
        if (g.state === 'graze' && g.headPitch > 0.25) sawGrazePitch = true;
        if (g.state === 'walk') sawWalkState = true;
        const tile = map.get(Math.round(g.x), Math.round(g.z));
        expect(tile).toBeDefined();
        expect([Terrain.Grass, Terrain.Forest]).toContain(tile!.terrain);
      }
    }

    const movedAny = sim.grazers.some((g, i) =>
      Math.hypot(g.x - initialPositions[i][0], g.z - initialPositions[i][1]) > 0.25,
    );
    expect(sawGrazePitch).toBe(true);
    expect(sawWalkState).toBe(true);
    expect(movedAny).toBe(true);
  });
});
