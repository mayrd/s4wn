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
    const pineCanopies: number[] = [];

    const oakTrunks: number[] = [];
    const oakCrowns: number[] = [];
    const bushes: number[] = [];

    const grassTufts: number[] = [];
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

        // ── FOREST: 3-Tier Pines, Oaks & Woodland Bushes ──────────────
        if (tile.terrain === Terrain.Forest) {
          if (r1 > 0.34) {
            const wx = x + (r2 - 0.5) * 0.55;
            const wz = z + (r3 - 0.5) * 0.55;
            const wy = this.map.getHeightAt(wx, wz);
            const sc = 0.78 + r1 * 0.56;
            const tiltX = (r2 - 0.5) * 0.07;
            const tiltZ = (r3 - 0.5) * 0.07;

            if (r2 > 0.24) {
              pushM(pineTrunks, new Vector3(wx, wy + 0.38 * sc, wz), new Vector3(sc, sc, sc), r1 * 6.28, tiltX, tiltZ);
              pushM(pineCanopies, new Vector3(wx, wy + 0.38 * sc, wz), new Vector3(sc, sc, sc), r1 * 6.28, tiltX, tiltZ);
            } else {
              pushM(oakTrunks, new Vector3(wx, wy + 0.45 * sc, wz), new Vector3(sc * 1.1, sc, sc * 1.1), r1 * 6.28, tiltX, tiltZ);
              pushM(oakCrowns, new Vector3(wx, wy + 1.32 * sc, wz), new Vector3(sc * 1.15, sc * 0.92, sc * 1.15), r2 * 6.28);
            }
          } else if (r3 > 0.55) {
            const wx = x + (r2 - 0.5) * 0.5;
            const wz = z + (r1 - 0.5) * 0.5;
            const wy = this.map.getHeightAt(wx, wz);
            const sc = 0.65 + r3 * 0.55;
            pushM(bushes, new Vector3(wx, wy + 0.22 * sc, wz), new Vector3(sc * 1.15, sc * 0.78, sc), r1 * 6.28);
          }
          continue;
        }

        // ── GRASS MEADOWS: Organic Grass Tufts, Wildflowers, Bushes, Reeds ──
        if (tile.terrain === Terrain.Grass) {
          const nearWater =
            this.isWater(x + 1, z) ||
            this.isWater(x - 1, z) ||
            this.isWater(x, z + 1) ||
            this.isWater(x, z - 1);

          if (nearWater && r1 > 0.35) {
            const rx = x + (r2 - 0.5) * 0.65;
            const rz = z + (r3 - 0.5) * 0.65;
            const ry = this.map.getHeightAt(rx, rz);
            const sc = 0.8 + r2 * 0.5;
            pushM(reeds, new Vector3(rx, ry + 0.35 * sc, rz), new Vector3(sc, sc * 1.25, sc), r2 * 6.28, 0.08, 0.05);
          }

          // Organic clustered meadow grass patches
          const patch = Math.sin(x * 0.42) * Math.cos(z * 0.42);
          if (!nearCastle && r1 > (patch > 0 ? 0.52 : 0.76)) {
            const gx = x + (r2 - 0.5) * 0.75;
            const gz = z + (r3 - 0.5) * 0.75;
            const gy = this.map.getHeightAt(gx, gz);
            const sc = 0.88 + r1 * 0.58;
            pushM(grassTufts, new Vector3(gx, gy + 0.16 * sc, gz), new Vector3(sc, sc, sc), r2 * Math.PI);
          }

          // Wildflower clusters nestled in sunny patches
          if (!nearCastle && r2 > (patch > 0.15 ? 0.72 : 0.88)) {
            const fx = x + (r1 - 0.5) * 0.7;
            const fz = z + (r3 - 0.5) * 0.7;
            const fy = this.map.getHeightAt(fx, fz);
            const sc = 0.85 + r3 * 0.55;
            const target = r3 < 0.42 ? flowerYellow : r3 < 0.76 ? flowerWhite : flowerRed;
            pushM(target, new Vector3(fx, fy + 0.16 * sc, fz), new Vector3(sc, sc, sc), r1 * 6.28);
          }

          // Occasional scenic meadow bush or lone oak tree
          if (!nearCastle && !nearWater && r1 > 0.95) {
            const ox = x + (r2 - 0.5) * 0.4;
            const oz = z + (r3 - 0.5) * 0.4;
            const oy = this.map.getHeightAt(ox, oz);
            const sc = 0.85 + r2 * 0.4;
            pushM(oakTrunks, new Vector3(ox, oy + 0.45 * sc, oz), new Vector3(sc, sc, sc), r3 * 6.28);
            pushM(oakCrowns, new Vector3(ox, oy + 1.3 * sc, oz), new Vector3(sc * 1.15, sc * 0.9, sc * 1.15), r1 * 6.28);
          } else if (!nearCastle && r1 < 0.06) {
            const bx = x + (r2 - 0.5) * 0.5;
            const bz = z + (r3 - 0.5) * 0.5;
            const by = this.map.getHeightAt(bx, bz);
            const sc = 0.65 + r2 * 0.45;
            pushM(bushes, new Vector3(bx, by + 0.22 * sc, bz), new Vector3(sc * 1.1, sc * 0.75, sc), r3 * 6.28);
          }
          continue;
        }

        // ── SWAMP: Reeds ──────────────────────────────────────────────
        if (tile.terrain === Terrain.Swamp && r1 > 0.45) {
          const wx = x + (r2 - 0.5) * 0.6;
          const wz = z + (r3 - 0.5) * 0.6;
          const wy = this.map.getHeightAt(wx, wz);
          const sc = 0.8 + r2 * 0.5;
          pushM(reeds, new Vector3(wx, wy + 0.36 * sc, wz), new Vector3(sc, sc * 1.3, sc), r1 * 6.28, 0.1, 0.06);
          continue;
        }

        // ── DESERT: Stylized Cacti ────────────────────────────────────
        if (tile.terrain === Terrain.Desert && r1 > 0.88) {
          const wx = x + (r2 - 0.5) * 0.5;
          const wz = z + (r3 - 0.5) * 0.5;
          const wy = this.map.getHeightAt(wx, wz);
          const sc = 0.75 + r3 * 0.55;
          pushM(cacti, new Vector3(wx, wy + 0.48 * sc, wz), new Vector3(sc, sc, sc), r2 * 6.28);
          continue;
        }

        // ── MOUNTAIN / SNOW: Craggy Boulders ──────────────────────────
        if ((tile.terrain === Terrain.Mountain || tile.terrain === Terrain.Snow) && r1 > 0.58) {
          const wx = x + (r2 - 0.5) * 0.5;
          const wz = z + (r3 - 0.5) * 0.5;
          const wy = this.map.getHeightAt(wx, wz);
          const sc = 0.55 + r1 * 0.72;
          pushM(rocks, new Vector3(wx, wy + 0.22 * sc, wz), new Vector3(sc, sc * 0.72, sc * 0.9), r2 * 6.28, 0.2, 0.15);
        }
      }
    }

    // ── Build ThinInstance Batches (11 draw calls total) ──────────────
    this.createBatch('pine-trunk', () => MeshBuilder.CreateCylinder('pine-trunk', { diameterTop: 0.14, diameterBottom: 0.24, height: 0.78, tessellation: 5 }, this.scene), new Color3(0.40, 0.25, 0.13), pineTrunks);
    this.createBatch('pine-canopy', () => {
      const c1 = MeshBuilder.CreateCylinder('pine-c1', { diameterTop: 0.18, diameterBottom: 1.15, height: 0.88, tessellation: 5 }, this.scene);
      c1.position.y = 0.54;
      const c2 = MeshBuilder.CreateCylinder('pine-c2', { diameterTop: 0.14, diameterBottom: 0.92, height: 0.78, tessellation: 5 }, this.scene);
      c2.position.y = 1.06;
      const c3 = MeshBuilder.CreateCylinder('pine-c3', { diameterTop: 0, diameterBottom: 0.66, height: 0.68, tessellation: 5 }, this.scene);
      c3.position.y = 1.52;
      return Mesh.MergeMeshes([c1, c2, c3], true, true) ?? c1;
    }, new Color3(0.18, 0.44, 0.16), pineCanopies);

    this.createBatch('oak-trunk', () => MeshBuilder.CreateCylinder('oak-trunk', { diameterTop: 0.20, diameterBottom: 0.30, height: 0.92, tessellation: 5 }, this.scene), new Color3(0.45, 0.29, 0.16), oakTrunks);
    this.createBatch('oak-crown', () => MeshBuilder.CreateIcoSphere('oak-crown', { radius: 0.72, subdivisions: 0 }, this.scene), new Color3(0.28, 0.56, 0.20), oakCrowns);
    this.createBatch('meadow-bush', () => MeshBuilder.CreateIcoSphere('meadow-bush', { radius: 0.34, subdivisions: 0 }, this.scene), new Color3(0.22, 0.48, 0.18), bushes, false, false);

    // Crossed grass tufts (single merged X-quad, 4 tris total, 1 draw call)
    this.createBatch('grass-tuft', () => {
      const p1 = MeshBuilder.CreatePlane('grass-p1', { width: 0.56, height: 0.36 }, this.scene);
      const p2 = MeshBuilder.CreatePlane('grass-p2', { width: 0.56, height: 0.36 }, this.scene);
      p2.rotation.y = Math.PI / 2;
      return Mesh.MergeMeshes([p1, p2], true, true) ?? p1;
    }, new Color3(0.35, 0.65, 0.23), grassTufts, true, false);

    // Stylized wildflower blossoms (4-sided diamond buds)
    this.createBatch('flower-yellow', () => MeshBuilder.CreateCylinder('flower-yellow', { diameterTop: 0.16, diameterBottom: 0.04, height: 0.12, tessellation: 4 }, this.scene), new Color3(0.98, 0.85, 0.22), flowerYellow, false, false);
    this.createBatch('flower-white', () => MeshBuilder.CreateCylinder('flower-white', { diameterTop: 0.15, diameterBottom: 0.04, height: 0.11, tessellation: 4 }, this.scene), new Color3(0.98, 0.97, 0.92), flowerWhite, false, false);
    this.createBatch('flower-red', () => MeshBuilder.CreateCylinder('flower-red', { diameterTop: 0.16, diameterBottom: 0.04, height: 0.12, tessellation: 4 }, this.scene), new Color3(0.92, 0.28, 0.32), flowerRed, false, false);

    this.createBatch('shore-reeds', () => MeshBuilder.CreateCylinder('shore-reeds', { diameterTop: 0.03, diameterBottom: 0.07, height: 0.72, tessellation: 4 }, this.scene), new Color3(0.44, 0.54, 0.22), reeds, false, false);
    this.createBatch('mountain-rock', () => MeshBuilder.CreatePolyhedron('mountain-rock', { type: 1, size: 0.45 }, this.scene), new Color3(0.48, 0.47, 0.45), rocks);
    this.createBatch('desert-cactus', () => MeshBuilder.CreateCylinder('desert-cactus', { diameter: 0.24, height: 0.96, tessellation: 5 }, this.scene), new Color3(0.22, 0.54, 0.24), cacti);

    // ── High-Altitude Drifting Clouds ─────────────────────────────────
    this.buildClouds(w, h);
  }

  private buildClouds(w: number, h: number): void {
    const cloudMat = new StandardMaterial('sky-cloud-mat', this.scene);
    cloudMat.diffuseColor = new Color3(0.96, 0.97, 1.0);
    cloudMat.emissiveColor = new Color3(0.65, 0.68, 0.72);
    cloudMat.specularColor = Color3.Black();
    cloudMat.maxSimultaneousLights = 1;
    cloudMat.fogEnabled = false;
    cloudMat.freeze();

    for (let i = 0; i < 6; i++) {
      const c = MeshBuilder.CreateSphere(`cloud-${i}`, { diameterX: 6 + (i % 3) * 2.5, diameterY: 1.4, diameterZ: 4 + (i % 3) * 1.8, segments: 4 }, this.scene);
      c.position.set(hash2(i, 1, 99) * w, 34 + (i % 3) * 2.5, hash2(i, 2, 99) * h);
      c.material = cloudMat;
      c.isPickable = false;
      this.clouds.push({ mesh: c, speed: 0.45 + (i % 3) * 0.2 });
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

  private createBatch(
    name: string,
    factory: () => Mesh,
    color: Color3,
    matrices: number[],
    doubleSided = false,
    fogEnabled = true,
  ): void {
    if (matrices.length === 0) return;
    const mesh = factory();
    const mat = new StandardMaterial(`${name}-mat`, this.scene);
    mat.diffuseColor = color;
    mat.specularColor = Color3.Black();
    mat.maxSimultaneousLights = 1;
    mat.fogEnabled = fogEnabled;
    if (doubleSided) mat.backFaceCulling = false;
    mat.freeze();
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.doNotSyncBoundingInfo = true;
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
