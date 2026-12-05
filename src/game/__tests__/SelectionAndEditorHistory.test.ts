import {
  selectUnitsByKind,
  applyShiftUnitClick,
  mergeShiftBoxSelection,
  SelectableUnit,
} from '../SelectionMath';
import {
  MapEditorHistory,
  captureMapSnapshot,
} from '../MapEditorHistory';
import { Map as GameMap } from '../Map';
import { Terrain, UnitKind } from '../types';
import { applyMapBrush } from '../MapEditorBrush';
import { SaveManager } from '../../core/SaveManager';
import { GameLoop } from '../GameLoop';

function makeUnit(
  id: number,
  kind: UnitKind,
  ownerId: number,
  alive = true,
  garrisoned = false,
): SelectableUnit {
  return {
    id,
    kind,
    ownerId,
    isAlive: () => alive,
    isGarrisoned: () => garrisoned,
  };
}

describe('RTS Selection Ergonomics (SelectionMath)', () => {
  test('selectUnitsByKind selects only alive, non-garrisoned units of the same owner and kind', () => {
    const units: SelectableUnit[] = [
      makeUnit(1, UnitKind.Swordsman, 0, true, false),
      makeUnit(2, UnitKind.Swordsman, 0, true, false),
      makeUnit(3, UnitKind.Swordsman, 0, false, false), // dead
      makeUnit(4, UnitKind.Swordsman, 0, true, true),  // garrisoned
      makeUnit(5, UnitKind.Swordsman, 1, true, false), // enemy
      makeUnit(6, UnitKind.Bowman, 0, true, false),    // different kind
    ];

    const selected = selectUnitsByKind(units, 0, UnitKind.Swordsman);
    expect(Array.from(selected).sort((a, b) => a - b)).toEqual([1, 2]);
  });

  test('applyShiftUnitClick toggles unit membership and mergeShiftBoxSelection unions sets', () => {
    const base = new Set<number>([1, 2]);
    const added = applyShiftUnitClick(base, 3);
    expect(Array.from(added).sort((a, b) => a - b)).toEqual([1, 2, 3]);

    const removed = applyShiftUnitClick(added, 2);
    expect(Array.from(removed).sort((a, b) => a - b)).toEqual([1, 3]);

    const merged = mergeShiftBoxSelection(removed, new Set<number>([3, 4, 5]));
    expect(Array.from(merged).sort((a, b) => a - b)).toEqual([1, 3, 4, 5]);
  });
});

describe('MapEditorHistory (Undo/Redo)', () => {
  test('supports multi-step undo/redo, clears redo on new push, and respects maxSteps', () => {
    const map = new GameMap(16, 16, 'demo');
    const history = new MapEditorHistory(2);

    const tile = map.get(8, 8)!;
    tile.terrain = Terrain.Grass;
    tile.elevation = 1;

    // Stroke 1: paint Forest
    history.pushSnapshot(captureMapSnapshot(map));
    applyMapBrush(map, 8, 8, 'forest', 1);
    expect(map.get(8, 8)!.terrain).toBe(Terrain.Forest);
    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);

    // Stroke 2: paint Water
    history.pushSnapshot(captureMapSnapshot(map));
    applyMapBrush(map, 8, 8, 'water', 1);
    expect(map.get(8, 8)!.terrain).toBe(Terrain.Water);
    expect(map.get(8, 8)!.elevation).toBe(0);

    // Undo Stroke 2 -> back to Forest
    expect(history.undo(map)).toBe(true);
    expect(map.get(8, 8)!.terrain).toBe(Terrain.Forest);
    expect(history.canRedo()).toBe(true);

    // Redo Stroke 2 -> back to Water
    expect(history.redo(map)).toBe(true);
    expect(map.get(8, 8)!.terrain).toBe(Terrain.Water);
    expect(history.canRedo()).toBe(false);

    // Undo twice -> back to Grass
    expect(history.undo(map)).toBe(true);
    expect(history.undo(map)).toBe(true);
    expect(map.get(8, 8)!.terrain).toBe(Terrain.Grass);
    expect(history.canUndo()).toBe(false);

    // Pushing a new stroke clears redo stack
    history.pushSnapshot(captureMapSnapshot(map));
    applyMapBrush(map, 8, 8, 'mountain', 1);
    expect(history.canRedo()).toBe(false);

    // Clear resets both stacks
    history.clear();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });
});

describe('SaveManager weatherOverride persistence', () => {
  test('persists and restores weatherOverride in SaveExtras', () => {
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
      const ok = SaveManager.save(
        loop.state,
        loop.map,
        loop.economy,
        loop.unitManager,
        1,
        'romans',
        { weatherOverride: 'snow', theme: 'winter' },
      );
      expect(ok).toBe(true);
      const loaded = SaveManager.load(1);
      expect(loaded?.weatherOverride).toBe('snow');
      expect(loaded?.theme).toBe('winter');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });
});
