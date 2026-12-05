import { stepGameSpeed } from '../GameSpeedControl';
import { pickNextStalledBuilding } from '../OverviewFilter';
import { BuildingHealthStatus } from '../BuildCapabilities';

describe('GameSpeedControl', () => {
  test('steps cleanly across 1 -> 2 -> 4 and clamps at bounds', () => {
    expect(stepGameSpeed(1, 1)).toBe(2);
    expect(stepGameSpeed(2, 1)).toBe(4);
    expect(stepGameSpeed(4, 1)).toBe(4);

    expect(stepGameSpeed(4, -1)).toBe(2);
    expect(stepGameSpeed(2, -1)).toBe(1);
    expect(stepGameSpeed(1, -1)).toBe(1);

    // Non-standard intermediate speeds snap cleanly
    expect(stepGameSpeed(0.5, 1)).toBe(2);
    expect(stepGameSpeed(3, 1)).toBe(4);
    expect(stepGameSpeed(3, -1)).toBe(1);
  });
});

describe('pickNextStalledBuilding', () => {
  test('cycles only stalled buildings in ascending index order and wraps cleanly', () => {
    const entries: Array<{ index: number; status: BuildingHealthStatus }> = [
      { index: 1, status: 'working' },
      { index: 5, status: 'no_inputs' },
      { index: 3, status: 'paused' },
      { index: 2, status: 'no_worker' },
      { index: 8, status: 'full' },
    ];

    expect(pickNextStalledBuilding(entries, null)?.index).toBe(2);
    expect(pickNextStalledBuilding(entries, 2)?.index).toBe(5);
    expect(pickNextStalledBuilding(entries, 5)?.index).toBe(8);
    expect(pickNextStalledBuilding(entries, 8)?.index).toBe(2); // wrap around

    expect(pickNextStalledBuilding([{ index: 1, status: 'working' }], null)).toBeNull();
  });
});
