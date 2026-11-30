import {
  getExplorerTranslations,
  resolveExplorerBuildingType,
  resolveExplorerNation,
} from '../ExplorerTranslations';
import { BuildingType } from '../../economy/types';
import {
  MODEL_CATALOG,
  RESOURCE_MODEL_CATALOG,
  NATURE_MODEL_CATALOG,
  SPECIALIST_MODEL_CATALOG,
  SHIP_AND_PROP_CATALOG,
} from '../../app/AssetManifest';

describe('ExplorerTranslations', () => {
  it('resolves EN/DE/FR/ES translations for buildings, resources, units, specialists, ships & city props', () => {
    const wc = getExplorerTranslations('romans-woodcutter', 'Roman Woodcutter');
    expect(wc.en).toContain('Woodcutter');
    expect(wc.de).toContain('Holzfällerhütte');
    expect(wc.fr).toContain('Cabane de bûcheron');
    expect(wc.es).toContain('Cabaña de leñador');

    const wood = getExplorerTranslations('resource-wood', 'Wood');
    expect(wood).toEqual({ en: 'Wood', de: 'Holz', fr: 'Bois', es: 'Madera' });

    const pine = getExplorerTranslations('nature-pine_tree', 'Sculpted Pine Tree');
    expect(pine.de).toContain('Nadelbaum');
    expect(pine.fr).toContain('Pin');
    expect(pine.es).toContain('Pino');

    const geo = getExplorerTranslations('specialist-geologist', 'Geologist');
    expect(geo).toEqual({ en: 'Geologist', de: 'Geologe', fr: 'Géologue', es: 'Geólogo' });

    const warship = getExplorerTranslations('ship-warship', 'Twin-Masted War Galleon (.glb)');
    expect(warship.de).toContain('Kriegsgaleone');
    expect(warship.fr).toContain('Galion');
    expect(warship.es).toContain('Galeón');
  });

  it('resolves BuildingType and Nation cleanly including _v2 architectural variants', () => {
    expect(resolveExplorerBuildingType('romans-woodcutter-v2')).toBe(BuildingType.Woodcutter);
    expect(resolveExplorerBuildingType('vikings-apiary')).toBe(BuildingType.Apiary);
    expect(resolveExplorerBuildingType('dark-dark_temple')).toBe(BuildingType.DarkTemple);
    expect(resolveExplorerNation('mayans-castle')).toBe('mayans');
    expect(resolveExplorerNation('nature-pine_tree')).toBe('romans');
  });

  it('provides non-empty localized labels for every cataloged GLB model across all 4 locales', () => {
    const all = [
      ...MODEL_CATALOG.map(m => ({ id: m.id, label: m.label })),
      ...RESOURCE_MODEL_CATALOG.map(m => ({ id: m.id, label: m.label })),
      ...NATURE_MODEL_CATALOG.map(m => ({ id: m.id, label: m.label })),
      ...SPECIALIST_MODEL_CATALOG.map(m => ({ id: m.id, label: m.label })),
      ...SHIP_AND_PROP_CATALOG.map(m => ({ id: m.id, label: m.label })),
    ];
    for (const item of all) {
      const tr = getExplorerTranslations(item.id, item.label);
      expect(tr.en.length).toBeGreaterThan(0);
      expect(tr.de.length).toBeGreaterThan(0);
      expect(tr.fr.length).toBeGreaterThan(0);
      expect(tr.es.length).toBeGreaterThan(0);
    }
  });
});
