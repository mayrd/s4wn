import { createRomanSkirmish, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { MagicSystem, getSpellsForNation } from '../MagicSystem';
import { BuildingType, ResourceType } from '../../economy/types';

describe('MagicSystem', () => {
  it('regenerates mana faster with completed Temples', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64, nation: 'romans' });
    const magic = new MagicSystem();
    const baseRate = magic.getManaPerSecond(loop.economy);

    // Add a completed SmallTemple for Player 1
    loop.economy.buildings.push({
      ...loop.economy.buildings[0],
      index: 999,
      kind: BuildingType.SmallTemple,
      ownerId: PLAYER_ID,
      constructionProgress: 1.0,
    });

    expect(magic.getManaPerSecond(loop.economy)).toBeGreaterThan(baseRate);
  });

  it('casts forest_blessing and deducts mana while granting Wood and Planks', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64, nation: 'vikings' });
    const magic = new MagicSystem();
    const woodBefore = loop.economy.resources[ResourceType.Wood];
    const planksBefore = loop.economy.resources[ResourceType.Planks];

    const res = magic.castSpell('forest_blessing', 'vikings', loop.economy, loop.unitManager);
    expect(res.ok).toBe(true);
    expect(magic.mana).toBe(5);
    expect(loop.economy.resources[ResourceType.Wood]).toBe(woodBefore + 10);
    expect(loop.economy.resources[ResourceType.Planks]).toBe(planksBefore + 6);
  });

  it('rejects spells when mana is insufficient and strikes enemies with wrath_of_gods', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64, nation: 'romans' });
    const magic = new MagicSystem();

    const fail = magic.castSpell('wrath_of_gods', 'romans', loop.economy, loop.unitManager);
    expect(fail.ok).toBe(false);

    magic.mana = 80;
    const enemy = loop.unitManager.getAliveUnits().find(u => u.ownerId === ENEMY_ID)!;
    const hpBefore = enemy.hp;

    const hit = magic.castSpell('wrath_of_gods', 'romans', loop.economy, loop.unitManager);
    expect(hit.ok).toBe(true);
    expect(enemy.hp).toBeLessThan(hpBefore);
    expect(getSpellsForNation('mayans')).toHaveLength(4);
  });
});
