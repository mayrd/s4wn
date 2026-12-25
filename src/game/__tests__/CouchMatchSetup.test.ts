import { createCouchMatch, evaluateCouchMatchOutcome } from '../CouchMatchSetup';
import { GameLoop } from '../GameLoop';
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

    // 4 Castles placed (one per seat): human seats start with 5 (3/2), AI seats with 3 (2/1) inside HQ
    const castles = loop.economy.buildings.filter((b) => b.kind === BuildingType.Castle);
    expect(castles).toHaveLength(4);
    for (const c of castles) {
      const expected = c.ownerId <= 2 ? 5 : 3;
      expect(c.garrisonUnitIds).toHaveLength(expected);
      for (const uid of c.garrisonUnitIds ?? []) {
        expect(loop.unitManager.getUnit(uid)?.isGarrisoned()).toBe(true);
      }
    }

    // Each AI starting GuardTower also starts garrisoned with 3 defenders (2/1)
    const aiTowers = loop.economy.buildings.filter((b) => b.kind === BuildingType.GuardTower);
    expect(aiTowers).toHaveLength(2);
    for (const tw of aiTowers) {
      expect(tw.garrisonUnitIds).toHaveLength(3);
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
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(loop.state.ticks).toBeGreaterThanOrEqual(30);
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('playing');
  });

  test('always keeps Player 1 territory border + 1-tile outer margin visible even across culled ticks', () => {
    const loop = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'mayans', team: 2, difficulty: 'normal' },
      ],
    });

    const assertP1BorderVisible = () => {
      let ownedCount = 0;
      for (let y = 0; y < loop.map.height; y++) {
        for (let x = 0; x < loop.map.width; x++) {
          if (loop.map.get(x, y)?.territory !== 1) continue;
          ownedCount++;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              const nt = loop.map.get(nx, ny);
              if (!nt) continue;
              expect(nt.visibility).toBeGreaterThan(0);
              expect(loop.map.isExplored(nx, ny)).toBe(true);
            }
          }
        }
      }
      expect(ownedCount).toBeGreaterThan(100);
    };

    assertP1BorderVisible();

    // Hostile AI castle stays fogged/unexplored
    const aiCastle = loop.economy.buildings.find((b) => b.ownerId === 3 && b.kind === BuildingType.Castle)!;
    expect(loop.map.get(aiCastle.x, aiCastle.y)?.visibility).toBe(0);
    expect(loop.map.isExplored(aiCastle.x, aiCastle.y)).toBe(false);

    // Move camera far away so tick uses updateVisibilityCulled(), then verify border +1 margin stays visible
    loop.viewCuller.setCenter(0, 0);
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    assertP1BorderVisible();
  });

  test('all game modes start with STARTING_TOOLS (14) to staff the full bootstrap chain', async () => {
    const { Economy, STARTING_TOOLS } = await import('../Economy');
    const { createRomanSkirmish } = await import('../SkirmishSetup');
    const { createCampaignMatch } = await import('../CampaignMissions');

    expect(STARTING_TOOLS).toBe(14);
    expect(new Economy().getResource(ResourceType.Tools)).toBe(STARTING_TOOLS);
    expect(new Economy().getResource(ResourceType.Tools, 2)).toBe(STARTING_TOOLS);

    const couch = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
      ],
    });
    expect(couch.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);
    expect(couch.economy.getResource(ResourceType.Tools, 2)).toBe(STARTING_TOOLS);

    const skirmish = createRomanSkirmish();
    expect(skirmish.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);

    const c1 = createCampaignMatch('c1_beginning');
    const c2 = createCampaignMatch('c2_neighbor_gate');
    expect(c1.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);
    expect(c2.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);
  });
});
