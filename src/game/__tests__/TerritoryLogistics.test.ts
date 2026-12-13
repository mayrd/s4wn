/**
 * Regression tests: carriers must not wander across the map to haul crates lying on a
 * rival's territory, and rival crates must not block a player's stockpile dispatch.
 */
import { LogisticsManager } from '../Logistics';
import { ResourceType } from '../../economy/types';
import { createCouchMatch } from '../CouchMatchSetup';
import { UnitKind } from '../types';

describe('Territory-aware logistics', () => {
  test('matchDemand itemFilter skips crates rejected by the filter (e.g. rival territory)', () => {
    const lm = new LogisticsManager();
    const near = lm.spawnItem(ResourceType.Wood, 50, 50, true)!; // rival land, closer
    const far = lm.spawnItem(ResourceType.Wood, 5, 5, true)!; // own land
    lm.registerDemand(0, ResourceType.Wood, 1, 45, 45);

    const unfiltered = lm.matchDemand();
    expect(unfiltered?.item.id).toBe(near.id);

    const ownerOf = (x: number) => (x > 25 ? 2 : 1);
    const filtered = lm.matchDemand(undefined, item => ownerOf(item.x) === 1);
    expect(filtered?.item.id).toBe(far.id);

    const none = lm.matchDemand(undefined, () => false);
    expect(none).toBeNull();
  });

  test('couch matches spawn no Pioneers and dispatch ignores rival crates', () => {
    const loop = createCouchMatch({ width: 64, height: 64, seats: [
      { playerId: 1, nation: 'romans', kind: 'human', team: 1 },
      { playerId: 2, nation: 'vikings', kind: 'ai', team: 2 },
    ] });
    expect(loop.unitManager.units.some(u => u.kind === UnitKind.Pioneer)).toBe(false);
    expect(loop.economy.itemOwnerResolver).not.toBeNull();
  });
});
