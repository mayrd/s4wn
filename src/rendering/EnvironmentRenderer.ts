/**
 * S4WN v2 — Lush Nature & Landscape Environment Renderer (ThinInstances)
 *
 * Showcases the beauty of the Settlers IV landscape so players want to zoom in:
 * - Multi-tier pine conifers (3 layered canopies) & sunlit broadleaf oak trees
 * - Dense meadow grass tufts (thousands of crossed blades)
 * - Wildflower blossoms (buttercup yellow, daisy white, poppy crimson)
 * - Berry bushes & shrubs along forest clearings
 * - Shoreline reeds / cattails along water edges
 * - Mossy boulders, desert cacti, and drifting sky clouds
 *
 * Every prop family uses Babylon ThinInstances (~14 draw calls total).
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

interface CloudEntry {
  mesh: Mesh;
  speed: number;
}

function hash2(x: number, z: number, salt = 0): number {
  const n = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

export class EnvironmentRenderer {
  private meshes: Mesh[] = [];
  private clouds: CloudEntry[] = [];

  constructor(private scene: Scene, private map: GameMap) {}

  build(): void {
    const pineTrunks: number[] = [];
    const pineLow: number[] = [];
    const pineMid: number[] = [];
    const pineTop: number[] = [];

    const oakTrunks: number[] = [];
    const oakCrowns: number[] = [];
    const bushes: number[] = [];

    const grassA: number[] = [];
    const grassB: number[] = [];
    const flowerYellow: number[] = [];
    const flowerWhite: number[] = [];
    const flowerRed: number[] = [];

    const reeds: number[] = [];
    const rocks: number[] = [];
    const cacti: number[] = [];

    const w = this.map.width;
    const h = this.map.height;

    // Avoid cluttering the immediate Castle clearings (SW & NE)
    const pCx = Math.floor(w * 0.28);
    const pCy = Math.floor(h * 0.28);
    const eCx = Math.floor(w * 0.72);
    const eCy = Math.floor(h * 0.72);

    const pushM = (arr: number[], pos: Vector3, scale: Vector3, yaw = 0, pitch = 0, roll = 0) => {
      const m = Matrix.Compose(scale, Quaternion.RotationYawPitchRoll(yaw, pitch, roll), pos);
      m.copyToArray(arr, arr.length);
    };

    for (let z = 1; z < h - 1; z++) {
      for (let x = 1; x < w - 1; x++) {
        const tile = this.map.get(x, z);
        if (!tile) continue;

        const r1 = hash2(x, z, 1);
        const r2 = hash2(x, z, 2);
        const r3 = hash2(x, z, 3);
        const nearCastle =
          Math.hypot(x - pCx, z - pCy) < 4.5 || Math.hypot(x - eCx, z - eCy) < 4.5;

        // ── FOREST: Multi-tier Pines, Oaks, Ferns & Bushes ────────────
        if (tile.terrain === Terrain.Forest) {
          if (r1 > 0.28) {
            const wx = x + (r2 - 0.5) * 0.55;
            const wz = z + (r3 - 0.5) * 0.55;
            const wy = this.map.getHeightAt(wx, wz);
            const sc = 0.78 + r1 * 0.58;
            const tiltX = (r2 - 0.5) * 0.08;
            const tiltZ = (r3 - 0.5) * 0.08;

            if (r2 > 0.24) {
              // 3-tier conifer pine
              pushM(pineTrunks, new Vector3(wx, wy + 0.38 * sc, wz), new Vector3(sc, sc, sc), r1 * 6.28, tiltX, tiltZ);
              pushM(pineLow, new Vector3(wx, wy + 0.92 * sc, wz), new Vector3(sc * 1.05, sc * 0.85, sc * 1.05), r1 * 6.28, tiltX, tiltZ);
              pushM(pineMid, new Vector3(wx, wy + 1.48 * sc, wz), new Vector3(sc * 0.82, sc * 0.78, sc * 0.82), r2 * 6.28, tiltX, tiltZ);
              pushM(pineTop, new Vector3(wx, wy + 1.98 * sc, wz), new Vector3(sc * 0.56, sc * 0.68, sc * 0.56), r3 * 6.28, tiltX, tiltZ);
            } else {
              // Sunlit broadleaf oak tree
              pushM(oakTrunks, new Vector3(wx, wy + 0.45 * sc, wz), new Vector3(sc * 1.1, sc, sc * 1.1), r1 * 6.28, tiltX, tiltZ);
              pushM(oakCrowns, new Vector3(wx, wy + 1.32 * sc, wz), new Vector3(sc * 1.15, sc * 0.92, sc * 1.15), r2 * 6.28);
            }
          } else if (r3 > 0.45) {
            const wx = x + (r2 - 0.5) * 0.5;
            const wz = z + (r1 - 0.5) * 0.5;
            const wy = this.map.getHeightAt(wx, wz);
            const sc = 0.65 + r3 * 0.55;
            pushM(bushes, new Vector3(wx, wy + 0.22 * sc, wz), new Vector3(sc * 1.15, sc * 0.78, sc), r1 * 6.28);
          }
          continue;
        }

        // ── GRASS MEADOWS: Dense Grass Tufts, Wildflowers, Bushes, Reeds ──
        if (tile.terrain === Terrain.Grass) {
          // Check if adjacent to water -> shoreline reeds
          const nearWater =
            this.isWater(x + 1, z) ||
            this.isWater(x - 1, z) ||
            this.isWater(x, z + 1) ||
            this.isWater(x, z - 1);

          if (nearWater && r1 > 0.25) {
            for (let k = 0; k < 2; k++) {
              const rx = x + (hash2(x, z, 10 + k) - 0.5) * 0.7;
              const rz = z + (hash2(x, z, 20 + k) - 0.5) * 0.7;
              const ry = this.map.getHeightAt(rx, rz);
              const sc = 0.75 + hash2(x, z, 30 + k) * 0.5;
              pushM(reeds, new Vector3(rx, ry + 0.35 * sc, rz), new Vector3(sc, sc * 1.25, sc), r2 * 6.28, 0.08, 0.05);
            }
          }

          // Dense meadow grass tufts (1-2 lush tufts per grass tile outside castle courtyards)
          const tuftCount = nearCastle ? 1 : (r1 > 0.55 ? 2 : 1);
          for (let k = 0; k < tuftCount; k++) {
            const gx = x + (hash2(x, z, 40 + k) - 0.5) * 0.85;
            const gz = z + (hash2(x, z, 50 + k) - 0.5) * 0.85;
            const gy = this.map.getHeightAt(gx, gz);
            const sc = 0.78 + hash2(x, z, 60 + k) * 0.62;
            const yaw = hash2(x, z, 70 + k) * Math.PI;
            pushM(grassA, new Vector3(gx, gy + 0.16 * sc, gz), new Vector3(sc, sc, sc), yaw);
            pushM(grassB, new Vector3(gx, gy + 0.16 * sc, gz), new Vector3(sc, sc, sc), yaw + Math.PI / 2);
          }

          // Wildflower clusters nestled in the grass
          if (!nearCastle && r2 > 0.65) {
            const fx = x + (r1 - 0.5) * 0.7;
            const fz = z + (r3 - 0.5) * 0.7;
            const fy = this.map.getHeightAt(fx, fz);
            const sc = 0.75 + r3 * 0.55;
            const target = r3 < 0.42 ? flowerYellow : r3 < 0.76 ? flowerWhite : flowerRed;
            pushM(target, new Vector3(fx, fy + 0.19 * sc, fz), new Vector3(sc, sc, sc), r1 * 6.28);
          }

          // Occasional scenic meadow bush or lone oak tree
          if (!nearCastle && !nearWater && r1 > 0.945) {
            const ox = x + (r2 - 0.5) * 0.4;
            const oz = z + (r3 - 0.5) * 0.4;
            const oy = this.map.getHeightAt(ox, oz);
            const sc = 0.85 + r2 * 0.4;
            pushM(oakTrunks, new Vector3(ox, oy + 0.45 * sc, oz), new Vector3(sc, sc, sc), r3 * 6.28);
            pushM(oakCrowns, new Vector3(ox, oy + 1.3 * sc, oz), new Vector3(sc * 1.15, sc * 0.9, sc * 1.15), r1 * 6.28);
          } else if (!nearCastle && r1 < 0.07) {
            const bx = x + (r2 - 0.5) * 0.5;
            const bz = z + (r3 - 0.5) * 0.5;
            const by = this.map.getHeightAt(bx, bz);
            const sc = 0.65 + r2 * 0.45;
            pushM(bushes, new Vector3(bx, by + 0.22 * sc, bz), new Vector3(sc * 1.1, sc * 0.75, sc), r3 * 6.28);
          }
          continue;
        }

        // ── SWAMP: Reeds & Mossy Rocks ────────────────────────────────
        if (tile.terrain === Terrain.Swamp && r1 > 0.35) {
          const wx = x + (r2 - 0.5) * 0.6;
          const wz = z + (r3 - 0.5) * 0.6;
          const wy = this.map.getHeightAt(wx, wz);
          const sc = 0.8 + r2 * 0.5;
          pushM(reeds, new Vector3(wx, wy + 0.36 * sc, wz), new Vector3(sc, sc * 1.3, sc), r1 * 6.28, 0.1, 0.06);
          continue;
        }

        // ── DESERT: Stylized Cacti & Sun-Bleached Boulders ────────────
        if (tile.terrain === Terrain.Desert && r1 > 0.86) {
          const wx = x + (r2 - 0.5) * 0.5;
          const wz = z + (r3 - 0.5) * 0.5;
          const wy = this.map.getHeightAt(wx, wz);
          const sc = 0.75 + r3 * 0.55;
          pushM(cacti, new Vector3(wx, wy + 0.48 * sc, wz), new Vector3(sc, sc, sc), r2 * 6.28);
          continue;
        }

        // ── MOUNTAIN / SNOW: Craggy Boulders ──────────────────────────
        if ((tile.terrain === Terrain.Mountain || tile.terrain === Terrain.Snow) && r1 > 0.52) {
          const wx = x + (r2 - 0.5) * 0.5;
          const wz = z + (r3 - 0.5) * 0.5;
          const wy = this.map.getHeightAt(wx, wz);
          const sc = 0.55 + r1 * 0.72;
          pushM(rocks, new Vector3(wx, wy + 0.22 * sc, wz), new Vector3(sc, sc * 0.72, sc * 0.9), r2 * 6.28, 0.2, 0.15);
        }
      }
    }

    // ── Build ThinInstance Batches (1 draw call each, GPU-lightweight) ──
    this.createBatch('pine-trunk', () => MeshBuilder.CreateCylinder('pine-trunk', { diameterTop: 0.14, diameterBottom: 0.24, height: 0.78, tessellation: 5 }, this.scene), new Color3(0.40, 0.25, 0.13), pineTrunks);
    this.createBatch('pine-low', () => MeshBuilder.CreateCylinder('pine-low', { diameterTop: 0.18, diameterBottom: 1.15, height: 0.92, tessellation: 5 }, this.scene), new Color3(0.14, 0.36, 0.14), pineLow);
    this.createBatch('pine-mid', () => MeshBuilder.CreateCylinder('pine-mid', { diameterTop: 0.14, diameterBottom: 0.98, height: 0.85, tessellation: 5 }, this.scene), new Color3(0.19, 0.44, 0.17), pineMid);
    this.createBatch('pine-top', () => MeshBuilder.CreateCylinder('pine-top', { diameterTop: 0, diameterBottom: 0.75, height: 0.78, tessellation: 5 }, this.scene), new Color3(0.25, 0.52, 0.20), pineTop);

    this.createBatch('oak-trunk', () => MeshBuilder.CreateCylinder('oak-trunk', { diameterTop: 0.20, diameterBottom: 0.30, height: 0.92, tessellation: 5 }, this.scene), new Color3(0.45, 0.29, 0.16), oakTrunks);
    this.createBatch('oak-crown', () => MeshBuilder.CreateIcoSphere('oak-crown', { radius: 0.72, subdivisions: 0 }, this.scene), new Color3(0.28, 0.56, 0.20), oakCrowns);
    this.createBatch('meadow-bush', () => MeshBuilder.CreateIcoSphere('meadow-bush', { radius: 0.34, subdivisions: 0 }, this.scene), new Color3(0.22, 0.48, 0.18), bushes);

    // Crossed double-sided grass blades (2 tris each — 6x lighter than boxes)
    this.createBatch('grass-a', () => MeshBuilder.CreatePlane('grass-a', { width: 0.42, height: 0.34, sideOrientation: Mesh.DOUBLESIDE }, this.scene), new Color3(0.32, 0.62, 0.22), grassA);
    this.createBatch('grass-b', () => MeshBuilder.CreatePlane('grass-b', { width: 0.42, height: 0.32, sideOrientation: Mesh.DOUBLESIDE }, this.scene), new Color3(0.38, 0.68, 0.24), grassB);

    // Stylized octahedron wildflower blossoms (8 tris each — 10x lighter than IcoSphere)
    this.createBatch('flower-yellow', () => MeshBuilder.CreatePolyhedron('flower-yellow', { type: 1, size: 0.09 }, this.scene), new Color3(0.98, 0.85, 0.22), flowerYellow);
    this.createBatch('flower-white', () => MeshBuilder.CreatePolyhedron('flower-white', { type: 1, size: 0.085 }, this.scene), new Color3(0.98, 0.97, 0.92), flowerWhite);
    this.createBatch('flower-red', () => MeshBuilder.CreatePolyhedron('flower-red', { type: 1, size: 0.09 }, this.scene), new Color3(0.92, 0.28, 0.32), flowerRed);

    this.createBatch('shore-reeds', () => MeshBuilder.CreateCylinder('shore-reeds', { diameterTop: 0.03, diameterBottom: 0.07, height: 0.72, tessellation: 4 }, this.scene), new Color3(0.44, 0.54, 0.22), reeds);
    this.createBatch('mountain-rock', () => MeshBuilder.CreatePolyhedron('mountain-rock', { type: 1, size: 0.45 }, this.scene), new Color3(0.48, 0.47, 0.45), rocks);
    this.createBatch('desert-cactus', () => MeshBuilder.CreateCylinder('desert-cactus', { diameter: 0.24, height: 0.96, tessellation: 5 }, this.scene), new Color3(0.22, 0.54, 0.24), cacti);

    // ── High-Altitude Drifting Clouds ─────────────────────────────────
    this.buildClouds(w, h);
  }

  private buildClouds(w: number, h: number): void {
    const cloudMat = new StandardMaterial('sky-cloud-mat', this.scene);
    cloudMat.diffuseColor = new Color3(0.98, 0.98, 1.0);
    cloudMat.emissiveColor = new Color3(0.55, 0.58, 0.62);
    cloudMat.specularColor = Color3.Black();
    cloudMat.alpha = 0.55;
    cloudMat.freeze();

    for (let i = 0; i < 10; i++) {
      const c = MeshBuilder.CreateSphere(`cloud-${i}`, { diameterX: 9 + (i % 4) * 3, diameterY: 2.0, diameterZ: 6 + (i % 3) * 2.5, segments: 5 }, this.scene);
      c.position.set(hash2(i, 1, 99) * w, 24 + (i % 3) * 3, hash2(i, 2, 99) * h);
      c.material = cloudMat;
      c.isPickable = false;
      this.clouds.push({ mesh: c, speed: 0.45 + (i % 4) * 0.18 });
      this.meshes.push(c);
    }
  }

  update(dt: number): void {
    const w = this.map.width;
    for (const c of this.clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > w + 16) {
        c.mesh.position.x = -16;
      }
    }
  }

  private isWater(x: number, z: number): boolean {
    const t = this.map.get(x, z)?.terrain;
    return t === Terrain.Water || t === Terrain.DeepWater;
  }

  private createBatch(name: string, factory: () => Mesh, color: Color3, matrices: number[]): void {
    if (matrices.length === 0) return;
    const mesh = factory();
    const mat = new StandardMaterial(`${name}-mat`, this.scene);
    mat.diffuseColor = color;
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    mat.freeze();
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.doNotSyncBoundingInfo = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    mesh.freezeWorldMatrix();
    this.meshes.push(mesh);
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.meshes = [];
    this.clouds = [];
  }
}
