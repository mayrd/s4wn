/**
 * S4WN v3 — Lazy @2x Rounded Sub-Tile Texture Cache (PixiJS 8)
 *
 * Synthesizes smooth 4-vertex-averaged coastal water, deep-water basin, and flat
 * biome overlay tiles on demand from the loaded terrain atlas textures, keeping
 * `terrain_atlas.webp` tiny while eliminating scalloped tile-edge artifacts.
 */

import { CanvasSource, Texture } from 'pixi.js';
import type { IsoSpriteBank } from './IsoSpriteBank';
import {
  evaluateVertexShapeSdf,
  type RoundedBiomePrefix,
  type VertexShapeSpec,
} from './IsoTerrainShapes';

const FRAME_W = 136;
const FLAT_H = 96;
const CENTER_X = 68;
const CENTER_Y = 36;
const HALF_W = 64;
const HALF_H = 32;
const PIXEL_COUNT = FRAME_W * FLAT_H;
const MAX_CACHE_ENTRIES = 512;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class IsoRoundedTileCache {
  private initialized = false;
  private initFailed = false;
  private cache = new Map<string, Texture>();

  private waterBufs: Uint8ClampedArray[] = [];
  private deepBufs: Uint8ClampedArray[] = [];
  private sandBuf: Uint8ClampedArray | null = null;
  private biomeBufs: Record<RoundedBiomePrefix, Uint8ClampedArray | null> = {
    desert: null,
    swamp: null,
    snow: null,
  };

  private uArr = new Float32Array(PIXEL_COUNT);
  private vArr = new Float32Array(PIXEL_COUNT);
  private fuArr = new Float32Array(PIXEL_COUNT);
  private fvArr = new Float32Array(PIXEL_COUNT);
  private wobbleArr = new Float32Array(PIXEL_COUNT);
  private clipMask = new Uint8Array(PIXEL_COUNT);
  private activeIndices: number[] = [];
  private activeDeepIndices: number[] = [];

  private precomputeGrid(): void {
    this.activeIndices = [];
    this.activeDeepIndices = [];
    const expW = HALF_W + 3;
    const expH = HALF_H + 2;
    let idx = 0;
    for (let py = 0; py < FLAT_H; py++) {
      const dy = py - CENTER_Y;
      for (let px = 0; px < FRAME_W; px++) {
        const dx = px - CENTER_X;
        const u = 0.5 * (dx / HALF_W + dy / HALF_H);
        const v = 0.5 * (dy / HALF_H - dx / HALF_W);
        this.uArr[idx] = u;
        this.vArr[idx] = v;
        this.fuArr[idx] = Math.max(0, Math.min(1, u + 0.5));
        this.fvArr[idx] = Math.max(0, Math.min(1, v + 0.5));

        const au = Math.abs(u) * 2;
        const av = Math.abs(v) * 2;
        const interior = Math.max(0, 1 - au * au * au * au) * Math.max(0, 1 - av * av * av * av);
        this.wobbleArr[idx] =
          (Math.sin(u * 10.5 + v * 7.8) * 0.6 + Math.cos(u * 15.2 - v * 12.6) * 0.4) *
          0.018 *
          interior;

        const inside = Math.abs(dx) / expW + Math.abs(dy) / expH <= 1.0;
        if (inside) {
          this.clipMask[idx] = 1;
          this.activeIndices.push(idx);
          if (u >= -0.5 && u < 0.5 && v >= -0.5 && v < 0.5) {
            this.activeDeepIndices.push(idx);
          }
        } else {
          this.clipMask[idx] = 0;
        }
        idx++;
      }
    }
  }

  private extractPixels(tex: Texture, ctx: CanvasRenderingContext2D): Uint8ClampedArray | null {
    if (!tex || tex === Texture.EMPTY || !tex.source) return null;
    const resource = tex.source.resource as CanvasImageSource | undefined;
    if (!resource) return null;
    const res = tex.source.resolution || 1;
    const f = tex.frame;
    const sx = f.x * res;
    const sy = f.y * res;
    const sw = f.width * res;
    const sh = f.height * res;
    if (sw <= 0 || sh <= 0) return null;

    ctx.clearRect(0, 0, FRAME_W, FLAT_H);
    try {
      ctx.drawImage(resource, sx, sy, sw, sh, 0, 0, FRAME_W, FLAT_H);
      return new Uint8ClampedArray(ctx.getImageData(0, 0, FRAME_W, FLAT_H).data);
    } catch {
      return null;
    }
  }

  private ensureInitialized(sprites: IsoSpriteBank): boolean {
    if (this.initialized) return true;
    if (this.initFailed) return false;

    const scratch = document.createElement('canvas');
    scratch.width = FRAME_W;
    scratch.height = FLAT_H;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      this.initFailed = true;
      return false;
    }

    this.precomputeGrid();
    this.waterBufs = [];
    this.deepBufs = [];
    for (let f = 0; f < 6; f++) {
      const wb = this.extractPixels(sprites.get(`water_${f}`), ctx);
      const db = this.extractPixels(sprites.get(`deep_water_${f}`), ctx);
      if (!wb || !db) {
        return false;
      }
      this.waterBufs.push(wb);
      this.deepBufs.push(db);
    }

    this.sandBuf = this.extractPixels(sprites.get('sand_0'), ctx);
    if (!this.sandBuf) {
      return false;
    }

    this.biomeBufs = {
      desert: this.extractPixels(sprites.get('desert_0'), ctx),
      swamp: this.extractPixels(sprites.get('swamp_0'), ctx),
      snow: this.extractPixels(sprites.get('snow_0'), ctx),
    };

    this.initialized = true;
    return true;
  }

  private storeTexture(key: string, imgData: ImageData): Texture {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        const old = this.cache.get(firstKey);
        this.cache.delete(firstKey);
        old?.destroy(true);
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = FRAME_W;
    canvas.height = FLAT_H;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(imgData, 0, 0);
    }
    const source = new CanvasSource({
      resource: canvas,
      resolution: 2,
      scaleMode: 'linear',
    });
    const tex = new Texture({ source });
    this.cache.set(key, tex);
    return tex;
  }

  getWaterTile(sprites: IsoSpriteBank, spec: VertexShapeSpec, frame: number): Texture {
    const wf = ((frame % 6) + 6) % 6;
    const key = `w:${spec.key}:${wf}`;
    const existing = this.cache.get(key);
    if (existing) return existing;
    if (!this.ensureInitialized(sprites) || !this.sandBuf) {
      return sprites.get(`water_${wf}`);
    }

    const wb = this.waterBufs[wf];
    const sb = this.sandBuf;
    const out = new Uint8ClampedArray(PIXEL_COUNT * 4);
    const phase = wf * ((2 * Math.PI) / 6);
    const sinPhase = Math.sin(phase);
    const { nw, ne, se, sw, isolated } = spec;

    for (let i = 0; i < this.activeIndices.length; i++) {
      const idx = this.activeIndices[i];
      const u = this.uArr[idx];
      const v = this.vArr[idx];
      const fu = this.fuArr[idx];
      const fv = this.fvArr[idx];
      let sd: number;
      if (isolated) {
        sd = 0.30 - Math.hypot(u, v) + this.wobbleArr[idx];
      } else {
        const val =
          ((1 - fu) * (1 - fv) * nw +
            fu * (1 - fv) * ne +
            (1 - fu) * fv * sw +
            fu * fv * se) *
          0.25;
        sd = val - 0.50 + this.wobbleArr[idx];
      }
      if (sd <= -0.145) continue;

      const p = idx * 4;
      const sandAlpha = smoothstep(-0.14, -0.05, sd);
      const watMix = smoothstep(-0.015, 0.015, sd);
      const wet = 1 - 0.18 * smoothstep(-0.08, 0.0, sd);
      const sr = sb[p] * wet;
      const sg = sb[p + 1] * wet;
      const sbl = sb[p + 2] * wet;

      const shallowBlend = 0.32 * (1 - smoothstep(0.0, 0.16, sd));
      let wr = wb[p] * (1 - shallowBlend) + 96 * shallowBlend;
      let wg = wb[p + 1] * (1 - shallowBlend) + 200 * shallowBlend;
      let wbl = wb[p + 2] * (1 - shallowBlend) + 208 * shallowBlend;

      if (sd > -0.005 && sd < 0.16) {
        const arc =
          Math.sin((u + v) * 14 + phase) * 0.55 + Math.cos((u - v) * 11 - phase * 0.8) * 0.45;
        const foamCenter = 0.035 + 0.016 * sinPhase + 0.014 * arc;
        const dFoam = (sd - foamCenter) / 0.025;
        const foam =
          Math.exp(-(dFoam * dFoam)) *
          smoothstep(-0.005, 0.015, sd) *
          (1 - smoothstep(0.09, 0.16, sd)) *
          0.72;
        wr = wr * (1 - foam) + 242 * foam;
        wg = wg * (1 - foam) + 251 * foam;
        wbl = wbl * (1 - foam) + 255 * foam;
      }

      const r = sr * (1 - watMix) + wr * watMix;
      const g = sg * (1 - watMix) + wg * watMix;
      const b = sbl * (1 - watMix) + wbl * watMix;
      const a = Math.max(sandAlpha, watMix) * 255;

      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = a;
    }

    return this.storeTexture(key, new ImageData(out, FRAME_W, FLAT_H));
  }

  getDeepWaterTile(sprites: IsoSpriteBank, spec: VertexShapeSpec, frame: number): Texture {
    const wf = ((frame % 6) + 6) % 6;
    const key = `d:${spec.key}:${wf}`;
    const existing = this.cache.get(key);
    if (existing) return existing;
    if (!this.ensureInitialized(sprites)) {
      return sprites.get(`deep_water_${wf}`);
    }

    const db = this.deepBufs[wf];
    const out = new Uint8ClampedArray(PIXEL_COUNT * 4);
    const { nw, ne, se, sw } = spec;

    for (let i = 0; i < this.activeDeepIndices.length; i++) {
      const idx = this.activeDeepIndices[i];
      const fu = this.fuArr[idx];
      const fv = this.fvArr[idx];
      const val =
        ((1 - fu) * (1 - fv) * nw +
          fu * (1 - fv) * ne +
          (1 - fu) * fv * sw +
          fu * fv * se) *
        0.25;
      const sd = val - 0.50 + this.wobbleArr[idx] * 0.8;
      if (sd <= -0.28) continue;

      const p = idx * 4;
      const a = smoothstep(-0.28, 0.34, sd) * 0.80 * 255;
      out[p] = db[p];
      out[p + 1] = db[p + 1];
      out[p + 2] = db[p + 2];
      out[p + 3] = a;
    }

    return this.storeTexture(key, new ImageData(out, FRAME_W, FLAT_H));
  }

  getBiomeTile(sprites: IsoSpriteBank, prefix: RoundedBiomePrefix, spec: VertexShapeSpec): Texture {
    const key = `${prefix}:${spec.key}`;
    const existing = this.cache.get(key);
    if (existing) return existing;
    if (!this.ensureInitialized(sprites)) {
      return sprites.get(`${prefix}_0`);
    }

    const bb = this.biomeBufs[prefix];
    if (!bb) return sprites.get(`${prefix}_0`);
    const out = new Uint8ClampedArray(PIXEL_COUNT * 4);
    const { nw, ne, se, sw, isolated } = spec;

    for (let i = 0; i < this.activeIndices.length; i++) {
      const idx = this.activeIndices[i];
      const sd = evaluateVertexShapeSdf(
        this.uArr[idx],
        this.vArr[idx],
        nw,
        ne,
        se,
        sw,
        isolated,
      );
      if (sd <= -0.14) continue;

      const p = idx * 4;
      const a = smoothstep(-0.14, 0.08, sd) * 255;
      out[p] = bb[p];
      out[p + 1] = bb[p + 1];
      out[p + 2] = bb[p + 2];
      out[p + 3] = a;
    }

    return this.storeTexture(key, new ImageData(out, FRAME_W, FLAT_H));
  }

  dispose(): void {
    for (const tex of this.cache.values()) {
      tex.destroy(true);
    }
    this.cache.clear();
    this.waterBufs = [];
    this.deepBufs = [];
    this.sandBuf = null;
    this.biomeBufs = { desert: null, swamp: null, snow: null };
    this.initialized = false;
  }
}
