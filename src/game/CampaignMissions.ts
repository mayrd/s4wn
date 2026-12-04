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
import { BuildingType, ResourceType } from '../economy/types';
import { DifficultyLevel } from './EnemyAI';
import { ScenarioId } from './ScenarioPresets';
import { UnitKind } from './types';
import { VictoryConditionId } from './VictoryConditions';
import { ThemeId } from './VisualThemes';
import { Locale } from '../i18n/types';

export interface CampaignMission {
  id: string;
  index: number;
  nation: PlayableNation;
  scenario: ScenarioId;
  theme: ThemeId;
  mapSize: 64 | 80 | 100;
  difficulty?: DifficultyLevel;
  victoryMode?: VictoryConditionId;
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
  {
    id: 'm5_roman_diplomat',
    index: 4,
    nation: 'romans',
    scenario: 'standard',
    theme: 'spring',
    mapSize: 80,
    victoryMode: 'diplomatic',
    title: {
      en: 'Mission 5: Pax Romana',
      de: 'Mission 5: Pax Romana',
      fr: 'Mission 5 : Pax Romana',
      es: 'Misión 5: Pax Romana',
    },
    briefing: {
      en: 'Open trade at a Marketplace, send tributes, and forge a Full Alliance via Diplomacy.',
      de: 'Eröffne einen Marktplatz, sende Tribute und schließe ein Bündnis über Diplomatie.',
      fr: 'Ouvrez un marché, envoyez des tributs et forgez une alliance diplomatique.',
      es: 'Abre un mercado, envía tributos y forja una alianza mediante diplomacia.',
    },
  },
  {
    id: 'm6_viking_monuments',
    index: 5,
    nation: 'vikings',
    scenario: 'nordic_fjords',
    theme: 'winter',
    mapSize: 80,
    victoryMode: 'monument',
    title: {
      en: 'Mission 6: Halls of Valhalla',
      de: 'Mission 6: Hallen von Walhalla',
      fr: 'Mission 6 : Salles du Valhalla',
      es: 'Misión 6: Salones del Valhalla',
    },
    briefing: {
      en: 'Erect 5 Viking Monuments to inspire your clan and defend the frozen coast.',
      de: 'Errichte 5 Wikinger-Denkmäler für deinen Clan und verteidige die Eisküste.',
      fr: 'Érigez 5 monuments vikings pour inspirer votre clan et défendre la côte.',
      es: 'Erige 5 monumentos vikingos para inspirar a tu clan y defender la costa.',
    },
  },
  {
    id: 'm7_mayan_treasury',
    index: 6,
    nation: 'mayans',
    scenario: 'mayan_highlands',
    theme: 'autumn',
    mapSize: 100,
    victoryMode: 'economic',
    title: {
      en: 'Mission 7: City of Gold',
      de: 'Mission 7: Stadt des Goldes',
      fr: 'Mission 7 : Cité d’Or',
      es: 'Misión 7: Ciudad de Oro',
    },
    briefing: {
      en: 'Build a trade hub, train a Squad Leader, and amass 100 Gold Bars in your treasury.',
      de: 'Baue einen Handelsplatz, bilde einen Hauptmann aus und sammle 100 Goldbarren.',
      fr: 'Bâtissez un comptoir, formez un chef d’escouade et amassez 100 lingots d’or.',
      es: 'Construye un centro comercial, entrena un capitán y reúne 100 lingotes de oro.',
    },
  },
  {
    id: 'm8_trojan_citadel',
    index: 7,
    nation: 'trojans',
    scenario: 'dark_invasion',
    theme: 'dark',
    mapSize: 100,
    difficulty: 'hard',
    victoryMode: 'domination',
    title: {
      en: 'Mission 8: Siege of the Dark Citadel',
      de: 'Mission 8: Belagerung der Dunklen Zitadelle',
      fr: 'Mission 8 : Siège de la Citadelle Sombre',
      es: 'Misión 8: Asedio a la Ciudadela Oscura',
    },
    briefing: {
      en: 'Hard Finale: Construct a War Machine, muster 10 soldiers, and topple the Dark Citadel.',
      de: 'Schweres Finale: Baue eine Kriegsmaschine, sammle 10 Soldaten und stürze die Zitadelle.',
      fr: 'Finale Difficile : Construisez une machine de siège, ralliez 10 soldats et abattez la citadelle.',
      es: 'Final Difícil: Construye una máquina de asedio, reúne 10 soldados y derriba la ciudadela.',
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

export interface CampaignObjectiveStatus {
  id: string;
  label: string;
  done: boolean;
  progress: string;
}

export interface CampaignProgressSnapshot {
  missionId: string;
  title: string;
  objectives: CampaignObjectiveStatus[];
}

export interface CampaignEvalContext {
  economy: {
    buildings: ReadonlyArray<{ ownerId: number; kind: number; hp: number; constructionProgress: number }>;
    getResource: (r: number) => number;
  };
  unitManager: {
    getAliveUnits: () => ReadonlyArray<{ ownerId: number; kind: number; canFight: () => boolean }>;
  };
  geologist: {
    getDiscoveredVeins: () => ReadonlyArray<unknown>;
  };
  decorations?: {
    getDecorations: () => ReadonlyArray<{ ownerId: number }>;
  };
  diplomacy?: {
    stance: string;
    relation: number;
  };
}

/**
 * Pure evaluator for all 8 campaign missions' live objectives (EN / DE / FR / ES).
 */
export function evaluateCampaignMission(
  missionId: string,
  ctx: CampaignEvalContext,
  locale: Locale = 'en',
): CampaignProgressSnapshot | null {
  const mission = CAMPAIGN_MISSIONS.find((m) => m.id === missionId);
  if (!mission) return null;

  const pBuildings = ctx.economy.buildings.filter(
    (b) => b.ownerId === 1 && b.hp > 0 && b.constructionProgress >= 1.0,
  );
  const enemyCastles = ctx.economy.buildings.filter(
    (b) => b.ownerId === 2 && b.hp > 0 && b.kind === 0, // BuildingType.Castle
  );
  const enemyDefeated = enemyCastles.length === 0;
  const pUnits = ctx.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);

  const defeatLabel: Record<Locale, string> = {
    en: 'Defeat the enemy Castle',
    de: 'Feindliche Burg zerstören',
    fr: 'Détruire le château ennemi',
    es: 'Destruir el castillo enemigo',
  };

  const objectives: CampaignObjectiveStatus[] = [];

  if (missionId === 'm1_romans') {
    const hasSawmill = pBuildings.some((b) => b.kind === 1); // Sawmill
    const hasBarracks = pBuildings.some((b) => b.kind === 16); // Barracks
    objectives.push(
      {
        id: 'm1_sawmill',
        label: { en: 'Build a Sawmill', de: 'Sägewerk bauen', fr: 'Construire une scierie', es: 'Construir un aserradero' }[locale],
        done: hasSawmill,
        progress: hasSawmill ? '1/1' : '0/1',
      },
      {
        id: 'm1_barracks',
        label: { en: 'Build a Barracks', de: 'Kaserne bauen', fr: 'Construire une caserne', es: 'Construir un cuartel' }[locale],
        done: hasBarracks,
        progress: hasBarracks ? '1/1' : '0/1',
      },
    );
  } else if (missionId === 'm2_vikings') {
    const hasMeadBuilding = pBuildings.some((b) => b.kind === 27 || b.kind === 28); // Apiary or MeadMaker
    const mead = ctx.economy.getResource(17); // ResourceType.Mead
    objectives.push(
      {
        id: 'm2_apiary',
        label: { en: 'Build Apiary or Mead Maker', de: 'Imkerei oder Metbrauerei bauen', fr: 'Construire Rucher ou Hydromellerie', es: 'Construir Colmenar o Hidromiel' }[locale],
        done: hasMeadBuilding,
        progress: hasMeadBuilding ? '1/1' : '0/1',
      },
      {
        id: 'm2_mead',
        label: { en: 'Stockpile 8 Mead', de: '8 Met vorrätig halten', fr: 'Stocker 8 Hydromel', es: 'Almacenar 8 Hidromiel' }[locale],
        done: mead >= 8,
        progress: `${Math.min(8, mead)}/8`,
      },
    );
  } else if (missionId === 'm3_mayans') {
    const veins = ctx.geologist.getDiscoveredVeins().length;
    const hasGoldMine = pBuildings.some((b) => b.kind === 61); // GoldMine
    objectives.push(
      {
        id: 'm3_veins',
        label: { en: 'Survey 2 mountain ore veins', de: '2 Erzadern mit Geologe finden', fr: 'Prospecter 2 filons miniers', es: 'Explorar 2 vetas minerales' }[locale],
        done: veins >= 2,
        progress: `${Math.min(2, veins)}/2`,
      },
      {
        id: 'm3_goldmine',
        label: { en: 'Build a Gold Mine', de: 'Goldmine bauen', fr: 'Construire une mine d’or', es: 'Construir una mina de oro' }[locale],
        done: hasGoldMine,
        progress: hasGoldMine ? '1/1' : '0/1',
      },
    );
  } else if (missionId === 'm4_trojans') {
    const hasGardener = pUnits.some((u) => u.kind === 7); // UnitKind.Gardener
    const towers = pBuildings.filter((b) => b.kind === 18 || b.kind === 19).length; // GuardTower / Fortress
    objectives.push(
      {
        id: 'm4_gardener',
        label: { en: 'Recruit a Gardener', de: 'Gärtner rekrutieren', fr: 'Recruter un jardinier', es: 'Reclutar un jardinero' }[locale],
        done: hasGardener,
        progress: hasGardener ? '1/1' : '0/1',
      },
      {
        id: 'm4_towers',
        label: { en: 'Hold 2 Guard Towers / Fortresses', de: '2 Wachtürme / Festungen halten', fr: 'Tenir 2 tours / forteresses', es: 'Mantener 2 torres / fortalezas' }[locale],
        done: towers >= 2,
        progress: `${Math.min(2, towers)}/2`,
      },
    );
  } else if (missionId === 'm5_roman_diplomat') {
    const hasMarket = pBuildings.some((b) => b.kind === BuildingType.Marketplace);
    const gold = ctx.economy.getResource(ResourceType.Gold);
    const allied = ctx.diplomacy?.stance === 'allied';
    const rel = ctx.diplomacy?.relation ?? 20;
    objectives.push(
      {
        id: 'm5_market',
        label: { en: 'Build a Marketplace', de: 'Marktplatz bauen', fr: 'Construire un marché', es: 'Construir un mercado' }[locale],
        done: hasMarket,
        progress: hasMarket ? '1/1' : '0/1',
      },
      {
        id: 'm5_gold',
        label: { en: 'Gather 40 Gold', de: '40 Gold ansammeln', fr: 'Rassembler 40 Or', es: 'Reunir 40 Oro' }[locale],
        done: gold >= 40,
        progress: `${Math.min(40, gold)}/40`,
      },
      {
        id: 'm5_alliance',
        label: { en: 'Forge Full Alliance (80+ Trust)', de: 'Bündnis schließen (80+ Vertrauen)', fr: 'Forger une alliance (80+ Confiance)', es: 'Forjar alianza (80+ Confianza)' }[locale],
        done: allied || enemyDefeated,
        progress: allied ? '✓' : `${Math.min(80, rel)}/80`,
      },
    );
    return { missionId: mission.id, title: mission.title[locale], objectives };
  } else if (missionId === 'm6_viking_monuments') {
    const monuments = (ctx.decorations?.getDecorations() ?? []).filter((d) => d.ownerId === 1).length;
    const soldiers = pUnits.filter((u) => u.canFight()).length;
    objectives.push(
      {
        id: 'm6_soldiers',
        label: { en: 'Field 6 Warriors', de: '6 Krieger aufstellen', fr: 'Aligner 6 guerriers', es: 'Desplegar 6 guerreros' }[locale],
        done: soldiers >= 6,
        progress: `${Math.min(6, soldiers)}/6`,
      },
      {
        id: 'm6_monuments',
        label: { en: 'Erect 5 Viking Monuments', de: '5 Wikinger-Denkmäler errichten', fr: 'Ériger 5 monuments vikings', es: 'Erigir 5 monumentos vikingos' }[locale],
        done: monuments >= 5 || enemyDefeated,
        progress: `${Math.min(5, monuments)}/5`,
      },
    );
    return { missionId: mission.id, title: mission.title[locale], objectives };
  } else if (missionId === 'm7_mayan_treasury') {
    const hasHub = pBuildings.some(
      (b) => b.kind === BuildingType.Marketplace || b.kind === BuildingType.LandingDock,
    );
    const hasLeader = pUnits.some((u) => u.kind === UnitKind.SquadLeader);
    const gold = ctx.economy.getResource(ResourceType.Gold);
    objectives.push(
      {
        id: 'm7_hub',
        label: { en: 'Build Marketplace or Landing Dock', de: 'Marktplatz oder Anlegestelle bauen', fr: 'Construire Marché ou Embarcadère', es: 'Construir Mercado o Muelle' }[locale],
        done: hasHub,
        progress: hasHub ? '1/1' : '0/1',
      },
      {
        id: 'm7_leader',
        label: { en: 'Recruit a Squad Leader', de: 'Hauptmann ausbilden', fr: 'Recruter un chef d’escouade', es: 'Reclutar un capitán' }[locale],
        done: hasLeader,
        progress: hasLeader ? '1/1' : '0/1',
      },
      {
        id: 'm7_gold',
        label: { en: 'Amass 100 Gold Bars', de: '100 Goldbarren sammeln', fr: 'Amasser 100 lingots d’or', es: 'Reunir 100 lingotes de oro' }[locale],
        done: gold >= 100 || enemyDefeated,
        progress: `${Math.min(100, gold)}/100`,
      },
    );
    return { missionId: mission.id, title: mission.title[locale], objectives };
  } else if (missionId === 'm8_trojan_citadel') {
    const hasSiege = pUnits.some((u) => u.kind === UnitKind.WarMachine);
    const soldiers = pUnits.filter((u) => u.canFight()).length;
    objectives.push(
      {
        id: 'm8_siege',
        label: { en: 'Build a War Machine', de: 'Kriegsmaschine bauen', fr: 'Construire une machine de siège', es: 'Construir una máquina de asedio' }[locale],
        done: hasSiege,
        progress: hasSiege ? '1/1' : '0/1',
      },
      {
        id: 'm8_army',
        label: { en: 'Muster 10 Soldiers', de: '10 Soldaten sammeln', fr: 'Rassembler 10 soldats', es: 'Reunir 10 soldados' }[locale],
        done: soldiers >= 10,
        progress: `${Math.min(10, soldiers)}/10`,
      },
    );
  }

  objectives.push({
    id: `${missionId}_victory`,
    label: defeatLabel[locale],
    done: enemyDefeated,
    progress: enemyDefeated ? '✓' : '0/1',
  });

  return {
    missionId: mission.id,
    title: mission.title[locale],
    objectives,
  };
}
