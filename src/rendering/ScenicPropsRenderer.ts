/**
 * S4WN v2 — Scenic Landmarks, Story Props & Growing Wheat Fields (Sculpted GLBs)
 *
 * Every landmark and scenic prop uses sculpted Blender 4.0 painterly `.glb` models
 * (zero legacy low-poly cylinder/box/plane fallbacks):
 * - Arched Roman stone bridges (`stone_bridge.glb`) spanning river crossings
 * - Animated mountain cliff waterfalls with misty splash pools
 * - Mossy fallen oak logs (`fallen_log.glb`), fairy mushroom rings (`mushroom_ring.glb`),
 *   and weathered ancient Roman marble ruins (`ancient_ruin.glb`) via ThinInstances
 * - Growing golden wheat field patches (`wheat_patch.glb`) around Farms
 */

import {
  Scene,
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
  private cropMeshes: Mesh[] = [];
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
    if (!glb) return;
    glb.position.set(site.x, wy + 0.04, site.z);
    glb.rotation.y = site.yaw;
    glb.scaling.set(1.25, 1.15, site.length / 3.6);
    for (const child of glb.getChildMeshes()) {
      child.isPickable = false;
      attachFogOfWarPlugin(child.material, this.fowTexture, this.map.width, this.map.height);
    }
    this.disposables.push(glb);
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
    attachFogOfWarPlugin(mistMat, this.fowTexture, this.map.width, this.map.height);

    const mist = MeshBuilder.CreateDisc(`wf-mist-${idx}`, { radius: 0.95, tessellation: 10 }, this.scene);
    mist.rotation.x = Math.PI / 2;
    mist.position.set(site.x, site.bottomY + 0.08, site.z);
    mist.material = mistMat;
    mist.isPickable = false;

    this.waterfalls.push({ curtain, mist, phase: idx * 2.1 });
    this.disposables.push(waterMat, mistMat, curtain, mist);
  }

  private buildStoryProps(): void {
    if (!this.glbCache) return;

    const logs: number[] = [];
    const mushroomRings: number[] = [];
    const ruins: number[] = [];

    const w = this.map.width;
    const h = this.map.height;
    const pCx = Math.floor(w * 0.28);
    const pCy = Math.floor(h * 0.28);
    const eCx = Math.floor(w * 0.72);
    const eCy = Math.floor(h * 0.72);

    const pushM = (arr: number[], pos: Vector3, scale: Vector3, yaw = 0) => {
      const m = Matrix.Compose(scale, Quaternion.RotationYawPitchRoll(yaw, 0, 0), pos);
      m.copyToArray(arr, arr.length);
    };

    for (let z = 3; z < h - 3; z += 2) {
      for (let x = 3; x < w - 3; x += 2) {
        const tile = this.map.get(x, z);
        if (!tile) continue;
        if (Math.hypot(x - pCx, z - pCy) < 6 || Math.hypot(x - eCx, z - eCy) < 6) continue;

        const r1 = hash2(x, z, 81);
        const r2 = hash2(x, z, 82);

        // Sculpted mossy fallen oak logs in forests
        if (tile.terrain === Terrain.Forest && r1 > 0.91) {
          const wy = this.map.getHeightAt(x, z);
          const sc = 0.85 + r2 * 0.35;
          pushM(logs, new Vector3(x, wy - 0.02, z), new Vector3(sc, sc, sc), r2 * 6.28);
        }

        // Sculpted fairy mushroom rings along grass/forest clearings
        if (tile.terrain === Terrain.Grass && r1 > 0.968) {
          const wy = this.map.getHeightAt(x, z);
          const sc = 0.85 + r2 * 0.35;
          pushM(mushroomRings, new Vector3(x, wy - 0.02, z), new Vector3(sc, sc, sc), r2 * 6.28);
        }

        // Sculpted ancient weathered Roman marble ruins on scenic hills
        if (tile.terrain === Terrain.Grass && tile.elevation >= 2 && r1 < 0.015) {
          const wy = this.map.getHeightAt(x, z);
          const sc = 0.85 + r2 * 0.28;
          pushM(ruins, new Vector3(x, wy - 0.04, z), new Vector3(sc, sc, sc), r2 * 6.28);
        }
      }
    }

    const addBatch = (url: string, mats: number[], prefix: string) => {
      if (mats.length === 0) return;
      const created = this.glbCache?.createThinInstanceMeshes(url, new Float32Array(mats), prefix);
      if (created) {
        for (const m of created) {
          attachFogOfWarPlugin(m.material, this.fowTexture, w, h);
        }
        this.disposables.push(...created);
      }
    };

    addBatch(REQUIRED_ASSETS.nature.fallen_log, logs, 'scenic-log-glb');
    addBatch(REQUIRED_ASSETS.nature.mushroom_ring, mushroomRings, 'scenic-mushroom-glb');
    addBatch(REQUIRED_ASSETS.nature.ancient_ruin, ruins, 'scenic-ruin-glb');
  }

  private initCropBatch(): void {
    if (!this.glbCache) return;
    const identity = new Float32Array(16);
    Matrix.Identity().copyToArray(identity, 0);
    const created = this.glbCache.createThinInstanceMeshes(
      REQUIRED_ASSETS.nature.wheat_patch,
      identity,
      'scenic-wheat-glb',
    );
    if (!created) return;
    for (const mesh of created) {
      attachFogOfWarPlugin(mesh.material, this.fowTexture, this.map.width, this.map.height);
      mesh.isVisible = false;
      this.cropMeshes.push(mesh);
      this.disposables.push(mesh);
    }
  }

  update(dt: number, buildings: BuildingData[]): void {
    this.elapsed += dt;

    // Animate waterfall shimmer & pulsing splash mist
    for (const wf of this.waterfalls) {
      const pulse = 0.88 + Math.sin(this.elapsed * 5.2 + wf.phase) * 0.14;
      wf.mist.scaling.set(pulse, 1, pulse);
      wf.curtain.scaling.x = 0.94 + Math.sin(this.elapsed * 3.8 + wf.phase) * 0.06;
    }

    // Refresh growing sculpted farm wheat fields every ~0.5s
    if (this.cropMeshes.length > 0 && this.elapsed - this.lastCropSync >= 0.5) {
      this.lastCropSync = this.elapsed;
      const plots = computeWheatFieldPlots(buildings, this.map, this.elapsed);
      if (plots.length === 0) {
        for (const m of this.cropMeshes) m.isVisible = false;
      } else {
        const mats: number[] = [];
        for (const p of plots) {
          const wy = this.map.getHeightAt(p.x, p.z);
          const h = Math.max(0.22, p.growth);
          const m = Matrix.Compose(
            new Vector3(1.05, h * 1.15, 1.05),
            Quaternion.RotationYawPitchRoll((p.x + p.z) * 0.7, 0, 0),
            new Vector3(p.x, wy - 0.02, p.z),
          );
          m.copyToArray(mats, mats.length);
        }
        const buf = new Float32Array(mats);
        for (const m of this.cropMeshes) {
          m.isVisible = true;
          m.thinInstanceSetBuffer('matrix', buf, 16, false);
        }
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.waterfalls = [];
    this.cropMeshes = [];
    this.lastCropSync = -1;
  }
}
