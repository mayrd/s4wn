/**
 * Unit tests for Settlers IV Diplomacy & Tribute System:
 * - Tribute gifts & Trust progression
 * - Ceasefire combat/raid halt & expiration
 * - Peace Treaty, Alliance, Shared Vision & Allied Gold dividends
 * - Serialization round-trip
 */

import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import { UnitManager } from '../UnitManager';
import { CombatAI } from '../CombatAI';
import { DiplomacyManager } from '../Diplomacy';
import { GameLoop } from '../GameLoop';
import { Terrain, UnitKind, UnitStance } from '../types';
import { ResourceType } from '../../economy/types';

function makeFlatGrassMap(size = 20): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
    }
  }
  return map;
}

describe('Diplomacy & Tribute System', () => {
  it('tribute gifts deduct resources, increase Trust, and unlock Peace & Alliance', () => {
    const eco = new Economy();
    eco.storageCapacity = 200;
    eco.addResource(ResourceType.Gold, 20);
    eco.addResource(ResourceType.Bread, 10);

    const dip = new DiplomacyManager();
    expect(dip.stance).toBe('war');
    expect(dip.isHostile(1, 2)).toBe(true);
    expect(dip.proposePeace().ok).toBe(false);

    // Send 3x Gold tributes (20 + 22*3 = 86 Trust)
    expect(dip.sendTribute(eco, ResourceType.Gold).ok).toBe(true);
    expect(dip.sendTribute(eco, ResourceType.Gold).ok).toBe(true);
    expect(dip.sendTribute(eco, ResourceType.Gold).ok).toBe(true);
    expect(dip.relation).toBe(86);
    expect(eco.getResource(ResourceType.Gold)).toBe(5);

    // Sign Peace -> then Alliance
    expect(dip.proposePeace().ok).toBe(true);
    expect(dip.stance).toBe('peace');
    expect(dip.isHostile(1, 2)).toBe(false);

    expect(dip.proposeAlliance().ok).toBe(true);
    expect(dip.stance).toBe('allied');
    expect(dip.hasSharedVision()).toBe(true);

    // Allied trade dividend triggers after ALLIED_DIVIDEND_INTERVAL ticks
    let totalGold = 0;
    for (let i = 0; i < DiplomacyManager.ALLIED_DIVIDEND_INTERVAL; i++) {
      totalGold += dip.tick().alliedDividendGold;
    }
    expect(totalGold).toBe(DiplomacyManager.ALLIED_DIVIDEND_GOLD);

    // Declare War resets stance, disables Shared Vision, and drops Trust
    expect(dip.declareWar().ok).toBe(true);
    expect(dip.stance).toBe('war');
    expect(dip.isHostile(1, 2)).toBe(true);
    expect(dip.hasSharedVision()).toBe(false);
    expect(dip.relation).toBe(56);
  });

  it('ceasefire halts CombatAI engagement immediately and expires back to war after 600 ticks', () => {
    const eco = new Economy();
    eco.addResource(ResourceType.Gold, 10);
    const dip = new DiplomacyManager();

    const um = new UnitManager();
    const p1 = um.spawnUnit(UnitKind.Swordsman, 5, 5);
    p1.ownerId = 1;
    p1.stance = UnitStance.Aggressive;
    const p2 = um.spawnUnit(UnitKind.Swordsman, 6, 5);
    p2.ownerId = 2;
    p2.stance = UnitStance.Aggressive;

    const combatAI = new CombatAI(um, (a, b) => dip.isHostile(a, b));
    combatAI.tick();
    expect(p1.attackTargetId).toBe(p2.id);

    // Sign Ceasefire -> combat halts on next tick
    expect(dip.proposeCeasefire(eco).ok).toBe(true);
    combatAI.tick();
    expect(p1.attackTargetId).toBeNull();
    expect(p2.attackTargetId).toBeNull();

    // Expire ceasefire after 600 ticks
    let expired = false;
    for (let i = 0; i < DiplomacyManager.CEASEFIRE_DURATION_TICKS; i++) {
      if (dip.tick().ceasefireExpired) expired = true;
    }
    expect(expired).toBe(true);
    expect(dip.stance).toBe('war');
  });

  it('reveals allied Owner 2 units via Shared Vision in GameLoop and round-trips serialization', () => {
    const map = makeFlatGrassMap(20);
    const loop = new GameLoop(map);
    const allyUnit = loop.unitManager.spawnUnit(UnitKind.Swordsman, 15, 15);
    allyUnit.ownerId = 2;

    loop.diplomacy.relation = 90;
    loop.diplomacy.proposePeace();
    loop.diplomacy.proposeAlliance();

    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(map.get(15, 15)!.visibility).toBeGreaterThan(0);

    const restored = new DiplomacyManager();
    restored.deserialize(loop.diplomacy.serialize());
    expect(restored.stance).toBe('allied');
    expect(restored.relation).toBe(90);
    expect(restored.hasSharedVision()).toBe(true);
  });

  it('reveals +1 tile outside allied territory border via Shared Vision, but hides hostile territory', () => {
    const map = makeFlatGrassMap(30);
    for (let y = 12; y <= 14; y++) {
      for (let x = 12; x <= 14; x++) {
        map.get(x, y)!.territory = 2;
      }
    }
    const loop = new GameLoop(map);

    // Hostile: Owner 2 territory and its 1-tile outer margin stay fogged
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    expect(map.get(13, 13)!.visibility).toBe(0);
    expect(map.get(11, 11)!.visibility).toBe(0);
    expect(map.isExplored(11, 11)).toBe(false);

    // Allied (Shared Vision): Owner 2 territory + 1-tile border margin (including diagonal corner) revealed
    loop.diplomacy.relation = 90;
    loop.diplomacy.proposePeace();
    loop.diplomacy.proposeAlliance();
    loop.refreshVisibility();

    expect(map.get(13, 13)!.visibility).toBeGreaterThan(0);
    expect(map.get(11, 11)!.visibility).toBeGreaterThan(0);
    expect(map.isExplored(11, 11)).toBe(true);
    expect(map.get(15, 15)!.visibility).toBeGreaterThan(0);
    expect(map.get(10, 13)!.visibility).toBe(0);
  });
});
