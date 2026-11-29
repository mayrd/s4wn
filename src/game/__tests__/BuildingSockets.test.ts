import {
  parseSocketName,
  collectBuildingSockets,
  selectBuildingVariantIndex,
  getApronBiomeTint,
} from '../BuildingSockets';
import { Terrain } from '../types';

describe('BuildingSockets', () => {
  describe('parseSocketName', () => {
    it('parses prefixed and suffixed glTF socket node names cleanly', () => {
      expect(parseSocketName('building-12-socket_door')).toEqual({ kind: 'door' });
      expect(parseSocketName('building-3-socket_chimney.001')).toEqual({ kind: 'chimney' });
      expect(parseSocketName('socket_hearth')).toEqual({ kind: 'hearth' });
      expect(parseSocketName('building-8-socket_rotor')).toEqual({ kind: 'rotor' });
      expect(parseSocketName('building-9-socket_saw')).toEqual({ kind: 'saw' });
      expect(parseSocketName('building-1-socket_banner')).toEqual({ kind: 'banner' });
      expect(parseSocketName('building-5-socket_window_front_0')).toEqual({
        kind: 'window',
        facing: 'front',
        index: 0,
      });
      expect(parseSocketName('building-5-socket_window_left_1.002')).toEqual({
        kind: 'window',
        facing: 'left',
        index: 1,
      });
      expect(parseSocketName('building-5-socket_window_right_2')).toEqual({
        kind: 'window',
        facing: 'right',
        index: 2,
      });
    });

    it('returns null for ordinary mesh nodes', () => {
      expect(parseSocketName('BuildingMesh')).toBeNull();
      expect(parseSocketName('building-2-__root__')).toBeNull();
      expect(parseSocketName('building-2-door_frame')).toBeNull();
    });
  });

  describe('collectBuildingSockets', () => {
    it('collects door, chimney, hearth, and multi-facing windows into a structured map', () => {
      const sockets = collectBuildingSockets([
        { name: 'BuildingMesh', pos: { x: 0, y: 0, z: 0 } },
        { name: 'b1-socket_door', pos: { x: -0.25, y: 0.6, z: 0.9 } },
        { name: 'b1-socket_chimney', pos: { x: -0.78, y: 2.5, z: -0.55 } },
        { name: 'b1-socket_hearth', pos: { x: 0.88, y: 0.62, z: 0.45 } },
        { name: 'b1-socket_window_front_0', pos: { x: -0.5, y: 0.9, z: 0.9 } },
        { name: 'b1-socket_window_left_0', pos: { x: -1.1, y: 0.9, z: 0.1 } },
        { name: 'b1-socket_window_right_0', pos: { x: 0.6, y: 0.9, z: 0.1 } },
      ]);

      expect(sockets.door).toEqual({ x: -0.25, y: 0.6, z: 0.9 });
      expect(sockets.chimney).toEqual({ x: -0.78, y: 2.5, z: -0.55 });
      expect(sockets.hearth).toEqual({ x: 0.88, y: 0.62, z: 0.45 });
      expect(sockets.rotor).toBeNull();
      expect(sockets.windows).toHaveLength(3);
      expect(sockets.windows[0].rotationY).toBe(0);
      expect(sockets.windows[1].rotationY).toBeCloseTo(Math.PI / 2);
      expect(sockets.windows[2].rotationY).toBeCloseTo(Math.PI / 2);
    });
  });

  describe('selectBuildingVariantIndex', () => {
    it('is deterministic and produces balanced variation across placements', () => {
      expect(selectBuildingVariantIndex(1, 10, 12, 1)).toBe(0);
      const a = selectBuildingVariantIndex(7, 24, 31, 2);
      const b = selectBuildingVariantIndex(7, 24, 31, 2);
      expect(a).toBe(b);
      expect(a === 0 || a === 1).toBe(true);

      const seen = new Set<number>();
      for (let i = 0; i < 20; i++) {
        seen.add(selectBuildingVariantIndex(i, 10 + i * 3, 20 + i * 5, 2));
      }
      expect(seen.size).toBe(2);
    });
  });

  describe('getApronBiomeTint', () => {
    it('returns distinct biome-appropriate RGB tints for terrain types', () => {
      const grass = getApronBiomeTint(Terrain.Grass);
      const snow = getApronBiomeTint(Terrain.Snow);
      const desert = getApronBiomeTint(Terrain.Desert);
      expect(grass).toHaveLength(3);
      expect(snow[2]).toBeGreaterThan(snow[0]); // cool frosty tint
      expect(desert[0]).toBeGreaterThan(desert[2]); // warm sandy tint
    });
  });
});
