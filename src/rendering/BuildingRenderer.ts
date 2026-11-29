/**
 * S4WN v2 — Building & Construction Renderer
 *
 * Syncs Economy buildings into stylized 3D meshes snapped to Map.getHeightAt().
 * - constructionProgress < 1.0 -> scaffolding only (never overlaps final mesh)
 * - constructionProgress >= 1.0 -> disposes scaffolding and spawns final mesh
 * - Also renders the elevation-snapped green/red placement ghost
 */

import {
  Scene,
  TransformNode,
  Mesh,
  AbstractMesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { BuildingData } from '../game/Economy';
import { buildProceduralBuilding, buildScaffoldingMesh } from './AssetRegistry';
import { GlbAssetCache, resolveBuildingGlbUrl } from './GlbAssetCache';
import { PlayableNation, getOpposingNation } from '../app/AssetManifest';

interface RenderedBuilding {
  node: TransformNode;
  isComplete: boolean;
  scaffoldStage: number;
}

export class BuildingRenderer {
  private entries = new Map<number, RenderedBuilding>();
  private ghostMesh: Mesh | null = null;
  private ghostMat: StandardMaterial | null = null;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private glbCache?: GlbAssetCache,
    private playerNation: PlayableNation = 'romans',
    private onShadowCaster?: (mesh: AbstractMesh) => void,
  ) {}

  private nationForOwner(ownerId: number): PlayableNation {
    return ownerId === 2 ? getOpposingNation(this.playerNation) : this.playerNation;
  }

  /** Rebuild completed building visuals once GLB containers finish preloading. */
  rebuildCompleted(buildings: BuildingData[]): void {
    for (const b of buildings) {
      if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
      const existing = this.entries.get(b.index);
      if (existing && existing.isComplete) {
        existing.node.dispose();
        this.spawnVisual(b, true, 4);
      }
    }
  }

  sync(buildings: BuildingData[]): void {
    const active = new Set<number>();

    for (const b of buildings) {
      if (b.hp <= 0) continue;
      active.add(b.index);

      const isComplete = b.constructionProgress >= 1.0;
      const stage = Math.floor(b.constructionProgress * 4);
      const existing = this.entries.get(b.index);

      if (!existing) {
        this.spawnVisual(b, isComplete, stage);
      } else if (!existing.isComplete && isComplete) {
        // Clean swap from scaffolding to finished building
        existing.node.dispose();
        this.spawnVisual(b, true, 4);
      } else if (!existing.isComplete && existing.scaffoldStage !== stage) {
        existing.node.dispose();
        this.spawnVisual(b, false, stage);
      }

      const entry = this.entries.get(b.index);
      if (entry) {
        const visibleToPlayer =
          b.ownerId !== 2 || this.map.getVisibility(Math.floor(b.x), Math.floor(b.y)) > 0.08;
        entry.node.setEnabled(visibleToPlayer);
      }
    }

    // Remove destroyed buildings
    for (const [idx, entry] of this.entries) {
      if (!active.has(idx)) {
        entry.node.dispose();
        this.entries.delete(idx);
      }
    }
  }

  private spawnVisual(b: BuildingData, isComplete: boolean, stage: number): void {
    const prefix = `building-${b.index}`;
    const owner = b.ownerId || 1;
    let node: TransformNode;
    if (isComplete) {
      const glb = this.glbCache?.instantiate(resolveBuildingGlbUrl(b.kind, this.nationForOwner(owner)), owner, prefix);
      node = glb ?? buildProceduralBuilding(this.scene, b.kind, owner, prefix);
    } else {
      node = buildScaffoldingMesh(this.scene, `${prefix}-scaf`, b.constructionProgress);
    }

    const wy = this.map.getHeightAt(b.x, b.y);
    node.position.set(b.x, wy, b.y);
    node.metadata = { entityType: 'building', entityId: b.index };
    for (const child of node.getChildMeshes()) {
      child.metadata = { entityType: 'building', entityId: b.index };
      child.isPickable = true;
      child.receiveShadows = true;
      if (isComplete) {
        this.onShadowCaster?.(child);
      }
    }

    if (isComplete) {
      const shadow = MeshBuilder.CreateDisc(`${prefix}-shadow`, { radius: 1.55, tessellation: 12 }, this.scene);
      shadow.rotation.x = Math.PI / 2;
      shadow.position.set(0.28, 0.04, 0.22);
      shadow.material = this.getShadowMaterial();
      shadow.isPickable = false;
      shadow.parent = node;
    }

    const visibleToPlayer =
      owner !== 2 || this.map.getVisibility(Math.floor(b.x), Math.floor(b.y)) > 0.08;
    node.setEnabled(visibleToPlayer);

    this.entries.set(b.index, { node, isComplete, scaffoldStage: stage });
  }

  private shadowMat: StandardMaterial | null = null;

  private getShadowMaterial(): StandardMaterial {
    if (!this.shadowMat) {
      const mat = new StandardMaterial('building-contact-shadow-mat', this.scene);
      mat.diffuseColor = new Color3(0.05, 0.07, 0.06);
      mat.specularColor = Color3.Black();
      mat.disableLighting = true;
      mat.alpha = 0.30;
      mat.fogEnabled = false;
      mat.freeze();
      this.shadowMat = mat;
    }
    return this.shadowMat;
  }

  updateGhost(tx: number, tz: number, valid: boolean): void {
    if (!this.ghostMesh) {
      this.ghostMesh = MeshBuilder.CreateBox('placement-ghost', { width: 1.8, height: 1.4, depth: 1.8 }, this.scene);
      this.ghostMesh.isPickable = false;
      this.ghostMat = new StandardMaterial('placement-ghost-mat', this.scene);
      this.ghostMesh.material = this.ghostMat;
    }
    const wy = this.map.getHeightAt(tx, tz);
    this.ghostMesh.position.set(tx, wy + 0.7, tz);
    this.ghostMesh.isVisible = true;
    if (this.ghostMat) {
      this.ghostMat.diffuseColor = valid ? new Color3(0.2, 0.85, 0.3) : new Color3(0.9, 0.2, 0.2);
      this.ghostMat.emissiveColor = valid ? new Color3(0.1, 0.35, 0.12) : new Color3(0.4, 0.08, 0.08);
      this.ghostMat.alpha = 0.45;
    }
  }

  hideGhost(): void {
    if (this.ghostMesh) {
      this.ghostMesh.isVisible = false;
    }
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.node.dispose();
    this.entries.clear();
    this.shadowMat?.dispose();
    this.shadowMat = null;
    this.ghostMesh?.dispose();
    this.ghostMat?.dispose();
    this.ghostMesh = null;
    this.ghostMat = null;
  }
}
