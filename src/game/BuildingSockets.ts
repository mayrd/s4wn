/**
 * S4WN v2 — Pure Building Socket, Variation & Grounding Helpers
 *
 * Inspired by Anno modding best practices (named Dummy sockets exported inside
 * 3D models, deterministic building variations, and biome-matched ground aprons).
 * Kept 100% free of Babylon.js imports for fast Jest unit testing.
 */

import { Terrain } from './types';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export type WindowFacing = 'front' | 'left' | 'right' | 'back';

export interface WindowSocket {
  pos: Vec3Tuple;
  facing: WindowFacing;
  /** Y-axis rotation in radians for aligning a flat glow pane flush to the wall. */
  rotationY: number;
}

export interface BuildingSocketMap {
  door: Vec3Tuple | null;
  chimney: Vec3Tuple | null;
  hearth: Vec3Tuple | null;
  rotor: Vec3Tuple | null;
  saw: Vec3Tuple | null;
  banner: Vec3Tuple | null;
  windows: WindowSocket[];
}

export type ParsedSocketKind =
  | { kind: 'door' }
  | { kind: 'chimney' }
  | { kind: 'hearth' }
  | { kind: 'rotor' }
  | { kind: 'saw' }
  | { kind: 'banner' }
  | { kind: 'window'; facing: WindowFacing; index: number };

const FACING_ROT_Y: Record<WindowFacing, number> = {
  front: 0,
  back: Math.PI,
  left: Math.PI / 2,
  right: Math.PI / 2,
};

/**
 * Parse a glTF / Babylon node name (which may carry an instantiation prefix like
 * `building-4-socket_door` or Blender duplicate suffix `.001`) into a canonical socket kind.
 */
export function parseSocketName(nodeName: string): ParsedSocketKind | null {
  const lower = nodeName.toLowerCase();
  const idx = lower.lastIndexOf('socket_');
  if (idx < 0) return null;

  // Strip Blender numeric duplicate suffix like ".001"
  const raw = lower.slice(idx + 'socket_'.length).replace(/\.\d+$/, '');

  if (raw === 'door' || raw.startsWith('door_')) return { kind: 'door' };
  if (raw === 'chimney' || raw.startsWith('chimney_')) return { kind: 'chimney' };
  if (raw === 'hearth' || raw.startsWith('hearth_')) return { kind: 'hearth' };
  if (raw === 'rotor' || raw.startsWith('rotor_')) return { kind: 'rotor' };
  if (raw === 'saw' || raw.startsWith('saw_')) return { kind: 'saw' };
  if (raw === 'banner' || raw.startsWith('banner_')) return { kind: 'banner' };

  if (raw.startsWith('window')) {
    const match = /^window(?:_(front|left|right|back))?(?:_(\d+))?$/.exec(raw);
    if (!match) return null;
    const facing = (match[1] as WindowFacing | undefined) ?? 'front';
    const index = match[2] ? Number.parseInt(match[2], 10) : 0;
    return { kind: 'window', facing, index };
  }

  return null;
}

/**
 * Extract structured building sockets from a flat list of named local-space nodes.
 */
export function collectBuildingSockets(
  nodes: ReadonlyArray<{ name: string; pos: Vec3Tuple }>,
): BuildingSocketMap {
  const map: BuildingSocketMap = {
    door: null,
    chimney: null,
    hearth: null,
    rotor: null,
    saw: null,
    banner: null,
    windows: [],
  };

  for (const node of nodes) {
    const parsed = parseSocketName(node.name);
    if (!parsed) continue;
    switch (parsed.kind) {
      case 'door':
        if (!map.door) map.door = node.pos;
        break;
      case 'chimney':
        if (!map.chimney) map.chimney = node.pos;
        break;
      case 'hearth':
        if (!map.hearth) map.hearth = node.pos;
        break;
      case 'rotor':
        if (!map.rotor) map.rotor = node.pos;
        break;
      case 'saw':
        if (!map.saw) map.saw = node.pos;
        break;
      case 'banner':
        if (!map.banner) map.banner = node.pos;
        break;
      case 'window':
        map.windows.push({
          pos: node.pos,
          facing: parsed.facing,
          rotationY: FACING_ROT_Y[parsed.facing],
        });
        break;
    }
  }

  return map;
}

/**
 * Deterministically select a building variation index in [0, variantCount - 1]
 * from building placement coordinates and index so settlements feel varied yet
 * stay identical across saves, reloads, and replays.
 */
export function selectBuildingVariantIndex(
  buildingIndex: number,
  x: number,
  y: number,
  variantCount: number,
): number {
  if (variantCount <= 1) return 0;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let h = (buildingIndex * 374761393 + ix * 668265263 + iy * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h % variantCount;
}

/**
 * Return a subtle biome-matched RGB tint multiplier for the textured cobblestone/earth
 * building foundation apron so buildings ground naturally into every terrain type.
 */
export function getApronBiomeTint(terrain: Terrain): readonly [number, number, number] {
  switch (terrain) {
    case Terrain.Snow:
      return [0.84, 0.89, 0.96];
    case Terrain.Desert:
      return [1.06, 0.94, 0.74];
    case Terrain.Forest:
      return [0.76, 0.80, 0.68];
    case Terrain.Swamp:
      return [0.66, 0.72, 0.58];
    case Terrain.Mountain:
      return [0.82, 0.82, 0.84];
    case Terrain.Grass:
    default:
      return [0.95, 0.90, 0.80];
  }
}
