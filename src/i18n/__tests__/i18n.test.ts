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

import { BuildingType, ResourceType } from '../../economy/types';
import type { BuildingHealthStatus } from '../../game/BuildCapabilities';
import type { AlertMessageCode, GameAlert } from '../../game/AlertInbox';
import {
  tBuildingName,
  tBuildingStatus,
  tDecorationError,
  tDemolishError,
  tGameAlert,
  tMultiplayerError,
} from '../gameNames';

describe('Settlers IV building names and status localization', () => {
  it('translates the 7 newly mapped buildings and livestock ranches in DE, FR, and ES', () => {
    expect(tBuildingName(BuildingType.Waterworks, 'de')).toBe('Wasserwerk');
    expect(tBuildingName(BuildingType.Butcher, 'de')).toBe('Metzgerei');
    expect(tBuildingName(BuildingType.SheepRanch, 'de')).toBe('Schafzucht');
    expect(tBuildingName(BuildingType.PigRanch, 'de')).toBe('Schweinezucht');
    expect(tBuildingName(BuildingType.GoatRanch, 'de')).toBe('Ziegenzucht');
    expect(tBuildingName(BuildingType.GooseRanch, 'de')).toBe('Gänsezucht');
    expect(tBuildingName(BuildingType.PigRanch, 'fr')).toBe('Porcherie');
    expect(tBuildingName(BuildingType.GoatRanch, 'es')).toBe('Granja de cabras');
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

describe('Game notifications and error toast localization', () => {
  const alertSamples: GameAlert[] = [
    {
      id: 1,
      category: 'economy',
      code: 'mine_depleted',
      params: { x: 12, y: 18 },
      title: 'Mine Vein Depleted!',
      detail: 'Fallback detail',
      x: 12,
      y: 18,
      tick: 20,
      dedupeKey: 'mine-depleted-1',
      read: false,
    },
    {
      id: 2,
      category: 'warfare',
      code: 'enemy_raid',
      params: { count: 6 },
      title: 'Incoming Enemy Raid!',
      detail: 'Fallback detail',
      x: 30,
      y: 40,
      tick: 30,
      dedupeKey: 'enemy-raid-2',
      read: false,
    },
    {
      id: 3,
      category: 'warfare',
      code: 'ceasefire_expired',
      title: 'Ceasefire Expired!',
      detail: 'Fallback detail',
      x: 36,
      y: 36,
      tick: 40,
      dedupeKey: 'ceasefire-expired',
      read: false,
    },
    {
      id: 4,
      category: 'construction',
      code: 'building_complete',
      params: { buildingKind: BuildingType.Woodcutter, x: 15, y: 20 },
      title: 'Woodcutter complete',
      detail: 'Fallback detail',
      x: 15,
      y: 20,
      tick: 50,
      dedupeKey: 'done:4',
      read: false,
    },
    {
      id: 5,
      category: 'warfare',
      code: 'building_under_attack',
      params: { buildingKind: BuildingType.GuardTower, hp: 75, maxHp: 120 },
      title: 'Guard Tower under attack!',
      detail: 'Fallback detail',
      x: 22,
      y: 19,
      tick: 60,
      dedupeKey: 'atk:5',
      read: false,
    },
    {
      id: 6,
      category: 'economy',
      code: 'output_full',
      params: { buildingKind: BuildingType.Sawmill, max: 8 },
      title: 'Sawmill output full (8/8)',
      detail: 'Fallback detail',
      x: 17,
      y: 25,
      tick: 70,
      dedupeKey: 'full:6',
      read: false,
    },
    {
      id: 7,
      category: 'geologist',
      code: 'vein_discovered',
      params: { resourceKind: ResourceType.IronOre, x: 9, y: 11 },
      title: 'Iron Ore vein discovered!',
      detail: 'Fallback detail',
      x: 9,
      y: 11,
      tick: 80,
      dedupeKey: 'vein:9,11',
      read: false,
    },
    {
      id: 8,
      category: 'warfare',
      code: 'tower_captured',
      params: { buildingKind: BuildingType.Fortress, x: 28, y: 31 },
      title: 'Tower Captured!',
      detail: 'Fallback detail',
      x: 28,
      y: 31,
      tick: 90,
      dedupeKey: 'tower-cap-8',
      read: false,
    },
    {
      id: 9,
      category: 'warfare',
      code: 'tower_lost',
      params: { buildingKind: BuildingType.GuardTower, x: 24, y: 14 },
      title: 'Tower Lost!',
      detail: 'Fallback detail',
      x: 24,
      y: 14,
      tick: 100,
      dedupeKey: 'tower-cap-9',
      read: false,
    },
  ];

  test('all 9 AlertMessageCode types translate across EN, DE, FR, ES with no uninterpolated tokens', () => {
    const expectedCodes: AlertMessageCode[] = [
      'mine_depleted',
      'enemy_raid',
      'ceasefire_expired',
      'building_complete',
      'building_under_attack',
      'output_full',
      'vein_discovered',
      'tower_captured',
      'tower_lost',
    ];
    expect(alertSamples.map((a) => a.code)).toEqual(expectedCodes);

    for (const loc of SUPPORTED_LOCALES) {
      for (const sample of alertSamples) {
        const out = tGameAlert(sample, loc);
        expect(out.title.trim().length).toBeGreaterThan(0);
        expect(out.detail.trim().length).toBeGreaterThan(0);
        expect(out.title).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
        expect(out.detail).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      }
    }

    const completeAlert = alertSamples.find((a) => a.code === 'building_complete')!;
    expect(tGameAlert(completeAlert, 'en').title).toBe('Woodcutter complete');
    expect(tGameAlert(completeAlert, 'de').title).toBe('Holzfällerhütte fertiggestellt');
    expect(tGameAlert(completeAlert, 'fr').title).toBe('Cabane de bûcheron terminé');
    expect(tGameAlert(completeAlert, 'es').title).toBe('Cabaña de leñador completado');

    const veinAlert = alertSamples.find((a) => a.code === 'vein_discovered')!;
    expect(tGameAlert(veinAlert, 'de').title).toBe('Eisenerz-Ader entdeckt!');
    expect(tGameAlert(alertSamples.find((a) => a.code === 'enemy_raid')!, 'de').title).toBe('Feindlicher Überfall!');
    expect(tGameAlert(alertSamples.find((a) => a.code === 'tower_captured')!, 'de').title).toBe('Turm erobert!');
  });

  test('falls back cleanly when alert.code is omitted', () => {
    const legacyAlert: GameAlert = {
      id: 99,
      category: 'warfare',
      title: 'Custom Alert',
      detail: 'Legacy message',
      x: 5,
      y: 6,
      tick: 10,
      dedupeKey: 'legacy',
      read: false,
    };
    expect(tGameAlert(legacyAlert, 'de')).toEqual({
      title: 'Custom Alert',
      detail: 'Legacy message',
    });
  });

  test('localizes decoration, demolish, and multiplayer relay errors across all 4 locales', () => {
    for (const loc of SUPPORTED_LOCALES) {
      expect(tDecorationError('outside_territory', undefined, 'fallback', loc)).not.toBe('fallback');
      expect(
        tDecorationError('insufficient_resources', { planks: 2, stone: 3, gold: 1 }, 'fallback', loc),
      ).toContain('2');
      expect(tDemolishError('last_castle', 'fallback', loc)).not.toBe('fallback');
      expect(tMultiplayerError('Room "K7MP" not found.', loc)).toContain('K7MP');
      expect(tMultiplayerError('Room "K7MP" is already in progress.', loc)).toContain('K7MP');
      expect(tMultiplayerError('Room "K7MP" is full (4/4 players).', loc)).toContain('K7MP');
      expect(tMultiplayerError('Cannot connect to couch relay (ws://localhost:8080)', loc)).toContain(
        'ws://localhost:8080',
      );
    }

    expect(tDecorationError('outside_territory', undefined, 'fallback', 'de')).toBe(
      'Denkmal muss im eigenen Gebiet stehen',
    );
    expect(tDemolishError('last_castle', 'fallback', 'de')).toBe('Letzte Burg kann nicht abgerissen werden');
    expect(tMultiplayerError('Room "ABCD" not found.', 'de')).toBe('Raum „ABCD“ nicht gefunden.');
    expect(tMultiplayerError('Unmapped server error', 'de')).toBe('Unmapped server error');
  });
});
