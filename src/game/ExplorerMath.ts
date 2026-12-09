/**
 * S4WN v2 — Pure Asset Explorer Math & Articulated Joint Helpers (Babylon-free)
 *
 * - Matches both canonical Blender 4.0 Wuselfaktor rig joint names
 *   (J_HipL/R, J_ShoulderL/R, J_Torso, J_Head) and legacy rig names (leg_l/r, arm_l/r).
 * - Computes bounding-box camera framing so towering Castles never clip at the roof
 *   while tiny carried Resource wares fill the turntable cleanly.
 */

export type ArticulatedJointKey =
  | 'leg_l'
  | 'leg_r'
  | 'arm_l'
  | 'arm_r'
  | 'torso'
  | 'head'
  | 'wheel_l'
  | 'wheel_r'
  | 'siege_arm';

export interface ExplorerCameraFraming {
  radius: number;
  targetY: number;
}

/**
 * Match a glTF TransformNode / Mesh name to a canonical articulated rig slot.
 * Prefers TransformNode joint names (e.g. `J_HipL`, `J_ShoulderR`, `J_WheelL`, `J_Arm`)
 * while remaining backward-compatible with legacy `leg_l` / `arm_l` names.
 */
export function matchArticulatedJointKey(nodeName: string): ArticulatedJointKey | null {
  const lower = nodeName.toLowerCase();
  if (lower.includes('j_hipl') || lower.includes('leg_l')) return 'leg_l';
  if (lower.includes('j_hipr') || lower.includes('leg_r')) return 'leg_r';
  if (lower.includes('j_shoulderl') || lower.includes('arm_l')) return 'arm_l';
  if (lower.includes('j_shoulderr') || lower.includes('arm_r')) return 'arm_r';
  if (lower.includes('j_wheell')) return 'wheel_l';
  if (lower.includes('j_wheelr')) return 'wheel_r';
  if (lower.includes('j_arm')) return 'siege_arm';
  if (lower.includes('j_torso') || lower === 'torso' || lower.endsWith('_torso')) return 'torso';
  if (lower.includes('j_head') || lower === 'head' || lower.endsWith('_head')) return 'head';
  return null;
}

/**
 * Compute optimal ArcRotateCamera radius and target height from a model's world bounding box.
 */
export function computeExplorerCameraFraming(
  minY: number,
  maxY: number,
  halfExtentX: number,
  halfExtentZ: number,
  isBuildingDemo: boolean,
): ExplorerCameraFraming {
  const clampedMinY = Math.max(minY, 0);
  const clampedMaxY = Math.max(maxY, clampedMinY + 0.25);
  const height = clampedMaxY - clampedMinY;
  const halfH = height * 0.5;
  const diagRadius = Math.hypot(
    Math.max(halfExtentX, 0.2),
    halfH,
    Math.max(halfExtentZ, 0.2),
  );

  // Building production dioramas need extra room for the exterior worker & stockpile
  const multiplier = isBuildingDemo ? 2.95 : 2.65;
  const minRadius = isBuildingDemo ? 7.4 : 2.2;
  const maxRadius = isBuildingDemo ? 16.5 : 13.5;

  const radius = Math.min(maxRadius, Math.max(minRadius, diagRadius * multiplier));
  const targetY = clampedMinY + height * (isBuildingDemo ? 0.44 : 0.48);
  return {
    radius: Number(radius.toFixed(2)),
    targetY: Number(targetY.toFixed(2)),
  };
}
