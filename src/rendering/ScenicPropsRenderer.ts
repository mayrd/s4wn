/**
 * S4WN v2 — Scenic Landmarks, Story Props & Growing Wheat Fields (Milestone 8)
 *
 * Adds zoom-in-worthy storytelling landmarks across the landscape:
 * - Cut-stone arched bridges spanning river crossings
 * - Animated mountain cliff waterfalls with misty splash pools
 * - Fallen mossy logs, red-cap fairy mushroom rings & ancient Roman ruins (ThinInstances)
 * - Visibly growing golden wheat / vineyard / agave / mushroom crop plots around Farms
 */

import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  RawTexture,
  Color3,
  Matrix,
  Quaternion,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';
import { BuildingData } from '../game/Economy';
import {
  BridgeSite,
  findWaterfallSites,
  computeWheatFieldPlots,
} from '../game/ScenicFeatures';
import { REQUIRED_ASSETS } from '../app/AssetManifest';
import { GlbAssetCache } from './GlbAssetCache';
import { attachFogOfWarPlugin } from './FogOfWarPlugin';

function hash2(x: number, z: number, salt = 0): number {
  const n = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

interface WaterfallVisual {
  curtain: Mesh;
  mist: Mesh;
  phase: number;
}

export class ScenicPropsRenderer {
  private disposables: Array<{ dispose(): void }> = [];
  private waterfalls: WaterfallVisual[] = [];
  private cropMesh: Mesh | null = null;
  private elapsed = 0;
  private lastCropSync = -1;
  private lastBridges: BridgeSite[] | undefined = undefined;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private glbCache?: GlbAssetCache,
    private fowTexture?: RawTexture | null,
  ) {}

  build(bridges?: BridgeSite[]): void {
    this.lastBridges = bridges;
    const bridgeSites = bridges ?? this.detectBridgeSites();
    for (let i = 0; i < bridgeSites.length; i++) {
      this.buildStoneBridge(bridgeSites[i], i);
    }

    const wfSites = findWaterfallSites(this.map, 3);
    for (let i = 0; i < wfSites.length; i++) {
      this.buildWaterfall(wfSites[i], i);
    }

    this.buildStoryProps();
    this.initCropBatch();
  }

  rebuild(): void {
    this.dispose();
    this.build(this.lastBridges);
  }

  private detectBridgeSites(): BridgeSite[] {
    const w = this.map.width;
    const h = this.map.height;
    const sites: BridgeSite[] = [];
    for (const frac of [0.38, 0.62]) {
      const bx = Math.round(w * (0.18 + frac * 0.66) + Math.sin(frac * Math.PI * 2) * 3.5);
      const bz = Math.round(h * (0.84 - frac * 0.66) + Math.cos(frac * Math.PI * 1.5) * 2.5);
      sites.push({ x: bx, z: bz, yaw: Math.PI / 4, length: 4.4 });
    }
    return sites;
  }

  private buildStoneBridge(site: BridgeSite, idx: number): void {
    const wy = this.map.getHeightAt(site.x, site.z);
    const glb = this.glbCache?.instantiate(REQUIRED_ASSETS.nature.stone_bridge, 1, `stone-bridge-glb-${idx}`);
    if (glb) {
      glb.position.set(site.x, wy + 0.04, site.z);
      glb.rotation.y = site.yaw;
      glb.scaling.set(1.25, 1.15, site.length / 3.6);
      for (const child of glb.getChildMeshes()) {
        child.isPickable = false;
        attachFogOfWarPlugin(child.material, this.fowTexture, this.map.width, this.map.height);
      }
      this.disposables.push(glb);
      return;
    }

    const root = new TransformNode(`stone-bridge-${idx}`, this.scene);
    root.position.set(site.x, wy + 0.08, site.z);
    root.rotation.y = site.yaw;

    const stoneMat = this.makeMat(`bridge-stone-${idx}`, new Color3(0.68, 0.64, 0.58));
    const cobbleMat = this.makeMat(`bridge-cobble-${idx}`, new Color3(0.56, 0.52, 0.46));

    // Slightly arched cobblestone road deck
    const deck = MeshBuilder.CreateBox(
      `bridge-deck-${idx}`,
      { width: 2.1, height: 0.24, depth: site.length },
      this.scene,
    );
    deck.position.y = 0.14;
    deck.material = cobbleMat;
    deck.isPickable = false;
    deck.parent = root;

    // Left & right cut-stone parapets + corner pillars
    for (const side of [-1, 1]) {
      const wall = MeshBuilder.CreateBox(
        `bridge-wall-${idx}-${side}`,
        { width: 0.22, height: 0.46, depth: site.length },
        this.scene,
      );
      wall.position.set(side * 0.98, 0.36, 0);
      wall.material = stoneMat;
      wall.isPickable = false;
      wall.parent = root;

      for (const end of [-1, 1]) {
        const post = MeshBuilder.CreateBox(
          `bridge-post-${idx}-${side}-${end}`,
          { width: 0.34, height: 0.64, depth: 0.34 },
          this.scene,
        );
        post.position.set(side * 0.98, 0.42, end * (site.length * 0.46));
        post.material = stoneMat;
        post.isPickable = false;
        post.parent = root;
        this.disposables.push(post);
      }
      this.disposables.push(wall);
    }

    this.disposables.push(root, deck);
  }

  private buildWaterfall(
    site: { x: number; z: number; topY: number; bottomY: number; facingYaw: number },
    idx: number,
  ): void {
    const height = Math.max(1.2, site.topY - site.bottomY + 0.4);
    const waterMat = new StandardMaterial(`wf-mat-${idx}`, this.scene);
    waterMat.diffuseColor = new Color3(0.76, 0.92, 1.0);
    waterMat.emissiveColor = new Color3(0.35, 0.58, 0.72);
    waterMat.specularColor = Color3.Black();
    waterMat.alpha = 0.78;
    waterMat.backFaceCulling = false;
    waterMat.maxSimultaneousLights = 1;
    attachFogOfWarPlugin(waterMat, this.fowTexture, this.map.width, this.map.height);

    const curtain = MeshBuilder.CreatePlane(
      `waterfall-${idx}`,
      { width: 1.15, height },
      this.scene,
    );
    curtain.position.set(site.x, site.bottomY + height * 0.5, site.z);
    curtain.rotation.y = site.facingYaw;
    curtain.rotation.x = 0.22;
    curtain.material = waterMat;
    curtain.isPickable = false;

    const mistMat = new StandardMaterial(`wf-mist-mat-${idx}`, this.scene);
    mistMat.diffuseColor = new Color3(0.92, 0.97, 1.0);
    mistMat.emissiveColor = new Color3(0.65, 0.78, 0.88);
    mistMat.specularColor = Color3.Black();
    mistMat.disableLighting = true;
    mistMat.alpha = 0.52;

    const mist = MeshBuilder.CreateDisc(`wf-mist-${idx}`, { radius: 0.95, tessellation: 10 }, this.scene);
    mist.rotation.x = Math.PI / 2;
    mist.position.set(site.x, site.bottomY + 0.08, site.z);
    mist.material = mistMat;
    mist.isPickable = false;

    this.waterfalls.push({ curtain, mist, phase: idx * 2.1 });
    this.disposables.push(waterMat, mistMat, curtain, mist);
  }

  private buildStoryProps(): void {
    const logs: number[] = [];
    const mushroomStems: number[] = [];
    const mushroomCaps: number[] = [];
    const ruinPillars: number[] = [];

    const w = this.map.width;
    const h = this.map.height;
    const pCx = Math.floor(w * 0.28);
    const pCy = Math.floor(h * 0.28);
    const eCx = Math.floor(w * 0.72);
    const eCy = Math.floor(h * 0.72);

    const pushM = (arr: number[], pos: Vector3, scale: Vector3, yaw = 0, pitch = 0, roll = 0) => {
      const m = Matrix.Compose(scale, Quaternion.RotationYawPitchRoll(yaw, pitch, roll), pos);
      m.copyToArray(arr, arr.length);
    };

    for (let z = 3; z < h - 3; z += 2) {
      for (let x = 3; x < w - 3; x += 2) {
        const tile = this.map.get(x, z);
        if (!tile) continue;
        if (Math.hypot(x - pCx, z - pCy) < 6 || Math.hypot(x - eCx, z - eCy) < 6) continue;

        const r1 = hash2(x, z, 81);
        const r2 = hash2(x, z, 82);

        // Fallen mossy logs in forests
        if (tile.terrain === Terrain.Forest && r1 > 0.91) {
          const wy = this.map.getHeightAt(x, z);
          pushM(logs, new Vector3(x, wy + 0.14, z), new Vector3(1, 1, 1), r2 * 6.28, 0, Math.PI / 2);
        }

        // Fairy mushroom rings along grass/forest clearings
        if (tile.terrain === Terrain.Grass && r1 > 0.965) {
          for (let k = 0; k < 5; k++) {
            const ang = (k / 5) * Math.PI * 2;
            const mx = x + Math.cos(ang) * 0.55;
            const mz = z + Math.sin(ang) * 0.55;
            const my = this.map.getHeightAt(mx, mz);
            pushM(mushroomStems, new Vector3(mx, my + 0.08, mz), new Vector3(1, 1, 1));
            pushM(mushroomCaps, new Vector3(mx, my + 0.17, mz), new Vector3(1, 1, 1));
          }
        }

        // Ancient weathered stone ruins / broken Roman columns on scenic hills
        if (tile.terrain === Terrain.Grass && tile.elevation >= 2 && r1 < 0.015) {
          for (let k = 0; k < 3; k++) {
            const rx = x + (k - 1) * 0.85;
            const rz = z + (k % 2) * 0.6;
            const ry = this.map.getHeightAt(rx, rz);
            const colH = 0.7 + hash2(x + k, z, 85) * 0.9;
            pushM(ruinPillars, new Vector3(rx, ry + colH * 0.45, rz), new Vector3(1, colH, 1), r2);
          }
        }
      }
    }

    this.createStaticBatch('fallen-log', () => MeshBuilder.CreateCylinder('fallen-log', { diameter: 0.26, height: 1.35, tessellation: 5 }, this.scene), new Color3(0.36, 0.24, 0.14), logs);
    this.createStaticBatch('mushroom-stem', () => MeshBuilder.CreateCylinder('mushroom-stem', { diameter: 0.06, height: 0.15, tessellation: 4 }, this.scene), new Color3(0.95, 0.92, 0.84), mushroomStems);
    this.createStaticBatch('mushroom-cap', () => MeshBuilder.CreateCylinder('mushroom-cap', { diameterTop: 0.04, diameterBottom: 0.22, height: 0.10, tessellation: 5 }, this.scene), new Color3(0.88, 0.20, 0.20), mushroomCaps);
    this.createStaticBatch('ancient-ruin', () => MeshBuilder.CreateCylinder('ancient-ruin', { diameter: 0.30, height: 1.0, tessellation: 6 }, this.scene), new Color3(0.76, 0.73, 0.66), ruinPillars);
  }

  private initCropBatch(): void {
    const p1 = MeshBuilder.CreatePlane('crop-p1', { width: 0.65, height: 0.55 }, this.scene);
    const p2 = MeshBuilder.CreatePlane('crop-p2', { width: 0.65, height: 0.55 }, this.scene);
    p2.rotation.y = Math.PI / 2;
    const mesh = Mesh.MergeMeshes([p1, p2], true, true) ?? p1;
    const mat = new StandardMaterial('wheat-crop-mat', this.scene);
    mat.diffuseColor = new Color3(0.88, 0.74, 0.22);
    mat.specularColor = Color3.Black();
    mat.maxSimultaneousLights = 1;
    mat.backFaceCulling = false;
    attachFogOfWarPlugin(mat, this.fowTexture, this.map.width, this.map.height);
    if (!this.fowTexture) mat.freeze();
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isVisible = false;
    this.cropMesh = mesh;
    this.disposables.push(mesh, mat);
  }

  private createStaticBatch(name: string, factory: () => Mesh, color: Color3, matrices: number[]): void {
    if (matrices.length === 0) return;
    const mesh = factory();
    const mat = this.makeMat(`${name}-mat`, color);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
    mesh.freezeWorldMatrix();
    this.disposables.push(mesh);
  }

  private makeMat(name: string, color: Color3): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = color;
    mat.specularColor = Color3.Black();
    mat.maxSimultaneousLights = 1;
    attachFogOfWarPlugin(mat, this.fowTexture, this.map.width, this.map.height);
    if (!this.fowTexture) mat.freeze();
    this.disposables.push(mat);
    return mat;
  }

  update(dt: number, buildings: BuildingData[]): void {
    this.elapsed += dt;

    // Animate waterfall shimmer & pulsing splash mist
    for (const wf of this.waterfalls) {
      const pulse = 0.88 + Math.sin(this.elapsed * 5.2 + wf.phase) * 0.14;
      wf.mist.scaling.set(pulse, 1, pulse);
      wf.curtain.scaling.x = 0.94 + Math.sin(this.elapsed * 3.8 + wf.phase) * 0.06;
    }

    // Refresh growing farm wheat fields every ~0.5s
    if (this.cropMesh && this.elapsed - this.lastCropSync >= 0.5) {
      this.lastCropSync = this.elapsed;
      const plots = computeWheatFieldPlots(buildings, this.map, this.elapsed);
      if (plots.length === 0) {
        this.cropMesh.isVisible = false;
      } else {
        const mats: number[] = [];
        for (const p of plots) {
          const wy = this.map.getHeightAt(p.x, p.z);
          const h = p.growth;
          const m = Matrix.Compose(
            new Vector3(0.95, h, 0.95),
            Quaternion.RotationYawPitchRoll((p.x + p.z) * 0.7, 0, 0),
            new Vector3(p.x, wy + 0.25 * h, p.z),
          );
          m.copyToArray(mats, mats.length);
        }
        this.cropMesh.isVisible = true;
        this.cropMesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, false);
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.waterfalls = [];
    this.cropMesh = null;
  }
}
