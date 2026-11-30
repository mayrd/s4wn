/**
 * Unit tests for Skirmish Victory Conditions & Deterministic Map Seeds
 */

import { describe, it, expect } from '@jest/globals';
import { createRomanSkirmish, checkMatchOutcome, PLAYER_ID } from '../SkirmishSetup';
import {
  applySeededMapVariation,
  createSeededRng,
  ECONOMIC_GOLD_TARGET,
  evaluateVictoryCondition,
  getVictoryTitle,
  MONUMENT_COUNT_TARGET,
} from '../VictoryConditions';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain } from '../types';
import { Map as GameMap } from '../Map';

describe('VictoryConditions & Deterministic Map Seeds', () => {
  it('evaluates Economic Victory at 100 Gold', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    loop.economy.resources[ResourceType.Gold] = ECONOMIC_GOLD_TARGET - 1;
    const before = evaluateVictoryCondition('economic', loop, 'en');
    expect(before.outcome).toBe('playing');
    expect(before.snapshot.progress).toBe(`${ECONOMIC_GOLD_TARGET - 1}/${ECONOMIC_GOLD_TARGET}`);
    expect(before.snapshot.achieved).toBe(false);

    loop.economy.resources[ResourceType.Gold] = ECONOMIC_GOLD_TARGET;
    const after = evaluateVictoryCondition('economic', loop, 'en');
    expect(after.outcome).toBe('victory');
    expect(after.snapshot.achieved).toBe(true);
    expect(checkMatchOutcome(loop, 'economic')).toBe('victory');
  });

  it('evaluates Monument Victory at 5 placed player decorations', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    loop.economy.resources[ResourceType.Stone] = 100;
    loop.economy.resources[ResourceType.Gold] = 50;

    // Find 5 valid passable player-owned tiles near player Castle
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    const spots: Array<{ x: number; y: number }> = [];
    for (let dy = -6; dy <= 6 && spots.length < MONUMENT_COUNT_TARGET; dy++) {
      for (let dx = -6; dx <= 6 && spots.length < MONUMENT_COUNT_TARGET; dx++) {
        if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) continue;
        const tx = Math.floor(castle.x) + dx;
        const ty = Math.floor(castle.y) + dy;
        const tile = loop.map.get(tx, ty);
        if (tile && tile.territory === PLAYER_ID && loop.map.isPassable(tx, ty)) {
          const res = loop.decorations.placeDecoration('small', 'romans', tx, ty, PLAYER_ID, loop.economy, loop.map);
          if (res.ok) spots.push({ x: tx, y: ty });
        }
      }
    }
    expect(spots.length).toBe(MONUMENT_COUNT_TARGET);

    const won = evaluateVictoryCondition('monument', loop, 'en');
    expect(won.outcome).toBe('victory');
    expect(won.snapshot.progress).toBe(`${MONUMENT_COUNT_TARGET}/${MONUMENT_COUNT_TARGET}`);
  });

  it('evaluates Diplomatic Victory when Allied stance is forged', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    loop.diplomacy.stance = 'peace';
    loop.diplomacy.relation = 70;
    const before = evaluateVictoryCondition('diplomatic', loop, 'en');
    expect(before.outcome).toBe('playing');
    expect(before.snapshot.progress).toBe('70/80');

    loop.diplomacy.stance = 'allied';
    loop.diplomacy.relation = 85;
    const after = evaluateVictoryCondition('diplomatic', loop, 'en');
    expect(after.outcome).toBe('victory');
    expect(after.snapshot.progress).toBe('✓');
  });

  it('returns defeat when player Castle is destroyed under any victory mode', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    for (const b of loop.economy.buildings) {
      if (b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle) b.hp = 0;
    }
    expect(evaluateVictoryCondition('economic', loop).outcome).toBe('defeat');
    expect(evaluateVictoryCondition('monument', loop).outcome).toBe('defeat');
    expect(evaluateVictoryCondition('diplomatic', loop).outcome).toBe('defeat');
    expect(evaluateVictoryCondition('domination', loop).outcome).toBe('defeat');
  });

  it('applies deterministic seeded map variations while protecting spawn clearings', () => {
    const makeFlatMap = () => {
      const m = new GameMap(64, 64);
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          m.setTerrain(x, y, Terrain.Grass);
          m.setElevation(x, y, 2);
        }
      }
      return m;
    };

    const m1 = makeFlatMap();
    const m2 = makeFlatMap();
    const m3 = makeFlatMap();
    applySeededMapVariation(m1, 424242);
    applySeededMapVariation(m2, 424242);
    applySeededMapVariation(m3, 987654);

    let same12 = 0;
    let diff13 = 0;
    let nonGrass1 = 0;
    const p1X = Math.floor(64 * 0.25);
    const p1Y = Math.floor(64 * 0.25);
    const p2X = Math.floor(64 * 0.75);
    const p2Y = Math.floor(64 * 0.75);

    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const t1 = m1.get(x, y)!.terrain;
        const t2 = m2.get(x, y)!.terrain;
        const t3 = m3.get(x, y)!.terrain;
        if (t1 === t2) same12++;
        if (t1 !== t3) diff13++;
        if (t1 !== Terrain.Grass) nonGrass1++;
        // Spawn clearings (radius < 11) must stay Grass
        if (Math.hypot(x - p1X, y - p1Y) < 11 || Math.hypot(x - p2X, y - p2Y) < 11) {
          expect(t1).toBe(Terrain.Grass);
        }
      }
    }

    expect(same12).toBe(64 * 64);
    expect(nonGrass1).toBeGreaterThan(20);
    expect(diff13).toBeGreaterThan(10);
  });

  it('produces reproducible RNG sequences and localized titles across EN/DE/FR/ES', () => {
    const r1 = createSeededRng(12345);
    const r2 = createSeededRng(12345);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);

    expect(getVictoryTitle('economic', 'en')).toContain('100 Gold');
    expect(getVictoryTitle('economic', 'de')).toContain('Wirtschaftssieg');
    expect(getVictoryTitle('monument', 'fr')).toContain('Monumentale');
    expect(getVictoryTitle('diplomatic', 'es')).toContain('Diplomática');
  });
});
