/**
 * S4WN v2 — Unit Renderer
 *
 * Renders distinct stylized Roman units snapped to Map.getHeightAt(),
 * with selection rings, floating HP bars, and walk/combat animations.
 */

import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  AnimationGroup,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Unit } from '../game/Unit';
import { UnitState } from '../game/types';
import { buildProceduralUnit } from './AssetRegistry';
import { GlbAssetCache, resolveUnitGlbUrl } from './GlbAssetCache';
import { PlayableNation, getOpposingNation } from '../app/AssetManifest';
import { getResourceColor } from './ResourceRenderer';

type AnimClip = 'idle' | 'walk' | 'work' | 'attack' | 'death';

interface RenderedUnit {
  root: TransformNode;
  body: TransformNode;
  animMap: Partial<Record<AnimClip, AnimationGroup>>;
  activeClip: AnimClip | null;
  ring: Mesh;
  hpBg: Mesh;
  hpFill: Mesh;
  hpFillMat: StandardMaterial;
  carryBox: Mesh;
  carryMat: StandardMaterial;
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

      // Hide enemy units inside unexplored/shrouded fog
      const visibleToPlayer = u.ownerId !== 2 || this.map.getVisibility(Math.floor(u.x), Math.floor(u.y)) > 0.08;
      entry.root.setEnabled(visibleToPlayer);
      if (!visibleToPlayer) continue;

      const wy = this.map.getHeightAt(u.x, u.y);
      entry.root.position.set(u.x, wy, u.y);

      // Face movement target smoothly
      if (u.state === UnitState.Moving && u.targetX !== null && u.targetY !== null) {
        const dx = u.targetX - u.x;
        const dz = u.targetY - u.y;
        if (Math.abs(dx) > 0.01 || Math.abs(dz) > 0.01) {
          entry.body.rotation.y = Math.atan2(dx, dz);
        }
      }

      // Drive skeletal glTF AnimationGroups when present, else lively procedural motion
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
        if (targetClip === 'death') {
          entry.body.rotation.x = Math.PI / 2;
          entry.body.rotation.z = 0;
          entry.body.position.y = 0.15;
          entry.body.scaling.y = 1;
        } else if (targetClip === 'walk') {
          const stride = timeSec * 11 + u.id * 1.7;
          entry.body.rotation.x = 0.08;
          entry.body.rotation.z = Math.sin(stride) * 0.09;
          entry.body.position.y = Math.abs(Math.sin(stride)) * 0.11;
          entry.body.scaling.y = 1;
        } else if (targetClip === 'attack') {
          const swing = Math.sin(timeSec * 14 + u.id);
          entry.body.rotation.x = swing * 0.26;
          entry.body.rotation.z = Math.cos(timeSec * 14 + u.id) * 0.10;
          entry.body.position.y = Math.max(0, swing) * 0.06;
          entry.body.scaling.y = 1;
        } else if (targetClip === 'work') {
          entry.body.rotation.x = Math.sin(timeSec * 7.5 + u.id) * 0.22;
          entry.body.rotation.z = 0;
          entry.body.position.y = 0;
          entry.body.scaling.y = 1;
        } else {
          // Subtle idle breathing pulse
          entry.body.rotation.x = 0;
          entry.body.rotation.z = 0;
          entry.body.position.y = 0;
          entry.body.scaling.y = 1 + Math.sin(timeSec * 2.4 + u.id * 0.9) * 0.025;
        }
      }

      // Carried resource bundle
      if (u.carrying) {
        entry.carryBox.isVisible = true;
        entry.carryMat.diffuseColor = getResourceColor(u.carrying.resource);
      } else {
        entry.carryBox.isVisible = false;
      }

      // Selection ring & HP bar
      const isSelected = selectedIds.has(u.id);
      entry.ring.isVisible = isSelected;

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

    const hpBg = MeshBuilder.CreatePlane(`unit-hpbg-${u.id}`, { width: 0.74, height: 0.1 }, this.scene);
    hpBg.parent = root;
    hpBg.position.y = 1.48;
    hpBg.billboardMode = Mesh.BILLBOARDMODE_ALL;
    hpBg.material = this.hpBgMat;
    hpBg.isPickable = false;
    hpBg.isVisible = false;

    const hpFillMat = new StandardMaterial(`unit-hpfill-mat-${u.id}`, this.scene);
    hpFillMat.diffuseColor = new Color3(0.25, 0.85, 0.3);
    hpFillMat.disableLighting = true;

    const hpFill = MeshBuilder.CreatePlane(`unit-hpfill-${u.id}`, { width: 0.7, height: 0.07 }, this.scene);
    hpFill.parent = root;
    hpFill.position.y = 1.48;
    hpFill.position.z = -0.01;
    hpFill.billboardMode = Mesh.BILLBOARDMODE_ALL;
    hpFill.material = hpFillMat;
    hpFill.isPickable = false;
    hpFill.isVisible = false;

    const carryMat = new StandardMaterial(`unit-carry-mat-${u.id}`, this.scene);
    carryMat.diffuseColor = new Color3(0.76, 0.56, 0.30);
    const carryBox = MeshBuilder.CreateBox(`unit-carry-${u.id}`, { width: 0.24, height: 0.20, depth: 0.24 }, this.scene);
    carryBox.parent = body;
    carryBox.position.set(0, 0.56, 0.28);
    carryBox.material = carryMat;
    carryBox.isPickable = false;
    carryBox.isVisible = false;

    return { root, body, animMap, activeClip: null, ring, hpBg, hpFill, hpFillMat, carryBox, carryMat };
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      for (const ag of Object.values(entry.animMap)) ag?.dispose();
      entry.root.dispose();
    }
    this.entries.clear();
    this.ringMat.dispose();
    this.hpBgMat.dispose();
  }
}
