/**
 * S4WN v2 — 4-Mission Mini-Campaign (Babylon-free)
 *
 * Linked progression across all 4 human factions culminating against the Dark Tribe:
 *   1. Roman Heartland (Romans)
 *   2. Nordic Fjords (Vikings)
 *   3. Mayan Highlands (Mayans)
 *   4. Dark Invasion (Trojans)
 */

import { PlayableNation } from '../app/AssetManifest';
import { ScenarioId } from './ScenarioPresets';
import { ThemeId } from './VisualThemes';
import { Locale } from '../i18n/types';

export interface CampaignMission {
  id: string;
  index: number;
  nation: PlayableNation;
  scenario: ScenarioId;
  theme: ThemeId;
  mapSize: 64 | 80 | 100;
  title: Record<Locale, string>;
  briefing: Record<Locale, string>;
}

export const CAMPAIGN_STORAGE_KEY = 's4wn_campaign_completed';

export const CAMPAIGN_MISSIONS: readonly CampaignMission[] = [
  {
    id: 'm1_romans',
    index: 0,
    nation: 'romans',
    scenario: 'roman_heartland',
    theme: 'spring',
    mapSize: 80,
    title: {
      en: 'Mission 1: Roman Heartland',
      de: 'Mission 1: Römisches Kernland',
      fr: 'Mission 1 : Cœur de Rome',
      es: 'Misión 1: Corazón Romano',
    },
    briefing: {
      en: 'Establish a thriving Roman province and defeat the enemy outpost.',
      de: 'Errichte eine blühende römische Provinz und besiege den feindlichen Außenposten.',
      fr: 'Établissez une province romaine prospère et détruisez l’avant-poste ennemi.',
      es: 'Establece una próspera provincia romana y derrota el puesto enemigo.',
    },
  },
  {
    id: 'm2_vikings',
    index: 1,
    nation: 'vikings',
    scenario: 'nordic_fjords',
    theme: 'winter',
    mapSize: 80,
    title: {
      en: 'Mission 2: Nordic Fjords',
      de: 'Mission 2: Nordische Fjorde',
      fr: 'Mission 2 : Fjords Nordiques',
      es: 'Misión 2: Fiordos Nórdicos',
    },
    briefing: {
      en: 'Brave the snow-swept fjords, brew Viking mead, and shatter the rival clan.',
      de: 'Trotze den verschneiten Fjorden, braue Met und zerschlage den feindlichen Clan.',
      fr: 'Bravez les fjords enneigés, brassez de l’hydromel et brisez le clan rival.',
      es: 'Enfrenta los fiordos nevados, elabora hidromiel y derrota al clan rival.',
    },
  },
  {
    id: 'm3_mayans',
    index: 2,
    nation: 'mayans',
    scenario: 'mayan_highlands',
    theme: 'autumn',
    mapSize: 80,
    title: {
      en: 'Mission 3: Mayan Highlands',
      de: 'Mission 3: Maya-Hochland',
      fr: 'Mission 3 : Hauts Plateaux Mayas',
      es: 'Misión 3: Tierras Altas Mayas',
    },
    briefing: {
      en: 'Prospect the central golden volcano ridge and rally Jaguar Warriors.',
      de: 'Erkunde den goldenen Vulkanrücken und führe deine Jaguar-Krieger zum Sieg.',
      fr: 'Prospectez la crête dorée centrale et ralliez vos guerriers jaguars.',
      es: 'Explora la cresta dorada central y reúne a tus guerreros jaguar.',
    },
  },
  {
    id: 'm4_trojans',
    index: 3,
    nation: 'trojans',
    scenario: 'dark_invasion',
    theme: 'dark',
    mapSize: 100,
    title: {
      en: 'Mission 4: Dark Invasion',
      de: 'Mission 4: Dunkle Invasion',
      fr: 'Mission 4 : Invasion Sombre',
      es: 'Misión 4: Invasión Oscura',
    },
    briefing: {
      en: 'Reclaim the blighted swamp with Gardeners and crush the Dark Tribe fortress.',
      de: 'Begrüne das Ödland mit Gärtnern und vernichte die Festung des Dunklen Volkes.',
      fr: 'Restaurez le marais maudit avec vos jardiniers et écrasez la forteresse sombre.',
      es: 'Recupera el pantano maldito con jardineros y destruye la fortaleza oscura.',
    },
  },
] as const;

export function loadCompletedCampaignIds(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CAMPAIGN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markCampaignMissionComplete(missionId: string): string[] {
  const completed = new Set(loadCompletedCampaignIds());
  completed.add(missionId);
  const list = Array.from(completed);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
  return list;
}

export function isMissionUnlocked(missionIndex: number, completedIds: readonly string[]): boolean {
  if (missionIndex <= 0) return true;
  const prev = CAMPAIGN_MISSIONS[missionIndex - 1];
  return prev ? completedIds.includes(prev.id) : false;
}
