/**
 * Unit tests for Military Depth & Siege Polish:
 * - Patrol, Attack-Move, and Stop tactical orders
 * - War Machine projectile targeting in CombatAI
 * - EnemyAI raid wave early-warning events & GameLoop AlertInbox integration
 */

import { Map as GameMap } from '../Map';
import { UnitManager } from '../UnitManager';
import { CombatAI } from '../CombatAI';
import { GameLoop } from '../GameLoop';
import { Terrain, UnitKind, UnitStance, UnitState } from '../types';
import { BuildingType } from '../../economy/types';

function makeFlatGrassMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
    }
  }
  return map;
}

describe('Military Tactics & Siege Polish', () => {
  it('patrolUnits cycles continuously between origin and destination waypoints', () => {
    const map = makeFlatGrassMap(20);
    const um = new UnitManager();
    const u = um.spawnUnit(UnitKind.Swordsman, 4, 4);
    u.ownerId = 1;
    u.stance = UnitStance.Passive;

    const ordered = um.patrolUnits([u.id], 9, 4, map);
    expect(ordered).toBe(1);
    expect(u.stance).toBe(UnitStance.Aggressive);
    expect(u.patrolRoute).toEqual({
      fromX: 4,
      fromY: 4,
      toX: 9,
      toY: 4,
      headingToEnd: true,
    });

    // Simulate arrival at destination waypoint
    u.x = 9;
    u.y = 4;
    u.path = null;
    u.state = UnitState.Idle;

    um.tickTacticalOrders(map);
    expect(u.patrolRoute?.headingToEnd).toBe(false);
    expect(u.state).toBe(UnitState.Moving);
  });

  it('attackMoveUnits resumes march when idle far from target and clears on arrival', () => {
    const map = makeFlatGrassMap(20);
    const um = new UnitManager();
    const u = um.spawnUnit(UnitKind.Bowman, 3, 3);
    u.ownerId = 1;

    expect(um.attackMoveUnits([u.id], 12, 3, map)).toBe(1);
    expect(u.attackMoveTarget).toEqual({ x: 12, y: 3 });

    // Interrupted mid-march (e.g. after finishing combat at x=7)
    u.x = 7;
    u.y = 3;
    u.path = null;
    u.state = UnitState.Idle;
    um.tickTacticalOrders(map);
    expect(u.state).toBe(UnitState.Moving);
    expect(u.attackMoveTarget).toEqual({ x: 12, y: 3 });

    // Arrives at target
    u.x = 12;
    u.y = 3;
    u.path = null;
    u.state = UnitState.Idle;
    um.tickTacticalOrders(map);
    expect(u.attackMoveTarget).toBeNull();
  });

  it('stopUnits halts movement, combat, patrol, and attack-move orders', () => {
    const map = makeFlatGrassMap(20);
    const um = new UnitManager();
    const u = um.spawnUnit(UnitKind.Swordsman, 4, 4);
    u.ownerId = 1;

    um.patrolUnits([u.id], 10, 4, map);
    u.attackTargetId = 99;
    expect(um.stopUnits([u.id])).toBe(1);
    expect(u.patrolRoute).toBeNull();
    expect(u.attackMoveTarget).toBeNull();
    expect(u.attackTargetId).toBeNull();
    expect(u.path).toBeNull();
    expect(u.state).toBe(UnitState.Idle);
  });

  it('CombatAI sets projectileTargetX/Y for WarMachine when engaging enemies', () => {
    const um = new UnitManager();
    const catapult = um.spawnUnit(UnitKind.WarMachine, 6, 6);
    catapult.ownerId = 1;
    catapult.stance = UnitStance.Aggressive;

    const enemy = um.spawnUnit(UnitKind.Swordsman, 10, 6);
    enemy.ownerId = 2;
    enemy.stance = UnitStance.Passive;

    const combatAI = new CombatAI(um);
    combatAI.tick();

    expect(catapult.attackTargetId).toBe(enemy.id);
    expect(catapult.projectileTargetX).toBe(enemy.x);
    expect(catapult.projectileTargetY).toBe(enemy.y);
  });

  it('EnemyAI emits raid warning events that GameLoop forwards to AlertInbox and combatVisualEvents', () => {
    const map = makeFlatGrassMap(32);
    const loop = new GameLoop(map);
    loop.enemyAI.setDifficulty('hard'); // raidInterval = 400, raidMinSquad = 4

    // Place Player 1 Castle and Enemy Castle well beyond ALERT_RADIUS (16) even with 28 starting settlers
    loop.economy.buildings.push(
      {
        index: loop.economy.nextBuildingIndex++,
        kind: BuildingType.Castle,
        x: 5,
        y: 5,
        hp: 400,
        maxHp: 400,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: [],
        outputBuffer: [],
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      },
      {
        index: loop.economy.nextBuildingIndex++,
        kind: BuildingType.Castle,
        x: 26,
        y: 26,
        hp: 400,
        maxHp: 400,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: [],
        outputBuffer: [],
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 2,
        garrisonUnitIds: [],
      },
    );

    // Spawn 7 enemy fighters at the enemy base (5 raiders + 2 garrison reserve per S2xS4 tower defense)
    for (let i = 0; i < 7; i++) {
      const e = loop.unitManager.spawnUnit(UnitKind.Swordsman, 25, 25);
      e.ownerId = 2;
      e.stance = UnitStance.StandGround;
    }

    // Advance 600 ticks -> NO early raid during buildup grace window
    let sawEarlyRaid = false;
    for (let t = 0; t < 600; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      const visuals = loop.drainCombatVisualEvents();
      if (visuals.some((v) => v.type === 'raid_warning')) {
        sawEarlyRaid = true;
      }
    }
    expect(sawEarlyRaid).toBe(false);

    // Advance through hard firstRaidTick (1350 ticks total) -> raid warning fires
    let sawRaidVisual = false;
    for (let t = 600; t < 1355; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      const visuals = loop.drainCombatVisualEvents();
      if (visuals.some((v) => v.type === 'raid_warning')) {
        sawRaidVisual = true;
      }
    }

    expect(sawRaidVisual).toBe(true);
    const raidAlert = loop.alertInbox
      .getAlerts()
      .find((a) => a.category === 'warfare' && a.title.includes('Raid'));
    expect(raidAlert).toBeDefined();
  });
});
