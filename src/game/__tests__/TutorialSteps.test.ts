import { TutorialTracker, ROMAN_TUTORIAL_STEPS } from '../TutorialSteps';
import { createRomanSkirmish, PLAYER_ID } from '../SkirmishSetup';
import { BuildingType } from '../../economy/types';

describe('TutorialTracker', () => {
  test('starts at step 0 and advances when camera moves', () => {
    const loop = createRomanSkirmish();
    const tracker = new TutorialTracker(true);

    expect(tracker.getSnapshot()?.stepIndex).toBe(0);
    expect(tracker.evaluate({ loop, cameraMoved: false, recruitedCount: 0 })).toBe(false);

    expect(tracker.evaluate({ loop, cameraMoved: true, recruitedCount: 0 })).toBe(true);
    expect(tracker.getSnapshot()?.stepIndex).toBe(1);
    expect(tracker.getSnapshot()?.title).toBe(ROMAN_TUTORIAL_STEPS[1].title);
  });

  test('advances Woodcutter step when player places a Woodcutter', () => {
    const loop = createRomanSkirmish();
    const tracker = new TutorialTracker(true);
    tracker.skipStep(); // move to step 1 (woodcutter)

    const castle = loop.economy.buildings.find(b => b.ownerId === PLAYER_ID)!;
    const placed = loop.economy.tryPlaceBuilding(BuildingType.Woodcutter, castle.x + 3, castle.y, loop.map, PLAYER_ID);
    expect(placed).not.toBeNull();
    placed!.ownerId = PLAYER_ID;

    expect(tracker.evaluate({ loop, cameraMoved: true, recruitedCount: 0 })).toBe(true);
    expect(tracker.getSnapshot()?.stepIndex).toBe(2);
  });

  test('skipStep reaches completed state and close disables banner', () => {
    const tracker = new TutorialTracker(true);
    for (let i = 0; i < ROMAN_TUTORIAL_STEPS.length; i++) {
      tracker.skipStep();
    }
    expect(tracker.getSnapshot()?.completed).toBe(true);
    tracker.close();
    expect(tracker.getSnapshot()).toBeNull();
  });
});
