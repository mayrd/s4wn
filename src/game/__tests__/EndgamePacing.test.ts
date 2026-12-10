import { createRomanSkirmish, PLAYER_ID } from '../SkirmishSetup';
import { traceRoadLine } from '../RoadNetwork';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain } from '../types';

describe('Economy Depth, Road Paving & Pacing', () => {
  test('finite mountain ore veins track remaining reserves, extract ore, and drop to 0.25x on depletion', () => {
    const loop = createRomanSkirmish();
    const veins = loop.geologist.getAllVeins();
    expect(veins.length).toBeGreaterThan(0);

    const targetVein = veins[0];
    expect(targetVein.maxAmount).toBe(targetVein.richness * 20);
    expect(targetVein.remaining).toBe(targetVein.maxAmount);

    loop.geologist.surveyAround(targetVein.x, targetVein.y, 4);
    expect(targetVein.discovered).toBe(true);

    const mineKind =
      targetVein.resource === ResourceType.Coal
        ? BuildingType.CoalMine
        : targetVein.resource === ResourceType.IronOre
          ? BuildingType.IronOreMine
          : targetVein.resource === ResourceType.Gold
            ? BuildingType.GoldMine
            : BuildingType.SulfurMine;

    expect(loop.geologist.getMineBonusMultiplier(mineKind, targetVein.x, targetVein.y)).toBe(1.5);

    const res = loop.geologist.extractFromMine(mineKind, targetVein.x, targetVein.y, targetVein.maxAmount);
    expect(res.extracted).toBe(targetVein.maxAmount);
    expect(res.depletedNow).toBe(true);
    expect(targetVein.remaining).toBe(0);
    expect(loop.geologist.getMineBonusMultiplier(mineKind, targetVein.x, targetVein.y)).toBe(0.25);
  });

  test('traceRoadLine & buildStoneRoadLine pave continuous cobblestone paths inside owned territory', () => {
    const line = traceRoadLine(10, 10, 15, 13);
    expect(line[0]).toEqual({ x: 10, y: 10 });
    expect(line[line.length - 1]).toEqual({ x: 15, y: 13 });
    expect(line.length).toBe(6);

    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    for (let x = castle.x - 4; x <= castle.x + 4; x++) {
      const t = loop.map.get(x, castle.y + 3)!;
      t.terrain = Terrain.Grass;
      t.territory = PLAYER_ID;
    }
    const paved = loop.roadNetwork.buildStoneRoadLine(
      castle.x - 3,
      castle.y + 3,
      castle.x + 3,
      castle.y + 3,
      loop.map,
      PLAYER_ID,
    );
    expect(paved).toBe(7);
    expect(loop.roadNetwork.getSpeedMultiplier(castle.x, castle.y + 3)).toBe(1.25);
  });

  test('headless multi-tick pacing runs cleanly across Easy and Hard difficulties without stalling', () => {
    const easy = createRomanSkirmish({ width: 80, height: 80, difficulty: 'easy' });
    const hard = createRomanSkirmish({ width: 80, height: 80, difficulty: 'hard' });

    for (let i = 0; i < 60; i++) {
      easy.update(0.1);
      hard.update(0.1);
    }

    expect(easy.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.enemyAI.getTuning().maxGarrison).toBeGreaterThan(easy.enemyAI.getTuning().maxGarrison);
  });
});
