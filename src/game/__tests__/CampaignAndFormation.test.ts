import { computeFormationOffsets } from '../FormationMath';
import { CAMPAIGN_MISSIONS, isMissionUnlocked } from '../CampaignMissions';
import { tBuildingName, tResourceName } from '../../i18n/gameNames';
import { BuildingType, ResourceType } from '../../economy/types';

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

  test('4-mission campaign unlocks sequentially upon mission completion', () => {
    expect(CAMPAIGN_MISSIONS.length).toBe(4);
    expect(isMissionUnlocked(0, [])).toBe(true);
    expect(isMissionUnlocked(1, [])).toBe(false);
    expect(isMissionUnlocked(1, ['m1_romans'])).toBe(true);
    expect(isMissionUnlocked(3, ['m1_romans', 'm2_vikings', 'm3_mayans'])).toBe(true);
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
