/**
 * S4WN v2 — Event & Alert Inbox with Jump-to-Location & Deduplication
 *
 * Pure simulation module (zero Babylon.js imports).
 * Inspired by Widelands' MessageQueue / add_message_with_timeout: every important
 * settlement event carries world coordinates so clicking it jumps the camera
 * straight to the action, while cooldown deduplication prevents alert spam.
 */

import type { BuildingType, ResourceType } from '../economy/types';

export type AlertCategory = 'geologist' | 'economy' | 'warfare' | 'construction';

export type AlertMessageCode =
  | 'mine_depleted'
  | 'enemy_raid'
  | 'ceasefire_expired'
  | 'building_complete'
  | 'building_under_attack'
  | 'output_full'
  | 'vein_discovered'
  | 'tower_captured'
  | 'tower_lost';

export interface AlertParams {
  buildingKind?: BuildingType;
  resourceKind?: ResourceType;
  x?: number;
  y?: number;
  hp?: number;
  maxHp?: number;
  count?: number;
  max?: number;
}

export interface GameAlert {
  id: number;
  category: AlertCategory;
  title: string;
  detail: string;
  code?: AlertMessageCode;
  params?: AlertParams;
  x: number;
  y: number;
  tick: number;
  dedupeKey: string;
  read: boolean;
}

export interface AlertInput {
  category: AlertCategory;
  title: string;
  detail: string;
  code?: AlertMessageCode;
  params?: AlertParams;
  x: number;
  y: number;
  tick: number;
  dedupeKey?: string;
}

export class AlertInbox {
  private alerts: GameAlert[] = [];
  private nextId = 1;
  private lastTickByKey = new Map<string, number>();

  constructor(private readonly maxAlerts = 18) {}

  /**
   * Push a new alert unless an identical `dedupeKey` was emitted within `cooldownTicks`.
   * Returns the created alert or `null` if throttled.
   */
  push(input: AlertInput, cooldownTicks = 150): GameAlert | null {
    const key = input.dedupeKey ?? `${input.category}:${input.title}:${Math.round(input.x)},${Math.round(input.y)}`;
    const prevTick = this.lastTickByKey.get(key);
    if (prevTick !== undefined && input.tick - prevTick < cooldownTicks) {
      return null;
    }

    this.lastTickByKey.set(key, input.tick);
    const alert: GameAlert = {
      id: this.nextId++,
      category: input.category,
      title: input.title,
      detail: input.detail,
      code: input.code,
      params: input.params ? { ...input.params } : undefined,
      x: input.x,
      y: input.y,
      tick: input.tick,
      dedupeKey: key,
      read: false,
    };

    this.alerts.unshift(alert);
    if (this.alerts.length > this.maxAlerts) {
      this.alerts.length = this.maxAlerts;
    }
    return alert;
  }

  getAlerts(): GameAlert[] {
    return this.alerts.map((a) => ({
      ...a,
      params: a.params ? { ...a.params } : undefined,
    }));
  }

  getUnreadCount(): number {
    let count = 0;
    for (const a of this.alerts) {
      if (!a.read) count++;
    }
    return count;
  }

  markRead(id: number): boolean {
    const found = this.alerts.find((a) => a.id === id);
    if (!found) return false;
    found.read = true;
    return true;
  }

  markAllRead(): void {
    for (const a of this.alerts) a.read = true;
  }

  dismiss(id: number): boolean {
    const idx = this.alerts.findIndex((a) => a.id === id);
    if (idx < 0) return false;
    this.alerts.splice(idx, 1);
    return true;
  }

  clear(): void {
    this.alerts = [];
    this.lastTickByKey.clear();
  }
}
