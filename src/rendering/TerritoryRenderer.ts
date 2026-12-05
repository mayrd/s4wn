/**
 * S4WN v2 — Crisp Territory Border Renderer
 *
 * Renders a clean, thin 4× supersampled faction frontier line along territory
 * boundaries with zero interior muddy tinting so lush meadow grass and forests
 * remain crisp and vibrant. Uses a 2× smooth height-matched mesh + polygon zOffset
 * to hug hills and cliffs cleanly without clipping.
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

const BORDER_SCALE = 4;

export class TerritoryRenderer {
  private mesh: Mesh | null = null;
  private texture: RawTexture | null = null;
  private buffer: Uint8Array;
  private visible = true;
  private subdiv: number;

  constructor(private scene: Scene, private map: GameMap, subdiv = 2) {
    this.subdiv = Math.max(1, Math.min(2, subdiv));
    this.buffer = new Uint8Array(map.width * BORDER_SCALE * map.height * BORDER_SCALE * 4);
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
        positions.push(x, this.sampleSmoothHeight(x, z) + 0.04, z);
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
      w * BORDER_SCALE,
      h * BORDER_SCALE,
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
    mat.zOffset = -1.5;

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
    const tw = w * BORDER_SCALE;
    this.buffer.fill(0);

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const owner = this.map.get(x, z)?.territory ?? 0;
        if (owner === 0 || (owner === 2 && this.map.getVisibility(x, z) <= 0.08)) {
          continue;
        }

        const diffW = (this.map.get(x - 1, z)?.territory ?? 0) !== owner;
        const diffE = (this.map.get(x + 1, z)?.territory ?? 0) !== owner;
        const diffN = (this.map.get(x, z - 1)?.territory ?? 0) !== owner;
        const diffS = (this.map.get(x, z + 1)?.territory ?? 0) !== owner;
        if (!diffW && !diffE && !diffN && !diffS) continue;

        // Crisp, tasteful Roman crimson / Enemy sapphire frontier line (no muddy interior wash)
        const r = owner === 2 ? 75 : 230;
        const g = owner === 2 ? 150 : 78;
        const b = owner === 2 ? 245 : 62;

        for (let sz = 0; sz < BORDER_SCALE; sz++) {
          for (let sx = 0; sx < BORDER_SCALE; sx++) {
            const onEdge =
              (diffW && sx === 0) ||
              (diffE && sx === BORDER_SCALE - 1) ||
              (diffN && sz === 0) ||
              (diffS && sz === BORDER_SCALE - 1);
            if (!onEdge) continue;

            const idx = ((z * BORDER_SCALE + sz) * tw + (x * BORDER_SCALE + sx)) * 4;
            this.buffer[idx] = r;
            this.buffer[idx + 1] = g;
            this.buffer[idx + 2] = b;
            this.buffer[idx + 3] = 175;
          }
        }
      }
    }
  }

  dispose(): void {
    this.mesh?.dispose();
    this.texture?.dispose();
  }
}
