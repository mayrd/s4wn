import { createRomanSkirmish, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { traceRoadLine } from '../RoadNetwork';
import { evaluateCampaignMission } from '../CampaignMissions';
import { MagicSystem } from '../MagicSystem';
import { BuildingType, ResourceType, RESOURCE_COUNT } from '../../economy/types';
import { Terrain, UnitKind } from '../types';

describe('Tracks 2–4: Economy Depth, Campaign Objectives, Faction Magic & Pacing', () => {
  test('Track 2a: finite mountain ore veins track remaining reserves, extract ore, and drop to 0.25x on depletion', () => {
    const loop = createRomanSkirmish();
    const veins = loop.geologist.getAllVeins();
    expect(veins.length).toBeGreaterThan(0);

    const targetVein = veins[0];
    expect(targetVein.maxAmount).toBe(targetVein.richness * 20);
    expect(targetVein.remaining).toBe(targetVein.maxAmount);

    // Survey around targetVein
    loop.geologist.surveyAround(targetVein.x, targetVein.y, 4);
    expect(targetVein.discovered).toBe(true);

    const mineKind =
      targetVein.resource === ResourceType.Coal
        ? BuildingType.CoalMine
        : targetVein.resource === ResourceType.IronOre
          ? BuildingType.IronOreMine
          : targetVein.resource === ResourceType.Gold
            ? BuildingType.GoldMine
            : BuildingType.SulfurMine;

    expect(loop.geologist.getMineBonusMultiplier(mineKind, targetVein.x, targetVein.y)).toBe(1.5);

    // Exhaust the vein completely
    const res = loop.geologist.extractFromMine(mineKind, targetVein.x, targetVein.y, targetVein.maxAmount);
    expect(res.extracted).toBe(targetVein.maxAmount);
    expect(res.depletedNow).toBe(true);
    expect(targetVein.remaining).toBe(0);
    expect(loop.geologist.getMineBonusMultiplier(mineKind, targetVein.x, targetVein.y)).toBe(0.25);
  });

  test('Track 2b: traceRoadLine & buildStoneRoadLine pave continuous cobblestone paths inside owned territory', () => {
    const line = traceRoadLine(10, 10, 15, 13);
    expect(line[0]).toEqual({ x: 10, y: 10 });
    expect(line[line.length - 1]).toEqual({ x: 15, y: 13 });
    expect(line.length).toBe(6);

    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(b => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    // Ensure a small grass strip inside player territory
    for (let x = castle.x - 4; x <= castle.x + 4; x++) {
      const t = loop.map.get(x, castle.y + 3)!;
      t.terrain = Terrain.Grass;
      t.territory = PLAYER_ID;
    }
    const paved = loop.roadNetwork.buildStoneRoadLine(
      castle.x - 3,
      castle.y + 3,
      castle.x + 3,
      castle.y + 3,
      loop.map,
      PLAYER_ID,
    );
    expect(paved).toBe(7);
    expect(loop.roadNetwork.getSpeedMultiplier(castle.x, castle.y + 3)).toBe(1.25);
  });

  test('Track 3a: evaluateCampaignMission tracks live objectives across all 4 missions and locales', () => {
    const loop = createRomanSkirmish();

    const m1 = evaluateCampaignMission('m1_romans', loop, 'de')!;
    expect(m1.title).toContain('Römisches Kernland');
    expect(m1.objectives).toHaveLength(3);
    expect(m1.objectives[0].done).toBe(false);

    // Add a completed Sawmill -> objective 1 completes
    loop.economy.buildings.push({
      index: loop.economy.nextBuildingIndex++,
      kind: BuildingType.Sawmill,
      x: 20,
      y: 20,
      hp: 120,
      maxHp: 120,
      constructionProgress: 1.0,
      isActive: true,
      productionProgress: 0,
      productionCounter: 0,
      inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      outputBuffer: new Array(RESOURCE_COUNT).fill(0),
      assignedSettlers: [],
      maxSettlers: 1,
      destructionTimer: null,
      destructionProgress: null,
      ownerId: PLAYER_ID,
      garrisonUnitIds: [],
    });
    const m1After = evaluateCampaignMission('m1_romans', loop, 'en')!;
    expect(m1After.objectives[0].done).toBe(true);
    expect(m1After.objectives[0].progress).toBe('1/1');

    // Verify all 4 missions evaluate cleanly
    expect(evaluateCampaignMission('m2_vikings', loop, 'fr')?.objectives.length).toBe(3);
    expect(evaluateCampaignMission('m3_mayans', loop, 'es')?.objectives.length).toBe(3);
    expect(evaluateCampaignMission('m4_trojans', loop, 'en')?.objectives.length).toBe(3);
  });

  test('Track 3b: MagicSystem applies faction-unique divine perks for Romans, Vikings, Mayans, and Trojans', () => {
    const loop = createRomanSkirmish();
    const magic = new MagicSystem();

    // Romans golden_harvest -> +4 Wine bonus
    magic.mana = 100;
    const wineBefore = loop.economy.resources[ResourceType.Wine] ?? 0;
    magic.castSpell('golden_harvest', 'romans', loop.economy, loop.unitManager);
    expect(loop.economy.resources[ResourceType.Wine]).toBe(wineBefore + 4);

    // Mayans golden_harvest -> +10 Gold bonus (vs +4 standard)
    magic.mana = 100;
    const goldBefore = loop.economy.resources[ResourceType.Gold] ?? 0;
    magic.castSpell('golden_harvest', 'mayans', loop.economy, loop.unitManager);
    expect(loop.economy.resources[ResourceType.Gold]).toBe(goldBefore + 10);

    // Vikings wrath_of_gods -> 75 damage
    magic.mana = 100;
    const enemy = loop.unitManager.getAliveUnits().find(u => u.ownerId === ENEMY_ID)!;
    const hpBefore = enemy.hp;
    magic.castSpell('wrath_of_gods', 'vikings', loop.economy, loop.unitManager);
    expect(hpBefore - enemy.hp).toBe(75);

    // Trojans divine_heal -> +65 HP heal
    magic.mana = 100;
    const friendly = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 20);
    friendly.ownerId = PLAYER_ID;
    friendly.hp = 10;
    magic.castSpell('divine_heal', 'trojans', loop.economy, loop.unitManager);
    expect(friendly.hp).toBe(75);
  });

  test('Track 4: headless multi-tick pacing runs cleanly across Easy and Hard difficulties without stalling', () => {
    const easy = createRomanSkirmish({ width: 80, height: 80, difficulty: 'easy' });
    const hard = createRomanSkirmish({ width: 80, height: 80, difficulty: 'hard' });

    for (let i = 0; i < 60; i++) {
      easy.update(0.1);
      hard.update(0.1);
    }

    expect(easy.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.enemyAI.getTuning().maxGarrison).toBeGreaterThan(easy.enemyAI.getTuning().maxGarrison);
  });
});
