import { createRomanSkirmish, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { EnemyAI } from '../EnemyAI';
import { UnitKind, UnitState } from '../types';

describe('EnemyAI', () => {
  test('dispatches deployed non-garrisoned enemy defenders when a player unit approaches the outpost', () => {
    const loop = createRomanSkirmish();
    const enemyCastle = loop.economy.buildings.find(b => b.ownerId === ENEMY_ID)!;

    // Deployed perimeter guard (starting soldiers stay garrisoned inside Castle/Tower)
    const deployedGuard = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyCastle.x - 2, enemyCastle.y - 2);
    deployedGuard.ownerId = ENEMY_ID;

    // Spawn a player soldier near the enemy castle
    const scout = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyCastle.x - 8, enemyCastle.y - 8);
    scout.ownerId = PLAYER_ID;

    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager);
    for (let i = 0; i < 5; i++) ai.tick();

    const movingEnemies = loop.unitManager
      .getAliveUnits()
      .filter(u => u.ownerId === ENEMY_ID && u.state === UnitState.Moving);
    expect(movingEnemies.length).toBeGreaterThan(0);
  });

  test('enemy GuardTower fires defensive arrows from its real garrisoned Bowman', () => {
    const loop = createRomanSkirmish();
    const enemyTower = loop.economy.buildings.find(b => b.ownerId === ENEMY_ID && b.x !== Math.floor(loop.map.width * 0.72))!;

    const attacker = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyTower.x - 3, enemyTower.y - 2);
    attacker.ownerId = PLAYER_ID;
    const hpBefore = attacker.hp;

    let projectilesFired = 0;
    for (let i = 0; i < 60; i++) {
      loop.state.ticks++;
      loop.tickPlayerDefenseAndHealing();
      projectilesFired += loop.drainTowerProjectiles().length;
    }

    expect(attacker.hp).toBeLessThan(hpBefore);
    expect(projectilesFired).toBeGreaterThan(0);
  });

  test('expands enemy settlement with new buildings over time', () => {
    const loop = createRomanSkirmish();
    const initialCount = loop.economy.buildings.filter(b => b.ownerId === ENEMY_ID).length;
    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager);

    for (let i = 0; i < 305; i++) ai.tick();

    const afterCount = loop.economy.buildings.filter(b => b.ownerId === ENEMY_ID).length;
    expect(afterCount).toBeGreaterThan(initialCount);
  });
});
