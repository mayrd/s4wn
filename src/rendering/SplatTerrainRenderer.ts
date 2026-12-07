/**
 * S4WN v2 — GPU Splat-Map Terrain Renderer (Overhauled)
 *
 * Features:
 * - Dual-octave anti-tiling UV blending (fine close-up + 37° rotated macro UV)
 * - Height-weighted organic biome splat transitions (crisp foothills, forest edges, shores)
 * - Real tangent-space micro-normal map (replaces blocky pixel noise)
 * - Tri-planar cliff rock projection on steep slopes (guarded for SwiftShader safety)
 * - Wet shoreline darkening, valley AO, and warm Mediterranean ridge lighting
 * - Optional 2× smooth subdivided mesh on desktop GPUs (1× on SwiftShader 'low' tier)
 */

import {
  Scene,
  Mesh,
  VertexData,
  ShaderMaterial,
  Effect,
  Texture,
  RawTexture,
  BaseTexture,
  Engine,
  Matrix,
  Vector2,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';
import { VisualTheme } from '../game/VisualThemes';
import { REQUIRED_ASSETS } from './AssetRegistry';
import { versionedAssetUrl } from '../app/AssetManifest';

const LOW_VERTEX_SHADER = `
precision mediump float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;

uniform mat4 worldViewProjection;
uniform mat4 world;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;

void main() {
  vUV = uv;
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize((world * vec4(normal, 0.0)).xyz);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const LOW_FRAGMENT_SHADER = `
precision mediump float;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;

uniform sampler2D splatA;
uniform sampler2D splatB;
uniform sampler2D texGrass;
uniform sampler2D texForest;
uniform sampler2D texDesert;
uniform sampler2D texMountain;
uniform sampler2D texSnow;
uniform sampler2D texWater;
uniform sampler2D texSwamp;

uniform vec3 sunDir;
uniform float tileRepeat;
uniform vec3 uThemeTint;

void main() {
  vec4 wA = texture2D(splatA, vUV);
  vec4 wB = texture2D(splatB, vUV);
  float sum = max(wA.r + wA.g + wA.b + wA.a + wB.r + wB.g + wB.b, 0.001);
  vec2 uvFine = vWorldPos.xz * tileRepeat;

  vec3 col = vec3(0.0);
  if (wA.r > 0.01) col += texture2D(texGrass, uvFine).rgb * wA.r;
  if (wA.g > 0.01) col += texture2D(texForest, uvFine).rgb * wA.g;
  if (wA.b > 0.01) col += texture2D(texDesert, uvFine).rgb * wA.b;
  if (wA.a > 0.01) col += texture2D(texMountain, uvFine).rgb * wA.a;
  if (wB.r > 0.01) col += texture2D(texSnow, uvFine).rgb * wB.r;
  if (wB.g > 0.01) col += texture2D(texWater, uvFine).rgb * wB.g;
  if (wB.b > 0.01) col += texture2D(texSwamp, uvFine).rgb * wB.b;
  col /= sum;

  if (wB.a > 0.02) {
    col = mix(col, vec3(0.14, 0.09, 0.20), clamp(wB.a * 0.9, 0.0, 0.9));
  }

  float ndl = max(dot(normalize(vNormal), normalize(sunDir)), 0.0);
  float light = 0.50 + 0.54 * ndl;
  gl_FragColor = vec4(col * uThemeTint * light, 1.0);
}
`;

const VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;

uniform mat4 worldViewProjection;
uniform mat4 world;
uniform mat4 uShadowMatrix;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vShadowPos;

void main() {
  vUV = uv;
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize((world * vec4(normal, 0.0)).xyz);
  vShadowPos = uShadowMatrix * wp;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vShadowPos;

uniform sampler2D splatA; // R=grass, G=forest, B=desert, A=mountain
uniform sampler2D splatB; // R=snow,  G=water,  B=swamp,  A=blight

uniform sampler2D texGrass;
uniform sampler2D texForest;
uniform sampler2D texDesert;
uniform sampler2D texMountain;
uniform sampler2D texSnow;
uniform sampler2D texWater;
uniform sampler2D texSwamp;
uniform sampler2D texDetailNormal;
uniform sampler2D uShadowMap;

uniform vec3 sunDir;
uniform float tileRepeat;
uniform vec3 uThemeTint;
uniform vec3 uGritTint;
uniform vec3 uCliffTint;
uniform float uLowQuality;
uniform float uTime;
uniform float uHasShadow;
uniform float uShadowFloat;
uniform float uShadowMapSize;
uniform vec2 uShadowDepthValues;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec4 sampleDual(sampler2D tex, vec2 uvFine, vec2 uvMacro, float macroMix) {
  vec4 cFine = texture2D(tex, uvFine);
  if (uLowQuality > 0.5) return cFine;
  vec4 cMacro = texture2D(tex, uvMacro);
  return mix(cFine, cMacro, macroMix);
}

void main() {
  vec4 wA = texture2D(splatA, vUV);
  vec4 wB = texture2D(splatB, vUV);

  // Dual-octave anti-tiling UVs: fine close-up + 37-degree rotated macro octave
  vec2 uvFine = vWorldPos.xz * tileRepeat;
  vec2 rotXZ = vec2(
    vWorldPos.x * 0.7986 - vWorldPos.z * 0.6018,
    vWorldPos.x * 0.6018 + vWorldPos.z * 0.7986
  );
  vec2 uvMacro = rotXZ * (tileRepeat * 0.27);
  float macroNoise = smoothNoise(vWorldPos.xz * 0.085);
  float macroMix = 0.22 + macroNoise * 0.24;

  // Sample active biomes (RGB = Art-Bible Albedo, A = Physical Heightmap)
  vec4 cGrass    = wA.r > 0.004 ? sampleDual(texGrass,    uvFine, uvMacro, macroMix) : vec4(0.0);
  vec4 cForest   = wA.g > 0.004 ? sampleDual(texForest,   uvFine, uvMacro, macroMix) : vec4(0.0);
  if (wA.g > 0.004) {
    // Organic sunlit moss variation beneath woodland canopies
    float mossPatch = smoothstep(0.28, 0.74, macroNoise);
    cForest.rgb = mix(cForest.rgb * vec3(0.95, 1.00, 0.92), cForest.rgb * vec3(0.86, 1.09, 0.80), mossPatch * 0.36);
  }
  vec4 cDesert   = wA.b > 0.004 ? sampleDual(texDesert,   uvFine, uvMacro, macroMix) : vec4(0.0);
  vec4 cMountain = wA.a > 0.004 ? sampleDual(texMountain, uvFine, uvMacro, macroMix) : vec4(0.0);
  vec4 cSnow     = wB.r > 0.004 ? sampleDual(texSnow,     uvFine, uvMacro, macroMix) : vec4(0.0);
  vec4 cWater    = wB.g > 0.004 ? sampleDual(texWater,    uvFine, uvMacro, macroMix) : vec4(0.0);
  vec4 cSwamp    = wB.b > 0.004 ? sampleDual(texSwamp,    uvFine, uvMacro, macroMix) : vec4(0.0);

  // True physical height-blended biome splatting (Anno 1800 / Pagonia crevice transitions)
  float edgeNoise = smoothNoise(vWorldPos.xz * 1.15) * 0.16;
  float hGrass    = wA.r > 0.004 ? wA.r + (cGrass.a    * 0.34 + edgeNoise * 0.45) * wA.r : 0.0;
  float hForest   = wA.g > 0.004 ? wA.g + (cForest.a   * 0.36 + edgeNoise * 0.55) * wA.g : 0.0;
  float hDesert   = wA.b > 0.004 ? wA.b + (cDesert.a   * 0.30 + edgeNoise * 0.45) * wA.b : 0.0;
  float hMountain = wA.a > 0.004 ? wA.a + (cMountain.a * 0.44 + edgeNoise * 0.60) * wA.a : 0.0;
  float hSnow     = wB.r > 0.004 ? wB.r + (cSnow.a     * 0.36 + edgeNoise * 0.55) * wB.r : 0.0;
  float hWater    = wB.g > 0.004 ? wB.g + (cWater.a    * 0.22) * wB.g : 0.0;
  float hSwamp    = wB.b > 0.004 ? wB.b + (cSwamp.a    * 0.32 + edgeNoise * 0.55) * wB.b : 0.0;

  // Sharpen weights around the dominant height-biased biome
  float maxH = max(max(max(hGrass, hForest), max(hDesert, hMountain)), max(max(hSnow, hWater), hSwamp));
  float depth = 0.18;
  float bGrass    = max(hGrass    - (maxH - depth), 0.0);
  float bForest   = max(hForest   - (maxH - depth), 0.0);
  float bDesert   = max(hDesert   - (maxH - depth), 0.0);
  float bMountain = max(hMountain - (maxH - depth), 0.0);
  float bSnow     = max(hSnow     - (maxH - depth), 0.0);
  float bWater    = max(hWater    - (maxH - depth), 0.0);
  float bSwamp    = max(hSwamp    - (maxH - depth), 0.0);
  float total = bGrass + bForest + bDesert + bMountain + bSnow + bWater + bSwamp + 0.0001;

  vec4 blended = (
    cGrass    * bGrass +
    cForest   * bForest +
    cDesert   * bDesert +
    cMountain * bMountain +
    cSnow     * bSnow +
    cWater    * bWater +
    cSwamp    * bSwamp
  ) / total;
  vec3 col = blended.rgb;
  // Micro-crevice ambient occlusion from packed surface heightmap
  float microAO = 0.88 + blended.a * 0.20;
  col *= microAO;

  // Sun-dappled macro landscape variation across meadows & hills
  float macroTint = 0.92 + macroNoise * 0.16;
  col *= vec3(macroTint, 0.94 + macroNoise * 0.12, 0.95 + (1.0 - macroNoise) * 0.08);

  vec3 nrm = normalize(vNormal);
  vec3 bump = nrm;

  if (uLowQuality < 0.5) {
    // Anno-inspired mid-slope grit / scree transition band between flat meadow and sheer cliff
    float gritWeight = smoothstep(0.95, 0.82, nrm.y) * smoothstep(0.54, 0.76, nrm.y) * (1.0 - wB.g * 0.85);
    if (gritWeight > 0.01) {
      vec3 gritSample = texture2D(texMountain, uvFine * 1.45).rgb;
      float gritBreak = 0.72 + edgeNoise * 1.3;
      vec3 gritCol = mix(gritSample * uGritTint * 1.25, uGritTint * 0.82, 0.35);
      col = mix(col, gritCol, clamp(gritWeight * 0.62 * gritBreak, 0.0, 0.72));
    }

    // Smooth tangent-space micro-normal map for flat/rolling ground
    vec3 detN = texture2D(texDetailNormal, vWorldPos.xz * 0.65).xyz * 2.0 - 1.0;
    bump = normalize(nrm + vec3(detN.x * 0.34, 0.0, detN.y * 0.34));
  }

  // Tri-planar rock projection + tri-planar cliff normal relief + sedimentary strata on steep slopes
  float steep = smoothstep(0.84, 0.50, nrm.y);
  if (steep > 0.01) {
    vec2 cliffUVX = vWorldPos.zy * (tileRepeat * 1.1);
    vec2 cliffUVZ = vWorldPos.xy * (tileRepeat * 1.1);
    vec3 cliffX = texture2D(texMountain, cliffUVX).rgb;
    vec3 cliffZ = texture2D(texMountain, cliffUVZ).rgb;
    float blendX = abs(nrm.x) / (abs(nrm.x) + abs(nrm.z) + 0.0001);
    float strata = 0.91 + 0.09 * sin(vWorldPos.y * 5.2 + macroNoise * 3.4);
    vec3 cliffCol = mix(cliffZ, cliffX, blendX) * uCliffTint * strata * 0.92;
    col = mix(col, cliffCol, steep * 0.88);

    if (uLowQuality < 0.5) {
      // Tri-planar cliff micro-normal perturbation so vertical rock faces show crisp crags
      vec3 cnX = texture2D(texDetailNormal, cliffUVX * 1.65).xyz * 2.0 - 1.0;
      vec3 cnZ = texture2D(texDetailNormal, cliffUVZ * 1.65).xyz * 2.0 - 1.0;
      vec3 cliffPerturb = mix(
        vec3(cnZ.x * 0.36, cnZ.y * 0.36, 0.0),
        vec3(0.0, cnX.y * 0.36, cnX.x * 0.36),
        blendX
      );
      bump = normalize(mix(bump, normalize(nrm + cliffPerturb), steep));
    }
  }

  // Sunlit coastal beach sand & wet shoreline darkening + underwater seabed caustics
  float beachBand = smoothstep(0.32, -0.05, vWorldPos.y) * smoothstep(-0.75, -0.18, vWorldPos.y);
  if (beachBand > 0.01) {
    vec3 sandBed = texture2D(texDesert, uvFine * 1.15).rgb * vec3(0.92, 0.88, 0.78);
    col = mix(col, sandBed, beachBand * 0.55);
  }
  float shoreWet = smoothstep(0.28, -0.06, vWorldPos.y) * smoothstep(-0.42, -0.12, vWorldPos.y);
  col = mix(col, col * vec3(0.74, 0.70, 0.62), shoreWet * 0.48);

  // Shimmering underwater sun caustics projected onto the submerged seabed (visible through see-through water!)
  if (uLowQuality < 0.5 && vWorldPos.y < -0.20) {
    float subDepth = clamp((-0.20 - vWorldPos.y) / 1.1, 0.0, 1.0);
    float caustFade = smoothstep(0.0, 0.12, subDepth) * (1.0 - smoothstep(0.45, 1.0, subDepth));
    if (caustFade > 0.01) {
      vec2 cp1 = vWorldPos.xz * 1.55 + vec2(uTime * 0.24, -uTime * 0.17);
      vec2 cp2 = vWorldPos.xz * 2.10 - vec2(uTime * 0.20, uTime * 0.26);
      float cw1 = sin(cp1.x + sin(cp1.y * 1.25 + uTime * 0.6)) * cos(cp1.y + cos(cp1.x * 1.15 - uTime * 0.5));
      float cw2 = sin(cp2.x * 1.1 - cos(cp2.y * 1.35 - uTime * 0.7)) * cos(cp2.y * 1.1 + sin(cp2.x * 1.25 + uTime * 0.5));
      float caust = pow(clamp(1.0 - abs(cw1 + cw2) * 0.55, 0.0, 1.0), 4.0);
      col += vec3(0.36, 0.74, 0.68) * (caust * caustFade * 0.65);
    }
  }

  // Dark Tribe Blight (splatB.a): scorched obsidian soil with eerie violet fissures
  float blight = wB.a;
  if (blight > 0.02) {
    float vein = smoothstep(0.14, 0.21, edgeNoise);
    vec3 darkSoil = mix(vec3(0.11, 0.08, 0.15), vec3(0.30, 0.14, 0.42), vein * 0.65);
    col = mix(col, darkSoil, clamp(blight * 0.92, 0.0, 0.92));
  }

  // Directional sun + warm Mediterranean sky hemisphere + real soft sun shadows + drifting cloud shadows
  vec3 sDir = normalize(sunDir);
  float ndl = max(dot(bump, sDir), 0.0);
  float valleyAO = clamp(0.84 + vWorldPos.y * 0.055, 0.84, 1.06);
  float ridgeWarm = smoothstep(1.2, 3.8, vWorldPos.y) * ndl * 0.08;

  // Real 4-tap Poisson directional shadow map lookup (buildings, towers, units, trees -> terrain!)
  float sunVis = 1.0;
  if (uLowQuality < 0.5 && uHasShadow > 0.5) {
    vec3 clip = vShadowPos.xyz / max(vShadowPos.w, 0.0001);
    vec2 suv = clip.xy * 0.5 + 0.5;
    if (suv.x > 0.01 && suv.x < 0.99 && suv.y > 0.01 && suv.y < 0.99) {
      float pixelDepth = clamp((vShadowPos.z + uShadowDepthValues.x) / uShadowDepthValues.y, 0.0, 1.0) - 0.0032;
      float texel = 1.25 / max(256.0, uShadowMapSize);
      vec4 bitShift = vec4(1.0 / (255.0 * 255.0 * 255.0), 1.0 / (255.0 * 255.0), 1.0 / 255.0, 1.0);
      vec2 p0 = suv + vec2(-0.94201624, -0.39906216) * texel;
      vec2 p1 = suv + vec2( 0.94558609, -0.76890725) * texel;
      vec2 p2 = suv + vec2(-0.09418410, -0.92938870) * texel;
      vec2 p3 = suv + vec2( 0.34495938,  0.29387760) * texel;
      vec4 s0 = texture2D(uShadowMap, p0);
      vec4 s1 = texture2D(uShadowMap, p1);
      vec4 s2 = texture2D(uShadowMap, p2);
      vec4 s3 = texture2D(uShadowMap, p3);
      float d0 = mix(dot(s0, bitShift), s0.x, uShadowFloat);
      float d1 = mix(dot(s1, bitShift), s1.x, uShadowFloat);
      float d2 = mix(dot(s2, bitShift), s2.x, uShadowFloat);
      float d3 = mix(dot(s3, bitShift), s3.x, uShadowFloat);
      float occ = 0.0;
      occ += step(d0, pixelDepth);
      occ += step(d1, pixelDepth);
      occ += step(d2, pixelDepth);
      occ += step(d3, pixelDepth);
      // Smooth frustum edge falloff so shadow boundary never pops abruptly
      float edgeFade = smoothstep(0.78, 0.99, max(abs(clip.x), abs(clip.y)));
      sunVis = mix(1.0 - (occ * 0.25) * 0.62, 1.0, edgeFade);
    }
  }

  // Gentle drifting cumulus cloud shadows sweeping over sunlit hills & meadows (Anno 1800 atmosphere)
  float cloudLight = 1.0;
  if (uLowQuality < 0.5) {
    vec2 cUV = vWorldPos.xz * 0.036 + vec2(uTime * 0.013, uTime * 0.007);
    float cNoise = smoothNoise(cUV) * 0.65 + smoothNoise(cUV * 2.1 + 7.4) * 0.35;
    float cloudShade = smoothstep(0.56, 0.80, cNoise);
    cloudLight = 1.0 - cloudShade * 0.16;
  }

  float effectiveSun = ndl * sunVis * cloudLight;
  vec3 skyTint = mix(vec3(0.76, 0.83, 0.94), vec3(1.08, 1.02, 0.91), effectiveSun);
  float light = (0.46 + 0.58 * effectiveSun) * valleyAO;

  vec3 finalCol = col * uThemeTint * skyTint * light + vec3(ridgeWarm, ridgeWarm * 0.85, ridgeWarm * 0.45) * sunVis;
  gl_FragColor = vec4(finalCol, 1.0);
}
`;

export class SplatTerrainRenderer {
  private mesh: Mesh | null = null;
  private material: ShaderMaterial | null = null;
  private textures: Texture[] = [];
  private splatTextures: RawTexture[] = [];
  private subdiv: number;
  private lowQuality = false;
  private elapsed = 0;
  private shadowTex: BaseTexture | null = null;
  private shadowMapSize = 1024;
  private shadowFloat = false;

  constructor(private scene: Scene, private map: GameMap, subdiv = 1) {
    this.subdiv = Math.max(1, Math.min(2, subdiv));
  }

  /** Bind the directional ShadowGenerator's shadow map so buildings & trees cast real soft shadows on terrain. */
  setShadowSource(
    shadowTex: BaseTexture | null,
    mapSize: number,
    isFloat: boolean,
  ): void {
    this.shadowTex = shadowTex;
    this.shadowMapSize = mapSize;
    this.shadowFloat = isFloat;
    if (!this.material || this.lowQuality) return;
    if (shadowTex) {
      this.material.setTexture('uShadowMap', shadowTex);
      this.material.setFloat('uHasShadow', 1.0);
      this.material.setFloat('uShadowFloat', isFloat ? 1.0 : 0.0);
      this.material.setFloat('uShadowMapSize', Math.max(256, mapSize));
    } else {
      this.material.setFloat('uHasShadow', 0.0);
    }
  }

  /** Sync directional shadow projection matrix & depth bounds each frame. */
  updateShadowMatrix(mat: Matrix | null, depthValues: { x: number; y: number }): void {
    if (!this.material || this.lowQuality || !mat || !this.shadowTex) return;
    this.material.setMatrix('uShadowMatrix', mat);
    this.material.setVector2('uShadowDepthValues', new Vector2(depthValues.x, depthValues.y));
  }

  update(dt: number): void {
    this.elapsed += dt;
    if (!this.lowQuality) {
      this.material?.setFloat('uTime', this.elapsed);
    }
  }

  setSubdivision(subdiv: number): void {
    const next = Math.max(1, Math.min(2, subdiv));
    if (next !== this.subdiv) {
      this.subdiv = next;
      if (this.mesh) this.rebuild();
    }
  }

  /** Enable lean low-overhead shader mode on SwiftShader / 'low' quality GPUs. */
  setLowQuality(low: boolean): void {
    const changed = this.lowQuality !== low;
    this.lowQuality = low;
    if (changed && this.mesh) {
      this.rebuild();
    } else if (!low) {
      this.material?.setFloat('uLowQuality', 0.0);
    }
  }

  build(): Mesh {
    Effect.ShadersStore['s4wnTerrainLowVertexShader'] = LOW_VERTEX_SHADER;
    Effect.ShadersStore['s4wnTerrainLowFragmentShader'] = LOW_FRAGMENT_SHADER;
    Effect.ShadersStore['s4wnTerrainVertexShader'] = VERTEX_SHADER;
    Effect.ShadersStore['s4wnTerrainFragmentShader'] = FRAGMENT_SHADER;

    const w = this.map.width;
    const h = this.map.height;
    const s = this.subdiv;
    const gw = (w - 1) * s + 1;
    const gh = (h - 1) * s + 1;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let gz = 0; gz < gh; gz++) {
      const z = gz / s;
      for (let gx = 0; gx < gw; gx++) {
        const x = gx / s;
        const y = this.sampleSmoothHeight(x, z);
        positions.push(x, y, z);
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

    const mesh = new Mesh('terrain', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.uvs = uvs;
    vd.indices = indices;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    vd.normals = normals;
    vd.applyToMesh(mesh);

    const shaderName = this.lowQuality ? 's4wnTerrainLow' : 's4wnTerrain';
    const mat = new ShaderMaterial(
      'terrainSplatMat',
      this.scene,
      { vertex: shaderName, fragment: shaderName },
      this.lowQuality
        ? {
            attributes: ['position', 'normal', 'uv'],
            uniforms: ['world', 'worldViewProjection', 'sunDir', 'tileRepeat', 'uThemeTint'],
            samplers: [
              'splatA', 'splatB',
              'texGrass', 'texForest', 'texDesert', 'texMountain',
              'texSnow', 'texWater', 'texSwamp',
            ],
          }
        : {
            attributes: ['position', 'normal', 'uv'],
            uniforms: [
              'world',
              'worldViewProjection',
              'uShadowMatrix',
              'sunDir',
              'tileRepeat',
              'uThemeTint',
              'uGritTint',
              'uCliffTint',
              'uLowQuality',
              'uTime',
              'uHasShadow',
              'uShadowFloat',
              'uShadowMapSize',
              'uShadowDepthValues',
            ],
            samplers: [
              'splatA', 'splatB',
              'texGrass', 'texForest', 'texDesert', 'texMountain',
              'texSnow', 'texWater', 'texSwamp', 'texDetailNormal',
              'uShadowMap',
            ],
          },
    );

    const [splatA, splatB] = this.createSplatTextures();
    this.splatTextures.push(splatA, splatB);
    mat.setTexture('splatA', splatA);
    mat.setTexture('splatB', splatB);

    const loadTiled = (url: string): Texture => {
      const tex = new Texture(versionedAssetUrl(url), this.scene);
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      tex.wrapV = Texture.WRAP_ADDRESSMODE;
      tex.anisotropicFilteringLevel = this.lowQuality ? 1 : 8;
      this.textures.push(tex);
      return tex;
    };

    mat.setTexture('texGrass', loadTiled(REQUIRED_ASSETS.terrain.grass));
    mat.setTexture('texForest', loadTiled(REQUIRED_ASSETS.terrain.forest));
    mat.setTexture('texDesert', loadTiled(REQUIRED_ASSETS.terrain.desert));
    mat.setTexture('texMountain', loadTiled(REQUIRED_ASSETS.terrain.mountain));
    mat.setTexture('texSnow', loadTiled(REQUIRED_ASSETS.terrain.snow));
    mat.setTexture('texWater', loadTiled(REQUIRED_ASSETS.terrain.water));
    mat.setTexture('texSwamp', loadTiled(REQUIRED_ASSETS.terrain.swamp));
    mat.setVector3('sunDir', new Vector3(0.45, 0.85, 0.35));
    mat.setFloat('tileRepeat', 0.50);
    mat.setVector3('uThemeTint', new Vector3(1, 1, 1));
    if (!this.lowQuality) {
      mat.setTexture('texDetailNormal', loadTiled(REQUIRED_ASSETS.terrain.detailNormal));
      mat.setTexture('uShadowMap', this.shadowTex ?? splatA);
      mat.setMatrix('uShadowMatrix', Matrix.Identity());
      mat.setFloat('uHasShadow', this.shadowTex ? 1.0 : 0.0);
      mat.setFloat('uShadowFloat', this.shadowFloat ? 1.0 : 0.0);
      mat.setFloat('uShadowMapSize', Math.max(256, this.shadowMapSize));
      mat.setVector2('uShadowDepthValues', new Vector2(-4, 116));
      mat.setVector3('uGritTint', new Vector3(0.66, 0.58, 0.45));
      mat.setVector3('uCliffTint', new Vector3(0.96, 0.93, 0.86));
      mat.setFloat('uLowQuality', 0.0);
      mat.setFloat('uTime', this.elapsed);
    }
    mat.backFaceCulling = false;

    mesh.material = mat;
    mesh.isPickable = false;
    this.mesh = mesh;
    this.material = mat;
    return mesh;
  }

  /** Smooth 3x3 Gaussian-filtered elevation when subdiv > 1 for natural rolling hills. */
  private sampleSmoothHeight(x: number, z: number): number {
    if (this.subdiv <= 1) return this.map.getHeightAt(x, z);
    const c = this.map.getHeightAt(x, z);
    const n = this.map.getHeightAt(x, Math.max(0, z - 0.5));
    const s = this.map.getHeightAt(x, Math.min(this.map.height - 1, z + 0.5));
    const w = this.map.getHeightAt(Math.max(0, x - 0.5), z);
    const e = this.map.getHeightAt(Math.min(this.map.width - 1, x + 0.5), z);
    return c * 0.52 + (n + s + w + e) * 0.12;
  }

  applyThemeTint(tint: readonly [number, number, number]): void {
    this.material?.setVector3('uThemeTint', new Vector3(tint[0], tint[1], tint[2]));
  }

  /** Apply full VisualTheme terrain material parameters (base tint + mid-slope grit + cliff rock). */
  applyTheme(theme: VisualTheme): void {
    this.applyThemeTint(theme.terrainTint);
    if (!this.lowQuality) {
      this.material?.setVector3('uGritTint', new Vector3(theme.gritTint[0], theme.gritTint[1], theme.gritTint[2]));
      this.material?.setVector3('uCliffTint', new Vector3(theme.cliffTint[0], theme.cliffTint[1], theme.cliffTint[2]));
    }
  }

  private splatBData: Uint8Array | null = null;

  /** Update splatB alpha channel in-place with live Dark Tribe Blight intensity (0..255). */
  updateBlight(blightData: Uint8Array): void {
    if (!this.splatBData || this.splatTextures.length < 2) return;
    const count = Math.min(blightData.length, this.splatBData.length / 4);
    for (let i = 0; i < count; i++) {
      this.splatBData[i * 4 + 3] = blightData[i];
    }
    this.splatTextures[1].update(this.splatBData);
  }

  private createSplatTextures(): [RawTexture, RawTexture] {
    const w = this.map.width;
    const h = this.map.height;
    const dataA = new Uint8Array(w * h * 4);
    const dataB = new Uint8Array(w * h * 4);

    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const idx = (z * w + x) * 4;
        const terrain = this.map.get(x, z)?.terrain ?? Terrain.Grass;
        switch (terrain) {
          case Terrain.Grass:
            dataA[idx] = 255; break;
          case Terrain.Forest:
            dataA[idx + 1] = 255; break;
          case Terrain.Desert:
            dataA[idx + 2] = 255; break;
          case Terrain.Mountain:
            dataA[idx + 3] = 255; break;
          case Terrain.Snow:
            dataB[idx] = 255; break;
          case Terrain.Water:
          case Terrain.DeepWater:
            dataB[idx + 1] = 255; break;
          case Terrain.Swamp:
            dataB[idx + 2] = 255; break;
          default:
            dataA[idx] = 255; break;
        }
      }
    }

    this.splatBData = dataB;
    const splatA = RawTexture.CreateRGBATexture(dataA, w, h, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Engine.TEXTURETYPE_UNSIGNED_BYTE);
    const splatB = RawTexture.CreateRGBATexture(dataB, w, h, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Engine.TEXTURETYPE_UNSIGNED_BYTE);
    splatA.wrapU = Texture.CLAMP_ADDRESSMODE;
    splatA.wrapV = Texture.CLAMP_ADDRESSMODE;
    splatB.wrapU = Texture.CLAMP_ADDRESSMODE;
    splatB.wrapV = Texture.CLAMP_ADDRESSMODE;
    return [splatA, splatB];
  }

  getMesh(): Mesh | null {
    return this.mesh;
  }

  setWireframe(enabled: boolean): void {
    if (this.material) {
      this.material.wireframe = enabled;
    }
  }

  rebuild(): void {
    const wasWireframe = this.material?.wireframe ?? false;
    this.dispose();
    this.build();
    if (wasWireframe) this.setWireframe(true);
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
    for (const t of this.textures) t.dispose();
    for (const s of this.splatTextures) s.dispose();
    this.mesh = null;
    this.material = null;
    this.textures = [];
    this.splatTextures = [];
  }
}
