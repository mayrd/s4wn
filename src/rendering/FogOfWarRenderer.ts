/**
 * S4WN v2 — Fog of War Renderer
 *
 * Renders a 2× smooth height-matched shroud mesh above terrain driven by a WxH RGBA RawTexture:
 * - Unexplored: rich atmospheric midnight-slate shroud (alpha 255)
 * - Explored (previously seen): softly dimmed shroud (alpha 135)
 * - Visible: fully clear (alpha 0)
 *
 * Matches SplatTerrainRenderer's Gaussian height smoothing + polygon zOffset so
 * fog edges hug steep cliffs cleanly without diagonal clipping artifacts.
 */

import {
  Scene,
  Mesh,
  VertexData,
  StandardMaterial,
  RawTexture,
  Texture,
  Engine,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';

export class FogOfWarRenderer {
  private mesh: Mesh | null = null;
  private texture: RawTexture | null = null;
  private buffer: Uint8Array;
  private enabled = true;
  private subdiv: number;

  constructor(private scene: Scene, private map: GameMap, subdiv = 2) {
    this.subdiv = Math.max(1, Math.min(2, subdiv));
    this.buffer = new Uint8Array(map.width * map.height * 4);
  }

  private sampleSmoothHeight(x: number, z: number): number {
    if (this.subdiv <= 1) return this.map.getHeightAt(x, z);
    const c = this.map.getHeightAt(x, z);
    const n = this.map.getHeightAt(x, Math.max(0, z - 0.5));
    const s = this.map.getHeightAt(x, Math.min(this.map.height - 1, z + 0.5));
    const w = this.map.getHeightAt(Math.max(0, x - 0.5), z);
    const e = this.map.getHeightAt(Math.min(this.map.width - 1, x + 0.5), z);
    return c * 0.52 + (n + s + w + e) * 0.12;
  }

  build(): void {
    const w = this.map.width;
    const h = this.map.height;
    const sub = this.subdiv;
    const gw = (w - 1) * sub + 1;
    const gh = (h - 1) * sub + 1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let gz = 0; gz < gh; gz++) {
      const z = gz / sub;
      for (let gx = 0; gx < gw; gx++) {
        const x = gx / sub;
        positions.push(x, this.sampleSmoothHeight(x, z) + 0.06, z);
        uvs.push(x / (w - 1), z / (h - 1));
      }
    }

    for (let gz = 0; gz < gh - 1; gz++) {
      for (let gx = 0; gx < gw - 1; gx++) {
        const i0 = gz * gw + gx;
        const i1 = i0 + 1;
        const i2 = i0 + gw;
        const i3 = i2 + 1;
        indices.push(i0, i1, i2);
        indices.push(i1, i3, i2);
      }
    }

    const mesh = new Mesh('fog-of-war', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh);
    mesh.isPickable = false;

    this.fillBuffer();
    const tex = RawTexture.CreateRGBATexture(
      this.buffer,
      w,
      h,
      this.scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      Engine.TEXTURETYPE_UNSIGNED_BYTE,
    );
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;

    const mat = new StandardMaterial('fog-mat', this.scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new Color3(0.05, 0.07, 0.11);
    mat.diffuseColor = new Color3(0, 0, 0);
    mat.specularColor = new Color3(0, 0, 0);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.zOffset = -2.5;

    mesh.material = mat;
    this.mesh = mesh;
    this.texture = tex;
  }

  refresh(): void {
    if (!this.texture) return;
    if (!this.enabled) {
      this.buffer.fill(0);
      this.texture.update(this.buffer);
      return;
    }
    this.fillBuffer();
    this.texture.update(this.buffer);
  }

  getTexture(): RawTexture | null {
    return this.texture;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.mesh) {
      this.mesh.isVisible = enabled;
    }
    // Always update the shared RawTexture (alpha=0 when disabled) so trees/props/shaders stay in sync
    this.refresh();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private fillBuffer(): void {
    const w = this.map.width;
    const h = this.map.height;
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = (z * w + x) * 4;
        const vis = this.map.getVisibility(x, z);
        const explored = this.map.isExplored(x, z);
        this.buffer[idx] = 16;
        this.buffer[idx + 1] = 22;
        this.buffer[idx + 2] = 34;
        if (vis > 0.08) {
          this.buffer[idx + 3] = 0;
        } else if (explored) {
          this.buffer[idx + 3] = 135;
        } else {
          this.buffer[idx + 3] = 255;
        }
      }
    }
  }

  dispose(): void {
    this.mesh?.dispose();
    this.texture?.dispose();
  }
}
