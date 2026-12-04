import { computeFormationOffsets } from '../FormationMath';
import { CAMPAIGN_MISSIONS, evaluateCampaignMission, isMissionUnlocked } from '../CampaignMissions';
import { tBuildingName, tResourceName } from '../../i18n/gameNames';
import { BuildingType, ResourceType } from '../../economy/types';
import { UnitKind } from '../types';

describe('Campaign, Formation Spread & Localized Game Names', () => {
  test('computeFormationOffsets spreads multi-unit squads across distinct tiles inside map bounds', () => {
    const pts = computeFormationOffsets(6, 20, 20, 64, 64);
    expect(pts.length).toBe(6);
    const unique = new Set(pts.map((p) => `${p.x},${p.y}`));
    expect(unique.size).toBe(6);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(1);
      expect(p.x).toBeLessThanOrEqual(62);
    }
  });

  test('8-mission campaign (Acts I & II) unlocks sequentially upon mission completion', () => {
    expect(CAMPAIGN_MISSIONS.length).toBe(8);
    expect(isMissionUnlocked(0, [])).toBe(true);
    expect(isMissionUnlocked(1, [])).toBe(false);
    expect(isMissionUnlocked(1, ['m1_romans'])).toBe(true);
    expect(isMissionUnlocked(4, ['m1_romans', 'm2_vikings', 'm3_mayans', 'm4_trojans'])).toBe(true);
    expect(isMissionUnlocked(7, ['m7_mayan_treasury'])).toBe(true);
    for (const m of CAMPAIGN_MISSIONS) {
      for (const loc of ['en', 'de', 'fr', 'es'] as const) {
        expect(m.title[loc].length).toBeGreaterThan(0);
        expect(m.briefing[loc].length).toBeGreaterThan(0);
      }
    }
  });

  test('evaluates Campaign Act II (Missions 5–8) live objectives accurately', () => {
    const baseCtx = {
      economy: {
        buildings: [
          { ownerId: 1, kind: BuildingType.Marketplace, hp: 100, constructionProgress: 1.0 },
          { ownerId: 2, kind: BuildingType.Castle, hp: 200, constructionProgress: 1.0 },
        ],
        getResource: (r: number) => (r === ResourceType.Gold ? 100 : 0),
      },
      unitManager: {
        getAliveUnits: () => [
          { ownerId: 1, kind: UnitKind.SquadLeader, canFight: () => true },
          { ownerId: 1, kind: UnitKind.WarMachine, canFight: () => true },
        ],
      },
      geologist: { getDiscoveredVeins: () => [] },
      decorations: {
        getDecorations: () => Array.from({ length: 5 }, () => ({ ownerId: 1 })),
      },
      diplomacy: { stance: 'allied', relation: 90 },
    };

    const m5 = evaluateCampaignMission('m5_roman_diplomat', baseCtx, 'en')!;
    expect(m5.objectives.every((o) => o.done)).toBe(true);

    const m6 = evaluateCampaignMission('m6_viking_monuments', baseCtx, 'de')!;
    expect(m6.objectives.find((o) => o.id === 'm6_monuments')?.done).toBe(true);
    expect(m6.objectives.find((o) => o.id === 'm6_soldiers')?.done).toBe(false);

    const m7 = evaluateCampaignMission('m7_mayan_treasury', baseCtx, 'fr')!;
    expect(m7.objectives.every((o) => o.done)).toBe(true);

    const m8 = evaluateCampaignMission('m8_trojan_citadel', baseCtx, 'es')!;
    expect(m8.objectives.find((o) => o.id === 'm8_siege')?.done).toBe(true);
    expect(m8.objectives.find((o) => o.id === 'm8_army')?.done).toBe(false);
  });

  test('tBuildingName and tResourceName return authentic German, French, and Spanish terms', () => {
    expect(tBuildingName(BuildingType.Woodcutter, 'de')).toBe('Holzfällerhütte');
    expect(tBuildingName(BuildingType.Sawmill, 'fr')).toBe('Scierie');
    expect(tBuildingName(BuildingType.Castle, 'es')).toBe('Castillo');
    expect(tResourceName(ResourceType.Planks, 'de')).toBe('Bretter');
    expect(tResourceName(ResourceType.Weapons, 'fr')).toBe('Armes');
    expect(tResourceName(ResourceType.Tools, 'es')).toBe('Herramientas');
  });
});
