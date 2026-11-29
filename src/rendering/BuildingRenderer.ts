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
import { attachBuildingAnimation, updateBuildingAnimation, BuildingAnimRig } from './BuildingAnimations';

interface RenderedBuilding {
  node: TransformNode;
  isComplete: boolean;
  scaffoldStage: number;
  windowGlow: TransformNode | null;
  doorPanel: Mesh | null;
  doorSpill: Mesh | null;
  animRig: BuildingAnimRig | null;
}

export class BuildingRenderer {
  private entries = new Map<number, RenderedBuilding>();
  private ghostMesh: Mesh | null = null;
  private ghostMat: StandardMaterial | null = null;
  private windowLitMat: StandardMaterial | null = null;
  private doorMat: StandardMaterial | null = null;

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

  /** Advance 60 FPS animated 3D building mechanisms (mill sails, furnace glow, saws, wheels, banners). */
  update(dt: number, timeSec: number, buildings: BuildingData[]): void {
    for (const b of buildings) {
      if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
      const entry = this.entries.get(b.index);
      if (!entry?.animRig || !entry.node.isEnabled()) continue;
      updateBuildingAnimation(
        entry.animRig,
        dt,
        timeSec,
        b.isActive,
        Boolean(b.workerInside),
        b.index * 1.7,
      );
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

        if (entry.windowGlow) {
          entry.windowGlow.setEnabled(Boolean(b.workerInside));
        }
        const doorOpen = (b.doorOpenTimer ?? 0) > 0;
        if (entry.doorPanel) {
          entry.doorPanel.rotation.y = doorOpen ? -1.18 : 0;
        }
        if (entry.doorSpill) {
          entry.doorSpill.isVisible = doorOpen;
        }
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

    let windowGlow: TransformNode | null = null;
    let doorPanel: Mesh | null = null;
    let doorSpill: Mesh | null = null;
    let animRig: BuildingAnimRig | null = null;

    if (isComplete) {
      const shadow = MeshBuilder.CreateDisc(`${prefix}-shadow`, { radius: 1.55, tessellation: 12 }, this.scene);
      shadow.rotation.x = Math.PI / 2;
      shadow.position.set(0.28, 0.04, 0.22);
      shadow.material = this.getShadowMaterial();
      shadow.isPickable = false;
      shadow.parent = node;

      // Warm glowing window lights (ON while worker is inside, OFF when outside)
      const isLarge =
        b.kind === 0 /* Castle */ || b.kind === 19 /* Fortress */ || b.kind === 59 /* DarkFortress */;
      const wallScale = isLarge ? 1.38 : 1.0;
      windowGlow = new TransformNode(`${prefix}-win-glow`, this.scene);
      windowGlow.parent = node;
      const litMat = this.getWindowLitMaterial();
      const panes: Array<[number, number, number, number]> = [
        [-0.46 * wallScale, 0.78, 0.86 * wallScale, 0],
        [0.46 * wallScale, 0.78, 0.86 * wallScale, 0],
        [-0.86 * wallScale, 0.78, 0.0, Math.PI / 2],
        [0.86 * wallScale, 0.78, 0.0, Math.PI / 2],
      ];
      for (let i = 0; i < panes.length; i++) {
        const [px, py, pz, ry] = panes[i];
        const p = MeshBuilder.CreatePlane(`${prefix}-win-${i}`, { width: 0.28, height: 0.26 }, this.scene);
        p.position.set(px, py, pz);
        p.rotation.y = ry;
        p.material = litMat;
        p.isPickable = false;
        p.parent = windowGlow;
      }
      // Subtle warm lantern light spill on the ground outside the front windows
      const winSpill = MeshBuilder.CreateDisc(`${prefix}-win-spill`, { radius: 0.65 * wallScale, tessellation: 10 }, this.scene);
      winSpill.rotation.x = Math.PI / 2;
      winSpill.position.set(0, 0.06, 1.05 * wallScale);
      winSpill.material = litMat;
      winSpill.isPickable = false;
      winSpill.parent = windowGlow;
      windowGlow.setEnabled(Boolean(b.workerInside));

      // Swinging front doorway leaf + warm threshold light spill when worker enters/exits
      const hinge = new TransformNode(`${prefix}-door-hinge`, this.scene);
      hinge.parent = node;
      hinge.position.set(-0.19, 0.44, 0.88 * wallScale);
      doorPanel = MeshBuilder.CreateBox(`${prefix}-door`, { width: 0.38, height: 0.76, depth: 0.06 }, this.scene);
      doorPanel.position.set(0.19, 0, 0);
      doorPanel.material = this.getDoorMaterial();
      doorPanel.isPickable = false;
      doorPanel.parent = hinge;

      doorSpill = MeshBuilder.CreatePlane(`${prefix}-door-spill`, { width: 0.36, height: 0.72 }, this.scene);
      doorSpill.position.set(0, 0.44, 0.86 * wallScale);
      doorSpill.material = litMat;
      doorSpill.isPickable = false;
      doorSpill.isVisible = false;
      doorSpill.parent = node;

      // Subtle feathered earthen/cobblestone foundation apron so buildings sit naturally in grass/hills
      const apron = MeshBuilder.CreateDisc(`${prefix}-apron`, { radius: 1.62 * wallScale, tessellation: 14 }, this.scene);
      apron.rotation.x = Math.PI / 2;
      apron.position.y = 0.035;
      apron.material = this.getApronMaterial();
      apron.isPickable = false;
      apron.parent = node;

      animRig = attachBuildingAnimation(b.kind, owner, node, prefix, this.scene);
    }

    const visibleToPlayer =
      owner !== 2 || this.map.getVisibility(Math.floor(b.x), Math.floor(b.y)) > 0.08;
    node.setEnabled(visibleToPlayer);

    this.entries.set(b.index, {
      node,
      isComplete,
      scaffoldStage: stage,
      windowGlow,
      doorPanel,
      doorSpill,
      animRig,
    });
  }

  private shadowMat: StandardMaterial | null = null;
  private apronMat: StandardMaterial | null = null;

  private getApronMaterial(): StandardMaterial {
    if (!this.apronMat) {
      const mat = new StandardMaterial('building-foundation-apron-mat', this.scene);
      mat.diffuseColor = new Color3(0.46, 0.39, 0.29);
      mat.specularColor = Color3.Black();
      mat.alpha = 0.58;
      this.apronMat = mat;
    }
    return this.apronMat;
  }

  private getWindowLitMaterial(): StandardMaterial {
    if (!this.windowLitMat) {
      const mat = new StandardMaterial('building-window-lit-mat', this.scene);
      mat.diffuseColor = new Color3(1.0, 0.84, 0.38);
      mat.emissiveColor = new Color3(1.0, 0.76, 0.24);
      mat.specularColor = Color3.Black();
      mat.disableLighting = true;
      mat.alpha = 0.72;
      mat.backFaceCulling = false;
      this.windowLitMat = mat;
    }
    return this.windowLitMat;
  }

  private getDoorMaterial(): StandardMaterial {
    if (!this.doorMat) {
      const mat = new StandardMaterial('building-door-mat', this.scene);
      mat.diffuseColor = new Color3(0.32, 0.19, 0.10);
      mat.specularColor = Color3.Black();
      this.doorMat = mat;
    }
    return this.doorMat;
  }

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
    this.apronMat?.dispose();
    this.apronMat = null;
    this.ghostMesh?.dispose();
    this.ghostMat?.dispose();
    this.ghostMesh = null;
    this.ghostMat = null;
  }
}
