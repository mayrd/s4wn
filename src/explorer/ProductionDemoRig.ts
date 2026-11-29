/**
 * S4WN v2 — Asset Explorer Live Production Cycle Diorama
 *
 * Stages an authentic Settlers-IV animated production loop on the Asset Explorer
 * turntable for any building:
 * - Warm glowing windows & hinged front door that opens/closes as the worker enters/exits
 * - Real articulated 3D faction worker (.glb) with walking/chopping/carrying limb animations
 * - Contextual sculpted 3D work target (pine_tree.glb, wheat_patch.glb, mountain_boulder.glb)
 * - Woodcutter actually fells the pine tree (tips over!) & a sapling regrows for the next cycle
 * - Real 3D resource (.glb) carried back & stacked onto the building's front output pile
 * - Indoor workshops run active 3D mechanisms + chimney smoke + worker carrying finished goods out
 */

import {
  Scene,
  SceneLoader,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  Vector3,
  AbstractMesh,
} from '@babylonjs/core';
import { BuildingType, ResourceType } from '../economy/types';
import {
  PlayableNation,
  REQUIRED_ASSETS,
  versionedAssetUrl,
} from '../app/AssetManifest';
import { resolveResourceGlbUrl } from '../rendering/GlbAssetCache';
import { collectBuildingSockets, BuildingSocketMap } from '../game/BuildingSockets';
import {
  BuildingAnimRig,
  attachBuildingAnimation,
  updateBuildingAnimation,
} from '../rendering/BuildingAnimations';

export type DemoMode = 'woodcutter' | 'forester' | 'farm' | 'stonecutter' | 'workshop' | 'patrol';

interface DemoProfile {
  mode: DemoMode;
  outputResource: ResourceType;
  propUrl: string | null;
  tool: 'axe' | 'pickaxe' | 'scythe' | 'sapling' | null;
  unitKind: 'settler' | 'swordsman';
  smokeColor?: Color3;
}

function getDemoProfile(kind: BuildingType): DemoProfile {
  switch (kind) {
    case BuildingType.Woodcutter:
      return {
        mode: 'woodcutter',
        outputResource: ResourceType.Wood,
        propUrl: REQUIRED_ASSETS.nature.pine_tree,
        tool: 'axe',
        unitKind: 'settler',
      };
    case BuildingType.Forester:
      return {
        mode: 'forester',
        outputResource: ResourceType.Wood,
        propUrl: REQUIRED_ASSETS.nature.pine_tree,
        tool: 'sapling',
        unitKind: 'settler',
      };
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.MushroomFarm:
      return {
        mode: 'farm',
        outputResource: ResourceType.Grain,
        propUrl: REQUIRED_ASSETS.nature.wheat_patch,
        tool: 'scythe',
        unitKind: 'settler',
      };
    case BuildingType.Stonecutter:
      return {
        mode: 'stonecutter',
        outputResource: ResourceType.Stone,
        propUrl: REQUIRED_ASSETS.nature.mountain_boulder,
        tool: 'pickaxe',
        unitKind: 'settler',
      };
    case BuildingType.Sawmill:
      return { mode: 'workshop', outputResource: ResourceType.Planks, propUrl: null, tool: null, unitKind: 'settler' };
    case BuildingType.Mill:
      return { mode: 'workshop', outputResource: ResourceType.Flour, propUrl: null, tool: null, unitKind: 'settler' };
    case BuildingType.Bakery:
      return { mode: 'workshop', outputResource: ResourceType.Bread, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.85, 0.82, 0.78) };
    case BuildingType.Apiary:
      return { mode: 'workshop', outputResource: ResourceType.Honey, propUrl: null, tool: null, unitKind: 'settler' };
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return { mode: 'workshop', outputResource: ResourceType.Mead, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.82, 0.80, 0.76) };
    case BuildingType.OilPress:
      return { mode: 'workshop', outputResource: ResourceType.Wine, propUrl: null, tool: null, unitKind: 'settler' };
    case BuildingType.Mine:
    case BuildingType.CoalMine:
      return { mode: 'workshop', outputResource: ResourceType.Coal, propUrl: null, tool: 'pickaxe', unitKind: 'settler' };
    case BuildingType.IronOreMine:
      return { mode: 'workshop', outputResource: ResourceType.IronOre, propUrl: null, tool: 'pickaxe', unitKind: 'settler' };
    case BuildingType.GoldMine:
      return { mode: 'workshop', outputResource: ResourceType.Gold, propUrl: null, tool: 'pickaxe', unitKind: 'settler' };
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
      return { mode: 'workshop', outputResource: ResourceType.IronIngots, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.45, 0.42, 0.40) };
    case BuildingType.GoldSmelter:
      return { mode: 'workshop', outputResource: ResourceType.Gold, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.50, 0.46, 0.40) };
    case BuildingType.Weaponsmith:
    case BuildingType.PowderMill:
      return { mode: 'workshop', outputResource: ResourceType.Weapons, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.42, 0.40, 0.38) };
    case BuildingType.Toolsmith:
      return { mode: 'workshop', outputResource: ResourceType.Tools, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.48, 0.46, 0.44) };
    case BuildingType.DarkTemple:
    case BuildingType.DarkGarden:
      return { mode: 'workshop', outputResource: ResourceType.Sulfur, propUrl: null, tool: null, unitKind: 'settler', smokeColor: new Color3(0.46, 0.30, 0.56) };
    case BuildingType.Castle:
    case BuildingType.GuardTower:
    case BuildingType.Barracks:
      return { mode: 'patrol', outputResource: ResourceType.Weapons, propUrl: null, tool: null, unitKind: 'swordsman' };
    default:
      return { mode: 'patrol', outputResource: ResourceType.Wood, propUrl: null, tool: null, unitKind: 'settler' };
  }
}

interface WorkerJoints {
  leg_l?: TransformNode;
  leg_r?: TransformNode;
  arm_l?: TransformNode;
  arm_r?: TransformNode;
  torso?: TransformNode;
}

interface ParticleChip {
  mesh: Mesh;
  vel: Vector3;
  life: number;
  maxLife: number;
}

async function loadGlbIntoParent(
  scene: Scene,
  url: string,
  parent: TransformNode,
  disposables: Array<{ dispose(): void }>,
  cancelledRef: { current: boolean },
): Promise<{ root: TransformNode; meshes: AbstractMesh[]; nodes: TransformNode[] } | null> {
  const slash = url.lastIndexOf('/');
  const rootUrl = url.slice(0, slash + 1);
  const filename = versionedAssetUrl(url.slice(slash + 1));
  try {
    const container = await SceneLoader.LoadAssetContainerAsync(rootUrl, filename, scene, undefined, '.glb');
    if (cancelledRef.current) {
      container.dispose();
      return null;
    }
    container.addAllToScene();
    const wrapper = new TransformNode(`demo-glb-${filename}`, scene);
    wrapper.parent = parent;
    for (const root of container.rootNodes) {
      root.parent = wrapper;
    }
    disposables.push(wrapper, ...container.meshes, ...container.transformNodes);
    return { root: wrapper, meshes: container.meshes, nodes: container.transformNodes };
  } catch {
    return null;
  }
}

export class ProductionDemoRig {
  private root: TransformNode;
  private buildingRig: BuildingAnimRig | null = null;
  private disposables: Array<{ dispose(): void }> = [];
  private profile: DemoProfile;
  private sockets: BuildingSocketMap;

  // Building door & warm window light
  private doorPivot: TransformNode | null = null;
  private windowGlowMat: StandardMaterial | null = null;

  // Articulated worker + held tool + carried resource
  private workerRoot: TransformNode;
  private workerJoints: WorkerJoints = {};
  private workerVisible = false;
  private toolNode: TransformNode | null = null;
  private carriedResNode: TransformNode;
  private carriedResLoaded = false;

  // Field prop (pine tree / wheat patch / granite crag) + sapling
  private fieldPropPivot: TransformNode;
  private saplingNode: TransformNode | null = null;

  // Front output stockpile slots (up to 4 stacked 3D resource GLBs)
  private stockpileNodes: TransformNode[] = [];
  private stockpileCount = 0;

  // Transient wood chips / stone sparks / chimney smoke puffs
  private chips: ParticleChip[] = [];
  private chipMat: StandardMaterial;
  private smokeMat: StandardMaterial;
  private chipCooldown = 0;
  private smokeCooldown = 0;

  // Coordinates in diorama space (building sits at (-0.65, 0, -0.25))
  private readonly doorPos: Vector3;
  private readonly outsideDoorPos: Vector3;
  private readonly targetPos = new Vector3(1.85, 0, 0.72);
  private readonly stockpilePos = new Vector3(-1.62, 0, 0.88);

  private cycleTime = 0;
  private lastCycleIndex = -1;
  private currentPhaseText = 'Inside Hut (Window Lit)';
  private cancelled = { current: false };
  private disposed = false;

  constructor(
    private scene: Scene,
    kind: BuildingType,
    nation: PlayableNation,
    buildingRoot: TransformNode,
    buildingNodes: Array<{ name: string; position?: { x: number; y: number; z: number } }>,
  ) {
    this.profile = getDemoProfile(kind);
    this.sockets = collectBuildingSockets(
      buildingNodes.map((n) => ({
        name: n.name,
        pos: n.position ? { x: n.position.x, y: n.position.y, z: n.position.z } : { x: 0, y: 0, z: 0 },
      })),
    );
    this.root = new TransformNode('explorer-prod-demo-root', scene);
    this.disposables.push(this.root);

    // Attach building mechanism rig (mill sails, sawblade, furnace, bees, banners)
    this.buildingRig = attachBuildingAnimation(kind, 1, buildingRoot, 'exp-demo', scene, this.sockets);

    // Compute door world anchor relative to buildingRoot (building offset is handled by caller)
    const bp = buildingRoot.position;
    const ds = this.sockets.door;
    const dx = ds ? ds.x : 0;
    const dz = ds ? ds.z : 0.92;
    this.doorPos = new Vector3(bp.x + dx, 0, bp.z + dz);
    this.outsideDoorPos = new Vector3(bp.x + dx, 0, bp.z + dz + 0.55);

    // Build warm window glow & hinged wooden front door on the building
    this.buildDoorAndWindow(buildingRoot);

    // Particle materials
    this.chipMat = new StandardMaterial('demo-chip-mat', scene);
    this.chipMat.diffuseColor =
      this.profile.mode === 'stonecutter'
        ? new Color3(0.75, 0.78, 0.82)
        : this.profile.mode === 'farm'
          ? new Color3(0.95, 0.80, 0.25)
          : new Color3(0.84, 0.64, 0.34);
    this.chipMat.emissiveColor = this.chipMat.diffuseColor.scale(0.35);
    this.chipMat.specularColor = Color3.Black();

    this.smokeMat = new StandardMaterial('demo-smoke-mat', scene);
    this.smokeMat.diffuseColor = this.profile.smokeColor ?? new Color3(0.82, 0.82, 0.82);
    this.smokeMat.emissiveColor = this.smokeMat.diffuseColor.scale(0.25);
    this.smokeMat.alpha = 0.62;
    this.smokeMat.specularColor = Color3.Black();
    this.disposables.push(this.chipMat, this.smokeMat);

    // Worker & carried resource containers
    this.workerRoot = new TransformNode('demo-worker-root', scene);
    this.workerRoot.parent = this.root;
    this.workerRoot.setEnabled(false);

    this.carriedResNode = new TransformNode('demo-carried-res', scene);
    this.carriedResNode.parent = this.workerRoot;
    this.carriedResNode.position.set(0, 0.58, 0.34);
    this.carriedResNode.scaling.set(0.55, 0.55, 0.55);
    this.carriedResNode.setEnabled(false);

    // Field prop pivot (so pine tree tips cleanly from base!)
    this.fieldPropPivot = new TransformNode('demo-field-prop-pivot', scene);
    this.fieldPropPivot.parent = this.root;
    this.fieldPropPivot.position.copyFrom(this.targetPos);

    this.disposables.push(this.workerRoot, this.carriedResNode, this.fieldPropPivot);

    // Build small green sapling for woodcutter/forester regrowth
    if (this.profile.mode === 'woodcutter' || this.profile.mode === 'forester') {
      this.buildSapling();
    }

    // Asynchronously load real articulated worker GLB, field prop GLB, and 3D output resource GLB
    void this.loadAsyncProps(nation);
  }

  private buildDoorAndWindow(buildingRoot: TransformNode): void {
    const ds = this.sockets.door;

    // Warm golden lit window panes (all authored window sockets or 1 default front window)
    this.windowGlowMat = new StandardMaterial('demo-win-glow', this.scene);
    this.windowGlowMat.diffuseColor = new Color3(1.0, 0.82, 0.36);
    this.windowGlowMat.emissiveColor = new Color3(1.0, 0.76, 0.28);
    this.windowGlowMat.disableLighting = true;
    this.disposables.push(this.windowGlowMat);

    const winSockets = this.sockets.windows.length > 0
      ? this.sockets.windows
      : [{ pos: { x: 0.45, y: 0.92, z: 0.94 }, facing: 'front' as const, rotationY: 0 }];
    for (let i = 0; i < winSockets.length; i++) {
      const ws = winSockets[i];
      const winMesh = MeshBuilder.CreateBox(`demo-window-${i}`, { width: 0.34, height: 0.32, depth: 0.08 }, this.scene);
      winMesh.parent = buildingRoot;
      winMesh.position.set(ws.pos.x, ws.pos.y, ws.pos.z);
      winMesh.rotation.y = ws.rotationY;
      winMesh.material = this.windowGlowMat;
      this.disposables.push(winMesh);
    }

    // Hinged wooden front door
    const doorMat = new StandardMaterial('demo-door-mat', this.scene);
    doorMat.diffuseColor = new Color3(0.42, 0.25, 0.13);
    doorMat.specularColor = Color3.Black();

    this.doorPivot = new TransformNode('demo-door-pivot', this.scene);
    this.doorPivot.parent = buildingRoot;
    const doorW = 0.38;
    const doorH = 0.68;
    this.doorPivot.position.set((ds ? ds.x : 0) - doorW * 0.5, 0, ds ? ds.z + 0.03 : 0.94);

    const leaf = MeshBuilder.CreateBox('demo-door-leaf', { width: doorW, height: doorH, depth: 0.06 }, this.scene);
    leaf.parent = this.doorPivot;
    leaf.position.set(doorW * 0.5, doorH * 0.5, 0);
    leaf.material = doorMat;
    this.disposables.push(doorMat, this.doorPivot, leaf);
  }

  private buildSapling(): void {
    const sap = new TransformNode('demo-sapling', this.scene);
    sap.parent = this.root;
    sap.position.copyFrom(this.targetPos);

    const trunkMat = new StandardMaterial('demo-sap-trunk-mat', this.scene);
    trunkMat.diffuseColor = new Color3(0.42, 0.27, 0.14);
    const leafMat = new StandardMaterial('demo-sap-leaf-mat', this.scene);
    leafMat.diffuseColor = new Color3(0.24, 0.62, 0.22);

    const t = MeshBuilder.CreateCylinder('demo-sap-t', { diameterTop: 0.04, diameterBottom: 0.07, height: 0.30, tessellation: 6 }, this.scene);
    t.parent = sap;
    t.position.y = 0.15;
    t.material = trunkMat;

    const c = MeshBuilder.CreateCylinder('demo-sap-c', { diameterTop: 0, diameterBottom: 0.34, height: 0.48, tessellation: 6 }, this.scene);
    c.parent = sap;
    c.position.y = 0.46;
    c.material = leafMat;

    sap.setEnabled(false);
    this.saplingNode = sap;
    this.disposables.push(sap, trunkMat, leafMat, t, c);
  }

  private buildHandTool(parent: TransformNode): void {
    const tool = this.profile.tool;
    if (!tool) return;
    const root = new TransformNode('demo-hand-tool', this.scene);
    root.parent = parent;
    root.position.set(0.06, -0.22, 0.16);
    root.rotation.set(0.35, 0, 0);

    const woodMat = new StandardMaterial('demo-tool-wood', this.scene);
    woodMat.diffuseColor = new Color3(0.48, 0.30, 0.15);
    const steelMat = new StandardMaterial('demo-tool-steel', this.scene);
    steelMat.diffuseColor = new Color3(0.76, 0.80, 0.86);
    this.disposables.push(root, woodMat, steelMat);

    if (tool === 'sapling') {
      const greenMat = new StandardMaterial('demo-tool-green', this.scene);
      greenMat.diffuseColor = new Color3(0.24, 0.65, 0.22);
      const cone = MeshBuilder.CreateCylinder('demo-held-sap', { diameterTop: 0, diameterBottom: 0.22, height: 0.38, tessellation: 6 }, this.scene);
      cone.parent = root;
      cone.position.y = 0.18;
      cone.material = greenMat;
      this.disposables.push(greenMat, cone);
    } else {
      const handle = MeshBuilder.CreateCylinder('demo-tool-handle', { diameter: 0.045, height: 0.56, tessellation: 6 }, this.scene);
      handle.parent = root;
      handle.position.y = 0.18;
      handle.material = woodMat;
      this.disposables.push(handle);

      if (tool === 'axe') {
        const blade = MeshBuilder.CreateBox('demo-axe-blade', { width: 0.04, height: 0.18, depth: 0.22 }, this.scene);
        blade.parent = root;
        blade.position.set(0, 0.40, 0.09);
        blade.material = steelMat;
        this.disposables.push(blade);
      } else if (tool === 'pickaxe') {
        const head = MeshBuilder.CreateBox('demo-pick-head', { width: 0.05, height: 0.06, depth: 0.38 }, this.scene);
        head.parent = root;
        head.position.set(0, 0.44, 0);
        head.material = steelMat;
        this.disposables.push(head);
      } else if (tool === 'scythe') {
        const blade = MeshBuilder.CreateBox('demo-scythe-blade', { width: 0.34, height: 0.05, depth: 0.08 }, this.scene);
        blade.parent = root;
        blade.position.set(0.14, 0.42, 0.06);
        blade.rotation.y = 0.3;
        blade.material = steelMat;
        this.disposables.push(blade);
      }
    }

    this.toolNode = root;
  }

  private async loadAsyncProps(nation: PlayableNation): Promise<void> {
    const unitUrl = REQUIRED_ASSETS.models[nation].units[this.profile.unitKind];
    const resUrl = resolveResourceGlbUrl(this.profile.outputResource);

    // 1. Load articulated worker unit GLB
    const workerRes = await loadGlbIntoParent(this.scene, unitUrl, this.workerRoot, this.disposables, this.cancelled);
    if (workerRes && !this.disposed) {
      workerRes.root.scaling.set(0.86, 0.86, 0.86);
      const joints: WorkerJoints = {};
      for (const n of [...workerRes.nodes, ...workerRes.meshes]) {
        const lower = n.name.toLowerCase();
        if (lower.includes('leg_l')) joints.leg_l = n;
        else if (lower.includes('leg_r')) joints.leg_r = n;
        else if (lower.includes('arm_l')) joints.arm_l = n;
        else if (lower.includes('arm_r')) joints.arm_r = n;
        else if (lower.includes('torso')) joints.torso = n;
      }
      this.workerJoints = joints;
      if (joints.arm_r) {
        this.buildHandTool(joints.arm_r);
      }
    }

    // 2. Load contextual sculpted 3D field prop (pine tree / wheat patch / granite crags)
    if (this.profile.propUrl) {
      const propRes = await loadGlbIntoParent(this.scene, this.profile.propUrl, this.fieldPropPivot, this.disposables, this.cancelled);
      if (propRes && !this.disposed) {
        const sc = this.profile.mode === 'farm' ? 1.25 : this.profile.mode === 'stonecutter' ? 1.1 : 1.05;
        propRes.root.scaling.set(sc, sc, sc);
      }
    }

    // 3. Load real 3D resource GLB carried in worker's hands + 4 stockpile slots at hut front
    if (this.profile.mode !== 'patrol' && this.profile.mode !== 'forester') {
      const carried = await loadGlbIntoParent(this.scene, resUrl, this.carriedResNode, this.disposables, this.cancelled);
      if (carried && !this.disposed) {
        this.carriedResLoaded = true;
      }

      const offsets = [
        new Vector3(-0.22, 0, -0.18),
        new Vector3(0.22, 0, -0.18),
        new Vector3(-0.22, 0, 0.22),
        new Vector3(0.22, 0, 0.22),
      ];
      for (let i = 0; i < offsets.length; i++) {
        const slot = new TransformNode(`demo-pile-slot-${i}`, this.scene);
        slot.parent = this.root;
        slot.position.copyFrom(this.stockpilePos).addInPlace(offsets[i]);
        slot.scaling.set(0.62, 0.62, 0.62);
        slot.setEnabled(false);
        this.disposables.push(slot);
        await loadGlbIntoParent(this.scene, resUrl, slot, this.disposables, this.cancelled);
        if (this.disposed) return;
        this.stockpileNodes.push(slot);
      }
    }
  }

  private setWorkerVisibility(visible: boolean): void {
    if (this.workerVisible === visible) return;
    this.workerVisible = visible;
    this.workerRoot.setEnabled(visible);
  }

  private animateWorkerWalk(t: number, carrying: boolean): void {
    const j = this.workerJoints;
    const swing = Math.sin(t * 9.5) * 0.62;
    if (j.leg_l) j.leg_l.rotation.x = swing;
    if (j.leg_r) j.leg_r.rotation.x = -swing;
    if (carrying) {
      if (j.arm_l) j.arm_l.rotation.x = -0.95;
      if (j.arm_r) j.arm_r.rotation.x = -0.95;
    } else {
      if (j.arm_l) j.arm_l.rotation.x = -swing * 0.8;
      if (j.arm_r) j.arm_r.rotation.x = swing * 0.8;
    }
    if (j.torso) j.torso.position.y = Math.abs(Math.sin(t * 9.5)) * 0.04;
  }

  private animateWorkerWork(t: number): void {
    const j = this.workerJoints;
    const chop = -0.55 + Math.sin(t * 7.8) * 1.15;
    if (j.leg_l) j.leg_l.rotation.x = 0.14;
    if (j.leg_r) j.leg_r.rotation.x = -0.14;
    if (j.arm_r) j.arm_r.rotation.x = chop;
    if (j.arm_l) j.arm_l.rotation.x = -0.35 + Math.sin(t * 7.8) * 0.35;
    if (j.torso) j.torso.position.y = 0;
  }

  private spawnChipBurst(origin: Vector3): void {
    for (let i = 0; i < 4; i++) {
      const m = MeshBuilder.CreateBox('demo-chip', { size: 0.075 }, this.scene);
      m.position.copyFrom(origin);
      m.material = this.chipMat;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.1 + Math.random() * 1.4;
      this.chips.push({
        mesh: m,
        vel: new Vector3(Math.cos(ang) * spd, 1.4 + Math.random() * 1.3, Math.sin(ang) * spd),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.25,
      });
    }
  }

  private spawnSmokePuff(): void {
    const cs = this.sockets.chimney;
    const ox = (cs ? cs.x : 0.25) - 0.65;
    const oy = cs ? cs.y : 2.15;
    const oz = (cs ? cs.z : -0.15) - 0.25;
    const m = MeshBuilder.CreateSphere('demo-smoke', { diameter: 0.24, segments: 5 }, this.scene);
    m.position.set(ox, oy, oz);
    m.material = this.smokeMat;
    this.chips.push({
      mesh: m,
      vel: new Vector3((Math.random() - 0.5) * 0.22, 0.85, (Math.random() - 0.5) * 0.22),
      life: 0,
      maxLife: 1.65,
    });
  }

  private updateParticles(dt: number): void {
    for (let i = this.chips.length - 1; i >= 0; i--) {
      const p = this.chips[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.mesh.dispose();
        this.chips.splice(i, 1);
        continue;
      }
      const isSmoke = p.mesh.name === 'demo-smoke';
      if (!isSmoke) {
        p.vel.y -= 5.8 * dt;
      } else {
        const s = 1.0 + p.life * 1.4;
        p.mesh.scaling.set(s, s, s);
      }
      p.mesh.position.addInPlace(p.vel.scale(dt));
    }
  }

  private setWindowLit(lit: boolean): void {
    if (!this.windowGlowMat) return;
    if (lit) {
      this.windowGlowMat.diffuseColor.set(1.0, 0.84, 0.38);
      this.windowGlowMat.emissiveColor.set(1.0, 0.76, 0.28);
    } else {
      this.windowGlowMat.diffuseColor.set(0.18, 0.20, 0.24);
      this.windowGlowMat.emissiveColor.set(0.03, 0.03, 0.04);
    }
  }

  private setDoorAngle(openFrac: number): void {
    if (!this.doorPivot) return;
    this.doorPivot.rotation.y = -1.45 * Math.max(0, Math.min(1, openFrac));
  }

  private faceTowards(from: Vector3, to: Vector3): void {
    this.workerRoot.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
  }

  private bumpStockpile(): void {
    if (this.stockpileNodes.length === 0) return;
    this.stockpileCount = (this.stockpileCount % this.stockpileNodes.length) + 1;
    for (let i = 0; i < this.stockpileNodes.length; i++) {
      this.stockpileNodes[i].setEnabled(i < this.stockpileCount);
    }
  }

  getPhaseText(): string {
    return this.currentPhaseText;
  }

  update(dt: number, totalElapsed: number): void {
    if (this.disposed) return;
    this.cycleTime += dt;
    this.updateParticles(dt);

    // Always drive building 3D mechanisms (mill sails, sawblade, furnace, bees, banners)
    if (this.buildingRig) {
      updateBuildingAnimation(this.buildingRig, dt, totalElapsed, true, true, 0);
    }

    if (this.profile.mode === 'woodcutter' || this.profile.mode === 'farm' || this.profile.mode === 'stonecutter') {
      this.updateFieldCycle(dt);
    } else if (this.profile.mode === 'forester') {
      this.updateForesterCycle(dt);
    } else if (this.profile.mode === 'workshop') {
      this.updateWorkshopCycle(dt);
    } else {
      this.updatePatrolCycle();
    }
  }

  private updateFieldCycle(dt: number): void {
    const DURATION = 11.4;
    const cycleIdx = Math.floor(this.cycleTime / DURATION);
    const t = this.cycleTime % DURATION;
    const workPos = this.targetPos.add(new Vector3(-0.62, 0, 0.12));

    const isWood = this.profile.mode === 'woodcutter';
    const isFarm = this.profile.mode === 'farm';
    const targetNoun = isWood ? 'Pine Tree' : isFarm ? 'Wheat Field' : 'Granite Rock';
    const verb = isWood ? 'Chopping' : isFarm ? 'Harvesting' : 'Mining';
    const itemNoun = isWood ? 'Wood' : isFarm ? 'Grain' : 'Stone';

    if (t < 1.4) {
      // 1. Inside hut with warm lit window
      this.currentPhaseText = 'Inside Hut (Window Lit)';
      this.setWindowLit(true);
      this.setDoorAngle(0);
      this.setWorkerVisibility(false);
      this.fieldPropPivot.rotation.z = 0;
      this.fieldPropPivot.scaling.set(1, 1, 1);
      if (this.saplingNode) this.saplingNode.setEnabled(false);
    } else if (t < 2.2) {
      // 2. Door opens & worker exits holding tool
      const p = (t - 1.4) / 0.8;
      this.currentPhaseText = 'Exiting Door';
      this.setWindowLit(false);
      this.setDoorAngle(Math.sin(p * Math.PI));
      this.setWorkerVisibility(true);
      this.carriedResNode.setEnabled(false);
      if (this.toolNode) this.toolNode.setEnabled(true);
      Vector3.LerpToRef(this.doorPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(this.doorPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else if (t < 4.0) {
      // 3. Walking across clearing to tree/crop/rock
      const p = (t - 2.2) / 1.8;
      this.currentPhaseText = `Walking to ${targetNoun}`;
      this.setWindowLit(false);
      this.setDoorAngle(0);
      this.setWorkerVisibility(true);
      this.carriedResNode.setEnabled(false);
      if (this.toolNode) this.toolNode.setEnabled(true);
      Vector3.LerpToRef(this.outsideDoorPos, workPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, workPos);
      this.animateWorkerWalk(t, false);
    } else if (t < 6.5) {
      // 4. Chopping / Harvesting / Mining with flying chips!
      this.currentPhaseText = `${verb} ${targetNoun}`;
      this.setWorkerVisibility(true);
      this.workerRoot.position.copyFrom(workPos);
      this.faceTowards(workPos, this.targetPos);
      this.animateWorkerWork(t);
      // Slight shake on tree/crop/rock on every strike
      this.fieldPropPivot.rotation.z = Math.sin(t * 22) * 0.035;
      this.chipCooldown -= dt;
      if (this.chipCooldown <= 0) {
        this.chipCooldown = 0.36;
        this.spawnChipBurst(this.targetPos.add(new Vector3(-0.1, 0.55, 0)));
      }
    } else if (t < 7.7) {
      // 5. Tree falls down (woodcutter) / crop shrinks (farm) + worker picks up 3D resource!
      const p = (t - 6.5) / 1.2;
      this.currentPhaseText = isWood ? 'Tree Falling! Picking up Wood' : `Gathering ${itemNoun}`;
      if (isWood) {
        this.fieldPropPivot.rotation.z = -(p * p) * (Math.PI * 0.48);
        if (this.saplingNode && p > 0.65) {
          this.saplingNode.setEnabled(true);
          const s = 0.25 + (p - 0.65) * 1.4;
          this.saplingNode.scaling.set(s, s, s);
        }
      } else if (isFarm) {
        const s = Math.max(0.28, 1.0 - p * 0.7);
        this.fieldPropPivot.scaling.set(1, s, 1);
      }
      if (this.toolNode) this.toolNode.setEnabled(false);
      this.carriedResNode.setEnabled(this.carriedResLoaded);
      this.animateWorkerWalk(t * 0.3, true);
    } else if (t < 9.6) {
      // 6. Carrying 3D resource back to hut stockpile (new tree/wheat regrows behind worker!)
      const p = (t - 7.7) / 1.9;
      this.currentPhaseText = `Carrying ${itemNoun} to Hut`;
      this.setWorkerVisibility(true);
      if (this.toolNode) this.toolNode.setEnabled(false);
      this.carriedResNode.setEnabled(this.carriedResLoaded);
      Vector3.LerpToRef(workPos, this.stockpilePos.add(new Vector3(0.45, 0, 0.15)), p, this.workerRoot.position);
      this.faceTowards(workPos, this.stockpilePos);
      this.animateWorkerWalk(t, true);
      if (isWood) {
        // Hide fallen log mid-way & grow fresh pine smoothly for next cycle
        if (p < 0.45) {
          this.fieldPropPivot.rotation.z = -Math.PI * 0.48;
          this.fieldPropPivot.scaling.set(1 - p, 1 - p, 1 - p);
        } else {
          this.fieldPropPivot.rotation.z = 0;
          const g = (p - 0.45) / 0.55;
          this.fieldPropPivot.scaling.set(g, g, g);
          if (this.saplingNode) this.saplingNode.setEnabled(false);
        }
      } else if (isFarm) {
        const g = 0.3 + p * 0.7;
        this.fieldPropPivot.scaling.set(1, g, 1);
      }
    } else if (t < 10.4) {
      // 7. Depositing resource onto front output pile
      const p = (t - 9.6) / 0.8;
      this.currentPhaseText = `Depositing ${itemNoun}`;
      if (this.lastCycleIndex !== cycleIdx) {
        this.lastCycleIndex = cycleIdx;
        this.bumpStockpile();
      }
      this.carriedResNode.setEnabled(false);
      const dropPos = this.stockpilePos.add(new Vector3(0.45, 0, 0.15));
      Vector3.LerpToRef(dropPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(dropPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else {
      // 8. Door opens & worker enters hut
      const p = (t - 10.4) / 1.0;
      this.currentPhaseText = 'Entering Hut';
      this.setDoorAngle(Math.sin(p * Math.PI));
      Vector3.LerpToRef(this.outsideDoorPos, this.doorPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, this.doorPos);
      this.animateWorkerWalk(t, false);
      if (p > 0.82) {
        this.setWorkerVisibility(false);
        this.setWindowLit(true);
      }
    }
  }

  private updateForesterCycle(_dt: number): void {
    const DURATION = 9.0;
    const t = this.cycleTime % DURATION;
    const plantPos = this.targetPos.add(new Vector3(-0.55, 0, 0.15));

    if (t < 1.3) {
      this.currentPhaseText = 'Inside Hut (Preparing Sapling)';
      this.setWindowLit(true);
      this.setDoorAngle(0);
      this.setWorkerVisibility(false);
      this.fieldPropPivot.scaling.set(0.01, 0.01, 0.01);
      if (this.saplingNode) this.saplingNode.setEnabled(false);
    } else if (t < 2.1) {
      const p = (t - 1.3) / 0.8;
      this.currentPhaseText = 'Exiting with Sapling';
      this.setWindowLit(false);
      this.setDoorAngle(Math.sin(p * Math.PI));
      this.setWorkerVisibility(true);
      if (this.toolNode) this.toolNode.setEnabled(true);
      Vector3.LerpToRef(this.doorPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(this.doorPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else if (t < 3.8) {
      const p = (t - 2.1) / 1.7;
      this.currentPhaseText = 'Walking to Clearing';
      this.setDoorAngle(0);
      Vector3.LerpToRef(this.outsideDoorPos, plantPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, plantPos);
      this.animateWorkerWalk(t, false);
    } else if (t < 5.5) {
      const p = (t - 3.8) / 1.7;
      this.currentPhaseText = 'Planting Young Pine Tree';
      this.workerRoot.position.copyFrom(plantPos);
      this.faceTowards(plantPos, this.targetPos);
      this.animateWorkerWork(t);
      if (this.toolNode) this.toolNode.setEnabled(p < 0.45);
      if (this.saplingNode) {
        this.saplingNode.setEnabled(p >= 0.4);
        const s = 0.35 + p * 0.85;
        this.saplingNode.scaling.set(s, s, s);
      }
    } else if (t < 7.8) {
      const p = (t - 5.5) / 2.3;
      this.currentPhaseText = 'Returning to Hut (Tree Growing!)';
      if (this.saplingNode) this.saplingNode.setEnabled(p < 0.35);
      const grow = Math.min(1, p * 1.1);
      this.fieldPropPivot.scaling.set(grow, grow, grow);
      Vector3.LerpToRef(plantPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(plantPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else {
      const p = (t - 7.8) / 1.2;
      this.currentPhaseText = 'Entering Hut';
      this.setDoorAngle(Math.sin(p * Math.PI));
      Vector3.LerpToRef(this.outsideDoorPos, this.doorPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, this.doorPos);
      this.animateWorkerWalk(t, false);
      if (p > 0.82) {
        this.setWorkerVisibility(false);
        this.setWindowLit(true);
      }
    }
  }

  private updateWorkshopCycle(dt: number): void {
    const DURATION = 8.4;
    const cycleIdx = Math.floor(this.cycleTime / DURATION);
    const t = this.cycleTime % DURATION;
    const dropPos = this.stockpilePos.add(new Vector3(0.42, 0, 0.14));

    // Chimney smoke puffs while crafting inside
    if (this.profile.smokeColor && t < 3.4) {
      this.smokeCooldown -= dt;
      if (this.smokeCooldown <= 0) {
        this.smokeCooldown = 0.55;
        this.spawnSmokePuff();
      }
    }

    if (t < 3.2) {
      this.currentPhaseText = 'Crafting Inside (Window Lit & Active)';
      this.setWindowLit(true);
      this.setDoorAngle(0);
      this.setWorkerVisibility(false);
    } else if (t < 4.2) {
      const p = (t - 3.2) / 1.0;
      this.currentPhaseText = 'Carrying Finished Goods Out';
      this.setWindowLit(true);
      this.setDoorAngle(Math.sin(p * Math.PI));
      this.setWorkerVisibility(true);
      this.carriedResNode.setEnabled(this.carriedResLoaded);
      Vector3.LerpToRef(this.doorPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(this.doorPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, true);
    } else if (t < 5.7) {
      const p = (t - 4.2) / 1.5;
      this.currentPhaseText = 'Delivering to Output Pile';
      this.setDoorAngle(0);
      this.carriedResNode.setEnabled(this.carriedResLoaded);
      Vector3.LerpToRef(this.outsideDoorPos, dropPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, dropPos);
      this.animateWorkerWalk(t, true);
    } else if (t < 7.2) {
      const p = (t - 5.7) / 1.5;
      this.currentPhaseText = 'Returning to Workshop';
      if (this.lastCycleIndex !== cycleIdx) {
        this.lastCycleIndex = cycleIdx;
        this.bumpStockpile();
      }
      this.carriedResNode.setEnabled(false);
      Vector3.LerpToRef(dropPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(dropPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else {
      const p = (t - 7.2) / 1.2;
      this.currentPhaseText = 'Entering Workshop';
      this.setDoorAngle(Math.sin(p * Math.PI));
      Vector3.LerpToRef(this.outsideDoorPos, this.doorPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, this.doorPos);
      this.animateWorkerWalk(t, false);
      if (p > 0.82) this.setWorkerVisibility(false);
    }
  }

  private updatePatrolCycle(): void {
    const DURATION = 9.2;
    const t = this.cycleTime % DURATION;
    const wp1 = new Vector3(1.15, 0, 1.45);
    const wp2 = new Vector3(-1.35, 0, 1.45);

    this.setWindowLit(true);
    if (t < 1.4) {
      this.currentPhaseText = 'Garrisoned Inside (Window Lit)';
      this.setDoorAngle(0);
      this.setWorkerVisibility(false);
    } else if (t < 2.2) {
      const p = (t - 1.4) / 0.8;
      this.currentPhaseText = 'Stepping Out';
      this.setDoorAngle(Math.sin(p * Math.PI));
      this.setWorkerVisibility(true);
      Vector3.LerpToRef(this.doorPos, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(this.doorPos, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else if (t < 4.4) {
      const p = (t - 2.2) / 2.2;
      this.currentPhaseText = 'Patrolling Courtyard';
      this.setDoorAngle(0);
      Vector3.LerpToRef(this.outsideDoorPos, wp1, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, wp1);
      this.animateWorkerWalk(t, false);
    } else if (t < 6.6) {
      const p = (t - 4.4) / 2.2;
      this.currentPhaseText = 'Patrolling Courtyard';
      Vector3.LerpToRef(wp1, wp2, p, this.workerRoot.position);
      this.faceTowards(wp1, wp2);
      this.animateWorkerWalk(t, false);
    } else if (t < 8.0) {
      const p = (t - 6.6) / 1.4;
      this.currentPhaseText = 'Returning to Gate';
      Vector3.LerpToRef(wp2, this.outsideDoorPos, p, this.workerRoot.position);
      this.faceTowards(wp2, this.outsideDoorPos);
      this.animateWorkerWalk(t, false);
    } else {
      const p = (t - 8.0) / 1.2;
      this.currentPhaseText = 'Entering Gate';
      this.setDoorAngle(Math.sin(p * Math.PI));
      Vector3.LerpToRef(this.outsideDoorPos, this.doorPos, p, this.workerRoot.position);
      this.faceTowards(this.outsideDoorPos, this.doorPos);
      this.animateWorkerWalk(t, false);
      if (p > 0.82) this.setWorkerVisibility(false);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancelled.current = true;
    for (const c of this.chips) c.mesh.dispose();
    this.chips = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.stockpileNodes = [];
    this.buildingRig = null;
  }
}
