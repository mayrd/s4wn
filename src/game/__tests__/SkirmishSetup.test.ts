import { createRomanSkirmish, recruitPlayerUnit, checkMatchOutcome, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { CombatAI } from '../CombatAI';
import { UnitManager } from '../UnitManager';
import { UnitKind, UnitStance } from '../types';
import { Map as GameMap } from '../Map';
import { BuildingType, ResourceType } from '../../economy/types';

describe('SkirmishSetup & Core Fixes', () => {
  test('createRomanSkirmish initializes Player 1 and Enemy 2 with separate territories', () => {
    const loop = createRomanSkirmish();
    const p1Buildings = loop.economy.buildings.filter(b => b.ownerId === PLAYER_ID);
    const p2Buildings = loop.economy.buildings.filter(b => b.ownerId === ENEMY_ID);
    expect(p1Buildings.length).toBeGreaterThanOrEqual(1);
    expect(p2Buildings.length).toBeGreaterThanOrEqual(2);

    const p1Castle = p1Buildings[0];
    const p2Castle = p2Buildings[0];
    expect(p1Castle.garrisonUnitIds).toHaveLength(2);
    expect(p2Castle.garrisonUnitIds).toHaveLength(2);
    expect(loop.map.get(p1Castle.x, p1Castle.y)?.territory).toBe(PLAYER_ID);
    expect(loop.map.get(p2Castle.x, p2Castle.y)?.territory).toBe(ENEMY_ID);
    expect(checkMatchOutcome(loop)).toBe('playing');

    // Every Player 1 territory tile + 1-tile outer border margin is visible and explored
    for (let y = 0; y < loop.map.height; y++) {
      for (let x = 0; x < loop.map.width; x++) {
        if (loop.map.get(x, y)?.territory !== PLAYER_ID) continue;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nt = loop.map.get(x + dx, y + dy);
            if (!nt) continue;
            expect(nt.visibility).toBeGreaterThan(0);
            expect(loop.map.isExplored(x + dx, y + dy)).toBe(true);
          }
        }
      }
    }

    // Enemy Castle territory remains unrevealed
    expect(loop.map.get(p2Castle.x, p2Castle.y)?.visibility).toBe(0);
    expect(loop.map.isExplored(p2Castle.x, p2Castle.y)).toBe(false);
  });

  test('CombatAI does not friendly-fire units with the same ownerId', () => {
    const um = new UnitManager();
    const a = um.spawnUnit(UnitKind.Swordsman, 10, 10);
    const b = um.spawnUnit(UnitKind.Swordsman, 11, 10);
    a.ownerId = PLAYER_ID;
    b.ownerId = PLAYER_ID;
    a.stance = UnitStance.Aggressive;
    b.stance = UnitStance.Aggressive;

    const ai = new CombatAI(um);
    ai.tick();
    expect(a.attackTargetId).toBeNull();
    expect(b.attackTargetId).toBeNull();

    // Enemy unit within range IS attacked
    const enemy = um.spawnUnit(UnitKind.Swordsman, 12, 10);
    enemy.ownerId = ENEMY_ID;
    enemy.stance = UnitStance.Passive;
    ai.tick();
    expect(a.attackTargetId).toBe(enemy.id);
  });

  test('Map.getHeightAt bilinearly interpolates elevation', () => {
    const map = new GameMap(10, 10, 'demo');
    map.setElevation(4, 4, 0);
    map.setElevation(5, 4, 2);
    map.setElevation(4, 5, 0);
    map.setElevation(5, 5, 2);

    expect(map.getHeightAt(4, 4)).toBeCloseTo(0);
    expect(map.getHeightAt(5, 4)).toBeCloseTo(2 * GameMap.ELEVATION_SCALE);
    expect(map.getHeightAt(4.5, 4.5)).toBeCloseTo(1 * GameMap.ELEVATION_SCALE);
  });

  test('recruitPlayerUnit requires a completed Barracks for soldiers, spends weapon and spawns owned soldier', () => {
    const loop = createRomanSkirmish();
    const weaponsBefore = loop.economy.resources[ResourceType.Weapons];

    // Without a Barracks, soldier recruitment must fail (never fall back to Castle)
    const noBarracks = recruitPlayerUnit(loop, UnitKind.Swordsman);
    expect(noBarracks.ok).toBe(false);
    expect(noBarracks.reason).toMatch(/Barracks/i);
    expect(loop.economy.resources[ResourceType.Weapons]).toBe(weaponsBefore);

    // Build a completed Barracks -> recruiting a soldier succeeds
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    loop.economy.buildings.push({
      index: loop.economy.nextBuildingIndex++,
      kind: BuildingType.Barracks,
      x: castle.x + 4,
      y: castle.y,
      hp: 240,
      maxHp: 240,
      constructionProgress: 1.0,
      isActive: true,
      productionProgress: 0,
      productionCounter: 0,
      inputBuffer: new Array(29).fill(0),
      outputBuffer: new Array(29).fill(0),
      assignedSettlers: [],
      maxSettlers: 0,
      destructionTimer: null,
      destructionProgress: null,
      ownerId: PLAYER_ID,
      garrisonUnitIds: [],
    });

    const res = recruitPlayerUnit(loop, UnitKind.Swordsman);
    expect(res.ok).toBe(true);
    expect(loop.economy.resources[ResourceType.Weapons]).toBe(weaponsBefore - 1);
    const spawned = loop.unitManager.getUnit(res.unitId!);
    expect(spawned?.ownerId).toBe(PLAYER_ID);
  });

  test('checkMatchOutcome returns victory when all enemy fighters are defeated', () => {
    const loop = createRomanSkirmish();
    for (const u of loop.unitManager.units) {
      if (u.ownerId === ENEMY_ID) u.takeDamage(9999);
    }
    expect(checkMatchOutcome(loop)).toBe('victory');
  });

  test('Viking skirmish starts with bonus timber and honey/mead', () => {
    const loop = createRomanSkirmish({ width: 80, height: 80, nation: 'vikings' });
    expect(loop.economy.resources[ResourceType.Wood]).toBe(32);
    expect(loop.economy.resources[ResourceType.Planks]).toBe(22);
    expect(loop.economy.resources[ResourceType.Honey]).toBe(6);
    expect(loop.economy.resources[ResourceType.Mead]).toBe(4);
  });

  test('Mayans, Trojans, and Dark Tribe skirmishes start with faction bonuses', () => {
    const mayans = createRomanSkirmish({ width: 80, height: 80, nation: 'mayans' });
    expect(mayans.economy.resources[ResourceType.Gold]).toBe(8);
    expect(mayans.economy.resources[ResourceType.Stone]).toBe(28);

    const trojans = createRomanSkirmish({ width: 80, height: 80, nation: 'trojans' });
    expect(trojans.economy.resources[ResourceType.Sulfur]).toBe(6);
    expect(trojans.economy.resources[ResourceType.Weapons]).toBe(6);

    const dark = createRomanSkirmish({ width: 80, height: 80, nation: 'dark' });
    expect(dark.economy.resources[ResourceType.Coal]).toBe(10);
    expect(dark.economy.resources[ResourceType.Weapons]).toBe(6);
  });

  test('starts with enough free settlers (>= 16) and housing cap (>= 28) for early expansion', () => {
    const loop = createRomanSkirmish();
    const initialFree = loop.getFreeSettlerCount(PLAYER_ID);
    expect(initialFree).toBeGreaterThanOrEqual(16);
    expect(loop.getHousingCap(PLAYER_ID)).toBeGreaterThanOrEqual(28);

    // Assigning a settler to a building or construction site reduces free settler count
    const settler = loop.unitManager
      .getAliveUnits()
      .find(u => u.ownerId === PLAYER_ID && u.kind === UnitKind.Settler)!;
    settler.assignedBuilding = 99;
    expect(loop.getFreeSettlerCount(PLAYER_ID)).toBe(initialFree - 1);

    settler.assignedBuilding = null;
    settler.constructionRole = 'builder';
    expect(loop.getFreeSettlerCount(PLAYER_ID)).toBe(initialFree - 1);
  });
});
