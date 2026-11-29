/**
 * S4WN v2 — Ambient Wildlife 3D Renderer
 *
 * Renders the pure-logic WildlifeSim into lightweight animated Babylon meshes:
 * - Flocking birds with flapping V-wings soaring over forests
 * - Colorful meadow butterflies fluttering over wildflowers
 * - Glowing golden fireflies / sun-motes drifting near trees
 * - Silver lake fish arching out of water with expanding splash rings
 */

import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  RawTexture,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { WildlifeSim } from '../game/WildlifeSim';
import { attachFogOfWarPlugin } from './FogOfWarPlugin';

interface WingedVisual {
  root: TransformNode;
  leftWing: Mesh;
  rightWing: Mesh;
}

interface SplashRing {
  mesh: Mesh;
  age: number;
  maxAge: number;
}

export class WildlifeRenderer {
  private sim: WildlifeSim;
  private birds: WingedVisual[] = [];
  private butterflies: WingedVisual[] = [];
  private fireflies: Mesh[] = [];
  private fishMeshes: Mesh[] = [];
  private splashes: SplashRing[] = [];
  private splashMat: StandardMaterial | null = null;
  private disposables: Array<{ dispose(): void }> = [];

  constructor(
    private scene: Scene,
    private map: GameMap,
    private fowTexture?: RawTexture | null,
  ) {
    this.sim = new WildlifeSim(map);
  }

  build(): void {
    const birdMat = this.makeMat('wildlife-bird-mat', new Color3(0.24, 0.21, 0.19));
    for (let i = 0; i < this.sim.birds.length; i++) {
      this.birds.push(this.createWinged(`bird-${i}`, birdMat, 0.28, 0.12));
    }

    const bfColors = [
      new Color3(0.98, 0.56, 0.14), // Monarch orange
      new Color3(0.98, 0.88, 0.24), // Swallowtail yellow
      new Color3(0.38, 0.74, 0.98), // Azure blue
    ];
    const bfMats = bfColors.map((c, idx) => this.makeMat(`wildlife-bf-mat-${idx}`, c, true));
    for (let i = 0; i < this.sim.butterflies.length; i++) {
      const bf = this.sim.butterflies[i];
      this.butterflies.push(this.createWinged(`bf-${i}`, bfMats[bf.colorIndex % bfMats.length], 0.11, 0.08));
    }

    const ffMat = new StandardMaterial('wildlife-ff-mat', this.scene);
    ffMat.diffuseColor = new Color3(1.0, 0.94, 0.45);
    ffMat.emissiveColor = new Color3(0.95, 0.85, 0.25);
    ffMat.specularColor = Color3.Black();
    ffMat.disableLighting = true;
    attachFogOfWarPlugin(ffMat, this.fowTexture, this.map.width, this.map.height);
    if (!this.fowTexture) ffMat.freeze();
    this.disposables.push(ffMat);

    for (let i = 0; i < this.sim.fireflies.length; i++) {
      const m = MeshBuilder.CreatePolyhedron(`firefly-${i}`, { type: 1, size: 0.055 }, this.scene);
      m.material = ffMat;
      m.isPickable = false;
      this.fireflies.push(m);
      this.disposables.push(m);
    }

    const fishMat = this.makeMat('wildlife-fish-mat', new Color3(0.76, 0.86, 0.95));
    for (let i = 0; i < this.sim.fish.length; i++) {
      const m = MeshBuilder.CreateSphere(
        `fish-${i}`,
        { diameterX: 0.12, diameterY: 0.14, diameterZ: 0.36, segments: 4 },
        this.scene,
      );
      m.material = fishMat;
      m.isPickable = false;
      m.isVisible = false;
      this.fishMeshes.push(m);
      this.disposables.push(m);
    }

    const splashMat = new StandardMaterial('wildlife-splash-mat', this.scene);
    splashMat.diffuseColor = new Color3(0.92, 0.97, 1.0);
    splashMat.emissiveColor = new Color3(0.72, 0.85, 0.96);
    splashMat.specularColor = Color3.Black();
    splashMat.disableLighting = true;
    splashMat.alpha = 0.7;
    attachFogOfWarPlugin(splashMat, this.fowTexture, this.map.width, this.map.height);
    this.splashMat = splashMat;
    this.disposables.push(splashMat);
  }

  private makeMat(name: string, color: Color3, doubleSided = false): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = color;
    mat.emissiveColor = color.scale(0.28);
    mat.specularColor = Color3.Black();
    mat.maxSimultaneousLights = 1;
    if (doubleSided) mat.backFaceCulling = false;
    attachFogOfWarPlugin(mat, this.fowTexture, this.map.width, this.map.height);
    if (!this.fowTexture) mat.freeze();
    this.disposables.push(mat);
    return mat;
  }

  private createWinged(prefix: string, mat: StandardMaterial, wingW: number, wingD: number): WingedVisual {
    const root = new TransformNode(prefix, this.scene);
    const left = MeshBuilder.CreatePlane(`${prefix}-lw`, { width: wingW, height: wingD }, this.scene);
    left.rotation.x = Math.PI / 2;
    left.position.x = -wingW * 0.45;
    left.material = mat;
    left.isPickable = false;
    left.parent = root;

    const right = MeshBuilder.CreatePlane(`${prefix}-rw`, { width: wingW, height: wingD }, this.scene);
    right.rotation.x = Math.PI / 2;
    right.position.x = wingW * 0.45;
    right.material = mat;
    right.isPickable = false;
    right.parent = root;

    this.disposables.push(root, left, right);
    return { root, leftWing: left, rightWing: right };
  }

  private spawnSplash(x: number, z: number): void {
    if (!this.splashMat || this.splashes.length >= 8) return;
    const ring = MeshBuilder.CreateTorus(
      `fish-splash-${Date.now()}-${Math.random()}`,
      { diameter: 0.35, thickness: 0.04, tessellation: 10 },
      this.scene,
    );
    ring.position.set(x, -0.22, z);
    ring.material = this.splashMat;
    ring.isPickable = false;
    this.splashes.push({ mesh: ring, age: 0, maxAge: 0.85 });
  }

  update(dt: number): void {
    this.sim.update(dt);

    for (let i = 0; i < this.birds.length; i++) {
      const b = this.sim.birds[i];
      const v = this.birds[i];
      v.root.position.set(b.x, b.y, b.z);
      v.root.rotation.y = b.yaw;
      const flap = Math.sin(b.wingPhase) * 0.55;
      v.leftWing.rotation.z = flap;
      v.rightWing.rotation.z = -flap;
    }

    for (let i = 0; i < this.butterflies.length; i++) {
      const bf = this.sim.butterflies[i];
      const v = this.butterflies[i];
      v.root.position.set(bf.x, bf.y, bf.z);
      v.root.rotation.y = bf.yaw;
      const flap = Math.sin(bf.wingPhase) * 0.85;
      v.leftWing.rotation.z = flap;
      v.rightWing.rotation.z = -flap;
    }

    for (let i = 0; i < this.fireflies.length; i++) {
      const ff = this.sim.fireflies[i];
      const m = this.fireflies[i];
      m.position.set(ff.x, ff.y, ff.z);
      const s = 0.65 + ff.glow * 0.65;
      m.scaling.set(s, s, s);
    }

    for (let i = 0; i < this.fishMeshes.length; i++) {
      const f = this.sim.fish[i];
      const m = this.fishMeshes[i];
      m.isVisible = f.active;
      if (f.active) {
        m.position.set(f.x, f.y, f.z);
        m.rotation.set(f.pitch, f.yaw, 0);
      }
      if (f.justSplashed) {
        this.spawnSplash(f.x, f.z);
      }
    }

    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const sp = this.splashes[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.mesh.dispose();
        this.splashes.splice(i, 1);
      } else {
        const t = sp.age / sp.maxAge;
        const sc = 1 + t * 3.2;
        sp.mesh.scaling.set(sc, 1 - t * 0.7, sc);
      }
    }
  }

  dispose(): void {
    for (const sp of this.splashes) sp.mesh.dispose();
    this.splashes = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.birds = [];
    this.butterflies = [];
    this.fireflies = [];
    this.fishMeshes = [];
  }
}
