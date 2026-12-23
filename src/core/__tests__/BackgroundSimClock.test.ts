import * as fs from 'fs';
import * as path from 'path';
import { BackgroundSimClock, formatCatchUpDuration } from '../BackgroundSimClock';

describe('BackgroundSimClock', () => {
  test('contains zero DOM or PixiJS imports', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../BackgroundSimClock.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/from\s+['"]pixi\.js['"]/);
    expect(src).not.toMatch(/\b(document|window|navigator|HTMLElement)\b/);
  });

  test('runs normal foreground frames smoothly without catch-up backlog', () => {
    const clock = new BackgroundSimClock();
    clock.reset(1000);

    const p1 = clock.planForegroundFrame(1016, true);
    expect(p1.immediateSimDt).toBeCloseTo(0.016, 4);
    expect(p1.renderDt).toBeCloseTo(0.016, 4);
    expect(p1.hasCatchUpPending).toBe(false);
    expect(clock.drainCatchUpStep()).toBe(0);
    expect(clock.consumeCompletedCatchUpReport(5)).toBeNull();
  });

  test('stays frozen while paused or finished and never leaps forward on resume', () => {
    const clock = new BackgroundSimClock();
    clock.reset(1000);

    // 2 minutes pass while paused
    const pausedPlan = clock.planForegroundFrame(121000, false);
    expect(pausedPlan.immediateSimDt).toBe(0);
    expect(pausedPlan.hasCatchUpPending).toBe(false);
    expect(clock.getPendingCatchUpSec()).toBe(0);

    // Next active frame advances smoothly with only 16ms
    const resumePlan = clock.planForegroundFrame(121016, true);
    expect(resumePlan.immediateSimDt).toBeCloseTo(0.016, 4);
    expect(resumePlan.hasCatchUpPending).toBe(false);

    // Background pulse while paused clears backlog
    expect(clock.planBackgroundPulse(200000, false)).toBe(false);
    expect(clock.getPendingCatchUpSec()).toBe(0);
  });

  test('queues background gaps above threshold and drains in bounded sub-steps', () => {
    const clock = new BackgroundSimClock({
      maxCatchUpSec: 60,
      catchUpThresholdSec: 0.25,
      subStepSec: 0.4,
    });
    clock.reset(0);

    // 10-second gap (screen off / throttled tab)
    const gapPlan = clock.planForegroundFrame(10000, true);
    expect(gapPlan.immediateSimDt).toBe(0);
    expect(gapPlan.hasCatchUpPending).toBe(true);
    expect(gapPlan.renderDt).toBeCloseTo(0.016, 4);
    expect(clock.getPendingCatchUpSec()).toBeCloseTo(10, 4);

    // Drain 10 steps = 4.0s -> still pending, report not ready yet
    let drained = 0;
    for (let i = 0; i < 10; i++) drained += clock.drainCatchUpStep();
    expect(drained).toBeCloseTo(4.0, 4);
    expect(clock.consumeCompletedCatchUpReport(5)).toBeNull();

    // Subsequent small foreground frame keeps adding to pending queue rather than jumping
    const midPlan = clock.planForegroundFrame(10050, true);
    expect(midPlan.immediateSimDt).toBe(0);
    expect(midPlan.hasCatchUpPending).toBe(true);

    // Drain remaining backlog completely
    let steps = 0;
    while (clock.drainCatchUpStep() > 0) steps++;
    expect(steps).toBe(16); // ceil((10 - 4 + 0.05) / 0.4) = 16
    expect(clock.getPendingCatchUpSec()).toBe(0);

    const report = clock.consumeCompletedCatchUpReport(5);
    expect(report).toBeCloseTo(10.05, 3);
    expect(clock.getTotalBackgroundSimulatedSec()).toBeCloseTo(10.05, 3);
    // Consuming a second time returns null
    expect(clock.consumeCompletedCatchUpReport(5)).toBeNull();
  });

  test('clamps extreme sleep gaps to maxCatchUpSec', () => {
    const clock = new BackgroundSimClock({ maxCatchUpSec: 1800 });
    clock.reset(0);
    expect(clock.planBackgroundPulse(10_000_000, true)).toBe(true);
    expect(clock.getPendingCatchUpSec()).toBe(1800);
  });

  test('formatCatchUpDuration formats seconds and minutes concisely', () => {
    expect(formatCatchUpDuration(0.4)).toBe('1s');
    expect(formatCatchUpDuration(18.2)).toBe('18s');
    expect(formatCatchUpDuration(60)).toBe('1m');
    expect(formatCatchUpDuration(125)).toBe('2m 5s');
  });
});
