import { computeWareFlowLinks, getChainsForNation } from '../ProductionChains';
import { BuildingData } from '../Economy';
import { BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../../economy/types';

function makeBuilding(index: number, kind: BuildingType, x: number, y: number, ownerId = 1): BuildingData {
  const hp = maxHp(kind);
  return {
    index,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress: 1.0,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
  };
}

describe('ProductionChains & Ware-Flow Analyzer (Track 3)', () => {
  test('filters nation-specific divine and livestock meat chains cleanly', () => {
    const romanChains = getChainsForNation('romans');
    expect(romanChains.some((c) => c.id === 'divine_romans')).toBe(true);
    expect(romanChains.some((c) => c.id === 'divine_vikings')).toBe(false);
    expect(romanChains.some((c) => c.id === 'meat_romans')).toBe(true);
    expect(romanChains.some((c) => c.id === 'meat_vikings')).toBe(false);

    const vikingChains = getChainsForNation('vikings');
    expect(vikingChains.some((c) => c.id === 'divine_vikings')).toBe(true);
    expect(vikingChains.some((c) => c.id === 'meat_vikings')).toBe(true);
    expect(vikingChains.some((c) => c.id === 'timber')).toBe(true);
  });

  test('computes producer -> consumer Ware-Flow links for Timber, Bread and Meat chains', () => {
    const buildings: BuildingData[] = [
      makeBuilding(1, BuildingType.Woodcutter, 10, 10, 1),
      makeBuilding(2, BuildingType.Sawmill, 14, 10, 1),
      makeBuilding(3, BuildingType.Farm, 20, 12, 1),
      makeBuilding(4, BuildingType.Mill, 23, 12, 1),
      makeBuilding(5, BuildingType.Waterworks, 24, 15, 1),
      makeBuilding(6, BuildingType.Bakery, 26, 13, 1),
      makeBuilding(8, BuildingType.SheepRanch, 22, 16, 1),
      makeBuilding(9, BuildingType.Butcher, 25, 18, 1),
      // Enemy building ignored
      makeBuilding(7, BuildingType.Woodcutter, 13, 10, 2),
    ];

    const links = computeWareFlowLinks(buildings, 1);
    // Woodcutter(1) -> Sawmill(2)
    expect(links.some((l) => l.fromIndex === 1 && l.toIndex === 2 && l.resource === ResourceType.Wood)).toBe(true);
    // Farm(3) -> Mill(4)
    expect(links.some((l) => l.fromIndex === 3 && l.toIndex === 4 && l.resource === ResourceType.Grain)).toBe(true);
    // Mill(4) -> Bakery(6) & Waterworks(5) -> Bakery(6)
    expect(links.some((l) => l.fromIndex === 4 && l.toIndex === 6 && l.resource === ResourceType.Flour)).toBe(true);
    expect(links.some((l) => l.fromIndex === 5 && l.toIndex === 6 && l.resource === ResourceType.Water)).toBe(true);
    // Farm(3) + Waterworks(5) -> SheepRanch(8) -> Butcher(9)
    expect(links.some((l) => l.fromIndex === 3 && l.toIndex === 8 && l.resource === ResourceType.Grain)).toBe(true);
    expect(links.some((l) => l.fromIndex === 5 && l.toIndex === 8 && l.resource === ResourceType.Water)).toBe(true);
    expect(links.some((l) => l.fromIndex === 8 && l.toIndex === 9 && l.resource === ResourceType.Livestock)).toBe(true);
    // Never links enemy buildings
    expect(links.some((l) => l.fromIndex === 7 || l.toIndex === 7)).toBe(false);
  });
});
