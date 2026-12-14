import { createCouchMatch, evaluateCouchMatchOutcome } from '../CouchMatchSetup';
import { BuildingType, ResourceType } from '../../economy/types';

describe('CouchMatchSetup (2–4 Players + AI + Teams)', () => {
  test('creates a 2P Co-op vs 2 AI match with shared allied vision and independent stockpiles', () => {
    const loop = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
        { playerId: 4, kind: 'ai', nation: 'romans', team: 2, difficulty: 'hard' },
      ],
    });

    // 4 Castles placed (one per seat), each starting garrisoned with 2 defenders (2/6)
    const castles = loop.economy.buildings.filter((b) => b.kind === BuildingType.Castle);
    expect(castles).toHaveLength(4);
    for (const c of castles) {
      expect(c.garrisonUnitIds).toHaveLength(2);
      for (const uid of c.garrisonUnitIds ?? []) {
        expect(loop.unitManager.getUnit(uid)?.isGarrisoned()).toBe(true);
      }
    }

    // Each AI starting GuardTower also starts garrisoned with 1 defender
    const aiTowers = loop.economy.buildings.filter((b) => b.kind === BuildingType.GuardTower);
    expect(aiTowers).toHaveLength(2);
    for (const tw of aiTowers) {
      expect(tw.garrisonUnitIds).toHaveLength(1);
    }

    // 2 independent AI controllers for seats 3 & 4
    expect(loop.aiControllers).toHaveLength(2);
    expect(loop.aiControllers.map((a) => a.ownerId)).toEqual([3, 4]);

    // Team 1 players are allies, hostile to Team 2
    expect(loop.diplomacy.areAllies(1, 2)).toBe(true);
    expect(loop.diplomacy.isHostile(1, 2)).toBe(false);
    expect(loop.diplomacy.isHostile(1, 3)).toBe(true);
    expect(loop.diplomacy.isHostile(2, 4)).toBe(true);
    expect(loop.diplomacy.areAllies(3, 4)).toBe(true);

    // Per-player stockpiles are independent
    const p1PlanksBefore = loop.economy.getResource(ResourceType.Planks, 1);
    const p2PlanksBefore = loop.economy.getResource(ResourceType.Planks, 2);
    loop.economy.removeResource(ResourceType.Planks, 5, 2);
    expect(loop.economy.getResource(ResourceType.Planks, 1)).toBe(p1PlanksBefore);
    expect(loop.economy.getResource(ResourceType.Planks, 2)).toBe(p2PlanksBefore - 5);

    // Shared allied Fog of War reveals teammate's (Player 2) Castle!
    const p2Castle = castles.find((b) => b.ownerId === 2)!;
    expect(loop.map.isExplored(p2Castle.x, p2Castle.y)).toBe(true);

    // Match starts in playing state
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('playing');

    // Eliminating Team 2 castles grants victory to Team 1
    for (const c of castles.filter((b) => b.ownerId === 3 || b.ownerId === 4)) {
      c.hp = 0;
    }
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('victory');
  });

  test('runs 30 multi-AI ticks cleanly without errors', () => {
    const loop = createCouchMatch({
      width: 60,
      height: 60,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
        { playerId: 3, kind: 'ai', nation: 'mayans', team: 3, difficulty: 'normal' },
      ],
    });
    for (let i = 0; i < 30; i++) {
      loop.update(0.2);
    }
    expect(loop.state.ticks).toBeGreaterThanOrEqual(30);
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('playing');
  });
});
