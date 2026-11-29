import {
  getPromotionCost,
  getSiegeBuildingDamage,
  getSquadLeaderDamageMultiplier,
  getWarMachineLabel,
  promoteSoldier,
  tickDonkeyCarts,
} from '../MilitaryWarfare';
import { NavalFleet, FERRY_CAPACITY } from '../NavalFleet';
import { Economy } from '../Economy';
import { Map as GameMap } from '../Map';
import { Unit } from '../Unit';
import { UnitManager } from '../UnitManager';
import { Terrain, UnitKind } from '../types';
import { BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../../economy/types';

function makeBuilding(eco: Economy, kind: BuildingType, x: number, y: number, ownerId: number) {
  const hp = maxHp(kind);
  const b = {
    index: eco.nextBuildingIndex++,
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
  eco.buildings.push(b);
  return b;
}

describe('MilitaryWarfare & NavalFleet (Track 2)', () => {
  test('promotes soldiers through Lv 1 -> 2 -> 3 -> 4 consuming Gold + Weapons and boosting HP', () => {
    const eco = new Economy();
    eco.addResource(ResourceType.Gold, 10);
    eco.addResource(ResourceType.Weapons, 5);
    const soldier = new Unit(1, UnitKind.Swordsman, 10, 10);
    soldier.ownerId = 1;
    const baseHp = soldier.getMaxHp();

    expect(getPromotionCost(0)).toEqual({ gold: 1, weapons: 1 });
    const r1 = promoteSoldier(soldier, eco);
    expect(r1.ok).toBe(true);
    expect(r1.newRank).toBe(1);
    expect(soldier.getMaxHp()).toBe(baseHp + 35);
    expect(eco.getResource(ResourceType.Gold)).toBe(9);

    expect(promoteSoldier(soldier, eco).ok).toBe(true);
    expect(promoteSoldier(soldier, eco).ok).toBe(true);
    expect(soldier.rank).toBe(3);

    // Already max rank
    const r4 = promoteSoldier(soldier, eco);
    expect(r4.ok).toBe(false);
  });

  test('Squad Leader grants +20% aura and War Machine deals 2.2x siege building damage', () => {
    const sw = new Unit(1, UnitKind.Swordsman, 10, 10);
    sw.ownerId = 1;
    const leader = new Unit(2, UnitKind.SquadLeader, 12, 11);
    leader.ownerId = 1;
    const catapult = new Unit(3, UnitKind.WarMachine, 11, 10);
    catapult.ownerId = 1;

    expect(getSquadLeaderDamageMultiplier(sw, [sw])).toBe(1.0);
    expect(getSquadLeaderDamageMultiplier(sw, [sw, leader])).toBe(1.2);

    const siegeDmg = getSiegeBuildingDamage(catapult, [catapult, leader]);
    // 55 * 1.2 * 2.2 = 145.2 -> 145
    expect(siegeDmg).toBe(145);

    expect(getWarMachineLabel('romans')).toBe('Roman Catapult');
    expect(getWarMachineLabel('vikings')).toBe('Viking Battering Ram');
    expect(getWarMachineLabel('mayans')).toBe('Mayan Cannon');
    expect(getWarMachineLabel('trojans')).toBe('Trojan Ballista');
  });

  test('Donkey Carts shuttle bulk loads between friendly hubs and generate Gold', () => {
    const map = new GameMap(30, 30);
    for (let y = 0; y < 30; y++) {
      for (let x = 0; x < 30; x++) map.setTerrain(x, y, Terrain.Grass);
    }
    const eco = new Economy();
    const um = new UnitManager();
    makeBuilding(eco, BuildingType.Castle, 6, 6, 1);
    makeBuilding(eco, BuildingType.StorageYard, 18, 6, 1);

    const cart = um.spawnUnit(UnitKind.DonkeyCart, 6, 6);
    cart.ownerId = 1;
    cart.carrying = { resource: ResourceType.Planks, amount: 4 };
    const goldBefore = eco.getResource(ResourceType.Gold);

    const deliveries = tickDonkeyCarts([cart], eco, map, um);
    expect(deliveries).toBe(1);
    expect(eco.getResource(ResourceType.Gold)).toBe(goldBefore + 2);
    expect(cart.path).not.toBeNull();
  });

  test('Warship commissions from Shipyard and bombards coastal enemy units & buildings', () => {
    const map = new GameMap(30, 30);
    for (let y = 0; y < 30; y++) {
      for (let x = 0; x < 30; x++) {
        map.setTerrain(x, y, x >= 10 && x <= 18 ? Terrain.Water : Terrain.Grass);
      }
    }
    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 10);
    eco.addResource(ResourceType.IronIngots, 6);
    const dock = makeBuilding(eco, BuildingType.Shipyard, 9, 10, 1);
    const enemyTower = makeBuilding(eco, BuildingType.GuardTower, 14, 10, 2);
    const towerHpBefore = enemyTower.hp;

    const fleet = new NavalFleet();
    const res = fleet.commissionVessel('warship', dock, map, eco, 1);
    expect(res.ok).toBe(true);
    expect(res.vessel?.kind).toBe('warship');

    fleet.tick(map, eco, []);
    expect(fleet.recentVolleys.length).toBe(1);
    expect(enemyTower.hp).toBeLessThan(towerHpBefore);
  });

  test('Ferry Ship boards up to 4 soldiers and disembarks them onto passable land', () => {
    const map = new GameMap(24, 24);
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) {
        map.setTerrain(x, y, x >= 8 && x <= 14 ? Terrain.Water : Terrain.Grass);
      }
    }
    const eco = new Economy();
    eco.addResource(ResourceType.Planks, 6);
    eco.addResource(ResourceType.Tools, 2);
    const dock = makeBuilding(eco, BuildingType.Shipyard, 7, 10, 1);

    const fleet = new NavalFleet();
    const res = fleet.commissionVessel('ferry', dock, map, eco, 1);
    expect(res.ok).toBe(true);
    const ferry = res.vessel!;

    const units: Unit[] = [];
    for (let i = 0; i < 6; i++) {
      const s = new Unit(100 + i, UnitKind.Swordsman, 7, 10);
      s.ownerId = 1;
      units.push(s);
    }

    const boarded = fleet.boardUnits(ferry.id, units);
    expect(boarded).toBe(FERRY_CAPACITY);
    expect(units.filter((u) => u.isInsideBuilding).length).toBe(FERRY_CAPACITY);

    const unloaded = fleet.disembarkUnits(ferry.id, units, map);
    expect(unloaded).toBe(FERRY_CAPACITY);
    expect(units.filter((u) => u.isInsideBuilding).length).toBe(0);
  });
});
