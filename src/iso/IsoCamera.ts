/**
 * S4WN v3 — Touch-First Isometric 2D Camera
 *
 * Pure camera transform with smooth one-finger inertia panning, pinch zoom,
 * one-handed zoom rail support, and viewport culling bounds.
 */

import { getVisibleTileBounds, isoToTile, tileToIso, VisibleTileBounds } from './IsoProjection';

export class IsoCamera {
  /** World-space isometric pixel center currently at screen center. */
  public x = 0;
  public y = 0;
  /** Camera zoom factor (1.0 = 64x32 logical tiles, ideal on portrait phone screens). */
  public zoom = 1.05;

  public readonly minZoom = 0.5;
  public readonly maxZoom = 2.1;

  public viewportW = 390;
  public viewportH = 844;

  // Smooth flick inertia velocity in world px/sec
  private vx = 0;
  private vy = 0;

  // Smooth pan-to-target animation (e.g. alert jump or castle focus)
  private targetX: number | null = null;
  private targetY: number | null = null;

  setViewport(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
  }

  /** Snap or smoothly glide camera to a map tile (tx, ty). */
  focusTile(tx: number, ty: number, elevation = 0, instant = false): void {
    const pt = tileToIso(tx, ty, elevation);
    if (instant) {
      this.x = pt.x;
      this.y = pt.y;
      this.targetX = null;
      this.targetY = null;
      this.vx = 0;
      this.vy = 0;
    } else {
      this.targetX = pt.x;
      this.targetY = pt.y;
      this.vx = 0;
      this.vy = 0;
    }
  }

  /** Pan by screen-pixel delta (e.g., 1-finger drag). */
  panByScreen(dx: number, dy: number): void {
    this.targetX = null;
    this.targetY = null;
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
  }

  /** Record finger release velocity for smooth mobile couch scrolling. */
  setInertia(screenVx: number, screenVy: number): void {
    this.vx = -screenVx / this.zoom;
    this.vy = -screenVy / this.zoom;
  }

  stopInertia(): void {
    this.vx = 0;
    this.vy = 0;
  }

  /** Zoom centered on a screen pixel coordinate (e.g., pinch midpoint or cursor). */
  zoomAtScreen(newZoom: number, screenX: number, screenY: number): void {
    const clamped = Math.max(this.minZoom, Math.min(this.maxZoom, newZoom));
    if (Math.abs(clamped - this.zoom) < 0.0001) return;

    const before = this.screenToWorld(screenX, screenY);
    this.zoom = clamped;
    const after = this.screenToWorld(screenX, screenY);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
  }

  setZoomCentered(newZoom: number): void {
    this.zoomAtScreen(newZoom, this.viewportW * 0.5, this.viewportH * 0.5);
  }

  /** Advance inertia and smooth focus glides each animation frame. */
  update(dt: number, mapWidth: number, mapHeight: number): void {
    if (this.targetX !== null && this.targetY !== null) {
      const k = Math.min(1, dt * 10);
      this.x += (this.targetX - this.x) * k;
      this.y += (this.targetY - this.y) * k;
      if (Math.hypot(this.targetX - this.x, this.targetY - this.y) < 1.5) {
        this.x = this.targetX;
        this.y = this.targetY;
        this.targetX = null;
        this.targetY = null;
      }
    } else if (Math.abs(this.vx) > 2 || Math.abs(this.vy) > 2) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      const damp = Math.pow(0.08, dt);
      this.vx *= damp;
      this.vy *= damp;
    }

    // Clamp camera within generous map diamond bounds
    const top = tileToIso(0, 0);
    const bot = tileToIso(mapWidth, mapHeight);
    const left = tileToIso(0, mapHeight);
    const right = tileToIso(mapWidth, 0);
    this.x = Math.max(left.x, Math.min(right.x, this.x));
    this.y = Math.max(top.y - 64, Math.min(bot.y + 64, this.y));
  }

  screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return {
      x: (screenX - this.viewportW * 0.5) / this.zoom + this.x,
      y: (screenY - this.viewportH * 0.5) / this.zoom + this.y,
    };
  }

  worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
    return {
      x: (worldX - this.x) * this.zoom + this.viewportW * 0.5,
      y: (worldY - this.y) * this.zoom + this.viewportH * 0.5,
    };
  }

  screenToTile(
    screenX: number,
    screenY: number,
    getElevation?: (tx: number, ty: number) => number,
  ): { x: number; y: number } {
    const w = this.screenToWorld(screenX, screenY);
    return isoToTile(w.x, w.y, getElevation);
  }

  getVisibleBounds(mapWidth: number, mapHeight: number): VisibleTileBounds {
    const tl = this.screenToWorld(0, 0);
    const br = this.screenToWorld(this.viewportW, this.viewportH);
    return getVisibleTileBounds(tl.x, tl.y, br.x, br.y, mapWidth, mapHeight, 9);
  }
}
