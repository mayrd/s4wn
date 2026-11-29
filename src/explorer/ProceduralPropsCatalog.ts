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
  // ── NATURE: Trees, Bushes, Foliage & Stones ────────────────────────
  {
    id: 'env-pine-tree',
    label: 'Pine Tree (3-Tier Conifer)',
    category: 'nature',
    build: (scene) => {
      const trunk = MeshBuilder.CreateCylinder(
        'exp-pine-trunk',
        { diameterTop: 0.14, diameterBottom: 0.24, height: 0.78, tessellation: 5 },
        scene,
      );
      trunk.position.y = 0.39;
      const trunkMat = makeMat(scene, 'exp-pine-trunk-mat', new Color3(0.40, 0.25, 0.13));
      trunk.material = trunkMat;

      const c1 = MeshBuilder.CreateCylinder('exp-pine-c1', { diameterTop: 0.18, diameterBottom: 1.15, height: 0.88, tessellation: 5 }, scene);
      c1.position.y = 0.92;
      const c2 = MeshBuilder.CreateCylinder('exp-pine-c2', { diameterTop: 0.14, diameterBottom: 0.92, height: 0.78, tessellation: 5 }, scene);
      c2.position.y = 1.44;
      const c3 = MeshBuilder.CreateCylinder('exp-pine-c3', { diameterTop: 0, diameterBottom: 0.66, height: 0.68, tessellation: 5 }, scene);
      c3.position.y = 1.90;
      const canopy = Mesh.MergeMeshes([c1, c2, c3], true, true) ?? c1;
      const canopyMat = makeMat(scene, 'exp-pine-canopy-mat', new Color3(0.18, 0.44, 0.16));
      canopy.material = canopyMat;

      return { meshes: [trunk, canopy], disposables: [trunk, canopy, trunkMat, canopyMat] };
    },
  },
  {
    id: 'env-oak-tree',
    label: 'Oak Tree (Broadleaf)',
    category: 'nature',
    build: (scene) => {
      const trunk = MeshBuilder.CreateCylinder(
        'exp-oak-trunk',
        { diameterTop: 0.20, diameterBottom: 0.30, height: 0.92, tessellation: 5 },
        scene,
      );
      trunk.position.y = 0.46;
      const trunkMat = makeMat(scene, 'exp-oak-trunk-mat', new Color3(0.45, 0.29, 0.16));
      trunk.material = trunkMat;

      const crown = MeshBuilder.CreateIcoSphere('exp-oak-crown', { radius: 0.72, subdivisions: 0 }, scene);
      crown.scaling.set(1.15, 0.92, 1.15);
      crown.position.y = 1.32;
      const crownMat = makeMat(scene, 'exp-oak-crown-mat', new Color3(0.28, 0.56, 0.20));
      crown.material = crownMat;

      return { meshes: [trunk, crown], disposables: [trunk, crown, trunkMat, crownMat] };
    },
  },
  {
    id: 'env-meadow-bush',
    label: 'Meadow Bush',
    category: 'nature',
    build: (scene) => {
      const bush = MeshBuilder.CreateIcoSphere('exp-bush', { radius: 0.65, subdivisions: 0 }, scene);
      bush.scaling.set(1.15, 0.78, 1.0);
      bush.position.y = 0.45;
      const mat = makeMat(scene, 'exp-bush-mat', new Color3(0.22, 0.48, 0.18));
      bush.material = mat;
      return { meshes: [bush], disposables: [bush, mat] };
    },
  },
  {
    id: 'env-mountain-stone',
    label: 'Mountain Boulder / Stone',
    category: 'nature',
    build: (scene) => {
      const rock = MeshBuilder.CreatePolyhedron('exp-rock', { type: 1, size: 0.72 }, scene);
      rock.scaling.set(1.0, 0.72, 0.9);
      rock.position.y = 0.48;
      const mat = makeMat(scene, 'exp-rock-mat', new Color3(0.48, 0.47, 0.45));
      rock.material = mat;
      return { meshes: [rock], disposables: [rock, mat] };
    },
  },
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
    id: 'env-shore-reeds',
    label: 'Shoreline Reeds',
    category: 'nature',
    build: (scene) => {
      const mat = makeMat(scene, 'exp-reeds-mat', new Color3(0.44, 0.54, 0.22));
      const parts: Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const r = MeshBuilder.CreateCylinder(
          `exp-reed-${i}`,
          { diameterTop: 0.05, diameterBottom: 0.11, height: 1.2 + (i % 2) * 0.25, tessellation: 4 },
          scene,
        );
        r.position.set(Math.cos(ang) * 0.22, 0.6, Math.sin(ang) * 0.22);
        r.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.1;
        r.material = mat;
        parts.push(r);
      }
      return { meshes: parts, disposables: [...parts, mat] };
    },
  },
  {
    id: 'env-desert-cactus',
    label: 'Desert Cactus',
    category: 'nature',
    build: (scene) => {
      const cactus = MeshBuilder.CreateCylinder(
        'exp-cactus',
        { diameter: 0.36, height: 1.45, tessellation: 5 },
        scene,
      );
      cactus.position.y = 0.72;
      const mat = makeMat(scene, 'exp-cactus-mat', new Color3(0.22, 0.54, 0.24));
      cactus.material = mat;
      return { meshes: [cactus], disposables: [cactus, mat] };
    },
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

  // ── SCENIC LANDMARKS & STORY PROPS ─────────────────────────────────
  {
    id: 'scenic-stone-bridge',
    label: 'Stone Arched Bridge',
    category: 'scenic',
    build: (scene) => {
      const stoneMat = makeMat(scene, 'exp-bridge-stone', new Color3(0.68, 0.64, 0.58));
      const cobbleMat = makeMat(scene, 'exp-bridge-cobble', new Color3(0.56, 0.52, 0.46));
      const len = 3.2;
      const meshes: Mesh[] = [];

      const deck = MeshBuilder.CreateBox('exp-bridge-deck', { width: 1.6, height: 0.2, depth: len }, scene);
      deck.position.y = 0.14;
      deck.material = cobbleMat;
      meshes.push(deck);

      for (const side of [-1, 1]) {
        const wall = MeshBuilder.CreateBox(`exp-bridge-wall-${side}`, { width: 0.18, height: 0.4, depth: len }, scene);
        wall.position.set(side * 0.76, 0.32, 0);
        wall.material = stoneMat;
        meshes.push(wall);

        for (const end of [-1, 1]) {
          const post = MeshBuilder.CreateBox(`exp-bridge-post-${side}-${end}`, { width: 0.28, height: 0.56, depth: 0.28 }, scene);
          post.position.set(side * 0.76, 0.38, end * (len * 0.46));
          post.material = stoneMat;
          meshes.push(post);
        }
      }
      return { meshes, disposables: [...meshes, stoneMat, cobbleMat] };
    },
  },
  {
    id: 'scenic-fallen-log',
    label: 'Fallen Mossy Log',
    category: 'scenic',
    build: (scene) => {
      const log = MeshBuilder.CreateCylinder('exp-log', { diameter: 0.42, height: 2.1, tessellation: 6 }, scene);
      log.rotation.z = Math.PI / 2;
      log.position.y = 0.22;
      const mat = makeMat(scene, 'exp-log-mat', new Color3(0.36, 0.24, 0.14));
      log.material = mat;
      return { meshes: [log], disposables: [log, mat] };
    },
  },
  {
    id: 'scenic-fairy-mushroom',
    label: 'Fairy Mushroom',
    category: 'scenic',
    build: (scene) => {
      const stem = MeshBuilder.CreateCylinder('exp-mush-stem', { diameter: 0.22, height: 0.55, tessellation: 6 }, scene);
      stem.position.y = 0.28;
      const stemMat = makeMat(scene, 'exp-mush-stem-mat', new Color3(0.95, 0.92, 0.84));
      stem.material = stemMat;

      const cap = MeshBuilder.CreateCylinder('exp-mush-cap', { diameterTop: 0.14, diameterBottom: 0.78, height: 0.36, tessellation: 8 }, scene);
      cap.position.y = 0.62;
      const capMat = makeMat(scene, 'exp-mush-cap-mat', new Color3(0.88, 0.20, 0.20));
      cap.material = capMat;

      return { meshes: [stem, cap], disposables: [stem, cap, stemMat, capMat] };
    },
  },
  {
    id: 'scenic-ancient-ruin',
    label: 'Ancient Ruin Column',
    category: 'scenic',
    build: (scene) => {
      const col = MeshBuilder.CreateCylinder('exp-ruin', { diameter: 0.52, height: 1.8, tessellation: 8 }, scene);
      col.position.y = 0.9;
      const mat = makeMat(scene, 'exp-ruin-mat', new Color3(0.76, 0.73, 0.66));
      col.material = mat;
      return { meshes: [col], disposables: [col, mat] };
    },
  },
  {
    id: 'scenic-wheat-crop',
    label: 'Farm Wheat Crop',
    category: 'scenic',
    build: (scene) => {
      const p1 = MeshBuilder.CreatePlane('exp-crop-p1', { width: 1.3, height: 1.1 }, scene);
      const p2 = MeshBuilder.CreatePlane('exp-crop-p2', { width: 1.3, height: 1.1 }, scene);
      p2.rotation.y = Math.PI / 2;
      const mesh = Mesh.MergeMeshes([p1, p2], true, true) ?? p1;
      mesh.position.y = 0.55;
      const mat = makeMat(scene, 'exp-crop-mat', new Color3(0.88, 0.74, 0.22), { doubleSided: true });
      mesh.material = mat;
      return { meshes: [mesh], disposables: [mesh, mat] };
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
