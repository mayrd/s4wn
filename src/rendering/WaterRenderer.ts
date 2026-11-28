/**
 * S4WN v2 — Water Plane Renderer
 *
 * Translucent sea-level plane positioned cleanly below land (y = -0.25)
 * with subtle animated UV drift.
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Texture,
  Color3,
} from '@babylonjs/core';
import { REQUIRED_ASSETS } from './AssetRegistry';

export class WaterRenderer {
  private mesh: Mesh | null = null;
  private texture: Texture | null = null;
  private material: StandardMaterial | null = null;

  constructor(private scene: Scene, private width: number, private height: number) {}

  build(): void {
    const plane = MeshBuilder.CreateGround(
      'water-plane',
      { width: this.width + 40, height: this.height + 40, subdivisions: 2 },
      this.scene,
    );
    plane.position.set(this.width / 2, -0.25, this.height / 2);
    plane.isPickable = false;

    const mat = new StandardMaterial('water-mat', this.scene);
    const tex = new Texture(REQUIRED_ASSETS.terrain.water, this.scene);
    tex.uScale = 24;
    tex.vScale = 24;
    mat.diffuseTexture = tex;
    mat.diffuseColor = new Color3(0.45, 0.72, 0.92);
    mat.specularColor = new Color3(0.35, 0.45, 0.55);
    mat.specularPower = 48;
    mat.alpha = 0.84;

    plane.material = mat;
    this.mesh = plane;
    this.texture = tex;
    this.material = mat;
  }

  update(dt: number): void {
    if (!this.texture) return;
    this.texture.uOffset = (this.texture.uOffset + dt * 0.018) % 1;
    this.texture.vOffset = (this.texture.vOffset + dt * 0.011) % 1;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    this.texture?.dispose();
  }
}
