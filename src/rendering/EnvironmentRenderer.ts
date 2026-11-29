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
  ShaderMaterial,
  Texture,
  RawTexture,
  Color3,
  Matrix,
  Quaternion,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';
import { VisualTheme } from '../game/VisualThemes';
import { REQUIRED_ASSETS, versionedAssetUrl } from '../app/AssetManifest';
import { createWindMaterial, createCutoutWindMaterial } from './WindMaterial';
import { GlbAssetCache } from './GlbAssetCache';
import { attachFogOfWarPlugin } from './FogOfWarPlugin';

interface CloudEntry {
  mesh: Mesh;
  speed: number;
}

interface WindOpts {
  swayAmp: number;
  swayFreq: number;
  baseY?: number;
  doubleSided?: boolean;
  fogDensity?: number;
  maxDist?: number;
}

function hash2(x: number, z: number, salt = 0): number {
  const n = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

export class EnvironmentRenderer {
  private meshes: Mesh[] = [];
  private windMats: ShaderMaterial[] = [];
  private namedWindMats = new Map<string, ShaderMaterial>();
  private textures: Texture[] = [];
  private clouds: CloudEntry[] = [];
  private glbCanopyMeshes: Mesh[] = [];
  private elapsed = 0;
  private useGlbMeshes = true;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private glbCache?: GlbAssetCache,
    private fowTexture?: RawTexture | null,
  ) {}

  setUseGlbMeshes(enabled: boolean): void {
    this.useGlbMeshes = enabled;
  }

  build(): void {
    const pineTrunks: number[] = [];
    const pineCanopies: number[] = [];
    const pineGlbMats: number[] = [];
    const treeShadows: number[] = [];

    const oakTrunks: number[] = [];
    const oakCrowns: number[] = [];
    const oakGlbMats: number[] = [];
    const bushes: number[] = [];
    const bushGlbMats: number[] = [];
    const ferns: number[] = [];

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

        // ── FOREST: 3-Tier Pines, Oaks, Woodland Ferns & Bushes ───────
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
              pushM(pineGlbMats, new Vector3(wx, wy - 0.04, wz), new Vector3(sc * 1.12, sc * 1.12, sc * 1.12), r1 * 6.28, tiltX, tiltZ);
              pushM(treeShadows, new Vector3(wx + 0.16 * sc, wy + 0.04, wz + 0.12 * sc), new Vector3(sc * 0.95, 1, sc * 0.95));
            } else {
              pushM(oakTrunks, new Vector3(wx, wy + 0.45 * sc, wz), new Vector3(sc * 1.1, sc, sc * 1.1), r1 * 6.28, tiltX, tiltZ);
              pushM(oakCrowns, new Vector3(wx, wy + 1.32 * sc, wz), new Vector3(sc * 1.15, sc * 0.92, sc * 1.15), r2 * 6.28);
              pushM(oakGlbMats, new Vector3(wx, wy - 0.04, wz), new Vector3(sc * 1.15, sc * 1.12, sc * 1.15), r1 * 6.28, tiltX, tiltZ);
              pushM(treeShadows, new Vector3(wx + 0.2 * sc, wy + 0.04, wz + 0.15 * sc), new Vector3(sc * 1.15, 1, sc * 1.15));
            }
          } else if (r3 > 0.52) {
            const wx = x + (r2 - 0.5) * 0.55;
            const wz = z + (r1 - 0.5) * 0.55;
            const wy = this.map.getHeightAt(wx, wz);
            const sc = 0.75 + r3 * 0.55;
            if (r2 > 0.42) {
              pushM(ferns, new Vector3(wx, wy + 0.24 * sc, wz), new Vector3(sc, sc, sc), r1 * 6.28);
            } else {
              pushM(bushes, new Vector3(wx, wy + 0.22 * sc, wz), new Vector3(sc * 1.15, sc * 0.78, sc), r1 * 6.28);
              pushM(bushGlbMats, new Vector3(wx, wy - 0.02, wz), new Vector3(sc * 1.1, sc * 1.0, sc * 1.1), r1 * 6.28);
            }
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
          if (!nearCastle && r1 > (patch > 0 ? 0.48 : 0.74)) {
            const gx = x + (r2 - 0.5) * 0.75;
            const gz = z + (r3 - 0.5) * 0.75;
            const gy = this.map.getHeightAt(gx, gz);
            const sc = 0.90 + r1 * 0.58;
            pushM(grassTufts, new Vector3(gx, gy + 0.22 * sc, gz), new Vector3(sc, sc, sc), r2 * Math.PI);
          }

          // Wildflower clusters nestled in sunny patches
          if (!nearCastle && r2 > (patch > 0.15 ? 0.72 : 0.88)) {
            const fx = x + (r1 - 0.5) * 0.7;
            const fz = z + (r3 - 0.5) * 0.7;
            const fy = this.map.getHeightAt(fx, fz);
            const sc = 0.85 + r3 * 0.50;
            const target = r3 < 0.42 ? flowerYellow : r3 < 0.76 ? flowerWhite : flowerRed;
            pushM(target, new Vector3(fx, fy + 0.22 * sc, fz), new Vector3(sc, sc, sc), r1 * 6.28);
          }

          // Occasional scenic meadow bush or lone oak tree
          if (!nearCastle && !nearWater && r1 > 0.95) {
            const ox = x + (r2 - 0.5) * 0.4;
            const oz = z + (r3 - 0.5) * 0.4;
            const oy = this.map.getHeightAt(ox, oz);
            const sc = 0.85 + r2 * 0.4;
            pushM(oakTrunks, new Vector3(ox, oy + 0.45 * sc, oz), new Vector3(sc, sc, sc), r3 * 6.28);
            pushM(oakCrowns, new Vector3(ox, oy + 1.3 * sc, oz), new Vector3(sc * 1.15, sc * 0.9, sc * 1.15), r1 * 6.28);
            pushM(oakGlbMats, new Vector3(ox, oy - 0.04, oz), new Vector3(sc * 1.15, sc * 1.12, sc * 1.15), r3 * 6.28);
            pushM(treeShadows, new Vector3(ox + 0.2 * sc, oy + 0.04, oz + 0.15 * sc), new Vector3(sc * 1.15, 1, sc * 1.15));
          } else if (!nearCastle && r1 < 0.06) {
            const bx = x + (r2 - 0.5) * 0.5;
            const bz = z + (r3 - 0.5) * 0.5;
            const by = this.map.getHeightAt(bx, bz);
            const sc = 0.65 + r2 * 0.45;
            pushM(bushes, new Vector3(bx, by + 0.22 * sc, bz), new Vector3(sc * 1.1, sc * 0.75, sc), r3 * 6.28);
            pushM(bushGlbMats, new Vector3(bx, by - 0.02, bz), new Vector3(sc * 1.1, sc * 1.0, sc * 1.1), r3 * 6.28);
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

    // Load 512x512 RGBA painterly foliage card textures
    const grassTex = this.loadFoliageTex(REQUIRED_ASSETS.foliage.grassTuft);
    const flowerTex = this.loadFoliageTex(REQUIRED_ASSETS.foliage.wildflower);
    const fernTex = this.loadFoliageTex(REQUIRED_ASSETS.foliage.fernFrond);

    // ── Build ThinInstance Batches (Sculpted Blender nature GLBs when loaded, procedural fallback on frame 0) ──
    const glb = this.useGlbMeshes ? this.glbCache : undefined;

    const registerCanopySway = (meshes: Mesh[]) => {
      for (const m of meshes) {
        const lower = m.name.toLowerCase();
        if (lower.includes('canopy') || lower.includes('foliage') || lower.includes('leaf') || lower.includes('needle')) {
          m.unfreezeWorldMatrix();
          this.glbCanopyMeshes.push(m);
        }
      }
    };

    const applyGlbFow = (meshes: Mesh[]) => {
      for (const m of meshes) {
        attachFogOfWarPlugin(m.material, this.fowTexture, w, h);
      }
    };

    const pineGlb = glb?.createThinInstanceMeshes(
      REQUIRED_ASSETS.nature.pine_tree,
      new Float32Array(pineGlbMats),
      'env-pine-glb',
    );
    if (pineGlb) {
      applyGlbFow(pineGlb);
      this.meshes.push(...pineGlb);
      registerCanopySway(pineGlb);
    } else {
      this.createBatch('pine-trunk', () => MeshBuilder.CreateCylinder('pine-trunk', { diameterTop: 0.14, diameterBottom: 0.24, height: 0.78, tessellation: 5 }, this.scene), new Color3(0.40, 0.25, 0.13), pineTrunks);
      this.createWindBatch('pine-canopy', () => {
        const c1 = MeshBuilder.CreateCylinder('pine-c1', { diameterTop: 0.18, diameterBottom: 1.15, height: 0.88, tessellation: 5 }, this.scene);
        c1.position.y = 0.54;
        const c2 = MeshBuilder.CreateCylinder('pine-c2', { diameterTop: 0.14, diameterBottom: 0.92, height: 0.78, tessellation: 5 }, this.scene);
        c2.position.y = 1.06;
        const c3 = MeshBuilder.CreateCylinder('pine-c3', { diameterTop: 0, diameterBottom: 0.66, height: 0.68, tessellation: 5 }, this.scene);
        c3.position.y = 1.52;
        return Mesh.MergeMeshes([c1, c2, c3], true, true) ?? c1;
      }, new Color3(0.18, 0.44, 0.16), pineCanopies, { swayAmp: 0.045, swayFreq: 1.4, baseY: 0.1, fogDensity: 0.0042 });
    }

    const oakGlb = glb?.createThinInstanceMeshes(
      REQUIRED_ASSETS.nature.oak_tree,
      new Float32Array(oakGlbMats),
      'env-oak-glb',
    );
    if (oakGlb) {
      applyGlbFow(oakGlb);
      this.meshes.push(...oakGlb);
      registerCanopySway(oakGlb);
    } else {
      this.createBatch('oak-trunk', () => MeshBuilder.CreateCylinder('oak-trunk', { diameterTop: 0.20, diameterBottom: 0.30, height: 0.92, tessellation: 5 }, this.scene), new Color3(0.45, 0.29, 0.16), oakTrunks);
      this.createWindBatch('oak-crown', () => MeshBuilder.CreateIcoSphere('oak-crown', { radius: 0.72, subdivisions: 0 }, this.scene), new Color3(0.28, 0.56, 0.20), oakCrowns, { swayAmp: 0.055, swayFreq: 1.25, baseY: -0.6, fogDensity: 0.0042 });
    }

    const bushGlb = glb?.createThinInstanceMeshes(
      REQUIRED_ASSETS.nature.meadow_bush,
      new Float32Array(bushGlbMats),
      'env-bush-glb',
    );
    if (bushGlb) {
      applyGlbFow(bushGlb);
      this.meshes.push(...bushGlb);
      registerCanopySway(bushGlb);
    } else {
      this.createWindBatch('meadow-bush', () => MeshBuilder.CreateIcoSphere('meadow-bush', { radius: 0.34, subdivisions: 0 }, this.scene), new Color3(0.22, 0.48, 0.18), bushes, { swayAmp: 0.06, swayFreq: 1.9, baseY: -0.3 });
    }

    const makeCrossCard = (prefix: string, width: number, height: number): Mesh => {
      const p1 = MeshBuilder.CreatePlane(`${prefix}-p1`, { width, height }, this.scene);
      const p2 = MeshBuilder.CreatePlane(`${prefix}-p2`, { width, height }, this.scene);
      p2.rotation.y = Math.PI / 2;
      return Mesh.MergeMeshes([p1, p2], true, true) ?? p1;
    };

    // Painterly alpha-cutout grass tufts swaying with sunlit backlit glow
    this.createCutoutBatch('grass-tuft', () => makeCrossCard('grass', 0.68, 0.46), grassTex, new Color3(0.44, 0.76, 0.30), grassTufts, { swayAmp: 0.22, swayFreq: 2.4, baseY: -0.23, maxDist: 64 });

    // Woodland fern undergrowth carpeting forest floors
    this.createCutoutBatch('woodland-fern', () => makeCrossCard('fern', 0.78, 0.50), fernTex, new Color3(0.36, 0.68, 0.26), ferns, { swayAmp: 0.16, swayFreq: 1.9, baseY: -0.25, maxDist: 60 });

    // Multi-petal alpha-cutout wildflower clumps (buttercup yellow, daisy white, poppy crimson)
    this.createCutoutBatch('flower-yellow', () => makeCrossCard('fly', 0.48, 0.44), flowerTex, new Color3(1.0, 0.88, 0.24), flowerYellow, { swayAmp: 0.24, swayFreq: 2.6, baseY: -0.22, maxDist: 56 });
    this.createCutoutBatch('flower-white', () => makeCrossCard('flw', 0.46, 0.42), flowerTex, new Color3(0.98, 0.98, 0.94), flowerWhite, { swayAmp: 0.24, swayFreq: 2.5, baseY: -0.21, maxDist: 56 });
    this.createCutoutBatch('flower-red', () => makeCrossCard('flr', 0.48, 0.44), flowerTex, new Color3(0.96, 0.30, 0.34), flowerRed, { swayAmp: 0.24, swayFreq: 2.7, baseY: -0.22, maxDist: 56 });

    // Shoreline reeds swaying along water edges
    this.createWindBatch('shore-reeds', () => MeshBuilder.CreateCylinder('shore-reeds', { diameterTop: 0.03, diameterBottom: 0.07, height: 0.72, tessellation: 4 }, this.scene), new Color3(0.44, 0.54, 0.22), reeds, { swayAmp: 0.18, swayFreq: 2.1, baseY: -0.36 });

    const rockGlb = glb?.createThinInstanceMeshes(
      REQUIRED_ASSETS.nature.mountain_boulder,
      new Float32Array(rocks),
      'env-rock-glb',
    );
    if (rockGlb) {
      applyGlbFow(rockGlb);
      this.meshes.push(...rockGlb);
    } else {
      this.createBatch('mountain-rock', () => MeshBuilder.CreatePolyhedron('mountain-rock', { type: 1, size: 0.45 }, this.scene), new Color3(0.48, 0.47, 0.45), rocks);
    }
    this.createBatch('desert-cactus', () => MeshBuilder.CreateCylinder('desert-cactus', { diameter: 0.24, height: 0.96, tessellation: 5 }, this.scene), new Color3(0.22, 0.54, 0.24), cacti);

    // Dappled soft shadows beneath pines & oaks (1 draw call total)
    this.createShadowBatch(treeShadows);

    // ── High-Altitude Drifting Clouds ─────────────────────────────────
    this.buildClouds(w, h);
  }

  private loadFoliageTex(url: string): Texture {
    const tex = new Texture(versionedAssetUrl(url), this.scene);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.textures.push(tex);
    return tex;
  }

  private createShadowBatch(matrices: number[]): void {
    if (matrices.length === 0) return;
    const disc = MeshBuilder.CreateDisc('tree-shadow-disc', { radius: 0.72, tessellation: 8 }, this.scene);
    disc.rotation.x = Math.PI / 2;
    disc.bakeCurrentTransformIntoVertices();
    const mat = new StandardMaterial('tree-shadow-mat', this.scene);
    mat.diffuseColor = new Color3(0.06, 0.10, 0.06);
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.alpha = 0.26;
    mat.fogEnabled = false;
    attachFogOfWarPlugin(mat, this.fowTexture, this.map.width, this.map.height);
    if (!this.fowTexture) mat.freeze();
    disc.material = mat;
    disc.isPickable = false;
    disc.alwaysSelectAsActiveMesh = true;
    disc.doNotSyncBoundingInfo = true;
    disc.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    disc.freezeWorldMatrix();
    this.meshes.push(disc);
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
    this.elapsed += dt;
    const camPos = this.scene.activeCamera?.position;
    for (const mat of this.windMats) {
      mat.setFloat('uTime', this.elapsed);
      if (camPos) mat.setVector3('uCameraPos', camPos);
    }

    const w = this.map.width;
    for (const c of this.clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > w + 16) {
        c.mesh.position.x = -16;
      }
    }

    // Gentle living breeze sway on Anno-1800 GLB leaf & needle canopies
    for (let i = 0; i < this.glbCanopyMeshes.length; i++) {
      const m = this.glbCanopyMeshes[i];
      const phase = this.elapsed * (1.2 + i * 0.17) + i * 1.3;
      m.position.x = Math.sin(phase) * 0.028;
      m.position.z = Math.cos(phase * 0.85) * 0.022;
    }
  }

  private isWater(x: number, z: number): boolean {
    const t = this.map.get(x, z)?.terrain;
    return t === Terrain.Water || t === Terrain.DeepWater;
  }

  private createWindBatch(
    name: string,
    factory: () => Mesh,
    color: Color3,
    matrices: number[],
    wind: WindOpts,
  ): void {
    if (matrices.length === 0) return;
    const mesh = factory();
    const mat = createWindMaterial(`${name}-wind-mat`, this.scene, {
      color,
      swayAmp: wind.swayAmp,
      swayFreq: wind.swayFreq,
      baseY: wind.baseY,
      doubleSided: wind.doubleSided,
      fogDensity: wind.fogDensity,
      fowTexture: this.fowTexture,
      mapWidth: this.map.width,
      mapHeight: this.map.height,
    });
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    mesh.freezeWorldMatrix();
    this.windMats.push(mat);
    this.namedWindMats.set(name, mat);
    this.meshes.push(mesh);
  }

  private createCutoutBatch(
    name: string,
    factory: () => Mesh,
    texture: Texture,
    color: Color3,
    matrices: number[],
    wind: WindOpts,
  ): void {
    if (matrices.length === 0) return;
    const mesh = factory();
    const mat = createCutoutWindMaterial(`${name}-cutout-mat`, this.scene, texture, {
      color,
      swayAmp: wind.swayAmp,
      swayFreq: wind.swayFreq,
      baseY: wind.baseY,
      fogDensity: wind.fogDensity,
      maxDist: wind.maxDist,
      fowTexture: this.fowTexture,
      mapWidth: this.map.width,
      mapHeight: this.map.height,
    });
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    mesh.freezeWorldMatrix();
    this.windMats.push(mat);
    this.namedWindMats.set(name, mat);
    this.meshes.push(mesh);
  }

  applyTheme(theme: VisualTheme): void {
    const fogCol = new Color3(...theme.fogColor);
    for (const mat of this.windMats) {
      mat.setColor3('uFogColor', fogCol);
    }
    this.namedWindMats.get('pine-canopy')?.setColor3('uBaseColor', new Color3(...theme.pineColor));
    this.namedWindMats.get('pine-canopy')?.setFloat('uFogDensity', theme.fogDensity);
    this.namedWindMats.get('oak-crown')?.setColor3('uBaseColor', new Color3(...theme.oakColor));
    this.namedWindMats.get('oak-crown')?.setFloat('uFogDensity', theme.fogDensity);
    this.namedWindMats.get('meadow-bush')?.setColor3('uBaseColor', new Color3(...theme.bushColor));
    this.namedWindMats.get('grass-tuft')?.setColor3('uBaseColor', new Color3(...theme.grassColor));
    this.namedWindMats.get('woodland-fern')?.setColor3('uBaseColor', new Color3(...theme.bushColor));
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
    attachFogOfWarPlugin(mat, this.fowTexture, this.map.width, this.map.height);
    if (!this.fowTexture) mat.freeze();
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    mesh.freezeWorldMatrix();
    this.meshes.push(mesh);
  }

  rebuild(): void {
    this.dispose();
    this.build();
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    for (const mat of this.windMats) mat.dispose();
    for (const t of this.textures) t.dispose();
    this.meshes = [];
    this.windMats = [];
    this.namedWindMats.clear();
    this.textures = [];
    this.clouds = [];
    this.glbCanopyMeshes = [];
  }
}
