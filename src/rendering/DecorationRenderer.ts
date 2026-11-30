/**
 * S4WN v2 — 3D Faction Monument / Zierobjekte Renderer
 *
 * Renders sculpted multi-part PBR monuments for each placed Settlers IV
 * Zierobjekt (Marble Busts, Obelisks, Triumphal Arches, Viking Standing Stones,
 * Dragon Ship Prows, Mayan Stelae & Golden Sun Wheels, Trojan Horses) with
 * warm gold accents and shadow casting.
 */

import {
  Scene,
  TransformNode,
  MeshBuilder,
  PBRMaterial,
  Color3,
  AbstractMesh,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { PlacedDecoration } from '../game/Decorations';

export class DecorationRenderer {
  private nodes = new Map<number, TransformNode>();
  private stoneMat: PBRMaterial;
  private goldMat: PBRMaterial;
  private woodMat: PBRMaterial;
  private accentMat: PBRMaterial;

  constructor(
    private scene: Scene,
    private map: GameMap,
    private registerShadowCaster?: (mesh: AbstractMesh) => void,
  ) {
    this.stoneMat = new PBRMaterial('decor-stone', scene);
    this.stoneMat.albedoColor = new Color3(0.78, 0.75, 0.68);
    this.stoneMat.roughness = 0.78;
    this.stoneMat.metallic = 0.05;

    this.goldMat = new PBRMaterial('decor-gold', scene);
    this.goldMat.albedoColor = new Color3(0.92, 0.74, 0.24);
    this.goldMat.roughness = 0.28;
    this.goldMat.metallic = 0.85;
    this.goldMat.emissiveColor = new Color3(0.18, 0.12, 0.02);

    this.woodMat = new PBRMaterial('decor-wood', scene);
    this.woodMat.albedoColor = new Color3(0.46, 0.30, 0.18);
    this.woodMat.roughness = 0.82;
    this.woodMat.metallic = 0.02;

    this.accentMat = new PBRMaterial('decor-accent', scene);
    this.accentMat.albedoColor = new Color3(0.58, 0.16, 0.14);
    this.accentMat.roughness = 0.55;
    this.accentMat.metallic = 0.15;
  }

  sync(decorations: readonly PlacedDecoration[]): void {
    const activeIds = new Set<number>();
    for (const d of decorations) {
      activeIds.add(d.id);
      if (!this.nodes.has(d.id)) {
        this.nodes.set(d.id, this.buildMonument(d));
      }
    }
    for (const [id, node] of this.nodes.entries()) {
      if (!activeIds.has(id)) {
        node.dispose(false, false);
        this.nodes.delete(id);
      }
    }
  }

  private buildMonument(d: PlacedDecoration): TransformNode {
    const root = new TransformNode(`decor-${d.id}`, this.scene);
    const wy = this.map.getHeightAt(d.x, d.y);
    root.position.set(d.x, wy, d.y);

    const addPart = (mesh: AbstractMesh, mat: PBRMaterial) => {
      mesh.material = mat;
      mesh.parent = root;
      mesh.isPickable = false;
      this.registerShadowCaster?.(mesh);
      return mesh;
    };

    // Stepped stone plinth common to all monuments
    const plinthW = d.tier === 'grand' ? 1.55 : d.tier === 'medium' ? 1.15 : 0.85;
    const plinth = MeshBuilder.CreateBox(
      `decor-plinth-${d.id}`,
      { width: plinthW, height: 0.28, depth: plinthW },
      this.scene,
    );
    plinth.position.y = 0.14;
    addPart(plinth, this.stoneMat);

    if (d.tier === 'small') {
      const col = MeshBuilder.CreateCylinder(
        `decor-col-${d.id}`,
        { diameterTop: 0.34, diameterBottom: 0.44, height: 0.95, tessellation: d.nation === 'vikings' ? 5 : 10 },
        this.scene,
      );
      col.position.y = 0.72;
      addPart(col, d.nation === 'vikings' ? this.stoneMat : this.stoneMat);

      const topper = MeshBuilder.CreateSphere(
        `decor-top-${d.id}`,
        { diameter: 0.38, segments: 8 },
        this.scene,
      );
      topper.position.y = 1.32;
      addPart(topper, this.goldMat);
    } else if (d.tier === 'medium') {
      if (d.nation === 'trojans') {
        // Stylized Trojan Horse silhouette on plinth
        const body = MeshBuilder.CreateBox(`decor-horse-${d.id}`, { width: 0.9, height: 0.5, depth: 0.42 }, this.scene);
        body.position.y = 0.95;
        addPart(body, this.woodMat);
        const neck = MeshBuilder.CreateBox(`decor-neck-${d.id}`, { width: 0.28, height: 0.55, depth: 0.28 }, this.scene);
        neck.position.set(0.35, 1.32, 0);
        neck.rotation.z = -0.3;
        addPart(neck, this.woodMat);
        const crest = MeshBuilder.CreateBox(`decor-crest-${d.id}`, { width: 0.14, height: 0.22, depth: 0.14 }, this.scene);
        crest.position.set(0.45, 1.62, 0);
        addPart(crest, this.goldMat);
      } else {
        // Tapered Obelisk / Statue / Runic Pillar
        const shaft = MeshBuilder.CreateCylinder(
          `decor-shaft-${d.id}`,
          { diameterTop: 0.26, diameterBottom: 0.56, height: 1.75, tessellation: 4 },
          this.scene,
        );
        shaft.position.y = 1.15;
        addPart(shaft, d.nation === 'mayans' ? this.stoneMat : this.stoneMat);

        const cap = MeshBuilder.CreateCylinder(
          `decor-cap-${d.id}`,
          { diameterTop: 0.02, diameterBottom: 0.32, height: 0.38, tessellation: 4 },
          this.scene,
        );
        cap.position.y = 2.2;
        addPart(cap, this.goldMat);
      }
    } else {
      // Grand monument: Triumphal Arch / Golden Sun Wheel / Dragon Ship Prow
      if (d.nation === 'mayans') {
        const wheel = MeshBuilder.CreateTorus(
          `decor-sun-${d.id}`,
          { diameter: 1.35, thickness: 0.22, tessellation: 18 },
          this.scene,
        );
        wheel.rotation.x = Math.PI / 2;
        wheel.position.y = 1.25;
        addPart(wheel, this.goldMat);
        const core = MeshBuilder.CreateSphere(`decor-core-${d.id}`, { diameter: 0.55, segments: 10 }, this.scene);
        core.position.y = 1.25;
        addPart(core, this.accentMat);
      } else if (d.nation === 'vikings') {
        const hull = MeshBuilder.CreateBox(`decor-prow-${d.id}`, { width: 1.4, height: 0.55, depth: 0.65 }, this.scene);
        hull.position.y = 0.65;
        addPart(hull, this.woodMat);
        const mast = MeshBuilder.CreateCylinder(`decor-mast-${d.id}`, { diameter: 0.14, height: 1.85, tessellation: 8 }, this.scene);
        mast.position.y = 1.5;
        addPart(mast, this.woodMat);
        const dragon = MeshBuilder.CreateSphere(`decor-dragon-${d.id}`, { diameter: 0.42, segments: 8 }, this.scene);
        dragon.position.set(0.72, 1.3, 0);
        addPart(dragon, this.goldMat);
      } else {
        // Roman / Trojan Triumphal Archway
        const leftP = MeshBuilder.CreateBox(`decor-lp-${d.id}`, { width: 0.38, height: 1.7, depth: 0.48 }, this.scene);
        leftP.position.set(-0.48, 1.1, 0);
        addPart(leftP, this.stoneMat);
        const rightP = MeshBuilder.CreateBox(`decor-rp-${d.id}`, { width: 0.38, height: 1.7, depth: 0.48 }, this.scene);
        rightP.position.set(0.48, 1.1, 0);
        addPart(rightP, this.stoneMat);
        const lintel = MeshBuilder.CreateBox(`decor-lintel-${d.id}`, { width: 1.48, height: 0.42, depth: 0.56 }, this.scene);
        lintel.position.set(0, 2.05, 0);
        addPart(lintel, this.stoneMat);
        const frieze = MeshBuilder.CreateBox(`decor-frieze-${d.id}`, { width: 1.2, height: 0.16, depth: 0.60 }, this.scene);
        frieze.position.set(0, 2.15, 0);
        addPart(frieze, this.goldMat);
      }
    }

    return root;
  }

  dispose(): void {
    for (const node of this.nodes.values()) {
      node.dispose(false, false);
    }
    this.nodes.clear();
    this.stoneMat.dispose();
    this.goldMat.dispose();
    this.woodMat.dispose();
    this.accentMat.dispose();
  }
}
