/**
 * S4WN v2 — Visual Effects Renderer
 *
 * Lightweight visual feedback for:
 * - Right-click move/attack ground ring pulses
 * - Parabolic arrow arcs (Bowmen + Defensive Towers)
 * - Rising chimney smoke puffs above active Smelters, Bakeries, Weaponsmiths
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  DynamicTexture,
  Color3,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { BuildingData } from '../game/Economy';
import { BuildingType } from '../economy/types';

interface PulseRing {
  mesh: Mesh;
  mat: StandardMaterial;
  age: number;
  maxAge: number;
}

interface ArrowArc {
  mesh: Mesh;
  from: Vector3;
  to: Vector3;
  age: number;
  duration: number;
}

interface SmokePuff {
  mesh: Mesh;
  mat: StandardMaterial;
  age: number;
  maxAge: number;
  driftX: number;
  driftZ: number;
}

interface FloatingLabel {
  mesh: Mesh;
  mat: StandardMaterial;
  tex: DynamicTexture;
  age: number;
  maxAge: number;
}

const SMOKING_BUILDINGS = new Set<BuildingType>([
  BuildingType.Bakery,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
  BuildingType.Weaponsmith,
  BuildingType.Toolsmith,
]);

export class EffectsRenderer {
  private pulses: PulseRing[] = [];
  private arrows: ArrowArc[] = [];
  private puffs: SmokePuff[] = [];
  private labels: FloatingLabel[] = [];
  private arrowMat: StandardMaterial;
  private smokeTimer = 0;

  constructor(private scene: Scene, private map: GameMap) {
    this.arrowMat = new StandardMaterial('arrow-mat', scene);
    this.arrowMat.diffuseColor = new Color3(0.95, 0.85, 0.55);
    this.arrowMat.emissiveColor = new Color3(0.45, 0.35, 0.15);
    this.arrowMat.disableLighting = true;
  }

  /** Spawn an expanding ground ring at (x, z) for move (green) or attack (red) orders. */
  spawnOrderPulse(x: number, z: number, isAttack = false): void {
    const mesh = MeshBuilder.CreateTorus(
      `order-pulse-${Date.now()}`,
      { diameter: 0.9, thickness: 0.08, tessellation: 18 },
      this.scene,
    );
    mesh.position.set(x, this.map.getHeightAt(x, z) + 0.12, z);
    mesh.isPickable = false;

    const mat = new StandardMaterial(`pulse-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = isAttack ? new Color3(0.95, 0.25, 0.2) : new Color3(0.3, 0.95, 0.45);
    mat.emissiveColor = mat.diffuseColor;
    mat.disableLighting = true;
    mat.alpha = 0.9;
    mesh.material = mat;

    this.pulses.push({ mesh, mat, age: 0, maxAge: 0.65 });
  }

  /** Spawn a flying parabolic arrow bolt from (fromX, fromZ) to (toX, toZ). */
  spawnArrow(fromX: number, fromZ: number, toX: number, toZ: number): void {
    const mesh = MeshBuilder.CreateBox('arrow-bolt', { width: 0.08, height: 0.08, depth: 0.45 }, this.scene);
    mesh.material = this.arrowMat;
    mesh.isPickable = false;

    const from = new Vector3(fromX, this.map.getHeightAt(fromX, fromZ) + 1.8, fromZ);
    const to = new Vector3(toX, this.map.getHeightAt(toX, toZ) + 0.6, toZ);
    this.arrows.push({ mesh, from, to, age: 0, duration: 0.45 });
  }

  /** Spawn a rising billboarded text popup (e.g. "+1 Wood", "Complete!"). */
  spawnFloatingLabel(x: number, z: number, text: string, colorHex = '#ffe082'): void {
    if (this.labels.length >= 16) return;
    const tex = new DynamicTexture(`lbl-tex-${Date.now()}`, { width: 256, height: 64 }, this.scene, false);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 64);
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(18, 12, 8, 0.85)';
    ctx.strokeText(text, 128, 42);
    ctx.fillStyle = colorHex;
    ctx.fillText(text, 128, 42);
    tex.update();

    const mat = new StandardMaterial(`lbl-mat-${Date.now()}`, this.scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = Color3.White();
    mat.disableLighting = true;

    const mesh = MeshBuilder.CreatePlane(`lbl-${Date.now()}`, { width: 2.2, height: 0.55 }, this.scene);
    mesh.position.set(x, this.map.getHeightAt(x, z) + 2.5, z);
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.material = mat;
    mesh.isPickable = false;

    this.labels.push({ mesh, mat, tex, age: 0, maxAge: 1.6 });
  }

  /** Celebratory golden burst when a building finishes construction. */
  spawnConstructionBurst(x: number, z: number): void {
    this.spawnFloatingLabel(x, z, 'Complete!', '#80ff9b');
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6;
      this.spawnSparkle(x + Math.cos(a) * 0.4, z + Math.sin(a) * 0.4, Math.cos(a) * 0.7, Math.sin(a) * 0.7);
    }
  }

  private spawnSparkle(x: number, z: number, vx: number, vz: number): void {
    const mesh = MeshBuilder.CreateBox('sparkle', { size: 0.16 }, this.scene);
    mesh.position.set(x, this.map.getHeightAt(x, z) + 1.2, z);
    mesh.isPickable = false;

    const mat = new StandardMaterial('sparkle-mat', this.scene);
    mat.diffuseColor = new Color3(1.0, 0.88, 0.35);
    mat.emissiveColor = new Color3(0.95, 0.78, 0.25);
    mat.disableLighting = true;
    mat.alpha = 0.95;
    mesh.material = mat;

    this.puffs.push({ mesh, mat, age: 0, maxAge: 0.9, driftX: vx, driftZ: vz });
  }

  update(dt: number, buildings: BuildingData[]): void {
    // 1. Update order pulse rings
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.age += dt;
      const t = p.age / p.maxAge;
      if (t >= 1) {
        p.mesh.dispose();
        p.mat.dispose();
        this.pulses.splice(i, 1);
        continue;
      }
      const s = 0.6 + t * 1.4;
      p.mesh.scaling.set(s, 1, s);
      p.mat.alpha = (1 - t) * 0.9;
    }

    // 2. Update flying arrow arcs
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.age += dt;
      const t = a.age / a.duration;
      if (t >= 1) {
        a.mesh.dispose();
        this.arrows.splice(i, 1);
        continue;
      }
      const pos = Vector3.Lerp(a.from, a.to, t);
      pos.y += Math.sin(t * Math.PI) * 2.2;
      a.mesh.position.copyFrom(pos);
      a.mesh.lookAt(a.to);
    }

    // 3. Emit gentle chimney smoke above active production buildings
    this.smokeTimer += dt;
    if (this.smokeTimer >= 0.85 && this.puffs.length < 30) {
      this.smokeTimer = 0;
      for (const b of buildings) {
        if (b.hp <= 0 || b.constructionProgress < 1 || !b.isActive) continue;
        if (!SMOKING_BUILDINGS.has(b.kind)) continue;
        this.spawnSmoke(b.x, b.y);
      }
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const s = this.puffs[i];
      s.age += dt;
      const t = s.age / s.maxAge;
      if (t >= 1) {
        s.mesh.dispose();
        s.mat.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      s.mesh.position.y += dt * 0.85;
      s.mesh.position.x += s.driftX * dt;
      s.mesh.position.z += s.driftZ * dt;
      const sc = 0.5 + t * 1.1;
      s.mesh.scaling.set(sc, sc, sc);
      s.mat.alpha = (1 - t) * 0.45;
    }

    // 4. Update rising floating labels
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      l.age += dt;
      const t = l.age / l.maxAge;
      if (t >= 1) {
        l.mesh.dispose();
        l.mat.dispose();
        l.tex.dispose();
        this.labels.splice(i, 1);
        continue;
      }
      l.mesh.position.y += dt * 1.05;
      l.mat.alpha = Math.min(1, (1 - t) * 1.4);
    }
  }

  private spawnSmoke(bx: number, bz: number): void {
    const mesh = MeshBuilder.CreateSphere('smoke-puff', { diameter: 0.35, segments: 5 }, this.scene);
    mesh.position.set(bx + 0.3, this.map.getHeightAt(bx, bz) + 2.1, bz - 0.2);
    mesh.isPickable = false;

    const mat = new StandardMaterial('smoke-mat', this.scene);
    mat.diffuseColor = new Color3(0.82, 0.8, 0.78);
    mat.emissiveColor = new Color3(0.25, 0.25, 0.25);
    mat.disableLighting = true;
    mat.alpha = 0.45;
    mesh.material = mat;

    this.puffs.push({
      mesh,
      mat,
      age: 0,
      maxAge: 2.2,
      driftX: 0.18 + Math.random() * 0.15,
      driftZ: (Math.random() - 0.5) * 0.12,
    });
  }

  dispose(): void {
    for (const p of this.pulses) { p.mesh.dispose(); p.mat.dispose(); }
    for (const a of this.arrows) { a.mesh.dispose(); }
    for (const s of this.puffs) { s.mesh.dispose(); s.mat.dispose(); }
    for (const l of this.labels) { l.mesh.dispose(); l.mat.dispose(); l.tex.dispose(); }
    this.pulses = [];
    this.arrows = [];
    this.puffs = [];
    this.labels = [];
    this.arrowMat.dispose();
  }
}
