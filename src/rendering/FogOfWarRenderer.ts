/**
 * S4WN v2 — Fog of War Renderer
 *
 * Renders an elevated shroud mesh above terrain driven by a WxH RGBA RawTexture:
 * - Unexplored: dark opaque shroud (alpha ~0.88)
 * - Explored (previously seen): dimmed shroud (alpha ~0.48)
 * - Visible: fully clear (alpha 0)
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

  constructor(private scene: Scene, private map: GameMap) {
    this.buffer = new Uint8Array(map.width * map.height * 4);
  }

  build(): void {
    const w = this.map.width;
    const h = this.map.height;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        positions.push(x, this.map.getHeightAt(x, z) + 0.14, z);
        uvs.push(x / (w - 1), z / (h - 1));
      }
    }

    for (let z = 0; z < h - 1; z++) {
      for (let x = 0; x < w - 1; x++) {
        const i0 = z * w + x;
        const i1 = i0 + 1;
        const i2 = i0 + w;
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
    mat.emissiveColor = new Color3(0.03, 0.04, 0.06);
    mat.diffuseColor = new Color3(0, 0, 0);
    mat.specularColor = new Color3(0, 0, 0);
    mat.disableLighting = true;
    mat.backFaceCulling = false;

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
        this.buffer[idx] = 10;
        this.buffer[idx + 1] = 12;
        this.buffer[idx + 2] = 18;
        if (vis > 0.08) {
          this.buffer[idx + 3] = 0;
        } else if (explored) {
          this.buffer[idx + 3] = 142;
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
