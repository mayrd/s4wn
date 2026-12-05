/**
 * S4WN v2 — Pure Map Editor Undo/Redo History (Babylon-free)
 *
 * Stores compact typed-array snapshots of tile terrain & elevation
 * so each brush stroke in the Map Editor can be undone and redone cleanly.
 */

import { Map as GameMap } from './Map';
import { Terrain } from './types';

export interface MapTileSnapshot {
  readonly width: number;
  readonly height: number;
  readonly terrain: Terrain[];
  readonly elevation: Uint8Array;
}

export function captureMapSnapshot(map: GameMap): MapTileSnapshot {
  const total = map.width * map.height;
  const terrain = new Array<Terrain>(total);
  const elevation = new Uint8Array(total);
  let i = 0;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.get(x, y);
      terrain[i] = tile ? tile.terrain : Terrain.Grass;
      elevation[i] = tile ? tile.elevation : 1;
      i++;
    }
  }
  return { width: map.width, height: map.height, terrain, elevation };
}

export function applyMapSnapshot(map: GameMap, snap: MapTileSnapshot): boolean {
  if (map.width !== snap.width || map.height !== snap.height) return false;
  let i = 0;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.get(x, y);
      if (tile) {
        tile.terrain = snap.terrain[i];
        tile.elevation = snap.elevation[i];
      }
      i++;
    }
  }
  return true;
}

export class MapEditorHistory {
  private undoStack: MapTileSnapshot[] = [];
  private redoStack: MapTileSnapshot[] = [];
  private readonly maxSteps: number;

  constructor(maxSteps = 30) {
    this.maxSteps = Math.max(1, maxSteps);
  }

  /** Push a pre-stroke snapshot onto the undo stack and clear the redo stack. */
  pushSnapshot(snapshot: MapTileSnapshot): void {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  /** Undo the most recent stroke, pushing the current map state onto the redo stack. */
  undo(map: GameMap): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    if (map.width !== prev.width || map.height !== prev.height) return false;
    this.redoStack.push(captureMapSnapshot(map));
    return applyMapSnapshot(map, prev);
  }

  /** Redo the most recently undone stroke, pushing the current map state onto the undo stack. */
  redo(map: GameMap): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    if (map.width !== next.width || map.height !== next.height) return false;
    this.undoStack.push(captureMapSnapshot(map));
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    return applyMapSnapshot(map, next);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}
