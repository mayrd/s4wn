import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { WildlifeSim } from '../WildlifeSim';

describe('WildlifeSim', () => {
  function makeScenicMap(): GameMap {
    const map = new GameMap(32, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const t = map.get(x, y)!;
        if (x < 10) t.terrain = Terrain.Water;
        else if (x < 20) t.terrain = Terrain.Forest;
        else t.terrain = Terrain.Grass;
      }
    }
    return map;
  }

  it('populates birds, butterflies, fireflies, and lake fish deterministically', () => {
    const sim = new WildlifeSim(makeScenicMap());
    expect(sim.birds.length).toBeGreaterThan(0);
    expect(sim.butterflies.length).toBeGreaterThan(0);
    expect(sim.fireflies.length).toBeGreaterThan(0);
    expect(sim.fish.length).toBeGreaterThan(0);
  });

  it('animates bird orbits, butterfly flapping, and firefly glow', () => {
    const sim = new WildlifeSim(makeScenicMap());
    const b0x = sim.birds[0].x;
    const bf0Phase = sim.butterflies[0].wingPhase;

    sim.update(0.05);
    sim.update(0.05);

    expect(sim.birds[0].x).not.toBeCloseTo(b0x, 4);
    expect(sim.butterflies[0].wingPhase).toBeGreaterThan(bf0Phase);
    expect(sim.fireflies[0].glow).toBeGreaterThanOrEqual(0.35);
    expect(sim.fireflies[0].glow).toBeLessThanOrEqual(1.0);
  });

  it('triggers parabolic fish leaps and water splash events over time', () => {
    const sim = new WildlifeSim(makeScenicMap());
    let sawActive = false;
    let sawSplash = false;

    for (let i = 0; i < 220; i++) {
      sim.update(0.05);
      for (const f of sim.fish) {
        if (f.active && f.y > -0.25) sawActive = true;
        if (f.justSplashed) sawSplash = true;
      }
    }

    expect(sawActive).toBe(true);
    expect(sawSplash).toBe(true);
  });
});
