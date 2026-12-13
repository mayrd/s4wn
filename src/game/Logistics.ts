import { ResourceType } from '../economy/types';

export interface ResourceItem {
  id: number;
  type: ResourceType;
  x: number;
  y: number;
  isReserved: boolean; // True if a carrier is on the way to pick this up
}

export interface ResourceDemand {
  buildingIndex: number;
  type: ResourceType;
  amount: number;
  x: number;
  y: number;
  /** Whether this is a StorageYard (central storage) demand */
  isStorageYard?: boolean;
  /** Whether this is a construction site material demand (highest urgency) */
  isConstruction?: boolean;
  /** Optional minimum squared distance from demand to item (prevents pickup loops) */
  minItemDistSq?: number;
  /** Optional Goods Distribution priority (1=low..6=construction, default 3) */
  priority?: number;
}

/** Maximum items per tile at StorageYards (8-stack logistics pattern) */
export const STORAGE_YARD_STACK_LIMIT = 8;

export class LogisticsManager {
  private items: ResourceItem[] = [];
  private nextItemId: number = 1;
  private demands: ResourceDemand[] = [];
  /** StorageYard positions for priority routing */
  private storageYardPositions: Array<{ x: number; y: number }> = [];
  /** Round-robin offset so equal-priority consumer buildings share carriers fairly */
  private rrCursor = 0;

  spawnItem(type: ResourceType, x: number, y: number, force = false): ResourceItem | null {
    // Check stack limit - if at or above limit, find adjacent tile for overflow
    if (!force) {
      const stackCount = this.getStackCountAt(x, y);
      if (stackCount >= STORAGE_YARD_STACK_LIMIT) {
        // Find adjacent tile for overflow
        const adjacentPos = this.findAdjacentEmptyTile(x, y);
        if (adjacentPos) {
          return this.spawnItem(type, adjacentPos.x, adjacentPos.y, true);
        }
        // No space available, return null (item discarded)
        return null;
      }
    }

    const item = {
      id: this.nextItemId++,
      type,
      x,
      y,
      isReserved: false,
    };
    this.items.push(item);
    return item;
  }

  removeItem(id: number): boolean {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx !== -1) {
      this.items.splice(idx, 1);
      return true;
    }
    return false;
  }

  getItems(): ResourceItem[] {
    return [...this.items];
  }

  /** Get number of items at a specific tile position */
  getStackCountAt(x: number, y: number): number {
    return this.items.filter(item => item.x === x && item.y === y).length;
  }

  /** Count loose items within `radius` of (x, y) (covers both hut center and front-door stockpile). */
  getStackCountNear(x: number, y: number, radius = 1.8): number {
    const r2 = radius * radius;
    let count = 0;
    for (const item of this.items) {
      const dx = item.x - x;
      const dy = item.y - y;
      if (dx * dx + dy * dy <= r2) count++;
    }
    return count;
  }

  /** Find adjacent tile with room for more items */
  private findAdjacentEmptyTile(centerX: number, centerY: number): { x: number; y: number } | null {
    const offsets = [
      [0, 1], [1, 0], [0, -1], [-1, 0], // Cardinal
      [1, 1], [-1, 1], [1, -1], [-1, -1], // Diagonal
    ];
    for (const [dx, dy] of offsets) {
      const x = centerX + dx;
      const y = centerY + dy;
      if (this.getStackCountAt(x, y) < STORAGE_YARD_STACK_LIMIT) {
        return { x, y };
      }
    }
    return null;
  }

  getUnreservedItem(type: ResourceType, nearX: number, nearY: number): ResourceItem | null {
    let bestItem: ResourceItem | null = null;
    let bestDistSq = Infinity;

    for (const item of this.items) {
      if (item.type === type && !item.isReserved) {
        const dx = item.x - nearX;
        const dy = item.y - nearY;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestItem = item;
        }
      }
    }
    return bestItem;
  }

  // ── StorageYard Registration ──────────────────────────────────

  /** Register a StorageYard position for priority routing */
  registerStorageYard(x: number, y: number): void {
    this.storageYardPositions.push({ x, y });
  }

  /** Unregister a StorageYard position */
  unregisterStorageYard(x: number, y: number): void {
    const idx = this.storageYardPositions.findIndex(p => p.x === x && p.y === y);
    if (idx !== -1) {
      this.storageYardPositions.splice(idx, 1);
    }
  }

  /** Get all registered StorageYard positions */
  getStorageYardPositions(): Array<{ x: number; y: number }> {
    return [...this.storageYardPositions];
  }

  // ── Demand Tracking ──────────────────────────────────

  registerDemand(
    buildingIndex: number,
    type: ResourceType,
    amount: number,
    x: number,
    y: number,
    isStorageYard = false,
    minItemDistSq = 0,
    priority = 3,
    isConstruction = false,
  ): void {
    this.demands.push({
      buildingIndex,
      type,
      amount,
      x,
      y,
      isStorageYard,
      isConstruction,
      minItemDistSq,
      priority,
    });
  }

  clearDemands(): void {
    this.demands = [];
  }

  /** Remove pending demands for a specific building (and optionally a specific resource type). */
  removeDemand(buildingIndex: number, type?: ResourceType): void {
    this.demands = this.demands.filter(
      (d) => !(d.buildingIndex === buildingIndex && (type === undefined || d.type === type)),
    );
  }

  getDemands(): ResourceDemand[] {
    return [...this.demands];
  }

  /**
   * Find an unreserved item that matches any demand and return both:
   * - Tier 1: Construction sites (new buildings always receive planks & stone first)
   * - Tier 2: Production workshops (e.g. Woodcutter -> Sawmill) sorted by Goods Distribution
   *           priority with round-robin fairness so active workshops are never starved
   * - Tier 3: StorageYard demands (centralized 8-stack overflow sink once workshops are supplied)
   */
  matchDemand(
    predicate?: (demand: ResourceDemand) => boolean,
    itemFilter?: (item: ResourceItem, demand: ResourceDemand) => boolean,
  ): { demand: ResourceDemand; item: ResourceItem } | null {
    const findItemFor = (demand: ResourceDemand): ResourceItem | null => {
      const minSq = demand.minItemDistSq ?? 0;
      let bestItem: ResourceItem | null = null;
      let bestDistSq = Infinity;
      for (const item of this.items) {
        if (item.type !== demand.type || item.isReserved) continue;
        if (itemFilter && !itemFilter(item, demand)) continue;
        const dx = item.x - demand.x;
        const dy = item.y - demand.y;
        const distSq = dx * dx + dy * dy;
        if (minSq > 0 && distSq < minSq) continue;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestItem = item;
        }
      }
      return bestItem;
    };

    // Tier 1: Construction site material deliveries (High-Priority sites first)
    const constructionDemands = this.demands
      .filter(d => d.isConstruction && (!predicate || predicate(d)))
      .sort((a, b) => (b.priority ?? 6) - (a.priority ?? 6));
    for (const demand of constructionDemands) {
      const item = findItemFor(demand);
      if (item) {
        return { demand, item };
      }
    }

    // Tier 2: Production consumer demands sorted by priority with round-robin tie-breaking
    const eligibleConsumers = this.demands.filter(
      d => !d.isStorageYard && !d.isConstruction && (!predicate || predicate(d)),
    );
    if (eligibleConsumers.length > 0) {
      const priorities = Array.from(new Set(eligibleConsumers.map(d => d.priority ?? 3))).sort(
        (a, b) => b - a,
      );
      for (const prio of priorities) {
        const band = eligibleConsumers.filter(d => (d.priority ?? 3) === prio);
        const offset = this.rrCursor % band.length;
        for (let i = 0; i < band.length; i++) {
          const demand = band[(offset + i) % band.length];
          const item = findItemFor(demand);
          if (item) {
            this.rrCursor = (this.rrCursor + 1) % 100000;
            return { demand, item };
          }
        }
      }
    }

    // Tier 3: StorageYard demands (overflow / central storage sweep)
    const storageYardDemands = this.demands.filter(
      d => d.isStorageYard && !d.isConstruction && (!predicate || predicate(d)),
    );
    for (const demand of storageYardDemands) {
      const item = findItemFor(demand);
      if (item) {
        return { demand, item };
      }
    }

    return null;
  }

  /**
   * Find demand for a specific StorageYard position.
   * Used when carriers want to deliver to specific StorageYard.
   */
  findDemandForStorageYard(x: number, y: number, resourceType: ResourceType): ResourceDemand | undefined {
    return this.demands.find(d =>
      d.isStorageYard &&
      d.x === x && d.y === y &&
      d.type === resourceType &&
      !this.isStorageYardAtCapacity(d.x, d.y)
    );
  }

  /** Check if a StorageYard tile is at capacity */
  isStorageYardAtCapacity(x: number, y: number): boolean {
    return this.getStackCountAt(x, y) >= STORAGE_YARD_STACK_LIMIT;
  }

  // ── Serialization ───────────────────────────────────────────────

  toJSON(): object {
    return {
      items: [...this.items],
      demands: [...this.demands],
      storageYardPositions: [...this.storageYardPositions],
      nextItemId: this.nextItemId,
    };
  }

  restoreFromJSON(data: any): void {
    this.items = (data.items || []).map((i: any) => ({
      id: i.id,
      type: i.type,
      x: i.x,
      y: i.y,
      isReserved: i.isReserved ?? false,
    }));
    this.demands = (data.demands || []).map((d: any) => ({
      buildingIndex: d.buildingIndex,
      type: d.type,
      amount: d.amount,
      x: d.x,
      y: d.y,
      isStorageYard: d.isStorageYard ?? false,
    }));
    this.storageYardPositions = [...(data.storageYardPositions || [])];
    this.nextItemId = data.nextItemId || 1;
  }
}