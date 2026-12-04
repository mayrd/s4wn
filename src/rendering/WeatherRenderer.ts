/**
 * S4WN v2 — Dynamic Weather Particles (Snow / Rain) & Day/Dusk Mood Renderer
 *
 * - Snowflakes drift gently in Winter theme
 * - Rain streaks fall in Dark Invasion theme
 * - Optional Day/Dusk cycle smoothly modulates sun/sky warmth so glowing windows
 *   and forge fires shine at golden sunset
 * - Zero particle overhead on SwiftShader ('low' tier)
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  Matrix,
  Quaternion,
  Vector3,
} from '@babylonjs/core';
import { ThemeId } from '../game/VisualThemes';
import { resolveWeatherEffect, WeatherOverride } from '../game/WeatherControl';

export class WeatherRenderer {
  private mesh: Mesh | null = null;
  private mat: StandardMaterial | null = null;
  private particles: Array<{ x: number; y: number; z: number; vy: number; drift: number }> = [];
  private matrices: Float32Array | null = null;
  private mode: 'none' | 'snow' | 'rain' = 'none';
  private enabled = true;
  private elapsed = 0;

  constructor(private scene: Scene, private mapWidth: number, private mapHeight: number) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearParticles();
  }

  applyTheme(theme: ThemeId, override: WeatherOverride = 'auto'): void {
    const next = resolveWeatherEffect(override, theme);
    if (next === this.mode && (next === 'none' || this.mesh)) return;
    this.mode = next;
    this.clearParticles();
    if (!this.enabled || next === 'none') return;

    const count = next === 'snow' ? 220 : 260;
    const mesh =
      next === 'snow'
        ? MeshBuilder.CreateBox('weather-snow', { size: 0.12 }, this.scene)
        : MeshBuilder.CreateBox('weather-rain', { width: 0.03, height: 0.65, depth: 0.03 }, this.scene);
    const mat = new StandardMaterial('weather-mat', this.scene);
    mat.diffuseColor = next === 'snow' ? new Color3(0.95, 0.97, 1.0) : new Color3(0.62, 0.72, 0.88);
    mat.emissiveColor = next === 'snow' ? new Color3(0.55, 0.62, 0.72) : new Color3(0.28, 0.34, 0.44);
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.alpha = next === 'snow' ? 0.78 : 0.45;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;

    this.particles = [];
    this.matrices = new Float32Array(count * 16);
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: Math.random() * this.mapWidth,
        y: 2 + Math.random() * 18,
        z: Math.random() * this.mapHeight,
        vy: next === 'snow' ? 1.3 + Math.random() * 0.9 : 11.0 + Math.random() * 4.0,
        drift: (Math.random() - 0.5) * 1.4,
      });
    }
    this.syncMatrices();
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh = mesh;
    this.mat = mat;
  }

  update(dt: number, camX: number, camZ: number): void {
    if (!this.mesh || !this.matrices || this.particles.length === 0) return;
    this.elapsed += dt;
    const span = 26;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.y -= p.vy * dt;
      if (this.mode === 'snow') {
        p.x += Math.sin(this.elapsed * 1.3 + i) * 0.55 * dt + p.drift * 0.25 * dt;
      }
      if (p.y < 0.2) {
        p.y = 14 + Math.random() * 8;
        p.x = camX + (Math.random() - 0.5) * span * 2;
        p.z = camZ + (Math.random() - 0.5) * span * 2;
      }
    }
    this.syncMatrices();
    this.mesh.thinInstanceBufferUpdated('matrix');
  }

  private syncMatrices(): void {
    if (!this.matrices) return;
    const scale = Vector3.One();
    const rot = Quaternion.Identity();
    const pos = Vector3.Zero();
    const m = Matrix.Identity();
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      pos.set(p.x, p.y, p.z);
      Matrix.ComposeToRef(scale, rot, pos, m);
      m.copyToArray(this.matrices, i * 16);
    }
  }

  private clearParticles(): void {
    this.mesh?.dispose();
    this.mat?.dispose();
    this.mesh = null;
    this.mat = null;
    this.particles = [];
    this.matrices = null;
  }

  dispose(): void {
    this.clearParticles();
  }
}
