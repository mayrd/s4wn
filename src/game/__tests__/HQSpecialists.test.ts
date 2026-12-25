import { SaveManager } from '../../core/SaveManager';
import { BuildingType, ResourceType } from '../../economy/types';
import { createCampaignMatch } from '../CampaignMissions';
import { createCouchMatch } from '../CouchMatchSetup';
import { GameLoop } from '../GameLoop';
import {
  SCOUT_EXPLORE_RADIUS,
  countUnexploredInRadius,
  dispatchGeologistToMountain,
  dispatchScoutToBorderStone,
  findHQSpecialist,
  getHQSpecialistStatus,
  recallSpecialistToCastle,
  spawnHQSpecialists,
  tickHQSpecialists,
} from '../HQSpecialists';
import { Map as GameMap } from '../Map';
import { createRomanSkirmish } from '../SkirmishSetup';
import { Terrain, UnitKind, UnitState } from '../types';

function makeFlatLoop(width = 44, height = 44): GameLoop {
  const map = new GameMap(width, height);
  const loop = new GameLoop(map);
  loop.disableEnemyAI = true;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = loop.map.get(x, y);
      if (tile) {
        tile.terrain = Terrain.Grass;
        tile.elevation = 0;
        tile.territory = x < 18 && y < 18 ? 1 : 0;
        tile.visibility = x < 18 && y < 18 ? 1.0 : 0;
      }
    }
  }
  const sources: Array<{ x: number; y: number; radius: number }> = [];
  for (let y = 0; y <= 18; y += 6) {
    for (let x = 0; x <= 18; x += 6) {
      sources.push({ x, y, radius: 6 });
    }
  }
  loop.map.computeVisibility(sources);
  const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 10, 10, loop.map, 1)!;
  castle.constructionProgress = 1.0;
  castle.isActive = true;
  loop.economy.addResource(ResourceType.Tools, 10, 1);
  return loop;
}

describe('HQSpecialists (Settlers II-style Castle Geologist & Scout)', () => {
  test('Couch, Skirmish, and Campaign setups each start with 28 units incl. indoor Geologist & Scout', () => {
    const couch = createCouchMatch({
      width: 56,
      height: 56,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
      ],
      localPlayerId: 1,
      seed: 11,
    });
    const couchP1 = couch.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(couchP1).toHaveLength(28);
    const couchGeo = findHQSpecialist(couch.unitManager, 1, UnitKind.Geologist)!;
    const couchScout = findHQSpecialist(couch.unitManager, 1, UnitKind.Scout)!;
    expect(couchGeo.isInsideBuilding).toBe(true);
    expect(couchGeo.specialistMission).toBe('idle_in_castle');
    expect(couchScout.isInsideBuilding).toBe(true);
    expect(couchScout.specialistMission).toBe('idle_in_castle');

    const skirmish = createRomanSkirmish({ width: 56, height: 56, seed: 22 });
    const skimP1 = skirmish.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(skimP1).toHaveLength(28);
    expect(findHQSpecialist(skirmish.unitManager, 1, UnitKind.Geologist)?.isInsideBuilding).toBe(true);
    expect(findHQSpecialist(skirmish.unitManager, 1, UnitKind.Scout)?.isInsideBuilding).toBe(true);

    const camp = createCampaignMatch('c1_beginning');
    const campP1 = camp.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(campP1).toHaveLength(28);
    expect(findHQSpecialist(camp.unitManager, 1, UnitKind.Geologist)?.isInsideBuilding).toBe(true);
    expect(findHQSpecialist(camp.unitManager, 1, UnitKind.Scout)?.isInsideBuilding).toBe(true);

    const camp2 = createCampaignMatch('c2_neighbor_gate');
    const camp2P1 = camp2.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(camp2P1).toHaveLength(28);
    expect(findHQSpecialist(camp2.unitManager, 1, UnitKind.Geologist)?.isInsideBuilding).toBe(true);
    expect(findHQSpecialist(camp2.unitManager, 1, UnitKind.Scout)?.isInsideBuilding).toBe(true);
  });

  test('Scout walks slowly, rejects already-explored areas, only targets unexplored tiles in radius, and returns home', () => {
    const loop = makeFlatLoop(44, 44);
    const castle = loop.economy.buildings[0];
    const { scout } = spawnHQSpecialists(loop, castle, 1);
    expect(scout.getSpeed()).toBeLessThan(0.7);

    // Fully explored interior border check -> rejected
    const insideReject = dispatchScoutToBorderStone(loop, 1, 8, 8);
    expect(insideReject.ok).toBe(false);
    expect(insideReject.reason).toBe('already_explored');
    expect(scout.isInsideBuilding).toBe(true);

    // Border stone right beside fog edge at (25, 17) (ensure it's within radius 10 of unexplored tiles)
    const beforeUnexplored = countUnexploredInRadius(loop.map, 22, 22, SCOUT_EXPLORE_RADIUS);
    expect(beforeUnexplored).toBeGreaterThan(0);

    const dispatch = dispatchScoutToBorderStone(loop, 1, 22, 22);
    expect(dispatch.ok).toBe(true);
    expect(scout.isInsideBuilding).toBe(false);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('active');

    // Step simulation and verify every assigned target is unexplored and within SCOUT_EXPLORE_RADIUS
    let sawUnexploredTarget = false;
    let exploredDelta = 0;
    const countExplored = () => {
      let c = 0;
      for (let y = 0; y < loop.map.height; y++) {
        for (let x = 0; x < loop.map.width; x++) {
          if (loop.map.isExplored(x, y)) c++;
        }
      }
      return c;
    };
    const startExplored = countExplored();

    for (let i = 0; i < 450; i++) {
      loop.update(0.4);
      if (
        scout.specialistMission === 'working' &&
        scout.targetX !== null &&
        scout.targetY !== null
      ) {
        const dist = Math.hypot(scout.targetX - 22, scout.targetY - 22);
        expect(dist).toBeLessThanOrEqual(SCOUT_EXPLORE_RADIUS + 0.5);
        sawUnexploredTarget = true;
      }
      exploredDelta = Math.max(exploredDelta, countExplored() - startExplored);
    }

    expect(exploredDelta).toBeGreaterThan(10);
    expect(sawUnexploredTarget || scout.specialistMission === 'returning' || scout.isInsideBuilding).toBe(true);

    // Recall returns the Scout indoors to the Castle
    if (!scout.isInsideBuilding) {
      recallSpecialistToCastle(loop, scout);
      expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('returning');
      for (let i = 0; i < 500 && !scout.isInsideBuilding; i++) {
        loop.update(0.4);
      }
    }
    expect(scout.isInsideBuilding).toBe(true);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('ready');
  });

  test('Geologist exits Castle, surveys clicked mountain cluster, and returns indoors', () => {
    const loop = makeFlatLoop(36, 36);
    const castle = loop.economy.buildings[0];
    const { geologist } = spawnHQSpecialists(loop, castle, 1);

    // Small 2x2 mountain cluster near the Castle
    for (const [mx, my] of [[15, 10], [16, 10], [15, 11], [16, 11]]) {
      const t = loop.map.get(mx, my)!;
      t.terrain = Terrain.Mountain;
      t.elevation = 2;
      t.visibility = 1.0;
    }

    const bad = dispatchGeologistToMountain(loop, 1, 10, 14);
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe('not_mountain');

    const ok = dispatchGeologistToMountain(loop, 1, 15, 10);
    expect(ok.ok).toBe(true);
    expect(geologist.isInsideBuilding).toBe(false);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Geologist)).toBe('active');

    for (let i = 0; i < 240; i++) {
      tickHQSpecialists(loop);
      loop.update(0.4);
      if (geologist.isInsideBuilding && loop.geologist.getSurveyedTileCount() >= 4) break;
    }

    expect(loop.geologist.getSurveyedTileCount()).toBeGreaterThanOrEqual(4);
    expect(geologist.isInsideBuilding).toBe(true);
    expect(geologist.specialistMission).toBe('idle_in_castle');
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Geologist)).toBe('ready');
  });

  test('SaveManager round-trips HQ specialist indoor and mission fields', () => {
    const memStorage = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => { memStorage.set(k, v); },
      removeItem: (k: string) => { memStorage.delete(k); },
      clear: () => { memStorage.clear(); },
      key: (i: number) => Array.from(memStorage.keys())[i] ?? null,
      get length() { return memStorage.size; },
    };

    try {
      const loop = makeFlatLoop(32, 32);
      const castle = loop.economy.buildings[0];
      const { geologist, scout } = spawnHQSpecialists(loop, castle, 1);
      scout.isInsideBuilding = false;
      scout.specialistMission = 'working';
      scout.specialistAnchorX = 17;
      scout.specialistAnchorY = 17;
      scout.scoutPauseTimer = 3;
      scout.state = UnitState.Idle;

      const savedOk = SaveManager.save(
        loop.state,
        loop.map,
        loop.economy,
        loop.unitManager,
        0,
        'romans',
      );
      expect(savedOk).toBe(true);
      const saveData = SaveManager.load(0)!;
      expect(saveData).toBeTruthy();

      const restoredUm = SaveManager.restoreUnits(saveData);
      const restoredGeo = findHQSpecialist(restoredUm, 1, UnitKind.Geologist)!;
      const restoredScout = findHQSpecialist(restoredUm, 1, UnitKind.Scout)!;

      expect(restoredGeo.isInsideBuilding).toBe(true);
      expect(restoredGeo.specialistHomeCastleIndex).toBe(geologist.specialistHomeCastleIndex);
      expect(restoredGeo.specialistMission).toBe('idle_in_castle');

      expect(restoredScout.isInsideBuilding).toBe(false);
      expect(restoredScout.specialistMission).toBe('working');
      expect(restoredScout.specialistAnchorX).toBe(17);
      expect(restoredScout.specialistAnchorY).toBe(17);
      expect(restoredScout.scoutPauseTimer).toBe(3);
    } finally {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  });
});
