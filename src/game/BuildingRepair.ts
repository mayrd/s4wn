/**
 * S4WN v2 — Building Repair Mechanics (Babylon-free)
 *
 * Allows players to repair damaged completed buildings (Castles, Guard Towers,
 * Fortresses, workshops) for a proportional Planks & Stone cost capped at 50%
 * of base build cost (minimum 1 Plank).
 */

import { buildCost, ResourceType } from '../economy/types';
import { BuildingData, Economy } from './Economy';

export interface RepairCostItem {
  resource: ResourceType;
  amount: number;
}

export interface RepairResult {
  ok: boolean;
  healed: number;
  cost: RepairCostItem[];
  reason?: string;
}

/**
 * Compute proportional Planks/Stone repair cost for a damaged building.
 * Returns empty array if building is undamaged or destroyed.
 */
export function computeRepairCost(building: BuildingData): RepairCostItem[] {
  if (building.hp <= 0 || building.maxHp <= 0 || building.hp >= building.maxHp) {
    return [];
  }
  const missingRatio = Math.max(0, Math.min(1, (building.maxHp - building.hp) / building.maxHp));
  const base = buildCost(building.kind);
  const cost: RepairCostItem[] = [];

  for (const item of base) {
    const maxCap = Math.max(1, Math.ceil(item.amount * 0.5));
    const scaled = Math.min(maxCap, Math.ceil(item.amount * 0.5 * missingRatio));
    if (scaled > 0) {
      cost.push({ resource: item.resource, amount: scaled });
    }
  }

  if (cost.length === 0) {
    cost.push({ resource: ResourceType.Planks, amount: 1 });
  }
  return cost;
}

/**
 * Validate and execute an instant building repair for `ownerId`.
 */
export function executeBuildingRepair(
  economy: Economy,
  buildingIndex: number,
  ownerId: number,
): RepairResult {
  const building = economy.getBuilding(buildingIndex);
  if (!building || building.hp <= 0) {
    return { ok: false, healed: 0, cost: [], reason: 'Building not found' };
  }
  if (building.ownerId !== ownerId) {
    return { ok: false, healed: 0, cost: [], reason: 'Cannot repair enemy building' };
  }
  if (building.constructionProgress < 1.0) {
    return { ok: false, healed: 0, cost: [], reason: 'Building is still under construction' };
  }
  if (building.hp >= building.maxHp) {
    return { ok: false, healed: 0, cost: [], reason: 'Building is already at full health' };
  }

  const cost = computeRepairCost(building);
  for (const c of cost) {
    if (economy.getResource(c.resource) < c.amount) {
      return { ok: false, healed: 0, cost, reason: 'Insufficient materials for repair' };
    }
  }

  for (const c of cost) {
    economy.removeResource(c.resource, c.amount);
  }

  const healed = building.maxHp - building.hp;
  building.hp = building.maxHp;
  return { ok: true, healed, cost };
}
