/**
 * S4WN v2 — Pure Market Gold Exchange (Babylon-free)
 *
 * Allows players with at least one completed Marketplace or Landing Dock to
 * sell surplus goods for Gold or buy scarce goods with Gold at balanced,
 * arbitrage-safe Settlers IV exchange rates (buyGold > sellGold > 0).
 */

import { BuildingType, ResourceType, resourceName } from '../economy/types';
import { Economy } from './Economy';

export interface MarketOffer {
  resource: ResourceType;
  lotSize: number;
  sellGold: number;
  buyGold: number;
}

export interface MarketTradeResult {
  ok: boolean;
  message: string;
  goldDelta: number;
  resourceDelta: number;
}

export const MARKET_OFFERS: readonly MarketOffer[] = [
  { resource: ResourceType.Wood, lotSize: 5, sellGold: 2, buyGold: 4 },
  { resource: ResourceType.Planks, lotSize: 4, sellGold: 3, buyGold: 5 },
  { resource: ResourceType.Stone, lotSize: 4, sellGold: 3, buyGold: 5 },
  { resource: ResourceType.Bread, lotSize: 4, sellGold: 3, buyGold: 5 },
  { resource: ResourceType.Fish, lotSize: 4, sellGold: 3, buyGold: 5 },
  { resource: ResourceType.Meat, lotSize: 3, sellGold: 3, buyGold: 6 },
  { resource: ResourceType.Coal, lotSize: 4, sellGold: 3, buyGold: 6 },
  { resource: ResourceType.IronOre, lotSize: 4, sellGold: 3, buyGold: 6 },
  { resource: ResourceType.IronIngots, lotSize: 3, sellGold: 4, buyGold: 7 },
  { resource: ResourceType.Tools, lotSize: 2, sellGold: 4, buyGold: 7 },
  { resource: ResourceType.Weapons, lotSize: 2, sellGold: 5, buyGold: 8 },
  { resource: ResourceType.Wine, lotSize: 3, sellGold: 4, buyGold: 7 },
  { resource: ResourceType.Mead, lotSize: 3, sellGold: 4, buyGold: 7 },
] as const;

export function getMarketOffer(resource: ResourceType): MarketOffer | undefined {
  return MARKET_OFFERS.find((o) => o.resource === resource);
}

/** True when ownerId has at least one completed, intact Marketplace or LandingDock. */
export function hasCompletedTradeHub(economy: Economy, ownerId = 1): boolean {
  return economy.buildings.some(
    (b) =>
      b.ownerId === ownerId &&
      b.hp > 0 &&
      b.constructionProgress >= 1.0 &&
      (b.kind === BuildingType.Marketplace || b.kind === BuildingType.LandingDock),
  );
}

/** Sell one lot of `resource` for Gold at the player's Marketplace or Landing Dock. */
export function executeMarketSell(
  economy: Economy,
  resource: ResourceType,
  ownerId = 1,
): MarketTradeResult {
  const offer = getMarketOffer(resource);
  if (!offer) {
    return { ok: false, message: 'Resource cannot be traded', goldDelta: 0, resourceDelta: 0 };
  }
  if (!hasCompletedTradeHub(economy, ownerId)) {
    return {
      ok: false,
      message: 'Build a Marketplace or Landing Dock to trade',
      goldDelta: 0,
      resourceDelta: 0,
    };
  }
  const available = economy.getResource(resource);
  if (available < offer.lotSize) {
    return {
      ok: false,
      message: `Need ${offer.lotSize} ${resourceName(resource)} to sell`,
      goldDelta: 0,
      resourceDelta: 0,
    };
  }

  economy.removeResource(resource, offer.lotSize);
  economy.addResource(ResourceType.Gold, offer.sellGold);
  return {
    ok: true,
    message: `Sold ${offer.lotSize} ${resourceName(resource)} for +${offer.sellGold} Gold`,
    goldDelta: offer.sellGold,
    resourceDelta: -offer.lotSize,
  };
}

/** Buy one lot of `resource` with Gold at the player's Marketplace or Landing Dock. */
export function executeMarketBuy(
  economy: Economy,
  resource: ResourceType,
  ownerId = 1,
): MarketTradeResult {
  const offer = getMarketOffer(resource);
  if (!offer) {
    return { ok: false, message: 'Resource cannot be traded', goldDelta: 0, resourceDelta: 0 };
  }
  if (!hasCompletedTradeHub(economy, ownerId)) {
    return {
      ok: false,
      message: 'Build a Marketplace or Landing Dock to trade',
      goldDelta: 0,
      resourceDelta: 0,
    };
  }
  const gold = economy.getResource(ResourceType.Gold);
  if (gold < offer.buyGold) {
    return {
      ok: false,
      message: `Need ${offer.buyGold} Gold to buy ${offer.lotSize} ${resourceName(resource)}`,
      goldDelta: 0,
      resourceDelta: 0,
    };
  }

  economy.removeResource(ResourceType.Gold, offer.buyGold);
  economy.addResource(resource, offer.lotSize);
  return {
    ok: true,
    message: `Bought ${offer.lotSize} ${resourceName(resource)} for ${offer.buyGold} Gold`,
    goldDelta: -offer.buyGold,
    resourceDelta: offer.lotSize,
  };
}
