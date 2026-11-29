import { ReplayLog } from '../ReplayLog';

describe('ReplayLog', () => {
  test('records commands, round-trips JSON, and pops commands deterministically by tick', () => {
    const log = new ReplayLog('romans', 80, 'spring');
    log.record(10, 'place_building', { kind: 12, x: 20, y: 22 });
    log.record(25, 'build_road', { x: 21, y: 22 });
    log.record(25, 'geologist_survey', { x: 30, y: 15 });

    const json = log.toJson();
    const restored = ReplayLog.fromJson(json);

    expect(restored.meta.nation).toBe('romans');
    expect(restored.meta.mapSize).toBe(80);
    expect(restored.getCommands().length).toBe(3);

    expect(restored.popCommandsForTick(5)).toHaveLength(0);
    expect(restored.popCommandsForTick(10)).toEqual([
      { tick: 10, type: 'place_building', payload: { kind: 12, x: 20, y: 22 } },
    ]);
    expect(restored.popCommandsForTick(24)).toHaveLength(0);
    expect(restored.popCommandsForTick(25)).toHaveLength(2);
    expect(restored.popCommandsForTick(100)).toHaveLength(0);
  });
});
