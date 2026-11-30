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
  LinesMesh,
  MeshBuilder,
  StandardMaterial,
  Texture,
  Color3,
  Vector3,
  Matrix,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { BuildingData } from '../game/Economy';
import { BuildingType } from '../economy/types';
import { Terrain } from '../game/types';
import {
  BuildingSocketMap,
  collectBuildingSockets,
  getApronBiomeTint,
} from '../game/BuildingSockets';
import {
  BuildingHealthStatus,
  evaluateBuildingStatus,
  getBuildingInfluenceRadius,
  isCoastalBuilding,
  isMineBuilding,
  scanNearbyBuildSpots,
} from '../game/BuildCapabilities';
import { WareFlowLink } from '../game/ProductionChains';
import { buildProceduralBuilding, buildScaffoldingMesh } from './AssetRegistry';
import { GlbAssetCache, resolveBuildingGlbUrl } from './GlbAssetCache';
import { PlayableNation, REQUIRED_ASSETS, getOpposingNation, versionedAssetUrl } from '../app/AssetManifest';
import { attachBuildingAnimation, updateBuildingAnimation, BuildingAnimRig } from './BuildingAnimations';

export interface BuildingSocketProvider {
  getChimneyWorldPosition(buildingIndex: number): Vector3 | null;
  getHearthWorldPosition(buildingIndex: number): Vector3 | null;
  getSawWorldPosition(buildingIndex: number): Vector3 | null;
}

interface RenderedBuilding {
  node: TransformNode;
  isComplete: boolean;
  scaffoldStage: number;
  windowGlow: TransformNode | null;
  doorPanel: Mesh | null;
  doorSpill: Mesh | null;
  animRig: BuildingAnimRig | null;
  sockets: BuildingSocketMap | null;
  statusBeacon: Mesh | null;
  beaconBaseY: number;
  hpBg: Mesh;
  hpFill: Mesh;
  hpFillMat: StandardMaterial;
}

export class BuildingRenderer implements BuildingSocketProvider {
  private entries = new Map<number, RenderedBuilding>();
  private ghostMesh: Mesh | null = null;
  private ghostMat: StandardMaterial | null = null;
  private buildHelpMesh: Mesh | null = null;
  private buildHelpMat: StandardMaterial | null = null;
  private lastBuildHelpKey = '';
  private influenceRing: LinesMesh | null = null;
  private lastRingKey = '';
  private windowLitMat: StandardMaterial | null = null;
  private doorMat: StandardMaterial | null = null;
  private shadowMat: StandardMaterial | null = null;
  private apronTex: Texture | null = null;
  private apronMats = new Map<Terrain, StandardMaterial>();
  private beaconMats = new Map<BuildingHealthStatus, StandardMaterial>();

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

  private resolveWorldSocket(
    buildingIndex: number,
    key: 'chimney' | 'hearth' | 'saw',
  ): Vector3 | null {
    const entry = this.entries.get(buildingIndex);
    if (!entry?.sockets || !entry.node.isEnabled()) return null;
    const local = entry.sockets[key];
    if (!local) return null;
    return new Vector3(
      entry.node.position.x + local.x,
      entry.node.position.y + local.y,
      entry.node.position.z + local.z,
    );
  }

  getChimneyWorldPosition(buildingIndex: number): Vector3 | null {
    return this.resolveWorldSocket(buildingIndex, 'chimney');
  }

  getHearthWorldPosition(buildingIndex: number): Vector3 | null {
    return this.resolveWorldSocket(buildingIndex, 'hearth');
  }

  getSawWorldPosition(buildingIndex: number): Vector3 | null {
    return this.resolveWorldSocket(buildingIndex, 'saw');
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

  /** Advance 60 FPS animated 3D building mechanisms & gently bob stalled-building warning beacons. */
  update(dt: number, timeSec: number, buildings: BuildingData[]): void {
    for (const b of buildings) {
      if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
      const entry = this.entries.get(b.index);
      if (!entry || !entry.node.isEnabled()) continue;
      if (entry.animRig) {
        const isWorking = evaluateBuildingStatus(b, 0) === 'working';
        updateBuildingAnimation(
          entry.animRig,
          dt,
          timeSec,
          isWorking,
          isWorking && Boolean(b.workerInside),
          b.index * 1.7,
        );
      }
      if (entry.statusBeacon && entry.statusBeacon.isVisible) {
        entry.statusBeacon.rotation.y += dt * 2.1;
        entry.statusBeacon.position.y = entry.beaconBaseY + Math.sin(timeSec * 3.4 + b.index) * 0.12;
      }
    }
  }

  sync(
    buildings: BuildingData[],
    getOutputPileCount?: (x: number, y: number) => number,
  ): void {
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

        // Update stalled-building 3D status beacon for Player 1 completed buildings
        if (entry.statusBeacon && isComplete && b.ownerId === 1) {
          const pile = getOutputPileCount ? getOutputPileCount(b.x, b.y) : 0;
          const status = evaluateBuildingStatus(b, pile);
          const showBeacon =
            status === 'full' ||
            status === 'no_worker' ||
            status === 'no_tool' ||
            status === 'no_garrison' ||
            status === 'no_inputs' ||
            status === 'target_met';
          entry.statusBeacon.isVisible = showBeacon;
          if (showBeacon) {
            entry.statusBeacon.material = this.getBeaconMaterial(status);
          }
        } else if (entry.statusBeacon) {
          entry.statusBeacon.isVisible = false;
        }
        // Floating 3D HP bar — automatically shown whenever a building is damaged
        const hpRatio = b.maxHp > 0 ? Math.max(0, Math.min(1, b.hp / b.maxHp)) : 1;
        const showHp = hpRatio < 0.99;
        entry.hpBg.isVisible = showHp;
        entry.hpFill.isVisible = showHp;
        if (showHp) {
          entry.hpFill.scaling.x = Math.max(0.01, hpRatio);
          entry.hpFill.position.x = -(1 - hpRatio) * 0.7;
          entry.hpFillMat.diffuseColor =
            hpRatio > 0.5
              ? new Color3(0.25, 0.85, 0.3)
              : hpRatio > 0.25
                ? new Color3(0.95, 0.75, 0.2)
                : new Color3(0.92, 0.22, 0.22);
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

  private extractSockets(root: TransformNode): BuildingSocketMap {
    root.computeWorldMatrix(true);
    const invRoot = root.getWorldMatrix().clone().invert();
    const candidates: Array<{ name: string; pos: { x: number; y: number; z: number } }> = [];
    for (const tn of root.getChildTransformNodes(false)) {
      if (!tn.name.toLowerCase().includes('socket_')) continue;
      tn.computeWorldMatrix(true);
      const local = Vector3.TransformCoordinates(tn.getAbsolutePosition(), invRoot);
      candidates.push({ name: tn.name, pos: { x: local.x, y: local.y, z: local.z } });
    }
    return collectBuildingSockets(candidates);
  }

  private spawnVisual(b: BuildingData, isComplete: boolean, stage: number): void {
    const prefix = `building-${b.index}`;
    const owner = b.ownerId || 1;
    let node: TransformNode;
    if (isComplete) {
      const url = resolveBuildingGlbUrl(b.kind, this.nationForOwner(owner), b.index, b.x, b.y);
      const glb = this.glbCache?.instantiate(url, owner, prefix);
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
    let sockets: BuildingSocketMap | null = null;

    if (isComplete) {
      sockets = this.extractSockets(node);

      const shadow = MeshBuilder.CreateDisc(`${prefix}-shadow`, { radius: 1.55, tessellation: 12 }, this.scene);
      shadow.rotation.x = Math.PI / 2;
      shadow.position.set(0.28, 0.04, 0.22);
      shadow.material = this.getShadowMaterial();
      shadow.isPickable = false;
      shadow.parent = node;

      // Warm glowing window lights (aligned to Blender-authored socket_window_* nodes when present)
      const isLarge =
        b.kind === 0 /* Castle */ || b.kind === 19 /* Fortress */ || b.kind === 59 /* DarkFortress */;
      const wallScale = isLarge ? 1.38 : 1.0;
      windowGlow = new TransformNode(`${prefix}-win-glow`, this.scene);
      windowGlow.parent = node;
      const litMat = this.getWindowLitMaterial();

      if (sockets.windows.length > 0) {
        for (let i = 0; i < sockets.windows.length; i++) {
          const ws = sockets.windows[i];
          const p = MeshBuilder.CreatePlane(`${prefix}-win-${i}`, { width: 0.30, height: 0.30 }, this.scene);
          p.position.set(ws.pos.x, ws.pos.y, ws.pos.z);
          p.rotation.y = ws.rotationY;
          p.material = litMat;
          p.isPickable = false;
          p.parent = windowGlow;
        }
      } else {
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
      }

      // Subtle warm lantern light spill on the ground outside the front doorway
      const doorPos = sockets.door;
      const winSpill = MeshBuilder.CreateDisc(`${prefix}-win-spill`, { radius: 0.65 * wallScale, tessellation: 10 }, this.scene);
      winSpill.rotation.x = Math.PI / 2;
      winSpill.position.set(doorPos ? doorPos.x : 0, 0.06, doorPos ? doorPos.z + 0.28 : 1.05 * wallScale);
      winSpill.material = litMat;
      winSpill.isPickable = false;
      winSpill.parent = windowGlow;
      windowGlow.setEnabled(Boolean(b.workerInside));

      // Swinging front doorway leaf + warm threshold light spill aligned to socket_door
      const dx = doorPos ? doorPos.x : 0;
      const dy = doorPos ? doorPos.y : 0.44;
      const dz = doorPos ? doorPos.z : 0.88 * wallScale;

      const hinge = new TransformNode(`${prefix}-door-hinge`, this.scene);
      hinge.parent = node;
      hinge.position.set(dx - 0.19, dy, dz);
      doorPanel = MeshBuilder.CreateBox(`${prefix}-door`, { width: 0.38, height: 0.72, depth: 0.06 }, this.scene);
      doorPanel.position.set(0.19, 0, 0);
      doorPanel.material = this.getDoorMaterial();
      doorPanel.isPickable = false;
      doorPanel.parent = hinge;

      doorSpill = MeshBuilder.CreatePlane(`${prefix}-door-spill`, { width: 0.36, height: 0.68 }, this.scene);
      doorSpill.position.set(dx, dy, dz - 0.02);
      doorSpill.material = litMat;
      doorSpill.isPickable = false;
      doorSpill.isVisible = false;
      doorSpill.parent = node;

      // Textured radial-feathered cobblestone/earth foundation apron tinted to the surrounding biome
      const tileTerrain = this.map.get(Math.floor(b.x), Math.floor(b.y))?.terrain ?? Terrain.Grass;
      const apronSize = 4.2 * wallScale;
      const apron = MeshBuilder.CreateGround(`${prefix}-apron`, { width: apronSize, height: apronSize }, this.scene);
      apron.position.y = 0.035;
      apron.material = this.getApronMaterial(tileTerrain);
      apron.isPickable = false;
      apron.parent = node;

      animRig = attachBuildingAnimation(b.kind, owner, node, prefix, this.scene, sockets);
    }

    let statusBeacon: Mesh | null = null;
    const beaconBaseY =
      b.kind === BuildingType.Castle ||
      b.kind === BuildingType.Fortress ||
      b.kind === BuildingType.DarkFortress
        ? 4.1
        : 2.85;
    if (isComplete && owner === 1) {
      statusBeacon = MeshBuilder.CreatePolyhedron(`${prefix}-status-beacon`, { type: 1, size: 0.19 }, this.scene);
      statusBeacon.position.set(0, beaconBaseY, 0);
      statusBeacon.isPickable = false;
      statusBeacon.isVisible = false;
      statusBeacon.parent = node;
    }

    // Floating billboarded 3D HP bar (hidden until building takes damage)
    const hpBarY = beaconBaseY + 0.42;
    const hpBgMat = new StandardMaterial(`${prefix}-hp-bg-mat`, this.scene);
    hpBgMat.diffuseColor = new Color3(0.08, 0.08, 0.08);
    hpBgMat.emissiveColor = new Color3(0.05, 0.05, 0.05);
    hpBgMat.disableLighting = true;
    const hpBg = MeshBuilder.CreatePlane(`${prefix}-hp-bg`, { width: 1.48, height: 0.16 }, this.scene);
    hpBg.parent = node;
    hpBg.position.set(0, hpBarY, 0);
    hpBg.billboardMode = Mesh.BILLBOARDMODE_ALL;
    hpBg.material = hpBgMat;
    hpBg.isPickable = false;
    hpBg.isVisible = false;

    const hpFillMat = new StandardMaterial(`${prefix}-hp-fill-mat`, this.scene);
    hpFillMat.diffuseColor = new Color3(0.25, 0.85, 0.3);
    hpFillMat.emissiveColor = new Color3(0.18, 0.55, 0.2);
    hpFillMat.disableLighting = true;
    const hpFill = MeshBuilder.CreatePlane(`${prefix}-hp-fill`, { width: 1.4, height: 0.11 }, this.scene);
    hpFill.parent = hpBg;
    hpFill.position.set(0, 0, -0.01);
    hpFill.material = hpFillMat;
    hpFill.isPickable = false;
    hpFill.isVisible = false;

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
      sockets,
      statusBeacon,
      beaconBaseY,
      hpBg,
      hpFill,
      hpFillMat,
    });
  }

  private getBeaconMaterial(status: BuildingHealthStatus): StandardMaterial {
    const cached = this.beaconMats.get(status);
    if (cached) return cached;

    let col: Color3;
    switch (status) {
      case 'full':
        col = new Color3(1.0, 0.72, 0.18); // amber: output pile 8/8 full
        break;
      case 'no_worker':
      case 'no_tool':
      case 'no_garrison':
        col = new Color3(0.96, 0.28, 0.28); // crimson: waiting for settler/tool/soldier
        break;
      case 'no_inputs':
        col = new Color3(0.76, 0.44, 1.0); // violet: missing input goods
        break;
      case 'target_met':
      default:
        col = new Color3(0.32, 0.78, 1.0); // sky-blue: target quantity reached
        break;
    }

    const mat = new StandardMaterial(`building-status-beacon-${status}`, this.scene);
    mat.diffuseColor = col;
    mat.emissiveColor = col;
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.freeze();
    this.beaconMats.set(status, mat);
    return mat;
  }

  private getApronMaterial(terrain: Terrain): StandardMaterial {
    const cached = this.apronMats.get(terrain);
    if (cached) return cached;

    if (!this.apronTex) {
      const tex = new Texture(versionedAssetUrl(REQUIRED_ASSETS.terrain.buildingApron), this.scene);
      tex.hasAlpha = true;
      tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      this.apronTex = tex;
    }

    const [r, g, b] = getApronBiomeTint(terrain);
    const mat = new StandardMaterial(`building-foundation-apron-mat-${terrain}`, this.scene);
    mat.diffuseTexture = this.apronTex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.diffuseColor = new Color3(r, g, b);
    mat.specularColor = Color3.Black();
    mat.zOffset = -1;
    this.apronMats.set(terrain, mat);
    return mat;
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

  /** Render an elevation-snapped work-area or territory influence ring on the 3D terrain. */
  updateInfluenceRing(
    cx: number,
    cz: number,
    radius: number,
    tone: 'gold' | 'green' | 'red' = 'gold',
  ): void {
    if (radius <= 0.5) {
      this.hideInfluenceRing();
      return;
    }
    const key = `${Math.round(cx * 2)},${Math.round(cz * 2)},${radius.toFixed(1)},${tone}`;
    if (key === this.lastRingKey && this.influenceRing) {
      this.influenceRing.isVisible = true;
      return;
    }
    this.lastRingKey = key;
    this.influenceRing?.dispose();

    const segs = 48;
    const pts: Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const px = Math.max(1, Math.min(this.map.width - 2, cx + Math.cos(a) * radius));
      const pz = Math.max(1, Math.min(this.map.height - 2, cz + Math.sin(a) * radius));
      pts.push(new Vector3(px, this.map.getHeightAt(px, pz) + 0.22, pz));
    }
    const line = MeshBuilder.CreateLines('building-influence-ring', { points: pts }, this.scene);
    line.color =
      tone === 'green'
        ? new Color3(0.32, 0.96, 0.52)
        : tone === 'red'
          ? new Color3(0.96, 0.32, 0.28)
          : new Color3(0.98, 0.84, 0.36);
    line.isPickable = false;
    this.influenceRing = line;
  }

  hideInfluenceRing(): void {
    if (this.influenceRing) {
      this.influenceRing.isVisible = false;
    }
  }

  private updateBuildHelpMarkers(
    tx: number,
    tz: number,
    kind: BuildingType,
    buildings: ReadonlyArray<BuildingData>,
  ): void {
    const key = `${kind}:${tx}:${tz}:${buildings.length}`;
    if (key === this.lastBuildHelpKey && this.buildHelpMesh) {
      this.buildHelpMesh.isVisible = true;
      return;
    }
    this.lastBuildHelpKey = key;

    const spots = scanNearbyBuildSpots(this.map, buildings, kind, tx, tz, 7, 1, 36);
    if (spots.length === 0) {
      if (this.buildHelpMesh) this.buildHelpMesh.isVisible = false;
      return;
    }

    if (!this.buildHelpMesh) {
      const disc = MeshBuilder.CreateDisc('build-help-spots', { radius: 0.34, tessellation: 10 }, this.scene);
      disc.isPickable = false;
      disc.alwaysSelectAsActiveMesh = true;
      const mat = new StandardMaterial('build-help-spots-mat', this.scene);
      mat.specularColor = Color3.Black();
      mat.disableLighting = true;
      mat.alpha = 0.52;
      mat.zOffset = -2;
      disc.material = mat;
      this.buildHelpMesh = disc;
      this.buildHelpMat = mat;
    }

    if (this.buildHelpMat) {
      const col = isMineBuilding(kind)
        ? new Color3(1.0, 0.72, 0.20)
        : isCoastalBuilding(kind)
          ? new Color3(0.24, 0.85, 0.98)
          : new Color3(0.32, 0.92, 0.48);
      this.buildHelpMat.diffuseColor = col;
      this.buildHelpMat.emissiveColor = col;
    }

    const buf = new Float32Array(spots.length * 16);
    const rotX = Matrix.RotationX(Math.PI / 2);
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const wy = this.map.getHeightAt(s.x, s.y) + 0.14;
      const m = rotX.multiply(Matrix.Translation(s.x, wy, s.y));
      m.copyToArray(buf, i * 16);
    }
    this.buildHelpMesh.thinInstanceSetBuffer('matrix', buf, 16, false);
    this.buildHelpMesh.isVisible = true;
  }

  updateGhost(
    tx: number,
    tz: number,
    valid: boolean,
    kind?: BuildingType,
    buildings?: ReadonlyArray<BuildingData>,
  ): void {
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

    if (kind !== undefined) {
      const radius = getBuildingInfluenceRadius(kind);
      if (radius > 0) {
        this.updateInfluenceRing(tx, tz, radius, valid ? 'green' : 'red');
      } else {
        this.hideInfluenceRing();
      }
      if (buildings) {
        this.updateBuildHelpMarkers(tx, tz, kind, buildings);
      }
    }
  }

  hideGhost(): void {
    if (this.ghostMesh) {
      this.ghostMesh.isVisible = false;
    }
    if (this.buildHelpMesh) {
      this.buildHelpMesh.isVisible = false;
    }
    this.hideInfluenceRing();
  }

  private wareFlowLines: LinesMesh[] = [];
  private lastWareFlowSig = '';

  /** Render glowing parabolic 3D Ware-Flow arcs connecting producers to consumers. */
  syncWareFlow(links: readonly WareFlowLink[]): void {
    const sig = links.map((l) => `${l.fromIndex}-${l.toIndex}-${l.resource}`).join('|');
    if (sig === this.lastWareFlowSig) return;
    this.hideWareFlow();
    this.lastWareFlowSig = sig;

    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      const pts: Vector3[] = [];
      const steps = 12;
      const dist = Math.hypot(l.toX - l.fromX, l.toY - l.fromY);
      const arcH = Math.min(3.5, Math.max(1.2, dist * 0.2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = l.fromX + (l.toX - l.fromX) * t;
        const pz = l.fromY + (l.toY - l.fromY) * t;
        const py = this.map.getHeightAt(px, pz) + 0.9 + Math.sin(t * Math.PI) * arcH;
        pts.push(new Vector3(px, py, pz));
      }
      const line = MeshBuilder.CreateLines(`ware-flow-${i}`, { points: pts }, this.scene);
      line.color = Color3.FromHexString(l.colorHex);
      line.isPickable = false;
      this.wareFlowLines.push(line);
    }
  }

  hideWareFlow(): void {
    for (const line of this.wareFlowLines) line.dispose();
    this.wareFlowLines = [];
    this.lastWareFlowSig = '';
  }

  dispose(): void {
    this.hideWareFlow();
    for (const entry of this.entries.values()) entry.node.dispose();
    this.entries.clear();
    this.shadowMat?.dispose();
    this.shadowMat = null;
    for (const mat of this.apronMats.values()) mat.dispose();
    this.apronMats.clear();
    this.apronTex?.dispose();
    this.apronTex = null;
    for (const mat of this.beaconMats.values()) mat.dispose();
    this.beaconMats.clear();
    this.windowLitMat?.dispose();
    this.windowLitMat = null;
    this.doorMat?.dispose();
    this.doorMat = null;
    this.ghostMesh?.dispose();
    this.ghostMat?.dispose();
    this.ghostMesh = null;
    this.ghostMat = null;
    this.buildHelpMesh?.dispose();
    this.buildHelpMat?.dispose();
    this.buildHelpMesh = null;
    this.buildHelpMat = null;
    this.influenceRing?.dispose();
    this.influenceRing = null;
  }
}
