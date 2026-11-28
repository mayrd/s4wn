/**
 * S4WN v2 — Animated Shoreline Water Renderer
 *
 * Translucent Mediterranean sea & lake plane with:
 * - Dual-layer scrolling water texture
 * - Baked shoreline proximity mask for animated white foam ripples
 * - Shallow turquoise to deep sapphire water tinting & sunlit glints
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  ShaderMaterial,
  Effect,
  Texture,
  RawTexture,
  Engine,
  Vector2,
  Color3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';
import { VisualTheme } from '../game/VisualThemes';
import { REQUIRED_ASSETS } from './AssetRegistry';

const WATER_VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vWorldPos;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const WATER_FRAGMENT = `
precision highp float;
uniform sampler2D uWaterTex;
uniform sampler2D uShoreMask;
uniform vec2 uMapSize;
uniform float uTime;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
varying vec3 vWorldPos;

void main() {
  vec2 uv1 = vWorldPos.xz * 0.14 + vec2(uTime * 0.022, uTime * 0.013);
  vec2 uv2 = vWorldPos.xz * 0.21 - vec2(uTime * 0.015, -uTime * 0.019);
  vec3 texA = texture2D(uWaterTex, uv1).rgb;
  vec3 texB = texture2D(uWaterTex, uv2).rgb;
  vec3 waveTex = mix(texA, texB, 0.45);

  vec2 mapUV = clamp(vWorldPos.xz / uMapSize, 0.0, 1.0);
  float shore = texture2D(uShoreMask, mapUV).r;

  // Shallow turquoise near coast -> deep themed blue offshore
  vec3 col = mix(uDeepColor, uShallowColor, shore) * (0.72 + waveTex * 0.42);

  // Animated white shoreline foam ripples lapping at water edges
  float ripple = sin(shore * 22.0 - uTime * 3.2 + (vWorldPos.x + vWorldPos.z) * 0.8);
  float foamBand = smoothstep(0.42, 0.92, shore) * smoothstep(0.15, 0.75, ripple);
  float coastLine = smoothstep(0.78, 0.96, shore);
  float foam = clamp(foamBand * 0.65 + coastLine * 0.55, 0.0, 0.92);

  // Subtle sunlit water sparkle
  float glint = pow(max(0.0, sin(vWorldPos.x * 2.1 + uTime * 1.7) * cos(vWorldPos.z * 2.4 - uTime * 1.3)), 6.0);
  col += vec3(0.95, 0.98, 1.0) * (glint * 0.24);
  col = mix(col, vec3(0.94, 0.98, 1.0), foam);

  gl_FragColor = vec4(col, 0.86);
}
`;

export class WaterRenderer {
  private mesh: Mesh | null = null;
  private texture: Texture | null = null;
  private shoreMask: RawTexture | null = null;
  private material: ShaderMaterial | null = null;
  private elapsed = 0;

  constructor(
    private scene: Scene,
    private width: number,
    private height: number,
    private map?: GameMap,
  ) {}

  build(): void {
    if (!Effect.ShadersStore['s4wnWaterVertexShader']) {
      Effect.ShadersStore['s4wnWaterVertexShader'] = WATER_VERTEX;
      Effect.ShadersStore['s4wnWaterFragmentShader'] = WATER_FRAGMENT;
    }

    const plane = MeshBuilder.CreateGround(
      'water-plane',
      { width: this.width + 40, height: this.height + 40, subdivisions: 2 },
      this.scene,
    );
    plane.position.set(this.width / 2, -0.25, this.height / 2);
    plane.isPickable = false;

    const tex = new Texture(REQUIRED_ASSETS.terrain.water, this.scene);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;

    const shoreMask = this.buildShoreMask();

    const mat = new ShaderMaterial(
      'water-shader-mat',
      this.scene,
      { vertex: 's4wnWater', fragment: 's4wnWater' },
      {
        attributes: ['position'],
        uniforms: ['world', 'worldViewProjection', 'uMapSize', 'uTime', 'uDeepColor', 'uShallowColor'],
        samplers: ['uWaterTex', 'uShoreMask'],
        needAlphaBlending: true,
      },
    );
    mat.setTexture('uWaterTex', tex);
    mat.setTexture('uShoreMask', shoreMask);
    mat.setVector2('uMapSize', new Vector2(this.width, this.height));
    mat.setFloat('uTime', 0);
    mat.setColor3('uDeepColor', new Color3(0.14, 0.42, 0.68));
    mat.setColor3('uShallowColor', new Color3(0.26, 0.66, 0.78));

    plane.material = mat;
    this.mesh = plane;
    this.texture = tex;
    this.shoreMask = shoreMask;
    this.material = mat;
  }

  applyTheme(theme: VisualTheme): void {
    if (!this.material) return;
    this.material.setColor3('uDeepColor', new Color3(...theme.waterDeep));
    this.material.setColor3('uShallowColor', new Color3(...theme.waterShallow));
  }

  private buildShoreMask(): RawTexture {
    const w = this.width;
    const h = this.height;
    const data = new Uint8Array(w * h * 4);

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        let proximity = 0;
        if (this.map) {
          const t = this.map.get(x, z)?.terrain;
          const isWater = t === Terrain.Water || t === Terrain.DeepWater;
          if (!isWater) {
            proximity = 255;
          } else {
            // Check 2-tile radius for nearby land to create smooth coastal foam falloff
            let minDist = 3;
            for (let dz = -2; dz <= 2; dz++) {
              for (let dx = -2; dx <= 2; dx++) {
                const nt = this.map.get(x + dx, z + dz)?.terrain;
                if (nt !== undefined && nt !== Terrain.Water && nt !== Terrain.DeepWater) {
                  const d = Math.hypot(dx, dz);
                  if (d < minDist) minDist = d;
                }
              }
            }
            if (minDist < 3) {
              proximity = Math.round(Math.max(0, 1 - minDist / 2.6) * 255);
            }
          }
        }
        const idx = (z * w + x) * 4;
        data[idx] = proximity;
        data[idx + 1] = proximity;
        data[idx + 2] = proximity;
        data[idx + 3] = 255;
      }
    }

    const mask = RawTexture.CreateRGBATexture(
      data,
      w,
      h,
      this.scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      Engine.TEXTURETYPE_UNSIGNED_BYTE,
    );
    mask.wrapU = Texture.CLAMP_ADDRESSMODE;
    mask.wrapV = Texture.CLAMP_ADDRESSMODE;
    return mask;
  }

  update(dt: number): void {
    if (!this.material) return;
    this.elapsed += dt;
    this.material.setFloat('uTime', this.elapsed);
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    this.texture?.dispose();
    this.shoreMask?.dispose();
  }
}
