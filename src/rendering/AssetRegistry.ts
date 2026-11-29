/**
 * S4WN v2 — Asset Registry & Stylized Procedural 3D Builders
 *
 * Single source of truth for all runtime asset URLs (validated at build time)
 * and distinct low-poly procedural Roman meshes (swappable 1:1 with GLBs later).
 */

import {
  Scene,
  TransformNode,
  MeshBuilder,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';
import { BuildingType } from '../economy/types';
import { UnitKind } from '../game/types';

export { REQUIRED_ASSETS } from '../app/AssetManifest';

export function getTeamColor(ownerId: number): Color3 {
  if (ownerId === 2) return new Color3(0.22, 0.45, 0.85); // Enemy cobalt
  return new Color3(0.78, 0.18, 0.18); // Roman crimson
}

/**
 * Build a distinct stylized Roman building silhouette at local origin (0, 0, 0).
 * All sub-meshes carry entity metadata on the root TransformNode for picking.
 */
export function buildProceduralBuilding(
  scene: Scene,
  kind: BuildingType,
  ownerId: number,
  namePrefix: string,
): TransformNode {
  const root = new TransformNode(namePrefix, scene);
  const teamColor = getTeamColor(ownerId);

  const stoneMat = makeMat(scene, `${namePrefix}-stone`, new Color3(0.76, 0.72, 0.65));
  const woodMat = makeMat(scene, `${namePrefix}-wood`, new Color3(0.52, 0.34, 0.19));
  const roofMat = makeMat(scene, `${namePrefix}-roof`, new Color3(0.68, 0.28, 0.18));
  const thatchMat = makeMat(scene, `${namePrefix}-thatch`, new Color3(0.78, 0.66, 0.35));
  const teamMat = makeMat(scene, `${namePrefix}-team`, teamColor);
  const darkMat = makeMat(scene, `${namePrefix}-dark`, new Color3(0.18, 0.18, 0.2));

  switch (kind) {
    case BuildingType.Castle:
    case BuildingType.Fortress: {
      const keep = MeshBuilder.CreateBox(`${namePrefix}-keep`, { width: 2.4, height: 2.0, depth: 2.4 }, scene);
      keep.position.y = 1.0;
      keep.material = stoneMat;
      keep.parent = root;

      const offsets = [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]];
      for (let i = 0; i < offsets.length; i++) {
        const [ox, oz] = offsets[i];
        const tower = MeshBuilder.CreateCylinder(`${namePrefix}-tw-${i}`, { diameter: 0.75, height: 2.8, tessellation: 8 }, scene);
        tower.position.set(ox, 1.4, oz);
        tower.material = stoneMat;
        tower.parent = root;

        const cap = MeshBuilder.CreateCylinder(`${namePrefix}-cap-${i}`, { diameterTop: 0, diameterBottom: 0.95, height: 0.7, tessellation: 8 }, scene);
        cap.position.set(ox, 3.15, oz);
        cap.material = roofMat;
        cap.parent = root;
      }
      addFlag(scene, root, namePrefix, 0, 2.2, 0, teamMat);
      break;
    }

    case BuildingType.GuardTower: {
      const shaft = MeshBuilder.CreateCylinder(`${namePrefix}-shaft`, { diameter: 1.1, height: 2.6, tessellation: 8 }, scene);
      shaft.position.y = 1.3;
      shaft.material = stoneMat;
      shaft.parent = root;

      const crown = MeshBuilder.CreateBox(`${namePrefix}-crown`, { width: 1.35, height: 0.45, depth: 1.35 }, scene);
      crown.position.y = 2.7;
      crown.material = stoneMat;
      crown.parent = root;

      addFlag(scene, root, namePrefix, 0, 2.9, 0, teamMat);
      break;
    }

    case BuildingType.Barracks: {
      const hall = MeshBuilder.CreateBox(`${namePrefix}-hall`, { width: 2.2, height: 1.3, depth: 1.6 }, scene);
      hall.position.y = 0.65;
      hall.material = stoneMat;
      hall.parent = root;

      const roof = MeshBuilder.CreateBox(`${namePrefix}-roof`, { width: 2.4, height: 0.35, depth: 1.8 }, scene);
      roof.position.y = 1.45;
      roof.material = roofMat;
      roof.parent = root;

      addFlag(scene, root, namePrefix, 0.8, 1.6, 0.5, teamMat);
      break;
    }

    case BuildingType.Woodcutter:
    case BuildingType.Forester:
    case BuildingType.Sawmill: {
      const body = MeshBuilder.CreateBox(`${namePrefix}-body`, { width: 1.6, height: 1.0, depth: 1.4 }, scene);
      body.position.y = 0.5;
      body.material = woodMat;
      body.parent = root;

      const roof = MeshBuilder.CreateCylinder(`${namePrefix}-roof`, { diameterTop: 0, diameterBottom: 2.1, height: 0.9, tessellation: 4 }, scene);
      roof.position.y = 1.45;
      roof.rotation.y = Math.PI / 4;
      roof.material = kind === BuildingType.Sawmill ? roofMat : thatchMat;
      roof.parent = root;

      const log = MeshBuilder.CreateCylinder(`${namePrefix}-log`, { diameter: 0.25, height: 1.1, tessellation: 6 }, scene);
      log.rotation.z = Math.PI / 2;
      log.position.set(0, 0.15, 0.95);
      log.material = woodMat;
      log.parent = root;
      break;
    }

    case BuildingType.Farm:
    case BuildingType.Mill:
    case BuildingType.Bakery: {
      const body = MeshBuilder.CreateBox(`${namePrefix}-body`, { width: 1.7, height: 1.1, depth: 1.5 }, scene);
      body.position.y = 0.55;
      body.material = stoneMat;
      body.parent = root;

      const roof = MeshBuilder.CreateCylinder(`${namePrefix}-roof`, { diameterTop: 0, diameterBottom: 2.2, height: 0.9, tessellation: 4 }, scene);
      roof.position.y = 1.55;
      roof.rotation.y = Math.PI / 4;
      roof.material = kind === BuildingType.Bakery ? roofMat : thatchMat;
      roof.parent = root;

      if (kind === BuildingType.Mill) {
        const sail = MeshBuilder.CreateBox(`${namePrefix}-sail`, { width: 0.12, height: 1.8, depth: 0.25 }, scene);
        sail.position.set(0, 1.3, 0.85);
        sail.rotation.z = Math.PI / 4;
        sail.material = woodMat;
        sail.parent = root;
      } else if (kind === BuildingType.Bakery) {
        const chimney = MeshBuilder.CreateBox(`${namePrefix}-chimney`, { width: 0.35, height: 1.0, depth: 0.35 }, scene);
        chimney.position.set(0.5, 1.8, -0.3);
        chimney.material = stoneMat;
        chimney.parent = root;
      }
      break;
    }

    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine: {
      const frame = MeshBuilder.CreateBox(`${namePrefix}-frame`, { width: 1.5, height: 1.2, depth: 1.2 }, scene);
      frame.position.y = 0.6;
      frame.material = woodMat;
      frame.parent = root;

      const entrance = MeshBuilder.CreateBox(`${namePrefix}-shaft`, { width: 0.85, height: 0.85, depth: 0.2 }, scene);
      entrance.position.set(0, 0.45, 0.55);
      entrance.material = darkMat;
      entrance.parent = root;
      break;
    }

    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
    case BuildingType.Weaponsmith:
    case BuildingType.Toolsmith: {
      const forge = MeshBuilder.CreateBox(`${namePrefix}-forge`, { width: 1.7, height: 1.1, depth: 1.5 }, scene);
      forge.position.y = 0.55;
      forge.material = stoneMat;
      forge.parent = root;

      const stack = MeshBuilder.CreateCylinder(`${namePrefix}-stack`, { diameterTop: 0.35, diameterBottom: 0.55, height: 1.7, tessellation: 8 }, scene);
      stack.position.set(-0.45, 1.4, -0.35);
      stack.material = darkMat;
      stack.parent = root;

      const roof = MeshBuilder.CreateBox(`${namePrefix}-roof`, { width: 1.85, height: 0.25, depth: 1.65 }, scene);
      roof.position.y = 1.22;
      roof.material = roofMat;
      roof.parent = root;
      break;
    }

    default: {
      const body = MeshBuilder.CreateBox(`${namePrefix}-body`, { width: 1.5, height: 1.0, depth: 1.5 }, scene);
      body.position.y = 0.5;
      body.material = stoneMat;
      body.parent = root;

      const roof = MeshBuilder.CreateCylinder(`${namePrefix}-roof`, { diameterTop: 0, diameterBottom: 2.0, height: 0.8, tessellation: 4 }, scene);
      roof.position.y = 1.4;
      roof.rotation.y = Math.PI / 4;
      roof.material = roofMat;
      roof.parent = root;
      break;
    }
  }

  return root;
}

/**
 * Build a 4-stage progressive medieval construction site:
 * - Stage 0 (0-25%): Graded earth pad, stone corner footings, timber & stone material piles, corner stakes
 * - Stage 1 (25-50%): Vertical timber frame posts, horizontal crossbeams, plank work platform
 * - Stage 2 (50-75%): Rising masonry plinth & plaster walls, diagonal scaffold braces, builder crane arm
 * - Stage 3 (75-99%): Full walls, pitched triangular roof rafters & partial roof tiles ready for completion
 */
export function buildScaffoldingMesh(scene: Scene, namePrefix: string, progress: number): TransformNode {
  const root = new TransformNode(namePrefix, scene);
  const woodMat = makeMat(scene, `${namePrefix}-pole`, new Color3(0.56, 0.39, 0.21));
  const darkWoodMat = makeMat(scene, `${namePrefix}-dwood`, new Color3(0.40, 0.26, 0.14));
  const stoneMat = makeMat(scene, `${namePrefix}-stone`, new Color3(0.55, 0.53, 0.49));
  const dirtMat = makeMat(scene, `${namePrefix}-dirt`, new Color3(0.46, 0.37, 0.26));

  // Stage 0+: Leveled earthen construction pad + stone corner footings + stacked materials
  const pad = MeshBuilder.CreateBox(`${namePrefix}-pad`, { width: 2.1, height: 0.08, depth: 2.1 }, scene);
  pad.position.y = 0.04;
  pad.material = dirtMat;
  pad.parent = root;

  const corners = [[-0.82, -0.82], [0.82, -0.82], [-0.82, 0.82], [0.82, 0.82]];
  const postH = progress < 0.25 ? 0.55 : progress < 0.5 ? 1.25 : 1.75;
  for (let i = 0; i < corners.length; i++) {
    const [cx, cz] = corners[i];
    const footing = MeshBuilder.CreateBox(`${namePrefix}-foot-${i}`, { width: 0.26, height: 0.16, depth: 0.26 }, scene);
    footing.position.set(cx, 0.08, cz);
    footing.material = stoneMat;
    footing.parent = root;

    const pole = MeshBuilder.CreateBox(`${namePrefix}-p-${i}`, { width: 0.11, height: postH, depth: 0.11 }, scene);
    pole.position.set(cx, postH / 2 + 0.08, cz);
    pole.material = woodMat;
    pole.parent = root;
  }

  // Material stockpile beside site (disappears once mostly built)
  if (progress < 0.8) {
    const logs = MeshBuilder.CreateBox(`${namePrefix}-pile`, { width: 0.55, height: 0.22, depth: 0.28 }, scene);
    logs.position.set(-1.15, 0.12, 0.45);
    logs.material = darkWoodMat;
    logs.parent = root;
  }

  // Stage 1+: Timber frame crossbeams & scaffold plank walkway
  if (progress >= 0.25) {
    for (const z of [-0.82, 0.82]) {
      const beam = MeshBuilder.CreateBox(`${namePrefix}-bx-${z}`, { width: 1.75, height: 0.09, depth: 0.09 }, scene);
      beam.position.set(0, 0.95, z);
      beam.material = darkWoodMat;
      beam.parent = root;
    }
    for (const x of [-0.82, 0.82]) {
      const beam = MeshBuilder.CreateBox(`${namePrefix}-bz-${x}`, { width: 0.09, height: 0.09, depth: 1.75 }, scene);
      beam.position.set(x, 0.95, 0);
      beam.material = darkWoodMat;
      beam.parent = root;
    }
    const deck = MeshBuilder.CreateBox(`${namePrefix}-deck`, { width: 1.8, height: 0.06, depth: 0.34 }, scene);
    deck.position.set(0, 0.98, 0.92);
    deck.material = woodMat;
    deck.parent = root;
  }

  // Stage 2+: Rising stone plinth + plaster walls + wooden builder crane jib
  if (progress >= 0.5) {
    const wallH = progress >= 0.75 ? 1.15 : 0.68;
    const plasterMat = makeMat(scene, `${namePrefix}-wall`, new Color3(0.78, 0.72, 0.61));
    const plinth = MeshBuilder.CreateBox(`${namePrefix}-plinth`, { width: 1.56, height: 0.28, depth: 1.56 }, scene);
    plinth.position.y = 0.22;
    plinth.material = stoneMat;
    plinth.parent = root;

    const walls = MeshBuilder.CreateBox(`${namePrefix}-walls`, { width: 1.48, height: wallH, depth: 1.48 }, scene);
    walls.position.y = 0.36 + wallH / 2;
    walls.material = plasterMat;
    walls.parent = root;

    const crane = MeshBuilder.CreateBox(`${namePrefix}-crane`, { width: 0.09, height: 0.09, depth: 1.15 }, scene);
    crane.position.set(0.82, postH + 0.12, 0.35);
    crane.rotation.x = -0.35;
    crane.material = darkWoodMat;
    crane.parent = root;
  }

  // Stage 3: Pitched triangular roof rafters & partial terracotta roof framing
  if (progress >= 0.75) {
    const roofMat = makeMat(scene, `${namePrefix}-roof`, new Color3(0.68, 0.33, 0.22));
    for (const z of [-0.62, 0, 0.62]) {
      const rafterL = MeshBuilder.CreateBox(`${namePrefix}-rl-${z}`, { width: 1.05, height: 0.08, depth: 0.08 }, scene);
      rafterL.position.set(-0.42, 1.78, z);
      rafterL.rotation.z = 0.58;
      rafterL.material = darkWoodMat;
      rafterL.parent = root;

      const rafterR = MeshBuilder.CreateBox(`${namePrefix}-rr-${z}`, { width: 1.05, height: 0.08, depth: 0.08 }, scene);
      rafterR.position.set(0.42, 1.78, z);
      rafterR.rotation.z = -0.58;
      rafterR.material = darkWoodMat;
      rafterR.parent = root;
    }
    const partialSlope = MeshBuilder.CreateBox(`${namePrefix}-roofpanel`, { width: 1.0, height: 0.07, depth: 0.9 }, scene);
    partialSlope.position.set(-0.44, 1.84, -0.2);
    partialSlope.rotation.z = 0.58;
    partialSlope.material = roofMat;
    partialSlope.parent = root;
  }

  return root;
}

/** Build a stylized Roman unit silhouette at local origin (0, 0, 0). */
export function buildProceduralUnit(
  scene: Scene,
  kind: UnitKind,
  ownerId: number,
  namePrefix: string,
): TransformNode {
  const root = new TransformNode(namePrefix, scene);
  const teamColor = getTeamColor(ownerId);
  const tunicMat = makeMat(scene, `${namePrefix}-tunic`, kind === UnitKind.Settler || kind === UnitKind.Worker ? new Color3(0.82, 0.76, 0.62) : teamColor);
  const skinMat = makeMat(scene, `${namePrefix}-skin`, new Color3(0.92, 0.76, 0.62));
  const metalMat = makeMat(scene, `${namePrefix}-metal`, new Color3(0.75, 0.78, 0.82));

  // Torso
  const torso = MeshBuilder.CreateCylinder(`${namePrefix}-torso`, { diameterTop: 0.34, diameterBottom: 0.44, height: 0.68, tessellation: 8 }, scene);
  torso.position.y = 0.42;
  torso.material = tunicMat;
  torso.parent = root;

  // Head
  const head = MeshBuilder.CreateSphere(`${namePrefix}-head`, { diameter: 0.32, segments: 8 }, scene);
  head.position.y = 0.92;
  head.material = skinMat;
  head.parent = root;

  if (kind === UnitKind.Swordsman) {
    // Roman shield (scutum) + sword + helmet crest
    const shield = MeshBuilder.CreateBox(`${namePrefix}-shield`, { width: 0.1, height: 0.55, depth: 0.36 }, scene);
    shield.position.set(-0.26, 0.5, 0.14);
    shield.material = makeMat(scene, `${namePrefix}-shmat`, teamColor);
    shield.parent = root;

    const sword = MeshBuilder.CreateBox(`${namePrefix}-sword`, { width: 0.07, height: 0.52, depth: 0.07 }, scene);
    sword.position.set(0.26, 0.55, 0.18);
    sword.rotation.x = Math.PI / 4;
    sword.material = metalMat;
    sword.parent = root;

    const crest = MeshBuilder.CreateBox(`${namePrefix}-crest`, { width: 0.08, height: 0.16, depth: 0.32 }, scene);
    crest.position.y = 1.12;
    crest.material = makeMat(scene, `${namePrefix}-crestmat`, teamColor);
    crest.parent = root;
  } else if (kind === UnitKind.Bowman) {
    const bow = MeshBuilder.CreateBox(`${namePrefix}-bow`, { width: 0.06, height: 0.72, depth: 0.14 }, scene);
    bow.position.set(0.24, 0.58, 0.18);
    bow.material = makeMat(scene, `${namePrefix}-bowmat`, new Color3(0.55, 0.35, 0.18));
    bow.parent = root;
  } else if (kind === UnitKind.Pioneer) {
    addFlag(scene, root, namePrefix, 0.25, 0.35, 0, makeMat(scene, `${namePrefix}-pflag`, teamColor), 0.9);
  }

  return root;
}

function addFlag(
  scene: Scene,
  parent: TransformNode,
  prefix: string,
  x: number,
  y: number,
  z: number,
  mat: StandardMaterial,
  height = 1.0,
): void {
  const pole = MeshBuilder.CreateCylinder(`${prefix}-pole`, { diameter: 0.06, height, tessellation: 6 }, scene);
  pole.parent = parent;
  pole.position.set(x, y + height / 2, z);
  pole.material = makeMat(scene, `${prefix}-polemat`, new Color3(0.35, 0.25, 0.15));

  const cloth = MeshBuilder.CreateBox(`${prefix}-flag`, { width: 0.45, height: 0.26, depth: 0.04 }, scene);
  cloth.parent = parent;
  cloth.position.set(x + 0.22, y + height - 0.15, z);
  cloth.material = mat;
}

function makeMat(scene: Scene, name: string, color: Color3): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color;
  mat.specularColor = new Color3(0.08, 0.08, 0.08);
  return mat;
}
