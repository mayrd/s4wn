/**
 * Unit tests for Achievements & Trophy Room milestones
 */

import { describe, it, expect } from '@jest/globals';
import {
  ACHIEVEMENTS,
  AchievementEvalContext,
  evaluateAchievements,
} from '../Achievements';

const BASE_CTX: AchievementEvalContext = {
  completedBuildings: 1,
  gold: 0,
  monuments: 0,
  isAllied: false,
  militaryCount: 2,
  spellsCast: 0,
  outcome: 'playing',
  difficulty: 'normal',
  completedCampaignCount: 0,
};

describe('Achievements', () => {
  it('defines 10 achievements with full EN/DE/FR/ES titles and descriptions', () => {
    expect(ACHIEVEMENTS).toHaveLength(10);
    for (const a of ACHIEVEMENTS) {
      for (const loc of ['en', 'de', 'fr', 'es'] as const) {
        expect(a.title[loc].length).toBeGreaterThan(0);
        expect(a.desc[loc].length).toBeGreaterThan(0);
      }
    }
  });

  it('unlocks nothing at baseline and unlocks each milestone when criteria are met', () => {
    expect(evaluateAchievements(BASE_CTX, new Set())).toEqual([]);

    const unlocked = new Set<string>();
    const wave1 = evaluateAchievements(
      {
        ...BASE_CTX,
        completedBuildings: 15,
        gold: 100,
        monuments: 3,
        isAllied: true,
        militaryCount: 12,
        spellsCast: 3,
      },
      unlocked,
    );
    expect(wave1.map((a) => a.id).sort()).toEqual([
      'arcane_caster',
      'army_commander',
      'diplomat',
      'economic_tycoon',
      'first_settlement',
      'master_builder',
      'monument_architect',
    ]);

    for (const a of wave1) unlocked.add(a.id);

    // Re-evaluating with same state must not re-unlock already unlocked achievements
    expect(
      evaluateAchievements(
        {
          ...BASE_CTX,
          completedBuildings: 15,
          gold: 100,
          monuments: 3,
          isAllied: true,
          militaryCount: 12,
          spellsCast: 3,
        },
        unlocked,
      ),
    ).toEqual([]);

    // Hard victory + all 4 campaign missions unlocks the remaining 3 achievements
    const wave2 = evaluateAchievements(
      {
        ...BASE_CTX,
        outcome: 'victory',
        difficulty: 'hard',
        completedCampaignCount: 4,
      },
      unlocked,
    );
    expect(wave2.map((a) => a.id).sort()).toEqual([
      'campaign_veteran',
      'hard_victor',
      'victory_skirmish',
    ]);
  });
});
