/**
 * S4WN v2 — Goods Distribution & Priority Controller (Pure Simulation)
 *
 * Classic Settlers IV goods distribution priorities (1..5) per consumer building
 * type so players can direct Coal, Iron, Grain, Wood, and Planks to their
 * highest-priority workshops.
 */

import { BuildingType, ResourceType } from '../economy/types';

export interface DistributionRule {
  resource: ResourceType;
  building: BuildingType;
  label: string;
  priority: number; // 1 (low) to 5 (high)
}

const DEFAULT_RULES: DistributionRule[] = [
  { resource: ResourceType.Wood, building: BuildingType.Sawmill, label: 'Wood → Sawmill', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.IronSmelter, label: 'Coal → Iron Smelter', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.GoldSmelter, label: 'Coal → Gold Smelter', priority: 3 },
  { resource: ResourceType.Coal, building: BuildingType.Weaponsmith, label: 'Coal → Weaponsmith', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.Toolsmith, label: 'Coal → Toolsmith', priority: 3 },
  { resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith, label: 'Iron → Weaponsmith', priority: 4 },
  { resource: ResourceType.IronIngots, building: BuildingType.Toolsmith, label: 'Iron → Toolsmith', priority: 3 },
  { resource: ResourceType.Grain, building: BuildingType.Mill, label: 'Grain → Mill', priority: 4 },
  { resource: ResourceType.Flour, building: BuildingType.Bakery, label: 'Flour → Bakery', priority: 4 },
];

export class EconomyDistribution {
  private rules: DistributionRule[];

  constructor() {
    this.rules = DEFAULT_RULES.map((r) => ({ ...r }));
  }

  getRules(): DistributionRule[] {
    return this.rules.map((r) => ({ ...r }));
  }

  setPriority(resource: ResourceType, building: BuildingType, priority: number): void {
    const clamped = Math.max(1, Math.min(5, Math.round(priority)));
    const rule = this.rules.find((r) => r.resource === resource && r.building === building);
    if (rule) {
      rule.priority = clamped;
    } else {
      this.rules.push({
        resource,
        building,
        label: `Res ${resource} → Bldg ${building}`,
        priority: clamped,
      });
    }
  }

  getPriority(resource: ResourceType, building: BuildingType): number {
    const rule = this.rules.find((r) => r.resource === resource && r.building === building);
    return rule ? rule.priority : 3;
  }
}
