/**
 * S4WN v2 — Territory Border Renderer
 *
 * Renders crisp faction borders and subtle territory tinting via a WxH
 * RawTexture mesh snapped to Map.getHeightAt(x, z) + 0.06.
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

export class TerritoryRenderer {
  private mesh: Mesh | null = null;
  private texture: RawTexture | null = null;
  private buffer: Uint8Array;
  private visible = true;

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
        positions.push(x, this.map.getHeightAt(x, z) + 0.06, z);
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

    const mesh = new Mesh('territory-overlay', this.scene);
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

    const mat = new StandardMaterial('territory-mat', this.scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new Color3(1, 1, 1);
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
    this.fillBuffer();
    this.texture.update(this.buffer);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (this.mesh) this.mesh.isVisible = visible;
  }

  isVisible(): boolean {
    return this.visible;
  }

  private fillBuffer(): void {
    const w = this.map.width;
    const h = this.map.height;

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = (z * w + x) * 4;
        const owner = this.map.get(x, z)?.territory ?? 0;
        if (owner === 0 || (owner === 2 && this.map.getVisibility(x, z) <= 0.08)) {
          this.buffer[idx] = 0;
          this.buffer[idx + 1] = 0;
          this.buffer[idx + 2] = 0;
          this.buffer[idx + 3] = 0;
          continue;
        }

        const isBorder =
          (this.map.get(x + 1, z)?.territory ?? 0) !== owner ||
          (this.map.get(x - 1, z)?.territory ?? 0) !== owner ||
          (this.map.get(x, z + 1)?.territory ?? 0) !== owner ||
          (this.map.get(x, z - 1)?.territory ?? 0) !== owner;

        if (owner === 2) {
          this.buffer[idx] = 65;
          this.buffer[idx + 1] = 130;
          this.buffer[idx + 2] = 235;
        } else {
          this.buffer[idx] = 220;
          this.buffer[idx + 1] = 60;
          this.buffer[idx + 2] = 55;
        }
        this.buffer[idx + 3] = isBorder ? 175 : 32;
      }
    }
  }

  dispose(): void {
    this.mesh?.dispose();
    this.texture?.dispose();
  }
}
