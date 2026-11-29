/**
 * S4WN v2 — Organic Dirt Footpath & Stone Road Renderer
 *
 * Renders worn dirt footpaths and player-built cobbled stone roads via a
 * lightweight WxH RawTexture mesh conformed to Map.getHeightAt(x, z) + 0.045.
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
import { RoadNetwork } from '../game/RoadNetwork';

export class RoadRenderer {
  private mesh: Mesh | null = null;
  private texture: RawTexture | null = null;
  private buffer: Uint8Array;

  constructor(private scene: Scene, private map: GameMap) {
    this.buffer = new Uint8Array(map.width * map.height * 4);
  }

  build(roads: RoadNetwork): void {
    const w = this.map.width;
    const h = this.map.height;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        positions.push(x, this.map.getHeightAt(x, z) + 0.045, z);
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

    const mesh = new Mesh('road-network-overlay', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;

    this.fillBuffer(roads);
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

    const mat = new StandardMaterial('road-network-mat', this.scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new Color3(0.45, 0.42, 0.38);
    mat.diffuseColor = new Color3(0.75, 0.72, 0.68);
    mat.specularColor = Color3.Black();
    mat.backFaceCulling = false;

    mesh.material = mat;
    this.mesh = mesh;
    this.texture = tex;
  }

  refreshIfDirty(roads: RoadNetwork): void {
    if (!this.texture || !roads.consumeDirty()) return;
    this.fillBuffer(roads);
    this.texture.update(this.buffer);
  }

  private fillBuffer(roads: RoadNetwork): void {
    const w = this.map.width;
    const h = this.map.height;
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = (z * w + x) * 4;
        const isStone = roads.hasStoneRoad(x, z);
        const wear = roads.getWear(x, z);

        if (isStone) {
          // Crisp warm medieval cobblestone
          const cobble = ((x + z) % 2 === 0) ? 182 : 164;
          this.buffer[idx] = cobble;
          this.buffer[idx + 1] = cobble - 6;
          this.buffer[idx + 2] = cobble - 16;
          this.buffer[idx + 3] = 225;
        } else if (wear > 0.14) {
          // Organic beaten-earth dirt footpath
          const alpha = Math.min(185, Math.floor((wear - 0.14) * 235));
          this.buffer[idx] = 152;
          this.buffer[idx + 1] = 116;
          this.buffer[idx + 2] = 72;
          this.buffer[idx + 3] = alpha;
        } else {
          this.buffer[idx] = 0;
          this.buffer[idx + 1] = 0;
          this.buffer[idx + 2] = 0;
          this.buffer[idx + 3] = 0;
        }
      }
    }
  }

  dispose(): void {
    this.mesh?.dispose();
    this.texture?.dispose();
  }
}
