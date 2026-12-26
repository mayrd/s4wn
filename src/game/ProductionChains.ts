/**
 * S4WN v2 — Production Chain Encyclopedia & Live Ware-Flow Link Analyzer
 *
 * Pure simulation module (zero Babylon.js imports).
 * Provides:
 * - Authoritative Settlers IV production chains (BASE.md) for the in-game Encyclopedia
 * - Live settlement Ware-Flow Link computation connecting active producers to consumers
 */

import { BuildingType, ResourceType, buildingInputs, buildingOutputs } from '../economy/types';
import { PlayableNation } from '../app/AssetManifest';
import { BuildingData } from './Economy';

export interface ChainStep {
  building: BuildingType;
  inputs: ResourceType[];
  outputs: ResourceType[];
}

export interface ProductionChainDef {
  id: string;
  title: string;
  icon: string;
  accent: string;
  nation?: PlayableNation;
  steps: ChainStep[];
}

export interface WareFlowLink {
  fromIndex: number;
  toIndex: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  resource: ResourceType;
  colorHex: string;
}

export const PRODUCTION_CHAINS: readonly ProductionChainDef[] = [
  {
    id: 'timber',
    title: 'Timber & Construction',
    icon: '🪵',
    accent: '#c58b4e',
    steps: [
      { building: BuildingType.Woodcutter, inputs: [], outputs: [ResourceType.Wood] },
      { building: BuildingType.Sawmill, inputs: [ResourceType.Wood], outputs: [ResourceType.Planks] },
      { building: BuildingType.Stonecutter, inputs: [], outputs: [ResourceType.Stone] },
    ],
  },
  {
    id: 'bread',
    title: 'Bread Food Chain',
    icon: '🍞',
    accent: '#e6b85c',
    steps: [
      { building: BuildingType.Farm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.Waterworks, inputs: [], outputs: [ResourceType.Water] },
      { building: BuildingType.Mill, inputs: [ResourceType.Grain], outputs: [ResourceType.Flour] },
      { building: BuildingType.Bakery, inputs: [ResourceType.Flour, ResourceType.Water], outputs: [ResourceType.Bread] },
    ],
  },
  {
    id: 'meat_romans',
    title: 'Sheep & Meat Chain',
    icon: '🥩',
    accent: '#e57373',
    nation: 'romans',
    steps: [
      { building: BuildingType.Farm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.Waterworks, inputs: [], outputs: [ResourceType.Water] },
      { building: BuildingType.SheepRanch, inputs: [ResourceType.Grain, ResourceType.Water], outputs: [ResourceType.Livestock] },
      { building: BuildingType.Butcher, inputs: [ResourceType.Livestock], outputs: [ResourceType.Meat] },
    ],
  },
  {
    id: 'meat_vikings',
    title: 'Pig & Meat Chain',
    icon: '🥩',
    accent: '#e57373',
    nation: 'vikings',
    steps: [
      { building: BuildingType.Farm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.Waterworks, inputs: [], outputs: [ResourceType.Water] },
      { building: BuildingType.PigRanch, inputs: [ResourceType.Grain, ResourceType.Water], outputs: [ResourceType.Livestock] },
      { building: BuildingType.Butcher, inputs: [ResourceType.Livestock], outputs: [ResourceType.Meat] },
    ],
  },
  {
    id: 'meat_mayans',
    title: 'Goat & Meat Chain',
    icon: '🥩',
    accent: '#e57373',
    nation: 'mayans',
    steps: [
      { building: BuildingType.Farm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.Waterworks, inputs: [], outputs: [ResourceType.Water] },
      { building: BuildingType.GoatRanch, inputs: [ResourceType.Grain, ResourceType.Water], outputs: [ResourceType.Livestock] },
      { building: BuildingType.Butcher, inputs: [ResourceType.Livestock], outputs: [ResourceType.Meat] },
    ],
  },
  {
    id: 'meat_trojans',
    title: 'Goose & Meat Chain',
    icon: '🥩',
    accent: '#e57373',
    nation: 'trojans',
    steps: [
      { building: BuildingType.Farm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.Waterworks, inputs: [], outputs: [ResourceType.Water] },
      { building: BuildingType.GooseRanch, inputs: [ResourceType.Grain, ResourceType.Water], outputs: [ResourceType.Livestock] },
      { building: BuildingType.Butcher, inputs: [ResourceType.Livestock], outputs: [ResourceType.Meat] },
    ],
  },
  {
    id: 'iron_arms',
    title: 'Iron, Tools & Weapons',
    icon: '⚔️',
    accent: '#90a4ae',
    steps: [
      { building: BuildingType.IronOreMine, inputs: [], outputs: [ResourceType.IronOre] },
      { building: BuildingType.CoalMine, inputs: [], outputs: [ResourceType.Coal] },
      { building: BuildingType.IronSmelter, inputs: [ResourceType.IronOre, ResourceType.Coal], outputs: [ResourceType.IronIngots] },
      { building: BuildingType.Weaponsmith, inputs: [ResourceType.IronIngots, ResourceType.Coal], outputs: [ResourceType.Weapons] },
      { building: BuildingType.Toolsmith, inputs: [ResourceType.IronIngots, ResourceType.Coal], outputs: [ResourceType.Tools] },
    ],
  },
  {
    id: 'gold',
    title: 'Gold & Combat Strength',
    icon: '🪙',
    accent: '#ffd54f',
    steps: [
      { building: BuildingType.GoldMine, inputs: [], outputs: [ResourceType.Gold] },
      { building: BuildingType.GoldSmelter, inputs: [ResourceType.Gold, ResourceType.Coal], outputs: [ResourceType.Gold] },
    ],
  },
  {
    id: 'beer',
    title: 'Beer & Soldier Promotions',
    icon: '🍺',
    accent: '#f5b963',
    steps: [
      { building: BuildingType.Farm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.Waterworks, inputs: [], outputs: [ResourceType.Water] },
      { building: BuildingType.Brewery, inputs: [ResourceType.Grain, ResourceType.Water], outputs: [ResourceType.Beer] },
    ],
  },
  {
    id: 'divine_romans',
    title: 'Roman Wine Medicine',
    icon: '🍷',
    accent: '#ce93d8',
    nation: 'romans',
    steps: [
      { building: BuildingType.Vineyard, inputs: [], outputs: [ResourceType.Wine] },
      { building: BuildingType.GuardTower, inputs: [ResourceType.Wine], outputs: [] },
    ],
  },
  {
    id: 'divine_vikings',
    title: 'Viking Mead Medicine',
    icon: '🍯',
    accent: '#ffb74d',
    nation: 'vikings',
    steps: [
      { building: BuildingType.Apiary, inputs: [], outputs: [ResourceType.Honey] },
      { building: BuildingType.MeadMaker, inputs: [ResourceType.Honey], outputs: [ResourceType.Mead] },
      { building: BuildingType.GuardTower, inputs: [ResourceType.Mead], outputs: [] },
    ],
  },
  {
    id: 'divine_mayans',
    title: 'Mayan Tequila Medicine',
    icon: '🌵',
    accent: '#80cbc4',
    nation: 'mayans',
    steps: [
      { building: BuildingType.AgaveFarm, inputs: [], outputs: [ResourceType.Agave] },
      { building: BuildingType.Distillery, inputs: [ResourceType.Agave, ResourceType.Water], outputs: [ResourceType.Tequila] },
      { building: BuildingType.GuardTower, inputs: [ResourceType.Tequila], outputs: [] },
    ],
  },
  {
    id: 'divine_trojans',
    title: 'Trojan Oil & Mana',
    icon: '🌻',
    accent: '#fff176',
    nation: 'trojans',
    steps: [
      { building: BuildingType.TrojanFarm, inputs: [], outputs: [ResourceType.Grain] },
      { building: BuildingType.OilPress, inputs: [ResourceType.Grain], outputs: [ResourceType.Wine] },
      { building: BuildingType.SmallTemple, inputs: [ResourceType.Wine], outputs: [] },
    ],
  },
];

export function getChainsForNation(nation: PlayableNation): ProductionChainDef[] {
  return PRODUCTION_CHAINS.filter((c) => !c.nation || c.nation === nation);
}

function resourceColorHex(r: ResourceType): string {
  switch (r) {
    case ResourceType.Wood:
    case ResourceType.Planks:
      return '#c88c4b';
    case ResourceType.Stone:
      return '#b0bec5';
    case ResourceType.Grain:
    case ResourceType.Flour:
    case ResourceType.Bread:
      return '#f6c85f';
    case ResourceType.Livestock:
      return '#e8a87c';
    case ResourceType.Meat:
      return '#e57373';
    case ResourceType.IronOre:
    case ResourceType.IronIngots:
    case ResourceType.Weapons:
    case ResourceType.Tools:
      return '#78b7e6';
    case ResourceType.Coal:
      return '#9e9e9e';
    case ResourceType.Gold:
      return '#ffd54f';
    case ResourceType.Water:
      return '#4fc3f7';
    case ResourceType.Agave:
      return '#66b2a3';
    case ResourceType.Tequila:
      return '#f2a65a';
    case ResourceType.Honey:
    case ResourceType.Mead:
      return '#ffb74d';
    default:
      return '#ce93d8';
  }
}

/**
 * Compute live producer -> consumer ware-flow links for a player's completed buildings.
 * Each consumer connects to the nearest active producer of each required input resource.
 */
export function computeWareFlowLinks(
  buildings: ReadonlyArray<BuildingData>,
  ownerId = 1,
): WareFlowLink[] {
  const mine = buildings.filter(
    (b) => b.ownerId === ownerId && b.hp > 0 && b.constructionProgress >= 1.0,
  );
  const links: WareFlowLink[] = [];
  const seen = new Set<string>();

  for (const consumer of mine) {
    const inputs = buildingInputs(consumer.kind);
    if (inputs.length === 0) continue;

    for (const inp of inputs) {
      let bestProducer: BuildingData | null = null;
      let bestDist = Infinity;

      for (const prod of mine) {
        if (prod.index === consumer.index) continue;
        const outs = buildingOutputs(prod.kind);
        if (!outs.some((o) => o.resource === inp.resource)) continue;
        const d = Math.hypot(prod.x - consumer.x, prod.y - consumer.y);
        if (d < bestDist) {
          bestDist = d;
          bestProducer = prod;
        }
      }

      if (bestProducer) {
        const key = `${bestProducer.index}->${consumer.index}:${inp.resource}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({
            fromIndex: bestProducer.index,
            toIndex: consumer.index,
            fromX: bestProducer.x,
            fromY: bestProducer.y,
            toX: consumer.x,
            toY: consumer.y,
            resource: inp.resource,
            colorHex: resourceColorHex(inp.resource),
          });
        }
      }
    }
  }

  return links;
}
