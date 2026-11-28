/**
 * S4WN v2 — Pure RTS Camera Pan Math (Babylon-free)
 *
 * Computes ground-plane XZ camera target movement for both keyboard panning
 * (WASD / Arrow keys) and right-mouse-button drag panning, with strict
 * map-bounds clamping.
 */

export interface CameraXZ {
  x: number;
  z: number;
}

export const CAMERA_BOUNDS_MIN = 4;

export function clampCameraXZ(x: number, z: number, mapWidth: number, mapHeight: number): CameraXZ {
  const maxX = Math.max(CAMERA_BOUNDS_MIN, mapWidth - 5);
  const maxZ = Math.max(CAMERA_BOUNDS_MIN, mapHeight - 5);
  return {
    x: Math.max(CAMERA_BOUNDS_MIN, Math.min(maxX, x)),
    z: Math.max(CAMERA_BOUNDS_MIN, Math.min(maxZ, z)),
  };
}

/**
 * Ground-plane unit basis vectors for Babylon's left-handed ArcRotateCamera.
 * Forward points from camera toward target on XZ; Right = Up(0,1,0) × Forward.
 */
export function getCameraGroundBasis(alpha: number): { fx: number; fz: number; rx: number; rz: number } {
  const fx = -Math.cos(alpha);
  const fz = -Math.sin(alpha);
  // Left-handed Cross((0, 1, 0), (fx, 0, fz)) = (fz, 0, -fx)
  const rx = fz;
  const rz = -fx;
  return { fx, fz, rx, rz };
}

/**
 * Computes the next clamped XZ target for WASD / Arrow keyboard panning.
 */
export function computeKeyboardPan(
  curX: number,
  curZ: number,
  alpha: number,
  forward: number,
  right: number,
  distance: number,
  mapWidth: number,
  mapHeight: number,
): CameraXZ {
  if (forward === 0 && right === 0) return { x: curX, z: curZ };
  const { fx, fz, rx, rz } = getCameraGroundBasis(alpha);
  return clampCameraXZ(
    curX + (fx * forward + rx * right) * distance,
    curZ + (fz * forward + rz * right) * distance,
    mapWidth,
    mapHeight,
  );
}

/**
 * Computes the next clamped XZ target when dragging the ground with the right mouse button.
 * Dragging the mouse right (+dx) pulls the map right (camera moves left: -right).
 * Dragging the mouse down (+dy) pulls the map down (camera moves forward/up: +forward).
 */
export function computeScreenDragPan(
  curX: number,
  curZ: number,
  alpha: number,
  radius: number,
  dxScreen: number,
  dyScreen: number,
  mapWidth: number,
  mapHeight: number,
  sensitivity = 0.0022,
): CameraXZ {
  if (dxScreen === 0 && dyScreen === 0) return { x: curX, z: curZ };
  const { fx, fz, rx, rz } = getCameraGroundBasis(alpha);
  const scale = Math.max(6, radius) * sensitivity;
  const worldDx = (-rx * dxScreen + fx * dyScreen) * scale;
  const worldDz = (-rz * dxScreen + fz * dyScreen) * scale;
  return clampCameraXZ(curX + worldDx, curZ + worldDz, mapWidth, mapHeight);
}
