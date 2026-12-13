import { detectLocale } from '../detectLocale';
import { TRANSLATIONS, EN_TRANSLATIONS, TranslationKey } from '../translations';
import { SUPPORTED_LOCALES } from '../types';
import { tUnitName, tUnitRole, tUnitState } from '../gameNames';
import { UnitKind, UnitState } from '../../game/types';

describe('Internationalization (EN / DE / FR / ES)', () => {
  test('all 4 locales contain 100% of English keys with non-empty strings', () => {
    const baseKeys = Object.keys(EN_TRANSLATIONS) as TranslationKey[];
    expect(baseKeys.length).toBeGreaterThan(80);
    for (const loc of SUPPORTED_LOCALES) {
      const dict = TRANSLATIONS[loc];
      for (const key of baseKeys) {
        expect(typeof dict[key]).toBe('string');
        expect(dict[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  test('unit names, roles, and states are localized across all 4 locales', () => {
    const roles = ['Carrier', 'Digger', 'Builder', 'Worker', 'Pioneer', 'Soldier', 'Idle'];
    for (const loc of SUPPORTED_LOCALES) {
      expect(tUnitName(UnitKind.Settler, loc).length).toBeGreaterThan(0);
      expect(tUnitName(UnitKind.Swordsman, loc).length).toBeGreaterThan(0);
      expect(tUnitState(UnitState.Working, loc).length).toBeGreaterThan(0);
      for (const r of roles) {
        expect(tUnitRole(r, loc).length).toBeGreaterThan(0);
      }
    }
    expect(tUnitName(UnitKind.Settler, 'de')).toBe('Siedler');
    expect(tUnitRole('Carrier', 'de')).toBe('Träger');
    expect(tUnitState(UnitState.Working, 'de')).toBe('Arbeitet');
  });

  test('detectLocale respects saved override, browser languages, and falls back to en', () => {
    expect(detectLocale('de', ['en-US'])).toBe('de');
    expect(detectLocale(null, ['de-DE', 'en-US'])).toBe('de');
    expect(detectLocale(null, ['fr-CA'])).toBe('fr');
    expect(detectLocale(null, ['es-MX'])).toBe('es');
    expect(detectLocale(null, ['ja-JP', 'ko-KR'])).toBe('en');
    expect(detectLocale(undefined, undefined)).toBe('en');
  });
});

import { BuildingType } from '../../economy/types';
import type { BuildingHealthStatus } from '../../game/BuildCapabilities';
import { tBuildingName, tBuildingStatus } from '../gameNames';

describe('Settlers IV building names and status localization', () => {
  it('translates the 7 newly mapped buildings in DE, FR, and ES', () => {
    expect(tBuildingName(BuildingType.Waterworks, 'de')).toBe('Wasserwerk');
    expect(tBuildingName(BuildingType.Butcher, 'de')).toBe('Metzgerei');
    expect(tBuildingName(BuildingType.Marketplace, 'de')).toBe('Marktplatz');
    expect(tBuildingName(BuildingType.Slaughterhouse, 'fr')).toBe('Abattoir');
    expect(tBuildingName(BuildingType.WeaponFoundry, 'fr')).toBe("Fonderie d'armes");
    expect(tBuildingName(BuildingType.Storehouse, 'es')).toBe('Almacén');
    expect(tBuildingName(BuildingType.SulfurMine, 'es')).toBe('Mina de azufre');
  });

  it('localizes all 9 BuildingHealthStatus values across EN, DE, FR, and ES', () => {
    const statuses: BuildingHealthStatus[] = [
      'building',
      'paused',
      'target_met',
      'no_tool',
      'no_worker',
      'no_garrison',
      'full',
      'no_inputs',
      'working',
    ];
    for (const locale of ['en', 'de', 'fr', 'es'] as const) {
      for (const s of statuses) {
        const label = tBuildingStatus(s, locale);
        expect(typeof label).toBe('string');
        expect(label.length).toBeGreaterThan(0);
      }
    }
    expect(tBuildingStatus('working', 'de')).not.toBe(tBuildingStatus('working', 'en'));
  });
});
