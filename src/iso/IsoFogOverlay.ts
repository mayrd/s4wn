/**
 * S4WN v3 — Smooth GPU-Filtered Rounded Fog-of-War Overlay (PixiJS 8)
 *
 * Replaces hard per-tile fog diamonds with two composited half-res offscreen
 * canvases uploaded to a single GPU-bilinear-filtered PixiJS Sprite:
 * - Unexplored abyss (`#111e2a`) carved by a smoothed `(w*2)×(h*2)` explored field
 *   plus live elevated vision circles.
 * - Explored shroud (`rgba(14, 26, 40, 0.46)`) carved by smooth 2:1 elliptical radial
 *   gradients centered on 60 FPS interpolated unit and building positions.
 */

import { CanvasSource, Sprite, Texture } from 'pixi.js';
import type { GameLoop } from '../game/GameLoop';
import {
  buildSmoothedExploredField,
  collectLiveVisionCircles,
  projectVisionCircleToCanvas,
} from './IsoFogMath';
import type { IsoCamera } from './IsoCamera';
import { ISO_HALF_H, ISO_HALF_W } from './IsoProjection';
import type { IsoTerrainHeightfield } from './IsoTerrainHeight';

export class IsoFogOverlay {
  public readonly sprite: Sprite;

  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private shroudCanvas: HTMLCanvasElement;
  private shroudCtx: CanvasRenderingContext2D;
  private exploredCanvas: HTMLCanvasElement;
  private exploredCtx: CanvasRenderingContext2D;
  private fogSource: CanvasSource;
  private fogTexture: Texture;

  private exploredMapRef: GameLoop['map'] | null = null;
  private exploredHash = -1;
  private exploredW = 0;
  private exploredH = 0;
  private lastW = 320;
  private lastH = 180;

  constructor() {
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = this.lastW;
    this.fogCanvas.height = this.lastH;
    this.fogCtx = this.fogCanvas.getContext('2d')!;

    this.shroudCanvas = document.createElement('canvas');
    this.shroudCanvas.width = this.lastW;
    this.shroudCanvas.height = this.lastH;
    this.shroudCtx = this.shroudCanvas.getContext('2d')!;

    this.exploredCanvas = document.createElement('canvas');
    this.exploredCanvas.width = 2;
    this.exploredCanvas.height = 2;
    this.exploredCtx = this.exploredCanvas.getContext('2d')!;

    this.fogSource = new CanvasSource({
      resource: this.fogCanvas,
      scaleMode: 'linear',
    });
    this.fogTexture = new Texture({ source: this.fogSource, dynamic: true });

    this.sprite = new Sprite(this.fogTexture);
    this.sprite.eventMode = 'none';
    this.sprite.visible = false;
  }

  private ensureSize(screenW: number, screenH: number): void {
    const cw = Math.max(160, Math.min(640, Math.round(screenW * 0.5)));
    const ch = Math.max(160, Math.min(640, Math.round(screenH * 0.5)));
    if (cw === this.lastW && ch === this.lastH) return;
    this.lastW = cw;
    this.lastH = ch;
    this.fogCanvas.width = cw;
    this.fogCanvas.height = ch;
    this.shroudCanvas.width = cw;
    this.shroudCanvas.height = ch;
    this.fogSource.resize(cw, ch);
    this.fogTexture.update();
  }

  private computeExploredHash(map: GameLoop['map']): number {
    let h = 2166136261 >>> 0;
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        h ^= map.isExplored(x, y) ? 1 : 0;
        h = Math.imul(h, 16777619) >>> 0;
      }
    }
    return h;
  }

  private refreshExploredCanvas(map: GameLoop['map']): void {
    const hash = this.computeExploredHash(map);
    if (
      this.exploredMapRef === map &&
      this.exploredHash === hash &&
      this.exploredW === map.width &&
      this.exploredH === map.height
    ) {
      return;
    }
    this.exploredMapRef = map;
    this.exploredHash = hash;
    this.exploredW = map.width;
    this.exploredH = map.height;

    const field = buildSmoothedExploredField(map);
    if (this.exploredCanvas.width !== field.width || this.exploredCanvas.height !== field.height) {
      this.exploredCanvas.width = field.width;
      this.exploredCanvas.height = field.height;
    }
    const img = this.exploredCtx.createImageData(field.width, field.height);
    const px = img.data;
    for (let i = 0; i < field.data.length; i++) {
      const idx = i * 4;
      px[idx] = 255;
      px[idx + 1] = 255;
      px[idx + 2] = 255;
      px[idx + 3] = Math.round(field.data[i] * 255);
    }
    this.exploredCtx.putImageData(img, 0, 0);
  }

  update(
    loop: GameLoop,
    hf: IsoTerrainHeightfield,
    camera: IsoCamera,
    screenW: number,
    screenH: number,
    unitRenderPositions?: ReadonlyMap<number, { renderX: number; renderY: number }>,
  ): void {
    if (loop.state.showFullMap || screenW <= 0 || screenH <= 0) {
      this.sprite.visible = false;
      return;
    }

    this.sprite.visible = true;
    this.ensureSize(screenW, screenH);
    this.sprite.position.set(0, 0);
    this.sprite.width = screenW;
    this.sprite.height = screenH;

    const cw = this.lastW;
    const ch = this.lastH;
    const scaleX = cw / screenW;
    const scaleY = ch / screenH;
    const fogCtx = this.fogCtx;
    const shroudCtx = this.shroudCtx;

    this.refreshExploredCanvas(loop.map);
    const circles = collectLiveVisionCircles(loop, loop.localPlayerId, unitRenderPositions);

    // 1. Unexplored abyss carved smoothly by the blurred explored field + live elevated vision circles
    fogCtx.globalCompositeOperation = 'source-over';
    fogCtx.fillStyle = '#111e2a';
    fogCtx.fillRect(0, 0, cw, ch);

    fogCtx.globalCompositeOperation = 'destination-out';
    fogCtx.save();
    // Map explored-canvas coordinate (mx, my) -> tile (mx * 0.5, my * 0.5) -> viewport fog canvas px.
    const a = 0.5 * ISO_HALF_W * camera.zoom * scaleX;
    const b = 0.5 * ISO_HALF_H * camera.zoom * scaleY;
    const c = -0.5 * ISO_HALF_W * camera.zoom * scaleX;
    const d = 0.5 * ISO_HALF_H * camera.zoom * scaleY;
    const e = (screenW * 0.5 - camera.x * camera.zoom) * scaleX;
    const f = (screenH * 0.5 - camera.y * camera.zoom) * scaleY;
    fogCtx.setTransform(a, b, c, d, e, f);
    fogCtx.imageSmoothingEnabled = true;
    fogCtx.drawImage(this.exploredCanvas, -1, -1);
    fogCtx.restore();

    // 2. Explored soft shroud carved smoothly by 2:1 elliptical radial vision gradients
    shroudCtx.globalCompositeOperation = 'source-over';
    shroudCtx.clearRect(0, 0, cw, ch);
    shroudCtx.fillStyle = 'rgba(14, 26, 40, 0.46)';
    shroudCtx.fillRect(0, 0, cw, ch);
    shroudCtx.globalCompositeOperation = 'destination-out';

    for (let i = 0; i < circles.length; i++) {
      const vc = circles[i];
      const elev = hf.getElevationAt(vc.x, vc.y);
      const proj = projectVisionCircleToCanvas(
        vc,
        elev,
        camera.x,
        camera.y,
        camera.zoom,
        screenW,
        screenH,
        scaleX,
        scaleY,
      );
      if (proj.rx <= 0.5 || proj.ry <= 0.5) continue;
      if (
        proj.cx + proj.rx * 1.1 < 0 ||
        proj.cx - proj.rx * 1.1 > cw ||
        proj.cy + proj.ry * 1.1 < 0 ||
        proj.cy - proj.ry * 1.1 > ch
      ) {
        continue;
      }

      // Carve unexplored abyss smoothly around live elevated vision edges (peaks stay clear)
      fogCtx.save();
      fogCtx.translate(proj.cx, proj.cy);
      fogCtx.scale(proj.rx, proj.ry);
      const abyssGrad = fogCtx.createRadialGradient(0, 0, 0.56, 0, 0, 1.06);
      abyssGrad.addColorStop(0, 'rgba(0,0,0,1)');
      abyssGrad.addColorStop(0.45, 'rgba(0,0,0,0.72)');
      abyssGrad.addColorStop(0.75, 'rgba(0,0,0,0.26)');
      abyssGrad.addColorStop(1, 'rgba(0,0,0,0)');
      fogCtx.fillStyle = abyssGrad;
      fogCtx.beginPath();
      fogCtx.arc(0, 0, 1.06, 0, Math.PI * 2);
      fogCtx.fill();
      fogCtx.restore();

      // Carve explored shroud with wide feathered 2:1 elliptical fade-out
      shroudCtx.save();
      shroudCtx.translate(proj.cx, proj.cy);
      shroudCtx.scale(proj.rx, proj.ry);
      const shroudGrad = shroudCtx.createRadialGradient(0, 0, 0.68, 0, 0, 1.04);
      shroudGrad.addColorStop(0, 'rgba(0,0,0,1)');
      shroudGrad.addColorStop(0.35, 'rgba(0,0,0,0.78)');
      shroudGrad.addColorStop(0.70, 'rgba(0,0,0,0.32)');
      shroudGrad.addColorStop(1, 'rgba(0,0,0,0)');
      shroudCtx.fillStyle = shroudGrad;
      shroudCtx.beginPath();
      shroudCtx.arc(0, 0, 1.04, 0, Math.PI * 2);
      shroudCtx.fill();
      shroudCtx.restore();
    }

    // 3. Composite explored shroud behind the unexplored abyss holes and upload once to GPU
    fogCtx.globalCompositeOperation = 'destination-over';
    fogCtx.drawImage(this.shroudCanvas, 0, 0);
    fogCtx.globalCompositeOperation = 'source-over';
    this.fogSource.update();
  }

  dispose(): void {
    this.sprite.destroy();
    this.fogTexture.destroy(true);
  }
}
