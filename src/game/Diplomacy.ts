/**
 * S4WN v2 — Pure Settlers IV Diplomacy & Tribute System (Babylon-free)
 *
 * Manages diplomatic stance (War / Ceasefire / Peace / Allied), Trust (0..100),
 * Gold & resource tribute gifts, temporary ceasefires, Shared Vision, and
 * periodic allied trade dividends.
 */

import { ResourceType, resourceName } from '../economy/types';
import { Economy } from './Economy';

export type DiplomaticStance = 'war' | 'ceasefire' | 'peace' | 'allied';

export interface TributeOffer {
  resource: ResourceType;
  amount: number;
  trustGain: number;
}

export interface DiplomacyResult {
  ok: boolean;
  message: string;
}

export interface SerializedDiplomacyState {
  stance: DiplomaticStance;
  relation: number;
  ceasefireTicks: number;
  tributesSent: number;
  dividendCounter: number;
  history: string[];
}

export const TRIBUTE_OFFERS: readonly TributeOffer[] = [
  { resource: ResourceType.Gold, amount: 5, trustGain: 22 },
  { resource: ResourceType.Wine, amount: 3, trustGain: 16 },
  { resource: ResourceType.Bread, amount: 5, trustGain: 14 },
  { resource: ResourceType.Planks, amount: 5, trustGain: 10 },
  { resource: ResourceType.Stone, amount: 5, trustGain: 10 },
] as const;

export class DiplomacyManager {
  public static readonly CEASEFIRE_DURATION_TICKS = 600; // 60s at 10 TPS
  public static readonly CEASEFIRE_GOLD_COST = 5;
  public static readonly CEASEFIRE_FREE_TRUST = 40;
  public static readonly PEACE_MIN_TRUST = 55;
  public static readonly ALLIANCE_MIN_TRUST = 80;
  public static readonly ALLIED_DIVIDEND_INTERVAL = 150;
  public static readonly ALLIED_DIVIDEND_GOLD = 2;

  public stance: DiplomaticStance = 'war';
  public relation = 20;
  public ceasefireTicks = 0;
  public tributesSent = 0;
  private dividendCounter = 0;
  public history: string[] = [];

  private pushHistory(entry: string): void {
    this.history.unshift(entry);
    if (this.history.length > 10) {
      this.history.length = 10;
    }
  }

  private teams = new Map<number, number>();

  /** Assign a player (1..4) to a team for 2–4P couch co-op or team skirmishes. */
  setTeam(ownerId: number, teamId: number): void {
    this.teams.set(ownerId, teamId);
  }

  getTeam(ownerId: number): number | undefined {
    return this.teams.get(ownerId);
  }

  /** True when two players share the same team (or are allied). */
  areAllies(ownerA: number, ownerB: number): boolean {
    if (ownerA === ownerB) return true;
    const tA = this.teams.get(ownerA);
    const tB = this.teams.get(ownerB);
    if (tA !== undefined && tB !== undefined) {
      return tA === tB;
    }
    return this.stance === 'allied';
  }

  /** True when two distinct factions are actively at war. */
  isHostile(ownerA: number, ownerB: number): boolean {
    if (ownerA === ownerB) return false;
    const tA = this.teams.get(ownerA);
    const tB = this.teams.get(ownerB);
    if (tA !== undefined && tB !== undefined) {
      return tA !== tB;
    }
    if (ownerA === 0 || ownerB === 0) return this.stance === 'war';
    return this.stance === 'war';
  }

  /** True when allied factions share Fog-of-War vision. */
  hasSharedVision(): boolean {
    return this.stance === 'allied' || this.teams.size > 0;
  }

  sendTribute(economy: Economy, resource: ResourceType): DiplomacyResult {
    const offer = TRIBUTE_OFFERS.find((o) => o.resource === resource);
    if (!offer) {
      return { ok: false, message: 'Unsupported tribute resource' };
    }
    if (economy.getResource(resource) < offer.amount) {
      return { ok: false, message: `Need ${offer.amount} ${resourceName(resource)} to send tribute` };
    }
    economy.removeResource(resource, offer.amount);
    this.relation = Math.min(100, this.relation + offer.trustGain);
    this.tributesSent++;
    const msg = `Sent ${offer.amount} ${resourceName(resource)} (+${offer.trustGain} Trust)`;
    this.pushHistory(msg);
    return { ok: true, message: msg };
  }

  proposeCeasefire(economy: Economy): DiplomacyResult {
    if (this.stance !== 'war') {
      return { ok: false, message: 'Already not at war' };
    }
    const needsGold = this.relation < DiplomacyManager.CEASEFIRE_FREE_TRUST;
    if (needsGold && economy.getResource(ResourceType.Gold) < DiplomacyManager.CEASEFIRE_GOLD_COST) {
      return {
        ok: false,
        message: `Need ${DiplomacyManager.CEASEFIRE_GOLD_COST} Gold (or ${DiplomacyManager.CEASEFIRE_FREE_TRUST}+ Trust) for Ceasefire`,
      };
    }
    if (needsGold) {
      economy.removeResource(ResourceType.Gold, DiplomacyManager.CEASEFIRE_GOLD_COST);
    }
    this.stance = 'ceasefire';
    this.ceasefireTicks = DiplomacyManager.CEASEFIRE_DURATION_TICKS;
    this.relation = Math.min(100, this.relation + 8);
    const msg = 'Ceasefire signed (60s truce)';
    this.pushHistory(msg);
    return { ok: true, message: msg };
  }

  proposePeace(): DiplomacyResult {
    if (this.stance === 'peace' || this.stance === 'allied') {
      return { ok: false, message: 'Already at peace' };
    }
    if (this.relation < DiplomacyManager.PEACE_MIN_TRUST) {
      return { ok: false, message: `Need ${DiplomacyManager.PEACE_MIN_TRUST}+ Trust for Peace Treaty` };
    }
    this.stance = 'peace';
    this.ceasefireTicks = 0;
    const msg = 'Peace Treaty signed';
    this.pushHistory(msg);
    return { ok: true, message: msg };
  }

  proposeAlliance(): DiplomacyResult {
    if (this.stance === 'allied') {
      return { ok: false, message: 'Already allied' };
    }
    if (this.stance !== 'peace') {
      return { ok: false, message: 'Sign a Peace Treaty before forming an Alliance' };
    }
    if (this.relation < DiplomacyManager.ALLIANCE_MIN_TRUST) {
      return { ok: false, message: `Need ${DiplomacyManager.ALLIANCE_MIN_TRUST}+ Trust for Alliance` };
    }
    this.stance = 'allied';
    this.dividendCounter = 0;
    const msg = 'Alliance forged — Shared Vision & Gold dividends active';
    this.pushHistory(msg);
    return { ok: true, message: msg };
  }

  declareWar(): DiplomacyResult {
    if (this.stance === 'war') {
      return { ok: false, message: 'Already at war' };
    }
    this.stance = 'war';
    this.ceasefireTicks = 0;
    this.dividendCounter = 0;
    this.relation = Math.max(0, this.relation - 30);
    const msg = 'War declared!';
    this.pushHistory(msg);
    return { ok: true, message: msg };
  }

  /** Advance ceasefire countdown and allied trade dividend timer (10 TPS). */
  tick(): { ceasefireExpired: boolean; alliedDividendGold: number } {
    let ceasefireExpired = false;
    let alliedDividendGold = 0;

    if (this.stance === 'ceasefire') {
      this.ceasefireTicks = Math.max(0, this.ceasefireTicks - 1);
      if (this.ceasefireTicks === 0) {
        this.stance = 'war';
        ceasefireExpired = true;
        this.pushHistory('Ceasefire expired — hostilities resumed');
      }
    } else if (this.stance === 'allied') {
      this.dividendCounter++;
      if (this.dividendCounter >= DiplomacyManager.ALLIED_DIVIDEND_INTERVAL) {
        this.dividendCounter = 0;
        alliedDividendGold = DiplomacyManager.ALLIED_DIVIDEND_GOLD;
      }
    }

    return { ceasefireExpired, alliedDividendGold };
  }

  serialize(): SerializedDiplomacyState {
    return {
      stance: this.stance,
      relation: this.relation,
      ceasefireTicks: this.ceasefireTicks,
      tributesSent: this.tributesSent,
      dividendCounter: this.dividendCounter,
      history: [...this.history],
    };
  }

  deserialize(data?: Partial<SerializedDiplomacyState>): void {
    const validStances: DiplomaticStance[] = ['war', 'ceasefire', 'peace', 'allied'];
    this.stance = data?.stance && validStances.includes(data.stance) ? data.stance : 'war';
    this.relation = Math.max(0, Math.min(100, Math.round(Number(data?.relation ?? 20))));
    this.ceasefireTicks = Math.max(0, Math.round(Number(data?.ceasefireTicks ?? 0)));
    this.tributesSent = Math.max(0, Math.round(Number(data?.tributesSent ?? 0)));
    this.dividendCounter = Math.max(0, Math.round(Number(data?.dividendCounter ?? 0)));
    this.history = Array.isArray(data?.history)
      ? data!.history.filter((x): x is string => typeof x === 'string').slice(0, 10)
      : [];
  }
}
