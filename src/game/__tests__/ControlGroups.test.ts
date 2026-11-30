import { ControlGroupManager } from '../ControlGroups';

describe('ControlGroupManager (RTS Ctrl+1..9 / 1..9)', () => {
  test('assigns, recalls, and deduplicates unit IDs in slots 1..9', () => {
    const cg = new ControlGroupManager();
    const alive = new Set([1, 2, 3, 4]);

    cg.assign(1, [1, 2, 2, 3]);
    const r = cg.recall(1, alive, 1000);
    expect(r.unitIds).toEqual([1, 2, 3]);
    expect(r.shouldFocus).toBe(false);

    // Invalid slots ignored safely
    cg.assign(0, [1]);
    cg.assign(10, [1]);
    expect(cg.recall(0, alive, 1000).unitIds).toEqual([]);
    expect(cg.getSummary(alive)).toEqual([{ slot: 1, count: 3 }]);
  });

  test('prunes dead units on recall and removes emptied groups', () => {
    const cg = new ControlGroupManager();
    cg.assign(2, [10, 11, 12]);

    const r1 = cg.recall(2, new Set([10, 12]), 1000);
    expect(r1.unitIds).toEqual([10, 12]);
    expect(cg.getSummary(new Set([10, 12]))).toEqual([{ slot: 2, count: 2 }]);

    // All units dead -> group cleared
    const r2 = cg.recall(2, new Set(), 1200);
    expect(r2.unitIds).toEqual([]);
    expect(r2.shouldFocus).toBe(false);
    expect(cg.getSummary(new Set())).toEqual([]);
  });

  test('triggers shouldFocus only on double-tap of same slot within 400ms', () => {
    const cg = new ControlGroupManager();
    const alive = new Set([5, 6]);
    cg.assign(3, [5, 6]);
    cg.assign(4, [5]);

    expect(cg.recall(3, alive, 1000).shouldFocus).toBe(false);
    expect(cg.recall(3, alive, 1250).shouldFocus).toBe(true); // 250ms < 400ms
    expect(cg.recall(3, alive, 1800).shouldFocus).toBe(false); // 550ms >= 400ms
    expect(cg.recall(4, alive, 1900).shouldFocus).toBe(false); // different slot
    expect(cg.recall(4, alive, 2100).shouldFocus).toBe(true); // same slot within 200ms
  });
});
