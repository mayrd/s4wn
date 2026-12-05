import { Map as GameMap } from '../Map';
import { Terrain, UnitKind, UnitState } from '../types';
import { applyScenarioGeography, SCENARIO_PRESETS } from '../ScenarioPresets';
import {
  findIdleSpecialists,
  pickNextIdleSpecialist,
  SpecialistCandidate,
} from '../IdleSpecialistFinder';
import { SaveManager } from '../../core/SaveManager';
import { GameLoop } from '../GameLoop';

function makeSpecialist(
  id: number,
  kind: UnitKind,
  ownerId: number,
  state: UnitState = UnitState.Idle,
  opts: { alive?: boolean; garrisoned?: boolean; expanding?: boolean } = {},
): SpecialistCandidate {
  return {
    id,
    kind,
    ownerId,
    state,
    isExpandingBorder: opts.expanding ?? false,
    isAlive: () => opts.alive ?? true,
    isGarrisoned: () => opts.garrisoned ?? false,
  };
}

describe('Trojan Shores scenario preset', () => {
  test('is registered in SCENARIO_PRESETS and sculpts Aegean bays & marble ridges while preserving base clearings', () => {
    const preset = SCENARIO_PRESETS.find((s) => s.id === 'trojan_shores');
    expect(preset).toBeDefined();
    expect(preset?.recommendedTheme).toBe('spring');

    const map = new GameMap(64, 64, 'demo');
    const pCx = Math.floor(64 * 0.28);
    const pCy = Math.floor(64 * 0.28);
    map.get(pCx, pCy)!.terrain = Terrain.Grass;

    applyScenarioGeography(map, 'trojan_shores');

    // NW bay (around 15%, 82%) and SE bay (around 85%, 18%) should be Water
    const nwBayTile = map.get(Math.floor(64 * 0.15), Math.floor(64 * 0.82))!;
    const seBayTile = map.get(Math.floor(64 * 0.85), Math.floor(64 * 0.18))!;
    expect(nwBayTile.terrain).toBe(Terrain.Water);
    expect(seBayTile.terrain).toBe(Terrain.Water);

    // Flanking marble ridges should be Mountain with elevation >= 5
    const ridgeTile = map.get(Math.floor(64 * 0.46), Math.floor(64 * 0.24))!;
    expect(ridgeTile.terrain).toBe(Terrain.Mountain);
    expect(ridgeTile.elevation).toBeGreaterThanOrEqual(5);

    // Player base clearing remains untouched
    expect(map.get(pCx, pCy)!.terrain).toBe(Terrain.Grass);
  });
});

describe('IdleSpecialistFinder', () => {
  test('finds only alive, non-garrisoned, idle, non-expanding player specialists and wraps cleanly', () => {
    const units: SpecialistCandidate[] = [
      makeSpecialist(10, UnitKind.Pioneer, 0, UnitState.Idle),
      makeSpecialist(20, UnitKind.Geologist, 0, UnitState.Idle),
      makeSpecialist(25, UnitKind.Thief, 0, UnitState.Moving),      // busy
      makeSpecialist(30, UnitKind.Pioneer, 0, UnitState.Idle, { expanding: true }), // expanding
      makeSpecialist(35, UnitKind.Gardener, 0, UnitState.Idle, { alive: false }),   // dead
      makeSpecialist(40, UnitKind.Gardener, 1, UnitState.Idle),     // enemy
      makeSpecialist(45, UnitKind.Swordsman, 0, UnitState.Idle),    // military, not specialist
      makeSpecialist(50, UnitKind.Gardener, 0, UnitState.Idle),
    ];

    const idle = findIdleSpecialists(units, 0);
    expect(idle.map((u) => u.id)).toEqual([10, 20, 50]);

    expect(pickNextIdleSpecialist(units, 0, null)?.id).toBe(10);
    expect(pickNextIdleSpecialist(units, 0, 10)?.id).toBe(20);
    expect(pickNextIdleSpecialist(units, 0, 20)?.id).toBe(50);
    expect(pickNextIdleSpecialist(units, 0, 50)?.id).toBe(10); // wraps around
  });
});

describe('SaveManager slot metadata & deleteSave', () => {
  test('exposes victoryMode & campaignMissionId in listSlots and clears slot on deleteSave', () => {
    const store = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    });

    try {
      const loop = new GameLoop(new GameMap(16, 16, 'demo'));
      SaveManager.save(loop.state, loop.map, loop.economy, loop.unitManager, 2, 'trojans', {
        victoryMode: 'economic',
        campaignMissionId: 'm8_trojan_citadel',
      });

      const slots = SaveManager.listSlots();
      expect(slots[1]?.nation).toBe('trojans');
      expect(slots[1]?.victoryMode).toBe('economic');
      expect(slots[1]?.campaignMissionId).toBe('m8_trojan_citadel');

      SaveManager.deleteSave(2);
      expect(SaveManager.listSlots()[1]).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });
});
