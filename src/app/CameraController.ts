/**
 * S4WN v2 — RTS Camera Controller
 *
 * Classic isometric ArcRotateCamera with smooth WASD/Arrow panning,
 * right-mouse-button drag panning, middle-mouse/Q/E rotation,
 * wheel zoom, and strict map-bounds clamping.
 */

import { Scene, ArcRotateCamera, Vector3 } from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import {
  clampCameraXZ,
  computeKeyboardPan,
  computePinchZoomRadius,
  computeScreenDragPan,
  computeTwoFingerDelta,
  TouchPoint,
} from '../game/CameraMath';

const RIGHT_DRAG_THRESHOLD_PX = 5;
const TOUCH_DRAG_THRESHOLD_PX = 10;

export class CameraController {
  public readonly camera: ArcRotateCamera;
  private keys = new Set<string>();
  private rightDragStart: { x: number; y: number } | null = null;
  private rightDragLast: { x: number; y: number } | null = null;
  private isRightDragging = false;
  private activeTouches = new Map<number, TouchPoint>();
  private singleTouchStart: TouchPoint | null = null;
  private isSingleTouchPanning = false;

  private onKeyDown: (e: KeyboardEvent) => void;
  private onKeyUp: (e: KeyboardEvent) => void;
  private onPointerDown: (e: PointerEvent) => void;
  private onPointerMove: (e: PointerEvent) => void;
  private onPointerUp: (e: PointerEvent) => void;
  private onWindowBlur: () => void;

  constructor(
    scene: Scene,
    private canvas: HTMLCanvasElement,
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
    // Restrict Babylon pointer orbit to middle-mouse drag so left-drag is RTS box-select
    // and right-drag is custom ground-plane RTS camera panning.
    const pointers = this.camera.inputs.attached.pointers as { buttons?: number[] } | undefined;
    if (pointers) {
      pointers.buttons = [1];
    }
    this.camera.lowerRadiusLimit = 6;
    this.camera.upperRadiusLimit = 85;
    this.camera.lowerBetaLimit = 0.32;
    this.camera.upperBetaLimit = 1.25;
    this.camera.wheelPrecision = 10;
    this.camera.panningSensibility = 0; // Custom ground-plane pan via right-drag & WASD/arrows
    scene.activeCamera = this.camera;

    this.onKeyDown = (e: KeyboardEvent) => {
      this.keys.add(e.code);
    };
    this.onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    this.onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activeTouches.size === 1) {
          this.singleTouchStart = { x: e.clientX, y: e.clientY };
          this.isSingleTouchPanning = false;
        } else {
          this.singleTouchStart = null;
          this.isSingleTouchPanning = false;
        }
        return;
      }
      if (e.button !== 2) return;
      this.rightDragStart = { x: e.clientX, y: e.clientY };
      this.rightDragLast = { x: e.clientX, y: e.clientY };
      this.isRightDragging = false;
    };

    this.onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && this.activeTouches.has(e.pointerId)) {
        const curPt: TouchPoint = { x: e.clientX, y: e.clientY };
        if (this.activeTouches.size >= 2) {
          const entries = Array.from(this.activeTouches.entries());
          const prevA = entries[0][1];
          const prevB = entries[1][1];
          const curA = entries[0][0] === e.pointerId ? curPt : prevA;
          const curB = entries[1][0] === e.pointerId ? curPt : prevB;
          const { dx, dy, prevDist, curDist } = computeTwoFingerDelta(prevA, prevB, curA, curB);
          this.camera.radius = computePinchZoomRadius(
            this.camera.radius,
            prevDist,
            curDist,
            this.camera.lowerRadiusLimit ?? 6,
            this.camera.upperRadiusLimit ?? 85,
          );
          const target = this.camera.target;
          const next = computeScreenDragPan(
            target.x,
            target.z,
            this.camera.alpha,
            this.camera.radius,
            dx,
            dy,
            this.map.width,
            this.map.height,
          );
          this.camera.setTarget(new Vector3(next.x, this.map.getHeightAt(next.x, next.z), next.z));
          this.activeTouches.set(e.pointerId, curPt);
          return;
        }

        const prev = this.activeTouches.get(e.pointerId)!;
        if (!this.isSingleTouchPanning && this.singleTouchStart) {
          if (Math.hypot(curPt.x - this.singleTouchStart.x, curPt.y - this.singleTouchStart.y) < TOUCH_DRAG_THRESHOLD_PX) {
            return;
          }
          this.isSingleTouchPanning = true;
        }
        if (this.isSingleTouchPanning) {
          const dx = curPt.x - prev.x;
          const dy = curPt.y - prev.y;
          const target = this.camera.target;
          const next = computeScreenDragPan(
            target.x,
            target.z,
            this.camera.alpha,
            this.camera.radius,
            dx,
            dy,
            this.map.width,
            this.map.height,
          );
          this.camera.setTarget(new Vector3(next.x, this.map.getHeightAt(next.x, next.z), next.z));
        }
        this.activeTouches.set(e.pointerId, curPt);
        return;
      }

      if (!this.rightDragLast || !this.rightDragStart) return;
      // If the right mouse button is no longer pressed (e.g., released outside window), stop dragging
      if ((e.buttons & 2) === 0) {
        this.endRightDrag();
        return;
      }

      if (!this.isRightDragging) {
        const totalDist = Math.hypot(e.clientX - this.rightDragStart.x, e.clientY - this.rightDragStart.y);
        if (totalDist < RIGHT_DRAG_THRESHOLD_PX) return;
        this.isRightDragging = true;
        this.canvas.style.cursor = 'grabbing';
      }

      const dx = e.clientX - this.rightDragLast.x;
      const dy = e.clientY - this.rightDragLast.y;
      this.rightDragLast = { x: e.clientX, y: e.clientY };

      const target = this.camera.target;
      const next = computeScreenDragPan(
        target.x,
        target.z,
        this.camera.alpha,
        this.camera.radius,
        dx,
        dy,
        this.map.width,
        this.map.height,
      );
      this.camera.setTarget(new Vector3(next.x, this.map.getHeightAt(next.x, next.z), next.z));
    };

    this.onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        this.activeTouches.delete(e.pointerId);
        if (this.activeTouches.size === 0) {
          this.singleTouchStart = null;
          this.isSingleTouchPanning = false;
        }
        return;
      }
      if (e.button === 2) {
        this.endRightDrag();
      }
    };

    this.onWindowBlur = () => {
      this.keys.clear();
      this.activeTouches.clear();
      this.singleTouchStart = null;
      this.isSingleTouchPanning = false;
      this.endRightDrag();
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private endRightDrag(): void {
    this.rightDragStart = null;
    this.rightDragLast = null;
    if (this.isRightDragging) {
      this.isRightDragging = false;
      this.canvas.style.cursor = '';
    }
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
      const target = this.camera.target;
      const next = computeKeyboardPan(
        target.x,
        target.z,
        this.camera.alpha,
        forward,
        right,
        speed,
        this.map.width,
        this.map.height,
      );
      this.camera.setTarget(new Vector3(next.x, this.map.getHeightAt(next.x, next.z), next.z));
    }
  }

  focusOn(x: number, z: number): void {
    const clamped = clampCameraXZ(x, z, this.map.width, this.map.height);
    this.camera.setTarget(new Vector3(clamped.x, this.map.getHeightAt(clamped.x, clamped.z), clamped.z));
  }

  getTargetXZ(): { x: number; z: number } {
    return { x: this.camera.target.x, z: this.camera.target.z };
  }

  getRadius(): number {
    return this.camera.radius;
  }

  dispose(): void {
    this.endRightDrag();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.camera.dispose();
  }
}
