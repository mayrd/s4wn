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
import { BuildingSocketProvider } from './BuildingRenderer';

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
  arcHeight?: number;
  isSiege?: boolean;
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
  BuildingType.Smelter,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
  BuildingType.Weaponsmith,
  BuildingType.Toolsmith,
  BuildingType.WeaponFoundry,
  BuildingType.MeadMaker,
  BuildingType.Distillery,
  BuildingType.PowderMill,
  BuildingType.OilPress,
  BuildingType.Butcher,
  BuildingType.Slaughterhouse,
]);

const FORGE_SPARK_BUILDINGS = new Set<BuildingType>([
  BuildingType.Smelter,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
  BuildingType.Weaponsmith,
  BuildingType.Toolsmith,
  BuildingType.WeaponFoundry,
  BuildingType.PowderMill,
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

  /** Emerald/gold expanding ring + sparkle when a Gardener purifies Dark Land. */
  spawnPurifySparkle(x: number, z: number): void {
    const mesh = MeshBuilder.CreateTorus(
      `purify-ring-${Date.now()}`,
      { diameter: 1.2, thickness: 0.1, tessellation: 18 },
      this.scene,
    );
    mesh.position.set(x, this.map.getHeightAt(x, z) + 0.18, z);
    mesh.isPickable = false;
    const mat = new StandardMaterial(`purify-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(0.28, 0.96, 0.56);
    mat.emissiveColor = new Color3(0.22, 0.85, 0.45);
    mat.disableLighting = true;
    mat.alpha = 0.92;
    mesh.material = mat;
    this.pulses.push({ mesh, mat, age: 0, maxAge: 0.9 });
  }

  /** Eerie violet spore puff when Dark Tribe Blight corrupts a new tile. */
  spawnBlightPuff(x: number, z: number): void {
    const mesh = MeshBuilder.CreateSphere(
      `blight-puff-${Date.now()}`,
      { diameter: 0.45, segments: 6 },
      this.scene,
    );
    mesh.position.set(x, this.map.getHeightAt(x, z) + 0.25, z);
    mesh.isPickable = false;
    const mat = new StandardMaterial(`blight-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(0.35, 0.14, 0.52);
    mat.emissiveColor = new Color3(0.28, 0.1, 0.45);
    mat.disableLighting = true;
    mat.alpha = 0.72;
    mesh.material = mat;
    this.puffs.push({ mesh, mat, age: 0, maxAge: 1.4, driftX: 0.15, driftZ: -0.1 });
  }

  /** Spawn a flying parabolic arrow bolt from (fromX, fromZ) to (toX, toZ). */
  spawnArrow(fromX: number, fromZ: number, toX: number, toZ: number): void {
    const mesh = MeshBuilder.CreateBox('arrow-bolt', { width: 0.08, height: 0.08, depth: 0.45 }, this.scene);
    mesh.material = this.arrowMat;
    mesh.isPickable = false;

    const from = new Vector3(fromX, this.map.getHeightAt(fromX, fromZ) + 1.8, fromZ);
    const to = new Vector3(toX, this.map.getHeightAt(toX, toZ) + 0.6, toZ);
    this.arrows.push({ mesh, from, to, age: 0, duration: 0.45, arcHeight: 2.2, isSiege: false });
  }

  /** Spawn a high-arc War Machine siege boulder/cannonball that bursts on impact. */
  spawnSiegeBoulder(fromX: number, fromZ: number, toX: number, toZ: number): void {
    const mesh = MeshBuilder.CreateSphere(
      `siege-boulder-${Date.now()}`,
      { diameter: 0.42, segments: 8 },
      this.scene,
    );
    const mat = new StandardMaterial(`siege-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(0.26, 0.24, 0.22);
    mat.emissiveColor = new Color3(0.75, 0.28, 0.05);
    mesh.material = mat;
    mesh.isPickable = false;

    const from = new Vector3(fromX, this.map.getHeightAt(fromX, fromZ) + 2.0, fromZ);
    const to = new Vector3(toX, this.map.getHeightAt(toX, toZ) + 0.5, toZ);
    this.arrows.push({ mesh, from, to, age: 0, duration: 0.72, arcHeight: 4.8, isSiege: true });
  }

  /** Fiery dust/ember explosion when a siege boulder impacts a target. */
  spawnSiegeImpact(x: number, z: number): void {
    const wy = this.map.getHeightAt(x, z) + 0.16;
    const ring = MeshBuilder.CreateTorus(
      `siege-ring-${Date.now()}`,
      { diameter: 1.4, thickness: 0.12, tessellation: 18 },
      this.scene,
    );
    ring.position.set(x, wy, z);
    ring.isPickable = false;
    const mat = new StandardMaterial(`siege-ring-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(1.0, 0.48, 0.12);
    mat.emissiveColor = new Color3(0.95, 0.32, 0.06);
    mat.alpha = 0.92;
    ring.material = mat;
    this.pulses.push({ mesh: ring, mat, age: 0, maxAge: 0.75 });

    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6;
      this.spawnSparkle(
        x + Math.cos(a) * 0.45,
        z + Math.sin(a) * 0.45,
        Math.cos(a) * 0.9,
        Math.sin(a) * 0.9,
      );
    }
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

  /** Soft emerald healing pulse + sparkles when a Healer hut restores soldier HP. */
  spawnHealBurst(x: number, z: number): void {
    const wy = this.map.getHeightAt(x, z) + 0.14;
    const ring = MeshBuilder.CreateTorus(
      `heal-ring-${Date.now()}`,
      { diameter: 0.75, thickness: 0.06, tessellation: 16 },
      this.scene,
    );
    ring.position.set(x, wy, z);
    ring.isPickable = false;
    const mat = new StandardMaterial(`heal-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(0.32, 0.95, 0.52);
    mat.emissiveColor = new Color3(0.24, 0.85, 0.44);
    mat.disableLighting = true;
    mat.alpha = 0.85;
    ring.material = mat;
    this.pulses.push({ mesh: ring, mat, age: 0, maxAge: 0.7 });

    for (let i = 0; i < 4; i++) {
      const a = (Math.PI * 2 * i) / 4;
      this.spawnColoredSparkle(
        x + Math.cos(a) * 0.25,
        z + Math.sin(a) * 0.25,
        Math.cos(a) * 0.35,
        Math.sin(a) * 0.35,
        new Color3(0.38, 0.96, 0.56),
      );
    }
  }

  /** Faction-colored celebratory ring + golden sparks when a Guard Tower / Fortress is captured. */
  spawnCaptureBurst(x: number, z: number, ownerId: number): void {
    const wy = this.map.getHeightAt(x, z) + 0.2;
    const ring = MeshBuilder.CreateTorus(
      `capture-ring-${Date.now()}`,
      { diameter: 1.8, thickness: 0.11, tessellation: 20 },
      this.scene,
    );
    ring.position.set(x, wy, z);
    ring.isPickable = false;
    const col = ownerId === 1 ? new Color3(0.95, 0.28, 0.24) : new Color3(0.35, 0.58, 0.98);
    const mat = new StandardMaterial(`capture-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = col;
    mat.emissiveColor = col;
    mat.disableLighting = true;
    mat.alpha = 0.9;
    ring.material = mat;
    this.pulses.push({ mesh: ring, mat, age: 0, maxAge: 1.0 });

    this.spawnFloatingLabel(x, z, ownerId === 1 ? '⚑ Captured!' : '⚑ Lost!', ownerId === 1 ? '#ffd54f' : '#ff8a80');
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      this.spawnColoredSparkle(x + Math.cos(a) * 0.5, z + Math.sin(a) * 0.5, Math.cos(a) * 0.9, Math.sin(a) * 0.9, col);
    }
  }

  private spawnSparkle(x: number, z: number, vx: number, vz: number): void {
    this.spawnColoredSparkle(x, z, vx, vz, new Color3(1.0, 0.88, 0.35));
  }

  private spawnColoredSparkle(x: number, z: number, vx: number, vz: number, col: Color3): void {
    const mesh = MeshBuilder.CreateBox('sparkle', { size: 0.16 }, this.scene);
    mesh.position.set(x, this.map.getHeightAt(x, z) + 1.2, z);
    mesh.isPickable = false;

    const mat = new StandardMaterial('sparkle-mat', this.scene);
    mat.diffuseColor = col;
    mat.emissiveColor = col.scale(0.85);
    mat.disableLighting = true;
    mat.alpha = 0.95;
    mesh.material = mat;

    this.puffs.push({ mesh, mat, age: 0, maxAge: 0.9, driftX: vx, driftZ: vz });
  }

  update(dt: number, buildings: BuildingData[], socketProvider?: BuildingSocketProvider): void {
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

    // 2. Update flying arrow & siege boulder arcs
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.age += dt;
      const t = a.age / a.duration;
      if (t >= 1) {
        if (a.isSiege) {
          this.spawnSiegeImpact(a.to.x, a.to.z);
          a.mesh.material?.dispose();
        }
        a.mesh.dispose();
        this.arrows.splice(i, 1);
        continue;
      }
      const pos = Vector3.Lerp(a.from, a.to, t);
      pos.y += Math.sin(t * Math.PI) * (a.arcHeight ?? 2.2);
      a.mesh.position.copyFrom(pos);
      a.mesh.lookAt(a.to);
    }

    // 3. Emit gentle chimney smoke above active production buildings
    this.smokeTimer += dt;
    if (this.smokeTimer >= 0.85 && this.puffs.length < 30) {
      this.smokeTimer = 0;
      for (const b of buildings) {
        if (b.hp <= 0 || b.constructionProgress < 1 || !b.isActive) continue;
        if (SMOKING_BUILDINGS.has(b.kind)) {
          const ch = socketProvider?.getChimneyWorldPosition(b.index);
          this.spawnSmoke(b.x, b.y, ch ?? undefined);
        }
        if (FORGE_SPARK_BUILDINGS.has(b.kind)) {
          const hr = socketProvider?.getHearthWorldPosition(b.index);
          this.spawnForgeSparks(b.x, b.y, hr ?? undefined);
        }
        if (b.kind === BuildingType.Sawmill) {
          const sw = socketProvider?.getSawWorldPosition(b.index);
          this.spawnWorkChips(sw ? sw.x : b.x + 0.95, sw ? sw.z : b.y + 0.15, 'wood');
        } else if (b.kind === BuildingType.Woodcutter) {
          this.spawnWorkChips(b.x + 0.72, b.y + 0.52, 'wood');
        } else if (
          b.kind === BuildingType.Stonecutter ||
          b.kind === BuildingType.Mine ||
          b.kind === BuildingType.CoalMine ||
          b.kind === BuildingType.IronOreMine ||
          b.kind === BuildingType.GoldMine ||
          b.kind === BuildingType.SulfurMine
        ) {
          this.spawnWorkChips(b.x + 0.32, b.y + 0.48, 'stone');
        } else if (b.kind === BuildingType.Mill || b.kind === BuildingType.Farm) {
          this.spawnWorkChips(b.x + 0.45, b.y + 0.65, 'grain');
        }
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

    // 5. Update falling chopped trees (gravity tip + impact dust + gentle fade)
    for (let i = this.fallingTrees.length - 1; i >= 0; i--) {
      const ft = this.fallingTrees[i];
      ft.age += dt;
      if (ft.age >= ft.maxAge) {
        ft.pivot.dispose();
        ft.stump.dispose();
        ft.trunkMat.dispose();
        ft.canopyMat.dispose();
        this.fallingTrees.splice(i, 1);
        continue;
      }
      const fallDur = 1.05;
      if (ft.age < fallDur) {
        const p = ft.age / fallDur;
        // Gravity acceleration curve: slow lean then dramatic crash
        ft.pivot.rotation.z = p * p * (Math.PI * 0.48);
      } else {
        if (!ft.impacted) {
          ft.impacted = true;
          this.spawnWorkChips(ft.x + Math.cos(ft.yaw) * 0.8, ft.z + Math.sin(ft.yaw) * 0.8, 'wood');
        }
        const post = ft.age - fallDur;
        // Playful ground bounce on impact
        const bounce = Math.exp(-post * 6.0) * Math.abs(Math.sin(post * 12.0)) * 0.08;
        ft.pivot.rotation.z = Math.PI * 0.48 - bounce;
        if (post > 0.7) {
          const fade = Math.max(0, 1 - (post - 0.7) / (ft.maxAge - fallDur - 0.7));
          ft.trunkMat.alpha = fade;
          ft.canopyMat.alpha = fade;
        }
      }
    }

    // 6. Update flying wood chips & stone sparks
    for (let i = this.chips.length - 1; i >= 0; i--) {
      const c = this.chips[i];
      c.age += dt;
      if (c.age >= c.maxAge) {
        c.mesh.dispose();
        c.mat.dispose();
        this.chips.splice(i, 1);
        continue;
      }
      c.vy -= 9.5 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += dt * 9;
      c.mesh.rotation.z += dt * 7;
    }
    // 7. Update newly planted saplings popping up from the soil
    for (let i = this.saplings.length - 1; i >= 0; i--) {
      const sp = this.saplings[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.mesh.dispose();
        sp.mat.dispose();
        this.saplings.splice(i, 1);
        continue;
      }
      const grow = Math.min(1, sp.age / 0.8);
      const ease = 1 - (1 - grow) * (1 - grow);
      sp.mesh.scaling.set(ease, ease, ease);
      if (sp.age > sp.maxAge - 1.0) {
        sp.mat.alpha = Math.max(0, sp.maxAge - sp.age);
      }
    }
  }

  private saplings: Array<{
    mesh: Mesh;
    mat: StandardMaterial;
    age: number;
    maxAge: number;
  }> = [];

  /** Spawn a rising burst of glowing orange forge embers above active Smelters & Smiths. */
  spawnForgeSparks(bx: number, bz: number, worldPos?: Vector3): void {
    if (this.chips.length >= 42) return;
    const ox = worldPos ? worldPos.x : bx + 0.35;
    const oy = worldPos ? worldPos.y + 0.12 : this.map.getHeightAt(bx, bz) + 1.9;
    const oz = worldPos ? worldPos.z : bz - 0.15;
    for (let i = 0; i < 3; i++) {
      const m = MeshBuilder.CreateBox(`spark-${Date.now()}-${i}`, { size: 0.06 }, this.scene);
      m.position.set(ox + (Math.random() - 0.5) * 0.22, oy, oz + (Math.random() - 0.5) * 0.22);
      m.isPickable = false;
      const mat = new StandardMaterial(`spark-mat-${Date.now()}-${i}`, this.scene);
      mat.diffuseColor = new Color3(1.0, 0.68, 0.15);
      mat.emissiveColor = new Color3(1.0, 0.55, 0.10);
      mat.disableLighting = true;
      m.material = mat;

      this.chips.push({
        mesh: m,
        mat,
        vx: (Math.random() - 0.5) * 0.7,
        vy: 1.9 + Math.random() * 1.3,
        vz: (Math.random() - 0.5) * 0.7,
        age: 0,
        maxAge: 0.65,
      });
    }
  }

  /** Spawn a fresh young pine sapling popping up from the earth when a Forester plants. */
  spawnPlantedSapling(x: number, z: number): void {
    if (this.saplings.length >= 16) return;
    const wy = this.map.getHeightAt(x, z);
    const mat = new StandardMaterial(`sapling-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(0.24, 0.62, 0.22);
    mat.specularColor = Color3.Black();

    const cone = MeshBuilder.CreateCylinder(
      `sapling-${Date.now()}`,
      { diameterTop: 0.04, diameterBottom: 0.42, height: 0.72, tessellation: 5 },
      this.scene,
    );
    cone.position.set(x, wy + 0.36, z);
    cone.scaling.set(0.05, 0.05, 0.05);
    cone.material = mat;
    cone.isPickable = false;

    this.saplings.push({ mesh: cone, mat, age: 0, maxAge: 8.0 });
  }

  private fallingTrees: Array<{
    pivot: Mesh;
    stump: Mesh;
    trunkMat: StandardMaterial;
    canopyMat: StandardMaterial;
    x: number;
    z: number;
    yaw: number;
    age: number;
    maxAge: number;
    impacted: boolean;
  }> = [];

  private chips: Array<{
    mesh: Mesh;
    mat: StandardMaterial;
    vx: number;
    vy: number;
    vz: number;
    age: number;
    maxAge: number;
  }> = [];

  /** Spawn a dramatic falling 3D pine tree animation when a Woodcutter finishes chopping. */
  spawnFallingTree(x: number, z: number): void {
    if (this.fallingTrees.length >= 10) return;
    const wy = this.map.getHeightAt(x, z);
    const yaw = ((x * 1.7 + z * 2.3) % (Math.PI * 2));

    const trunkMat = new StandardMaterial(`ft-trunk-mat-${Date.now()}`, this.scene);
    trunkMat.diffuseColor = new Color3(0.42, 0.26, 0.14);
    trunkMat.specularColor = Color3.Black();

    const canopyMat = new StandardMaterial(`ft-canopy-mat-${Date.now()}`, this.scene);
    canopyMat.diffuseColor = new Color3(0.18, 0.46, 0.16);
    canopyMat.specularColor = Color3.Black();

    // Freshly cut tree stump remaining at the base
    const stump = MeshBuilder.CreateCylinder(`ft-stump-${Date.now()}`, { diameterTop: 0.22, diameterBottom: 0.28, height: 0.24, tessellation: 6 }, this.scene);
    stump.position.set(x, wy + 0.12, z);
    stump.material = trunkMat;
    stump.isPickable = false;

    // Pivot at stump height so the whole tree topples cleanly
    const pivot = MeshBuilder.CreateBox(`ft-pivot-${Date.now()}`, { size: 0.01 }, this.scene);
    pivot.position.set(x, wy + 0.22, z);
    pivot.rotation.y = yaw;
    pivot.isVisible = false;
    pivot.isPickable = false;

    const trunk = MeshBuilder.CreateCylinder('ft-trunk', { diameterTop: 0.14, diameterBottom: 0.22, height: 0.85, tessellation: 5 }, this.scene);
    trunk.position.y = 0.42;
    trunk.material = trunkMat;
    trunk.isPickable = false;
    trunk.parent = pivot;

    const c1 = MeshBuilder.CreateCylinder('ft-c1', { diameterTop: 0.18, diameterBottom: 1.15, height: 0.88, tessellation: 5 }, this.scene);
    c1.position.y = 0.92;
    c1.material = canopyMat;
    c1.isPickable = false;
    c1.parent = pivot;

    const c2 = MeshBuilder.CreateCylinder('ft-c2', { diameterTop: 0.14, diameterBottom: 0.92, height: 0.78, tessellation: 5 }, this.scene);
    c2.position.y = 1.44;
    c2.material = canopyMat;
    c2.isPickable = false;
    c2.parent = pivot;

    const c3 = MeshBuilder.CreateCylinder('ft-c3', { diameterTop: 0, diameterBottom: 0.66, height: 0.68, tessellation: 5 }, this.scene);
    c3.position.y = 1.90;
    c3.material = canopyMat;
    c3.isPickable = false;
    c3.parent = pivot;

    this.fallingTrees.push({
      pivot,
      stump,
      trunkMat,
      canopyMat,
      x,
      z,
      yaw,
      age: 0,
      maxAge: 2.6,
      impacted: false,
    });
  }

  /** Spawn flying wood chips or stone sparks on worker axe/pickaxe strikes. */
  spawnWorkChips(x: number, z: number, kind: 'wood' | 'stone' | 'grain' = 'wood'): void {
    if (this.chips.length >= 36) return;
    const wy = this.map.getHeightAt(x, z);
    const col =
      kind === 'stone'
        ? new Color3(0.75, 0.74, 0.70)
        : kind === 'grain'
          ? new Color3(0.92, 0.80, 0.28)
          : new Color3(0.78, 0.56, 0.30);

    for (let i = 0; i < 4; i++) {
      const m = MeshBuilder.CreateBox(`chip-${Date.now()}-${i}`, { width: 0.08, height: 0.05, depth: 0.06 }, this.scene);
      m.position.set(x, wy + 0.55, z);
      m.isPickable = false;
      const mat = new StandardMaterial(`chip-mat-${Date.now()}-${i}`, this.scene);
      mat.diffuseColor = col;
      mat.specularColor = Color3.Black();
      m.material = mat;

      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 1.1;
      this.chips.push({
        mesh: m,
        mat,
        vx: Math.cos(ang) * spd,
        vy: 1.6 + Math.random() * 1.4,
        vz: Math.sin(ang) * spd,
        age: 0,
        maxAge: 0.55,
      });
    }
  }

  private spawnSmoke(bx: number, bz: number, worldPos?: Vector3): void {
    const mesh = MeshBuilder.CreateSphere('smoke-puff', { diameter: 0.35, segments: 5 }, this.scene);
    if (worldPos) {
      mesh.position.set(worldPos.x, worldPos.y, worldPos.z);
    } else {
      mesh.position.set(bx + 0.3, this.map.getHeightAt(bx, bz) + 2.1, bz - 0.2);
    }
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
    for (const ft of this.fallingTrees) {
      ft.pivot.dispose();
      ft.stump.dispose();
      ft.trunkMat.dispose();
      ft.canopyMat.dispose();
    }
    for (const c of this.chips) { c.mesh.dispose(); c.mat.dispose(); }
    for (const sp of this.saplings) { sp.mesh.dispose(); sp.mat.dispose(); }
    this.pulses = [];
    this.arrows = [];
    this.puffs = [];
    this.labels = [];
    this.fallingTrees = [];
    this.chips = [];
    this.saplings = [];
    this.arrowMat.dispose();
  }
}
