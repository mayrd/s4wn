/**
 * Unit tests for MarketExchange Gold trading & preferred export configuration
 * on TradeRouteManager and MaritimeTradeManager.
 */

import { Economy } from '../Economy';
import {
  MARKET_OFFERS,
  executeMarketBuy,
  executeMarketSell,
  hasCompletedTradeHub,
} from '../MarketExchange';
import { TradeRouteManager } from '../TradeRouteManager';
import { MaritimeTradeManager } from '../MaritimeTradeManager';
import { BuildingType, ResourceType } from '../../economy/types';

function addBuilding(eco: Economy, kind: BuildingType, x: number, y: number, progress = 1.0) {
  const b = {
    index: eco.nextBuildingIndex++,
    kind,
    x,
    y,
    hp: 150,
    maxHp: 150,
    constructionProgress: progress,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: [],
    outputBuffer: [],
    assignedSettlers: [],
    maxSettlers: 1,
    destructionTimer: null,
    destructionProgress: null,
    ownerId: 1,
    garrisonUnitIds: [],
  };
  eco.buildings.push(b);
  return b;
}

describe('MarketExchange & Trade Route Preferences', () => {
  it('enforces arbitrage-safe pricing (buyGold > sellGold > 0) for every offer', () => {
    expect(MARKET_OFFERS.length).toBeGreaterThanOrEqual(10);
    for (const offer of MARKET_OFFERS) {
      expect(offer.lotSize).toBeGreaterThan(0);
      expect(offer.sellGold).toBeGreaterThan(0);
      expect(offer.buyGold).toBeGreaterThan(offer.sellGold);
    }
  });

  it('requires a completed Marketplace or LandingDock to buy or sell', () => {
    const eco = new Economy();
    eco.storageCapacity = 200;
    eco.addResource(ResourceType.Wood, 20);
    eco.addResource(ResourceType.Gold, 20);

    expect(hasCompletedTradeHub(eco, 1)).toBe(false);
    expect(executeMarketSell(eco, ResourceType.Wood, 1).ok).toBe(false);
    expect(executeMarketBuy(eco, ResourceType.Weapons, 1).ok).toBe(false);

    // Unfinished marketplace does not count
    addBuilding(eco, BuildingType.Marketplace, 10, 10, 0.5);
    expect(hasCompletedTradeHub(eco, 1)).toBe(false);

    // Completed marketplace unlocks trading
    addBuilding(eco, BuildingType.Marketplace, 12, 10, 1.0);
    expect(hasCompletedTradeHub(eco, 1)).toBe(true);

    const woodBefore = eco.getResource(ResourceType.Wood);
    const goldBefore = eco.getResource(ResourceType.Gold);
    const sellRes = executeMarketSell(eco, ResourceType.Wood, 1);
    expect(sellRes.ok).toBe(true);
    expect(eco.getResource(ResourceType.Wood)).toBe(woodBefore - 5);
    expect(eco.getResource(ResourceType.Gold)).toBe(goldBefore + 2);

    const weaponsBefore = eco.getResource(ResourceType.Weapons);
    const goldMid = eco.getResource(ResourceType.Gold);
    const buyRes = executeMarketBuy(eco, ResourceType.Weapons, 1);
    expect(buyRes.ok).toBe(true);
    expect(eco.getResource(ResourceType.Weapons)).toBe(weaponsBefore + 2);
    expect(eco.getResource(ResourceType.Gold)).toBe(goldMid - 8);
  });

  it('rejects sell/buy when stockpile or Gold is insufficient', () => {
    const eco = new Economy();
    eco.storageCapacity = 200;
    addBuilding(eco, BuildingType.LandingDock, 5, 5, 1.0);

    expect(executeMarketSell(eco, ResourceType.Wine, 1).ok).toBe(false);
    expect(executeMarketBuy(eco, ResourceType.Weapons, 1).ok).toBe(false);
  });

  it('TradeRouteManager and MaritimeTradeManager honor preferredExport and persist it in JSON', () => {
    const eco = new Economy();
    const m1 = addBuilding(eco, BuildingType.Marketplace, 5, 5, 1.0);
    addBuilding(eco, BuildingType.Marketplace, 15, 5, 1.0);
    const d1 = addBuilding(eco, BuildingType.LandingDock, 5, 15, 1.0);
    addBuilding(eco, BuildingType.LandingDock, 20, 15, 1.0);

    const stock = new Array(25).fill(0);
    stock[ResourceType.Wood] = 10;
    stock[ResourceType.Stone] = 10;
    stock[ResourceType.Bread] = 10;

    const land = new TradeRouteManager();
    land.setPreferredExport(ResourceType.Stone);
    expect(land.tryStartMission(m1, eco.buildings, stock)).toBe(true);
    expect(land.getMissions()[0].exportResource).toBe(ResourceType.Stone);

    const landRestored = new TradeRouteManager();
    landRestored.restoreFromJSON(land.toJSON());
    expect(landRestored.getPreferredExport()).toBe(ResourceType.Stone);

    const sea = new MaritimeTradeManager();
    sea.setPreferredExport(ResourceType.Bread);
    expect(sea.tryStartMission(d1, eco.buildings, stock)).toBe(true);
    expect(sea.getMissions()[0].exportResource).toBe(ResourceType.Bread);

    const seaRestored = new MaritimeTradeManager();
    seaRestored.restoreFromJSON(sea.toJSON());
    expect(seaRestored.getPreferredExport()).toBe(ResourceType.Bread);
  });
});
