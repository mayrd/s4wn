/**
 * S4WN v2 — Environment Prop Renderer (ThinInstances)
 *
 * Renders forest trees and mountain boulders across the map using
 * Babylon ThinInstances (3 draw calls total) snapped to Map.getHeightAt().
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  Matrix,
  Quaternion,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';

export class EnvironmentRenderer {
  private meshes: Mesh[] = [];

  constructor(private scene: Scene, private map: GameMap) {}

  build(): void {
    const trunkMatrices: number[] = [];
    const foliageMatrices: number[] = [];
    const rockMatrices: number[] = [];

    const w = this.map.width;
    const h = this.map.height;

    for (let z = 1; z < h - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        const tile = this.map.get(x, z);
        if (!tile) continue;

        // Deterministic hash per tile so props look organic yet reproducible
        const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;

        if (tile.terrain === Terrain.Forest && hash > 0.35) {
          const ox = (hash - 0.5) * 0.5;
          const oz = (((hash * 7) % 1) - 0.5) * 0.5;
          const wx = x + ox;
          const wz = z + oz;
          const wy = this.map.getHeightAt(wx, wz);
          const scale = 0.75 + (hash * 0.55);

          const trunkM = Matrix.Compose(
            new Vector3(scale, scale, scale),
            Quaternion.Identity(),
            new Vector3(wx, wy + 0.35 * scale, wz),
          );
          const foliageM = Matrix.Compose(
            new Vector3(scale, scale, scale),
            Quaternion.Identity(),
            new Vector3(wx, wy + 1.15 * scale, wz),
          );
          trunkM.copyToArray(trunkMatrices, trunkMatrices.length);
          foliageM.copyToArray(foliageMatrices, foliageMatrices.length);
        } else if (tile.terrain === Terrain.Mountain && hash > 0.65) {
          const wx = x + (hash - 0.5) * 0.4;
          const wz = z + (((hash * 5) % 1) - 0.5) * 0.4;
          const wy = this.map.getHeightAt(wx, wz);
          const scale = 0.5 + hash * 0.6;
          const rockM = Matrix.Compose(
            new Vector3(scale, scale * 0.7, scale),
            Quaternion.RotationYawPitchRoll(hash * Math.PI * 2, 0.2, 0.1),
            new Vector3(wx, wy + 0.2 * scale, wz),
          );
          rockM.copyToArray(rockMatrices, rockMatrices.length);
        }
      }
    }

    if (trunkMatrices.length > 0) {
      const trunk = MeshBuilder.CreateCylinder('tree-trunk', { diameterTop: 0.16, diameterBottom: 0.24, height: 0.7, tessellation: 6 }, this.scene);
      const trunkMat = new StandardMaterial('tree-trunk-mat', this.scene);
      trunkMat.diffuseColor = new Color3(0.42, 0.26, 0.14);
      trunkMat.specularColor = Color3.Black();
      trunk.material = trunkMat;
      trunk.isPickable = false;
      trunk.thinInstanceSetBuffer('matrix', new Float32Array(trunkMatrices), 16, true);
      this.meshes.push(trunk);

      const foliage = MeshBuilder.CreateCylinder('tree-foliage', { diameterTop: 0, diameterBottom: 1.05, height: 1.35, tessellation: 7 }, this.scene);
      const foliageMat = new StandardMaterial('tree-foliage-mat', this.scene);
      foliageMat.diffuseColor = new Color3(0.18, 0.44, 0.16);
      foliageMat.specularColor = Color3.Black();
      foliage.material = foliageMat;
      foliage.isPickable = false;
      foliage.thinInstanceSetBuffer('matrix', new Float32Array(foliageMatrices), 16, true);
      this.meshes.push(foliage);
    }

    if (rockMatrices.length > 0) {
      const rock = MeshBuilder.CreatePolyhedron('mountain-rock', { type: 1, size: 0.45 }, this.scene);
      const rockMat = new StandardMaterial('mountain-rock-mat', this.scene);
      rockMat.diffuseColor = new Color3(0.46, 0.45, 0.44);
      rockMat.specularColor = Color3.Black();
      rock.material = rockMat;
      rock.isPickable = false;
      rock.thinInstanceSetBuffer('matrix', new Float32Array(rockMatrices), 16, true);
      this.meshes.push(rock);
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.meshes = [];
  }
}
