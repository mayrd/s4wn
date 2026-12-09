/**
 * S4WN v2 — Playful Articulated Unit Renderer
 *
 * Renders stylized 3D medieval units snapped to Map.getHeightAt(), driving
 * real hierarchical joint pivots (J_Pelvis, J_Torso, J_Head, J_ShoulderL/R,
 * J_HipL/R) for playful walking gaits, raised-arm crate carrying, bend-down
 * pickup/putdown animations, enthusiastic working swings, and combat slashes.
 */

import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  AnimationGroup,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Unit } from '../game/Unit';
import { UnitKind, UnitState } from '../game/types';
import { computeSiegeMotion } from '../game/UnitVisualMath';
import { buildProceduralUnit } from './AssetRegistry';
import { GlbAssetCache, resolveUnitGlbUrl, resolveResourceGlbUrl } from './GlbAssetCache';
import { PlayableNation, getOpposingNation } from '../app/AssetManifest';
import { getResourceColor } from './ResourceRenderer';
import { ResourceType } from '../economy/types';

type AnimClip = 'idle' | 'walk' | 'work' | 'attack' | 'death';

interface UnitJoints {
  pelvis?: TransformNode;
  torso?: TransformNode;
  head?: TransformNode;
  armL?: TransformNode;
  armR?: TransformNode;
  hipL?: TransformNode;
  hipR?: TransformNode;
  wheelL?: TransformNode;
  wheelR?: TransformNode;
  siegeArm?: TransformNode;
  pelvisBaseY: number;
}

interface RenderedUnit {
  root: TransformNode;
  body: TransformNode;
  joints: UnitJoints;
  animMap: Partial<Record<AnimClip, AnimationGroup>>;
  activeClip: AnimClip | null;
  ring: Mesh;
  hpBg: Mesh;
  hpFill: Mesh;
  hpFillMat: StandardMaterial;
  rankBadge: Mesh;
  carryAnchor: TransformNode;
  carryBox: Mesh;
  carryMat: StandardMaterial;
  carryGlb: TransformNode | null;
  carryType: ResourceType | null;
  toolAnchor: TransformNode;
  toolNode: TransformNode | null;
  activeTool: Unit['workTool'];
  wasCarrying: boolean;
  pickupAnimEndSec: number;
  facingYaw: number;
}

function setNodeEuler(node: TransformNode | undefined, rx: number, ry: number, rz: number): void {
  if (!node) return;
  if (node.rotationQuaternion) {
    node.rotationQuaternion = null;
  }
  node.rotation.set(rx, ry, rz);
}

function findJoint(root: TransformNode, suffix: string): TransformNode | undefined {
  const lower = suffix.toLowerCase();
  for (const tn of root.getChildTransformNodes(false)) {
    if (tn.name.toLowerCase().endsWith(lower)) return tn;
  }
  for (const m of root.getChildMeshes(false)) {
    if (m.name.toLowerCase().endsWith(lower)) return m;
  }
  return undefined;
}

export class UnitRenderer {
  private entries = new Map<number, RenderedUnit>();
  private ringMat: StandardMaterial;
  private hpBgMat: StandardMaterial;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private glbCache?: GlbAssetCache,
    private playerNation: PlayableNation = 'romans',
  ) {
    this.ringMat = new StandardMaterial('unit-sel-ring-mat', scene);
    this.ringMat.diffuseColor = new Color3(0.2, 0.95, 0.35);
    this.ringMat.emissiveColor = new Color3(0.15, 0.75, 0.25);
    this.ringMat.disableLighting = true;

    this.hpBgMat = new StandardMaterial('unit-hp-bg-mat', scene);
    this.hpBgMat.diffuseColor = new Color3(0.12, 0.12, 0.12);
    this.hpBgMat.disableLighting = true;
  }

  private nationForOwner(ownerId: number): PlayableNation {
    return ownerId === 2 ? getOpposingNation(this.playerNation) : this.playerNation;
  }

  rebuildAll(): void {
    for (const entry of this.entries.values()) {
      for (const ag of Object.values(entry.animMap)) ag?.dispose();
      entry.root.dispose();
    }
    this.entries.clear();
  }

  private playClip(entry: RenderedUnit, clip: AnimClip): boolean {
    const group = entry.animMap[clip];
    if (!group) return false;
    if (entry.activeClip !== clip) {
      if (entry.activeClip) entry.animMap[entry.activeClip]?.stop();
      group.start(clip !== 'death', 1.0);
      entry.activeClip = clip;
    }
    return true;
  }

  sync(units: Unit[], selectedIds: ReadonlySet<number>, timeSec: number): void {
    const active = new Set<number>();

    for (const u of units) {
      if (!u.isAlive() && u.dyingTimer === null) continue;
      if (u.isGarrisoned()) continue;
      active.add(u.id);

      let entry = this.entries.get(u.id);
      if (!entry) {
        entry = this.createVisual(u);
        this.entries.set(u.id, entry);
      }

      // Hide enemy units inside unexplored/shrouded fog, and hide workers currently inside their hut
      const visibleToPlayer =
        (u.ownerId !== 2 || this.map.getVisibility(Math.floor(u.x), Math.floor(u.y)) > 0.08) &&
        !u.isInsideBuilding;
      entry.root.setEnabled(visibleToPlayer);
      if (!visibleToPlayer) continue;

      const wy = this.map.getHeightAt(u.x, u.y);
      entry.root.position.set(u.x, wy, u.y);

      // Smoothly turn toward movement target or active work site
      const lookX = u.state === UnitState.Working ? (u.workTargetX ?? u.targetX) : u.targetX;
      const lookY = u.state === UnitState.Working ? (u.workTargetY ?? u.targetY) : u.targetY;
      if ((u.state === UnitState.Moving || u.state === UnitState.Working) && lookX !== null && lookY !== null) {
        const dx = lookX - u.x;
        const dz = lookY - u.y;
        if (Math.abs(dx) > 0.01 || Math.abs(dz) > 0.01) {
          const desired = Math.atan2(dx, dz);
          let diff = desired - entry.facingYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          entry.facingYaw += diff * 0.25;
          entry.body.rotation.y = entry.facingYaw;
        }
      }

      // Trigger playful bend-down pickup / putdown animation on carrying transition
      const isCarrying = Boolean(u.carrying);
      if (isCarrying !== entry.wasCarrying) {
        entry.wasCarrying = isCarrying;
        entry.pickupAnimEndSec = timeSec + 0.45;
      }
      const inPickupBend = timeSec < entry.pickupAnimEndSec;
      const pickupPhase = inPickupBend ? Math.sin(((entry.pickupAnimEndSec - timeSec) / 0.45) * Math.PI) : 0;

      const targetClip: AnimClip =
        u.dyingTimer !== null
          ? 'death'
          : u.state === UnitState.Moving
            ? 'walk'
            : u.state === UnitState.Fighting
              ? 'attack'
              : u.state === UnitState.Working
                ? 'work'
                : 'idle';

      const hasSkeletal = this.playClip(entry, targetClip);
      if (!hasSkeletal) {
        this.animateJoints(entry, targetClip, isCarrying, pickupPhase, timeSec, u.id);
      }

      // Visible hand tool (axe, pickaxe, scythe, rod) when not carrying a resource
      const desiredTool = isCarrying ? null : u.workTool;
      if (entry.activeTool !== desiredTool) {
        entry.toolNode?.dispose();
        entry.toolNode = null;
        entry.activeTool = desiredTool;
        if (desiredTool) {
          entry.toolNode = this.buildWorkToolMesh(desiredTool, `unit-tool-${u.id}-${desiredTool}`);
          entry.toolNode.parent = entry.toolAnchor;
        }
      }

      // Carried 3D resource model cradled in front of torso/hands
      if (u.carrying) {
        const resType = u.carrying.resource;
        if (entry.carryType !== resType) {
          entry.carryGlb?.dispose();
          entry.carryGlb = null;
          entry.carryType = resType;
          const glb = this.glbCache?.instantiate(
            resolveResourceGlbUrl(resType),
            1,
            `unit-carry-glb-${u.id}-${resType}`,
          );
          if (glb) {
            glb.parent = entry.carryAnchor;
            glb.position.set(0, -0.10, 0);
            glb.scaling.setAll(0.42);
            for (const child of glb.getChildMeshes()) {
              child.isPickable = false;
            }
            entry.carryGlb = glb;
          }
        }
        if (entry.carryGlb) {
          entry.carryGlb.setEnabled(true);
          entry.carryBox.isVisible = false;
        } else {
          entry.carryBox.isVisible = true;
          entry.carryMat.diffuseColor = getResourceColor(resType);
        }
      } else {
        if (entry.carryGlb) {
          entry.carryGlb.setEnabled(false);
        }
        entry.carryBox.isVisible = false;
      }

      // Selection ring, veteran rank badge & HP bar
      const isSelected = selectedIds.has(u.id);
      entry.ring.isVisible = isSelected;
      entry.rankBadge.isVisible = u.rank > 0;
      if (u.rank > 0) {
        entry.rankBadge.rotation.y = timeSec * 1.8;
        const sc = 0.85 + Math.min(3, u.rank) * 0.15;
        entry.rankBadge.scaling.set(sc, sc, sc);
      }

      const maxHp = Math.max(1, u.getMaxHp());
      const ratio = Math.max(0, Math.min(1, u.hp / maxHp));
      const showHp = isSelected || ratio < 0.99;
      entry.hpBg.isVisible = showHp;
      entry.hpFill.isVisible = showHp;
      if (showHp) {
        entry.hpFill.scaling.x = Math.max(0.01, ratio);
        entry.hpFill.position.x = -(1 - ratio) * 0.35;
        entry.hpFillMat.diffuseColor = ratio > 0.5
          ? new Color3(0.25, 0.85, 0.3)
          : ratio > 0.25
            ? new Color3(0.95, 0.75, 0.2)
            : new Color3(0.9, 0.2, 0.2);
      }
    }

    for (const [id, entry] of this.entries) {
      if (!active.has(id)) {
        for (const ag of Object.values(entry.animMap)) ag?.dispose();
        entry.root.dispose();
        this.entries.delete(id);
      }
    }
  }

  private animateJoints(
    entry: RenderedUnit,
    clip: AnimClip,
    isCarrying: boolean,
    pickupPhase: number,
    timeSec: number,
    unitId: number,
  ): void {
    const j = entry.joints;
    const hasMechanical = Boolean(j.wheelL || j.wheelR || j.siegeArm);
    if (hasMechanical) {
      if (clip === 'death') {
        entry.body.rotation.x = 0.25;
        entry.body.rotation.z = 0.35;
        entry.body.position.y = -0.08;
        return;
      }
      const pose = computeSiegeMotion(clip, timeSec, unitId);
      entry.body.rotation.x = 0;
      entry.body.rotation.z = 0;
      entry.body.position.y = pose.bodyBounceY;
      setNodeEuler(j.wheelL, pose.wheelSpinX, 0, 0);
      setNodeEuler(j.wheelR, pose.wheelSpinX, 0, 0);
      setNodeEuler(j.siegeArm, pose.armPitchX, 0, 0);
      return;
    }

    const hasArticulated = Boolean(j.pelvis && j.torso && j.armL && j.armR && j.hipL && j.hipR);

    if (!hasArticulated) {
      // Fallback procedural body motion for non-articulated meshes
      const stride = timeSec * 11 + unitId * 1.7;
      if (clip === 'death') {
        entry.body.rotation.x = Math.PI / 2;
        entry.body.position.y = 0.15;
      } else if (clip === 'walk') {
        entry.body.rotation.x = 0.08 + pickupPhase * 0.55;
        entry.body.rotation.z = Math.sin(stride) * 0.09;
        entry.body.position.y = Math.abs(Math.sin(stride)) * 0.11;
      } else {
        entry.body.rotation.x = pickupPhase * 0.6;
        entry.body.rotation.z = 0;
        entry.body.position.y = 0;
      }
      return;
    }

    entry.body.rotation.x = 0;
    entry.body.rotation.z = 0;
    entry.body.position.y = 0;

    if (clip === 'death') {
      entry.body.rotation.x = Math.PI / 2;
      entry.body.position.y = 0.16;
      setNodeEuler(j.torso, 0.2, 0, 0);
      setNodeEuler(j.armL, -0.4, 0, -0.6);
      setNodeEuler(j.armR, -0.4, 0, 0.6);
      setNodeEuler(j.hipL, 0.2, 0, 0);
      setNodeEuler(j.hipR, -0.1, 0, 0);
      return;
    }

    // Playful bend-down crouch during pickup / putdown
    if (pickupPhase > 0.02) {
      j.pelvis!.position.y = j.pelvisBaseY - pickupPhase * 0.16;
      setNodeEuler(j.torso, pickupPhase * 0.85, 0, 0);
      setNodeEuler(j.head, -pickupPhase * 0.35, 0, 0);
      setNodeEuler(j.armL, -pickupPhase * 1.45, 0, 0.18);
      setNodeEuler(j.armR, -pickupPhase * 1.45, 0, -0.18);
      setNodeEuler(j.hipL, -pickupPhase * 0.45, 0, 0);
      setNodeEuler(j.hipR, -pickupPhase * 0.45, 0, 0);
      return;
    }

    if (clip === 'walk') {
      const freq = isCarrying ? 10.5 : 12.0;
      const t = timeSec * freq + unitId * 1.9;
      const swing = Math.sin(t);
      const bounce = Math.abs(Math.cos(t));

      // Bouncy playful Settlers stride
      j.pelvis!.position.y = j.pelvisBaseY + bounce * 0.075;
      setNodeEuler(j.pelvis, 0, swing * 0.08, swing * 0.06);
      setNodeEuler(j.torso, isCarrying ? 0.14 : 0.08, -swing * 0.10, -swing * 0.07);
      setNodeEuler(j.head, -0.05 + bounce * 0.06, Math.sin(t * 0.5) * 0.08, 0);

      // Opposite leg stride
      setNodeEuler(j.hipL, swing * 0.64, 0, 0);
      setNodeEuler(j.hipR, -swing * 0.64, 0, 0);

      if (isCarrying) {
        // Arms raised forward cradling the cargo crate with playful waddle
        setNodeEuler(j.armL, -1.25 + bounce * 0.08, 0.22, 0.15);
        setNodeEuler(j.armR, -1.25 + bounce * 0.08, -0.22, -0.15);
      } else {
        // Lively counter-swinging arms
        setNodeEuler(j.armL, -swing * 0.58, 0, 0.08);
        setNodeEuler(j.armR, swing * 0.58, 0, -0.08);
      }
    } else if (clip === 'work') {
      const tool = entry.activeTool;
      if (tool === 'axe' || tool === 'pickaxe') {
        // Enthusiastic two-handed overhead lumberjack / miner chop with snappy impact
        const t = timeSec * 7.8 + unitId * 1.3;
        const swing = Math.sin(t) + 0.32 * Math.sin(t * 2.0);
        j.pelvis!.position.y = j.pelvisBaseY - Math.max(0, swing) * 0.065;
        setNodeEuler(j.pelvis, 0, swing * 0.14, 0);
        setNodeEuler(j.torso, 0.22 + swing * 0.34, -0.18 + swing * 0.18, 0);
        setNodeEuler(j.head, swing * 0.14, 0.10, 0);
        setNodeEuler(j.armR, -1.55 + swing * 1.08, -0.14, -0.12);
        setNodeEuler(j.armL, -1.35 + swing * 0.92, 0.24, 0.14);
        setNodeEuler(j.hipL, 0.20, 0, 0);
        setNodeEuler(j.hipR, -0.20, 0, 0);
      } else if (tool === 'hammer') {
        // Crisp rhythmic blacksmith / builder anvil hammering
        const t = timeSec * 11.2 + unitId * 1.7;
        const strike = Math.sin(t) + 0.4 * Math.sin(t * 2.0);
        j.pelvis!.position.y = j.pelvisBaseY - Math.max(0, strike) * 0.035;
        setNodeEuler(j.pelvis, 0, 0, 0);
        setNodeEuler(j.torso, 0.16 + strike * 0.16, -0.16, 0);
        setNodeEuler(j.head, 0.12 + strike * 0.08, 0, 0);
        setNodeEuler(j.armR, -1.30 + strike * 0.88, -0.08, -0.10);
        setNodeEuler(j.armL, -0.88, 0.28, 0.12);
        setNodeEuler(j.hipL, 0.12, 0, 0);
        setNodeEuler(j.hipR, -0.12, 0, 0);
      } else if (tool === 'scythe') {
        // Sweeping harvest / sapling-planting motion with gentle lean
        const t = timeSec * 5.6 + unitId * 1.1;
        const sweep = Math.sin(t);
        j.pelvis!.position.y = j.pelvisBaseY - 0.06 - Math.abs(sweep) * 0.04;
        setNodeEuler(j.pelvis, 0, sweep * 0.24, 0);
        setNodeEuler(j.torso, 0.34 + Math.abs(sweep) * 0.14, sweep * 0.36, 0);
        setNodeEuler(j.head, -0.12, -sweep * 0.18, 0);
        setNodeEuler(j.armR, -1.05 + sweep * 0.38, -0.22, -0.16);
        setNodeEuler(j.armL, -1.00 - sweep * 0.34, 0.22, 0.16);
        setNodeEuler(j.hipL, 0.18, 0, 0);
        setNodeEuler(j.hipR, -0.16, 0, 0);
      } else if (tool === 'rod') {
        // Patient shoreline angler pose with gentle rod tug
        const tug = Math.sin(timeSec * 2.8 + unitId * 1.9);
        j.pelvis!.position.y = j.pelvisBaseY;
        setNodeEuler(j.pelvis, 0, 0, 0);
        setNodeEuler(j.torso, 0.08 + tug * 0.04, 0, 0);
        setNodeEuler(j.head, 0.08, tug * 0.08, 0);
        setNodeEuler(j.armR, -0.95 + tug * 0.16, -0.10, -0.08);
        setNodeEuler(j.armL, -0.85 + tug * 0.10, 0.18, 0.08);
        setNodeEuler(j.hipL, 0.08, 0, 0);
        setNodeEuler(j.hipR, -0.08, 0, 0);
      } else {
        // Lively two-handed workshop push-pull crafting cadence (sawing, kneading, smelting)
        const t = timeSec * 9.2 + unitId * 1.3;
        const push = Math.sin(t);
        j.pelvis!.position.y = j.pelvisBaseY - Math.max(0, push) * 0.045;
        setNodeEuler(j.pelvis, 0, push * 0.10, 0);
        setNodeEuler(j.torso, 0.20 + push * 0.22, -0.08 + push * 0.12, 0);
        setNodeEuler(j.head, push * 0.10, 0, 0);
        setNodeEuler(j.armR, -1.15 + push * 0.58, -0.12, -0.12);
        setNodeEuler(j.armL, -1.05 - push * 0.42, 0.18, 0.12);
        setNodeEuler(j.hipL, 0.14, 0, 0);
        setNodeEuler(j.hipR, -0.14, 0, 0);
      }
    } else if (clip === 'attack') {
      // Dynamic sword slash / bow lunge
      const t = timeSec * 12.5 + unitId;
      const slash = Math.sin(t);
      j.pelvis!.position.y = j.pelvisBaseY + Math.max(0, slash) * 0.05;
      setNodeEuler(j.pelvis, 0, slash * 0.18, 0);
      setNodeEuler(j.torso, 0.14 + slash * 0.22, -slash * 0.35, 0);
      setNodeEuler(j.head, 0, slash * 0.22, 0);
      setNodeEuler(j.armR, -1.35 + slash * 1.15, -0.2, -0.25);
      setNodeEuler(j.armL, -0.95 - slash * 0.25, 0.35, 0.15);
      setNodeEuler(j.hipL, 0.28, 0, 0);
      setNodeEuler(j.hipR, -0.28, 0, 0);
    } else {
      // Lively Wuselfaktor idle: breathing, curious look-around & occasional brow-wipe
      const breath = Math.sin(timeSec * 2.6 + unitId * 0.9);
      const look = Math.sin(timeSec * 0.85 + unitId * 2.3);
      const shift = Math.sin(timeSec * 0.45 + unitId * 3.1);
      const wipeCycle = (timeSec + unitId * 2.7) % 11.0;
      const wipe = !isCarrying && wipeCycle < 1.1 ? Math.sin((wipeCycle / 1.1) * Math.PI) : 0;
      j.pelvis!.position.y = j.pelvisBaseY + breath * 0.015;
      setNodeEuler(j.pelvis, 0, shift * 0.06, shift * 0.025);
      setNodeEuler(j.torso, breath * 0.035, -shift * 0.05, 0);
      setNodeEuler(j.head, breath * 0.03 - wipe * 0.12, look * 0.30, 0);
      setNodeEuler(j.hipL, 0, 0, 0);
      setNodeEuler(j.hipR, 0, 0, 0);
      if (isCarrying) {
        setNodeEuler(j.armL, -1.22, 0.22, 0.15);
        setNodeEuler(j.armR, -1.22, -0.22, -0.15);
      } else {
        setNodeEuler(j.armL, breath * 0.05, 0, 0.08);
        setNodeEuler(j.armR, -breath * 0.05 - wipe * 1.65, -wipe * 0.35, -0.08 - wipe * 0.15);
      }
    }
  }

  private createVisual(u: Unit): RenderedUnit {
    const root = new TransformNode(`unit-root-${u.id}`, this.scene);
    const owner = u.ownerId || 1;
    const prefix = `unit-${u.id}`;
    const glb = this.glbCache?.instantiateWithAnimations(
      resolveUnitGlbUrl(u.kind, this.nationForOwner(owner)),
      owner,
      prefix,
    );
    const body = glb?.root ?? buildProceduralUnit(this.scene, u.kind, owner, prefix);
    body.parent = root;

    const pelvis = findJoint(body, 'j_pelvis');
    const joints: UnitJoints = {
      pelvis,
      torso: findJoint(body, 'j_torso'),
      head: findJoint(body, 'j_head'),
      armL: findJoint(body, 'j_shoulderl'),
      armR: findJoint(body, 'j_shoulderr'),
      hipL: findJoint(body, 'j_hipl'),
      hipR: findJoint(body, 'j_hipr'),
      wheelL: findJoint(body, 'j_wheell'),
      wheelR: findJoint(body, 'j_wheelr'),
      siegeArm: findJoint(body, 'j_arm'),
      pelvisBaseY: pelvis ? pelvis.position.y : 0.44,
    };

    // Iconic golden battle standard & command-aura ring for Squad Leaders (+20% nearby soldier damage)
    if (u.kind === UnitKind.SquadLeader) {
      const goldMat = new StandardMaterial(`leader-gold-${u.id}`, this.scene);
      goldMat.diffuseColor = new Color3(0.95, 0.78, 0.22);
      goldMat.emissiveColor = new Color3(0.45, 0.34, 0.06);
      goldMat.specularColor = Color3.Black();

      const flagMat = new StandardMaterial(`leader-flag-${u.id}`, this.scene);
      flagMat.diffuseColor = owner === 2 ? new Color3(0.22, 0.44, 0.88) : new Color3(0.76, 0.14, 0.14);
      flagMat.emissiveColor = flagMat.diffuseColor.scale(0.25);
      flagMat.backFaceCulling = false;

      const standardParent = joints.torso ?? body;
      const pole = MeshBuilder.CreateCylinder(
        `leader-pole-${u.id}`,
        { diameter: 0.036, height: 1.48, tessellation: 6 },
        this.scene,
      );
      pole.parent = standardParent;
      pole.position.set(0.14, 0.78, -0.18);
      pole.material = goldMat;
      pole.isPickable = false;

      const finial = MeshBuilder.CreateSphere(`leader-finial-${u.id}`, { diameter: 0.11, segments: 6 }, this.scene);
      finial.parent = pole;
      finial.position.y = 0.76;
      finial.material = goldMat;
      finial.isPickable = false;

      const pennant = MeshBuilder.CreatePlane(`leader-pennant-${u.id}`, { width: 0.42, height: 0.28 }, this.scene);
      pennant.parent = pole;
      pennant.position.set(0.22, 0.56, 0);
      pennant.material = flagMat;
      pennant.isPickable = false;

      const auraMat = new StandardMaterial(`leader-aura-mat-${u.id}`, this.scene);
      auraMat.diffuseColor = new Color3(1.0, 0.84, 0.22);
      auraMat.emissiveColor = new Color3(0.95, 0.76, 0.16);
      auraMat.alpha = 0.55;
      auraMat.disableLighting = true;
      const auraRing = MeshBuilder.CreateTorus(
        `leader-aura-${u.id}`,
        { diameter: 1.32, thickness: 0.055, tessellation: 22 },
        this.scene,
      );
      auraRing.parent = root;
      auraRing.position.y = 0.06;
      auraRing.material = auraMat;
      auraRing.isPickable = false;
    }

    const animMap: Partial<Record<AnimClip, AnimationGroup>> = {};
    if (glb) {
      for (const ag of glb.animationGroups) {
        const lower = ag.name.toLowerCase();
        if (lower.includes('walk') || lower.includes('run')) animMap.walk = ag;
        else if (lower.includes('attack') || lower.includes('fight')) animMap.attack = ag;
        else if (lower.includes('work') || lower.includes('chop')) animMap.work = ag;
        else if (lower.includes('death') || lower.includes('die')) animMap.death = ag;
        else if (lower.includes('idle')) animMap.idle = ag;
      }
    }

    for (const child of body.getChildMeshes()) {
      child.metadata = { entityType: 'unit', entityId: u.id };
      child.isPickable = true;
    }

    const ring = MeshBuilder.CreateTorus(`unit-ring-${u.id}`, { diameter: 0.9, thickness: 0.08, tessellation: 20 }, this.scene);
    ring.parent = root;
    ring.position.y = 0.08;
    ring.material = this.ringMat;
    ring.isPickable = false;
    ring.isVisible = false;

    const hpBg = MeshBuilder.CreatePlane(`unit-hp-bg-${u.id}`, { width: 0.72, height: 0.1 }, this.scene);
    hpBg.parent = root;
    hpBg.position.y = 1.68;
    hpBg.billboardMode = Mesh.BILLBOARDMODE_ALL;
    hpBg.material = this.hpBgMat;
    hpBg.isPickable = false;
    hpBg.isVisible = false;

    const hpFillMat = new StandardMaterial(`unit-hp-fill-mat-${u.id}`, this.scene);
    hpFillMat.diffuseColor = new Color3(0.25, 0.85, 0.3);
    hpFillMat.disableLighting = true;

    const hpFill = MeshBuilder.CreatePlane(`unit-hp-fill-${u.id}`, { width: 0.7, height: 0.075 }, this.scene);
    hpFill.parent = hpBg;
    hpFill.position.z = -0.01;
    hpFill.material = hpFillMat;
    hpFill.isPickable = false;
    hpFill.isVisible = false;

    const rankMat = new StandardMaterial(`unit-rank-mat-${u.id}`, this.scene);
    rankMat.diffuseColor = new Color3(1.0, 0.84, 0.18);
    rankMat.emissiveColor = new Color3(0.85, 0.65, 0.10);
    rankMat.disableLighting = true;
    const rankBadge = MeshBuilder.CreatePolyhedron(`unit-rank-${u.id}`, { type: 1, size: 0.11 }, this.scene);
    rankBadge.parent = root;
    rankBadge.position.y = 1.92;
    rankBadge.material = rankMat;
    rankBadge.isPickable = false;
    rankBadge.isVisible = u.rank > 0;

    // Visible carried resource anchor cradled right between the settler's raised hands!
    const carryAnchor = new TransformNode(`unit-carry-anchor-${u.id}`, this.scene);
    if (joints.torso) {
      carryAnchor.parent = joints.torso;
      carryAnchor.position = new Vector3(0, 0.24, 0.36);
    } else {
      carryAnchor.parent = body;
      carryAnchor.position = new Vector3(0, 0.80, 0.34);
    }

    const carryMat = new StandardMaterial(`unit-carry-mat-${u.id}`, this.scene);
    carryMat.diffuseColor = new Color3(0.8, 0.65, 0.35);
    const carryBox = MeshBuilder.CreateBox(`unit-carry-${u.id}`, { width: 0.34, height: 0.24, depth: 0.28 }, this.scene);
    carryBox.parent = carryAnchor;
    carryBox.material = carryMat;
    carryBox.isPickable = false;
    carryBox.isVisible = false;

    // Visible hand tool anchor attached to right arm for axe/pickaxe/scythe/rod
    const toolAnchor = new TransformNode(`unit-tool-anchor-${u.id}`, this.scene);
    if (joints.armR) {
      toolAnchor.parent = joints.armR;
      toolAnchor.position = new Vector3(0.02, -0.26, 0.14);
    } else {
      toolAnchor.parent = body;
      toolAnchor.position = new Vector3(0.24, 0.72, 0.22);
    }

    return {
      root,
      body,
      joints,
      animMap,
      activeClip: null,
      ring,
      hpBg,
      hpFill,
      hpFillMat,
      rankBadge,
      carryAnchor,
      carryBox,
      carryMat,
      carryGlb: null,
      carryType: null,
      toolAnchor,
      toolNode: null,
      activeTool: null,
      wasCarrying: false,
      pickupAnimEndSec: 0,
      facingYaw: 0,
    };
  }

  private buildWorkToolMesh(tool: NonNullable<Unit['workTool']>, prefix: string): TransformNode {
    const root = new TransformNode(prefix, this.scene);
    const woodMat = new StandardMaterial(`${prefix}-wood`, this.scene);
    woodMat.diffuseColor = new Color3(0.46, 0.28, 0.14);
    woodMat.specularColor = Color3.Black();

    const steelMat = new StandardMaterial(`${prefix}-steel`, this.scene);
    steelMat.diffuseColor = new Color3(0.72, 0.76, 0.82);
    steelMat.specularColor = new Color3(0.4, 0.4, 0.45);

    const handleLen = tool === 'rod' ? 0.95 : tool === 'scythe' ? 0.82 : 0.62;
    const handle = MeshBuilder.CreateCylinder(
      `${prefix}-handle`,
      { diameter: 0.045, height: handleLen, tessellation: 6 },
      this.scene,
    );
    handle.rotation.x = Math.PI * 0.42;
    handle.position.set(0, 0.05, handleLen * 0.35);
    handle.material = woodMat;
    handle.isPickable = false;
    handle.parent = root;

    if (tool === 'axe') {
      const blade = MeshBuilder.CreateBox(`${prefix}-blade`, { width: 0.05, height: 0.22, depth: 0.18 }, this.scene);
      blade.position.set(0, 0.12, handleLen * 0.68);
      blade.material = steelMat;
      blade.isPickable = false;
      blade.parent = root;
    } else if (tool === 'pickaxe') {
      const head = MeshBuilder.CreateBox(`${prefix}-head`, { width: 0.36, height: 0.06, depth: 0.07 }, this.scene);
      head.position.set(0, 0.12, handleLen * 0.68);
      head.material = steelMat;
      head.isPickable = false;
      head.parent = root;
    } else if (tool === 'scythe') {
      const blade = MeshBuilder.CreateBox(`${prefix}-blade`, { width: 0.36, height: 0.04, depth: 0.08 }, this.scene);
      blade.position.set(-0.14, 0.16, handleLen * 0.72);
      blade.rotation.y = 0.35;
      blade.material = steelMat;
      blade.isPickable = false;
      blade.parent = root;
    } else if (tool === 'hammer') {
      const head = MeshBuilder.CreateBox(`${prefix}-head`, { width: 0.18, height: 0.11, depth: 0.11 }, this.scene);
      head.position.set(0, 0.12, handleLen * 0.68);
      head.material = steelMat;
      head.isPickable = false;
      head.parent = root;
    }

    return root;
  }

  dispose(): void {
    this.rebuildAll();
    this.ringMat.dispose();
    this.hpBgMat.dispose();
  }
}
