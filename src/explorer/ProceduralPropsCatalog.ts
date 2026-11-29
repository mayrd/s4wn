/**
 * S4WN v2 — Procedural & World 3D Models Catalog for Asset Explorer
 *
 * Exposes every non-GLB 3D model rendered in-game (trees, bushes, rocks/stones,
 * foliage cards, scenic landmarks, wildlife, resource crates, scaffolding)
 * so developers and artists can inspect them on the Asset Explorer turntable.
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Texture,
  Color3,
  AbstractMesh,
} from '@babylonjs/core';
import { REQUIRED_ASSETS, versionedAssetUrl } from '../app/AssetManifest';
import { buildScaffoldingMesh } from '../rendering/AssetRegistry';
import { getResourceColor } from '../rendering/ResourceRenderer';
import { ResourceType } from '../economy/types';

export type ProceduralCategory = 'nature' | 'scenic' | 'wildlife' | 'props';

export interface ProceduralBuildResult {
  meshes: AbstractMesh[];
  disposables: Array<{ dispose(): void }>;
}

export interface ProceduralModelEntry {
  id: string;
  label: string;
  category: ProceduralCategory;
  build: (scene: Scene) => ProceduralBuildResult;
}

function makeMat(
  scene: Scene,
  name: string,
  color: Color3,
  opts?: { doubleSided?: boolean; emissive?: Color3; alpha?: number },
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color;
  mat.specularColor = Color3.Black();
  if (opts?.doubleSided) mat.backFaceCulling = false;
  if (opts?.emissive) mat.emissiveColor = opts.emissive;
  if (opts?.alpha !== undefined) mat.alpha = opts.alpha;
  return mat;
}

function buildCrossCard(
  scene: Scene,
  prefix: string,
  width: number,
  height: number,
  texUrl: string,
  tint: Color3,
  scale = 2.4,
): ProceduralBuildResult {
  const p1 = MeshBuilder.CreatePlane(`${prefix}-p1`, { width: width * scale, height: height * scale }, scene);
  const p2 = MeshBuilder.CreatePlane(`${prefix}-p2`, { width: width * scale, height: height * scale }, scene);
  p2.rotation.y = Math.PI / 2;
  const mesh = Mesh.MergeMeshes([p1, p2], true, true) ?? p1;
  mesh.position.y = (height * scale) / 2;

  const tex = new Texture(versionedAssetUrl(texUrl), scene);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;

  const mat = new StandardMaterial(`${prefix}-mat`, scene);
  mat.diffuseTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.diffuseColor = tint;
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;
  mesh.material = mat;

  return { meshes: [mesh], disposables: [mesh, mat, tex] };
}

export const PROCEDURAL_MODEL_CATALOG: ProceduralModelEntry[] = [
  // ── FOLIAGE CARDS & SKY (All 3D nature & scenic props are sculpted Blender GLBs) ──
  {
    id: 'env-grass-tuft',
    label: 'Meadow Grass Tuft',
    category: 'nature',
    build: (scene) =>
      buildCrossCard(scene, 'exp-grass', 0.68, 0.46, REQUIRED_ASSETS.foliage.grassTuft, new Color3(0.44, 0.76, 0.30)),
  },
  {
    id: 'env-woodland-fern',
    label: 'Woodland Fern',
    category: 'nature',
    build: (scene) =>
      buildCrossCard(scene, 'exp-fern', 0.78, 0.50, REQUIRED_ASSETS.foliage.fernFrond, new Color3(0.36, 0.68, 0.26)),
  },
  {
    id: 'env-flower-yellow',
    label: 'Wildflower (Buttercup)',
    category: 'nature',
    build: (scene) =>
      buildCrossCard(scene, 'exp-fly', 0.48, 0.44, REQUIRED_ASSETS.foliage.wildflower, new Color3(1.0, 0.88, 0.24), 2.8),
  },
  {
    id: 'env-flower-white',
    label: 'Wildflower (Daisy)',
    category: 'nature',
    build: (scene) =>
      buildCrossCard(scene, 'exp-flw', 0.46, 0.42, REQUIRED_ASSETS.foliage.wildflower, new Color3(0.98, 0.98, 0.94), 2.8),
  },
  {
    id: 'env-flower-red',
    label: 'Wildflower (Poppy)',
    category: 'nature',
    build: (scene) =>
      buildCrossCard(scene, 'exp-flr', 0.48, 0.44, REQUIRED_ASSETS.foliage.wildflower, new Color3(0.96, 0.30, 0.34), 2.8),
  },
  {
    id: 'env-sky-cloud',
    label: 'Sky Cloud',
    category: 'nature',
    build: (scene) => {
      const cloud = MeshBuilder.CreateSphere(
        'exp-cloud',
        { diameterX: 2.6, diameterY: 0.7, diameterZ: 1.8, segments: 5 },
        scene,
      );
      cloud.position.y = 1.1;
      const mat = makeMat(scene, 'exp-cloud-mat', new Color3(0.96, 0.97, 1.0), {
        emissive: new Color3(0.45, 0.48, 0.52),
      });
      cloud.material = mat;
      return { meshes: [cloud], disposables: [cloud, mat] };
    },
  },

  // ── GAMEPLAY PROPS: Resource Crates & Construction Scaffolding ─────
  {
    id: 'prop-resource-crates',
    label: 'Resource Crate Stack (2×2×2)',
    category: 'props',
    build: (scene) => {
      const sampleTypes = [
        ResourceType.Wood,
        ResourceType.Planks,
        ResourceType.Stone,
        ResourceType.Gold,
        ResourceType.Grain,
        ResourceType.Bread,
        ResourceType.IronIngots,
        ResourceType.Wine,
      ];
      const meshes: Mesh[] = [];
      const disposables: Array<{ dispose(): void }> = [];
      for (let i = 0; i < sampleTypes.length; i++) {
        const layer = Math.floor(i / 4);
        const inLayer = i % 4;
        const ox = ((inLayer % 2) - 0.5) * 0.52;
        const oz = (Math.floor(inLayer / 2) - 0.5) * 0.52;
        const box = MeshBuilder.CreateBox(`exp-crate-${i}`, { width: 0.44, height: 0.38, depth: 0.44 }, scene);
        box.position.set(ox, 0.20 + layer * 0.40, oz);
        const mat = makeMat(scene, `exp-crate-mat-${i}`, getResourceColor(sampleTypes[i]));
        box.material = mat;
        meshes.push(box);
        disposables.push(box, mat);
      }
      return { meshes, disposables };
    },
  },
  {
    id: 'prop-scaffolding',
    label: 'Construction Scaffolding',
    category: 'props',
    build: (scene) => {
      const root = buildScaffoldingMesh(scene, 'exp-scaffolding', 0.65);
      const meshes = root.getChildMeshes();
      return { meshes, disposables: [root] };
    },
  },

  // ── AMBIENT WILDLIFE ───────────────────────────────────────────────
  {
    id: 'wildlife-bird',
    label: 'Soaring Forest Bird',
    category: 'wildlife',
    build: (scene) => {
      const mat = makeMat(scene, 'exp-bird-mat', new Color3(0.24, 0.21, 0.19), {
        doubleSided: true,
        emissive: new Color3(0.08, 0.07, 0.06),
      });
      const lw = MeshBuilder.CreatePlane('exp-bird-lw', { width: 0.9, height: 0.38 }, scene);
      lw.rotation.set(Math.PI / 2, 0, 0.35);
      lw.position.set(-0.42, 0.95, 0);
      lw.material = mat;

      const rw = MeshBuilder.CreatePlane('exp-bird-rw', { width: 0.9, height: 0.38 }, scene);
      rw.rotation.set(Math.PI / 2, 0, -0.35);
      rw.position.set(0.42, 0.95, 0);
      rw.material = mat;

      return { meshes: [lw, rw], disposables: [lw, rw, mat] };
    },
  },
  {
    id: 'wildlife-butterfly',
    label: 'Meadow Butterfly',
    category: 'wildlife',
    build: (scene) => {
      const mat = makeMat(scene, 'exp-bf-mat', new Color3(0.98, 0.56, 0.14), {
        doubleSided: true,
        emissive: new Color3(0.28, 0.15, 0.04),
      });
      const lw = MeshBuilder.CreatePlane('exp-bf-lw', { width: 0.6, height: 0.44 }, scene);
      lw.rotation.set(Math.PI / 2, 0, 0.45);
      lw.position.set(-0.28, 0.95, 0);
      lw.material = mat;

      const rw = MeshBuilder.CreatePlane('exp-bf-rw', { width: 0.6, height: 0.44 }, scene);
      rw.rotation.set(Math.PI / 2, 0, -0.45);
      rw.position.set(0.28, 0.95, 0);
      rw.material = mat;

      return { meshes: [lw, rw], disposables: [lw, rw, mat] };
    },
  },
  {
    id: 'wildlife-firefly',
    label: 'Glowing Firefly',
    category: 'wildlife',
    build: (scene) => {
      const orb = MeshBuilder.CreatePolyhedron('exp-firefly', { type: 1, size: 0.25 }, scene);
      orb.position.y = 0.95;
      const mat = makeMat(scene, 'exp-ff-mat', new Color3(1.0, 0.94, 0.45), {
        emissive: new Color3(0.95, 0.85, 0.25),
      });
      orb.material = mat;
      return { meshes: [orb], disposables: [orb, mat] };
    },
  },
  {
    id: 'wildlife-fish',
    label: 'Silver Lake Fish',
    category: 'wildlife',
    build: (scene) => {
      const fish = MeshBuilder.CreateSphere(
        'exp-fish',
        { diameterX: 0.36, diameterY: 0.42, diameterZ: 1.08, segments: 6 },
        scene,
      );
      fish.position.y = 0.85;
      const mat = makeMat(scene, 'exp-fish-mat', new Color3(0.76, 0.86, 0.95), {
        emissive: new Color3(0.18, 0.22, 0.26),
      });
      fish.material = mat;
      return { meshes: [fish], disposables: [fish, mat] };
    },
  },
];
