/**
 * S4WN v2 — Anno 1800 Sculpted Tall Ships, Animated Foam Wakes & Geologist Signposts
 *
 * - Instantiates sculpted Blender 4.0 `.glb` ships (`cargo_ship`, `warship`, `ferry_ship`)
 *   with Fog-of-War shroud integration and directional shadow casting.
 * - Syncs ship heave, pitch, and roll directly to `evaluateGerstnerDisplacement` from
 *   `WaterMath.ts` so every ship rides our real 3D ocean swells naturally.
 * - Trails animated frothy V-shaped foam wakes behind moving vessels.
 * - Renders discovered Geologist mineral signposts on mountain tiles.
 */

import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  ShaderMaterial,
  Effect,
  RawTexture,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { BuildingData } from '../game/Economy';
import { BuildingType, ResourceType } from '../economy/types';
import { MineralVein } from '../game/GeologistSystem';
import { NavalVessel } from '../game/NavalFleet';
import { Terrain } from '../game/types';
import { WATER_LEVEL, evaluateGerstnerDisplacement } from '../game/WaterMath';
import { REQUIRED_ASSETS } from '../app/AssetManifest';
import { GlbAssetCache } from './GlbAssetCache';
import { attachFogOfWarPlugin } from './FogOfWarPlugin';

const WAKE_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const WAKE_FRAGMENT = `
precision highp float;
varying vec2 vUV;
uniform float uTime;
void main() {
  // vUV.y: 1.0 at stern -> 0.0 trailing behind; vUV.x: 0..1 across width
  float behind = 1.0 - vUV.y;
  float centered = abs(vUV.x - 0.5) * 2.0;

  // Expanding V-shaped Kelvin wake arms trailing astern
  float armPos = 0.14 + behind * 0.78;
  float armDist = abs(centered - armPos);
  float arm = smoothstep(0.22, 0.02, armDist);

  // Inner turbulent stern froth
  float inner = smoothstep(armPos + 0.04, 0.0, centered) * 0.35;

  // Scrolling wave foam ripples streaming backward
  float ripples = 0.55 + 0.45 * sin(behind * 24.0 - uTime * 7.5 + centered * 8.0);
  float fade = smoothstep(0.0, 0.10, behind) * (1.0 - smoothstep(0.35, 1.0, behind));
  float alpha = clamp((arm * 0.78 + inner) * ripples * fade, 0.0, 0.82);
  if (alpha < 0.02) discard;

  gl_FragColor = vec4(0.92, 0.97, 1.0, alpha);
}
`;

interface ShipVisual {
  root: TransformNode;
  homeX: number;
  homeZ: number;
  waterX: number;
  waterZ: number;
  phase: number;
  isGlb: boolean;
}

interface FleetVisual {
  root: TransformNode;
  isGlb: boolean;
  kind: NavalVessel['kind'];
}

export class ShipRenderer {
  private ships = new Map<number, ShipVisual>();
  private fleetMeshes = new Map<number, FleetVisual>();
  private signs = new Map<string, TransformNode>();
  private disposables: Array<{ dispose(): void }> = [];
  private wakeMat: ShaderMaterial | null = null;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private glbCache?: GlbAssetCache,
    private fowTexture?: RawTexture | null,
    private onShadowCaster?: (mesh: Mesh) => void,
  ) {}

  private ensureWakeMaterial(): ShaderMaterial {
    if (this.wakeMat) return this.wakeMat;
    Effect.ShadersStore['s4wnWakeVertexShader'] = WAKE_VERTEX;
    Effect.ShadersStore['s4wnWakeFragmentShader'] = WAKE_FRAGMENT;
    const mat = new ShaderMaterial(
      's4wn-ship-wake-mat',
      this.scene,
      { vertex: 's4wnWake', fragment: 's4wnWake' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['worldViewProjection', 'uTime'],
        needAlphaBlending: true,
      },
    );
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.setFloat('uTime', 0);
    this.wakeMat = mat;
    this.disposables.push(mat);
    return mat;
  }

  private attachWakeRibbon(parent: TransformNode, name: string, width: number, length: number, sternZ: number): void {
    const wake = MeshBuilder.CreateGround(name, { width, height: length, subdivisions: 1 }, this.scene);
    wake.parent = parent;
    wake.position.set(0, 0.05, sternZ - length * 0.5);
    wake.material = this.ensureWakeMaterial();
    wake.isPickable = false;
  }

  /** Compute realistic Gerstner ocean heave, pitch, and roll at (wx, wz, yaw, timeSec). */
  private applyGerstnerBuoyancy(node: TransformNode, wx: number, wz: number, yaw: number, timeSec: number): void {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const c = evaluateGerstnerDisplacement(wx, wz, timeSec, 0.85);
    const bow = evaluateGerstnerDisplacement(wx + fwdX * 1.1, wz + fwdZ * 1.1, timeSec, 0.85);
    const stern = evaluateGerstnerDisplacement(wx - fwdX * 1.1, wz - fwdZ * 1.1, timeSec, 0.85);
    const port = evaluateGerstnerDisplacement(wx - rightX * 0.55, wz - rightZ * 0.55, timeSec, 0.85);
    const stbd = evaluateGerstnerDisplacement(wx + rightX * 0.55, wz + rightZ * 0.55, timeSec, 0.85);

    node.position.set(wx + c.dx * 0.35, WATER_LEVEL + 0.06 + c.dy * 1.15, wz + c.dz * 0.35);
    node.rotation.y = yaw;
    node.rotation.x = Math.atan2(stern.dy - bow.dy, 2.2) * 1.35;
    node.rotation.z = Math.atan2(port.dy - stbd.dy, 1.1) * 1.15;
  }

  /** Upgrade any pre-load placeholder ships to real sculpted GLBs once GlbAssetCache finishes. */
  rebuildAll(): void {
    for (const s of this.ships.values()) s.root.dispose();
    for (const f of this.fleetMeshes.values()) f.root.dispose();
    this.ships.clear();
    this.fleetMeshes.clear();
  }

  sync(
    buildings: BuildingData[],
    discoveredVeins: MineralVein[],
    timeSec: number,
    navalVessels: readonly NavalVessel[] = [],
  ): void {
    this.wakeMat?.setFloat('uTime', timeSec);

    // 1. Sync Cargo Ships for completed Shipyards & Landing Docks
    const activeDocks = new Set<number>();
    for (const b of buildings) {
      if (b.hp <= 0 || b.constructionProgress < 1.0) continue;
      if (b.kind !== BuildingType.Shipyard && b.kind !== BuildingType.LandingDock) continue;
      activeDocks.add(b.index);

      let ship = this.ships.get(b.index);
      if (!ship) {
        const water = this.findNearestWater(b.x, b.y);
        ship = this.createShip(b.index, b.x, b.y, water.x, water.z);
        this.ships.set(b.index, ship);
      }

      // Smooth figure-8 coastal trading cruise riding real 3D Gerstner ocean waves
      const t = timeSec * 0.42 + ship.phase;
      const wx = ship.waterX + Math.cos(t) * 2.5;
      const wz = ship.waterZ + Math.sin(t * 2) * 1.45;
      const vx = -Math.sin(t) * 2.5;
      const vz = Math.cos(t * 2) * 2.9;
      const yaw = Math.atan2(vx, vz);

      this.applyGerstnerBuoyancy(ship.root, wx, wz, yaw, timeSec);
    }

    for (const [id, ship] of this.ships) {
      if (!activeDocks.has(id)) {
        ship.root.dispose();
        this.ships.delete(id);
      }
    }

    // 1b. Sync commissioned Warships & Ferry Ships from NavalFleet
    const activeFleet = new Set<number>();
    for (const v of navalVessels) {
      if (v.hp <= 0) continue;
      activeFleet.add(v.id);
      let visual = this.fleetMeshes.get(v.id);
      if (!visual) {
        visual = this.createFleetVessel(v);
        this.fleetMeshes.set(v.id, visual);
      }
      const dx = v.targetX - v.x;
      const dy = v.targetY - v.y;
      const yaw = Math.hypot(dx, dy) > 0.1 ? Math.atan2(dx, dy) : visual.root.rotation.y;
      this.applyGerstnerBuoyancy(visual.root, v.x, v.y, yaw, timeSec);
    }
    for (const [id, visual] of this.fleetMeshes) {
      if (!activeFleet.has(id)) {
        visual.root.dispose();
        this.fleetMeshes.delete(id);
      }
    }

    // 2. Sync Geologist Mineral Signposts on mountain tiles
    for (const v of discoveredVeins) {
      const key = `${v.x},${v.y}`;
      if (this.signs.has(key)) continue;
      this.signs.set(key, this.createMineralSign(v));
    }
  }

  private instantiateShipGlb(url: string, ownerId: number, name: string, scale = 1.0): TransformNode | null {
    const glb = this.glbCache?.instantiate(url, ownerId, name);
    if (!glb) return null;
    glb.scaling.set(scale, scale, scale);
    // Align Blender +Y bow to Babylon +Z forward
    glb.rotation.y = Math.PI;
    for (const child of glb.getChildMeshes()) {
      child.isPickable = false;
      attachFogOfWarPlugin(child.material, this.fowTexture, this.map.width, this.map.height);
      if (this.onShadowCaster && child instanceof Mesh) {
        this.onShadowCaster(child);
      }
    }
    return glb;
  }

  private createFleetVessel(v: NavalVessel): FleetVisual {
    const root = new TransformNode(`naval-${v.kind}-${v.id}`, this.scene);
    const isWar = v.kind === 'warship';
    const url = isWar ? REQUIRED_ASSETS.ships.warship : REQUIRED_ASSETS.ships.ferry_ship;
    const glb = this.instantiateShipGlb(url, v.ownerId, `naval-glb-${v.id}`, isWar ? 0.92 : 0.88);

    if (glb) {
      glb.parent = root;
      this.attachWakeRibbon(root, `naval-wake-${v.id}`, isWar ? 2.1 : 1.9, isWar ? 4.2 : 3.4, isWar ? -1.1 : -0.9);
      return { root, isGlb: true, kind: v.kind };
    }

    // Lightweight frame-0 fallback before GLB preload completes
    const hullMat = new StandardMaterial(`naval-hull-${v.id}`, this.scene);
    hullMat.diffuseColor = isWar ? new Color3(0.30, 0.18, 0.10) : new Color3(0.46, 0.30, 0.15);
    hullMat.specularColor = Color3.Black();
    attachFogOfWarPlugin(hullMat, this.fowTexture, this.map.width, this.map.height);
    const hull = MeshBuilder.CreateBox(`naval-hull-m-${v.id}`, { width: 0.9, height: 0.38, depth: 2.0 }, this.scene);
    hull.position.y = 0.18;
    hull.material = hullMat;
    hull.isPickable = false;
    hull.parent = root;
    this.disposables.push(hullMat);
    return { root, isGlb: false, kind: v.kind };
  }

  private findNearestWater(bx: number, by: number): { x: number; z: number } {
    let best = { x: bx + 2, z: by + 2 };
    let bestDist = Infinity;
    for (let dz = -8; dz <= 8; dz++) {
      for (let dx = -8; dx <= 8; dx++) {
        const tx = Math.floor(bx) + dx;
        const tz = Math.floor(by) + dz;
        const tile = this.map.get(tx, tz);
        if (tile && (tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater)) {
          const d = Math.hypot(dx, dz);
          if (d < bestDist) {
            bestDist = d;
            best = { x: tx, z: tz };
          }
        }
      }
    }
    return best;
  }

  private createShip(id: number, homeX: number, homeZ: number, waterX: number, waterZ: number): ShipVisual {
    const root = new TransformNode(`cargo-ship-${id}`, this.scene);
    const glb = this.instantiateShipGlb(REQUIRED_ASSETS.ships.cargo_ship, 1, `cargo-ship-glb-${id}`, 0.88);
    if (glb) {
      glb.parent = root;
      this.attachWakeRibbon(root, `cargo-wake-${id}`, 1.85, 3.6, -0.95);
      return { root, homeX, homeZ, waterX, waterZ, phase: id * 1.9, isGlb: true };
    }

    const hullMat = new StandardMaterial(`ship-hull-${id}`, this.scene);
    hullMat.diffuseColor = new Color3(0.42, 0.25, 0.12);
    hullMat.specularColor = Color3.Black();
    attachFogOfWarPlugin(hullMat, this.fowTexture, this.map.width, this.map.height);
    const hull = MeshBuilder.CreateBox(`ship-hull-m-${id}`, { width: 0.72, height: 0.34, depth: 1.65 }, this.scene);
    hull.position.y = 0.16;
    hull.material = hullMat;
    hull.isPickable = false;
    hull.parent = root;
    this.disposables.push(hullMat);
    return { root, homeX, homeZ, waterX, waterZ, phase: id * 1.9, isGlb: false };
  }

  private createMineralSign(vein: MineralVein): TransformNode {
    const root = new TransformNode(`mineral-sign-${vein.x}-${vein.y}`, this.scene);
    const wy = this.map.getHeightAt(vein.x, vein.y);
    root.position.set(vein.x, wy, vein.y);

    const postMat = new StandardMaterial(`sign-post-${vein.x}-${vein.y}`, this.scene);
    postMat.diffuseColor = new Color3(0.45, 0.30, 0.15);
    postMat.specularColor = Color3.Black();
    attachFogOfWarPlugin(postMat, this.fowTexture, this.map.width, this.map.height);

    const gemColor =
      vein.resource === ResourceType.Gold
        ? new Color3(1.0, 0.84, 0.16)
        : vein.resource === ResourceType.IronOre
          ? new Color3(0.76, 0.42, 0.24)
          : vein.resource === ResourceType.Sulfur
            ? new Color3(0.96, 0.94, 0.20)
            : new Color3(0.16, 0.17, 0.20);

    const gemMat = new StandardMaterial(`sign-gem-${vein.x}-${vein.y}`, this.scene);
    gemMat.diffuseColor = gemColor;
    gemMat.emissiveColor = gemColor.scale(0.45);
    gemMat.specularColor = Color3.Black();
    attachFogOfWarPlugin(gemMat, this.fowTexture, this.map.width, this.map.height);

    const post = MeshBuilder.CreateCylinder(`post-${vein.x}-${vein.y}`, { diameter: 0.07, height: 0.65, tessellation: 6 }, this.scene);
    post.position.y = 0.32;
    post.material = postMat;
    post.isPickable = false;
    post.parent = root;

    const gem = MeshBuilder.CreatePolyhedron(`gem-${vein.x}-${vein.y}`, { type: 1, size: 0.18 + vein.richness * 0.04 }, this.scene);
    gem.position.y = 0.72;
    gem.material = gemMat;
    gem.isPickable = false;
    gem.parent = root;

    this.disposables.push(postMat, gemMat);
    return root;
  }

  dispose(): void {
    for (const s of this.ships.values()) s.root.dispose();
    for (const f of this.fleetMeshes.values()) f.root.dispose();
    for (const sign of this.signs.values()) sign.dispose();
    for (const d of this.disposables) d.dispose();
    this.ships.clear();
    this.fleetMeshes.clear();
    this.signs.clear();
    this.disposables = [];
    this.wakeMat = null;
  }
}
