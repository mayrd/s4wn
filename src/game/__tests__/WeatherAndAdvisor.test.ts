/**
 * Unit tests for WeatherControl, SettlementAdvisor & Thief Gold-stealing fix
 */

import { describe, it, expect } from '@jest/globals';
import { nextWeatherOverride, resolveWeatherEffect } from '../WeatherControl';
import { evaluateSettlementAdvisor } from '../SettlementAdvisor';
import { createRomanSkirmish, ENEMY_ID, PLAYER_ID } from '../SkirmishSetup';
import { ResourceType } from '../../economy/types';
import { UnitKind, UnitState } from '../types';

describe('WeatherControl, SettlementAdvisor & Thief Espionage', () => {
  it('cycles weather overrides and resolves theme defaults accurately', () => {
    expect(nextWeatherOverride('auto')).toBe('clear');
    expect(nextWeatherOverride('clear')).toBe('rain');
    expect(nextWeatherOverride('rain')).toBe('snow');
    expect(nextWeatherOverride('snow')).toBe('auto');

    expect(resolveWeatherEffect('auto', 'spring')).toBe('none');
    expect(resolveWeatherEffect('auto', 'winter')).toBe('snow');
    expect(resolveWeatherEffect('auto', 'dark')).toBe('rain');
    expect(resolveWeatherEffect('clear', 'winter')).toBe('none');
    expect(resolveWeatherEffect('rain', 'spring')).toBe('rain');
    expect(resolveWeatherEffect('snow', 'spring')).toBe('snow');
  });

  it('prioritizes settlement bottlenecks in strict severity order', () => {
    expect(
      evaluateSettlementAdvisor({
        freeSettlers: 0,
        population: 28,
        housingCap: 28,
        tools: 0,
        weapons: 0,
        stalledCount: 3,
        hasBarracks: true,
      }),
    ).toEqual({ id: 'no_carriers', severity: 'danger' });

    expect(
      evaluateSettlementAdvisor({
        freeSettlers: 4,
        population: 28,
        housingCap: 28,
        tools: 0,
        weapons: 0,
        stalledCount: 2,
        hasBarracks: true,
      }),
    ).toEqual({ id: 'housing_full', severity: 'warn' });

    expect(
      evaluateSettlementAdvisor({
        freeSettlers: 4,
        population: 20,
        housingCap: 28,
        tools: 0,
        weapons: 5,
        stalledCount: 1,
        hasBarracks: true,
      }),
    ).toEqual({ id: 'no_tools', severity: 'warn' });

    expect(
      evaluateSettlementAdvisor({
        freeSettlers: 4,
        population: 20,
        housingCap: 28,
        tools: 3,
        weapons: 5,
        stalledCount: 2,
        hasBarracks: true,
      }),
    ).toEqual({ id: 'stalled_buildings', severity: 'warn' });

    expect(
      evaluateSettlementAdvisor({
        freeSettlers: 4,
        population: 20,
        housingCap: 28,
        tools: 3,
        weapons: 0,
        stalledCount: 0,
        hasBarracks: true,
      }),
    ).toEqual({ id: 'no_weapons', severity: 'warn' });

    expect(
      evaluateSettlementAdvisor({
        freeSettlers: 6,
        population: 20,
        housingCap: 28,
        tools: 3,
        weapons: 5,
        stalledCount: 0,
        hasBarracks: true,
      }),
    ).toEqual({ id: 'healthy', severity: 'ok' });
  });

  it('Thief near an enemy building steals real Gold (ResourceType.Gold) instead of Fish and emits a theft event', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    const enemyCastle = loop.economy.buildings.find((b) => b.ownerId === ENEMY_ID)!;

    const thief = loop.unitManager.spawnUnit(UnitKind.Thief, enemyCastle.x + 2, enemyCastle.y);
    thief.ownerId = PLAYER_ID;
    thief.state = UnitState.Idle;
    thief.expandTimer = 59;

    const goldBefore = loop.economy.getResource(ResourceType.Gold);
    const fishBefore = loop.economy.getResource(ResourceType.Fish);

    // Advance 1 simulation tick (0.1s)
    loop.update(0.1);

    expect(loop.economy.getResource(ResourceType.Gold)).toBe(goldBefore + 1);
    expect(loop.economy.getResource(ResourceType.Fish)).toBe(fishBefore);
    const events = loop.drainCombatVisualEvents();
    expect(events.some((e) => e.type === 'theft')).toBe(true);
  });
});
