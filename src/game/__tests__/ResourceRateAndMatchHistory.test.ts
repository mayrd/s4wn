import { ResourceRateTracker } from '../ResourceRateTracker';
import { ResourceType } from '../../economy/types';
import {
  clearMatchHistory,
  loadMatchHistory,
  MAX_MATCH_HISTORY,
  recordMatchHistory,
  summarizeMatchHistory,
} from '../MatchHistory';

describe('ResourceRateTracker', () => {
  test('computes positive & negative per-minute rates, prunes old samples, and resets cleanly', () => {
    const tracker = new ResourceRateTracker();
    tracker.recordSample(0, { [ResourceType.Wood]: 10, [ResourceType.Planks]: 20 });
    expect(tracker.getRatePerMinute(ResourceType.Wood)).toBe(0); // only 1 sample

    // Ignored because < 5s elapsed
    tracker.recordSample(2, { [ResourceType.Wood]: 50, [ResourceType.Planks]: 0 });
    expect(tracker.getRatePerMinute(ResourceType.Wood)).toBe(0);

    // 30s elapsed: Wood +6 (+12/m), Planks -3 (-6/m)
    tracker.recordSample(30, { [ResourceType.Wood]: 16, [ResourceType.Planks]: 17 });
    const rates = tracker.getAllRates([ResourceType.Wood, ResourceType.Planks]);
    expect(rates[ResourceType.Wood]).toBe(12);
    expect(rates[ResourceType.Planks]).toBe(-6);

    // Reset clears history
    tracker.reset();
    expect(tracker.getRatePerMinute(ResourceType.Wood)).toBe(0);
  });
});

describe('MatchHistory persistence', () => {
  test('records matches, caps at MAX_MATCH_HISTORY, summarizes win rate, and clears', () => {
    const store = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    });

    try {
      expect(loadMatchHistory()).toEqual([]);

      for (let i = 0; i < MAX_MATCH_HISTORY + 3; i++) {
        recordMatchHistory({
          outcome: i % 3 === 0 ? 'defeat' : 'victory',
          nation: 'romans',
          victoryMode: 'domination',
          campaignMissionId: null,
          durationSec: 120 + i * 10,
          peakPopulation: 35,
          enemyUnitsDefeated: 12,
        });
      }

      const loaded = loadMatchHistory();
      expect(loaded.length).toBe(MAX_MATCH_HISTORY);

      const summary = summarizeMatchHistory(loaded);
      expect(summary.total).toBe(MAX_MATCH_HISTORY);
      expect(summary.wins + summary.losses).toBe(MAX_MATCH_HISTORY);
      expect(summary.winRate).toBe(Math.round((summary.wins / MAX_MATCH_HISTORY) * 100));

      clearMatchHistory();
      expect(loadMatchHistory()).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });
});
