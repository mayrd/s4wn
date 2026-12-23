import { BuildingType, ResourceType } from '../../economy/types';
import { DiplomacyManager } from '../Diplomacy';
import { Economy } from '../Economy';
import { Map as TileMap } from '../Map';
import { Terrain, UnitKind } from '../types';
import { UnitManager } from '../UnitManager';
import {
  RECONNECT_STORAGE_KEY,
  buildMatchStandings,
  clearReconnectSession,
  executeAllyResourceGift,
  loadReconnectSession,
  saveReconnectSession,
} from '../CouchCoopActions';

function makeMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    raw: store,
  };
}

function prepTile(map: TileMap, x: number, y: number, ownerId: number) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = map.get(x + dx, y + dy);
      if (t) {
        t.terrain = Terrain.Grass;
        t.elevation = 0;
        t.territory = ownerId;
      }
    }
  }
}

describe('CouchCoopActions (Pure Simulation Helpers)', () => {
  test('executeAllyResourceGift transfers resources cleanly to allies and blocks invalid gifts', () => {
    const economy = new Economy();
    const diplomacy = new DiplomacyManager();
    diplomacy.setTeam(1, 1);
    diplomacy.setTeam(2, 1);
    diplomacy.setTeam(3, 2);

    // Record baseline starting stockpiles (Economy seeds starter resources)
    const p1PlanksBefore = economy.getResource(ResourceType.Planks, 1);
    const p2PlanksBefore = economy.getResource(ResourceType.Planks, 2);
    const p1GoldBefore = economy.getResource(ResourceType.Gold, 1);

    // Invalid amount
    expect(executeAllyResourceGift(economy, diplomacy, 1, 2, ResourceType.Planks, 0)).toMatchObject({
      ok: false,
      failCode: 'invalid_amount',
    });

    // Self gift
    expect(executeAllyResourceGift(economy, diplomacy, 1, 1, ResourceType.Planks, 2)).toMatchObject({
      ok: false,
      failCode: 'self',
    });

    // Hostile target
    expect(executeAllyResourceGift(economy, diplomacy, 1, 3, ResourceType.Planks, 2)).toMatchObject({
      ok: false,
      failCode: 'not_ally',
    });

    // Insufficient stock
    expect(
      executeAllyResourceGift(economy, diplomacy, 1, 2, ResourceType.Gold, p1GoldBefore + 5),
    ).toMatchObject({
      ok: false,
      failCode: 'no_stock',
    });

    // Valid tax-free transfer to ally
    const res = executeAllyResourceGift(economy, diplomacy, 1, 2, ResourceType.Planks, 5);
    expect(res).toEqual({ ok: true, transferred: 5 });
    expect(economy.getResource(ResourceType.Planks, 1)).toBe(p1PlanksBefore - 5);
    expect(economy.getResource(ResourceType.Planks, 2)).toBe(p2PlanksBefore + 5);

    // Recipient storage full: overflow is returned safely to sender with no loss
    const s1Before = economy.getResource(ResourceType.Stone, 1);
    economy.addResource(ResourceType.Stone, economy.storageCapacity, 2);
    const s1Ready = Math.max(s1Before, 5);
    if (s1Before < 5) economy.addResource(ResourceType.Stone, 5 - s1Before, 1);
    expect(executeAllyResourceGift(economy, diplomacy, 1, 2, ResourceType.Stone, 5)).toMatchObject({
      ok: false,
      transferred: 0,
      failCode: 'storage_full',
    });
    expect(economy.getResource(ResourceType.Stone, 1)).toBe(s1Ready);
    expect(economy.getResource(ResourceType.Stone, 2)).toBe(economy.storageCapacity);
  });

  test('buildMatchStandings sorts winners first and counts buildings & soldiers per player', () => {
    const map = new TileMap(24, 24);
    const economy = new Economy();
    const diplomacy = new DiplomacyManager();
    const unitManager = new UnitManager();

    diplomacy.setTeam(1, 1);
    diplomacy.setTeam(2, 1);
    diplomacy.setTeam(3, 2);

    prepTile(map, 4, 4, 1);
    prepTile(map, 10, 4, 2);
    prepTile(map, 16, 4, 2);
    prepTile(map, 18, 18, 3);

    const b1 = economy.tryPlaceBuilding(BuildingType.Castle, 4, 4, map, 1);
    expect(b1).not.toBeNull();
    b1!.constructionProgress = 1;

    const b2 = economy.tryPlaceBuilding(BuildingType.Castle, 10, 4, map, 2);
    expect(b2).not.toBeNull();
    b2!.constructionProgress = 1;

    const b3 = economy.tryPlaceBuilding(BuildingType.Woodcutter, 16, 4, map, 2);
    expect(b3).not.toBeNull();
    b3!.constructionProgress = 1;

    const b4 = economy.tryPlaceBuilding(BuildingType.Woodcutter, 18, 18, map, 3);
    expect(b4).not.toBeNull();
    b4!.constructionProgress = 1;

    const u1 = unitManager.spawnUnit(UnitKind.Swordsman, 5, 5);
    u1.ownerId = 1;
    const u2 = unitManager.spawnUnit(UnitKind.Bowman, 11, 5);
    u2.ownerId = 2;
    const u3 = unitManager.spawnUnit(UnitKind.Swordsman, 12, 5);
    u3.ownerId = 2;
    const u4 = unitManager.spawnUnit(UnitKind.Settler, 12, 6); // civilian ignored
    u4.ownerId = 2;

    const standings = buildMatchStandings(
      {
        economy,
        unitManager,
        diplomacy,
        localPlayerId: 1,
        seatNations: { 1: 'romans', 2: 'vikings', 3: 'mayans', 4: 'romans' },
      },
      [1, 2, 3],
      [1, 2],
      'victory',
    );

    expect(standings.map((s) => s.playerId)).toEqual([1, 2, 3]);
    expect(standings[0]).toMatchObject({
      playerId: 1,
      nation: 'romans',
      team: 1,
      isHuman: true,
      castleAlive: true,
      buildings: 1,
      isWinner: true,
      soldiers: 1,
    });
    expect(standings[1]).toMatchObject({
      playerId: 2,
      nation: 'vikings',
      team: 1,
      isHuman: true,
      castleAlive: true,
      buildings: 2,
      isWinner: true,
      soldiers: 2,
    });
    expect(standings[2]).toMatchObject({
      playerId: 3,
      nation: 'mayans',
      team: 2,
      isHuman: false,
      castleAlive: false,
      buildings: 1,
      isWinner: false,
      soldiers: 0,
    });
  });

  test('reconnect session persistence handles valid, expired, corrupt, and cleared entries', () => {
    const storage = makeMemoryStorage();
    const t0 = 1_700_000_000_000;

    saveReconnectSession({ roomCode: 'abc1', playerId: 2, nation: 'vikings' }, storage, t0);
    expect(loadReconnectSession(storage, t0 + 10_000)).toEqual({
      roomCode: 'ABC1',
      playerId: 2,
      nation: 'vikings',
      savedAt: t0,
    });

    // Expired after 30 minutes
    expect(loadReconnectSession(storage, t0 + 31 * 60 * 1000)).toBeNull();
    expect(storage.raw.has(RECONNECT_STORAGE_KEY)).toBe(false);

    // Corrupt JSON
    storage.setItem(RECONNECT_STORAGE_KEY, '{bad-json');
    expect(loadReconnectSession(storage, t0)).toBeNull();

    // Invalid player slot
    storage.setItem(
      RECONNECT_STORAGE_KEY,
      JSON.stringify({ roomCode: 'WXYZ', playerId: 9, nation: 'romans', savedAt: t0 }),
    );
    expect(loadReconnectSession(storage, t0)).toBeNull();

    // Clear helper
    saveReconnectSession({ roomCode: 'zz99', playerId: 1, nation: 'mayans' }, storage, t0);
    clearReconnectSession(storage);
    expect(loadReconnectSession(storage, t0)).toBeNull();
  });
});
