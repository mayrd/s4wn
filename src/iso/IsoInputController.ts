/**
 * S4WN v3 — Touch-First Isometric Input Controller
 *
 * Designed for effortless one-handed couch play on phones & tablets (plus desktop mouse):
 * - 1-finger drag: smooth camera pan with flick inertia
 * - 2-finger pinch: smooth zoom centered on pinch midpoint
 * - Tap (< 10px drag): smart contextual tap forwarded to IsoGameSession
 * - Road Paving drag: slides along tiles to preview & pave continuous cobblestone roads
 * - Desktop mouse wheel: smooth cursor-centered zoom
 */

import { IsoCamera } from './IsoCamera';

export interface IsoInputCallbacks {
  getElevation: (tx: number, ty: number) => number;
  isRoadDragActive: () => boolean;
  onTapTile: (tx: number, ty: number) => void;
  onHoverTile: (tx: number, ty: number) => void;
  onRoadDragStart: (tx: number, ty: number) => void;
  onRoadDragMove: (tx: number, ty: number) => void;
  onRoadDragEnd: (tx: number, ty: number) => void;
  onFirstInteraction?: () => void;
}

interface ActivePointer {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  lastTime: number;
  vx: number;
  vy: number;
}

export class IsoInputController {
  private pointers = new Map<number, ActivePointer>();
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private dragged = false;
  private roadDragging = false;
  private interacted = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private camera: IsoCamera,
    private cb: IsoInputCallbacks,
  ) {
    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  private getCanvasPoint(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.interacted) {
      this.interacted = true;
      this.cb.onFirstInteraction?.();
    }
    this.camera.stopInertia();
    const pt = this.getCanvasPoint(e);
    const now = performance.now();
    this.pointers.set(e.pointerId, {
      id: e.pointerId,
      x: pt.x,
      y: pt.y,
      startX: pt.x,
      startY: pt.y,
      lastTime: now,
      vx: 0,
      vy: 0,
    });

    if (this.pointers.size === 1) {
      this.dragged = false;
      if (this.cb.isRoadDragActive()) {
        this.roadDragging = true;
        const tile = this.camera.screenToTile(pt.x, pt.y, this.cb.getElevation);
        this.cb.onRoadDragStart(Math.round(tile.x), Math.round(tile.y));
      }
    } else if (this.pointers.size === 2) {
      this.roadDragging = false;
      this.dragged = true;
      const [a, b] = Array.from(this.pointers.values());
      this.pinchStartDist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      this.pinchStartZoom = this.camera.zoom;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const pt = this.getCanvasPoint(e);

    if (!this.pointers.has(e.pointerId)) {
      // Desktop hover preview
      if (e.pointerType === 'mouse') {
        const tile = this.camera.screenToTile(pt.x, pt.y, this.cb.getElevation);
        this.cb.onHoverTile(Math.round(tile.x), Math.round(tile.y));
      }
      return;
    }

    const p = this.pointers.get(e.pointerId)!;
    const now = performance.now();
    const dtSec = Math.max(0.008, (now - p.lastTime) / 1000);
    const dx = pt.x - p.x;
    const dy = pt.y - p.y;
    p.vx = dx / dtSec;
    p.vy = dy / dtSec;
    p.x = pt.x;
    p.y = pt.y;
    p.lastTime = now;

    if (this.pointers.size === 2) {
      const [a, b] = Array.from(this.pointers.values());
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      this.camera.zoomAtScreen(this.pinchStartZoom * (dist / this.pinchStartDist), midX, midY);
      return;
    }

    if (this.roadDragging) {
      const tile = this.camera.screenToTile(pt.x, pt.y, this.cb.getElevation);
      this.cb.onRoadDragMove(Math.round(tile.x), Math.round(tile.y));
      this.dragged = true;
      return;
    }

    if (Math.hypot(pt.x - p.startX, pt.y - p.startY) > 10) {
      this.dragged = true;
    }
    if (this.dragged) {
      this.camera.panByScreen(dx, dy);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);

    const pt = this.getCanvasPoint(e);
    if (this.roadDragging) {
      this.roadDragging = false;
      const tile = this.camera.screenToTile(pt.x, pt.y, this.cb.getElevation);
      this.cb.onRoadDragEnd(Math.round(tile.x), Math.round(tile.y));
      return;
    }

    if (!this.dragged && this.pointers.size === 0) {
      const tile = this.camera.screenToTile(pt.x, pt.y, this.cb.getElevation);
      this.cb.onTapTile(Math.round(tile.x), Math.round(tile.y));
    } else if (this.dragged && this.pointers.size === 0) {
      // Smooth couch scrolling inertia when releasing a flick
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 80) {
        this.camera.setInertia(Math.max(-1400, Math.min(1400, p.vx)), Math.max(-1400, Math.min(1400, p.vy)));
      }
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const pt = this.getCanvasPoint(e);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.camera.zoomAtScreen(this.camera.zoom * factor, pt.x, pt.y);
  };

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}
