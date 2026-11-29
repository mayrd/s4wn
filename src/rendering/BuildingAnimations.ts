/**
 * S4WN v2 — Per-Building Living 3D Mechanism Animations
 *
 * Attaches iconic Settlers-IV animated props to completed buildings and drives
 * them smoothly at 60 FPS:
 * - Mill: rotating 4-sail windmill rotor
 * - Sawmill: reciprocating vertical timber saw blade
 * - Smelters, Smiths, Bakery, Foundry, Powder Mill: pulsing glowing furnace oven
 * - Mines: spinning wooden shaft hoist wheel
 * - Waterworks: turning wooden waterwheel
 * - Apiary: orbiting golden honeybees
 * - Castles, Fortresses, Towers, Barracks: fluttering faction banner flag
 * - Temples, Sanctuaries, Runestone, Observatory: floating glowing divine brazier
 */

import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';
import { BuildingType } from '../economy/types';
import { BuildingSocketMap } from '../game/BuildingSockets';

export interface BuildingAnimRig {
  kind: BuildingType;
  spinNode?: TransformNode;
  spinAxis?: 'x' | 'y' | 'z';
  spinSpeed?: number;
  reciprocateNode?: Mesh;
  reciprocateBaseY?: number;
  furnaceMat?: StandardMaterial;
  furnaceMesh?: Mesh;
  bannerMesh?: Mesh;
  orbitNode?: TransformNode;
  floatMesh?: Mesh;
  floatBaseY?: number;
}

const FURNACE_BUILDINGS = new Set<BuildingType>([
  BuildingType.Smelter,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
  BuildingType.Weaponsmith,
  BuildingType.Toolsmith,
  BuildingType.WeaponFoundry,
  BuildingType.Bakery,
  BuildingType.PowderMill,
  BuildingType.MeadMaker,
  BuildingType.Distillery,
]);

const MINE_BUILDINGS = new Set<BuildingType>([
  BuildingType.Mine,
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.SulfurMine,
]);

const MILITARY_BANNER_BUILDINGS = new Set<BuildingType>([
  BuildingType.Castle,
  BuildingType.Fortress,
  BuildingType.GuardTower,
  BuildingType.Barracks,
  BuildingType.DarkFortress,
  BuildingType.DemonGate,
]);

const SACRED_BUILDINGS = new Set<BuildingType>([
  BuildingType.SmallTemple,
  BuildingType.LargeTemple,
  BuildingType.DarkTemple,
  BuildingType.Runestone,
  BuildingType.Observatory,
  BuildingType.TempleOfBacchus,
  BuildingType.TempleOfChac,
  BuildingType.SanctuaryOfMinerva,
  BuildingType.SanctuaryOfVulcan,
  BuildingType.SanctuaryOfOdin,
  BuildingType.SanctuaryOfThor,
  BuildingType.SanctuaryOfFreya,
  BuildingType.SanctuaryOfKukulkan,
  BuildingType.SanctuaryOfQuetzalcoatl,
  BuildingType.SanctuaryOfHuitzilopochtli,
  BuildingType.SanctuaryOfArtemis,
  BuildingType.SanctuaryOfPoseidon,
  BuildingType.SanctuaryOfApollo,
  BuildingType.SanctuaryOfMorbus,
  BuildingType.SanctuaryOfPestilence,
]);

function makeMat(scene: Scene, name: string, color: Color3, emissive?: Color3): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = color;
  mat.specularColor = Color3.Black();
  if (emissive) {
    mat.emissiveColor = emissive;
    mat.disableLighting = true;
  }
  return mat;
}

/** Attach building-specific animated 3D mechanisms to a completed building node. */
export function attachBuildingAnimation(
  kind: BuildingType,
  ownerId: number,
  parent: TransformNode,
  prefix: string,
  scene: Scene,
  sockets?: BuildingSocketMap,
): BuildingAnimRig | null {
  // 1. Mill — Rotating 4-sail windmill rotor
  if (kind === BuildingType.Mill) {
    const rotor = new TransformNode(`${prefix}-mill-rotor`, scene);
    rotor.parent = parent;
    const rp = sockets?.rotor;
    rotor.position.set(rp ? rp.x : 0, rp ? rp.y : 2.48, rp ? rp.z : 1.06);

    const woodMat = makeMat(scene, `${prefix}-mill-wood`, new Color3(0.46, 0.29, 0.14));
    const sailMat = makeMat(scene, `${prefix}-mill-sail`, new Color3(0.95, 0.91, 0.80));
    sailMat.backFaceCulling = false;

    const hub = MeshBuilder.CreateCylinder(`${prefix}-hub`, { diameter: 0.22, height: 0.22, tessellation: 8 }, scene);
    hub.rotation.x = Math.PI / 2;
    hub.material = woodMat;
    hub.isPickable = false;
    hub.parent = rotor;

    for (let i = 0; i < 4; i++) {
      const armPivot = new TransformNode(`${prefix}-arm-${i}`, scene);
      armPivot.parent = rotor;
      armPivot.rotation.z = (i * Math.PI) / 2;

      const spar = MeshBuilder.CreateBox(`${prefix}-spar-${i}`, { width: 0.06, height: 1.05, depth: 0.05 }, scene);
      spar.position.y = 0.54;
      spar.material = woodMat;
      spar.isPickable = false;
      spar.parent = armPivot;

      const cloth = MeshBuilder.CreateBox(`${prefix}-sail-${i}`, { width: 0.28, height: 0.78, depth: 0.02 }, scene);
      cloth.position.set(0.14, 0.62, 0.02);
      cloth.material = sailMat;
      cloth.isPickable = false;
      cloth.parent = armPivot;
    }

    return { kind, spinNode: rotor, spinAxis: 'z', spinSpeed: 1.45 };
  }

  // 2. Sawmill — Reciprocating vertical timber saw blade
  if (kind === BuildingType.Sawmill) {
    const steelMat = makeMat(scene, `${prefix}-saw-steel`, new Color3(0.76, 0.80, 0.86));
    const woodMat = makeMat(scene, `${prefix}-saw-wood`, new Color3(0.48, 0.30, 0.14));
    const sp = sockets?.saw;
    const sx = sp ? sp.x : 0.96;
    const sy = sp ? sp.y : 0.56;
    const sz = sp ? sp.z : 0.15;

    const frame = MeshBuilder.CreateBox(`${prefix}-saw-frame`, { width: 0.10, height: 0.95, depth: 0.65 }, scene);
    frame.position.set(sx, sy - 0.06, sz);
    frame.material = woodMat;
    frame.isPickable = false;
    frame.parent = parent;

    const blade = MeshBuilder.CreateBox(`${prefix}-saw-blade`, { width: 0.04, height: 0.58, depth: 0.20 }, scene);
    blade.position.set(sx, sy, sz);
    blade.material = steelMat;
    blade.isPickable = false;
    blade.parent = parent;

    return { kind, reciprocateNode: blade, reciprocateBaseY: sy };
  }

  // 3. Smelters, Smiths, Bakery, Foundry — Pulsing glowing furnace oven
  if (FURNACE_BUILDINGS.has(kind)) {
    const furnaceMat = makeMat(
      scene,
      `${prefix}-furnace-mat`,
      new Color3(1.0, 0.42, 0.08),
      new Color3(1.0, 0.48, 0.10),
    );
    furnaceMat.alpha = 0.92;

    const hp = sockets?.hearth;
    const hearth = MeshBuilder.CreateBox(`${prefix}-furnace-glow`, { width: 0.44, height: 0.34, depth: 0.14 }, scene);
    hearth.position.set(hp ? hp.x : 0.48, hp ? hp.y : 0.36, hp ? hp.z : 0.88);
    hearth.material = furnaceMat;
    hearth.isPickable = false;
    hearth.parent = parent;

    return { kind, furnaceMat, furnaceMesh: hearth };
  }

  // 4. Mines — Spinning wooden shaft hoist wheel
  if (MINE_BUILDINGS.has(kind)) {
    const wheel = new TransformNode(`${prefix}-mine-wheel`, scene);
    wheel.parent = parent;
    wheel.position.set(0, 1.38, 0.58);

    const woodMat = makeMat(scene, `${prefix}-mine-wood`, new Color3(0.44, 0.28, 0.14));
    const rim = MeshBuilder.CreateTorus(`${prefix}-rim`, { diameter: 0.72, thickness: 0.07, tessellation: 14 }, scene);
    rim.rotation.x = Math.PI / 2;
    rim.material = woodMat;
    rim.isPickable = false;
    rim.parent = wheel;

    for (let i = 0; i < 3; i++) {
      const spoke = MeshBuilder.CreateBox(`${prefix}-spoke-${i}`, { width: 0.06, height: 0.68, depth: 0.06 }, scene);
      spoke.rotation.z = (i * Math.PI) / 3;
      spoke.material = woodMat;
      spoke.isPickable = false;
      spoke.parent = wheel;
    }

    return { kind, spinNode: wheel, spinAxis: 'z', spinSpeed: 1.8 };
  }

  // 5. Waterworks — Turning wooden waterwheel
  if (kind === BuildingType.Waterworks) {
    const wheel = new TransformNode(`${prefix}-water-wheel`, scene);
    wheel.parent = parent;
    wheel.position.set(0.95, 0.55, 0);

    const woodMat = makeMat(scene, `${prefix}-ww-wood`, new Color3(0.42, 0.27, 0.14));
    const rim = MeshBuilder.CreateTorus(`${prefix}-ww-rim`, { diameter: 0.92, thickness: 0.08, tessellation: 14 }, scene);
    rim.rotation.y = Math.PI / 2;
    rim.material = woodMat;
    rim.isPickable = false;
    rim.parent = wheel;

    for (let i = 0; i < 6; i++) {
      const paddle = MeshBuilder.CreateBox(`${prefix}-paddle-${i}`, { width: 0.22, height: 0.10, depth: 0.04 }, scene);
      const a = (i / 6) * Math.PI * 2;
      paddle.position.set(0, Math.cos(a) * 0.46, Math.sin(a) * 0.46);
      paddle.rotation.x = a;
      paddle.material = woodMat;
      paddle.isPickable = false;
      paddle.parent = wheel;
    }

    return { kind, spinNode: wheel, spinAxis: 'x', spinSpeed: 1.6 };
  }

  // 6. Apiary — Orbiting golden honeybees
  if (kind === BuildingType.Apiary) {
    const swarm = new TransformNode(`${prefix}-bees`, scene);
    swarm.parent = parent;
    swarm.position.set(0, 0.85, 0.65);
    const beeMat = makeMat(scene, `${prefix}-bee-mat`, new Color3(1.0, 0.85, 0.16), new Color3(0.85, 0.68, 0.10));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const bee = MeshBuilder.CreateSphere(`${prefix}-bee-${i}`, { diameter: 0.08, segments: 4 }, scene);
      bee.position.set(Math.cos(a) * 0.55, Math.sin(a * 2) * 0.18, Math.sin(a) * 0.45);
      bee.material = beeMat;
      bee.isPickable = false;
      bee.parent = swarm;
    }
    return { kind, orbitNode: swarm };
  }

  // 7. Military & Castles — Fluttering faction banner flag
  if (MILITARY_BANNER_BUILDINGS.has(kind)) {
    const isTall =
      kind === BuildingType.Castle ||
      kind === BuildingType.Fortress ||
      kind === BuildingType.DarkFortress;
    const bp = sockets?.banner;
    const bx = bp ? bp.x : 0;
    const poleY = bp ? bp.y : isTall ? 2.85 : 2.15;
    const bz = bp ? bp.z : 0;
    const poleMat = makeMat(scene, `${prefix}-pole`, new Color3(0.45, 0.30, 0.16));
    const flagCol = ownerId === 2 ? new Color3(0.22, 0.48, 0.90) : new Color3(0.86, 0.22, 0.18);
    const flagMat = makeMat(scene, `${prefix}-flag-mat`, flagCol);
    flagMat.backFaceCulling = false;

    const pole = MeshBuilder.CreateCylinder(`${prefix}-pole`, { diameter: 0.05, height: 0.95, tessellation: 6 }, scene);
    pole.position.set(bx, poleY, bz);
    pole.material = poleMat;
    pole.isPickable = false;
    pole.parent = parent;

    const flag = MeshBuilder.CreatePlane(`${prefix}-flag`, { width: 0.58, height: 0.34 }, scene);
    flag.position.set(bx + 0.29, poleY + 0.26, bz);
    flag.material = flagMat;
    flag.isPickable = false;
    flag.parent = parent;

    return { kind, bannerMesh: flag };
  }

  // 8. Sacred Temples & Sanctuaries — Floating glowing divine brazier/crystal
  if (SACRED_BUILDINGS.has(kind)) {
    const isDark = kind === BuildingType.DarkTemple || kind === BuildingType.SanctuaryOfMorbus || kind === BuildingType.SanctuaryOfPestilence;
    const col = isDark ? new Color3(0.75, 0.30, 1.0) : new Color3(1.0, 0.85, 0.32);
    const orbMat = makeMat(scene, `${prefix}-orb-mat`, col, col);
    const orb = MeshBuilder.CreatePolyhedron(`${prefix}-orb`, { type: 1, size: 0.24 }, scene);
    orb.position.set(0, 2.25, 0);
    orb.material = orbMat;
    orb.isPickable = false;
    orb.parent = parent;

    return { kind, floatMesh: orb, floatBaseY: 2.25 };
  }

  return null;
}

/** Update a building's 3D animation rig at 60 FPS. */
export function updateBuildingAnimation(
  rig: BuildingAnimRig,
  dt: number,
  timeSec: number,
  isActive: boolean,
  workerInside: boolean,
  phaseSeed: number,
): void {
  const activityMult = isActive ? (workerInside ? 1.0 : 0.6) : 0.12;

  if (rig.spinNode && rig.spinAxis && rig.spinSpeed) {
    const delta = dt * rig.spinSpeed * activityMult;
    if (rig.spinAxis === 'x') rig.spinNode.rotation.x += delta;
    else if (rig.spinAxis === 'y') rig.spinNode.rotation.y += delta;
    else rig.spinNode.rotation.z += delta;
  }

  if (rig.reciprocateNode && rig.reciprocateBaseY !== undefined) {
    const amp = isActive ? 0.22 : 0.0;
    rig.reciprocateNode.position.y = rig.reciprocateBaseY + Math.sin(timeSec * 12.0 + phaseSeed) * amp;
  }

  if (rig.furnaceMat && rig.furnaceMesh) {
    rig.furnaceMesh.isVisible = isActive;
    if (isActive) {
      const flicker = 0.72 + Math.sin(timeSec * 14.0 + phaseSeed) * 0.18 + Math.cos(timeSec * 23.0) * 0.10;
      const boost = workerInside ? 1.15 : 0.85;
      rig.furnaceMat.emissiveColor.set(
        Math.min(1, 1.0 * flicker * boost),
        Math.min(1, 0.45 * flicker * boost),
        Math.min(1, 0.08 * flicker),
      );
    }
  }

  if (rig.bannerMesh) {
    rig.bannerMesh.rotation.y = Math.sin(timeSec * 3.8 + phaseSeed) * 0.28;
    rig.bannerMesh.rotation.z = Math.cos(timeSec * 2.6 + phaseSeed) * 0.06;
  }

  if (rig.orbitNode) {
    rig.orbitNode.rotation.y += dt * (isActive ? 2.6 : 0.8);
    rig.orbitNode.position.y = 0.85 + Math.sin(timeSec * 4.2 + phaseSeed) * 0.12;
  }

  if (rig.floatMesh && rig.floatBaseY !== undefined) {
    rig.floatMesh.rotation.y += dt * 1.4;
    rig.floatMesh.position.y = rig.floatBaseY + Math.sin(timeSec * 2.5 + phaseSeed) * 0.18;
  }
}
