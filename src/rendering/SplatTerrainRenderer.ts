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
  Engine,
  Vector3,
} from '@babylonjs/core';
import { Map as GameMap } from '../game/Map';
import { Terrain } from '../game/types';
import { VisualTheme } from '../game/VisualThemes';
import { REQUIRED_ASSETS } from './AssetRegistry';
import { versionedAssetUrl } from '../app/AssetManifest';

const VERTEX_SHADER = `
precision highp float;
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

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;

uniform sampler2D splatA; // R=grass, G=forest, B=desert, A=mountain
uniform sampler2D splatB; // R=snow,  G=water,  B=swamp,  A=unused

uniform sampler2D texGrass;
uniform sampler2D texForest;
uniform sampler2D texDesert;
uniform sampler2D texMountain;
uniform sampler2D texSnow;
uniform sampler2D texWater;
uniform sampler2D texSwamp;
uniform sampler2D texDetailNormal;

uniform vec3 sunDir;
uniform float tileRepeat;
uniform vec3 uThemeTint;
uniform vec3 uGritTint;
uniform vec3 uCliffTint;
uniform float uLowQuality;
uniform float uTime;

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

vec3 sampleDual(sampler2D tex, vec2 uvFine, vec2 uvMacro, float macroMix) {
  vec3 cFine = texture2D(tex, uvFine).rgb;
  if (uLowQuality > 0.5) return cFine;
  vec3 cMacro = texture2D(tex, uvMacro).rgb;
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
  float macroMix = 0.24 + macroNoise * 0.26;

  // Sample active biomes (guarded to skip zero-weight biomes on SwiftShader)
  vec3 cGrass    = wA.r > 0.004 ? sampleDual(texGrass,    uvFine, uvMacro, macroMix) : vec3(0.0);
  vec3 cForest   = wA.g > 0.004 ? sampleDual(texForest,   uvFine, uvMacro, macroMix) : vec3(0.0);
  vec3 cDesert   = wA.b > 0.004 ? sampleDual(texDesert,   uvFine, uvMacro, macroMix) : vec3(0.0);
  vec3 cMountain = wA.a > 0.004 ? sampleDual(texMountain, uvFine, uvMacro, macroMix) : vec3(0.0);
  vec3 cSnow     = wB.r > 0.004 ? sampleDual(texSnow,     uvFine, uvMacro, macroMix) : vec3(0.0);
  vec3 cWater    = wB.g > 0.004 ? sampleDual(texWater,    uvFine, uvMacro, macroMix) : vec3(0.0);
  vec3 cSwamp    = wB.b > 0.004 ? sampleDual(texSwamp,    uvFine, uvMacro, macroMix) : vec3(0.0);

  // Height-weighted organic splat blending so biome transitions look crisp & natural
  float edgeNoise = smoothNoise(vWorldPos.xz * 1.15) * 0.22;
  float hGrass    = wA.r > 0.004 ? wA.r + (cGrass.g * 0.22 + edgeNoise * 0.6) * wA.r : 0.0;
  float hForest   = wA.g > 0.004 ? wA.g + (cForest.r * 0.26 + edgeNoise) * wA.g : 0.0;
  float hDesert   = wA.b > 0.004 ? wA.b + (cDesert.r * 0.24 + edgeNoise * 0.7) * wA.b : 0.0;
  float hMountain = wA.a > 0.004 ? wA.a + (cMountain.r * 0.34 + edgeNoise) * wA.a : 0.0;
  float hSnow     = wB.r > 0.004 ? wB.r + (cSnow.b * 0.30 + edgeNoise * 0.8) * wB.r : 0.0;
  float hWater    = wB.g > 0.004 ? wB.g + 0.12 * wB.g : 0.0;
  float hSwamp    = wB.b > 0.004 ? wB.b + (cSwamp.g * 0.22 + edgeNoise) * wB.b : 0.0;

  // Sharpen weights around the dominant height-biased biome
  float maxH = max(max(max(hGrass, hForest), max(hDesert, hMountain)), max(max(hSnow, hWater), hSwamp));
  float depth = 0.24;
  float bGrass    = max(hGrass    - (maxH - depth), 0.0);
  float bForest   = max(hForest   - (maxH - depth), 0.0);
  float bDesert   = max(hDesert   - (maxH - depth), 0.0);
  float bMountain = max(hMountain - (maxH - depth), 0.0);
  float bSnow     = max(hSnow     - (maxH - depth), 0.0);
  float bWater    = max(hWater    - (maxH - depth), 0.0);
  float bSwamp    = max(hSwamp    - (maxH - depth), 0.0);
  float total = bGrass + bForest + bDesert + bMountain + bSnow + bWater + bSwamp + 0.0001;

  vec3 col = (
    cGrass    * bGrass +
    cForest   * bForest +
    cDesert   * bDesert +
    cMountain * bMountain +
    cSnow     * bSnow +
    cWater    * bWater +
    cSwamp    * bSwamp
  ) / total;

  // Subtle macro color variation across large plains (breaks up uniformity)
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
    vec3 detN = texture2D(texDetailNormal, vWorldPos.xz * 0.55).xyz * 2.0 - 1.0;
    bump = normalize(nrm + vec3(detN.x * 0.24, 0.0, detN.y * 0.24));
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

  // Directional sun + warm Mediterranean sky hemisphere + subtle valley AO & ridge warmth
  vec3 sDir = normalize(sunDir);
  float ndl = max(dot(bump, sDir), 0.0);
  float valleyAO = clamp(0.84 + vWorldPos.y * 0.055, 0.84, 1.06);
  float ridgeWarm = smoothstep(1.2, 3.8, vWorldPos.y) * ndl * 0.08;
  vec3 skyTint = mix(vec3(0.85, 0.90, 0.97), vec3(1.07, 1.02, 0.92), ndl);
  float light = (0.48 + 0.56 * ndl) * valleyAO;

  vec3 finalCol = col * uThemeTint * skyTint * light + vec3(ridgeWarm, ridgeWarm * 0.85, ridgeWarm * 0.45);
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

  constructor(private scene: Scene, private map: GameMap, subdiv = 1) {
    this.subdiv = Math.max(1, Math.min(2, subdiv));
  }

  update(dt: number): void {
    this.elapsed += dt;
    this.material?.setFloat('uTime', this.elapsed);
  }

  setSubdivision(subdiv: number): void {
    const next = Math.max(1, Math.min(2, subdiv));
    if (next !== this.subdiv) {
      this.subdiv = next;
      if (this.mesh) this.rebuild();
    }
  }

  /** Enable fast single-octave shader mode on SwiftShader / 'low' quality GPUs. */
  setLowQuality(low: boolean): void {
    this.lowQuality = low;
    this.material?.setFloat('uLowQuality', low ? 1.0 : 0.0);
  }

  build(): Mesh {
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

    const mat = new ShaderMaterial(
      'terrainSplatMat',
      this.scene,
      { vertex: 's4wnTerrain', fragment: 's4wnTerrain' },
      {
        attributes: ['position', 'normal', 'uv'],
        uniforms: [
          'world',
          'worldViewProjection',
          'sunDir',
          'tileRepeat',
          'uThemeTint',
          'uGritTint',
          'uCliffTint',
          'uLowQuality',
          'uTime',
        ],
        samplers: [
          'splatA', 'splatB',
          'texGrass', 'texForest', 'texDesert', 'texMountain',
          'texSnow', 'texWater', 'texSwamp', 'texDetailNormal',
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
      tex.anisotropicFilteringLevel = 4;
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
    mat.setTexture('texDetailNormal', loadTiled(REQUIRED_ASSETS.terrain.detailNormal));
    mat.setVector3('sunDir', new Vector3(0.45, 0.85, 0.35));
    mat.setFloat('tileRepeat', 0.38);
    mat.setVector3('uThemeTint', new Vector3(1, 1, 1));
    mat.setVector3('uGritTint', new Vector3(0.66, 0.58, 0.45));
    mat.setVector3('uCliffTint', new Vector3(0.96, 0.93, 0.86));
    mat.setFloat('uLowQuality', this.lowQuality ? 1.0 : 0.0);
    mat.setFloat('uTime', this.elapsed);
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
    this.material?.setVector3('uGritTint', new Vector3(theme.gritTint[0], theme.gritTint[1], theme.gritTint[2]));
    this.material?.setVector3('uCliffTint', new Vector3(theme.cliffTint[0], theme.cliffTint[1], theme.cliffTint[2]));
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
