/**
 * S4WN v2 — Pure-Logic 7-Step Roman Tutorial
 *
 * State-driven interactive guide with zero Babylon.js or DOM dependencies.
 */

import { GameLoop } from './GameLoop';
import { BuildingType } from '../economy/types';
import { PLAYER_ID, checkMatchOutcome } from './SkirmishSetup';

export interface TutorialContext {
  loop: GameLoop;
  cameraMoved: boolean;
  recruitedCount: number;
}

export interface TutorialStepDef {
  id: string;
  title: string;
  instruction: string;
  hint: string;
  isComplete: (ctx: TutorialContext) => boolean;
}

export const ROMAN_TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    id: 'camera',
    title: 'Survey the Valley',
    instruction: 'Pan around your Roman valley with WASD / Arrow keys, or scroll the wheel to zoom down into the meadows and wildflowers.',
    hint: 'Middle-drag or press Q/E to rotate the camera.',
    isComplete: (ctx) => ctx.cameraMoved,
  },
  {
    id: 'woodcutter',
    title: 'Harvest Timber',
    instruction: 'Open the Basic tab on the left and place a Woodcutter near the forest to gather logs.',
    hint: 'Green ghost = valid Roman territory. Right-click or Esc cancels placement.',
    isComplete: (ctx) =>
      ctx.loop.economy.buildings.some(
        (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Woodcutter && b.hp > 0,
      ),
  },
  {
    id: 'sawmill',
    title: 'Refine Planks',
    instruction: 'Place a Sawmill from the Basic tab so your settlers can turn raw logs into construction planks.',
    hint: 'Carriers will automatically haul planks and stone to construction sites.',
    isComplete: (ctx) =>
      ctx.loop.economy.buildings.some(
        (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Sawmill && b.hp > 0,
      ),
  },
  {
    id: 'food',
    title: 'Feed Your Settlement',
    instruction: 'Switch to the Food tab and build a Grain Farm on the sunlit meadow.',
    hint: 'Grain feeds your Mill & Bakery chain to keep miners supplied.',
    isComplete: (ctx) =>
      ctx.loop.economy.buildings.some(
        (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Farm && b.hp > 0,
      ),
  },
  {
    id: 'expand',
    title: 'Expand Your Frontier',
    instruction: 'Open the Military tab and place a Guard Tower near your eastern border to claim more land.',
    hint: 'You can also send Pioneers outward to push borders.',
    isComplete: (ctx) =>
      ctx.loop.economy.buildings.some(
        (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.GuardTower && b.hp > 0,
      ),
  },
  {
    id: 'recruit',
    title: 'Raise Roman Soldiers',
    instruction: 'Open the Recruit tab and train a Roman Swordsman or Bowman.',
    hint: 'Each soldier costs 1 Weapon (forged at a Weaponsmith).',
    isComplete: (ctx) => ctx.recruitedCount > 0,
  },
  {
    id: 'victory',
    title: 'Claim the Valley',
    instruction: 'Left-drag a box over your soldiers and right-click northeast on the minimap or terrain to defeat the enemy outpost!',
    hint: 'Watch the minimap in the bottom-right corner to locate enemy forces.',
    isComplete: (ctx) => checkMatchOutcome(ctx.loop) === 'victory',
  },
];

export interface TutorialSnapshot {
  active: boolean;
  stepIndex: number;
  totalSteps: number;
  title: string;
  instruction: string;
  hint: string;
  completed: boolean;
}

export class TutorialTracker {
  private active: boolean;
  private stepIndex = 0;

  constructor(enabled: boolean) {
    this.active = enabled;
  }

  isActive(): boolean {
    return this.active;
  }

  /** Advance if the current step's objective is satisfied. Returns true if a step completed. */
  evaluate(ctx: TutorialContext): boolean {
    if (!this.active || this.stepIndex >= ROMAN_TUTORIAL_STEPS.length) return false;
    const step = ROMAN_TUTORIAL_STEPS[this.stepIndex];
    if (step.isComplete(ctx)) {
      this.stepIndex++;
      return true;
    }
    return false;
  }

  skipStep(): void {
    if (!this.active) return;
    if (this.stepIndex < ROMAN_TUTORIAL_STEPS.length) {
      this.stepIndex++;
    }
  }

  close(): void {
    this.active = false;
  }

  getSnapshot(): TutorialSnapshot | null {
    if (!this.active) return null;
    const completed = this.stepIndex >= ROMAN_TUTORIAL_STEPS.length;
    const step = completed
      ? ROMAN_TUTORIAL_STEPS[ROMAN_TUTORIAL_STEPS.length - 1]
      : ROMAN_TUTORIAL_STEPS[this.stepIndex];
    return {
      active: true,
      stepIndex: Math.min(this.stepIndex, ROMAN_TUTORIAL_STEPS.length - 1),
      totalSteps: ROMAN_TUTORIAL_STEPS.length,
      title: completed ? 'Tutorial Complete!' : step.title,
      instruction: completed
        ? 'Well done, Governor! You have mastered the foundations of Settlers IV.'
        : step.instruction,
      hint: completed ? 'Continue playing freely or return to the menu to try all 5 factions.' : step.hint,
      completed,
    };
  }
}
