import { createRomanSkirmish, PLAYER_ID } from '../SkirmishSetup';
import { GameLoop } from '../GameLoop';
import { FOOTPATH_WEAR_THRESHOLD, PACKED_ROAD_WEAR_THRESHOLD } from '../RoadNetwork';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain, UnitKind } from '../types';

describe('Economy Depth, Auto-Roads & Pacing', () => {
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

  test('moving settlers carve automatic footpaths and main roads along repeated routes in GameLoop', () => {
    const loop = createRomanSkirmish();
    loop.state.showFullMap = true;
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    const trailY = castle.y + 5;
    for (let x = castle.x - 5; x <= castle.x + 5; x++) {
      const t = loop.map.get(x, trailY)!;
      t.terrain = Terrain.Grass;
      t.territory = PLAYER_ID;
    }

    // March settlers back and forth across (castle.x - 2 .. castle.x + 2, trailY)
    const walkers = [];
    for (let i = 0; i < 6; i++) {
      const u = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x - 2, trailY);
      u.ownerId = PLAYER_ID;
      u.carrying = { resource: ResourceType.Wood, amount: 1 };
      walkers.push(u);
    }

    let headingRight = true;
    for (let cycle = 0; cycle < 8; cycle++) {
      const targetX = headingRight ? castle.x + 2 : castle.x - 2;
      for (const u of walkers) {
        loop.unitManager.moveUnitTo(u.id, targetX, trailY, loop.map);
      }
      headingRight = !headingRight;
      for (let t = 0; t < 45; t++) {
        loop.update(GameLoop.BASE_TICK_INTERVAL);
      }
    }

    const sampleWear = loop.roadNetwork.getWear(castle.x, trailY);
    expect(sampleWear).toBeGreaterThanOrEqual(FOOTPATH_WEAR_THRESHOLD);
    expect(loop.roadNetwork.getSpeedMultiplier(castle.x, trailY)).toBeGreaterThanOrEqual(1.1);
    expect(loop.roadNetwork.getAllWornRoads().length).toBeGreaterThanOrEqual(3);

    // Heavy persistent wear reaches PACKED_ROAD_WEAR_THRESHOLD (+25%)
    for (let k = 0; k < 25; k++) {
      loop.roadNetwork.recordFootstep(castle.x + 1, trailY, 0.045, loop.map);
    }
    expect(loop.roadNetwork.getWear(castle.x + 1, trailY)).toBeGreaterThanOrEqual(
      PACKED_ROAD_WEAR_THRESHOLD,
    );
    expect(loop.roadNetwork.getSpeedMultiplier(castle.x + 1, trailY)).toBe(1.25);
  });

  test('headless multi-tick pacing runs cleanly across Easy and Hard difficulties without stalling', () => {
    const easy = createRomanSkirmish({ width: 80, height: 80, difficulty: 'easy' });
    const hard = createRomanSkirmish({ width: 80, height: 80, difficulty: 'hard' });

    for (let i = 0; i < 60; i++) {
      easy.update(GameLoop.BASE_TICK_INTERVAL);
      hard.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(easy.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.enemyAI.getTuning().maxGarrison).toBeGreaterThan(easy.enemyAI.getTuning().maxGarrison);
  });
});
