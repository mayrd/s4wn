/**
 * S4WN v2 — 3D Faction Monument / Zierobjekte Renderer (Sculpted GLB + FoW)
 *
 * Instantiates Art-Bible Blender 4.0 sculpted PBR monuments (.glb) for every
 * placed Settlers IV Zierobjekt (Marble Busts, Obelisks, Triumphal Arches,
 * Viking Runestones, Dragon Ship Prows, Mayan Stelae & Sun Wheels, Trojan
 * Horses, Dark Shadow Gates) with Fog-of-War masking and directional shadows.
 */

import {
  Scene,
  TransformNode,
  MeshBuilder,
  PBRMaterial,
  RawTexture,
  Color3,
  AbstractMesh,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { PlacedDecoration } from '../game/Decorations';
import { getMonumentGlbUrl } from '../app/AssetManifest';
import { GlbAssetCache } from './GlbAssetCache';
import { attachFogOfWarPlugin } from './FogOfWarPlugin';

export class DecorationRenderer {
  private nodes = new Map<number, TransformNode>();
  private fallbackStoneMat: PBRMaterial;
  private fallbackGoldMat: PBRMaterial;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private registerShadowCaster?: (mesh: AbstractMesh) => void,
    private glbCache?: GlbAssetCache,
    private fowTexture?: RawTexture | null,
  ) {
    this.fallbackStoneMat = new PBRMaterial('decor-fallback-stone', scene);
    this.fallbackStoneMat.albedoColor = new Color3(0.78, 0.75, 0.68);
    this.fallbackStoneMat.roughness = 0.78;
    this.fallbackStoneMat.metallic = 0.05;
    attachFogOfWarPlugin(this.fallbackStoneMat, this.fowTexture, map.width, map.height);

    this.fallbackGoldMat = new PBRMaterial('decor-fallback-gold', scene);
    this.fallbackGoldMat.albedoColor = new Color3(0.92, 0.74, 0.26);
    this.fallbackGoldMat.roughness = 0.34;
    this.fallbackGoldMat.metallic = 0.50;
    attachFogOfWarPlugin(this.fallbackGoldMat, this.fowTexture, map.width, map.height);
  }

  /** Rebuild existing monument nodes once async GLB preloading finishes. */
  rebuildAll(decorations: readonly PlacedDecoration[]): void {
    for (const node of this.nodes.values()) {
      node.dispose(false, false);
    }
    this.nodes.clear();
    this.sync(decorations);
  }

  sync(decorations: readonly PlacedDecoration[]): void {
    const activeIds = new Set<number>();
    for (const d of decorations) {
      activeIds.add(d.id);
      if (!this.nodes.has(d.id)) {
        this.nodes.set(d.id, this.buildMonument(d));
      }
    }
    for (const [id, node] of this.nodes.entries()) {
      if (!activeIds.has(id)) {
        node.dispose(false, false);
        this.nodes.delete(id);
      }
    }
  }

  private buildMonument(d: PlacedDecoration): TransformNode {
    const root = new TransformNode(`decor-${d.id}`, this.scene);
    const wy = this.map.getHeightAt(d.x, d.y);
    root.position.set(d.x, wy, d.y);

    const url = getMonumentGlbUrl(d.nation, d.tier);
    const inst = this.glbCache?.instantiate(url, d.ownerId, `decor-glb-${d.id}`);
    if (inst) {
      inst.parent = root;
      for (const mesh of inst.getChildMeshes(false)) {
        mesh.isPickable = false;
        attachFogOfWarPlugin(mesh.material, this.fowTexture, this.map.width, this.map.height);
        this.registerShadowCaster?.(mesh);
      }
      return root;
    }

    // Lightweight stepped plinth fallback if placed before async GLB preload finishes
    const plinthW = d.tier === 'grand' ? 1.5 : d.tier === 'medium' ? 1.15 : 0.85;
    const plinth = MeshBuilder.CreateBox(
      `decor-plinth-${d.id}`,
      { width: plinthW, height: 0.28, depth: plinthW },
      this.scene,
    );
    plinth.position.y = 0.14;
    plinth.material = this.fallbackStoneMat;
    plinth.parent = root;
    plinth.isPickable = false;
    this.registerShadowCaster?.(plinth);

    const marker = MeshBuilder.CreateCylinder(
      `decor-marker-${d.id}`,
      { diameterTop: 0.18, diameterBottom: 0.34, height: 0.95, tessellation: 6 },
      this.scene,
    );
    marker.position.y = 0.72;
    marker.material = this.fallbackGoldMat;
    marker.parent = root;
    marker.isPickable = false;
    this.registerShadowCaster?.(marker);

    return root;
  }

  dispose(): void {
    for (const node of this.nodes.values()) {
      node.dispose(false, false);
    }
    this.nodes.clear();
    this.fallbackStoneMat.dispose();
    this.fallbackGoldMat.dispose();
  }
}
