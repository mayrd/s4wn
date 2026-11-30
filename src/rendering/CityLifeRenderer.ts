/**
 * S4WN v2 — Living City "Wuselfaktor" Clutter & Harbor Life Renderer
 *
 * Renders Anno 1800 micro-props around completed buildings & stone roads in
 * 4 GPU ThinInstance draw calls (market stalls, barrel handcarts, cobblestone
 * street lanterns, timber fences/planters), warm dusk-brightening lantern halos,
 * and circling coastal harbor seagulls above completed docks & shipyards.
 *
 * Skips cleanly on SwiftShader 'low' tier for maximum headless CI speed.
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
import { BuildingData } from '../game/Economy';
import { RoadNetwork } from '../game/RoadNetwork';
import { CityPropKind, computeCityClutter } from '../game/CityClutterMath';
import { REQUIRED_ASSETS } from '../app/AssetManifest';
import { GlbAssetCache } from './GlbAssetCache';
import { attachFogOfWarPlugin } from './FogOfWarPlugin';

interface GullEntry {
  anchorX: number;
  anchorZ: number;
  radius: number;
  height: number;
  speed: number;
  phase: number;
}

export class CityLifeRenderer {
  private propMeshes: Mesh[] = [];
  private lanternHaloMesh: Mesh | null = null;
  private lanternHaloMat: StandardMaterial | null = null;
  private gullMesh: Mesh | null = null;
  private gullMat: StandardMaterial | null = null;
  private gulls: GullEntry[] = [];
  private lowQuality = false;
  private duskAmount = 0;
  private lastSignature = '';
  private elapsed = 0;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private glbCache: GlbAssetCache,
    private fowTexture?: RawTexture | null,
    private onShadowCaster?: (mesh: Mesh) => void,
  ) {}

  setLowQuality(low: boolean): void {
    this.lowQuality = low;
    if (low) {
      this.disposeDynamicMeshes();
    }
  }

  /** Brighten street & harbor lantern halos smoothly as Dusk falls (0 = midday, 1 = dusk). */
  setDuskAmount(dusk: number): void {
    this.duskAmount = Math.max(0, Math.min(1, dusk));
    if (this.lanternHaloMat) {
      this.lanternHaloMat.alpha = 0.22 + this.duskAmount * 0.62;
    }
  }

  /** Force rebuild once GlbAssetCache finishes preloading prop GLBs. */
  invalidate(): void {
    this.lastSignature = '';
  }

  sync(buildings: readonly BuildingData[], roads: RoadNetwork, dt: number): void {
    this.elapsed += dt;
    if (this.lowQuality) return;

    // Build a cheap topology signature so we only rebuild ThinInstances when a building completes or road changes
    let completedCount = 0;
    for (const b of buildings) {
      if (b.hp > 0 && b.constructionProgress >= 1.0) completedCount++;
    }
    const stoneCount = roads.getAllStoneRoads().length;
    const sig = `${completedCount}:${stoneCount}:${this.glbCache.has(REQUIRED_ASSETS.props.market_stall) ? 1 : 0}`;
    if (sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.rebuild(buildings, roads);
    }

    // Animate circling harbor seagulls above docks & shipyards
    if (this.gullMesh && this.gulls.length > 0) {
      const mats: number[] = [];
      for (const g of this.gulls) {
        const ang = this.elapsed * g.speed + g.phase;
        const x = g.anchorX + Math.cos(ang) * g.radius;
        const z = g.anchorZ + Math.sin(ang) * g.radius;
        const flap = Math.sin(this.elapsed * 6.5 + g.phase) * 0.14;
        const y = g.height + Math.sin(this.elapsed * 1.4 + g.phase) * 0.35;
        const yaw = -ang;
        const m = Matrix.Compose(
          new Vector3(0.55, 0.55, 0.55),
          Quaternion.RotationYawPitchRoll(yaw, flap, Math.sin(ang) * 0.22),
          new Vector3(x, y, z),
        );
        m.copyToArray(mats, mats.length);
      }
      this.gullMesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, false);
    }
  }

  private rebuild(buildings: readonly BuildingData[], roads: RoadNetwork): void {
    this.disposeDynamicMeshes();
    const layout = computeCityClutter(buildings, this.map, roads);

    const byKind: Record<CityPropKind, number[]> = {
      market_stall: [],
      barrel_cart: [],
      street_lantern: [],
      timber_fence: [],
    };
    const lanternHalos: number[] = [];

    const pushM = (arr: number[], x: number, y: number, z: number, yaw: number, sc: number) => {
      const m = Matrix.Compose(
        new Vector3(sc, sc, sc),
        Quaternion.RotationYawPitchRoll(yaw, 0, 0),
        new Vector3(x, y, z),
      );
      m.copyToArray(arr, arr.length);
    };

    for (const p of layout.props) {
      const wy = this.map.getHeightAt(p.x, p.z);
      pushM(byKind[p.kind], p.x, wy - 0.02, p.z, p.yaw, p.scale);
      if (p.kind === 'street_lantern') {
        // Warm golden halo centered on the lantern glass bulb
        const ox = Math.cos(p.yaw) * 0.24 * p.scale;
        const oz = -Math.sin(p.yaw) * 0.24 * p.scale;
        pushM(lanternHalos, p.x + ox, wy + 1.04 * p.scale, p.z + oz, 0, 0.42);
      }
    }

    const addPropBatch = (url: string, mats: number[], prefix: string, castShadow: boolean) => {
      if (mats.length === 0) return;
      const created = this.glbCache.createThinInstanceMeshes(url, new Float32Array(mats), prefix);
      if (!created) return;
      for (const m of created) {
        attachFogOfWarPlugin(m.material, this.fowTexture, this.map.width, this.map.height);
        if (castShadow && this.onShadowCaster) {
          this.onShadowCaster(m);
        }
      }
      this.propMeshes.push(...created);
    };

    addPropBatch(REQUIRED_ASSETS.props.market_stall, byKind.market_stall, 'city-stall', true);
    addPropBatch(REQUIRED_ASSETS.props.barrel_cart, byKind.barrel_cart, 'city-cart', true);
    addPropBatch(REQUIRED_ASSETS.props.street_lantern, byKind.street_lantern, 'city-lantern', false);
    addPropBatch(REQUIRED_ASSETS.props.timber_fence, byKind.timber_fence, 'city-fence', false);

    // Warm golden street-lantern glow halos (brighten automatically at dusk!)
    if (lanternHalos.length > 0) {
      const halo = MeshBuilder.CreateSphere('city-lantern-halo', { diameter: 1.0, segments: 6 }, this.scene);
      const mat = new StandardMaterial('city-lantern-halo-mat', this.scene);
      mat.diffuseColor = new Color3(1.0, 0.80, 0.32);
      mat.emissiveColor = new Color3(1.0, 0.72, 0.22);
      mat.specularColor = Color3.Black();
      mat.disableLighting = true;
      mat.alpha = 0.22 + this.duskAmount * 0.62;
      attachFogOfWarPlugin(mat, this.fowTexture, this.map.width, this.map.height);
      halo.material = mat;
      halo.isPickable = false;
      halo.alwaysSelectAsActiveMesh = true;
      halo.doNotSyncBoundingInfo = true;
      halo.thinInstanceSetBuffer('matrix', new Float32Array(lanternHalos), 16, true);
      halo.freezeWorldMatrix();
      this.lanternHaloMesh = halo;
      this.lanternHaloMat = mat;
    }

    // Circling coastal harbor seagulls over completed Shipyards & Landing Docks
    this.gulls = [];
    for (let i = 0; i < layout.harborAnchors.length; i++) {
      const a = layout.harborAnchors[i];
      for (let k = 0; k < 3; k++) {
        this.gulls.push({
          anchorX: a.x,
          anchorZ: a.z,
          radius: 2.2 + k * 0.9,
          height: 3.4 + k * 0.65,
          speed: 0.65 + k * 0.14,
          phase: i * 2.1 + k * 2.09,
        });
      }
    }

    if (this.gulls.length > 0) {
      const lw = MeshBuilder.CreatePlane('harbor-gull-lw', { width: 0.75, height: 0.28 }, this.scene);
      lw.rotation.set(Math.PI / 2, 0, 0.28);
      lw.position.x = -0.34;
      const rw = MeshBuilder.CreatePlane('harbor-gull-rw', { width: 0.75, height: 0.28 }, this.scene);
      rw.rotation.set(Math.PI / 2, 0, -0.28);
      rw.position.x = 0.34;
      const gull = Mesh.MergeMeshes([lw, rw], true, true) ?? lw;
      const gMat = new StandardMaterial('harbor-gull-mat', this.scene);
      gMat.diffuseColor = new Color3(0.96, 0.97, 0.99);
      gMat.emissiveColor = new Color3(0.32, 0.34, 0.38);
      gMat.specularColor = Color3.Black();
      gMat.backFaceCulling = false;
      attachFogOfWarPlugin(gMat, this.fowTexture, this.map.width, this.map.height);
      gull.material = gMat;
      gull.isPickable = false;
      gull.alwaysSelectAsActiveMesh = true;
      gull.doNotSyncBoundingInfo = true;
      this.gullMesh = gull;
      this.gullMat = gMat;
    }
  }

  private disposeDynamicMeshes(): void {
    for (const m of this.propMeshes) m.dispose();
    this.propMeshes = [];
    this.lanternHaloMesh?.dispose();
    this.lanternHaloMat?.dispose();
    this.lanternHaloMesh = null;
    this.lanternHaloMat = null;
    this.gullMesh?.dispose();
    this.gullMat?.dispose();
    this.gullMesh = null;
    this.gullMat = null;
    this.gulls = [];
  }

  dispose(): void {
    this.disposeDynamicMeshes();
  }
}
