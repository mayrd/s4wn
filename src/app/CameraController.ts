/**
 * S4WN v2 — RTS Camera Controller
 *
 * Classic isometric ArcRotateCamera with smooth WASD/Arrow panning,
 * Q/E rotation, wheel zoom, and strict map-bounds clamping.
 */

import { Scene, ArcRotateCamera, Vector3 } from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';

export class CameraController {
  public readonly camera: ArcRotateCamera;
  private keys = new Set<string>();
  private onKeyDown: (e: KeyboardEvent) => void;
  private onKeyUp: (e: KeyboardEvent) => void;

  constructor(
    scene: Scene,
    canvas: HTMLCanvasElement,
    private map: GameMap,
    startX: number,
    startZ: number,
  ) {
    this.camera = new ArcRotateCamera(
      'rts-camera',
      Math.PI / 4,
      0.62, // ~35 deg classic isometric angle
      36,
      new Vector3(startX, map.getHeightAt(startX, startZ), startZ),
      scene,
    );
    this.camera.attachControl(canvas, true);
    // Disable default arrow-key camera orbit so arrows pan the RTS camera cleanly
    this.camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    // Restrict pointer orbit to middle-mouse drag so left-drag is reserved for RTS box-select
    const pointers = this.camera.inputs.attached.pointers as { buttons?: number[] } | undefined;
    if (pointers) {
      pointers.buttons = [1];
    }
    this.camera.lowerRadiusLimit = 12;
    this.camera.upperRadiusLimit = 85;
    this.camera.lowerBetaLimit = 0.35;
    this.camera.upperBetaLimit = 1.15;
    this.camera.wheelPrecision = 8;
    this.camera.panningSensibility = 0; // Use WASD/arrows + middle-drag or minimap
    scene.activeCamera = this.camera;

    this.onKeyDown = (e: KeyboardEvent) => {
      this.keys.add(e.code);
    };
    this.onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  update(dt: number): void {
    const speed = (14 + this.camera.radius * 0.45) * dt;
    let forward = 0;
    let right = 0;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) right -= 1;

    if (this.keys.has('KeyQ')) this.camera.alpha -= 1.4 * dt;
    if (this.keys.has('KeyE')) this.camera.alpha += 1.4 * dt;

    if (forward !== 0 || right !== 0) {
      // Project camera forward/right onto the XZ plane
      const fx = -Math.cos(this.camera.alpha);
      const fz = -Math.sin(this.camera.alpha);
      const rx = -fz;
      const rz = fx;

      const target = this.camera.target;
      const nx = Math.max(4, Math.min(this.map.width - 5, target.x + (fx * forward + rx * right) * speed));
      const nz = Math.max(4, Math.min(this.map.height - 5, target.z + (fz * forward + rz * right) * speed));
      this.camera.setTarget(new Vector3(nx, this.map.getHeightAt(nx, nz), nz));
    }
  }

  focusOn(x: number, z: number): void {
    const cx = Math.max(4, Math.min(this.map.width - 5, x));
    const cz = Math.max(4, Math.min(this.map.height - 5, z));
    this.camera.setTarget(new Vector3(cx, this.map.getHeightAt(cx, cz), cz));
  }

  getTargetXZ(): { x: number; z: number } {
    return { x: this.camera.target.x, z: this.camera.target.z };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.camera.dispose();
  }
}
