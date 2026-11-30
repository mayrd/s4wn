/**
 * Unit tests for MatchStatsTracker — counters, peak tracking, timeline decimation, and serialization.
 */

import { MatchStatsTracker } from '../MatchStats';

describe('MatchStatsTracker', () => {
  it('tracks cumulative counters and peak population / military', () => {
    const tracker = new MatchStatsTracker();
    tracker.recordBuildingConstructed(3);
    tracker.recordBuildingLost(1);
    tracker.recordEnemyBuildingDestroyed(2);
    tracker.recordUnitTrained(10);
    tracker.recordUnitLost(2);
    tracker.recordEnemyUnitDefeated(6);
    tracker.recordVeinDiscovered(2);
    tracker.recordTilePurified(15);
    tracker.recordSpellCast(3);

    tracker.sampleTimeline(10, 18, 4, 120, 1000, 50);
    tracker.sampleTimeline(60, 26, 9, 250, 1000, 140);
    tracker.sampleTimeline(120, 20, 6, 300, 1000, 110);

    expect(tracker.buildingsConstructed).toBe(3);
    expect(tracker.buildingsLost).toBe(1);
    expect(tracker.enemyBuildingsDestroyed).toBe(2);
    expect(tracker.enemyUnitsDefeated).toBe(6);
    expect(tracker.peakPopulation).toBe(26);
    expect(tracker.peakMilitary).toBe(9);
    expect(tracker.territoryPercent).toBe(30);
    expect(tracker.timeline).toHaveLength(3);
  });

  it('caps timeline length at MAX_TIMELINE_POINTS while preserving first and latest timestamps', () => {
    const tracker = new MatchStatsTracker();
    for (let i = 0; i < 85; i++) {
      tracker.sampleTimeline(i * 10, 10 + i, 2 + Math.floor(i / 4), 50 + i * 2, 1000, 20 + i * 3);
    }

    expect(tracker.timeline.length).toBeLessThanOrEqual(MatchStatsTracker.MAX_TIMELINE_POINTS);
    expect(tracker.timeline[0].gameTime).toBe(0);
    expect(tracker.timeline[tracker.timeline.length - 1].gameTime).toBe(840);
  });

  it('round-trips cleanly through serialize() and deserialize()', () => {
    const src = new MatchStatsTracker();
    src.recordBuildingConstructed(5);
    src.recordEnemyUnitDefeated(12);
    src.recordSpellCast(2);
    src.sampleTimeline(45, 24, 7, 180, 1000, 88);

    const data = src.serialize();
    const dst = new MatchStatsTracker();
    dst.deserialize(data);

    expect(dst.serialize()).toEqual(data);
  });
});
