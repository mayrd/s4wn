/**
 * S4WN v2 — Maritime Cargo Ship & Geologist Mineral Signpost Renderer
 *
 * - Renders animated 3D wooden medieval Cargo Ships with billowing sails
 *   patrolling/trading near completed Shipyards and Landing Docks.
 * - Renders discovered Geologist mineral signposts (Coal, Iron, Gold, Sulfur)
 *   on mountain tiles so players can see where to place Mines.
 */

import {
  Scene,
  TransformNode,
  MeshBuilder,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { BuildingData } from '../game/Economy';
import { BuildingType, ResourceType } from '../economy/types';
import { MineralVein } from '../game/GeologistSystem';
import { NavalVessel } from '../game/NavalFleet';
import { Terrain } from '../game/types';

interface ShipVisual {
  root: TransformNode;
  homeX: number;
  homeZ: number;
  waterX: number;
  waterZ: number;
  phase: number;
}

export class ShipRenderer {
  private ships = new Map<number, ShipVisual>();
  private fleetMeshes = new Map<number, TransformNode>();
  private signs = new Map<string, TransformNode>();
  private disposables: Array<{ dispose(): void }> = [];

  constructor(private scene: Scene, private map: GameMap) {}

  sync(
    buildings: BuildingData[],
    discoveredVeins: MineralVein[],
    timeSec: number,
    navalVessels: readonly NavalVessel[] = [],
  ): void {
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

      // Smooth figure-8 coastal trading cruise + gentle wave bobbing
      const t = timeSec * 0.45 + ship.phase;
      const ox = Math.cos(t) * 2.4;
      const oz = Math.sin(t * 2) * 1.4;
      const wx = ship.waterX + ox;
      const wz = ship.waterZ + oz;
      const vx = -Math.sin(t) * 2.4;
      const vz = Math.cos(t * 2) * 2.8;

      ship.root.position.set(wx, -0.18 + Math.sin(timeSec * 2.6 + ship.phase) * 0.06, wz);
      ship.root.rotation.y = Math.atan2(vx, vz);
      ship.root.rotation.z = Math.sin(timeSec * 2.1 + ship.phase) * 0.06;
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
      let node = this.fleetMeshes.get(v.id);
      if (!node) {
        node = this.createFleetVessel(v);
        this.fleetMeshes.set(v.id, node);
      }
      node.position.set(v.x, -0.16 + Math.sin(timeSec * 2.8 + v.id) * 0.05, v.y);
      const dx = v.targetX - v.x;
      const dy = v.targetY - v.y;
      if (Math.hypot(dx, dy) > 0.1) {
        node.rotation.y = Math.atan2(dx, dy);
      }
      node.rotation.z = Math.sin(timeSec * 2.2 + v.id) * 0.05;
    }
    for (const [id, node] of this.fleetMeshes) {
      if (!activeFleet.has(id)) {
        node.dispose();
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

  private createFleetVessel(v: NavalVessel): TransformNode {
    const root = new TransformNode(`naval-${v.kind}-${v.id}`, this.scene);
    const isWar = v.kind === 'warship';
    const hullMat = new StandardMaterial(`naval-hull-${v.id}`, this.scene);
    hullMat.diffuseColor = isWar ? new Color3(0.30, 0.18, 0.10) : new Color3(0.46, 0.30, 0.15);
    hullMat.specularColor = Color3.Black();

    const sailMat = new StandardMaterial(`naval-sail-${v.id}`, this.scene);
    sailMat.diffuseColor = isWar ? new Color3(0.76, 0.14, 0.14) : new Color3(0.20, 0.48, 0.85);
    sailMat.specularColor = Color3.Black();
    sailMat.backFaceCulling = false;

    const hull = MeshBuilder.CreateBox(
      `naval-hull-m-${v.id}`,
      { width: isWar ? 0.88 : 1.05, height: 0.38, depth: isWar ? 2.1 : 1.85 },
      this.scene,
    );
    hull.position.y = 0.18;
    hull.material = hullMat;
    hull.isPickable = false;
    hull.parent = root;

    const mast = MeshBuilder.CreateCylinder(
      `naval-mast-${v.id}`,
      { diameter: 0.09, height: isWar ? 1.75 : 1.35, tessellation: 6 },
      this.scene,
    );
    mast.position.y = isWar ? 1.02 : 0.82;
    mast.material = hullMat;
    mast.isPickable = false;
    mast.parent = root;

    const sail = MeshBuilder.CreatePlane(
      `naval-sail-m-${v.id}`,
      { width: isWar ? 1.15 : 0.85, height: isWar ? 0.95 : 0.65 },
      this.scene,
    );
    sail.position.set(0, isWar ? 1.15 : 0.95, 0.08);
    sail.material = sailMat;
    sail.isPickable = false;
    sail.parent = root;

    if (isWar) {
      // Brass deck cannon barrel
      const cannonMat = new StandardMaterial(`naval-cannon-${v.id}`, this.scene);
      cannonMat.diffuseColor = new Color3(0.24, 0.24, 0.28);
      const cannon = MeshBuilder.CreateCylinder(
        `naval-gun-${v.id}`,
        { diameter: 0.14, height: 0.65, tessellation: 6 },
        this.scene,
      );
      cannon.rotation.x = Math.PI / 2;
      cannon.position.set(0, 0.46, 0.72);
      cannon.material = cannonMat;
      cannon.isPickable = false;
      cannon.parent = root;
      this.disposables.push(cannonMat);
    }

    this.disposables.push(hullMat, sailMat);
    return root;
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
    const hullMat = new StandardMaterial(`ship-hull-${id}`, this.scene);
    hullMat.diffuseColor = new Color3(0.42, 0.25, 0.12);
    hullMat.specularColor = Color3.Black();

    const sailMat = new StandardMaterial(`ship-sail-${id}`, this.scene);
    sailMat.diffuseColor = new Color3(0.95, 0.91, 0.80);
    sailMat.specularColor = Color3.Black();
    sailMat.backFaceCulling = false;

    const hull = MeshBuilder.CreateBox(`ship-hull-m-${id}`, { width: 0.72, height: 0.34, depth: 1.65 }, this.scene);
    hull.position.y = 0.16;
    hull.material = hullMat;
    hull.isPickable = false;
    hull.parent = root;

    const mast = MeshBuilder.CreateCylinder(`ship-mast-${id}`, { diameter: 0.08, height: 1.45, tessellation: 6 }, this.scene);
    mast.position.y = 0.88;
    mast.material = hullMat;
    mast.isPickable = false;
    mast.parent = root;

    const sail = MeshBuilder.CreatePlane(`ship-sail-m-${id}`, { width: 0.95, height: 0.78 }, this.scene);
    sail.position.set(0, 1.02, 0.08);
    sail.material = sailMat;
    sail.isPickable = false;
    sail.parent = root;

    this.disposables.push(hullMat, sailMat);
    return { root, homeX, homeZ, waterX, waterZ, phase: id * 1.9 };
  }

  private createMineralSign(vein: MineralVein): TransformNode {
    const root = new TransformNode(`mineral-sign-${vein.x}-${vein.y}`, this.scene);
    const wy = this.map.getHeightAt(vein.x, vein.y);
    root.position.set(vein.x, wy, vein.y);

    const postMat = new StandardMaterial(`sign-post-${vein.x}-${vein.y}`, this.scene);
    postMat.diffuseColor = new Color3(0.45, 0.30, 0.15);
    postMat.specularColor = Color3.Black();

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
    for (const sign of this.signs.values()) sign.dispose();
    for (const d of this.disposables) d.dispose();
    this.ships.clear();
    this.signs.clear();
    this.disposables = [];
  }
}
