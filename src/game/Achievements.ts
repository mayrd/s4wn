/**
 * S4WN v2 — Achievements & Trophy Room Milestones (Babylon-free)
 *
 * 10 curated Settlers IV progression milestones with 100% EN/DE/FR/ES
 * localization, deterministic evaluation, and safe localStorage persistence.
 */

import { Locale } from '../i18n/types';
import { DifficultyLevel } from './EnemyAI';

export type AchievementId =
  | 'first_settlement'
  | 'master_builder'
  | 'economic_tycoon'
  | 'monument_architect'
  | 'diplomat'
  | 'army_commander'
  | 'arcane_caster'
  | 'victory_skirmish'
  | 'hard_victor'
  | 'campaign_veteran';

export interface AchievementDef {
  id: AchievementId;
  icon: string;
  title: Record<Locale, string>;
  desc: Record<Locale, string>;
}

export interface AchievementEvalContext {
  completedBuildings: number;
  gold: number;
  monuments: number;
  isAllied: boolean;
  militaryCount: number;
  spellsCast: number;
  outcome: 'playing' | 'victory' | 'defeat';
  difficulty: DifficultyLevel;
  completedCampaignCount: number;
}

const STORAGE_KEY = 's4wn_achievements_v1';

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'first_settlement',
    icon: '🏘️',
    title: { en: 'Founder', de: 'Gründer', fr: 'Fondateur', es: 'Fundador' },
    desc: {
      en: 'Complete 5 buildings in a match',
      de: 'Errichte 5 Gebäude in einer Partie',
      fr: 'Terminez 5 bâtiments dans une partie',
      es: 'Completa 5 edificios en una partida',
    },
  },
  {
    id: 'master_builder',
    icon: '🏗️',
    title: { en: 'Master Architect', de: 'Baumeister', fr: 'Maître Bâtisseur', es: 'Maestro Arquitecto' },
    desc: {
      en: 'Complete 15 buildings in a match',
      de: 'Errichte 15 Gebäude in einer Partie',
      fr: 'Terminez 15 bâtiments dans une partie',
      es: 'Completa 15 edificios en una partida',
    },
  },
  {
    id: 'economic_tycoon',
    icon: '🪙',
    title: { en: 'Golden Treasury', de: 'Goldene Schatzkammer', fr: 'Trésor d’Or', es: 'Tesoro Dorado' },
    desc: {
      en: 'Accumulate 100 Gold Bars',
      de: 'Sammle 100 Goldbarren an',
      fr: 'Accumulez 100 lingots d’or',
      es: 'Acumula 100 lingotes de oro',
    },
  },
  {
    id: 'monument_architect',
    icon: '🏛️',
    title: { en: 'Patron of the Arts', de: 'Kunstmäzen', fr: 'Mécène', es: 'Mecenas' },
    desc: {
      en: 'Place 3 Faction Monuments',
      de: 'Platziere 3 Fraktions-Denkmäler',
      fr: 'Placez 3 monuments de faction',
      es: 'Coloca 3 monumentos de facción',
    },
  },
  {
    id: 'diplomat',
    icon: '🤝',
    title: { en: 'Peacemaker', de: 'Friedensstifter', fr: 'Pacificateur', es: 'Pacificador' },
    desc: {
      en: 'Forge a Full Alliance via Diplomacy',
      de: 'Schließe ein Bündnis über Diplomatie',
      fr: 'Forgez une alliance via la diplomatie',
      es: 'Forja una alianza mediante diplomacia',
    },
  },
  {
    id: 'army_commander',
    icon: '⚔️',
    title: { en: 'General', de: 'Feldherr', fr: 'Général', es: 'General' },
    desc: {
      en: 'Command 12 military units at once',
      de: 'Befehlige 12 Soldaten gleichzeitig',
      fr: 'Commandez 12 unités militaires à la fois',
      es: 'Comanda 12 unidades militares a la vez',
    },
  },
  {
    id: 'arcane_caster',
    icon: '✨',
    title: { en: 'High Priest', de: 'Hohepriester', fr: 'Grand Prêtre', es: 'Sumo Sacerdote' },
    desc: {
      en: 'Cast 3 Divine Spells in a match',
      de: 'Wirke 3 göttliche Zauber in einer Partie',
      fr: 'Lancez 3 sorts divins dans une partie',
      es: 'Lanza 3 hechizos divinos en una partida',
    },
  },
  {
    id: 'victory_skirmish',
    icon: '🏆',
    title: { en: 'Conqueror', de: 'Eroberer', fr: 'Conquérant', es: 'Conquistador' },
    desc: {
      en: 'Win any Skirmish match',
      de: 'Gewinne eine beliebige Gefechtspartie',
      fr: 'Remportez une escarmouche',
      es: 'Gana cualquier partida de escaramuza',
    },
  },
  {
    id: 'hard_victor',
    icon: '👑',
    title: { en: 'Iron Strategist', de: 'Eiserner Stratege', fr: 'Stratège de Fer', es: 'Estratega de Hierro' },
    desc: {
      en: 'Win a match on Hard difficulty',
      de: 'Gewinne eine Partie auf Schwierigkeit Schwer',
      fr: 'Gagnez une partie en difficulté Difficile',
      es: 'Gana una partida en dificultad Difícil',
    },
  },
  {
    id: 'campaign_veteran',
    icon: '📜',
    title: { en: 'Campaign Hero', de: 'Kampagnenheld', fr: 'Héros de Campagne', es: 'Héroe de Campaña' },
    desc: {
      en: 'Complete all 4 Campaign missions',
      de: 'Schließe alle 4 Kampagnenmissionen ab',
      fr: 'Terminez les 4 missions de campagne',
      es: 'Completa las 4 misiones de campaña',
    },
  },
];

/**
 * Pure evaluator returning newly unlocked AchievementDefs not already in `unlocked`.
 */
export function evaluateAchievements(
  ctx: AchievementEvalContext,
  unlocked: ReadonlySet<string>,
): AchievementDef[] {
  const checks: Record<AchievementId, boolean> = {
    first_settlement: ctx.completedBuildings >= 5,
    master_builder: ctx.completedBuildings >= 15,
    economic_tycoon: ctx.gold >= 100,
    monument_architect: ctx.monuments >= 3,
    diplomat: ctx.isAllied,
    army_commander: ctx.militaryCount >= 12,
    arcane_caster: ctx.spellsCast >= 3,
    victory_skirmish: ctx.outcome === 'victory',
    hard_victor: ctx.outcome === 'victory' && ctx.difficulty === 'hard',
    campaign_veteran: ctx.completedCampaignCount >= 4,
  };

  const newlyUnlocked: AchievementDef[] = [];
  for (const def of ACHIEVEMENTS) {
    if (!unlocked.has(def.id) && checks[def.id]) {
      newlyUnlocked.push(def);
    }
  }
  return newlyUnlocked;
}

export function loadUnlockedAchievements(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveUnlockedAchievements(ids: Iterable<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // Ignore storage quota / private mode failures
  }
}
